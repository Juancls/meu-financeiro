import { describe, it, expect } from 'vitest';
import {
  type CreditCard,
  extrairCartaoDaTransacao,
  extrairGrupoCompraDaTransacao,
  obterGrupoCompraId,
  obterTagsVisiveis,
} from '../../types';
import {
  CONFIG_EXTRAS_VERSION,
  EXTRAS_MARKER,
  empacotarOrcamentosEExtras,
  extrairOrcamentosEExtras,
} from '../configExtras';
import {
  adicionarMesesPreservandoDia,
  calcularCicloFechadoAnterior,
  calcularCicloPorFechamento,
  conferirFaturaCiclo,
  gerarLancamentosCompraCredito,
  montarTransacoesEditadasPorEscopo,
  normalizarCartao,
  removerFaturaTotal,
  selecionarIdsPorEscopo,
  upsertFaturaTotal,
  validarValorCompraPositivoCents,
} from '../creditPurchases';
import { sumCents, toCents } from '../money';

const CONTA_ID = 'casal';

describe('gerarLancamentosCompraCredito — 1x, 3x, 10x e centavos exatos', () => {
  it('gera compra à vista (1x) sem parcelaInfo nem tag #compra:', () => {
    const res = gerarLancamentosCompraCredito(
      {
        descricao: 'Farmácia',
        valorTexto: '49,90',
        modoValor: 'total',
        parcelas: 1,
        dataCompra: '2026-12-10',
        cartaoNome: 'Itaú Click',
        responsavel: 'Juan',
        categoria: 'Saúde',
      },
      { contaId: CONTA_ID, timestamp: 1000 }
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.valor).toHaveLength(1);
    expect(res.valor[0]).toMatchObject({
      tipo: 'despesa',
      valor: 49.9,
      data: '2026-12-10',
      local: 'Farmácia',
      categoria: 'Saúde',
      metodoPagamento: 'Cartão de Crédito',
      responsavel: 'Juan',
    });
    expect(res.valor[0].parcelaInfo).toBeUndefined();
    expect(extrairCartaoDaTransacao(res.valor[0].tags)).toBe('Itaú Click');
    expect(extrairGrupoCompraDaTransacao(res.valor[0].tags)).toBeNull();
  });

  it('divide R$ 100,00 em 3x sem perder centavo (33,34 + 33,33 + 33,33 = 100,00)', () => {
    const res = gerarLancamentosCompraCredito(
      {
        descricao: 'Tênis',
        valorTexto: '100,00',
        modoValor: 'total',
        parcelas: 3,
        dataCompra: '2026-11-15',
        cartaoNome: 'Itaú Click',
        cartaoId: 'card-itau-1',
        responsavel: 'Juan',
        categoria: 'Compras',
      },
      { contaId: CONTA_ID, grupoId: 'grp1', timestamp: 1000 }
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.valor).toHaveLength(3);
    expect(res.valor.map((t) => t.valor)).toEqual([33.34, 33.33, 33.33]);
    expect(sumCents(res.valor.map((t) => toCents(t.valor)))).toBe(10000);
    expect(res.valor.map((t) => t.parcelaInfo)).toEqual(['1/3', '2/3', '3/3']);
    expect(res.valor.map((t) => t.parcelaNumero)).toEqual([1, 2, 3]);
    expect(res.valor.map((t) => t.parcelaTotal)).toEqual([3, 3, 3]);
    expect(res.valor.map((t) => t.data)).toEqual(['2026-11-15', '2026-12-15', '2027-01-15']);

    // Adendo Fase 5: usa coluna `grupoCompraId` em vez da tag `#compra:<id>`, gravando `cartaoId`
    for (const t of res.valor) {
      expect(t.grupoCompraId).toBe('grp1');
      expect(obterGrupoCompraId(t)).toBe('grp1');
      expect(extrairGrupoCompraDaTransacao(t.tags)).toBeNull();
      expect(t.cartaoId).toBe('card-itau-1');
      expect(t.origem).toBe('manual');
      expect(extrairCartaoDaTransacao(t.tags)).toBe('Itaú Click');
      expect(obterTagsVisiveis(t.tags)).toEqual([]);
    }
  });

  it('divide R$ 100,07 em 10x distribuindo os 7 centavos de resto nas 7 primeiras parcelas', () => {
    const res = gerarLancamentosCompraCredito(
      {
        descricao: 'Móvel',
        valorTexto: '100,07',
        modoValor: 'total',
        parcelas: 10,
        dataCompra: '2026-06-10',
        cartaoNome: 'Itaú Click',
        responsavel: 'Ana',
        categoria: 'Casa/Casamento',
      },
      { contaId: CONTA_ID, grupoId: 'grp10', timestamp: 1000 }
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.valor).toHaveLength(10);
    expect(res.valor.map((t) => t.valor)).toEqual([
      10.01, 10.01, 10.01, 10.01, 10.01, 10.01, 10.01, 10, 10, 10,
    ]);
    expect(sumCents(res.valor.map((t) => toCents(t.valor)))).toBe(10007);
    expect(res.valor[9].parcelaInfo).toBe('10/10');
  });

  it('modo "valor da parcela" e modo "valor total" chegam ao mesmo resultado', () => {
    const base = {
      descricao: 'Monitor',
      parcelas: 6,
      dataCompra: '2026-10-05',
      cartaoNome: 'Itaú Click',
      responsavel: 'Juan',
      categoria: 'Compras',
    };

    const porTotal = gerarLancamentosCompraCredito(
      { ...base, valorTexto: '600,00', modoValor: 'total' },
      { contaId: CONTA_ID, grupoId: 'same', timestamp: 2000 }
    );
    const porParcela = gerarLancamentosCompraCredito(
      { ...base, valorTexto: '100,00', modoValor: 'parcela' },
      { contaId: CONTA_ID, grupoId: 'same', timestamp: 2000 }
    );

    expect(porTotal.ok && porParcela.ok).toBe(true);
    if (!porTotal.ok || !porParcela.ok) return;
    expect(porTotal.valor).toEqual(porParcela.valor);
  });

  it('compra no dia 31 ajusta corretamente em fevereiro (normal e bissexto) e meses de 30 dias', () => {
    expect(adicionarMesesPreservandoDia('2026-01-31', 0)).toBe('2026-01-31');
    expect(adicionarMesesPreservandoDia('2026-01-31', 1)).toBe('2026-02-28');
    expect(adicionarMesesPreservandoDia('2026-01-31', 2)).toBe('2026-03-31');
    expect(adicionarMesesPreservandoDia('2026-01-31', 3)).toBe('2026-04-30');
    // Ano bissexto
    expect(adicionarMesesPreservandoDia('2024-01-31', 1)).toBe('2024-02-29');
  });

  it('rejeita valores inválidos (<= 0, vazio, NaN, mais de 2 casas) e parcelas fora de 1..48', () => {
    expect(validarValorCompraPositivoCents('').ok).toBe(false);
    expect(validarValorCompraPositivoCents('0').ok).toBe(false);
    expect(validarValorCompraPositivoCents('-10,00').ok).toBe(false);
    expect(validarValorCompraPositivoCents('10,123').ok).toBe(false);
    expect(validarValorCompraPositivoCents('abc').ok).toBe(false);
    expect(validarValorCompraPositivoCents('1.234,56')).toEqual({ ok: true, valor: 123456 });

    const invalidParc = gerarLancamentosCompraCredito(
      {
        descricao: 'Teste',
        valorTexto: '100,00',
        modoValor: 'total',
        parcelas: 49,
        dataCompra: '2026-12-01',
        cartaoNome: 'Itaú Click',
        responsavel: 'Juan',
        categoria: 'Compras',
      },
      { contaId: CONTA_ID }
    );
    expect(invalidParc.ok).toBe(false);
  });
});

