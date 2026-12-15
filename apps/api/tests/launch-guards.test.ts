import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createPool, type DbPool } from '@clubedarifa/db';
import {
  cleanup,
  createHarness,
  currentCode,
  grantMembership,
  grantPlatformRole,
  hasTestDatabase,
  loginAs,
  seedAccount,
  seedConfirmedTotp,
  seedTenantWithSlug,
  skipReason,
  unique,
  verifyMfa,
  type Harness,
} from './helpers/apiHarness.js';
import { loadConfig } from '../src/config.js';
import { RateLimiter, RATE_RULES } from '../src/middleware/rateLimit.js';
import {
  checkFederalResult,
  createCaixaFederalSource,
  FederalLotteryUnavailableError,
  isContestEligible,
  type FederalContest,
  type FederalLotterySource,
} from '../src/modules/results/federalLottery.js';

/**
 * Travas de lancamento: autorizacao legal, resultado oficial, limite de abuso e
 * cobranca real so com parecer.
 */

function fonte(concursos: FederalContest[]): FederalLotterySource {
  const porNumero = new Map(concursos.map((c) => [c.contest, c]));
  return { getContest: async (n) => porNumero.get(n) ?? null };
}

const CNPJ_VALIDO = '11.222.333/0001-81';

describe('configuracao de lancamento', () => {
  const base = {
    DATABASE_URL: 'postgres://app_user@localhost:5432/x',
    MFA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    CORS_ORIGINS: 'https://painel.exemplo.com',
    SESSION_COOKIE_SECURE: 'true',
  };

  it('liga autorizacao e conferencia oficial em producao, e desliga em desenvolvimento', () => {
    const producao = loadConfig({ ...base, NODE_ENV: 'production' });
    expect(producao.REQUIRE_DRAW_AUTHORIZATION).toBe(true);
    expect(producao.RESULT_VERIFICATION).toBe('official');
    expect(producao.RATE_LIMIT_ENABLED).toBe(true);

    const dev = loadConfig({ ...base, NODE_ENV: 'development' });
    expect(dev.REQUIRE_DRAW_AUTHORIZATION).toBe(false);
    expect(dev.RESULT_VERIFICATION).toBe('manual');
  });

  it('cobranca real em producao exige PAYMENTS_LEGAL_CLEARANCE', () => {
    const stripe = {
      ...base,
      NODE_ENV: 'production',
      CONNECT_ENABLED: 'true',
      STRIPE_SECRET_KEY: 'sk_live_falsa_de_teste',
      STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_falso',
      ORGANIZER_PANEL_URL: 'https://painel.exemplo.com',
    };
    expect(() => loadConfig(stripe)).toThrow(/PAYMENTS_LEGAL_CLEARANCE/);
    expect(loadConfig({ ...stripe, PAYMENTS_LEGAL_CLEARANCE: 'parecer-001' }).CONNECT_ENABLED).toBe(true);
  });
});

describe('limite de frequencia', () => {
  it('soma o custo, recusa acima do teto e libera na janela seguinte', () => {
    const limiter = new RateLimiter();
    const regra = { windowMs: 1000, max: 10 };
    expect(limiter.take('a', regra, 8, 0)).toBe(0);
    expect(limiter.take('a', regra, 3, 10)).toBeGreaterThan(0);
    expect(limiter.take('b', regra, 3, 10)).toBe(0);
    expect(limiter.take('a', regra, 3, 1001)).toBe(0);
  });
});

describe('conferencia na Loteria Federal', () => {
  const concursos: FederalContest[] = [
    { contest: 100, date: '2026-03-04', firstPrize: '011111' },
    { contest: 101, date: '2026-03-07', firstPrize: '005747' },
    { contest: 102, date: '2026-03-11', firstPrize: '022222' },
  ];
  const regra = { snapshotAt: new Date('2026-03-05T12:00:00Z'), drawDate: new Date('2026-03-06T12:00:00Z') };
  const conferir = (contest: string | undefined, federalNumber: string) =>
    checkFederalResult(fonte(concursos), { contest, federalNumber, ...regra });

  it('aceita so o primeiro concurso elegivel e o 1º premio dele', async () => {
    expect((await conferir('101', '005747')).ok).toBe(true);
    expect((await conferir('101', '5747')).ok).toBe(true);
    expect((await conferir('101', '005748')).ok).toBe(false);
    expect((await conferir('102', '022222')).ok).toBe(false); // pulou o 101
    expect((await conferir('100', '011111')).ok).toBe(false); // antes do fechamento
    expect((await conferir('999', '005747')).ok).toBe(false);
    expect((await conferir(undefined, '005747')).ok).toBe(false);
  });

  it('nao vale concurso extraido antes do retrato das vendas, no mesmo dia', () => {
    // 19h de Brasilia = 22h UTC.
    const dia = { date: '2026-03-07' };
    expect(isContestEligible(dia, { snapshotAt: new Date('2026-03-07T21:59:00Z'), drawDate: null })).toBe(true);
    expect(isContestEligible(dia, { snapshotAt: new Date('2026-03-07T22:30:00Z'), drawDate: null })).toBe(false);
  });

  it('le a resposta da Caixa e falha fechada quando ela nao serve', async () => {
    const responde = (status: number, body: unknown) =>
      createCaixaFederalSource((async () => new Response(JSON.stringify(body), { status })) as typeof fetch);
    await expect(
      responde(200, { numero: 101, dataApuracao: '07/03/2026', listaDezenas: ['005747'] }).getContest(101),
    ).resolves.toEqual({ contest: 101, date: '2026-03-07', firstPrize: '005747' });
    await expect(responde(500, {}).getContest(101)).rejects.toBeInstanceOf(FederalLotteryUnavailableError);
    await expect(responde(200, { numero: 101 }).getContest(101)).rejects.toBeInstanceOf(FederalLotteryUnavailableError);
    // Outro concurso no lugar do pedido nao e este concurso.
    await expect(
      responde(200, { numero: 100, dataApuracao: '04/03/2026', listaDezenas: ['011111'] }).getContest(101),
    ).resolves.toBeNull();
  });
});

