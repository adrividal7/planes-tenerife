import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { loadLocalEnv } from '../ai.mjs';
import { cleanText, detectCategory, detectTenerifeZone, todayIso } from '../utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IG_CACHE_FILE = path.resolve(__dirname, '../ig-cache.json');
const UPLOADS_DIR = path.resolve(__dirname, '../../public/uploads');
const CACHE_VERSION = 1;
const POSTS_PER_ACCOUNT = 12;

export const SOURCE = {
  id: 'instagram-apify',
  name: 'Instagram (@quehacemoshoytenerife)',
  url: 'https://www.instagram.com/quehacemoshoytenerife/',
};

const POST_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    events: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          summary: { type: 'string' },
          category: {
            type: 'string',
            enum: ['comedia', 'musica', 'teatro', 'festivales', 'cine-cultura', 'experiencias', 'familia'],
          },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          timeText: { type: 'string' },
          venue: { type: 'string' },
          city: { type: 'string' },
          zone: {
            type: 'string',
            enum: ['area-metro', 'norte', 'sur', 'isla'],
          },
          priceMin: { type: 'number' },
          priceText: { type: 'string' },
          isFree: { type: 'boolean' },
          ticketUrl: { type: 'string' },
        },
        required: [
          'title',
          'summary',
          'category',
          'startDate',
          'venue',
          'city',
          'zone',
          'priceText',
          'isFree',
        ],
      },
    },
  },
  required: ['events'],
};

function loadIgCache() {
  try {
    if (fs.existsSync(IG_CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(IG_CACHE_FILE, 'utf-8'));
      if (parsed && parsed.version === CACHE_VERSION && parsed.posts) return parsed;
    }
  } catch {}
  return { version: CACHE_VERSION, posts: {} };
}

function saveIgCache(cache) {
  try {
    fs.writeFileSync(IG_CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');
  } catch (err) {
    console.log(`  ⚠ No se pudo guardar ig-cache.json: ${err.message}`);
  }
}

async function downloadImageToPublic(url, shortCode) {
  if (!url || !shortCode) return null;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
      },
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1000) return null;
    const ct = res.headers.get('content-type') || '';
    const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
    const fileName = `ig-${shortCode}.${ext}`;
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOADS_DIR, fileName), buf);
    return {
      publicPath: `/uploads/${fileName}`,
      base64: buf.toString('base64'),
      mimeType: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg',
    };
  } catch {
    return null;
  }
}

