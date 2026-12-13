import crypto from 'crypto';
import { cleanText, daysBetween, hasExplicitOutsideTenerife, normalizeForCompare, todayIso } from './utils.mjs';
import { runAICuration } from './ai.mjs';
import { applyStateTracking } from './state.mjs';

const ICONIC_VENUES = [
  'auditorio de tenerife',
  'adan martin',
  'teatro leal',
  'teatro guimera',
  'paraninfo',
  'teatro el sauzal',
  'infanta leonor',
  'auditorio de adeje',
  'espacio la granja',
  'aguere',
  'santiago martin',
  'recinto ferial',
  'piramide de arona',
  'magma arte',
  'puerto de santa cruz',
  'recinto portuario',
  'explanada del muelle',
  'teobaldo power',
  'heliodoro',
  'hard rock hotel tenerife',
  'golf costa adeje',
];

const HIGH_DEMAND_KEYWORDS = [
  'gira', 'tour', 'sinfonica', 'opera', 'musical', 'candlelight', 'estreno',
  'segunda fecha', 'nueva funcion', 'ultimas entradas', 'preventa', 'sold out',
  'monologo', 'stand up', 'comedia', 'festival', 'fest', 'xoel', 'tributo',
  'filarmonica', 'jazz', 'speakeasy', 'jury experience', 'bresh', 'lala music',
  'cook music', 'phe festival', 'penon fest', 'sunblast', 'kike perez', 'abubukaka',
  'aaron gomez', 'dario lopez', 'omayra', 'petite lorena', 'juan davila', 'grison',
];

const CATEGORY_LABELS = {
  comedia: 'Comedia y humor',
  musica: 'Música en directo',
  teatro: 'Teatro y artes escénicas',
  festivales: 'Festival',
  'cine-cultura': 'Cine y cultura',
  experiencias: 'Experiencia y ocio',
  familia: 'Plan familiar',
};

const ZONE_LABELS = {
  'area-metro': 'Santa Cruz · La Laguna',
  norte: 'Norte de Tenerife',
  sur: 'Sur de Tenerife',
  isla: 'Tenerife',
};

function tokenize(title) {
  const stop = new Set([
    'de', 'la', 'el', 'en', 'y', 'a', 'los', 'las', 'del', 'un', 'una', 'con', 'por', 'para',
    'tenerife', 'santa', 'cruz', 'laguna', 'entradas', 'teatro', 'auditorio', 'concierto', '2026', '2027',
  ]);
  return normalizeForCompare(title)
    .split(' ')
    .filter((w) => w.length >= 3 && !stop.has(w));
}

function areTitlesSimilar(titleA, titleB) {
  const normA = normalizeForCompare(titleA);
  const normB = normalizeForCompare(titleB);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if ((normA.length >= 10 && normB.includes(normA)) || (normB.length >= 10 && normA.includes(normB))) {
    return true;
  }

  const tokA = new Set(tokenize(titleA));
  const tokB = new Set(tokenize(titleB));
  if (tokA.size === 0 || tokB.size === 0) return false;

  let inter = 0;
  for (const w of tokA) if (tokB.has(w)) inter++;
  const union = new Set([...tokA, ...tokB]).size;
  return inter / union >= 0.6;
}

function isBetterImage(candidate, current) {
  if (!candidate) return false;
  if (!current) return true;
  const candThumb = /thumbnail|130x130|no_image/i.test(candidate);
  const currThumb = /thumbnail|130x130|no_image/i.test(current);
  if (currThumb && !candThumb) return true;
  return false;
}

function buildSummary(ev) {
  const desc = cleanText(ev.description || '');
  // Si tenemos una descripción real y sustanciosa (no genérica), limpiarla y acortarla
  if (
    desc.length >= 45 &&
    !/^Categoría en Lagenda|^Entradas (disponibles|oficiales) en Entrees/i.test(desc)
  ) {
    return desc.length > 190 ? desc.slice(0, 187).replace(/\s+\S*$/, '') + '…' : desc;
  }

  const catLabel = CATEGORY_LABELS[ev.category] || 'Evento';
  const zoneLabel = ZONE_LABELS[ev.zone] || 'Tenerife';
  const venuePart = ev.venue && ev.venue !== 'Tenerife' ? `en ${ev.venue}` : `en ${zoneLabel}`;
  const pricePart = ev.isFree
    ? 'Acceso gratuito.'
    : ev.priceMin !== null
    ? `Entradas ${ev.priceText.toLowerCase()}.`
    : 'Entradas y detalles disponibles en la web oficial.';

  return `${catLabel} ${venuePart}. ${pricePart}`;
}

