import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  AreaChart,
  Area,
  CartesianGrid,
} from 'recharts';
import {
  CreditCard as CreditCardIcon,
  Landmark,
  CalendarClock,
  Star,
  Plus,
} from 'lucide-react';
import {
  type Transaction,
  type CategoryBudget,
  type ObservacaoMes,
  type CreditCard,
  type FaturaCartaoTotal,
  type SaldoFinalBancoMes,
  type AnaliseSubTab,
  CORES_CATEGORIA,
  CORES_GRAFICO,
  MESES_CURTOS,
  formatarMoeda,
  formatarDataBR,
  nomeMesAno,
  calcularCicloCartao,
} from '../types';
import {
  calcularCicloFechadoAnterior,
  conferirFaturaCiclo,
} from '../lib/creditPurchases';
import { sumCents, toCents, toReais } from '../lib/money';
import { parseBRLToCents } from '../lib/statements/shared/money';
import { detectPaidAsExpenseForCycle } from '../lib/statements/cardReconciliation';
import { avaliarStatusOrcamento, obterLimiteParaVisao } from '../lib/budgets';
import {
  SoftCard,
  SegmentedPill,
  ProgressBar,
  Pill,
  AmountDisplay,
  EmptyState,
} from '../components/ui/Primitives';
import { ExportadorRelatorio } from '../components/ExportadorRelatorio';

interface AbaAnaliseProps {
  subTab: AnaliseSubTab;
  onChangeSubTab: (tab: AnaliseSubTab) => void;
  mesSelecionado: string;
  pessoa1: string;
  pessoa2: string;
  filtroPessoaGlobal: string;
  todasTransacoes: Transaction[];
  transacoesDoMes: Transaction[];
  orcamentos: CategoryBudget[];
  observacoesMes: ObservacaoMes[];
  saldosFimMesAtual: SaldoFinalBancoMes[];
  cartoes: CreditCard[];
  faturasTotais: FaturaCartaoTotal[];
  onAbrirCartoes: () => void;
  onAbrirCompraCredito: () => void;
  onDefinirCartaoFavorito: (id: string) => Promise<void>;
  onSalvarTotalFatura: (total: FaturaCartaoTotal) => Promise<void>;
  onExcluirTotalFatura: (cartaoId: string, cicloFim: string) => Promise<void>;
  onConverterPagamentoFatura: (
    transacaoId: string,
    meta?: { cartaoId?: string; cicloFatura?: string }
  ) => Promise<void>;
}

