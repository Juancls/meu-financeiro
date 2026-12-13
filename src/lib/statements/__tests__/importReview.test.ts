import { describe, it, expect } from 'vitest';
import type { CreditCard, Transaction } from '../../../types';
import type { LearnedRule } from '../../categorization';
import {
  applyCategoryToSameKey,
  buildReviewFromParsedStatement,
  finalizeReviewForImport,
  sortReviewItems,
} from '../importReview';
import type { ParsedStatement } from '../types';

const CARTAO: CreditCard = {
  id: 'c1',
  nome: 'Itaú Click',
  diaFechamento: 10,
  diaVencimento: 17,
  limite: 2500,
  responsavel: 'Juan',
};

const REGRA_APRENDIDA: LearnedRule = {
  id: 'rule:despesa:marukai',
  key: 'marukai',
  matchType: 'exact',
  type: 'despesa',
  category: 'Comida',
  timesConfirmed: 3,
  timesOverridden: 0,
  autoApply: true,
  updatedAt: '2026-11-01T00:00:00Z',
};

describe('importReview — Fase 8', () => {
  it('ordena primeiro sem categoria, depois confiança baixa, depois automáticos, e destaca BALANCE_MISMATCH', () => {
    const parsed: ParsedStatement = {
      kind: 'bank_statement',
      bank: 'itau',
      format: 'pdf',
      period: { start: '2026-11-01', end: '2026-11-30' },
      openingBalanceCents: 100000,
      closingBalanceCents: 90000,
      entries: [
        // 0: regra aprendida alta (automático)
        { date: '2026-11-28', rawDescription: 'COMPRA DÉBITO - MARUKAI', amountCents: -2000, source: { page: 1, line: 1 } },
        // 1: palavra-chave padrão (confiança baixa)
        { date: '2026-11-25', rawDescription: 'COMPRA DÉBITO - UBER TRIP', amountCents: -1500, source: { page: 1, line: 2 } },
        // 2: sem categoria (nenhuma regra) + BALANCE_MISMATCH
        { date: '2026-11-20', rawDescription: 'COMPRA DÉBITO - LOJA DESCONHECIDA', amountCents: -3000, source: { page: 1, line: 3 } },
        // 3: outro mês (deve ir para ignoradosOutroMes)
        { date: '2026-10-30', rawDescription: 'COMPRA DÉBITO - ANTERIOR', amountCents: -500, source: { page: 1, line: 4 } },
      ],
      issues: [
        {
          severity: 'error',
          code: 'BALANCE_MISMATCH',
          entryIndex: 2,
          rawLine: '20/11/2026 LINHA PERDIDA -35,00',
          message: 'Divergência de saldo',
        },
      ],
    };

    const res = buildReviewFromParsedStatement(parsed, {
      statementId: 's1',
      fileName: 'extrato.pdf',
      mesAlvo: '2026-11',
      contaId: 'casal',
      pessoa1: 'Juan',
      pessoa2: 'Ana',
      responsavelPadrao: 'Juan',
      cartoes: [CARTAO],
      faturasTotais: [],
      transacoesExistentes: [],
      learnedRules: [REGRA_APRENDIDA],
    });

    expect(res.ignoradosOutroMes).toBe(1);
    expect(res.summary.balanceCheck).toBe('error');
    expect(res.saldoFimMes).toMatchObject({
      mes: '2026-11',
      banco: 'Itaú',
      saldoFinal: 900,
      origem: 'importacao',
    });

    const ordenados = sortReviewItems(res.items);
    expect(ordenados.map((i) => i.normalizedKey)).toEqual([
      'loja desconhecida', // 1º sem categoria
      'uber trip', // 2º confiança baixa
      'marukai', // 3º automático (alta)
    ]);
    expect(ordenados[0].rowIssues).toHaveLength(1);
    expect(ordenados[0].rowIssues[0].code).toBe('BALANCE_MISMATCH');
  });

  it('aplica categoria em lote para todos os itens com a mesma normalizedKey', () => {
    const parsed: ParsedStatement = {
      kind: 'bank_statement',
      bank: 'itau',
      format: 'pdf',
      entries: [
        { date: '2026-11-10', rawDescription: 'COMPRA DÉBITO - HAMASAKI ALIMENTOS', amountCents: -5300, source: { page: 1, line: 1 } },
        { date: '2026-11-15', rawDescription: 'PAGAMENTO DE PIX QR CODE - HAMASAKI ALIMENTOS', amountCents: -4100, source: { page: 1, line: 2 } },
        { date: '2026-11-16', rawDescription: 'COMPRA DÉBITO - OUTRA LOJA', amountCents: -1000, source: { page: 1, line: 3 } },
      ],
      issues: [],
    };

    const res = buildReviewFromParsedStatement(parsed, {
      statementId: 's2',
      fileName: 'extrato.pdf',
      mesAlvo: '2026-11',
      contaId: 'casal',
      pessoa1: 'Juan',
      pessoa2: 'Ana',
      responsavelPadrao: 'Juan',
      cartoes: [],
      faturasTotais: [],
      transacoesExistentes: [],
      learnedRules: [],
    });

    const atualizados = applyCategoryToSameKey(res.items, 'hamasaki alimentos', 'despesa', 'Comida');
    expect(atualizados[0].categoria).toBe('Comida');
    expect(atualizados[1].categoria).toBe('Comida');
    expect(atualizados[2].categoria).toBe('');
  });

  it('separa pagamento de fatura com cobertura parcial sem pré-seleção e gera transações + learningEntries na confirmação', () => {
    const comprasExistentes: Transaction[] = [
      {
        id: 'compra-1',
        tipo: 'despesa',
        valor: 350,
        data: '2026-10-25',
        local: 'Mercado',
        categoria: 'Comida',
        tags: ['#cartao:Itaú Click'],
        metodoPagamento: 'Cartão de Crédito',
        responsavel: 'Juan',
      },
    ];

    const parsed: ParsedStatement = {
      kind: 'bank_statement',
      bank: 'itau',
      format: 'pdf',
      entries: [
        { date: '2026-11-17', rawDescription: 'PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M', amountCents: -50000, source: { page: 1, line: 1 } },
        {
          date: '2026-11-18',
          rawDescription: 'LOJA PARCELADA',
          amountCents: -3334,
          card: { kind: 'purchase', installment: { current: 3, total: 10 } },
          source: { page: 1, line: 2 },
        },
      ],
      issues: [],
    };

    const res = buildReviewFromParsedStatement(parsed, {
      statementId: 's3',
      fileName: 'extrato.pdf',
      mesAlvo: '2026-11',
      contaId: 'casal',
      pessoa1: 'Juan',
      pessoa2: 'Ana',
      responsavelPadrao: 'Juan',
      cartoes: [CARTAO],
      faturasTotais: [],
      transacoesExistentes: comprasExistentes,
      learnedRules: [],
    });

    // Pagamento de fatura com 70% de cobertura -> nada pré-selecionado
    expect(res.invoicePayments).toHaveLength(1);
    expect(res.invoicePayments[0].selectedAction).toBeNull();
    expect(res.items).toHaveLength(1);
    expect(res.items[0].parcelaInfo).toBe('3/10');

    // Usuário escolhe categoria na linha normal e ação (b) no pagamento de fatura
    const itemsRevisados = res.items.map((i) => ({ ...i, categoria: 'Compras' }));
    const pagsRevisados = res.invoicePayments.map((p) => ({
      ...p,
      selectedAction: 'expense_difference_only' as const,
    }));

    const { transactions, learningEntries } = finalizeReviewForImport(
      itemsRevisados,
      pagsRevisados
    );

    // 1 compra + 1 transferência interna (500) + 1 despesa diferença (150 em Cartão (não detalhado))
    expect(transactions).toHaveLength(3);
    expect(transactions[0].parcelaInfo).toBe('3/10');
    expect(transactions[1].tipo).toBe('transferencia_interna');
    expect(transactions[2]).toMatchObject({
      tipo: 'despesa',
      valor: 150,
      categoria: 'Cartão (não detalhado)',
    });

    // Apenas a linha normal revisada entra em learningEntries
    expect(learningEntries).toHaveLength(1);
    expect(learningEntries[0]).toMatchObject({
      rawDescription: 'LOJA PARCELADA',
      type: 'despesa',
      category: 'Compras',
      reviewed: true,
    });
  });
});
