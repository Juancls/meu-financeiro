/**
 * Repositório de regras aprendidas de categorização (Fase 7.2).
 *
 * Implementação atual: `LocalStorageRulesRepository` (localStorage).
 *
 * Tabela prevista para migração futura no Supabase (NÃO implementada nesta etapa):
 *   regras_categoria (
 *     id uuid/text primary key,
 *     conta_id text not null,
 *     chave text not null,
 *     match_type text not null,         -- 'exact' | 'prefix'
 *     tipo text not null,               -- TransactionType
 *     categoria text not null,
 *     vezes_confirmada int not null default 1,
 *     vezes_corrigida int not null default 0,
 *     auto_aplicar boolean not null default true,
 *     atualizada_em timestamptz not null,
 *     unique (conta_id, chave, tipo)
 *   )
 */
import type { TransactionType } from '../../types';

export interface LearnedRule {
  id: string;
  key: string;
  matchType: 'exact' | 'prefix';
  type: TransactionType;
  category: string;
  timesConfirmed: number;
  timesOverridden: number;
  /** `false` para Pix de pessoa física e estabelecimentos ambíguos (`timesOverridden >= 2`). */
  autoApply: boolean;
  updatedAt: string;
}

export interface RulesRepository {
  list(): Promise<LearnedRule[]>;
  upsert(rule: LearnedRule): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const RULES_STORAGE_KEY = '@financas:casal:regras_categoria_v1';

function isValidRule(raw: unknown): raw is LearnedRule {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.key === 'string' &&
    (obj.matchType === 'exact' || obj.matchType === 'prefix') &&
    typeof obj.type === 'string' &&
    typeof obj.category === 'string' &&
    typeof obj.timesConfirmed === 'number' &&
    typeof obj.timesOverridden === 'number' &&
    typeof obj.autoApply === 'boolean' &&
    typeof obj.updatedAt === 'string'
  );
}

/**
 * Implementação de `RulesRepository` sobre `localStorage` (ou qualquer `StorageLike`
 * injetado em testes).
 */
export class LocalStorageRulesRepository implements RulesRepository {
  private readonly storageKey: string;
  private readonly storage: StorageLike | null;

  constructor(storageKey = RULES_STORAGE_KEY, storage?: StorageLike | null) {
    this.storageKey = storageKey;
    if (storage !== undefined) {
      this.storage = storage;
    } else if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      this.storage = globalThis.localStorage;
    } else {
      this.storage = null;
    }
  }

  async list(): Promise<LearnedRule[]> {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(isValidRule);
    } catch {
      return [];
    }
  }

  async upsert(rule: LearnedRule): Promise<void> {
    const atual = await this.list();
    // Garante unicidade por (key, type) ou id
    const idx = atual.findIndex(
      (r) => r.id === rule.id || (r.key === rule.key && r.type === rule.type)
    );
    const proximo =
      idx >= 0
        ? atual.map((r, i) => (i === idx ? rule : r))
        : [...atual, rule];

    this.saveAll(proximo);
  }

  async remove(id: string): Promise<void> {
    const atual = await this.list();
    this.saveAll(atual.filter((r) => r.id !== id));
  }

  private saveAll(rules: LearnedRule[]): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(rules));
    } catch {
      // ignora erro de quota do localStorage
    }
  }
}

/** Instância padrão compartilhada entre Fase 5 (compras no crédito) e Fase 8 (importação). */
export const defaultRulesRepository = new LocalStorageRulesRepository();