export function AbaAnalise({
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
  cartoes,
  faturasTotais,
  onAbrirCartoes,
  onAbrirCompraCredito,
  onDefinirCartaoFavorito,
  onSalvarTotalFatura,
  onExcluirTotalFatura,
  onConverterPagamentoFatura,
}: AbaAnaliseProps) {
  const [janelaMeses, setJanelaMeses] = useState<'3' | '6'>('6');
  const [rascunhosFatura, setRascunhosFatura] = useState<Record<string, string>>({});
  const [erroFatura, setErroFatura] = useState<Record<string, string>>({});

  const totalDespesasMes = useMemo(
    () =>
      toReais(
        sumCents(
          transacoesDoMes.filter((t) => t.tipo === 'despesa').map((t) => toCents(t.valor))
        )
      ),
    [transacoesDoMes]
  );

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

  const evolucaoMeses = useMemo(() => {
    const n = Number(janelaMeses);
    const [anoRef, mesRef] = mesSelecionado.split('-').map(Number);
    const lista: { anoMes: string; label: string }[] = [];

    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(anoRef, mesRef - 1 - i, 1);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      lista.push({
        anoMes: `${y}-${m}`,
        label: `${MESES_CURTOS[d.getMonth()]}/${String(y).slice(2)}`,
      });
    }

    return lista.map(({ anoMes, label }) => {
      const doMes = todasTransacoes.filter(
        (t) =>
          t.data.startsWith(anoMes) &&
          (filtroPessoaGlobal === 'Todos' || t.responsavel === filtroPessoaGlobal)
      );
      let entradasCents = 0;
      let gastosCents = 0;
      let guardadoCents = 0;
      doMes.forEach((t) => {
        const c = toCents(t.valor);
        if (t.tipo === 'receita') entradasCents += c;
        if (t.tipo === 'despesa') gastosCents += c;
        if (t.tipo === 'poupanca') guardadoCents += c;
      });
      return {
        mes: label,
        Entradas: toReais(entradasCents),
        Gastos: toReais(gastosCents),
        Guardado: toReais(guardadoCents),
      };
    });
  }, [todasTransacoes, mesSelecionado, filtroPessoaGlobal, janelaMeses]);

  const economiaPeriodo = useMemo(() => {
    const incCents = sumCents(evolucaoMeses.map((e) => toCents(e.Entradas)));
    const expCents = sumCents(evolucaoMeses.map((e) => toCents(e.Gastos)));
    const saldoCents = incCents - expCents;
    const taxa = incCents > 0 ? Math.round((saldoCents / incCents) * 100) : 0;
    return {
      inc: toReais(incCents),
      exp: toReais(expCents),
      saldo: toReais(saldoCents),
      taxa,
    };
  }, [evolucaoMeses]);

  const gastosPorDia = useMemo(() => {
    const [ano, mes] = mesSelecionado.split('-').map(Number);
    const ultimoDia = new Date(ano, mes, 0).getDate();
    const mapaCents: Record<string, number> = {};
    for (let d = 1; d <= ultimoDia; d++) mapaCents[String(d).padStart(2, '0')] = 0;

    transacoesDoMes
      .filter((t) => t.tipo === 'despesa')
      .forEach((t) => {
        const dia = t.data.slice(8, 10);
        if (mapaCents[dia] !== undefined) mapaCents[dia] += toCents(t.valor);
      });

    return Object.entries(mapaCents).map(([dia, valorCents]) => ({
      dia: `${dia}/${String(mes).padStart(2, '0')}`,
      Valor: toReais(valorCents),
    }));
  }, [transacoesDoMes, mesSelecionado]);

  const top5Gastos = useMemo(
    () =>
      transacoesDoMes
        .filter((t) => t.tipo === 'despesa')
        .sort((a, b) => toCents(b.valor) - toCents(a.valor))
        .slice(0, 5),
    [transacoesDoMes]
  );

  const contaVsCartao = useMemo(() => {
    let cartaoCents = 0;
    let contaCents = 0;
    transacoesDoMes
      .filter((t) => t.tipo === 'despesa')
      .forEach((t) => {
        const c = toCents(t.valor);
        if (t.metodoPagamento === 'Cartão de Crédito') cartaoCents += c;
        else contaCents += c;
      });
    return {
      conta: toReais(contaCents),
      cartao: toReais(cartaoCents),
      total: toReais(contaCents + cartaoCents),
    };
  }, [transacoesDoMes]);

  const resumoPorPessoa = useMemo(() => {
    const despesasMes = todasTransacoes.filter(
      (t) => t.data.startsWith(mesSelecionado) && t.tipo === 'despesa'
    );
    const p1Cents = sumCents(
      despesasMes.filter((t) => t.responsavel === pessoa1).map((t) => toCents(t.valor))
    );
    const p2Cents = sumCents(
      despesasMes.filter((t) => t.responsavel === pessoa2).map((t) => toCents(t.valor))
    );
    return {
      p1: toReais(p1Cents),
      p2: toReais(p2Cents),
      total: toReais(p1Cents + p2Cents),
    };
  }, [todasTransacoes, mesSelecionado, pessoa1, pessoa2]);

  const previsaoFuturo = useMemo(() => {
    const [anoRef, mesRef] = mesSelecionado.split('-').map(Number);
    const proximosMeses: { anoMes: string; label: string; total: number; qtd: number }[] = [];

    for (let i = 1; i <= 6; i++) {
      const d = new Date(anoRef, mesRef - 1 + i, 1);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const anoMes = `${y}-${m}`;

      const itens = todasTransacoes.filter(
        (t) =>
          t.data.startsWith(anoMes) &&
          t.tipo === 'despesa' &&
          (filtroPessoaGlobal === 'Todos' || t.responsavel === filtroPessoaGlobal)
      );

      proximosMeses.push({
        anoMes,
        label: `${MESES_CURTOS[d.getMonth()]}/${String(y).slice(2)}`,
        total: toReais(sumCents(itens.map((t) => toCents(t.valor)))),
        qtd: itens.length,
      });
    }

    const parcelasAtivas = transacoesDoMes.filter(
      (t) => t.tipo === 'despesa' && Boolean(t.parcelaInfo)
    );
    const totalComprometido = toReais(sumCents(proximosMeses.map((m) => toCents(m.total))));

    return { proximosMeses, parcelasAtivas, totalComprometido };
  }, [todasTransacoes, transacoesDoMes, mesSelecionado, filtroPessoaGlobal]);

  const mediaDiaria = useMemo(() => {
    const [ano, mes] = mesSelecionado.split('-').map(Number);
    const dias = new Date(ano, mes, 0).getDate();
    return toReais(Math.round(toCents(totalDespesasMes) / dias));
  }, [totalDespesasMes, mesSelecionado]);

  return (
    <div className="space-y-5">
      {/* SUB-ABAS + EXPORTAÇÃO */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedPill
          className="w-full sm:w-80"
          options={[
            { value: 'resumo' as AnaliseSubTab, label: 'Resumo' },
            { value: 'parcelas' as AnaliseSubTab, label: 'Parcelas' },
            { value: 'cartoes' as AnaliseSubTab, label: 'Cartões' },
          ]}
          value={subTab}
          onChange={onChangeSubTab}
        />

        <ExportadorRelatorio
          mesSelecionado={mesSelecionado}
          pessoa1={pessoa1}
          pessoa2={pessoa2}
          filtroPessoaGlobal={filtroPessoaGlobal}
          transacoesMes={transacoesDoMes}
          orcamentos={orcamentos}
          observacoesMes={observacoesMes}
          saldosFimMes={saldosFimMesAtual}
        />
      </div>

      {/* ==================== 1. RESUMO & GRÁFICOS ==================== */}
      {subTab === 'resumo' && (
        <div className="space-y-5">
          {/* KPI TILES */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <SoftCard className="!p-4">
              <span className="text-[11px] text-muted block">Média / dia</span>
              <strong className="text-base md:text-lg text-ink tabular-nums mt-0.5 block">
                {formatarMoeda(mediaDiaria)}
              </strong>
            </SoftCard>
            <SoftCard className="!p-4">
              <span className="text-[11px] text-muted block">Maior categoria</span>
              <strong className="text-base md:text-lg text-ink mt-0.5 block truncate">
                {gastosPorCategoria[0]?.categoria || '—'}
              </strong>
              {gastosPorCategoria[0] && (
                <span className="text-[11px] text-accent font-semibold tabular-nums">
                  {formatarMoeda(gastosPorCategoria[0].total)}
                </span>
              )}
            </SoftCard>
            <SoftCard className="!p-4">
              <span className="text-[11px] text-muted block">No cartão</span>
              <strong className="text-base md:text-lg text-ink tabular-nums mt-0.5 block">
                {formatarMoeda(contaVsCartao.cartao)}
              </strong>
              <span className="text-[11px] text-muted">
                {totalDespesasMes > 0
                  ? `${Math.round((contaVsCartao.cartao / totalDespesasMes) * 100)}% dos gastos`
                  : '0%'}
              </span>
            </SoftCard>
            <SoftCard className="!p-4">
              <span className="text-[11px] text-muted block">
                Próximo mês ({previsaoFuturo.proximosMeses[0]?.label})
              </span>
              <strong className="text-base md:text-lg text-ink tabular-nums mt-0.5 block">
                {formatarMoeda(previsaoFuturo.proximosMeses[0]?.total || 0)}
              </strong>
              <span className="text-[11px] text-muted">
                {previsaoFuturo.proximosMeses[0]?.qtd || 0} lançamento(s)
              </span>
            </SoftCard>
          </div>

          {/* EVOLUÇÃO 3/6 MESES */}
          <SoftCard className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted font-semibold">Economia no período</span>
                  <Pill tone={economiaPeriodo.saldo >= 0 ? 'positive' : 'accent'}>
                    {economiaPeriodo.taxa}% da renda
                  </Pill>
                </div>
                <div className="mt-1">
                  <AmountDisplay
                    value={economiaPeriodo.saldo}
                    size="lg"
                    className={economiaPeriodo.saldo >= 0 ? 'text-ink' : 'text-accent'}
                  />
                </div>
                <p className="text-[11.5px] text-muted mt-0.5 tabular-nums">
                  {formatarMoeda(economiaPeriodo.inc)} recebidos ·{' '}
                  {formatarMoeda(economiaPeriodo.exp)} gastos
                </p>
              </div>

              <SegmentedPill
                compact
                className="w-44"
                options={[
                  { value: '3', label: '3 meses' },
                  { value: '6', label: '6 meses' },
                ]}
                value={janelaMeses}
                onChange={(v) => setJanelaMeses(v as '3' | '6')}
              />
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={evolucaoMeses} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--track)" vertical={false} />
                  <XAxis dataKey="mes" stroke="var(--muted)" fontSize={11} tickLine={false} />
                  <YAxis
                    stroke="var(--muted)"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={(v) => `R$${v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--card)',
                      borderColor: 'var(--border-strong)',
                      borderRadius: '14px',
                      fontSize: '12px',
                      color: 'var(--ink)',
                    }}
                    formatter={(val: any) => formatarMoeda(Number(val))}
                  />
                  <Bar dataKey="Entradas" fill="var(--positive)" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="Gastos" fill="var(--accent)" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="Guardado" fill="var(--sky)" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </SoftCard>

          {/* CONTA VS CARTÃO + PESSOA 1 VS PESSOA 2 */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <SoftCard className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-ink">Conta vs. Cartão de Crédito</h3>
                <p className="text-xs text-muted">
                  De onde saiu o dinheiro em {nomeMesAno(mesSelecionado)}
                </p>
              </div>

              <div className="h-3 w-full rounded-full overflow-hidden bg-track flex">
                {contaVsCartao.total > 0 && (
                  <>
                    <div
                      style={{
                        width: `${(contaVsCartao.conta / contaVsCartao.total) * 100}%`,
                        backgroundColor: 'var(--ink)',
                      }}
                    />
                    <div
                      style={{
                        width: `${(contaVsCartao.cartao / contaVsCartao.total) * 100}%`,
                        backgroundColor: 'var(--accent)',
                      }}
                    />
                  </>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-surface rounded-[14px] p-3">
                  <span className="text-[11px] text-muted inline-flex items-center gap-1">
                    <Landmark size={12} /> Conta / Pix
                  </span>
                  <strong className="text-sm text-ink tabular-nums block mt-0.5">
                    {formatarMoeda(contaVsCartao.conta)}
                  </strong>
                </div>
                <div className="bg-surface rounded-[14px] p-3">
                  <span className="text-[11px] text-accent inline-flex items-center gap-1">
                    <CreditCardIcon size={12} /> Cartão
                  </span>
                  <strong className="text-sm text-ink tabular-nums block mt-0.5">
                    {formatarMoeda(contaVsCartao.cartao)}
                  </strong>
                </div>
              </div>
            </SoftCard>

            <SoftCard className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-ink">Divisão por pessoa</h3>
                <p className="text-xs text-muted">Gastos individuais em {nomeMesAno(mesSelecionado)}</p>
              </div>

              <div className="space-y-3">
                {[
                  { nome: pessoa1, valor: resumoPorPessoa.p1, tone: 'sky' as const },
                  { nome: pessoa2, valor: resumoPorPessoa.p2, tone: 'accent' as const },
                ].map((p) => {
                  const ratio = resumoPorPessoa.total > 0 ? p.valor / resumoPorPessoa.total : 0;
                  return (
                    <div key={p.nome} className="space-y-1.5">
                      <div className="flex justify-between text-xs tabular-nums">
                        <span className="font-semibold text-ink">{p.nome}</span>
                        <span className="text-muted">
                          <strong className="text-ink">{formatarMoeda(p.valor)}</strong> (
                          {Math.round(ratio * 100)}%)
                        </span>
                      </div>
                      <ProgressBar ratio={ratio} tone={p.tone} />
                    </div>
                  );
                })}
              </div>
            </SoftCard>
          </div>

          {/* RANKING CATEGORIAS + TOP 5 GASTOS */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <SoftCard className="space-y-3">
              <h3 className="text-sm font-bold text-ink">Gastos por categoria vs. Teto</h3>
              {gastosPorCategoria.length === 0 ? (
                <p className="text-xs text-muted py-6 text-center">Sem despesas no mês.</p>
              ) : (
                <div className="space-y-3">
                  {gastosPorCategoria.map((item) => {
                    const pct =
                      totalDespesasMes > 0 ? Math.round((item.total / totalDespesasMes) * 100) : 0;
                    const orc = orcamentos.find((o) => o.categoria === item.categoria);
                    const limiteVisao = orc ? obterLimiteParaVisao(orc, filtroPessoaGlobal) : null;
                    const statusOrc = avaliarStatusOrcamento(item.total, limiteVisao);
                    const estourou = statusOrc.estourou;
                    return (
                      <div key={item.categoria} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-ink flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: item.cor }}
                            />
                            {item.categoria}
                            {estourou ? (
                              <Pill tone="accent">Acima do teto</Pill>
                            ) : statusOrc.emAlerta ? (
                              <Pill tone="accent">{statusOrc.pct}% do teto</Pill>
                            ) : null}
                          </span>
                          <span className="tabular-nums text-muted">
                            <strong className="text-ink">{formatarMoeda(item.total)}</strong> ({pct}
                            %)
                          </span>
                        </div>
                        <ProgressBar
                          ratio={totalDespesasMes > 0 ? item.total / totalDespesasMes : 0}
                          tone={statusOrc.emAlerta ? 'accent' : 'ink'}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </SoftCard>

            <SoftCard className="space-y-3">
              <h3 className="text-sm font-bold text-ink">Maiores gastos do mês</h3>
              {top5Gastos.length === 0 ? (
                <p className="text-xs text-muted py-6 text-center">Sem despesas no mês.</p>
              ) : (
                <div className="space-y-2">
                  {top5Gastos.map((t, idx) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 bg-surface rounded-xl px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-card text-muted font-bold text-[10px] flex items-center justify-center shrink-0">
                          {idx + 1}º
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-ink truncate">{t.local}</p>
                          <p className="text-[10.5px] text-muted">
                            {formatarDataBR(t.data)} · {t.categoria} · {t.responsavel}
                          </p>
                        </div>
                      </div>
                      <strong className="text-accent shrink-0 tabular-nums">
                        {formatarMoeda(t.valor)}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </SoftCard>
          </div>

          {/* RITMO DIÁRIO */}
          {totalDespesasMes > 0 && (
            <SoftCard className="space-y-3">
              <div>
                <h3 className="text-sm font-bold text-ink">Ritmo de gastos diários</h3>
                <p className="text-xs text-muted">Picos de saída ao longo de {nomeMesAno(mesSelecionado)}</p>
              </div>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={gastosPorDia} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gradAccentDia" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="var(--accent)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--track)" vertical={false} />
                    <XAxis dataKey="dia" stroke="var(--muted)" fontSize={10} tickLine={false} interval={2} />
                    <YAxis stroke="var(--muted)" fontSize={10} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--card)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: '14px',
                        fontSize: '12px',
                        color: 'var(--ink)',
                      }}
                      formatter={(val: any) => formatarMoeda(Number(val))}
                    />
                    <Area
                      type="monotone"
                      dataKey="Valor"
                      stroke="var(--accent)"
                      strokeWidth={2}
                      fill="url(#gradAccentDia)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </SoftCard>
          )}
        </div>
      )}

      {/* ==================== 2. PARCELAS FUTURAS ==================== */}
      {subTab === 'parcelas' && (
        <div className="space-y-4">
          <SoftCard className="space-y-4">
            <div>
              <span className="text-xs font-semibold text-muted">
                Comprometido nos próximos 6 meses
              </span>
              <div className="mt-1">
                <AmountDisplay value={previsaoFuturo.totalComprometido} size="xl" />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
              {previsaoFuturo.proximosMeses.map((m) => (
                <div key={m.anoMes} className="bg-surface rounded-[14px] p-3 text-center">
                  <span className="text-xs font-bold text-ink block">{m.label}</span>
                  <strong className="text-xs md:text-sm text-ink tabular-nums mt-1 block truncate">
                    {formatarMoeda(m.total)}
                  </strong>
                  <span className="text-[10.5px] text-muted">{m.qtd} item(ns)</span>
                </div>
              ))}
            </div>
          </SoftCard>

          <SoftCard className="space-y-3">
            <h3 className="text-sm font-bold text-ink flex items-center gap-2">
              <CalendarClock size={16} /> Parcelas / recorrências em {nomeMesAno(mesSelecionado)}
            </h3>
            {previsaoFuturo.parcelasAtivas.length === 0 ? (
              <p className="text-xs text-muted py-6 text-center">
                Nenhuma compra parcelada ou recorrente neste mês.
              </p>
            ) : (
              <div className="space-y-2">
                {previsaoFuturo.parcelasAtivas.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between bg-surface rounded-xl px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-ink truncate">{t.local}</p>
                      <p className="text-[11px] text-muted">
                        {t.responsavel} · {t.parcelaInfo} · {formatarDataBR(t.data)}
                      </p>
                    </div>
                    <strong className="text-accent tabular-nums shrink-0 ml-2">
                      {formatarMoeda(t.valor)}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </SoftCard>
        </div>
      )}

      {/* ==================== 3. CARTÕES ==================== */}
      {subTab === 'cartoes' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">Cartões de crédito</h2>
              <p className="text-xs text-muted">
                Ciclo atual, conferência da fatura fechada e limite utilizado
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onAbrirCompraCredito}
                className="pressable inline-flex items-center gap-1.5 bg-accent-soft px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer"
              >
                <CreditCardIcon size={14} /> Compra no crédito
              </button>
              <button
                type="button"
                onClick={onAbrirCartoes}
                className="pressable inline-flex items-center gap-1.5 bg-ink px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
              >
                <Plus size={14} /> Gerenciar cartões
              </button>
            </div>
          </div>

          {cartoes.length === 0 ? (
            <EmptyState
              icon={<CreditCardIcon size={20} />}
              title="Nenhum cartão cadastrado"
              subtitle="Adicione seus cartões (ex: Itaú Click, Cartão Inter) para acompanhar cada fatura."
              action={
                <button
                  type="button"
                  onClick={onAbrirCartoes}
                  className="pressable bg-ink px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
                >
                  Cadastrar primeiro cartão
                </button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {cartoes.map((card) => {
                const ciclo = calcularCicloCartao(card, todasTransacoes);
                const cicloFechado = calcularCicloFechadoAnterior(card, todasTransacoes);
                const uso = card.limite > 0 ? ciclo.gastoCiclo / card.limite : 0;
                const chaveFatura = `${card.id}:${cicloFechado.fimISO}`;
                const faturaSalva = faturasTotais.find(
                  (f) => f.cartaoId === card.id && f.cicloFim === cicloFechado.fimISO
                );
                const valorInput =
                  rascunhosFatura[chaveFatura] !== undefined
                    ? rascunhosFatura[chaveFatura]
                    : faturaSalva
                    ? toReais(faturaSalva.totalFaturaCents).toFixed(2).replace('.', ',')
                    : '';
                const conferencia = faturaSalva
                  ? conferirFaturaCiclo(cicloFechado.lancadoCents, faturaSalva.totalFaturaCents)
                  : null;
                const alertaPagamentoDespesa = detectPaidAsExpenseForCycle(
                  card,
                  cicloFechado,
                  todasTransacoes
                );

                const salvarFaturaCard = async () => {
                  const texto = valorInput.trim();
                  if (!texto) {
                    if (faturaSalva) {
                      await onExcluirTotalFatura(card.id, cicloFechado.fimISO);
                    }
                    setRascunhosFatura((prev) => {
                      const next = { ...prev };
                      delete next[chaveFatura];
                      return next;
                    });
                    setErroFatura((prev) => {
                      const next = { ...prev };
                      delete next[chaveFatura];
                      return next;
                    });
                    return;
                  }
                  const cents = parseBRLToCents(texto);
                  if (cents === null || cents < 0) {
                    setErroFatura((prev) => ({
                      ...prev,
                      [chaveFatura]: 'Informe um valor válido em reais (até 2 casas).',
                    }));
                    return;
                  }
                  setErroFatura((prev) => {
                    const next = { ...prev };
                    delete next[chaveFatura];
                    return next;
                  });
                  await onSalvarTotalFatura({
                    cartaoId: card.id,
                    cicloFim: cicloFechado.fimISO,
                    totalFaturaCents: cents,
                    atualizadoEm: new Date().toISOString(),
                  });
                  setRascunhosFatura((prev) => {
                    const next = { ...prev };
                    delete next[chaveFatura];
                    return next;
                  });
                };

                return (
                  <SoftCard key={card.id} className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-surface flex items-center justify-center">
                          <CreditCardIcon size={18} />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-ink">{card.nome}</p>
                          <p className="text-[11px] text-muted">
                            Fecha dia {card.diaFechamento}
                            {card.diaVencimento ? ` · Vence dia ${card.diaVencimento}` : ''}
                            {card.responsavel ? ` · ${card.responsavel}` : ''}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onDefinirCartaoFavorito(card.id)}
                        className={`p-1.5 rounded-lg cursor-pointer ${
                          card.favorito ? 'text-accent' : 'text-faint hover:text-ink'
                        }`}
                        title="Cartão favorito"
                      >
                        <Star size={18} fill={card.favorito ? 'currentColor' : 'none'} />
                      </button>
                    </div>

                    <div>
                      <span className="text-[11px] text-muted block">Gasto no ciclo atual</span>
                      <AmountDisplay value={ciclo.gastoCiclo} size="lg" />
                    </div>

                    {card.limite > 0 && (
                      <div className="space-y-1.5">
                        <ProgressBar ratio={uso} tone={uso >= 0.8 ? 'accent' : 'ink'} />
                        <div className="flex items-center justify-between text-xs text-muted">
                          <span>Limite {formatarMoeda(card.limite)}</span>
                          <Pill tone={ciclo.diasRestantes <= 3 ? 'accent' : 'neutral'}>
                            {ciclo.diasRestantes === 0
                              ? 'Fecha hoje'
                              : `Fecha em ${ciclo.diasRestantes} dias`}
                          </Pill>
                        </div>
                      </div>
                    )}

                    <p className="text-[11px] text-muted">
                      Ciclo atual: {formatarDataBR(ciclo.inicioISO)} a {formatarDataBR(ciclo.fimISO)}
                    </p>

                    {/* CONFERÊNCIA DA FATURA FECHADA */}
                    <div className="pt-3 border-t border-subtle space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-ink">
                          Fatura de {cicloFechado.rotulo}
                        </span>
                        <span className="text-[11px] text-muted tabular-nums">
                          Lançado:{' '}
                          <strong className="text-ink">
                            {formatarMoeda(toReais(cicloFechado.lancadoCents))}
                          </strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <div className="flex items-center gap-1 bg-surface border border-subtle rounded-xl px-2.5 py-1.5 flex-1">
                          <span className="text-[11px] text-muted font-semibold">
                            Total da fatura R$
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="0,00"
                            value={valorInput}
                            onChange={(e) =>
                              setRascunhosFatura((prev) => ({
                                ...prev,
                                [chaveFatura]: e.target.value,
                              }))
                            }
                            className="w-full bg-transparent text-xs font-bold text-ink text-right tabular-nums focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={salvarFaturaCard}
                          className="pressable px-3 py-1.5 rounded-xl bg-ink text-xs font-semibold cursor-pointer shrink-0"
                        >
                          Salvar
                        </button>
                      </div>

                      {erroFatura[chaveFatura] && (
                        <p className="text-[11px] text-accent font-semibold">
                          {erroFatura[chaveFatura]}
                        </p>
                      )}

                      {conferencia && (
                        <div className="bg-surface rounded-xl px-3 py-2 space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-muted tabular-nums">
                              Informado:{' '}
                              <strong className="text-ink">
                                {formatarMoeda(toReais(conferencia.totalInformadoCents))}
                              </strong>
                            </span>
                            {conferencia.status === 'conferido' ? (
                              <Pill tone="positive">✔ Conferido</Pill>
                            ) : conferencia.status === 'faltando' ? (
                              <Pill tone="amber">
                                ⚠ Faltam {formatarMoeda(toReais(conferencia.diferencaCents))}
                              </Pill>
                            ) : (
                              <Pill tone="accent">
                                ✖ Lançado a mais{' '}
                                {formatarMoeda(toReais(Math.abs(conferencia.diferencaCents)))}
                              </Pill>
                            )}
                          </div>
                          <p className="text-[10.5px] text-muted">
                            A conferência é informativa — o app nunca ajusta lançamentos sozinho.
                          </p>
                        </div>
                      )}

                      {alertaPagamentoDespesa && (
                        <div className="bg-amber-soft rounded-xl px-3 py-2.5 space-y-2 text-xs">
                          <p className="font-semibold leading-snug">
                            {alertaPagamentoDespesa.mensagem}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              onConverterPagamentoFatura(
                                alertaPagamentoDespesa.transacaoPagamento.id,
                                { cartaoId: c.id, cicloFatura: cicloFechado.fimISO }
                              )
                            }
                            className="pressable px-3 py-1.5 rounded-full bg-ink text-[11px] font-semibold cursor-pointer"
                          >
                            Converter para transferência interna (⇄)
                          </button>
                        </div>
                      )}
                    </div>
                  </SoftCard>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
