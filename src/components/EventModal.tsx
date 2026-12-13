import React, { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarPlus, Check, Heart, Share2, X } from 'lucide-react';
import { TenerifeEvent } from '../types';
import {
  CATEGORY_META,
  ZONE_LABELS,
  formatCardDate,
  formatFullDate,
  formatRelativeCountdown,
} from '../utils/format';
import { downloadEventIcs, getGoogleCalendarUrl } from '../utils/calendar';

interface EventModalProps {
  event: TenerifeEvent | null;
  isFavorite: boolean;
  onToggleFavorite: (id: string) => void;
  onClose: () => void;
}

export const EventModal: React.FC<EventModalProps> = ({
  event,
  isFavorite,
  onToggleFavorite,
  onClose,
}) => {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!event) return;
    setStatusMessage(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [event, onClose]);

  if (!event) return null;

  const cat = CATEGORY_META[event.category];
  const dateObj = formatCardDate(event.startDate);
  const countdown = formatRelativeCountdown(event.startDate);

  const showNotice = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 2600);
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?evento=${encodeURIComponent(event.id)}`;
    const shareData = {
      title: `${event.title} · Planes Tenerife`,
      text: `${event.title} (${formatFullDate(event.startDate)}) en ${event.venue}`,
      url: shareUrl,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {}
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl);
      showNotice('Enlace compartible copiado al portapapeles.');
    }
  };

  const handleDownloadIcs = () => {
    downloadEventIcs(event);
    showNotice('Archivo .ics descargado para tu calendario.');
  };

  const handleToggleFav = () => {
    onToggleFavorite(event.id);
    showNotice(isFavorite ? 'Eliminado de Mis planes (guardado local).' : 'Guardado en Mis planes (este dispositivo).');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-event-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto border border-[#161614]/20 bg-[#FAF8F3] text-[#161614] shadow-2xl"
      >
        {/* Cabecera fija sin texto sobre imagen */}
        <div className="flex items-center justify-between border-b border-[#161614]/15 px-6 py-4">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span>
              {cat.discipline} / {dateObj.year}
            </span>
            {event.isSoldOut && (
              <span className="bg-[#161614] px-2 py-0.5 text-[11px] font-bold text-[#F5F2EA]">
                Agotado
              </span>
            )}
            {!event.isSoldOut && event.isLastTickets && (
              <span className="bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">
                Últimas entradas
              </span>
            )}
            {event.priceDropFrom && (
              <span className="bg-[#1738B5] px-2 py-0.5 text-[11px] font-bold text-[#F5F2EA]">
                Baja desde {event.priceDropFrom}€
              </span>
            )}
            {event.hasNewDate && (
              <span className="border border-[#161614] bg-[#F5F2EA] px-2 py-0.5 text-[11px] font-bold text-[#161614]">
                Nueva fecha
              </span>
            )}
            {event.isNew && (
              <span className="border border-[#161614] bg-[#C6F806] px-2 py-0.5 text-[11px] font-bold text-[#161614]">
                Recién anunciado
              </span>
            )}
            {event.isFutureRadar && !event.isLastTickets && !event.isSoldOut && (
              <span className="bg-[#C6F806] px-2 py-0.5 text-[11px] font-bold text-[#161614]">
                {countdown}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ficha del evento"
            className="flex h-9 w-9 items-center justify-center border border-[#161614]/20 text-[#161614] hover:border-[#161614]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Imagen respetando proporción original */}
        {event.image && (
          <div className="flex max-h-80 w-full items-center justify-center bg-[#EAE5D9] p-4 border-b border-[#161614]/10">
            <img
              src={event.image}
              alt={`Cartel de ${event.title}`}
              className="max-h-72 w-auto object-contain"
            />
          </div>
        )}

        <div className="p-6 sm:p-8">
          <h2 id="modal-event-title" className="font-display text-2xl sm:text-3xl font-bold leading-tight text-[#161614]">
            {event.title}
          </h2>

          <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#4A4944]">
            {event.summary}
          </p>

          {/* Tabla de metadatos limpia */}
          <dl className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 border-y border-[#161614]/15 py-5 text-sm">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6961]">Fecha y hora</dt>
              <dd className="mt-1 font-medium text-[#161614]">
                {formatFullDate(event.startDate, event.endDate)}
                {event.timeText && event.timeText !== 'Varias horas' ? ` · ${event.timeText} h` : ''}
                {event.timeText === 'Varias horas' ? ' · Varios horarios' : ''}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6961]">Recinto y zona</dt>
              <dd className="mt-1 font-medium text-[#161614]">
                {event.venue} · {ZONE_LABELS[event.zone]}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6961]">Entradas</dt>
              <dd className="mt-1 font-bold text-[#161614]">{event.priceText}</dd>
            </div>
            {event.creditHandle && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6961]">Créditos</dt>
                <dd className="mt-1">
                  <a
                    href={event.creditUrl || `https://www.instagram.com/${event.creditHandle.replace(/^@/, '')}/`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#1738B5] hover:underline underline-offset-4"
                  >
                    Vía {event.creditHandle}
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </dd>
              </div>
            )}
          </dl>

          {event.sessions && event.sessions.length > 0 && (
            <div className="mt-5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6961] mb-2">
                Funciones y horarios ({event.sessions.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {event.sessions.map((s) => (
                  <span
                    key={s}
                    className="border border-[#161614]/20 bg-[#EAE5D9]/60 px-2.5 py-1 text-xs font-medium text-[#161614]"
                  >
                    {s}
                  </span>
                ))}
              </div>
            </div>
          )}

          {event.highlights.length > 0 && (
            <div className="mt-5">
              <div className="flex flex-wrap gap-2">
                {event.highlights.map((h) => (
                  <span
                    key={h}
                    className="border border-[#161614]/20 bg-[#F5F2EA] px-2.5 py-1 text-xs font-medium text-[#161614]"
                  >
                    {h}
                  </span>
                ))}
              </div>
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="mt-5 flex items-center gap-2 border border-[#161614]/20 bg-[#C6F806]/50 px-3.5 py-2 text-xs font-semibold text-[#161614]"
            >
              <Check className="h-4 w-4 shrink-0" />
              {statusMessage}
            </div>
          )}

          {/* Acciones */}
          <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-t border-[#161614]/15 pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleFav}
                aria-pressed={isFavorite}
                className={`inline-flex items-center gap-1.5 border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  isFavorite
                    ? 'border-[#161614] bg-[#C6F806] text-[#161614]'
                    : 'border-[#161614]/25 text-[#161614] hover:border-[#161614]'
                }`}
              >
                <Heart className={`h-3.5 w-3.5 ${isFavorite ? 'fill-[#161614]' : ''}`} />
                {isFavorite ? 'Guardado' : 'Guardar'}
              </button>

              <a
                href={getGoogleCalendarUrl(event)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 border border-[#161614]/25 px-3 py-2 text-xs font-semibold text-[#161614] hover:border-[#161614]"
              >
                Google Cal
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>

              <button
                type="button"
                onClick={handleDownloadIcs}
                className="inline-flex items-center gap-1 border border-[#161614]/25 px-3 py-2 text-xs font-semibold text-[#161614] hover:border-[#161614]"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                .ics
              </button>

              <button
                type="button"
                onClick={handleShare}
                aria-label="Compartir enlace del evento"
                className="inline-flex items-center justify-center border border-[#161614]/25 p-2 text-[#161614] hover:border-[#161614]"
              >
                <Share2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <a
              href={event.ticketUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 bg-[#161614] px-5 py-2.5 text-xs font-bold text-[#F5F2EA] hover:bg-[#1738B5] transition-colors"
            >
              {event.priceText !== 'Consultar' && event.priceText !== 'Ver entradas'
                ? `Entradas · ${event.priceText}`
                : 'Ir a entradas oficiales'}
              <ArrowUpRight className="h-4 w-4" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
