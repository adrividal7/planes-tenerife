import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { daysBetween, normalizeForCompare, todayIso } from './utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.resolve(__dirname, 'state-history.json');

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
      if (parsed && parsed.events) return { isBootstrap: false, state: parsed };
    }
  } catch {}
  return {
    isBootstrap: true,
    state: {
      initializedAt: todayIso(),
      events: {},
    },
  };
}

function saveState(state) {
  try {
    const today = todayIso();
    // Purgar entradas que no se han visto en los últimos 30 días
    for (const [id, entry] of Object.entries(state.events)) {
      if (entry.lastSeenAt && daysBetween(entry.lastSeenAt, today) > 30) {
        delete state.events[id];
      }
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.log(`  ⚠ No se pudo guardar state-history.json: ${err.message}`);
  }
}

/**
 * Compara la cartelera actual contra el histórico diario (state-history.json) para detectar:
 * - Recién anunciados (firstSeenAt <= 5 días, tras la inicialización)
 * - Transición o alerta de "Últimas entradas"
 * - Transición a "Agotado"
 * - Bajada de precio frente al último precio registrado
 * - Ampliación de fechas / 2ª función del mismo título
 */
export function applyStateTracking(events) {
  const today = todayIso();
  const { isBootstrap, state } = loadState();

  // Contar cuántas fechas distintas aparecen hoy para un mismo título normalizado (para detectar 2ª función)
  const titleDateMap = new Map();
  for (const ev of events) {
    const key = normalizeForCompare(ev.title);
    if (!titleDateMap.has(key)) titleDateMap.set(key, new Set());
    titleDateMap.get(key).add(ev.startDate);
  }

  let newCount = 0;
  let lastTicketsCount = 0;
  let priceDropCount = 0;

  const updated = events.map((ev) => {
    const prev = state.events[ev.id];
    const titleKey = normalizeForCompare(ev.title);
    const currentDatesCount = titleDateMap.get(titleKey)?.size || 1;
    const normAll = normalizeForCompare(`${ev.title} ${ev.summary} ${ev.highlights.join(' ')}`);

    // Señales explícitas en texto
    const textSaysLastTickets =
      /\b(ultimas entradas|pocas entradas|casi agotad|ultimas plazas|entradas vuelan|a punto de agotarse)\b/.test(
        normAll
      );
    const textSaysNewDate = /\b(segunda fecha|2a fecha|nueva funcion|nueva fecha|ampliado)\b/.test(normAll);

    const isLastTickets = Boolean(ev.isLastTickets || textSaysLastTickets);
    const isSoldOut = Boolean(ev.isSoldOut);

    let firstSeenAt = prev?.firstSeenAt || today;
    let isNew = false;
    let priceDropFrom = null;
    let hasNewDate = textSaysNewDate;

    if (!prev) {
      // Si es la primera ejecución histórica (bootstrap), no etiquetamos los 450 actuales como "Nuevo" hoy;
      // a partir del siguiente escaneo cualquier aparición nueva sí se marcará como recién anunciada.
      firstSeenAt = isBootstrap ? '2000-01-01' : today;
      isNew = !isBootstrap;
    } else {
      isNew = prev.firstSeenAt !== '2000-01-01' && daysBetween(prev.firstSeenAt, today) <= 5;
      if (
        prev.lastPrice !== null &&
        prev.lastPrice !== undefined &&
        ev.priceMin !== null &&
        ev.priceMin > 0 &&
        ev.priceMin < prev.lastPrice - 0.5
      ) {
        priceDropFrom = prev.lastPrice;
      }
      if (prev.datesCount && currentDatesCount > prev.datesCount) {
        hasNewDate = true;
      }
    }

    const alerts = [];
    if (isSoldOut) alerts.push('Agotado');
    else if (isLastTickets) alerts.push('Últimas entradas');
    if (priceDropFrom !== null) alerts.push(`Baja desde ${priceDropFrom}€`);
    if (hasNewDate) alerts.push('Nueva fecha');
    if (isNew) alerts.push('Recién anunciado');

    if (isNew) newCount++;
    if (isLastTickets && !isSoldOut) lastTicketsCount++;
    if (priceDropFrom !== null) priceDropCount++;

    // Guardar estado actualizado para el siguiente día
    state.events[ev.id] = {
      firstSeenAt,
      lastSeenAt: today,
      lastPrice: ev.priceMin !== null ? ev.priceMin : (prev?.lastPrice ?? null),
      wasSoldOut: isSoldOut,
      wasLastTickets: isLastTickets,
      datesCount: Math.max(currentDatesCount, prev?.datesCount || 1),
    };

    const nextHighlights = [...ev.highlights];
    if (priceDropFrom !== null && !nextHighlights.some((h) => /baja/i.test(h))) {
      nextHighlights.unshift(`Bajada de precio (antes ${priceDropFrom}€)`);
    } else if (isLastTickets && !isSoldOut && !nextHighlights.some((h) => /últimas|vuelan/i.test(h))) {
      nextHighlights.unshift('Últimas entradas');
    }

    return {
      ...ev,
      firstSeenAt: firstSeenAt === '2000-01-01' ? undefined : firstSeenAt,
      isNew,
      isLastTickets,
      isSoldOut,
      priceDropFrom: priceDropFrom ?? undefined,
      hasNewDate: hasNewDate || undefined,
      alerts,
      highlights: nextHighlights.slice(0, 3),
    };
  });

  saveState(state);

  if (isBootstrap) {
    console.log(
      `  ✓ Histórico de cambios inicializado (${updated.length} eventos base; a partir de mañana se detectarán novedades y cambios de precio/estado).`
    );
  } else {
    console.log(
      `  ✓ Seguimiento diario: ${newCount} recién anunciados · ${lastTicketsCount} últimas entradas · ${priceDropCount} bajadas de precio`
    );
  }

  return updated;
}
