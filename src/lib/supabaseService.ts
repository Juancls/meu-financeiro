import { supabase } from '../supabaseClient';
import {
  type Transaction,
  type EnxovalItem,
  type ObservacaoMes,
  type CategoryBudget,
  type CreditCard,
  type FaturaCartaoTotal,
  type SavingsGoal,
  type SaldoFinalBancoMes,
} from '../types';
import {
  type CartaoRow,
  type FaturaTotalRow,
  type MetaPoupancaRow,
  type OrcamentoRow,
  type SaldoFimMesRow,
  type TransacaoRow,
  cartaoToRow,
  faturaTotalToRow,
  metaPoupancaToRow,
  planejarSyncOrcamentos,
  resolverTabelasComFallbackLegado,
  rowToSaldoFimMes,
  rowToTransaction,
  saldoFimMesToRow,
  transactionToRow,
} from './supabaseMappers';

/**
 * Identificador interno mantido para compatibilidade total com os registros
 * já existentes no Supabase (conta única compartilhada online).
 */
export const DB_CONTA_ID = 'casal';
export const DB_CONFIG_ID = 1;
const DB_FILTER_CONTA = 'conta_id.eq.casal,conta_id.is.null';

export interface CloudAppConfig {
  metaPoupanca: number;
  pessoa1: string;
  pessoa2: string;
  orcamentos?: CategoryBudget[];
  cartoes?: CreditCard[];
  metas?: SavingsGoal[];
  faturasTotais?: FaturaCartaoTotal[];
  senha?: string;
}

export interface CloudSnapshot {
  transacoes: Transaction[];
  enxoval: EnxovalItem[];
  observacoes: ObservacaoMes[];
  saldosFimMes: SaldoFinalBancoMes[];
  config: Partial<CloudAppConfig>;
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
    const [
      transRes,
      enxRes,
      obsRes,
      cfgRes,
      saldosRes,
      cartoesRes,
      metasRes,
      orcRes,
      faturasRes,
    ] = await Promise.all([
      supabase
        .from('transacoes')
        .select('*')
        .eq('conta_id', DB_CONTA_ID)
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
      supabase.from('cartoes').select('*').eq('conta_id', DB_CONTA_ID),
      supabase.from('metas_poupanca').select('*').eq('conta_id', DB_CONTA_ID),
      supabase.from('orcamentos').select('*').eq('conta_id', DB_CONTA_ID),
      supabase.from('fatura_totais').select('*'),
    ]);

    if (transRes.error) {
      return { snapshot: null, error: `Aviso de sincronização: ${transRes.error.message}` };
    }

    const transacoes: Transaction[] = ((transRes.data || []) as TransacaoRow[]).map(
      rowToTransaction
    );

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

    const saldosFimMes: SaldoFinalBancoMes[] = (
      (saldosRes.data || []) as SaldoFimMesRow[]
    ).map(rowToSaldoFimMes);

    const config: Partial<CloudAppConfig> = {};
    if (cfgRes.data) {
      if (cfgRes.data.meta_poupanca) config.metaPoupanca = Number(cfgRes.data.meta_poupanca);
      if (cfgRes.data.pessoa1) config.pessoa1 = String(cfgRes.data.pessoa1);
      if (cfgRes.data.pessoa2) config.pessoa2 = String(cfgRes.data.pessoa2);
    }

    const resolvido = resolverTabelasComFallbackLegado({
      cartoesRows: cartoesRes.error ? null : ((cartoesRes.data || []) as CartaoRow[]),
      metasRows: metasRes.error ? null : ((metasRes.data || []) as MetaPoupancaRow[]),
      orcamentosRows: orcRes.error ? null : ((orcRes.data || []) as OrcamentoRow[]),
      faturasRows: faturasRes.error ? null : ((faturasRes.data || []) as FaturaTotalRow[]),
      legacyOrcamentosJsonb: cfgRes.data?.orcamentos,
    });

    if (resolvido.usouFallbackLegado.length > 0) {
      console.warn(
        `[meu-financeiro] Usando fallback legado de config_casal.orcamentos para: ${resolvido.usouFallbackLegado.join(', ')}`
      );
    }

    if (resolvido.orcamentos) config.orcamentos = resolvido.orcamentos;
    if (resolvido.cartoes) config.cartoes = resolvido.cartoes;
    if (resolvido.metas) config.metas = resolvido.metas;
    if (resolvido.faturasTotais) config.faturasTotais = resolvido.faturasTotais;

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
  const payload = lista.map((t) => transactionToRow(t, DB_CONTA_ID));
  const { error } = await supabase.from('transacoes').upsert(payload);
  if (!error) return null;

