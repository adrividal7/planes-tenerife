import * as cheerio from 'cheerio';
import {
  cleanText,
  detectCategory,
  detectTenerifeZone,
  fetchHtml,
  hasExplicitOutsideTenerife,
  isPermanentAttraction,
  isTenerifeLocation,
  mapWithConcurrency,
  parsePrice,
  parseSpanishDate,
} from '../utils.mjs';

export const SOURCE = {
  id: 'entrees',
  name: 'Entrees.es',
  url: 'https://entrees.es/',
};

const PAGES = [
  { url: 'https://entrees.es/', venueHint: null },
  { url: 'https://entrees.es/recinto/paraninfo-ull-numerado', venueHint: 'Paraninfo ULL' },
  { url: 'https://entrees.es/recinto/teatro-leal', venueHint: 'Teatro Leal' },
  { url: 'https://entrees.es/recinto/teatro-el-sauzal', venueHint: 'Teatro El Sauzal' },
  { url: 'https://entrees.es/recinto/auditorio-infanta-leonor', venueHint: 'Auditorio Infanta Leonor' },
  { url: 'https://entrees.es/recinto/plaza-alisios-del-auditorio-de-tenerife-ad%C3%A1n-mart%C3%ADn', venueHint: 'Plaza Alisios · Auditorio de Tenerife' },
  { url: 'https://entrees.es/recinto/recinto-portuario-tenerife', venueHint: 'Recinto Portuario de Tenerife' },
  { url: 'https://entrees.es/recinto/hard-rock-hotel-tenerife', venueHint: 'Hard Rock Hotel Tenerife' },
  { url: 'https://entrees.es/entradas/humor/comedia', venueHint: null },
  { url: 'https://entrees.es/entradas/teatro', venueHint: null },
  { url: 'https://entrees.es/entradas/festivales', venueHint: null },
  { url: 'https://entrees.es/entradas/musica', venueHint: null },
];

