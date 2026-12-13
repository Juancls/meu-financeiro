/**
 * Detecção de transferências internas, aplicações/resgates de poupança/CDB e
 * cruzamento de pares saída × entrada entre contas diferentes (em centavos inteiros),
 * integrado à regra de pagamento de fatura da Fase 6.
 */
import {
  type CreditCard,
  type FaturaCartaoTotal,
  type Transaction,
  type TransactionType,
  CATEGORIAS_RESGATE,
  normalizarTextoBusca,
} from '../../types';
import {
  type InvoicePaymentReconciliation,
  CATEGORIA_PAGAMENTO_FATURA_INTERNA,
  isCardInvoicePayment,
  reconcileInvoicePayments,
} from '../statements/cardReconciliation';
import type { RawEntry } from '../statements/types';

export interface InternalMovementClassification {
  tipo: TransactionType;
  categoria: string;
  motivo: string;
}

export interface CrossAccountCandidate {
  id: string;
  date: string; // YYYY-MM-DD
  amountCents: number; // negativo = saída, positivo = entrada
  rawDescription: string;
  responsavel: string;
  origemArquivo: string;
  tipoAtual: TransactionType;
}

export interface CrossTransferPair {
  saidaId: string;
  entradaId: string;
  motivo: string;
}

/** Janela máxima em dias para cruzar saída × entrada de mesmo valor entre bancos diferentes. */
export const CROSS_TRANSFER_MAX_DAYS = 1;

/**
 * Monta assinaturas normalizadas de mesma titularidade a partir do titular do extrato
 * (quando presente) e/ou nome do responsável, sem depender de nomes hardcoded.
 */
