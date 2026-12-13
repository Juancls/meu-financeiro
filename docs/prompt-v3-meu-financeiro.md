# PROMPT v3: Evolução do app "meu-financeiro" (leitor de extrato, compras no crédito, categorização, saldo manual e metas por pessoa)

Você é um engenheiro sênior de TypeScript/React ajudando a reestruturar um app de finanças de casal (Juan e Ana). Leia este documento inteiro antes de escrever código. Trabalhe em **fases**, uma por vez, e **pare ao fim de cada fase** para eu validar.

---

## 0. Contexto

- Stack: React 19 + TypeScript + Vite + Tailwind 4, Supabase (Postgres + Realtime), `pdfjs-dist` e `xlsx` no navegador.
- Todo o processamento de extrato roda **no navegador**. Não crie backend novo nem serviço Python.
- Arquivos relevantes hoje:
  - `src/lib/statementParser.ts` (~1500 linhas): faz tudo (datas, valores, PDF Itaú, PDF Inter, texto, OFX, planilha, transferências internas, duplicatas, classificação).
  - `src/lib/pdfBrowserExtractor.ts`: lê o PDF com pdfjs e agrupa tokens em linhas (`agruparTokensEmLinhas`).
  - `src/components/ImportadorExtratoBancario.tsx`: tela de importação e revisão (preview). Hoje é também o único lugar onde o saldo final do mês é preenchido/editado.
  - `src/types.ts`: tipos, listas de categorias, `sugerirCategoriaPorDescricao` (regras fixas com `includes`), `CreditCard`, `calcularCicloCartao`, `CategoryBudget`, `SaldoFinalBancoMes`.
  - `src/hooks/useFinanceStore.ts` (~770 linhas): estado global, filtro por pessoa (`filtroPessoaGlobal`: 'Todos' | nome), orçamentos, saldos, cartões.
- Convenções do app que **devem ser mantidas**:
  - Visão por pessoa: **Todos / Juan / Ana**, filtrando por `responsavel`.
  - Tela inicial com receitas, despesas, valores guardados e saldo real final do mês.
  - Lançamentos do tipo `transferencia_interna` **nunca** entram em ganhos/gastos (ver `useFinanceStore`). A categoria "Pagamento de Fatura Própria" é uma das categorias de transferência.
  - Gasto de cartão é atribuído pela **data da compra**, dentro do ciclo de fechamento (`calcularCicloCartao`), usando `metodoPagamento === 'Cartão de Crédito'` e a tag `#cartao:<nome>`.
- **Fatos sobre os meus dados bancários (importante):**
  - Débito, Pix, boleto e TED **aparecem no extrato da conta** (Itaú, PDF pelo app) e entram pela importação.
  - Compras no **crédito NÃO aparecem no extrato**. Só aparece o **pagamento da fatura**, num valor único.
  - **Não consigo baixar a fatura do cartão em arquivo.** As compras no crédito serão **lançadas manualmente** (Fase 5). O leitor de fatura em PDF é **opcional** (Fase 4) e só deve ser feito se eu fornecer fixtures.
  - Uso uma conta (Itaú) e normalmente um cartão; ainda assim não presuma: o app já tem `CreditCard[]`.
- Problemas que quero resolver:
  1. O leitor às vezes não lê o PDF ou devolve linhas bagunçadas (principalmente Itaú pelo app).
  2. A categorização erra e **não aprende** com minhas correções.
  3. Tudo está num arquivo gigante, sem testes, sem validação de que a leitura está correta.
  4. Cartão de crédito: hoje registramos só o pagamento total da fatura, sem as compras. Queremos registrar **compra a compra** sem contar a fatura duas vezes.
  5. Saldo final do mês só pode ser preenchido via importação. Queremos lançar manualmente.
  6. Orçamento por categoria é único. Queremos limites individuais (Juan e Ana) cuja soma forma a meta conjunta.

## 1. Regras inegociáveis

1. **Não toque na parte do Enxoval** (`AbaEnxoval.tsx`, funções de enxoval no `supabaseService.ts`, tipo `EnxovalItem`). Se algo precisar mudar nela, pare e me pergunte.
2. **Não altere o schema do Supabase, autenticação ou RLS nesta tarefa.** Isso será feito depois. Onde precisar persistir algo novo:
   - **regras de categoria:** interface de repositório com implementação em `localStorage` (Fase 7);
   - **saldos:** usar as funções e a tabela que **já existem** (`salvarSaldosFimMesNuvem`, `excluirSaldoFimMesNuvem`);
   - **orçamentos por pessoa** e **totais de fatura informados por mim:** manter dentro da config já persistida hoje (a mesma dos orçamentos), com versão e migração na leitura (Fases 5 e 9);
   - **compras no crédito:** são `Transaction` normais (mesma tabela/fluxo de hoje), sem coluna nova.