  // Violação de unicidade de import_hash (23505): grava linha a linha ignorando duplicatas
  if (error.code === '23505' || error.message.toLowerCase().includes('import_hash')) {
    const errosReais: string[] = [];
    for (const row of payload) {
      const res = await supabase.from('transacoes').upsert(row);
      if (
        res.error &&
        res.error.code !== '23505' &&
        !res.error.message.toLowerCase().includes('import_hash')
      ) {
        errosReais.push(res.error.message);
      }
    }
    return errosReais.length > 0 ? errosReais[0] : null;
  }

  return error.message;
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
  // Adendo Fase A: não escreve mais no jsonb legado `config_casal.orcamentos` (EXTRAS_MARKER removido das escritas).
  const payload: Record<string, unknown> = {
    id: DB_CONFIG_ID,
    meta_poupanca: cfg.metaPoupanca,
    pessoa1: cfg.pessoa1,
    pessoa2: cfg.pessoa2,
  };
  if (cfg.senha) {
    payload.senha = cfg.senha;
  }
  await supabase.from('config_casal').upsert(payload);
}

export async function salvarCartoesNuvem(cartoes: CreditCard[]): Promise<string | null> {
  if (!supabase || cartoes.length === 0) return null;
  const payload = cartoes.map((c) => cartaoToRow(c, DB_CONTA_ID));
  const { error } = await supabase.from('cartoes').upsert(payload, { onConflict: 'id' });
  return error ? error.message : null;
}

export async function excluirCartaoNuvem(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('cartoes').delete().eq('id', id).eq('conta_id', DB_CONTA_ID);
}

export async function salvarMetasPoupancaNuvem(metas: SavingsGoal[]): Promise<string | null> {
  if (!supabase || metas.length === 0) return null;
  const payload = metas.map((m) => metaPoupancaToRow(m, DB_CONTA_ID));
  const { error } = await supabase.from('metas_poupanca').upsert(payload, { onConflict: 'id' });
  return error ? error.message : null;
}

export async function excluirMetaPoupancaNuvem(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('metas_poupanca').delete().eq('id', id).eq('conta_id', DB_CONTA_ID);
}

export async function salvarOrcamentosNuvem(orcamentos: CategoryBudget[]): Promise<string | null> {
  if (!supabase) return null;
  const atuaisRes = await supabase
    .from('orcamentos')
    .select('id, conta_id, categoria, responsavel, limite')
    .eq('conta_id', DB_CONTA_ID);

  const atuais = (atuaisRes.data || []) as OrcamentoRow[];
  const { rowsToUpsert, idsToDelete } = planejarSyncOrcamentos(orcamentos, atuais, DB_CONTA_ID);

  if (idsToDelete.length > 0) {
    const delRes = await supabase
      .from('orcamentos')
      .delete()
      .in('id', idsToDelete)
      .eq('conta_id', DB_CONTA_ID);
    if (delRes.error) return delRes.error.message;
  }

  if (rowsToUpsert.length > 0) {
    const upRes = await supabase
      .from('orcamentos')
      .upsert(rowsToUpsert, { onConflict: 'id' });
    if (upRes.error) return upRes.error.message;
  }

  return null;
}

export async function salvarFaturaTotalNuvem(fatura: FaturaCartaoTotal): Promise<string | null> {
  if (!supabase) return null;
  const row = faturaTotalToRow(fatura);
  const { error } = await supabase
    .from('fatura_totais')
    .upsert(row, { onConflict: 'cartao_id,ciclo_fim' });
  return error ? error.message : null;
}

export async function excluirFaturaTotalNuvem(
  cartaoId: string,
  cicloFim: string
): Promise<void> {
  if (!supabase) return;
  await supabase
    .from('fatura_totais')
    .delete()
    .eq('cartao_id', cartaoId)
    .eq('ciclo_fim', cicloFim);
}

export async function salvarSaldosFimMesNuvem(saldos: SaldoFinalBancoMes[]): Promise<void> {
  if (!supabase || saldos.length === 0) return;
  const payload = saldos.map((s) => saldoFimMesToRow(s, DB_CONTA_ID));
  await supabase
    .from('saldos_fim_mes')
    .upsert(payload, { onConflict: 'conta_id,mes,banco,responsavel' });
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
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cartoes' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'metas_poupanca' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orcamentos' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'fatura_totais' }, onChange)
    .subscribe();

  return () => {
    supabase.removeChannel(canal);
  };
}
