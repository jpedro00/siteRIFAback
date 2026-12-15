import { drawResultPayloadSchema, labelDigitsForGridSize, orderPaidPayloadSchema } from '@clubedarifa/shared';
import type { DbPool, PoolClient } from '@clubedarifa/db';
import { orderPaidEmail, resultEmail } from '../email/templates.js';
import { consumeOnce, type ConsumeResult } from './drawEvents.js';

/**
 * Enfileira os e-mails ao comprador. So entra quem aceitou receber mensagens
 * (`orders.messaging_consent_at`) e informou e-mail; os demais nao geram linha nenhuma.
 * O envio e do job `enviar-emails`.
 */
export const EMAIL_CONSUMERS = {
  orderPaid: 'order-paid-email',
  resultPublished: 'result-published-email',
} as const;

interface Linha {
  order_id: string;
  buyer_name: string;
  email: string;
  total_cents: number;
  numbers: number[];
}

async function dadosDoSorteio(client: PoolClient, drawId: string) {
  const { rows } = await client.query<{ title: string; total_numbers: number; community: string }>(
    'SELECT title, total_numbers, community FROM app.worker_email_draw_info($1)',
    [drawId],
  );
  return rows[0] ?? null;
}

const destinatarios = (client: PoolClient, drawId: string, orderId: string | null) =>
  client.query<Linha>('SELECT order_id, buyer_name, email, total_cents, numbers FROM app.worker_email_recipients($1, $2)', [
    drawId,
    orderId,
  ]);

async function enfileirar(
  client: PoolClient,
  e: { tenantId: string; orderId: string; kind: string; email: string; name: string; subject: string; body: string },
): Promise<void> {
  await client.query(
    `INSERT INTO buyer_emails (tenant_id, order_id, kind, to_email, to_name, subject, body, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [e.tenantId, e.orderId, e.kind, e.email, e.name, e.subject, e.body, `${e.kind}:${e.orderId}`],
  );
}

export async function consumeOrderPaidEmail(
  pool: DbPool,
  input: { eventId: string; payload: unknown },
): Promise<ConsumeResult> {
  const p = orderPaidPayloadSchema.parse(input.payload);
  return consumeOnce(pool, input.eventId, EMAIL_CONSUMERS.orderPaid, async (client) => {
    const draw = await dadosDoSorteio(client, p.drawId);
    if (!draw) return 'draw_missing';
    const { rows } = await destinatarios(client, p.drawId, p.orderId);
    const pedido = rows[0];
    if (!pedido) return;
    const texto = orderPaidEmail({
      buyerName: pedido.buyer_name,
      drawTitle: draw.title,
      communityName: draw.community,
      numbers: pedido.numbers,
      labelDigits: labelDigitsForGridSize(draw.total_numbers),
      totalCents: pedido.total_cents,
    });
    await enfileirar(client, {
      tenantId: p.tenantId,
      orderId: pedido.order_id,
      kind: 'ORDER_PAID',
      email: pedido.email,
      name: pedido.buyer_name,
      subject: texto.subject,
      body: texto.text,
    });
  });
}

/** Uma correcao de resultado nao reavisa: a chave de deduplicacao e por pedido. */
export async function consumeResultEmails(
  pool: DbPool,
  input: { eventId: string; payload: unknown },
): Promise<ConsumeResult> {
  const p = drawResultPayloadSchema.parse(input.payload);
  return consumeOnce(pool, input.eventId, EMAIL_CONSUMERS.resultPublished, async (client) => {
    const draw = await dadosDoSorteio(client, p.drawId);
    if (!draw) return 'draw_missing';
    const labelDigits = labelDigitsForGridSize(draw.total_numbers);
    const { rows } = await destinatarios(client, p.drawId, null);
    for (const pedido of rows) {
      const texto = resultEmail({
        buyerName: pedido.buyer_name,
        drawTitle: draw.title,
        communityName: draw.community,
        winningNumber: p.winningNumber,
        labelDigits,
        hasWinningNumber: p.winningNumber !== null && pedido.numbers.includes(p.winningNumber),
      });
      await enfileirar(client, {
        tenantId: p.tenantId,
        orderId: pedido.order_id,
        kind: 'RESULT_PUBLISHED',
        email: pedido.email,
        name: pedido.buyer_name,
        subject: texto.subject,
        body: texto.text,
      });
    }
  });
}
