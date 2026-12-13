/**
 * Reconciliação entre pagamento de fatura no extrato da conta e compras no cartão
 * lançadas manualmente (Fase 6), evitando contagem dupla sem perder gastos não detalhados.
 *
 * Princípios:
 * - Todo cálculo em centavos inteiros.
 * - Padrões reais tirados das fixtures da Fase 0, configuráveis em constantes.
 * - Nenhuma decisão automática é irreversível; cobertura parcial, pagamento menor
 *   que o total informado, excesso ou ambiguidade nunca são convertidos sozinhos.
 */
import {
  type CreditCard,
  type FaturaCartaoTotal,
  type Transaction,
  normalizarTextoBusca,
} from '../../types';
import {
  type CicloFechadoInfo,
  calcularCicloFechadoAnterior,
} from '../creditPurchases';
import { toCents, toReais } from '../money';
import { formatCents } from './shared/money';
import type { RawEntry } from './types';

/**
 * Padrões reais de descrição de pagamento de fatura extraídos das fixtures da Fase 0:
 * - Itaú antigo:  `FATURA PAGA Itaú Click M`
 * - Itaú novo:    `PAGAMENTO DE FATURA - FATURA PAGA ITAÚ CLICK M`
 * - Itaú déb aut: `DÉBITO AUTOMÁTICO - FATURA ITAU MULT MC PLAT`
 * - Banco Inter:  `Pagamento efetuado: "Pagamento fatura cartao Inter"`
 * - Inter parcial:`Pagamento efetuado: "Debito Automatico Parcial Fatura Cartao Inter"`
 */
export const CARD_INVOICE_PAYMENT_PATTERNS: readonly RegExp[] = [
  /\bfatura\s+paga\b/i,
  /\bpagamento\s+(?:de\s+)?fatura\b/i,
  /\bfatura\s+(?:do\s+)?cartao\b/i,
  /\bdebito\s+automatico\b.*\bfatura\b/i,
  /\bpag(?:to|amento)?\s+cartao\b/i,
];

/** Tolerância configurável para considerar cobertura ≈ 100% (1% ou R$ 1,00, o que for maior). */
export const CARD_COVERAGE_TOLERANCE = {
  ratio: 0.01,
  cents: 100,
} as const;

/** Janela (dias) para detectar despesa avulsa antiga com o mesmo valor do pagamento da fatura. */
export const DUPLICATE_EXPENSE_WINDOW_DAYS = 7;

/** Janela (dias após fechamento) para detectar pagamento já importado como despesa (ordem inversa). */
export const REVERSE_ORDER_PAYMENT_MAX_DAYS_AFTER_CLOSING = 35;

export const CATEGORIA_PAGAMENTO_FATURA_INTERNA = 'Pagamento de Fatura Própria';
export const CATEGORIA_CARTAO_NAO_DETALHADO = 'Cartão (não detalhado)';

const PALAVRAS_GENERICAS_CARTAO = new Set([
  'cartao',
  'credito',
  'fatura',
  'banco',
  'de',
  'da',
  'do',
  'meu',
  'minha',
]);

export type InvoicePaymentActionId =
  | 'internal_transfer_complete_later'
  | 'expense_difference_only'
  | 'keep_as_expense';

export interface InvoicePaymentActionOption {
  id: InvoicePaymentActionId;
  label: string;
  description: string;
}

export type ReconciliationDecision =
  | 'auto_internal_transfer'
  | 'partial_coverage_ask'
  | 'zero_coverage_expense'
  | 'over_coverage_warning'
  | 'partial_payment_warning'
  | 'ambiguous_card_ask'
  | 'no_card_registered';

export interface CardCycleCandidate {
  card: CreditCard;
  ciclo: CicloFechadoInfo;
  dueDateISO?: string;
  dueDistanceDays?: number;
  nameMatched: boolean;
}

