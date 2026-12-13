/**
 * Mapeamento puro entre o schema novo do Supabase (`migracao-banco-v1.sql`)
 * e os tipos de domínio do aplicativo (Fase A do adendo `docs/adendo-prompt-banco.md`).
 *
 * Sem `any`, 100% testável em isolamento.
 */
import {
  type CategoryBudget,
  type CreditCard,
  type FaturaCartaoTotal,
  type PaymentMethod,
  type SaldoFinalBancoMes,
  type SavingsGoal,
  type Transaction,
  type TransactionOrigin,
  type TransactionType,
  normalizarTextoBusca,
} from '../types';
import { normalizeBudget, temDivisaoIndividual } from './budgets';
import { extrairOrcamentosEExtras } from './configExtras';
import { normalizarCartao } from './creditPurchases';
import { toCents, toReais } from './money';

// ---------------------------------------------------------------------------
// Interfaces de linhas das tabelas do Supabase
// ---------------------------------------------------------------------------

export interface TransacaoRow {
  id: string;
  conta_id: string;
  tipo: string;
  valor: number | string;
  data: string;
  local: string;
  categoria: string;
  tags: string[] | null;
  metodo_pagamento: string;
  parcela_info: string | null;
  responsavel: string;
  descricao_original?: string | null;
  origem?: string | null;
  cartao_id?: string | null;
  grupo_compra_id?: string | null;
  parcela_numero?: number | null;
  parcela_total?: number | null;
  ciclo_fatura?: string | null;
  import_hash?: string | null;
  updated_at?: string | null;
}

export interface SaldoFimMesRow {
  id: string;
  conta_id: string;
  mes: string;
  banco: string;
  responsavel: string;
  data_ultimo_dia: string;
  saldo_final: number | string;
  origem?: string | null;
  updated_at?: string | null;
}

export interface CartaoRow {
  id: string;
  conta_id: string;
  nome: string;
  dia_fechamento: number;
  dia_vencimento?: number | null;
  limite: number | string;
  favorito?: boolean | null;
  responsavel?: string | null;
  ativo?: boolean | null;
}

export interface MetaPoupancaRow {
  id: string;
  conta_id: string;
  nome: string;
  meta: number | string;
  guardado: number | string;
  prazo?: string | null;
}

export interface OrcamentoRow {
  id: string;
  conta_id: string;
  categoria: string;
  /** `''` (string vazia) representa limite conjunto sem divisão individual. */
  responsavel: string;
  limite: number | string;
}

export interface FaturaTotalRow {
  cartao_id: string;
  ciclo_fim: string;
  total: number | string;
  atualizado_em?: string | null;
  updated_at?: string | null;
}

// ---------------------------------------------------------------------------
// Transações
// ---------------------------------------------------------------------------

const ORIGENS_VALIDAS = new Set<TransactionOrigin>([
  'manual',
  'importacao_extrato',
  'importacao_fatura',
  'sistema',
]);

export function rowToTransaction(row: TransacaoRow): Transaction {
  const origemValida =
    row.origem && ORIGENS_VALIDAS.has(row.origem as TransactionOrigin)
      ? (row.origem as TransactionOrigin)
      : undefined;

  return {
    id: String(row.id),
    tipo: row.tipo as TransactionType,
    valor: Number(row.valor),
    data: String(row.data),
    local: String(row.local ?? ''),
    categoria: String(row.categoria ?? 'Outros'),
    tags: Array.isArray(row.tags) ? row.tags : [],
    metodoPagamento: (row.metodo_pagamento || 'Pix/Débito') as PaymentMethod,
    ...(row.parcela_info ? { parcelaInfo: String(row.parcela_info) } : {}),
    responsavel: String(row.responsavel ?? ''),
    pendenteSync: false,
    ...(row.descricao_original ? { descricaoOriginal: String(row.descricao_original) } : {}),
    ...(origemValida ? { origem: origemValida } : {}),
    ...(row.cartao_id ? { cartaoId: String(row.cartao_id) } : {}),
    ...(row.grupo_compra_id ? { grupoCompraId: String(row.grupo_compra_id) } : {}),
    ...(typeof row.parcela_numero === 'number' && Number.isFinite(row.parcela_numero)
      ? { parcelaNumero: row.parcela_numero }
      : {}),
    ...(typeof row.parcela_total === 'number' && Number.isFinite(row.parcela_total)
      ? { parcelaTotal: row.parcela_total }
      : {}),
    ...(row.ciclo_fatura ? { cicloFatura: String(row.ciclo_fatura) } : {}),
    ...(row.import_hash ? { importHash: String(row.import_hash) } : {}),
  };
}

