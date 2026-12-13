# Diagnóstico do Parser e Fluxo Atual de Cartão de Crédito (Fase 0)

> **Status da Fase 0:** Concluída sobre as 4 fixtures reais fornecidas (`fixtures/inter/Inter-10.pdf`, `fixtures/itau/Itau-10.pdf`, `fixtures/itau/shareFile.PDF` e `fixtures/itau/Itau2.pdf`). Nenhum código de produção em `src/` foi alterado.
>
> **Como reproduzir localmente:**
> ```bash
> node scripts/diagnostico.ts
> # ou:
> npx tsx scripts/diagnostico.ts
> ```
> *(O script mascara automaticamente nomes de titulares, CPFs, CNPJs, agência/conta e finais de cartão; `fixtures/` está no `.gitignore`.)*

---

## 1. Diagnóstico empírico por arquivo em `fixtures/`

### Resumo comparativo das 4 fixtures

| Arquivo | Banco / Layout | Período (cabeçalho) | Mês filtrado pelo parser atual | Lançamentos lidos | Outro mês (descartados) | Entradas | Saídas | Saldo fim do mês (parser atual) | Conferência matemática |
|---|---|---|---|---:|---:|---:|---:|---|---|
| `fixtures/inter/Inter-10.pdf` | Banco Inter (PDF) | `2026-10-01` a `2026-10-31` | `2026-10` | 31 | 0 | R$ 1.290,00 | R$ 1.194,68 | R$ 99,44 (`31/10`) | ✔ Exata (`4,12 + 1.290,00 - 1.194,68 = 99,44`) |
| `fixtures/itau/Itau-10.pdf` | Itaú **antigo** (4 col.) | `2026-09-05` a `2026-11-04` | `2026-09` *(errado p/ multi-mês)* | 29 *(só set)* | **24** *(22 out + 2 nov)* | R$ 906,55 *(só set)* | R$ 1.664,18 *(só set)* | **não detectado** | ✔ Exata em set (`757,92 + 906,55 - 1.664,18 = 0,29`) e out/nov (`0,29 → -12,14 → -12,61`) |
| `fixtures/itau/shareFile.PDF` | Itaú **novo** (5 col.) | `2026-11-01` a `2026-11-30` | `2026-11` | 49 | 0 | R$ 3.522,00 | R$ 2.422,65 | R$ 1.087,21 (`30/11`) | ⚠ **Saldos negativos vêm sem `-` no PDF** (`-12,14 + 3.522,00 - 2.422,65 = 1.087,21`, mas o PDF imprime `12,14`, `12,51`, `12,61`) |
| `fixtures/itau/Itau2.pdf` | Itaú **novo** (5 col.) | `2026-12-01` a `2026-12-13` | `2026-12` | 30 | 0 | R$ 1.394,00 | R$ 2.261,50 | `null` *(correto: parcial)* | ✔ Exata até `11/12` (`1.087,21 + 1.394,00 - 2.261,50 = 219,71`); topo/Posição Consolidada mostra `97,94` (`13/12`) |

---

### 1.1 `fixtures/inter/Inter-10.pdf` (Banco Inter — Outubro/2026, 2 páginas, 55 linhas)

- **Layout observado:**
  - Cabeçalho p1: `Solicitado em:`, titular, `CPF/CNPJ / Instituição: Banco Inter / Agência / Conta`, `Período: 01/10/2026 a 31/10/2026` e resumo (`Saldo total / Saldo disponível / Saldo bloqueado` na data da emissão `04/11/2026`, **não** do fim do período).
  - Blocos diários em ordem **crescente** (`5 de Outubro de 2026` → `31 de Outubro de 2026`), cada bloco iniciado por uma linha de data por extenso + `Saldo do dia: R$ X` (o primeiro bloco também exibe os rótulos de coluna `Valor` em `x≈435` e `Saldo por transação` em `x≈479`).
  - Lançamentos em 1 linha com 3 colunas bem definidas: descrição (`x=44`), valor (`x≈417..425`, com `-R$` / `R$`) e saldo após a transação (`x≈515..526`).
  - Quebra de página no meio do dia `17/10/2026` (linhas `#033` e `#034` no topo da p2 continuam `17/10` sem repetir cabeçalho de data).
  - Rodapé repetido em todas as páginas (`y=52.7` e `y=40.8`): `Fale com a gente` + `SAC / Ouvidoria / Deficiência de fala e audição` (com `Deficiência` partido em 3 tokens `De` + `fi` + `ciência` com `gap=0`).
