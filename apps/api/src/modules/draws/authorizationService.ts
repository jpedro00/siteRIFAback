import { withContext, withPlatform, withTenant, type PoolClient } from '@clubedarifa/db';
import {
  submitDrawAuthorizationRequestSchema,
  type DecideDrawAuthorizationRequest,
  type DrawAuthorization,
  type DrawAuthorizationResponse,
  type DrawAuthorizationStatus,
  type SubmitDrawAuthorizationRequest,
} from '@clubedarifa/shared';
import type { AppDeps } from '../../deps.js';
import { ApiError } from '../../lib/apiError.js';
import { recordAuditEvent } from '../audit/auditService.js';
import type { ActionOrigin } from './drawService.js';

/**
 * Autorizacao legal do sorteio (ver `PAYMENTS.md` §1 e `DECISIONS.md` D-02).
 *
 * "Vigente" = VERIFICADA pela plataforma e com a data de hoje (Brasilia) dentro da
 * validade. So a autorizacao vigente permite aprovar o sorteio e vender.
 */

const HOJE_BRASILIA = `(now() AT TIME ZONE 'America/Sao_Paulo')::date`;

const COLUNAS = `holder_name, holder_cnpj, authority, authorization_number,
  valid_from::text AS valid_from, valid_until::text AS valid_until, document_url,
  status, decision_note, decided_at`;

interface AuthorizationRow {
  holder_name: string;
  holder_cnpj: string;
  authority: string;
  authorization_number: string;
  valid_from: string;
  valid_until: string;
  document_url: string;
  status: DrawAuthorizationStatus;
  decision_note: string | null;
  decided_at: Date | string | null;
}

export function toAuthorization(r: AuthorizationRow): DrawAuthorization {
  return {
    holderName: r.holder_name,
    holderCnpj: r.holder_cnpj,
    authority: r.authority,
    authorizationNumber: r.authorization_number,
    validFrom: r.valid_from,
    validUntil: r.valid_until,
    documentUrl: r.document_url,
    status: r.status,
    decisionNote: r.decision_note,
    decidedAt: r.decided_at === null ? null : new Date(r.decided_at).toISOString(),
  };
}

export async function readAuthorization(client: PoolClient, drawId: string): Promise<DrawAuthorization | null> {
  const { rows } = await client.query<AuthorizationRow>(
    `SELECT ${COLUNAS} FROM draw_authorizations WHERE draw_id = $1`,
    [drawId],
  );
  return rows[0] ? toAuthorization(rows[0]) : null;
}

/**
 * Lanca se o ambiente exige autorizacao e o sorteio nao tem uma vigente.
 * Chamada DENTRO da transacao que aprova o sorteio ou segura numeros.
 */
export async function assertDrawAuthorized(deps: AppDeps, client: PoolClient, drawId: string): Promise<void> {
  if (!deps.config.REQUIRE_DRAW_AUTHORIZATION) return;
  const { rows } = await client.query(
    `SELECT 1 FROM draw_authorizations
      WHERE draw_id = $1 AND status = 'VERIFICADA'
        AND ${HOJE_BRASILIA} BETWEEN valid_from AND valid_until`,
    [drawId],
  );
  if (rows.length === 0) {
    throw ApiError.conflict(
      'Este sorteio ainda não tem autorização legal verificada e vigente, e por isso não pode vender.',
    );
  }
}

export async function getDrawAuthorization(
  deps: AppDeps,
  input: { tenantId: string; userId: string; drawId: string },
): Promise<DrawAuthorizationResponse> {
  return withTenant(deps.pool, { tenantId: input.tenantId, userId: input.userId }, async (client) => {
    const { rows } = await client.query('SELECT 1 FROM draws WHERE id = $1', [input.drawId]);
    if (rows.length === 0) throw ApiError.notFound('Sorteio não encontrado.');
    return {
      required: deps.config.REQUIRE_DRAW_AUTHORIZATION,
      authorization: await readAuthorization(client, input.drawId),
    };
  });
}

