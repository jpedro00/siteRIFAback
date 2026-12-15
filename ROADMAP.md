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

Itens 1 a 4: implementados e testados localmente (ainda não publicados). Itens 5 e 6: em aberto.

## Importantes

| # | Item | Quem |
|---|---|---|
| 7 | Privacidade, termos, suporte (I3) | código + revisão jurídica |
| 8 | Cabeçalhos de segurança e proxy confiável (I5, I1) | código + medição em homologação |
| 9 | Backup, restauração testada e monitoramento (I6, I7) | script e prova de restauração prontos (`docs/runbooks/backup.md`); falta agendar, plano do provedor e monitoramento — **responsável** |
| 10 | E-mail transacional: senha, pedido, pagamento, resultado (I4) | pagamento e resultado ao comprador prontos (`0034`, desligado até haver conta Brevo e remetente verificado); falta a redefinição de senha por e-mail — **responsável** (conta Brevo) |
| 11 | SEO básico (I8) | código |
| 12 | Verificação de identidade do criador (I9) | decisão de negócio |
| 13 | Homologação do pagamento em sandbox | **credenciais de teste** |

## Aprimoramentos

- Publicar o hash do retrato antes do sorteio.
- Rota `/entrar`, botões "voltar", trilha nos painéis.
- Saldo e extrato lidos do provedor no painel do criador.
- Reduzir consultas da lista de sorteios do organizador.
- Atualizar dependências maiores, uma a uma.

## Melhorias futuras

- Integração Asaas com subconta e split (após resposta escrita).
- Cancelamento de sorteio com reembolso em lote.
- Antifraude além de limite por IP (CAPTCHA, telefone verificado).
- Armazenamento de mídia e fotos da entrega.
- Filantropia premiável com sociedade de capitalização.
