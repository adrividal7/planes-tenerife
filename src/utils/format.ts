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

export function isToday(iso: string): boolean {
  return getDaysFromToday(iso) === 0;
}

/**
 * Devuelve true SOLO para el fin de semana en curso (viernes-domingo de ESTA semana),
 * sin incluir lunes/martes ni el fin de semana siguiente.
 */
export function isThisWeekend(iso: string): boolean {
  const diff = getDaysFromToday(iso);
  if (diff < 0 || diff > 6) return false;

  const now = new Date();
  const todayDow = now.getDay(); // 0=Dom, 1=Lun, ..., 5=Vie, 6=Sáb

  if (todayDow === 0) {
    // Hoy es domingo: este finde es estrictamente hoy domingo
    return diff === 0;
  }
  if (todayDow === 6) {
    // Hoy es sábado: hoy sábado (0) y mañana domingo (1)
    return diff === 0 || diff === 1;
  }
  // Lunes (1) a viernes (5): desde el viernes de esta semana hasta el domingo de esta semana
  const daysToFriday = 5 - todayDow;
  const daysToSunday = 7 - todayDow;
  return diff >= daysToFriday && diff <= daysToSunday;
}
