/**
 * Agrupamento de tokens do pdfjs-dist em linhas estruturadas (`PdfRow`) preservando
 * coordenadas X/Y para detecção de colunas, remoção de cabeçalhos/rodapés repetidos
 * e anexação de linhas de continuação (Fase 3.3).
 */
import type { PdfRow, PdfToken } from '../types';

/** Constantes configuráveis das heurísticas de agrupamento PDF. */
export const PDF_GROUPING_CONFIG = {
  /** Altura de fonte padrão caso o item do pdfjs não informe altura/transform. */
  defaultFontHeight: 10,
  /** Tolerância vertical relativa à altura da fonte (metade da altura). */
  yToleranceFontRatio: 0.5,
  /** Limite mínimo/máximo de tolerância vertical em pontos PDF. */
  minYTolerance: 2.0,
  maxYTolerance: 8.0,
  /**
   * Limiar de espaço entre tokens expresso como fração da largura média de caractere.
   * Acima disso insere espaço; abaixo concatena direto (evita "M E R C A D O").
   */
  spaceGapCharWidthRatio: 0.25,
  /** Largura média de caractere fallback quando `width` vier zerado. */
  fallbackCharWidth: 4.5,
  /** Tolerância vertical (pt) para considerar que um cabeçalho/rodapé se repete na mesma faixa entre páginas. */
  repeatedBandYTolerance: 15,
} as const;

export interface RawPdfTextItem {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
}

interface InternalToken extends PdfToken {
  y: number;
  fontHeight: number;
}

const REGEX_TEM_DATA =
  /\b(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\s+de\s+[a-zç]{3,9}\s+de\s+\d{4})\b/i;

const REGEX_TEM_VALOR =
  /(?:[-+]\s*(?:R\$\s*)?|(?:R\$\s*)[-+]\s*|R\$\s*|\b)\d{1,3}(?:\.\d{3})*,\d{2}(?:\s*[dDcC]|-)?(?!\d)/i;

function normalizarTexto(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extrairAlturaFonte(item: RawPdfTextItem): number {
  if (typeof item.height === 'number' && item.height > 0.5) {
    return item.height;
  }
  const t = item.transform;
  if (Array.isArray(t) && t.length >= 4) {
    const scaleY = Math.hypot(t[2] || 0, t[3] || 0);
    if (scaleY > 0.5) return scaleY;
    const scaleX = Math.hypot(t[0] || 0, t[1] || 0);
    if (scaleX > 0.5) return scaleX;
  }
  return PDF_GROUPING_CONFIG.defaultFontHeight;
}

function estimarLarguraCaractere(token: PdfToken): number {
  const len = token.text.length;
  if (len > 0 && token.width > 0) {
    return token.width / len;
  }
  return PDF_GROUPING_CONFIG.fallbackCharWidth;
}

/**
 * Ordena tokens por X e junta com espaço somente quando o vão passar de um limiar
 * proporcional à largura média do caractere (evita "M E R C A D O" e evita colar palavras).
 */
export function joinRowTokens(tokens: PdfToken[]): string {
  if (tokens.length === 0) return '';
  const ordered = [...tokens].sort((a, b) => a.x - b.x);
  let linha = ordered[0].text;

  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1];
    const curr = ordered[i];
    const gap = curr.x - (prev.x + prev.width);

    const charWidth = Math.min(estimarLarguraCaractere(prev), estimarLarguraCaractere(curr));
    const spaceThreshold = charWidth * PDF_GROUPING_CONFIG.spaceGapCharWidthRatio;

    // Caso especial: número partido em dois tokens muito próximos ("1." + "234,56" ou "-" + "12,00")
    const continuacaoNumerica =
      gap < charWidth * 0.9 &&
      ((/[-+R$.\d,]$/i.test(prev.text) && /^[.\d,]/.test(curr.text)) ||
        (/\d$/.test(prev.text) && /^,\d{2}\b/.test(curr.text)));

    if (gap <= spaceThreshold || continuacaoNumerica) {
      linha += curr.text;
    } else {
      linha += ` ${curr.text}`;
    }
  }

  return linha
    .replace(/(\d)\.\s+(\d{3}\b)/g, '$1.$2')
    .replace(/(\d),\s+(\d{2}\b)/g, '$1,$2')
    .replace(/(-)\s+(R\$)/gi, '$1$2')
    .trim();
}

/**
 * Agrupa itens brutos de uma página do pdfjs-dist em linhas ordenadas de cima para baixo (Y desc).
 * Tolerância vertical = metade da altura da fonte.
 */
