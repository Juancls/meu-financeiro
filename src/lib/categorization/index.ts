export * from './constants';
export * from './normalize';
export * from './rules';
export * from './defaultKeywordRules';
export * from './categorize';
export * from './internalTransfers';
export * from './learn';
export * from './supabaseRulesRepository';

import { supabase } from '../../supabaseClient';
import { DB_CONTA_ID } from '../supabaseService';
import { localRulesRepository, type RulesRepository } from './rules';
import {
  SyncedRulesRepository,
  createSupabaseRulesAdapter,
} from './supabaseRulesRepository';

/**
 * Instância padrão compartilhada entre Fase 5 (compras no crédito) e Fase 8 (importação).
 * No navegador, sincroniza com `regras_categoria` no Supabase quando a tabela existir,
 * com fallback automático e transparente para `localStorage`.
 */
export const defaultRulesRepository: RulesRepository =
  typeof window !== 'undefined' && supabase
    ? new SyncedRulesRepository(
        localRulesRepository,
        createSupabaseRulesAdapter(supabase),
        DB_CONTA_ID
      )
    : localRulesRepository;
