import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { agruparTokensEmLinhas, type PdfRow } from './statementParser';

// Worker local empacotado pelo Vite (sem depender de CDN externa)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export async function extrairLinhasEstruturadasPDF(file: File): Promise<PdfRow[]> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const todasLinhas: PdfRow[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const linhasPagina = agruparTokensEmLinhas(pageNum, textContent.items as any[]);
    todasLinhas.push(...linhasPagina);
  }

  return todasLinhas;
}
