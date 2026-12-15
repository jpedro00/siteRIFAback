# Roadmap por prioridade

Identificadores de `AUDIT.md`. O andamento fica em `STATUS.md`.

## Críticas (impedem o lançamento)

| # | Item | Quem |
|---|---|---|
| 1 | Exigir autorização legal verificada para aprovar e vender (C1) | código |
| 2 | Conferir o resultado na fonte oficial da Caixa (C3) | código |
| 3 | Limitar reservas e cadastros por origem (C4, I2) | código |
| 4 | Trava para cobrança real sem parecer e aprovação (C2) | código |
| 5 | Parecer jurídico e definição da via legal | **responsável** |
| 6 | Aprovação escrita de um provedor de pagamento | **responsável** |

Itens 1 a 4: implementados, testados e publicados (PRs 12). Itens 5 e 6: em aberto.

## Importantes

| # | Item | Quem |
|---|---|---|
| 7 | Privacidade, termos, suporte (I3) | código + revisão jurídica |
| 8 | Cabeçalhos de segurança e proxy confiável (I5, I1) | publicado; CSP conferida nos logins de painel e admin; falta medir `TRUST_PROXY_HOPS` |
| 9 | Backup, restauração testada e monitoramento (I6, I7) | script e prova de restauração prontos (`docs/runbooks/backup.md`); falta agendar, plano do provedor e monitoramento — **responsável** |
| 10 | E-mail transacional: senha, pedido, pagamento, resultado (I4) | pagamento e resultado ao comprador prontos (`0034`, desligado até haver conta Brevo e remetente verificado); a redefinição de senha por e-mail já existe na API; ligar exige conta Brevo e remetente verificado — **responsável** |
| 11 | SEO básico (I8) | publicado (meta, robots, sitemap) |
| 12 | Verificação de identidade do criador (I9) | decisão de negócio |
| 13 | Homologação do pagamento em sandbox | **credenciais de teste** |

## Aprimoramentos

- ~~Publicar o hash do retrato antes do sorteio.~~ Feito: está no detalhe público do sorteio e na página da vitrine (contratos 0.20.0).
- ~~Rota `/entrar`~~ Feita (atalho para `/conta`, mantém `?next=`). Botões "voltar" e trilha: as telas de detalhe já têm "voltar" e os painéis têm menu lateral; sem pendência clara.
- Saldo e extrato lidos do provedor no painel do criador.
- Reduzir consultas da lista de sorteios do organizador: avaliado e não alterado (~5 consultas por sorteio na página; reescrever em lote arrisca regressão por ganho pequeno hoje). Revisar com volume real.
- Atualizar dependências maiores, uma a uma.

## Melhorias futuras

- Integração Asaas com subconta e split (após resposta escrita).
- Cancelamento de sorteio com reembolso em lote.
- Antifraude além de limite por IP (CAPTCHA, telefone verificado).
- Armazenamento de mídia e fotos da entrega.
- Filantropia premiável com sociedade de capitalização.