export function buildSameHolderSignatures(
  holderName: string | undefined | null,
  responsavelRef?: string
): string[] {
  const assinaturas = new Set<string>([
    'mesma titularidade',
    'entre contas',
    'transf entre contas',
    'transferencia propria',
  ]);

  const adicionarVariantes = (nome: string) => {
    const norm = normalizarTextoBusca(nome)
      .replace(/[^a-z\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!norm || norm.length < 4) return;
    assinaturas.add(norm);
    if (norm.length >= 7) assinaturas.add(norm.slice(0, 7).trim());
    const partes = norm.split(' ').filter((p) => p.length >= 2);
    if (partes.length >= 2) {
      assinaturas.add(`${partes[0]} ${partes[1]}`);
    }
  };

  if (holderName) adicionarVariantes(holderName);
  if (responsavelRef && responsavelRef.length >= 4) adicionarVariantes(responsavelRef);

  return Array.from(assinaturas).filter((s) => s.length >= 5);
}

/**
 * Classifica movimentações internas (mesma titularidade), aplicações e resgates
 * de CDB/RDB/poupança. Retorna `null` para entradas/saídas comuns (despesa/receita).
 */
export function detectInternalOrSavingsMovement(
  entry: RawEntry,
  sameHolderSignatures: readonly string[],
  invoiceReconciliation?: InvoicePaymentReconciliation | null
): InternalMovementClassification | null {
  const t = normalizarTextoBusca(entry.rawDescription);
  const isOutflow = entry.amountCents < 0;

  // 1. Regra de pagamento de fatura da Fase 6 (quando cobertura ≈ 100% -> transferência interna)
  if (
    isCardInvoicePayment(entry.rawDescription, entry.amountCents) &&
    invoiceReconciliation?.decision === 'auto_internal_transfer'
  ) {
    return {
      tipo: 'transferencia_interna',
      categoria: CATEGORIA_PAGAMENTO_FATURA_INTERNA,
      motivo: invoiceReconciliation.mensagem,
    };
  }

  // 2. Transferência de mesma titularidade
  const ehContextoTransferencia =
    t.includes('pix') ||
    t.includes('ted') ||
    t.includes('doc') ||
    t.includes('transf') ||
    t.includes('receb') ||
    t.includes('enviad') ||
    t.includes('entre contas') ||
    t.includes('mesma titularidade');

  if (ehContextoTransferencia && sameHolderSignatures.some((sig) => t.includes(sig))) {
    return {
      tipo: 'transferencia_interna',
      categoria: 'Transferência entre Contas',
      motivo: 'Mesma titularidade / Entre contas',
    };
  }

  // 3. Aplicação / Resgate de CDB, RDB e Poupança
  if (
    t.includes('aplicacao') ||
    t.includes('poupanca') ||
    t.includes('guardar dinheiro') ||
    t.includes('rdb') ||
    t.includes('cdb')
  ) {
    if (t.includes('rend pago') || t.includes('rendimento')) {
      return {
        tipo: 'receita',
        categoria: 'Rendimentos',
        motivo: 'Rendimento de aplicação',
      };
    }
    if (isOutflow && !t.includes('resgate')) {
      return {
        tipo: 'poupanca',
        categoria: 'Reserva de Emergência',
        motivo: 'Aplicação CDB / Poupança',
      };
    }
    if (!isOutflow || t.includes('resgate')) {
      return {
        tipo: 'resgate_poupanca',
        categoria: CATEGORIAS_RESGATE[0],
        motivo: 'Resgate CDB / Poupança',
      };
    }
  }

  return null;
}

function pareceTransferencia(desc: string): boolean {
  const n = normalizarTextoBusca(desc);
  if (
    n.includes('saque') ||
    n.includes('compra') ||
    n.includes('pix qr') ||
    n.includes('boleto') ||
    n.includes('fatura') ||
    n.includes('salario')
  ) {
    return false;
  }
  return n.includes('pix') || n.includes('ted') || n.includes('transf');
}

function diffDaysISO(d1: string, d2: string): number {
  const [y1, m1, day1] = d1.split('-').map(Number);
  const [y2, m2, day2] = d2.split('-').map(Number);
  const t1 = Date.UTC(y1, (m1 || 1) - 1, day1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, day2 || 1);
  return Math.abs(Math.round((t1 - t2) / (1000 * 60 * 60 * 24)));
}

/**
 * Cruza pares saída × entrada entre contas/bancos diferentes de mesma titularidade
 * com exatamente o mesmo valor absoluto em centavos e diferença de até 1 dia.
 */
export function findCrossAccountTransferPairs(
  items: readonly CrossAccountCandidate[]
): CrossTransferPair[] {
  const pairs: CrossTransferPair[] = [];
  const usedEntradaIds = new Set<string>();

  for (const saida of items) {
    if (saida.amountCents >= 0) continue;
    if (saida.tipoAtual === 'poupanca' || saida.tipoAtual === 'resgate_poupanca') continue;
    if (!pareceTransferencia(saida.rawDescription)) continue;

    for (const entrada of items) {
      if (entrada.id === saida.id || usedEntradaIds.has(entrada.id)) continue;
      if (entrada.amountCents <= 0) continue;
      if (entrada.tipoAtual === 'poupanca' || entrada.tipoAtual === 'resgate_poupanca') continue;
      if (!pareceTransferencia(entrada.rawDescription)) continue;
      if (saida.responsavel !== entrada.responsavel) continue;
      if (saida.origemArquivo === entrada.origemArquivo) continue;
      if (
        saida.tipoAtual !== 'transferencia_interna' &&
        entrada.tipoAtual !== 'transferencia_interna'
      ) {
        continue;
      }

      // Comparação exata em centavos inteiros
      if (Math.abs(saida.amountCents) !== entrada.amountCents) continue;
      if (diffDaysISO(saida.date, entrada.date) <= CROSS_TRANSFER_MAX_DAYS) {
        usedEntradaIds.add(entrada.id);
        pairs.push({
          saidaId: saida.id,
          entradaId: entrada.id,
          motivo: 'Transferência entre bancos (mesma titularidade)',
        });
        break;
      }
    }
  }

  return pairs;
}

/**
 * Helper integrado para reconciliar pagamentos de fatura de um extrato inteiro antes
 * de classificar cada entrada com `detectInternalOrSavingsMovement`.
 */
export function reconcileStatementInvoiceMap(params: {
  entries: readonly RawEntry[];
  cartoes: readonly CreditCard[];
  transacoesExistentes: readonly Transaction[];
  faturasTotais?: readonly FaturaCartaoTotal[];
}): Map<number, InvoicePaymentReconciliation> {
  const recs = reconcileInvoicePayments(params);
  return new Map(recs.map((r) => [r.entryIndex, r]));
}
