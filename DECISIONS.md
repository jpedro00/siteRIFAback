# Decisões técnicas

Formato: decisão, motivo, como reverter. Decisões anteriores estão em `docs/decisions/`.

## D-01 · Os documentos de lançamento ficam neste repositório (2026-12-14)
O produto tem dois repositórios e a pasta que os agrupa não é versionada. `AUDIT`, `ROADMAP`,
`STATUS`, `DECISIONS`, `PAYMENTS`, `LAUNCH_CHECKLIST` e `TEST_REPORT` cobrem os dois e ficam
aqui, que é a fonte dos contratos. **Reverter:** mover os arquivos.

## D-02 · Sorteio só vende com autorização legal conferida
Rifa é proibida no Brasil salvo a de entidade beneficente autorizada (`PAYMENTS.md` §1). O
organizador registra a autorização (entidade, CNPJ, órgão, número, validade, documento) e a
plataforma a confere. Sem autorização VERIFICADA e vigente, o sorteio não é aprovado nem
aceita reserva. Controlado por `REQUIRE_DRAW_AUTHORIZATION` (padrão: ligado em `staging` e
`production`; desligado em `development` e `test`, para dados fictícios).
**Reverter:** `REQUIRE_DRAW_AUTHORIZATION=false` — só com parecer jurídico que o sustente.

## D-03 · Trava jurídica para cobrança real
Com `NODE_ENV=production`, ligar `PSP_PROVIDER` ou `CONNECT_ENABLED` exige
`PAYMENTS_LEGAL_CLEARANCE` (referência do parecer e da aprovação do provedor). A API e o
worker recusam subir sem ela. É um freio contra ativação por engano, não uma validação
jurídica.

## D-04 · Resultado conferido na API oficial da Caixa
O número digitado pelo organizador deixava o ganhador ao critério dele. Com
`RESULT_VERIFICATION=official` (padrão em `staging`/`production`), vale o 1º prêmio do
primeiro concurso da Federal cuja extração seja posterior ao retrato das vendas e a partir da
data do sorteio. A mesma regra vale para correções. Falha fechada se a API estiver fora.
**Reverter:** `RESULT_VERIFICATION=manual`.

## D-05 · Limite de frequência em memória
Rotas públicas de escrita ganham teto por IP, sem dependência nova. Vale por instância; com
mais de uma instância da API o contador precisa ser compartilhado. `TRUST_PROXY_HOPS`
(padrão 1) define quantos proxies são confiáveis; atrás de Vercel → Render o valor correto
precisa ser medido em homologação, senão todos os visitantes dividem o mesmo IP.

## D-06 · Sem custódia na plataforma
Não implementar repasse manual no modelo da Dropmai. Recebedor não aprovado = sem cobrança
(`PAYMENTS.md` §3).

## D-07 · Provedor de pagamento não é trocado agora
Nenhum provedor foi confirmado por escrito para rifa filantrópica. Integrar um terceiro
antes da resposta seria trabalho descartável.

## D-08 · Aviso do `zod` aceito por ora
`npm audit` aponta o `zod` 3.x; a correção só existe na versão 4, que muda a API usada em
todos os contratos dos dois repositórios. O corpo das requisições é limitado a 1 MB, o que
reduz o efeito. Migrar em tarefa própria, com a suíte como rede.

## D-09 · React Router 7 nos três frontends
O 6.x tem alerta alto de redirecionamento aberto sem correção na mesma série. As telas usam só
o modo declarativo; lint, typecheck, 344 testes e build passaram com o 7.18.7.
**Reverter:** voltar `react-router-dom` para `^6` nos três `package.json`.

Ficam em aberto os alertas das ferramentas de desenvolvimento (`vitest`/`tinypool`, correção só
no Vitest 5): não vão para o servidor nem para o navegador.

## D-10 · Autenticador (MFA) desligado por configuracao

- **Decisao (dono do produto):** desativar por enquanto a exigencia do autenticador (RN12).
- **Como:** `MFA_ENFORCEMENT=off` na API. O login nao pede codigo e nenhuma rota privilegiada exige o fator. O padrao do codigo continua `on`. Os fatores ja cadastrados ficam guardados e voltam a valer ao religar.
- **Risco aceito:** com isso, a senha e a unica barreira de contas de dono, financeiro e administrador da plataforma. Religar (`on`) antes de operar com dinheiro real ou de abrir a plataforma a criadores externos.
- **Cadastro so como cliente:** ja existe (`/cadastro`); quem quer criar rifas segue por `/quero-criar-rifas`.
