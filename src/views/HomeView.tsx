import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  PiggyBank,
  Landmark,
  CreditCard as CreditCardIcon,
  Repeat,
  Package,
  FileText,
  ChevronRight,
  Plus,
  Pencil,
} from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import {
  type Transaction,
  type CategoryBudget,
  type CreditCard,
  type FaturaCartaoTotal,
  type EnxovalItem,
  type SaldoFinalBancoMes,
  CORES_CATEGORIA,
  CORES_GRAFICO,
  formatarMoeda,
  formatarDataBR,
  nomeMesAno,
  calcularCicloCartao,
} from '../types';
import { SoftCard, AmountDisplay, ProgressBar, Pill, EmptyState } from '../components/ui/Primitives';
import { CardTransacao } from '../components/CardTransacao';
import { ImportadorExtratoBancario } from '../components/ImportadorExtratoBancario';
import { somarSaldos } from '../lib/saldosFechamento';
import { BUDGET_ALERT_RATIO, somarLimitesParaVisao } from '../lib/budgets';
import { toCents, toReais } from '../lib/money';
import type { EscopoParcela } from '../lib/creditPurchases';

interface HomeViewProps {
  mesSelecionado: string;
  pessoa1: string;
  pessoa2: string;
  filtroPessoaGlobal: string;
  todasTransacoes: Transaction[];
  transacoesDoMes: Transaction[];
  resumoMes: {
    receitas: number;
    despesas: number;
    poupadoMes: number;
    resgatadoMes: number;
    saldoLivre: number;
  };
  resumoPorPessoa: {
    p1Gastos: number;
    p2Gastos: number;
  };
  dadosPoupancaGlobal: {
    saldoAtual: number;
  };
  orcamentos: CategoryBudget[];
  cartoes: CreditCard[];
  faturasTotais: FaturaCartaoTotal[];
  itensEnxoval: EnxovalItem[];
  qtdObsDoMes: number;
  saldosFimMesAtual: SaldoFinalBancoMes[];
  todosSaldosFimMes: SaldoFinalBancoMes[];
  contasFixasPendentes: Transaction[];
  onRepetirContasFixas: () => Promise<void>;
  onEditarTransacao: (t: Transaction) => void;
  onExcluirTransacao: (id: string) => void;
  onExcluirParcelasPorEscopo: (t: Transaction, escopo: EscopoParcela) => Promise<void>;
  onImportarExtrato: (novos: Transaction[], saldos: SaldoFinalBancoMes[]) => Promise<void>;
  onRemoverSaldoFimMes: (id: string) => Promise<void>;
  onConverterPagamentoFatura: (id: string) => Promise<void>;
  onIrParaExtrato: () => void;
  onIrParaNotas: () => void;
  onIrParaPoupanca: () => void;
  onIrParaEnxoval: () => void;
  onAbrirCartoes: () => void;
  onAbrirSaldos: () => void;
}

