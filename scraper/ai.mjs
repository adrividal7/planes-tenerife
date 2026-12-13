import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { todayIso } from './utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CACHE_FILE = path.resolve(__dirname, 'ai-cache.json');
const CACHE_VERSION = 1;
const BATCH_SIZE = 35;
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const REQUEST_SPACING_MS = 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callWithFallback(fn, primaryModel, label) {
  // 1. Intentar primero con el modelo elegido por el usuario (ej. gemini-4-hydrogen)
  try {
    return { result: await fn(primaryModel), usedModel: primaryModel };
  } catch (err) {
    const msg = String(err?.message || err);
    const isTransient = /429|503|high demand|rate limit|quota|resource_exhausted|overloaded/i.test(msg);
    if (!isTransient || primaryModel === FALLBACK_MODEL) {
      throw err;
    }
    console.log(`  ↪ ${primaryModel} saturado/limitado en ${label}; usando fallback ${FALLBACK_MODEL}...`);
  }

  // 2. Fallback rápido a gemini-3.5-flash-lite (mayor cuota Free Tier y menor latencia)
  try {
    return { result: await fn(FALLBACK_MODEL), usedModel: FALLBACK_MODEL };
  } catch (err2) {
    const msg2 = String(err2?.message || err2);
    if (/429|503|high demand|rate limit/i.test(msg2)) {
      const retryMatch = msg2.match(/retry in\s+(\d+)\s*s/i);
      const waitSec = retryMatch ? Math.min(35, parseInt(retryMatch[1], 10) + 2) : 20;
      console.log(`  ⏳ Esperando ${waitSec}s para reintentar ${label} con ${FALLBACK_MODEL}...`);
      await sleep(waitSec * 1000);
      return { result: await fn(FALLBACK_MODEL), usedModel: FALLBACK_MODEL };
    }
    throw err2;
  }
}

const VALID_CATEGORIES = new Set([
  'comedia',
  'musica',
  'teatro',
  'festivales',
  'cine-cultura',
  'experiencias',
  'familia',
]);

/** Carga variables desde .env local si no están ya en process.env */
export function loadLocalEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && !process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // ignorar errores de lectura de .env
  }
}

function loadCache() {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
      if (parsed && parsed.version === CACHE_VERSION && parsed.events) {
        return parsed;
      }
    }
  } catch {}
  return { version: CACHE_VERSION, events: {}, digest: null };
}

function saveCache(cache) {
  try {
    // Limpiar eventos no vistos hace > 45 días
    const cutoff = Date.now() - 45 * 86400000;
    for (const [id, entry] of Object.entries(cache.events)) {
      if (entry.seenAt && entry.seenAt < cutoff) {
        delete cache.events[id];
      }
    }
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');
  } catch (err) {
    console.log(`  ⚠ No se pudo guardar ai-cache.json: ${err.message}`);
  }
}

function parseJsonSafe(text) {
  if (!text) return null;
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {}
    }
    return null;
  }
}

const BATCH_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          cleanTitle: { type: 'string' },
          summary: { type: 'string' },
          category: {
            type: 'string',
            enum: ['comedia', 'musica', 'teatro', 'festivales', 'cine-cultura', 'experiencias', 'familia'],
          },
          hypeScore: { type: 'integer' },
          radarReason: { type: 'string' },
          isNoise: { type: 'boolean' },
        },
        required: ['id', 'cleanTitle', 'summary', 'category', 'hypeScore', 'radarReason', 'isNoise'],
      },
    },
  },
  required: ['items'],
};

const DIGEST_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    intro: { type: 'string' },
    picks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['id', 'note'],
      },
    },
  },
  required: ['headline', 'intro', 'picks'],
};

