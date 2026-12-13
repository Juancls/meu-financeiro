/**
 * Parser de extratos CSV (e base tabular compartilhada com `xlsx.ts`).
 * Detecta linha de cabeçalho, delimitador (`;` vs `,` vs `\t`), formato numérico (BR vs US)
 * e colunas por nome (data, descrição/histórico, valor, crédito/débito, saldo).
 */
import { parseDateBR } from '../shared/dates';
import { parseBRLToCents, parseUSToCents } from '../shared/money';
import type {
  BankId,
  ParseContext,
  ParsedStatement,
  ParseIssue,
  RawEntry,
  SourceFormat,
} from '../types';

export interface ColumnMap {
  date: number;
  description: number[];
  amount?: number;
  credit?: number;
  debit?: number;
  balance?: number;
}

type NumberLocale = 'br' | 'us';

function normHeader(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9/\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Detecta delimitador predominante (`;`, `,` ou `\t`) fora de aspas. */
export function detectCsvDelimiter(content: string): string {
  const sampleLines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 15);

  const candidates = [';', ',', '\t'];
  let best = ';';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleLines.map((line) => splitCsvLine(line, delim).length);
    const multiCol = counts.filter((c) => c >= 3);
    if (multiCol.length === 0) continue;

    // Pontua consistência de contagem de colunas >= 3
    const freq = new Map<number, number>();
    for (const c of multiCol) freq.set(c, (freq.get(c) ?? 0) + 1);
    const maxConsistent = Math.max(...freq.values());
    const score = maxConsistent * 10 + multiCol.length;

    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }

  return best;
}

/** Divide uma linha CSV respeitando aspas duplas e escape `""`. */
export function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function detectarMapaColunas(headerCells: string[]): ColumnMap | null {
  let dateIdx = -1;
  const descIndices: number[] = [];
  let amountIdx: number | undefined;
  let creditIdx: number | undefined;
  let debitIdx: number | undefined;
  let balanceIdx: number | undefined;

  headerCells.forEach((rawCell, idx) => {
    const h = normHeader(rawCell);
    if (!h) return;

    if (dateIdx === -1 && (h === 'data' || h === 'date' || h.startsWith('data '))) {
      dateIdx = idx;
      return;
    }
    if (
      h.includes('saldo') ||
      h === 'balance' ||
      h.startsWith('balance ')
    ) {
      balanceIdx = idx;
      return;
    }
    if (
      h === 'credito' ||
      h === 'credit' ||
      h === 'entrada' ||
      h === 'entradas' ||
      h.includes('valor credito')
    ) {
      creditIdx = idx;
      return;
    }
    if (
      h === 'debito' ||
      h === 'debit' ||
      h === 'saida' ||
      h === 'saidas' ||
      h.includes('valor debito')
    ) {
      debitIdx = idx;
      return;
    }
    if (
      amountIdx === undefined &&
      (h === 'valor' ||
        h.startsWith('valor ') ||
        h === 'amount' ||
        h === 'quantia' ||
        h === 'montante')
    ) {
      amountIdx = idx;
      return;
    }
    if (
      h.includes('descri') ||
      h.includes('historic') ||
      h.includes('lancamento') ||
      h.includes('estabelecimento') ||
      h.includes('titulo') ||
      h === 'memo' ||
      h === 'name' ||
      h === 'detalhe' ||
      h === 'detalhes'
    ) {
      descIndices.push(idx);
    }
  });

  if (dateIdx === -1) return null;
  if (amountIdx === undefined && creditIdx === undefined && debitIdx === undefined) {
    return null;
  }

  return {
    date: dateIdx,
    description: descIndices,
    amount: amountIdx,
    credit: creditIdx,
    debit: debitIdx,
    balance: balanceIdx,
  };
}

function detectarLocaleNumerico(rows: string[][], colIndices: number[]): NumberLocale {
  let brVotes = 0;
  let usVotes = 0;

  for (const row of rows.slice(0, 50)) {
    for (const c of colIndices) {
      const val = (row[c] ?? '').trim();
      if (!val) continue;
      if (/,\d{2}(?:\s*[dDcC]|-)?$/.test(val)) brVotes += 1;
      else if (/\.\d{2}$/.test(val)) usVotes += 1;
    }
  }

  return usVotes > brVotes ? 'us' : 'br';
}

function parseCellAmount(raw: string | undefined, locale: NumberLocale): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return locale === 'us'
    ? parseUSToCents(trimmed) ?? parseBRLToCents(trimmed)
    : parseBRLToCents(trimmed) ?? parseUSToCents(trimmed);
}

function detectarBancoTabular(rows: string[][], fileName?: string): BankId {
  const sample = normHeader(
    `${fileName ?? ''} ${rows
      .slice(0, 10)
      .map((r) => r.join(' '))
      .join(' ')}`
  );
  if (sample.includes('itau')) return 'itau';
  if (sample.includes('inter')) return 'inter';
  if (sample.includes('nubank')) return 'nubank';
  return 'generic';
}