export function HomeView({
  mesSelecionado,
  pessoa1,
  pessoa2,
  filtroPessoaGlobal,
  todasTransacoes,
  transacoesDoMes,
  resumoMes,
  resumoPorPessoa,
  dadosPoupancaGlobal,
  orcamentos,
  cartoes,
  faturasTotais,
  itensEnxoval,
  qtdObsDoMes,
  saldosFimMesAtual,
  todosSaldosFimMes,
  contasFixasPendentes,
  onRepetirContasFixas,
  onEditarTransacao,
  onExcluirTransacao,
  onExcluirParcelasPorEscopo,
  onImportarExtrato,
  onRemoverSaldoFimMes,
  onConverterPagamentoFatura,
  onIrParaExtrato,
  onIrParaNotas,
  onIrParaPoupanca,
  onIrParaEnxoval,
  onAbrirCartoes,
  onAbrirSaldos,
}: HomeViewProps) {
  const [categoriaFocada, setCategoriaFocada] = useState<string | null>(null);

  const gastosPorCategoria = useMemo(() => {
    const mapaCents: Record<string, number> = {};
    transacoesDoMes
      .filter((t) => t.tipo === 'despesa')
      .forEach((t) => {
        mapaCents[t.categoria] = (mapaCents[t.categoria] || 0) + toCents(t.valor);
      });
    return Object.entries(mapaCents)
      .map(([categoria, totalCents], idx) => ({
        categoria,
        total: toReais(totalCents),
        cor: CORES_CATEGORIA[categoria] || CORES_GRAFICO[idx % CORES_GRAFICO.length],
      }))
      .sort((a, b) => b.total - a.total);
  }, [transacoesDoMes]);

  const orcamentoTotalMes = useMemo(
    () => somarLimitesParaVisao(orcamentos, filtroPessoaGlobal),
    [orcamentos, filtroPessoaGlobal]
  );

  const usoOrcamento = orcamentoTotalMes > 0 ? resumoMes.despesas / orcamentoTotalMes : 0;
  const cartaoFavorito = cartoes.find((c) => c.favorito) || cartoes[0] || null;
  const cicloFav = useMemo(
    () => (cartaoFavorito ? calcularCicloCartao(cartaoFavorito, todasTransacoes) : null),
    [cartaoFavorito, todasTransacoes]
  );

  const progressoEnxoval = useMemo(() => {
    if (itensEnxoval.length === 0) return 0;
    const comprados = itensEnxoval.filter((i) => i.comprado).length;
    return Math.round((comprados / itensEnxoval.length) * 100);
  }, [itensEnxoval]);

  const catSelecionadaObj = gastosPorCategoria.find((c) => c.categoria === categoriaFocada) || null;
  const totalPessoas = resumoPorPessoa.p1Gastos + resumoPorPessoa.p2Gastos;
  const totalSaldosMes = somarSaldos(saldosFimMesAtual);

  return (
    <div className="space-y-5">
      {/* HERO: SALDO LIVRE + FLUXO DO MÊS */}
      <SoftCard className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-muted">
              Saldo livre · {filtroPessoaGlobal === 'Todos' ? `${pessoa1} & ${pessoa2}` : filtroPessoaGlobal}
            </p>
            <div className="mt-1">
              <AmountDisplay
                value={resumoMes.saldoLivre}
                size="xl"
                className={resumoMes.saldoLivre < 0 ? 'text-accent' : 'text-ink'}
              />
            </div>
            <p className="text-[11.5px] text-muted mt-0.5">
              {transacoesDoMes.length} lançamento(s) em {nomeMesAno(mesSelecionado)}
            </p>
          </div>

          {saldosFimMesAtual.length > 0 ? (
            <button
              type="button"
              onClick={onAbrirSaldos}
              title="Editar saldos de fechamento"
              className="pressable bg-surface rounded-2xl px-3.5 py-2.5 space-y-1 text-left sm:text-right border border-subtle hover:border-strong cursor-pointer"
            >
              <span className="text-[10.5px] text-muted font-semibold inline-flex items-center gap-1">
                <Landmark size={12} className="text-positive" />
                Saldo real fim do mês (fora do cálculo)
                <Pencil size={10} className="text-faint" />
              </span>
              <div className="flex flex-wrap sm:justify-end gap-x-3 gap-y-0.5 text-xs">
                {saldosFimMesAtual.map((s) => (
                  <span key={s.id} className="text-muted">
                    {s.banco}
                    {filtroPessoaGlobal === 'Todos' ? ` (${s.responsavel})` : ''}:{' '}
                    <strong className={s.saldoFinal >= 0 ? 'text-positive' : 'text-accent'}>
                      {formatarMoeda(s.saldoFinal)}
                    </strong>
                  </span>
                ))}
              </div>
              {saldosFimMesAtual.length > 1 && (
                <div className="text-xs text-muted tabular-nums">
                  Total:{' '}
                  <strong className={totalSaldosMes >= 0 ? 'text-ink' : 'text-accent'}>
                    {formatarMoeda(totalSaldosMes)}
                  </strong>
                </div>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={onAbrirSaldos}
              className="pressable bg-surface rounded-2xl px-3.5 py-2.5 text-[11px] text-muted font-semibold inline-flex items-center gap-1.5 border border-dashed border-subtle hover:text-ink cursor-pointer self-start"
            >
              <Landmark size={13} className="text-positive" />
              Informar saldo de fechamento
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="bg-surface rounded-[16px] p-3 flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-positive-soft flex items-center justify-center shrink-0">
              <ArrowDownLeft size={16} />
            </div>
            <div className="min-w-0">
              <span className="text-[10.5px] text-muted block truncate">Receitas</span>
              <strong className="text-xs md:text-sm text-ink tabular-nums block truncate">
                {formatarMoeda(resumoMes.receitas)}
              </strong>
            </div>
          </div>

          <div className="bg-surface rounded-[16px] p-3 flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-accent-soft flex items-center justify-center shrink-0">
              <ArrowUpRight size={16} />
            </div>
            <div className="min-w-0">
              <span className="text-[10.5px] text-muted block truncate">Despesas</span>
              <strong className="text-xs md:text-sm text-ink tabular-nums block truncate">
                {formatarMoeda(resumoMes.despesas)}
              </strong>
            </div>
          </div>

          <div className="bg-surface rounded-[16px] p-3 flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-sky-soft flex items-center justify-center shrink-0">
              <PiggyBank size={15} />
            </div>
            <div className="min-w-0">
              <span className="text-[10.5px] text-muted block truncate">Guardado</span>
              <strong className="text-xs md:text-sm text-ink tabular-nums block truncate">
                {formatarMoeda(resumoMes.poupadoMes)}
              </strong>
            </div>
          </div>
        </div>
      </SoftCard>

      {/* BANNER CONTAS FIXAS PENDENTES DO MÊS ANTERIOR */}
      {contasFixasPendentes.length > 0 && (
        <div className="bg-card border border-subtle rounded-[20px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-soft flex items-center justify-center shrink-0">
              <Repeat size={16} />
            </div>
            <div className="min-w-0">
              <p className="text-xs md:text-sm font-bold text-ink">
                {contasFixasPendentes.length} conta(s) fixa(s) do mês anterior ainda não lançada(s)
              </p>
              <p className="text-[11px] text-muted truncate">
                {contasFixasPendentes.map((c) => c.local).join(', ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRepetirContasFixas}
            className="pressable bg-ink px-4 py-2 rounded-full text-xs font-semibold shrink-0 cursor-pointer"
          >
            Repetir agora
          </button>
        </div>
      )}

      {/* GRID PRINCIPAL: CATEGORIAS (DONUT + ORÇAMENTO) | CARTÃO + DIVISÃO + ATALHOS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* DONUT DE CATEGORIAS + ORÇAMENTO */}
        <SoftCard className="lg:col-span-7 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink">Gastos por categoria</h2>
            <span className="text-xs text-muted">{nomeMesAno(mesSelecionado)}</span>
          </div>

          {gastosPorCategoria.length === 0 ? (
            <p className="text-xs text-muted text-center py-10">
              Sem despesas registradas neste mês.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
              <div className="sm:col-span-5 h-44 relative flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={gastosPorCategoria}
                      dataKey="total"
                      nameKey="categoria"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={76}
                      paddingAngle={3}
                      stroke="none"
                      onClick={(d) =>
                        setCategoriaFocada((prev) => (prev === d.categoria ? null : d.categoria))
                      }
                    >
                      {gastosPorCategoria.map((item) => (
                        <Cell
                          key={item.categoria}
                          fill={item.cor}
                          opacity={!categoriaFocada || categoriaFocada === item.categoria ? 1 : 0.25}
                          style={{ cursor: 'pointer' }}
                        />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
                  <span className="text-[10.5px] text-muted truncate max-w-[92px]">
                    {catSelecionadaObj ? catSelecionadaObj.categoria : 'Total gasto'}
                  </span>
                  <strong className="text-sm font-bold text-ink tabular-nums">
                    {formatarMoeda(catSelecionadaObj ? catSelecionadaObj.total : resumoMes.despesas)}
                  </strong>
                  {catSelecionadaObj && resumoMes.despesas > 0 && (
                    <span className="text-[10px] text-muted">
                      {Math.round((catSelecionadaObj.total / resumoMes.despesas) * 100)}%
                    </span>
                  )}
                </div>
              </div>

              <div className="sm:col-span-7 space-y-1">
                {gastosPorCategoria.slice(0, 6).map((item) => {
                  const pct =
                    resumoMes.despesas > 0 ? Math.round((item.total / resumoMes.despesas) * 100) : 0;
                  const sel = categoriaFocada === item.categoria;
                  return (
                    <button
                      key={item.categoria}
                      type="button"
                      onClick={() =>
                        setCategoriaFocada((prev) =>
                          prev === item.categoria ? null : item.categoria
                        )
                      }
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs transition cursor-pointer ${
                        sel ? 'bg-surface' : 'hover:bg-surface/60'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.cor }}
                        />
                        <span className="font-semibold text-ink truncate">{item.categoria}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="text-ink font-semibold">{formatarMoeda(item.total)}</span>
                        <span className="text-muted w-8 text-right">{pct}%</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {orcamentoTotalMes > 0 && (
            <div className="pt-3 border-t border-subtle space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">
                  Teto mensal{filtroPessoaGlobal !== 'Todos' ? ` (${filtroPessoaGlobal})` : ''} ·{' '}
                  {formatarMoeda(orcamentoTotalMes)}
                </span>
                <span
                  className={`font-semibold tabular-nums ${
                    usoOrcamento >= BUDGET_ALERT_RATIO ? 'text-accent' : 'text-ink'
                  }`}
                >
                  {Math.round(usoOrcamento * 100)}% usado
                </span>
              </div>
              <ProgressBar
                ratio={usoOrcamento}
                tone={usoOrcamento >= BUDGET_ALERT_RATIO ? 'accent' : 'ink'}
              />
            </div>
          )}
        </SoftCard>

        {/* COLUNA DIREITA: CARTÃO FAVORITO + GASTOS POR PESSOA + ATALHOS */}
        <div className="lg:col-span-5 space-y-4">
          {/* CARTÃO FAVORITO */}
          <SoftCard className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-ink">Cartão de crédito</h2>
              <button
                type="button"
                onClick={onAbrirCartoes}
                className="text-xs font-semibold text-muted hover:text-ink inline-flex items-center gap-0.5 cursor-pointer"
              >
                Gerenciar <ChevronRight size={14} />
              </button>
            </div>

            {cartaoFavorito && cicloFav ? (
              <div className="bg-surface rounded-[16px] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                    <CreditCardIcon size={15} /> {cartaoFavorito.nome}
                  </span>
                  <Pill tone={cicloFav.diasRestantes <= 3 ? 'accent' : 'neutral'}>
                    {cicloFav.diasRestantes === 0
                      ? 'Fecha hoje'
                      : `Fecha em ${cicloFav.diasRestantes}d`}
                  </Pill>
                </div>
                <div>
                  <span className="text-[11px] text-muted block">Gasto no ciclo atual</span>
                  <AmountDisplay value={cicloFav.gastoCiclo} size="md" />
                </div>
                {cartaoFavorito.limite > 0 && (
                  <>
                    <ProgressBar
                      ratio={cicloFav.gastoCiclo / cartaoFavorito.limite}
                      tone={
                        cicloFav.gastoCiclo / cartaoFavorito.limite >= 0.8 ? 'accent' : 'ink'
                      }
                    />
                    <div className="flex justify-between text-[10.5px] text-muted">
                      <span>
                        {formatarDataBR(cicloFav.inicioISO)} a {formatarDataBR(cicloFav.fimISO)}
                      </span>
                      <span>Limite {formatarMoeda(cartaoFavorito.limite)}</span>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onAbrirCartoes}
                className="pressable w-full bg-surface hover:opacity-85 rounded-[16px] p-3.5 text-left flex items-center justify-between cursor-pointer"
              >
                <div>
                  <p className="text-xs font-bold text-ink">Adicionar cartão de crédito</p>
                  <p className="text-[11px] text-muted">
                    Acompanhe fatura, limite e dia de fechamento
                  </p>
                </div>
                <div className="w-8 h-8 rounded-full bg-ink flex items-center justify-center shrink-0">
                  <Plus size={15} />
                </div>
              </button>
            )}
          </SoftCard>

          {/* GASTOS INDIVIDUAIS (SEM CASAL) */}
          <SoftCard className="space-y-3">
            <h2 className="text-sm font-bold text-ink">Gastos individuais no mês</h2>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { nome: pessoa1, valor: resumoPorPessoa.p1Gastos, cor: 'text-sky-accent' },
                { nome: pessoa2, valor: resumoPorPessoa.p2Gastos, cor: 'text-accent' },
              ].map((p) => {
                const pct = totalPessoas > 0 ? Math.round((p.valor / totalPessoas) * 100) : 0;
                return (
                  <div key={p.nome} className="bg-surface rounded-[14px] p-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className={`font-bold truncate ${p.cor}`}>{p.nome}</span>
                      <span className="text-muted tabular-nums">{pct}%</span>
                    </div>
                    <strong className="text-sm font-bold text-ink tabular-nums mt-1 block truncate">
                      {formatarMoeda(p.valor)}
                    </strong>
                  </div>
                );
              })}
            </div>

            {/* ATALHOS RÁPIDOS: POUPANÇA, ENXOVAL, NOTAS */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={onIrParaPoupanca}
                className="pressable bg-surface rounded-[14px] p-2.5 text-left cursor-pointer hover:opacity-85"
              >
                <PiggyBank size={14} className="text-sky-accent mb-1" />
                <span className="text-[10.5px] text-muted block">Poupança</span>
                <strong className="text-xs text-ink tabular-nums truncate block">
                  {formatarMoeda(dadosPoupancaGlobal.saldoAtual)}
                </strong>
              </button>

              <button
                type="button"
                onClick={onIrParaEnxoval}
                className="pressable bg-surface rounded-[14px] p-2.5 text-left cursor-pointer hover:opacity-85"
              >
                <Package size={14} className="text-positive mb-1" />
                <span className="text-[10.5px] text-muted block">Enxoval</span>
                <strong className="text-xs text-ink tabular-nums truncate block">
                  {progressoEnxoval}% feito
                </strong>
              </button>

              <button
                type="button"
                onClick={onIrParaNotas}
                className="pressable bg-surface rounded-[14px] p-2.5 text-left cursor-pointer hover:opacity-85"
              >
                <FileText size={14} className="text-amber-accent mb-1" />
                <span className="text-[10.5px] text-muted block">Notas</span>
                <strong className="text-xs text-ink truncate block">
                  {qtdObsDoMes} nota(s)
                </strong>
              </button>
            </div>
          </SoftCard>
        </div>
      </div>

      {/* ÚLTIMOS LANÇAMENTOS */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm md:text-base font-bold text-ink">Últimos lançamentos</h2>
          <div className="flex items-center gap-3">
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
              triggerCompacto
            />
            <button
              type="button"
              onClick={onIrParaExtrato}
              className="text-xs font-semibold text-muted hover:text-ink inline-flex items-center gap-0.5 cursor-pointer"
            >
              Ver todos <ChevronRight size={14} />
            </button>
          </div>
        </div>

        {transacoesDoMes.length === 0 ? (
          <EmptyState
            icon={<Landmark size={20} />}
            title="Nenhum lançamento neste mês"
            subtitle="Toque no botão + para adicionar uma despesa ou importe seus PDFs do Inter e Itaú."
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {transacoesDoMes.slice(0, 8).map((t) => (
              <CardTransacao
                key={t.id}
                transacao={t}
                pessoa1={pessoa1}
                onEditar={onEditarTransacao}
                onExcluir={onExcluirTransacao}
                onExcluirPorEscopo={onExcluirParcelasPorEscopo}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
