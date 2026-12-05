import React, { useState } from 'react';
import {
  PiggyBank,
  Plus,
  ArrowDownLeft,
  Check,
  Pencil,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  type Transaction,
  type CategoryBudget,
  type EnxovalItem,
  type SavingsGoal,
  type MetasSubTab,
  formatarMoeda,
} from '../types';
import {
  SoftCard,
  AmountDisplay,
  ProgressBar,
  Pill,
  SegmentedPill,
  EmptyState,
} from '../components/ui/Primitives';
import { CardTransacao } from '../components/CardTransacao';
import { AbaEnxoval } from './AbaEnxoval';

interface MetasViewProps {
  subTab: MetasSubTab;
  onChangeSubTab: (tab: MetasSubTab) => void;
  pessoa1: string;
  pessoa2: string;
  filtroPessoaGlobal: string;
  transacoesDoMes: Transaction[];
  dadosPoupancaGlobal: {
    saldoAtual: number;
    totalGuardado: number;
    totalRetirado: number;
    historicoMovimentacoes: Transaction[];
  };
  metaPoupanca: number;
  metas: SavingsGoal[];
  orcamentos: CategoryBudget[];
  itensEnxoval: EnxovalItem[];
  onAbrirModalPoupanca: (tipo: 'poupanca' | 'resgate_poupanca') => void;
  onSalvarMetaGlobal: (val: number) => Promise<void>;
  onSalvarMetaIndividual: (m: SavingsGoal) => Promise<void>;
  onAportarMeta: (id: string, valor: number, responsavel: string) => Promise<void>;
  onExcluirMetaIndividual: (id: string) => Promise<void>;
  onSalvarOrcamentos: (novos: CategoryBudget[]) => Promise<void>;
  onEditarTransacao: (t: Transaction) => void;
  onExcluirTransacao: (id: string) => void;
  onSalvarItemEnxoval: (item: EnxovalItem) => Promise<void>;
  onAlternarCompradoEnxoval: (item: EnxovalItem) => Promise<void>;
  onExcluirItemEnxoval: (id: string) => Promise<void>;
}

