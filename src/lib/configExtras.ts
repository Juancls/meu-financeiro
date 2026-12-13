/**
 * Serialização e migração versionada dos extras da config persistida
 * em `config_casal.orcamentos` (sem criar tabela nova no Supabase).
 *
 * Compatibilidade:
 * - v1/legado: array só com `{ categoria, limite }` ou sentinela `__app_extras_v2__`
 *   sem `versao` e sem `faturasTotais` nem `diaVencimento` nos cartões.
 * - v3 (atual): mantém o mesmo marcador `__app_extras_v2__` para leitura retrocompatível,
 *   adicionando `versao: 3` e `faturasTotais?: FaturaCartaoTotal[]`.
 */
import {
  type CategoryBudget,
  type CreditCard,
  type FaturaCartaoTotal,
  type SavingsGoal,
  ORCAMENTOS_INICIAIS,
} from '../types';
import { normalizeBudget, normalizeBudgets } from './budgets';
import { normalizarCartao } from './creditPurchases';

export const EXTRAS_MARKER = '__app_extras_v2__';
export const CONFIG_EXTRAS_VERSION = 3;

export interface OrcamentoExtrasEntry {
  categoria: typeof EXTRAS_MARKER;
  limite: number;
  versao?: number;
  cartoes?: CreditCard[];
  metas?: SavingsGoal[];
  faturasTotais?: FaturaCartaoTotal[];
}

export interface ParsedConfigExtras {
  versaoLida: number;
  orcamentos: CategoryBudget[];
  cartoes?: CreditCard[];
  metas?: SavingsGoal[];
  faturasTotais: FaturaCartaoTotal[];
}

function normalizarFaturasTotais(raw: unknown): FaturaCartaoTotal[] {
  if (!Array.isArray(raw)) return [];
  const validas: FaturaCartaoTotal[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const cartaoId = typeof obj.cartaoId === 'string' ? obj.cartaoId.trim() : '';
    const cicloFim = typeof obj.cicloFim === 'string' ? obj.cicloFim.trim() : '';
    const totalFaturaCents = Number(obj.totalFaturaCents);
    const atualizadoEm =
      typeof obj.atualizadoEm === 'string' ? obj.atualizadoEm : new Date().toISOString();

    if (cartaoId && /^\d{4}-\d{2}-\d{2}$/.test(cicloFim) && Number.isFinite(totalFaturaCents)) {
      validas.push({
        cartaoId,
        cicloFim,
        totalFaturaCents: Math.round(totalFaturaCents),
        atualizadoEm,
      });
    }
  }
  return validas;
}

export function extrairOrcamentosEExtras(raw: unknown): ParsedConfigExtras {
  if (!Array.isArray(raw)) {
    return {
      versaoLida: 1,
      orcamentos: ORCAMENTOS_INICIAIS,
      faturasTotais: [],
    };
  }

  const orcamentos: CategoryBudget[] = [];
  let cartoes: CreditCard[] | undefined;
  let metas: SavingsGoal[] | undefined;
  let faturasTotais: FaturaCartaoTotal[] = [];
  let versaoLida = 1;

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;

    if (obj.categoria === EXTRAS_MARKER) {
      versaoLida = typeof obj.versao === 'number' ? obj.versao : 2;
      if (Array.isArray(obj.cartoes)) {
        cartoes = (obj.cartoes as CreditCard[]).map(normalizarCartao);
      }
      if (Array.isArray(obj.metas)) {
        metas = obj.metas as SavingsGoal[];
      }
      faturasTotais = normalizarFaturasTotais(obj.faturasTotais);
    } else if (typeof obj.categoria === 'string') {
      const limitesPorPessoa =
        obj.limitesPorPessoa &&
        typeof obj.limitesPorPessoa === 'object' &&
        !Array.isArray(obj.limitesPorPessoa)
          ? (obj.limitesPorPessoa as Record<string, number>)
          : undefined;
      orcamentos.push(
        normalizeBudget({
          categoria: obj.categoria,
          limite: Number(obj.limite) || 0,
          ...(limitesPorPessoa ? { limitesPorPessoa } : {}),
        })
      );
    }
  }

  return {
    versaoLida,
    orcamentos: orcamentos.length > 0 ? orcamentos : ORCAMENTOS_INICIAIS,
    cartoes,
    metas,
    faturasTotais,
  };
}

export function empacotarOrcamentosEExtras(
  orcamentos: CategoryBudget[],
  cartoes: CreditCard[],
  metas: SavingsGoal[],
  faturasTotais: FaturaCartaoTotal[] = []
): Array<CategoryBudget | OrcamentoExtrasEntry> {
  return [
    ...normalizeBudgets(orcamentos.filter((o) => o.categoria !== EXTRAS_MARKER)),
    {
      categoria: EXTRAS_MARKER,
      limite: 0,
      versao: CONFIG_EXTRAS_VERSION,
      cartoes: cartoes.map(normalizarCartao),
      metas,
      faturasTotais,
    },
  ];
}
