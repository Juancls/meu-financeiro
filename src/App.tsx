import { useState } from 'react';
import {
  Wallet,
  Home,
  List,
  Target,
  BarChart3,
  Plus,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Settings,
  Sun,
  Moon,
  AlertCircle,
  Package,
  FileText,
  CreditCard,
  LogOut,
} from 'lucide-react';
import {
  type PrimaryTab,
  type ExtratoSubTab,
  type MetasSubTab,
  type AnaliseSubTab,
  type Transaction,
  type TransactionType,
  obterMesAtualLocal,
  nomeMesAno,
} from './types';
import { useFinanceStore } from './hooks/useFinanceStore';
import { TelaLogin } from './components/TelaLogin';
import { ModalTransacao } from './components/ModalTransacao';
import { ModalConfig } from './components/ModalConfig';
import { ModalCartoes } from './components/ModalCartoes';
import { ModalSaldosFechamento } from './components/ModalSaldosFechamento';
import { ModalCompraCredito } from './components/ModalCompraCredito';
import { DB_CONTA_ID } from './lib/supabaseService';
import { SegmentedPill } from './components/ui/Primitives';
import { HomeView } from './views/HomeView';
import { ExtratoView } from './views/ExtratoView';
import { MetasView } from './views/MetasView';
import { AbaAnalise } from './views/AbaAnalise';

