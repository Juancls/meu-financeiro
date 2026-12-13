import React, { useState, useEffect } from 'react';
import {
  X,
  User,
  Sparkles,
  CreditCard as CreditCardIcon,
  Landmark,
  Banknote,
  Minus,
  Plus,
  Tag,
  Check,
} from 'lucide-react';
import {
  type Transaction,
  type TransactionType,
  type PaymentMethod,
  type CreditCard,
  obterCategoriasPorTipo,
  obterDataHojeLocal,
  obterMesAtualLocal,
  sugerirCategoriaPorDescricao,
  extrairCartaoDaTransacao,
  extrairGrupoCompraDaTransacao,
  obterTagsVisiveis,
  formatarMoeda,
} from '../types';
import type { SalvarTransacaoInput } from '../hooks/useFinanceStore';
import {
  type EdicaoParcelaPatch,
  type EscopoParcela,
  obterParcelasDoGrupo,
} from '../lib/creditPurchases';
import { CategoryIcon, SegmentedPill } from './ui/Primitives';

interface ModalTransacaoProps {
  aberto: boolean;
  onFechar: () => void;
  pessoa1: string;
  pessoa2: string;
  cartoes: CreditCard[];
  todasTransacoes?: Transaction[];
  salvando: boolean;
  transacaoEditando: Transaction | null;
  tipoInicial?: TransactionType;
  mesSelecionado?: string;
  responsavelPadrao?: string;
  onAbrirCartoes?: () => void;
  onSalvar: (dados: SalvarTransacaoInput) => Promise<void>;
  onEditarPorEscopo?: (
    alvo: Transaction,
    escopo: EscopoParcela,
    patch: EdicaoParcelaPatch
  ) => Promise<void>;
}

