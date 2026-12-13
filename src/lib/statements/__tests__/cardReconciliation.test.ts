import { describe, it, expect } from 'vitest';
import type { CreditCard, FaturaCartaoTotal, Transaction } from '../../../types';
import { calcularCicloFechadoAnterior, gerarLancamentosCompraCredito } from '../../creditPurchases';
import {
  CATEGORIA_CARTAO_NAO_DETALHADO,
  CATEGORIA_PAGAMENTO_FATURA_INTERNA,
  buildTransactionsForInvoiceAction,
  calcularDataVencimentoCiclo,
  detectPaidAsExpenseForCycle,
  isCardInvoicePayment,
  reconcileInvoicePayments,
} from '../cardReconciliation';
import type { RawEntry } from '../types';

const CARTAO_ITAU: CreditCard = {
  id: 'card-itau',
  nome: 'Itaú Click',
  diaFechamento: 10,
  diaVencimento: 17,
  limite: 3000,
  responsavel: 'Juan',
  favorito: true,
};

function criarCompra(valorTexto: string, dataCompra: string, cartaoNome = 'Itaú Click'): Transaction {
  const res = gerarLancamentosCompraCredito(
    {
      descricao: 'Compra teste',
      valorTexto,
      modoValor: 'total',
      parcelas: 1,
      dataCompra,
      cartaoNome,
      responsavel: 'Juan',
      categoria: 'Comida',
    },
    { contaId: 'casal' }
  );
  if (!res.ok) throw new Error(res.erro);
  return res.valor[0];
}

describe('detecção de pagamento de fatura (padrões reais das fixtures)', () => {
  it('reconhece padrões reais do Itaú antigo, Itaú novo e Banco Inter apenas em saídas', () => {
    expect(isCardInvoicePayment('FATURA PAGA Itaú Click M', -39978)).toBe(true);
    expect(isCardInvoicePayment('PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M', -49725)).toBe(true);
    expect(isCardInvoicePayment('DÉBITO AUTOMÁTICO - FATURA ITAU MULT MC PLAT', -30282)).toBe(true);
    expect(isCardInvoicePayment('Pagamento efetuado: "Pagamento fatura cartao Inter"', -3835)).toBe(true);
    expect(
      isCardInvoicePayment(
        'Pagamento efetuado: "Debito Automatico Parcial Fatura Cartao Inter"',
        -597
      )
    ).toBe(true);

    // Entrada positiva ou compra normal não deve disparar
    expect(isCardInvoicePayment('FATURA PAGA Itaú Click M', 39978)).toBe(false);
    expect(isCardInvoicePayment('COMPRA DÉBITO MERCADO BIG', -4500)).toBe(false);
  });

  it('calcula data de vencimento do ciclo corretamente inclusive virando mês/ano', () => {
    expect(calcularDataVencimentoCiclo('2026-11-10', 17)).toBe('2026-11-17');
    expect(calcularDataVencimentoCiclo('2026-12-25', 5)).toBe('2027-01-05');
  });
});