- **O que foi lido certo:**
  - Todos os **31 lançamentos** foram extraídos com data, valor e sinal corretos (incluindo os dois após a quebra de página de `17/10`).
  - Conferência linha a linha via `Saldo por transação` fecha 100%: saldo inicial implícito `R$ 4,12` + `R$ 1.290,00` − `R$ 1.194,68` = `R$ 99,44` (bate com `Saldo do dia` de `31/10`).
  - `Saldo fim do mês` extraído corretamente (`R$ 99,44` em `2026-10-31`).
- **O que falhou e causa provável:**
  1. **Pagamentos de fatura classificados como `despesa` (`Contas Fixas`):** `15/10` (`Debito Automatico Parcial Fatura Cartao Inter`, `-R$ 5,97`) e `20/10` (`Pagamento fatura cartao Inter`, `-R$ 38,35`). *Causa:* não há reconciliação de pagamento de fatura (Fase 6); `sugerirCategoriaPorDescricao` casa `fatura`/`cartao` em `Contas Fixas`.
  2. **Palavras coladas sem espaço em `juntarTokensLinha`:** linhas de data ficam como `5 de Outubro de 2026Saldo do dia:R$ 1,83`. *Causa:* limiar fixo `gap < 2.2` em `src/lib/statementParser.ts:249` (o vão real entre os tokens é `2.0pt`).
  3. **Sinal `-R$ 0,00` no saldo diário de `15/10` (`#020`):** `parseBRLToCents` na Fase 3 deve normalizar `-0` para `0`.
  4. **Categorização falha em estabelecimentos comuns:** `HAMASAKI ALIMENTOS`, `MARUKAI`, `VALE DA COSTELA RESTA` (truncado, não bate em `restaurante`) caíram em `Outros`. *Causa:* regras fixas com `includes` sem memória (Fase 7).

---

### 1.2 `fixtures/itau/Itau-10.pdf` (Itaú — **Layout Antigo**, 4 colunas, `05/09/2026` a `04/11/2026`, 3 páginas, 86 linhas)

- **Layout observado (como era o extrato antigo do Itaú):**
  - Cabeçalho em 1 linha (`#000`: titular, CPF, agência, conta), resumo de saldo/limite (`#001`–`#003`), `extrato conta / lançamentos` (`#004`), `período de visualização: 05/09/2026 até 04/11/2026 emitido em: ...` (`#005`).
  - **4 colunas** (sem coluna `Descrição` separada e **sem repetir cabeçalho na p2**): `data` (`x=31`) | `lançamentos` (`x=96`) | `valor (R$)` (`x≈410..437`) | `saldo (R$)` (`x≈516..543`).
  - Ordem **decrescente** (`04/11/2026` → `04/09/2026`), descrições sempre em 1 linha, frequentemente truncadas e com `DD/MM` colado ao fim (ex.: `PIX QRS NUUVEM LTDA18/09`, `PAY CANTI 08/10`).
  - Linhas de saldo trazem o texto explícito **`SALDO DO DIA`** e **preservam o sinal negativo** (`-12,61`, `-12,14`, `-12,46`).
  - **Posição irregular de `SALDO DO DIA` dentro do dia:** em `20/10/2026`, `SALDO DO DIA 0,66` (`#017`) aparece **no meio** dos lançamentos do dia (`#012`–`#016` acima e `#018`–`#020` abaixo), e em `29/10` aparece abaixo do lançamento (`#010` acima, `#011` abaixo). A soma de todos os lançamentos do dia fecha exatamente com o `SALDO DO DIA` daquela data (`-12,46 + 993,00 - 979,88 = +0,66`; `0,66 - 12,80 = -12,14`).
  - Encerramento em `Aviso!` (`#075`), seguido de texto legal na p3 (`#076`–`#085`).