describe('editar e excluir por escopo ("esta parcela" vs "seguintes" vs "todas")', () => {
  const res = gerarLancamentosCompraCredito(
    {
      descricao: 'Cadeira',
      valorTexto: '400,00',
      modoValor: 'total',
      parcelas: 4,
      dataCompra: '2026-10-10',
      cartaoNome: 'Itaú Click',
      responsavel: 'Juan',
      categoria: 'Casa/Casamento',
    },
    { contaId: CONTA_ID, grupoId: 'grp-cad', timestamp: 5000 }
  );
  if (!res.ok) throw new Error('Setup falhou');
  const parcelas = res.valor;

  it('seleciona corretamente os IDs para cada escopo a partir da parcela 2/4', () => {
    const segunda = parcelas[1];
    expect(selecionarIdsPorEscopo(parcelas, segunda, 'unica')).toEqual([parcelas[1].id]);
    expect(selecionarIdsPorEscopo(parcelas, segunda, 'seguintes')).toEqual([
      parcelas[1].id,
      parcelas[2].id,
      parcelas[3].id,
    ]);
    expect(selecionarIdsPorEscopo(parcelas, segunda, 'todas')).toEqual(
      parcelas.map((p) => p.id)
    );
  });

  it('editar "esta parcela" só altera a parcela escolhida (inclusive data); "todas" preserva datas e parcelaInfo', () => {
    const segunda = parcelas[1];

    const editUnica = montarTransacoesEditadasPorEscopo(parcelas, segunda, 'unica', {
      local: 'Cadeira Escritório',
      data: '2026-11-12',
      categoria: 'Compras',
    });
    expect(editUnica).toHaveLength(1);
    expect(editUnica[0].data).toBe('2026-11-12');
    expect(editUnica[0].local).toBe('Cadeira Escritório');
    expect(editUnica[0].grupoCompraId).toBe('grp-cad');
    expect(obterGrupoCompraId(editUnica[0])).toBe('grp-cad');

    const editTodas = montarTransacoesEditadasPorEscopo(parcelas, segunda, 'todas', {
      local: 'Cadeira Ergonômica',
      categoria: 'Compras',
      data: '2026-11-12', // ignorada em escopo múltiplo para não sobrepor datas das outras parcelas
    });
    expect(editTodas).toHaveLength(4);
    expect(editTodas.map((t) => t.local)).toEqual([
      'Cadeira Ergonômica',
      'Cadeira Ergonômica',
      'Cadeira Ergonômica',
      'Cadeira Ergonômica',
    ]);
    expect(editTodas.map((t) => t.data)).toEqual([
      '2026-10-10',
      '2026-11-10',
      '2026-12-10',
      '2027-01-10',
    ]);
    expect(editTodas.map((t) => t.parcelaInfo)).toEqual(['1/4', '2/4', '3/4', '4/4']);
  });
});

