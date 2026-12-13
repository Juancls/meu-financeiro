/**
 * Parser de planilhas `.xlsx` / `.xls` usando `xlsx` e a lógica tabular de `csv.ts`.
 */
import * as XLSX from 'xlsx';
import { formatISODate } from '../shared/dates';
import type { ParseContext, ParsedStatement } from '../types';
import { parseTabularRows } from './csv';

function cellToString(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
    return (
      formatISODate(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate()) ?? ''
    );
  }
  if (typeof cell === 'number') {
    if (Number.isNaN(cell)) return '';
    return Number.isInteger(cell) ? String(cell) : cell.toFixed(2);
  }
  return String(cell).trim();
}

export function parseXlsx(buffer: ArrayBuffer, ctx?: ParseContext): ParsedStatement {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];

  if (!firstSheetName) {
    return {
      kind: 'bank_statement',
      bank: 'generic',
      format: 'xlsx',
      entries: [],
      issues: [
        {
          severity: 'warning',
          code: 'UNKNOWN_FORMAT',
          message: 'Planilha vazia: nenhuma aba encontrada.',
        },
      ],
    };
  }

  // Tenta encontrar a primeira aba que produza lançamentos (ou devolve o resultado da primeira)
  let fallbackResult: ParsedStatement | null = null;
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rawMatrix: unknown[][] = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
    });
    const rows = rawMatrix.map((line) => line.map(cellToString));
    const parsed = parseTabularRows(rows, 'xlsx', ctx);
    if (parsed.entries.length > 0) {
      return parsed;
    }
    if (!fallbackResult) {
      fallbackResult = parsed;
    }
  }

  return (
    fallbackResult ?? {
      kind: 'bank_statement',
      bank: 'generic',
      format: 'xlsx',
      entries: [],
      issues: [
        {
          severity: 'warning',
          code: 'UNKNOWN_FORMAT',
          message: 'Nenhum lançamento encontrado na planilha.',
        },
      ],
    }
  );
}