- **O que foi lido certo:**
  - Detectou `Itaú`, entrou no fallback do layout antigo, ignorou `SALDO DO DIA` como transação e parou corretamente em `Aviso!`.
  - Os **29 lançamentos de setembro** foram lidos corretamente e fecham no centavo (`757,92 + 906,55 - 1.664,18 = 0,29`, igual ao `SALDO DO DIA` de `21/09`).
- **O que falhou e causa provável:**
  1. **24 lançamentos reais de outubro e novembro descartados silenciosamente:** o extrato cobre 2 meses (`05/09` a `04/11`), mas como setembro teve 29 lançamentos e outubro 22 (+ 2 de novembro), `mesMaisFrequente` fixou `2026-09` e jogou os 24 lançamentos de out/nov em `ignoradosOutroMes`. *Causa:* filtro por `ctx.mesAlvo` acoplado dentro do parser (`statementParser.ts:800–803`), em vez de o parser devolver o extrato inteiro e a tela filtrar o mês.
  2. **`Saldo fim do mês` não detectado (`null`):** mesmo selecionando `2026-09` ou `2026-10`, `resolverSaldoUltimoDiaMes` (`statementParser.ts:482–513`) exige `ultimo.data === ultimoDiaCalendario || periodoFimISO === ultimoDiaCalendario`. Como o período vai até `04/11` e não houve movimento exatamente em `30/09` nem `31/10`, o saldo de fechamento (`0,29` em set e `-12,14` em out) nunca é capturado.
  3. **Fallback do layout antigo ignora coordenadas X (`statementParser.ts:752–768`):** usa regex na linha inteira pegando o último valor monetário em vez das colunas `valor` (`x≈410`) e `saldo` (`x≈516`), frágil caso a descrição tenha números formatados.
  4. **Pagamentos de fatura viraram `despesa` (`Contas Fixas`):** 3 ocorrências de `FATURA PAGA Itaú Click M` (`18/09 -325,44`, `09/10 -399,78`, `20/10 -100,00`).
  5. **Validação de saldo por linha quebraria neste layout:** por causa de `SALDO DO DIA` aparecer no meio de um mesmo dia (`20/10`), a conferência da Fase 3 (`validateBalances`) para o Itaú deve validar **por dia** (`saldo[diaAnterior] + Σ lançamentos[dia] == saldo[dia]`).
  6. **Duplicatas legítimas no mesmo dia:** há dois Pix idênticos de `-20,00` no mesmo dia em `08/09` e em `14/09` — confirma que `DUPLICATE_SUSPECT` deve ser apenas `warning`, nunca remoção automática.

---

### 1.3 `fixtures/itau/shareFile.PDF` (Itaú — **Layout Novo**, 5 colunas, Novembro/2026, 5 páginas, 133 linhas)

- **O que mudou do Itaú antigo para o Itaú novo (observado nas fixtures):**
  1. **5 colunas** (em vez de 4): `Data` (`x=40`) | `Lançamentos` (`x=100`) | `Descrição` (`x=256`) | `Valor (R$)` (`x≈416..467`) | `Saldo (R$)` (`x≈500..552`).
  2. **Cabeçalho repetido no topo de toda página** (`y=783.4`): `Data Lançamentos Descrição Valor (R$) Saldo (R$)`.
  3. **Descrições e tipos de lançamento em 2 linhas simultâneas** (`Δy ≈ 16.3pt`): ex.: `PAGAMENTO DE PIX QR` + `CODE` (`x=100`) na mesma linha de continuação que `MERCADO BIG COMERCIO` + `DE ALIMENTOS LTDA` (`x=256`).
  4. **Nova seção `Lançamentos futuros` / `Saídas futuras`** antes de `Lançamentos` (contendo `10/12/2026 | DÉBITO AUTOMÁTICO | FATURA ITAU MULT MC / PLAT | -302,82`).
  5. **Linhas de saldo diário SEM o texto `"SALDO DO DIA"`:** apenas `DD/MM/YYYY` (`x=40`) + valor na coluna `Saldo (R$)` (`x≈513..530`), impressas uma vez no topo de cada dia com movimentação (ordem decrescente: `30/11` → `31/10`).
  6. **Novas seções de rodapé:** `Posição consolidada`, `Limites`, `Informações adicionais do Limite da Conta` e `Aviso`.