describe('conferência da fatura fechada e ciclos que cruzam o ano', () => {
  const card: CreditCard = {
    id: 'c1',
    nome: 'Itaú Click',
    diaFechamento: 10,
    diaVencimento: 17,
    limite: 2500,
    responsavel: 'Juan',
  };

  it('calcula ciclo fechado anterior corretamente quando cruza a virada do ano', () => {
    // Em 15/01/2026 (dia 15 > fechamento 10), o último ciclo fechado foi 11/12/2025 a 10/01/2026
    const cicloJan = calcularCicloFechadoAnterior(card, [], new Date(2026, 0, 15));
    expect(cicloJan.inicioISO).toBe('2025-12-11');
    expect(cicloJan.fimISO).toBe('2026-01-10');
    expect(cicloJan.rotulo).toBe('11/dez/25 a 10/jan/26');

    // Em 05/01/2026 (dia 5 <= fechamento 10), o ciclo de jan ainda está aberto -> último fechado foi 11/11/2025 a 10/12/2025
    const cicloDez = calcularCicloFechadoAnterior(card, [], new Date(2026, 0, 5));
    expect(cicloDez.inicioISO).toBe('2025-11-11');
    expect(cicloDez.fimISO).toBe('2025-12-10');
    expect(cicloDez.rotulo).toBe('11/nov a 10/dez');
  });

  it('soma apenas compras do cartão dentro do ciclo e confere faltando, exato e excedendo', () => {
    const compraDentro = gerarLancamentosCompraCredito(
      {
        descricao: 'Mercado',
        valorTexto: '250,00',
        modoValor: 'total',
        parcelas: 1,
        dataCompra: '2025-12-20',
        cartaoNome: 'Itaú Click',
        responsavel: 'Juan',
        categoria: 'Comida',
      },
      { contaId: CONTA_ID }
    );
    const compraFora = gerarLancamentosCompraCredito(
      {
        descricao: 'Outro ciclo',
        valorTexto: '90,00',
        modoValor: 'total',
        parcelas: 1,
        dataCompra: '2026-01-11',
        cartaoNome: 'Itaú Click',
        responsavel: 'Juan',
        categoria: 'Comida',
      },
      { contaId: CONTA_ID }
    );
    if (!compraDentro.ok || !compraFora.ok) throw new Error('Setup falhou');

    const ciclo = calcularCicloPorFechamento(
      card,
      [...compraDentro.valor, ...compraFora.valor],
      2026,
      1
    );
    expect(ciclo.lancadoCents).toBe(25000);

    expect(conferirFaturaCiclo(ciclo.lancadoCents, 25000)).toEqual({
      lancadoCents: 25000,
      totalInformadoCents: 25000,
      diferencaCents: 0,
      status: 'conferido',
    });
    expect(conferirFaturaCiclo(ciclo.lancadoCents, 30000)).toEqual({
      lancadoCents: 25000,
      totalInformadoCents: 30000,
      diferencaCents: 5000,
      status: 'faltando',
    });
    expect(conferirFaturaCiclo(ciclo.lancadoCents, 20000)).toEqual({
      lancadoCents: 25000,
      totalInformadoCents: 20000,
      diferencaCents: -5000,
      status: 'excedendo',
    });
  });

  it('upsert e remoção de totais de fatura por (cartaoId, cicloFim)', () => {
    const f1 = {
      cartaoId: 'c1',
      cicloFim: '2026-12-10',
      totalFaturaCents: 30282,
      atualizadoEm: '2026-12-13T10:00:00Z',
    };
    const lista1 = upsertFaturaTotal([], f1);
    expect(lista1).toHaveLength(1);

    const lista2 = upsertFaturaTotal(lista1, { ...f1, totalFaturaCents: 31000 });
    expect(lista2).toHaveLength(1);
    expect(lista2[0].totalFaturaCents).toBe(31000);

    expect(removerFaturaTotal(lista2, 'c1', '2026-12-10')).toEqual([]);
  });
});