export function ModalTransacao({
  aberto,
  onFechar,
  pessoa1,
  pessoa2,
  cartoes,
  todasTransacoes = [],
  salvando,
  transacaoEditando,
  tipoInicial = 'despesa',
  mesSelecionado,
  responsavelPadrao,
  onAbrirCartoes,
  onSalvar,
  onEditarPorEscopo,
}: ModalTransacaoProps) {
  const [tipo, setTipo] = useState<TransactionType>('despesa');
  const [responsavel, setResponsavel] = useState<string>(pessoa1);
  const [valor, setValor] = useState('');
  const [local, setLocal] = useState('');
  const [data, setData] = useState(() => obterDataHojeLocal());
  const [categoria, setCategoria] = useState('Comida');
  const [categoriaManual, setCategoriaManual] = useState(false);
  const [metodoPagamento, setMetodoPagamento] = useState<PaymentMethod>('Pix/Débito');
  const [cartaoNome, setCartaoNome] = useState<string>('');
  const [modoParcela, setModoParcela] = useState<'avista' | 'parcelado' | 'recorrente'>('avista');
  const [parcelas, setParcelas] = useState(2);
  const [valorEhTotal, setValorEhTotal] = useState(true);
  const [escopoEdicao, setEscopoEdicao] = useState<EscopoParcela>('unica');
  const [mostrarTags, setMostrarTags] = useState(false);
  const [tags, setTags] = useState('');
  const [salvoOk, setSalvoOk] = useState(false);

  const cartaoFavoritoNome =
    cartoes.find((c) => c.favorito)?.nome || cartoes[0]?.nome || '';

  useEffect(() => {
    if (!aberto) return;
    setSalvoOk(false);

    if (transacaoEditando) {
      setTipo(transacaoEditando.tipo);
      setResponsavel(
        transacaoEditando.responsavel === pessoa2 ? pessoa2 : pessoa1
      );
      setValor(transacaoEditando.valor.toFixed(2).replace('.', ','));
      setLocal(transacaoEditando.local);
      setData(transacaoEditando.data);
      setCategoria(transacaoEditando.categoria);
      setCategoriaManual(true);
      setMetodoPagamento(transacaoEditando.metodoPagamento);
      setCartaoNome(extrairCartaoDaTransacao(transacaoEditando.tags) || cartaoFavoritoNome);
      setModoParcela('avista');
      setParcelas(2);
      setValorEhTotal(true);
      setEscopoEdicao('unica');
      const visiveis = obterTagsVisiveis(transacaoEditando.tags);
      setTags(visiveis.map((t) => t.replace(/^#/, '')).join(', '));
      setMostrarTags(visiveis.length > 0);
    } else {
      const respInicial =
        responsavelPadrao === pessoa2 ? pessoa2 : pessoa1;
      const mesAtual = obterMesAtualLocal();
      const dataInicial =
        mesSelecionado && mesSelecionado !== mesAtual
          ? `${mesSelecionado}-01`
          : obterDataHojeLocal();

      setTipo(tipoInicial);
      setResponsavel(respInicial);
      setValor('');
      setLocal('');
      setData(dataInicial);
      setCategoria(obterCategoriasPorTipo(tipoInicial)[0]);
      setCategoriaManual(false);
      setMetodoPagamento('Pix/Débito');
      setCartaoNome(cartaoFavoritoNome);
      setModoParcela('avista');
      setParcelas(2);
      setValorEhTotal(true);
      setTags('');
      setMostrarTags(false);
    }
  }, [
    aberto,
    transacaoEditando,
    tipoInicial,
    pessoa1,
    pessoa2,
    mesSelecionado,
    responsavelPadrao,
    cartaoFavoritoNome,
  ]);

  if (!aberto) return null;

  const valorNumerico = (() => {
    const limpo = valor.includes(',')
      ? valor.replace(/\./g, '').replace(',', '.')
      : valor;
    const n = parseFloat(limpo);
    return Number.isNaN(n) ? 0 : n;
  })();

  const handleTrocarTipo = (novoTipo: TransactionType) => {
    setTipo(novoTipo);
    setCategoriaManual(false);
    const sug = sugerirCategoriaPorDescricao(local, novoTipo);
    setCategoria(sug || obterCategoriasPorTipo(novoTipo)[0]);
    if (novoTipo !== 'despesa') {
      if (metodoPagamento === 'Cartão de Crédito') setMetodoPagamento('Pix/Débito');
      if (modoParcela === 'parcelado') setModoParcela('avista');
    }
  };

  const handleChangeLocal = (novoLocal: string) => {
    setLocal(novoLocal);
    if (!categoriaManual && !transacaoEditando) {
      const sug = sugerirCategoriaPorDescricao(novoLocal, tipo);
      if (sug) setCategoria(sug);
    }
  };

  const handleTrocarMetodo = (novoMetodo: PaymentMethod) => {
    setMetodoPagamento(novoMetodo);
    if (novoMetodo !== 'Cartão de Crédito' && modoParcela === 'parcelado') {
      setModoParcela('avista');
    }
    if (novoMetodo === 'Cartão de Crédito' && !cartaoNome && cartaoFavoritoNome) {
      setCartaoNome(cartaoFavoritoNome);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (salvando || valorNumerico <= 0) return;

    const descricaoFinal = local.trim() || categoria;
    const listaTags = tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('#') ? t : `#${t}`));

    if (
      transacaoEditando &&
      extrairGrupoCompraDaTransacao(transacaoEditando.tags) &&
      escopoEdicao !== 'unica' &&
      onEditarPorEscopo
    ) {
      await onEditarPorEscopo(transacaoEditando, escopoEdicao, {
        local: descricaoFinal,
        categoria,
        responsavel,
        valor: valorNumerico,
        data,
        cartaoNome: metodoPagamento === 'Cartão de Crédito' ? cartaoNome || null : null,
        tagsVisiveis: listaTags,
      });
    } else {
      await onSalvar({
        id: transacaoEditando?.id,
        tipo,
        responsavel,
        valor: valorNumerico,
        data,
        local: descricaoFinal,
        categoria,
        tags: listaTags,
        metodoPagamento,
        cartaoNome: metodoPagamento === 'Cartão de Crédito' ? cartaoNome || null : null,
        modoParcela: transacaoEditando ? 'avista' : modoParcela,
        parcelas,
        valorEhTotal,
      });
    }

    setSalvoOk(true);
    setTimeout(() => {
      setSalvoOk(false);
      onFechar();
    }, 350);
  };

  const irmasGrupo =
    transacaoEditando && extrairGrupoCompraDaTransacao(transacaoEditando.tags)
      ? obterParcelasDoGrupo(todasTransacoes, transacaoEditando)
      : [];
  const temGrupoParcelado = irmasGrupo.length > 1;

  const categorias = obterCategoriasPorTipo(tipo);
  const autoSugerida = !categoriaManual && Boolean(sugerirCategoriaPorDescricao(local, tipo));

  const valorParcelaPreview =
    modoParcela === 'parcelado' && valorEhTotal ? valorNumerico / parcelas : valorNumerico;
  const valorTotalPreview =
    modoParcela === 'parcelado' && valorEhTotal ? valorNumerico : valorNumerico * parcelas;

  const modosDisponiveis =
    tipo === 'despesa' && metodoPagamento === 'Cartão de Crédito'
      ? ([
          { value: 'avista', label: 'À vista' },
          { value: 'parcelado', label: 'Parcelado' },
          { value: 'recorrente', label: 'Recorrente' },
        ] as const)
      : ([
          { value: 'avista', label: 'À vista' },
          { value: 'recorrente', label: 'Recorrente' },
        ] as const);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onFechar}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-card border border-subtle w-full max-w-lg rounded-t-[28px] sm:rounded-[26px] p-5 md:p-6 space-y-4 shadow-2xl max-h-[93vh] overflow-y-auto"
      >
        {/* Alça mobile + cabeçalho */}
        <div className="flex flex-col items-center">
          <div className="w-9 h-1 rounded-full bg-track mb-3 sm:hidden" />
          <div className="w-full flex items-center justify-between">
            <h3 className="font-bold text-lg text-ink tracking-tight">
              {transacaoEditando ? 'Editar lançamento' : 'Novo lançamento'}
            </h3>
            <button
              type="button"
              onClick={onFechar}
              className="w-8 h-8 rounded-full bg-surface text-muted hover:text-ink flex items-center justify-center transition cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* TIPO PRINCIPAL (Despesa / Receita) + SECUNDÁRIOS COMPACTOS */}
        <div className="space-y-2">
          <SegmentedPill
            options={[
              { value: 'despesa' as TransactionType, label: 'Despesa' },
              { value: 'receita' as TransactionType, label: 'Receita' },
            ]}
            value={tipo === 'receita' ? 'receita' : tipo === 'despesa' ? 'despesa' : ('' as TransactionType)}
            onChange={(v) => handleTrocarTipo(v)}
          />

          <div className="flex items-center justify-center gap-1.5">
            {(
              [
                { id: 'poupanca', label: 'Guardar Poupança' },
                { id: 'resgate_poupanca', label: 'Resgatar' },
                { id: 'transferencia_interna', label: 'Neutro (⇄)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleTrocarTipo(opt.id)}
                className={`pressable px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                  tipo === opt.id
                    ? 'bg-ink'
                    : 'bg-surface text-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* VALOR EM DESTAQUE (ESTILO CONTROLADOR-DE-GASTOS) */}
          <div className="bg-surface rounded-[18px] px-4 py-3 text-center">
            <label className="text-[11px] text-muted font-semibold uppercase tracking-wider block">
              Valor
            </label>
            <div className="flex items-baseline justify-center gap-1.5 mt-1">
              <span className="text-lg font-bold text-faint">R$</span>
              <input
                type="text"
                inputMode="decimal"
                required
                autoFocus
                placeholder="0,00"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                className={`w-44 bg-transparent text-center text-3xl md:text-4xl font-bold tabular-nums tracking-tight focus:outline-none ${
                  tipo === 'receita'
                    ? 'text-positive'
                    : tipo === 'poupanca'
                    ? 'text-sky-accent'
                    : tipo === 'despesa'
                    ? 'text-accent'
                    : 'text-ink'
                }`}
              />
            </div>
          </div>

          {/* DESCRIÇÃO + DATA + PESSOA (SEM CASAL!) */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-7">
              <label className="text-[11px] text-muted font-semibold block mb-1">
                Descrição / Local
              </label>
              <input
                type="text"
                placeholder={
                  tipo === 'resgate_poupanca'
                    ? 'Motivo da retirada...'
                    : 'Ex: Mercado, Uber, Salário...'
                }
                value={local}
                onChange={(e) => handleChangeLocal(e.target.value)}
                className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="text-[11px] text-muted font-semibold block mb-1">Data</label>
              <input
                type="date"
                required
                value={data}
                onChange={(e) => setData(e.target.value)}
                className="field-input w-full px-3 py-2.5 text-sm font-semibold"
              />
            </div>
          </div>

          {/* QUEM (APENAS 2 PESSOAS) */}
          <div>
            <label className="text-[11px] text-muted font-semibold block mb-1.5">
              De quem é este lançamento?
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[pessoa1, pessoa2].map((p) => {
                const ativo = responsavel === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setResponsavel(p)}
                    className={`pressable py-2.5 px-3 rounded-[13px] text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      ativo
                        ? 'bg-ink shadow-xs'
                        : 'bg-surface text-muted hover:text-ink'
                    }`}
                  >
                    <User size={14} />
                    <span className="truncate">{p}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* CATEGORIAS EM CHIPS VISUAIS */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] text-muted font-semibold">Categoria</label>
              {autoSugerida && (
                <span className="text-[10.5px] text-positive font-semibold inline-flex items-center gap-1">
                  <Sparkles size={11} /> Sugerida automaticamente
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categorias.map((cat) => {
                const ativo = categoria === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategoria(cat);
                      setCategoriaManual(true);
                    }}
                    className={`pressable inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                      ativo
                        ? 'bg-ink'
                        : 'bg-surface text-ink hover:opacity-80'
                    }`}
                  >
                    <CategoryIcon categoria={cat} size={13} />
                    <span>{cat}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* FORMA DE PAGAMENTO */}
          <div>
            <label className="text-[11px] text-muted font-semibold block mb-1.5">
              {tipo === 'receita' ? 'Onde entrou?' : 'Forma de pagamento'}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'Pix/Débito', label: 'Pix / Débito', icon: Landmark },
                  ...(tipo === 'despesa'
                    ? [{ id: 'Cartão de Crédito' as PaymentMethod, label: 'Cartão', icon: CreditCardIcon }]
                    : []),
                  { id: 'Dinheiro', label: 'Dinheiro', icon: Banknote },
                ] as const
              ).map((m) => {
                const Icone = m.icon;
                const ativo = metodoPagamento === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleTrocarMetodo(m.id)}
                    className={`pressable py-2 px-2 rounded-[13px] text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      ativo ? 'bg-ink' : 'bg-surface text-muted hover:text-ink'
                    }`}
                  >
                    <Icone size={14} />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* SELEÇÃO DE CARTÃO (SE CARTÃO DE CRÉDITO) */}
          {tipo === 'despesa' && metodoPagamento === 'Cartão de Crédito' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-muted font-semibold">Qual cartão?</span>
                {onAbrirCartoes && (
                  <button
                    type="button"
                    onClick={onAbrirCartoes}
                    className="text-[11px] text-accent font-semibold hover:underline cursor-pointer"
                  >
                    + Gerenciar cartões
                  </button>
                )}
              </div>
              {cartoes.length === 0 ? (
                <p className="text-[11px] text-muted bg-surface rounded-xl px-3 py-2">
                  Nenhum cartão cadastrado ainda. Você pode salvar mesmo assim ou cadastrar seus cartões em{' '}
                  <strong>Gerenciar cartões</strong>.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {cartoes.map((c) => {
                    const sel = cartaoNome === c.nome;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCartaoNome(sel ? '' : c.nome)}
                        className={`pressable inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                          sel ? 'bg-ink' : 'bg-surface text-ink'
                        }`}
                      >
                        <CreditCardIcon size={13} />
                        <span>{c.nome}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ESCOPO DE EDIÇÃO PARA COMPRA PARCELADA EM GRUPO */}
          {transacaoEditando && temGrupoParcelado && (
            <div className="bg-surface rounded-[16px] p-3 space-y-2">
              <p className="text-[11px] font-semibold text-ink">
                Compra parcelada ({transacaoEditando.parcelaInfo} · {irmasGrupo.length} parcelas no
                grupo). Aplicar alterações em:
              </p>
              <SegmentedPill
                compact
                options={[
                  { value: 'unica' as EscopoParcela, label: 'Esta parcela' },
                  { value: 'seguintes' as EscopoParcela, label: 'Esta e seguintes' },
                  { value: 'todas' as EscopoParcela, label: 'Todas' },
                ]}
                value={escopoEdicao}
                onChange={setEscopoEdicao}
              />
            </div>
          )}

          {/* PARCELAMENTO / RECORRÊNCIA (SOMENTE NOVO LANÇAMENTO) */}
          {!transacaoEditando && (tipo === 'despesa' || tipo === 'receita') && (
            <div className="space-y-2.5">
              <SegmentedPill
                compact
                options={modosDisponiveis.map((m) => ({ value: m.value, label: m.label }))}
                value={modoParcela}
                onChange={(v) => setModoParcela(v as 'avista' | 'parcelado' | 'recorrente')}
              />

              {modoParcela !== 'avista' && (
                <div className="bg-surface rounded-[16px] p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink">
                      {modoParcela === 'recorrente'
                        ? 'Repetir por quantos meses?'
                        : 'Quantas parcelas?'}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setParcelas((n) => Math.max(2, n - 1))}
                        className="pressable w-8 h-8 rounded-full bg-card border border-subtle flex items-center justify-center text-ink cursor-pointer"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="text-sm font-bold tabular-nums w-10 text-center">
                        {parcelas}x
                      </span>
                      <button
                        type="button"
                        onClick={() => setParcelas((n) => Math.min(24, n + 1))}
                        className="pressable w-8 h-8 rounded-full bg-card border border-subtle flex items-center justify-center text-ink cursor-pointer"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>

                  {modoParcela === 'parcelado' && (
                    <SegmentedPill
                      compact
                      options={[
                        { value: 'total', label: 'Valor total' },
                        { value: 'parcela', label: 'Valor da parcela' },
                      ]}
                      value={valorEhTotal ? 'total' : 'parcela'}
                      onChange={(v) => setValorEhTotal(v === 'total')}
                    />
                  )}

                  <p className="text-[11.5px] text-muted">
                    {valorNumerico <= 0
                      ? 'Digite o valor acima para ver o resumo.'
                      : modoParcela === 'recorrente'
                      ? `${formatarMoeda(valorNumerico)}/mês durante ${parcelas} meses · total ${formatarMoeda(
                          valorNumerico * parcelas
                        )}`
                      : `${parcelas}x de ${formatarMoeda(valorParcelaPreview)} · total ${formatarMoeda(
                          valorTotalPreview
                        )}`}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* TAGS OPCIONAIS (RECOLHÍVEL PARA MANTER SIMPLES) */}
          <div>
            {!mostrarTags ? (
              <button
                type="button"
                onClick={() => setMostrarTags(true)}
                className="text-xs text-muted hover:text-ink inline-flex items-center gap-1.5 font-medium cursor-pointer"
              >
                <Tag size={12} /> + Adicionar tags (opcional)
              </button>
            ) : (
              <div>
                <label className="text-[11px] text-muted font-semibold block mb-1">
                  Tags separadas por vírgula
                </label>
                <input
                  type="text"
                  placeholder="Ex: ifood, casamento, fds"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  className="field-input w-full px-3.5 py-2 text-xs font-medium"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={salvando || valorNumerico <= 0}
            className={`pressable w-full py-3.5 rounded-full text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-40 ${
              salvoOk ? 'bg-[var(--positive)] text-white' : 'bg-ink hover:opacity-90'
            }`}
          >
            {salvoOk ? (
              <>
                <Check size={17} /> Salvo!
              </>
            ) : salvando ? (
              'Salvando...'
            ) : transacaoEditando ? (
              'Salvar alterações'
            ) : modoParcela === 'parcelado' ? (
              `Adicionar em ${parcelas}x`
            ) : modoParcela === 'recorrente' ? (
              `Adicionar recorrente (${parcelas} meses)`
            ) : tipo === 'receita' ? (
              'Adicionar receita'
            ) : tipo === 'poupanca' ? (
              'Guardar na poupança'
            ) : tipo === 'resgate_poupanca' ? (
              'Registrar resgate'
            ) : tipo === 'transferencia_interna' ? (
              'Registrar movimentação neutra'
            ) : (
              'Adicionar despesa'
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