3. **Não invente formato de documento.** Toda regra de parsing nasce de um arquivo real em `fixtures/`. Sem fixture para um banco/formato, diga isso e **não** escreva parser "no escuro". Isso vale especialmente para a **fatura de cartão**: não escreva parser de fatura sem fixture.
4. Não apague funções existentes até a versão nova passar nos testes. A tela de importação continua com o mesmo fluxo: preview, edição, confirmação.
5. Sem `any` novo. Sem dependências novas além de `vitest` (dev). Pergunte antes de adicionar qualquer outra.
6. Commits pequenos, um por etapa, mensagem descritiva. Rode `npm run build` e `npm run lint` ao fim de cada fase.
7. Dados sensíveis: as fixtures são extratos/faturas reais. Nunca as envie a serviços externos, nunca as copie para fora de `fixtures/`, não exiba nomes/CPFs/contas/final de cartão em logs. Garanta que `fixtures/` esteja no `.gitignore` **antes** de qualquer arquivo ser adicionado.
8. Compatibilidade: dados já salvos (localStorage e Supabase) precisam continuar abrindo. Toda mudança de formato de dado vem com **migração na leitura** e teste.

## 2. Fase 0: Diagnóstico (não altere código de produção)

1. Crie `fixtures/` (e adicione ao `.gitignore`):
   ```
   fixtures/
     itau/         extrato conta corrente (PDF pelo app)
     itau-fatura/  OPCIONAL: só se eu conseguir fatura em PDF/texto (hoje não consigo)
     inter/
     nubank/       só se eu enviar
     outros/       .ofx .csv .xlsx
   ```
   Eu coloco os arquivos. Se estiver sem extratos do Itaú, pare e me peça. **Não peça fatura de cartão**: a Fase 4 é opcional.
2. Escreva `scripts/diagnostico.ts` (rodável com `npx tsx` ou vitest) que, para cada fixture:
   - extrai as linhas (mesmo pipeline do app; em Node pode usar `pdfjs-dist/legacy`),
   - roda o parser **atual**,
   - imprime: banco detectado, período, nº de lançamentos, soma de entradas e de saídas, saldos se existirem e **linhas do PDF que não viraram lançamento**.
3. Entregue `docs/diagnostico-parser.md` com, por arquivo: o que foi lido certo, o que falhou e a **causa provável** (coluna desalinhada, descrição em duas linhas, quebra de página, cabeçalho repetido, sinal/D-C, data sem ano, etc.).
4. No mesmo relatório, descreva **como o app trata hoje o cartão de crédito e as parcelas**, citando arquivo e função:
   - quais campos de `Transaction` marcam compra de cartão (`metodoPagamento`, tag `#cartao:`, `parcelaInfo`);
   - **como uma compra parcelada é representada hoje**: um lançamento só com `parcelaInfo`, ou um lançamento por parcela? Em que formato é `parcelaInfo` (`"3/10"`?)?
   - o que as abas "parcelas" e "cartões" calculam e como projetam os meses seguintes;
   - se existe alguma regra que impeça contar o pagamento da fatura e as compras ao mesmo tempo;
   - quais campos `CreditCard` tem hoje (há `diaFechamento`; há dia de vencimento?).
   Essa descrição decide como a Fase 5 grava as parcelas: **siga a convenção que já existe**.
5. Pare e me mostre o relatório.

## 3. Fase 1: Saldo final do mês manual (independente do parser)

Objetivo: informar quanto havia em cada conta no fechamento do mês **sem depender de importação**. O tipo `SaldoFinalBancoMes` e a persistência já existem; falta a interface de entrada.

Requisitos:
1. Nova tela/modal "Saldos de fechamento" acessível a partir do card de saldo da tela inicial (`HomeView`) e das configurações (escolha a opção que mantiver a navegação atual).
2. Formulário: **mês** (YYYY-MM), **banco/conta** (lista dos bancos já usados, mais "Outro" com texto livre), **pessoa** (Juan, Ana; nomes vindos da mesma fonte que o filtro de pessoa usa hoje, sem criar uma lista nova), **valor** (aceita negativo) e **data do fechamento** (padrão: último dia do mês).
3. Listar os saldos do mês selecionado, com **editar** e **excluir**. Um saldo manual pode ser editado a qualquer momento, inclusive depois de uma importação que o criou.
4. Unicidade: no máximo um saldo por `(mês, banco, pessoa)`. Ao salvar um que já existe, substituir (com confirmação visível), usando o `id` existente para não duplicar.
5. Marcar a origem (`'manual' | 'importacao'`) em um campo opcional novo de `SaldoFinalBancoMes`. Como não posso mudar o schema agora, **não persista esse campo se a tabela não tiver coluna correspondente**: nesse caso, apenas relate no resumo final. O comportamento principal não pode depender dele.
6. A soma exibida na tela inicial continua respeitando o filtro Todos/Juan/Ana.
7. Importação posterior **não deve sobrescrever** em silêncio um saldo digitado manualmente: se já existir saldo para `(mês, banco, pessoa)`, a tela de revisão mostra "já existe saldo manual de R$ X" e eu escolho manter ou substituir.
8. Valores em reais com 2 casas (como hoje). Validar entrada: vazio, NaN, mais de 2 casas.

Testes: criação, edição, exclusão, unicidade e a regra do item 7.

## 4. Fase 2: Novo contrato de saída dos leitores