async function extractPostEventsWithGemini(ai, model, post, imgData, today) {
  const handle = `@${post.ownerUsername || 'quehacemoshoytenerife'}`;
  const systemInstruction =
    `Eres el editor de Planes Tenerife. Hoy es ${today} (hora de Canarias). ` +
    `Analiza una publicación de Instagram de ${handle} y extrae SOLO eventos reales con fecha concreta en Tenerife.\n` +
    'Reglas estrictas:\n' +
    '- Si el post NO anuncia ningún evento concreto con fecha (por ejemplo, una recomendación genérica de playa/restaurante o meme), devuelve {"events": []}.\n' +
    '- Si el post anuncia varios eventos, inclúyelos todos en el array.\n' +
    '- title: nombre limpio y claro del evento (sin hashtags ni @menciones).\n' +
    '- summary: 1-2 frases naturales en español (máx 165 caracteres), sin inventar datos.\n' +
    '- startDate: YYYY-MM-DD (infiere el año correcto respecto a hoy ' + today + ' y la fecha del post ' + (post.timestamp || today).slice(0, 10) + ').\n' +
    '- endDate: YYYY-MM-DD solo si dura varios días; si no, "".\n' +
    '- timeText: HH:MM en 24h si aparece en el texto o cartel; si no, "".\n' +
    '- venue y city: recinto/lugar y municipio en Tenerife.\n' +
    '- zone: "area-metro" (Santa Cruz/La Laguna/Tejina/Candelaria/Tegueste/El Rosario), "norte" (Puerto de la Cruz/La Orotava/El Sauzal/Tacoronte/Los Realejos/Icod/Garachico...), "sur" (Adeje/Arona/Los Cristianos/Granadilla/El Médano/Guía de Isora/Güímar...), o "isla".\n' +
    '- isFree: true SOLO si dice explícitamente gratis / entrada libre / gratuito. Si no indica precio: isFree=false, priceMin=-1, priceText="Consultar".\n' +
    '- priceMin: número mínimo en euros (>0 si tiene precio, 0 si es gratis, -1 si no indica precio).\n' +
    '- ticketUrl: URL oficial de entradas/web si aparece escrita en el caption o cartel; si no, "".';

  const captionText = cleanText(post.caption || '');
  const inputBlocks = [
    {
      type: 'text',
      text: `Cuenta: ${handle}\nFecha publicación: ${(post.timestamp || '').slice(0, 10)}\nURL post: ${post.url}\nCaption:\n${captionText || '(sin texto, leer cartel en la imagen)'}`,
    },
  ];

  // Enviar también la imagen del cartel para que Gemini 4 Hydrogen lea fechas/horas/precios del diseño gráfico
  if (imgData?.base64) {
    inputBlocks.push({
      type: 'image',
      data: imgData.base64,
      mime_type: imgData.mimeType,
    });
  }

  const runCall = async (modelName) => {
    const interaction = await ai.interactions.create({
      model: modelName,
      store: false,
      system_instruction: systemInstruction,
      input: inputBlocks,
      generation_config: {
        thinking_level: 'low',
        temperature: 0.15,
      },
      response_format: POST_EXTRACTION_SCHEMA,
    });
    const parsed = JSON.parse((interaction.output_text || '{}').trim());
    return Array.isArray(parsed?.events) ? parsed.events : [];
  };

  try {
    return await runCall(model);
  } catch (err) {
    if (/429|503|high demand|overloaded/i.test(String(err?.message || '')) && model !== 'gemini-3.5-flash-lite') {
      return await runCall('gemini-3.5-flash-lite');
    }
    throw err;
  }
}

