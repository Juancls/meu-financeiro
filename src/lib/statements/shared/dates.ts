/**
 * Parsing e validação de datas brasileiras para ISO (`AAAA-MM-DD`).
 */

export interface ParseDateBROptions {
  referenceYear: number;
  periodStart?: string; // AAAA-MM-DD
  periodEnd?: string; // AAAA-MM-DD
}

const MESES_PT: Record<string, number> = {
  jan: 1,
  janeiro: 1,
  fev: 2,
  fevereiro: 2,
  mar: 3,
  marco: 3,
  abr: 4,
  abril: 4,
  mai: 5,
  maio: 5,
  jun: 6,
  junho: 6,
  jul: 7,
  julho: 7,
  ago: 8,
  agosto: 8,
  set: 9,
  setembro: 9,
  out: 10,
  outubro: 10,
  nov: 11,
  novembro: 11,
  dez: 12,
  dezembro: 12,
};

function normalizar(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) {
    return false;
  }
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

export function formatISODate(year: number, month: number, day: number): string | null {
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function isValidISODate(iso: string): boolean {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  return isValidCalendarDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

function inferYear(month: number, day: number, opts: ParseDateBROptions): number {
  const { referenceYear, periodStart, periodEnd } = opts;

  if (periodStart && periodEnd && isValidISODate(periodStart) && isValidISODate(periodEnd)) {
    const startYear = Number(periodStart.slice(0, 4));
    const endYear = Number(periodEnd.slice(0, 4));

    if (startYear === endYear) {
      return startYear;
    }

    // Período cruza a virada do ano (ex.: 15/12/2025 a 14/01/2026)
    const candidateStart = formatISODate(startYear, month, day);
    if (candidateStart && candidateStart >= periodStart && candidateStart <= periodEnd) {
      return startYear;
    }
    const candidateEnd = formatISODate(endYear, month, day);
    if (candidateEnd && candidateEnd >= periodStart && candidateEnd <= periodEnd) {
      return endYear;
    }

    // Se ainda cair fora por 1-2 dias de compensação: meses finais vão para startYear, iniciais para endYear
    return month >= 7 ? startYear : endYear;
  }

  return referenceYear;
}

/**
 * Converte data em formato brasileiro para ISO (`AAAA-MM-DD`).
 * Formatos aceitos:
 * - `dd/mm/aaaa` (ex.: `03/12/2026`)
 * - `dd/mm/aa` (ex.: `03/12/26`)
 * - `dd/mm` (infere o ano pelo período ou `referenceYear`)
 * - `dd mmm aaaa` e `dd de mmmm de aaaa` (ex.: `03 dez 2026`, `5 de Outubro de 2026`)
 * - `dd/mmm` e `dd mmm` (ex.: `03/dez`, `03 dez`)
 * - `aaaa-mm-dd` (ISO já válido)
 */
export function parseDateBR(text: string, opts: ParseDateBROptions): string | null {
  if (typeof text !== 'string') return null;
  const cleaned = text.replace(/\u00a0/g, ' ').trim();
  if (!cleaned) return null;
  const norm = normalizar(cleaned);

  // 1. ISO: AAAA-MM-DD
  const mIso = norm.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (mIso) {
    return formatISODate(Number(mIso[1]), Number(mIso[2]), Number(mIso[3]));
  }

  // 2. dd/mm/aaaa
  const mFull = norm.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mFull) {
    return formatISODate(Number(mFull[3]), Number(mFull[2]), Number(mFull[1]));
  }

  // 3. dd/mm/aa
  const mShortYear = norm.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if (mShortYear) {
    const yy = Number(mShortYear[3]);
    const year = yy >= 70 ? 1900 + yy : 2000 + yy;
    return formatISODate(year, Number(mShortYear[2]), Number(mShortYear[1]));
  }

  // 4. dd/mm (sem ano)
  const mDayMonth = norm.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (mDayMonth) {
    const day = Number(mDayMonth[1]);
    const month = Number(mDayMonth[2]);
    const year = inferYear(month, day, opts);
    return formatISODate(year, month, day);
  }

  // 5. dd [de] mmm(m) [de] aaaa  (ex.: "03 dez 2026", "5 de Outubro de 2026", "03/dez/2026")
  const mMonthNameFull = norm.match(
    /^(\d{1,2})(?:\s+de\s+|\s+|\/)([a-z]{3,9})\.?(?:\s+de\s+|\s+|\/)(\d{4})$/
  );
  if (mMonthNameFull) {
    const month = MESES_PT[mMonthNameFull[2]];
    if (!month) return null;
    return formatISODate(Number(mMonthNameFull[3]), month, Number(mMonthNameFull[1]));
  }

  // 6. dd/mmm ou dd mmm (sem ano)
  const mMonthNameShort = norm.match(/^(\d{1,2})(?:\/|\s+(?:de\s+)?)([a-z]{3,9})\.?$/);
  if (mMonthNameShort) {
    const month = MESES_PT[mMonthNameShort[2]];
    if (!month) return null;
    const day = Number(mMonthNameShort[1]);
    const year = inferYear(month, day, opts);
    return formatISODate(year, month, day);
  }

  return null;
}
