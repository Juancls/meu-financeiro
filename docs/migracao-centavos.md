# Mapa de Preparação para Centavos (`valor` como decimal)

Este documento lista **sem alterar** todos os pontos do aplicativo que hoje somam, subtraem, multiplicam, dividem ou comparam `valor` (e campos monetários correlatos) como número decimal em reais (`number` IEEE-754), além do que já foi preparado para centavos inteiros.

O objetivo é servir como checklist para uma migração futura do banco (Supabase) e do domínio para centavos inteiros sem alterar o schema agora.

---

## 1. O que JÁ usa centavos inteiros (`src/lib/money.ts`)

Utilitário central criado em `src/lib/money.ts` (`toCents`, `toReais`, `sumCents`, `splitCents`):

- **Leitor de extratos (`src/lib/statements/`)**: todos os parsers (`itau`, `inter`, `ofx`, `csv`, `xlsx`, `genericText`), validação (`shared/validate.ts`), reconciliação de fatura (`cardReconciliation.ts`) e revisão de importação (`importReview.ts`) operam em centavos inteiros (`amountCents`, `closingBalanceCents`). A conversão para reais ocorre **somente na borda**, via `toReais()` em `src/lib/statements/toTransactions.ts`.
- **Compras no crédito e parcelas (`src/lib/creditPurchases.ts`)**: `gerarParcelasCompraCredito` divide o total em centavos inteiros com `splitCents` (ex.: `R$ 100,00 / 3` -> `33,34 + 33,33 + 33,33`), e `conferirFaturaCiclo` soma o ciclo em centavos (`sumCents`).
- **Orçamentos por categoria (`src/lib/budgets.ts`)**: `normalizeBudget`, `somarLimitesParaVisao`, `sugerirDivisaoMetade` e `calcularGastoCategoriaPorVisao` operam em centavos inteiros.
- **Saldos de fechamento (`src/lib/saldosFechamento.ts`)**: `somarSaldos` soma em centavos arredondados (`Math.round(s.saldoFinal * 100)`).
- **Parcelamento no modal genérico (`src/hooks/useFinanceStore.ts`, linhas 418–419)**: usa `splitCents(toCents(dados.valor), qtd)` ao criar lançamentos parcelados.

---

## 2. Locais que ainda somam / comparam `valor` como decimal

### 2.1. Tipos e utilitários globais
- **`src/types.ts`**
  - Linha `303`: `calcularCicloCartao` — soma `t.valor` em decimal (`.reduce((acc, t) => acc + t.valor, 0)`).

### 2.2. Store principal
- **`src/hooks/useFinanceStore.ts`**
  - Linhas `304–307` e `316`: `resumoMes` — acumula `receitas`, `despesas`, `poupadoMes`, `resgatadoMes` somando `t.valor` diretamente e calcula `saldoLivre: receitas + resgatadoMes - despesas - poupadoMes`.
  - Linha `325`: `resumoPorPessoa` — soma `t.valor` em decimal (`.reduce((acc, t) => acc + t.valor, 0)`).
  - Linhas `343`, `346` e `352`: `dadosPoupancaGlobal` — soma `totalGuardado` e `totalRetirado` com `t.valor` e subtrai `totalGuardado - totalRetirado`.
  - Linha `766`: `aportarMetaIndividual` — soma `alvo.guardado + valorAporte` com `.toFixed(2)`.

### 2.3. Views (telas e dashboards)
- **`src/views/HomeView.tsx`**
  - Linhas `119–124`: `gastosPorCategoria` — acumula `mapa[t.categoria] += t.valor` e arredonda com `.toFixed(2)`.
  - Linha `136`: `usoOrcamento = resumoMes.despesas / orcamentoTotalMes` (divisão decimal usada em `>= BUDGET_ALERT_RATIO`).
  - Linhas `335`, `344`, `475`: cálculos percentuais usando `total` / `resumoMes.despesas` / `p.valor`.
