# ADENDO AO PROMPT v3: banco de dados (Supabase)

Este adendo **substitui** as regras do prompt v3 sobre banco de dados. Onde houver conflito, vale o adendo.

O script `migracao-banco-v1.sql` já foi (ou será) executado por mim no Supabase. **Você não executa SQL e não altera o banco.** Você só ajusta o código do app para o novo schema. Se o código precisar de algo que o script não criou, pare e me peça um novo trecho de SQL.

## 1. Mudanças nas regras

- **Regra 2 do prompt v3 (não alterar schema):** continua valendo para você. O schema agora é o descrito abaixo.
- **Auth e RLS:** continuam **fora de escopo**. Não ative RLS, não mude a senha, não use Supabase Auth.
- **Compatibilidade:** `config_casal.orcamentos` (jsonb) fica como **legado**. Durante a transição, o app **lê** das tabelas novas e, se estiverem vazias, usa o jsonb como reserva. O app **não escreve mais** nesse jsonb depois da Fase A.
- **Dinheiro:** o banco usa `numeric(14,2)`, que já é exato. **Não migre para centavos no banco.** A conversão para centavos inteiros continua só na borda do código (parser, parcelas), como no prompt v3. Isso substitui o objetivo da Fase 10 de planejar uma migração de dinheiro no banco: ela se resume a documentar onde o código ainda soma `number` decimal.

## 2. Schema novo (referência)

Tabelas existentes alteradas:
- `transacoes`: `valor numeric(14,2)`, `conta_id NOT NULL`, e colunas novas: `descricao_original`, `origem` (`manual` | `importacao_extrato` | `importacao_fatura` | `sistema`), `cartao_id` (FK `cartoes`), `grupo_compra_id`, `parcela_numero`, `parcela_total`, `ciclo_fatura` (data de fechamento, `AAAA-MM-DD`), `import_hash` (único por `conta_id`), `updated_at`. `parcela_info` (texto `"3/10"`) continua existindo.
- `saldos_fim_mes`: coluna `origem` (`manual` | `importacao`), `saldo_final numeric(14,2)`, **único** por `(conta_id, mes, banco, responsavel)`.

Tabelas novas:
- `cartoes (id, conta_id, nome, dia_fechamento, dia_vencimento, limite, favorito, responsavel, ativo)`
- `metas_poupanca (id, conta_id, nome, meta, guardado, prazo)`
- `orcamentos (id, conta_id, categoria, responsavel, limite)`, com `responsavel = ''` para limite conjunto sem divisão. A view `orcamentos_totais (conta_id, categoria, limite_total, dividido)` calcula o total: se houver linhas individuais, é a soma delas.
- `fatura_totais (cartao_id, ciclo_fim, total)`
- `regras_categoria (id, conta_id, chave, match_type, tipo, categoria, vezes_confirmada, vezes_corrigida, auto_aplicar, atualizada_em)`, único por `(conta_id, chave, tipo)`

## 3. Nova fase: Fase A (antes da Fase 1): adaptar a camada de dados

Execute **antes** de qualquer outra fase de funcionalidade, e pare ao final.

1. **Tipos** (`src/types.ts`):
   - `Transaction`: adicionar `descricaoOriginal?`, `origem?`, `cartaoId?`, `grupoCompraId?`, `parcelaNumero?`, `parcelaTotal?`, `cicloFatura?`, `importHash?`. Manter `parcelaInfo`.
   - `CreditCard`: adicionar `diaVencimento?`, `ativo?`.
   - `SaldoFinalBancoMes`: adicionar `origem?: 'manual' | 'importacao'`.
   - `CategoryBudget`: adotar o modelo da Fase 9 (`limite` + `limitesPorPessoa?`), mapeado de/para as linhas da tabela `orcamentos`.