Crie `src/lib/statements/types.ts`. **Valores em centavos inteiros**, datas ISO, descrição crua.

```ts
export type BankId = 'itau' | 'inter' | 'nubank' | 'generic';
export type SourceFormat = 'pdf' | 'ofx' | 'csv' | 'xlsx' | 'text';
export type DocumentKind = 'bank_statement' | 'card_statement'; // card_statement só é usado se a Fase 4 existir

export interface RawEntry {
  /** AAAA-MM-DD. Em fatura de cartão: data da COMPRA, não do vencimento. */
  date: string;
  /** Texto exatamente como veio do arquivo (junte continuações, mas NÃO limpe). */
  rawDescription: string;
  /** Centavos com sinal. Extrato: saída negativa, entrada positiva. */
  amountCents: number;
  /** Saldo após o lançamento, se o extrato informar. */
  balanceCents?: number;
  /** Só fatura de cartão. */
  card?: {
    installment?: { current: number; total: number };  // "03/10"
    holderName?: string;       // titular do cartão (adicional)
    last4?: string;
    kind: 'purchase' | 'payment' | 'credit' | 'fee' | 'interest' | 'iof' | 'other';
    foreign?: { currency: string; amount: number };    // compra internacional
  };
  source: { page?: number; line?: number };
}

export interface ParseIssue {
  severity: 'error' | 'warning';
  code:
    | 'BALANCE_MISMATCH'
    | 'UNPARSED_LINE'
    | 'DATE_OUT_OF_PERIOD'
    | 'DUPLICATE_SUSPECT'
    | 'TOTALS_MISMATCH'
    | 'UNKNOWN_FORMAT'
    | 'INSTALLMENT_INCONSISTENT';
  message: string;
  entryIndex?: number;
  rawLine?: string;
}

export interface ParsedStatement {
  kind: DocumentKind;
  bank: BankId;
  format: SourceFormat;
  period?: { start: string; end: string };
  holderName?: string;
  openingBalanceCents?: number;     // extrato
  closingBalanceCents?: number;     // extrato
  entries: RawEntry[];
  issues: ParseIssue[];
  /** Só fatura de cartão. */
  cardInvoice?: {
    closingDate?: string;     // fechamento
    dueDate?: string;         // vencimento
    totalCents: number;       // total da fatura declarado
    minimumPaymentCents?: number;
    previousBalanceCents?: number;
    cardLast4?: string;
  };
}

export interface StatementParser {
  id: string;
  kind: DocumentKind;
  /** 0..1. Não pode lançar exceção. */
  detect(rows: PdfRow[]): number;
  parse(rows: PdfRow[], ctx: ParseContext): ParsedStatement;
}
```

Regras:
- O parser **nunca classifica, categoriza nem decide transferência interna**. Só lê.
- **Nunca engole erro em silêncio**: o duvidoso vira `ParseIssue`.
- Função de adaptação `toTransactions(parsed, opts): Transaction[]`, separada, converte centavos → `number` em reais **apenas na borda**, mantendo o resto do app funcionando.

## 5. Fase 3: Leitor de extrato de conta (reorganização e robustez)

Estrutura de pastas alvo:

```
src/lib/statements/
  types.ts
  index.ts                  // parseStatementFile(file): Promise<ParsedStatement>
  pdf/
    extractRows.ts          // pdfjs -> PdfRow[]
    groupLines.ts           // agrupamento por coordenada Y/X
  parsers/
    itau.ts                 // extrato conta corrente
    itauCardInvoice.ts      // OPCIONAL (Fase 4), só com fixture
    inter.ts
    nubank.ts               // só se houver fixture
    ofx.ts
    csv.ts
    xlsx.ts
    genericText.ts
  shared/
    money.ts                // parseBRLToCents, formatCents
    dates.ts                // parseDateBR
    validate.ts
```

### 5.1 `money.ts`
- `parseBRLToCents(input: string): number | null` aceita `1.234,56`, `-1.234,56`, `1.234,56-`, `(1.234,56)`, `R$ 1.234,56`, `1.234,56 D`, `1.234,56 C` (D = negativo, C = positivo). `null` se não for dinheiro. **Sem float**: aritmética inteira.
- `formatCents(n): string` → `R$ 1.234,56`.
- Testes: pelo menos 20 casos (`0,05`, `1.000,00`, `-0,01`, texto sujo).

### 5.2 `dates.ts`
- `parseDateBR(text, { referenceYear, periodStart?, periodEnd? })`: aceita `dd/mm/aaaa`, `dd/mm/aa`, `dd/mm` (infere o ano pelo período; se cruza o ano, dezembro vai para o ano anterior), `dd mmm aaaa` (`03 dez 2026`), `dd/mmm`. Retorna ISO ou `null`. Valide de verdade (não aceite 31/02).

