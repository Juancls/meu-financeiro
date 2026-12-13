import { describe, it, expect } from 'vitest';
import type { CreditCard } from '../../../types';
import type { RawEntry } from '../../statements/types';
import {
  LocalStorageRulesRepository,
  type LearnedRule,
  type StorageLike,
  buildSameHolderSignatures,
  detectInternalOrSavingsMovement,
  findCrossAccountTransferPairs,
  learnFromConfirmedImport,
  reconcileStatementInvoiceMap,
  suggestCategory,
  suggestCategoryForText,
} from '../index';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

function makeEntry(rawDescription: string, amountCents: number, date = '2026-11-10'): RawEntry {
  return {
    date,
    rawDescription,
    amountCents,
    source: { page: 1, line: 1 },
  };
}

describe('suggestCategory — ordem de prioridade', () => {
  const rules: LearnedRule[] = [
    {
      id: 'r-exact',
      key: 'hamasaki alimentos',
      matchType: 'exact',
      type: 'despesa',
      category: 'Comida',
      timesConfirmed: 3,
      timesOverridden: 0,
      autoApply: true,
      updatedAt: '2026-11-01T00:00:00Z',
    },
    {
      id: 'r-prefix',
      key: 'mercado big',
      matchType: 'prefix',
      type: 'despesa',
      category: 'Comida',
      timesConfirmed: 2,
      timesOverridden: 0,
      autoApply: true,
      updatedAt: '2026-11-01T00:00:00Z',
    },
    {
      id: 'r-pix',
      key: 'pix joao silva',
      matchType: 'exact',
      type: 'despesa',
      category: 'Lazer',
      timesConfirmed: 2,
      timesOverridden: 0,
      autoApply: false,
      updatedAt: '2026-11-01T00:00:00Z',
    },
  ];

  it('1) regra aprendida exata com autoApply retorna confiança alta', () => {
    const s = suggestCategory(
      makeEntry('Compra no debito: "No estabelecimento HAMASAKI ALIMENTOS"', -5300),
      rules
    );
    expect(s).toMatchObject({
      category: 'Comida',
      confidence: 'alta',
      source: 'aprendida',
      autoApplied: true,
    });
  });

  it('2) regra aprendida por prefixo retorna confiança média', () => {
    const s = suggestCategory(makeEntry('COMPRA DÉBITO - MERCADO BIG COMERCIO D', -2500), rules);
    expect(s).toMatchObject({
      category: 'Comida',
      confidence: 'media',
      source: 'aprendida',
      autoApplied: true,
    });
  });

  it('3) regra aprendida com autoApply=false destaca sugestão SEM pré-preencher como definitiva', () => {
    const s = suggestCategory(makeEntry('PIX ENVIADO - JOAO SILVA', -10000), rules);
    expect(s.category).toBeNull();
    expect(s.suggestedCategory).toBe('Lazer');
    expect(s.autoApplied).toBe(false);
    expect(s.source).toBe('aprendida');
    expect(s.isPersonalPix).toBe(true);
  });

  it('4) fallback em palavras-chave padrão retorna confiança baixa', () => {
    const s = suggestCategory(makeEntry('COMPRA DÉBITO - UBER TRIP', -2200), rules);
    expect(s).toMatchObject({
      category: 'Transporte',
      confidence: 'baixa',
      source: 'padrao',
      autoApplied: true,
    });
  });

  it('5) sem correspondência retorna category null e confiança nenhuma', () => {
    const s = suggestCategory(makeEntry('COMPRA DÉBITO - LOJA DESCONHECIDA XYZ', -1500), rules);
    expect(s).toMatchObject({
      category: null,
      suggestedCategory: null,
      confidence: 'nenhuma',
      source: 'nenhuma',
      autoApplied: false,
    });
  });
});

