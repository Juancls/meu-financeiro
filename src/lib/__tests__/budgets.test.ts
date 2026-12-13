import { describe, expect, it } from 'vitest';
import type { CategoryBudget, Transaction } from '../../types';
import {
  atualizarLimiteConjunto,
  atualizarLimiteIndividual,
  avaliarStatusOrcamento,
  calcularGastoCategoriaPorVisao,
  normalizeBudget,
  normalizeBudgets,
  obterLimiteParaVisao,
  somarLimitesParaVisao,
  sugerirDivisaoMetade,
  temDivisaoIndividual,
} from '../budgets';
import {
  empacotarOrcamentosEExtras,
  extrairOrcamentosEExtras,
} from '../configExtras';

function makeDespesa(
  id: string,
  categoria: string,
  valor: number,
  responsavel: string
): Transaction {
  return {
    id,
    data: '2026-04-10',
    local: `Gasto ${id}`,
    categoria,
    valor,
    tipo: 'despesa',
    responsavel,
    metodo: 'Pix',
  };
}

describe('Fase 9 — Metas individuais somando a meta conjunta', () => {
  const P1 = 'PessoaUm';
  const P2 = 'PessoaDois';
  const PESSOAS = [P1, P2] as const;

  describe('invariante da soma (normalizeBudget)', () => {
    it('recalcula sempre o limite conjunto como a soma exata dos limites individuais', () => {
      const inconsistente: CategoryBudget = {
        categoria: 'Comida',
        limite: 9999, // propositalmente errado
        limitesPorPessoa: { [P1]: 550, [P2]: 250 },
      };

      const norm = normalizeBudget(inconsistente);
      expect(norm.limite).toBe(800);
      expect(norm.limitesPorPessoa).toEqual({ [P1]: 550, [P2]: 250 });
    });

    it('evita erro de ponto flutuante (centavos inteiros) e sanitiza valores negativos', () => {
      const norm = normalizeBudget({
        categoria: 'Lazer',
        limite: 0,
        limitesPorPessoa: { [P1]: 0.1, [P2]: 0.2 },
      });
      expect(norm.limite).toBe(0.3);

      const comNegativo = normalizeBudget({
        categoria: 'Saúde',
        limite: -100,
        limitesPorPessoa: { [P1]: 200, [P2]: -50 },
      });
      expect(comNegativo.limitesPorPessoa).toEqual({ [P1]: 200, [P2]: 0 });
      expect(comNegativo.limite).toBe(200);
    });
  });

  describe('exemplo oficial e edição pelas três visões', () => {
    it('Comida: Todos 800 = P1 550 + P2 250; editar P2 para 300 muda Todos para 850', () => {
      const comida = normalizeBudget({
        categoria: 'Comida',
        limite: 800,
        limitesPorPessoa: { [P1]: 550, [P2]: 250 },
      });

      expect(obterLimiteParaVisao(comida, 'Todos')).toBe(800);
      expect(obterLimiteParaVisao(comida, P1)).toBe(550);
      expect(obterLimiteParaVisao(comida, P2)).toBe(250);

      // Edição pela visão individual de P2
      const aposEditarP2 = atualizarLimiteIndividual(comida, P2, 300, PESSOAS);
      expect(obterLimiteParaVisao(aposEditarP2, P1)).toBe(550);
      expect(obterLimiteParaVisao(aposEditarP2, P2)).toBe(300);
      expect(obterLimiteParaVisao(aposEditarP2, 'Todos')).toBe(850);
      expect(aposEditarP2.limite).toBe(850);

      // Edição pela visão individual de P1
      const aposEditarP1 = atualizarLimiteIndividual(aposEditarP2, P1, 600, PESSOAS);
      expect(obterLimiteParaVisao(aposEditarP1, P1)).toBe(600);
      expect(obterLimiteParaVisao(aposEditarP1, P2)).toBe(300);
      expect(obterLimiteParaVisao(aposEditarP1, 'Todos')).toBe(900);
    });

    it('soma total de limites respeita a visão selecionada (Todos vs individual)', () => {
      const orcamentos = normalizeBudgets([
        { categoria: 'Comida', limite: 0, limitesPorPessoa: { [P1]: 550, [P2]: 250 } },
        { categoria: 'Lazer', limite: 0, limitesPorPessoa: { [P1]: 200, [P2]: 300 } },
        { categoria: 'Transporte', limite: 400 }, // sem divisão individual
      ]);

      expect(somarLimitesParaVisao(orcamentos, 'Todos')).toBe(1700);
      expect(somarLimitesParaVisao(orcamentos, P1)).toBe(750);
      expect(somarLimitesParaVisao(orcamentos, P2)).toBe(550);
    });
  });

  describe('migração de dados antigos e categoria sem divisão', () => {
    it('mantém orçamentos legados sem distribuir automaticamente', () => {
      const legado: CategoryBudget = { categoria: 'Transporte', limite: 400 };
      const norm = normalizeBudget(legado);

      expect(norm).toEqual({ categoria: 'Transporte', limite: 400 });
      expect(norm.limitesPorPessoa).toBeUndefined();
      expect(temDivisaoIndividual(norm)).toBe(false);
      expect(obterLimiteParaVisao(norm, 'Todos')).toBe(400);
      expect(obterLimiteParaVisao(norm, P1)).toBeNull();
      expect(obterLimiteParaVisao(norm, P2)).toBeNull();

      const editadoTotal = atualizarLimiteConjunto(norm, 500);
      expect(editadoTotal.limite).toBe(500);
      expect(temDivisaoIndividual(editadoTotal)).toBe(false);
    });

    it('sugere divisão metade/metade preservando centavos ímpares', () => {
      const divididoExato = sugerirDivisaoMetade(400, PESSOAS);
      expect(divididoExato).toEqual({ [P1]: 200, [P2]: 200 });

      const divididoImpar = sugerirDivisaoMetade(100.01, PESSOAS);
      expect(divididoImpar[P1]).toBe(50.01);
      expect(divididoImpar[P2]).toBe(50);

      const norm = normalizeBudget({
        categoria: 'Mercado',
        limite: 0,
        limitesPorPessoa: divididoImpar,
      });
      expect(norm.limite).toBe(100.01);
    });

    it('sobrevive à leitura e persistência em configExtras preservando legado e invariante', () => {
      const entradaBruta = [
        { categoria: 'Transporte', limite: 400 }, // legado
        {
          categoria: 'Comida',
          limite: 123, // desatualizado de propósito
          limitesPorPessoa: { [P1]: 550, [P2]: 250 },
        },
      ];

      const extraido = extrairOrcamentosEExtras(entradaBruta);
      expect(extraido.orcamentos).toEqual([
        { categoria: 'Transporte', limite: 400 },
        { categoria: 'Comida', limite: 800, limitesPorPessoa: { [P1]: 550, [P2]: 250 } },
      ]);

      const empacotado = empacotarOrcamentosEExtras(extraido.orcamentos, [], [], []);
      const reExtraido = extrairOrcamentosEExtras(empacotado);
      expect(reExtraido.orcamentos).toEqual(extraido.orcamentos);
    });
  });

  describe('gasto por pessoa, outro responsável e alertas por visão', () => {
    it('despesas de outro responsável contam apenas em Todos e são sinalizadas separadamente', () => {
      const transacoes: Transaction[] = [
        makeDespesa('1', 'Comida', 450, P1),
        makeDespesa('2', 'Comida', 100, P2),
        makeDespesa('3', 'Comida', 75, 'Casal'), // responsável fora de [P1, P2]
      ];

      const todos = calcularGastoCategoriaPorVisao(transacoes, 'Comida', 'Todos', PESSOAS);
      expect(todos.gastoVisao).toBe(625);
      expect(todos.gastoOutrosResponsaveis).toBe(75);

      const visaoP1 = calcularGastoCategoriaPorVisao(transacoes, 'Comida', P1, PESSOAS);
      expect(visaoP1.gastoVisao).toBe(450);
      expect(visaoP1.gastoOutrosResponsaveis).toBe(75);

      const visaoP2 = calcularGastoCategoriaPorVisao(transacoes, 'Comida', P2, PESSOAS);
      expect(visaoP2.gastoVisao).toBe(100);
      expect(visaoP2.gastoOutrosResponsaveis).toBe(75);
    });

    it('alertas de 80% e estouro respeitam a visão selecionada e ignoram categoria sem divisão na visão individual', () => {
      const comida = normalizeBudget({
        categoria: 'Comida',
        limite: 800,
        limitesPorPessoa: { [P1]: 550, [P2]: 250 },
      });

      // P1 gastou 450 de 550 (~82% -> alerta), P2 gastou 100 de 250 (40% -> ok), Todos = 550 de 800 (~69% -> ok)
      const stTodos = avaliarStatusOrcamento(550, obterLimiteParaVisao(comida, 'Todos'));
      expect(stTodos.emAlerta).toBe(false);
      expect(stTodos.estourou).toBe(false);

      const stP1 = avaliarStatusOrcamento(450, obterLimiteParaVisao(comida, P1));
      expect(stP1.emAlerta).toBe(true);
      expect(stP1.estourou).toBe(false);

      const stP2 = avaliarStatusOrcamento(100, obterLimiteParaVisao(comida, P2));
      expect(stP2.emAlerta).toBe(false);

      // Categoria sem divisão na visão individual não gera alerta falso
      const semDivisao: CategoryBudget = { categoria: 'Transporte', limite: 400 };
      const stSemDiv = avaliarStatusOrcamento(390, obterLimiteParaVisao(semDivisao, P1));
      expect(stSemDiv.emAlerta).toBe(false);
      expect(stSemDiv.estourou).toBe(false);
    });
  });
});
