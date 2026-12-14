# Arquitetura financeira, integrações e requisitos regulatórios

Data da pesquisa: 2026-12-14. Este documento não é parecer jurídico. Ele registra o que as
fontes dizem e o que o código faz; a decisão de operar exige advogado(a).

## 1. Viabilidade jurídica — BLOQUEADOR DE LANÇAMENTO

| Fonte (lida em 2026-12-14) | O que diz |
|---|---|
| [Ministério da Fazenda — "As rifas são permitidas no Brasil?"](https://www.gov.br/fazenda/pt-br/composicao/orgaos/secretaria-de-premios-e-apostas/apostas-de-quota-fixa/tire-suas-duvidas/rifas/as-rifas-sao-permitidas-no) (atualizada em 25/07/2025) | "Não, por lei, as rifas são proibidas no País." A exceção é a rifa "realizada por entidades beneficentes", com base na Lei 5.768/1971 e no Decreto 70.951/1972. |
| [Lei 5.768/1971](https://www.planalto.gov.br/ccivil_03/leis/l5768.htm), art. 4º (redação da Lei 14.027/2020) | Sorteio por organização da sociedade civil para arrecadar recursos "depende de prévia autorização". |
| Mesma lei, art. 12 (redação da Lei 14.790/2023) | Sem autorização: multa de até 100% do valor dos prêmios, proibição de campanhas por até 2 anos, advertência. |

**Conclusão técnica.** O modelo "qualquer criador abre uma rifa paga" não é lícito no Brasil.
Os caminhos possíveis, todos a validar com advogado(a):

1. **Filantrópico autorizado** — só entidades beneficentes/OSCs com autorização prévia do
   sorteio. É o caminho que o código passa a exigir (ver `DECISIONS.md`, D-02).
2. **Filantropia premiável** (título de capitalização, SUSEP) — operada em parceria com uma
   sociedade de capitalização autorizada. Exige contrato e integração que não existem.
3. **Promoção comercial** autorizada pela SPA/MF — distribuição *gratuita* de prêmios; não é
   venda de número e não se encaixa no produto atual.

Fora disso, ativar pagamento real expõe os organizadores **e a plataforma intermediadora**.

## 2. Políticas dos gateways

| Provedor | Situação para rifa | Evidência |
|---|---|---|
| **Stripe** (integrado, desligado) | "Lotteries" e sorteios com prêmio são **proibidos**. "Charity sweepstakes and raffles for the explicit purpose of fundraising" é **restrito**, marcado como suportado no Brasil — exige aprovação escrita. "Payment facilitation and aggregation" também é restrito. | [Lista de negócios restritos](https://stripe.com/en-br/legal/restricted-businesses) |
| **Mercado Pago** (integrado, desligado) | **Não confirmado.** As páginas dos Termos responderam 403. Os termos de desenvolvedor mandam respeitar os Termos gerais e a lei. | [Termos para desenvolvedores](https://www.mercadopago.com.br/developers/pt/docs/resources/legal/terms-and-conditions) |
| **Asaas** (usado pela Dropmai) | **Não confirmado.** A página de termos exige login. Uma cópia de terceiros cita apostas/jogos como atividade que a empresa pode recusar. | verificar com o comercial |
| **Pagar.me** | **Não confirmado.** O PDF dos termos não pôde ser lido. | verificar com o comercial |

Split disponível **não** significa que sorteio é aceito. Antes de qualquer cobrança real é
preciso aprovação **por escrito** do provedor, descrevendo: entidade beneficente, número da
autorização, fluxo de dinheiro e taxa da plataforma.

## 3. Referência Dropmai (lida, não modificada)

O que a Dropmai faz (`dropmai-backend/src/{payouts,orders,billing}`):

- subconta Asaas por vendedor (`POST /accounts`) com KYC no próprio provedor;
- cobrança com `split` (`walletId` do vendedor, valor fixo); a taxa da plataforma é o resto;
- taxa em pontos-base + fixo por plano, com piso acima do custo do gateway;
- **quando a subconta não está aprovada, o dinheiro entra na conta da plataforma** e o repasse
  é manual após `PAYOUT_HOLD_DAYS` (padrão 7).

O que aproveitar: subconta + split + taxa com piso + evento de webhook persistido e único.
O que **não** copiar: o repasse manual. Ele é custódia de recursos de terceiros, justamente o
que o modelo pretendido quer evitar. Regra para o Clube da Rifa: **sem recebedor aprovado,
não há cobrança** (o código atual já falha com `PAYMENTS_NOT_CONFIGURED`).

## 4. O que o Clube da Rifa já implementa

| Requisito | Mercado Pago (OAuth) | Stripe Connect |
|---|---|---|
| Cadastro/verificação do recebedor | conta do próprio criador, via OAuth + PKCE; tokens cifrados | onboarding hospedado; só cobra com `charges_enabled` |
| Taxa da plataforma | **não há** (100% vai ao criador) | `application_fee` por plano, congelada no pagamento |
| Custódia | nenhuma | destination charge: a plataforma é a comerciante e o saldo transita pela Stripe da plataforma |
| Confirmação de pagamento | webhook assinado + consulta à API; só `app.settle_order_paid` grava PAGO | idem |
| Duplicidade | chave de idempotência = pedido; transição com linha travada | idem + lease de evento |
| Conciliação | jobs do worker; `payment_reconciliation_issues` | idem, inclui `REFUND_FAILED` |
| Estorno | **manual** (alerta no painel) | automático quando os números já têm dono |
| Chargeback | não tratado | divergência aberta quando a Stripe marca estornado |
| Auditoria | `audit_events` imutável (gatilho no banco) | idem |

### Lacunas (não existem em nenhum provedor)

- Saldos disponível/pendente/bloqueado, extrato e solicitação de repasse no painel do criador.
  Com split direto, saldo e repasse ficam no provedor; o painel deve **ler e exibir**, não
  manter um livro-caixa próprio.
- Cancelamento de sorteio com reembolso em lote (bloqueado de propósito, RN22).
- Tratamento de disputa/chargeback do Mercado Pago.
- Antifraude além dos limites de frequência (ver `ROADMAP.md`).

## 5. Arquitetura alvo

```
Comprador ──PIX──> Provedor (subconta do ORGANIZADOR, split)
                      ├─> líquido: saldo do organizador (saque/liquidação pelo provedor)
                      └─> taxa: conta da plataforma
Provedor ──webhook assinado──> API ──consulta──> Provedor ──> app.apply_psp_payment
```

Princípios: a plataforma nunca guarda dinheiro de terceiros; nenhum pedido vira PAGO por
corpo de webhook; sem autorização legal verificada o sorteio não vende; sem aprovação escrita
do provedor, `PSP_PROVIDER=none` e `CONNECT_ENABLED=false`.

**Provedor recomendado a consultar primeiro: Asaas** (split e subconta nativos para PIX,
mesma base da Dropmai), condicionado à resposta escrita sobre rifa filantrópica. Alternativa:
Mercado Pago marketplace, que já está integrado, com `application_fee`. Não recomendo
Stripe Connect destination charge para este modelo: além da restrição, o dinheiro transita
pela conta da plataforma. A integração Asaas **não** foi iniciada.

## 6. Homologação em sandbox — roteiro (depende de credenciais)

1. Criar aplicação de teste no provedor e definir as variáveis só no ambiente de homologação.
2. Conectar um recebedor de teste; conferir que sem recebedor o checkout recusa.
3. Cobrança paga, expirada, valor divergente, webhook repetido, webhook com assinatura errada.
4. Pagamento aprovado depois de o número ter outro dono (deve abrir estorno).
5. Estorno e disputa; conciliação do dia contra o extrato do provedor.

Nada disso foi executado contra um provedor real: não há credenciais de teste neste ambiente.
A suíte automatizada usa dublês dos gateways.

## 7. Decisões que só o responsável pelo negócio pode tomar

- Qual via legal (seção 1) e quem será a entidade autorizada.
- Qual provedor, após resposta escrita.
- Percentual da taxa da plataforma e quem paga o custo do PIX.
