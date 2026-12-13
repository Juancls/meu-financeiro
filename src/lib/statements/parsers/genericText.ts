/**
 * Parser fallback para texto colado ou PDF de formato desconhecido.
 * Sempre emite um `warning` com código `UNKNOWN_FORMAT`.
 */
import { parseDateBR } from '../shared/dates';
import { parseBRLToCents } from '../shared/money';
import type {
  ParseContext,
  ParsedStatement,
  ParseIssue,
  PdfRow,
  RawEntry,
  StatementParser,
} from '../types';

const REGEX_DATA_INICIO =
  /^(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{4}-\d{2}-\d{2})\s+(.*)$/;

const REGEX_VALOR_BR =
  /(?:[-+]\s*(?:R\$\s*)?|(?:R\$\s*)[-+]\s*|R\$\s*|\b)\d{1,3}(?:\.\d{3})*,\d{2}(?:\s*[dDcC]|-)?(?!\d)/gi;

export const genericTextParser: StatementParser = {
  id: 'generic-text',
  kind: 'bank_statement',

  detect(): number {
    return 0.1;
  },

  parse(rows: PdfRow[], ctx: ParseContext): ParsedStatement {
    const referenceYear = ctx.referenceYear ?? new Date().getFullYear();
    const entries: RawEntry[] = [];
    const issues: ParseIssue[] = [
      {
        severity: 'warning',
        code: 'UNKNOWN_FORMAT',
        message:
          'Formato de extrato não reconhecido; aplicado leitor genérico de texto. Revise os lançamentos com atenção.',
      },
    ];

    let lastDate: string | null = null;

    rows.forEach((row, idx) => {
      const text = row.text.trim();
      if (!text) return;

      let rest = text;
      let lineDate: string | null = null;

      const mStart = text.match(REGEX_DATA_INICIO);
      if (mStart) {
        const parsed = parseDateBR(mStart[1], { referenceYear });
        if (parsed) {
          lineDate = parsed;
          lastDate = parsed;
          rest = mStart[2].trim();
        }
      }

      const dateUsed = lineDate ?? lastDate;
      if (!dateUsed) return;

      const matches = Array.from(rest.matchAll(REGEX_VALOR_BR));
      if (matches.length === 0) return;

      const valMatch = matches[matches.length - 1];
      const amountCents = parseBRLToCents(valMatch[0]);
      if (amountCents === null || amountCents === 0) return;

      const rawDescription = rest.slice(0, valMatch.index).trim();
      if (!rawDescription) return;

      // Ignora linhas puras de saldo no fallback genérico
      if (/^saldo\b/i.test(rawDescription)) return;

      entries.push({
        date: dateUsed,
        rawDescription,
        amountCents,
        source: { page: row.page, line: idx },
      });
    });

    const sortedDates = entries.map((e) => e.date).sort();
    const period =
      sortedDates.length > 0
        ? { start: sortedDates[0], end: sortedDates[sortedDates.length - 1] }
        : undefined;

    return {
      kind: 'bank_statement',
      bank: 'generic',
      format: ctx.sourceFormat ?? 'text',
      period,
      entries,
      issues,
    };
  },
};

export function parseGenericText(text: string, ctx?: ParseContext): ParsedStatement {
  const rows: PdfRow[] = text
    .split(/\r?\n/)
    .map((line, idx) => ({
      page: 1,
      y: -idx,
      text: line.trim(),
      tokens: line.trim() ? [{ text: line.trim(), x: 0, width: line.trim().length * 5 }] : [],
    }))
    .filter((r) => r.text.length > 0);

  return genericTextParser.parse(rows, { ...ctx, sourceFormat: 'text' });
}
