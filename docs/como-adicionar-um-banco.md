# Como adicionar um novo banco ao leitor de extratos

O módulo `src/lib/statements/` só implementa parsers especializados para bancos que têm **fixture real** em `fixtures/` (pasta ignorada pelo Git). Qualquer PDF sem parser dedicado cai no fallback `genericText` (com aviso `UNKNOWN_FORMAT`).

Siga os 5 passos abaixo para adicionar um banco (ex.: `nubank`).

---

## 1. Adicionar a fixture real (nunca commitar!)

1. Salve 1 ou mais PDFs reais do banco em `fixtures/<banco>/` (ex.: `fixtures/nubank/extrato-01.pdf`).
2. Confirme que `fixtures/` continua no `.gitignore` antes de qualquer `git add`.
3. Rode o diagnóstico para inspecionar linhas extraídas com dados sensíveis mascarados:
   ```powershell
   node scripts/diagnostico.ts
   ```
   Observe: formato das datas, ordem cronológica (crescente ou decrescente), convenção de sinal (`-`, `D/C`, coluna separada), linhas de saldo diário e cabeçalhos/rodapés repetidos.

---

## 2. Criar o parser (`detect` + `parse`)

Crie `src/lib/statements/parsers/<banco>.ts` implementando `StatementParser` (`src/lib/statements/types.ts`):

- **`detect(ctx: ParseContext): number`**: retorna pontuação de `0` a `1` analisando marcadores típicos do banco nas linhas do PDF (`ctx.rows` / `ctx.rawText`). O roteador exige `>= MIN_PARSER_CONFIDENCE` (`0.5`) para escolher o parser.
- **`parse(ctx: ParseContext): ParsedStatement`**:
  - Use `parseBRLToCents` (`src/lib/statements/shared/money.ts`) — **sempre centavos inteiros**, nunca `number` em reais.
  - Use `parseBrazilianDate` (`src/lib/statements/shared/dates.ts`) — datas em `YYYY-MM-DD`.
  - Mantenha `rawDescription` crua (sem categorizar nem normalizar no parser).
  - Preencha `sourcePage`, `sourceLine`, `balanceAfterCents` (quando existir), `openingBalanceCents` e `closingBalanceCents`.
  - Para linhas suspeitas ou que não casaram com o layout esperado, registre um `ParseIssue` (`UNPARSED_LINE`, `BALANCE_MISMATCH`, `LOW_CONFIDENCE_DATE`, etc.) em `issues` em vez de descartar silenciosamente.
  - A validação cruzada (`validateStatement`) roda automaticamente depois do `parse` no roteador.

Use `src/lib/statements/parsers/itau.ts` ou `src/lib/statements/parsers/inter.ts` como referência.

---

## 3. Registrar o parser no roteador

Em `src/lib/statements/index.ts`, adicione o novo parser à lista `PDF_PARSERS`:

```ts
export const PDF_PARSERS: readonly StatementParser[] = [
  itauParser,
  interParser,
  nubankParser,
];
```

> Para arquivos **OFX, CSV e XLSX/XLS**, não é necessário criar parser por banco: eles já são tratados pelos parsers genéricos em `src/lib/statements/parsers/{ofx,csv,xlsx}.ts`.

---

## 4. Gerar o snapshot esperado (`.expected.json`)

Os snapshots ficam ao lado das fixtures em `fixtures/<banco>/<arquivo>.expected.json` (também fora do Git) e armazenam **apenas metadados não sensíveis**:

- `bank`, `kind`, `format`, `period`, `entryCount`, `totalCreditsCents`, `totalDebitsCents`, `openingBalanceCents`, `closingBalanceCents`, `errorCount`.

Gere/atualize o snapshot rodando o runner de fixtures (ou salvando o resumo retornado por `parseStatement`) e confira manualmente os totais contra o PDF original.

---

## 5. Validar com os testes automatizados

O teste `src/lib/statements/__tests__/fixtures.test.ts` descobre automaticamente todos os PDFs em `fixtures/` que possuem `.expected.json` correspondente e verifica:

1. `bank`, `kind` e `period` batem com o snapshot.
2. `entryCount`, `totalCreditsCents`, `totalDebitsCents` e saldos batem exatamente (em centavos).
3. `issues` de severidade `error` é `0` (incluindo consistência matemática dos saldos).

Execute:

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
```

Se a fixture revelar uma particularidade de layout (ex.: coluna extra, saldo sem sinal negativo, troca de ano), adicione também testes unitários sintéticos em `src/lib/statements/parsers/__tests__/` para proteger contra regressões sem depender do PDF real.
