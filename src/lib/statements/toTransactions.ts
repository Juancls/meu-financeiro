/**
 * Adaptador de borda: converte `ParsedStatement` (centavos inteiros, dados crus)
 * para `Transaction[]` (reais em `number`, formato consumido pelo restante do app).
 */
import {
  type PaymentMethod,
  type Transaction,
  type TransactionType,
  aplicarCartaoNasTags,
} from '../../types';
import { toReais } from '../money';
import { computeImportHashesForEntries } from './importHash';
import type { ParsedStatement, RawEntry } from './types';

export interface EntryClassification {
  tipo: TransactionType;
  categoria: string;
  metodoPagamento?: PaymentMethod;
  local?: string;
  tags?: string[];
  responsavel?: string;
}

export interface ToTransactionsOptions {
  responsavel: string;
  metodoPagamento?: PaymentMethod;
  cartaoNome?: string | null;
  defaultTags?: string[];
  /** Hook opcional para categorização/reconciliação na borda (Fases 6 e 7). */
  classify?: (entry: RawEntry, parsed: ParsedStatement) => EntryClassification;
  /** Gerador de ID opcional (útil para testes determinísticos). */
  createId?: (entry: RawEntry, index: number) => string;
}

/** Converte centavos inteiros para reais com precisão de 2 casas. */
export function centsToReais(cents: number): number {
  return toReais(cents);
}

function defaultId(entry: RawEntry, index: number): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `stmt-${entry.date}-${index}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Converte a saída pura do parser (`ParsedStatement`) em `Transaction[]`.
 * A conversão centavos → reais acontece exclusivamente aqui, na borda.
 */
export function toTransactions(
  parsed: ParsedStatement,
  opts: ToTransactionsOptions
): Transaction[] {
  const metodoFallback: PaymentMethod =
    opts.metodoPagamento ??
    (parsed.kind === 'card_statement' ? 'Cartão de Crédito' : 'Pix/Débito');
  const hashes = computeImportHashesForEntries(parsed.entries);
  const origem =
    parsed.kind === 'card_statement' ? 'importacao_fatura' : 'importacao_extrato';

  return parsed.entries.map((entry, index) => {
    const classif = opts.classify?.(entry, parsed);
    const tipo: TransactionType =
      classif?.tipo ?? (entry.amountCents >= 0 ? 'receita' : 'despesa');
    const categoria = classif?.categoria ?? 'Outros';
    const metodoPagamento = classif?.metodoPagamento ?? metodoFallback;
    const local = (classif?.local ?? entry.rawDescription).trim() || 'Lançamento Bancário';
    const responsavel = classif?.responsavel ?? opts.responsavel;

    const baseTags = classif?.tags ?? opts.defaultTags ?? [];
    const tags =
      metodoPagamento === 'Cartão de Crédito' && opts.cartaoNome
        ? aplicarCartaoNasTags(baseTags, opts.cartaoNome)
        : [...baseTags];

    const inst = entry.card?.installment;
    const parcelaInfo =
      inst && inst.total > 1 ? `${inst.current}/${inst.total}` : undefined;

    return {
      id: opts.createId ? opts.createId(entry, index) : defaultId(entry, index),
      tipo,
      valor: toReais(Math.abs(entry.amountCents)),
      data: entry.date,
      local,
      categoria,
      tags,
      metodoPagamento,
      ...(parcelaInfo && inst
        ? { parcelaInfo, parcelaNumero: inst.current, parcelaTotal: inst.total }
        : {}),
      descricaoOriginal: entry.rawDescription,
      origem,
      importHash: hashes[index],
      responsavel,
      pendenteSync: false,
    };
  });
}