- **O que foi lido certo:**
  - Todos os **49 lançamentos de novembro** foram extraídos com datas, valores, sinais e continuações de 2 linhas corretos.
  - `Lançamentos futuros`, `Posição consolidada`, `Limites` e `Aviso` foram ignorados corretamente.
  - `Saldo fim do mês` de `30/11/2026` foi extraído corretamente: `R$ 1.087,21` (e não confundido com `R$ 1.132,78` do topo/Posição Consolidada, que é o saldo na data de emissão `05/12/2026`).
- **O que falhou e causa provável:**
  1. **ACHADO CRÍTICO — Saldos diários NEGATIVOS vêm SEM sinal `-` no texto do PDF:** verificado diretamente nos tokens brutos de `pdfjs-dist` na página 4:
     - `31/10/2026`: stream traz `"12,14"` (saldo real, confirmado em `Itau-10.pdf`: **`-12,14`**);
     - `03/11/2026`: após `JUROS LIMITE DA CONTA -0,37`, stream traz `"12,51"` (real: **`-12,51`**);
     - `04/11/2026`: após `IOF -0,10`, stream traz `"12,61"` (real: **`-12,61`**);
     - `06/11/2026`: `-12,61 + 1.278,00 - 974,51 = +290,88` (stream traz `"290,88"`).
     - Conferência do mês inteiro: **`-12,14 + 3.522,00 - 2.422,65 = +1.087,21`** (exato no centavo!).
     - *Causa provável:* o gerador de PDF do novo app do Itaú representa saldo negativo na coluna `Saldo (R$)` apenas graficamente (cor vermelha/estilo visual) sem emitir o caractere `-` no stream de texto (ao contrário da coluna `Valor (R$)`, que mantém `-0,10`, `-0,37`). *Impacto direto:* se um mês encerrar negativo no novo layout Itaú, o parser atual gravará o saldo final como **positivo**, e a validação da Fase 3 precisa tratar/sinalizar essa ambiguidade de sinal na coluna `Saldo (R$)` (ex.: reconciliando o sinal contra os movimentos diários e emitindo `warning` quando inferir sinal negativo, ou inspecionando cor de preenchimento/operadores gráficos do PDF).
  2. **Risco latente em quebra de página de continuação:** `parseItauStructured` (`statementParser.ts:773`) só anexa continuação se `row.page === pending.page`, e o cabeçalho repetido na p2/p3/p4 chama `flushPending()` (`linha 641`). Se uma linha de 2 linhas quebrar entre o rodapé de uma página e o topo da próxima, a segunda linha será perdida.
  3. **Pagamento de fatura classificado como `despesa` (`Contas Fixas`):** `06/11`: `PAGAMENTO DE FATURA | FATURA PAGA ITAÚ CLICK M | -497,25`.
  4. **Categorização:** vários estabelecimentos (`APARELHOS`, `PIX MARKETPLACE`, `PAGSEGURO INTERNATIONAL`, estabelecimentos com nome próprio) caíram em `Outros`.

---

### 1.4 `fixtures/itau/Itau2.pdf` (Itaú — **Layout Novo**, 5 colunas, Dezembro/2026 parcial `01/12` a `13/12`, 4 páginas, 93 linhas)

- **Layout observado:** idêntico ao novo layout de `shareFile.PDF` (5 colunas, cabeçalho repetido nas páginas 2 e 3, sem seção `Lançamentos futuros`).
- **O que foi lido certo:**
  - Todos os **30 lançamentos** de `01/12` a `11/12` foram extraídos corretamente com suas continuações.
  - Conferência matemática exata: `1.087,21 (30/11) + 1.394,00 - 2.261,50 = 219,71` (bate no centavo com o último saldo da tabela em `11/12/2026`).
  - `Saldo fim do mês` corretamente `null` (extrato parcial, termina em `13/12`, não `31/12`).
