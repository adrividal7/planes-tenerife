import React, { useEffect } from 'react';
import { ArrowUpRight, CalendarPlus, Trash2, X } from 'lucide-react';
import { TenerifeEvent } from '../types';
import { CATEGORY_META, formatCardDate } from '../utils/format';
import { downloadEventIcs, getGoogleCalendarUrl } from '../utils/calendar';

interface FavoritesDrawerProps {
  open: boolean;
  events: TenerifeEvent[];
  onClose: () => void;
  onRemove: (id: string) => void;
  onClearAll: () => void;
  onOpenDetail: (ev: TenerifeEvent) => void;
}

export const FavoritesDrawer: React.FC<FavoritesDrawerProps> = ({
  open,
  events,
  onClose,
  onRemove,
  onClearAll,
  onOpenDetail,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const sorted = [...events].sort((a, b) => a.startDate.localeCompare(b.startDate));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="favorites-drawer-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex justify-end bg-[#161614]/55 backdrop-blur-[2px]"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col border-l border-[#161614]/20 bg-[#FAF8F3] text-[#161614] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#161614]/15 px-6 py-5">
          <div>
            <h2 id="favorites-drawer-title" className="font-display text-xl font-bold text-[#161614]">
              Mis planes guardados
            </h2>
            <p className="text-xs text-[#52504A] mt-0.5">
              {sorted.length} {sorted.length === 1 ? 'evento guardado' : 'eventos guardados'} · almacenamiento local
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel de Mis planes"
            className="flex h-9 w-9 items-center justify-center border border-[#161614]/20 text-[#161614] hover:border-[#161614]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {sorted.length === 0 ? (
            <div className="py-16 text-left border-t border-[#161614]/15 pt-6">
              <p className="font-display text-lg font-bold text-[#161614]">
                Tu selección personal está vacía.
              </p>
              <p className="mt-2 text-sm text-[#52504A] leading-relaxed">
                Pulsa «Guardar» en cualquier concierto, monólogo o festival de Tenerife para reunir
                tus fechas aquí y exportarlas a Google Calendar o como archivo .ics.
              </p>
            </div>
          ) : (
            sorted.map((ev) => {
              const d = formatCardDate(ev.startDate);
              const cat = CATEGORY_META[ev.category];
              return (
                <div key={ev.id} className="border-b border-[#161614]/15 pb-5">
                  <div className="flex items-baseline justify-between gap-2 text-xs text-[#52504A]">
                    <span className="font-semibold text-[#161614]">
                      {cat.discipline} / {d.day} {d.month} {d.year}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemove(ev.id)}
                      aria-label={`Quitar ${ev.title} de Mis planes`}
                      className="text-[#6B6961] hover:text-[#161614] p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <h3 className="mt-1.5 font-display text-base font-bold text-[#161614] leading-snug">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenDetail(ev);
                      }}
                      className="text-left hover:underline decoration-[#1738B5] underline-offset-4"
                    >
                      {ev.title}
                    </button>
                  </h3>

                  <p className="mt-1 text-xs text-[#52504A]">
                    {ev.venue} · <strong className="text-[#161614]">{ev.priceText}</strong>
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <a
                      href={ev.ticketUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 bg-[#161614] px-3 py-1.5 text-[11px] font-semibold text-[#F5F2EA] hover:bg-[#1738B5]"
                    >
                      Entradas
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                    <a
                      href={getGoogleCalendarUrl(ev)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 border border-[#161614]/20 px-2.5 py-1.5 text-[11px] font-medium text-[#161614] hover:border-[#161614]"
                    >
                      Google Cal
                    </a>
                    <button
                      type="button"
                      onClick={() => downloadEventIcs(ev)}
                      className="inline-flex items-center gap-1 border border-[#161614]/20 px-2.5 py-1.5 text-[11px] font-medium text-[#161614] hover:border-[#161614]"
                    >
                      <CalendarPlus className="h-3 w-3" />
                      .ics
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {sorted.length > 0 && (
          <div className="border-t border-[#161614]/15 px-6 py-4 flex items-center justify-between text-xs">
            <span className="text-[#6B6961]">Solo guardado en este navegador</span>
            <button
              type="button"
              onClick={onClearAll}
              className="font-semibold text-[#161614] underline underline-offset-4 hover:text-[#1738B5]"
            >
              Vaciar lista
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
