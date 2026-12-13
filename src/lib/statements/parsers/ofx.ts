/**
 * Parser tolerante para arquivos OFX (1.x SGML sem tags de fechamento e 2.x XML).
 * Lê DTPOSTED, TRNAMT, MEMO/NAME, FITID, LEDGERBAL e período (DTSTART/DTEND).
 */
import { formatISODate } from '../shared/dates';
import { parseBRLToCents, parseUSToCents } from '../shared/money';
import type {
  BankId,
  ParseContext,
  ParsedStatement,
  ParseIssue,
  RawEntry,
} from '../types';

function readTag(block: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
  const m = block.match(re);
  return m?.[1]?.trim() || undefined;
}

function parseOfxDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) return null;
  return formatISODate(Number(m[1]), Number(m[2]), Number(m[3]));
}

function parseOfxAmountCents(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  // OFX padrão usa ponto decimal (-123.45), mas alguns bancos BR exportam vírgula (-123,45)
  if (trimmed.includes(',') && !trimmed.includes('.')) {
    return parseBRLToCents(trimmed);
  }
  return parseUSToCents(trimmed) ?? parseBRLToCents(trimmed);
}

function detectBankFromOfx(content: string): BankId {
  const lower = content.toLowerCase();
  if (lower.includes('itau') || lower.includes('itaú') || lower.includes('<bankid>0341') || lower.includes('<bankid>341')) {
    return 'itau';
  }
  if (lower.includes('inter') || lower.includes('<bankid>0077') || lower.includes('<bankid>077')) {
    return 'inter';
  }
  if (lower.includes('nubank') || lower.includes('nu pagamentos') || lower.includes('<bankid>0260') || lower.includes('<bankid>260')) {
    return 'nubank';
  }
  return 'generic';
}

export function parseOfx(content: string, _ctx?: ParseContext): ParsedStatement {
  const issues: ParseIssue[] = [];
  const entries: RawEntry[] = [];
  const seenFitIds = new Map<string, number>();

  const dtStart = parseOfxDate(readTag(content, 'DTSTART'));
  const dtEnd = parseOfxDate(readTag(content, 'DTEND'));
  const period = dtStart && dtEnd ? { start: dtStart, end: dtEnd } : undefined;

  let closingBalanceCents: number | undefined;
  const ledgerMatch = content.match(/<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>|$)/i);
  if (ledgerMatch) {
    const bal = parseOfxAmountCents(readTag(ledgerMatch[1], 'BALAMT'));
    if (bal !== null) closingBalanceCents = bal;
  }

  const blocks = content.split(/<STMTTRN>/i).slice(1);
  blocks.forEach((rawBlock, idx) => {
    const block = rawBlock.split(/<\/STMTTRN>/i)[0] ?? rawBlock;
    const rawDate = readTag(block, 'DTPOSTED');
    const rawAmt = readTag(block, 'TRNAMT');
    const memo = readTag(block, 'MEMO');
    const name = readTag(block, 'NAME');
    const fitId = readTag(block, 'FITID');

    const date = parseOfxDate(rawDate);
    const amountCents = parseOfxAmountCents(rawAmt);

    if (!date || amountCents === null) {
      issues.push({
        severity: 'warning',
        code: 'UNPARSED_LINE',
        rawLine: block.replace(/\s+/g, ' ').trim().slice(0, 160),
        message: `Bloco <STMTTRN> #${idx + 1} sem data ou valor válido.`,
      });
      return;
    }

    const rawDescription =
      memo && name && memo.toLowerCase() !== name.toLowerCase()
        ? `${name} - ${memo}`
        : memo || name || '';

    const entryIndex = entries.length;
    entries.push({
      date,
      rawDescription,
      amountCents,
      source: { line: idx + 1 },
    });

    if (fitId) {
      const prevIdx = seenFitIds.get(fitId);
      if (prevIdx !== undefined) {
        issues.push({
          severity: 'warning',
          code: 'DUPLICATE_SUSPECT',
          entryIndex,
          message: `FITID duplicado (${fitId}) no arquivo OFX: lançamento #${entryIndex + 1} repete o lançamento #${prevIdx + 1}.`,
        });
      } else {
        seenFitIds.set(fitId, entryIndex);
      }
    }
  });

  return {
    kind: 'bank_statement',
    bank: detectBankFromOfx(content),
    format: 'ofx',
    period,
    closingBalanceCents,
    entries,
    issues,
  };
}
