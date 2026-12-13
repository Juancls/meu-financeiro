/**
 * Repositório sincronizado de regras de categorização (`regras_categoria` no Supabase)
 * com fallback automático e transparente para `LocalStorageRulesRepository`.
 *
 * Se a tabela `regras_categoria` ainda não existir no banco (erro 42P01 / PGRST205)
 * ou se o app estiver offline, o repositório desativa chamadas remotas na sessão
 * e continua funcionando 100% pelo cache local sem interromper o fluxo do usuário.
 */
import type { TransactionType } from '../../types';
import {
  LocalStorageRulesRepository,
  type LearnedRule,
  type RulesRepository,
} from './rules';

export interface RegrasCategoriaRow {
  id: string;
  conta_id: string;
  chave: string;
  match_type: string;
  tipo: string;
  categoria: string;
  vezes_confirmada: number;
  vezes_corrigida: number;
  auto_aplicar: boolean;
  atualizada_em: string;
}

export interface RemoteRulesError {
  code?: string;
  message?: string;
  status?: number;
}

export interface RemoteRulesAdapter {
  fetchAll(contaId: string): Promise<{ data: RegrasCategoriaRow[] | null; error: RemoteRulesError | null }>;
  upsertRow(row: RegrasCategoriaRow): Promise<{ error: RemoteRulesError | null }>;
  deleteById(id: string, contaId: string): Promise<{ error: RemoteRulesError | null }>;
}

const VALID_TYPES = new Set<string>([
  'despesa',
  'receita',
  'poupanca',
  'resgate_poupanca',
  'transferencia_interna',
]);

export function rowToLearnedRule(row: RegrasCategoriaRow): LearnedRule | null {
  if (
    !row.id ||
    !row.chave ||
    (row.match_type !== 'exact' && row.match_type !== 'prefix') ||
    !VALID_TYPES.has(row.tipo)
  ) {
    return null;
  }
  return {
    id: String(row.id),
    key: String(row.chave),
    matchType: row.match_type,
    type: row.tipo as TransactionType,
    category: String(row.categoria),
    timesConfirmed: Number(row.vezes_confirmada) || 0,
    timesOverridden: Number(row.vezes_corrigida) || 0,
    autoApply: Boolean(row.auto_aplicar),
    updatedAt: String(row.atualizada_em || new Date(0).toISOString()),
  };
}

export function learnedRuleToRow(rule: LearnedRule, contaId: string): RegrasCategoriaRow {
  return {
    id: rule.id,
    conta_id: contaId,
    chave: rule.key,
    match_type: rule.matchType,
    tipo: rule.type,
    categoria: rule.category,
    vezes_confirmada: rule.timesConfirmed,
    vezes_corrigida: rule.timesOverridden,
    auto_aplicar: rule.autoApply,
    atualizada_em: rule.updatedAt,
  };
}

export function isMissingTableError(error: RemoteRulesError | null): boolean {
  if (!error) return false;
  const code = (error.code ?? '').toUpperCase();
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    error.status === 404 ||
    msg.includes('regras_categoria') && (msg.includes('does not exist') || msg.includes('not find'))
  );
}

/**
 * Mescla regras locais e remotas por `(key, type)`, preservando a versão com
 * `updatedAt` mais recente.
 */
export function mergeLearnedRules(
  localRules: readonly LearnedRule[],
  remoteRules: readonly LearnedRule[]
): LearnedRule[] {
  const byKeyType = new Map<string, LearnedRule>();

  const put = (rule: LearnedRule) => {
    const k = `${rule.type}::${rule.key}`;
    const existing = byKeyType.get(k);
    if (!existing) {
      byKeyType.set(k, rule);
      return;
    }
    if (rule.updatedAt >= existing.updatedAt) {
      byKeyType.set(k, rule);
    }
  };

  for (const r of localRules) put(r);
  for (const r of remoteRules) put(r);

  return [...byKeyType.values()];
}

export class SyncedRulesRepository implements RulesRepository {
  private readonly local: RulesRepository;
  private readonly remote: RemoteRulesAdapter | null;
  private readonly contaId: string;
  private remoteUnavailable = false;

  constructor(
    local: RulesRepository = new LocalStorageRulesRepository(),
    remote: RemoteRulesAdapter | null = null,
    contaId = 'casal'
  ) {
    this.local = local;
    this.remote = remote;
    this.contaId = contaId;
  }

  isRemoteDisabled(): boolean {
    return this.remoteUnavailable || this.remote === null;
  }

  async list(): Promise<LearnedRule[]> {
    const localRules = await this.local.list();
    if (!this.remote || this.remoteUnavailable) {
      return localRules;
    }

    try {
      const { data, error } = await this.remote.fetchAll(this.contaId);
      if (error) {
        if (isMissingTableError(error)) {
          this.remoteUnavailable = true;
        }
        return localRules;
      }

      const remoteRules = (data ?? [])
        .map(rowToLearnedRule)
        .filter((r): r is LearnedRule => r !== null);

      const merged = mergeLearnedRules(localRules, remoteRules);
      for (const rule of merged) {
        await this.local.upsert(rule);
      }
      return merged;
    } catch {
      return localRules;
    }
  }

  async upsert(rule: LearnedRule): Promise<void> {
    await this.local.upsert(rule);
    if (!this.remote || this.remoteUnavailable) return;

    try {
      const { error } = await this.remote.upsertRow(learnedRuleToRow(rule, this.contaId));
      if (isMissingTableError(error)) {
        this.remoteUnavailable = true;
      }
    } catch {
      // mantém salvo localmente mesmo offline
    }
  }

  async remove(id: string): Promise<void> {
    await this.local.remove(id);
    if (!this.remote || this.remoteUnavailable) return;

    try {
      const { error } = await this.remote.deleteById(id, this.contaId);
      if (isMissingTableError(error)) {
        this.remoteUnavailable = true;
      }
    } catch {
      // mantém removido localmente mesmo offline
    }
  }
}

/** Alias semântico conforme Adendo Fase 7 (`regras_categoria` no Supabase com fallback local). */
export const SupabaseRulesRepository = SyncedRulesRepository;

/** Cria um `RemoteRulesAdapter` conectado ao cliente Supabase do navegador. */
export function createSupabaseRulesAdapter(supabaseClient: {
  from: (table: string) => unknown;
}): RemoteRulesAdapter {
  type QueryBuilder = {
    select: (cols: string) => {
      eq: (col: string, val: string) => Promise<{ data: RegrasCategoriaRow[] | null; error: RemoteRulesError | null }>;
    };
    upsert: (
      row: RegrasCategoriaRow,
      opts: { onConflict: string }
    ) => Promise<{ error: RemoteRulesError | null }>;
    delete: () => {
      eq: (col: string, val: string) => {
        eq: (col2: string, val2: string) => Promise<{ error: RemoteRulesError | null }>;
      };
    };
  };

  return {
    async fetchAll(contaId) {
      const qb = supabaseClient.from('regras_categoria') as QueryBuilder;
      return qb.select('*').eq('conta_id', contaId);
    },
    async upsertRow(row) {
      const qb = supabaseClient.from('regras_categoria') as QueryBuilder;
      return qb.upsert(row, { onConflict: 'conta_id,chave,tipo' });
    },
    async deleteById(id, contaId) {
      const qb = supabaseClient.from('regras_categoria') as QueryBuilder;
      return qb.delete().eq('id', id).eq('conta_id', contaId);
    },
  };
}