describe('learnFromConfirmedImport — 3 importações seguidas e aprendizado compartilhado Fase 5 <-> Extrato', () => {
  it('simula 3 importações seguidas: na 3ª sai categorizada automaticamente com confiança alta', async () => {
    const repo = new LocalStorageRulesRepository('test_rules_3', createMemoryStorage());
    const entry = makeEntry('Compra no debito: "No estabelecimento MARUKAI"', -3690);

    // Importação 1: nenhuma regra ainda -> usuário corrige para Comida e confirma
    const sug1 = suggestCategory(entry, await repo.list());
    expect(sug1.category).toBeNull();
    expect(sug1.confidence).toBe('nenhuma');

    await learnFromConfirmedImport(
      [{ rawDescription: entry.rawDescription, type: 'despesa', category: 'Comida', reviewed: true }],
      repo
    );

    // Importação 2: já sugere Comida; usuário confirma
    const sug2 = suggestCategory(entry, await repo.list());
    expect(sug2.category).toBe('Comida');
    expect(sug2.confidence).toBe('alta');

    await learnFromConfirmedImport(
      [{ rawDescription: entry.rawDescription, type: 'despesa', category: 'Comida', reviewed: true }],
      repo
    );

    // Importação 3: sai categorizada com confiança alta e 2 confirmações
    const rules3 = await repo.list();
    const sug3 = suggestCategory(entry, rules3);
    expect(sug3.category).toBe('Comida');
    expect(sug3.confidence).toBe('alta');
    expect(sug3.source).toBe('aprendida');
    expect(rules3[0].timesConfirmed).toBe(2);
    expect(rules3[0].autoApply).toBe(true);
  });

  it('correção feita na Fase 5 (compra no crédito) é aplicada na importação seguinte do extrato', async () => {
    const repo = new LocalStorageRulesRepository('test_rules_shared', createMemoryStorage());

    // Fase 5: usuário lança compra manual no crédito "Hamasaki Alimentos" em Comida
    await learnFromConfirmedImport(
      [{ rawDescription: 'Hamasaki Alimentos', type: 'despesa', category: 'Comida', reviewed: true }],
      repo
    );

    // Próxima importação de extrato no débito (Inter) traz o mesmo estabelecimento
    const entryDebito = makeEntry(
      'Compra no debito: "No estabelecimento HAMASAKI ALIMENTOS"',
      -5300
    );
    const sugExtrato = suggestCategory(entryDebito, await repo.list());
    expect(sugExtrato.category).toBe('Comida');
    expect(sugExtrato.confidence).toBe('alta');
    expect(sugExtrato.source).toBe('aprendida');

    // E o inverso: descrição digitada na Fase 5 também encontra regra aprendida no extrato
    const sugFase5 = suggestCategoryForText('Hamasaki Alimentos', 'despesa', await repo.list());
    expect(sugFase5.category).toBe('Comida');
    expect(sugFase5.confidence).toBe('alta');
  });

  it('desativa autoApply quando Pix é de pessoa física ou quando timesOverridden >= 2', async () => {
    const repo = new LocalStorageRulesRepository('test_rules_auto', createMemoryStorage());

    // Pix pessoa física -> já nasce com autoApply: false
    await learnFromConfirmedImport(
      [{ rawDescription: 'PIX ENVIADO - JOAO SILVA', type: 'despesa', category: 'Lazer' }],
      repo
    );
    const rulesPix = await repo.list();
    expect(rulesPix[0].key).toBe('pix joao silva');
    expect(rulesPix[0].autoApply).toBe(false);

    // Estabelecimento ambíguo corrigido 2 vezes -> autoApply vira false
    await learnFromConfirmedImport(
      [{ rawDescription: 'COMPRA DÉBITO - LOJA MULTI', type: 'despesa', category: 'Compras' }],
      repo
    );
    await learnFromConfirmedImport(
      [{ rawDescription: 'COMPRA DÉBITO - LOJA MULTI', type: 'despesa', category: 'Comida' }],
      repo
    );
    await learnFromConfirmedImport(
      [{ rawDescription: 'COMPRA DÉBITO - LOJA MULTI', type: 'despesa', category: 'Lazer' }],
      repo
    );

    const rulesAll = await repo.list();
    const multi = rulesAll.find((r) => r.key === 'loja multi');
    expect(multi?.timesOverridden).toBe(2);
    expect(multi?.autoApply).toBe(false);
  });

  it('nunca aprende de itens não revisados, marcados ignorar ou transferencia_interna', async () => {
    const repo = new LocalStorageRulesRepository('test_rules_skip', createMemoryStorage());

    await learnFromConfirmedImport(
      [
        { rawDescription: 'LOJA A', type: 'despesa', category: 'Compras', reviewed: false },
        { rawDescription: 'LOJA B', type: 'despesa', category: 'Compras', ignored: true },
        {
          rawDescription: 'PIX ENVIADO MESMA TITULARIDADE',
          type: 'transferencia_interna',
          category: 'Transferência entre Contas',
        },
      ],
      repo
    );

    expect(await repo.list()).toEqual([]);
  });
});

