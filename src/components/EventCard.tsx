import React, { useState } from 'react';
import { ArrowUpRight, CalendarPlus, Check, Heart, Share2 } from 'lucide-react';
import { TenerifeEvent } from '../types';
import {
  CATEGORY_META,
  ZONE_LABELS,
  formatCardDate,
  formatRelativeCountdown,
} from '../utils/format';
import { downloadEventIcs, getGoogleCalendarUrl } from '../utils/calendar';

interface EventCardProps {
  event: TenerifeEvent;
  isFavorite: boolean;
  onToggleFavorite: (id: string) => void;
  onOpenDetail: (ev: TenerifeEvent) => void;
}

export const EventCard: React.FC<EventCardProps> = ({
  event,
  isFavorite,
  onToggleFavorite,
  onOpenDetail,
}) => {
  const [imgError, setImgError] = useState(false);
  const [calMenuOpen, setCalMenuOpen] = useState(false);
  const [icsDone, setIcsDone] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const cat = CATEGORY_META[event.category];
  const dateObj = formatCardDate(event.startDate);
  const endObj = event.endDate && event.endDate !== event.startDate ? formatCardDate(event.endDate) : null;
  const countdown = formatRelativeCountdown(event.startDate);

  const handleDownloadIcs = () => {
    downloadEventIcs(event);
    setCalMenuOpen(false);
    setIcsDone(true);
    setTimeout(() => setIcsDone(false), 2200);
  };

  const handleShareDirect = async () => {
    const shareUrl = `${window.location.origin}/?evento=${encodeURIComponent(event.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${event.title} · Planes Tenerife`,
          text: `${event.title} (${dateObj.day} ${dateObj.month}) en ${event.venue}`,
          url: shareUrl,
        });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {}
  };

  return (
    <article className="group flex flex-col border-t border-[#161614]/15 pt-5">
      {/* Marco de imagen de tamaño 100% uniforme en toda la cuadrícula, sin texto superpuesto */}
      <button
        type="button"
        onClick={() => onOpenDetail(event)}
        aria-label={`Ver detalles de ${event.title}`}
        className="block aspect-[16/10] w-full overflow-hidden bg-[#EAE5D9] border border-[#161614]/10 text-left transition-colors hover:border-[#161614]/35"
      >
        {event.image && !imgError ? (
          <img
            src={event.image}
            alt={`Imagen de ${event.title}`}
            loading="lazy"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-[#EAE5D9] px-4 text-center">
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[#52504A]">
              {cat.discipline} / {dateObj.year}
            </span>
            <span className="mt-1.5 text-[11px] text-[#6B6961]">{event.venue}</span>
          </div>
        )}
      </button>

      {/* Pie uniforme siempre fuera de la imagen y visible sin hover */}
      <div className="mt-3.5 flex flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52504A]">
          <span className="font-semibold text-[#161614]">
            {cat.discipline} / {dateObj.year}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {event.isSoldOut ? (
              <span className="bg-[#161614] px-1.5 py-0.5 text-[10.5px] font-bold text-[#F5F2EA]">
                Agotado
              </span>
            ) : event.isLastTickets ? (
              <span className="bg-rose-600 px-1.5 py-0.5 text-[10.5px] font-bold text-white">
                Últimas entradas
              </span>
            ) : event.priceDropFrom ? (
              <span className="bg-[#1738B5] px-1.5 py-0.5 text-[10.5px] font-bold text-[#F5F2EA]">
                Baja de {event.priceDropFrom}€
              </span>
            ) : event.isNew ? (
              <span className="border border-[#161614] bg-[#FAF8F3] px-1.5 py-0.5 text-[10.5px] font-bold text-[#161614]">
                Nuevo
              </span>
            ) : event.isFutureRadar ? (
              <span className="bg-[#C6F806] px-1.5 py-0.5 text-[10.5px] font-bold text-[#161614]">
                {countdown}
              </span>
            ) : null}
            <span className="font-medium text-[#161614]">
              {dateObj.day} {dateObj.month}
              {endObj ? ` – ${endObj.day} ${endObj.month}` : ''}
              {event.sessions && event.sessions.length > 1
                ? ` · ${event.sessions.length} func.`
                : event.timeText && event.timeText !== 'Varias horas'
                ? ` · ${event.timeText}`
                : ''}
            </span>
          </div>
        </div>

        <h3 className="mt-2 font-display text-lg font-bold leading-snug text-[#161614]">
          <button
            type="button"
            onClick={() => onOpenDetail(event)}
            className="text-left hover:underline decoration-[#1738B5] decoration-2 underline-offset-4"
          >
            {event.title}
          </button>
        </h3>

        <p className="mt-1.5 text-xs leading-relaxed text-[#52504A] line-clamp-2">
          {event.summary}
        </p>

        {/* Lugar, zona y tarifa */}
        <div className="mt-auto pt-3.5">
          <div className="space-y-1 border-t border-[#161614]/10 pt-2.5 text-xs">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate font-medium text-[#161614]">{event.venue}</span>
              <span className="shrink-0 text-[11px] text-[#52504A]">{ZONE_LABELS[event.zone]}</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              {event.creditHandle ? (
                <a
                  href={event.creditUrl || `https://www.instagram.com/${event.creditHandle.replace(/^@/, '')}/`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="truncate text-[11px] font-medium text-[#52504A] hover:text-[#1738B5] underline underline-offset-2"
                >
                  Vía {event.creditHandle}
                </a>
              ) : (
                <span className="text-[11px] text-[#6B6961]">Entradas</span>
              )}
              <span
                className={`shrink-0 font-bold ${
                  event.isFree ? 'text-[#1738B5]' : 'text-[#161614]'
                }`}
              >
                {event.priceText}
              </span>
            </div>
          </div>

          {/* Barra de acciones */}
          <div className="mt-3 flex items-center justify-between gap-2">
            <a
              href={event.ticketUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 bg-[#161614] px-3 py-1.5 text-xs font-semibold text-[#F5F2EA] hover:bg-[#1738B5] transition-colors"
            >
              {event.isSoldOut ? 'Ver ficha' : 'Entradas'}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>

            <div className="flex items-center gap-1.5 relative">
              <button
                type="button"
                onClick={handleShareDirect}
                aria-label={`Compartir enlace de ${event.title}`}
                title="Copiar enlace compartible"
                className="inline-flex h-8 w-8 items-center justify-center border border-[#161614]/20 bg-transparent text-[#161614] hover:border-[#161614] transition-colors"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-[#1738B5]" /> : <Share2 className="h-3.5 w-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => onToggleFavorite(event.id)}
                aria-pressed={isFavorite}
                aria-label={isFavorite ? `Quitar ${event.title} de Mis planes` : `Guardar ${event.title} en Mis planes`}
                className={`inline-flex h-8 items-center gap-1 border px-2.5 text-[11px] font-semibold transition-colors ${
                  isFavorite
                    ? 'border-[#161614] bg-[#C6F806] text-[#161614]'
                    : 'border-[#161614]/20 bg-transparent text-[#161614] hover:border-[#161614]'
                }`}
              >
                <Heart className={`h-3.5 w-3.5 ${isFavorite ? 'fill-[#161614]' : ''}`} />
                <span className="sr-only sm:not-sr-only">{isFavorite ? 'Guardado' : 'Guardar'}</span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setCalMenuOpen((v) => !v)}
                  aria-expanded={calMenuOpen}
                  aria-label={`Añadir ${event.title} al calendario`}
                  className="inline-flex h-8 w-8 items-center justify-center border border-[#161614]/20 bg-transparent text-[#161614] hover:border-[#161614] transition-colors"
                >
                  {icsDone ? <Check className="h-3.5 w-3.5 text-[#1738B5]" /> : <CalendarPlus className="h-3.5 w-3.5" />}
                </button>

                {calMenuOpen && (
                  <div className="absolute bottom-10 right-0 z-30 w-44 border border-[#161614]/20 bg-[#FAF8F3] p-1 shadow-xl">
                    <a
                      href={getGoogleCalendarUrl(event)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setCalMenuOpen(false)}
                      className="flex items-center justify-between px-2.5 py-2 text-xs font-medium text-[#161614] hover:bg-[#EAE5D9]"
                    >
                      Google Calendar
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={handleDownloadIcs}
                      className="flex w-full items-center justify-between px-2.5 py-2 text-xs font-medium text-[#161614] hover:bg-[#EAE5D9] text-left"
                    >
                      Descargar .ics
                      <CalendarPlus className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};