export function groupPageTokens(page: number, rawItems: RawPdfTextItem[]): PdfRow[] {
  const grupos: Array<{
    ySum: number;
    fontHeightSum: number;
    tokens: InternalToken[];
  }> = [];

  for (const item of rawItems) {
    const text = String(item.str ?? '')
      .replace(/\u00a0/g, ' ')
      .replace(/[\u2212\u2013\u2014]/g, '-')
      .trim();
    if (!text) continue;

    const x = Number(item.transform?.[4]) || 0;
    const y = Number(item.transform?.[5]) || 0;
    const width = Number(item.width) || 0;
    const fontHeight = extrairAlturaFonte(item);

    let alvo: (typeof grupos)[number] | undefined;
    let menorDist = Infinity;

    for (const g of grupos) {
      const yMedio = g.ySum / g.tokens.length;
      const avgFont = g.fontHeightSum / g.tokens.length;
      const baseFont = Math.max(avgFont, fontHeight);
      const tol = Math.min(
        PDF_GROUPING_CONFIG.maxYTolerance,
        Math.max(
          PDF_GROUPING_CONFIG.minYTolerance,
          baseFont * PDF_GROUPING_CONFIG.yToleranceFontRatio
        )
      );
      const dist = Math.abs(yMedio - y);
      if (dist <= tol && dist < menorDist) {
        menorDist = dist;
        alvo = g;
      }
    }

    if (!alvo) {
      grupos.push({
        ySum: y,
        fontHeightSum: fontHeight,
        tokens: [{ text, x, width, y, fontHeight }],
      });
    } else {
      alvo.ySum += y;
      alvo.fontHeightSum += fontHeight;
      alvo.tokens.push({ text, x, width, y, fontHeight });
    }
  }

  // Ordena de cima para baixo na página (no PDF, Y cresce para cima)
  grupos.sort((a, b) => b.ySum / b.tokens.length - a.ySum / a.tokens.length);

  return grupos.map((g) => {
    const sortedTokens: PdfToken[] = g.tokens
      .sort((a, b) => a.x - b.x)
      .map(({ text, x, width }) => ({ text, x, width }));
    return {
      page,
      y: g.ySum / g.tokens.length,
      text: joinRowTokens(sortedTokens),
      tokens: sortedTokens,
    };
  });
}

function pareceCabecalhoTabela(norm: string): boolean {
  return norm.includes('data') && norm.includes('valor');
}

/**
 * Detecta e descarta cabeçalhos e rodapés repetidos entre páginas (>= 2 páginas).
 * - Cabeçalhos de tabela repetidos (ex.: "Data Lançamentos Descrição Valor (R$) Saldo (R$)"):
 *   mantém a primeira ocorrência (para calibração de colunas) e descarta as repetições.
 * - Demais cabeçalhos/rodapés repetidos na mesma faixa Y (ex.: SAC / Ouvidoria / "Fale com a gente"):
 *   descarta todas as ocorrências.
 */
export function removeRepeatedHeadersFooters(rows: PdfRow[]): PdfRow[] {
  const pages = new Set(rows.map((r) => r.page));
  if (pages.size < 2) return rows;

  // Mapeia texto normalizado -> lista de ocorrências { idx, page, y }
  const porTexto = new Map<string, Array<{ idx: number; page: number; y: number }>>();
  rows.forEach((row, idx) => {
    const norm = normalizarTexto(row.text);
    if (!norm || norm.length < 4) return;
    // Linhas que parecem lançamentos (com data e valor) nunca são descartadas como rodapé
    if (REGEX_TEM_DATA.test(row.text) && REGEX_TEM_VALOR.test(row.text)) return;

    const lista = porTexto.get(norm) ?? [];
    lista.push({ idx, page: row.page, y: row.y });
    porTexto.set(norm, lista);
  });

  const removerIndices = new Set<number>();

  for (const [norm, ocorrencias] of porTexto.entries()) {
    const paginasDistintas = new Set(ocorrencias.map((o) => o.page));
    if (paginasDistintas.size < 2) continue;

    // Verifica se ao menos 2 páginas repetem esse texto na mesma faixa Y
    const temFaixaRepetida = ocorrencias.some((a) =>
      ocorrencias.some(
        (b) =>
          b.page !== a.page &&
          Math.abs(b.y - a.y) <= PDF_GROUPING_CONFIG.repeatedBandYTolerance
      )
    );
    if (!temFaixaRepetida) continue;

    if (pareceCabecalhoTabela(norm)) {
      // Mantém a 1ª ocorrência para calibração de X das colunas; remove as repetições seguintes
      for (let i = 1; i < ocorrencias.length; i++) {
        removerIndices.add(ocorrencias[i].idx);
      }
    } else {
      for (const o of ocorrencias) {
        removerIndices.add(o.idx);
      }
    }
  }

  if (removerIndices.size === 0) return rows;
  return rows.filter((_row, idx) => !removerIndices.has(idx));
}

/**
 * Anexa linhas de continuação (sem data e sem valor monetário, imediatamente abaixo
 * de uma linha que contém data e valor) à linha anterior.
 * Útil para layouts simples ou texto genérico; parsers com múltiplas colunas (como Itaú)
 * podem consumir as linhas com tokens preservados para juntar coluna a coluna.
 */
export function attachContinuationRows(rows: PdfRow[]): PdfRow[] {
  const resultado: PdfRow[] = [];

  for (const row of rows) {
    const text = row.text.trim();
    if (!text) continue;

    const temData = REGEX_TEM_DATA.test(text);
    const temValor = REGEX_TEM_VALOR.test(text);
    const anterior = resultado[resultado.length - 1];

    const anteriorEhLancamento =
      anterior !== undefined &&
      REGEX_TEM_DATA.test(anterior.text) &&
      REGEX_TEM_VALOR.test(anterior.text);

    if (!temData && !temValor && anteriorEhLancamento) {
      anterior.text = `${anterior.text} ${text}`.replace(/\s+/g, ' ').trim();
      anterior.tokens = [...anterior.tokens, ...row.tokens];
    } else {
      resultado.push({
        page: row.page,
        y: row.y,
        text: row.text,
        tokens: [...row.tokens],
      });
    }
  }

  return resultado;
}

/**
 * Pipeline completo de agrupamento para todas as páginas de um PDF:
 * agrupa tokens por Y/X em cada página e remove cabeçalhos/rodapés repetidos.
 */
export function groupDocumentPages(
  pages: Array<{ page: number; items: RawPdfTextItem[] }>
): PdfRow[] {
  const todas: PdfRow[] = [];
  for (const p of pages) {
    todas.push(...groupPageTokens(p.page, p.items));
  }
  return removeRepeatedHeadersFooters(todas);
}