describe('internalTransfers — mesma titularidade, CDB, cruzamento em centavos e fatura', () => {
  it('detecta mesma titularidade, aplicação e resgate de CDB', () => {
    const sigs = buildSameHolderSignatures('Carlos Alberto Pereira', 'Carlos');

    const transf = detectInternalOrSavingsMovement(
      makeEntry('PIX ENVIADO - CARLOS ALBERTO PEREIRA', -20000),
      sigs
    );
    expect(transf?.tipo).toBe('transferencia_interna');

    const aplic = detectInternalOrSavingsMovement(
      makeEntry('Aplicacao: "CDB Porq Obj BANCO INTER S A"', -24000),
      sigs
    );
    expect(aplic?.tipo).toBe('poupanca');

    const resg = detectInternalOrSavingsMovement(
      makeEntry('Resgate: "CDB Porq Obj BANCO INTER S A"', 10265),
      sigs
    );
    expect(resg?.tipo).toBe('resgate_poupanca');
  });

  it('cruza saída e entrada de mesmo valor em centavos entre contas diferentes até ±1 dia', () => {
    const pairs = findCrossAccountTransferPairs([
      {
        id: 'itau-1',
        date: '2026-10-20',
        amountCents: -24000,
        rawDescription: 'PIX TRANSF CARLOS ALBERTO',
        responsavel: 'Juan',
        origemArquivo: 'Itaú',
        tipoAtual: 'transferencia_interna',
      },
      {
        id: 'inter-1',
        date: '2026-10-20',
        amountCents: 24000,
        rawDescription: 'Pix recebido: "Cp :60701190-CARLOS ALBERTO"',
        responsavel: 'Juan',
        origemArquivo: 'Banco Inter',
        tipoAtual: 'receita',
      },
    ]);

    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ saidaId: 'itau-1', entradaId: 'inter-1' });
  });

  it('integra a regra de pagamento de fatura da Fase 6 na classificação de transferência interna', () => {
    const card: CreditCard = {
      id: 'c1',
      nome: 'Itaú Click',
      diaFechamento: 10,
      limite: 2000,
      responsavel: 'Juan',
    };
    const entries = [makeEntry('PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M', -30000, '2026-11-17')];
    const map = reconcileStatementInvoiceMap({
      entries,
      cartoes: [card],
      transacoesExistentes: [
        {
          id: 'compra-1',
          tipo: 'despesa',
          valor: 300,
          data: '2026-10-25',
          local: 'Mercado',
          categoria: 'Comida',
          tags: ['#cartao:Itaú Click'],
          metodoPagamento: 'Cartão de Crédito',
          responsavel: 'Juan',
        },
      ],
    });

    const mov = detectInternalOrSavingsMovement(entries[0], [], map.get(0));
    expect(mov?.tipo).toBe('transferencia_interna');
    expect(mov?.categoria).toBe('Pagamento de Fatura Própria');
  });
});
