# Relatório de testes — 2026-12-15

Ambiente: Windows 11, Node local, PostgreSQL 17 descartável. Nenhum provedor real foi usado.

## Automatizados

| Repositório | Verificação | Antes das mudanças | Depois |
|---|---|---|---|
| Backend | contratos, lint, typecheck | ok | ok |
| Backend | testes (`vitest run`) | 1358 / 1358 | **1379 / 1379** |
| Frontend | contratos, lint, typecheck, build dos 3 apps | não executado | ok |
| Frontend | testes | não executado | **344 / 344** |

Os 11 testes novos do backend estão em `apps/api/tests/launch-guards.test.ts`: configuração por
ambiente, trava de cobrança, limite de frequência, leitura e regras da Loteria Federal
(com fonte simulada), autorização (inclusive o banco impedindo a autoverificação), resultado
recusado quando inventado, reserva em laço e cabeçalhos.

A API da Caixa foi consultada manualmente uma vez para conferir o formato da resposta; os testes
automatizados não dependem dela.

## No navegador (bancada local: API real, provedores em memória, travas ligadas)

| Passo | Resultado |
|---|---|
| Login do organizador com duas etapas | ok |
| Envio da autorização pelo painel | ok |
| Envio para revisão (validações de prêmio, regulamento e data) | ok |
| Organizador tentando abrir o console | acesso negado, como esperado |
| Console: aprovar desativado até verificar; verificar; aprovar | ok |
| Vitrine em 375 px: vendas abertas, 5 números, reserva, tela de compra | ok |
| Privacidade, termos e rodapé em 375 px, sem rolagem lateral | ok |

A publicação do resultado **não** foi percorrida no navegador (coberta só por teste de API).
O pedido e o PIX não foram percorridos.

Defeitos antigos encontrados e corrigidos: o painel mostrava "Sorteio não encontrado" no
rascunho; o ícone da data de apuração ficava em linha separada.

## Dependências (`npm audit`)

| Onde | Situação |
|---|---|
| Produção, backend e frontend | 1 alerta alto: `zod` 3.x (aceito, `DECISIONS.md` D-08) |
| Ferramentas de desenvolvimento | alertas de `vitest`/`tinypool`, correção exige Vitest 5 |

Corrigidos nesta rodada: `body-parser`, `qs`, `react-router`.

## Não testado

Sandbox de pagamento, carga, navegadores além do usado na bancada, leitor de tela e restauração
de backup contra o banco real.

## Em produção (leitura apenas)

Health `ok`; cabeçalhos de segurança; CSP sem violações em vitrine, `/painel/` e `/admin/`;
termos, privacidade, suporte, cadastro e sitemap respondem 200. Login e compra não foram
exercitados em produção.