function scoreEvent(ev, today) {
  let score = 28;
  const highlights = [];
  const tags = new Set();

  const daysUntil = daysBetween(today, ev.startDate);
  const normVenue = normalizeForCompare(ev.venue);
  const normTitle = normalizeForCompare(ev.title);
  const normAll = normalizeForCompare(`${ev.title} ${ev.description || ''} ${ev.venue}`);

  // 1. Categoría de alta demanda
  if (ev.category === 'festivales') {
    score += 22;
    highlights.push('Gran festival en la isla');
    tags.add('Festival');
  } else if (ev.category === 'comedia') {
    score += 18;
    highlights.push('Comedia · suele llenarse rápido');
    tags.add('Comedia');
  } else if (ev.category === 'musica') {
    score += 13;
    tags.add('Música');
  } else if (ev.category === 'teatro') {
    score += 11;
    tags.add('Artes escénicas');
  } else if (ev.category === 'experiencias') {
    score += 9;
    tags.add('Experiencia');
  }

  // 2. Recinto emblemático de Tenerife
  if (ICONIC_VENUES.some((v) => normVenue.includes(v))) {
    score += 16;
    if (highlights.length < 3) highlights.push('Recinto top · aforo buscado');
  }

  // 3. Señales de escasez / alta demanda
  if (ev.isLastTickets || /ultimas entradas|pocas entradas|segunda fecha|nueva funcion/i.test(normAll)) {
    score += 15;
    highlights.unshift('Alta demanda / oferta activa');
    tags.add('Alta demanda');
  }
  if (ev.isMajorFestival) {
    score += 15;
  }
  if (ev.feverTop) {
    score += 10;
    highlights.push('Top tendencias en Fever');
  }

  // 4. Palabras clave de giras / formatos top
  const kwHits = HIGH_DEMAND_KEYWORDS.filter((k) => normTitle.includes(k)).length;
  if (kwHits >= 2) {
    score += 12;
  } else if (kwHits === 1) {
    score += 7;
  }

  // 5. Fuente de venta directa de entradas + confirmación multi-fuente
  const hasDirectTicketer = ev.sources.some((s) =>
    ['tickety', 'entrees', 'auditorio', 'festivals', 'fever'].includes(s.id)
  );
  if (hasDirectTicketer) {
    score += 9;
  }
  if (ev.sources.length >= 2) {
    score += 10;
    highlights.push(`En ${ev.sources.length} fuentes`);
  }

  // 6. Factor calendario (planificación a futuro vs inminente)
  if (daysUntil >= 14 && daysUntil <= 300 && hasDirectTicketer) {
    score += 9;
    highlights.push(`Preventa · en ${daysUntil} días`);
    tags.add('Anticipada');
  } else if (daysUntil >= 0 && daysUntil <= 4) {
    score += 5;
    tags.add('Este finde / Ya');
  }

  // 7. Bonus por tener buena ficha (imagen real + precio claro)
  if (ev.image && !/thumbnail|no_image/i.test(ev.image)) score += 3;
  if (ev.priceMin !== null && ev.priceMin > 0) score += 2;
  if (ev.isFree) tags.add('Gratis');

  score = Math.max(10, Math.min(98, Math.round(score)));

  // Determinar si entra en el Radar "Antes de que se agoten" (eventos top a futuro, selección curada)
  const isFutureRadar =
    !ev.isSoldOut &&
    daysUntil >= 12 &&
    daysUntil <= 365 &&
    (score >= 76 ||
      ev.isMajorFestival ||
      (ev.category === 'comedia' && hasDirectTicketer) ||
      (ev.category === 'festivales' && hasDirectTicketer && daysUntil >= 12));

  let urgency = 'normal';
  if (ev.isLastTickets || score >= 85) {
    urgency = 'hot';
  } else if (isFutureRadar && score >= 68) {
    urgency = 'early-bird';
  } else if (score >= 62) {
    urgency = 'recommended';
  }

  if (ev.isSoldOut) {
    highlights.unshift('Agotado');
    tags.add('Agotado');
  }

  return {
    hypeScore: score,
    urgency,
    isFutureRadar,
    highlights: highlights.slice(0, 3),
    tags: [...tags].slice(0, 4),
  };
}

/**
 * Gancho opcional preparado para futura curación con Gemini API.
 * Actualmente no requiere ninguna API key (curación 100% basada en reglas locales).
 */
export async function enrichWithAI(events) {
  // Si en el futuro decides añadir GEMINI_API_KEY, aquí puedes enriquecer resúmenes y hypeScore.
  return events;
}

