import { useState, useMemo } from 'react';
import { Search, CheckSquare, Trash2, X, List, CreditCard as CreditCardIcon } from 'lucide-react';
import type { EscopoParcela } from '../lib/creditPurchases';
import { toCents, toReais } from '../lib/money';
import {
  type Transaction,
  type TransactionType,
  type PaymentMethod,
  type CategoryBudget,
  type CreditCard,
  type FaturaCartaoTotal,
  type ObservacaoMes,
  type SaldoFinalBancoMes,
  type ExtratoSubTab,
  TODAS_CATEGORIAS,
  formatarMoeda,
  nomeMesAno,
  extrairCartaoDaTransacao,
} from '../types';
import { CardTransacao } from '../components/CardTransacao';
import { ImportadorExtratoBancario } from '../components/ImportadorExtratoBancario';
import { ExportadorRelatorio } from '../components/ExportadorRelatorio';
import { SegmentedPill, EmptyState } from '../components/ui/Primitives';
import { AbaObservacoes } from './AbaObservacoes';

interface ExtratoViewProps {
  subTab: ExtratoSubTab;
  onChangeSubTab: (tab: ExtratoSubTab) => void;
  mesSelecionado: string;
  pessoa1: string;
  pessoa2: string;
  filtroPessoaGlobal: string;
  todasTransacoes: Transaction[];
  transacoesDoMes: Transaction[];
  orcamentos: CategoryBudget[];
  observacoesMes: ObservacaoMes[];
  saldosFimMesAtual: SaldoFinalBancoMes[];
  todosSaldosFimMes: SaldoFinalBancoMes[];
  cartoes: CreditCard[];
  faturasTotais: FaturaCartaoTotal[];
  onEditarTransacao: (t: Transaction) => void;
  onExcluirTransacao: (id: string) => void;
  onExcluirParcelasPorEscopo: (t: Transaction, escopo: EscopoParcela) => Promise<void>;
  onAbrirCompraCredito: () => void;
  onExcluirLote: (ids: string[]) => Promise<void>;
  onAlterarLote: (
    ids: string[],
    campos: Partial<Pick<Transaction, 'categoria' | 'responsavel'>>
  ) => Promise<void>;
  onImportarExtrato: (novos: Transaction[], saldos: SaldoFinalBancoMes[]) => Promise<void>;
  onRemoverSaldoFimMes: (id: string) => Promise<void>;
  onConverterPagamentoFatura: (id: string) => Promise<void>;
  onSalvarObservacao: (obs: ObservacaoMes) => Promise<void>;
  onAlternarResolvidoObs: (obs: ObservacaoMes) => Promise<void>;
  onExcluirObservacao: (id: string) => Promise<void>;
}

