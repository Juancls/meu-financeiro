/**
 * Parser de extrato de conta corrente do Banco Inter (PDF).
 *
 * Baseado na lógica atual (`parseInterStructured`) e na fixture `fixtures/inter/Inter-10.pdf`:
 * - Blocos diários em ordem crescente: `5 de Outubro de 2026 Saldo do dia: R$ 1,83`.
 * - Colunas por X: descrição (x≈44), `Valor` (x≈417..435), `Saldo por transação` (x≈479..526).
 * - Cada lançamento traz saldo após a transação (`balanceCents`), permitindo validação linha a linha.
 * - Quebra de página no meio do dia preserva a data corrente.
 */
import { joinRowTokens } from '../pdf/groupLines';
import { parseDateBR } from '../shared/dates';
import { parseBRLToCents } from '../shared/money';
import { findUnparsedLines } from '../shared/validate';
import type {
  ParseContext,
  ParsedStatement,
  PdfRow,
  RawEntry,
  StatementParser,
} from '../types';

/** Constantes de layout X do PDF do Banco Inter. */
export const INTER_COLUMN_MARGINS = {
  defaultValorX: 400,
  defaultSaldoX: 475,
  saldoLeftSlack: 10,
} as const;

const REGEX_VALOR_INTER = /[-+]?\s*R\$\s*[-+]?\s*\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)/gi;

const REGEX_DATA_EXTENSO =
  /(\d{1,2}\s+de\s+(?:janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+\d{4})/i;

function norm(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extrairPeriodo(rows: PdfRow[], referenceYear: number): { start: string; end: string } | undefined {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const m = rows[i].text.match(
      /(\d{2}\/\d{2}\/\d{4})\s*(?:a|at[eé]|-)\s*(\d{2}\/\d{2}\/\d{4})/i
    );
    if (m) {
      const start = parseDateBR(m[1], { referenceYear });
      const end = parseDateBR(m[2], { referenceYear });
      if (start && end) return { start, end };
    }
  }
  return undefined;
}

function extrairTitular(rows: PdfRow[]): string | undefined {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    if (/cpf\s*\/\s*cnpj\s*:/i.test(rows[i].text) && i > 0) {
      const prev = rows[i - 1].text.replace(/solicitado em.*$/i, '').trim();
      const prevNorm = norm(prev);
      if (
        prev.length >= 6 &&
        prev.split(/\s+/).length >= 2 &&
        !/\d/.test(prev) &&
        !prevNorm.includes('solicitado') &&
        !prevNorm.includes('extrato')
      ) {
        return prev;
      }
    }
  }
  return undefined;
}

