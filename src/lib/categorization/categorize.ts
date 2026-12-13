/**
 * Motor de sugestão de categoria com prioridade por memória aprendida + regras padrão (Fase 7.3).
 *
 * Prioridade (para na primeira que casar):
 * 1. Regra aprendida EXATA com `autoApply === true`      → confidence: 'alta',   source: 'aprendida'
 * 2. Regra aprendida por PREFIXO com `autoApply === true` → confidence: 'media',  source: 'aprendida'
 * 3. Regra aprendida com `autoApply === false`            → sugestão destacada (`suggestedCategory`),
 *    SEM pré-preencher como definitiva (`category: null`, `autoApplied: false`)
 * 4. Palavras-chave padrão (`defaultKeywordRules.ts`)     → confidence: 'baixa',  source: 'padrao'
 * 5. Sem correspondência                                  → category: null, confidence: 'nenhuma'
 */
import { type TransactionType, normalizarTextoBusca } from '../../types';
import type { RawEntry } from '../statements/types';
import { matchDefaultKeywordRule } from './defaultKeywordRules';
import { normalizeDescription } from './normalize';
import type { LearnedRule } from './rules';

export type SuggestionConfidence = 'alta' | 'media' | 'baixa' | 'nenhuma';
export type SuggestionSource = 'aprendida' | 'padrao' | 'nenhuma';

export interface Suggestion {
  type: TransactionType;
  /**
   * Categoria a pré-preencher automaticamente. É `null` quando não há correspondência
   * OU quando a regra aprendida tem `autoApply === false` (ex.: Pix de pessoa física ou
   * estabelecimento ambíguo) — nesses casos, a dica vem em `suggestedCategory`.
   */
  category: string | null;
  /** Categoria sugerida (inclusive quando `autoApply === false`, para destaque na UI). */
  suggestedCategory: string | null;
  confidence: SuggestionConfidence;
  source: SuggestionSource;
  reason: string;
  key: string;
  display: string;
  isPersonalPix: boolean;
  autoApplied: boolean;
  matchedRuleId?: string;
}

function matchesPrefixRule(key: string, ruleKey: string): boolean {
  if (!ruleKey || !key) return false;
  if (key === ruleKey) return true;
  return key.startsWith(`${ruleKey} `);
}

/**
 * Sugere categoria para uma descrição crua + `TransactionType` dado o conjunto de regras aprendidas.
 * Usado diretamente pela Fase 5 (`ModalCompraCredito`) e por `suggestCategory`.
 */
export function suggestCategoryForText(
  rawDescription: string,
  type: TransactionType,
  rules: readonly LearnedRule[]
): Suggestion {
  const { key, display, isPersonalPix } = normalizeDescription(rawDescription);
  const rulesDoTipo = rules.filter((r) => r.type === type);

  // 1. Regra aprendida EXATA com autoApply === true
  const exactAuto = rulesDoTipo.find((r) => r.key === key && r.autoApply);
  if (exactAuto) {
    return {
      type,
      category: exactAuto.category,
      suggestedCategory: exactAuto.category,
      confidence: 'alta',
      source: 'aprendida',
      reason: `Aprendida para "${exactAuto.key}" (${exactAuto.timesConfirmed}x confirmada)`,
      key,
      display,
      isPersonalPix,
      autoApplied: true,
      matchedRuleId: exactAuto.id,
    };
  }

  // 2. Regra aprendida por PREFIXO com autoApply === true (escolhe o prefixo mais específico)
  const prefixAutoCandidates = rulesDoTipo
    .filter((r) => r.autoApply && r.matchType === 'prefix' && matchesPrefixRule(key, r.key))
    .sort((a, b) => b.key.length - a.key.length);

  const prefixAuto = prefixAutoCandidates[0];
  if (prefixAuto) {
    return {
      type,
      category: prefixAuto.category,
      suggestedCategory: prefixAuto.category,
      confidence: 'media',
      source: 'aprendida',
      reason: `Aprendida por prefixo "${prefixAuto.key}"`,
      key,
      display,
      isPersonalPix,
      autoApplied: true,
      matchedRuleId: prefixAuto.id,
    };
  }

  // 3. Regra aprendida com autoApply === false (Pix de pessoa física ou estabelecimento ambíguo)
  //    → sugestão destacada, SEM pré-preencher como definitiva (`category: null`)
  const manualRuleExact = rulesDoTipo.find((r) => !r.autoApply && r.key === key);
  const manualRulePrefix = !manualRuleExact
    ? rulesDoTipo
        .filter((r) => !r.autoApply && r.matchType === 'prefix' && matchesPrefixRule(key, r.key))
        .sort((a, b) => b.key.length - a.key.length)[0]
    : undefined;
  const manualRule = manualRuleExact ?? manualRulePrefix;

  if (manualRule) {
    const detalhe = isPersonalPix
      ? 'Pix para pessoa física (não aplica automaticamente)'
      : 'estabelecimento com categorias variadas (não aplica automaticamente)';
    return {
      type,
      category: null,
      suggestedCategory: manualRule.category,
      confidence: 'media',
      source: 'aprendida',
      reason: `Sugestão: ${manualRule.category} — ${detalhe}`,
      key,
      display,
      isPersonalPix,
      autoApplied: false,
      matchedRuleId: manualRule.id,
    };
  }

  // 4. Palavras-chave padrão (`defaultKeywordRules.ts`)
  const textoBusca = `${normalizarTextoBusca(rawDescription)} ${key}`.trim();
  const kwMatch = matchDefaultKeywordRule(textoBusca, type);
  if (kwMatch) {
    return {
      type,
      category: kwMatch.category,
      suggestedCategory: kwMatch.category,
      confidence: 'baixa',
      source: 'padrao',
      reason: `Palavra-chave padrão ("${kwMatch.matchedKeyword}")`,
      key,
      display,
      isPersonalPix,
      autoApplied: true,
    };
  }

  // 5. Sem correspondência
  return {
    type,
    category: null,
    suggestedCategory: null,
    confidence: 'nenhuma',
    source: 'nenhuma',
    reason: 'Sem regra correspondente',
    key,
    display,
    isPersonalPix,
    autoApplied: false,
  };
}

/**
 * Sugere categoria para uma entrada crua do parser (`RawEntry`).
 * O tipo padrão é inferido pelo sinal (`amountCents >= 0 ? 'receita' : 'despesa'`),
 * podendo ser sobrescrito via `typeOverride` (ex.: quando `internalTransfers.ts` detecta poupança/resgate).
 */
export function suggestCategory(
  entry: RawEntry,
  rules: readonly LearnedRule[],
  typeOverride?: TransactionType
): Suggestion {
  const type: TransactionType = typeOverride ?? (entry.amountCents >= 0 ? 'receita' : 'despesa');
  return suggestCategoryForText(entry.rawDescription, type, rules);
}
