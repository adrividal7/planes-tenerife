import { EventCategory, TenerifeZone } from '../types';

export const CATEGORY_META: Record<
  EventCategory,
  { label: string; shortLabel: string; discipline: string; toneClass: string }
> = {
  comedia: {
    label: 'Comedia y Humor',
    shortLabel: 'Comedia',
    discipline: 'Comedia',
    toneClass: 'border-[#161614]/20 text-[#161614]',
  },
  musica: {
    label: 'Música y Conciertos',
    shortLabel: 'Música',
    discipline: 'Música',
    toneClass: 'border-[#161614]/20 text-[#161614]',
  },
  teatro: {
    label: 'Teatro y Escénicas',
    shortLabel: 'Teatro',
    discipline: 'Escénicas',
    toneClass: 'border-[#161614]/20 text-[#161614]',
  },
  festivales: {
    label: 'Festivales',
    shortLabel: 'Festivales',
    discipline: 'Festivales',
    toneClass: 'border-[#161614]/20 text-[#161614]',
  },
  'cine-cultura': {
    label: 'Cine y Cultura',
    shortLabel: 'Cultura',
    discipline: 'Cultura',
    toneClass: 'border-[#161614]/20 text-[#161614]',
  },
  experiencias: {
    label: 'Experiencias y Gastro',
    shortLabel: 'Experiencias',
    discipline: 'Experiencias',
    toneClass: 'border-[#161614]/20 text-[#161614]',
  },
  familia: {
    label: 'Plan en Familia',
    shortLabel: 'Familia',
    discipline: 'Familia',
    toneClass: 'border-[#161614]/20 text-[#161614]',
  },
};

export const ZONE_LABELS: Record<TenerifeZone, string> = {
  'area-metro': 'SC · La Laguna',
  norte: 'Norte',
  sur: 'Sur',
  isla: 'Tenerife',
};

const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const WEEKDAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function getDaysFromToday(iso: string): number {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = parseLocalDate(iso);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export function formatCardDate(iso: string): { day: string; month: string; weekday: string; year: number } {
  const d = parseLocalDate(iso);
  return {
    day: String(d.getDate()).padStart(2, '0'),
    month: MONTHS_SHORT[d.getMonth()],
    weekday: WEEKDAYS_SHORT[d.getDay()],
    year: d.getFullYear(),
  };
}

export function formatRelativeCountdown(iso: string): string {
  const diff = getDaysFromToday(iso);
  if (diff < 0) return 'En curso';
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  if (diff <= 7) return `En ${diff} días`;
  if (diff < 30) return `En ${Math.round(diff / 7)} semanas`;
  const months = Math.round(diff / 30);
  return months === 1 ? 'En 1 mes' : `En ${months} meses`;
}

export function formatFullDate(iso: string, endIso?: string): string {
  const startD = parseLocalDate(iso);
  const opts: Intl.DateTimeFormatOptions = {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  };
  const startStr = startD.toLocaleDateString('es-ES', opts);
  const cap = startStr.charAt(0).toUpperCase() + startStr.slice(1);
  if (endIso && endIso !== iso) {
    const endD = parseLocalDate(endIso);
    const sameYear = startD.getFullYear() === endD.getFullYear();
    const endStr = endD.toLocaleDateString('es-ES', {
      day: 'numeric',
      month: 'long',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
    return `Del ${cap} al ${endStr}`;
  }
  return cap;
}

export type TimeWindowId = 'all' | 'today' | 'tomorrow' | 'weekend' | 'week' | 'month' | 'future';

export function isToday(iso: string): boolean {
  return getDaysFromToday(iso) === 0;
}

export function isTomorrow(iso: string): boolean {
  return getDaysFromToday(iso) === 1;
}

/**
 * Devuelve el rango [offsetInicio, offsetFin] en días desde hoy para el fin de semana en curso.
 */
export function getThisWeekendOffsets(): [number, number] {
  const now = new Date();
  const todayDow = now.getDay(); // 0=Dom, 1=Lun, ..., 5=Vie, 6=Sáb
  if (todayDow === 0) return [0, 0]; // Domingo: hoy domingo
  if (todayDow === 6) return [0, 1]; // Sábado: sábado y domingo
  return [5 - todayDow, 7 - todayDow]; // Lunes-Viernes: viernes a domingo de esta semana
}

/**
 * Comprueba si un evento (de 1 día o de varios días startDate -> endDate) coincide con la ventana temporal.
 * Así los eventos multi-día (obras, festivales, exposiciones, mercados) NO desaparecen al filtrar por Hoy/Mañana/Finde.
 */
export function matchesTimeWindow(
  startIso: string,
  endIso: string | undefined,
  window: TimeWindowId
): boolean {
  if (window === 'all') return true;
  const startDiff = getDaysFromToday(startIso);
  const effectiveEnd = endIso && endIso >= startIso ? endIso : startIso;
  const endDiff = getDaysFromToday(effectiveEnd);

  if (window === 'today') {
    return startDiff <= 0 && endDiff >= 0;
  }
  if (window === 'tomorrow') {
    return startDiff <= 1 && endDiff >= 1;
  }
  if (window === 'weekend') {
    const [wkStart, wkEnd] = getThisWeekendOffsets();
    return startDiff <= wkEnd && endDiff >= wkStart;
  }
  if (window === 'week') {
    return startDiff <= 7 && endDiff >= 0;
  }
  if (window === 'month') {
    return startDiff <= 31 && endDiff >= 0;
  }
  if (window === 'future') {
    return startDiff >= 14;
  }
  return true;
}

export function isThisWeekend(iso: string, endIso?: string): boolean {
  return matchesTimeWindow(iso, endIso, 'weekend');
}
