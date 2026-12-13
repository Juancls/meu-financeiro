/**
 * Utilitários monetários em centavos inteiros (sem aritmética de ponto flutuante).
 */

/**
 * Converte texto monetário no padrão brasileiro para centavos inteiros.
 * Aceita:
 * - `1.234,56`, `-1.234,56`, `+1.234,56`, `1.234,56-`, `(1.234,56)`
 * - `R$ 1.234,56`, `-R$ 1.234,56`, `R$ -1.234,56`, `R$ (1.234,56)`
 * - `1.234,56 D` (negativo), `1.234,56 C` (positivo)
 * Retorna `null` se não for um valor monetário válido.
 */
export function parseBRLToCents(input: string): number | null {
  if (typeof input !== 'string') return null;

  let s = input
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .trim();

  if (!s) return null;

  let negativeCount = 0;
  let positiveCount = 0;

  // Parênteses contábeis: "(1.234,56)" ou "(R$ 1.234,56)" ou "R$ (1.234,56)"
  const strippedCurrencyOutside = s.replace(/^R\$\s*/i, '');
  if (strippedCurrencyOutside.startsWith('(') && strippedCurrencyOutside.endsWith(')')) {
    negativeCount += 1;
    s = strippedCurrencyOutside.slice(1, -1).trim();
  }

  // Remove símbolo R$ (pode aparecer antes ou depois do sinal)
  s = s.replace(/R\$/gi, '').trim();
  if (!s) return null;

  // Sufixo D (débito = negativo) ou C (crédito = positivo)
  const dcMatch = s.match(/^(.*?)\s*([dDcC])$/);
  if (dcMatch) {
    const marker = dcMatch[2].toUpperCase();
    if (marker === 'D') negativeCount += 1;
    else positiveCount += 1;
    s = dcMatch[1].trim();
  }

  // Sinal no início
  if (s.startsWith('-')) {
    negativeCount += 1;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    positiveCount += 1;
    s = s.slice(1).trim();
  }

  // Sinal no fim ("1.234,56-")
  if (s.endsWith('-')) {
    negativeCount += 1;
    s = s.slice(0, -1).trim();
  } else if (s.endsWith('+')) {
    positiveCount += 1;
    s = s.slice(0, -1).trim();
  }

  // Rejeita sinais conflitantes ou duplicados (ex.: "--10,00", "-10,00-", "+10,00 D")
  if (negativeCount + positiveCount > 1) return null;

  // Não pode restar espaço no meio do número
  if (!s || /\s/.test(s)) return null;

  let integerPart: string;
  let decimalPart: string;

  if (s.includes(',')) {
    const parts = s.split(',');
    if (parts.length !== 2) return null;
    [integerPart, decimalPart] = parts;

    if (!integerPart || !decimalPart) return null;
    if (!/^\d{1,2}$/.test(decimalPart)) return null;

    if (integerPart.includes('.')) {
      if (!/^\d{1,3}(?:\.\d{3})+$/.test(integerPart)) return null;
      integerPart = integerPart.replace(/\./g, '');
    } else if (!/^\d+$/.test(integerPart)) {
      return null;
    }
  } else {
    // Sem vírgula: aceita inteiro puro ("100") ou milhar BR válido ("1.000")
    if (s.includes('.')) {
      if (!/^\d{1,3}(?:\.\d{3})+$/.test(s)) return null;
      integerPart = s.replace(/\./g, '');
    } else if (/^\d+$/.test(s)) {
      integerPart = s;
    } else {
      return null;
    }
    decimalPart = '00';
  }

  const normalizedDecimals = decimalPart.padEnd(2, '0');
  const absCents = parseInt(integerPart, 10) * 100 + parseInt(normalizedDecimals, 10);
  if (!Number.isSafeInteger(absCents)) return null;
  if (absCents === 0) return 0;

  return negativeCount > 0 ? -absCents : absCents;
}

/**
 * Converte texto monetário no padrão US/OFX (ex.: "-1234.56", "1,234.56", "50.5")
 * para centavos inteiros sem ponto flutuante.
 */
export function parseUSToCents(input: string): number | null {
  if (typeof input !== 'string') return null;
  let s = input
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/R\$|\$/gi, '')
    .trim();

  if (!s) return null;

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith('-')) {
    if (negative) return null;
    negative = true;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    if (negative) return null;
    s = s.slice(1).trim();
  }

  if (!s || /\s/.test(s)) return null;

  let integerPart: string;
  let decimalPart = '00';

  if (s.includes('.')) {
    const parts = s.split('.');
    if (parts.length !== 2) return null;
    [integerPart, decimalPart] = parts;
    if (integerPart === '') integerPart = '0';
    if (!/^\d{1,2}$/.test(decimalPart)) return null;
    if (integerPart.includes(',')) {
      if (!/^\d{1,3}(?:,\d{3})+$/.test(integerPart)) return null;
      integerPart = integerPart.replace(/,/g, '');
    } else if (!/^\d+$/.test(integerPart)) {
      return null;
    }
  } else {
    if (s.includes(',')) {
      if (!/^\d{1,3}(?:,\d{3})+$/.test(s)) return null;
      integerPart = s.replace(/,/g, '');
    } else if (/^\d+$/.test(s)) {
      integerPart = s;
    } else {
      return null;
    }
  }

  const absCents = parseInt(integerPart, 10) * 100 + parseInt(decimalPart.padEnd(2, '0'), 10);
  if (!Number.isSafeInteger(absCents)) return null;
  if (absCents === 0) return 0;
  return negative ? -absCents : absCents;
}

/**
 * Formata centavos inteiros no padrão brasileiro (ex.: 123456 → "R$ 1.234,56").
 * Usa aritmética inteira para evitar qualquer imprecisão de ponto flutuante.
 */
export function formatCents(cents: number): string {
  const rounded = Math.round(cents);
  const negative = rounded < 0;
  const abs = Math.abs(rounded);
  const reais = Math.floor(abs / 100);
  const centavos = abs % 100;

  const reaisStr = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const centavosStr = String(centavos).padStart(2, '0');

  return `${negative ? '-' : ''}R$ ${reaisStr},${centavosStr}`;
}
