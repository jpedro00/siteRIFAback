import { z } from 'zod';

/**
 * Autorizacao legal do sorteio.
 *
 * Rifa paga e proibida no Brasil, salvo a de entidade beneficente com autorizacao
 * previa (Lei 5.768/1971). O organizador registra a autorizacao e a PLATAFORMA a
 * confere; o organizador nunca marca a propria como verificada.
 */

export const DRAW_AUTHORIZATION_STATUSES = ['PENDENTE', 'VERIFICADA', 'RECUSADA'] as const;
export type DrawAuthorizationStatus = (typeof DRAW_AUTHORIZATION_STATUSES)[number];

/** CNPJ com digitos verificadores validos (so numeros). */
export function isValidCnpj(value: string): boolean {
  if (!/^\d{14}$/.test(value) || /^(\d)\1{13}$/.test(value)) return false;
  const digito = (tamanho: number): number => {
    let soma = 0;
    let peso = tamanho - 7;
    for (let i = 0; i < tamanho; i += 1) {
      soma += Number(value[i]) * peso;
      peso = peso === 2 ? 9 : peso - 1;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return digito(12) === Number(value[12]) && digito(13) === Number(value[13]);
}

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato AAAA-MM-DD.');

export const submitDrawAuthorizationRequestSchema = z
  .object({
    holderName: z.string().trim().min(3).max(200),
    holderCnpj: z
      .string()
      .transform((v) => v.replace(/[.\-/\s]/g, ''))
      .refine(isValidCnpj, 'CNPJ inválido.'),
    authority: z.string().trim().min(2).max(120),
    authorizationNumber: z.string().trim().min(3).max(80),
    validFrom: dataIso,
    validUntil: dataIso,
    documentUrl: z
      .string()
      .url()
      .max(2000)
      .refine((v) => v.toLowerCase().startsWith('https://'), 'O link precisa começar com https://'),
  })
  .refine((v) => v.validUntil >= v.validFrom, {
    message: 'A validade termina antes de começar.',
    path: ['validUntil'],
  });
export type SubmitDrawAuthorizationRequest = z.input<typeof submitDrawAuthorizationRequestSchema>;

export const drawAuthorizationSchema = z.object({
  holderName: z.string(),
  holderCnpj: z.string(),
  authority: z.string(),
  authorizationNumber: z.string(),
  validFrom: z.string(),
  validUntil: z.string(),
  documentUrl: z.string(),
  status: z.enum(DRAW_AUTHORIZATION_STATUSES),
  decisionNote: z.string().nullable(),
  decidedAt: z.string().nullable(),
});
export type DrawAuthorization = z.infer<typeof drawAuthorizationSchema>;

export const drawAuthorizationResponseSchema = z.object({
  /** O ambiente exige autorizacao verificada para vender? */
  required: z.boolean(),
  authorization: drawAuthorizationSchema.nullable(),
});
export type DrawAuthorizationResponse = z.infer<typeof drawAuthorizationResponseSchema>;

export const decideDrawAuthorizationRequestSchema = z
  .object({
    decision: z.enum(['VERIFICADA', 'RECUSADA']),
    note: z.string().trim().min(3).max(500).optional(),
  })
  .refine((v) => v.decision === 'VERIFICADA' || v.note !== undefined, {
    message: 'Informe o motivo da recusa.',
    path: ['note'],
  });
export type DecideDrawAuthorizationRequest = z.infer<typeof decideDrawAuthorizationRequestSchema>;
