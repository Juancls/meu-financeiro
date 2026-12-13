/**
 * Utilitários reutilizáveis de aritmética monetária em centavos inteiros.
 */

/** Converte valor em reais (`number`) para centavos inteiros. */
export function toCents(reais: number): number {
  if (!Number.isFinite(reais)) return 0;
  const cents = Math.round(reais * 100);
  return cents === 0 ? 0 : cents;
}

/** Converte centavos inteiros para reais (`number`) na borda. */
export function toReais(cents: number): number {
  if (!Number.isFinite(cents)) return 0;
  const rounded = Math.round(cents);
  return rounded === 0 ? 0 : rounded / 100;
}

/** Soma uma lista de valores em centavos inteiros. */
export function sumCents(values: readonly number[]): number {
  let total = 0;
  for (const v of values) {
    total += Math.round(v);
  }
  return total === 0 ? 0 : total;
}

/** Soma uma lista de valores em reais convertendo para centavos inteiros antes de somar. */
export function sumReais(values: readonly number[]): number {
  return toReais(sumCents(values.map(toCents)));
}

/**
 * Divide `totalCents` em `parts` parcelas inteiras sem perder nem criar centavos.
 * As primeiras `resto` parcelas recebem `base + 1`, garantindo soma exata === `totalCents`.
 */
export function splitCents(totalCents: number, parts: number): number[] {
  const n = Math.max(1, Math.floor(parts));
  const total = Math.round(totalCents);
  const base = Math.floor(total / n);
  const resto = total - base * n;
  return Array.from({ length: n }, (_v, idx) => (idx < resto ? base + 1 : base));
}
