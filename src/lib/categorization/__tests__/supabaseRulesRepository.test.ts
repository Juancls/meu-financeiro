import { describe, expect, it, vi } from 'vitest';
import { LocalStorageRulesRepository, type LearnedRule, type StorageLike } from '../rules';
import {
  SyncedRulesRepository,
  isMissingTableError,
  learnedRuleToRow,
  mergeLearnedRules,
  rowToLearnedRule,
  type RegrasCategoriaRow,
  type RemoteRulesAdapter,
} from '../supabaseRulesRepository';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

function makeRule(overrides: Partial<LearnedRule> = {}): LearnedRule {
  return {
    id: 'r-1',
    key: 'mercado central',
    matchType: 'exact',
    type: 'despesa',
    category: 'Mercado',
    timesConfirmed: 2,
    timesOverridden: 0,
    autoApply: true,
    updatedAt: '2026-04-10T10:00:00.000Z',
    ...overrides,
  };
}

describe('SyncedRulesRepository (Supabase + fallback localStorage)', () => {
  it('converte ida e volta entre LearnedRule e linha do Postgres regras_categoria', () => {
    const rule = makeRule();
    const row = learnedRuleToRow(rule, 'casal');
    expect(row).toEqual({
      id: 'r-1',
      conta_id: 'casal',
      chave: 'mercado central',
      match_type: 'exact',
      tipo: 'despesa',
      categoria: 'Mercado',
      vezes_confirmada: 2,
      vezes_corrigida: 0,
      auto_aplicar: true,
      atualizada_em: '2026-04-10T10:00:00.000Z',
    });
    expect(rowToLearnedRule(row)).toEqual(rule);
  });

  it('mescla regras locais e remotas preservando a versão mais recente por (key, type)', () => {
    const antiga = makeRule({ category: 'Outros', updatedAt: '2026-04-01T10:00:00.000Z' });
    const nova = makeRule({ category: 'Mercado', updatedAt: '2026-04-12T10:00:00.000Z' });
    const outra = makeRule({ id: 'r-2', key: 'uber', category: 'Transporte' });

    const merged = mergeLearnedRules([antiga], [nova, outra]);
    expect(merged).toHaveLength(2);
    expect(merged.find((r) => r.key === 'mercado central')?.category).toBe('Mercado');
    expect(merged.find((r) => r.key === 'uber')?.category).toBe('Transporte');
  });

  it('sincroniza list/upsert/remove quando o remoto está disponível', async () => {
    const local = new LocalStorageRulesRepository('k', createMemoryStorage());
    const remoteRows: RegrasCategoriaRow[] = [
      learnedRuleToRow(makeRule({ id: 'r-rem', key: 'ifood', category: 'Delivery' }), 'casal'),
    ];
    const adapter: RemoteRulesAdapter = {
      fetchAll: vi.fn(async () => ({ data: [...remoteRows], error: null })),
      upsertRow: vi.fn(async (row) => {
        remoteRows.push(row);
        return { error: null };
      }),
      deleteById: vi.fn(async (id) => {
        const idx = remoteRows.findIndex((r) => r.id === id);
        if (idx >= 0) remoteRows.splice(idx, 1);
        return { error: null };
      }),
    };

    const repo = new SyncedRulesRepository(local, adapter, 'casal');
    const lista = await repo.list();
    expect(lista).toHaveLength(1);
    expect(lista[0].key).toBe('ifood');
    // Também foi cacheado no localStorage
    expect(await local.list()).toHaveLength(1);

    const nova = makeRule({ id: 'r-loc', key: 'padaria', category: 'Comida' });
    await repo.upsert(nova);
    expect(adapter.upsertRow).toHaveBeenCalledTimes(1);
    expect((await local.list()).some((r) => r.key === 'padaria')).toBe(true);

    await repo.remove('r-loc');
    expect(adapter.deleteById).toHaveBeenCalledWith('r-loc', 'casal');
    expect((await local.list()).some((r) => r.key === 'padaria')).toBe(false);
  });

  it('faz fallback silencioso e desativa remoto na sessão quando tabela não existe (42P01 / PGRST205)', async () => {
    const local = new LocalStorageRulesRepository('k', createMemoryStorage());
    await local.upsert(makeRule({ key: 'farmacia', category: 'Saúde' }));

    const adapter: RemoteRulesAdapter = {
      fetchAll: vi.fn(async () => ({
        data: null,
        error: { code: 'PGRST205', message: "Could not find the table 'public.regras_categoria'" },
      })),
      upsertRow: vi.fn(async () => ({ error: null })),
      deleteById: vi.fn(async () => ({ error: null })),
    };

    expect(isMissingTableError({ code: '42P01' })).toBe(true);
    expect(isMissingTableError({ code: 'PGRST205' })).toBe(true);

    const repo = new SyncedRulesRepository(local, adapter, 'casal');
    const primeira = await repo.list();
    expect(primeira).toHaveLength(1);
    expect(primeira[0].key).toBe('farmacia');
    expect(repo.isRemoteDisabled()).toBe(true);

    // Chamadas seguintes não voltam a bater no Supabase na mesma sessão
    await repo.list();
    await repo.upsert(makeRule({ id: 'r-2', key: 'uber', category: 'Transporte' }));
    expect(adapter.fetchAll).toHaveBeenCalledTimes(1);
    expect(adapter.upsertRow).not.toHaveBeenCalled();
    expect(await local.list()).toHaveLength(2);
  });
});
