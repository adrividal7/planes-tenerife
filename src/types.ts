export type EventCategory =
  | 'comedia'
  | 'musica'
  | 'teatro'
  | 'festivales'
  | 'cine-cultura'
  | 'experiencias'
  | 'familia';

export type TenerifeZone =
  | 'area-metro'
  | 'norte'
  | 'sur'
  | 'isla';

export type UrgencyLevel = 'hot' | 'early-bird' | 'recommended' | 'normal';

export interface EventSourceRef {
  id: string;
  name: string;
  url: string;
}

export interface TenerifeEvent {
  id: string;
  title: string;
  summary: string;
  category: EventCategory;
  tags: string[];
  startDate: string; // ISO YYYY-MM-DD or full ISO
  endDate?: string;
  timeText?: string;
  sessions?: string[];
  venue: string;
  city: string;
  zone: TenerifeZone;
  priceMin: number | null; // 0 = gratis, null = por confirmar
  priceText: string;
  isFree: boolean;
  image: string | null;
  ticketUrl: string;
  sources: EventSourceRef[];
  /** 0-100 score calculado por el motor de curación */
  hypeScore: number;
  urgency: UrgencyLevel;
  /** Motivos concretos por los que aparece en radar / destacados */
  highlights: string[];
  /** True si está a >= 14 días vista y es top/alta demanda ("Antes de que vuelen") */
  isFutureRadar: boolean;
  isSoldOut?: boolean;
  isLastTickets?: boolean;
  aiCurated?: boolean;
  firstSeenAt?: string;
  isNew?: boolean;
  priceDropFrom?: number;
  hasNewDate?: boolean;
  alerts?: string[];
  creditHandle?: string;
  creditUrl?: string;
}

export interface EditorialPick {
  id: string;
  note: string;
}

export interface EditorialDigest {
  date: string;
  model: string;
  headline: string;
  intro: string;
  picks: EditorialPick[];
}

export interface SourceHealth {
  id: string;
  name: string;
  url: string;
  ok: boolean;
  count: number;
  durationMs: number;
  error?: string;
}

export interface EventsPayload {
  generatedAt: string;
  totalEvents: number;
  futureRadarCount: number;
  ai?: {
    enabled: boolean;
    model: string | null;
    curatedCount: number;
  };
  editorial?: EditorialDigest | null;
  sources: SourceHealth[];
  events: TenerifeEvent[];
}