async function curateBatch(ai, model, batch) {
  const compactInput = batch.map((ev) => ({
    id: ev.id,
    title: ev.title,
    venue: ev.venue,
    zone: ev.zone,
    date: ev.startDate,
    price: ev.priceText,
    rawCategory: ev.category,
    rawSummary: ev.summary,
    sources: ev.sources.map((s) => s.name),
  }));

  const interaction = await ai.interactions.create({
    model,
    store: false,
    system_instruction:
      'Eres el editor cultural de "Planes Tenerife", una agenda exigente de ocio en Tenerife. ' +
      'Para cada evento recibido devuelve JSON limpio en español de España (Canarias): ' +
      '1) cleanTitle: limpia repeticiones innecesarias del recinto o ciudad dentro del título sin perder el nombre del artista/obra. ' +
      '2) summary: resumen editorial natural de 1-2 frases (máx. 165 caracteres) explicando qué es el plan y su atractivo real; NUNCA inventes fechas ni precios. ' +
      '3) category: la categoría más precisa entre comedia, musica, teatro, festivales, cine-cultura, experiencias, familia. ' +
      '4) hypeScore (15-98): evalúa el tirón real en Tenerife (artistas/cómicos conocidos, giras nacionales, grandes festivales, estrenos top y salas con aforo limitado puntúan 75-98; actos locales menores o charlas técnicas 25-55). ' +
      '5) radarReason: motivo muy breve (máx. 48 caracteres, o cadena vacía si no destaca) de por qué merece atención o conviene comprar pronto. ' +
      '6) isNoise: true solo si claramente NO es un plan de ocio/cultura para el público general (trámites, seminarios burocráticos o pruebas internas).',
    input: JSON.stringify(compactInput),
    generation_config: {
      thinking_level: 'low',
      temperature: 0.2,
    },
    response_format: BATCH_RESPONSE_SCHEMA,
  });

  const parsed = parseJsonSafe(interaction.output_text);
  return Array.isArray(parsed?.items) ? parsed.items : [];
}

async function createDailyDigest(ai, model, events, today) {
  // Seleccionar candidatos cercanos (próximos 10 días) + top radar futuro
  const near = events
    .filter((e) => e.startDate >= today && e.startDate <= addDaysIso(today, 10))
    .sort((a, b) => b.hypeScore - a.hypeScore)
    .slice(0, 12);

  const pool = near.length >= 3 ? near : events.slice(0, 12);
  if (pool.length === 0) return null;

  const compact = pool.map((e) => ({
    id: e.id,
    title: e.title,
    category: e.category,
    date: e.startDate,
    venue: e.venue,
    zone: e.zone,
    price: e.priceText,
    summary: e.summary,
    hypeScore: e.hypeScore,
  }));

  const interaction = await ai.interactions.create({
    model,
    store: false,
    system_instruction:
      'Eres el editor de "Planes Tenerife". Con los eventos próximos proporcionados (fecha actual: ' +
      today +
      '), redacta una recomendación editorial muy breve para la portada: ' +
      '- headline: titular de máximo 65 caracteres con gancho sobre lo mejor de estos días en Tenerife. ' +
      '- intro: 1 frase de máximo 150 caracteres resumiendo la variedad de planes. ' +
      '- picks: elige exactamente 3 eventos (usando sus "id" exactos del listado) de disciplinas variadas si es posible, cada uno con un "note" de máximo 90 caracteres explicando por qué ir.',
    input: JSON.stringify(compact),
    generation_config: {
      thinking_level: 'low',
      temperature: 0.35,
    },
    response_format: DIGEST_RESPONSE_SCHEMA,
  });

  const parsed = parseJsonSafe(interaction.output_text);
  if (!parsed?.headline || !Array.isArray(parsed?.picks)) return null;

  const validIds = new Set(events.map((e) => e.id));
  const picks = parsed.picks.filter((p) => validIds.has(p.id)).slice(0, 3);
  if (picks.length === 0) return null;

  return {
    date: today,
    model,
    headline: String(parsed.headline).slice(0, 90),
    intro: String(parsed.intro || '').slice(0, 200),
    picks: picks.map((p) => ({ id: p.id, note: String(p.note || '').slice(0, 120) })),
  };
}