### 5.3 `groupLines.ts` (parte mais importante para PDFs "bagunçados")
1. Tokens do pdfjs trazem `transform[4]` (X) e `transform[5]` (Y). Agrupe por **Y com tolerância** (metade da altura da fonte), por página.
2. Ordene por X e junte tokens com espaço quando o vão passar de um limiar proporcional à largura do caractere; caso contrário concatene sem espaço (evita "M E R C A D O").
3. Preserve a posição X de cada token para o parser identificar **colunas** (data / descrição / valor / saldo), em vez de depender só de regex na linha inteira.
4. Detecte e descarte **cabeçalho e rodapé repetidos** por página.
5. Detecte **linhas de continuação** (sem data e sem valor, abaixo de um lançamento) e anexe à descrição anterior.
6. Devolva `PdfRow { page, y, text, tokens: {text, x, width}[] }`.

### 5.4 Parser Itaú (`parsers/itau.ts`)
Baseie-se **só** nas fixtures `fixtures/itau/*`. Antes de codar, descreva (no commit) o layout observado: colunas, formato de data, onde fica o saldo, como aparece "SALDO DO DIA", descrições longas.
- Ignorar linhas de saldo do dia/parcial como lançamento, mas **usá-las para validar**.
- Ler data, descrição (com continuação), valor com sinal correto e saldo da linha, se houver.
- Extrair período, titular e saldo inicial/final quando existirem.
- Lançamento que atravessa quebra de página não pode ser perdido nem duplicado.

### 5.5 Demais parsers
- `inter.ts`: portar a lógica atual (`parseInterStructured`) para o novo contrato, mantendo o comportamento nas fixtures.
- `ofx.ts`: tolerante (OFX 1.x é SGML sem tags de fechamento). Ler `DTPOSTED`, `TRNAMT`, `MEMO`/`NAME`, `FITID`, `LEDGERBAL`. `FITID` detecta duplicatas.
- `csv.ts` / `xlsx.ts`: detectar linha de cabeçalho, delimitador (`;` vs `,`), formato do número (BR vs US) e colunas por nome (data, descrição/histórico, valor, crédito/débito). Se houver crédito e débito separados, converter para `amountCents` com sinal.
- `genericText.ts`: fallback para texto colado, **sempre com `warning`** de formato desconhecido.

### 5.6 Seleção do parser (`index.ts`)
`parseStatementFile(file)`:
1. Identifica o formato por extensão **e** conteúdo.
2. Para PDF: extrai linhas, roda `detect()` de todos os parsers existentes e escolhe o de maior pontuação (mínimo 0.5; senão `genericText` + `UNKNOWN_FORMAT`).
3. Roda o parser, depois `validate.ts`, e devolve `ParsedStatement` com todas as `issues`.

### 5.7 Validação (`validate.ts`)
- `validateBalances`: com saldo por linha, confira `saldo[i-1] + valor[i] == saldo[i]`. Se falhar, `BALANCE_MISMATCH` apontando o índice e, se possível, indicando linha provavelmente não lida (diferença igual a um valor de linha candidata).
- `validateTotals`: com saldo inicial e final, confira `inicial + Σ valores == final`.
- `findUnparsedLines`: linha com data **e** valor que não virou lançamento → `UNPARSED_LINE`.
- `DATE_OUT_OF_PERIOD`: data fora do período declarado.
- Duplicata suspeita: mesma data + valor + descrição crua no mesmo arquivo. Só aviso, **não remova**.

### 5.8 Testes (vitest)
- Instale `vitest` (dev) e adicione `"test": "vitest run"`.
- Para **cada fixture**, snapshot em `fixtures/<banco>/<arquivo>.expected.json` (gerado pelo parser e **revisado por mim** antes de virar verdade).
- Testes unitários de `money`, `dates` e `groupLines` com casos sintéticos.
- Nenhuma fixture pode terminar com `error` em `issues` que eu não tenha aprovado.
- Ao fim, tabela `arquivo | lançamentos | issues | status`.

## 6. Fase 4 (OPCIONAL): Leitor de fatura de cartão em PDF/texto

**Só execute esta fase se eu colocar fixtures reais em `fixtures/itau-fatura/` (ou texto copiado da fatura).** Hoje não consigo baixar a fatura, então, por padrão, **pule esta fase** e vá para a Fase 5. Não escreva nenhum parser de fatura sem fixture.

Se houver fixture, implemente `parsers/itauCardInvoice.ts` com `kind: 'card_statement'`, seguindo o contrato da Fase 2:
- Descreva antes o layout observado (seções, colunas, parcela, cartão adicional).
- `date` = data da **compra**; `amountCents` **negativo** para compra, positivo para estorno/pagamento; `card.kind` em `purchase | payment | credit | fee | interest | iof`; parcela em `card.installment`.
- **Validação obrigatória:** `Σ(purchase + fee + interest + iof) − Σ(credit) + saldoAnterior − Σ(payment) == totalCents`; senão `TOTALS_MISMATCH` com a diferença e as `UNPARSED_LINE`.
- O resultado deve alimentar **o mesmo caminho** de gravação da Fase 5 (compras no crédito), com a mesma detecção de duplicatas.
- Testes: snapshot por fixture, com a conferência de total passando.

## 7. Fase 5: Compras no crédito lançadas manualmente (rápido, parcelas e conferência pelo total)

Objetivo: registrar **cada compra no crédito** (com categoria e parcelas) sem arquivo, e conferir se tudo foi lançado comparando com o **total da fatura** que eu informo.