/**
 * Converte matriz de células (CSV ou XLSX) em `ParsedStatement`.
 */
export function parseTabularRows(
  rows: string[][],
  format: Extract<SourceFormat, 'csv' | 'xlsx'>,
  ctx?: ParseContext
): ParsedStatement {
  const referenceYear = ctx?.referenceYear ?? new Date().getFullYear();
  const issues: ParseIssue[] = [];
  const entries: RawEntry[] = [];

  let headerIdx = -1;
  let colMap: ColumnMap | null = null;

  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const candidate = detectarMapaColunas(rows[i]);
    if (candidate) {
      headerIdx = i;
      colMap = candidate;
      break;
    }
  }

  if (!colMap) {
    issues.push({
      severity: 'warning',
      code: 'UNKNOWN_FORMAT',
      message: `Cabeçalho de colunas (data e valor/crédito/débito) não identificado no arquivo ${format.toUpperCase()}.`,
    });
    return {
      kind: 'bank_statement',
      bank: detectarBancoTabular(rows, ctx?.fileName),
      format,
      entries: [],
      issues,
    };
  }

  const dataRows = rows.slice(headerIdx + 1);
  const numericCols = [colMap.amount, colMap.credit, colMap.debit, colMap.balance].filter(
    (c): c is number => c !== undefined
  );
  const locale = detectarLocaleNumerico(dataRows, numericCols);

  dataRows.forEach((row, relIdx) => {
    const lineNum = headerIdx + relIdx + 2; // 1-based
    if (row.every((c) => !c.trim())) return;

    const rawDate = row[colMap.date] ?? '';
    const date = parseDateBR(rawDate, { referenceYear });
    if (!date) {
      const joined = row.filter(Boolean).join(' | ');
      if (joined) {
        const hasMoney = numericCols.some((c) => parseCellAmount(row[c], locale) !== null);
        if (hasMoney) {
          issues.push({
            severity: 'warning',
            code: 'UNPARSED_LINE',
            rawLine: joined,
            message: `Linha ${lineNum} possui valor mas data inválida ("${rawDate}").`,
          });
        }
      }
      return;
    }

    let amountCents: number | null = null;
    if (colMap.amount !== undefined) {
      amountCents = parseCellAmount(row[colMap.amount], locale);
    } else {
      const credit = colMap.credit !== undefined ? parseCellAmount(row[colMap.credit], locale) : null;
      const debit = colMap.debit !== undefined ? parseCellAmount(row[colMap.debit], locale) : null;
      if (credit !== null && credit !== 0) {
        amountCents = Math.abs(credit);
      } else if (debit !== null && debit !== 0) {
        amountCents = -Math.abs(debit);
      }
    }

    if (amountCents === null || amountCents === 0) {
      issues.push({
        severity: 'warning',
        code: 'UNPARSED_LINE',
        rawLine: row.filter(Boolean).join(' | '),
        message: `Linha ${lineNum} com data ${date} sem valor monetário válido.`,
      });
      return;
    }

    const descParts =
      colMap.description.length > 0
        ? colMap.description.map((c) => (row[c] ?? '').trim()).filter(Boolean)
        : row
            .map((cell, c) =>
              c === colMap.date || numericCols.includes(c) ? '' : cell.trim()
            )
            .filter(Boolean);

    const rawDescription = descParts.join(' - ');
    const balanceCents =
      colMap.balance !== undefined
        ? parseCellAmount(row[colMap.balance], locale) ?? undefined
        : undefined;

    entries.push({
      date,
      rawDescription,
      amountCents,
      ...(balanceCents !== undefined ? { balanceCents } : {}),
      source: { line: lineNum },
    });
  });

  const sortedDates = entries.map((e) => e.date).sort();
  const period =
    sortedDates.length > 0
      ? { start: sortedDates[0], end: sortedDates[sortedDates.length - 1] }
      : undefined;

  const firstBal = entries[0]?.balanceCents;
  const lastBal = entries[entries.length - 1]?.balanceCents;

  return {
    kind: 'bank_statement',
    bank: detectarBancoTabular(rows, ctx?.fileName),
    format,
    period,
    openingBalanceCents:
      firstBal !== undefined ? firstBal - entries[0].amountCents : undefined,
    closingBalanceCents: lastBal,
    entries,
    issues,
  };
}

export function parseCsv(content: string, ctx?: ParseContext): ParsedStatement {
  const clean = content.replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(clean);
  const rows = clean
    .split(/\r?\n/)
    .map((line) => splitCsvLine(line, delimiter));
  return parseTabularRows(rows, 'csv', ctx);
}
