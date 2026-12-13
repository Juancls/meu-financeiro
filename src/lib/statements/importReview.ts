/**
 * Orquestrador puro da tela de revisão de importação (Fase 8).
 * Conecta `ParsedStatement` (Fase 3), `cardReconciliation` (Fase 6) e
 * `categorization` (Fase 7) à UI de `ImportadorExtratoBancario.tsx` sem
 * misturar lógica de negócio dentro do componente React.
 */
import {
  type CreditCard,
  type FaturaCartaoTotal,
  type PaymentMethod,
  type SaldoFinalBancoMes,
  type Transaction,
  type TransactionType,
  normalizarTextoBusca,
} from '../../types';
import {
  type ConfirmedEntryForLearning,
  type LearnedRule,
  type SuggestionConfidence,
  type SuggestionSource,
  buildSameHolderSignatures,
  detectInternalOrSavingsMovement,
  findCrossAccountTransferPairs,
  normalizeDescription,
  suggestCategory,
} from '../categorization';
import { toCents, toReais } from '../money';
import { gerarIdSaldo, ultimoDiaDoMes } from '../saldosFechamento';
import {
  type InvoicePaymentActionId,
  type InvoicePaymentReconciliation,
  buildTransactionsForInvoiceAction,
  reconcileInvoicePayments,
} from './cardReconciliation';
import { computeImportHashesForEntries } from './importHash';
import type { BankId, DocumentKind, ParsedStatement, ParseIssue, RawEntry } from './types';

export interface ReviewStatementSummary {
  id: string;
  fileName: string;
  kind: DocumentKind;
  bank: BankId;
  bankLabel: string;
  period?: { start: string; end: string };
  totalEntries: number;
  balanceCheck: 'ok' | 'error' | 'unavailable';
  issues: ParseIssue[];
}

export interface ReviewItem {
  idTemp: string;
  statementId: string;
  entryIndex: number;
  selecionado: boolean;
  data: string; // YYYY-MM-DD
  /** Descrição editável exibida no campo de texto (inicia em Title Case legível). */
  local: string;
  /** Texto cru exatamente como veio do arquivo (para tooltip/expansão e aprendizado). */
  rawDescription: string;
  /** Chave normalizada estável usada para "aplicar categoria a todos iguais". */
  normalizedKey: string;
  /** Valor absoluto em centavos inteiros. */
  amountCents: number;
  sinalOriginal: 'entrada' | 'saida';
  tipo: TransactionType;
  /** Vazio (`''`) quando `suggestCategory` não tem correspondência ou `autoApply === false`. */
  categoria: string;
  /** Sugestão destacada quando `autoApply === false` (ex.: Pix pessoa física). */
  suggestedCategory: string | null;
  confidence: SuggestionConfidence;
  source: SuggestionSource;
  reason: string;
  parcelaInfo?: string;
  parcelaNumero?: number;
  parcelaTotal?: number;
  responsavel: string;
  metodoPagamento: PaymentMethod;
  origemArquivo: string;
  documentKind: DocumentKind;
  importHash: string;
  jaImportado: boolean;
  revisado: boolean;
  /** Issues diretamente associadas a esta linha (ex.: BALANCE_MISMATCH). */
  rowIssues: ParseIssue[];
}

export interface ReviewInvoicePayment {
  idTemp: string;
  statementId: string;
  origemArquivo: string;
  responsavelPadrao: string;
  importHash: string;
  reconciliation: InvoicePaymentReconciliation;
  /** Ação selecionada pelo usuário (`null` quando cobertura parcial/ambígua/aviso exige escolha). */
  selectedAction: InvoicePaymentActionId | null;
  /** Se o usuário marcou explicitamente "ignorar este pagamento na importação". */
  ignored: boolean;
  /** Cartão selecionado manualmente quando houve ambiguidade. */
  selectedCardId: string | null;
}

export interface BuildReviewContext {
  statementId: string;
  fileName: string;
  mesAlvo: string;
  contaId: string;
  pessoa1: string;
  pessoa2: string;
  responsavelPadrao: string;
  cartoes: readonly CreditCard[];
  faturasTotais: readonly FaturaCartaoTotal[];
  transacoesExistentes: readonly Transaction[];
  learnedRules: readonly LearnedRule[];
  manualCardSelection?: Readonly<Record<number, string>>;
}

