/**
 * Aprendizado incremental de regras de categorização a partir de confirmações do usuário (Fase 7.4).
 *
 * Regras:
 * - Chamada SOMENTE quando o usuário confirma uma importação ou salva uma compra no crédito.
 * - Nunca aprende de itens não revisados (`reviewed === false`), ignorados (`ignored === true`)
 *   ou classificados como `transferencia_interna`.
 * - `autoApply = false` quando for Pix para pessoa física OU `timesOverridden >= 2`.
 * - Aprendizado compartilhado: o mesmo repositório serve extratos e compras no crédito.
 */
import type { TransactionType } from '../../types';
import { OVERRIDE_THRESHOLD_DISABLE_AUTO } from './constants';
import { normalizeDescription } from './normalize';
import type { LearnedRule, RulesRepository } from './rules';

export interface ConfirmedEntryForLearning {
  rawDescription: string;
  type: TransactionType;
  category: string;
  /** Se o usuário revisou/confirmou explicitamente o item (padrão `true` na confirmação). */
  reviewed?: boolean;
  /** Se o item foi marcado como "ignorar" / desmarcado na revisão. */
  ignored?: boolean;
}

function buildRuleId(type: TransactionType, key: string): string {
  return `rule:${type}:${key}`;
}

/**
 * Atualiza o repositório de regras aprendidas com os lançamentos confirmados pelo usuário.
 * Retorna a lista atualizada de regras após o aprendizado.
 */
export async function learnFromConfirmedImport(
  entries: readonly ConfirmedEntryForLearning[],
  repo: RulesRepository,
  nowISO: string = new Date().toISOString()
): Promise<LearnedRule[]> {
  const existing = await repo.list();
  const byKeyType = new Map<string, LearnedRule>();
  for (const r of existing) {
    byKeyType.set(`${r.type}|${r.key}`, r);
  }

  for (const item of entries) {
    if (item.reviewed === false) continue;
    if (item.ignored === true) continue;
    if (item.type === 'transferencia_interna') continue;

    const category = item.category.trim();
    if (!category) continue;

    const { key, isPersonalPix } = normalizeDescription(item.rawDescription);
    if (!key) continue;

    const mapKey = `${item.type}|${key}`;
    const prev = byKeyType.get(mapKey);

    let updated: LearnedRule;
    if (!prev) {
      updated = {
        id: buildRuleId(item.type, key),
        key,
        matchType: 'exact',
        type: item.type,
        category,
        timesConfirmed: 1,
        timesOverridden: 0,
        autoApply: !isPersonalPix,
        updatedAt: nowISO,
      };
    } else if (prev.category === category) {
      const autoApply = !isPersonalPix && prev.timesOverridden < OVERRIDE_THRESHOLD_DISABLE_AUTO;
      updated = {
        ...prev,
        timesConfirmed: prev.timesConfirmed + 1,
        autoApply,
        updatedAt: nowISO,
      };
    } else {
      const nextOverridden = prev.timesOverridden + 1;
      const autoApply = !isPersonalPix && nextOverridden < OVERRIDE_THRESHOLD_DISABLE_AUTO;
      updated = {
        ...prev,
        category,
        timesOverridden: nextOverridden,
        autoApply,
        updatedAt: nowISO,
      };
    }

    byKeyType.set(mapKey, updated);
    await repo.upsert(updated);
  }

  return repo.list();
}