export function transactionToRow(t: Transaction, contaId: string): TransacaoRow {
  return {
    id: t.id,
    conta_id: contaId,
    tipo: t.tipo,
    valor: t.valor,
    data: t.data,
    local: t.local,
    categoria: t.categoria,
    tags: t.tags,
    metodo_pagamento: t.metodoPagamento,
    parcela_info: t.parcelaInfo ?? null,
    responsavel: t.responsavel,
    descricao_original: t.descricaoOriginal ?? null,
    origem: t.origem ?? 'manual',
    cartao_id: t.cartaoId ?? null,
    grupo_compra_id: t.grupoCompraId ?? null,
    parcela_numero: t.parcelaNumero ?? null,
    parcela_total: t.parcelaTotal ?? null,
    ciclo_fatura: t.cicloFatura ?? null,
    import_hash: t.importHash ?? null,
    updated_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Saldos de fechamento
// ---------------------------------------------------------------------------

export function rowToSaldoFimMes(row: SaldoFimMesRow): SaldoFinalBancoMes {
  const origem =
    row.origem === 'manual' || row.origem === 'importacao' ? row.origem : undefined;
  return {
    id: String(row.id),
    conta_id: String(row.conta_id),
    mes: String(row.mes),
    banco: String(row.banco),
    responsavel: String(row.responsavel),
    dataUltimoDia: String(row.data_ultimo_dia),
    saldoFinal: Number(row.saldo_final),
    ...(origem ? { origem } : {}),
  };
}

export function saldoFimMesToRow(s: SaldoFinalBancoMes, contaId: string): SaldoFimMesRow {
  return {
    id: s.id,
    conta_id: contaId,
    mes: s.mes,
    banco: s.banco,
    responsavel: s.responsavel,
    data_ultimo_dia: s.dataUltimoDia,
    saldo_final: s.saldoFinal,
    origem: s.origem ?? 'manual',
    updated_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Cartões
// ---------------------------------------------------------------------------

export function rowToCartao(row: CartaoRow): CreditCard {
  return normalizarCartao({
    id: String(row.id),
    nome: String(row.nome),
    diaFechamento: Number(row.dia_fechamento) || 10,
    ...(typeof row.dia_vencimento === 'number' && Number.isFinite(row.dia_vencimento)
      ? { diaVencimento: row.dia_vencimento }
      : {}),
    limite: Number(row.limite) || 0,
    favorito: Boolean(row.favorito),
    ...(row.responsavel ? { responsavel: String(row.responsavel) } : {}),
    ativo: row.ativo !== false,
  });
}

export function cartaoToRow(card: CreditCard, contaId: string): CartaoRow {
  const norm = normalizarCartao(card);
  return {
    id: norm.id,
    conta_id: contaId,
    nome: norm.nome,
    dia_fechamento: norm.diaFechamento,
    dia_vencimento: norm.diaVencimento ?? null,
    limite: norm.limite,
    favorito: Boolean(norm.favorito),
    responsavel: norm.responsavel ?? null,
    ativo: card.ativo !== false,
  };
}

// ---------------------------------------------------------------------------
// Metas de poupança
// ---------------------------------------------------------------------------

export function rowToMetaPoupanca(row: MetaPoupancaRow): SavingsGoal {
  return {
    id: String(row.id),
    nome: String(row.nome),
    meta: Number(row.meta) || 0,
    guardado: Number(row.guardado) || 0,
    prazo: row.prazo ? String(row.prazo) : 'Sem prazo',
  };
}

export function metaPoupancaToRow(meta: SavingsGoal, contaId: string): MetaPoupancaRow {
  return {
    id: meta.id,
    conta_id: contaId,
    nome: meta.nome,
    meta: meta.meta,
    guardado: meta.guardado,
    prazo: meta.prazo || 'Sem prazo',
  };
}

// ---------------------------------------------------------------------------
// Orçamentos por categoria (`orcamentos`: responsavel='' para conjunto)
// ---------------------------------------------------------------------------

export function gerarIdOrcamentoRow(
  contaId: string,
  categoria: string,
  responsavel: string
): string {
  const catSlug = normalizarTextoBusca(categoria).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cat';
  const respSlug = responsavel.trim()
    ? normalizarTextoBusca(responsavel).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    : 'conjunto';
  return `${contaId}-orc-${catSlug}-${respSlug}`;
}

/**
 * Converte linhas da tabela `orcamentos` em `CategoryBudget[]`, sempre garantindo
 * o invariante `limite === soma(limitesPorPessoa)` via `normalizeBudget`.
 * Se uma categoria tiver linhas individuais (responsavel != ''), elas prevalecem
 * sobre uma eventual linha `responsavel = ''`.
 */
export function rowsToOrcamentos(rows: readonly OrcamentoRow[]): CategoryBudget[] {
  const agrupado = new Map<
    string,
    { conjunto: number | null; individuais: Record<string, number> }
  >();

  for (const row of rows) {
    const categoria = String(row.categoria ?? '').trim();
    if (!categoria) continue;
    const entry = agrupado.get(categoria) ?? { conjunto: null, individuais: {} };
    const resp = String(row.responsavel ?? '').trim();
    const val = Math.max(0, Number(row.limite) || 0);

    if (resp === '') {
      entry.conjunto = val;
    } else {
      entry.individuais[resp] = val;
    }
    agrupado.set(categoria, entry);
  }

  const resultado: CategoryBudget[] = [];
  for (const [categoria, dados] of agrupado.entries()) {
    const temIndividuais = Object.keys(dados.individuais).length > 0;
    if (temIndividuais) {
      resultado.push(
        normalizeBudget({
          categoria,
          limite: 0,
          limitesPorPessoa: dados.individuais,
        })
      );
    } else {
      resultado.push(
        normalizeBudget({
          categoria,
          limite: dados.conjunto ?? 0,
        })
      );
    }
  }
  return resultado;
}

export function orcamentosToRows(
  orcamentos: readonly CategoryBudget[],
  contaId: string
): OrcamentoRow[] {
  const rows: OrcamentoRow[] = [];
  for (const raw of orcamentos) {
    const norm = normalizeBudget(raw);
    if (!norm.categoria) continue;

    if (temDivisaoIndividual(norm) && norm.limitesPorPessoa) {
      for (const [pessoa, limite] of Object.entries(norm.limitesPorPessoa)) {
        const resp = pessoa.trim();
        if (!resp) continue;
        rows.push({
          id: gerarIdOrcamentoRow(contaId, norm.categoria, resp),
          conta_id: contaId,
          categoria: norm.categoria,
          responsavel: resp,
          limite,
        });
      }
    } else {
      rows.push({
        id: gerarIdOrcamentoRow(contaId, norm.categoria, ''),
        conta_id: contaId,
        categoria: norm.categoria,
        responsavel: '',
        limite: norm.limite,
      });
    }
  }
  return rows;
}

/**
 * Planeja o diff entre linhas atuais da tabela `orcamentos` e a nova lista desejada:
 * - Ao dividir uma categoria, marca a linha `responsavel = ''` para remoção e
 *   inclui as linhas individuais no upsert.
 * - Ao remover a divisão, marca as linhas individuais para remoção e inclui `responsavel = ''`.
 */
export function planejarSyncOrcamentos(
  novosOrcamentos: readonly CategoryBudget[],
  linhasAtuais: readonly OrcamentoRow[],
  contaId: string
): { rowsToUpsert: OrcamentoRow[]; idsToDelete: string[] } {
  const rowsToUpsert = orcamentosToRows(novosOrcamentos, contaId);

  // Reaproveita id existente quando (categoria, responsavel) já existir na tabela
  const idExistentePorChave = new Map<string, string>();
  for (const cur of linhasAtuais) {
    idExistentePorChave.set(`${cur.categoria}::${cur.responsavel ?? ''}`, cur.id);
  }

  const chavesDesejadas = new Set<string>();
  const upsertComIds = rowsToUpsert.map((row) => {
    const chave = `${row.categoria}::${row.responsavel}`;
    chavesDesejadas.add(chave);
    const idExistente = idExistentePorChave.get(chave);
    return idExistente ? { ...row, id: idExistente } : row;
  });

  const idsToDelete = linhasAtuais
    .filter((cur) => !chavesDesejadas.has(`${cur.categoria}::${cur.responsavel ?? ''}`))
    .map((cur) => cur.id);

  return { rowsToUpsert: upsertComIds, idsToDelete };
}

// ---------------------------------------------------------------------------
// Totais de fatura fechada (`fatura_totais`)
// ---------------------------------------------------------------------------

export function rowToFaturaTotal(row: FaturaTotalRow): FaturaCartaoTotal {
  return {
    cartaoId: String(row.cartao_id),
    cicloFim: String(row.ciclo_fim),
    totalFaturaCents: Math.max(0, toCents(Number(row.total) || 0)),
    atualizadoEm: String(row.atualizado_em || row.updated_at || new Date(0).toISOString()),
  };
}

export function faturaTotalToRow(f: FaturaCartaoTotal): FaturaTotalRow {
  return {
    cartao_id: f.cartaoId,
    ciclo_fim: f.cicloFim,
    total: toReais(Math.max(0, Math.round(f.totalFaturaCents))),
  };
}

// ---------------------------------------------------------------------------
// Resolução de tabelas novas com fallback legado de `config_casal.orcamentos`
// ---------------------------------------------------------------------------

export interface ResolvedNormalizedTables {
  cartoes?: CreditCard[];
  metas?: SavingsGoal[];
  orcamentos?: CategoryBudget[];
  faturasTotais?: FaturaCartaoTotal[];
  /** Lista de entidades que recorreram ao jsonb legado porque a tabela nova estava vazia. */
  usouFallbackLegado: string[];
}

export function resolverTabelasComFallbackLegado(params: {
  cartoesRows: readonly CartaoRow[] | null;
  metasRows: readonly MetaPoupancaRow[] | null;
  orcamentosRows: readonly OrcamentoRow[] | null;
  faturasRows: readonly FaturaTotalRow[] | null;
  legacyOrcamentosJsonb: unknown;
}): ResolvedNormalizedTables {
  const legado = extrairOrcamentosEExtras(params.legacyOrcamentosJsonb);
  const usouFallbackLegado: string[] = [];

  let cartoes: CreditCard[] | undefined;
  if (params.cartoesRows && params.cartoesRows.length > 0) {
    cartoes = params.cartoesRows
      .filter((r) => r.ativo !== false)
      .map(rowToCartao);
  } else if (legado.cartoes && legado.cartoes.length > 0) {
    cartoes = legado.cartoes;
    usouFallbackLegado.push('cartoes');
  }

  let metas: SavingsGoal[] | undefined;
  if (params.metasRows && params.metasRows.length > 0) {
    metas = params.metasRows.map(rowToMetaPoupanca);
  } else if (legado.metas && legado.metas.length > 0) {
    metas = legado.metas;
    usouFallbackLegado.push('metas_poupanca');
  }

  let orcamentos: CategoryBudget[] | undefined;
  if (params.orcamentosRows && params.orcamentosRows.length > 0) {
    orcamentos = rowsToOrcamentos(params.orcamentosRows);
  } else if (params.legacyOrcamentosJsonb !== undefined && params.legacyOrcamentosJsonb !== null) {
    orcamentos = legado.orcamentos;
    usouFallbackLegado.push('orcamentos');
  }

  let faturasTotais: FaturaCartaoTotal[] | undefined;
  if (params.faturasRows && params.faturasRows.length > 0) {
    faturasTotais = params.faturasRows.map(rowToFaturaTotal);
  } else if (legado.faturasTotais.length > 0) {
    faturasTotais = legado.faturasTotais;
    usouFallbackLegado.push('fatura_totais');
  }

  return { cartoes, metas, orcamentos, faturasTotais, usouFallbackLegado };
}
