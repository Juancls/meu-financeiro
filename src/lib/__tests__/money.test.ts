import { describe, expect, it } from 'vitest';
import { calcularCicloCartao, type CreditCard, type Transaction } from '../../types';
import { splitCents, sumCents, sumReais, toCents, toReais } from '../money';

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

  it('soma centavos inteiros e listas em reais evitando drift de ponto flutuante', () => {
    expect(sumCents([10, 20, 30])).toBe(60);
    expect(toReais(sumCents([toCents(0.1), toCents(0.2)]))).toBe(0.3);
    expect(sumCents([-100, 100])).toBe(0);
    expect(sumReais([0.1, 0.2])).toBe(0.3);
    expect(sumReais([19.99, 19.99, 19.99])).toBe(59.97);
    expect(sumReais([100.1, -50.05, -50.05])).toBe(0);
  });

  it('divide centavos em parcelas garantindo soma exata', () => {
    expect(splitCents(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(sumCents(splitCents(10000, 3))).toBe(10000);
    expect(splitCents(10001, 2)).toEqual([5001, 5000]);
    expect(splitCents(500, 1)).toEqual([500]);
  });

  it('calcularCicloCartao soma compras em centavos inteiros sem drift decimal', () => {
    const cartao: CreditCard = {
      id: 'c1',
      nome: 'Cartão Teste',
      diaFechamento: 25,
      limite: 5000,
    };
    const ref = new Date(2026, 3, 15); // 15/04/2026 -> ciclo 26/03 a 25/04
    const transacoes: Transaction[] = [
      {
        id: 't1',
        tipo: 'despesa',
        valor: 0.1,
        data: '2026-04-05',
        local: 'Compra A',
        categoria: 'Outros',
        tags: ['#cartao:Cartão Teste'],
        metodoPagamento: 'Cartão de Crédito',
        responsavel: 'Pessoa 1',
      },
      {
        id: 't2',
        tipo: 'despesa',
        valor: 0.2,
        data: '2026-04-10',
        local: 'Compra B',
        categoria: 'Outros',
        tags: ['#cartao:Cartão Teste'],
        metodoPagamento: 'Cartão de Crédito',
        responsavel: 'Pessoa 1',
      },
    ];
    const ciclo = calcularCicloCartao(cartao, transacoes, ref);
    expect(ciclo.gastoCiclo).toBe(0.3);
  });
});
