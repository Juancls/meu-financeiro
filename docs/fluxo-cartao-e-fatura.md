# Fluxo de Cartão de Crédito, Parcelas e Pagamento de Fatura

Este documento descreve como compras no cartão de crédito entram no app, como a conferência de fatura funciona e como o pagamento da fatura no extrato bancário é reconciliado **sem contar gastos duas vezes** e **sem perder compras não lançadas**.

---

## 1. Lançamento manual de compras no crédito (`ModalCompraCredito.tsx` + `src/lib/creditPurchases.ts`)

Como não há leitor de fatura PDF (sem fixtures de fatura), compras no cartão são registradas manualmente pelo botão rápido **"+ Crédito"** (disponível na Home e no Extrato):

- **Campos otimizados para celular**: valor com teclado numérico (`inputMode="decimal"`), alternância **Valor total** vs **Valor da parcela**, chips de parcelas (`1x`, `2x`, `3x`, `6x`, `10x`, `12x` ou `1–48`), data da compra (padrão hoje), cartão (padrão favorito), responsável (padrão filtro global) e categoria com sugestão automática pelas regras da Fase 7.
- **Botão "Salvar e adicionar outra"**: grava a compra e limpa apenas descrição/valor, mantendo cartão, responsável e data para lançar várias compras em sequência.

### Geração de parcelas em centavos inteiros

- `gerarParcelasCompraCredito()` usa `splitCents()` (`src/lib/money.ts`):
  - **Modo "Valor total"**: divide o total em centavos inteiros. Se houver resto, os centavos extras vão para as primeiras parcelas (ex.: `R$ 100,00` em `3x` gera `R$ 33,34`, `R$ 33,33`, `R$ 33,33` — soma exata `R$ 100,00`).
  - **Modo "Valor da parcela"**: repete o valor exato da parcela em todos os meses.
- **Datas e marcação**:
  - Cada parcela `i` avança `i - 1` meses mantendo o dia (com clamp para fim de mês: `31/01` -> `28/02`, `31/03`).
  - Todas as parcelas compartilham a coluna **`grupo_compra_id`** (`grupoCompraId`), além de gravarem **`cartao_id`**, **`parcela_numero`**, **`parcela_total`**, `origem = 'manual'`, e manterem `parcelaInfo = "i/N"` e a tag `#cartao:<nome>` para compatibilidade. Lançamentos legados com tag `#compra:<id>` continuam sendo agrupados via `obterGrupoCompraId`.
- **Edição e exclusão por escopo**:
  - Ao editar ou excluir uma parcela que pertence a um grupo (`grupoCompraId` ou `#compra:<id>` legado), o app pergunta o escopo: **Só esta parcela**, **Esta e as seguintes** ou **Todas as parcelas** (`montarTransacoesEditadasPorEscopo` / `selecionarIdsPorEscopo`).

---

## 2. Conferência pelo total da fatura fechada (`AbaAnalise.tsx` → aba Cartões)

Sem precisar de PDF de fatura, o casal pode conferir se todas as compras do ciclo fechado foram lançadas:

1. Cada cartão possui `dia_fechamento` e `dia_vencimento` persistidos na tabela `cartoes` (`ModalCartoes.tsx`).
2. Para o ciclo fechado anterior (`calcularCicloFechadoAnterior`), o app soma todas as despesas lançadas naquele cartão dentro do período (`lancadoCents`), preferindo `cartao_id` e fazendo fallback para a tag `#cartao:<nome>`.
3. O usuário informa o **total real da fatura**, persistido na tabela **`fatura_totais`** (`cartao_id, ciclo_fim, total`) + cache em `localStorage`.
4. `conferirFaturaCiclo()` calcula em centavos:
   - **Conferido**: diferença `0` (lançamentos batem com a fatura).
   - **Falta lançar `R$ X`**: `totalFaturaCents > lancadoCents` (com atalho para lançar compra).
   - **Lançado acima da fatura em `R$ X`**: `lancadoCents > totalFaturaCents` (indica possível duplicata ou estorno não lançado).

---