- **O que falhou e causa provável:**
  1. **Divergência entre último saldo da tabela (`11/12`: `R$ 219,71`) e `Saldo em conta` / `Posição consolidada` (`13/12`: `R$ 97,94`):** extrato emitido no domingo (`13/12`), quando lançamentos do fim de semana (`R$ 121,77`) já reduziram a posição consolidada (`saldo disponível sem investimentos automáticos: R$ -120,78`, `aplic aut mais: R$ 218,71`, `rendimentos: R$ 0,01`), mas ainda não constam na tabela `Lançamentos`. *Consequência para Fase 3:* `closingBalanceCents` do extrato deve vir sempre do último saldo diário da tabela (`219,71`), nunca do bloco de resumo do topo ou `Posição consolidada`, para não quebrar `validateTotals`.
  2. **Perda de semântica em `formatarDescricaoItau` (`statementParser.ts:284`):** em `06/12` (`RECEBIMENTO DE PIX QR CODE | [pessoa] | +45,00`), a checagem `lancNorm.includes('pix qr')` dispara antes de `pix recebido`, virando `Pix QR Code - ...` e perdendo o fato de ser recebimento. (Na Fase 2/3 o parser preservará `rawDescription` intacta.)
  3. **Saque + estorno de saque no mesmo dia (`11/12`, `-50,00` e `+50,00`):** o parser atual classificou o saque como `despesa / Outros` e `ESTORNO DE SAQUE` como `receita / Reembolso/Pix`, inflando receitas e despesas do mês em R$ 50,00.
  4. **Pagamento de fatura classificado como `despesa` (`Contas Fixas`):** `05/12`: `PAGAMENTO DE FATURA | FATURA PAGA ITAÚ CLICK M | -302,82` (justamente a fatura que aparecia em `Saídas futuras` para `10/12` em `shareFile.PDF`, paga antecipadamente).

---

### 1.5 Padrões reais de pagamento de fatura observados nas fixtures (insumo para a Fase 6)

Extraídos diretamente dos 4 PDFs reais (sem invenção):

| Banco | Layout | Descrição crua observada no extrato |
|---|---|---|
| Itaú | Antigo (4 col.) | `FATURA PAGA Itaú Click M` |
| Itaú | Novo (5 col.) | `PAGAMENTO DE FATURA` + `FATURA PAGA ITAÚ CLICK M` |
| Itaú | Novo (Saídas futuras — ignorada como lançamento) | `DÉBITO AUTOMÁTICO` + `FATURA ITAU MULT MC PLAT` |
| Banco Inter | PDF | `Pagamento efetuado: "Pagamento fatura cartao Inter"` |
| Banco Inter | PDF | `Pagamento efetuado: "Debito Automatico Parcial Fatura Cartao Inter"` *(atenção: débito automático **parcial**!)* |

---

## 2. Como o app trata hoje cartão de crédito e parcelas

Esta análise define a convenção já existente no app para orientar a **Fase 5** e a **Fase 6** sem quebrar compatibilidade com os dados salvos no Supabase e no `localStorage`.

### 2.1 Campos de `Transaction` que marcam compra de cartão

Definidos em `src/types.ts` (interface `Transaction`, linhas 17–29) e persistidos em `src/lib/supabaseService.ts` (`carregarTudoNuvem`, linhas 154–166; `salvarTransacoesNuvem`, linhas 223–240):

| Campo em `Transaction` | Coluna Supabase | Uso atual para cartão de crédito |
|---|---|---|
| `tipo` | `tipo` | `'despesa'` (apenas despesas permitem selecionar `'Cartão de Crédito'` em `ModalTransacao.tsx:150–153, 420–422`). |
| `metodoPagamento` | `metodo_pagamento` | `'Cartão de Crédito'` (tipo `PaymentMethod = 'Pix/Débito' \| 'Cartão de Crédito' \| 'Dinheiro'`, `src/types.ts:8`). |
| `tags` | `tags` (`string[]`) | Carrega a tag especial **`#cartao:<nome>`** (`CARD_TAG_PREFIX = '#cartao:'`, `src/types.ts:193`), usada para identificar o cartão sem criar coluna nova no Supabase. |
| `parcelaInfo?: string` | `parcela_info` | Indica parcela ou recorrência (ex.: `"3/10"` ou `"Rec 3/12"`); `undefined`/`null` em compras à vista. |
| `data` | `data` (`YYYY-MM-DD`) | Data da compra (ou da parcela correspondente nos meses seguintes). |
| `responsavel` | `responsavel` | Pessoa dona do lançamento (`pessoa1` ou `pessoa2`, vindas de `useFinanceStore.ts:100–105`). |