### 7.1 Tela/modal "Compra no crédito" (lançamento rápido)
Acessível por um botão visível na aba de lançamentos e na aba de cartões. Campos, nesta ordem, pensados para digitar rápido no celular:
1. **Descrição** (texto). Ao digitar, rodar `normalizeDescription` + `suggestCategory` (Fase 7) e **pré-selecionar a categoria sugerida**, mostrando o `reason`. Se a Fase 7 ainda não estiver pronta, usar `sugerirCategoriaPorDescricao` atual.
2. **Valor**, com seletor: **"Valor total"** | **"Valor da parcela"**. (Na fatura aparece o valor da parcela, então os dois modos são necessários.) Aceita vírgula decimal, valida 2 casas, rejeita ≤ 0.
3. **Parcelas:** 1x (padrão) até 48x (chips para 1, 2, 3, 6, 10, 12 e campo livre).
4. **Data da compra** (padrão: hoje).
5. **Cartão:** `CreditCard` cadastrado. Se houver só um, pré-selecionar e esconder o seletor; se não houver nenhum, oferecer cadastrar.
6. **Pessoa** (Juan/Ana, pela mesma fonte do filtro atual; padrão = `CreditCard.responsavel` ou a pessoa do filtro ativo).
7. **Categoria** (editável).
Botões: "Salvar" e **"Salvar e adicionar outra"** (mantém cartão, pessoa e data; limpa descrição e valor). Ao salvar, mostrar confirmação discreta, sem fechar o fluxo no modo "adicionar outra".

### 7.2 Geração das parcelas
Siga a convenção do app descoberta na Fase 0. Se o app hoje **não** tiver convenção clara, use este padrão e me avise:
- Compra em `n` parcelas gera `n` lançamentos `despesa`, `metodoPagamento: 'Cartão de Crédito'`, tags com `aplicarCartaoNasTags(...)`, `parcelaInfo: "i/n"`.
- **Datas:** parcela 1 = data da compra; parcela `i` = data da compra + `(i-1)` meses, **mantendo o dia** e ajustando para o último dia quando o mês for menor (31/jan → 28/fev). Assim cada parcela cai no ciclo certo do cartão (o app atribui pela data dentro do ciclo de fechamento).
- **Valores em centavos, sem perder nem criar centavo:** `base = floor(totalCents / n)`, `resto = totalCents − base × n`; as primeiras `resto` parcelas recebem `base + 1`. Soma das parcelas == total, sempre. No modo "valor da parcela", total = parcela × n.
- Todas as parcelas de uma compra compartilham um identificador de grupo (por exemplo a tag `#compra:<id>`, no mesmo mecanismo de tags que o app já usa) para: **editar** ou **excluir a compra inteira** de uma vez e para ver "parcela 3 de 10" ligada às demais.
- Parcelas futuras ficam visíveis nas abas "parcelas" e "cartões" como compromissos dos próximos meses. **Não** conte parcelas futuras nos gastos do mês atual (cada uma só entra no mês da sua data).
- Editar uma compra parcelada: oferecer "esta parcela" ou "esta e as seguintes"/"todas". Excluir: idem.

### 7.3 Conferência com o total da fatura
No card de cada cartão (aba de cartões):
1. Campo **"Total da fatura"** por **ciclo fechado** (fechamento anterior), que eu digito olhando o app do banco. Mostrar o ciclo como "fatura de 11/nov a 10/dez" calculado a partir de `diaFechamento` (reaproveite/estenda `calcularCicloCartao` para um ciclo qualquer, sem quebrar o uso atual).
2. O app calcula `lançado = Σ parcelas e compras do cartão com data dentro do ciclo` e exibe:
   - `lançado`, `total informado` e a **diferença** (R$ faltando, ou R$ excedendo);
   - estado: ✔ conferido (diferença = 0), ⚠ faltam R$ X, ✖ lançado a mais R$ X.
3. Persistência: guardar `{ cartaoId, cicloFim (YYYY-MM-DD), totalFaturaCents, atualizadoEm }` dentro da **mesma config já persistida** (versionada, com migração; **sem tabela nova**). Se isso exigir mudar o formato da config, escreva a migração e o teste.
4. Aviso: o app **nunca ajusta lançamentos sozinho** para fechar a diferença.

### 7.4 Campo de vencimento no cartão
`CreditCard` hoje tem `diaFechamento`. Acrescente `diaVencimento?: number` (opcional, 1..31), editável na tela de cartões, persistido no mesmo lugar onde o cartão já é persistido (formato compatível: cartões antigos sem o campo continuam abrindo). Ele é usado só para exibir e para a Fase 6.

### 7.5 Testes
- 1x, 3x e 10x com divisão que gera resto de centavos (ex.: R$ 100,00 em 3x: 33,34 + 33,33 + 33,33; soma 100,00).
- Compra no dia 31 e parcelas em fevereiro.
- Modo "valor da parcela" e modo "valor total" chegam ao mesmo resultado.
- Editar/excluir "esta parcela" vs "todas".
- Conferência: faltando, exato e excedendo; ciclo que cruza o ano.
- Cartões antigos sem `diaVencimento` abrem sem erro.

