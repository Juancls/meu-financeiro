import { describe, expect, it } from 'vitest';
import { empacotarOrcamentosEExtras } from '../configExtras';
import {
  cartaoToRow,
  faturaTotalToRow,
  metaPoupancaToRow,
  orcamentosToRows,
  planejarSyncOrcamentos,
  resolverTabelasComFallbackLegado,
  rowToCartao,
  rowToFaturaTotal,
  rowToMetaPoupanca,
  rowToSaldoFimMes,
  rowToTransaction,
  rowsToOrcamentos,
  saldoFimMesToRow,
  transactionToRow,
  type OrcamentoRow,
  type TransacaoRow,
} from '../supabaseMappers';

describe('Fase A — Mappers e compatibilidade com o schema migracao-banco-v1.sql', () => {
  it('lê transações antigas com todas as colunas novas nulas/ausentes sem erro', () => {
    const rowAntiga: TransacaoRow = {
      id: 'tx-old-1',
      conta_id: 'casal',
      tipo: 'despesa',
      valor: '45.90',
      data: '2026-03-10',
      local: 'Padaria Central',
      categoria: 'Comida',
      tags: null,
      metodo_pagamento: 'Pix/Débito',
      parcela_info: null,
      responsavel: 'PessoaUm',
      descricao_original: null,
      origem: null,
      cartao_id: null,
      grupo_compra_id: null,
      parcela_numero: null,
      parcela_total: null,
      ciclo_fatura: null,
      import_hash: null,
    };

    const tx = rowToTransaction(rowAntiga);
    expect(tx).toEqual({
      id: 'tx-old-1',
      tipo: 'despesa',
      valor: 45.9,
      data: '2026-03-10',
      local: 'Padaria Central',
      categoria: 'Comida',
      tags: [],
      metodoPagamento: 'Pix/Débito',
      responsavel: 'PessoaUm',
      pendenteSync: false,
    });
  });

  it('mapeia ida e volta de transação completa com colunas novas do schema', () => {
    const row = transactionToRow(
      {
        id: 'tx-new-1',
        tipo: 'despesa',
        valor: 33.34,
        data: '2026-04-12',
        local: 'Loja Tech',
        categoria: 'Compras',
        tags: ['#cartao:Cartão Principal'],
        metodoPagamento: 'Cartão de Crédito',
        parcelaInfo: '1/3',
        responsavel: 'PessoaUm',
        descricaoOriginal: 'LOJA TECH PARC 01/03',
        origem: 'manual',
        cartaoId: 'card-1',
        grupoCompraId: 'grp-abc',
        parcelaNumero: 1,
        parcelaTotal: 3,
        cicloFatura: '2026-04-20',
        importHash: 'hash-123',
      },
      'casal'
    );

    expect(row.cartao_id).toBe('card-1');
    expect(row.grupo_compra_id).toBe('grp-abc');
    expect(row.parcela_numero).toBe(1);
    expect(row.parcela_total).toBe(3);
    expect(row.ciclo_fatura).toBe('2026-04-20');
    expect(row.import_hash).toBe('hash-123');
    expect(row.origem).toBe('manual');

    const back = rowToTransaction(row);
    expect(back.cartaoId).toBe('card-1');
    expect(back.grupoCompraId).toBe('grp-abc');
    expect(back.parcelaNumero).toBe(1);
    expect(back.parcelaTotal).toBe(3);
    expect(back.cicloFatura).toBe('2026-04-20');
    expect(back.importHash).toBe('hash-123');
    expect(back.descricaoOriginal).toBe('LOJA TECH PARC 01/03');
  });

  it('mapeia saldos_fim_mes preservando origem manual/importacao', () => {
    const row = saldoFimMesToRow(
      {
        id: 's1',
        conta_id: 'casal',
        mes: '2026-04',
        banco: 'Itaú',
        responsavel: 'PessoaUm',
        dataUltimoDia: '2026-04-30',
        saldoFinal: 1234.56,
        origem: 'manual',
      },
      'casal'
    );
    expect(row.origem).toBe('manual');
    const back = rowToSaldoFimMes(row);
    expect(back.origem).toBe('manual');
    expect(back.saldoFinal).toBe(1234.56);
  });

  it('mapeia cartoes, metas_poupanca e fatura_totais sem perder campos', () => {
    const cardRow = cartaoToRow(
      {
        id: 'c1',
        nome: 'Cartão A',
        diaFechamento: 10,
        diaVencimento: 17,
        limite: 4500,
        favorito: true,
        responsavel: 'PessoaUm',
        ativo: true,
      },
      'casal'
    );
    expect(rowToCartao(cardRow)).toEqual({
      id: 'c1',
      nome: 'Cartão A',
      diaFechamento: 10,
      diaVencimento: 17,
      limite: 4500,
      favorito: true,
      responsavel: 'PessoaUm',
      ativo: true,
    });

    const metaRow = metaPoupancaToRow(
      { id: 'm1', nome: 'Viagem', meta: 10000, guardado: 2500, prazo: 'Dez/2026' },
      'casal'
    );
    expect(rowToMetaPoupanca(metaRow)).toEqual({
      id: 'm1',
      nome: 'Viagem',
      meta: 10000,
      guardado: 2500,
      prazo: 'Dez/2026',
    });

    const faturaRow = faturaTotalToRow({
      cartaoId: 'c1',
      cicloFim: '2026-04-10',
      totalFaturaCents: 185075,
      atualizadoEm: '2026-04-11T10:00:00.000Z',
    });
    expect(faturaRow).toEqual({ cartao_id: 'c1', ciclo_fim: '2026-04-10', total: 1850.75 });
    const faturaBack = rowToFaturaTotal(faturaRow);
    expect(faturaBack.totalFaturaCents).toBe(185075);
    expect(faturaBack.cartaoId).toBe('c1');
    expect(faturaBack.cicloFim).toBe('2026-04-10');
  });

  it('orcamentos: ao dividir categoria remove linha responsavel="" e cria individuais com invariante da soma', () => {
    const iniciais: OrcamentoRow[] = [
      { id: 'row-comida-conj', conta_id: 'casal', categoria: 'Comida', responsavel: '', limite: 800 },
      { id: 'row-transp-conj', conta_id: 'casal', categoria: 'Transporte', responsavel: '', limite: 400 },
    ];

    // Leitura inicial
    const lidos = rowsToOrcamentos(iniciais);
    expect(lidos).toEqual([
      { categoria: 'Comida', limite: 800 },
      { categoria: 'Transporte', limite: 400 },
    ]);

    // Divide Comida em PessoaUm (550) + PessoaDois (250) e mantém Transporte conjunto
    const plano = planejarSyncOrcamentos(
      [
        {
          categoria: 'Comida',
          limite: 999, // propositalmente errado: normalizeBudget força 800
          limitesPorPessoa: { PessoaUm: 550, PessoaDois: 250 },
        },
        { categoria: 'Transporte', limite: 400 },
      ],
      iniciais,
      'casal'
    );

    expect(plano.idsToDelete).toEqual(['row-comida-conj']);
    expect(plano.rowsToUpsert).toHaveLength(3);
    // Transporte reaproveita o id existente sem duplicar
    expect(plano.rowsToUpsert.find((r) => r.categoria === 'Transporte')?.id).toBe('row-transp-conj');

    // Releitura das linhas persistidas devolve exatamente Todos 800 = 550 + 250
    const relidos = rowsToOrcamentos(plano.rowsToUpsert);
    expect(relidos.find((o) => o.categoria === 'Comida')).toEqual({
      categoria: 'Comida',
      limite: 800,
      limitesPorPessoa: { PessoaUm: 550, PessoaDois: 250 },
    });
  });

  it('faz fallback para config_casal.orcamentos jsonb apenas quando tabelas novas estão vazias', () => {
    const legacyBlob = empacotarOrcamentosEExtras(
      [{ categoria: 'Comida', limite: 800, limitesPorPessoa: { PessoaUm: 550, PessoaDois: 250 } }],
      [{ id: 'c-leg', nome: 'Legado', diaFechamento: 10, limite: 2000 }],
      [{ id: 'm-leg', nome: 'Meta Legada', meta: 5000, guardado: 1000, prazo: 'Sem prazo' }],
      [{ cartaoId: 'c-leg', cicloFim: '2026-03-10', totalFaturaCents: 90000, atualizadoEm: '2026-03-11' }]
    );

    // Quando tabelas novas estão vazias -> usa fallback legado e avisa
    const comFallback = resolverTabelasComFallbackLegado({
      cartoesRows: [],
      metasRows: [],
      orcamentosRows: [],
      faturasRows: [],
      legacyOrcamentosJsonb: legacyBlob,
    });
    expect(comFallback.usouFallbackLegado).toEqual([
      'cartoes',
      'metas_poupanca',
      'orcamentos',
      'fatura_totais',
    ]);
    expect(comFallback.cartoes?.[0].id).toBe('c-leg');
    expect(comFallback.orcamentos?.[0].limite).toBe(800);

    // Quando tabelas novas já têm dados -> ignora jsonb legado
    const semFallback = resolverTabelasComFallbackLegado({
      cartoesRows: [
        cartaoToRow({ id: 'c-new', nome: 'Novo', diaFechamento: 15, limite: 3000 }, 'casal'),
      ],
      metasRows: [
        metaPoupancaToRow({ id: 'm-new', nome: 'Nova', meta: 2000, guardado: 500, prazo: 'Sem prazo' }, 'casal'),
      ],
      orcamentosRows: orcamentosToRows([{ categoria: 'Comida', limite: 900 }], 'casal'),
      faturasRows: [
        faturaTotalToRow({
          cartaoId: 'c-new',
          cicloFim: '2026-04-15',
          totalFaturaCents: 50000,
          atualizadoEm: '2026-04-16',
        }),
      ],
      legacyOrcamentosJsonb: legacyBlob,
    });
    expect(semFallback.usouFallbackLegado).toEqual([]);
    expect(semFallback.cartoes?.[0].id).toBe('c-new');
    expect(semFallback.orcamentos?.[0].limite).toBe(900);
  });
});