export interface BuildReviewResult {
  summary: ReviewStatementSummary;
  items: ReviewItem[];
  invoicePayments: ReviewInvoicePayment[];
  saldoFimMes: SaldoFinalBancoMes | null;
  ignoradosOutroMes: number;
  mesDetectado: string | null;
}

const BANK_LABELS: Record<BankId, string> = {
  itau: 'Itaú',
  inter: 'Banco Inter',
  nubank: 'Nubank',
  generic: 'Extrato',
};

export function getBankLabel(bank: BankId, fileName?: string): string {
  if (bank !== 'generic') return BANK_LABELS[bank];
  if (fileName) {
    return fileName.replace(/\.(pdf|csv|ofx|ofc|txt|xlsx|xls)$/i, '') || 'Extrato';
  }
  return 'Extrato';
}

function resolverResponsavelPeloTitular(
  holderName: string | undefined,
  pessoa1: string,
  pessoa2: string,
  padrao: string
): string {
  if (!holderName) return padrao;
  const hNorm = normalizarTextoBusca(holderName);
  const p1Norm = normalizarTextoBusca(pessoa1);
  const p2Norm = normalizarTextoBusca(pessoa2);

  if (p1Norm.length >= 3 && hNorm.includes(p1Norm)) return pessoa1;
  if (p2Norm.length >= 3 && p2Norm !== 'noiva' && hNorm.includes(p2Norm)) return pessoa2;
  return padrao;
}

