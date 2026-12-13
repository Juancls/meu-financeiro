/**
 * Contrato de saída dos leitores de extratos e faturas (Fase 2).
 *
 * Regras do contrato:
 * - Valores monetários sempre em centavos inteiros (`amountCents`, `balanceCents`, etc.).
 * - Datas sempre em ISO (`AAAA-MM-DD`).
 * - Descrições sempre cruas (`rawDescription`), sem limpeza nem categorização.
 * - O parser nunca classifica, categoriza nem decide transferência interna.
 * - Qualquer ambiguidade ou linha suspeita vira `ParseIssue` (nunca é engolida em silêncio).
 */

export type BankId = 'itau' | 'inter' | 'nubank' | 'generic';
export type SourceFormat = 'pdf' | 'ofx' | 'csv' | 'xlsx' | 'text';
export type DocumentKind = 'bank_statement' | 'card_statement'; // card_statement só é usado se a Fase 4 existir

export interface PdfToken {
  text: string;
  x: number;
  width: number;
  y?: number;
}

export interface PdfRow {
  page: number;
  y: number;
  text: string;
  tokens: PdfToken[];
}

export interface ParseContext {
  fileName?: string;
  referenceYear?: number;
  sourceFormat?: SourceFormat;
}

export interface RawEntry {
  /** AAAA-MM-DD. Em fatura de cartão: data da COMPRA, não do vencimento. */
  date: string;
  /** Texto exatamente como veio do arquivo (junte continuações, mas NÃO limpe). */
  rawDescription: string;
  /** Centavos com sinal. Extrato: saída negativa, entrada positiva. */
  amountCents: number;
  /** Saldo após o lançamento, se o extrato informar. */
  balanceCents?: number;
  /** Só fatura de cartão. */
  card?: {
    installment?: { current: number; total: number }; // "03/10"
    holderName?: string; // titular do cartão (adicional)
    last4?: string;
    kind: 'purchase' | 'payment' | 'credit' | 'fee' | 'interest' | 'iof' | 'other';
    foreign?: { currency: string; amount: number }; // compra internacional
  };
  source: { page?: number; line?: number };
}

export interface ParseIssue {
  severity: 'error' | 'warning';
  code:
    | 'BALANCE_MISMATCH'
    | 'UNPARSED_LINE'
    | 'DATE_OUT_OF_PERIOD'
    | 'DUPLICATE_SUSPECT'
    | 'TOTALS_MISMATCH'
    | 'UNKNOWN_FORMAT'
    | 'INSTALLMENT_INCONSISTENT';
  message: string;
  entryIndex?: number;
  rawLine?: string;
}

export interface ParsedStatement {
  kind: DocumentKind;
  bank: BankId;
  format: SourceFormat;
  period?: { start: string; end: string };
  holderName?: string;
  openingBalanceCents?: number; // extrato
  closingBalanceCents?: number; // extrato
  entries: RawEntry[];
  issues: ParseIssue[];
  /** Só fatura de cartão. */
  cardInvoice?: {
    closingDate?: string; // fechamento
    dueDate?: string; // vencimento
    totalCents: number; // total da fatura declarado
    minimumPaymentCents?: number;
    previousBalanceCents?: number;
    cardLast4?: string;
  };
}

export interface StatementParser {
  id: string;
  kind: DocumentKind;
  /** 0..1. Não pode lançar exceção. */
  detect(rows: PdfRow[]): number;
  parse(rows: PdfRow[], ctx: ParseContext): ParsedStatement;
}
