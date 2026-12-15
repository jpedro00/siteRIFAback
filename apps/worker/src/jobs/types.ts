import type { DbPool } from '@clubedarifa/db';
import type { Logger } from '@clubedarifa/logging';
import type { ConnectRuntime, PaymentAccountsRuntime } from '@clubedarifa/payment-accounts';
import type { BillingGateway } from '@clubedarifa/billing';
import type { EmailSender } from '../email/sender.js';

/**
 * Um job agendado.
 *
 * `run` recebe o contexto e devolve QUANTOS registros tratou — e esse numero vai
 * para o log e para o heartbeat. Todo job e IDEMPOTENTE: rodar duas vezes seguidas
 * (dois workers, um retry, um deploy no meio) nao pode produzir efeito duplicado.
 * A idempotencia mora nas funcoes do banco (`app.worker_*`), que conferem o estado
 * na transacao; o job so decide QUAIS registros olhar.
 */
export interface JobContext {
  readonly pool: DbPool;
  readonly log: Logger;
  /**
   * Recebimentos por comunidade (resolvedor do PSP, renovacao de tokens, desconexoes). `null` =
   * nenhum provedor ligado (staging por padrao). Nao existe credencial global.
   */
  readonly paymentAccounts: PaymentAccountsRuntime | null;
  /**
   * Recebimentos via Stripe Connect (`CONNECT_ENABLED`); `null`/ausente = desligado, e os
   * pagamentos STRIPE nao sao consultados nem alterados. So resolve o gateway da conta ORIGINAL
   * de um pagamento para consulta-lo; o worker nao faz cadastro de conta.
   */
  readonly connect?: ConnectRuntime | null;
  /**
   * Cobranca da PLATAFORMA (Stripe); `null`/ausente = desligada. Nao tem relacao com o
   * `paymentAccounts` acima: e o dinheiro da assinatura, nao o do participante.
   */
  readonly billing?: BillingGateway | null;
  /** E-mail ao comprador (`EMAIL_PROVIDER`); `null`/ausente = desligado e a fila `buyer_emails` espera. */
  readonly email?: EmailSender | null;
}

export interface JobDefinition {
  /** Nome estavel: e o nome da fila, do agendamento e do heartbeat. */
  readonly name: string;
  /** Cron de 5 campos, no fuso `America/Sao_Paulo`. */
  readonly cron: string;
  /** Intervalo nominal, em segundos. O heartbeat considera atraso apos 3x isto. */
  readonly intervalSeconds: number;
  run(ctx: JobContext): Promise<number>;
}
