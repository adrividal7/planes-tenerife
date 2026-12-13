import * as cheerio from 'cheerio';
import {
  cleanText,
  detectCategory,
  fetchHtml,
  mapWithConcurrency,
  parseSpanishDate,
  todayIso,
} from '../utils.mjs';

export const SOURCE = {
  id: 'auditorio',
  name: 'Auditorio de Tenerife',
  url: 'https://www.auditoriodetenerife.com/es/',
};

const PAGES = [
  { url: 'https://www.auditoriodetenerife.com/es/', hint: '' },
  { url: 'https://www.auditoriodetenerife.com/es/temporada-musica/', hint: 'Música y Conciertos' },
  { url: 'https://www.auditoriodetenerife.com/es/temporada-de-artes-escenicas/', hint: 'Teatro y Artes Escénicas' },
  { url: 'https://www.auditoriodetenerife.com/es/opera-tenerife/', hint: 'Ópera' },
];

function extractBgOrImg($, root) {
  const bgEl = root.find('[style*="background-image"]').first();
  if (bgEl.length) {
    const m = (bgEl.attr('style') || '').match(/url\(['"]?([^'")]+)['"]?\)/i);
    if (m) return m[1];
  }
  const img = root.find('img').first();
  return img.attr('data-src') || img.attr('src') || null;
}

/**
 * Parsea las fechas de un mismo espectáculo manteniendo coherencia de año
 * (evita que un fin de semana de dic/ene quede partido en +365 días por error).
 */
function parseAuditorioDateList(rawDates) {
  const today = todayIso();
  const parsed = rawDates
    .map((r) => parseSpanishDate(r))
    .filter(Boolean)
    .sort();

  if (parsed.length === 0) return null;

  // Filtrar fechas pasadas y corregir saltos anómalos (> 300 días entre funciones del mismo espectáculo)
  const upcoming = parsed.filter((d) => d >= today);
  if (upcoming.length === 0) return null;

  const startDate = upcoming[0];
  let endDate = upcoming.length > 1 ? upcoming[upcoming.length - 1] : undefined;
  if (endDate) {
    const diffDays = (new Date(endDate) - new Date(startDate)) / 86400000;
    if (diffDays > 120) {
      // Salto anómalo de año: quedarse solo con la próxima función válida
      endDate = undefined;
    }
  }
  return { startDate, endDate };
}