2. **`src/lib/supabaseService.ts`:**
   - Mapear as colunas novas nas leituras e escritas de `transacoes` e `saldos_fim_mes`. Linhas antigas com colunas novas nulas devem funcionar.
   - Criar funções de leitura/escrita para `cartoes`, `metas_poupanca`, `orcamentos`, `fatura_totais` e `regras_categoria`.
   - **Remover o mecanismo `EXTRAS_MARKER`** das escritas. Manter só uma leitura de reserva do jsonb, usada quando as tabelas novas estiverem vazias, com um aviso no console.
   - Trocar o filtro `conta_id.eq.casal,conta_id.is.null` por `conta_id = 'casal'` **depois** de confirmar que a migração tornou `conta_id` obrigatório (sem linhas nulas).
   - Ao salvar um cartão, meta ou orçamento, usar `upsert` por `id` (ou pela chave única) para não duplicar.
3. **Store (`useFinanceStore`):** carregar cartões, metas e orçamentos pelas funções novas. Manter o `localStorage` como cache, com migração do formato antigo.
4. **Realtime:** se o app assina mudanças, incluir as tabelas novas (`cartoes`, `metas_poupanca`, `orcamentos`, `fatura_totais`).
5. **Testes:** leitura de dados antigos (colunas novas nulas), `upsert` sem duplicar, fallback do jsonb quando as tabelas novas estiverem vazias.
6. **Critério de pronto:** o app abre, lista as mesmas transações, cartões, metas e orçamentos de antes, e **nada do enxoval mudou**.

## 4. Ajustes nas fases do prompt v3

- **Fase 1 (saldo manual):** gravar `origem = 'manual'` ao digitar e `'importacao'` ao importar. O item que dizia "não persista o campo se não houver coluna" **não vale mais**: a coluna existe. Usar a unicidade `(conta_id, mes, banco, responsavel)` com `upsert` em vez de verificar na mão.
- **Fase 5 (compras no crédito):**
  - usar **`grupo_compra_id`** (coluna) em vez da tag `#compra:<id>`;
  - gravar `cartao_id`, `parcela_numero`, `parcela_total` e também `parcela_info` (`"3/10"`) para não quebrar as abas de parcelas;
  - manter a tag `#cartao:<nome>` enquanto o cálculo de ciclo (`calcularCicloCartao`) ainda depender dela, e passar a preferir `cartao_id` quando existir;
  - o total da fatura informado vai em `fatura_totais`, não na config;
  - `dia_vencimento` fica em `cartoes`.
- **Fase 6 (pagamento da fatura):** gravar `cartao_id` e `ciclo_fatura` no lançamento de pagamento. Isso permite associar pagamento ↔ ciclo sem recalcular.
- **Fase 7 (categorização):** `LocalStorageRulesRepository` continua existindo (para testes), mas a implementação de produção é `SupabaseRulesRepository` sobre `regras_categoria`. Escolher por configuração, com fallback para `localStorage` se o Supabase estiver indisponível.
- **Fase 8 (revisão da importação):** calcular `import_hash` (hash de data + valor em centavos + descrição crua + número da ocorrência do mesmo trio no arquivo) e gravar em `transacoes`. Violação da unicidade = lançamento já importado: mostrar como duplicata, nunca como erro. Gravar `origem = 'importacao_extrato'` e `descricao_original`.
- **Fase 9 (metas por pessoa):** ler/gravar na tabela `orcamentos` (uma linha por categoria e pessoa; `responsavel = ''` para categorias sem divisão). O total vem da view `orcamentos_totais` ou do mesmo cálculo no código, e a **invariante da soma** continua garantida na função `normalizeBudget`. Ao dividir uma categoria, remover a linha `responsavel = ''` e criar as individuais **na mesma operação**.
- **Fase 10:** ver seção 1 (não migrar centavos no banco).

## 5. Ordem final

**Fase 0 → Fase A → 1 → 2 → 3 → (4 só com fixture) → 5 → 6 → 7 → 8 → 9 → 10**

Na Fase 0 (diagnóstico), inclua no relatório as diferenças entre o schema real descrito acima e o que o código assume hoje (nomes de colunas, filtros de `conta_id`).
