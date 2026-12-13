# Mapa de Aritmética Monetária em Centavos (`src/lib/money.ts`)

Conforme `docs/adendo-prompt-banco.md` (Seção 1), o banco de dados no Supabase usa `numeric(14,2)` (que já é exato) e **não será migrado para centavos no banco**. Este documento registra como a aritmética monetária está organizada no código TypeScript para evitar imprecisões de ponto flutuante (`number` IEEE-754).

---

## 1. Já opera em centavos inteiros no código (`src/lib/money.ts`)

Todo o processamento financeiro do frontend (exceto a área de Enxoval, mantida intocada) já soma, subtrai, divide e compara em **centavos inteiros** (`toCents`, `toReais`, `sumCents`, `sumReais`, `splitCents`):

- **Utilitário central**: `src/lib/money.ts` (`toCents`, `toReais`, `sumCents`, `sumReais`, `splitCents`).
- **Leitor de extratos (`src/lib/statements/`)**: parsers (`itau`, `inter`, `ofx`, `csv`, `xlsx`, `genericText`), validação (`shared/validate.ts`), reconciliação de fatura (`cardReconciliation.ts`), `importHash.ts` e revisão (`importReview.ts`) operam nativamente em centavos inteiros, convertendo para reais apenas na borda via `toReais()` em `toTransactions.ts` e `importReview.ts`.
- **Compras no crédito e parcelas (`src/lib/creditPurchases.ts`)**: `gerarLancamentosCompraCredito` (`splitCents`) e `conferirFaturaCiclo` (`sumCents`).
- **Orçamentos por categoria (`src/lib/budgets.ts`)**: `normalizeBudget`, `somarLimitesParaVisao`, `sugerirDivisaoMetade` e `calcularGastoCategoriaPorVisao`.
- **Saldos de fechamento (`src/lib/saldosFechamento.ts`)**: `somarSaldos` usa `sumReais`.
- **Ciclo de cartão (`src/types.ts`)**: `calcularCicloCartao` soma `toCents(t.valor)` via `sumCents`.
- **Store principal (`src/hooks/useFinanceStore.ts`)**: `resumoMes`, `resumoPorPessoa`, `dadosPoupancaGlobal`, `aportarMetaIndividual` e parcelamento no modal genérico usam centavos inteiros.
- **Telas e relatórios**:
  - `src/views/HomeView.tsx` (`gastosPorCategoria`)
  - `src/views/ExtratoView.tsx` (filtro `valor:>` e `resumoFiltrado`)
  - `src/views/AbaAnalise.tsx` (`totalDespesasMes`, `gastosPorCategoria`, `evolucaoMeses`, `economiaPeriodo`, `gastosPorDia`, `top5Gastos`, `contaVsCartao`, `resumoPorPessoa`, `previsaoFuturo`, `mediaDiaria`)
  - `src/views/MetasView.tsx` (`metasFiltradas`, progresso e `faltam` em `SavingsGoal`)
  - `src/views/AbaObservacoes.tsx` (`valorPendente`)
  - `src/components/ExportadorRelatorio.tsx` (`calcularResumo`)

---

## 2. Locais mantidos em decimal (por regra de escopo / borda do banco)

- **`src/views/AbaEnxoval.tsx`** *(intocada conforme regra inegociável — não alterada)*:
  - Linhas `87`, `90`, `390`, `392` (`i.valor * (i.quantidade || 1)`).
- **Borda de serialização (`src/lib/supabaseMappers.ts` e `src/types.ts`)**:
  - Os campos em `Transaction`, `CreditCard`, `SavingsGoal`, `CategoryBudget`, `SaldoFinalBancoMes` e `ObservacaoMes` trafegam em reais (`number`) compatíveis diretamente com `numeric(14,2)` no Postgres.
