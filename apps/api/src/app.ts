import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import type { AppDeps } from './deps.js';
import { registerRoutes } from './http/registerRoutes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { originGuard } from './middleware/originGuard.js';
import { requestContext } from './middleware/requestContext.js';
import { requestLogger } from './middleware/requestLogger.js';

/**
 * Fabrica do aplicativo Express.
 *
 * Separada de `server.ts` para que os testes montem a API com o pool de teste
 * sem abrir porta.
 */
export function createApp(deps: AppDeps): Express {
  const app = express();

  // Necessario para `req.ip` refletir o cliente real atras do proxy do Render.
  // Sem isso a trilha de auditoria (RN11) registraria o IP do proxy.
  app.set('trust proxy', deps.config.TRUST_PROXY_HOPS);
  app.disable('x-powered-by');

  // A API so devolve JSON e midia: nada dela deve ser emoldurado, adivinhado ou vazar no Referer.
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    if (deps.config.NODE_ENV === 'production' || deps.config.NODE_ENV === 'staging') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // O webhook da Stripe assina o CORPO BRUTO: um JSON reserializado nao confere. Guardamos
  // os bytes originais so para esses caminhos (`/api/webhooks/stripe` da cobranca e
  // `/api/webhooks/stripe-connect` do Connect), e o resto da API segue com o corpo ja lido.
  // Envio de imagem: o corpo e base64 (ate ~2,7 MB). Parser proprio, so neste caminho.
  app.use('/api/tenant/media', express.json({ limit: '3mb' }));
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        if ((req as express.Request).originalUrl.startsWith('/api/webhooks/stripe')) {
          (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
        }
      },
    }),
  );
  app.use(cookieParser());
  app.use(requestContext());
  app.use(requestLogger());

  // Controle de origem. Ver middleware/originGuard.ts.
  app.use(originGuard(deps));

  registerRoutes(app, deps);

  app.use(notFoundHandler());
  app.use(errorHandler());

  return app;
}