- **`src/views/ExtratoView.tsx`**
  - Linha `117`: filtro de valor mínimo `t.valor <= minValor` (comparação decimal).
  - Linhas `133–135`: resumo da lista filtrada (`entradas += t.valor`, `gastos += t.valor`, `poupanca += t.valor`).
- **`src/views/AbaAnalise.tsx`**
  - Linha `105`: `totalDespesasMes` — `.reduce((acc, t) => acc + t.valor, 0)`.
  - Linha `114`: `gastosPorCategoria` — `mapa[t.categoria] += t.valor`.
  - Linhas `150–158`: série histórica de 6 meses — soma `Entradas`, `Gastos`, `Guardado` com `+= t.valor` e `.toFixed(2)`.
  - Linha `181`: gasto diário do mês — `mapa[dia] += t.valor`.
  - Linha `194`: ordenação Top 5 gastos — `.sort((a, b) => b.valor - a.valor)`.
  - Linhas `205–206`: `contaVsCartao` — acumula `cartao += t.valor` / `conta += t.valor`.
  - Linhas `217`, `220`: `resumoPorPessoa` (`p1` e `p2`) — `.reduce((a, t) => a + t.valor, 0)`.
  - Linha `244`: `gastosPorCartao` — `itens.reduce((a, t) => a + t.valor, 0)` com `.toFixed(2)`.
  - Linha `260`: média diária `totalDespesasMes / dias`.
- **`src/views/MetasView.tsx`**
  - Linhas `173`, `434`, `436`: comparações e subtrações em `SavingsGoal` (`m.guardado >= m.meta`, `g.guardado / g.meta`, `g.meta - g.guardado`).
- **`src/views/AbaObservacoes.tsx`**
  - Linha `60`: `valorPendente = pendentes.reduce((acc, o) => acc + (o.valor || 0), 0)`.
  - Linha `212`: comparação `obs.valor > 0`.
- **`src/views/AbaEnxoval.tsx`** *(fora de escopo desta entrega — apenas mapeado)*
  - Linhas `87`, `90`: `.reduce((acc, i) => acc + i.valor * (i.quantidade || 1), 0)`.
  - Linhas `390`, `392`: `item.valor > 0` e `item.valor * (i.quantidade || 1)`.

### 2.4. Exportação, parser legado e camada de banco
- **`src/components/ExportadorRelatorio.tsx`**
  - Linhas `63–71`: acumula `receitas`, `poupado`, `resgatado`, `despesas`, `porCategoria`, `porMetodo`, `porPessoa` somando `t.valor`.
  - Linhas `147`, `173`: arredondamento `.toFixed(2)` ao montar planilhas XLSX.
- **`src/lib/statementParser.ts`** *(parser legado mantido intocado)*
  - Linhas `808`, `816`: sinal e `Math.abs(t.valor)`.
  - Linha `1488`: comparação de transferência interna `Math.abs(itemA.valor - itemB.valor) >= 0.005`.
  - Linha `1512`: comparação de duplicata `Math.abs(t.valor - item.valor) >= 0.01`.
- **`src/lib/supabaseService.ts`**
  - Linhas `101`, `117`, `129`, `173`, `203`, `216`, `238`: serialização e desserialização de `valor` como `number` decimal (`NUMERIC` no Postgres).

---

## 3. Estratégia recomendada para a migração futura

1. **Banco (Supabase)**: adicionar coluna `valor_cents BIGINT` (ou migrar após backfill `ROUND(valor * 100)`), mantendo leitura compatível durante a transição.
2. **Domínio (`src/types.ts`)**: trocar `Transaction.valor` (e campos de `CategoryBudget`, `SavingsGoal`, `SaldoFinalBancoMes`, `ObservacaoMes`) para inteiros `valorCents`, atualizando `formatarMoeda(cents)`.
3. **Agregações**: substituir todos os `.reduce((acc, t) => acc + t.valor, 0)` listados na Seção 2 por `sumCents(...)` de `src/lib/money.ts`.
4. **Remoção do legado**: aposentar `src/lib/statementParser.ts` após confirmar em produção que o fluxo novo (`src/lib/statements/`) cobre 100% dos arquivos usados pelo casal.
