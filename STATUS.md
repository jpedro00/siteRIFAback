# Status e ponto de retomada — 2026-12-14

**Não está pronto para venda real.** O que falta para isso é decisão e documentação do
responsável (parecer, autorização, provedor) e infraestrutura de produção
(`LAUNCH_CHECKLIST.md`).

## Feito nesta rodada

- Diagnóstico dos dois repositórios (`AUDIT.md`), prioridades (`ROADMAP.md`), pesquisa legal e
  de gateways (`PAYMENTS.md`).
- Autorização legal obrigatória: tabela nova (migration `0033`), rotas, bloqueio de aprovação e
  reserva, envio pelo painel e conferência pelo console.
- Resultado conferido na API oficial da Caixa.
- Limite de frequência nas rotas públicas de escrita; cabeçalhos de segurança na API.
- Trava de cobrança real em produção sem `PAYMENTS_LEGAL_CLEARANCE`.
- Vitrine: privacidade, termos, suporte (rascunhos), ícone, descrição, robots.
- Contratos compartilhados `0.19.0` nos dois repositórios.

Resultados de testes em `TEST_REPORT.md`.

Commits locais na branch `lancamento/travas-e-conformidade` dos dois repositórios.

## Não verificado

- Nada foi testado contra provedor de pagamento real nem sandbox (não há credenciais).
- Nada foi enviado ao GitHub, publicado ou aplicado no banco de staging.
- Vercel, Render e Supabase não foram acessados.

## Retomar por aqui

1. Enviar a branch dos dois repositórios e abrir os PRs (precisa de autorização).
2. Aplicar as migrations `0033` e `0034` no staging **antes** de publicar a API nova. Em staging as travas
   de autorização e de resultado oficial ligam sozinhas: sorteios ativos sem autorização
   conferida param de aceitar reserva (`REQUIRE_DRAW_AUTHORIZATION=false` desliga).
3. Medir `TRUST_PROXY_HOPS` no staging.
4. Seguir `ROADMAP.md`: backup e monitoramento, e-mail transacional, CSP dos frontends,
   fila de renovação de autorização no console, publicação do hash do retrato.

## Para rodar os testes do backend

PostgreSQL 17 local e descartável na porta 55432; `DATABASE_SSL=false` e
`ADMIN_DATABASE_URL` apontando para ele. URLs `TEST_*` no `.env` (ver `.env.example`).

## Para testar no navegador sem provedores reais

`npm run build` no backend, depois `node scripts/local-browser-harness.mjs` com as três URLs
`TEST_*_DATABASE_URL` de um banco descartável; frontends com
`VITE_API_BASE_URL=http://localhost:3100`.
