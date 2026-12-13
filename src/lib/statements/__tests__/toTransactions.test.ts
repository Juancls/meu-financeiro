import { describe, it, expect } from 'vitest';
import { computeImportHash } from '../importHash';
import type { ParsedStatement } from '../types';
import { centsToReais, toTransactions } from '../toTransactions';

describe('centsToReais', () => {
  it('converte centavos inteiros para reais sem imprecisão de ponto flutuante', () => {
    expect(centsToReais(0)).toBe(0);
    expect(centsToReais(5)).toBe(0.05);
    expect(centsToReais(100000)).toBe(1000);
    expect(centsToReais(123456)).toBe(1234.56);
    expect(centsToReais(-1261)).toBe(-12.61);
  });
});

describe('toTransactions', () => {
  const baseStatement: ParsedStatement = {
    kind: 'bank_statement',
    bank: 'itau',
    format: 'pdf',
    period: { start: '2026-11-01', end: '2026-11-30' },
    openingBalanceCents: -1214,
    closingBalanceCents: 108721,
    entries: [
      {
        date: '2026-11-30',
        rawDescription: 'COMPRA DÉBITO CANTINA SERRA & SOARES',
        amountCents: -1600,
        source: { page: 1, line: 17 },
      },
      {
        date: '2026-11-28',
        rawDescription: 'SALÁRIO W W W DISTRIBUIDORA E IMPORTAD',
        amountCents: 125100,
        source: { page: 1, line: 22 },
      },
    ],
    issues: [],
  };

  it('converte entradas e saídas em centavos para Transaction[] na borda', () => {
    const txns = toTransactions(baseStatement, {
      responsavel: 'Juan',
      defaultTags: ['#Itaú'],
      createId: (_e, i) => `id-${i}`,
    });

    expect(txns).toEqual([
      {
        id: 'id-0',
        tipo: 'despesa',
        valor: 16,
        data: '2026-11-30',
        local: 'COMPRA DÉBITO CANTINA SERRA & SOARES',
        categoria: 'Outros',
        tags: ['#Itaú'],
        metodoPagamento: 'Pix/Débito',
        descricaoOriginal: 'COMPRA DÉBITO CANTINA SERRA & SOARES',
        origem: 'importacao_extrato',
        importHash: computeImportHash('2026-11-30', -1600, 'COMPRA DÉBITO CANTINA SERRA & SOARES', 1),
        responsavel: 'Juan',
        pendenteSync: false,
      },
      {
        id: 'id-1',
        tipo: 'receita',
        valor: 1251,
        data: '2026-11-28',
        local: 'SALÁRIO W W W DISTRIBUIDORA E IMPORTAD',
        categoria: 'Outros',
        tags: ['#Itaú'],
        metodoPagamento: 'Pix/Débito',
        descricaoOriginal: 'SALÁRIO W W W DISTRIBUIDORA E IMPORTAD',
        origem: 'importacao_extrato',
        importHash: computeImportHash('2026-11-28', 125100, 'SALÁRIO W W W DISTRIBUIDORA E IMPORTAD', 1),
        responsavel: 'Juan',
        pendenteSync: false,
      },
    ]);
  });

  it('aplica classificação externa, tag de cartão e parcelaInfo quando fornecidos', () => {
    const cardStmt: ParsedStatement = {
      kind: 'card_statement',
      bank: 'itau',
      format: 'pdf',
      entries: [
        {
          date: '2026-11-15',
          rawDescription: 'LOJA EXEMPLO 03/10',
          amountCents: -3334,
          card: {
            kind: 'purchase',
            installment: { current: 3, total: 10 },
          },
          source: { page: 1, line: 5 },
        },
      ],
      issues: [],
    };

    const txns = toTransactions(cardStmt, {
      responsavel: 'Ana',
      cartaoNome: 'Itaú Click',
      createId: () => 'card-1',
      classify: () => ({
        tipo: 'despesa',
        categoria: 'Compras',
        local: 'Loja Exemplo',
      }),
    });

    expect(txns).toHaveLength(1);
    expect(txns[0]).toEqual({
      id: 'card-1',
      tipo: 'despesa',
      valor: 33.34,
      data: '2026-11-15',
      local: 'Loja Exemplo',
      categoria: 'Compras',
      tags: ['#cartao:Itaú Click'],
      metodoPagamento: 'Cartão de Crédito',
      parcelaInfo: '3/10',
      parcelaNumero: 3,
      parcelaTotal: 10,
      descricaoOriginal: 'LOJA EXEMPLO 03/10',
      origem: 'importacao_fatura',
      importHash: computeImportHash('2026-11-15', -3334, 'LOJA EXEMPLO 03/10', 1),
      responsavel: 'Ana',
      pendenteSync: false,
    });
  });
});