export default function App() {
  const store = useFinanceStore();

  // Navegação simplificada: 4 abas principais + sub-abas limpas
  const [aba, setAba] = useState<PrimaryTab>('home');
  const [extratoSub, setExtratoSub] = useState<ExtratoSubTab>('lancamentos');
  const [metasSub, setMetasSub] = useState<MetasSubTab>('poupanca');
  const [analiseSub, setAnaliseSub] = useState<AnaliseSubTab>('resumo');

  // Modais
  const [modalTransacaoAberto, setModalTransacaoAberto] = useState(false);
  const [tipoInicialModal, setTipoInicialModal] = useState<TransactionType>('despesa');
  const [transacaoEditando, setTransacaoEditando] = useState<Transaction | null>(null);
  const [modalConfigAberto, setModalConfigAberto] = useState(false);
  const [modalCartoesAberto, setModalCartoesAberto] = useState(false);
  const [modalSaldosAberto, setModalSaldosAberto] = useState(false);
  const [modalCompraCreditoAberto, setModalCompraCreditoAberto] = useState(false);

  if (!store.autenticado) {
    return (
      <TelaLogin
        onEntrar={store.entrar}
        tema={store.tema}
        onAlternarTema={store.alternarTema}
      />
    );
  }

  const mesAtual = obterMesAtualLocal();
  const qtdObsDoMes = store.observacoesMes.filter((o) => o.mes === store.mesSelecionado).length;

  const abrirNovoLancamento = (tipo: TransactionType = 'despesa') => {
    setTransacaoEditando(null);
    setTipoInicialModal(tipo);
    setModalTransacaoAberto(true);
  };

  const abrirEditarLancamento = (t: Transaction) => {
    setTransacaoEditando(t);
    setModalTransacaoAberto(true);
  };

  const mostrarControlesMesEPessoa = !(aba === 'metas' && metasSub === 'enxoval');

  // Itens diretos da sidebar desktop (1 clique para qualquer seção!)
  const itensSidebar = [
    {
      key: 'home',
      label: 'Início',
      icone: Home,
      ativo: aba === 'home',
      onClick: () => setAba('home'),
    },
    {
      key: 'extrato',
      label: 'Extrato',
      icone: List,
      ativo: aba === 'extrato' && extratoSub === 'lancamentos',
      onClick: () => {
        setAba('extrato');
        setExtratoSub('lancamentos');
      },
    },
    {
      key: 'poupanca',
      label: 'Poupança & Metas',
      icone: Target,
      ativo: aba === 'metas' && (metasSub === 'poupanca' || metasSub === 'orcamentos'),
      onClick: () => {
        setAba('metas');
        setMetasSub('poupanca');
      },
    },
    {
      key: 'enxoval',
      label: 'Enxoval Casa',
      icone: Package,
      ativo: aba === 'metas' && metasSub === 'enxoval',
      onClick: () => {
        setAba('metas');
        setMetasSub('enxoval');
      },
    },
    {
      key: 'analise',
      label: 'Análise',
      icone: BarChart3,
      ativo: aba === 'analise' && analiseSub !== 'cartoes',
      onClick: () => {
        setAba('analise');
        setAnaliseSub('resumo');
      },
    },
    {
      key: 'cartoes',
      label: 'Cartões',
      icone: CreditCard,
      ativo: aba === 'analise' && analiseSub === 'cartoes',
      onClick: () => {
        setAba('analise');
        setAnaliseSub('cartoes');
      },
    },
    {
      key: 'notas',
      label: 'Notas do Mês',
      icone: FileText,
      badge: qtdObsDoMes,
      ativo: aba === 'extrato' && extratoSub === 'notas',
      onClick: () => {
        setAba('extrato');
        setExtratoSub('notas');
      },
    },
  ];

  const tituloAtual =
    aba === 'home'
      ? 'Início'
      : aba === 'extrato'
      ? extratoSub === 'notas'
        ? 'Notas do Mês'
        : 'Extrato'
      : aba === 'metas'
      ? metasSub === 'enxoval'
        ? 'Enxoval da Casa'
        : metasSub === 'orcamentos'
        ? 'Teto Mensal'
        : 'Poupança & Metas'
      : analiseSub === 'cartoes'
      ? 'Cartões'
      : analiseSub === 'parcelas'
      ? 'Parcelas'
      : 'Análise';

  return (
    <div className="min-h-screen bg-app text-ink flex flex-col md:flex-row overflow-x-hidden w-full">
      {/* ==================== SIDEBAR DESKTOP ==================== */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-card border-r border-subtle p-5 justify-between z-30">
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-ink flex items-center justify-center">
                <Wallet size={18} />
              </div>
              <div>
                <span className="font-bold tracking-tight text-sm text-ink block leading-none">
                  NossoFinanceiro
                </span>
                <span className="text-[11px] text-muted">
                  {store.pessoa1} & {store.pessoa2}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={store.alternarTema}
                className="pressable p-2 rounded-xl bg-surface text-muted hover:text-ink cursor-pointer"
                title={store.tema === 'claro' ? 'Tema Escuro' : 'Tema Claro'}
              >
                {store.tema === 'claro' ? <Moon size={15} /> : <Sun size={15} />}
              </button>
              <button
                type="button"
                onClick={() => setModalConfigAberto(true)}
                className="pressable p-2 rounded-xl bg-surface text-muted hover:text-ink cursor-pointer"
                title="Ajustes"
              >
                <Settings size={15} />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => abrirNovoLancamento('despesa')}
            className="pressable w-full bg-ink hover:opacity-90 font-semibold py-3 px-4 rounded-full text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus size={18} strokeWidth={2.5} />
            Novo lançamento
          </button>

          <nav className="space-y-1">
            {itensSidebar.map((item) => {
              const Icone = item.icone;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.onClick}
                  className={`pressable w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-[13.5px] font-semibold transition cursor-pointer ${
                    item.ativo
                      ? 'bg-surface text-ink'
                      : 'text-muted hover:text-ink hover:bg-surface/60'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icone size={17} className={item.ativo ? 'text-accent' : ''} />
                    <span>{item.label}</span>
                  </span>
                  {item.badge ? (
                    <span className="text-[10.5px] bg-accent-soft px-2 py-0.5 rounded-full font-bold">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-subtle space-y-2">
          <button
            type="button"
            onClick={store.carregarDadosNuvem}
            className="pressable w-full flex items-center justify-between px-3 py-2 rounded-xl bg-surface text-xs text-muted hover:text-ink cursor-pointer"
          >
            <span className="flex items-center gap-2 font-medium">
              <RefreshCw
                size={13}
                className={store.sincronizando ? 'animate-spin text-positive' : 'text-positive'}
              />
              {store.sincronizando ? 'Sincronizando...' : 'Online · Supabase'}
            </span>
            <span className="w-2 h-2 rounded-full bg-[var(--positive)]" />
          </button>

          <button
            type="button"
            onClick={store.sair}
            className="pressable w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs text-muted hover:text-accent cursor-pointer font-medium"
          >
            <LogOut size={13} /> Bloquear acesso
          </button>
        </div>
      </aside>

      {/* ==================== ÁREA PRINCIPAL ==================== */}
      <div className="flex-1 md:pl-64 flex flex-col min-h-screen pb-32 md:pb-10 w-full overflow-x-hidden">
        {/* HEADER */}
        <header className="sticky top-0 z-20 bg-app/90 backdrop-blur-md border-b border-subtle px-4 md:px-8 py-3 w-full">
          <div className="max-w-5xl mx-auto flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              {/* Mobile Logo & Sync */}
              <div className="flex items-center gap-2 md:hidden">
                <div className="w-8 h-8 rounded-xl bg-ink flex items-center justify-center shrink-0">
                  <Wallet size={16} />
                </div>
                <div>
                  <span className="font-bold text-sm text-ink block leading-none">
                    {tituloAtual}
                  </span>
                  <button
                    type="button"
                    onClick={store.carregarDadosNuvem}
                    className="text-[10.5px] text-positive font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw size={9} className={store.sincronizando ? 'animate-spin' : ''} />
                    {store.sincronizando ? 'Sync...' : 'Online'}
                  </button>
                </div>
              </div>

              {/* Desktop Title */}
              <h1 className="hidden md:block text-xl font-bold text-ink tracking-tight">
                {tituloAtual}
              </h1>

              {/* Seletor de Mês + Ações mobile */}
              <div className="flex items-center gap-1.5 ml-auto shrink-0">
                {mostrarControlesMesEPessoa && (
                  <div className="flex items-center gap-1.5">
                    {store.mesSelecionado !== mesAtual && (
                      <button
                        type="button"
                        onClick={() => store.setMesSelecionado(mesAtual)}
                        className="pressable text-[11px] font-semibold bg-accent-soft px-2.5 py-1.5 rounded-full cursor-pointer"
                      >
                        Hoje
                      </button>
                    )}
                    <div className="flex items-center bg-card border border-subtle rounded-full px-1 py-0.5">
                      <button
                        type="button"
                        onClick={() => store.mudarMes(-1)}
                        className="p-1.5 text-muted hover:text-ink cursor-pointer"
                      >
                        <ChevronLeft size={15} />
                      </button>
                      <span className="text-xs md:text-[13px] font-semibold px-1.5 min-w-[98px] md:min-w-[130px] text-center truncate text-ink">
                        {nomeMesAno(store.mesSelecionado)}
                      </span>
                      <button
                        type="button"
                        onClick={() => store.mudarMes(1)}
                        className="p-1.5 text-muted hover:text-ink cursor-pointer"
                      >
                        <ChevronRight size={15} />
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={store.alternarTema}
                  className="md:hidden pressable p-2 rounded-full bg-card border border-subtle text-muted hover:text-ink cursor-pointer"
                >
                  {store.tema === 'claro' ? <Moon size={15} /> : <Sun size={15} />}
                </button>
                <button
                  type="button"
                  onClick={() => setModalConfigAberto(true)}
                  className="md:hidden pressable p-2 rounded-full bg-card border border-subtle text-muted hover:text-ink cursor-pointer"
                >
                  <Settings size={15} />
                </button>
              </div>
            </div>

            {store.erroNuvem && (
              <div className="bg-amber-soft rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2 font-semibold">
                <span className="flex items-center gap-1.5">
                  <AlertCircle size={14} className="shrink-0" /> {store.erroNuvem}
                </span>
                <button
                  type="button"
                  onClick={store.carregarDadosNuvem}
                  className="underline shrink-0 cursor-pointer"
                >
                  Tentar novamente
                </button>
              </div>
            )}

            {/* FILTRO GLOBAL POR PESSOA: APENAS TODOS | PESSOA 1 | PESSOA 2 (SEM CASAL!) */}
            {mostrarControlesMesEPessoa && !(aba === 'extrato' && extratoSub === 'notas') && (
              <SegmentedPill
                compact
                className="max-w-md"
                options={[
                  { value: 'Todos', label: 'Todos' },
                  { value: store.pessoa1, label: store.pessoa1 },
                  { value: store.pessoa2, label: store.pessoa2 },
                ]}
                value={store.filtroPessoaGlobal}
                onChange={store.setFiltroPessoaGlobal}
              />
            )}
          </div>
        </header>

        {/* CONTEÚDO PRINCIPAL */}
        <main className="flex-1 px-4 md:px-8 py-5 max-w-5xl w-full mx-auto">
          {aba === 'home' && (
            <HomeView
              mesSelecionado={store.mesSelecionado}
              pessoa1={store.pessoa1}
              pessoa2={store.pessoa2}
              filtroPessoaGlobal={store.filtroPessoaGlobal}
              todasTransacoes={store.transacoes}
              transacoesDoMes={store.transacoesDoMes}
              resumoMes={store.resumoMes}
              resumoPorPessoa={store.resumoPorPessoa}
              dadosPoupancaGlobal={store.dadosPoupancaGlobal}
              orcamentos={store.orcamentos}
              cartoes={store.cartoes}
              faturasTotais={store.faturasTotais}
              itensEnxoval={store.itensEnxoval}
              qtdObsDoMes={qtdObsDoMes}
              saldosFimMesAtual={store.saldosFimMesAtual}
              todosSaldosFimMes={store.saldosFimMes}
              contasFixasPendentes={store.contasFixasMesAnteriorPendentes}
              onRepetirContasFixas={store.repetirContasFixas}
              onEditarTransacao={abrirEditarLancamento}
              onExcluirTransacao={store.excluirTransacao}
              onExcluirParcelasPorEscopo={store.excluirParcelasPorEscopo}
              onImportarExtrato={store.importarExtrato}
              onRemoverSaldoFimMes={store.removerSaldoFimMes}
              onConverterPagamentoFatura={store.converterPagamentoFaturaParaTransferencia}
              onIrParaExtrato={() => {
                setAba('extrato');
                setExtratoSub('lancamentos');
              }}
              onIrParaNotas={() => {
                setAba('extrato');
                setExtratoSub('notas');
              }}
              onIrParaPoupanca={() => {
                setAba('metas');
                setMetasSub('poupanca');
              }}
              onIrParaEnxoval={() => {
                setAba('metas');
                setMetasSub('enxoval');
              }}
              onAbrirCartoes={() => setModalCartoesAberto(true)}
              onAbrirSaldos={() => setModalSaldosAberto(true)}
            />
          )}

          {aba === 'extrato' && (
            <ExtratoView
              subTab={extratoSub}
              onChangeSubTab={setExtratoSub}
              mesSelecionado={store.mesSelecionado}
              pessoa1={store.pessoa1}
              pessoa2={store.pessoa2}
              filtroPessoaGlobal={store.filtroPessoaGlobal}
              todasTransacoes={store.transacoes}
              transacoesDoMes={store.transacoesDoMes}
              orcamentos={store.orcamentos}
              observacoesMes={store.observacoesMes}
              saldosFimMesAtual={store.saldosFimMesAtual}
              todosSaldosFimMes={store.saldosFimMes}
              cartoes={store.cartoes}
              faturasTotais={store.faturasTotais}
              onEditarTransacao={abrirEditarLancamento}
              onExcluirTransacao={store.excluirTransacao}
              onExcluirParcelasPorEscopo={store.excluirParcelasPorEscopo}
              onAbrirCompraCredito={() => setModalCompraCreditoAberto(true)}
              onExcluirLote={store.excluirTransacoesLote}
              onAlterarLote={store.alterarTransacoesLote}
              onImportarExtrato={store.importarExtrato}
              onRemoverSaldoFimMes={store.removerSaldoFimMes}
              onConverterPagamentoFatura={store.converterPagamentoFaturaParaTransferencia}
              onSalvarObservacao={store.salvarObservacao}
              onAlternarResolvidoObs={store.alternarResolvidoObs}
              onExcluirObservacao={store.excluirObservacao}
            />
          )}

          {aba === 'metas' && (
            <MetasView
              subTab={metasSub}
              onChangeSubTab={setMetasSub}
              pessoa1={store.pessoa1}
              pessoa2={store.pessoa2}
              filtroPessoaGlobal={store.filtroPessoaGlobal}
              transacoesDoMes={store.transacoesDoMes}
              todasTransacoesDoMes={store.transacoes.filter((t) =>
                t.data.startsWith(store.mesSelecionado)
              )}
              dadosPoupancaGlobal={store.dadosPoupancaGlobal}
              metaPoupanca={store.metaPoupanca}
              metas={store.metas}
              orcamentos={store.orcamentos}
              itensEnxoval={store.itensEnxoval}
              onAbrirModalPoupanca={(tipo) => abrirNovoLancamento(tipo)}
              onSalvarMetaGlobal={store.salvarMetaPoupancaGlobal}
              onSalvarMetaIndividual={store.salvarMetaIndividual}
              onAportarMeta={store.aportarMetaIndividual}
              onExcluirMetaIndividual={store.excluirMetaIndividual}
              onSalvarOrcamentos={store.salvarOrcamentos}
              onEditarTransacao={abrirEditarLancamento}
              onExcluirTransacao={store.excluirTransacao}
              onSalvarItemEnxoval={store.salvarItemEnxoval}
              onAlternarCompradoEnxoval={store.alternarCompradoEnxoval}
              onExcluirItemEnxoval={store.excluirItemEnxoval}
            />
          )}

          {aba === 'analise' && (
            <AbaAnalise
              subTab={analiseSub}
              onChangeSubTab={setAnaliseSub}
              mesSelecionado={store.mesSelecionado}
              pessoa1={store.pessoa1}
              pessoa2={store.pessoa2}
              filtroPessoaGlobal={store.filtroPessoaGlobal}
              todasTransacoes={store.transacoes}
              transacoesDoMes={store.transacoesDoMes}
              orcamentos={store.orcamentos}
              observacoesMes={store.observacoesMes}
              saldosFimMesAtual={store.saldosFimMesAtual}
              cartoes={store.cartoes}
              faturasTotais={store.faturasTotais}
              onAbrirCartoes={() => setModalCartoesAberto(true)}
              onAbrirCompraCredito={() => setModalCompraCreditoAberto(true)}
              onDefinirCartaoFavorito={store.definirCartaoFavorito}
              onSalvarTotalFatura={store.salvarTotalFatura}
              onExcluirTotalFatura={store.excluirTotalFatura}
              onConverterPagamentoFatura={store.converterPagamentoFaturaParaTransferencia}
            />
          )}
        </main>

        {/* ==================== BARRA FLUTUANTE MOBILE (4 ABAS + BOTÃO "+" CENTRAL) ==================== */}
        <nav className="md:hidden fixed bottom-3 left-3 right-3 z-40">
          <div className="relative max-w-md mx-auto">
            <div
              className="bg-card border border-subtle rounded-[28px] h-16 px-2 grid grid-cols-5 items-center"
              style={{ boxShadow: 'var(--shadow-nav)' }}
            >
              {(
                [
                  { id: 'home' as PrimaryTab, label: 'Início', icone: Home },
                  { id: 'extrato' as PrimaryTab, label: 'Extrato', icone: List },
                  null, // espaço reservado para o botão "+" central
                  { id: 'metas' as PrimaryTab, label: 'Metas', icone: Target },
                  { id: 'analise' as PrimaryTab, label: 'Análise', icone: BarChart3 },
                ] as const
              ).map((item, idx) => {
                if (!item) return <div key={`spacer-${idx}`} />;
                const Icone = item.icone;
                const ativo = aba === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAba(item.id)}
                    className="pressable flex flex-col items-center justify-center h-full gap-0.5 cursor-pointer"
                  >
                    <Icone
                      size={20}
                      className={`transition-transform ${
                        ativo ? 'text-ink scale-110' : 'text-faint'
                      }`}
                    />
                    <span
                      className={`text-[10px] ${
                        ativo ? 'text-ink font-bold' : 'text-faint font-medium'
                      }`}
                    >
                      {item.label}
                    </span>
                    <span
                      className={`h-[3px] rounded-full transition-all ${
                        ativo ? 'w-3.5 bg-[var(--accent)]' : 'w-0 bg-transparent'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {/* BOTÃO "+" CENTRAL ELEVADO */}
            <button
              type="button"
              onClick={() => abrirNovoLancamento('despesa')}
              className="pressable absolute -top-5 left-1/2 -translate-x-1/2 w-[58px] h-[58px] rounded-full bg-ink border-4 border-[var(--bg)] flex items-center justify-center cursor-pointer"
              style={{ boxShadow: 'var(--shadow-fab)' }}
              title="Novo lançamento"
            >
              <Plus
                size={26}
                strokeWidth={2.5}
                className={`transition-transform duration-200 ${
                  modalTransacaoAberto ? 'rotate-45' : ''
                }`}
              />
            </button>
          </div>
        </nav>

        {/* MODAIS */}
        <ModalTransacao
          aberto={modalTransacaoAberto}
          onFechar={() => {
            setModalTransacaoAberto(false);
            setTransacaoEditando(null);
          }}
          pessoa1={store.pessoa1}
          pessoa2={store.pessoa2}
          cartoes={store.cartoes}
          todasTransacoes={store.transacoes}
          salvando={store.salvando}
          transacaoEditando={transacaoEditando}
          tipoInicial={tipoInicialModal}
          mesSelecionado={store.mesSelecionado}
          responsavelPadrao={store.filtroPessoaGlobal}
          onAbrirCartoes={() => setModalCartoesAberto(true)}
          onSalvar={(dados) => store.salvarTransacao(dados, transacaoEditando)}
          onEditarPorEscopo={store.editarParcelasPorEscopo}
        />

        <ModalConfig
          aberto={modalConfigAberto}
          onFechar={() => setModalConfigAberto(false)}
          pessoa1={store.pessoa1}
          pessoa2={store.pessoa2}
          tema={store.tema}
          onAlternarTema={store.alternarTema}
          onAbrirCartoes={() => setModalCartoesAberto(true)}
          onAbrirSaldos={() => setModalSaldosAberto(true)}
          onSair={store.sair}
          onSalvar={store.salvarConfigPerfil}
        />

        <ModalCartoes
          aberto={modalCartoesAberto}
          onFechar={() => setModalCartoesAberto(false)}
          cartoes={store.cartoes}
          transacoes={store.transacoes}
          pessoa1={store.pessoa1}
          pessoa2={store.pessoa2}
          onSalvarCartao={store.salvarCartao}
          onDefinirFavorito={store.definirCartaoFavorito}
          onExcluirCartao={store.excluirCartao}
        />

        <ModalSaldosFechamento
          aberto={modalSaldosAberto}
          onFechar={() => setModalSaldosAberto(false)}
          contaId={DB_CONTA_ID}
          mesInicial={store.mesSelecionado}
          pessoa1={store.pessoa1}
          pessoa2={store.pessoa2}
          responsavelPadrao={store.filtroPessoaGlobal}
          saldos={store.saldosFimMes}
          onSalvar={store.salvarSaldoFimMesManual}
          onExcluir={store.removerSaldoFimMes}
        />

        <ModalCompraCredito
          aberto={modalCompraCreditoAberto}
          onFechar={() => setModalCompraCreditoAberto(false)}
          contaId={DB_CONTA_ID}
          pessoa1={store.pessoa1}
          pessoa2={store.pessoa2}
          filtroPessoaGlobal={store.filtroPessoaGlobal}
          cartoes={store.cartoes}
          salvando={store.salvando}
          onAbrirCartoes={() => setModalCartoesAberto(true)}
          onSalvar={store.salvarCompraCredito}
        />
      </div>
    </div>
  );
}
