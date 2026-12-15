/**
 * Conferencia OFICIAL do resultado na Loteria Federal (Caixa).
 *
 * Sem isto o numero sorteado e o que o organizador digitar: quem publica ja sabe
 * quais numeros foram pagos e escolheria o ganhador. Com isto nao sobra escolha:
 *
 *  - o concurso tem de ser o PRIMEIRO cuja extracao acontece depois do retrato das
 *    vendas e a partir da data marcada do sorteio;
 *  - o numero tem de ser o do 1º premio desse concurso, lido na API da Caixa.
 *
 * Falha FECHADA: API fora do ar ou resposta inesperada nao publica nada.
 */

const CAIXA_BASE_URL = 'https://servicebus2.caixa.gov.br/portaldeloterias/api/federal';
const TIMEOUT_MS = 10_000;

/** A extracao da Federal e as 19h de Brasilia (UTC-3, sem horario de verao). */
const HORA_EXTRACAO_UTC = 22;
const OFFSET_BRASILIA_MS = 3 * 3600_000;

export interface FederalContest {
  readonly contest: number;
  /** Data da extracao, `AAAA-MM-DD`. */
  readonly date: string;
  /** Numero do 1º premio, so digitos. */
  readonly firstPrize: string;
}

export interface FederalLotterySource {
  /** `null` = concurso ainda nao realizado ou inexistente. */
  getContest(contest: number): Promise<FederalContest | null>;
}

/** Nao deu para consultar a fonte oficial: nada pode ser concluido. */
export class FederalLotteryUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FederalLotteryUnavailableError';
  }
}

export function parseContest(body: unknown): FederalContest {
  const dados = body as { numero?: unknown; dataApuracao?: unknown; listaDezenas?: unknown } | null;
  const data = typeof dados?.dataApuracao === 'string' ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dados.dataApuracao) : null;
  const primeiro = Array.isArray(dados?.listaDezenas) ? (dados.listaDezenas as unknown[])[0] : undefined;
  if (typeof dados?.numero !== 'number' || !data || typeof primeiro !== 'string' || !/^\d{2,10}$/.test(primeiro)) {
    throw new FederalLotteryUnavailableError('Resposta da Caixa em formato inesperado.');
  }
  return { contest: dados.numero, date: `${data[3]}-${data[2]}-${data[1]}`, firstPrize: primeiro };
}

export function createCaixaFederalSource(
  fetcher: typeof fetch = fetch,
  baseUrl: string = CAIXA_BASE_URL,
): FederalLotterySource {
  return {
    async getContest(contest) {
      let resposta: Response;
      try {
        resposta = await fetcher(`${baseUrl}/${contest}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new FederalLotteryUnavailableError('A API da Caixa não respondeu.');
      }
      if (resposta.status === 404) return null;
      if (!resposta.ok) throw new FederalLotteryUnavailableError(`A API da Caixa respondeu ${resposta.status}.`);
      const lido = parseContest(await resposta.json().catch(() => null));
      // Para concurso futuro a API pode devolver outro concurso: nao e este.
      return lido.contest === contest ? lido : null;
    },
  };
}

function dataBrasilia(instante: Date): string {
  return new Date(instante.getTime() - OFFSET_BRASILIA_MS).toISOString().slice(0, 10);
}

/** Este concurso pode decidir o sorteio? */
export function isContestEligible(
  concurso: Pick<FederalContest, 'date'>,
  regra: { snapshotAt: Date; drawDate: Date | null },
): boolean {
  const extracao = new Date(`${concurso.date}T${HORA_EXTRACAO_UTC}:00:00.000Z`);
  if (extracao <= regra.snapshotAt) return false;
  return regra.drawDate === null || concurso.date >= dataBrasilia(regra.drawDate);
}

export type ContestCheck =
  | { readonly ok: true; readonly contest: FederalContest }
  | { readonly ok: false; readonly reason: string };

/** Confere concurso e numero informados contra a fonte oficial. */
export async function checkFederalResult(
  source: FederalLotterySource,
  input: { contest: string | undefined; federalNumber: string; snapshotAt: Date; drawDate: Date | null },
): Promise<ContestCheck> {
  const numero = input.contest !== undefined && /^\d{1,6}$/.test(input.contest) ? Number(input.contest) : null;
  if (numero === null || numero < 2) {
    return { ok: false, reason: 'Informe o número do concurso da Loteria Federal (só dígitos).' };
  }

  const concurso = await source.getContest(numero);
  if (!concurso) return { ok: false, reason: `O concurso ${numero} ainda não foi realizado.` };

  const regra = { snapshotAt: input.snapshotAt, drawDate: input.drawDate };
  if (!isContestEligible(concurso, regra)) {
    return {
      ok: false,
      reason: `O concurso ${numero} é anterior ao fechamento das vendas ou à data do sorteio e não vale.`,
    };
  }

  const anterior = await source.getContest(numero - 1);
  if (anterior && isContestEligible(anterior, regra)) {
    return {
      ok: false,
      reason: `Vale o primeiro concurso após o fechamento e a data do sorteio: o ${anterior.contest} veio antes.`,
    };
  }

  if (Number(input.federalNumber) !== Number(concurso.firstPrize)) {
    return { ok: false, reason: `O número não confere com o 1º prêmio do concurso ${numero}.` };
  }
  return { ok: true, contest: concurso };
}