Helpers de tag de cartão em `src/types.ts` (linhas 193–210):
- `extrairCartaoDaTransacao(tags)`: retorna o nome do cartão após `#cartao:` (case-insensitive) ou `null`.
- `obterTagsVisiveis(tags)`: filtra fora tags `#cartao:` ao exibir tags no `CardTransacao.tsx:54` e ao editar no `ModalTransacao.tsx:97`.
- `aplicarCartaoNasTags(tags, nomeCartao)`: substitui/insere `#cartao:<nome>` no início do array `tags` (usada em `useFinanceStore.ts:357–360`).

> **Detalhe importante:** `calcularCicloCartao` (`src/types.ts:253–262`) associa a compra ao cartão comparando o **nome do cartão normalizado** (`normalizarTextoBusca(cartaoTag) === normalizarTextoBusca(card.nome)`), e não o `card.id`. Compras sem tag `#cartao:<nome>` não entram no gasto do ciclo de nenhum cartão (linha 261: `return false`).

### 2.2 Como uma compra parcelada é representada hoje

**Convenção atual: um lançamento (`Transaction`) separado por parcela.**

Implementado em `src/hooks/useFinanceStore.ts` (`salvarTransacao`, linhas 354–439) e disparado por `src/components/ModalTransacao.tsx` (`handleSubmit`, linhas 174–206):

- **Quantidade de lançamentos (`useFinanceStore.ts:383–386`):**
  - `modoParcela === 'avista'`: cria `1` lançamento com `parcelaInfo: undefined`.
  - `modoParcela === 'parcelado'` (habilitado na UI apenas para `despesa` + `Cartão de Crédito`, `ModalTransacao.tsx:216–226`): cria `qtd` lançamentos (`2` a `24`, hoje com teto de `24x`).
  - `modoParcela === 'recorrente'` (habilitado para `despesa` e `receita` em qualquer método): cria `qtd` lançamentos (`2` a `24`).
- **Formato de `parcelaInfo` (`useFinanceStore.ts:407–412`):**
  - Parcelado: **`"i/n"`** sem zero à esquerda — ex.: `"1/10"`, `"2/10"`, `"3/10"`.
  - Recorrente: **`"Rec i/n"`** — ex.: `"Rec 1/12"`.
- **Datas das parcelas (`useFinanceStore.ts:397–405`):**
  - Parcela `i` (começando em `0`) recebe `dataCompra + i meses`, preservando o dia e ajustando para o último dia do mês quando o mês for mais curto (`Math.min(diaBase, ultimoDia)`, ex.: `31/01` → `28/02`).
  - Como `transacoesDoMes` (`useFinanceStore.ts:256–261`) filtra por `t.data.startsWith(mesSelecionado)`, cada parcela entra **somente no mês da sua data** (parcelas futuras não somam nos gastos do mês atual).
- **Divisão do valor hoje (`useFinanceStore.ts:388–391`):**
  - Modo `valorEhTotal === true`: `Number((dados.valor / qtd).toFixed(2))` aplicado igual a todas as parcelas. **Problema atual:** em divisões inexatas (ex.: R$ 100,00 em 3x → 3 × R$ 33,33 = R$ 99,99), perde ou cria centavos. A Fase 5 deve corrigir isso usando inteiros em centavos (distribuindo o resto nas primeiras parcelas).
  - Modo `valorEhTotal === false`: repete `Number(dados.valor.toFixed(2))` em cada parcela.
- **Agrupamento, edição e exclusão hoje:**
  - **Não existe** identificador explícito de grupo de compra hoje (as parcelas só compartilham um `sufixo` aleatório dentro do `id`, em `useFinanceStore.ts:394, 415`, que não é usado em lugar nenhum).
  - Editar (`ModalTransacao.tsx:82–99`, `useFinanceStore.ts:362–381`) altera apenas a parcela clicada (preservando `parcelaInfo` original) e excluir (`excluirTransacao`, `useFinanceStore.ts:441–444`) apaga apenas aquela parcela. A Fase 5 poderá adicionar uma tag `#compra:<id>` (e ocultá-la em `obterTagsVisiveis`) para permitir editar/excluir "esta parcela" vs. "esta e as seguintes"/"todas".

### 2.3 O que as abas "Parcelas" e "Cartões" calculam e como projetam os meses seguintes

