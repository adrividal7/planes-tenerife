import React, { useEffect } from 'react';
import { ArrowUpRight, CheckCircle2, X, XCircle } from 'lucide-react';
import { SourceHealth } from '../types';

interface SourcesModalProps {
  open: boolean;
  generatedAt: string;
  sources: SourceHealth[];
  totalEvents: number;
  onClose: () => void;
}

export const SourcesModal: React.FC<SourcesModalProps> = ({
  open,
  generatedAt,
  sources,
  totalEvents,
  onClose,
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

  const updatedStr = new Date(generatedAt).toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sources-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl border border-[#161614]/20 bg-[#FAF8F3] text-[#161614] p-6 sm:p-8 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#161614]/15 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#52504A]">
              Auditoría en vivo
            </p>
            <h2 id="sources-modal-title" className="mt-1 font-display text-2xl font-bold text-[#161614]">
              Fuentes rastreadas en Tenerife
            </h2>
            <p className="mt-1 text-xs text-[#52504A]">
              Última sincronización: <strong className="text-[#161614]">{updatedStr}</strong> · {totalEvents} eventos únicos
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana de fuentes"
            className="flex h-9 w-9 items-center justify-center border border-[#161614]/20 text-[#161614] hover:border-[#161614]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 divide-y divide-[#161614]/10 max-h-[55vh] overflow-y-auto">
          {sources.map((src) => (
            <div key={src.id} className="flex items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {src.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-[#1738B5] shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 text-rose-700 shrink-0" />
                )}
                <div className="min-w-0">
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sm font-semibold text-[#161614] hover:text-[#1738B5] truncate"
                  >
                    {src.name}
                    <ArrowUpRight className="h-3.5 w-3.5 opacity-70" />
                  </a>
                  {src.error && <p className="text-[11px] text-rose-700 truncate">{src.error}</p>}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0 text-xs">
                <span className="bg-[#EAE5D9] px-2.5 py-1 font-bold text-[#161614]">
                  {src.count} ev.
                </span>
                <span className="text-[#6B6961] w-12 text-right font-mono">
                  {(src.durationMs / 1000).toFixed(1)}s
                </span>
              </div>
            </div>
          ))}
        </div>

        <p className="mt-5 border-t border-[#161614]/15 pt-4 text-xs leading-relaxed text-[#52504A]">
          Los precios se verifican estrictamente: solo se marcan como entrada libre los actos que lo
          confirman de forma explícita en su ficha oficial. Cuando un recinto no publica tarifa, se
          muestra «Consultar» o «Ver entradas» para evitar falsos gratuitos.
        </p>
      </div>
    </div>
  );
};
