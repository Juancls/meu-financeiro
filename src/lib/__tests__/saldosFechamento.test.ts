import { describe, it, expect } from 'vitest';
import type { SaldoFinalBancoMes } from '../../types';
import {
  aplicarPlanoSaldo,
  detectarConflitosImportacao,
  ehDataValida,
  listarBancosUsados,
  planejarSalvamentoSaldo,
  removerSaldo,
  resolverSaldosImportados,
  somarSaldos,
  ultimoDiaDoMes,
  validarValorSaldo,
} from '../saldosFechamento';

const CONTA_ID = 'casal';

function criarSaldoBase(overrides: Partial<SaldoFinalBancoMes> = {}): SaldoFinalBancoMes {
  return {
    id: 'casal-2026-11-itau-juan',
    conta_id: CONTA_ID,
    mes: '2026-11',
    banco: 'Itaú',
    dataUltimoDia: '2026-11-30',
    saldoFinal: 1087.21,
    responsavel: 'Juan',
    origem: 'manual',
    ...overrides,
  };
}

describe('validarValorSaldo', () => {
  it('aceita valores positivos, negativos, zero e formato BR', () => {
    expect(validarValorSaldo('1.234,56')).toEqual({ ok: true, valor: 1234.56 });
    expect(validarValorSaldo('-12,61')).toEqual({ ok: true, valor: -12.61 });
    expect(validarValorSaldo('R$ -0,05')).toEqual({ ok: true, valor: -0.05 });
    expect(validarValorSaldo('0')).toEqual({ ok: true, valor: 0 });
    expect(validarValorSaldo('-0,00')).toEqual({ ok: true, valor: 0 });
    expect(validarValorSaldo('100')).toEqual({ ok: true, valor: 100 });
    expect(validarValorSaldo('50.25')).toEqual({ ok: true, valor: 50.25 });
  });

  it('rejeita vazio, NaN/texto inválido e mais de 2 casas decimais', () => {
    expect(validarValorSaldo('').ok).toBe(false);
    expect(validarValorSaldo('   ').ok).toBe(false);
    expect(validarValorSaldo('abc').ok).toBe(false);
    expect(validarValorSaldo('R$ ').ok).toBe(false);
    expect(validarValorSaldo('10,123').ok).toBe(false);
    expect(validarValorSaldo('10.999').ok).toBe(false);
  });
});

describe('datas e utilitários de mês', () => {
  it('calcula o último dia do mês corretamente (incluindo bissexto)', () => {
    expect(ultimoDiaDoMes('2026-02')).toBe('2026-02-28');
    expect(ultimoDiaDoMes('2024-02')).toBe('2024-02-29');
    expect(ultimoDiaDoMes('2026-11')).toBe('2026-11-30');
  });

  it('valida datas reais', () => {
    expect(ehDataValida('2026-02-28')).toBe(true);
    expect(ehDataValida('2026-02-29')).toBe(false);
    expect(ehDataValida('2026-11-31')).toBe(false);
  });

  it('lista bancos usados sem duplicatas ignorando acento/caixa', () => {
    const lista = [
      criarSaldoBase({ banco: 'Itau' }),
      criarSaldoBase({ id: '2', banco: 'Itaú', responsavel: 'Ana' }),
      criarSaldoBase({ id: '3', banco: 'Banco Inter', responsavel: 'Juan' }),
    ];
    expect(listarBancosUsados(lista)).toEqual(['Banco Inter', 'Itaú']);
  });
});