## 8. Fase 6: Pagamento da fatura no extrato sem contar duas vezes

Contexto: o app conta o gasto no crédito pela **data da compra** (compras lançadas na Fase 5) e `transferencia_interna` **nunca** entra em ganhos/gastos. O pagamento da fatura sai da conta corrente e aparece no extrato **só como um valor**.

Risco a evitar: se eu lancei as compras **e** o extrato traz o pagamento da fatura como despesa, o gasto é contado duas vezes. Risco oposto: se eu **não** lancei as compras e marcamos o pagamento como transferência interna, o dinheiro "some" dos gastos.

Implemente em `src/lib/statements/cardReconciliation.ts`:

1. **Detectar pagamento de fatura** numa linha do extrato (padrões reais de descrição tirados das fixtures; liste-os em constante).
2. **Associar a um ciclo:** para cada `CreditCard`, o ciclo mais recente **já fechado** na data do pagamento que ainda não tenha pagamento associado. Se existir `diaVencimento`, use a proximidade do vencimento como critério de desempate. Se for ambíguo, pergunte na revisão qual cartão/ciclo.
3. **Calcular cobertura:** `cobertura = lançado(ciclo) / valorPago`, usando as compras já lançadas (Fase 5) com data dentro do ciclo.
4. **Decidir** (tolerância configurável em constante, padrão 1% ou R$ 1,00):
   - **Cobertura ≈ 100%:** marcar o pagamento como `transferencia_interna`, categoria "Pagamento de Fatura Própria". Mostrar "compras do cartão já lançadas".
   - **Cobertura entre 0 e 100%:** não decidir sozinho. Na revisão, oferecer três ações, **sem pré-selecionar nenhuma**:
     a) "Marcar como transferência interna e completar as compras depois" (a conferência da Fase 5 mostrará o que falta);
     b) "Contar só a diferença como despesa" (cria um lançamento `despesa` no valor `pago − lançado`, categoria "Cartão (não detalhado)", pessoa conforme o cartão; pergunte-me se essa categoria deve existir ou usar "Outros");
     c) "Manter tudo como despesa" (comportamento de hoje).
   - **Cobertura = 0 (não lancei nenhuma compra do ciclo):** manter como **despesa**, exatamente como o app faz hoje, com aviso "Compras deste cartão não foram detalhadas". Nada muda para quem não detalha.
   - **Cobertura > 100%:** aviso de "lançado a mais que o pago" (pode haver compra duplicada ou fatura paga parcialmente); não marcar sozinho.
5. **Se eu informei o total da fatura (7.3)** para aquele ciclo, compare também `valorPago` com `totalFatura` e avise se divergirem (pagamento parcial, juros, rotativo). Pagamento menor que o total **nunca** é marcado automaticamente.
6. **Contagem dupla com lançamento antigo:** detectar despesa já existente com valor igual ao pagamento no mesmo período (eu lancei a fatura como despesa avulsa antes). Avisar e oferecer "converter o lançamento antigo em transferência interna" quando houver compras detalhadas no mesmo ciclo.
7. **Ordem não importa:** compras → extrato ou extrato → compras devem chegar ao mesmo resultado. Ao lançar compras **depois** de o pagamento já estar importado como despesa, mostrar na conferência da Fase 5 o aviso "o pagamento desta fatura já está contado como despesa; converter?".
8. Nenhuma conversão automática é irreversível: toda decisão fica visível na revisão e pode ser desfeita editando o lançamento.

Testes (cenários):
- A) compras lançadas e cobrindo 100% → depois extrato: pagamento vira transferência interna.
- B) extrato primeiro (pagamento como despesa) → depois compras: conferência avisa e oferece converter.
- C) nenhuma compra lançada: pagamento permanece despesa, com aviso.
- D) compras cobrindo 70%: três ações oferecidas, sem pré-seleção; ação (b) cria só a diferença.
- E) pagamento parcial/menor que o total informado.
- F) lançamento avulso antigo com o total da fatura.
- G) dois cartões, pagamentos de valores iguais no mesmo dia (ambíguo → pergunta).

## 9. Fase 7: Normalização e categorização com memória

Tudo em `src/lib/categorization/`. Recebe `RawEntry[]` (do extrato; da fatura, se a Fase 4 existir) **e também a descrição digitada na Fase 5**, e devolve sugestões; não altera os parsers.

### 8.1 `normalize.ts`: `normalizeDescription(raw): { key: string; display: string }`
Gera uma **chave estável** do estabelecimento. Em ordem:
1. minúsculas, sem acento, espaços colapsados;
2. remover prefixos de operação: `compra no debito`, `compra cartao`, `pix enviado`, `pix recebido`, `pix qrs`, `transferencia`, `ted`, `doc`, `pagamento`, `pag*`, `mp*`, `pg *`, `sumup*`, `parc`, etc. (lista em arquivo de constantes; `ifood` e `uber` ficam como estabelecimento);
3. remover datas, horas, parcelas (`02/10`), códigos longos (≥ 5 dígitos), CPF/CNPJ, `ag`/`cc` com números;
4. remover cidade/UF final quando for padrão, só se sobrar pelo menos uma palavra;
5. manter as 1–3 primeiras palavras significativas como `key`; `display` é versão legível (Title Case).
- **Pix para pessoa física:** a chave inclui o nome (`pix joao silva`) e a regra aprendida dele é *sugestão*, nunca automática.
- Testes: pelo menos 30 pares `raw → key` reais das fixtures (extrato e compras lançadas no crédito).

