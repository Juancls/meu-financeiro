/**
 * Validação de integridade de extratos lidos (Fase 3.7).
 * Nunca corrige nem apaga lançamentos sozinho: toda divergência vira `ParseIssue`.
 */
import type { ParsedStatement, ParseIssue, PdfRow, RawEntry } from '../types';
import { formatCents, parseBRLToCents } from './money';

const REGEX_DATA_CANDIDATA =
  /\b(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\s+de\s+[a-zç]{3,9}\s+de\s+\d{4})\b/i;

const REGEX_VALOR_CANDIDATO =
  /(?:[-+]\s*(?:R\$\s*)?|(?:R\$\s*)[-+]\s*|R\$\s*|\b)\d{1,3}(?:\.\d{3})*,\d{2}(?:\s*[dDcC]|-)?(?!\d)/gi;

export interface DailyBalanceCheckpoint {
  date: string; // AAAA-MM-DD
  balanceCents: number;
}

export interface ValidationContext {
  /** Linhas originais do PDF/texto para buscar linhas não lidas e candidatas a divergência. */
  rawRows?: PdfRow[];
  /** Índices de `rawRows` já consumidos ou legitimamente ignorados (cabeçalho, saldo, futuros, rodapé). */
  handledRowIndices?: Set<number>;
  /** Checkpoints de saldo diário (ex.: Itaú, que informa saldo por dia e não por transação). */
  dailyBalances?: DailyBalanceCheckpoint[];
}

function extrairValoresDaLinha(texto: string): number[] {
  const valores: number[] = [];
  for (const m of texto.matchAll(REGEX_VALOR_CANDIDATO)) {
    const cents = parseBRLToCents(m[0]);
    if (cents !== null) valores.push(cents);
  }
  return valores;
}

function procurarLinhaCandidataPorDiferenca(
  diffCents: number,
  rawRows?: PdfRow[],
  handledRowIndices?: Set<number>
): string | undefined {
  if (!rawRows || diffCents === 0) return undefined;
  const absDiff = Math.abs(diffCents);

  for (let i = 0; i < rawRows.length; i++) {
    if (handledRowIndices?.has(i)) continue;
    const valores = extrairValoresDaLinha(rawRows[i].text);
    if (valores.some((v) => v === diffCents || Math.abs(v) === absDiff)) {
      return rawRows[i].text;
    }
  }
  return undefined;
}

/**
 * Confere saldos consecutivos:
 * 1) Quando os lançamentos trazem `balanceCents` por linha (ex.: Inter):
 *    confere `saldo[i-1] + valor[i] === saldo[i]`.
 * 2) Quando o extrato traz `dailyBalances` por dia (ex.: Itaú):
 *    confere `saldo[diaAnterior] + Σ valores[dia] === saldo[dia]`.
 */
export function validateBalances(
  statement: ParsedStatement,
  ctx?: ValidationContext
): ParseIssue[] {
  const issues: ParseIssue[] = [];
  const { entries } = statement;

  // Modo 1: saldo por linha (ex.: Banco Inter)
  const indicesComSaldo: number[] = [];
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].balanceCents !== undefined) {
      indicesComSaldo.push(i);
    }
  }

  if (indicesComSaldo.length >= 2) {
    for (let k = 1; k < indicesComSaldo.length; k++) {
      const prevIdx = indicesComSaldo[k - 1];
      const currIdx = indicesComSaldo[k];
      const prevBalance = entries[prevIdx].balanceCents!;
      const currBalance = entries[currIdx].balanceCents!;

      // Soma todos os lançamentos entre prevIdx+1 e currIdx (normalmente só currIdx)
      let delta = 0;
      for (let j = prevIdx + 1; j <= currIdx; j++) {
        delta += entries[j].amountCents;
      }

      const esperado = prevBalance + delta;
      if (esperado !== currBalance) {
        const diff = currBalance - esperado;
        const candidata = procurarLinhaCandidataPorDiferenca(
          diff,
          ctx?.rawRows,
          ctx?.handledRowIndices
        );
        issues.push({
          severity: 'error',
          code: 'BALANCE_MISMATCH',
          entryIndex: currIdx,
          rawLine: candidata,
          message: candidata
            ? `Divergência de saldo no lançamento #${currIdx + 1} (${entries[currIdx].date}): esperado ${formatCents(esperado)}, lido ${formatCents(currBalance)} (diferença ${formatCents(diff)} — possível linha não lida).`
            : `Divergência de saldo no lançamento #${currIdx + 1} (${entries[currIdx].date}): esperado ${formatCents(esperado)}, lido ${formatCents(currBalance)} (diferença ${formatCents(diff)}).`,
        });
      }
    }
    return issues;
  }

  // Modo 2: checkpoints de saldo diário (ex.: Itaú)
  if (ctx?.dailyBalances && ctx.dailyBalances.length >= 2) {
    const ordenados = [...ctx.dailyBalances].sort((a, b) => a.date.localeCompare(b.date));
    for (let k = 1; k < ordenados.length; k++) {
      const prev = ordenados[k - 1];
      const curr = ordenados[k];

      let somaPeriodo = 0;
      let lastEntryIndex: number | undefined;
      for (let i = 0; i < entries.length; i++) {
        const d = entries[i].date;
        if (d > prev.date && d <= curr.date) {
          somaPeriodo += entries[i].amountCents;
          lastEntryIndex = i;
        }
      }

      const esperado = prev.balanceCents + somaPeriodo;
      if (esperado !== curr.balanceCents) {
        const diff = curr.balanceCents - esperado;
        const candidata = procurarLinhaCandidataPorDiferenca(
          diff,
          ctx.rawRows,
          ctx.handledRowIndices
        );
        issues.push({
          severity: 'error',
          code: 'BALANCE_MISMATCH',
          entryIndex: lastEntryIndex,
          rawLine: candidata,
          message: `Divergência de saldo diário entre ${prev.date} (${formatCents(prev.balanceCents)}) e ${curr.date} (${formatCents(curr.balanceCents)}): esperado ${formatCents(esperado)} (diferença ${formatCents(diff)}).`,
        });
      }
    }
  }

  return issues;
}