export interface InvoicePaymentReconciliation {
  entryIndex: number;
  entry: RawEntry;
  valorPagoCents: number;
  isPartialByText: boolean;
  decision: ReconciliationDecision;
  /** Cartão/ciclo escolhido automaticamente (ou `null` quando ambíguo ou sem cartão). */
  matched: CardCycleCandidate | null;
  /** Todos os cartões/ciclos candidatos (usado quando `ambiguous_card_ask`). */
  candidates: CardCycleCandidate[];
  /** Soma das compras lançadas no ciclo (centavos). */
  lancadoCents: number;
  /** Cobertura `lancadoCents / valorPagoCents` (ex.: 0.7 = 70%). */
  cobertura: number;
  /** Total da fatura informado na Fase 5 (7.3), se existir para `(card.id, ciclo.fimISO)`. */
  totalFaturaInformadoCents?: number;
  /** Aviso de divergência entre `valorPagoCents` e `totalFaturaInformadoCents`. */
  avisoDivergenciaTotal?: string;
  /** Mensagem principal para exibir na revisão. */
  mensagem: string;
  /** Ações oferecidas na revisão (ex.: 3 ações quando cobertura entre 0 e 100%). */
  acoesDisponiveis: InvoicePaymentActionOption[];
  /** Ação pré-selecionada: `null` quando o usuário precisa escolher (cobertura parcial, etc.). */
  acaoPreSelecionada: InvoicePaymentActionId | null;
  /** Despesa avulsa antiga já existente com valor igual no mesmo período (cenário F). */
  despesaAntigaExistente: Transaction | null;
  /** Quando `despesaAntigaExistente` existe e há compras no ciclo, sugere convertê-la. */
  sugerirConverterDespesaAntiga: boolean;
}

export interface ReconcileStatementPaymentsInput {
  entries: readonly RawEntry[];
  cartoes: readonly CreditCard[];
  transacoesExistentes: readonly Transaction[];
  faturasTotais?: readonly FaturaCartaoTotal[];
  /** Opcional: escolhas manuais já feitas pelo usuário (`entryIndex -> cardId`) para resolver ambiguidade. */
  manualCardSelection?: Readonly<Record<number, string>>;
}

export interface ReverseOrderExpenseAlert {
  card: CreditCard;
  ciclo: CicloFechadoInfo;
  transacaoPagamento: Transaction;
  valorPagoCents: number;
  lancadoCents: number;
  cobertura: number;
  mensagem: string;
}