### 8.2 `rules.ts`: repositório de regras aprendidas
```ts
export interface LearnedRule {
  id: string;
  key: string;
  matchType: 'exact' | 'prefix';
  type: TransactionType;
  category: string;
  timesConfirmed: number;
  timesOverridden: number;
  autoApply: boolean;   // false p/ Pix de pessoa e estabelecimento ambíguo
  updatedAt: string;
}

export interface RulesRepository {
  list(): Promise<LearnedRule[]>;
  upsert(rule: LearnedRule): Promise<void>;
  remove(id: string): Promise<void>;
}
```
- Implemente `LocalStorageRulesRepository` agora. **Não** implemente Supabase; apenas comente a tabela prevista (`regras_categoria`: `id, conta_id, chave, match_type, tipo, categoria, vezes_confirmada, vezes_corrigida, auto_aplicar, atualizada_em`, `unique(conta_id, chave, tipo)`).

### 8.3 `categorize.ts`: `suggestCategory(entry, rules): Suggestion`
Prioridade (parar na primeira que casar):
1. regra aprendida **exata** com `autoApply` → `confidence: 'alta'`, `source: 'aprendida'`;
2. regra aprendida por **prefixo** → `'media'`;
3. regra aprendida com `autoApply === false` → sugestão destacada, **sem** pré-preencher como definitiva;
4. palavras-chave padrão (migre `sugerirCategoriaPorDescricao` para `defaultKeywordRules.ts` em formato de dados `{ keywords, category, type }`) → `'baixa'`;
5. sem correspondência → `category: null`, `'nenhuma'`.

Retorno: `{ type, category | null, confidence, source, reason }`. O `reason` aparece na revisão.

Mantenha a detecção de **transferência interna, aplicação e resgate** (hoje em `classificarLancamentoBancario`) num módulo separado `internalTransfers.ts`, com as heurísticas atuais (mesma titularidade, CDB/RDB/poupança, cruzamento saída × entrada de mesmo valor e data), agora em centavos, e acrescente a regra de pagamento de fatura da Fase 6.

### 8.4 Aprendizado
`learnFromConfirmedImport(entries, repo)`, chamada **somente quando eu confirmo** a importação do extrato **ou** salvo uma compra no crédito (Fase 5):
- normaliza e faz `upsert`: confirmou a sugestão → `timesConfirmed++`; mudou a categoria → atualiza a regra e `timesOverridden++`; sem regra → cria com `timesConfirmed = 1`;
- `autoApply = false` quando for Pix para pessoa física ou `timesOverridden >= 2` para a mesma chave;
- **nunca** aprender de itens que não revisei, marcados "ignorar" ou classificados como transferência interna.
- O aprendizado é compartilhado: a categoria que eu corrijo numa compra no crédito vale para o débito, e vice-versa.

Testes: simular 3 importações seguidas; a terceira deve sair categorizada. Testar também que uma correção feita na Fase 5 é aplicada na importação seguinte do extrato.

## 10. Fase 8: Tela de revisão da importação (`ImportadorExtratoBancario.tsx`)

Sem redesenhar a tela. Ajustes:
1. Mostrar selo "Extrato de conta" (e "Fatura de cartão" só se a Fase 4 existir) conforme `kind`.
2. **Resumo de qualidade** no topo: nº de lançamentos, período, conferência de saldo ✔/✖, e `issues` (avisos amarelos, erros vermelhos). Com `error`, o botão de confirmar pede segundo clique.
3. **Pagamentos de fatura** detectados no extrato (Fase 6): bloco próprio com cobertura (`lançado × pago`), as ações oferecidas e o aviso de contagem dupla. Nada pré-selecionado quando a cobertura estiver entre 0 e 100%.
4. Ordenação: **primeiro sem categoria**, depois confiança baixa, depois automáticos.
5. Em cada linha: mostrar o `reason` da sugestão e a descrição crua (tooltip/expansão); em compra parcelada, mostrar `3/10`.
6. Ação "aplicar esta categoria a todos com a mesma descrição" (usa `key`).
7. Destacar linhas com `BALANCE_MISMATCH`/`UNPARSED_LINE`, mostrando o texto original.
8. Saldo final do mês (extrato): se já houver saldo manual, perguntar manter/substituir (regra da Fase 1).
9. Ao confirmar: salvar pelo fluxo atual e chamar `learnFromConfirmedImport`.
10. Mantém: filtro de mês alvo, duplicatas contra lançamentos existentes, marcação de transferência interna.

## 11. Fase 9: Metas individuais somando a meta conjunta

Hoje: `CategoryBudget { categoria, limite }` (um limite só). Orçamentos ficam na config persistida e em `localStorage` (`:orcamentos`). Não mudar o schema do banco; **migrar na leitura**.