describe('Cenários A–G da Fase 6', () => {
  it('Cenário A: compras lançadas cobrindo 100% -> depois extrato: pagamento vira transferência interna', () => {
    // Ciclo fechado em 10/11/2026 (11/10 a 10/11): compras somam R$ 500,00
    const compras = [criarCompra('300,00', '2026-10-20'), criarCompra('200,00', '2026-11-05')];
    const entry: RawEntry = {
      date: '2026-11-17',
      rawDescription: 'PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M',
      amountCents: -50000,
      source: { page: 1, line: 10 },
    };

    const [rec] = reconcileInvoicePayments({
      entries: [entry],
      cartoes: [CARTAO_ITAU],
      transacoesExistentes: compras,
    });

    expect(rec.decision).toBe('auto_internal_transfer');
    expect(rec.cobertura).toBe(1);
    expect(rec.acaoPreSelecionada).toBe('internal_transfer_complete_later');

    const txns = buildTransactionsForInvoiceAction(rec, rec.acaoPreSelecionada!, {
      responsavelFallback: 'Juan',
      createId: (s) => `t-${s}`,
    });
    expect(txns).toHaveLength(1);
    expect(txns[0]).toMatchObject({
      tipo: 'transferencia_interna',
      categoria: CATEGORIA_PAGAMENTO_FATURA_INTERNA,
      valor: 500,
    });
  });

  it('Cenário B: extrato primeiro (pagamento como despesa) -> depois compras: conferência avisa e oferece converter', () => {
    const pagamentoComoDespesa: Transaction = {
      id: 'pag-1',
      tipo: 'despesa',
      valor: 497.25,
      data: '2026-11-17',
      local: 'PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M',
      categoria: 'Contas Fixas',
      tags: ['#Itaú'],
      metodoPagamento: 'Pix/Débito',
      responsavel: 'Juan',
    };
    const compraLancadaDepois = criarCompra('497,25', '2026-10-28');
    const todas = [pagamentoComoDespesa, compraLancadaDepois];

    const ciclo = calcularCicloFechadoAnterior(CARTAO_ITAU, todas, new Date(2026, 10, 20));
    const alerta = detectPaidAsExpenseForCycle(CARTAO_ITAU, ciclo, todas);

    expect(alerta).not.toBeNull();
    expect(alerta?.transacaoPagamento.id).toBe('pag-1');
    expect(alerta?.valorPagoCents).toBe(49725);
    expect(alerta?.lancadoCents).toBe(49725);
    expect(alerta?.mensagem).toContain('já está contado como despesa');
  });

  it('Cenário C: nenhuma compra lançada (cobertura = 0): pagamento permanece despesa com aviso', () => {
    const entry: RawEntry = {
      date: '2026-11-17',
      rawDescription: 'PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M',
      amountCents: -49725,
      source: { page: 1, line: 10 },
    };

    const [rec] = reconcileInvoicePayments({
      entries: [entry],
      cartoes: [CARTAO_ITAU],
      transacoesExistentes: [],
    });

    expect(rec.decision).toBe('zero_coverage_expense');
    expect(rec.cobertura).toBe(0);
    expect(rec.acaoPreSelecionada).toBe('keep_as_expense');
    expect(rec.mensagem).toContain('não foram detalhadas');

    const txns = buildTransactionsForInvoiceAction(rec, 'keep_as_expense', {
      responsavelFallback: 'Juan',
    });
    expect(txns).toHaveLength(1);
    expect(txns[0].tipo).toBe('despesa');
    expect(txns[0].valor).toBe(497.25);
  });

  it('Cenário D: compras cobrindo 70%: 3 ações sem pré-seleção; ação (b) cria só a diferença em "Cartão (não detalhado)"', () => {
    const compras = [criarCompra('350,00', '2026-10-25')];
    const entry: RawEntry = {
      date: '2026-11-17',
      rawDescription: 'PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M',
      amountCents: -50000,
      source: { page: 1, line: 10 },
    };

    const [rec] = reconcileInvoicePayments({
      entries: [entry],
      cartoes: [CARTAO_ITAU],
      transacoesExistentes: compras,
    });

    expect(rec.decision).toBe('partial_coverage_ask');
    expect(rec.cobertura).toBeCloseTo(0.7, 5);
    expect(rec.acaoPreSelecionada).toBeNull();
    expect(rec.acoesDisponiveis).toHaveLength(3);

    const txns = buildTransactionsForInvoiceAction(rec, 'expense_difference_only', {
      responsavelFallback: 'Ana',
      createId: (s) => `id-${s}`,
    });
    expect(txns).toHaveLength(2);
    // Pagamento integral vira transferência interna neutra
    expect(txns[0]).toMatchObject({
      tipo: 'transferencia_interna',
      categoria: CATEGORIA_PAGAMENTO_FATURA_INTERNA,
      valor: 500,
    });
    // Apenas a diferença (R$ 150,00) entra como despesa na categoria escolhida
    expect(txns[1]).toMatchObject({
      tipo: 'despesa',
      categoria: CATEGORIA_CARTAO_NAO_DETALHADO,
      valor: 150,
      responsavel: 'Juan', // pessoa conforme o cartão
    });
  });

  it('Cenário E: pagamento parcial/menor que o total informado (7.3) avisa e NUNCA marca automaticamente', () => {
    // Usuário lançou compras de R$ 200 e informou total da fatura de R$ 500, mas pagou só R$ 200
    const compras = [criarCompra('200,00', '2026-10-25')];
    const faturasTotais: FaturaCartaoTotal[] = [
      {
        cartaoId: CARTAO_ITAU.id,
        cicloFim: '2026-11-10',
        totalFaturaCents: 50000,
        atualizadoEm: '2026-11-11T10:00:00Z',
      },
    ];
    const entry: RawEntry = {
      date: '2026-11-17',
      rawDescription: 'PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M',
      amountCents: -20000,
      source: { page: 1, line: 10 },
    };

    const [rec] = reconcileInvoicePayments({
      entries: [entry],
      cartoes: [CARTAO_ITAU],
      transacoesExistentes: compras,
      faturasTotais,
    });

    // Mesmo com cobertura 100% sobre o valor pago, como pagou MENOS que o total da fatura, não marca sozinho!
    expect(rec.decision).toBe('partial_payment_warning');
    expect(rec.acaoPreSelecionada).toBeNull();
    expect(rec.avisoDivergenciaTotal).toContain('menor que o total informado');
  });

  it('Cenário F: detecta lançamento avulso antigo com o total da fatura e oferece converter', () => {
    const compras = [criarCompra('497,25', '2026-10-25')];
    const despesaAvulsaAntiga: Transaction = {
      id: 'avulsa-1',
      tipo: 'despesa',
      valor: 497.25,
      data: '2026-11-15',
      local: 'Fatura cartão novembro',
      categoria: 'Contas Fixas',
      tags: [],
      metodoPagamento: 'Pix/Débito',
      responsavel: 'Juan',
    };
    const entry: RawEntry = {
      date: '2026-11-17',
      rawDescription: 'PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M',
      amountCents: -49725,
      source: { page: 1, line: 10 },
    };

    const [rec] = reconcileInvoicePayments({
      entries: [entry],
      cartoes: [CARTAO_ITAU],
      transacoesExistentes: [...compras, despesaAvulsaAntiga],
    });

    expect(rec.despesaAntigaExistente?.id).toBe('avulsa-1');
    expect(rec.sugerirConverterDespesaAntiga).toBe(true);
  });

  it('Cenário G: dois cartões, pagamentos de valores iguais no mesmo dia (ambíguo -> pergunta) e desempate por vencimento', () => {
    const cartaoA: CreditCard = {
      id: 'card-a',
      nome: 'Cartão A',
      diaFechamento: 10,
      limite: 2000,
      responsavel: 'Juan',
    };
    const cartaoB: CreditCard = {
      id: 'card-b',
      nome: 'Cartão B',
      diaFechamento: 10,
      limite: 2000,
      responsavel: 'Ana',
    };

    const entries: RawEntry[] = [
      {
        date: '2026-11-17',
        rawDescription: 'PAGAMENTO DE FATURA',
        amountCents: -30000,
        source: { page: 1, line: 5 },
      },
      {
        date: '2026-11-17',
        rawDescription: 'PAGAMENTO DE FATURA',
        amountCents: -30000,
        source: { page: 1, line: 6 },
      },
    ];

    // Sem nome na descrição e sem diaVencimento -> ambos são ambíguos e perguntam na revisão
    const recsAmbiguos = reconcileInvoicePayments({
      entries,
      cartoes: [cartaoA, cartaoB],
      transacoesExistentes: [],
    });
    expect(recsAmbiguos).toHaveLength(2);
    expect(recsAmbiguos[0].decision).toBe('ambiguous_card_ask');
    expect(recsAmbiguos[0].acaoPreSelecionada).toBeNull();
    expect(recsAmbiguos[0].candidates).toHaveLength(2);
    expect(recsAmbiguos[1].decision).toBe('ambiguous_card_ask');

    // Com diaVencimento distinto, usa proximidade do vencimento como desempate
    const recsDesempatados = reconcileInvoicePayments({
      entries: [entries[0]],
      cartoes: [
        { ...cartaoA, diaVencimento: 17 },
        { ...cartaoB, diaVencimento: 25 },
      ],
      transacoesExistentes: [criarCompra('300,00', '2026-10-20', 'Cartão A')],
    });
    expect(recsDesempatados[0].matched?.card.id).toBe('card-a');
    expect(recsDesempatados[0].decision).toBe('auto_internal_transfer');
  });

  it('cobertura > 100% emite aviso e não marca automaticamente', () => {
    const compras = [criarCompra('400,00', '2026-10-20'), criarCompra('200,00', '2026-11-01')];
    const entry: RawEntry = {
      date: '2026-11-17',
      rawDescription: 'PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M',
      amountCents: -50000,
      source: { page: 1, line: 10 },
    };

    const [rec] = reconcileInvoicePayments({
      entries: [entry],
      cartoes: [CARTAO_ITAU],
      transacoesExistentes: compras,
    });

    expect(rec.decision).toBe('over_coverage_warning');
    expect(rec.acaoPreSelecionada).toBeNull();
    expect(rec.mensagem).toContain('Lançado a mais que o pago');
  });

  it('grava cartaoId e cicloFatura no pagamento construído e detecta associação direta sem recalcular', () => {
    const compras = [criarCompra('500,00', '2026-10-20')];
    const entry: RawEntry = {
      date: '2026-11-17',
      rawDescription: 'PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M',
      amountCents: -50000,
      source: { page: 1, line: 10 },
    };

    const [rec] = reconcileInvoicePayments({
      entries: [entry],
      cartoes: [CARTAO_ITAU],
      transacoesExistentes: compras,
    });

    const [tx] = buildTransactionsForInvoiceAction(rec, 'internal_transfer_complete_later', {
      responsavelFallback: 'Juan',
      importHash: 'hash-fatura-1',
    });

    expect(tx.cartaoId).toBe(CARTAO_ITAU.id);
    expect(tx.cicloFatura).toBe('2026-11-10');
    expect(tx.descricaoOriginal).toBe(entry.rawDescription);
    expect(tx.origem).toBe('importacao_extrato');
    expect(tx.importHash).toBe('hash-fatura-1');
  });
});
