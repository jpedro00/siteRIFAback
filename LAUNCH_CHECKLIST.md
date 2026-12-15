# Checklist de lançamento

Só marcar o que foi feito **e conferido**. Venda real só com os blocos 1 e 2 completos.

## 1. Legal (responsável pelo negócio)

- [ ] Parecer jurídico sobre a via permitida (ver `PAYMENTS.md` §1).
- [ ] Autorização prévia por campanha e entidade beneficente habilitada, ou outra via prevista no parecer.
- [ ] Termos de uso, privacidade e suporte revisados por advogado (hoje são **rascunho**).
- [ ] CNPJ, nome do operador e e-mail de suporte reais nos frontends: `VITE_OPERATOR_NAME`, `VITE_OPERATOR_CNPJ`, `VITE_SUPPORT_EMAIL`.
- [ ] Responsável por pedidos de titulares (LGPD) e prazo de resposta definidos.

## 2. Pagamento (responsável + código)

- [ ] Aprovação **escrita** do provedor para o ramo de rifa beneficente.
- [ ] Homologação em sandbox: cadastro do recebedor, cobrança, webhook, duplicidade, estorno, contestação, conciliação.
- [ ] `PAYMENTS_LEGAL_CLEARANCE` preenchida com a referência do parecer (sem ela, API e worker não sobem com cobrança ligada em produção).

## 3. Infraestrutura de produção

- [ ] Banco de produção separado do de staging, com backup automático.
- [ ] Restauração de backup **testada** em um banco vazio (script pronto: `docs/runbooks/backup.md`; falta rodar contra o banco real).
- [ ] Migrations até `0034` aplicadas com o papel dono; `npm run queue:install`.
- [ ] Papéis `app_user` e `app_worker` com senhas novas (a senha do banco que passou pelo chat deve ser trocada).
- [ ] `MFA_ENCRYPTION_KEY` e `PAYMENT_CREDENTIALS_KEY` distintas, geradas para produção e guardadas fora do provedor.
- [ ] API e worker em plano que não hiberna.
- [ ] Domínio próprio: `painel.`, `api.` e subdomínios de comunidade; `SESSION_COOKIE_SAMESITE=lax`; `TENANT_HEADER_ENABLED` desligado.
- [ ] `TRUST_PROXY_HOPS` medido no ambiente real (ver `DECISIONS.md` D-05): o IP registrado tem de ser o do visitante, não o do proxy.
- [ ] `REQUIRE_DRAW_AUTHORIZATION` e `RESULT_VERIFICATION=official` ligados (padrão em produção) e acesso de saída à API da Caixa conferido a partir do servidor.

## 4. Operação

- [ ] Monitor externo em `/api/health` com alerta (inclui `degraded` do worker).
- [ ] Coleta de erros (ex.: Sentry) e retenção de logs.
- [ ] E-mail transacional: conta Brevo, remetente verificado, `EMAIL_PROVIDER=brevo` no worker e um envio de teste. A redefinição de senha da API usa as mesmas variáveis (`EMAIL_PROVIDER`, `BREVO_API_KEY`, `EMAIL_FROM_ADDRESS`) e também precisa estar ligada.
- [ ] Primeiro Super Admin e revisor de compliance criados, com MFA.
- [ ] Plano de incidente: como pausar um sorteio, desligar cobrança, avisar participantes.
- [ ] Procedimento para renovar autorização de sorteio **já publicado** (hoje a conferência da renovação é só pela API; a fila do console lista apenas sorteios em revisão).

## 5. Verificação final, em homologação

- [ ] CI verde nos dois repositórios.
- [ ] Fluxo completo: criar sorteio → enviar autorização → conferir → aprovar → reservar → pagar (sandbox) → apurar → entregar.
- [ ] Teste em celular real e navegadores principais.
- [ ] Teste de carga da reserva de números.
- [ ] Revisão de segurança independente.