export function ExtratoView({
  subTab,
  onChangeSubTab,
  mesSelecionado,
  pessoa1,
  pessoa2,
  filtroPessoaGlobal,
  todasTransacoes,
  transacoesDoMes,
  orcamentos,
  observacoesMes,
  saldosFimMesAtual,
  todosSaldosFimMes,
  cartoes,
  faturasTotais,
  onEditarTransacao,
  onExcluirTransacao,
  onExcluirParcelasPorEscopo,
  onAbrirCompraCredito,
  onExcluirLote,
  onAlterarLote,
  onImportarExtrato,
  onRemoverSaldoFimMes,
  onConverterPagamentoFatura,
  onSalvarObservacao,
  onAlternarResolvidoObs,
  onExcluirObservacao,
}: ExtratoViewProps) {
  const [busca, setBusca] = useState('');
  const [filtroTipo, setFiltroTipo] = useState<'todos' | TransactionType>('todos');
  const [filtroCategoria, setFiltroCategoria] = useState('todas');
  const [filtroMetodo, setFiltroMetodo] = useState<'todos' | PaymentMethod>('todos');
  const [modoSelecao, setModoSelecao] = useState(false);
  const [idsSelecionados, setIdsSelecionados] = useState<string[]>([]);
  const [confirmandoLote, setConfirmandoLote] = useState(false);

  const qtdObsDoMes = useMemo(
    () => observacoesMes.filter((o) => o.mes === mesSelecionado).length,
    [observacoesMes, mesSelecionado]
  );

  // Suporta busca livre + filtro estilo controlador-de-gastos ("valor:>100")
  const transacoesFiltradas = useMemo(() => {
    const tokens = busca.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let minValor: number | null = null;
    const palavras: string[] = [];

    for (const tk of tokens) {
      if (tk.startsWith('valor:>')) {
        const parsed = parseFloat(tk.slice(7).replace(',', '.'));
        if (!Number.isNaN(parsed)) minValor = parsed;
      } else {
        palavras.push(tk);
      }
    }

    return transacoesDoMes.filter((t) => {
      if (filtroTipo !== 'todos' && t.tipo !== filtroTipo) return false;
      if (filtroCategoria !== 'todas' && t.categoria !== filtroCategoria) return false;
      if (filtroMetodo !== 'todos' && t.metodoPagamento !== filtroMetodo) return false;
      if (minValor !== null && toCents(t.valor) <= toCents(minValor)) return false;

      if (palavras.length > 0) {
        const cartao = extrairCartaoDaTransacao(t.tags) || '';
        const alvo = `${t.local} ${t.categoria} ${t.responsavel} ${cartao} ${t.tags.join(' ')}`.toLowerCase();
        if (!palavras.every((p) => alvo.includes(p))) return false;
      }
      return true;
    });
  }, [transacoesDoMes, filtroTipo, filtroCategoria, filtroMetodo, busca]);

  const resumoFiltrado = useMemo(() => {
    let entradasCents = 0;
    let gastosCents = 0;
    let poupancaCents = 0;
    transacoesFiltradas.forEach((t) => {
      const c = toCents(t.valor);
      if (t.tipo === 'receita') entradasCents += c;
      if (t.tipo === 'despesa') gastosCents += c;
      if (t.tipo === 'poupanca') poupancaCents += c;
    });
    return {
      entradas: toReais(entradasCents),
      gastos: toReais(gastosCents),
      saldo: toReais(entradasCents - gastosCents - poupancaCents),
    };
  }, [transacoesFiltradas]);

  const alternarSelecao = (id: string) => {
    setIdsSelecionados((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const limparFiltros = () => {
    setBusca('');
    setFiltroTipo('todos');
    setFiltroCategoria('todas');
    setFiltroMetodo('todos');
  };

  const temFiltroAtivo =
    Boolean(busca) ||
    filtroTipo !== 'todos' ||
    filtroCategoria !== 'todas' ||
    filtroMetodo !== 'todos';

  return (
    <div className="space-y-4">
      {/* SUB-ABAS: LANÇAMENTOS | NOTAS DO MÊS */}
      <SegmentedPill
        className="max-w-sm"
        options={[
          { value: 'lancamentos' as ExtratoSubTab, label: 'Lançamentos' },
          { value: 'notas' as ExtratoSubTab, label: 'Notas do Mês', badge: qtdObsDoMes },
        ]}
        value={subTab}
        onChange={onChangeSubTab}
      />

      {subTab === 'notas' ? (
        <AbaObservacoes
          mesSelecionado={mesSelecionado}
          observacoes={observacoesMes}
          pessoa1={pessoa1}
          pessoa2={pessoa2}
          onSalvarObservacao={onSalvarObservacao}
          onAlternarResolvido={onAlternarResolvidoObs}
          onExcluirObservacao={onExcluirObservacao}
        />
      ) : (
        <div className="space-y-4">
          {/* AÇÕES DO EXTRATO */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h2 className="text-base md:text-lg font-bold text-ink">
                Extrato · {nomeMesAno(mesSelecionado)}
              </h2>
              <p className="text-xs text-muted">
                {transacoesFiltradas.length} de {transacoesDoMes.length} lançamento(s)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onAbrirCompraCredito}
                className="pressable inline-flex items-center gap-1.5 bg-accent-soft px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer"
              >
                <CreditCardIcon size={14} />
                <span>Compra no crédito</span>
              </button>

              <ImportadorExtratoBancario
                mesSelecionado={mesSelecionado}
                pessoa1={pessoa1}
                pessoa2={pessoa2}
                transacoesExistentes={todasTransacoes}
                saldosMesAtual={saldosFimMesAtual}
                todosSaldos={todosSaldosFimMes}
                cartoes={cartoes}
                faturasTotais={faturasTotais}
                onImportar={onImportarExtrato}
                onRemoverSaldoFimMes={onRemoverSaldoFimMes}
                onConverterPagamentoFatura={onConverterPagamentoFatura}
              />

              <ExportadorRelatorio
                mesSelecionado={mesSelecionado}
                pessoa1={pessoa1}
                pessoa2={pessoa2}
                filtroPessoaGlobal={filtroPessoaGlobal}
                transacoesMes={transacoesFiltradas}
                orcamentos={orcamentos}
                observacoesMes={observacoesMes}
                saldosFimMes={saldosFimMesAtual}
              />

              <button
                type="button"
                onClick={() => {
                  setModoSelecao((v) => !v);
                  setIdsSelecionados([]);
                  setConfirmandoLote(false);
                }}
                className={`pressable inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold border transition cursor-pointer ${
                  modoSelecao
                    ? 'bg-ink border-transparent'
                    : 'bg-card text-ink border-subtle hover:border-strong'
                }`}
              >
                <CheckSquare size={14} />
                <span>{modoSelecao ? 'Sair da seleção' : 'Selecionar'}</span>
              </button>
            </div>
          </div>

          {/* BARRA DE AÇÕES EM LOTE */}
          {modoSelecao && (
            <div className="bg-card border border-strong rounded-[18px] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const visiveis = transacoesFiltradas.map((t) => t.id);
                    const todosMarcados =
                      visiveis.length > 0 && visiveis.every((id) => idsSelecionados.includes(id));
                    setIdsSelecionados(todosMarcados ? [] : visiveis);
                  }}
                  className="text-xs font-bold text-ink hover:underline cursor-pointer"
                >
                  {transacoesFiltradas.length > 0 &&
                  transacoesFiltradas.every((t) => idsSelecionados.includes(t.id))
                    ? 'Desmarcar todos'
                    : 'Selecionar todos'}
                </button>
                <span className="text-xs text-muted">
                  <strong className="text-ink">{idsSelecionados.length}</strong> selecionado(s)
                </span>
              </div>

              {idsSelecionados.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    defaultValue=""
                    onChange={async (e) => {
                      if (e.target.value) {
                        await onAlterarLote(idsSelecionados, { responsavel: e.target.value });
                        setIdsSelecionados([]);
                        setModoSelecao(false);
                        e.target.value = '';
                      }
                    }}
                    className="field-input px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="" disabled>
                      Mudar pessoa...
                    </option>
                    {[pessoa1, pessoa2].map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>

                  <select
                    defaultValue=""
                    onChange={async (e) => {
                      if (e.target.value) {
                        await onAlterarLote(idsSelecionados, { categoria: e.target.value });
                        setIdsSelecionados([]);
                        setModoSelecao(false);
                        e.target.value = '';
                      }
                    }}
                    className="field-input px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="" disabled>
                      Mudar categoria...
                    </option>
                    {TODAS_CATEGORIAS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>

                  {confirmandoLote ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await onExcluirLote(idsSelecionados);
                        setIdsSelecionados([]);
                        setConfirmandoLote(false);
                        setModoSelecao(false);
                      }}
                      className="pressable bg-[var(--accent)] text-white px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer"
                    >
                      Confirmar exclusão ({idsSelecionados.length})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmandoLote(true)}
                      className="pressable bg-accent-soft px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 size={13} /> Excluir ({idsSelecionados.length})
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* FILTROS POR TIPO */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: 'todos', label: 'Todos' },
                { id: 'despesa', label: 'Despesas' },
                { id: 'receita', label: 'Receitas' },
                { id: 'poupanca', label: 'Poupança' },
                { id: 'resgate_poupanca', label: 'Resgates' },
                { id: 'transferencia_interna', label: 'Neutro (⇄)' },
              ] as const
            ).map((tipo) => (
              <button
                key={tipo.id}
                type="button"
                onClick={() => setFiltroTipo(tipo.id)}
                className={`pressable px-3.5 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer shrink-0 ${
                  filtroTipo === tipo.id
                    ? 'bg-ink'
                    : 'bg-card border border-subtle text-muted hover:text-ink'
                }`}
              >
                {tipo.label}
              </button>
            ))}
          </div>

          {/* BUSCA + CATEGORIA + MÉTODO */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className="relative sm:col-span-6">
              <Search size={15} className="absolute left-3.5 top-3 text-faint" />
              <input
                type="text"
                placeholder="Buscar local, cartão, #tag ou valor:>100"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="field-input bg-card w-full pl-9 pr-8 py-2.5 text-xs md:text-sm font-medium"
              />
              {busca && (
                <button
                  type="button"
                  onClick={() => setBusca('')}
                  className="absolute right-3 top-2.5 text-faint hover:text-ink cursor-pointer"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <div className="sm:col-span-3">
              <select
                value={filtroCategoria}
                onChange={(e) => setFiltroCategoria(e.target.value)}
                className="field-input bg-card w-full px-3 py-2.5 text-xs font-semibold"
              >
                <option value="todas">Todas categorias</option>
                {TODAS_CATEGORIAS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <select
                value={filtroMetodo}
                onChange={(e) => setFiltroMetodo(e.target.value as 'todos' | PaymentMethod)}
                className="field-input bg-card w-full px-3 py-2.5 text-xs font-semibold"
              >
                <option value="todos">Todos métodos</option>
                <option value="Pix/Débito">Pix / Débito</option>
                <option value="Cartão de Crédito">Cartão de Crédito</option>
                <option value="Dinheiro">Dinheiro</option>
              </select>
            </div>
          </div>

          {/* RESUMO DO FILTRO */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-card border border-subtle rounded-[16px] px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-4 tabular-nums">
              <span className="text-muted">
                Entradas:{' '}
                <strong className="text-positive">{formatarMoeda(resumoFiltrado.entradas)}</strong>
              </span>
              <span className="text-muted">
                Gastos:{' '}
                <strong className="text-accent">{formatarMoeda(resumoFiltrado.gastos)}</strong>
              </span>
              <span className="text-muted">
                Saldo:{' '}
                <strong className={resumoFiltrado.saldo >= 0 ? 'text-ink' : 'text-accent'}>
                  {formatarMoeda(resumoFiltrado.saldo)}
                </strong>
              </span>
            </div>

            {temFiltroAtivo && (
              <button
                type="button"
                onClick={limparFiltros}
                className="text-xs font-semibold text-accent hover:underline cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>

          {/* LISTA */}
          {transacoesFiltradas.length === 0 ? (
            <EmptyState
              icon={<List size={20} />}
              title="Nenhum lançamento encontrado"
              subtitle={
                temFiltroAtivo
                  ? 'Tente limpar os filtros ou buscar por outro termo.'
                  : 'Adicione um lançamento no botão + ou importe seus extratos PDF acima.'
              }
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {transacoesFiltradas.map((t) => (
                <CardTransacao
                  key={t.id}
                  transacao={t}
                  pessoa1={pessoa1}
                  onEditar={onEditarTransacao}
                  onExcluir={onExcluirTransacao}
                  onExcluirPorEscopo={onExcluirParcelasPorEscopo}
                  modoSelecao={modoSelecao}
                  selecionado={idsSelecionados.includes(t.id)}
                  onAlternarSelecao={alternarSelecao}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
