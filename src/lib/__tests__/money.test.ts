import { describe, expect, it } from 'vitest';
import { splitCents, sumCents, toCents, toReais } from '../money';

describe('src/lib/money.ts', () => {
  it('converte reais para centavos inteiros e volta sem perder precisão', () => {
    expect(toCents(0)).toBe(0);
    expect(toCents(-0)).toBe(0);
    expect(toCents(19.99)).toBe(1999);
    expect(toCents(0.1) + toCents(0.2)).toBe(30);
    expect(toReais(30)).toBe(0.3);
    expect(toReais(-0)).toBe(0);
    expect(toCents(Number.NaN)).toBe(0);
    expect(toReais(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('soma centavos inteiros evitando drift de ponto flutuante', () => {
    expect(sumCents([10, 20, 30])).toBe(60);
    expect(toReais(sumCents([toCents(0.1), toCents(0.2)]))).toBe(0.3);
    expect(sumCents([-100, 100])).toBe(0);
  });

  it('divide centavos em parcelas garantindo soma exata', () => {
    expect(splitCents(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(sumCents(splitCents(10000, 3))).toBe(10000);
    expect(splitCents(10001, 2)).toEqual([5001, 5000]);
    expect(splitCents(500, 1)).toEqual([500]);
  });
});
