/**
 * Lógica pura de orçamentos por categoria com metas individuais somando a meta conjunta (Fase 9).
 *
 * Invariante garantido em um único ponto (`normalizeBudget`):
 *   Se `limitesPorPessoa` existir, `limite === soma(limitesPorPessoa)` (em centavos inteiros).
 *
 * Compatibilidade:
 *   Orçamentos antigos (sem `limitesPorPessoa`) continuam válidos e aparecem como
 *   "sem divisão individual" até o usuário optar por dividir.
 */
import type { CategoryBudget, Transaction } from '../types';
import { splitCents, sumCents, toCents, toReais } from './money';

/** Limiar percentual (80%) para acender alerta visual de limite. */
export const BUDGET_ALERT_RATIO = 0.8;

/**
 * Ponto único de garantia do invariante:
 * - Quando `limitesPorPessoa` tem chaves válidas, limpa valores negativos/inválidos
 *   e calcula `limite` como a soma exata em centavos de todos os limites individuais.
 * - Quando não há `limitesPorPessoa`, mantém o formato legado sem distribuir automaticamente.
 */
export function normalizeBudget(budget: CategoryBudget): CategoryBudget {
  const categoria = String(budget.categoria ?? '').trim();

  if (budget.limitesPorPessoa && typeof budget.limitesPorPessoa === 'object') {
    const entradas = Object.entries(budget.limitesPorPessoa)
      .map(([pessoa, val]) => [pessoa.trim(), Math.max(0, toCents(Number(val) || 0))] as const)
      .filter(([pessoa]) => pessoa.length > 0);

    if (entradas.length > 0) {
      const limitesLimpos: Record<string, number> = {};
      const centavosLista: number[] = [];
      for (const [pessoa, cents] of entradas) {
        limitesLimpos[pessoa] = toReais(cents);
        centavosLista.push(cents);
      }
      return {
        categoria,
        limite: toReais(sumCents(centavosLista)),
        limitesPorPessoa: limitesLimpos,
      };
    }
  }

  return {
    categoria,
    limite: toReais(Math.max(0, toCents(Number(budget.limite) || 0))),
  };
}

export function normalizeBudgets(budgets: readonly CategoryBudget[]): CategoryBudget[] {
  return budgets.map(normalizeBudget);
}

export function temDivisaoIndividual(budget: CategoryBudget): boolean {
  return Boolean(
    budget.limitesPorPessoa && Object.keys(budget.limitesPorPessoa).length > 0
  );
}

/**
 * Devolve o limite efetivo para a visão selecionada (`'Todos'` ou nome de uma pessoa).
 * Retorna `null` quando a visão é individual e a categoria ainda está sem divisão individual.
 */
export function obterLimiteParaVisao(
  budget: CategoryBudget,
  filtroPessoa: string
): number | null {
  const norm = normalizeBudget(budget);
  if (filtroPessoa === 'Todos') {
    return norm.limite;
  }
  if (!norm.limitesPorPessoa) {
    return null;
  }
  return norm.limitesPorPessoa[filtroPessoa] ?? 0;
}

/** Soma dos limites efetivos na visão selecionada (em centavos inteiros). */
export function somarLimitesParaVisao(
  budgets: readonly CategoryBudget[],
  filtroPessoa: string
): number {
  const centavos: number[] = [];
  for (const b of budgets) {
    const lim = obterLimiteParaVisao(b, filtroPessoa);
    if (lim !== null && lim > 0) {
      centavos.push(toCents(lim));
    }
  }
  return toReais(sumCents(centavos));
}

/** Atualiza o limite conjunto de uma categoria sem divisão individual. */
export function atualizarLimiteConjunto(
  budget: CategoryBudget,
  novoLimite: number
): CategoryBudget {
  return normalizeBudget({
    categoria: budget.categoria,
    limite: Math.max(0, novoLimite),
  });
}

/**
 * Atualiza o limite individual de `pessoa` e recalcula automaticamente o `limite` conjunto
 * pela soma via `normalizeBudget`.
 */
export function atualizarLimiteIndividual(
  budget: CategoryBudget,
  pessoa: string,
  novoLimite: number,
  pessoasConhecidas: readonly string[]
): CategoryBudget {
  const base: Record<string, number> = {};
  for (const p of pessoasConhecidas) {
    base[p] = budget.limitesPorPessoa?.[p] ?? 0;
  }
  if (budget.limitesPorPessoa) {
    for (const [k, v] of Object.entries(budget.limitesPorPessoa)) {
      base[k] = v;
    }
  }
  base[pessoa] = Math.max(0, novoLimite);

  return normalizeBudget({
    categoria: budget.categoria,
    limite: 0,
    limitesPorPessoa: base,
  });
}

/**
 * Sugere divisão metade/metade (em centavos exatos, sem perder centavo) entre `pessoas`.
 */
export function sugerirDivisaoMetade(
  limiteAtual: number,
  pessoas: readonly string[]
): Record<string, number> {
  const validas = pessoas.filter((p) => p.trim().length > 0);
  if (validas.length === 0) return {};
  const partesCents = splitCents(Math.max(0, toCents(limiteAtual)), validas.length);
  const mapa: Record<string, number> = {};
  validas.forEach((p, idx) => {
    mapa[p] = toReais(partesCents[idx]);
  });
  return mapa;
}

export interface GastoCategoriaResumo {
  gastoVisao: number;
  /** Despesas de responsáveis diferentes das pessoas configuradas (entram só em "Todos"). */
  gastoOutrosResponsaveis: number;
}

/**
 * Calcula o gasto na categoria para a visão selecionada e identifica despesas com
 * responsável diferente das pessoas configuradas (que contam apenas em "Todos").
 */
export function calcularGastoCategoriaPorVisao(
  transacoesDoMesTodos: readonly Transaction[],
  categoria: string,
  filtroPessoa: string,
  pessoasConfiguradas: readonly string[]
): GastoCategoriaResumo {
  const despesasCat = transacoesDoMesTodos.filter(
    (t) => t.tipo === 'despesa' && t.categoria === categoria
  );

  const conjuntoPessoas = new Set(pessoasConfiguradas);
  const outrosCents = sumCents(
    despesasCat
      .filter((t) => !conjuntoPessoas.has(t.responsavel))
      .map((t) => toCents(t.valor))
  );

  const filtradas =
    filtroPessoa === 'Todos'
      ? despesasCat
      : despesasCat.filter((t) => t.responsavel === filtroPessoa);

  const gastoVisaoCents = sumCents(filtradas.map((t) => toCents(t.valor)));

  return {
    gastoVisao: toReais(gastoVisaoCents),
    gastoOutrosResponsaveis: toReais(outrosCents),
  };
}

export function avaliarStatusOrcamento(
  gasto: number,
  limite: number | null
): { ratio: number; pct: number; emAlerta: boolean; estourou: boolean } {
  if (limite === null || limite <= 0) {
    return { ratio: 0, pct: 0, emAlerta: false, estourou: false };
  }
  const ratio = gasto / limite;
  return {
    ratio,
    pct: Math.round(ratio * 100),
    emAlerta: ratio >= BUDGET_ALERT_RATIO,
    estourou: gasto > limite,
  };
}
