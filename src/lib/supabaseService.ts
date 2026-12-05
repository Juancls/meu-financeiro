import { supabase } from '../supabaseClient';
import {
  type Transaction,
  type EnxovalItem,
  type ObservacaoMes,
  type CategoryBudget,
  type CreditCard,
  type SavingsGoal,
  type SaldoFinalBancoMes,
  ORCAMENTOS_INICIAIS,
} from '../types';

/**
 * Identificador interno mantido para compatibilidade total com os registros
 * já existentes no Supabase (conta única compartilhada online).
 */
export const DB_CONTA_ID = 'casal';
export const DB_CONFIG_ID = 1;
const DB_FILTER_CONTA = 'conta_id.eq.casal,conta_id.is.null';
const EXTRAS_MARKER = '__app_extras_v2__';

export interface CloudAppConfig {
  metaPoupanca: number;
  pessoa1: string;
  pessoa2: string;
  orcamentos: CategoryBudget[];
  cartoes: CreditCard[];
  metas: SavingsGoal[];
  senha?: string;
}

export interface CloudSnapshot {
  transacoes: Transaction[];
  enxoval: EnxovalItem[];
  observacoes: ObservacaoMes[];
  saldosFimMes: SaldoFinalBancoMes[];
  config: Partial<CloudAppConfig>;
}

interface OrcamentoExtrasEntry {
  categoria: typeof EXTRAS_MARKER;
  limite: number;
  cartoes?: CreditCard[];
  metas?: SavingsGoal[];
}

function extrairOrcamentosEExtras(raw: unknown): {
  orcamentos: CategoryBudget[];
  cartoes?: CreditCard[];
  metas?: SavingsGoal[];
} {
  if (!Array.isArray(raw)) {
    return { orcamentos: ORCAMENTOS_INICIAIS };
  }

  const orcamentos: CategoryBudget[] = [];
  let cartoes: CreditCard[] | undefined;
  let metas: SavingsGoal[] | undefined;

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (obj.categoria === EXTRAS_MARKER) {
      if (Array.isArray(obj.cartoes)) cartoes = obj.cartoes as CreditCard[];
      if (Array.isArray(obj.metas)) metas = obj.metas as SavingsGoal[];
    } else if (typeof obj.categoria === 'string') {
      orcamentos.push({
        categoria: obj.categoria,
        limite: Number(obj.limite) || 0,
      });
    }
  }

  return {
    orcamentos: orcamentos.length > 0 ? orcamentos : ORCAMENTOS_INICIAIS,
    cartoes,
    metas,
  };
}

function empacotarOrcamentosEExtras(
  orcamentos: CategoryBudget[],
  cartoes: CreditCard[],
  metas: SavingsGoal[]
): Array<CategoryBudget | OrcamentoExtrasEntry> {
  return [
    ...orcamentos.filter((o) => o.categoria !== EXTRAS_MARKER),
    {
      categoria: EXTRAS_MARKER,
      limite: 0,
      cartoes,
      metas,
    },
  ];
}

export async function buscarSenhaNuvem(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase
      .from('config_casal')
      .select('senha')
      .eq('id', DB_CONFIG_ID)
      .single();
    return data?.senha ? String(data.senha) : null;
  } catch {
    return null;
  }
}

export async function atualizarSenhaNuvem(novaSenha: string): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await supabase
    .from('config_casal')
    .upsert({ id: DB_CONFIG_ID, senha: novaSenha }, { onConflict: 'id' });
  return error ? error.message : null;
}