export const interParser: StatementParser = {
  id: 'inter',
  kind: 'bank_statement',

  detect(rows: PdfRow[]): number {
    if (rows.length === 0) return 0;
    const texto = norm(rows.map((r) => r.text).join('\n'));

    let score = 0;
    if (texto.includes('banco inter')) score += 0.55;
    if (texto.includes('saldo por transacao')) score += 0.35;
    if (texto.includes('saldo do dia:') && REGEX_DATA_EXTENSO.test(texto)) score += 0.2;

    return Math.min(1, score);
  },

  parse(rows: PdfRow[], ctx: ParseContext): ParsedStatement {
    const referenceYear = ctx.referenceYear ?? new Date().getFullYear();
    const period = extrairPeriodo(rows, referenceYear);
    const holderName = extrairTitular(rows);
    const dateOpts = {
      referenceYear: period ? Number(period.end.slice(0, 4)) : referenceYear,
      periodStart: period?.start,
      periodEnd: period?.end,
    };

    let saldoColX: number = INTER_COLUMN_MARGINS.defaultSaldoX;
    let currentDate: string | null = null;
    let lastDailyBalanceCents: number | undefined;

    const handledRowIndices = new Set<number>();
    const entries: RawEntry[] = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      const text = row.text.trim();
      if (!text) {
        handledRowIndices.add(idx);
        continue;
      }
      const n = norm(text);

      // Cabeçalho, resumo e rodapé do Banco Inter
      if (
        n.includes('solicitado em') ||
        n.includes('cpf/cnpj') ||
        /\d{3}\.\d{3}\.\d{3}-\d{2}/.test(text) ||
        n.includes('periodo:') ||
        n.includes('saldo total') ||
        n.includes('saldo disponivel') ||
        n.includes('saldo bloqueado') ||
        n.includes('bloqueado + disponivel') ||
        n.includes('fale com a gente') ||
        n.includes('sac:') ||
        n.includes('ouvidoria:') ||
        n.includes('ciencia de fala')
      ) {
        handledRowIndices.add(idx);
        continue;
      }

      // Cabeçalho de dia: "5 de Outubro de 2026 Saldo do dia: R$ 1,83 [Valor] [Saldo por transação]"
      const mDataExtenso = text.match(REGEX_DATA_EXTENSO);
      if (mDataExtenso) {
        const parsedDate = parseDateBR(mDataExtenso[1], dateOpts);
        if (parsedDate) {
          currentDate = parsedDate;
        }
        for (const tok of row.tokens) {
          if (norm(tok.text).includes('saldo por transacao')) {
            saldoColX = tok.x - INTER_COLUMN_MARGINS.saldoLeftSlack;
          }
        }
        if (n.includes('saldo do dia')) {
          const pos = n.indexOf('saldo do dia');
          const trecho = text.slice(pos);
          const mSaldo = Array.from(trecho.matchAll(REGEX_VALOR_INTER));
          if (mSaldo.length > 0) {
            const val = parseBRLToCents(mSaldo[0][0]);
            if (val !== null) lastDailyBalanceCents = val;
          }
        }
        handledRowIndices.add(idx);
        continue;
      }

      // Linhas anteriores ao primeiro dia (ex.: linha de valores do resumo do topo)
      if (!currentDate) {
        handledRowIndices.add(idx);
        continue;
      }

      if (
        n.includes('saldo do dia') ||
        n.includes('saldo anterior') ||
        n.includes('saldo final')
      ) {
        handledRowIndices.add(idx);
        continue;
      }

      // Separa coluna de saldo por X
      const tokensSemSaldo = row.tokens.filter((t) => t.x < saldoColX);
      const tokensSaldo = row.tokens.filter((t) => t.x >= saldoColX);
      const textoSemSaldo = joinRowTokens(tokensSemSaldo);
      const textoSaldo = joinRowTokens(tokensSaldo);

      const matchesValores = Array.from(textoSemSaldo.matchAll(REGEX_VALOR_INTER));
      let matchValor = matchesValores[matchesValores.length - 1];
      let balanceCents: number | undefined;

      if (textoSaldo) {
        const parsedSaldo = parseBRLToCents(textoSaldo);
        if (parsedSaldo !== null) balanceCents = parsedSaldo;
      }

      // Fallback caso o X do saldo tenha deslocado
      let textoFonteDesc = textoSemSaldo;
      if (!matchValor) {
        const todosValores = Array.from(text.matchAll(REGEX_VALOR_INTER));
        if (todosValores.length === 0) continue;
        if (todosValores.length >= 2) {
          matchValor = todosValores[todosValores.length - 2];
          const parsedSaldo = parseBRLToCents(todosValores[todosValores.length - 1][0]);
          if (parsedSaldo !== null) balanceCents = parsedSaldo;
        } else {
          matchValor = todosValores[0];
        }
        textoFonteDesc = text;
      }

      const amountCents = parseBRLToCents(matchValor[0]);
      if (amountCents === null || amountCents === 0) continue;

      const rawDesc = textoFonteDesc.slice(0, matchValor.index).trim();
      if (!rawDesc || rawDesc.length < 2) continue;

      handledRowIndices.add(idx);
      entries.push({
        date: currentDate,
        rawDescription: rawDesc,
        amountCents,
        ...(balanceCents !== undefined ? { balanceCents } : {}),
        source: { page: row.page, line: idx },
      });
    }

    // Saldo inicial implícito a partir do 1º lançamento (quando houver balanceCents)
    const first = entries[0];
    const last = entries[entries.length - 1];
    const openingBalanceCents =
      first?.balanceCents !== undefined ? first.balanceCents - first.amountCents : undefined;
    const closingBalanceCents = last?.balanceCents ?? lastDailyBalanceCents;

    const unparsedIssues = findUnparsedLines(rows, entries, handledRowIndices);

    return {
      kind: 'bank_statement',
      bank: 'inter',
      format: 'pdf',
      period,
      holderName,
      openingBalanceCents,
      closingBalanceCents,
      entries,
      issues: unparsedIssues,
    };
  },
};
