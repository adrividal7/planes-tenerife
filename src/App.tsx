import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Heart,
  Link2,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { EventCategory, EventsPayload, TenerifeEvent, TenerifeZone } from './types';
import {
  CATEGORY_META,
  TimeWindowId,
  getDaysFromToday,
  getThisWeekendOffsets,
  matchesTimeWindow,
} from './utils/format';
import { useFavorites } from './hooks/useFavorites';
import { EventCard } from './components/EventCard';
import { FutureRadarSection } from './components/FutureRadarSection';
import { EventModal } from './components/EventModal';
import { FavoritesDrawer } from './components/FavoritesDrawer';

type TimeFilter = TimeWindowId;
type PriceFilter = 'all' | 'free' | 'under15' | 'under30';
type SortMode = 'hype' | 'date' | 'price';

const ALL_CATEGORIES: EventCategory[] = [
  'comedia',
  'musica',
  'teatro',
  'festivales',
  'cine-cultura',
  'experiencias',
  'familia',
];

const TIME_OPTIONS: { id: TimeFilter; label: string }[] = [
  { id: 'all', label: 'Todas las fechas' },
  { id: 'today', label: 'Hoy' },
  { id: 'tomorrow', label: 'Mañana' },
  { id: 'weekend', label: 'Este finde' },
  { id: 'week', label: 'Próximos 7 días' },
  { id: 'month', label: 'Este mes' },
  { id: 'future', label: 'Futuro (+14 días)' },
];

const NEAR_TIME_FILTERS = new Set<TimeFilter>(['today', 'tomorrow', 'weekend', 'week']);

const ZONE_OPTIONS: { id: 'all' | TenerifeZone; label: string }[] = [
  { id: 'all', label: 'Toda Tenerife' },
  { id: 'area-metro', label: 'SC · La Laguna' },
  { id: 'norte', label: 'Norte' },
  { id: 'sur', label: 'Sur' },
];

const PRICE_OPTIONS: { id: PriceFilter; label: string }[] = [
  { id: 'all', label: 'Cualquier precio' },
  { id: 'free', label: 'Entrada libre' },
  { id: 'under15', label: 'Hasta 15 €' },
  { id: 'under30', label: 'Hasta 30 €' },
];

const PAGE_SIZE = 24;

function readInitialUrlFilters() {
  if (typeof window === 'undefined') {
    return {
      search: '',
      category: 'all' as 'all' | EventCategory,
      zone: 'all' as 'all' | TenerifeZone,
      timeFilter: 'all' as TimeFilter,
      priceFilter: 'all' as PriceFilter,
      onlyRadar: false,
      onlyAlerts: false,
      sortBy: 'hype' as SortMode,
      eventId: null as string | null,
    };
  }

  const params = new URLSearchParams(window.location.search);
  const rawCat = params.get('cat');
  const rawZone = params.get('zona');
  const rawTime = params.get('cuando');
  const rawPrice = params.get('precio');
  const rawSort = params.get('orden');

  const category: 'all' | EventCategory =
    rawCat && ALL_CATEGORIES.includes(rawCat as EventCategory) ? (rawCat as EventCategory) : 'all';
  const zone: 'all' | TenerifeZone =
    rawZone && ['area-metro', 'norte', 'sur', 'isla'].includes(rawZone) ? (rawZone as TenerifeZone) : 'all';
  const timeFilter: TimeFilter =
    rawTime && ['today', 'tomorrow', 'weekend', 'week', 'month', 'future'].includes(rawTime)
      ? (rawTime as TimeFilter)
      : 'all';
  const priceFilter: PriceFilter =
    rawPrice && ['free', 'under15', 'under30'].includes(rawPrice)
      ? (rawPrice as PriceFilter)
      : params.get('gratis') === '1'
      ? 'free'
      : 'all';

  // Evitar estados contradictorios incluso si vienen de una URL externa
  let onlyRadar = params.get('radar') === '1';
  let onlyAlerts = params.get('alertas') === '1';
  if (NEAR_TIME_FILTERS.has(timeFilter) && onlyRadar) {
    onlyRadar = false;
  }
  if (onlyRadar && onlyAlerts) {
    onlyAlerts = false;
  }

  const sortBy: SortMode =
    rawSort && ['hype', 'date', 'price'].includes(rawSort)
      ? (rawSort as SortMode)
      : NEAR_TIME_FILTERS.has(timeFilter)
      ? 'date'
      : 'hype';

  return {
    search: params.get('q') || '',
    category,
    zone,
    timeFilter,
    priceFilter,
    onlyRadar,
    onlyAlerts,
    sortBy,
    eventId: params.get('evento'),
  };
}