## 3. Pagamento da fatura sem contagem dupla (`src/lib/statements/cardReconciliation.ts`)

Quando o extrato da **conta bancária** é importado, o pagamento da fatura aparece como saída de conta (ex.: `FATURA PAGA ...`, `PAGAMENTO DE FATURA ...`, `DÉBITO AUTOMÁTICO - FATURA ...`, `Pagamento efetuado: "Pagamento fatura cartao Inter"`).

Se essa linha for importada cegamente como despesa **junto** com as compras individuais do cartão, o mesmo dinheiro é contado duas vezes. Por outro lado, se for ignorada quando o casal não lançou as compras do cartão, os gastos desaparecem.

O reconciliador (`reconcileInvoicePayments`) calcula a cobertura do ciclo correspondente em centavos inteiros — usando tolerância configurável `CARD_COVERAGE_TOLERANCE` (`1%` ou `R$ 1,00`, o que for maior) — grava **`cartao_id`**, **`ciclo_fatura`**, `descricao_original`, `origem = 'importacao_extrato'` e **`import_hash`** no lançamento de pagamento (permitindo associar pagamento ↔ ciclo diretamente sem recalcular) e trata todos os cenários abaixo:

| Cenário | Situação detectada | Comportamento na revisão |
|---|---|---|
| **A — Cobertura total (~100%)** | Soma das compras lançadas no ciclo bate com o pagamento da fatura (dentro da tolerância). | Sugere marcar como **transferência interna** (`tipo: 'transferencia'`, categoria `Pagamento de Fatura Própria`), evitando contagem dupla. |
| **B — Sem compras lançadas (0%)** | Nenhuma compra foi lançada no cartão naquele ciclo. | **Não marca como transferência.** Mantém como **despesa** na categoria `Cartão (não detalhado)` para não perder o gasto, com aviso explicando que poderá ser convertido em transferência se detalhar as compras depois. |
| **C — Cobertura parcial (0% < cobertura < ~100%)** | Parte das compras foi lançada, mas falta `diferença` para alcançar o pagamento. | **Nunca converte sozinho.** Mostra o resumo (`Pago R$ X · Lançado R$ Y · Falta R$ Z`) e exige escolha explícita entre: **(a)** marcar como transferência interna e completar compras depois; **(b)** lançar apenas a diferença (`R$ Z`) como `Cartão (não detalhado)` e marcar o pagamento como transferência; **(c)** manter o pagamento inteiro como despesa. |
| **D — Pagamento menor que o total da fatura (parcial/rotativo)** | Existe `FaturaCartaoTotal` informado maior que o valor pago (ex.: débito automático parcial ou pagamento mínimo). | Alerta explícito de **pagamento parcial** e comparação contra o total da fatura (além do valor pago); nunca converte automaticamente sem confirmação. |
| **E — Lançamentos excedem o pagamento** | Compras lançadas no ciclo somam mais do que o pagamento da fatura (acima da tolerância). | Avisa do excesso (possível estorno, compra no ciclo seguinte ou duplicata) e oferece escolha manual sem conversão automática. |
| **F — Mais de um cartão compatível (ambiguidade)** | O casal tem 2+ cartões e a descrição do extrato não identifica qual foi pago. | Pede ao usuário escolher qual cartão corresponde àquele pagamento antes de recalcular a cobertura e liberar a decisão. |
| **G — Ordem inversa / despesa antiga duplicada** | **G1**: ao importar o extrato, já existe uma despesa manual antiga com o mesmo valor em até ±7 dias (`DUPLICATE_EXPENSE_WINDOW_DAYS`). **G2**: o pagamento da fatura já foi importado antes como despesa `Cartão (não detalhado)` e o usuário lança as compras do cartão depois. | **G1**: destaca a despesa antiga na revisão para evitar duplicata. **G2**: na aba **Análise → Cartões**, `detectPaidAsExpenseForCycle` exibe alerta com botão **"Converter pagamento em transferência interna"** (`converterPagamentoFaturaParaTransferencia`), eliminando a contagem dupla retroativamente. |