export async function scrapeEntrees() {
  const events = [];
  const seenUrls = new Set();

  const results = await Promise.allSettled(PAGES.map((p) => fetchHtml(p.url, 15000)));

  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    if (res.status !== 'fulfilled') continue;
    const { url: pageUrl, venueHint } = PAGES[i];
    const isTenerifeVenuePage = Boolean(venueHint);
    const $ = cheerio.load(res.value);

    // Formato 1: tarjetas .event_information (home + páginas de recinto)
    $('.event_information').each((_, el) => {
      const box = $(el);
      const link = box.closest('a[href*="/evento/"]').attr('href') || box.find('a[href*="/evento/"]').attr('href');
      if (!link || seenUrls.has(link)) return;

      const title = cleanText(box.find('h3.name, .name').first().text());
      if (!title || isPermanentAttraction(title)) return;

      const province = cleanText(box.find('.province').text());
      const rawCat = cleanText(box.find('.category').text());
      const datesRaw = cleanText(box.find('.dates').text());
      const priceRaw = cleanText(box.find('.price').text());

      // Rechazar siempre cualquier evento de otra provincia/isla aunque salga en una página de recinto
      if (hasExplicitOutsideTenerife(`${province} ${link} ${title}`)) return;
      const fullContext = `${title} ${province} ${venueHint || ''} ${link}`;
      if (!isTenerifeVenuePage && !isTenerifeLocation(fullContext)) return;
      if (province && !/tenerife/i.test(province)) return;

      const yearInTitle = title.match(/\b(202[6-9]|203\d)\b/);
      const explicitYear = yearInTitle ? parseInt(yearInTitle[1], 10) : null;
      const startDate = parseSpanishDate(datesRaw, explicitYear);
      if (!startDate) return;

      const img = box.find('img').first();
      const rawImg = img.attr('data-lazy') || img.attr('data-src') || img.attr('src') || null;
      const image = rawImg && !rawImg.includes('no_image') ? rawImg : null;

      const priceInfo = priceRaw
        ? parsePrice(priceRaw, 'Ver entradas')
        : { priceMin: null, priceText: 'Ver entradas', isFree: false };
      const venue = venueHint || (province && !/^tenerife$/i.test(province) ? province : 'Tenerife');

      const statusText = cleanText(box.find('.status, .sold-out, .badge').text()).toLowerCase();
      const isSoldOut = /agotad|sold out/.test(statusText);
      const isLastTickets = /ultimas|últimas|pocas/.test(statusText);

      seenUrls.add(link);

      events.push({
        title,
        description: rawCat ? `Entradas oficiales en Entrees.es · ${rawCat}.` : 'Entradas oficiales en Entrees.es.',
        category: detectCategory(title, '', rawCat, venue),
        startDate,
        venue,
        city: venueHint ? `${venueHint}, Tenerife` : 'Tenerife',
        zone: detectTenerifeZone(`${venue} ${title} ${province}`),
        ...priceInfo,
        image,
        ticketUrl: link,
        isSoldOut,
        isLastTickets,
        source: { ...SOURCE, url: link },
        priority: 11,
      });
    });

    // Formato 2: tarjetas .event-content-grid (páginas de categoría)
    $('.event-content-grid').each((_, el) => {
      const grid = $(el);
      const cls = grid.attr('class') || '';
      const link = grid.closest('a[href*="/evento/"]').attr('href') || grid.find('a[href*="/evento/"]').attr('href');
      if (!link || seenUrls.has(link)) return;

      const title = cleanText(grid.find('h3.event-name').text() || grid.find('h3.event-name').attr('title'));
      if (!title) return;

      const venue = cleanText(grid.find('.event-facility-name').text() || grid.find('.event-facility-name').attr('title'));
      const provinceMatch = cls.match(/province-([A-ZÁÉÍÓÚÑ0-9_\s-]+?)(?:\s{2,}|$)/i);
      const provinceText = provinceMatch ? provinceMatch[1].trim() : '';

      if (hasExplicitOutsideTenerife(`${provinceText} ${venue} ${link} ${title}`)) return;
      if (provinceText && !/tenerife/i.test(provinceText)) return;
      const fullContext = `${title} ${venue} ${provinceText} ${link}`;
      if (!isTenerifeLocation(fullContext)) return;

      const monthRaw = cleanText(grid.find('.data-container .month').text());
      const dayRaw = cleanText(grid.find('.data-container .day').text());
      const yearInTitle = title.match(/\b(202[6-9]|203\d)\b/);
      const explicitYear = yearInTitle ? parseInt(yearInTitle[1], 10) : null;
      const startDate = parseSpanishDate(`${dayRaw} ${monthRaw}`, explicitYear);
      if (!startDate) return;

      let priceMin = null;
      let priceText = 'Ver entradas';
      let isFree = false;
      const minPriceMatch = cls.match(/minPrice-(\d+)/);
      if (minPriceMatch) {
        const cents = parseInt(minPriceMatch[1], 10);
        if (cents > 0 && cents < 500000) {
          priceMin = Math.round(cents) / 100;
          const formatted = Number.isInteger(priceMin)
            ? `${priceMin}€`
            : `${priceMin.toFixed(2).replace('.', ',')}€`;
          priceText = `Desde ${formatted}`;
        }
      }

      const catMatches = [...cls.matchAll(/category-([^\s]+)/g)].map((m) => m[1]).join(' ');
      const img = grid.find('.image-content img').first();
      const rawImg = img.attr('data-src') || img.attr('data-lazy') || img.attr('src') || null;
      const image = rawImg && !rawImg.includes('no_image') ? rawImg : null;

      seenUrls.add(link);

      events.push({
        title,
        description: catMatches ? `Entradas oficiales en Entrees.es · ${catMatches}.` : 'Entradas oficiales en Entrees.es.',
        category: detectCategory(title, '', catMatches, venue),
        startDate,
        venue: venue || venueHint || 'Tenerife',
        city: venue ? `${venue}, Tenerife` : 'Tenerife',
        zone: detectTenerifeZone(`${venue} ${title}`),
        priceMin,
        priceText,
        isFree,
        image,
        ticketUrl: link,
        source: { ...SOURCE, url: link },
        priority: 11,
      });
    });
  }

  // Enriquecer fecha exacta, hora, recinto y precio real desde la ficha de cada evento de Entrees (son ~10-20 en Tenerife)
  await mapWithConcurrency(events.slice(0, 25), 6, async (ev) => {
    const html = await fetchHtml(ev.ticketUrl, 10000);
    const lds = [
      ...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
    ];
    for (const m of lds) {
      try {
        const j = JSON.parse(m[1].trim());
        if (j['@type'] === 'Event') {
          if (j.startDate) {
            const s = String(j.startDate);
            if (/^\d{4}-\d{2}-\d{2}/.test(s)) ev.startDate = s.slice(0, 10);
            const tm = s.match(/T(\d{2}:\d{2})/);
            if (tm && tm[1] !== '00:00') ev.timeText = tm[1];
          }
          if (j.location?.name) {
            ev.venue = cleanText(j.location.name.replace(/\s*-\s*Numerado/i, ''));
            ev.zone = detectTenerifeZone(`${ev.venue} ${ev.title}`);
          }
          const offer = Array.isArray(j.offers) ? j.offers[0] : j.offers;
          const pRaw = offer?.lowPrice ?? offer?.price;
          if (pRaw !== undefined && pRaw !== null) {
            const num = parseFloat(String(pRaw).replace(',', '.'));
            if (!Number.isNaN(num) && num > 0) {
              ev.priceMin = num;
              ev.priceText = `Desde ${Number.isInteger(num) ? num : num.toFixed(2).replace('.', ',')}€`;
              ev.isFree = false;
            }
          }
        }
      } catch {}
    }
    // Fallback de precio real si aparece en HTML (ej. "Desde 18,00 €" o "minPrice")
    if (ev.priceMin === null) {
      const pm = html.match(/(?:desde|precio)[^<\d]{0,20}(\d{1,3}(?:[.,]\d{1,2})?)\s*€/i);
      if (pm) {
        const num = parseFloat(pm[1].replace(',', '.'));
        if (!Number.isNaN(num) && num >= 3 && num <= 300) {
          ev.priceMin = num;
          ev.priceText = `Desde ${Number.isInteger(num) ? num : num.toFixed(2).replace('.', ',')}€`;
        }
      }
    }
  });

  return events;
}