function extractAuditorioPriceAndTime(html) {
  const $ = cheerio.load(html);
  const text = cleanText($('main, .entry-content, .elementor, body').text());
  const matches = [...text.matchAll(/\b(\d{1,3}(?:[.,]\d{1,2})?)\s*€/g)];
  const prices = [];
  for (const m of matches) {
    const v = parseFloat(m[1].replace(',', '.'));
    if (!Number.isNaN(v) && v >= 3 && v <= 250) prices.push(v);
  }

  let priceMin = null;
  let priceText = 'Ver entradas';
  if (prices.length > 0) {
    priceMin = Math.min(...prices);
    const formatted = Number.isInteger(priceMin)
      ? `${priceMin}€`
      : `${priceMin.toFixed(2).replace('.', ',')}€`;
    priceText = prices.length > 1 ? `Desde ${formatted}` : formatted;
  }

  // Extraer hora REAL de función (evitando horarios de taquilla o teléfono "de 10:00 a 14:00")
  const cleanedForTime = text
    .replace(/de lunes a [a-záéíóú]+\s+de\s+\d{1,2}:\d{2}\s+a\s+\d{1,2}:\d{2}/gi, '')
    .replace(/taquilla[^.]{0,80}\d{1,2}:\d{2}[^.]{0,40}/gi, '')
    .replace(/tel[eé]fono[^.]{0,80}\d{1,2}:\d{2}[^.]{0,40}/gi, '');

  // Prioridad 1: patrón exacto del Auditorio "<día> <mes> HH:MM" (ej. "13 dic 12:00", "26 dic 20:30")
  let timeText = undefined;
  const exactShowMatch = cleanedForTime.match(
    /\b\d{1,2}\s+(?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z.]*\s+(?:de\s+\d{4}\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/i
  );
  if (exactShowMatch) {
    timeText = `${exactShowMatch[1].padStart(2, '0')}:${exactShowMatch[2]}`;
  } else {
    // Prioridad 2: hora acompañada explícitamente de "h" o "horas" en horario habitual de espectáculo (11:00–23:30)
    const fallbackMatch = cleanedForTime.match(/\b(1[1-9]|2[0-3]):([0-5]\d)\s*(?:h\b|horas\b)/i);
    if (fallbackMatch) {
      timeText = `${fallbackMatch[1]}:${fallbackMatch[2]}`;
    }
  }

  return { priceMin, priceText, timeText };
}

export async function scrapeAuditorio() {
  const events = [];
  const seenUrls = new Set();

  const results = await Promise.allSettled(PAGES.map((p) => fetchHtml(p.url, 15000)));

  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    if (res.status !== 'fulfilled') continue;
    const sectionHint = PAGES[i].hint;
    const $ = cheerio.load(res.value);

    // 1. Destacados de la home (.adt-item-show-title)
    $('.adt-item-show-title').each((_, titleEl) => {
      const title = cleanText($(titleEl).text());
      if (!title) return;

      const footer = $(titleEl).closest('.adt-featured-footer, div');
      const card = footer.parent();
      const ticketLink =
        card.find('a[href*="/evento/"][href*="#tickets"]').attr('href') ||
        card.find('a[href*="/evento/"]').first().attr('href');
      if (!ticketLink) return;

      const canonicalUrl = ticketLink.replace(/#tickets$/, '');
      if (seenUrls.has(canonicalUrl)) return;

      const rawDates = [];
      card.find('.adt-item-dates-date').each((__, dEl) => {
        rawDates.push($(dEl).text().replace(/([a-zA-Z]+)(\d+)([a-zA-Z]+)/, '$1 $2 $3'));
      });
      const dateRange = parseAuditorioDateList(rawDates);
      if (!dateRange) return;

      seenUrls.add(canonicalUrl);
      const fullCanonical = canonicalUrl.startsWith('http')
        ? canonicalUrl
        : `https://www.auditoriodetenerife.com${canonicalUrl}`;
      const fullTicketUrl = ticketLink.startsWith('http')
        ? ticketLink
        : `https://www.auditoriodetenerife.com${ticketLink}`;

      events.push({
        title,
        description: 'Espectáculo destacado de la temporada oficial del Auditorio de Tenerife Adán Martín.',
        category: detectCategory(title, sectionHint, sectionHint, 'Auditorio de Tenerife'),
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        venue: 'Auditorio de Tenerife Adán Martín',
        city: 'Santa Cruz de Tenerife',
        zone: 'area-metro',
        priceMin: null,
        priceText: 'Ver entradas',
        isFree: false,
        image: extractBgOrImg($, card),
        ticketUrl: fullTicketUrl,
        detailUrl: fullCanonical,
        source: { ...SOURCE, url: fullCanonical },
        priority: 12,
      });
    });

    // 2. Listados completos de temporada (.adt-item-title)
    $('.adt-item-title a[href*="/evento/"]').each((_, aEl) => {
      const a = $(aEl);
      const title = cleanText(a.text());
      const href = a.attr('href');
      if (!title || !href) return;

      const canonicalUrl = href.replace(/#tickets$/, '');
      if (seenUrls.has(canonicalUrl)) return;

      const infoBox = a.closest('.adt-item-title').parent();
      const fullCard = infoBox.parent();

      const rawDates = [];
      infoBox.find('.adt-item-dates-date').each((__, dEl) => {
        rawDates.push(cleanText($(dEl).text()));
      });
      const dateRange = parseAuditorioDateList(rawDates);
      if (!dateRange) return;

      const catText = cleanText(infoBox.find('.adt-item-category').text()) || sectionHint;
      const placeText = cleanText(infoBox.find('.adt-item-place').text()) || 'Auditorio de Tenerife Adán Martín';
      const ticketHref = fullCard.find('a[href*="#tickets"]').attr('href') || `${canonicalUrl}#tickets`;
      const fullCanonical = canonicalUrl.startsWith('http')
        ? canonicalUrl
        : `https://www.auditoriodetenerife.com${canonicalUrl}`;

      seenUrls.add(canonicalUrl);

      events.push({
        title,
        description: catText
          ? `Temporada oficial del Auditorio de Tenerife (${catText}).`
          : 'Temporada oficial del Auditorio de Tenerife Adán Martín.',
        category: detectCategory(title, catText, catText, 'Auditorio de Tenerife'),
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        venue: placeText,
        city: 'Santa Cruz de Tenerife',
        zone: 'area-metro',
        priceMin: null,
        priceText: 'Ver entradas',
        isFree: false,
        image: extractBgOrImg($, fullCard),
        ticketUrl: ticketHref.startsWith('http') ? ticketHref : `https://www.auditoriodetenerife.com${ticketHref}`,
        detailUrl: fullCanonical,
        source: { ...SOURCE, url: fullCanonical },
        priority: 12,
      });
    });
  }

  // Enriquecer precio y hora reales de los próximos 60 espectáculos del Auditorio en paralelo
  const sortedByDate = [...events].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const toEnrich = sortedByDate.slice(0, 60);

  await mapWithConcurrency(toEnrich, 10, async (ev) => {
    if (!ev.detailUrl) return;
    const html = await fetchHtml(ev.detailUrl, 10000);
    const info = extractAuditorioPriceAndTime(html);
    if (info.priceMin !== null) {
      ev.priceMin = info.priceMin;
      ev.priceText = info.priceText;
    }
    if (info.timeText) {
      ev.timeText = info.timeText;
    }
  });

  return events;
}
