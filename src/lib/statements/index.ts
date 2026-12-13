/**
 * Ponto de entrada do leitor de extratos (Fase 3.6).
 * Identifica o formato por extensão E conteúdo, seleciona o parser de maior pontuação
 * (mínimo 0.5; senão `genericText` + `UNKNOWN_FORMAT`), roda validação e devolve `ParsedStatement`.
 */
import { parseCsv } from './parsers/csv';
import { genericTextParser, parseGenericText } from './parsers/genericText';
import { interParser } from './parsers/inter';
import { itauParser } from './parsers/itau';
import { parseOfx } from './parsers/ofx';
import { parseXlsx } from './parsers/xlsx';
import { extractPdfRows } from './pdf/extractRows';
import { validateStatement } from './shared/validate';
import type {
  ParseContext,
  ParsedStatement,
  PdfRow,
  SourceFormat,
  StatementParser,
} from './types';

/** Pontuação mínima de `detect()` para aceitar um parser especializado de PDF. */
export const MIN_PARSER_CONFIDENCE = 0.5;

/** Parsers de PDF registrados (apenas bancos com fixtures reais). */
export const PDF_PARSERS: readonly StatementParser[] = [itauParser, interParser];

function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  // "%PDF-"
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

function hasZipOrOleMagicBytes(bytes: Uint8Array): boolean {
  // PK\x03\x04 (xlsx) ou D0 CF 11 E0 (xls OLE2)
  const isZip =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;
  const isOle =
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;
  return isZip || isOle;
}

function looksLikeOfx(text: string): boolean {
  return /OFXHEADER|<OFX>|<STMTTRN>/i.test(text.slice(0, 4000));
}

function looksLikeCsv(text: string): boolean {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10);
  if (lines.length < 2) return false;
  return lines.some((l) => (l.match(/[;,]/g)?.length ?? 0) >= 2);
}

/**
 * Identifica o formato do arquivo combinando extensão e assinatura de conteúdo.
 */
export function detectSourceFormat(fileName: string, bytes: Uint8Array): SourceFormat {
  if (hasPdfMagicBytes(bytes)) return 'pdf';
  if (hasZipOrOleMagicBytes(bytes)) return 'xlsx';

  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'xlsx' || ext === 'xls') return 'xlsx';

  const textSample = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 8192));
  if (looksLikeOfx(textSample) || ext === 'ofx' || ext === 'ofc') return 'ofx';
  if (ext === 'csv') return 'csv';
  if (ext === 'txt') return looksLikeCsv(textSample) ? 'csv' : 'text';

  return looksLikeCsv(textSample) ? 'csv' : 'text';
}

/**
 * Seleciona o melhor parser registrado para linhas de PDF já extraídas,
 * executa a leitura e aplica `validateStatement`.
 */
export function parsePdfRows(rows: PdfRow[], ctx: ParseContext = {}): ParsedStatement {
  let bestParser: StatementParser | null = null;
  let bestScore = -1;

  for (const parser of PDF_PARSERS) {
    let score = 0;
    try {
      score = parser.detect(rows);
    } catch {
      score = 0;
    }
    if (score >= MIN_PARSER_CONFIDENCE && score > bestScore) {
      bestScore = score;
      bestParser = parser;
    }
  }

  const chosen = bestParser ?? genericTextParser;
  const parsed = chosen.parse(rows, { ...ctx, sourceFormat: 'pdf' });
  return validateStatement(parsed);
}

/**
 * Lê texto colado diretamente pelo usuário (sempre validado).
 */
export function parseStatementText(text: string, ctx: ParseContext = {}): ParsedStatement {
  if (looksLikeOfx(text)) {
    return validateStatement(parseOfx(text, ctx));
  }
  const parsed = parseGenericText(text, ctx);
  return validateStatement(parsed);
}

/**
 * Lê um `File` completo no navegador (PDF, OFX, CSV, XLSX ou texto) e devolve `ParsedStatement`.
 */
export async function parseStatementFile(
  file: File,
  ctx: ParseContext = {}
): Promise<ParsedStatement> {
  const fullCtx: ParseContext = { ...ctx, fileName: ctx.fileName ?? file.name };
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const format = detectSourceFormat(file.name, bytes);

  if (format === 'pdf') {
    const rows = await extractPdfRows(file);
    return parsePdfRows(rows, fullCtx);
  }

  if (format === 'xlsx') {
    return validateStatement(parseXlsx(buffer, fullCtx));
  }

  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (format === 'ofx') {
    return validateStatement(parseOfx(text, fullCtx));
  }
  if (format === 'csv') {
    return validateStatement(parseCsv(text, fullCtx));
  }

  return parseStatementText(text, fullCtx);
}

export * from './types';
export * from './toTransactions';
export * from './cardReconciliation';
export * from './importHash';
export { parseBRLToCents, parseUSToCents, formatCents } from './shared/money';
export { parseDateBR, isValidISODate } from './shared/dates';
export { validateStatement } from './shared/validate';
