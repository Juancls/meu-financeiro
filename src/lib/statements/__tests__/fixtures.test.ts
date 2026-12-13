/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { groupDocumentPages, type RawPdfTextItem } from '../pdf/groupLines';
import { parseCsv } from '../parsers/csv';
import { parseOfx } from '../parsers/ofx';
import { parseXlsx } from '../parsers/xlsx';
import { validateStatement } from '../shared/validate';
import { parsePdfRows, parseStatementText } from '../index';
import type { ParsedStatement } from '../types';

interface PdfJsDocument {
  numPages: number;
  getPage: (pageNumber: number) => Promise<{
    getTextContent: () => Promise<{ items: RawPdfTextItem[] }>;
  }>;
  destroy?: () => Promise<void>;
}

interface PdfJsLegacyModule {
  getDocument: (params: {
    data: Uint8Array;
    useSystemFonts?: boolean;
    disableFontFace?: boolean;
    isEvalSupported?: boolean;
    verbosity?: number;
  }) => { promise: Promise<PdfJsDocument> };
}

const SUPPORTED_EXTS = new Set(['.pdf', '.ofx', '.ofc', '.csv', '.xlsx', '.xls', '.txt']);
const ROOT_DIR = process.cwd();
const FIXTURES_DIR = path.join(ROOT_DIR, 'fixtures');

function collectFixtureFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFixtureFiles(full));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (SUPPORTED_EXTS.has(ext)) {
        results.push(full);
      }
    }
  }
  return results.sort((a, b) => a.localeCompare(b));
}

async function parseFixtureFile(filePath: string): Promise<ParsedStatement> {
  const ext = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath);
  const buf = fs.readFileSync(filePath);

  if (ext === '.pdf') {
    const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsLegacyModule;
    const pdf = await pdfjs.getDocument({
      data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      useSystemFonts: true,
      disableFontFace: true,
      isEvalSupported: false,
      verbosity: 0,
    }).promise;

    try {
      const pages: Array<{ page: number; items: RawPdfTextItem[] }> = [];
      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const textContent = await page.getTextContent();
        pages.push({ page: pageNum, items: textContent.items });
      }
      const rows = groupDocumentPages(pages);
      return parsePdfRows(rows, { fileName });
    } finally {
      if (typeof pdf.destroy === 'function') {
        await pdf.destroy();
      }
    }
  }

  if (ext === '.xlsx' || ext === '.xls') {
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    return validateStatement(parseXlsx(ab, { fileName }));
  }

  const text = buf.toString('utf8');
  if (ext === '.ofx' || ext === '.ofc') {
    return validateStatement(parseOfx(text, { fileName }));
  }
  if (ext === '.csv') {
    return validateStatement(parseCsv(text, { fileName }));
  }
  return parseStatementText(text, { fileName });
}

const fixtureFiles = collectFixtureFiles(FIXTURES_DIR);

describe.skipIf(fixtureFiles.length === 0)('fixtures reais (snapshots + integridade)', () => {
  for (const filePath of fixtureFiles) {
    const relPath = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');

    it(`lê e valida ${relPath} sem erros`, async () => {
      const parsed = await parseFixtureFile(filePath);
      const snapshotPath = `${filePath}.expected.json`;

      if (!fs.existsSync(snapshotPath) || process.env.UPDATE_SNAPSHOTS === '1') {
        fs.writeFileSync(snapshotPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
      }

      const expected = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')) as ParsedStatement;
      expect(parsed).toEqual(expected);

      // Nenhuma fixture pode terminar com `error` em `issues`
      const errors = parsed.issues.filter((i) => i.severity === 'error');
      expect(errors).toEqual([]);
      expect(parsed.entries.length).toBeGreaterThan(0);
    });
  }
});