1. **Aba "Parcelas" (`src/views/AbaAnalise.tsx`, memo `previsaoFuturo`, linhas 203–234; UI linhas 574–629):**
   - **Projeção dos próximos 6 meses (`proximosMeses`, linhas 207–226):** percorre `i = 1..6` meses à frente de `mesSelecionado` e filtra `todasTransacoes` por `t.data.startsWith(anoMes) && t.tipo === 'despesa'` + `filtroPessoaGlobal`.
     - *Atenção:* soma **todas as despesas já registradas naqueles meses futuros** (não restringe a `Boolean(t.parcelaInfo)` nem a `'Cartão de Crédito'`), exibindo total e contagem de itens por mês e o somatório `totalComprometido` dos 6 meses.
     - O mês seguinte (`proximosMeses[0]`) também é mostrado como card KPI na sub-aba "Resumo" (`AbaAnalise.tsx:302–312`).
   - **Lista `parcelasAtivas` (linhas 228–230 e 599–627):** filtra `transacoesDoMes` (mês selecionado + filtro de pessoa) por `t.tipo === 'despesa' && Boolean(t.parcelaInfo)` e lista cada parcela/recorrência daquele mês (`local`, `responsavel`, `parcelaInfo`, `data`, `valor`).

2. **Aba "Cartões" (`src/views/AbaAnalise.tsx`, linhas 632–724), Card na Home (`src/views/HomeView.tsx`, linhas 122–126 e 358–421) e Modal de Cartões (`src/components/ModalCartoes.tsx`, linhas 99–168):**
   - Todos usam `calcularCicloCartao(card, todasTransacoes)` (`src/types.ts:220–266`) com `refDate = new Date()` (sempre o ciclo **corrente na data atual**, sem usar `mesSelecionado` e sem aplicar `filtroPessoaGlobal`).
   - Regras de `calcularCicloCartao`:
     - `closing = Math.min(28, Math.max(1, card.diaFechamento || 10))`.
     - Se hoje `d <= closing`: ciclo de `(m - 1, closing + 1)` até `(m, closing)`.
     - Se hoje `d > closing`: ciclo de `(m, closing + 1)` até `(m + 1, closing)`.
     - `gastoCiclo`: soma `t.valor` das despesas em `Cartão de Crédito` com `t.data` dentro de `[inicioISO, fimISO]` e tag `#cartao:<nome>` igual a `card.nome`.
     - `diasRestantes`: dias até `fimISO`.
   - **Não existe hoje:** projeção de faturas futuras por cartão, histórico de ciclos fechados nem conferência contra o "Total da fatura".

3. **Sub-aba "Resumo" — Conta vs. Cartão (`src/views/AbaAnalise.tsx`, memo `contaVsCartao`, linhas 178–188):**
   - Divide as despesas de `transacoesDoMes` entre `metodoPagamento === 'Cartão de Crédito'` e demais métodos (`Pix/Débito` + `Dinheiro`).

### 2.4 Existe alguma regra hoje contra contagem dupla (pagamento da fatura vs. compras)?

**Não.** Hoje existe apenas a infraestrutura passiva de `transferencia_interna`:

- `useFinanceStore.ts` (`resumoMes`, linhas 269–290) exclui `tipo === 'transferencia_interna'` dos cálculos de receitas, despesas, poupança e saldo livre.
- `src/types.ts:128–132` já define `'Pagamento de Fatura Própria'` em `CATEGORIAS_TRANSFERENCIA`.
- **Porém, na importação atual (`src/lib/statementParser.ts`), não há proteção alguma:**
  - `classificarLancamentoBancario` (linhas 415–480) **não** detecta pagamento de fatura como `transferencia_interna` — como confirmado nas 4 fixtures acima, todo pagamento de fatura (Itaú ou Inter) cai em `sugerirCategoriaPorDescricao` (`src/types.ts:510–511`) como **`tipo: 'despesa'`, `categoria: 'Contas Fixas'`**.
  - `cruzarTransferenciasEMarcarDuplicatas` (`src/lib/statementParser.ts:1457–1468`) exclui explicitamente `'fatura'` de `pareceTransferencia` (`linha 1464`).
  - Se o usuário lançar compras no cartão (despesas) e importar o extrato com o pagamento da fatura sem alterar manualmente para `transferencia_interna`, o gasto é **contado duas vezes**.

