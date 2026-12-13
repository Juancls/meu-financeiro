import { useState, useEffect } from 'react';
import {
  CreditCard,
  Landmark,
  Banknote,
  Trash2,
  Pencil,
  CheckSquare,
  Square,
  Tag,
} from 'lucide-react';
import {
  type Transaction,
  formatarMoeda,
  formatarDataCurta,
  extrairCartaoDaTransacao,
  extrairGrupoCompraDaTransacao,
  obterTagsVisiveis,
} from '../types';
import type { EscopoParcela } from '../lib/creditPurchases';
import { CategoryIcon, Pill } from './ui/Primitives';

interface CardTransacaoProps {
  transacao: Transaction;
  pessoa1: string;
  onEditar: (transacao: Transaction) => void;
  onExcluir: (id: string) => void;
  onExcluirPorEscopo?: (transacao: Transaction, escopo: EscopoParcela) => void;
  modoSelecao?: boolean;
  selecionado?: boolean;
  onAlternarSelecao?: (id: string) => void;
}

export function CardTransacao({
  transacao,
  pessoa1,
  onEditar,
  onExcluir,
  onExcluirPorEscopo,
  modoSelecao = false,
  selecionado = false,
  onAlternarSelecao,
}: CardTransacaoProps) {
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);

  useEffect(() => {
    if (!confirmandoExclusao) return;
    const timer = setTimeout(() => setConfirmandoExclusao(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmandoExclusao]);

  const isReceita = transacao.tipo === 'receita';
  const isPoupanca = transacao.tipo === 'poupanca';
  const isResgate = transacao.tipo === 'resgate_poupanca';
  const isTransferencia = transacao.tipo === 'transferencia_interna';

  const cartaoNome = extrairCartaoDaTransacao(transacao.tags);
  const temGrupoCompra = Boolean(extrairGrupoCompraDaTransacao(transacao.tags) && onExcluirPorEscopo);
  const tagsVisiveis = obterTagsVisiveis(transacao.tags);
  const ehPessoa1 = transacao.responsavel === pessoa1;

  const valorColorClass = isReceita
    ? 'text-positive'
    : isPoupanca
    ? 'text-sky-accent'
    : isResgate
    ? 'text-amber-accent'
    : isTransferencia
    ? 'text-muted'
    : 'text-ink';

  const valorPrefix = isTransferencia ? '⇄ ' : isReceita || isPoupanca ? '+ ' : '− ';

  return (
    <div
      onClick={() => {
        if (modoSelecao && onAlternarSelecao) {
          onAlternarSelecao(transacao.id);
        }
      }}
      className={`bg-card border rounded-[18px] p-3.5 flex items-center justify-between gap-3 transition ${
        modoSelecao ? 'cursor-pointer pressable' : ''
      } ${
        selecionado
          ? 'border-strong ring-2 ring-[var(--ink)]/20'
          : isTransferencia
          ? 'border-subtle opacity-75'
          : 'border-subtle hover:border-strong'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {modoSelecao && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAlternarSelecao?.(transacao.id);
            }}
            className="shrink-0 text-ink cursor-pointer"
          >
            {selecionado ? <CheckSquare size={18} /> : <Square size={18} className="text-faint" />}
          </button>
        )}

        <div
          className={`w-10 h-10 rounded-[12px] shrink-0 flex items-center justify-center ${
            isReceita
              ? 'bg-positive-soft'
              : isPoupanca
              ? 'bg-sky-soft'
              : isResgate
              ? 'bg-amber-soft'
              : isTransferencia
              ? 'bg-surface text-muted'
              : 'bg-surface text-ink'
          }`}
        >
          <CategoryIcon categoria={transacao.categoria} size={18} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p className="font-semibold text-[13.5px] text-ink truncate max-w-full">
              {transacao.local}
            </p>
            {transacao.parcelaInfo && <Pill tone="neutral">{transacao.parcelaInfo}</Pill>}
            {isTransferencia && <Pill tone="neutral">Neutro</Pill>}
            {isResgate && <Pill tone="amber">Resgate</Pill>}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted mt-0.5">
            <span>{transacao.categoria}</span>
            <span className="text-faint">·</span>
            <span>{formatarDataCurta(transacao.data)}</span>
            <span className="text-faint">·</span>
            <span
              className={`font-semibold ${
                ehPessoa1 ? 'text-sky-accent' : 'text-accent'
              }`}
            >
              {transacao.responsavel}
            </span>
          </div>

          {tagsVisiveis.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {tagsVisiveis.slice(0, 3).map((tag, i) => (
                <span
                  key={i}
                  className="text-[10px] bg-surface text-muted px-1.5 py-0.5 rounded-md inline-flex items-center gap-0.5"
                >
                  <Tag size={9} /> {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div
        className="flex flex-col items-end shrink-0 gap-1"
        onClick={(e) => e.stopPropagation()}
      >
        <span className={`font-bold text-[13.5px] tabular-nums ${valorColorClass}`}>
          {valorPrefix}
          {formatarMoeda(transacao.valor)}
        </span>

        <div className="flex items-center gap-1.5">
          <span className="text-[10.5px] text-faint inline-flex items-center gap-1">
            {transacao.metodoPagamento === 'Cartão de Crédito' ? (
              <CreditCard size={10} />
            ) : transacao.metodoPagamento === 'Dinheiro' ? (
              <Banknote size={10} />
            ) : (
              <Landmark size={10} />
            )}
            <span className="truncate max-w-[90px]">
              {cartaoNome ||
                (transacao.metodoPagamento === 'Cartão de Crédito'
                  ? 'Cartão'
                  : transacao.metodoPagamento === 'Pix/Débito'
                  ? 'Conta'
                  : 'Dinheiro')}
            </span>
          </span>

          {!modoSelecao && (
            <div className="flex items-center gap-0.5 ml-1">
              <button
                type="button"
                onClick={() => onEditar(transacao)}
                className="text-faint hover:text-ink p-1 rounded-lg hover:bg-surface transition cursor-pointer"
                title="Editar"
              >
                <Pencil size={13} />
              </button>
              {confirmandoExclusao ? (
                temGrupoCompra ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmandoExclusao(false);
                        onExcluirPorEscopo?.(transacao, 'unica');
                      }}
                      className="text-[10px] font-bold bg-surface text-ink px-1.5 py-0.5 rounded-md cursor-pointer"
                      title="Excluir apenas esta parcela"
                    >
                      Só esta
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmandoExclusao(false);
                        onExcluirPorEscopo?.(transacao, 'seguintes');
                      }}
                      className="text-[10px] font-bold bg-amber-soft px-1.5 py-0.5 rounded-md cursor-pointer"
                      title="Excluir esta e as seguintes"
                    >
                      +Seguintes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmandoExclusao(false);
                        onExcluirPorEscopo?.(transacao, 'todas');
                      }}
                      className="text-[10px] font-bold bg-accent-soft px-1.5 py-0.5 rounded-md cursor-pointer"
                      title="Excluir todas as parcelas da compra"
                    >
                      Todas
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onExcluir(transacao.id)}
                    className="text-[10px] font-bold bg-accent-soft px-2 py-0.5 rounded-lg cursor-pointer"
                  >
                    Apagar?
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmandoExclusao(true)}
                  className="text-faint hover:text-accent p-1 rounded-lg hover:bg-surface transition cursor-pointer"
                  title="Excluir"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
