import type { Timestamp } from 'firebase/firestore';

const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const WEEKDAY_INITIALS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

const DAY_MS = 86_400_000;

export function tsToDate(ts: Timestamp | null | undefined): Date | null {
  if (!ts || typeof ts.toDate !== 'function') return null;
  return ts.toDate();
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Fecha local en formato YYYY-MM-DD */
export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

/** Días naturales completos entre dos fechas (sin efecto del horario de verano). */
export function daysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / DAY_MS);
}

export interface RelationshipBreakdown {
  years: number;
  months: number;
  weeks: number;
  days: number;
  totalDays: number;
  totalWeeks: number;
  totalMonths: number;
}

export function relationshipBreakdown(from: Date, to: Date): RelationshipBreakdown {
  let years = to.getFullYear() - from.getFullYear();
  let months = to.getMonth() - from.getMonth();
  let days = to.getDate() - from.getDate();
  if (days < 0) {
    months -= 1;
    const prevMonth = to.getMonth() === 0 ? 11 : to.getMonth() - 1;
    const prevYear = to.getMonth() === 0 ? to.getFullYear() - 1 : to.getFullYear();
    days += daysInMonth(prevYear, prevMonth);
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const totalDays = Math.max(0, daysBetween(from, to));
  if (years < 0) {
    return { years: 0, months: 0, weeks: 0, days: 0, totalDays: 0, totalWeeks: 0, totalMonths: 0 };
  }
  return {
    years,
    months,
    weeks: Math.floor(days / 7),
    days: days % 7,
    totalDays,
    totalWeeks: Math.floor(totalDays / 7),
    totalMonths: years * 12 + months,
  };
}

export function nextAnniversary(from: Date, now: Date): { date: Date; daysLeft: number; years: number } {
  const today = startOfDay(now);
  let year = today.getFullYear();
  let candidate = new Date(year, from.getMonth(), from.getDate());
  if (candidate < today) {
    year += 1;
    candidate = new Date(year, from.getMonth(), from.getDate());
  }
  return { date: candidate, daysLeft: daysBetween(today, candidate), years: year - from.getFullYear() };
}

export function formatLongDate(d: Date): string {
  return `${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`;
}

export function formatDayMonth(d: Date): string {
  return `${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}

export function formatShortDate(d: Date): string {
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

export function monthLabel(d: Date): string {
  const name = MONTHS[d.getMonth()];
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${d.getFullYear()}`;
}

export function formatTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatRelative(d: Date | null, now: Date = new Date()): string {
  if (!d) return 'Justo ahora';
  const diff = Math.max(0, now.getTime() - d.getTime());
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'Justo ahora';
  if (min < 60) return `Hace ${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 24 && daysBetween(d, now) === 0) return `Hace ${hours} h`;
  const days = daysBetween(d, now);
  if (days <= 1) return `Ayer, ${formatTime(d)}`;
  if (days < 7) return `Hace ${days} días`;
  return formatShortDate(d);
}
