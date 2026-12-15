# Diagnóstico do projeto — 2026-12-14

Cobre os dois repositórios: este (API, worker, banco, contratos) e o frontend
(`siteRIFAfront`: vitrine, painel do organizador, console da plataforma).

**Método:** leitura do código e das migrations dos caminhos críticos, execução dos testes e
pesquisa nas fontes oficiais. Não houve acesso a Vercel, Render, Supabase ou provedores de
pagamento: nada sobre o ambiente publicado está verificado aqui.

## Resumo

A base técnica é boa: isolamento por comunidade com RLS, transição para PAGO só no banco,
confirmação por consulta ao provedor, auditoria imutável, outbox e mais de mil testes. O que
impede o lançamento é principalmente **jurídico, de integridade do resultado e de abuso**.

## Funcionalidades

| Área | Estado | Observação |
|---|---|---|
| Cadastro, login, sessão, MFA | Concluída | Limite por origem só em login e recuperação |
| Recuperação de senha | Incompleta | Depende de provedor de e-mail (`EMAIL_PROVIDER=none` por padrão) |
| Criação de comunidade e marca | Concluída | |
| Criação e revisão de sorteio | Concluída | Sem controle de autorização legal |
| Reserva e pedido | Concluída | Sem proteção contra abuso |
| PIX (Mercado Pago / Stripe) | Implementada, **não validada com provedor real** | Desligada |
| Fechamento e resultado | Concluída | Número sorteado não era conferido |
| Entrega do prêmio | Parcial | Sem fotos/armazenamento |
| Equipe e permissões | Concluída | |
| Painel da plataforma | Concluída | |
| Relatórios financeiros | Parcial | Há conciliação; não há saldo, extrato nem repasse |
| Notificações ao comprador | **Inexistente** | Nenhum e-mail/WhatsApp de pedido, pagamento ou resultado |
| Termos, privacidade, LGPD | **Inexistente** na plataforma | Só páginas que cada comunidade escreve |
| Suporte | Inexistente | |
| Cancelamento com reembolso | Inexistente | Bloqueado de propósito (RN22) |
| Assinatura da plataforma (Stripe Billing) | Implementada, desligada | |

## Situação após as correções (2026-12-14)

A tabela acima e os itens abaixo descrevem o projeto **como foi encontrado**.

| Item | Situação |
|---|---|
| C1 | Trava implementada (D-02). A regularidade em si continua pendente do parecer |
| C2 | Trava implementada (D-03). Falta a aprovação de um provedor |
| C3 | Corrigido com conferência na Caixa (D-04) |
| C4, I2 | Mitigado com limite por IP (D-05); não impede ataque distribuído |
| I1 | Configurável (`TRUST_PROXY_HOPS`); falta medir em homologação |
| I3 | Páginas criadas como rascunho; falta revisão jurídica e dados do operador |
| I5 | Cabeçalhos na API e Content-Security-Policy nos três frontends |
| I8 | Descrição, Open Graph, ícone e robots na vitrine; painéis com `noindex` |
| I4 | Parcial: e-mail de pagamento e resultado implementado e desligado; falta ligar a conta Brevo (a redefinição de senha da API usa a mesma) |
| I6 | Script de backup e prova de restauração; falta agendar e o plano do provedor |
| I7, I9, I10 | Pendentes (ver `ROADMAP.md`) |

## Críticas

- **C1 · Legalidade.** Rifa paga é proibida salvo entidade beneficente autorizada, e a
  plataforma deixa qualquer criador vender (`PAYMENTS.md` §1).
- **C2 · Política dos gateways.** Stripe proíbe loterias; os demais não confirmaram. Nenhum
  provedor está aprovado para este uso (§2).
- **C3 · Resultado manipulável.** `publishResult`/`correctResult` aceitam qualquer número
  digitado pelo organizador, que conhece os números pagos. A correção permite trocar o
  contemplado depois.
- **C4 · Esgotamento da grade.** Reserva pública sem limite: um visitante pode segurar todos
  os números em laço, renovando a cada 30 minutos.

## Importantes

- **I1** · `trust proxy 1` atrás de Vercel → Render: `req.ip` pode ser o IP do proxy, fazendo
  o bloqueio de login atingir todos os visitantes. Precisa ser medido em homologação.
- **I2** · Cadastro e criação de comunidade sem limite de frequência (custo de `scrypt`).
- **I3** · Sem política de privacidade, termos da plataforma, canal do titular (LGPD).
- **I4** · Comprador não recebe nenhuma confirmação; sem conta, perde o link do pedido.
- **I5** · API sem cabeçalhos de segurança; frontend sem Content-Security-Policy.
- **I6** · Sem backup: o banco em uso (plano gratuito) não tem cópia automática.
- **I7** · Sem monitoramento de erros nem alerta; worker no Render dorme quando ocioso.
- **I8** · SEO quase ausente (sem descrição, ícone, Open Graph, robots).
- **I9** · Criadores não passam por verificação de identidade (nome/documento).
- **I10** · Estorno do Mercado Pago é manual e sem tratamento de disputa.

## Aprimoramentos

- `listOrganizerDraws` faz várias consultas por sorteio (N+1) num único cliente.
- Login em três telas separadas; não há rota `/entrar`.
- Faltam "voltar" e trilha em telas internas.
- Hash do retrato das vendas não é publicado antes do sorteio.
- Dependências com versões maiores disponíveis (ver `TEST_REPORT.md`).
- Documentos soltos na pasta agregadora (`*.sql`, `corte-banco-rifas.ps1`, `*.zip`) fora do
  controle de versão.

## Arquitetura, desempenho, escala

- Monólito modular + worker: adequado ao porte.
- Estado em memória (throttle de login, limite de frequência) vale por instância.
- A vitrine consulta a grade a cada 3 s com ETag: aceitável agora, revisar com audiência alta.
- Render e Supabase em planos gratuitos/iniciais são o limite prático de escala.

## Dados simulados

Não encontrei dados simulados nas telas. Há dublês de gateway usados só em testes e a rota
`dev-confirm`, restrita a `development`/`test`.
