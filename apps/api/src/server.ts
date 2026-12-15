import { createPool, loadRootEnv } from '@clubedarifa/db';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { RateLimiter } from './middleware/rateLimit.js';
import { createCaixaFederalSource } from './modules/results/federalLottery.js';
import { LoginThrottle } from './lib/loginThrottle.js';
import { SecretBox } from './lib/secretBox.js';
import { createBrevoPasswordResetNotifier } from './lib/brevoEmail.js';
import { createPaymentAccounts } from './modules/paymentAccounts/paymentAccountsSetup.js';
import { createConnect } from './modules/paymentAccounts/connectSetup.js';
import { createBillingDeps } from './modules/billing/billingSetup.js';

/** Entrada do processo da API. */
async function main(): Promise<void> {
  // Desenvolvimento local: carrega o `.env` privado da raiz. Em Render o arquivo
  // nao existe e as variaveis injetadas pelo servico continuam tendo precedencia.
  await loadRootEnv();
  const config = loadConfig();

  const pool = createPool({
    connectionString: config.DATABASE_URL,
    applicationName: 'clubedarifa-api',
    ssl: config.DATABASE_SSL,
  });

  const app = createApp({
    config,
    pool,
    secretBox: new SecretBox(config.MFA_ENCRYPTION_KEY),
    paymentAccounts: createPaymentAccounts(config, pool),
    // Stripe Connect: `null` com CONNECT_ENABLED=false (padrao). Chave x ambiente incoerentes
    // derrubam a subida aqui.
    connect: createConnect(config, pool),
    ...(config.EMAIL_PROVIDER === 'brevo' && config.BREVO_API_KEY && config.EMAIL_FROM_ADDRESS
      ? {
          passwordResetNotifier: createBrevoPasswordResetNotifier({
            apiKey: config.BREVO_API_KEY,
            fromAddress: config.EMAIL_FROM_ADDRESS,
            fromName: config.EMAIL_FROM_NAME,
          }),
        }
      : {}),
    billing: createBillingDeps(config, pool),
    ...(config.RESULT_VERIFICATION === 'official' ? { federalLottery: createCaixaFederalSource() } : {}),
    ...(config.RATE_LIMIT_ENABLED ? { rateLimiter: new RateLimiter() } : {}),
    loginThrottle: new LoginThrottle({
      windowMs: config.LOGIN_ORIGIN_WINDOW_MINUTES * 60_000,
      maxFailures: config.LOGIN_ORIGIN_MAX_FAILURES,
      maxDistinctAccounts: config.LOGIN_ORIGIN_MAX_ACCOUNTS,
    }),
  });

  const server = app.listen(config.PORT, () => {
    console.log(
      `[api] ouvindo na porta ${config.PORT} (${config.NODE_ENV}); ` +
        `origens declaradas: ${config.corsOrigins.length}; ` +
        `cabecalho de comunidade: ${config.TENANT_HEADER_ENABLED ? 'ligado' : 'desligado'}; ` +
        `pagamento: ${config.PSP_PROVIDER}; ` +
        `e-mail: ${config.EMAIL_PROVIDER}; ` +
        `assinaturas: ${config.BILLING_PROVIDER}; ` +
        `stripe connect: ${config.CONNECT_ENABLED ? 'ligado' : 'desligado'}`,
    );
  });

  // Encerramento limpo: para de aceitar conexoes novas e fecha o pool, para
  // nao deixar transacao pela metade num deploy.
  const shutdown = (signal: string): void => {
    console.log(`recebido ${signal}, encerrando...`);
    server.close(() => {
      void pool.end().then(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void main().catch((error: unknown) => {
  console.error('[api] falhou ao subir:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