export async function carregarTudoNuvem(): Promise<{
  snapshot: CloudSnapshot | null;
  error: string | null;
}> {
  if (!supabase) return { snapshot: null, error: null };

  try {
    const [transRes, enxRes, obsRes, cfgRes, saldosRes] = await Promise.all([
      supabase
        .from('transacoes')
        .select('*')
        .or(DB_FILTER_CONTA)
        .order('data', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(4000),
      supabase
        .from('enxoval')
        .select('*')
        .or(DB_FILTER_CONTA)
        .order('comodo', { ascending: true })
        .limit(3000),
      supabase
        .from('observacoes_mes')
        .select('*')
        .or(DB_FILTER_CONTA)
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase.from('config_casal').select('*').eq('id', DB_CONFIG_ID).single(),
      supabase.from('saldos_fim_mes').select('*').eq('conta_id', DB_CONTA_ID),
    ]);

    if (transRes.error) {
      return { snapshot: null, error: `Aviso de sincronização: ${transRes.error.message}` };
    }

    const transacoes: Transaction[] = (transRes.data || []).map((row: any) => ({
      id: String(row.id),
      tipo: row.tipo,
      valor: Number(row.valor),
      data: row.data,
      local: row.local,
      categoria: row.categoria,
      tags: Array.isArray(row.tags) ? row.tags : [],
      metodoPagamento: row.metodo_pagamento,
      parcelaInfo: row.parcela_info || undefined,
      responsavel: row.responsavel,
      pendenteSync: false,
    }));

    const enxoval: EnxovalItem[] = (enxRes.data || []).map((row: any) => ({
      id: String(row.id),
      comodo: row.comodo || 'Outros',
      item: row.item,
      quantidade: Number(row.quantidade) || 1,
      valor: Number(row.valor) || 0,
      prioridade: row.prioridade || 'Média',
      observacao: row.observacao || '',
      comprado: Boolean(row.comprado),
    }));

    const observacoes: ObservacaoMes[] = (obsRes.data || []).map((row: any) => ({
      id: String(row.id),
      mes: row.mes,
      autor: row.autor,
      titulo: row.titulo,
      texto: row.texto,
      valor: row.valor ? Number(row.valor) : undefined,
      resolvido: Boolean(row.resolvido),
      dataCriacao: row.data_criacao,
    }));

    const saldosFimMes: SaldoFinalBancoMes[] = (saldosRes.data || []).map((row: any) => ({
      id: String(row.id),
      conta_id: String(row.conta_id),
      mes: String(row.mes),
      banco: String(row.banco),
      responsavel: String(row.responsavel),
      dataUltimoDia: String(row.data_ultimo_dia),
      saldoFinal: Number(row.saldo_final),
    }));

    const config: Partial<CloudAppConfig> = {};
    if (cfgRes.data) {
      if (cfgRes.data.meta_poupanca) config.metaPoupanca = Number(cfgRes.data.meta_poupanca);
      if (cfgRes.data.pessoa1) config.pessoa1 = String(cfgRes.data.pessoa1);
      if (cfgRes.data.pessoa2) config.pessoa2 = String(cfgRes.data.pessoa2);
      const parsed = extrairOrcamentosEExtras(cfgRes.data.orcamentos);
      config.orcamentos = parsed.orcamentos;
      if (parsed.cartoes) config.cartoes = parsed.cartoes;
      if (parsed.metas) config.metas = parsed.metas;
    }

    return {
      snapshot: { transacoes, enxoval, observacoes, saldosFimMes, config },
      error: null,
    };
  } catch {
    return {
      snapshot: null,
      error: 'Sem conexão no momento. Seus dados estão salvos localmente.',
    };
  }
}

export async function salvarTransacoesNuvem(lista: Transaction[]): Promise<string | null> {
  if (!supabase || lista.length === 0) return null;
  const payload = lista.map((t) => ({
    id: t.id,
    tipo: t.tipo,
    valor: t.valor,
    data: t.data,
    local: t.local,
    categoria: t.categoria,
    tags: t.tags,
    metodo_pagamento: t.metodoPagamento,
    parcela_info: t.parcelaInfo || null,
    responsavel: t.responsavel,
    conta_id: DB_CONTA_ID,
  }));
  const { error } = await supabase.from('transacoes').upsert(payload);
  return error ? error.message : null;
}

export async function excluirTransacoesNuvem(ids: string[]): Promise<void> {
  if (!supabase || ids.length === 0) return;
  if (ids.length === 1) {
    await supabase.from('transacoes').delete().eq('id', ids[0]);
  } else {
    await supabase.from('transacoes').delete().in('id', ids);
  }
}

export async function salvarItemEnxovalNuvem(item: EnxovalItem, originalId?: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('enxoval').upsert({
    id: item.id,
    comodo: item.comodo,
    item: item.item,
    quantidade: item.quantidade,
    valor: item.valor,
    prioridade: item.prioridade,
    observacao: item.observacao,
    comprado: item.comprado,
    conta_id: DB_CONTA_ID,
  });
  if (error && originalId) {
    await supabase
      .from('enxoval')
      .update({
        comodo: item.comodo,
        item: item.item,
        quantidade: item.quantidade,
        valor: item.valor,
        prioridade: item.prioridade,
        observacao: item.observacao,
        comprado: item.comprado,
      })
      .eq('id', originalId);
  }
}

export async function excluirItemEnxovalNuvem(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('enxoval').delete().eq('id', id);
}

export async function salvarObservacaoNuvem(obs: ObservacaoMes): Promise<void> {
  if (!supabase) return;
  await supabase.from('observacoes_mes').upsert({
    id: obs.id,
    mes: obs.mes,
    autor: obs.autor,
    titulo: obs.titulo,
    texto: obs.texto,
    valor: obs.valor || 0,
    resolvido: obs.resolvido,
    data_criacao: obs.dataCriacao,
    conta_id: DB_CONTA_ID,
  });
}

export async function excluirObservacaoNuvem(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('observacoes_mes').delete().eq('id', id);
}

export async function salvarConfigNuvem(cfg: CloudAppConfig): Promise<void> {
  if (!supabase) return;
  const payload: Record<string, unknown> = {
    id: DB_CONFIG_ID,
    meta_poupanca: cfg.metaPoupanca,
    pessoa1: cfg.pessoa1,
    pessoa2: cfg.pessoa2,
    orcamentos: empacotarOrcamentosEExtras(cfg.orcamentos, cfg.cartoes, cfg.metas),
  };
  if (cfg.senha) {
    payload.senha = cfg.senha;
  }
  await supabase.from('config_casal').upsert(payload);
}

export async function salvarSaldosFimMesNuvem(saldos: SaldoFinalBancoMes[]): Promise<void> {
  if (!supabase || saldos.length === 0) return;
  const payload = saldos.map((s) => ({
    id: s.id,
    conta_id: DB_CONTA_ID,
    mes: s.mes,
    banco: s.banco,
    responsavel: s.responsavel,
    data_ultimo_dia: s.dataUltimoDia,
    saldo_final: s.saldoFinal,
    updated_at: new Date().toISOString(),
  }));
  await supabase.from('saldos_fim_mes').upsert(payload);
}

export async function excluirSaldoFimMesNuvem(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('saldos_fim_mes').delete().eq('id', id);
}

export function inscreverRealtime(onChange: () => void): () => void {
  if (!supabase) return () => {};

  const canal = supabase
    .channel('realtime-financeiro-compartilhado')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'transacoes' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'enxoval' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'observacoes_mes' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'config_casal' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'saldos_fim_mes' }, onChange)
    .subscribe();

  return () => {
    supabase.removeChannel(canal);
  };
}