function isAlertEvent(ev: TenerifeEvent): boolean {
  return Boolean(ev.isNew || (ev.isLastTickets && !ev.isSoldOut) || ev.priceDropFrom || ev.hasNewDate);
}

export function App() {
  const initial = useMemo(() => readInitialUrlFilters(), []);

  const [payload, setPayload] = useState<EventsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filtros sincronizados con la URL
  const [search, setSearch] = useState(initial.search);
  const [category, setCategory] = useState<'all' | EventCategory>(initial.category);
  const [zone, setZone] = useState<'all' | TenerifeZone>(initial.zone);
  const [timeFilter, setTimeFilter] = useState<TimeFilter>(initial.timeFilter);
  const [priceFilter, setPriceFilter] = useState<PriceFilter>(initial.priceFilter);
  const [onlyRadar, setOnlyRadar] = useState(initial.onlyRadar);
  const [onlyAlerts, setOnlyAlerts] = useState(initial.onlyAlerts);
  const [sortBy, setSortBy] = useState<SortMode>(initial.sortBy);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Modales / Feedback
  const [selectedEvent, setSelectedEvent] = useState<TenerifeEvent | null>(null);
  const [pendingEventId, setPendingEventId] = useState<string | null>(initial.eventId);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [copiedSearchUrl, setCopiedSearchUrl] = useState(false);

  const { favoriteIds, toggleFavorite, clearFavorites, isFavorite } = useFavorites();

  useEffect(() => {
    fetch('/data/events.json')
      .then((res) => {
        if (!res.ok) throw new Error(`No se pudo cargar /data/events.json (${res.status})`);
        return res.json();
      })
      .then((data: EventsPayload) => {
        setPayload(data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, []);

  // Auto-ocultar en el navegador cualquier plan cuya fecha ya haya pasado
  const allEvents = useMemo(() => {
    const raw = payload?.events || [];
    return raw.filter((ev) => {
      const effectiveEnd = ev.endDate && ev.endDate >= ev.startDate ? ev.endDate : ev.startDate;
      return getDaysFromToday(effectiveEnd) >= 0;
    });
  }, [payload]);

  // Abrir automáticamente la ficha si el usuario llegó mediante un enlace compartible ?evento=ID
  useEffect(() => {
    if (!pendingEventId || allEvents.length === 0) return;
    const found = allEvents.find((e) => e.id === pendingEventId);
    if (found) setSelectedEvent(found);
    setPendingEventId(null);
  }, [pendingEventId, allEvents]);

  // Sincronizar filtros activos y evento abierto con la barra de direcciones
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    if (category !== 'all') params.set('cat', category);
    if (zone !== 'all') params.set('zona', zone);
    if (timeFilter !== 'all') params.set('cuando', timeFilter);
    if (priceFilter !== 'all') params.set('precio', priceFilter);
    if (onlyRadar) params.set('radar', '1');
    if (onlyAlerts) params.set('alertas', '1');
    if (sortBy !== 'hype') params.set('orden', sortBy);
    if (selectedEvent) params.set('evento', selectedEvent.id);

    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', nextUrl);
  }, [search, category, zone, timeFilter, priceFilter, onlyRadar, onlyAlerts, sortBy, selectedEvent]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [search, category, zone, timeFilter, priceFilter, onlyRadar, onlyAlerts, sortBy]);

  // =========================================================================
  // Manejadores con prioridad coherente (evitan conflictos que vacían la lista)
  // =========================================================================

  const handleTimeFilterChange = (next: TimeFilter) => {
    setTimeFilter(next);
    if (NEAR_TIME_FILTERS.has(next)) {
      // Radar Futuro es por definición a +12 días: desactivarlo automáticamente si se elige Hoy/Mañana/Finde/7 días
      if (onlyRadar) setOnlyRadar(false);
      setSortBy('date');
    }
  };

  const handleToggleRadar = () => {
    const next = !onlyRadar;
    setOnlyRadar(next);
    if (next) {
      // Si había un filtro de fecha cercana incompatible con Radar Futuro, liberarlo
      if (NEAR_TIME_FILTERS.has(timeFilter)) {
        setTimeFilter('all');
      }
      // Evitar solapamiento contradictorio con el toggle de alertas/novedades
      if (onlyAlerts) setOnlyAlerts(false);
      setSortBy('hype');
    }
  };

  const handleToggleAlerts = () => {
    const next = !onlyAlerts;
    setOnlyAlerts(next);
    if (next && onlyRadar) {
      setOnlyRadar(false);
    }
  };

  const handleToggleFavorite = (id: string) => {
    const already = isFavorite(id);
    toggleFavorite(id);
    setToast(already ? 'Eliminado de Mis planes.' : 'Guardado en Mis planes.');
    window.setTimeout(() => setToast(null), 2400);
  };

  const handleCopySearchUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedSearchUrl(true);
      setToast('Enlace de esta selección copiado.');
      setTimeout(() => {
        setCopiedSearchUrl(false);
        setToast(null);
      }, 2200);
    } catch {}
  };

  const futureRadarEvents = useMemo(
    () =>
      allEvents
        .filter((e) => e.isFutureRadar)
        .sort((a, b) => b.hypeScore - a.hypeScore || a.startDate.localeCompare(b.startDate)),
    [allEvents]
  );

  // Paso 1 de filtrado: aplicar TODOS los filtros excepto categoría (para que los conteos de categoría sean 100 % reales)
  const baseFilteredWithoutCategory = useMemo(() => {
    const q = search
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    return allEvents.filter((ev) => {
      if (zone !== 'all' && ev.zone !== zone) return false;
      if (onlyRadar && !ev.isFutureRadar) return false;
      if (onlyAlerts && !isAlertEvent(ev)) return false;

      if (priceFilter === 'free' && !ev.isFree) return false;
      if (priceFilter === 'under15') {
        if (!ev.isFree && (ev.priceMin === null || ev.priceMin > 15)) return false;
      }
      if (priceFilter === 'under30') {
        if (!ev.isFree && (ev.priceMin === null || ev.priceMin > 30)) return false;
      }

      if (!matchesTimeWindow(ev.startDate, ev.endDate, timeFilter)) return false;

      if (q) {
        const hay = `${ev.title} ${ev.summary} ${ev.venue} ${ev.city} ${ev.tags.join(' ')} ${ev.highlights.join(' ')}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [allEvents, search, zone, timeFilter, priceFilter, onlyRadar, onlyAlerts]);

  // Conteos dinámicos por categoría coherentes con los filtros actuales
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: baseFilteredWithoutCategory.length };
    for (const c of ALL_CATEGORIES) counts[c] = 0;
    for (const ev of baseFilteredWithoutCategory) {
      counts[ev.category] = (counts[ev.category] || 0) + 1;
    }
    return counts;
  }, [baseFilteredWithoutCategory]);

  const alertsCount = useMemo(() => allEvents.filter(isAlertEvent).length, [allEvents]);

  // Paso 2 de filtrado + ordenación inteligente
  const filteredEvents = useMemo(() => {
    const list =
      category === 'all'
        ? [...baseFilteredWithoutCategory]
        : baseFilteredWithoutCategory.filter((ev) => ev.category === category);

    const windowStartOffset =
      timeFilter === 'tomorrow'
        ? 1
        : timeFilter === 'weekend'
        ? getThisWeekendOffsets()[0]
        : 0;

    list.sort((a, b) => {
      if (sortBy === 'date') {
        // Priorizar eventos puntuales que empiezan en la ventana elegida antes que ciclos largos ya iniciados antes
        const aDiff = getDaysFromToday(a.startDate);
        const bDiff = getDaysFromToday(b.startDate);
        const aOngoing = aDiff < windowStartOffset ? 1 : 0;
        const bOngoing = bDiff < windowStartOffset ? 1 : 0;
        if (aOngoing !== bOngoing) return aOngoing - bOngoing;

        const byDay = a.startDate.localeCompare(b.startDate);
        if (byDay !== 0) return byDay;
        const ta = a.timeText && /^\d{2}:\d{2}$/.test(a.timeText) ? a.timeText : '99:99';
        const tb = b.timeText && /^\d{2}:\d{2}$/.test(b.timeText) ? b.timeText : '99:99';
        const byTime = ta.localeCompare(tb);
        if (byTime !== 0) return byTime;
        return b.hypeScore - a.hypeScore;
      }
      if (sortBy === 'price') {
        const pa = a.priceMin === null ? 99999 : a.priceMin;
        const pb = b.priceMin === null ? 99999 : b.priceMin;
        return pa - pb || a.startDate.localeCompare(b.startDate);
      }
      return b.hypeScore - a.hypeScore || a.startDate.localeCompare(b.startDate);
    });

    return list;
  }, [baseFilteredWithoutCategory, category, sortBy, timeFilter]);

  const favoriteEvents = useMemo(
    () => allEvents.filter((ev) => favoriteIds.includes(ev.id)),
    [allEvents, favoriteIds]
  );

  const hasActiveFilters =
    search.trim() !== '' ||
    category !== 'all' ||
    zone !== 'all' ||
    timeFilter !== 'all' ||
    priceFilter !== 'all' ||
    onlyRadar ||
    onlyAlerts;

  const resetFilters = () => {
    setSearch('');
    setCategory('all');
    setZone('all');
    setTimeFilter('all');
    setPriceFilter('all');
    setOnlyRadar(false);
    setOnlyAlerts(false);
    setSortBy('hype');
  };

  // Chips visibles para quitar cada filtro individualmente sin confusión
  const activeChips: { key: string; label: string; onClear: () => void }[] = [];
  if (timeFilter !== 'all') {
    const lbl = TIME_OPTIONS.find((t) => t.id === timeFilter)?.label || timeFilter;
    activeChips.push({ key: 'time', label: lbl, onClear: () => setTimeFilter('all') });
  }
  if (category !== 'all') {
    activeChips.push({
      key: 'cat',
      label: CATEGORY_META[category].shortLabel,
      onClear: () => setCategory('all'),
    });
  }
  if (zone !== 'all') {
    const lbl = ZONE_OPTIONS.find((z) => z.id === zone)?.label || zone;
    activeChips.push({ key: 'zone', label: lbl, onClear: () => setZone('all') });
  }
  if (priceFilter !== 'all') {
    const lbl = PRICE_OPTIONS.find((p) => p.id === priceFilter)?.label || priceFilter;
    activeChips.push({ key: 'price', label: lbl, onClear: () => setPriceFilter('all') });
  }
  if (onlyRadar) {
    activeChips.push({ key: 'radar', label: 'Antes de que se agoten', onClear: () => setOnlyRadar(false) });
  }
  if (onlyAlerts) {
    activeChips.push({
      key: 'alerts',
      label: 'Últimas entradas / Novedades',
      onClear: () => setOnlyAlerts(false),
    });
  }
  if (search.trim()) {
    activeChips.push({ key: 'search', label: `«${search.trim()}»`, onClear: () => setSearch('') });
  }

  const lastSyncShort = payload?.generatedAt
    ? new Date(payload.generatedAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';

  return (
    <div className="min-h-screen bg-[#F5F2EA] text-[#161614]">
      {/* Navegación superior limpia */}
      <header className="sticky top-0 z-40 border-b border-[#161614]/15 bg-[#F5F2EA]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 sm:px-8 lg:px-10 h-16">
          <a
            href="#inicio"
            onClick={(e) => {
              e.preventDefault();
              resetFilters();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2.5 font-display text-base sm:text-lg font-extrabold tracking-tight text-[#161614]"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-[#C6F806] ring-1 ring-[#161614]" aria-hidden="true" />
            Planes Tenerife
          </a>

          <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-7 text-sm font-medium text-[#161614]">
            <a href="#radar-futuro" className="hover:text-[#1738B5] transition-colors">
              Próximos destacados
            </a>
            <a href="#agenda-completa" className="hover:text-[#1738B5] transition-colors">
              Agenda
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setFavoritesOpen(true)}
              className="inline-flex items-center gap-2 border border-[#161614] bg-[#FAF8F3] px-3.5 py-1.5 text-xs font-semibold text-[#161614] hover:bg-[#C6F806] transition-colors"
            >
              <Heart
                className={`h-3.5 w-3.5 ${
                  favoriteEvents.length > 0 ? 'fill-[#161614] text-[#161614]' : ''
                }`}
              />
              <span>Mis planes</span>
              {favoriteEvents.length > 0 && (
                <span className="bg-[#161614] px-1.5 py-0.5 text-[10px] font-bold text-[#F5F2EA]">
                  {favoriteEvents.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      <main id="inicio">
        {/* Cabecera limpia y directa */}
        <section className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10 pt-8 pb-6 border-b border-[#161614]/15">
          <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-[#161614] leading-[1.04] tracking-[-0.035em]">
            Qué hacer en Tenerife
          </h1>
          <p className="mt-2 text-sm text-[#4A4944]">
            Conciertos, comedia, teatro, cine y festivales en la isla
            {lastSyncShort ? ` · Actualizado el ${lastSyncShort}` : ''}.
          </p>
        </section>

        {/* Estados de carga y error */}
        {loading && (
          <section className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10 py-20" aria-busy="true">
            <p className="font-display text-xl font-bold text-[#161614]">Cargando agenda de Tenerife…</p>
          </section>
        )}

        {error && (
          <section className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10 py-16">
            <div role="alert" className="border border-[#161614] bg-[#FAF8F3] p-6 max-w-xl">
              <h2 className="font-display text-lg font-bold text-[#161614]">
                No se pudo cargar la cartelera
              </h2>
              <p className="mt-1 text-sm text-[#52504A]">{error}</p>
            </div>
          </section>
        )}

        {!loading && !error && payload && (
          <>
            {/* Destacados de esta semana */}
            {!hasActiveFilters && payload.editorial && payload.editorial.picks.length > 0 && (
              <section
                aria-label="Destacados de esta semana"
                className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10 pt-6"
              >
                <div className="border border-[#161614]/15 bg-[#FAF8F3] p-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#52504A]">
                        <span className="bg-[#C6F806] px-1.5 py-0.5 text-[#161614]">Esta semana</span>
                      </p>
                      <h2 className="mt-1.5 font-display text-lg sm:text-xl font-bold text-[#161614]">
                        {payload.editorial.headline}
                      </h2>
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-[#161614]/10 pt-4">
                    {payload.editorial.picks.map((pick) => {
                      const ev = allEvents.find((x) => x.id === pick.id);
                      if (!ev) return null;
                      return (
                        <button
                          key={pick.id}
                          type="button"
                          onClick={() => setSelectedEvent(ev)}
                          className="text-left group border-l-2 border-[#161614]/30 pl-3 hover:border-[#1738B5] transition-colors"
                        >
                          <p className="text-[11px] font-semibold text-[#52504A]">
                            {ev.startDate} · {ev.venue}
                          </p>
                          <p className="mt-0.5 font-display text-sm font-bold text-[#161614] group-hover:text-[#1738B5]">
                            {ev.title}
                          </p>
                          <p className="mt-1 text-xs text-[#4A4944]">{pick.note}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* Carrusel superior de Próximos destacados */}
            {!hasActiveFilters && (
              <FutureRadarSection
                events={futureRadarEvents}
                isFavorite={isFavorite}
                onToggleFavorite={handleToggleFavorite}
                onOpenDetail={setSelectedEvent}
                onShowAllRadar={() => {
                  resetFilters();
                  setOnlyRadar(true);
                  document.getElementById('agenda-completa')?.scrollIntoView({ behavior: 'smooth' });
                }}
              />
            )}

            {/* Agenda completa y filtros */}
            <section
              id="agenda-completa"
              aria-labelledby="agenda-heading"
              className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10 pt-10 pb-20"
            >
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 mb-6">
                <div>
                  <h2 id="agenda-heading" className="font-display text-2xl sm:text-3xl font-bold text-[#161614]">
                    {onlyRadar
                      ? 'Antes de que se agoten'
                      : onlyAlerts
                      ? 'Novedades y últimas entradas'
                      : 'Todos los planes'}
                  </h2>
                </div>

                {/* Buscador */}
                <div className="relative w-full md:w-80">
                  <label htmlFor="event-search" className="sr-only">
                    Buscar por artista, recinto, municipio o categoría
                  </label>
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6961]" />
                  <input
                    id="event-search"
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar artista, Teatro Leal, Adeje…"
                    className="w-full border border-[#161614]/25 bg-[#FAF8F3] py-2 pl-9 pr-3 text-sm text-[#161614] placeholder-[#6B6961] focus:border-[#161614]"
                  />
                </div>
              </div>

              {/* Categorías (con conteos reales para la selección actual) */}
              <div role="group" aria-label="Filtrar por categoría" className="flex flex-wrap items-center gap-2 pb-4 border-b border-[#161614]/15">
                <button
                  type="button"
                  aria-pressed={category === 'all'}
                  onClick={() => setCategory('all')}
                  className={`px-3.5 py-1.5 text-xs font-semibold border transition-colors ${
                    category === 'all'
                      ? 'border-[#161614] bg-[#161614] text-[#F5F2EA]'
                      : 'border-[#161614]/20 bg-transparent text-[#161614] hover:border-[#161614]'
                  }`}
                >
                  Todos ({categoryCounts.all})
                </button>

                {ALL_CATEGORIES.map((catId) => {
                  const meta = CATEGORY_META[catId];
                  const active = category === catId;
                  const count = categoryCounts[catId] || 0;
                  return (
                    <button
                      key={catId}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCategory(active ? 'all' : catId)}
                      className={`px-3.5 py-1.5 text-xs font-semibold border transition-colors ${
                        active
                          ? 'border-[#161614] bg-[#C6F806] text-[#161614]'
                          : count === 0
                          ? 'border-[#161614]/10 bg-transparent text-[#6B6961] hover:border-[#161614]/30'
                          : 'border-[#161614]/20 bg-transparent text-[#161614] hover:border-[#161614]'
                      }`}
                    >
                      {meta.shortLabel} ({count})
                    </button>
                  );
                })}
              </div>

              {/* Controles secundarios: fecha (con Hoy y Mañana), zona, presupuesto y vistas especiales */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={timeFilter}
                    onChange={(e) => handleTimeFilterChange(e.target.value as TimeFilter)}
                    aria-label="Filtrar por fecha"
                    className="border border-[#161614]/25 bg-[#FAF8F3] px-3 py-2 text-xs font-semibold text-[#161614]"
                  >
                    {TIME_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={zone}
                    onChange={(e) => setZone(e.target.value as 'all' | TenerifeZone)}
                    aria-label="Filtrar por zona de Tenerife"
                    className="border border-[#161614]/25 bg-[#FAF8F3] px-3 py-2 text-xs font-semibold text-[#161614]"
                  >
                    {ZONE_OPTIONS.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={priceFilter}
                    onChange={(e) => setPriceFilter(e.target.value as PriceFilter)}
                    aria-label="Filtrar por presupuesto"
                    className="border border-[#161614]/25 bg-[#FAF8F3] px-3 py-2 text-xs font-semibold text-[#161614]"
                  >
                    {PRICE_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    aria-pressed={onlyRadar}
                    onClick={handleToggleRadar}
                    className={`border px-3 py-2 text-xs font-semibold transition-colors ${
                      onlyRadar
                        ? 'border-[#161614] bg-[#C6F806] text-[#161614]'
                        : 'border-[#161614]/25 bg-[#FAF8F3] text-[#161614] hover:border-[#161614]'
                    }`}
                  >
                    Antes de que se agoten
                  </button>

                  {alertsCount > 0 && (
                    <button
                      type="button"
                      aria-pressed={onlyAlerts}
                      onClick={handleToggleAlerts}
                      className={`border px-3 py-2 text-xs font-semibold transition-colors ${
                        onlyAlerts
                          ? 'border-[#161614] bg-rose-600 text-white'
                          : 'border-[#161614]/25 bg-[#FAF8F3] text-[#161614] hover:border-[#161614]'
                      }`}
                    >
                      Últimas entradas / Novedades ({alertsCount})
                    </button>
                  )}

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleCopySearchUrl}
                      className="inline-flex items-center gap-1 border border-[#161614]/25 bg-[#FAF8F3] px-2.5 py-2 text-xs font-semibold text-[#161614] hover:border-[#1738B5] hover:text-[#1738B5]"
                    >
                      {copiedSearchUrl ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                      {copiedSearchUrl ? 'Copiado' : 'Compartir filtro'}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3 ml-auto">
                  <span className="text-xs text-[#52504A]" aria-live="polite">
                    <strong className="text-[#161614]">{filteredEvents.length}</strong> planes
                  </span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortMode)}
                    aria-label="Ordenar eventos"
                    className="border border-[#161614]/25 bg-[#FAF8F3] px-3 py-2 text-xs font-semibold text-[#161614]"
                  >
                    <option value="hype">Orden: Destacados primero</option>
                    <option value="date">Orden: Próximos primero</option>
                    <option value="price">Orden: Precio más bajo</option>
                  </select>
                </div>
              </div>

              {/* Barra clara de filtros activos para quitar cualquiera en 1 clic */}
              {activeChips.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[#6B6961]">Activos:</span>
                  {activeChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={chip.onClear}
                      aria-label={`Quitar filtro ${chip.label}`}
                      className="inline-flex items-center gap-1 border border-[#161614]/25 bg-[#FAF8F3] px-2.5 py-1 font-semibold text-[#161614] hover:border-[#161614] hover:bg-[#EAE5D9]"
                    >
                      {chip.label}
                      <X className="h-3 w-3" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-[#52504A] hover:text-[#161614] underline underline-offset-4"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Quitar todos
                  </button>
                </div>
              )}

              {/* Resultados */}
              {filteredEvents.length === 0 ? (
                <div className="mt-10 border border-[#161614]/15 bg-[#FAF8F3] p-10 text-left">
                  <h3 className="font-display text-xl font-bold text-[#161614]">
                    Ningún plan coincide con estos filtros.
                  </h3>
                  <p className="mt-1.5 text-sm text-[#52504A]">
                    Prueba a quitar alguno de los filtros activos arriba o ampliar la zona o fecha.
                  </p>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-5 inline-flex items-center gap-1.5 bg-[#161614] px-4 py-2.5 text-xs font-semibold text-[#F5F2EA] hover:bg-[#1738B5]"
                  >
                    Mostrar todos los planes
                  </button>
                </div>
              ) : (
                <>
                  <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
                    {filteredEvents.slice(0, visibleCount).map((ev) => (
                      <EventCard
                        key={ev.id}
                        event={ev}
                        isFavorite={isFavorite(ev.id)}
                        onToggleFavorite={handleToggleFavorite}
                        onOpenDetail={setSelectedEvent}
                      />
                    ))}
                  </div>

                  {visibleCount < filteredEvents.length && (
                    <div className="mt-12 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                        className="border border-[#161614] bg-[#FAF8F3] px-6 py-3 text-xs font-bold uppercase tracking-wider text-[#161614] hover:bg-[#161614] hover:text-[#F5F2EA] transition-colors"
                      >
                        Cargar más planes ({filteredEvents.length - visibleCount} restantes)
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </main>

      {/* Pie limpio */}
      <footer className="border-t border-[#161614]/15 bg-[#EAE5D9]/60 py-8">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#52504A]">
          <div>
            <p className="font-display text-base font-extrabold text-[#161614]">Planes Tenerife</p>
            <p className="mt-0.5">Agenda de conciertos, comedia, teatro y ocio en Tenerife.</p>
          </div>
          <p>Horarios en hora canaria · Actualización diaria.</p>
        </div>
      </footer>

      {/* Aviso discreto de guardado */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 border border-[#161614] bg-[#C6F806] px-4 py-2.5 text-xs font-bold text-[#161614] shadow-lg"
        >
          {toast}
        </div>
      )}

      {/* Modales y panel lateral */}
      <EventModal
        event={selectedEvent}
        isFavorite={selectedEvent ? isFavorite(selectedEvent.id) : false}
        onToggleFavorite={handleToggleFavorite}
        onClose={() => setSelectedEvent(null)}
      />

      <FavoritesDrawer
        open={favoritesOpen}
        events={favoriteEvents}
        onClose={() => setFavoritesOpen(false)}
        onRemove={handleToggleFavorite}
        onClearAll={clearFavorites}
        onOpenDetail={setSelectedEvent}
      />
    </div>
  );
}

export default App;
