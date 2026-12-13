/**
 * Script de diagnóstico do leitor de extratos (`src/lib/statements/`).
 *
 * Uso:
 *   node scripts/diagnostico.ts
 *   npx tsx scripts/diagnostico.ts
 *
 * Lê todos os arquivos suportados em `fixtures/` usando o pipeline atual
 * (`pdfjs-dist/legacy` + `groupDocumentPages` + `src/lib/statements/`),
 * mascarando dados sensíveis (nomes, CPFs, CNPJs, agência/conta, final de cartão).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import type {
  ParseContext,
  ParsedStatement,
  PdfRow,
  SourceFormat,
} from '../src/lib/statements/types.ts';
import type { RawPdfTextItem } from '../src/lib/statements/pdf/groupLines.ts';

interface StatementsModule {
  detectSourceFormat: (fileName: string, bytes: Uint8Array) => SourceFormat;
  parsePdfRows: (rows: PdfRow[], ctx?: ParseContext) => ParsedStatement;
  parseStatementText: (text: string, ctx?: ParseContext) => ParsedStatement;
  formatCents: (cents: number) => string;
}

interface GroupLinesModule {
  groupDocumentPages: (
    pages: Array<{ page: number; items: RawPdfTextItem[] }>
  ) => PdfRow[];
}

interface ParsersModule {
  parseOfx: (content: string, ctx?: ParseContext) => ParsedStatement;
  parseCsv: (content: string, ctx?: ParseContext) => ParsedStatement;
  parseXlsx: (buffer: ArrayBuffer, ctx?: ParseContext) => ParsedStatement;
  validateStatement: (parsed: ParsedStatement) => ParsedStatement;
}

interface PdfJsPage {
  getTextContent: () => Promise<{ items: RawPdfTextItem[] }>;
}

interface PdfJsDocument {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfJsPage>;
  destroy?: () => Promise<void>;
}

interface PdfJsModule {
  getDocument: (params: {
    data: Uint8Array;
    useSystemFonts?: boolean;
    disableFontFace?: boolean;
    isEvalSupported?: boolean;
    verbosity?: number;
  }) => { promise: Promise<PdfJsDocument> };
}

const SUPPORTED_EXTENSIONS = new Set([
  '.pdf',
  '.ofx',
  '.ofc',
  '.csv',
  '.xlsx',
  '.xls',
  '.txt',
]);

const FIXTURE_SUBDIRS = ['itau', 'itau-fatura', 'inter', 'nubank', 'outros'];

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const FIXTURES_DIR = path.join(ROOT_DIR, 'fixtures');

function escaparRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizarTextoSensivel(texto: string, titularDetectado?: string): string {
  let out = texto;

  out = out.replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[CPF]');
  out = out.replace(/(cpf\s*(?:\/\s*cnpj)?\s*[:.]?\s*)[\d./-]+/gi, '$1[CPF/CNPJ]');
  out = out.replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, '[CNPJ]');

  // Exige separador : ou . após o rótulo para não mascarar "LIMITE DA CONTA -0,37"
  out = out.replace(/(ag[êe]ncia\s*[:.]\s*)[\d.-]+/gi, '$1[AG]');
  out = out.replace(/(\bag\b\.?\s*[:.]\s*)\d{3,6}(?:-\d)?/gi, '$1[AG]');
  out = out.replace(/(conta(?:\s+corrente)?\s*[:.]\s*)[\d.-]+/gi, '$1[CONTA]');
  out = out.replace(/(\bc\/c\b|\bcc\b\.?\s*[:.]\s*)\d{4,12}(?:-\d)?/gi, '$1[CONTA]');

  out = out.replace(/(final\s*[:.]?\s*)\d{4}\b/gi, '$1[CARTAO]');
  out = out.replace(/(?:\*{4}|x{4})[\s-]*\d{4}\b/gi, '[CARTAO]');

  if (titularDetectado) {
    const partes = titularDetectado
      .trim()
      .split(/\s+/)
      .filter((p) => p.length >= 4);
    for (const cand of [titularDetectado.trim(), ...partes]) {
      if (!cand) continue;
      out = out.replace(new RegExp(escaparRegex(cand), 'gi'), '[TITULAR]');
    }
  }

  return out;
}

async function listarFixtures(dir: string): Promise<string[]> {
  const encontrados: string[] = [];
  async function walk(atual: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(atual, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(atual, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SUPPORTED_EXTENSIONS.has(ext)) {
          encontrados.push(fullPath);
        }
      }
    }
  }
  await walk(dir);
  return encontrados.sort();
}

async function extrairPaginasPdf(
  bytes: Uint8Array,
  groupDocumentPages: GroupLinesModule['groupDocumentPages']
): Promise<PdfRow[]> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsModule;
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
    verbosity: 0,
  }).promise;

  try {
    const pages: Array<{ page: number; items: RawPdfTextItem[] }> = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      pages.push({ page: p, items: content.items });
    }
    return groupDocumentPages(pages);
  } finally {
    await doc.destroy?.();
  }
}

async function diagnosticarArquivo(
  filePath: string,
  stmts: StatementsModule,
  groupMod: GroupLinesModule,
  parsers: ParsersModule
): Promise<void> {
  const relPath = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
  const fileName = path.basename(filePath);
  const nodeBuf = await fs.readFile(filePath);
  const bytes = new Uint8Array(nodeBuf.buffer, nodeBuf.byteOffset, nodeBuf.byteLength);
  const arrayBuffer = bytes.slice().buffer;
  const format = stmts.detectSourceFormat(fileName, bytes);
  const ctx: ParseContext = { fileName };

  let parsed: ParsedStatement;
  if (format === 'pdf') {
    const rows = await extrairPaginasPdf(bytes, groupMod.groupDocumentPages);
    parsed = stmts.parsePdfRows(rows, ctx);
  } else if (format === 'xlsx') {
    parsed = parsers.validateStatement(parsers.parseXlsx(arrayBuffer, ctx));
  } else {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    if (format === 'ofx') {
      parsed = parsers.validateStatement(parsers.parseOfx(text, ctx));
    } else if (format === 'csv') {
      parsed = parsers.validateStatement(parsers.parseCsv(text, ctx));
    } else {
      parsed = stmts.parseStatementText(text, ctx);
    }
  }

  let totalEntradasCents = 0;
  let totalSaidasCents = 0;
  for (const e of parsed.entries) {
    if (e.amountCents >= 0) totalEntradasCents += e.amountCents;
    else totalSaidasCents += Math.abs(e.amountCents);
  }

  const erros = parsed.issues.filter((i) => i.severity === 'error');
  const avisos = parsed.issues.filter((i) => i.severity === 'warning');

  console.log('='.repeat(78));
  console.log(`Arquivo             : ${relPath}`);
  console.log(`Banco / Tipo / Fmt  : ${parsed.bank} | ${parsed.kind} | ${parsed.format}`);
  console.log(
    `Período             : ${
      parsed.period ? `${parsed.period.start} a ${parsed.period.end}` : 'não detectado'
    }`
  );
  console.log(`Lançamentos         : ${parsed.entries.length}`);
  console.log(`Soma de entradas    : ${stmts.formatCents(totalEntradasCents)}`);
  console.log(`Soma de saídas      : ${stmts.formatCents(totalSaidasCents)}`);
  console.log(
    `Saldo inicial/final : ${
      parsed.openingBalanceCents !== undefined
        ? stmts.formatCents(parsed.openingBalanceCents)
        : 'n/d'
    } → ${
      parsed.closingBalanceCents !== undefined
        ? stmts.formatCents(parsed.closingBalanceCents)
        : 'n/d'
    }`
  );
  console.log(`Issues              : ${erros.length} erro(s), ${avisos.length} aviso(s)`);

  for (const issue of parsed.issues) {
    const msgSegura = sanitizarTextoSensivel(issue.message, parsed.holderName);
    const rawSegura = issue.rawLine
      ? ` | raw: ${sanitizarTextoSensivel(issue.rawLine, parsed.holderName)}`
      : '';
    console.log(`  [${issue.severity.toUpperCase()}] ${issue.code}: ${msgSegura}${rawSegura}`);
  }
}

async function main(): Promise<void> {
  const arquivos = await listarFixtures(FIXTURES_DIR);

  if (arquivos.length === 0) {
    console.log('Nenhuma fixture encontrada em fixtures/.');
    console.log('Pastas disponíveis:');
    for (const sub of FIXTURE_SUBDIRS) {
      console.log(`  - fixtures/${sub}/`);
    }
    return;
  }

  const viteServer = await createServer({
    root: ROOT_DIR,
    logLevel: 'silent',
    server: { middlewareMode: true },
    appType: 'custom',
  });

  try {
    const stmts = (await viteServer.ssrLoadModule(
      '/src/lib/statements/index.ts'
    )) as StatementsModule;
    const groupMod = (await viteServer.ssrLoadModule(
      '/src/lib/statements/pdf/groupLines.ts'
    )) as GroupLinesModule;
    const [ofxMod, csvMod, xlsxMod, valMod] = await Promise.all([
      viteServer.ssrLoadModule('/src/lib/statements/parsers/ofx.ts'),
      viteServer.ssrLoadModule('/src/lib/statements/parsers/csv.ts'),
      viteServer.ssrLoadModule('/src/lib/statements/parsers/xlsx.ts'),
      viteServer.ssrLoadModule('/src/lib/statements/shared/validate.ts'),
    ]);
    const parsers: ParsersModule = {
      parseOfx: ofxMod.parseOfx,
      parseCsv: csvMod.parseCsv,
      parseXlsx: xlsxMod.parseXlsx,
      validateStatement: valMod.validateStatement,
    };

    console.log(`Diagnóstico iniciado: ${arquivos.length} fixture(s) encontrada(s).\n`);
    for (const arquivo of arquivos) {
      try {
        await diagnosticarArquivo(arquivo, stmts, groupMod, parsers);
      } catch (err) {
        const relPath = path.relative(ROOT_DIR, arquivo).replace(/\\/g, '/');
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`ERRO ao processar ${relPath}: ${msg}`);
      }
    }
    console.log('='.repeat(78));
    console.log('Fim do diagnóstico.');
  } finally {
    await viteServer.close();
  }
}

main().catch((err) => {
  console.error('Falha fatal no diagnóstico:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
