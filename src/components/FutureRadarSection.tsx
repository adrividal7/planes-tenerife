import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CalendarPlus, Check, ChevronLeft, ChevronRight, Heart } from 'lucide-react';
import { TenerifeEvent } from '../types';
import {
  CATEGORY_META,
  ZONE_LABELS,
  formatCardDate,
  formatRelativeCountdown,
} from '../utils/format';
import { downloadEventIcs } from '../utils/calendar';

interface FutureRadarSectionProps {
  events: TenerifeEvent[];
  isFavorite: (id: string) => boolean;
  onToggleFavorite: (id: string) => void;
  onOpenDetail: (ev: TenerifeEvent) => void;
  onShowAllRadar: () => void;
}

interface RadarCarouselCardProps {
  event: TenerifeEvent;
  isFavorite: boolean;
  onToggleFavorite: (id: string) => void;
  onOpenDetail: (ev: TenerifeEvent) => void;
}

const RadarCarouselCard: React.FC<RadarCarouselCardProps> = ({
  event,
  isFavorite,
  onToggleFavorite,
  onOpenDetail,
}) => {
  const [imgError, setImgError] = useState(false);
  const [icsDone, setIcsDone] = useState(false);

  const cat = CATEGORY_META[event.category];
  const dateObj = formatCardDate(event.startDate);
  const endObj = event.endDate && event.endDate !== event.startDate ? formatCardDate(event.endDate) : null;
  const countdown = formatRelativeCountdown(event.startDate);

  const handleIcs = () => {
    downloadEventIcs(event);
    setIcsDone(true);
    setTimeout(() => setIcsDone(false), 2000);
  };

  return (
    <article className="group flex w-[78vw] sm:w-[295px] lg:w-[305px] shrink-0 snap-start flex-col border border-[#161614]/15 bg-[#FAF8F3] transition-all hover:border-[#161614]/45 hover:shadow-md">
      {/* Imagen de tamaño 100% uniforme en todo el carrusel, sin texto superpuesto */}
      <button
        type="button"
        onClick={() => onOpenDetail(event)}
        aria-label={`Abrir ficha de ${event.title}`}
        className="block aspect-[16/10] w-full overflow-hidden bg-[#EAE5D9] border-b border-[#161614]/10"
      >
        {event.image && !imgError ? (
          <img
            src={event.image}
            alt={`Cartel de ${event.title}`}
            loading="lazy"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-3 text-center">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#52504A]">
              {cat.discipline} / {dateObj.year}
            </span>
          </div>
        )}
      </button>

      {/* Pie compacto y uniforme fuera de la foto */}
      <div className="flex flex-1 flex-col p-3.5">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-[#161614]">
            {cat.discipline} / {dateObj.year}
          </span>
          <span className="bg-[#C6F806] px-1.5 py-0.5 font-bold text-[#161614]">
            {countdown}
          </span>
        </div>

        <h3 className="mt-1.5 font-display text-[15px] font-bold leading-snug text-[#161614] line-clamp-2 min-h-[2.5rem]">
          <button
            type="button"
            onClick={() => onOpenDetail(event)}
            className="text-left hover:underline decoration-[#1738B5] underline-offset-2"
          >
            {event.title}
          </button>
        </h3>

        <div className="mt-2 space-y-0.5 text-[11px] text-[#52504A]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-semibold text-[#161614]">
              {dateObj.day} {dateObj.month}
              {endObj ? ` – ${endObj.day} ${endObj.month}` : ` ${dateObj.year}`}
              {!endObj && event.timeText ? ` · ${event.timeText}` : ''}
              {event.sessions && event.sessions.length > 1 ? ` · ${event.sessions.length} func.` : ''}
            </span>
            <span className="font-bold text-[#161614] shrink-0">{event.priceText}</span>
          </div>
          <p className="truncate">
            {event.venue} · {ZONE_LABELS[event.zone]}
          </p>
          {event.creditHandle && (
            <a
              href={event.creditUrl || `https://www.instagram.com/${event.creditHandle.replace(/^@/, '')}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block truncate text-[10.5px] font-medium text-[#52504A] hover:text-[#1738B5] underline underline-offset-2"
            >
              Vía {event.creditHandle}
            </a>
          )}
        </div>

        <div className="mt-auto pt-3 flex items-center justify-between gap-1.5 border-t border-[#161614]/10 mt-3">
          <a
            href={event.ticketUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 bg-[#161614] px-2.5 py-1.5 text-[11px] font-semibold text-[#F5F2EA] hover:bg-[#1738B5] transition-colors"
          >
            Entradas
            <ArrowUpRight className="h-3 w-3" />
          </a>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleFavorite(event.id)}
              aria-pressed={isFavorite}
              aria-label={isFavorite ? `Quitar ${event.title} de Mis planes` : `Guardar ${event.title} en Mis planes`}
              className={`flex h-7 w-7 items-center justify-center border transition-colors ${
                isFavorite
                  ? 'border-[#161614] bg-[#C6F806] text-[#161614]'
                  : 'border-[#161614]/20 text-[#161614] hover:border-[#161614]'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${isFavorite ? 'fill-[#161614]' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleIcs}
              aria-label={`Descargar calendario .ics de ${event.title}`}
              title="Descargar .ics"
              className="flex h-7 w-7 items-center justify-center border border-[#161614]/20 text-[#161614] hover:border-[#161614] transition-colors"
            >
              {icsDone ? <Check className="h-3.5 w-3.5 text-[#1738B5]" /> : <CalendarPlus className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};

export const FutureRadarSection: React.FC<FutureRadarSectionProps> = ({
  events,
  isFavorite,
  onToggleFavorite,
  onOpenDetail,
  onShowAllRadar,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(true);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(1);

  const prioritized = events.slice(0, 16);

  const syncScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanPrev(el.scrollLeft > 8);
    setCanNext(el.scrollLeft < maxScroll - 8);

    const pages = Math.max(1, Math.ceil(el.scrollWidth / Math.max(1, el.clientWidth)));
    setPageCount(pages);
    if (maxScroll === 0) {
      setPageIndex(0);
    } else {
      const ratio = el.scrollLeft / maxScroll;
      setPageIndex(Math.min(pages - 1, Math.round(ratio * (pages - 1))));
    }
  }, []);

  useEffect(() => {
    syncScrollState();
    const el = trackRef.current;
    if (!el) return;
    const onResize = () => syncScrollState();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [syncScrollState, prioritized.length]);

  if (prioritized.length === 0) return null;

  const scrollByPage = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(300, Math.round(el.clientWidth * 0.82));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  const jumpToPage = (idx: number) => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const target = pageCount <= 1 ? 0 : (idx / (pageCount - 1)) * maxScroll;
    el.scrollTo({ left: target, behavior: 'smooth' });
  };

  return (
    <section
      id="radar-futuro"
      aria-labelledby="radar-heading"
      aria-roledescription="carousel"
      className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10 pt-6 pb-8 border-b border-[#161614]/15"
    >
      {/* Cabecera */}
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#52504A]">
            <span className="h-2 w-2 rounded-full bg-[#C6F806] ring-1 ring-[#161614]/40" />
            Antes de que se agoten
          </p>
          <h2 id="radar-heading" className="mt-1 font-display text-xl sm:text-2xl font-bold text-[#161614]">
            Próximos destacados
          </h2>
        </div>

        <button
          type="button"
          onClick={onShowAllRadar}
          className="inline-flex items-center gap-1 border-b border-[#161614] pb-0.5 text-xs font-semibold text-[#161614] hover:border-[#1738B5] hover:text-[#1738B5] transition-colors"
        >
          Ver los {events.length} destacados
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Carrusel interactivo con flechas laterales flotantes y bordes de desplazamiento */}
      <div className="relative">
        {/* Degradado borde izquierdo cuando ya se desplazó */}
        {canPrev && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-10 hidden sm:block w-12 bg-gradient-to-r from-[#F5F2EA] to-transparent"
          />
        )}

        {/* Degradado borde derecho indicando que hay más tarjetas */}
        {canNext && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 hidden sm:block w-16 bg-gradient-to-l from-[#F5F2EA] via-[#F5F2EA]/75 to-transparent"
          />
        )}

        {/* Flecha flotante izquierda */}
        <button
          type="button"
          onClick={() => scrollByPage(-1)}
          disabled={!canPrev}
          aria-label="Anterior en el carrusel"
          className={`hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-20 h-11 w-11 items-center justify-center rounded-full border border-[#161614] bg-[#FAF8F3]/95 text-[#161614] shadow-lg transition-all ${
            canPrev
              ? 'opacity-100 hover:bg-[#C6F806] hover:scale-105'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        {/* Flecha flotante derecha */}
        <button
          type="button"
          onClick={() => scrollByPage(1)}
          disabled={!canNext}
          aria-label="Siguiente en el carrusel"
          className={`hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-20 h-11 w-11 items-center justify-center rounded-full border border-[#161614] bg-[#FAF8F3]/95 text-[#161614] shadow-lg transition-all ${
            canNext
              ? 'opacity-100 hover:bg-[#C6F806] hover:scale-105'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          <ChevronRight className="h-5 w-5" />
        </button>

        {/* Pista horizontal con scroll-snap y padding derecho para dejar visible la siguiente tarjeta */}
        <div
          ref={trackRef}
          onScroll={syncScrollState}
          className="flex gap-4 overflow-x-auto pb-2 pr-8 no-scrollbar snap-x snap-mandatory scroll-smooth"
        >
          {prioritized.map((ev) => (
            <RadarCarouselCard
              key={ev.id}
              event={ev}
              isFavorite={isFavorite(ev.id)}
              onToggleFavorite={onToggleFavorite}
              onOpenDetail={onOpenDetail}
            />
          ))}
        </div>
      </div>

      {/* Indicadores de carrusel (puntos clicables + flechas compactas en móvil) */}
      <div className="mt-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Páginas del carrusel">
          {Array.from({ length: pageCount }).map((_, idx) => {
            const active = idx === pageIndex;
            return (
              <button
                key={idx}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Ir a página ${idx + 1} de ${pageCount}`}
                onClick={() => jumpToPage(idx)}
                className={`h-2 transition-all rounded-full ${
                  active
                    ? 'w-7 bg-[#161614]'
                    : 'w-2 bg-[#161614]/25 hover:bg-[#161614]/55'
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center gap-2 sm:hidden">
          <button
            type="button"
            onClick={() => scrollByPage(-1)}
            disabled={!canPrev}
            aria-label="Anterior"
            className="flex h-8 w-8 items-center justify-center border border-[#161614]/25 bg-[#FAF8F3] text-[#161614] disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollByPage(1)}
            disabled={!canNext}
            aria-label="Siguiente"
            className="flex h-8 w-8 items-center justify-center border border-[#161614]/25 bg-[#FAF8F3] text-[#161614] disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <span className="hidden sm:inline text-[11px] font-medium text-[#6B6961]">
          Desliza o usa las flechas · {pageIndex + 1} / {pageCount}
        </span>
      </div>
    </section>
  );
};