/**
 * Com saldo inicial e final declarados, confere `opening + Σ entries === closing`.
 */
export function validateTotals(statement: ParsedStatement): ParseIssue[] {
  if (
    statement.openingBalanceCents === undefined ||
    statement.closingBalanceCents === undefined
  ) {
    return [];
  }

  const somaEntries = statement.entries.reduce((acc, e) => acc + e.amountCents, 0);
  const esperado = statement.openingBalanceCents + somaEntries;

  if (esperado !== statement.closingBalanceCents) {
    const diff = statement.closingBalanceCents - esperado;
    return [
      {
        severity: 'error',
        code: 'TOTALS_MISMATCH',
        message: `Saldo inicial (${formatCents(statement.openingBalanceCents)}) + lançamentos (${formatCents(somaEntries)}) = ${formatCents(esperado)}, mas saldo final é ${formatCents(statement.closingBalanceCents)} (diferença ${formatCents(diff)}).`,
      },
    ];
  }

  return [];
}

/**
 * Sinaliza linhas brutas com data E valor monetário que não viraram lançamento
 * nem foram marcadas como ignoradas legitimamente.
 */
export function findUnparsedLines(
  rawRows: PdfRow[],
  entries: RawEntry[],
  handledRowIndices?: Set<number>
): ParseIssue[] {
  const consumedLines = new Set<number>(handledRowIndices);
  for (const entry of entries) {
    if (entry.source.line !== undefined) {
      consumedLines.add(entry.source.line);
    }
  }

  const issues: ParseIssue[] = [];
  for (let i = 0; i < rawRows.length; i++) {
    if (consumedLines.has(i)) continue;
    const text = rawRows[i].text.trim();
    if (!text) continue;

    const temData = REGEX_DATA_CANDIDATA.test(text);
    const valores = extrairValoresDaLinha(text);

    if (temData && valores.length > 0) {
      issues.push({
        severity: 'warning',
        code: 'UNPARSED_LINE',
        rawLine: text,
        message: `Linha da página ${rawRows[i].page} contém data e valor mas não virou lançamento.`,
      });
    }
  }

  return issues;
}

/**
 * Sinaliza lançamentos com data fora do período declarado do extrato.
 */
export function validatePeriod(statement: ParsedStatement): ParseIssue[] {
  if (!statement.period) return [];
  const { start, end } = statement.period;
  const issues: ParseIssue[] = [];

  for (let i = 0; i < statement.entries.length; i++) {
    const entry = statement.entries[i];
    if (entry.date < start || entry.date > end) {
      issues.push({
        severity: 'warning',
        code: 'DATE_OUT_OF_PERIOD',
        entryIndex: i,
        message: `Lançamento #${i + 1} com data ${entry.date} fora do período declarado (${start} a ${end}).`,
      });
    }
  }

  return issues;
}

/**
 * Detecta duplicatas suspeitas (mesma data + valor + descrição crua) no mesmo arquivo.
 * Apenas gera aviso — nunca remove lançamentos.
 */
export function findDuplicateSuspects(statement: ParsedStatement): ParseIssue[] {
  const vistos = new Map<string, number>();
  const issues: ParseIssue[] = [];

  for (let i = 0; i < statement.entries.length; i++) {
    const e = statement.entries[i];
    const key = `${e.date}|${e.amountCents}|${e.rawDescription.trim().toLowerCase()}`;
    const firstIdx = vistos.get(key);
    if (firstIdx !== undefined) {
      issues.push({
        severity: 'warning',
        code: 'DUPLICATE_SUSPECT',
        entryIndex: i,
        message: `Possível duplicata no mesmo arquivo: lançamento #${i + 1} tem mesma data (${e.date}), valor (${formatCents(e.amountCents)}) e descrição do lançamento #${firstIdx + 1}.`,
      });
    } else {
      vistos.set(key, i);
    }
  }

  return issues;
}

/**
 * Roda todas as validações e devolve um novo `ParsedStatement` com todas as `issues`
 * (deduplicadas para manter idempotência caso o parser já tenha emitido algum cheque).
 */
export function validateStatement(
  statement: ParsedStatement,
  ctx?: ValidationContext
): ParsedStatement {
  const combined: ParseIssue[] = [
    ...statement.issues,
    ...validateBalances(statement, ctx),
    ...validateTotals(statement),
    ...validatePeriod(statement),
    ...findDuplicateSuspects(statement),
    ...(ctx?.rawRows
      ? findUnparsedLines(ctx.rawRows, statement.entries, ctx.handledRowIndices)
      : []),
  ];

  const seen = new Set<string>();
  const uniqueIssues: ParseIssue[] = [];
  for (const issue of combined) {
    const key = `${issue.code}|${issue.entryIndex ?? ''}|${issue.rawLine ?? ''}|${issue.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueIssues.push(issue);
    }
  }

  return {
    ...statement,
    issues: uniqueIssues,
  };
}
