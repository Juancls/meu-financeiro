/**
 * Extrator de linhas estruturadas (`PdfRow[]`) a partir de um `File` PDF no navegador
 * usando `pdfjs-dist` e o pipeline de `groupLines.ts`.
 */
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfRow } from '../types';
import { groupDocumentPages, type RawPdfTextItem } from './groupLines';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export async function extractPdfRowsFromBuffer(data: ArrayBuffer | Uint8Array): Promise<PdfRow[]> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const pages: Array<{ page: number; items: RawPdfTextItem[] }> = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const items: RawPdfTextItem[] = textContent.items.map((item) => {
      if ('str' in item) {
        return {
          str: item.str,
          transform: item.transform,
          width: item.width,
          height: item.height,
        };
      }
      return {};
    });
    pages.push({ page: pageNum, items });
  }

  return groupDocumentPages(pages);
}

export async function extractPdfRows(file: File): Promise<PdfRow[]> {
  const arrayBuffer = await file.arrayBuffer();
  return extractPdfRowsFromBuffer(arrayBuffer);
}
