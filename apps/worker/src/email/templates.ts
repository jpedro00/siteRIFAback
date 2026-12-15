import { formatNumberLabel } from '@clubedarifa/shared';

const reais = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`;

/** Texto simples, sem HTML: nada digitado por organizador ou comprador vira marcacao. */
const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] ?? nome;

export function orderPaidEmail(d: {
  buyerName: string;
  drawTitle: string;
  communityName: string;
  numbers: number[];
  labelDigits: 2 | 3;
  totalCents: number;
}): { subject: string; text: string } {
  const numeros = d.numbers.map((n) => formatNumberLabel(n, d.labelDigits)).join(', ');
  return {
    subject: `Pagamento confirmado: ${d.drawTitle}`,
    text: [
      `Olá, ${primeiroNome(d.buyerName)}.`,
      '',
      `Recebemos o pagamento do seu pedido no sorteio "${d.drawTitle}" (${d.communityName}).`,
      `Seus números: ${numeros}.`,
      `Total pago: ${reais(d.totalCents)}.`,
      '',
      'Guarde este e-mail. Você o recebe porque aceitou avisos sobre esta compra.',
    ].join('\n'),
  };
}

export function resultEmail(d: {
  buyerName: string;
  drawTitle: string;
  communityName: string;
  winningNumber: number | null;
  labelDigits: 2 | 3;
  hasWinningNumber: boolean;
}): { subject: string; text: string } {
  const apuracao =
    d.winningNumber === null
      ? 'O número apurado não estava entre os vendidos e o regulamento define o que acontece nesse caso.'
      : `Número apurado: ${formatNumberLabel(d.winningNumber, d.labelDigits)}.`;
  const situacao =
    d.winningNumber === null
      ? 'Consulte a página do sorteio para ver o resultado.'
      : d.hasWinningNumber
        ? 'Este número está no seu pedido. A organização entrará em contato com você.'
        : 'Este número não está no seu pedido.';
  return {
    subject: `Resultado publicado: ${d.drawTitle}`,
    text: [
      `Olá, ${primeiroNome(d.buyerName)}.`,
      '',
      `O resultado do sorteio "${d.drawTitle}" (${d.communityName}) foi publicado.`,
      apuracao,
      situacao,
      '',
      'Você recebe este aviso porque aceitou receber mensagens sobre esta compra.',
    ].join('\n'),
  };
}