Modelo novo (compatível):
```ts
export interface CategoryBudget {
  categoria: string;
  /** Limite conjunto. Quando houver limites individuais, é SEMPRE a soma deles. */
  limite: number;
  /** Limites individuais por pessoa (chave = mesmo identificador usado em `responsavel`). */
  limitesPorPessoa?: Record<string, number>;
}
```
Regras:
1. **Invariante:** se `limitesPorPessoa` existir, `limite === soma(limitesPorPessoa)`. Garanta isso em **um único ponto** (função `normalizeBudget` usada ao ler, ao editar e ao salvar), nunca confie na tela.
2. **Migração:** orçamentos antigos (só `limite`) continuam válidos. Não distribuir automaticamente. Eles aparecem como "sem divisão individual" até eu definir.
3. **Tela de orçamentos:**
   - visão **Todos**: mostra o limite total e o gasto dos dois; ao editar, altero os limites individuais (o total é calculado e exibido como soma, não editável quando há divisão);
   - visão **Juan** / **Ana**: mostra apenas o limite individual e o gasto da pessoa naquela categoria;
   - categoria sem divisão: permitir editar o total e oferecer "dividir entre os dois" (campos Juan e Ana; sugerir metade/metade, editável; salvar só quando a soma bater com o total, ou recalcular o total).
4. **Gasto por pessoa:** usar `responsavel` das despesas (mesmo critério do filtro atual). Despesas com responsável diferente de Juan/Ana contam só em "Todos"; mostre isso como nota discreta, sem inventar regra.
5. Alertas de limite (se existirem hoje) passam a respeitar a visão selecionada.
6. Exemplo de teste (do pedido): Comida, Todos R$ 800 = Juan R$ 550 + Ana R$ 250; em "Juan" aparece R$ 550; em "Ana" R$ 250; editar Ana para R$ 300 muda o total para R$ 850.
7. Nomes de pessoa **não podem ser hardcoded**: descubra de onde o app tira "Juan" e "Ana" hoje e reutilize.

Testes: invariante da soma, migração de dados antigos, edição pelas três visões, categoria sem divisão.

## 12. Fase 10: Preparação para centavos (sem mudar o banco)

- Só o módulo de extratos/faturas usa centavos por enquanto. Crie `src/lib/money.ts` reutilizável (`toCents(reais)`, `toReais(cents)`, `sumCents`) e use em `toTransactions` e na geração de parcelas da Fase 5 (a divisão de centavos das parcelas **já deve** usar inteiros desde a Fase 5).
- Liste (sem alterar) todos os lugares que somam/comparam `valor` como decimal, em `docs/migracao-centavos.md`.

## 13. Fora de escopo (apenas registrar no resumo final)

- Autenticação (Supabase Auth), RLS e a senha em texto puro na tabela de config.
- Tabelas próprias para cartões, metas de poupança, orçamentos e totais de fatura (hoje na config).
- Migrar regras de categoria para o Supabase.
- Migrar dinheiro para centavos no banco.
- Limpeza do repositório (`dist/`, `contexto_projeto.md`, imagens pesadas, `.env`).
- Leitor de fatura em PDF (Fase 4), se não houver fixtures.
- Rotina mensal do casal (reunião, revisão): não é código.

## 14. Entregáveis finais

1. Código nas pastas descritas, com `build`, `lint` e `npm test` passando.
2. `docs/diagnostico-parser.md` (Fase 0) e `docs/migracao-centavos.md` (Fase 10).
3. `docs/como-adicionar-um-banco.md`: passo a passo curto (fixture → `detect` → `parse` → snapshot → teste).
4. `docs/fluxo-cartao-e-fatura.md`: como as compras no crédito são lançadas, como as parcelas são geradas, como a conferência pelo total funciona e como o pagamento da fatura evita contagem dupla (cenários A–G da Fase 6).
5. Resumo final: o que mudou, o que ficou para depois (seção 13), quais fixtures ainda geram `issues` e quais **decisões de comportamento** você tomou por conta própria (para eu revisar).

## 15. Como trabalhar comigo

- Se uma fixture contradisser este documento, **a fixture vence**: me avise e ajuste.
- Se faltar fixture de algum banco/formato, **pare e peça** (exceto a fatura, que é opcional).
- Decisões com trade-off (tolerância do agrupamento por Y, prefixos a remover, tolerância de cobertura no pagamento de fatura, categoria "Cartão (não detalhado)"): implemente a opção mais simples, deixe configurável em constantes e me diga qual escolheu.
- Onde este documento mandar "pergunte-me", **pergunte antes de implementar**.
- A experiência de lançar uma compra no crédito precisa ser **rápida no celular** (poucos toques, teclado numérico para valor, "Salvar e adicionar outra"). Se uma escolha de UI deixar o lançamento mais lento, prefira a mais rápida.
- Antes de cada fase, escreva em 5–10 linhas o plano; ao final, o que foi feito e como validar.
- Ordem: **Fase 0 → 1 → 2 → 3 → (4 só se houver fixture) → 5 → 6 → 7 → 8 → 9 → 10**. Comece agora pela **Fase 0**.