describe('criação, edição, exclusão e unicidade', () => {
  it('cria novo saldo manual sem conflito e aplica na lista', () => {
    const planoRes = planejarSalvamentoSaldo(
      [],
      {
        mes: '2026-11',
        banco: 'Itaú',
        responsavel: 'Juan',
        valorTexto: '1.087,21',
        dataUltimoDia: '2026-11-30',
      },
      { contaId: CONTA_ID }
    );
    expect(planoRes.ok).toBe(true);
    if (!planoRes.ok) return;

    expect(planoRes.valor.conflito).toBeNull();
    expect(planoRes.valor.removerIds).toEqual([]);
    expect(planoRes.valor.salvar).toMatchObject({
      mes: '2026-11',
      banco: 'Itaú',
      responsavel: 'Juan',
      saldoFinal: 1087.21,
      dataUltimoDia: '2026-11-30',
      origem: 'manual',
    });

    const lista = aplicarPlanoSaldo([], planoRes.valor);
    expect(lista).toHaveLength(1);
  });

  it('permite editar saldo existente (inclusive vindo de importação) mantendo o mesmo id', () => {
    const importado = criarSaldoBase({
      id: 'casal-2026-10-banco inter-juan',
      mes: '2026-10',
      banco: 'Banco Inter',
      dataUltimoDia: '2026-10-31',
      saldoFinal: 99.44,
      origem: 'importacao',
    });

    const planoRes = planejarSalvamentoSaldo(
      [importado],
      {
        mes: '2026-10',
        banco: 'Banco Inter',
        responsavel: 'Juan',
        valorTexto: '-12,61',
        dataUltimoDia: '2026-10-31',
      },
      { contaId: CONTA_ID, idEditando: importado.id }
    );
    expect(planoRes.ok).toBe(true);
    if (!planoRes.ok) return;

    expect(planoRes.valor.conflito).toBeNull();
    expect(planoRes.valor.salvar.id).toBe(importado.id);
    expect(planoRes.valor.salvar.saldoFinal).toBe(-12.61);
    expect(planoRes.valor.salvar.origem).toBe('manual');

    const lista = aplicarPlanoSaldo([importado], planoRes.valor);
    expect(lista).toHaveLength(1);
    expect(lista[0].saldoFinal).toBe(-12.61);
  });

  it('garante unicidade por (mês, banco, pessoa) e reutiliza o id existente ao substituir', () => {
    const existente = criarSaldoBase({
      id: 'id-original',
      banco: 'Itaú',
      saldoFinal: 500,
    });

    // Mesmo (mês, banco, pessoa) sem acento/caixa diferente deve acusar conflito
    const planoRes = planejarSalvamentoSaldo(
      [existente],
      {
        mes: '2026-11',
        banco: 'itau',
        responsavel: 'juan',
        valorTexto: '1.087,21',
        dataUltimoDia: '2026-11-30',
      },
      { contaId: CONTA_ID }
    );
    expect(planoRes.ok).toBe(true);
    if (!planoRes.ok) return;

    expect(planoRes.valor.conflito?.id).toBe('id-original');
    expect(planoRes.valor.salvar.id).toBe('id-original');

    const lista = aplicarPlanoSaldo([existente], planoRes.valor);
    expect(lista).toHaveLength(1);
    expect(lista[0].saldoFinal).toBe(1087.21);
  });

  it('ao editar um registro para a chave de outro, substitui usando o id existente e remove o editado', () => {
    const saldoItau = criarSaldoBase({ id: 'id-itau', banco: 'Itaú', saldoFinal: 100 });
    const saldoInter = criarSaldoBase({ id: 'id-inter', banco: 'Banco Inter', saldoFinal: 200 });

    const planoRes = planejarSalvamentoSaldo(
      [saldoItau, saldoInter],
      {
        mes: '2026-11',
        banco: 'Itaú',
        responsavel: 'Juan',
        valorTexto: '350,00',
        dataUltimoDia: '2026-11-30',
      },
      { contaId: CONTA_ID, idEditando: saldoInter.id }
    );
    expect(planoRes.ok).toBe(true);
    if (!planoRes.ok) return;

    expect(planoRes.valor.conflito?.id).toBe('id-itau');
    expect(planoRes.valor.salvar.id).toBe('id-itau');
    expect(planoRes.valor.removerIds).toEqual(['id-inter']);

    const lista = aplicarPlanoSaldo([saldoItau, saldoInter], planoRes.valor);
    expect(lista).toHaveLength(1);
    expect(lista[0].id).toBe('id-itau');
    expect(lista[0].saldoFinal).toBe(350);
  });

  it('exclui saldo pelo id', () => {
    const s1 = criarSaldoBase({ id: 's1' });
    const s2 = criarSaldoBase({ id: 's2', responsavel: 'Ana' });
    expect(removerSaldo([s1, s2], 's1')).toEqual([s2]);
  });

  it('rejeita data fora do mês selecionado', () => {
    const res = planejarSalvamentoSaldo(
      [],
      {
        mes: '2026-11',
        banco: 'Itaú',
        responsavel: 'Juan',
        valorTexto: '100,00',
        dataUltimoDia: '2026-10-31',
      },
      { contaId: CONTA_ID }
    );
    expect(res.ok).toBe(false);
  });
});

describe('regra 7: importação não sobrescreve saldo manual em silêncio', () => {
  it('detecta conflito e mantém saldo existente por padrão quando não há decisão', () => {
    const manual = criarSaldoBase({
      id: 'id-manual',
      saldoFinal: 1200,
      origem: 'manual',
    });
    const detectado: SaldoFinalBancoMes = {
      id: 'casal-2026-11-itau-juan',
      conta_id: CONTA_ID,
      mes: '2026-11',
      banco: 'Itaú',
      dataUltimoDia: '2026-11-30',
      saldoFinal: 1087.21,
      responsavel: 'Juan',
    };

    const conflitos = detectarConflitosImportacao([detectado], [manual]);
    expect(conflitos).toHaveLength(1);
    expect(conflitos[0].existente.saldoFinal).toBe(1200);

    // Sem decisão explícita -> padrão é manter o existente (não retorna nada para sobrescrever)
    expect(resolverSaldosImportados([detectado], [manual], {})).toEqual([]);
    expect(
      resolverSaldosImportados([detectado], [manual], { [detectado.id]: 'manter' })
    ).toEqual([]);
  });

  it('substitui usando o id existente apenas quando o usuário escolhe substituir', () => {
    const manual = criarSaldoBase({
      id: 'id-manual',
      saldoFinal: 1200,
      origem: 'manual',
    });
    const detectado: SaldoFinalBancoMes = {
      id: 'outro-id-gerado',
      conta_id: CONTA_ID,
      mes: '2026-11',
      banco: 'Itaú',
      dataUltimoDia: '2026-11-30',
      saldoFinal: 1087.21,
      responsavel: 'Juan',
    };

    const gravar = resolverSaldosImportados([detectado], [manual], {
      [detectado.id]: 'substituir',
    });
    expect(gravar).toHaveLength(1);
    expect(gravar[0]).toMatchObject({
      id: 'id-manual',
      saldoFinal: 1087.21,
      origem: 'importacao',
    });
  });

  it('soma saldos corretamente sem erro de ponto flutuante', () => {
    const saldos = [
      criarSaldoBase({ id: '1', saldoFinal: 0.1 }),
      criarSaldoBase({ id: '2', saldoFinal: 0.2, responsavel: 'Ana' }),
      criarSaldoBase({ id: '3', saldoFinal: -0.05, banco: 'Inter' }),
    ];
    expect(somarSaldos(saldos)).toBe(0.25);
  });
});
