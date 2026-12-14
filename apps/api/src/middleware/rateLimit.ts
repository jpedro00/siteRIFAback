import type { RequestHandler } from 'express';
import { ApiError } from '../lib/apiError.js';
import { log } from '../lib/log.js';

/**
 * Limite de frequencia por ORIGEM nas rotas publicas que escrevem.
 *
 * Sem ele, um unico visitante reserva a grade inteira em laco (ninguem mais
 * compra) ou enche o banco de contas. O custo de uma reserva e a quantidade de
 * numeros pedidos, nao a quantidade de chamadas.
 *
 * Janela fixa em MEMORIA: vale por instancia da API. Com mais de uma instancia o
 * teto efetivo multiplica; ai o contador precisa ir para um armazenamento comum.
 */

export interface RateRule {
  readonly windowMs: number;
  readonly max: number;
}

export const RATE_RULES = {
  /** Numeros segurados por origem (soma das reservas). */
  reservation: { windowMs: 30 * 60_000, max: 300 },
  order: { windowMs: 10 * 60_000, max: 20 },
  payment: { windowMs: 10 * 60_000, max: 30 },
  register: { windowMs: 60 * 60_000, max: 10 },
  community: { windowMs: 60 * 60_000, max: 5 },
} as const satisfies Record<string, RateRule>;

export type RateBucket = keyof typeof RATE_RULES;

const MAX_KEYS = 20_000;

export class RateLimiter {
  readonly #janelas = new Map<string, { inicio: number; usado: number }>();

  /** Consome `custo`. `0` = permitido; positivo = segundos ate liberar. */
  take(key: string, rule: RateRule, custo = 1, agora: number = Date.now()): number {
    let janela = this.#janelas.get(key);
    if (!janela || agora - janela.inicio >= rule.windowMs) {
      if (this.#janelas.size >= MAX_KEYS) this.#janelas.delete(this.#janelas.keys().next().value!);
      janela = { inicio: agora, usado: 0 };
      this.#janelas.set(key, janela);
    }
    if (janela.usado + custo > rule.max) {
      return Math.max(1, Math.ceil((janela.inicio + rule.windowMs - agora) / 1000));
    }
    janela.usado += custo;
    return 0;
  }
}

/** Custo de uma reserva: os numeros pedidos (limitado, para um corpo absurdo nao virar NaN). */
function custoDe(bucket: RateBucket, body: unknown): number {
  if (bucket !== 'reservation') return 1;
  const numeros = (body as { numbers?: unknown } | null)?.numbers;
  return Array.isArray(numeros) ? Math.min(Math.max(numeros.length, 1), 100) : 1;
}

export function rateLimit(limiter: RateLimiter, bucket: RateBucket): RequestHandler {
  return (req, res, next) => {
    const espera = limiter.take(`${bucket}|${req.ip ?? '?'}`, RATE_RULES[bucket], custoDe(bucket, req.body));
    if (espera === 0) return next();
    log.warn('limite de frequencia atingido', { bucket, path: req.path });
    res.setHeader('Retry-After', String(espera));
    next(ApiError.rateLimited('Muitas tentativas. Aguarde alguns minutos e tente novamente.', {
      retryAfterSeconds: espera,
    }));
  };
}