export function detectMostFrequentMonth(parsed: ParsedStatement): string | null {
  const counts = new Map<string, number>();
  for (const e of parsed.entries) {
    const m = e.date.slice(0, 7);
    counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (top) return top;
  if (parsed.period?.end) return parsed.period.end.slice(0, 7);
  if (parsed.period?.start) return parsed.period.start.slice(0, 7);
  return null;
}

function resolveBalanceCheckStatus(parsed: ParsedStatement): 'ok' | 'error' | 'unavailable' {
  const hasBalanceError = parsed.issues.some(
    (i) => i.code === 'BALANCE_MISMATCH' || i.code === 'TOTALS_MISMATCH'
  );
  if (hasBalanceError) return 'error';

  const hasBalances =
    (parsed.openingBalanceCents !== undefined && parsed.closingBalanceCents !== undefined) ||
    parsed.entries.some((e) => e.balanceCents !== undefined);
  return hasBalances ? 'ok' : 'unavailable';
}

function buildClosingBalanceIfMonthCovered(
  parsed: ParsedStatement,
  mesAlvo: string,
  bankLabel: string,
  responsavel: string,
  contaId: string
): SaldoFinalBancoMes | null {
  if (parsed.kind !== 'bank_statement') return null;
  if (parsed.closingBalanceCents === undefined) return null;

  const ultimoDia = ultimoDiaDoMes(mesAlvo);
  const lastEntryDate = parsed.entries
    .filter((e) => e.date.startsWith(mesAlvo))
    .map((e) => e.date)
    .sort()
    .pop();

  const coversEndOfMonth =
    parsed.period?.end === ultimoDia || lastEntryDate === ultimoDia;

  if (!coversEndOfMonth) return null;

  return {
    id: gerarIdSaldo(contaId, mesAlvo, bankLabel, responsavel),
    conta_id: contaId,
    mes: mesAlvo,
    banco: bankLabel,
    dataUltimoDia: lastEntryDate ?? ultimoDia,
    saldoFinal: toReais(parsed.closingBalanceCents),
    responsavel,
    origem: 'importacao',
  };
}

function isDuplicateOfExisting(
  entry: RawEntry,
  displayLocal: string,
  importHash: string,
  transacoesExistentes: readonly Transaction[]
): boolean {
  // 1. Deduplicação exata por `import_hash` (Adendo Fase 8)
  if (importHash && transacoesExistentes.some((t) => t.importHash === importHash)) {
    return true;
  }

  // 2. Fallback para lançamentos legados sem `import_hash`
  const absCents = Math.abs(entry.amountCents);
  const normRaw = normalizarTextoBusca(entry.rawDescription);
  const normDisp = normalizarTextoBusca(displayLocal);

  return transacoesExistentes.some((t) => {
    if (t.data !== entry.date) return false;
    if (Math.abs(toCents(t.valor) - absCents) > 1) return false;
    const normExist = normalizarTextoBusca(t.local);
    return (
      normExist === normRaw ||
      normExist === normDisp ||
      normExist.includes(normDisp) ||
      normDisp.includes(normExist) ||
      normExist.includes(normRaw) ||
      normRaw.includes(normExist)
    );
  });
}

/**
 * Converte um `ParsedStatement` em dados prontos para a tela de revisão da Fase 8.
 */
export function buildReviewFromParsedStatement(
  parsed: ParsedStatement,
  ctx: BuildReviewContext
): BuildReviewResult {
  const bankLabel = getBankLabel(parsed.bank, ctx.fileName);
  const responsavel = resolverResponsavelPeloTitular(
    parsed.holderName,
    ctx.pessoa1,
    ctx.pessoa2,
    ctx.responsavelPadrao
  );
  const mesDetectado = detectMostFrequentMonth(parsed);

  const sameHolderSignatures = buildSameHolderSignatures(parsed.holderName, responsavel);

  // Calcula `import_hash` sobre o arquivo inteiro para manter a contagem de ocorrências determinística
  const hashesPorOrigIdx = computeImportHashesForEntries(parsed.entries);

  // Filtra pelo mês alvo (mantendo o índice original `entryIndex` para mapear `issues`)
  const filteredEntriesWithOrigIdx: Array<{ entry: RawEntry; origIdx: number }> = [];
  let ignoradosOutroMes = 0;

  parsed.entries.forEach((entry, origIdx) => {
    if (!entry.date.startsWith(ctx.mesAlvo)) {
      ignoradosOutroMes += 1;
      return;
    }
    filteredEntriesWithOrigIdx.push({ entry, origIdx });
  });

  // Reconcilia pagamentos de fatura (Fase 6) sobre os lançamentos do mês alvo
  const filteredEntries = filteredEntriesWithOrigIdx.map((x) => x.entry);
  const invoiceRecs = reconcileInvoicePayments({
    entries: filteredEntries,
    cartoes: ctx.cartoes,
    transacoesExistentes: ctx.transacoesExistentes,
    faturasTotais: ctx.faturasTotais,
    manualCardSelection: ctx.manualCardSelection,
  });
  const invoiceRecByFilteredIdx = new Map<number, InvoicePaymentReconciliation>(
    invoiceRecs.map((r) => [r.entryIndex, r])
  );

  // Mapeia issues por `entryIndex` original do ParsedStatement
  const issuesByOrigIdx = new Map<number, ParseIssue[]>();
  for (const issue of parsed.issues) {
    if (issue.entryIndex !== undefined) {
      const list = issuesByOrigIdx.get(issue.entryIndex) ?? [];
      list.push(issue);
      issuesByOrigIdx.set(issue.entryIndex, list);
    }
  }

  const items: ReviewItem[] = [];
  const invoicePayments: ReviewInvoicePayment[] = [];

  filteredEntriesWithOrigIdx.forEach(({ entry, origIdx }, filteredIdx) => {
    const importHash = hashesPorOrigIdx[origIdx];
    const invoiceRec = invoiceRecByFilteredIdx.get(filteredIdx);
    if (invoiceRec) {
      const jaExistePorHash = ctx.transacoesExistentes.some((t) => t.importHash === importHash);
      invoicePayments.push({
        idTemp: `${ctx.statementId}-inv-${origIdx}`,
        statementId: ctx.statementId,
        origemArquivo: bankLabel,
        responsavelPadrao: responsavel,
        importHash,
        reconciliation: invoiceRec,
        selectedAction: invoiceRec.acaoPreSelecionada,
        ignored: jaExistePorHash,
        selectedCardId: invoiceRec.matched?.card.id ?? null,
      });
      return;
    }

    const internalMov = detectInternalOrSavingsMovement(entry, sameHolderSignatures);
    const norm = normalizeDescription(entry.rawDescription);
    const sinalOriginal: 'entrada' | 'saida' = entry.amountCents >= 0 ? 'entrada' : 'saida';
    const inst = entry.card?.installment;
    const parcelaInfo = inst && inst.total > 1 ? `${inst.current}/${inst.total}` : undefined;

    let tipo: TransactionType;
    let categoria: string;
    let suggestedCategory: string | null = null;
    let confidence: SuggestionConfidence;
    let source: SuggestionSource;
    let reason: string;

    if (internalMov) {
      tipo = internalMov.tipo;
      categoria = internalMov.categoria;
      suggestedCategory = internalMov.categoria;
      confidence = 'alta';
      source = 'padrao';
      reason = internalMov.motivo;
    } else {
      const sug = suggestCategory(entry, ctx.learnedRules);
      tipo = sug.type;
      categoria = sug.category ?? '';
      suggestedCategory = sug.suggestedCategory;
      confidence = sug.confidence;
      source = sug.source;
      reason = sug.reason;
    }

    const local = norm.display || entry.rawDescription.trim() || 'Lançamento Bancário';
    const jaImportado = isDuplicateOfExisting(entry, local, importHash, ctx.transacoesExistentes);

    items.push({
      idTemp: `${ctx.statementId}-row-${origIdx}`,
      statementId: ctx.statementId,
      entryIndex: origIdx,
      selecionado: !jaImportado,
      data: entry.date,
      local,
      rawDescription: entry.rawDescription,
      normalizedKey: norm.key,
      amountCents: Math.abs(entry.amountCents),
      sinalOriginal,
      tipo,
      categoria,
      suggestedCategory,
      confidence,
      source,
      reason,
      ...(parcelaInfo && inst
        ? { parcelaInfo, parcelaNumero: inst.current, parcelaTotal: inst.total }
        : {}),
      responsavel,
      metodoPagamento: parsed.kind === 'card_statement' ? 'Cartão de Crédito' : 'Pix/Débito',
      origemArquivo: bankLabel,
      documentKind: parsed.kind,
      importHash,
      jaImportado,
      revisado: false,
      rowIssues: issuesByOrigIdx.get(origIdx) ?? [],
    });
  });

  const saldoFimMes = buildClosingBalanceIfMonthCovered(
    parsed,
    ctx.mesAlvo,
    bankLabel,
    responsavel,
    ctx.contaId
  );

  const summary: ReviewStatementSummary = {
    id: ctx.statementId,
    fileName: ctx.fileName,
    kind: parsed.kind,
    bank: parsed.bank,
    bankLabel,
    period: parsed.period,
    totalEntries: filteredEntries.length,
    balanceCheck: resolveBalanceCheckStatus(parsed),
    issues: parsed.issues,
  };

  return {
    summary,
    items,
    invoicePayments,
    saldoFimMes,
    ignoradosOutroMes,
    mesDetectado,
  };
}

/**
 * Cruza pares de transferência entre bancos diferentes (em centavos) sobre a lista combinada de revisão.
 */
export function applyCrossAccountTransfers(items: readonly ReviewItem[]): ReviewItem[] {
  const candidates = items.map((item) => ({
    id: item.idTemp,
    date: item.data,
    amountCents: item.sinalOriginal === 'saida' ? -item.amountCents : item.amountCents,
    rawDescription: item.rawDescription,
    responsavel: item.responsavel,
    origemArquivo: item.origemArquivo,
    tipoAtual: item.tipo,
  }));

  const pairs = findCrossAccountTransferPairs(candidates);
  if (pairs.length === 0) return [...items];

  const matchedIds = new Map<string, string>();
  for (const p of pairs) {
    matchedIds.set(p.saidaId, p.motivo);
    matchedIds.set(p.entradaId, p.motivo);
  }

  return items.map((item) => {
    const motivo = matchedIds.get(item.idTemp);
    if (!motivo) return item;
    return {
      ...item,
      tipo: 'transferencia_interna',
      categoria: 'Transferência entre Contas',
      confidence: 'alta',
      reason: motivo,
    };
  });
}

function reviewPriorityBucket(item: ReviewItem): number {
  // 1) Sem categoria (exceto transferências já classificadas)
  if (!item.categoria && item.tipo !== 'transferencia_interna') return 0;
  // 2) Confiança baixa / nenhuma
  if (item.confidence === 'baixa' || item.confidence === 'nenhuma') return 1;
  // 3) Confiança média (prefixo / sugestão)
  if (item.confidence === 'media') return 2;
  // 4) Automáticos (alta confiança / transferência interna)
  return 3;
}

/**
 * Ordena os itens na revisão:
 * 1º sem categoria → 2º confiança baixa → 3º média → 4º automáticos.
 * Dentro do mesmo grupo: data mais recente primeiro.
 */
export function sortReviewItems(items: readonly ReviewItem[]): ReviewItem[] {
  return [...items].sort((a, b) => {
    const pa = reviewPriorityBucket(a);
    const pb = reviewPriorityBucket(b);
    if (pa !== pb) return pa - pb;
    return b.data.localeCompare(a.data);
  });
}

/**
 * Aplica a mesma categoria (e tipo compatível) a todos os itens da revisão com o mesmo `normalizedKey`.
 */
export function applyCategoryToSameKey(
  items: readonly ReviewItem[],
  normalizedKey: string,
  tipo: TransactionType,
  categoria: string
): ReviewItem[] {
  if (!normalizedKey) return [...items];
  return items.map((item) => {
    if (item.normalizedKey !== normalizedKey) return item;
    return {
      ...item,
      tipo,
      categoria,
      revisado: true,
    };
  });
}

/**
 * Constrói os `Transaction[]` finais (convertendo centavos → reais na borda) e
 * a lista de entradas para `learnFromConfirmedImport`.
 */
export function finalizeReviewForImport(
  items: readonly ReviewItem[],
  invoicePayments: readonly ReviewInvoicePayment[]
): {
  transactions: Transaction[];
  learningEntries: ConfirmedEntryForLearning[];
} {
  const transactions: Transaction[] = [];
  const learningEntries: ConfirmedEntryForLearning[] = [];

  for (const item of items) {
    if (!item.selecionado) continue;

    const categoriaFinal =
      item.categoria.trim() ||
      (item.tipo === 'transferencia_interna'
        ? 'Transferência entre Contas'
        : item.tipo === 'receita'
        ? 'Reembolso/Pix'
        : 'Outros');

    transactions.push({
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `extrato-${item.data}-${item.entryIndex}-${Math.random().toString(36).slice(2, 7)}`,
      tipo: item.tipo,
      valor: toReais(item.amountCents),
      data: item.data,
      local: item.local.trim() || 'Lançamento Bancário',
      categoria: categoriaFinal,
      tags:
        item.tipo === 'transferencia_interna'
          ? ['#MovimentaçãoInterna']
          : [`#${item.origemArquivo}`],
      metodoPagamento: item.metodoPagamento,
      ...(item.parcelaInfo ? { parcelaInfo: item.parcelaInfo } : {}),
      ...(item.parcelaNumero !== undefined ? { parcelaNumero: item.parcelaNumero } : {}),
      ...(item.parcelaTotal !== undefined ? { parcelaTotal: item.parcelaTotal } : {}),
      descricaoOriginal: item.rawDescription,
      origem: item.documentKind === 'card_statement' ? 'importacao_fatura' : 'importacao_extrato',
      importHash: item.importHash,
      responsavel: item.responsavel,
      pendenteSync: false,
    });

    // Só aprende de itens selecionados, com categoria válida e não-transferência interna
    if (item.tipo !== 'transferencia_interna' && item.categoria.trim()) {
      learningEntries.push({
        rawDescription: item.rawDescription,
        type: item.tipo,
        category: item.categoria.trim(),
        reviewed: true,
        ignored: false,
      });
    }
  }

  for (const inv of invoicePayments) {
    if (inv.ignored || !inv.selectedAction) continue;
    const txns = buildTransactionsForInvoiceAction(inv.reconciliation, inv.selectedAction, {
      responsavelFallback: inv.responsavelPadrao,
      origemTag: `#${inv.origemArquivo}`,
      importHash: inv.importHash,
    });
    transactions.push(...txns);
  }

  return { transactions, learningEntries };
}
