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
 * Extrae las fechas EXACTAS con año real (26 / 27), sesiones con hora y precio
 * desde la ficha oficial de un espectáculo del Auditorio de Tenerife.
 */
function extractAuditorioDetail(html) {
  const $ = cheerio.load(html);
  const today = todayIso();

  // 1. Todas las fechas oficiales CON AÑO EXPLÍCITO de .adt-item-show-dates .adt-item-dates-date
  //    Ej: "sábado 26 dic 26", "domingo 03 ene 27", "sábado 05 sep 26"
  const rawDatesWithYear = [];
  $('.adt-item-show-dates .adt-item-dates-date').each((_, el) => {
    const t = cleanText($(el).text());
    if (t) rawDatesWithYear.push(t);
  });

  const parsedAllDates = [];
  for (const raw of rawDatesWithYear) {
    // Asegurarnos de leer el año explícito de 2 o 4 dígitos al final ("26" -> 2026, "27" -> 2027)
    const yearMatch = raw.match(/\b(\d{2}|\d{4})\s*$/);
    const explicitYear = yearMatch
      ? parseInt(yearMatch[1], 10) < 100
        ? 2000 + parseInt(yearMatch[1], 10)
        : parseInt(yearMatch[1], 10)
      : null;
    const iso = parseSpanishDate(raw, explicitYear);
    if (iso) parsedAllDates.push(iso);
  }

  // 2. Extraer sesiones exactas (fecha + hora) desde las filas de entradas (.adt-item-dates-date.col)
  //    Aparecen emparejadas: ["sábado 26 dic", "Hora 20:30", "domingo 27 dic", "Hora 16:30", ...]
  const colItems = $('.adt-item-dates-date.col')
    .map((_, el) => cleanText($(el).text()))
    .get()
    .filter(Boolean);

  const sessions = [];
  const distinctTimes = new Set();
  for (let i = 0; i < colItems.length; i++) {
    const item = colItems[i];
    if (/^hora\s+/i.test(item)) continue;
    const next = colItems[i + 1] || '';
    const hourMatch = next.match(/hora\s+([01]?\d|2[0-3]):([0-5]\d)/i);
    if (hourMatch) {
      const hhmm = `${hourMatch[1].padStart(2, '0')}:${hourMatch[2]}`;
      distinctTimes.add(hhmm);
      sessions.push(`${item} · ${hhmm}`);
      i++;
    }
  }

  // Si hay fechas explícitas en la ficha oficial, esa es la fuente de verdad absoluta
  let hasOfficialDates = parsedAllDates.length > 0;
  let isExpired = false;
  let startDate = null;
  let endDate = undefined;

  if (hasOfficialDates) {
    const uniqueSorted = [...new Set(parsedAllDates)].sort();
    const upcoming = uniqueSorted.filter((d) => d >= today);
    if (upcoming.length === 0) {
      // Todas las funciones reales ya pasaron (p. ej. sept 2026 o dic 6 2026) -> expirado!
      isExpired = true;
    } else {
      startDate = upcoming[0];
      const last = upcoming[upcoming.length - 1];
      endDate = last !== startDate ? last : undefined;
    }
  }

  // 3. Precio real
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

  // 4. Hora real: priorizar sesiones oficiales de entradas
  let timeText = undefined;
  if (distinctTimes.size === 1) {
    timeText = [...distinctTimes][0];
  } else if (distinctTimes.size > 1) {
    timeText = 'Varias horas';
  } else {
    const cleanedForTime = text
      .replace(/de lunes a [a-záéíóú]+\s+de\s+\d{1,2}:\d{2}\s+a\s+\d{1,2}:\d{2}/gi, '')
      .replace(/taquilla[^.]{0,80}\d{1,2}:\d{2}[^.]{0,40}/gi, '')
      .replace(/tel[eé]fono[^.]{0,80}\d{1,2}:\d{2}[^.]{0,40}/gi, '');

    const exactShowMatch = cleanedForTime.match(
      /\b\d{1,2}\s+(?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z.]*\s+(?:de\s+\d{4}\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/i
    );
    if (exactShowMatch) {
      timeText = `${exactShowMatch[1].padStart(2, '0')}:${exactShowMatch[2]}`;
    } else {
      const fallbackMatch = cleanedForTime.match(/\b(1[1-9]|2[0-3]):([0-5]\d)\s*(?:h\b|horas\b)/i);
      if (fallbackMatch) {
        timeText = `${fallbackMatch[1]}:${fallbackMatch[2]}`;
      }
    }
  }

  // 5. Foto og:image de alta resolución si la card no tenía
  const ogImage = $('meta[property="og:image"]').attr('content') || null;

  return {
    hasOfficialDates,
    isExpired,
    startDate,
    endDate,
    priceMin,
    priceText,
    timeText,
    sessions: sessions.slice(0, 24),
    ogImage,
  };
}

export async function scrapeAuditorio() {
  const candidates = [];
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
      const fullCanonical = canonicalUrl.startsWith('http')
        ? canonicalUrl
        : `https://www.auditoriodetenerife.com${canonicalUrl}`;
      if (seenUrls.has(fullCanonical)) return;

      const fallbackDates = [];
      card.find('.adt-item-dates-date').each((__, dEl) => {
        const raw = $(dEl).text().replace(/([a-zA-Z]+)(\d+)([a-zA-Z]+)/, '$1 $2 $3');
        const iso = parseSpanishDate(raw);
        if (iso) fallbackDates.push(iso);
      });
      fallbackDates.sort();

      seenUrls.add(fullCanonical);
      const fullTicketUrl = ticketLink.startsWith('http')
        ? ticketLink
        : `https://www.auditoriodetenerife.com${ticketLink}`;

      candidates.push({
        title,
        description: 'Espectáculo destacado de la temporada oficial del Auditorio de Tenerife Adán Martín.',
        category: detectCategory(title, sectionHint, sectionHint, 'Auditorio de Tenerife'),
        startDate: fallbackDates[0] || null,
        endDate: fallbackDates.length > 1 ? fallbackDates[fallbackDates.length - 1] : undefined,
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
      const fullCanonical = canonicalUrl.startsWith('http')
        ? canonicalUrl
        : `https://www.auditoriodetenerife.com${canonicalUrl}`;
      if (seenUrls.has(fullCanonical)) return;

      const infoBox = a.closest('.adt-item-title').parent();
      const fullCard = infoBox.parent();

      const fallbackDates = [];
      infoBox.find('.adt-item-dates-date').each((__, dEl) => {
        const iso = parseSpanishDate(cleanText($(dEl).text()));
        if (iso) fallbackDates.push(iso);
      });
      fallbackDates.sort();

      const catText = cleanText(infoBox.find('.adt-item-category').text()) || sectionHint;
      const placeText = cleanText(infoBox.find('.adt-item-place').text()) || 'Auditorio de Tenerife Adán Martín';
      const ticketHref = fullCard.find('a[href*="#tickets"]').attr('href') || `${fullCanonical}#tickets`;

      seenUrls.add(fullCanonical);

      candidates.push({
        title,
        description: catText
          ? `Temporada oficial del Auditorio de Tenerife (${catText}).`
          : 'Temporada oficial del Auditorio de Tenerife Adán Martín.',
        category: detectCategory(title, catText, catText, 'Auditorio de Tenerife'),
        startDate: fallbackDates[0] || null,
        endDate: fallbackDates.length > 1 ? fallbackDates[fallbackDates.length - 1] : undefined,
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

  // Consultar la ficha oficial de CADA espectáculo en paralelo para obtener:
  // 1) Años reales explícitos (descartando shows ya pasados de 2026 que no deben pasar a 2027)
  // 2) Rango completo de fechas (p. ej. El fantasma de la ópera: 26 dic 2026 – 3 ene 2027)
  // 3) Sesiones/horarios exactos y precio real
  const verified = await mapWithConcurrency(candidates, 12, async (ev) => {
    try {
      const html = await fetchHtml(ev.detailUrl, 12000);
      const info = extractAuditorioDetail(html);

      if (info.isExpired) return null;

      if (info.hasOfficialDates && info.startDate) {
        ev.startDate = info.startDate;
        ev.endDate = info.endDate;
      }
      if (!ev.startDate) return null;

      if (info.priceMin !== null) {
        ev.priceMin = info.priceMin;
        ev.priceText = info.priceText;
      }
      if (info.timeText) {
        ev.timeText = info.timeText;
      }
      if (info.sessions.length > 0) {
        ev.sessions = info.sessions;
      }
      if (!ev.image && info.ogImage) {
        ev.image = info.ogImage;
      }
      return ev;
    } catch {
      return ev.startDate ? ev : null;
    }
  });

  return verified.filter(Boolean);
}
