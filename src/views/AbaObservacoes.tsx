import React, { useState, useEffect } from 'react';
import {
  FileText,
  Plus,
  CheckCircle2,
  Clock,
  Pencil,
  Trash2,
  User,
  Calendar,
  X,
  DollarSign,
} from 'lucide-react';
import {
  type ObservacaoMes,
  formatarMoeda,
  formatarDataBR,
  nomeMesAno,
  obterDataHojeLocal,
} from '../types';
import { SoftCard, Pill, EmptyState } from '../components/ui/Primitives';
import { sumReais } from '../lib/money';

interface AbaObservacoesProps {
  mesSelecionado: string;
  observacoes: ObservacaoMes[];
  pessoa1: string;
  pessoa2: string;
  onSalvarObservacao: (obs: ObservacaoMes) => Promise<void>;
  onAlternarResolvido: (obs: ObservacaoMes) => Promise<void>;
  onExcluirObservacao: (id: string) => Promise<void>;
}

export function AbaObservacoes({
  mesSelecionado,
  observacoes,
  pessoa1,
  pessoa2,
  onSalvarObservacao,
  onAlternarResolvido,
  onExcluirObservacao,
}: AbaObservacoesProps) {
  const [modalAberto, setModalAberto] = useState(false);
  const [obsEditando, setObsEditando] = useState<ObservacaoMes | null>(null);
  const [idConfirmandoExclusao, setIdConfirmandoExclusao] = useState<string | null>(null);

  const [autorForm, setAutorForm] = useState<string>(pessoa1);
  const [tituloForm, setTituloForm] = useState('');
  const [textoForm, setTextoForm] = useState('');
  const [valorForm, setValorForm] = useState('');
  const [resolvidoForm, setResolvidoForm] = useState(false);

  useEffect(() => {
    if (!idConfirmandoExclusao) return;
    const timer = setTimeout(() => setIdConfirmandoExclusao(null), 3000);
    return () => clearTimeout(timer);
  }, [idConfirmandoExclusao]);

  const obsDoMes = observacoes.filter((o) => o.mes === mesSelecionado);
  const pendentes = obsDoMes.filter((o) => !o.resolvido);
  const valorPendente = sumReais(pendentes.map((o) => o.valor || 0));

  const abrirModalNova = () => {
    setObsEditando(null);
    setAutorForm(pessoa1);
    setTituloForm('');
    setTextoForm('');
    setValorForm('');
    setResolvidoForm(false);
    setModalAberto(true);
  };

  const abrirModalEditar = (obs: ObservacaoMes) => {
    setObsEditando(obs);
    setAutorForm(obs.autor === pessoa2 ? pessoa2 : pessoa1);
    setTituloForm(obs.titulo);
    setTextoForm(obs.texto);
    setValorForm(obs.valor ? String(obs.valor).replace('.', ',') : '');
    setResolvidoForm(obs.resolvido);
    setModalAberto(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tituloForm.trim() || !textoForm.trim()) return;

    const valorLimpo = valorForm.includes(',')
      ? valorForm.replace(/\./g, '').replace(',', '.')
      : valorForm;
    const valorNum = parseFloat(valorLimpo) || 0;

    const novaObs: ObservacaoMes = {
      id: obsEditando ? obsEditando.id : `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mes: mesSelecionado,
      autor: autorForm,
      titulo: tituloForm.trim(),
      texto: textoForm.trim(),
      valor: valorNum > 0 ? valorNum : undefined,
      resolvido: resolvidoForm,
      dataCriacao: obsEditando ? obsEditando.dataCriacao : obterDataHojeLocal(),
    };

    await onSalvarObservacao(novaObs);
    setModalAberto(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base md:text-lg font-bold text-ink">
            Notas de {nomeMesAno(mesSelecionado)}
          </h2>
          <p className="text-xs text-muted">
            Registre lembretes, cartão emprestado, reembolsos a cobrar ou acordos do mês
          </p>
        </div>

        <button
          type="button"
          onClick={abrirModalNova}
          className="pressable inline-flex items-center justify-center gap-1.5 bg-ink px-4 py-2.5 rounded-full text-xs font-semibold cursor-pointer shrink-0"
        >
          <Plus size={15} /> Nova nota
        </button>
      </div>

      {obsDoMes.length > 0 && (
        <div className="grid grid-cols-3 gap-2.5">
          <SoftCard className="!p-3.5">
            <span className="text-[11px] text-muted block">No mês</span>
            <strong className="text-sm md:text-base text-ink">{obsDoMes.length} nota(s)</strong>
          </SoftCard>
          <SoftCard className="!p-3.5">
            <span className="text-[11px] text-amber-accent block">Pendentes</span>
            <strong className="text-sm md:text-base text-ink">{pendentes.length}</strong>
          </SoftCard>
          <SoftCard className="!p-3.5">
            <span className="text-[11px] text-positive block">Valor pendente</span>
            <strong className="text-sm md:text-base text-ink tabular-nums">
              {formatarMoeda(valorPendente)}
            </strong>
          </SoftCard>
        </div>
      )}

      {obsDoMes.length === 0 ? (
        <EmptyState
          icon={<FileText size={20} />}
          title={`Nenhuma nota em ${nomeMesAno(mesSelecionado)}`}
          subtitle="Emprestou o cartão ou precisa lembrar de algum reembolso? Crie uma nota rápida acima."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {obsDoMes.map((obs) => (
            <SoftCard
              key={obs.id}
              className={`flex flex-col justify-between gap-3 ${
                obs.resolvido ? 'opacity-70' : ''
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Pill tone={obs.autor === pessoa1 ? 'sky' : 'accent'}>{obs.autor}</Pill>
                    <span className="text-[11px] text-muted inline-flex items-center gap-1">
                      <Calendar size={11} /> {formatarDataBR(obs.dataCriacao)}
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => abrirModalEditar(obs)}
                      className="p-1.5 text-faint hover:text-ink rounded-lg hover:bg-surface cursor-pointer"
                    >
                      <Pencil size={14} />
                    </button>
                    {idConfirmandoExclusao === obs.id ? (
                      <button
                        type="button"
                        onClick={() => onExcluirObservacao(obs.id)}
                        className="text-[10px] font-bold bg-accent-soft px-2 py-1 rounded-lg cursor-pointer"
                      >
                        Apagar?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIdConfirmandoExclusao(obs.id)}
                        className="p-1.5 text-faint hover:text-accent rounded-lg hover:bg-surface cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                <h3
                  className={`font-bold text-sm md:text-base ${
                    obs.resolvido ? 'line-through text-muted' : 'text-ink'
                  }`}
                >
                  {obs.titulo}
                </h3>

                <p className="text-xs text-muted whitespace-pre-line leading-relaxed bg-surface rounded-xl p-3">
                  {obs.texto}
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-subtle">
                {obs.valor && obs.valor > 0 ? (
                  <span className="text-xs font-bold text-positive inline-flex items-center gap-1 tabular-nums">
                    <DollarSign size={13} /> {formatarMoeda(obs.valor)}
                  </span>
                ) : (
                  <span className="text-[11px] text-faint">Anotação</span>
                )}

                <button
                  type="button"
                  onClick={() => onAlternarResolvido(obs)}
                  className={`pressable inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                    obs.resolvido ? 'bg-positive-soft' : 'bg-amber-soft'
                  }`}
                >
                  {obs.resolvido ? (
                    <>
                      <CheckCircle2 size={13} /> Resolvido
                    </>
                  ) : (
                    <>
                      <Clock size={13} /> Marcar resolvido
                    </>
                  )}
                </button>
              </div>
            </SoftCard>
          ))}
        </div>
      )}

      {modalAberto && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setModalAberto(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-subtle w-full max-w-md rounded-t-[28px] sm:rounded-[24px] p-5 md:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-ink">
                {obsEditando ? 'Editar nota' : `Nova nota · ${nomeMesAno(mesSelecionado)}`}
              </h3>
              <button
                type="button"
                onClick={() => setModalAberto(false)}
                className="w-8 h-8 rounded-full bg-surface text-muted hover:text-ink flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1.5">Autor</label>
                <div className="grid grid-cols-2 gap-2">
                  {[pessoa1, pessoa2].map((resp) => (
                    <button
                      key={resp}
                      type="button"
                      onClick={() => setAutorForm(resp)}
                      className={`pressable py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        autorForm === resp ? 'bg-ink' : 'bg-surface text-muted'
                      }`}
                    >
                      <User size={13} />
                      <span className="truncate">{resp}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">Título</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Cartão emprestado, Pix a receber..."
                  value={tituloForm}
                  onChange={(e) => setTituloForm(e.target.value)}
                  className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
                />
              </div>

              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">Detalhes</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Escreva os detalhes aqui..."
                  value={textoForm}
                  onChange={(e) => setTextoForm(e.target.value)}
                  className="field-input w-full px-3.5 py-2.5 text-sm resize-none"
                />
              </div>

              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">
                  Valor envolvido (opcional)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={valorForm}
                  onChange={(e) => setValorForm(e.target.value)}
                  className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
                />
              </div>

              <label className="flex items-center gap-2.5 bg-surface rounded-xl p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={resolvidoForm}
                  onChange={(e) => setResolvidoForm(e.target.checked)}
                  className="w-4 h-4 accent-[var(--ink)]"
                />
                <span className="text-xs font-semibold text-ink">Já está resolvido / pago</span>
              </label>

              <button
                type="submit"
                className="pressable w-full bg-ink py-3 rounded-full text-sm font-semibold cursor-pointer"
              >
                {obsEditando ? 'Salvar alterações' : 'Salvar nota'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
