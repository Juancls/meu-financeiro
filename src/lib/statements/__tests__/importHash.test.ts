import { describe, expect, it } from 'vitest';
import {
  computeImportHash,
  computeImportHashesForEntries,
  sha256Hex,
} from '../importHash';
import {
  buildReviewFromParsedStatement,
  finalizeReviewForImport,
} from '../importReview';
import type { ParsedStatement } from '../types';

describe('Fase 8 — import_hash, descricao_original e deduplicação por hash', () => {
  it('sha256Hex produz digest padrão conhecido', () => {
    // Vetor FIPS 180-4 para "abc"
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('numera ocorrências idênticas no mesmo arquivo gerando hashes distintos, mas estáveis em reimportação', () => {
    const entries = [
      { date: '2026-04-10', amountCents: -550, rawDescription: 'COMPRA NO DEBITO PADARIA A' },
      { date: '2026-04-10', amountCents: -550, rawDescription: 'COMPRA NO DEBITO PADARIA A' },
      { date: '2026-04-10', amountCents: -1200, rawDescription: 'COMPRA NO DEBITO PADARIA A' },
    ];

    const h1 = computeImportHashesForEntries(entries);
    const h2 = computeImportHashesForEntries(entries);

    expect(h1).toEqual(h2);
    expect(h1[0]).not.toBe(h1[1]);
    expect(h1[0]).toBe(computeImportHash('2026-04-10', -550, 'COMPRA NO DEBITO PADARIA A', 1));
    expect(h1[1]).toBe(computeImportHash('2026-04-10', -550, 'COMPRA NO DEBITO PADARIA A', 2));
  });

  it('grava origem="importacao_extrato", descricaoOriginal e importHash, e detecta reimportação mesmo se local foi renomeado', () => {
    const parsed: ParsedStatement = {
      kind: 'bank_statement',
      bank: 'itau',
      format: 'pdf',
      period: { start: '2026-04-01', end: '2026-04-30' },
      entries: [
        {
          date: '2026-04-10',
          rawDescription: 'PIX ENVIADO MERCADO CENTRAL 10/04',
          amountCents: -8990,
          source: { page: 1, line: 1 },
        },
      ],
      issues: [],
    };

    const primeira = buildReviewFromParsedStatement(parsed, {
      statementId: 's1',
      fileName: 'extrato.pdf',
      mesAlvo: '2026-04',
      contaId: 'casal',
      pessoa1: 'PessoaUm',
      pessoa2: 'PessoaDois',
      responsavelPadrao: 'PessoaUm',
      cartoes: [],
      faturasTotais: [],
      transacoesExistentes: [],
      learnedRules: [],
    });

    expect(primeira.items[0].jaImportado).toBe(false);
    // Usuário renomeia o local na primeira importação
    const itensRenomeados = primeira.items.map((i) => ({
      ...i,
      local: 'Compras da semana',
      categoria: 'Mercado',
    }));
    const { transactions } = finalizeReviewForImport(itensRenomeados, []);

    expect(transactions).toHaveLength(1);
    expect(transactions[0].origem).toBe('importacao_extrato');
    expect(transactions[0].descricaoOriginal).toBe('PIX ENVIADO MERCADO CENTRAL 10/04');
    expect(transactions[0].importHash).toHaveLength(64);

    // Segunda importação do mesmo arquivo: detectada como duplicata pelo importHash mesmo com `local` diferente
    const segunda = buildReviewFromParsedStatement(parsed, {
      statementId: 's2',
      fileName: 'extrato.pdf',
      mesAlvo: '2026-04',
      contaId: 'casal',
      pessoa1: 'PessoaUm',
      pessoa2: 'PessoaDois',
      responsavelPadrao: 'PessoaUm',
      cartoes: [],
      faturasTotais: [],
      transacoesExistentes: transactions,
      learnedRules: [],
    });

    expect(segunda.items[0].jaImportado).toBe(true);
    expect(segunda.items[0].selecionado).toBe(false);
  });
});
