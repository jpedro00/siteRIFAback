/**
 * Envio de e-mail transacional.
 *
 * `EmailSender` e a unica fronteira com o provedor. `createBrevoSender` fala com a API HTTP
 * da Brevo (POST /v3/smtp/email, chave no cabecalho `api-key`). O remetente precisa estar
 * verificado na conta da Brevo; sem isso a API recusa o envio.
 */
export interface OutgoingEmail {
  readonly toEmail: string;
  readonly toName: string;
  readonly subject: string;
  readonly text: string;
}

export interface EmailSender {
  send(email: OutgoingEmail): Promise<void>;
}

export class EmailSendError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

export function createBrevoSender(opts: {
  apiKey: string;
  fromAddress: string;
  fromName: string;
  fetcher?: typeof fetch;
  baseUrl?: string;
}): EmailSender {
  const fetcher = opts.fetcher ?? fetch;
  const url = `${opts.baseUrl ?? 'https://api.brevo.com'}/v3/smtp/email`;
  return {
    async send(email) {
      let res: Response;
      try {
        res = await fetcher(url, {
          method: 'POST',
          headers: { 'api-key': opts.apiKey, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            sender: { name: opts.fromName, email: opts.fromAddress },
            to: [{ email: email.toEmail, name: email.toName }],
            subject: email.subject,
            textContent: email.text,
          }),
          signal: AbortSignal.timeout(10_000),
        });
      } catch (error) {
        throw new EmailSendError(`falha de rede: ${error instanceof Error ? error.message : String(error)}`, true);
      }
      if (res.ok) return;
      // 4xx (exceto 429) = pedido recusado: repetir nao muda nada. O corpo pode ecoar dados; so o status vai ao registro.
      const retryable = res.status >= 500 || res.status === 429;
      throw new EmailSendError(`Brevo respondeu ${res.status}`, retryable);
    },
  };
}
