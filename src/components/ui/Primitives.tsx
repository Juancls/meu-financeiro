import React from 'react';
import {
  Utensils,
  Gamepad2,
  Car,
  Receipt,
  Home,
  ShoppingBag,
  HeartPulse,
  CircleDot,
  Briefcase,
  Laptop,
  TrendingUp,
  ArrowDownLeft,
  PiggyBank,
  ArrowLeftRight,
  CreditCard,
} from 'lucide-react';
import { separarMoeda } from '../../types';

export function SoftCard({
  children,
  className = '',
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`bg-card rounded-[20px] p-4 md:p-5 border border-subtle ${
        onClick ? 'cursor-pointer pressable' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function AmountDisplay({
  value,
  size = 'lg',
  className = '',
  prefix = '',
}: {
  value: number;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  prefix?: string;
}) {
  const { inteiro, centavos } = separarMoeda(Math.abs(value));
  const sinal = value < 0 ? '−' : prefix;

  const sizeClass =
    size === 'xl'
      ? 'text-3xl md:text-4xl font-bold tracking-tight'
      : size === 'lg'
      ? 'text-2xl md:text-3xl font-bold tracking-tight'
      : size === 'md'
      ? 'text-base md:text-lg font-bold'
      : 'text-sm font-semibold';

  return (
    <span className={`tabular-nums inline-flex items-baseline ${sizeClass} ${className}`}>
      <span>
        {sinal}
        {inteiro}
      </span>
      {centavos && <span className="text-faint font-medium text-[0.78em]">{centavos}</span>}
    </span>
  );
}

export function Pill({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'positive' | 'accent' | 'sky' | 'amber' | 'ink';
  className?: string;
}) {
  const toneClass =
    tone === 'positive'
      ? 'bg-positive-soft'
      : tone === 'accent'
      ? 'bg-accent-soft'
      : tone === 'sky'
      ? 'bg-sky-soft'
      : tone === 'amber'
      ? 'bg-amber-soft'
      : tone === 'ink'
      ? 'bg-ink'
      : 'bg-surface text-muted';

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold ${toneClass} ${className}`}
    >
      {children}
    </span>
  );
}

export function SegmentedPill<T extends string>({
  options,
  value,
  onChange,
  className = '',
  compact = false,
}: {
  options: Array<{ value: T; label: string; badge?: number }>;
  value: T;
  onChange: (val: T) => void;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`bg-track p-1 rounded-[13px] grid gap-1 ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const ativo = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`pressable rounded-[10px] ${
              compact ? 'py-1.5 text-xs' : 'py-2 text-xs md:text-[13px]'
            } px-2 font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 truncate ${
              ativo
                ? 'bg-card text-ink shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            <span className="truncate">{opt.label}</span>
            {opt.badge ? (
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                  ativo ? 'bg-accent-soft' : 'bg-surface text-muted'
                }`}
              >
                {opt.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function ProgressBar({
  ratio,
  tone = 'ink',
  height = 6,
}: {
  ratio: number;
  tone?: 'ink' | 'positive' | 'accent' | 'sky' | 'amber';
  height?: number;
}) {
  const clamped = Math.max(0, Math.min(100, ratio * 100));
  const barColor =
    tone === 'positive'
      ? 'var(--positive)'
      : tone === 'accent'
      ? 'var(--accent)'
      : tone === 'sky'
      ? 'var(--sky)'
      : tone === 'amber'
      ? 'var(--amber)'
      : 'var(--ink)';

  return (
    <div
      className="w-full bg-track rounded-full overflow-hidden"
      style={{ height: `${height}px` }}
    >
      <div
        className="h-full rounded-full transition-all duration-500 ease-out"
        style={{ width: `${clamped}%`, backgroundColor: barColor }}
      />
    </div>
  );
}

export function CategoryIcon({
  categoria,
  size = 16,
  className = '',
}: {
  categoria: string;
  size?: number;
  className?: string;
}) {
  switch (categoria) {
    case 'Comida':
      return <Utensils size={size} className={className} />;
    case 'Lazer':
      return <Gamepad2 size={size} className={className} />;
    case 'Transporte':
      return <Car size={size} className={className} />;
    case 'Contas Fixas':
      return <Receipt size={size} className={className} />;
    case 'Casa/Casamento':
    case 'Casamento / Casa':
    case 'Compra para Casa / Enxoval':
      return <Home size={size} className={className} />;
    case 'Compras':
      return <ShoppingBag size={size} className={className} />;
    case 'Saúde':
      return <HeartPulse size={size} className={className} />;
    case 'Salário':
      return <Briefcase size={size} className={className} />;
    case 'Freelance':
      return <Laptop size={size} className={className} />;
    case 'Rendimentos':
    case 'Investimentos':
      return <TrendingUp size={size} className={className} />;
    case 'Reembolso/Pix':
      return <ArrowDownLeft size={size} className={className} />;
    case 'Reserva de Emergência':
    case 'Reserva do Casal':
    case 'Meta Pessoal':
      return <PiggyBank size={size} className={className} />;
    case 'Transferência entre Contas':
    case 'Movimentação Interna':
    case 'Pagamento de Fatura Própria':
      return <ArrowLeftRight size={size} className={className} />;
    case 'Cartão (não detalhado)':
      return <CreditCard size={size} className={className} />;
    default:
      return <CircleDot size={size} className={className} />;
  }
}

export function EmptyState({
  icon,
  title,
  subtitle,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="bg-card border border-subtle rounded-[20px] py-10 px-6 text-center flex flex-col items-center justify-center gap-2">
      <div className="w-11 h-11 rounded-2xl bg-surface flex items-center justify-center text-muted mb-1">
        {icon}
      </div>
      <p className="text-sm font-semibold text-ink">{title}</p>
      {subtitle && <p className="text-xs text-muted max-w-sm">{subtitle}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
