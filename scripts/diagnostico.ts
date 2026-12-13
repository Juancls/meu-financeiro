/**
 * Script de diagnóstico do parser atual de extratos (Fase 0).
 *
 * Uso:
 *   node scripts/diagnostico.ts
 *   npx tsx scripts/diagnostico.ts
 *
 * Lê todos os arquivos suportados em `fixtures/` usando o mesmo pipeline do app
 * (`pdfjs-dist/legacy` + `agruparTokensEmLinhas` + parsers de `src/lib/statementParser.ts`),
 * mascarando dados sensíveis (nomes, CPFs, CNPJs, agência/conta, final de cartão).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import type {
  ItemPreview,
  ParseContext,
  PdfRow,
  StatementParseOutput,
} from '../src/lib/statementParser.ts';

interface StatementParserModule {
  agruparTokensEmLinhas: (
    page: number,
    rawItems: Array<{ str?: string; transform?: number[]; width?: number }>
  ) => PdfRow[];
  parseStructuredPdfRows: (rows: PdfRow[], ctx: ParseContext) => StatementParseOutput;
  parsePlainTextStatement: (texto: string, ctx: ParseContext) => StatementParseOutput;
  parseOfxContent: (conteudo: string, ctx: ParseContext) => StatementParseOutput;
  parseSpreadsheetBuffer: (buffer: ArrayBuffer, ctx: ParseContext) => StatementParseOutput;
}

interface PdfJsTextItem {
  str?: string;
  transform?: number[];
  width?: number;
}

interface PdfJsPage {
  getTextContent: () => Promise<{ items: PdfJsTextItem[] }>;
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

const REGEX_DATA = /\b\d{2}\/\d{2}(?:\/\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b/;
const REGEX_VALOR = /(?:R\$\s*)?[-+]?\s*\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)/i;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const FIXTURES_DIR = path.join(ROOT_DIR, 'fixtures');

function normalizarSemAcento(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function escaparRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizarTextoSensivel(texto: string, titularDetectado: string | null): string {
  let out = texto;

  // CPF formatado ou com rótulo
  out = out.replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[CPF]');
  out = out.replace(/(cpf\s*(?:\/\s*cnpj)?\s*[:.]?\s*)[\d./-]+/gi, '$1[CPF/CNPJ]');

  // CNPJ formatado
  out = out.replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, '[CNPJ]');

  // Agência e conta (exige separador : ou . após o rótulo para não mascarar "LIMITE DA CONTA -0,37")
  out = out.replace(/(ag[êe]ncia\s*[:.]\s*)[\d.-]+/gi, '$1[AG]');
  out = out.replace(/(\bag\b\.?\s*[:.]\s*)\d{3,6}(?:-\d)?/gi, '$1[AG]');
  out = out.replace(/(conta(?:\s+corrente)?\s*[:.]\s*)[\d.-]+/gi, '$1[CONTA]');
  out = out.replace(/(\bc\/c\b|\bcc\b\.?\s*[:.]\s*)\d{4,12}(?:-\d)?/gi, '$1[CONTA]');

  // Final de cartão
  out = out.replace(/(final\s*[:.]?\s*)\d{4}\b/gi, '$1[CARTAO]');
  out = out.replace(/(?:\*{4}|x{4})[\s-]*\d{4}\b/gi, '[CARTAO]');

  // Nome do titular detectado (completo e tokens individuais >= 4 letras)
  if (titularDetectado) {
    const partes = titularDetectado
      .trim()
      .split(/\s+/)
      .filter((p) => p.length >= 4);
    const candidatos = [titularDetectado.trim(), ...partes];
    for (const cand of candidatos) {
      if (!cand) continue;
      const reExato = new RegExp(escaparRegex(cand), 'gi');
      out = out.replace(reExato, '[TITULAR]');
      const semAcento = normalizarSemAcento(cand);
      if (semAcento !== cand.toLowerCase()) {
        const reSemAcento = new RegExp(escaparRegex(semAcento), 'gi');
        out = out.replace(reSemAcento, '[TITULAR]');
      }
    }
  }

  return out;
}

function formatarBRL(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

async function listarFixtures(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const arquivos: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = await listarFixtures(fullPath);
      arquivos.push(...sub);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (SUPPORTED_EXTENSIONS.has(ext)) {
        arquivos.push(fullPath);
      }
    }
  }
  return arquivos.sort((a, b) => a.localeCompare(b));
}

function extrairPeriodoCabecalho(linhas: string[]): { inicio: string | null; fim: string | null } {
  for (let i = 0; i < Math.min(linhas.length, 40); i++) {
    const m = linhas[i].match(/(\d{2}\/\d{2}\/\d{4})\s*(?:a|at[eé]|-)\s*(\d{2}\/\d{2}\/\d{4})/i);
    if (m) {
      const toIso = (d: string) => {
        const [dd, mm, yyyy] = d.split('/');
        return `${yyyy}-${mm}-${dd}`;
      };
      return { inicio: toIso(m[1]), fim: toIso(m[2]) };
    }
  }
  return { inicio: null, fim: null };
}

function extrairIndicesConsumidos(validos: ItemPreview[]): Set<number> {
  const indices = new Set<number>();
  for (const item of validos) {
    const m = item.idTemp.match(/-(?:itau|inter|txt|ofx|csv)-(\d+)-/);
    if (m) {
      indices.add(Number(m[1]));
    }
  }
  return indices;
}

async function extrairLinhasPdfNode(
  filePath: string,
  agruparTokensEmLinhas: StatementParserModule['agruparTokensEmLinhas']
): Promise<{ rows: PdfRow[]; numPages: number }> {
  const pdfjsLib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsModule;
  const buf = await fs.readFile(filePath);
  const data = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);

  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
    verbosity: 0,
  });

  const pdf = await loadingTask.promise;
  const todasLinhas: PdfRow[] = [];

  try {
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const linhasPagina = agruparTokensEmLinhas(pageNum, textContent.items);
      todasLinhas.push(...linhasPagina);
    }
    return { rows: todasLinhas, numPages: pdf.numPages };
  } finally {
    if (typeof pdf.destroy === 'function') {
      await pdf.destroy();
    }
  }
}

function rodarParserComAutoMes(
  executar: (ctx: ParseContext) => StatementParseOutput,
  origemLabel: string
): { resultado: StatementParseOutput; mesUtilizado: string } {
  const hoje = new Date();
  const mesInicial = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
  const baseCtx: ParseContext = {
    mesAlvo: mesInicial,
    pessoa1: 'Juan',
    pessoa2: 'Ana',
    responsavelPadrao: 'Juan',
    metodoPadrao: 'Pix/Débito',
    origemLabel,
  };

  let resultado = executar(baseCtx);
  let mesUtilizado = mesInicial;

  // Mesmo fallback usado por ImportadorExtratoBancario.tsx quando o extrato é de outro mês
  if (resultado.validos.length === 0 && resultado.mesDetectado && resultado.mesDetectado !== mesInicial) {
    mesUtilizado = resultado.mesDetectado;
    resultado = executar({ ...baseCtx, mesAlvo: mesUtilizado });
  }

  return { resultado, mesUtilizado };
}

function resumirLancamentos(validos: ItemPreview[]) {
  let somaEntradas = 0;
  let somaSaidas = 0;
  const porTipo: Record<string, { qtd: number; total: number }> = {};

  for (const item of validos) {
    if (item.sinalOriginal === 'entrada') somaEntradas += item.valor;
    else somaSaidas += item.valor;

    if (!porTipo[item.tipo]) porTipo[item.tipo] = { qtd: 0, total: 0 };
    porTipo[item.tipo].qtd += 1;
    porTipo[item.tipo].total += item.valor;
  }

  const datas = validos.map((v) => v.data).sort();
  const dataMin = datas[0] ?? null;
  const dataMax = datas[datas.length - 1] ?? null;

  return { somaEntradas, somaSaidas, porTipo, dataMin, dataMax };
}

async function diagnosticarArquivo(
  filePath: string,
  parserMod: StatementParserModule
): Promise<void> {
  const relPath = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
  const ext = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath);

  console.log('='.repeat(78));
  console.log(`ARQUIVO: ${relPath} (${ext})`);

  let pdfRows: PdfRow[] | null = null;
  let numPages = 0;
  let linhasTexto: string[] = [];
  let resultado: StatementParseOutput;
  let mesUtilizado: string;

  if (ext === '.pdf') {
    const extracted = await extrairLinhasPdfNode(filePath, parserMod.agruparTokensEmLinhas);
    pdfRows = extracted.rows;
    numPages = extracted.numPages;
    linhasTexto = pdfRows.map((r) => r.text);

    const run = rodarParserComAutoMes(
      (ctx) => parserMod.parseStructuredPdfRows(pdfRows!, ctx),
      fileName
    );
    resultado = run.resultado;
    mesUtilizado = run.mesUtilizado;
  } else if (ext === '.ofx' || ext === '.ofc') {
    const conteudo = await fs.readFile(filePath, 'utf8');
    linhasTexto = conteudo.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const run = rodarParserComAutoMes(
      (ctx) => parserMod.parseOfxContent(conteudo, ctx),
      fileName
    );
    resultado = run.resultado;
    mesUtilizado = run.mesUtilizado;
  } else if (ext === '.txt') {
    const conteudo = await fs.readFile(filePath, 'utf8');
    linhasTexto = conteudo.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const run = rodarParserComAutoMes(
      (ctx) => parserMod.parsePlainTextStatement(conteudo, ctx),
      fileName
    );
    resultado = run.resultado;
    mesUtilizado = run.mesUtilizado;
  } else {
    const buf = await fs.readFile(filePath);
    const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const run = rodarParserComAutoMes(
      (ctx) => parserMod.parseSpreadsheetBuffer(arrayBuffer, ctx),
      fileName
    );
    resultado = run.resultado;
    mesUtilizado = run.mesUtilizado;
  }

  const periodoCabecalho = extrairPeriodoCabecalho(linhasTexto);
  const resumo = resumirLancamentos(resultado.validos);

  console.log(`  Banco detectado     : ${resultado.bancoDetectado}`);
  console.log(
    `  Titular detectado   : ${resultado.titularDetectado ? 'sim (mascarado)' : 'não'}`
  );
  if (ext === '.pdf') {
    console.log(`  Páginas / Linhas PDF: ${numPages} página(s), ${pdfRows?.length ?? 0} linha(s) agrupada(s)`);
  }
  console.log(
    `  Período (cabeçalho) : ${
      periodoCabecalho.inicio && periodoCabecalho.fim
        ? `${periodoCabecalho.inicio} a ${periodoCabecalho.fim}`
        : 'não detectado'
    }`
  );
  console.log(
    `  Mês detectado/usado : ${resultado.mesDetectado ?? 'nenhum'} (filtro usado: ${mesUtilizado})`
  );
  console.log(
    `  Datas lançamentos   : ${
      resumo.dataMin && resumo.dataMax ? `${resumo.dataMin} a ${resumo.dataMax}` : 'nenhum'
    }`
  );
  console.log(
    `  Nº de lançamentos   : ${resultado.validos.length} válido(s) | ${resultado.ignoradosOutroMes} outro mês | ${resultado.saldosDiariosIgnorados} saldo(s) diário(s) ignorado(s)`
  );
  console.log(`  Soma de entradas    : ${formatarBRL(resumo.somaEntradas)}`);
  console.log(`  Soma de saídas      : ${formatarBRL(resumo.somaSaidas)}`);

  const tiposResumo = Object.entries(resumo.porTipo)
    .map(([tipo, info]) => `${tipo}: ${info.qtd} (${formatarBRL(info.total)})`)
    .join(' | ');
  if (tiposResumo) {
    console.log(`  Por tipo (atual)    : ${tiposResumo}`);
  }

  if (resultado.ultimoSaldoMes) {
    console.log(
      `  Saldo fim do mês    : ${formatarBRL(resultado.ultimoSaldoMes.saldoFinal)} em ${resultado.ultimoSaldoMes.dataUltimoDia} (${resultado.ultimoSaldoMes.banco})`
    );
  } else {
    console.log('  Saldo fim do mês    : não detectado');
  }

  if (pdfRows) {
    const consumidos = extrairIndicesConsumidos(resultado.validos);
    const naoConsumidas = pdfRows
      .map((row, idx) => ({ row, idx }))
      .filter(({ idx }) => !consumidos.has(idx));

    const suspeitas = naoConsumidas.filter(
      ({ row }) => REGEX_DATA.test(row.text) || REGEX_VALOR.test(row.text)
    );

    console.log(
      `  Linhas PDF não viraram lançamento: ${naoConsumidas.length} total (${suspeitas.length} com data ou valor)`
    );

    if (naoConsumidas.length > 0) {
      console.log('  --- Detalhe das linhas do PDF que não viraram lançamento ---');
      for (const { row, idx } of naoConsumidas) {
        const flag = REGEX_DATA.test(row.text) && REGEX_VALOR.test(row.text)
          ? '[DATA+VALOR]'
          : REGEX_VALOR.test(row.text)
          ? '[VALOR]'
          : REGEX_DATA.test(row.text)
          ? '[DATA]'
          : '[TEXTO]';
        const textoSeguro = sanitizarTextoSensivel(row.text, resultado.titularDetectado);
        const xMin = row.tokens[0]?.x ?? 0;
        const xMax = row.tokens[row.tokens.length - 1]?.x ?? 0;
        console.log(
          `    p${row.page} #${String(idx).padStart(3, '0')} y=${row.y.toFixed(1).padStart(5, ' ')} x=[${xMin.toFixed(0)}..${xMax.toFixed(0)}] ${flag.padEnd(12, ' ')} ${textoSeguro}`
        );
      }
    }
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
    console.log(
      'Adicione extratos reais (ex.: PDFs do Itaú em fixtures/itau/) e execute novamente.'
    );
    return;
  }

  // Carrega src/lib/statementParser.ts via Vite SSR loader para suportar imports sem extensão
  // sem alterar nenhum arquivo de produção nem exigir dependências extras.
  const viteServer = await createServer({
    root: ROOT_DIR,
    logLevel: 'silent',
    server: { middlewareMode: true },
    appType: 'custom',
  });

  try {
    const parserMod = (await viteServer.ssrLoadModule(
      '/src/lib/statementParser.ts'
    )) as StatementParserModule;

    console.log(`Diagnóstico iniciado: ${arquivos.length} fixture(s) encontrada(s).\n`);
    for (const arquivo of arquivos) {
      try {
        await diagnosticarArquivo(arquivo, parserMod);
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
