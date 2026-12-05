import React, { useState, useMemo, useEffect } from 'react';
import {
  Package,
  Plus,
  Search,
  CheckCircle2,
  Circle,
  Pencil,
  Trash2,
  Home as HomeIcon,
  AlertCircle,
  X,
} from 'lucide-react';
import {
  type EnxovalItem,
  type PrioridadeItem,
  COMODOS_PADRAO,
  formatarMoeda,
} from '../types';
import { SoftCard, ProgressBar, Pill, SegmentedPill, EmptyState } from '../components/ui/Primitives';

interface AbaEnxovalProps {
  itens: EnxovalItem[];
  onSalvarItem: (item: EnxovalItem) => Promise<void>;
  onAlternarComprado: (item: EnxovalItem) => Promise<void>;
  onExcluirItem: (id: string) => Promise<void>;
}

export function AbaEnxoval({
  itens,
  onSalvarItem,
  onAlternarComprado,
  onExcluirItem,
}: AbaEnxovalProps) {
  const [comodoFiltro, setComodoFiltro] = useState<string>('Todos');
  const [statusFiltro, setStatusFiltro] = useState<'todos' | 'pendentes' | 'comprados'>('todos');
  const [busca, setBusca] = useState('');
  const [idConfirmandoExclusao, setIdConfirmandoExclusao] = useState<string | null>(null);

  // Adição rápida inline
  const [rapidoNome, setRapidoNome] = useState('');
  const [rapidoValor, setRapidoValor] = useState('');

  // Modal completo de criar/editar
  const [modalItemAberto, setModalItemAberto] = useState(false);
  const [itemEditando, setItemEditando] = useState<EnxovalItem | null>(null);
  const [comodoForm, setComodoForm] = useState('Cozinha');
  const [nomeItemForm, setNomeItemForm] = useState('');
  const [qtdForm, setQtdForm] = useState('1');
  const [valorForm, setValorForm] = useState('');
  const [prioridadeForm, setPrioridadeForm] = useState<PrioridadeItem>('Média');
  const [obsForm, setObsForm] = useState('');
  const [compradoForm, setCompradoForm] = useState(false);

  useEffect(() => {
    if (!idConfirmandoExclusao) return;
    const timer = setTimeout(() => setIdConfirmandoExclusao(null), 3000);
    return () => clearTimeout(timer);
  }, [idConfirmandoExclusao]);

  const listaComodos = useMemo(() => {
    const conjunto = new Set<string>(COMODOS_PADRAO);
    itens.forEach((i) => {
      if (i.comodo) conjunto.add(i.comodo);
    });
    return Array.from(conjunto);
  }, [itens]);

  const contagemPorComodo = useMemo(() => {
    const mapa: Record<string, { total: number; comprados: number }> = {};
    itens.forEach((i) => {
      if (!mapa[i.comodo]) mapa[i.comodo] = { total: 0, comprados: 0 };
      mapa[i.comodo].total++;
      if (i.comprado) mapa[i.comodo].comprados++;
    });
    return mapa;
  }, [itens]);

  const stats = useMemo(() => {
    const totalItens = itens.length;
    const comprados = itens.filter((i) => i.comprado).length;
    const pendentes = totalItens - comprados;
    const progresso = totalItens > 0 ? comprados / totalItens : 0;

    const valorJaComprado = itens
      .filter((i) => i.comprado)
      .reduce((acc, i) => acc + i.valor * (i.quantidade || 1), 0);
    const valorFaltaComprar = itens
      .filter((i) => !i.comprado)
      .reduce((acc, i) => acc + i.valor * (i.quantidade || 1), 0);

    return { totalItens, comprados, pendentes, progresso, valorJaComprado, valorFaltaComprar };
  }, [itens]);

  const handleAdicaoRapida = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rapidoNome.trim()) return;
    const valStr = rapidoValor.includes(',')
      ? rapidoValor.replace(/\./g, '').replace(',', '.')
      : rapidoValor;
    const valNum = parseFloat(valStr) || 0;

    await onSalvarItem({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      comodo: comodoFiltro !== 'Todos' ? comodoFiltro : 'Cozinha',
      item: rapidoNome.trim(),
      quantidade: 1,
      valor: valNum,
      prioridade: 'Média',
      observacao: '',
      comprado: false,
    });

    setRapidoNome('');
    setRapidoValor('');
  };

  const abrirModalNovo = () => {
    setItemEditando(null);
    setComodoForm(comodoFiltro !== 'Todos' ? comodoFiltro : 'Cozinha');
    setNomeItemForm('');
    setQtdForm('1');
    setValorForm('');
    setPrioridadeForm('Média');
    setObsForm('');
    setCompradoForm(false);
    setModalItemAberto(true);
  };

  const abrirModalEditar = (item: EnxovalItem) => {
    setItemEditando(item);
    setComodoForm(item.comodo);
    setNomeItemForm(item.item);
    setQtdForm(String(item.quantidade));
    setValorForm(item.valor ? String(item.valor).replace('.', ',') : '');
    setPrioridadeForm(item.prioridade);
    setObsForm(item.observacao || '');
    setCompradoForm(item.comprado);
    setModalItemAberto(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nomeItemForm.trim()) return;

    const valorLimpo = valorForm.includes(',')
      ? valorForm.replace(/\./g, '').replace(',', '.')
      : valorForm;
    const valorNum = parseFloat(valorLimpo) || 0;
    const qtdNum = Math.max(1, parseInt(qtdForm, 10) || 1);

    await onSalvarItem({
      id: itemEditando
        ? itemEditando.id
        : `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      comodo: comodoForm.trim() || 'Outros',
      item: nomeItemForm.trim(),
      quantidade: qtdNum,
      valor: valorNum,
      prioridade: prioridadeForm,
      observacao: obsForm.trim(),
      comprado: compradoForm,
    });
    setModalItemAberto(false);
  };

  const itensFiltrados = useMemo(() => {
    const termo = busca.toLowerCase().trim();
    return itens
      .filter((i) => {
        if (comodoFiltro !== 'Todos' && i.comodo.toLowerCase() !== comodoFiltro.toLowerCase()) {
          return false;
        }
        if (statusFiltro === 'comprados' && !i.comprado) return false;
        if (statusFiltro === 'pendentes' && i.comprado) return false;
        if (termo) {
          const hay = `${i.item} ${i.comodo} ${i.observacao}`.toLowerCase();
          if (!hay.includes(termo)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Pendentes primeiro, depois prioridade Alta -> Média -> Baixa
        if (a.comprado !== b.comprado) return a.comprado ? 1 : -1;
        const peso = { Alta: 0, Média: 1, Baixa: 2 };
        return peso[a.prioridade] - peso[b.prioridade];
      });
  }, [itens, comodoFiltro, statusFiltro, busca]);

  return (
    <div className="space-y-4">
      {/* CABEÇALHO + PROGRESSO */}
      <SoftCard className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-semibold text-muted">Enxoval da Casa Nova</span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <h2 className="text-2xl md:text-3xl font-bold text-ink tabular-nums">
                {Math.round(stats.progresso * 100)}% concluído
              </h2>
              <span className="text-xs text-positive font-semibold">
                {stats.comprados} de {stats.totalItens} itens
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={abrirModalNovo}
            className="pressable inline-flex items-center gap-1.5 bg-ink px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer shrink-0"
          >
            <Plus size={14} /> Detalhado
          </button>
        </div>

        <ProgressBar ratio={stats.progresso} tone={stats.progresso >= 1 ? 'positive' : 'ink'} height={7} />

        <div className="grid grid-cols-3 gap-2.5">
          <div className="bg-surface rounded-[14px] p-3">
            <span className="text-[10.5px] text-positive font-semibold block">Já temos</span>
            <strong className="text-xs md:text-sm text-ink tabular-nums">
              {formatarMoeda(stats.valorJaComprado)}
            </strong>
          </div>
          <div className="bg-surface rounded-[14px] p-3">
            <span className="text-[10.5px] text-accent font-semibold block">Falta comprar</span>
            <strong className="text-xs md:text-sm text-ink tabular-nums">
              {formatarMoeda(stats.valorFaltaComprar)}
            </strong>
          </div>
          <div className="bg-surface rounded-[14px] p-3">
            <span className="text-[10.5px] text-muted font-semibold block">Pendentes</span>
            <strong className="text-xs md:text-sm text-ink tabular-nums">
              {stats.pendentes} item(ns)
            </strong>
          </div>
        </div>
      </SoftCard>

      {/* ADIÇÃO RÁPIDA EM 1 LINHA */}
      <form
        onSubmit={handleAdicaoRapida}
        className="bg-card border border-subtle rounded-[18px] p-2.5 flex flex-col sm:flex-row gap-2"
      >
        <input
          type="text"
          placeholder={`Adicionar rápido em ${
            comodoFiltro !== 'Todos' ? comodoFiltro : 'Cozinha'
          }... (ex: Jogo de toalhas)`}
          value={rapidoNome}
          onChange={(e) => setRapidoNome(e.target.value)}
          className="field-input flex-1 px-3.5 py-2 text-xs md:text-sm font-medium"
        />
        <div className="flex gap-2">
          <input
            type="text"
            inputMode="decimal"
            placeholder="R$ (opcional)"
            value={rapidoValor}
            onChange={(e) => setRapidoValor(e.target.value)}
            className="field-input w-28 px-3 py-2 text-xs font-semibold tabular-nums"
          />
          <button
            type="submit"
            disabled={!rapidoNome.trim()}
            className="pressable bg-ink disabled:opacity-40 px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Plus size={14} /> Adicionar
          </button>
        </div>
      </form>

      {/* FILTRO DE CÔMODOS + BUSCA + STATUS */}
      <div className="space-y-2.5">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {['Todos', ...listaComodos].map((comodo) => {
            const info = contagemPorComodo[comodo];
            const ativo = comodoFiltro === comodo;
            return (
              <button
                key={comodo}
                type="button"
                onClick={() => setComodoFiltro(comodo)}
                className={`pressable px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition ${
                  ativo
                    ? 'bg-ink'
                    : 'bg-card border border-subtle text-muted hover:text-ink'
                }`}
              >
                {comodo}
                {comodo !== 'Todos' && info ? (
                  <span className="ml-1 opacity-70 text-[10.5px]">
                    ({info.comprados}/{info.total})
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3.5 top-2.5 text-faint" />
            <input
              type="text"
              placeholder="Buscar item ou observação..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className="field-input bg-card w-full pl-9 pr-4 py-2 text-xs md:text-sm"
            />
          </div>

          <SegmentedPill
            compact
            className="sm:w-64"
            options={[
              { value: 'todos', label: 'Todos' },
              { value: 'pendentes', label: 'Falta' },
              { value: 'comprados', label: 'Já temos' },
            ]}
            value={statusFiltro}
            onChange={(v) => setStatusFiltro(v as 'todos' | 'pendentes' | 'comprados')}
          />
        </div>
      </div>

      {/* LISTA DE ITENS */}
      {itensFiltrados.length === 0 ? (
        <EmptyState
          icon={<Package size={20} />}
          title="Nenhum item neste filtro"
          subtitle="Use a barra acima para adicionar um item rapidamente ao enxoval."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          {itensFiltrados.map((item) => (
            <div
              key={item.id}
              onClick={() => onAlternarComprado(item)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onAlternarComprado(item);
                }
              }}
              className={`bg-card border rounded-[18px] p-3.5 flex items-start justify-between gap-3 cursor-pointer select-none transition ${
                item.comprado
                  ? 'border-subtle opacity-65'
                  : 'border-subtle hover:border-strong'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div
                  className={`mt-0.5 shrink-0 ${
                    item.comprado ? 'text-positive' : 'text-faint'
                  }`}
                >
                  {item.comprado ? <CheckCircle2 size={20} /> : <Circle size={20} />}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p
                      className={`font-semibold text-sm truncate ${
                        item.comprado ? 'line-through text-muted' : 'text-ink'
                      }`}
                    >
                      {item.quantidade > 1 ? `${item.quantidade}x ` : ''}
                      {item.item}
                    </p>
                    <Pill
                      tone={
                        item.prioridade === 'Alta'
                          ? 'accent'
                          : item.prioridade === 'Média'
                          ? 'amber'
                          : 'neutral'
                      }
                    >
                      {item.prioridade}
                    </Pill>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-muted mt-0.5">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <HomeIcon size={11} /> {item.comodo}
                    </span>
                    {item.valor > 0 && (
                      <span className="tabular-nums font-semibold text-ink">
                        {formatarMoeda(item.valor * (item.quantidade || 1))}
                      </span>
                    )}
                  </div>

                  {item.observacao && (
                    <p className="text-[11px] text-muted bg-surface rounded-lg px-2 py-1 mt-1.5 inline-flex items-start gap-1">
                      <AlertCircle size={11} className="shrink-0 mt-0.5 text-sky-accent" />
                      <span>{item.observacao}</span>
                    </p>
                  )}
                </div>
              </div>

              <div
                className="flex items-center gap-0.5 shrink-0"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => abrirModalEditar(item)}
                  className="p-1.5 text-faint hover:text-ink rounded-lg hover:bg-surface cursor-pointer"
                  title="Editar"
                >
                  <Pencil size={14} />
                </button>
                {idConfirmandoExclusao === item.id ? (
                  <button
                    type="button"
                    onClick={() => onExcluirItem(item.id)}
                    className="text-[10px] font-bold bg-accent-soft px-2 py-1 rounded-lg cursor-pointer"
                  >
                    Apagar?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIdConfirmandoExclusao(item.id)}
                    className="p-1.5 text-faint hover:text-accent rounded-lg hover:bg-surface cursor-pointer"
                    title="Excluir"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL CRIAR/EDITAR ITEM */}
      {modalItemAberto && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setModalItemAberto(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-subtle w-full max-w-md rounded-t-[28px] sm:rounded-[24px] p-5 md:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-ink">
                {itemEditando ? 'Editar item do enxoval' : 'Novo item do enxoval'}
              </h3>
              <button
                type="button"
                onClick={() => setModalItemAberto(false)}
                className="w-8 h-8 rounded-full bg-surface text-muted hover:text-ink flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] text-muted font-semibold block mb-1">Cômodo</label>
                  <input
                    type="text"
                    list="lista-comodos-enxoval"
                    required
                    value={comodoForm}
                    onChange={(e) => setComodoForm(e.target.value)}
                    className="field-input w-full px-3 py-2 text-sm font-semibold"
                  />
                  <datalist id="lista-comodos-enxoval">
                    {listaComodos.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="text-[11px] text-muted font-semibold block mb-1">
                    Prioridade
                  </label>
                  <select
                    value={prioridadeForm}
                    onChange={(e) => setPrioridadeForm(e.target.value as PrioridadeItem)}
                    className="field-input w-full px-3 py-2 text-sm font-semibold"
                  >
                    <option value="Alta">Alta</option>
                    <option value="Média">Média</option>
                    <option value="Baixa">Baixa</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">
                  Nome do item
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Jogo de panelas, Jogo de lençol..."
                  value={nomeItemForm}
                  onChange={(e) => setNomeItemForm(e.target.value)}
                  className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] text-muted font-semibold block mb-1">
                    Quantidade
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={qtdForm}
                    onChange={(e) => setQtdForm(e.target.value)}
                    className="field-input w-full px-3 py-2 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted font-semibold block mb-1">
                    Valor unitário (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={valorForm}
                    onChange={(e) => setValorForm(e.target.value)}
                    className="field-input w-full px-3 py-2 text-sm font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">
                  Observação (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Cor, tamanho, loja..."
                  value={obsForm}
                  onChange={(e) => setObsForm(e.target.value)}
                  className="field-input w-full px-3.5 py-2 text-sm"
                />
              </div>

              <label className="flex items-center gap-2.5 bg-surface rounded-xl p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compradoForm}
                  onChange={(e) => setCompradoForm(e.target.checked)}
                  className="w-4 h-4 accent-[var(--ink)]"
                />
                <span className="text-xs font-semibold text-ink">Já temos / Já foi comprado</span>
              </label>

              <button
                type="submit"
                className="pressable w-full bg-ink py-3 rounded-full text-sm font-semibold cursor-pointer"
              >
                {itemEditando ? 'Salvar alterações' : 'Adicionar ao enxoval'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