describe.skipIf(!hasTestDatabase)(`travas na API ${hasTestDatabase ? '' : skipReason}`, () => {
  const emDias = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const concursos: FederalContest[] = [
    { contest: 7000, date: emDias(-3), firstPrize: '000001' },
    { contest: 7001, date: emDias(9), firstPrize: '000007' },
  ];

  let harness: Harness;
  let limitada: Harness;
  let worker: DbPool;
  let slug: string;
  let tenantId: string;
  let cookie: string;
  let plataforma: string;

  async function comMfa(userId: string, conta: { email: string; password: string }): Promise<string> {
    const secret = await seedConfirmedTotp(harness.owner, userId);
    const login = await loginAs(harness, conta);
    return (await verifyMfa(harness, login.cookie, await currentCode(secret))).cookie;
  }

  beforeAll(async () => {
    harness = await createHarness({ requireDrawAuthorization: true, federalLottery: fonte(concursos) });
    limitada = await createHarness({ rateLimiter: new RateLimiter() });
    worker = createPool({
      connectionString: process.env['TEST_WORKER_DATABASE_URL'] ?? '',
      applicationName: 'test-worker-guards',
      max: 2,
    });
    await cleanup(harness.owner);

    slug = unique('trv-');
    tenantId = await seedTenantWithSlug(harness.owner, slug, 'Entidade Beneficente');
    const organizador = await seedAccount(harness.owner);
    await grantMembership(harness.owner, { tenantId, userId: organizador.userId, role: 'OPERATOR' });
    cookie = await comMfa(organizador.userId, organizador);

    const revisor = await seedAccount(harness.owner);
    await grantPlatformRole(harness.owner, { userId: revisor.userId, role: 'PLATFORM_COMPLIANCE' });
    plataforma = await comMfa(revisor.userId, revisor);
  }, 180_000);

  afterAll(async () => {
    await worker?.end();
    await limitada?.close();
    await harness?.close();
  });

  let slugDoSorteio = '';
  async function sorteio(): Promise<{ id: string; slug: string }> {
    const drawSlug = unique('r-');
    const { rows } = await harness.owner.query<{ id: string }>(
      `INSERT INTO draws (tenant_id, slug, title, description, prize_name, ticket_price_cents,
                          total_numbers, status, draw_date)
       VALUES ($1, $2, 'Rifa Autorizada', 'Regulamento.', 'Moto', 1500, 100, 'ATIVA',
               now() + interval '7 days') RETURNING id`,
      [tenantId, drawSlug],
    );
    slugDoSorteio = drawSlug;
    return { id: rows[0]!.id, slug: drawSlug };
  }

  const painel = (metodo: 'get' | 'put' | 'post', caminho: string, c = cookie) =>
    request(harness.app)[metodo](caminho).set('Cookie', c).set('x-tenant-slug', slug);

  const reservar = (alvo: Harness, drawId: string, numbers: number[]) =>
    request(alvo.app).post(`/api/public/draws/${drawId}/reservations`).set('x-tenant-slug', slug).send({ numbers });

  const documento = {
    holderName: 'Associação Beneficente Exemplo',
    holderCnpj: CNPJ_VALIDO,
    authority: 'SPA/MF',
    authorizationNumber: 'AUT-000123',
    validFrom: emDias(-1),
    validUntil: emDias(60),
    documentUrl: 'https://example.org/autorizacao.pdf',
  };

  it('sem autorizacao verificada nao vende; o organizador envia, a plataforma confere', async () => {
    const { id } = await sorteio();

    const bloqueada = await reservar(harness, id, [1]);
    expect(bloqueada.status, JSON.stringify(bloqueada.body)).toBe(409);
    expect(bloqueada.body.error.message).toMatch(/autorização legal/);

    const semCnpj = await painel('put', `/api/tenant/draws/${id}/authorization`).send({
      ...documento,
      holderCnpj: '11.222.333/0001-00',
    });
    expect(semCnpj.status).toBe(400);

    const enviada = await painel('put', `/api/tenant/draws/${id}/authorization`).send(documento);
    expect(enviada.status, JSON.stringify(enviada.body)).toBe(200);
    expect(enviada.body).toMatchObject({ required: true, authorization: { status: 'PENDENTE', holderCnpj: '11222333000181' } });
    expect((await reservar(harness, id, [1])).status).toBe(409);

    // O organizador nao alcanca a rota de conferencia da plataforma.
    const propria = await painel('post', `/api/platform/draws/${id}/authorization`).send({ decision: 'VERIFICADA' });
    expect(propria.status).toBe(403);

    const conferida = await request(harness.app)
      .post(`/api/platform/draws/${id}/authorization`)
      .set('Cookie', plataforma)
      .send({ decision: 'VERIFICADA' });
    expect(conferida.status, JSON.stringify(conferida.body)).toBe(200);
    expect(conferida.body.authorization.status).toBe('VERIFICADA');

    const liberada = await reservar(harness, id, [1]);
    expect(liberada.status, JSON.stringify(liberada.body)).toBe(201);

    // Publicado, o documento verificado nao se troca por baixo.
    const troca = await painel('put', `/api/tenant/draws/${id}/authorization`).send(documento);
    expect(troca.status).toBe(409);

    // Vencida, para de vender.
    await harness.owner.query(
      `UPDATE draw_authorizations SET valid_from = current_date - 10, valid_until = current_date - 2
        WHERE draw_id = $1`,
      [id],
    );
    expect((await reservar(harness, id, [2])).status).toBe(409);

    // Renovar e permitido, mas volta a PENDENTE: continua sem vender.
    const renovada = await painel('put', `/api/tenant/draws/${id}/authorization`).send(documento);
    expect(renovada.status, JSON.stringify(renovada.body)).toBe(200);
    expect(renovada.body.authorization.status).toBe('PENDENTE');
    expect((await reservar(harness, id, [2])).status).toBe(409);
  });

  it('o banco nao deixa a comunidade marcar a propria autorizacao como verificada', async () => {
    const { id } = await sorteio();
    await painel('put', `/api/tenant/draws/${id}/authorization`).send(documento);
    const client = await harness.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      await client.query(`UPDATE draw_authorizations SET status = 'VERIFICADA' WHERE draw_id = $1`, [id]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    const { rows } = await harness.owner.query('SELECT status FROM draw_authorizations WHERE draw_id = $1', [id]);
    expect(rows).toEqual([{ status: 'PENDENTE' }]);
  });

  it('resultado: o organizador nao escolhe o numero nem o concurso', async () => {
    const { id } = await sorteio();
    await painel('put', `/api/tenant/draws/${id}/authorization`).send(documento);
    await request(harness.app)
      .post(`/api/platform/draws/${id}/authorization`)
      .set('Cookie', plataforma)
      .send({ decision: 'VERIFICADA' });

    const fecha = await painel('post', `/api/tenant/draws/${id}/status`).send({ status: 'VENDAS ENCERRADAS' });
    expect(fecha.status, JSON.stringify(fecha.body)).toBe(200);
    await worker.query('SELECT app.worker_create_draw_snapshot($1)', [id]);
    await worker.query("SELECT app.worker_transition_draw($1, 'APURAÇÃO', NULL)", [id]);

    // O retrato das vendas e publico antes do resultado, para conferencia.
    const vitrine = await request(harness.app).get(`/api/public/draws/${slugDoSorteio}`).set('x-tenant-slug', slug);
    expect(vitrine.status, JSON.stringify(vitrine.body)).toBe(200);
    expect(vitrine.body.snapshot).toMatchObject({ paidCount: 0 });
    expect(vitrine.body.snapshot.sha256).toMatch(/^[0-9a-f]{64}$/);

    const publicar = (federalContest: string, federalNumber: string) =>
      painel('post', `/api/tenant/draws/${id}/result`).send({
        federalContest,
        federalNumber,
        evidenceText: 'Extração da Loteria Federal.',
      });

    const inventado = await publicar('7001', '000042');
    expect(inventado.status, JSON.stringify(inventado.body)).toBe(400);
    const antigo = await publicar('7000', '000001');
    expect(antigo.status).toBe(400);
    const oficial = await publicar('7001', '000007');
    expect(oficial.status, JSON.stringify(oficial.body)).toBeLessThan(300);

    const correcao = await painel('post', `/api/tenant/draws/${id}/result/correction`).send({
      federalContest: '7001',
      federalNumber: '000099',
      evidenceText: 'Correção.',
      reason: 'Troca indevida',
    });
    expect(correcao.status).toBe(400);
  });

  it('um visitante nao segura a grade inteira', async () => {
    const { id } = await sorteio();
    const metade = Array.from({ length: 100 }, (_, i) => i);
    const primeira = await reservar(limitada, id, metade);
    expect(primeira.status, JSON.stringify(primeira.body)).toBe(201);
    let ultima = 201;
    for (let i = 0; i < RATE_RULES.reservation.max / 100; i += 1) {
      ultima = (await reservar(limitada, id, metade)).status;
    }
    expect(ultima).toBe(429);
  });

  it('responde com cabecalhos de seguranca', async () => {
    const res = await request(harness.app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
  });
});