export async function curateEvents(rawEvents) {
  const today = todayIso();

  // 1. Filtrar eventos ya pasados y aplicar salvaguarda geográfica estricta de Tenerife
  const active = rawEvents.filter((ev) => {
    if (!ev.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(ev.startDate)) return false;
    const effectiveEnd = ev.endDate && ev.endDate >= ev.startDate ? ev.endDate : ev.startDate;
    if (effectiveEnd < today) return false;
    if (hasExplicitOutsideTenerife(`${ev.venue || ''} ${ev.city || ''} ${ev.ticketUrl || ''}`)) {
      return false;
    }
    return true;
  });

  // Ordenar por prioridad descendente antes de deduplicar para que las fuentes oficiales/ticketeras sean la base
  active.sort((a, b) => (b.priority || 0) - (a.priority || 0));

  // 2. Deduplicación inteligente entre fuentes
  const merged = [];

  for (const ev of active) {
    const existing = merged.find((m) => {
      const diff = Math.abs(daysBetween(m.startDate, ev.startDate));
      return diff <= 2 && areTitlesSimilar(m.title, ev.title);
    });

    if (existing) {
      // Añadir fuente si no estaba
      if (!existing.sources.some((s) => s.id === ev.source.id)) {
        existing.sources.push(ev.source);
      }
      // Mejorar imagen si la nueva es mejor
      if (isBetterImage(ev.image, existing.image)) {
        existing.image = ev.image;
      }
      // Mejorar precio: priorizar siempre precio real > 0 frente a desconocido o gratis dudoso
      if (ev.priceMin !== null && ev.priceMin > 0) {
        if (existing.priceMin === null || existing.priceMin === 0 || ev.priceMin < existing.priceMin) {
          existing.priceMin = ev.priceMin;
          existing.priceText = ev.priceText;
          existing.isFree = false;
        }
      } else if (existing.priceMin === null && ev.isFree) {
        existing.priceMin = 0;
        existing.priceText = ev.priceText || 'Gratis';
        existing.isFree = true;
      }
      // Mejorar rango de fechas (conservar la fecha fin más amplia si es el mismo espectáculo)
      if (ev.endDate && (!existing.endDate || ev.endDate > existing.endDate)) {
        existing.endDate = ev.endDate;
      }
      if (Array.isArray(ev.sessions) && ev.sessions.length > (existing.sessions?.length || 0)) {
        existing.sessions = ev.sessions;
      }
      // Mejorar hora
      if (!existing.timeText && ev.timeText) {
        existing.timeText = ev.timeText;
      }
      // Mejorar descripción
      if ((ev.description || '').length > (existing.description || '').length) {
        existing.description = ev.description;
      }
      // Mejorar zona si estaba genérica
      if (existing.zone === 'isla' && ev.zone !== 'isla') {
        existing.zone = ev.zone;
      }
      // Mejorar recinto si estaba genérico
      if (/^tenerife/i.test(existing.venue) && ev.venue && !/^tenerife/i.test(ev.venue)) {
        existing.venue = ev.venue;
      }
      if (ev.isLastTickets) existing.isLastTickets = true;
      if (ev.isSoldOut) existing.isSoldOut = true;
      if (ev.isMajorFestival) existing.isMajorFestival = true;
      if (ev.feverTop) existing.feverTop = true;
      if (!existing.creditHandle && ev.creditHandle) {
        existing.creditHandle = ev.creditHandle;
        existing.creditUrl = ev.creditUrl;
      }
    } else {
      merged.push({
        ...ev,
        sources: [ev.source],
      });
    }
  }

  // 3. Scoring, resúmenes y formato final
  let curated = merged.map((ev) => {
    // Salvaguarda final de coherencia precio/gratis
    if (ev.priceMin !== null && ev.priceMin > 0) {
      ev.isFree = false;
    } else if (ev.priceMin === 0 && !ev.isFree) {
      ev.priceMin = null;
      ev.priceText = 'Consultar';
    }

    const scoring = scoreEvent(ev, today);
    const idHash = crypto
      .createHash('sha1')
      .update(`${normalizeForCompare(ev.title)}|${ev.startDate}`)
      .digest('hex')
      .slice(0, 12);

    return {
      id: `tf-${idHash}`,
      title: ev.title,
      summary: buildSummary(ev),
      category: ev.category,
      tags: scoring.tags,
      startDate: ev.startDate,
      endDate: ev.endDate || undefined,
      timeText: ev.timeText || undefined,
      sessions: Array.isArray(ev.sessions) && ev.sessions.length > 0 ? ev.sessions : undefined,
      venue: ev.venue || 'Tenerife',
      city: ev.city || 'Tenerife',
      zone: ev.zone || 'isla',
      priceMin: ev.priceMin ?? null,
      priceText: ev.priceText || 'Consultar',
      isFree: Boolean(ev.isFree),
      image: ev.image || null,
      ticketUrl: ev.ticketUrl,
      sources: ev.sources,
      hypeScore: scoring.hypeScore,
      urgency: scoring.urgency,
      highlights: scoring.highlights,
      isFutureRadar: scoring.isFutureRadar,
      isSoldOut: Boolean(ev.isSoldOut),
      isLastTickets: Boolean(ev.isLastTickets),
      ...(ev.creditHandle ? { creditHandle: ev.creditHandle, creditUrl: ev.creditUrl } : {}),
    };
  });

  // 4. Enriquecimiento incremental con Gemini API (si hay GEMINI_API_KEY) + caché
  const { events: aiEvents, editorial, aiStats } = await runAICuration(curated);

  // 5. Seguimiento de cambios entre días (recién anunciados, últimas entradas, bajadas de precio, agotado)
  const finalEvents = applyStateTracking(aiEvents);

  return { events: finalEvents, editorial, aiStats };
}