### 2.5 Campos atuais de `CreditCard` e persistência

Definida em `src/types.ts` (linhas 31–38):

```ts
export interface CreditCard {
  id: string;
  nome: string;
  diaFechamento: number; // 1..28
  limite: number;
  favorito?: boolean;
  responsavel?: string;
}
```

- **Possui `diaFechamento`** (`1..28`, validado em `src/types.ts:225` e `src/components/ModalCartoes.tsx:45, 191–192`).
- **Não possui `diaVencimento`** (será adicionado como campo opcional `diaVencimento?: number` na Fase 5).
- **Persistência atual:**
  - Nuvem (`src/lib/supabaseService.ts:20, 40–95, 305–318`): armazenado na tabela `config_casal`, coluna `orcamentos`, dentro do registro sentinela `{ categoria: '__app_extras_v2__', limite: 0, cartoes, metas }`.
  - Local (`src/hooks/useFinanceStore.ts:112–114, 199`): `localStorage` em `@financas:casal:cartoes`.

### 2.6 Resumo de convenção para a Fase 5

A convenção já existente no app **alinha exatamente** com o padrão previsto para a Fase 5:
- **1 `Transaction` por parcela** (`tipo: 'despesa'`, `metodoPagamento: 'Cartão de Crédito'`, tag `#cartao:<nome>`, `parcelaInfo: "${i}/${n}"`), com datas somando `(i - 1)` meses e clamp no último dia do mês.
- **Melhorias a introduzir na Fase 5 mantendo 100% compatibilidade:**
  1. Divisão do valor em **centavos inteiros** (eliminando a perda de centavos atual de `toFixed(2)`).
  2. Tag de grupo (ex.: `#compra:<id>`, ocultada em `obterTagsVisiveis`) para editar/excluir "esta parcela" vs. "esta e as seguintes"/"todas".
  3. Aumentar limite de parcelas de `24x` para `48x` no lançamento rápido.
  4. Adicionar `diaVencimento?: number` opcional em `CreditCard` e conferência por ciclo fechado na aba de cartões.

---

## 3. Adendo de Schema (`migracao-banco-v1.sql` vs código original)

Conforme `docs/adendo-prompt-banco.md`, a migração de banco introduziu tabelas normalizadas e colunas novas em relação ao que o código original assumia:

| Aspecto | Código original (pré-Fase A) | Schema real (`migracao-banco-v1.sql` — adotado na Fase A) |
|---|---|---|
| Filtro `conta_id` em `transacoes` | `.or('conta_id.eq.casal,conta_id.is.null')` | `conta_id NOT NULL` → `.eq('conta_id', 'casal')` |
| Colunas extras em `transacoes` | Apenas `parcela_info` + tags `#cartao:`/`#compra:` | `descricao_original`, `origem`, `cartao_id`, `grupo_compra_id`, `parcela_numero`, `parcela_total`, `ciclo_fatura`, `import_hash` (único por `conta_id`), `updated_at` (mantendo `parcela_info`) |
| `saldos_fim_mes` | Sem coluna `origem`; upsert só por `id` | Coluna `origem` (`manual`/`importacao`) + unicidade `(conta_id, mes, banco, responsavel)` |
| Cartões, metas, orçamentos e totais de fatura | Empacotados em `config_casal.orcamentos` (sentinela `__app_extras_v2__`) | Tabelas dedicadas `cartoes`, `metas_poupanca`, `orcamentos` (`responsavel = ''` para conjunto) + view `orcamentos_totais`, e `fatura_totais`. Escrita no jsonb legado removida; leitura de reserva mantida apenas quando as tabelas novas estiverem vazias. |
| Regras de categorização | Somente `localStorage` | Tabela `regras_categoria` (única por `conta_id, chave, tipo`) com `SupabaseRulesRepository` + fallback automático para `localStorage` |
| Tipo monetário no banco | `numeric` | `numeric(14,2)` (exato — sem migração para centavos no banco; centavos inteiros apenas no cálculo em memória no frontend) |
| `enxoval` | Tabela e fluxo próprios | Intocados conforme regra inegociável |