export function MetasView({
  subTab,
  onChangeSubTab,
  pessoa1,
  pessoa2,
  filtroPessoaGlobal,
  transacoesDoMes,
  dadosPoupancaGlobal,
  metaPoupanca,
  metas,
  orcamentos,
  itensEnxoval,
  onAbrirModalPoupanca,
  onSalvarMetaGlobal,
  onSalvarMetaIndividual,
  onAportarMeta,
  onExcluirMetaIndividual,
  onSalvarOrcamentos,
  onEditarTransacao,
  onExcluirTransacao,
  onSalvarItemEnxoval,
  onAlternarCompradoEnxoval,
  onExcluirItemEnxoval,
}: MetasViewProps) {
  // Edição meta global
  const [editandoMetaGlobal, setEditandoMetaGlobal] = useState(false);
  const [metaGlobalInput, setMetaGlobalInput] = useState(String(metaPoupanca));

  // Metas individuais (Em andamento / Concluídas)
  const [filtroMetas, setFiltroMetas] = useState<'ativas' | 'concluidas'>('ativas');
  const [modalMetaAberto, setModalMetaAberto] = useState(false);
  const [metaEditando, setMetaEditando] = useState<SavingsGoal | null>(null);
  const [metaNome, setMetaNome] = useState('');
  const [metaAlvo, setMetaAlvo] = useState('');
  const [metaGuardado, setMetaGuardado] = useState('');
  const [metaPrazo, setMetaPrazo] = useState('');

  // Orçamentos mensais
  const [editandoOrcamentos, setEditandoOrcamentos] = useState(false);
  const [orcamentosTemp, setOrcamentosTemp] = useState<Record<string, string>>({});

  const respAporte = filtroPessoaGlobal === pessoa2 ? pessoa2 : pessoa1;

  const abrirNovaMeta = () => {
    setMetaEditando(null);
    setMetaNome('');
    setMetaAlvo('');
    setMetaGuardado('0');
    setMetaPrazo('');
    setModalMetaAberto(true);
  };

  const abrirEditarMeta = (m: SavingsGoal) => {
    setMetaEditando(m);
    setMetaNome(m.nome);
    setMetaAlvo(String(m.meta).replace('.', ','));
    setMetaGuardado(String(m.guardado).replace('.', ','));
    setMetaPrazo(m.prazo);
    setModalMetaAberto(true);
  };

  const handleSubmitMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    const parseNum = (s: string) =>
      parseFloat(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s) || 0;
    const alvoNum = parseNum(metaAlvo);
    const guardNum = parseNum(metaGuardado);
    if (!metaNome.trim() || alvoNum <= 0) return;

    await onSalvarMetaIndividual({
      id: metaEditando ? metaEditando.id : `goal-${Date.now()}`,
      nome: metaNome.trim(),
      meta: alvoNum,
      guardado: Math.max(0, guardNum),
      prazo: metaPrazo.trim() || 'Sem prazo',
    });
    setModalMetaAberto(false);
  };

  const metasFiltradas = metas.filter((m) => {
    const concluida = m.guardado >= m.meta && m.meta > 0;
    return filtroMetas === 'concluidas' ? concluida : !concluida;
  });

  const abrirEdicaoOrcamentos = () => {
    const mapa: Record<string, string> = {};
    orcamentos.forEach((o) => {
      mapa[o.categoria] = String(o.limite);
    });
    setOrcamentosTemp(mapa);
    setEditandoOrcamentos(true);
  };

  const handleSalvarOrcamentos = async () => {
    const novos = orcamentos.map((o) => {
      const digitado = orcamentosTemp[o.categoria] ?? String(o.limite);
      const num = parseFloat(digitado.replace(',', '.'));
      return {
        categoria: o.categoria,
        limite: !Number.isNaN(num) && num >= 0 ? num : o.limite,
      };
    });
    await onSalvarOrcamentos(novos);
    setEditandoOrcamentos(false);
  };

  const progressoGlobal = metaPoupanca > 0 ? dadosPoupancaGlobal.saldoAtual / metaPoupanca : 0;

  return (
    <div className="space-y-5">
      {/* SUB-ABAS: POUPANÇA & METAS | ENXOVAL | TETO MENSAL */}
      <SegmentedPill
        className="max-w-md"
        options={[
          { value: 'poupanca' as MetasSubTab, label: 'Poupança & Metas' },
          { value: 'enxoval' as MetasSubTab, label: 'Enxoval' },
          { value: 'orcamentos' as MetasSubTab, label: 'Teto Mensal' },
        ]}
        value={subTab}
        onChange={onChangeSubTab}
      />

      {/* ==================== 1. POUPANÇA & METAS ==================== */}
      {subTab === 'poupanca' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* COLUNA ESQUERDA: SALDO GLOBAL NA POUPANÇA */}
          <div className="lg:col-span-5 space-y-4">
            <SoftCard className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-sky-accent inline-flex items-center gap-1.5">
                  <PiggyBank size={16} /> Poupança Total
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMetaGlobalInput(String(metaPoupanca));
                    setEditandoMetaGlobal((v) => !v);
                  }}
                  className="text-xs font-semibold text-muted hover:text-ink cursor-pointer"
                >
                  {editandoMetaGlobal ? 'Cancelar' : 'Editar meta'}
                </button>
              </div>

              <div>
                <AmountDisplay value={dadosPoupancaGlobal.saldoAtual} size="xl" />
                <p className="text-xs text-muted mt-1">
                  Meta geral: <strong className="text-ink">{formatarMoeda(metaPoupanca)}</strong> (
                  {Math.max(0, Math.min(100, Math.round(progressoGlobal * 100)))}%)
                </p>
              </div>

              {editandoMetaGlobal && (
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={metaGlobalInput}
                    onChange={(e) => setMetaGlobalInput(e.target.value)}
                    className="field-input flex-1 px-3 py-2 text-sm font-bold"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const val = Number(metaGlobalInput);
                      if (val > 0) await onSalvarMetaGlobal(val);
                      setEditandoMetaGlobal(false);
                    }}
                    className="pressable bg-ink px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check size={14} /> Salvar
                  </button>
                </div>
              )}

              <ProgressBar
                ratio={progressoGlobal}
                tone={progressoGlobal >= 1 ? 'positive' : 'sky'}
                height={7}
              />

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onAbrirModalPoupanca('poupanca')}
                  className="pressable bg-ink py-2.5 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} /> Guardar valor
                </button>
                <button
                  type="button"
                  onClick={() => onAbrirModalPoupanca('resgate_poupanca')}
                  className="pressable bg-surface text-ink py-2.5 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-85"
                >
                  <ArrowDownLeft size={14} /> Resgatar
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div className="bg-surface rounded-[14px] p-3">
                  <span className="text-[10.5px] text-muted block">Total guardado</span>
                  <strong className="text-xs md:text-sm text-sky-accent tabular-nums">
                    {formatarMoeda(dadosPoupancaGlobal.totalGuardado)}
                  </strong>
                </div>
                <div className="bg-surface rounded-[14px] p-3">
                  <span className="text-[10.5px] text-muted block">Total retirado</span>
                  <strong className="text-xs md:text-sm text-amber-accent tabular-nums">
                    − {formatarMoeda(dadosPoupancaGlobal.totalRetirado)}
                  </strong>
                </div>
              </div>
            </SoftCard>
          </div>

          {/* COLUNA DIREITA: METAS INDIVIDUAIS + HISTÓRICO */}
          <div className="lg:col-span-7 space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm md:text-base font-bold text-ink">Metas de economia</h3>
                  <p className="text-xs text-muted">
                    Acompanhe objetivos separados (casamento, viagem, reserva...)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={abrirNovaMeta}
                  className="pressable inline-flex items-center gap-1.5 bg-ink px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer"
                >
                  <Plus size={14} /> Nova meta
                </button>
              </div>

              {metas.length > 0 && (
                <SegmentedPill
                  compact
                  className="max-w-xs"
                  options={[
                    { value: 'ativas', label: 'Em andamento' },
                    { value: 'concluidas', label: 'Concluídas' },
                  ]}
                  value={filtroMetas}
                  onChange={(v) => setFiltroMetas(v as 'ativas' | 'concluidas')}
                />
              )}

              {metasFiltradas.length === 0 ? (
                <EmptyState
                  icon={<Target size={20} />}
                  title={
                    metas.length === 0
                      ? 'Nenhuma meta criada ainda'
                      : filtroMetas === 'ativas'
                      ? 'Todas as metas foram concluídas!'
                      : 'Nenhuma meta concluída ainda'
                  }
                  subtitle={
                    metas.length === 0
                      ? 'Crie metas como "Casamento", "Viagem" ou "Reserva" para aportar com 1 clique.'
                      : undefined
                  }
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {metasFiltradas.map((g) => {
                    const ratio = g.meta > 0 ? g.guardado / g.meta : 0;
                    const done = ratio >= 1;
                    const faltam = Math.max(0, g.meta - g.guardado);
                    return (
                      <SoftCard key={g.id} className="space-y-3 !p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-ink truncate">{g.nome}</p>
                            <p className="text-[11px] text-muted">{g.prazo}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Pill tone={done ? 'positive' : 'accent'}>
                              {done ? 'Concluída' : `${Math.round(ratio * 100)}%`}
                            </Pill>
                            <button
                              type="button"
                              onClick={() => abrirEditarMeta(g)}
                              className="p-1 text-faint hover:text-ink cursor-pointer"
                              title="Editar"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onExcluirMetaIndividual(g.id)}
                              className="p-1 text-faint hover:text-accent cursor-pointer"
                              title="Excluir"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <p className="text-xs tabular-nums">
                            <strong className="text-ink">{formatarMoeda(g.guardado)}</strong>{' '}
                            <span className="text-muted">de {formatarMoeda(g.meta)}</span>
                          </p>
                          <ProgressBar ratio={ratio} tone={done ? 'positive' : 'ink'} />
                        </div>

                        {!done && (
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[11px] text-muted tabular-nums">
                              Faltam {formatarMoeda(faltam)}
                            </span>
                            <button
                              type="button"
                              onClick={() => onAportarMeta(g.id, 100, respAporte)}
                              className="pressable bg-ink px-3 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer"
                            >
                              + R$ 100
                            </button>
                          </div>
                        )}
                      </SoftCard>
                    );
                  })}
                </div>
              )}
            </div>

            {/* HISTÓRICO DA POUPANÇA */}
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-ink">Histórico da poupança</h3>
              {dadosPoupancaGlobal.historicoMovimentacoes.length === 0 ? (
                <p className="text-xs text-muted bg-card border border-subtle rounded-[18px] p-4">
                  Nenhuma movimentação na poupança ainda.
                </p>
              ) : (
                <div className="space-y-2">
                  {dadosPoupancaGlobal.historicoMovimentacoes.slice(0, 10).map((t) => (
                    <CardTransacao
                      key={t.id}
                      transacao={t}
                      pessoa1={pessoa1}
                      onEditar={onEditarTransacao}
                      onExcluir={onExcluirTransacao}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 2. ENXOVAL ==================== */}
      {subTab === 'enxoval' && (
        <AbaEnxoval
          itens={itensEnxoval}
          onSalvarItem={onSalvarItemEnxoval}
          onAlternarComprado={onAlternarCompradoEnxoval}
          onExcluirItem={onExcluirItemEnxoval}
        />
      )}

      {/* ==================== 3. TETO MENSAL (ORÇAMENTOS) ==================== */}
      {subTab === 'orcamentos' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base md:text-lg font-bold text-ink">
                Teto de gastos por categoria
              </h2>
              <p className="text-xs text-muted">
                Defina o limite mensal por categoria — categorias acima de 80% acendem alerta
              </p>
            </div>

            {!editandoOrcamentos ? (
              <button
                type="button"
                onClick={abrirEdicaoOrcamentos}
                className="pressable inline-flex items-center gap-1.5 bg-ink px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
              >
                <Pencil size={13} /> Editar limites
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditandoOrcamentos(false)}
                  className="text-xs font-semibold text-muted hover:text-ink px-3 py-2 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSalvarOrcamentos}
                  className="pressable inline-flex items-center gap-1 bg-ink px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
                >
                  <Check size={14} /> Salvar
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {orcamentos.map((orc) => {
              const gasto = transacoesDoMes
                .filter((t) => t.tipo === 'despesa' && t.categoria === orc.categoria)
                .reduce((acc, t) => acc + t.valor, 0);
              const ratio = orc.limite > 0 ? gasto / orc.limite : 0;
              const pct = Math.round(ratio * 100);
              const alerta = orc.limite > 0 && ratio >= 0.8;

              return (
                <SoftCard key={orc.categoria} className="space-y-2.5 !p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">{orc.categoria}</span>
                    {!editandoOrcamentos ? (
                      <Pill tone={alerta ? 'accent' : 'neutral'}>{pct}%</Pill>
                    ) : (
                      <div className="flex items-center gap-1">
                        <span className="text-xs text-muted">R$</span>
                        <input
                          type="number"
                          value={orcamentosTemp[orc.categoria] ?? orc.limite}
                          onChange={(e) =>
                            setOrcamentosTemp((prev) => ({
                              ...prev,
                              [orc.categoria]: e.target.value,
                            }))
                          }
                          className="field-input w-24 px-2 py-1 text-xs font-bold text-right tabular-nums"
                        />
                      </div>
                    )}
                  </div>

                  <ProgressBar ratio={ratio} tone={alerta ? 'accent' : 'ink'} />

                  <div className="flex justify-between text-xs text-muted tabular-nums">
                    <span className={alerta ? 'text-accent font-semibold' : 'text-ink font-semibold'}>
                      {formatarMoeda(gasto)}
                    </span>
                    <span>de {formatarMoeda(orc.limite)}</span>
                  </div>
                </SoftCard>
              );
            })}
          </div>
        </div>
      )}

      {/* MODAL NOVA / EDITAR META INDIVIDUAL */}
      {modalMetaAberto && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setModalMetaAberto(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-subtle w-full max-w-sm rounded-t-[28px] sm:rounded-[24px] p-5 md:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-ink">
                {metaEditando ? 'Editar meta' : 'Nova meta de economia'}
              </h3>
              <button
                type="button"
                onClick={() => setModalMetaAberto(false)}
                className="w-8 h-8 rounded-full bg-surface text-muted hover:text-ink flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitMeta} className="space-y-3">
              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">
                  Nome da meta
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Casamento, Viagem, Reserva..."
                  value={metaNome}
                  onChange={(e) => setMetaNome(e.target.value)}
                  className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] text-muted font-semibold block mb-1">
                    Valor alvo (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="5000,00"
                    value={metaAlvo}
                    onChange={(e) => setMetaAlvo(e.target.value)}
                    className="field-input w-full px-3 py-2 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted font-semibold block mb-1">
                    Já guardado (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={metaGuardado}
                    onChange={(e) => setMetaGuardado(e.target.value)}
                    className="field-input w-full px-3 py-2 text-sm font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">
                  Prazo (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Dez/2027"
                  value={metaPrazo}
                  onChange={(e) => setMetaPrazo(e.target.value)}
                  className="field-input w-full px-3.5 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                className="pressable w-full bg-ink py-3 rounded-full text-sm font-semibold cursor-pointer"
              >
                {metaEditando ? 'Salvar alterações' : 'Criar meta'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
