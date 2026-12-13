import React, { useState } from 'react';
import { X, CreditCard as CreditCardIcon, Star, Trash2, Plus, Pencil } from 'lucide-react';
import {
  type CreditCard,
  type Transaction,
  calcularCicloCartao,
  formatarMoeda,
  formatarDataBR,
} from '../types';
import { ProgressBar, Pill } from './ui/Primitives';

interface ModalCartoesProps {
  aberto: boolean;
  onFechar: () => void;
  cartoes: CreditCard[];
  transacoes: Transaction[];
  pessoa1: string;
  pessoa2: string;
  onSalvarCartao: (c: CreditCard) => Promise<void>;
  onDefinirFavorito: (id: string) => Promise<void>;
  onExcluirCartao: (id: string) => Promise<void>;
}

export function ModalCartoes({
  aberto,
  onFechar,
  cartoes,
  transacoes,
  pessoa1,
  pessoa2,
  onSalvarCartao,
  onDefinirFavorito,
  onExcluirCartao,
}: ModalCartoesProps) {
  const [criando, setCriando] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [diaFechamento, setDiaFechamento] = useState('10');
  const [diaVencimento, setDiaVencimento] = useState('');
  const [limite, setLimite] = useState('');
  const [responsavel, setResponsavel] = useState(pessoa1);

  if (!aberto) return null;

  const limparForm = () => {
    setCriando(false);
    setEditandoId(null);
    setNome('');
    setDiaFechamento('10');
    setDiaVencimento('');
    setLimite('');
    setResponsavel(pessoa1);
  };

  const iniciarEdicao = (card: CreditCard) => {
    setEditandoId(card.id);
    setCriando(true);
    setNome(card.nome);
    setDiaFechamento(String(card.diaFechamento));
    setDiaVencimento(card.diaVencimento ? String(card.diaVencimento) : '');
    setLimite(card.limite > 0 ? card.limite.toFixed(2).replace('.', ',') : '');
    setResponsavel(card.responsavel || pessoa1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const dia = Math.min(28, Math.max(1, parseInt(diaFechamento, 10) || 10));
    const vencParsed = parseInt(diaVencimento, 10);
    const vencValido =
      !Number.isNaN(vencParsed) && vencParsed >= 1 && vencParsed <= 31 ? vencParsed : undefined;
    const limStr = limite.includes(',')
      ? limite.replace(/\./g, '').replace(',', '.')
      : limite;
    const limNum = parseFloat(limStr) || 0;
    if (!nome.trim()) return;

    const existente = editandoId ? cartoes.find((c) => c.id === editandoId) : undefined;
    await onSalvarCartao({
      id: existente?.id ?? `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nome: nome.trim(),
      diaFechamento: dia,
      ...(vencValido !== undefined ? { diaVencimento: vencValido } : {}),
      limite: limNum,
      favorito: existente?.favorito,
      responsavel,
    });
    limparForm();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onFechar}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-card border border-subtle w-full max-w-md rounded-t-[28px] sm:rounded-[24px] p-5 md:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-base text-ink">Meus Cartões de Crédito</h3>
            <p className="text-xs text-muted">
              Cadastre seus cartões para acompanhar fechamento e limite
            </p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            className="w-8 h-8 rounded-full bg-surface text-muted hover:text-ink flex items-center justify-center cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* LISTA DE CARTÕES */}
        <div className="space-y-2.5">
          {cartoes.length === 0 && !criando && (
            <p className="text-xs text-muted bg-surface rounded-2xl p-4 text-center">
              Nenhum cartão cadastrado ainda. Clique abaixo para adicionar o primeiro (ex: Itaú Click,
              Cartão Inter).
            </p>
          )}

          {cartoes.map((card) => {
            const ciclo = calcularCicloCartao(card, transacoes);
            const uso = card.limite > 0 ? ciclo.gastoCiclo / card.limite : 0;
            return (
              <div
                key={card.id}
                className="bg-surface rounded-[18px] p-3.5 space-y-2.5 border border-subtle"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-card flex items-center justify-center text-ink shrink-0">
                      <CreditCardIcon size={17} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink truncate">{card.nome}</p>
                      <p className="text-[11px] text-muted">
                        Fecha dia {card.diaFechamento}
                        {card.diaVencimento ? ` · Vence dia ${card.diaVencimento}` : ''}
                        {card.responsavel ? ` · ${card.responsavel}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => iniciarEdicao(card)}
                      className="p-1.5 rounded-lg text-faint hover:text-ink cursor-pointer transition"
                      title="Editar cartão"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDefinirFavorito(card.id)}
                      className={`p-1.5 rounded-lg cursor-pointer transition ${
                        card.favorito ? 'text-accent' : 'text-faint hover:text-ink'
                      }`}
                      title="Cartão favorito (aparece no Início)"
                    >
                      <Star size={17} fill={card.favorito ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onExcluirCartao(card.id)}
                      className="p-1.5 rounded-lg text-faint hover:text-accent cursor-pointer transition"
                      title="Excluir cartão"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted">
                      Ciclo: <strong className="text-ink">{formatarMoeda(ciclo.gastoCiclo)}</strong>
                    </span>
                    <Pill tone={ciclo.diasRestantes <= 3 ? 'accent' : 'neutral'}>
                      {ciclo.diasRestantes === 0
                        ? 'Fecha hoje'
                        : `Fecha em ${ciclo.diasRestantes}d`}
                    </Pill>
                  </div>
                  {card.limite > 0 && (
                    <>
                      <ProgressBar ratio={uso} tone={uso >= 0.8 ? 'accent' : 'ink'} />
                      <div className="flex justify-between text-[10.5px] text-muted">
                        <span>
                          {formatarDataBR(ciclo.inicioISO)} a {formatarDataBR(ciclo.fimISO)}
                        </span>
                        <span>Limite {formatarMoeda(card.limite)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* FORMULÁRIO DE NOVO / EDITAR CARTÃO */}
        {criando ? (
          <form onSubmit={handleSubmit} className="bg-surface rounded-[18px] p-4 space-y-3">
            <h4 className="text-xs font-bold text-ink">
              {editandoId ? 'Editar cartão' : 'Novo cartão'}
            </h4>
            <input
              type="text"
              required
              autoFocus
              placeholder="Nome do cartão (ex: Itaú Click, Inter)"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="field-input w-full px-3 py-2 text-sm font-semibold bg-card"
            />
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">
                  Fechamento
                </label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  required
                  value={diaFechamento}
                  onChange={(e) => setDiaFechamento(e.target.value)}
                  className="field-input w-full px-3 py-2 text-sm font-semibold bg-card"
                />
              </div>
              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">
                  Vencimento
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  placeholder="Opcional"
                  value={diaVencimento}
                  onChange={(e) => setDiaVencimento(e.target.value)}
                  className="field-input w-full px-3 py-2 text-sm font-semibold bg-card"
                />
              </div>
              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">
                  Limite (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="2500,00"
                  value={limite}
                  onChange={(e) => setLimite(e.target.value)}
                  className="field-input w-full px-3 py-2 text-sm font-semibold bg-card"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] text-muted font-semibold block mb-1">Titular</label>
              <div className="grid grid-cols-2 gap-2">
                {[pessoa1, pessoa2].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setResponsavel(p)}
                    className={`py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                      responsavel === p ? 'bg-ink' : 'bg-card text-muted'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={limparForm}
                className="flex-1 py-2.5 rounded-full bg-card text-xs font-semibold text-muted cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="flex-2 py-2.5 rounded-full bg-ink text-xs font-semibold cursor-pointer"
              >
                {editandoId ? 'Salvar alterações' : 'Salvar cartão'}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCriando(true)}
            className="pressable w-full py-3 rounded-full bg-ink text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus size={15} /> Adicionar novo cartão
          </button>
        )}
      </div>
    </div>
  );
}