function addDaysIso(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Enriquecimiento incremental con Gemini API (por defecto gemini-3.5-flash-lite).
 * - Si no existe GEMINI_API_KEY, aplica cualquier caché previa disponible y devuelve sin error.
 * - Solo llama a la API para los eventos nuevos no cacheados.
 */
export async function runAICuration(events) {
  loadLocalEnv();
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
  const today = todayIso();
  const cache = loadCache();
  const now = Date.now();

  const stats = {
    enabled: Boolean(apiKey),
    model: apiKey ? model : null,
    cachedHits: 0,
    newlyCurated: 0,
    filteredNoise: 0,
    error: null,
  };

  // Identificar cuáles ya están en caché y cuáles son nuevos
  const uncached = [];
  for (const ev of events) {
    if (cache.events[ev.id]) {
      cache.events[ev.id].seenAt = now;
      stats.cachedHits++;
    } else {
      uncached.push(ev);
    }
  }

  let ai = null;
  if (apiKey) {
    ai = new GoogleGenAI({ apiKey });
    if (uncached.length > 0) {
      const batches = [];
      for (let i = 0; i < uncached.length; i += BATCH_SIZE) {
        batches.push(uncached.slice(i, i + BATCH_SIZE));
      }
      console.log(
        `\n🤖 Gemini (${model}, fallback ${FALLBACK_MODEL}) — Curando ${uncached.length} eventos nuevos en ${batches.length} lotes (${stats.cachedHits} ya en caché)...`
      );
      let activeModel = model;
      for (let b = 0; b < batches.length; b++) {
        if (b > 0) await sleep(REQUEST_SPACING_MS);
        const batchNum = b + 1;
        try {
          const { result: items, usedModel } = await callWithFallback(
            (m) => curateBatch(ai, m, batches[b]),
            activeModel,
            `lote ${batchNum}/${batches.length}`
          );
          // Si hydrogen cayó al fallback por 503/429, seguir con el fallback en el resto de esta ejecución
          activeModel = usedModel;
          for (const item of items) {
            if (!item?.id) continue;
            cache.events[item.id] = {
              cleanTitle: item.cleanTitle,
              summary: item.summary,
              category: VALID_CATEGORIES.has(item.category) ? item.category : null,
              hypeScore: Number.isFinite(item.hypeScore)
                ? Math.max(10, Math.min(98, Math.round(item.hypeScore)))
                : null,
              radarReason: item.radarReason || '',
              isNoise: Boolean(item.isNoise),
              seenAt: now,
              model: usedModel,
            };
            stats.newlyCurated++;
          }
          saveCache(cache);
          console.log(`  ✓ Lote ${batchNum}/${batches.length} procesado con ${usedModel} (${items.length} ev.)`);
        } catch (err) {
          stats.error = err.message;
          console.log(`  ⚠ Error en lote ${batchNum} (${err.message}); se conserva scoring local.`);
          if (/401|403|API_KEY|INVALID_ARGUMENT/i.test(err.message)) {
            break;
          }
        }
      }
    } else {
      console.log(`\n🤖 Gemini (${model}) — 0 eventos nuevos; usando ${stats.cachedHits} fichas cacheadas (coste 0 €).`);
    }
  } else {
    console.log('\nℹ️  GEMINI_API_KEY no configurada — usando motor de curación local por reglas.');
  }

  // Aplicar enriquecimiento (nuevo o cacheado) a los eventos
  const curatedEvents = [];
  for (const ev of events) {
    const aiData = cache.events[ev.id];
    if (!aiData) {
      curatedEvents.push(ev);
      continue;
    }

    if (aiData.isNoise) {
      stats.filteredNoise++;
      continue;
    }

    const blendedScore =
      aiData.hypeScore !== null
        ? Math.max(10, Math.min(98, Math.round(ev.hypeScore * 0.35 + aiData.hypeScore * 0.65)))
        : ev.hypeScore;

    const highlights = [...ev.highlights];
    if (aiData.radarReason && !highlights.includes(aiData.radarReason)) {
      highlights.unshift(aiData.radarReason);
    }

    const daysUntil = Math.round(
      (new Date(ev.startDate + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 86400000
    );
    const nextCategory = aiData.category || ev.category;
    const isFutureRadar =
      !ev.isSoldOut &&
      daysUntil >= 12 &&
      daysUntil <= 365 &&
      (blendedScore >= 75 || (nextCategory === 'festivales' && blendedScore >= 68));

    curatedEvents.push({
      ...ev,
      title: aiData.cleanTitle && aiData.cleanTitle.length >= 3 ? aiData.cleanTitle : ev.title,
      summary: aiData.summary && aiData.summary.length >= 20 ? aiData.summary : ev.summary,
      category: nextCategory,
      hypeScore: blendedScore,
      isFutureRadar,
      highlights: highlights.slice(0, 3),
      aiCurated: true,
    });
  }

  // Reordenar por puntuación tras curación IA
  curatedEvents.sort((a, b) => {
    if (b.hypeScore !== a.hypeScore) return b.hypeScore - a.hypeScore;
    return a.startDate.localeCompare(b.startDate);
  });

  // Generar (o reutilizar del mismo día) el resumen editorial diario
  let editorial = cache.digest && cache.digest.date === today ? cache.digest : null;
  if (ai && !editorial) {
    try {
      if (stats.newlyCurated > 0) await sleep(REQUEST_SPACING_MS);
      const { result: digest, usedModel } = await callWithFallback(
        (m) => createDailyDigest(ai, m, curatedEvents, today),
        model,
        'resumen editorial'
      );
      if (digest) {
        editorial = digest;
        cache.digest = editorial;
        console.log(`  ✓ Resumen editorial del día (${usedModel}): "${editorial.headline}"`);
      }
    } catch (err) {
      console.log(`  ⚠ No se pudo generar el resumen editorial: ${err.message}`);
    }
  }

  if (apiKey || Object.keys(cache.events).length > 0) {
    saveCache(cache);
  }

  return { events: curatedEvents, editorial, aiStats: stats };
}