function cleanupExpiredCacheAndImages(cache, today) {
  for (const [code, entry] of Object.entries(cache.posts)) {
    const evs = Array.isArray(entry.events) ? entry.events : [];
    // Mantener si tiene algún evento vigente o si el post tiene menos de 14 días (para no re-analizar posts sin evento)
    const hasUpcoming = evs.some((e) => (e.endDate || e.startDate) >= today);
    const postDate = (entry.timestamp || today).slice(0, 10);
    const ageDays = Math.round((new Date(today + 'T00:00:00Z') - new Date(postDate + 'T00:00:00Z')) / 86400000);

    if (!hasUpcoming && ageDays > 21) {
      if (entry.imagePath && entry.imagePath.startsWith('/uploads/ig-')) {
        const diskPath = path.resolve(__dirname, '../../public', entry.imagePath.replace(/^\//, ''));
        if (fs.existsSync(diskPath)) {
          try { fs.unlinkSync(diskPath); } catch {}
        }
      }
      delete cache.posts[code];
    }
  }
}

export async function scrapeInstagramApify() {
  loadLocalEnv();
  const apifyToken = process.env.APIFY_TOKEN?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
  const accounts = (process.env.INSTAGRAM_ACCOUNTS || 'quehacemoshoytenerife')
    .split(',')
    .map((s) => s.trim().replace(/^@/, ''))
    .filter(Boolean);

  const today = todayIso();
  const cache = loadIgCache();

  if (!apifyToken || accounts.length === 0) {
    // Si no hay APIFY_TOKEN, devolver al menos los eventos vigentes ya cacheados
    return collectValidEventsFromCache(cache, today);
  }

  // 1. Consultar los últimos posts públicos vía Apify
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  let posts = [];
  try {
    const res = await fetch(
      `https://api.apify.com/v2/acts/apify~instagram-post-scraper/run-sync-get-dataset-items?token=${encodeURIComponent(apifyToken)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: accounts,
          resultsLimit: POSTS_PER_ACCOUNT,
        }),
        signal: controller.signal,
      }
    );
    if (!res.ok) throw new Error(`Apify HTTP ${res.status}`);
    const data = await res.json();
    if (Array.isArray(data)) posts = data;
  } finally {
    clearTimeout(timer);
  }

  // 2. Procesar solo posts nuevos no cacheados con Gemini 4 Hydrogen
  const ai = geminiKey ? new GoogleGenAI({ apiKey: geminiKey }) : null;
  let newlyParsed = 0;

  for (const post of posts) {
    const code = post?.shortCode;
    if (!code) continue;
    if (cache.posts[code]) {
      // Ya analizado anteriormente -> reutilizar de caché a coste 0 €
      continue;
    }

    const owner = (post.ownerUsername || accounts[0] || 'quehacemoshoytenerife').replace(/^@/, '');
    const creditHandle = `@${owner}`;
    const creditUrl = `https://www.instagram.com/${owner}/`;
    const postUrl = post.url || `https://www.instagram.com/p/${code}/`;

    const imgData = await downloadImageToPublic(post.displayUrl, code);

    let extracted = [];
    if (ai) {
      try {
        extracted = await extractPostEventsWithGemini(ai, model, post, imgData, today);
        newlyParsed++;
      } catch (err) {
        console.log(`  ⚠ Error analizando post IG ${code}: ${err.message}`);
        continue; // No cachear si falló temporalmente
      }
    }

    const normalizedEvents = extracted
      .filter((ev) => ev?.title && /^\d{4}-\d{2}-\d{2}$/.test(ev?.startDate || ''))
      .map((ev) => {
        const priceMin = ev.isFree
          ? 0
          : typeof ev.priceMin === 'number' && ev.priceMin > 0
          ? ev.priceMin
          : null;
        const priceText = ev.isFree ? 'Gratis' : ev.priceText || 'Consultar';
        const ticketUrl =
          ev.ticketUrl && /^https?:\/\//i.test(ev.ticketUrl) ? ev.ticketUrl : postUrl;

        return {
          title: cleanText(ev.title),
          description: cleanText(ev.summary),
          category: ev.category || detectCategory(ev.title, ev.summary, '', ev.venue),
          startDate: ev.startDate,
          endDate:
            ev.endDate && /^\d{4}-\d{2}-\d{2}$/.test(ev.endDate) && ev.endDate !== ev.startDate
              ? ev.endDate
              : undefined,
          timeText: ev.timeText && /^\d{2}:\d{2}$/.test(ev.timeText) ? ev.timeText : undefined,
          venue: cleanText(ev.venue) || 'Tenerife',
          city: cleanText(ev.city) || 'Tenerife',
          zone: ev.zone || detectTenerifeZone(`${ev.venue} ${ev.city} ${ev.title}`),
          priceMin,
          priceText,
          isFree: Boolean(ev.isFree),
          image: imgData?.publicPath || null,
          ticketUrl,
          creditHandle,
          creditUrl,
          source: {
            id: 'instagram-apify',
            name: `Instagram ${creditHandle}`,
            url: postUrl,
          },
          priority: 8,
        };
      });

    // Si no hubo eventos en este post, borrar la imagen descargada para no acumular basura
    if (normalizedEvents.length === 0 && imgData?.publicPath) {
      const diskPath = path.resolve(__dirname, '../../public', imgData.publicPath.replace(/^\//, ''));
      if (fs.existsSync(diskPath)) {
        try { fs.unlinkSync(diskPath); } catch {}
      }
    }

    cache.posts[code] = {
      shortCode: code,
      owner,
      timestamp: post.timestamp || new Date().toISOString(),
      imagePath: normalizedEvents.length > 0 ? imgData?.publicPath || null : null,
      events: normalizedEvents,
    };
    saveIgCache(cache);
  }

  cleanupExpiredCacheAndImages(cache, today);
  saveIgCache(cache);

  if (newlyParsed > 0) {
    console.log(`  ↳ Instagram Apify: ${newlyParsed} posts nuevos analizados con ${model}`);
  }

  return collectValidEventsFromCache(cache, today);
}

function collectValidEventsFromCache(cache, today) {
  const out = [];
  for (const entry of Object.values(cache.posts || {})) {
    for (const ev of entry.events || []) {
      const effectiveEnd = ev.endDate && ev.endDate >= ev.startDate ? ev.endDate : ev.startDate;
      if (effectiveEnd >= today) {
        out.push(ev);
      }
    }
  }
  return out;
}