function parseISODateLocal(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function toISO(dt: Date): string {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

function diffDays(isoA: string, isoB: string): number {
  const a = parseISODateLocal(isoA).getTime();
  const b = parseISODateLocal(isoB).getTime();
  return Math.round((a - b) / (1000 * 60 * 60 * 24));
}

/**
 * Calcula a data de vencimento esperada para um ciclo encerrado em `cicloFimISO`
 * dado `diaVencimento` (1..31): primeiro dia `diaVencimento` estritamente após `cicloFimISO`
 * (ou no mesmo mês se `diaVencimento > diaFechamento`, senão no mês seguinte).
 */
export function calcularDataVencimentoCiclo(
  cicloFimISO: string,
  diaVencimento: number
): string {
  const [y, m, d] = cicloFimISO.split('-').map(Number);
  const venc = Math.min(31, Math.max(1, Math.round(diaVencimento)));
  const targetMonthOffset = venc > d ? 0 : 1;
  const base = new Date(y, m - 1 + targetMonthOffset, 1);
  const ultimoDia = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  const diaSeguro = Math.min(venc, ultimoDia);
  return toISO(new Date(base.getFullYear(), base.getMonth(), diaSeguro));
}

/**
 * Verifica se uma linha do extrato representa pagamento de fatura de cartão.
 * Apenas saídas (`amountCents < 0`) são consideradas.
 */
export function isCardInvoicePayment(rawDescription: string, amountCents: number): boolean {
  if (amountCents >= 0) return false;
  const normDesc = normalizarTextoBusca(rawDescription);
  if (!normDesc) return false;
  return CARD_INVOICE_PAYMENT_PATTERNS.some((re) => re.test(normDesc));
}

function cartaoCasaComDescricao(card: CreditCard, rawDescription: string): boolean {
  const descNorm = normalizarTextoBusca(rawDescription);
  const nomeNorm = normalizarTextoBusca(card.nome);
  if (!nomeNorm) return false;
  if (descNorm.includes(nomeNorm)) return true;

  const palavras = nomeNorm
    .split(/\s+/)
    .filter((p) => p.length >= 4 && !PALAVRAS_GENERICAS_CARTAO.has(p));

  if (palavras.length === 0) return false;
  return palavras.every((p) => descNorm.includes(p));
}

function dentroDaTolerancia(lancadoCents: number, valorPagoCents: number): boolean {
  const tol = Math.max(
    CARD_COVERAGE_TOLERANCE.cents,
    Math.round(valorPagoCents * CARD_COVERAGE_TOLERANCE.ratio)
  );
  return Math.abs(lancadoCents - valorPagoCents) <= tol;
}

const ACOES_COBERTURA_PARCIAL: InvoicePaymentActionOption[] = [
  {
    id: 'internal_transfer_complete_later',
    label: 'Marcar como transferência interna e completar as compras depois',
    description: 'A conferência da aba Cartões continuará mostrando o valor que falta lançar.',
  },
  {
    id: 'expense_difference_only',
    label: 'Contar só a diferença como despesa',
    description: `Deixa o pagamento neutro e cria uma despesa da diferença em "${CATEGORIA_CARTAO_NAO_DETALHADO}".`,
  },
  {
    id: 'keep_as_expense',
    label: 'Manter tudo como despesa',
    description: 'Mantém o pagamento inteiro como despesa (comportamento padrão sem detalhamento).',
  },
];

/**
 * Procura lançamento avulso antigo (`despesa`, não cartão de crédito) já salvo no app
 * com valor igual ao pagamento no mesmo período (cenário F).
 */
export function findExistingInvoicePaymentExpense(
  entry: RawEntry,
  transacoesExistentes: readonly Transaction[]
): Transaction | null {
  const valorPagoCents = Math.abs(entry.amountCents);
  for (const t of transacoesExistentes) {
    if (t.tipo !== 'despesa') continue;
    if (t.metodoPagamento === 'Cartão de Crédito') continue;
    if (Math.abs(toCents(t.valor) - valorPagoCents) > 1) continue;
    const dias = Math.abs(diffDays(t.data, entry.date));
    if (dias <= DUPLICATE_EXPENSE_WINDOW_DAYS) {
      return t;
    }
  }
  return null;
}

function construirCandidato(
  card: CreditCard,
  entry: RawEntry,
  transacoesExistentes: readonly Transaction[]
): CardCycleCandidate {
  const payDate = parseISODateLocal(entry.date);
  const ciclo = calcularCicloFechadoAnterior(card, transacoesExistentes, payDate);
  const dueDateISO =
    card.diaVencimento !== undefined
      ? calcularDataVencimentoCiclo(ciclo.fimISO, card.diaVencimento)
      : undefined;
  const dueDistanceDays =
    dueDateISO !== undefined ? Math.abs(diffDays(entry.date, dueDateISO)) : undefined;

  return {
    card,
    ciclo,
    dueDateISO,
    dueDistanceDays,
    nameMatched: cartaoCasaComDescricao(card, entry.rawDescription),
  };
}

function escolherMelhorCandidato(
  candidates: CardCycleCandidate[]
): { matched: CardCycleCandidate | null; ambiguous: boolean } {
  if (candidates.length === 0) return { matched: null, ambiguous: false };
  if (candidates.length === 1) return { matched: candidates[0], ambiguous: false };

  // 1. Desempate pelo nome do cartão citado na descrição
  const porNome = candidates.filter((c) => c.nameMatched);
  const pool = porNome.length > 0 ? porNome : candidates;
  if (pool.length === 1) return { matched: pool[0], ambiguous: false };

  // 2. Desempate pela proximidade do vencimento (`diaVencimento`), quando todos os candidatos têm
  const todosTemVencimento = pool.every((c) => c.dueDistanceDays !== undefined);
  if (todosTemVencimento) {
    const ordenados = [...pool].sort(
      (a, b) => (a.dueDistanceDays ?? Infinity) - (b.dueDistanceDays ?? Infinity)
    );
    if (ordenados[0].dueDistanceDays !== ordenados[1].dueDistanceDays) {
      return { matched: ordenados[0], ambiguous: false };
    }
  }

  return { matched: null, ambiguous: true };
}

/**
 * Reconcilia todos os pagamentos de fatura encontrados nas entradas de um extrato.
 */
export function reconcileInvoicePayments(
  input: ReconcileStatementPaymentsInput
): InvoicePaymentReconciliation[] {
  const {
    entries,
    cartoes,
    transacoesExistentes,
    faturasTotais = [],
    manualCardSelection = {},
  } = input;

  const results: InvoicePaymentReconciliation[] = [];
  const associatedCycleKeys = new Set<string>();
  // Ciclos já associados diretamente via colunas `cartao_id` + `ciclo_fatura` (Adendo Fase 6)
  for (const t of transacoesExistentes) {
    if (t.tipo === 'transferencia_interna' && t.cartaoId && t.cicloFatura) {
      associatedCycleKeys.add(`${t.cartaoId}::${t.cicloFatura}`);
    }
  }

  entries.forEach((entry, entryIndex) => {
    if (!isCardInvoicePayment(entry.rawDescription, entry.amountCents)) return;

    const valorPagoCents = Math.abs(entry.amountCents);
    const isPartialByText = /\bparcial\b/i.test(normalizarTextoBusca(entry.rawDescription));
    const despesaAntigaExistente = findExistingInvoicePaymentExpense(entry, transacoesExistentes);

    if (cartoes.length === 0) {
      results.push({
        entryIndex,
        entry,
        valorPagoCents,
        isPartialByText,
        decision: 'no_card_registered',
        matched: null,
        candidates: [],
        lancadoCents: 0,
        cobertura: 0,
        mensagem:
          'Pagamento de fatura detectado, mas não há cartão cadastrado. Mantido como despesa.',
        acoesDisponiveis: ACOES_COBERTURA_PARCIAL,
        acaoPreSelecionada: 'keep_as_expense',
        despesaAntigaExistente,
        sugerirConverterDespesaAntiga: false,
      });
      return;
    }

    // Constrói candidatos para ciclos fechados ainda não associados a outro pagamento neste extrato
    const allCandidates = cartoes
      .map((card) => construirCandidato(card, entry, transacoesExistentes))
      .filter((c) => !associatedCycleKeys.has(`${c.card.id}:${c.ciclo.fimISO}`));

    const manualCardId = manualCardSelection[entryIndex];
    let matched: CardCycleCandidate | null = null;
    let ambiguous = false;

    if (manualCardId) {
      matched =
        allCandidates.find((c) => c.card.id === manualCardId) ??
        cartoes
          .filter((c) => c.id === manualCardId)
          .map((c) => construirCandidato(c, entry, transacoesExistentes))[0] ??
        null;
    } else {
      const escolha = escolherMelhorCandidato(allCandidates);
      matched = escolha.matched;
      ambiguous = escolha.ambiguous;
    }

    if (ambiguous || !matched) {
      results.push({
        entryIndex,
        entry,
        valorPagoCents,
        isPartialByText,
        decision: 'ambiguous_card_ask',
        matched: null,
        candidates: allCandidates,
        lancadoCents: 0,
        cobertura: 0,
        mensagem:
          'Não foi possível identificar automaticamente a qual cartão/ciclo pertence este pagamento. Escolha abaixo na revisão.',
        acoesDisponiveis: ACOES_COBERTURA_PARCIAL,
        acaoPreSelecionada: null,
        despesaAntigaExistente,
        sugerirConverterDespesaAntiga: false,
      });
      return;
    }

    // Associa ciclo para que outro pagamento no mesmo extrato não o reutilize por engano
    associatedCycleKeys.add(`${matched.card.id}:${matched.ciclo.fimISO}`);

    const lancadoCents = matched.ciclo.lancadoCents;
    const cobertura = valorPagoCents > 0 ? lancadoCents / valorPagoCents : 0;

    // Compara com total informado na Fase 5 (7.3), se existir
    const faturaInformada = faturasTotais.find(
      (f) => f.cartaoId === matched.card.id && f.cicloFim === matched.ciclo.fimISO
    );
    const totalFaturaInformadoCents = faturaInformada?.totalFaturaCents;
    let avisoDivergenciaTotal: string | undefined;
    let pagamentoMenorQueTotal = false;

    if (totalFaturaInformadoCents !== undefined && totalFaturaInformadoCents !== valorPagoCents) {
      const diff = totalFaturaInformadoCents - valorPagoCents;
      if (valorPagoCents < totalFaturaInformadoCents) {
        pagamentoMenorQueTotal = true;
        avisoDivergenciaTotal = `Pagamento (${formatCents(valorPagoCents)}) menor que o total informado da fatura (${formatCents(totalFaturaInformadoCents)}, faltam ${formatCents(diff)} — possível pagamento parcial/rotativo). Não marcado automaticamente.`;
      } else {
        avisoDivergenciaTotal = `Pagamento (${formatCents(valorPagoCents)}) maior que o total informado da fatura (${formatCents(totalFaturaInformadoCents)}, diferença de ${formatCents(Math.abs(diff))} — possível juros/encargo).`;
      }
    }

    const sugerirConverterDespesaAntiga = Boolean(despesaAntigaExistente && lancadoCents > 0);

    // Regra 5: pagamento menor que o total informado NUNCA é marcado automaticamente
    if (pagamentoMenorQueTotal) {
      results.push({
        entryIndex,
        entry,
        valorPagoCents,
        isPartialByText,
        decision: 'partial_payment_warning',
        matched,
        candidates: allCandidates,
        lancadoCents,
        cobertura,
        totalFaturaInformadoCents,
        avisoDivergenciaTotal,
        mensagem: avisoDivergenciaTotal!,
        acoesDisponiveis: ACOES_COBERTURA_PARCIAL,
        acaoPreSelecionada: null,
        despesaAntigaExistente,
        sugerirConverterDespesaAntiga,
      });
      return;
    }

    // Cobertura = 0 → mantém como despesa (comportamento atual)
    if (lancadoCents === 0) {
      results.push({
        entryIndex,
        entry,
        valorPagoCents,
        isPartialByText,
        decision: 'zero_coverage_expense',
        matched,
        candidates: allCandidates,
        lancadoCents: 0,
        cobertura: 0,
        totalFaturaInformadoCents,
        avisoDivergenciaTotal,
        mensagem: `Compras deste cartão (${matched.card.nome}, fatura de ${matched.ciclo.rotulo}) não foram detalhadas. Mantido como despesa.`,
        acoesDisponiveis: ACOES_COBERTURA_PARCIAL,
        acaoPreSelecionada: 'keep_as_expense',
        despesaAntigaExistente,
        sugerirConverterDespesaAntiga: false,
      });
      return;
    }

    // Cobertura ≈ 100% (dentro da tolerância) → transferência interna automática
    if (dentroDaTolerancia(lancadoCents, valorPagoCents)) {
      results.push({
        entryIndex,
        entry,
        valorPagoCents,
        isPartialByText,
        decision: 'auto_internal_transfer',
        matched,
        candidates: allCandidates,
        lancadoCents,
        cobertura,
        totalFaturaInformadoCents,
        avisoDivergenciaTotal,
        mensagem: `Compras do cartão já lançadas (${formatCents(lancadoCents)} no ciclo ${matched.ciclo.rotulo}). Marcado como transferência interna para não contar duas vezes.`,
        acoesDisponiveis: ACOES_COBERTURA_PARCIAL,
        acaoPreSelecionada: 'internal_transfer_complete_later',
        despesaAntigaExistente,
        sugerirConverterDespesaAntiga,
      });
      return;
    }

    // Cobertura > 100% → aviso de lançado a mais, não marca sozinho
    if (lancadoCents > valorPagoCents) {
      const excesso = lancadoCents - valorPagoCents;
      results.push({
        entryIndex,
        entry,
        valorPagoCents,
        isPartialByText,
        decision: 'over_coverage_warning',
        matched,
        candidates: allCandidates,
        lancadoCents,
        cobertura,
        totalFaturaInformadoCents,
        avisoDivergenciaTotal,
        mensagem: `Lançado a mais que o pago (+${formatCents(excesso)}: ${formatCents(lancadoCents)} lançado vs. ${formatCents(valorPagoCents)} pago — possível compra duplicada ou fatura paga parcialmente). Escolha como registrar.`,
        acoesDisponiveis: ACOES_COBERTURA_PARCIAL,
        acaoPreSelecionada: null,
        despesaAntigaExistente,
        sugerirConverterDespesaAntiga,
      });
      return;
    }

    // Cobertura entre 0 e 100% → NÃO decidir sozinho, sem pré-seleção
    const falta = valorPagoCents - lancadoCents;
    const pct = Math.round(cobertura * 100);
    results.push({
      entryIndex,
      entry,
      valorPagoCents,
      isPartialByText,
      decision: 'partial_coverage_ask',
      matched,
      candidates: allCandidates,
      lancadoCents,
      cobertura,
      totalFaturaInformadoCents,
      avisoDivergenciaTotal,
      mensagem: `Compras lançadas cobrem ${pct}% da fatura (${formatCents(lancadoCents)} de ${formatCents(valorPagoCents)}; diferença de ${formatCents(falta)}). Escolha uma ação:`,
      acoesDisponiveis: ACOES_COBERTURA_PARCIAL,
      acaoPreSelecionada: null,
      despesaAntigaExistente,
      sugerirConverterDespesaAntiga,
    });
  });

  return results;
}

/**
 * Aplica a ação escolhida pelo usuário para um pagamento de fatura detectado,
 * devolvendo os `Transaction[]` resultantes a gravar:
 * - `'internal_transfer_complete_later'`: 1 lançamento `transferencia_interna` ("Pagamento de Fatura Própria").
 * - `'expense_difference_only'`: pagamento original vira `transferencia_interna` + 1 `despesa` da diferença (`pago - lançado`) em `"Cartão (não detalhado)"` (pessoa conforme o cartão).
 * - `'keep_as_expense'`: 1 lançamento `despesa` com o valor integral pago.
 */
export function buildTransactionsForInvoiceAction(
  rec: InvoicePaymentReconciliation,
  action: InvoicePaymentActionId,
  opts: {
    responsavelFallback: string;
    origemTag?: string;
    importHash?: string;
    createId?: (suffix: string) => string;
  }
): Transaction[] {
  const responsavelCartao = rec.matched?.card.responsavel || opts.responsavelFallback;
  const cartaoId = rec.matched?.card.id;
  const cicloFatura = rec.matched?.ciclo.fimISO;
  const makeId = (suffix: string) =>
    opts.createId
      ? opts.createId(suffix)
      : `fatura-${rec.entry.date}-${rec.entryIndex}-${suffix}-${Math.random().toString(36).slice(2, 6)}`;

  if (action === 'keep_as_expense') {
    return [
      {
        id: makeId('despesa'),
        tipo: 'despesa',
        valor: toReais(rec.valorPagoCents),
        data: rec.entry.date,
        local: rec.entry.rawDescription.trim() || 'Pagamento de Fatura',
        categoria: 'Contas Fixas',
        tags: opts.origemTag ? [opts.origemTag] : [],
        metodoPagamento: 'Pix/Débito',
        responsavel: responsavelCartao,
        descricaoOriginal: rec.entry.rawDescription,
        origem: 'importacao_extrato',
        ...(cartaoId ? { cartaoId } : {}),
        ...(cicloFatura ? { cicloFatura } : {}),
        ...(opts.importHash ? { importHash: opts.importHash } : {}),
        pendenteSync: false,
      },
    ];
  }

  const pagamentoNeutro: Transaction = {
    id: makeId('neutro'),
    tipo: 'transferencia_interna',
    valor: toReais(rec.valorPagoCents),
    data: rec.entry.date,
    local: rec.entry.rawDescription.trim() || 'Pagamento de Fatura',
    categoria: CATEGORIA_PAGAMENTO_FATURA_INTERNA,
    tags: ['#MovimentaçãoInterna'],
    metodoPagamento: 'Pix/Débito',
    responsavel: responsavelCartao,
    descricaoOriginal: rec.entry.rawDescription,
    origem: 'importacao_extrato',
    ...(cartaoId ? { cartaoId } : {}),
    ...(cicloFatura ? { cicloFatura } : {}),
    ...(opts.importHash ? { importHash: opts.importHash } : {}),
    pendenteSync: false,
  };

  if (action === 'internal_transfer_complete_later') {
    return [pagamentoNeutro];
  }

  // action === 'expense_difference_only'
  const diffCents = rec.valorPagoCents - rec.lancadoCents;
  if (diffCents <= 0) {
    return [pagamentoNeutro];
  }

  const nomeCartao = rec.matched?.card.nome ?? 'Cartão';
  const rotuloCiclo = rec.matched?.ciclo.rotulo;
  const despesaDiferenca: Transaction = {
    id: makeId('diferenca'),
    tipo: 'despesa',
    valor: toReais(diffCents),
    data: rec.entry.date,
    local: rotuloCiclo
      ? `Diferença fatura ${nomeCartao} (${rotuloCiclo})`
      : `Diferença fatura ${nomeCartao}`,
    categoria: CATEGORIA_CARTAO_NAO_DETALHADO,
    tags: opts.origemTag ? [opts.origemTag] : [],
    metodoPagamento: 'Pix/Débito',
    responsavel: responsavelCartao,
    descricaoOriginal: rec.entry.rawDescription,
    origem: 'importacao_extrato',
    ...(cartaoId ? { cartaoId } : {}),
    ...(cicloFatura ? { cicloFatura } : {}),
    pendenteSync: false,
  };

  return [pagamentoNeutro, despesaDiferenca];
}

/**
 * Cenário B (ordem inversa: extrato importado primeiro → compras lançadas depois):
 * Detecta na conferência da Fase 5 se já existe um pagamento desta fatura salvo
 * como `despesa` e oferece converter para `transferencia_interna`.
 */
export function detectPaidAsExpenseForCycle(
  card: CreditCard,
  ciclo: CicloFechadoInfo,
  transacoes: readonly Transaction[]
): ReverseOrderExpenseAlert | null {
  if (ciclo.lancadoCents <= 0) return null;

  const candidatos = transacoes.filter((t) => {
    if (t.tipo !== 'despesa') return false;
    if (t.metodoPagamento === 'Cartão de Crédito') return false;

    // Associação direta pelas colunas `cartao_id` + `ciclo_fatura` (Adendo Fase 6)
    if (t.cartaoId && t.cicloFatura) {
      return t.cartaoId === card.id && t.cicloFatura === ciclo.fimISO;
    }

    if (!isCardInvoicePayment(t.local, -toCents(t.valor))) return false;

    // Pagamento ocorre entre o início do ciclo (antecipado) e até N dias após o fechamento
    const diasAposFim = diffDays(t.data, ciclo.fimISO);
    if (t.data < ciclo.inicioISO || diasAposFim > REVERSE_ORDER_PAYMENT_MAX_DAYS_AFTER_CLOSING) {
      return false;
    }

    // Se a descrição menciona explicitamente outro cartão, não casa com este
    if (cartaoCasaComDescricao(card, t.local)) return true;

    // Caso genérico sem nome de cartão na descrição: aceita se o responsável bater (ou não houver titular no cartão)
    return !card.responsavel || t.responsavel === card.responsavel;
  });

  if (candidatos.length === 0) return null;

  // Prefere associação direta por (cartaoId, cicloFatura), depois match por nome do cartão, depois proximidade
  const ordenados = [...candidatos].sort((a, b) => {
    const aDirect = a.cartaoId === card.id && a.cicloFatura === ciclo.fimISO ? 0 : 1;
    const bDirect = b.cartaoId === card.id && b.cicloFatura === ciclo.fimISO ? 0 : 1;
    if (aDirect !== bDirect) return aDirect - bDirect;
    const aName = cartaoCasaComDescricao(card, a.local) ? 0 : 1;
    const bName = cartaoCasaComDescricao(card, b.local) ? 0 : 1;
    if (aName !== bName) return aName - bName;
    return Math.abs(diffDays(a.data, ciclo.fimISO)) - Math.abs(diffDays(b.data, ciclo.fimISO));
  });

  const pagamento = ordenados[0];
  const valorPagoCents = toCents(pagamento.valor);
  const cobertura = valorPagoCents > 0 ? ciclo.lancadoCents / valorPagoCents : 0;

  return {
    card,
    ciclo,
    transacaoPagamento: pagamento,
    valorPagoCents,
    lancadoCents: ciclo.lancadoCents,
    cobertura,
    mensagem: `O pagamento desta fatura (${formatCents(valorPagoCents)} em ${pagamento.data
      .split('-')
      .reverse()
      .join('/')}) já está contado como despesa. Converter para transferência interna?`,
  };
}