export async function submitDrawAuthorization(
  deps: AppDeps,
  input: {
    tenantId: string;
    userId: string;
    drawId: string;
    data: SubmitDrawAuthorizationRequest;
    origin?: ActionOrigin | undefined;
  },
): Promise<DrawAuthorizationResponse> {
  const d = submitDrawAuthorizationRequestSchema.parse(input.data);
  return withTenant(deps.pool, { tenantId: input.tenantId, userId: input.userId }, async (client) => {
    const { rows } = await client.query<{ status: string }>(
      'SELECT status::text AS status FROM draws WHERE id = $1 FOR UPDATE',
      [input.drawId],
    );
    const draw = rows[0];
    if (!draw) throw ApiError.notFound('Sorteio não encontrado.');
    // Depois de verificada e publicada, trocar o documento por baixo anularia a conferencia.
    // Vencida ja nao vende: renovar volta a PENDENTE e exige nova conferencia.
    const { rows: vigente } = await client.query(
      `SELECT 1 FROM draw_authorizations
        WHERE draw_id = $1 AND status = 'VERIFICADA' AND valid_until >= ${HOJE_BRASILIA}`,
      [input.drawId],
    );
    if (vigente.length > 0 && draw.status !== 'RASCUNHO') {
      throw ApiError.conflict('A autorização já foi verificada e não pode ser trocada com o sorteio publicado.');
    }

    await client.query(
      `INSERT INTO draw_authorizations
         (draw_id, tenant_id, holder_name, holder_cnpj, authority, authorization_number,
          valid_from, valid_until, document_url, submitted_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9, $10)
       ON CONFLICT (draw_id) DO UPDATE SET
         holder_name = EXCLUDED.holder_name,
         holder_cnpj = EXCLUDED.holder_cnpj,
         authority = EXCLUDED.authority,
         authorization_number = EXCLUDED.authorization_number,
         valid_from = EXCLUDED.valid_from,
         valid_until = EXCLUDED.valid_until,
         document_url = EXCLUDED.document_url,
         submitted_by = EXCLUDED.submitted_by`,
      [
        input.drawId,
        input.tenantId,
        d.holderName,
        d.holderCnpj,
        d.authority,
        d.authorizationNumber,
        d.validFrom,
        d.validUntil,
        d.documentUrl,
        input.userId,
      ],
    );
    await recordAuditEvent(client, {
      tenantId: input.tenantId,
      actorUserId: input.userId,
      action: 'draw.authorization_submitted',
      targetType: 'draw',
      targetId: input.drawId,
      after: { authority: d.authority, authorizationNumber: d.authorizationNumber, validUntil: d.validUntil },
      ip: input.origin?.ip ?? null,
      userAgent: input.origin?.userAgent ?? null,
    });
    return {
      required: deps.config.REQUIRE_DRAW_AUTHORIZATION,
      authorization: await readAuthorization(client, input.drawId),
    };
  });
}

export async function decideDrawAuthorization(
  deps: AppDeps,
  input: {
    userId: string;
    drawId: string;
    data: DecideDrawAuthorizationRequest;
    origin?: ActionOrigin | undefined;
  },
): Promise<DrawAuthorizationResponse> {
  const tenantId = await withPlatform(deps.pool, { userId: input.userId }, async (client) => {
    const { rows } = await client.query<{ tenant_id: string }>(
      'SELECT tenant_id FROM draws WHERE id = $1',
      [input.drawId],
    );
    return rows[0]?.tenant_id;
  });
  if (!tenantId) throw ApiError.notFound('Sorteio não encontrado.');

  return withContext(deps.pool, { tenantId, userId: input.userId, platformAccess: true }, async (client) => {
    const { rowCount } = await client.query(
      `UPDATE draw_authorizations
          SET status = $2, decision_note = $3, decided_by = $4, decided_at = now()
        WHERE draw_id = $1`,
      [input.drawId, input.data.decision, input.data.note ?? null, input.userId],
    );
    if (!rowCount) throw ApiError.notFound('Este sorteio não tem autorização enviada.');
    await recordAuditEvent(client, {
      tenantId,
      actorUserId: input.userId,
      actorType: 'PLATFORM',
      action: input.data.decision === 'VERIFICADA' ? 'draw.authorization_verified' : 'draw.authorization_refused',
      targetType: 'draw',
      targetId: input.drawId,
      after: { note: input.data.note ?? null },
      ip: input.origin?.ip ?? null,
      userAgent: input.origin?.userAgent ?? null,
    });
    return {
      required: deps.config.REQUIRE_DRAW_AUTHORIZATION,
      authorization: await readAuthorization(client, input.drawId),
    };
  });
}
