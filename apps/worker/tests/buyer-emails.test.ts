import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consumeOrderPaidEmail, consumeResultEmails } from '../src/consumers/buyerEmails.js';
import { createBrevoSender, EmailSendError, type EmailSender, type OutgoingEmail } from '../src/email/sender.js';
import { enviarEmails } from '../src/jobs/definitions.js';
import { loadWorkerConfig } from '../src/config.js';
import type { JobContext } from '../src/jobs/types.js';
import {
  hasDb,
  openBench,
  seedDraw,
  seedOutboxEvent,
  seedPaidNumbers,
  seedTenant,
  silentLog,
  skipReason,
  type Bench,
} from './helpers/seed.js';

/** E-mails ao comprador: so com consentimento e e-mail, um por pedido, com tentativas. */

const base = {
  NODE_ENV: 'test',
  WORKER_DATABASE_URL: 'postgres://app_worker:x@localhost:5432/qualquer',
  QUEUE_DATABASE_URL: 'postgres://app_worker:x@localhost:5432/qualquer',
};

describe('e-mail · configuracao e provedor', () => {
  it('Brevo exige chave e remetente; padrao e desligado', () => {
    expect(loadWorkerConfig(base).EMAIL_PROVIDER).toBe('none');
    expect(() => loadWorkerConfig({ ...base, EMAIL_PROVIDER: 'brevo' })).toThrow(/BREVO_API_KEY/);
    expect(
      loadWorkerConfig({ ...base, EMAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'xkeysib-falsa', EMAIL_FROM_ADDRESS: 'oi@exemplo.test' })
        .EMAIL_PROVIDER,
    ).toBe('brevo');
  });

  it('monta o pedido da Brevo e separa erro repetivel de definitivo', async () => {
    const chamadas: { url: string; init: { headers: unknown; body: unknown } }[] = [];
    const sender = (status: number) =>
      createBrevoSender({
        apiKey: 'xkeysib-falsa',
        fromAddress: 'oi@exemplo.test',
        fromName: 'Clube',
        fetcher: (async (url: string, init: { headers: unknown; body: unknown }) => {
          chamadas.push({ url, init });
          return new Response('{}', { status });
        }) as typeof fetch,
      });
    const email: OutgoingEmail = { toEmail: 'a@b.test', toName: 'Ana', subject: 'S', text: 'T' };

    await sender(201).send(email);
    expect(chamadas[0]!.url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((chamadas[0]!.init.headers as Record<string, string>)['api-key']).toBe('xkeysib-falsa');
    expect(JSON.parse(String(chamadas[0]!.init.body))).toEqual({
      sender: { name: 'Clube', email: 'oi@exemplo.test' },
      to: [{ email: 'a@b.test', name: 'Ana' }],
      subject: 'S',
      textContent: 'T',
    });
    await expect(sender(400).send(email)).rejects.toMatchObject({ retryable: false });
    await expect(sender(503).send(email)).rejects.toMatchObject({ retryable: true });
    await expect(sender(429).send(email)).rejects.toMatchObject({ retryable: true });
  });
});

describe.skipIf(!hasDb)(`e-mails ao comprador ${hasDb ? '' : skipReason}`, () => {
  let bench: Bench;
  let tenantId: string;

  beforeAll(async () => {
    bench = await openBench('test-buyer-emails');
    tenantId = await seedTenant(bench.owner);
  }, 120_000);

  afterAll(async () => {
    await bench?.close();
  });

  async function pedidoPago(drawId: string, numeros: number[], o: { email?: string | null; consent: boolean }) {
    const orderId = await seedPaidNumbers(bench.owner, tenantId, drawId, numeros);
    await bench.owner.query(
      `UPDATE buyers SET email = $1 WHERE id = (SELECT buyer_id FROM orders WHERE id = $2)`,
      [o.email ?? null, orderId],
    );
    if (o.consent) await bench.owner.query('UPDATE orders SET messaging_consent_at = now() WHERE id = $1', [orderId]);
    return orderId;
  }

  const emails = async (drawId: string) =>
    (
      await bench.owner.query<{ kind: string; to_email: string; body: string; order_id: string; status: string }>(
        `SELECT e.kind, e.to_email, e.body, e.order_id, e.status FROM buyer_emails e
           JOIN orders o ON o.id = e.order_id WHERE o.draw_id = $1 ORDER BY e.created_at`,
        [drawId],
      )
    ).rows;

  const eventoPago = (drawId: string, orderId: string, n: number) => ({
    tenantId,
    orderId,
    drawId,
    paymentId: null,
    quantity: n,
    totalCents: n * 1000,
  });

  it('pagamento confirmado: so com consentimento e e-mail, e uma vez por pedido', async () => {
    const draw = await seedDraw(bench.owner, tenantId);
    const com = await pedidoPago(draw, [3, 14], { email: 'maria@exemplo.test', consent: true });
    const semConsent = await pedidoPago(draw, [20], { email: 'joao@exemplo.test', consent: false });
    const semEmail = await pedidoPago(draw, [30], { email: null, consent: true });

    for (const [orderId, n] of [[com, 2], [semConsent, 1], [semEmail, 1]] as const) {
      const evento = await seedOutboxEvent(bench.owner, tenantId, 'order.paid', eventoPago(draw, orderId, n));
      await consumeOrderPaidEmail(bench.worker, { eventId: evento, payload: eventoPago(draw, orderId, n) });
    }
    // Outro evento para o mesmo pedido (retentativa upstream) nao duplica.
    const repetido = await seedOutboxEvent(bench.owner, tenantId, 'order.paid', eventoPago(draw, com, 2));
    await consumeOrderPaidEmail(bench.worker, { eventId: repetido, payload: eventoPago(draw, com, 2) });

    const linhas = await emails(draw);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ kind: 'ORDER_PAID', to_email: 'maria@exemplo.test', order_id: com, status: 'PENDENTE' });
    expect(linhas[0]!.body).toContain('Seus números: 03, 14.');
    expect(linhas[0]!.body).toContain('R$');
  });

  it('resultado: avisa quem consentiu, diz se o numero e dele e uma correcao nao reavisa', async () => {
    const draw = await seedDraw(bench.owner, tenantId);
    const ganhador = await pedidoPago(draw, [7, 8], { email: 'ganha@exemplo.test', consent: true });
    await pedidoPago(draw, [9], { email: 'outro@exemplo.test', consent: true });
    await pedidoPago(draw, [10], { email: 'quieto@exemplo.test', consent: false });

    const payload = (version: number, winningNumber: number) => ({
      tenantId, drawId: draw, resultId: randomUUID(), version, winningNumber, proofSha256: 'a'.repeat(64),
    });
    const e1 = await seedOutboxEvent(bench.owner, tenantId, 'draw.result_published', payload(1, 7));
    await consumeResultEmails(bench.worker, { eventId: e1, payload: payload(1, 7) });
    const e2 = await seedOutboxEvent(bench.owner, tenantId, 'draw.result_corrected', payload(2, 9));
    await consumeResultEmails(bench.worker, { eventId: e2, payload: payload(2, 9) });

    const linhas = await emails(draw);
    expect(linhas).toHaveLength(2);
    const doGanhador = linhas.find((l) => l.order_id === ganhador)!;
    expect(doGanhador.body).toContain('Número apurado: 07.');
    expect(doGanhador.body).toContain('Este número está no seu pedido.');
    expect(linhas.find((l) => l.to_email === 'outro@exemplo.test')!.body).toContain('não está no seu pedido');
  });

  describe('job enviar-emails', () => {
    const ctx = (email: EmailSender | null): JobContext => ({ pool: bench.worker, log: silentLog, paymentAccounts: null, email });
    const falha = (retryable: boolean): EmailSender => ({
      send: async () => {
        throw new EmailSendError('recusado', retryable);
      },
    });

    async function preparar(): Promise<string> {
      await bench.owner.query(`DELETE FROM buyer_emails`);
      const draw = await seedDraw(bench.owner, tenantId);
      const orderId = await pedidoPago(draw, [1], { email: 'fila@exemplo.test', consent: true });
      const evento = await seedOutboxEvent(bench.owner, tenantId, 'order.paid', eventoPago(draw, orderId, 1));
      await consumeOrderPaidEmail(bench.worker, { eventId: evento, payload: eventoPago(draw, orderId, 1) });
      return draw;
    }
    const linha = async () =>
      (await bench.owner.query<{ status: string; attempts: number; last_error: string | null }>(
        'SELECT status, attempts, last_error FROM buyer_emails',
      )).rows[0]!;

    it('sem provedor nada sai e nada muda', async () => {
      await preparar();
      expect(await enviarEmails.run(ctx(null))).toBe(0);
      expect(await linha()).toMatchObject({ status: 'PENDENTE', attempts: 0 });
    });

    it('envia uma vez e marca ENVIADO', async () => {
      await preparar();
      const enviados: OutgoingEmail[] = [];
      const ok: EmailSender = { send: async (e) => void enviados.push(e) };
      expect(await enviarEmails.run(ctx(ok))).toBe(1);
      expect(await enviarEmails.run(ctx(ok))).toBe(0);
      expect(enviados).toHaveLength(1);
      expect(enviados[0]).toMatchObject({ toEmail: 'fila@exemplo.test', subject: expect.stringContaining('Pagamento confirmado') });
      expect((await linha()).status).toBe('ENVIADO');
    });

    it('erro repetivel recua e tenta de novo; definitivo desiste', async () => {
      await preparar();
      expect(await enviarEmails.run(ctx(falha(true)))).toBe(0);
      expect(await linha()).toMatchObject({ status: 'PENDENTE', attempts: 1, last_error: 'recusado' });
      // O recuo ainda nao venceu: o job nao repete agora.
      let chamadas = 0;
      await enviarEmails.run(ctx({ send: async () => void (chamadas += 1) }));
      expect(chamadas).toBe(0);

      await preparar();
      await enviarEmails.run(ctx(falha(false)));
      expect(await linha()).toMatchObject({ status: 'FALHOU', attempts: 1 });
    });
  });
});
