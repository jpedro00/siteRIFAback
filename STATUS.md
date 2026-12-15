# Status e ponto de retomada — 2026-12-15

**Publicado em staging/produção, mas não pronto para venda real.** O que falta para isso é decisão
e documentação do responsável (parecer, autorização, provedor) e infraestrutura
(`LAUNCH_CHECKLIST.md`).

## Em produção agora

- API e worker no Render e frontend na Vercel, a partir da `main` (PRs 12 e 13 dos dois repositórios).
- Migrations `0033` e `0034` aplicadas no banco (SQL em `scripts/migrations-0033-0034.sql`).
- `/api/health`: `ok`, banco `up`, worker `ok`.
- Cabeçalhos de segurança na API e CSP nos três frontends; sem violações nas telas de login do
  painel e do admin e na vitrine.
- Autorização legal por sorteio, resultado conferido na Loteria Federal, limite de frequência,
  trava de cobrança real sem `PAYMENTS_LEGAL_CLEARANCE`, retrato das vendas público,
  privacidade/termos/suporte (rascunhos), sitemap e robots.

## Desligado de propósito

- Pagamentos (`PSP_PROVIDER=none`, `CONNECT_ENABLED=false`).
- E-mail (`EMAIL_PROVIDER=none`): falta conta Brevo e remetente verificado.
- Autenticador (`MFA_ENFORCEMENT=off`, decisão D-10). A senha é a única barreira das contas
  privilegiadas; religar antes de dinheiro real. Confirmar que a variável está no Render.

## Não verificado

- Nada foi testado contra provedor de pagamento real nem sandbox (não há credenciais).
- Compra de ponta a ponta, login nos painéis e carga em produção.
- Se `MFA_ENFORCEMENT=off` chegou ao Render (não há acesso ao painel).

## Retomar por aqui

1. Trocar a senha do banco no Supabase e atualizá-la no Render (foi colada no chat).
2. Conferir no Render `MFA_ENFORCEMENT`, e garantir o worker ligado o tempo todo.
3. Conta Brevo e remetente verificado; depois `EMAIL_PROVIDER=brevo` e um envio de teste.
4. Parecer jurídico e aprovação do provedor; só então credenciais de sandbox e homologação.
5. Backup agendado, monitoramento e medir `TRUST_PROXY_HOPS`.
6. Seguir `ROADMAP.md`.

## Para rodar os testes do backend

PostgreSQL 17 local e descartável na porta 55432; `DATABASE_SSL=false` e
`ADMIN_DATABASE_URL` apontando para ele. URLs `TEST_*` no `.env` (ver `.env.example`).

## Para testar no navegador sem provedores reais

`npm run build` no backend, depois `node scripts/local-browser-harness.mjs` com as três URLs
`TEST_*_DATABASE_URL` de um banco descartável; frontends com
`VITE_API_BASE_URL=http://localhost:3100`.