describe('compatibilidade e migração de config e cartões antigos', () => {
  it('cartões antigos sem diaVencimento abrem sem erro', () => {
    const antigo = {
      id: 'card-1',
      nome: 'Itaú Click',
      diaFechamento: 10,
      limite: 2000,
      favorito: true,
    } as CreditCard;

    const norm = normalizarCartao(antigo);
    expect(norm.diaVencimento).toBeUndefined();
    expect(norm.diaFechamento).toBe(10);
    expect(norm.nome).toBe('Itaú Click');
  });

  it('migra na leitura config v2 antiga (sem versao e sem faturasTotais) e reempacota como v3', () => {
    const rawV2 = [
      { categoria: 'Comida', limite: 800 },
      {
        categoria: EXTRAS_MARKER,
        limite: 0,
        cartoes: [{ id: 'c1', nome: 'Itaú Click', diaFechamento: 10, limite: 2500 }],
        metas: [],
      },
    ];

    const lido = extrairOrcamentosEExtras(rawV2);
    expect(lido.versaoLida).toBe(2);
    expect(lido.orcamentos).toEqual([{ categoria: 'Comida', limite: 800 }]);
    expect(lido.cartoes?.[0].diaVencimento).toBeUndefined();
    expect(lido.faturasTotais).toEqual([]);

    const empacotado = empacotarOrcamentosEExtras(
      lido.orcamentos,
      [{ id: 'c1', nome: 'Itaú Click', diaFechamento: 10, diaVencimento: 17, limite: 2500 }],
      [],
      [
        {
          cartaoId: 'c1',
          cicloFim: '2026-12-10',
          totalFaturaCents: 30282,
          atualizadoEm: '2026-12-13T00:00:00Z',
        },
      ]
    );

    const relido = extrairOrcamentosEExtras(empacotado);
    expect(relido.versaoLida).toBe(CONFIG_EXTRAS_VERSION);
    expect(relido.cartoes?.[0].diaVencimento).toBe(17);
    expect(relido.faturasTotais).toHaveLength(1);
    expect(relido.faturasTotais[0].totalFaturaCents).toBe(30282);
  });
});
