import React, { useEffect, useRef, useState } from 'react';
import { X, CreditCard as CreditCardIcon, Sparkles, User, Check, Plus } from 'lucide-react';
import {
  type CreditCard,
  type Transaction,
  CATEGORIAS_DESPESA,
  formatarMoeda,
  obterDataHojeLocal,
} from '../types';
import {
  type LearnedRule,
  defaultRulesRepository,
  learnFromConfirmedImport,
  suggestCategoryForText,
} from '../lib/categorization';
import {
  CHIPS_PARCELAS_CREDITO,
  MAX_PARCELAS_CREDITO,
  type ModoValorCompra,
  gerarLancamentosCompraCredito,
  validarValorCompraPositivoCents,
} from '../lib/creditPurchases';
import { splitCents, toReais } from '../lib/money';
import { CategoryIcon, SegmentedPill } from './ui/Primitives';

interface ModalCompraCreditoProps {
  aberto: boolean;
  onFechar: () => void;
  contaId: string;
  pessoa1: string;
  pessoa2: string;
  filtroPessoaGlobal: string;
  cartoes: CreditCard[];
  salvando: boolean;
  onAbrirCartoes: () => void;
  onSalvar: (lancamentos: Transaction[]) => Promise<void>;
}

export function ModalCompraCredito({
  aberto,
  onFechar,
  contaId,
  pessoa1,
  pessoa2,
  filtroPessoaGlobal,
  cartoes,
  salvando,
  onAbrirCartoes,
  onSalvar,
}: ModalCompraCreditoProps) {
  const descRef = useRef<HTMLInputElement | null>(null);

  const [descricao, setDescricao] = useState('');
  const [valorTexto, setValorTexto] = useState('');
  const [modoValor, setModoValor] = useState<ModoValorCompra>('total');
  const [parcelas, setParcelas] = useState<number>(1);
  const [parcelasTexto, setParcelasTexto] = useState('1');
  const [dataCompra, setDataCompra] = useState(() => obterDataHojeLocal());
  const [cartaoId, setCartaoId] = useState('');
  const [responsavel, setResponsavel] = useState(pessoa1);
  const [categoria, setCategoria] = useState(CATEGORIAS_DESPESA[0]);
  const [categoriaManual, setCategoriaManual] = useState(false);
  const [motivoSugestao, setMotivoSugestao] = useState<string | null>(null);
  const [sugestaoOpcional, setSugestaoOpcional] = useState<string | null>(null);
  const [regrasAprendidas, setRegrasAprendidas] = useState<LearnedRule[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const cartaoPadrao = cartoes.find((c) => c.favorito) ?? cartoes[0] ?? null;

  useEffect(() => {
    if (!aberto) return;
    const cardInit = cartaoPadrao;
    setDescricao('');
    setValorTexto('');
    setModoValor('total');
    setParcelas(1);
    setParcelasTexto('1');
    setDataCompra(obterDataHojeLocal());
    setCartaoId(cardInit?.id ?? '');
    const respCard = cardInit?.responsavel;
    const respFiltro =
      filtroPessoaGlobal === pessoa1 || filtroPessoaGlobal === pessoa2
        ? filtroPessoaGlobal
        : null;
    setResponsavel(
      respCard === pessoa1 || respCard === pessoa2
        ? respCard
        : respFiltro ?? pessoa1
    );
    setCategoria(CATEGORIAS_DESPESA[0]);
    setCategoriaManual(false);
    setMotivoSugestao(null);
    setSugestaoOpcional(null);
    setErro(null);
    setFeedback(null);
    void defaultRulesRepository.list().then(setRegrasAprendidas);
  }, [aberto, cartaoPadrao, filtroPessoaGlobal, pessoa1, pessoa2]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 2600);
    return () => clearTimeout(t);
  }, [feedback]);

  if (!aberto) return null;

  const cartaoSelecionado =
    cartoes.find((c) => c.id === cartaoId) ?? cartaoPadrao ?? null;

  const handleChangeDescricao = (novo: string) => {
    setDescricao(novo);
    setErro(null);
    if (!categoriaManual) {
      const sug = suggestCategoryForText(novo, 'despesa', regrasAprendidas);
      if (sug.category) {
        setCategoria(sug.category);
        setMotivoSugestao(sug.reason);
        setSugestaoOpcional(null);
      } else if (sug.suggestedCategory) {
        setMotivoSugestao(sug.reason);
        setSugestaoOpcional(sug.suggestedCategory);
      } else {
        setMotivoSugestao(null);
        setSugestaoOpcional(null);
      }
    }
  };

  const selecionarCartao = (card: CreditCard) => {
    setCartaoId(card.id);
    if (card.responsavel === pessoa1 || card.responsavel === pessoa2) {
      setResponsavel(card.responsavel);
    }
  };

  const handleSelecionarParcelas = (n: number) => {
    const clamped = Math.max(1, Math.min(MAX_PARCELAS_CREDITO, n));
    setParcelas(clamped);
    setParcelasTexto(String(clamped));
  };

  const handleChangeParcelasLivre = (texto: string) => {
    setParcelasTexto(texto);
    const num = parseInt(texto, 10);
    if (!Number.isNaN(num) && num >= 1 && num <= MAX_PARCELAS_CREDITO) {
      setParcelas(num);
    }
  };

  // Resumo ao vivo em centavos inteiros
  const valorCentsPreview = validarValorCompraPositivoCents(valorTexto);
  const resumoParcelas = (() => {
    if (!valorCentsPreview.ok) return null;
    const cents = valorCentsPreview.valor;
    if (parcelas <= 1) {
      return `À vista: ${formatarMoeda(toReais(cents))}`;
    }
    if (modoValor === 'parcela') {
      return `${parcelas}x de ${formatarMoeda(toReais(cents))} · total ${formatarMoeda(
        toReais(cents * parcelas)
      )}`;
    }
    const partes = splitCents(cents, parcelas);
    const primeira = partes[0];
    const ultima = partes[partes.length - 1];
    if (primeira === ultima) {
      return `${parcelas}x de ${formatarMoeda(toReais(primeira))} · total ${formatarMoeda(
        toReais(cents)
      )}`;
    }
    const qtdMaior = partes.filter((p) => p === primeira).length;
    const qtdMenor = parcelas - qtdMaior;
    return `${qtdMaior}x ${formatarMoeda(toReais(primeira))} + ${qtdMenor}x ${formatarMoeda(
      toReais(ultima)
    )} · total ${formatarMoeda(toReais(cents))}`;
  })();

  const submeter = async (adicionarOutra: boolean) => {
    if (salvando) return;
    const parcelasFinal = parseInt(parcelasTexto, 10);
    if (Number.isNaN(parcelasFinal) || parcelasFinal < 1 || parcelasFinal > MAX_PARCELAS_CREDITO) {
      setErro(`Informe um número de parcelas entre 1 e ${MAX_PARCELAS_CREDITO}.`);
      return;
    }

    const res = gerarLancamentosCompraCredito(
      {
        descricao,
        valorTexto,
        modoValor,
        parcelas: parcelasFinal,
        dataCompra,
        cartaoNome: cartaoSelecionado?.nome ?? '',
        cartaoId: cartaoSelecionado?.id,
        responsavel,
        categoria,
      },
      { contaId }
    );

    if (!res.ok) {
      setErro(res.erro);
      return;
    }

    setErro(null);
    await onSalvar(res.valor);

    const atualizadas = await learnFromConfirmedImport(
      [
        {
          rawDescription: descricao,
          type: 'despesa',
          category: categoria,
          reviewed: true,
        },
      ],
      defaultRulesRepository
    );
    setRegrasAprendidas(atualizadas);

    if (adicionarOutra) {
      // Mantém cartão, pessoa e data; limpa descrição e valor
      const qtd = res.valor.length;
      setFeedback(
        qtd > 1
          ? `"${descricao.trim()}" salva em ${qtd}x! Pode lançar a próxima.`
          : `"${descricao.trim()}" salva! Pode lançar a próxima.`
      );
      setDescricao('');
      setValorTexto('');
      setParcelas(1);
      setParcelasTexto('1');
      setCategoriaManual(false);
      setMotivoSugestao(null);
      setSugestaoOpcional(null);
      requestAnimationFrame(() => descRef.current?.focus());
    } else {
      onFechar();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submeter(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onFechar}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-card border border-subtle w-full max-w-md rounded-t-[28px] sm:rounded-[24px] p-5 md:p-6 space-y-4 shadow-2xl max-h-[94vh] overflow-y-auto"
      >
        <div className="flex flex-col items-center">
          <div className="w-9 h-1 rounded-full bg-track mb-3 sm:hidden" />
          <div className="w-full flex items-center justify-between">
            <div>
              <h3 className="font-bold text-base text-ink flex items-center gap-2">
                <CreditCardIcon size={17} className="text-accent" /> Compra no crédito
              </h3>
              {cartoes.length === 1 && cartaoSelecionado && (
                <p className="text-[11px] text-muted">
                  Cartão: <strong className="text-ink">{cartaoSelecionado.nome}</strong>
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onFechar}
              className="w-8 h-8 rounded-full bg-surface text-muted hover:text-ink flex items-center justify-center cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {cartoes.length === 0 ? (
          <div className="bg-surface rounded-[18px] p-4 space-y-3 text-center">
            <p className="text-xs text-muted">
              Você ainda não cadastrou nenhum cartão de crédito. Cadastre um cartão para lançar
              compras e conferir sua fatura.
            </p>
            <button
              type="button"
              onClick={() => {
                onFechar();
                onAbrirCartoes();
              }}
              className="pressable inline-flex items-center gap-1.5 bg-ink px-4 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
            >
              <Plus size={14} /> Cadastrar cartão
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {feedback && (
              <div className="bg-positive-soft rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-1.5">
                <Check size={14} className="shrink-0" />
                <span>{feedback}</span>
              </div>
            )}

            {/* 1. DESCRIÇÃO */}
            <div>
              <label className="text-[11px] text-muted font-semibold block mb-1">
                Descrição
              </label>
              <input
                ref={descRef}
                type="text"
                autoFocus
                required
                placeholder="Ex: Mercado, Farmácia, Shopee..."
                value={descricao}
                onChange={(e) => handleChangeDescricao(e.target.value)}
                className="field-input w-full px-3.5 py-2.5 text-sm font-semibold"
              />
            </div>

            {/* 2. VALOR + SELETOR TOTAL / PARCELA */}
            <div className="bg-surface rounded-[16px] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] text-muted font-semibold">Valor (R$)</label>
                <SegmentedPill
                  compact
                  className="w-56"
                  options={[
                    { value: 'total' as ModoValorCompra, label: 'Valor total' },
                    { value: 'parcela' as ModoValorCompra, label: 'Valor da parcela' },
                  ]}
                  value={modoValor}
                  onChange={setModoValor}
                />
              </div>
              <div className="flex items-baseline gap-1.5 bg-card border border-subtle rounded-xl px-3 py-2">
                <span className="text-sm font-bold text-faint">R$</span>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="0,00"
                  value={valorTexto}
                  onChange={(e) => {
                    setValorTexto(e.target.value);
                    setErro(null);
                  }}
                  className="w-full bg-transparent text-xl font-bold tabular-nums text-ink focus:outline-none"
                />
              </div>
              {resumoParcelas && (
                <p className="text-[11px] text-muted tabular-nums">{resumoParcelas}</p>
              )}
            </div>

            {/* 3. PARCELAS (1x a 48x: chips + campo livre) */}
            <div className="space-y-1.5">
              <label className="text-[11px] text-muted font-semibold block">Parcelas</label>
              <div className="flex flex-wrap items-center gap-1.5">
                {CHIPS_PARCELAS_CREDITO.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => handleSelecionarParcelas(n)}
                    className={`pressable px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                      parcelas === n ? 'bg-ink' : 'bg-surface text-ink'
                    }`}
                  >
                    {n}x
                  </button>
                ))}
                <div className="flex items-center gap-1 bg-surface rounded-full px-2.5 py-1">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_PARCELAS_CREDITO}
                    aria-label="Número de parcelas"
                    value={parcelasTexto}
                    onChange={(e) => handleChangeParcelasLivre(e.target.value)}
                    className="w-10 bg-transparent text-xs font-bold text-ink text-center tabular-nums focus:outline-none"
                  />
                  <span className="text-[11px] text-muted">x</span>
                </div>
              </div>
            </div>

            {/* 4. DATA DA COMPRA */}
            <div>
              <label className="text-[11px] text-muted font-semibold block mb-1">
                Data da compra
              </label>
              <input
                type="date"
                required
                value={dataCompra}
                onChange={(e) => setDataCompra(e.target.value)}
                className="field-input w-full px-3 py-2 text-sm font-semibold"
              />
            </div>

            {/* 5. CARTÃO (escondido se houver só 1) */}
            {cartoes.length > 1 && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-muted font-semibold">Cartão</label>
                  <button
                    type="button"
                    onClick={() => {
                      onFechar();
                      onAbrirCartoes();
                    }}
                    className="text-[11px] text-accent font-semibold hover:underline cursor-pointer"
                  >
                    Gerenciar
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {cartoes.map((c) => {
                    const ativo = cartaoSelecionado?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => selecionarCartao(c)}
                        className={`pressable inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                          ativo ? 'bg-ink' : 'bg-surface text-ink'
                        }`}
                      >
                        <CreditCardIcon size={12} />
                        <span>{c.nome}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 6. PESSOA */}
            <div>
              <label className="text-[11px] text-muted font-semibold block mb-1">Pessoa</label>
              <div className="grid grid-cols-2 gap-2">
                {[pessoa1, pessoa2].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setResponsavel(p)}
                    className={`pressable py-2 px-3 rounded-[12px] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      responsavel === p ? 'bg-ink' : 'bg-surface text-muted hover:text-ink'
                    }`}
                  >
                    <User size={13} />
                    <span className="truncate">{p}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* 7. CATEGORIA */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-[11px] text-muted font-semibold">Categoria</label>
                {motivoSugestao && !categoriaManual && (
                  <span className="text-[10.5px] text-positive font-semibold inline-flex items-center gap-1 truncate">
                    <Sparkles size={11} className="shrink-0" /> {motivoSugestao}
                  </span>
                )}
              </div>
              {sugestaoOpcional && !categoriaManual && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoria(sugestaoOpcional);
                    setCategoriaManual(true);
                    setSugestaoOpcional(null);
                  }}
                  className="mb-1.5 text-[11px] font-semibold bg-amber-soft px-2.5 py-1 rounded-full cursor-pointer"
                >
                  Aplicar sugestão: {sugestaoOpcional}
                </button>
              )}
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIAS_DESPESA.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategoria(cat);
                      setCategoriaManual(true);
                      setMotivoSugestao(null);
                      setSugestaoOpcional(null);
                    }}
                    className={`pressable inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                      categoria === cat ? 'bg-ink' : 'bg-surface text-ink hover:opacity-80'
                    }`}
                  >
                    <CategoryIcon categoria={cat} size={12} />
                    <span>{cat}</span>
                  </button>
                ))}
              </div>
            </div>

            {erro && <p className="text-xs text-accent font-semibold">{erro}</p>}

            {/* BOTÕES: SALVAR | SALVAR E ADICIONAR OUTRA */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="submit"
                disabled={salvando}
                className="pressable py-3 rounded-full bg-ink hover:opacity-90 disabled:opacity-40 text-xs font-semibold cursor-pointer"
              >
                {salvando ? 'Salvando...' : 'Salvar'}
              </button>
              <button
                type="button"
                disabled={salvando}
                onClick={() => submeter(true)}
                className="pressable py-3 rounded-full bg-surface border border-strong text-ink hover:opacity-85 disabled:opacity-40 text-xs font-semibold cursor-pointer"
              >
                Salvar e adicionar outra
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
