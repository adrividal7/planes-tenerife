import * as cheerio from 'cheerio';
import {
  cleanText,
  detectCategory,
  detectTenerifeZone,
  extractTimeFromText,
  fetchHtml,
  isExplicitlyFree,
  isPermanentAttraction,
  mapWithConcurrency,
  parsePrice,
} from '../utils.mjs';

export const SOURCE = {
  id: 'tenerife-music',
  name: 'Tenerife LIVE',
  url: 'https://tenerife.music/events',
};

const PAGES = [
  'https://tenerife.music/events',
  'https://tenerife.music/events/this-week',
  'https://tenerife.music/events/this-weekend',
];

export async function scrapeTenerifeMusic() {
  const events = [];
  const seenUrls = new Set();

  const results = await Promise.allSettled(PAGES.map((u) => fetchHtml(u, 15000)));

  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    const $ = cheerio.load(res.value);

    $('a[href^="/events/"]').each((_, el) => {
      const a = $(el);
      const href = a.attr('href') || '';
      const dateMatch = href.match(/-(\d{4})(\d{2})(\d{2})$/);
      if (!dateMatch) return;

      const fullUrl = `https://tenerife.music${href}`;
      if (seenUrls.has(fullUrl)) return;

      const startDate = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
      const row = a.closest('article, li, div').parent();
      const title = cleanText(a.text() || row.find('h2, h3, h4').first().text());
      if (!title || title.length < 3 || isPermanentAttraction(title)) return;

      const rowText = cleanText(row.text());
      const timeText = extractTimeFromText(rowText);

      // Extraer precio si aparece
      let priceInfo = { priceMin: null, priceText: 'Consultar', isFree: false };
      const pm = rowText.match(/(?:from\s*|desde\s*)?\d+(?:[.,]\d{1,2})?\s*€/i);
      if (pm) {
        priceInfo = parsePrice(pm[0].replace(/from/i, 'Desde'), 'Consultar');
      } else if (/\bfree\b/i.test(rowText) || isExplicitlyFree(rowText)) {
        priceInfo = { priceMin: 0, priceText: 'Gratis', isFree: true };
      }

      const imgEl = row.find('img').first();
      let image = imgEl.attr('src') || imgEl.attr('data-src') || null;
      if (image && image.startsWith('/')) image = `https://tenerife.music${image}`;

      // Buscar recinto/municipio en texto de la fila quitando el título
      const metaSnippet = cleanText(rowText.replace(title, '')).slice(0, 140);
      const venueMatch = metaSnippet.match(/·\s*([^·|€\d]{3,45})/);
      const venue = venueMatch ? cleanText(venueMatch[1]) : 'Tenerife';

      seenUrls.add(fullUrl);

      events.push({
        title,
        description: `Música en directo en Tenerife publicada en Tenerife LIVE.`,
        category: detectCategory(title, 'concierto musica live', 'musica', venue),
        startDate,
        timeText,
        venue,
        city: venue,
        zone: detectTenerifeZone(`${venue} ${metaSnippet} ${title}`),
        ...priceInfo,
        image,
        ticketUrl: fullUrl,
        source: { ...SOURCE, url: fullUrl },
        priority: 7,
      });
    });
  }

  // Resolver el enlace directo oficial ("Event details" / ticketera) para los primeros 30 eventos
  await mapWithConcurrency(events.slice(0, 30), 8, async (ev) => {
    const html = await fetchHtml(ev.ticketUrl, 10000);
    const $ = cheerio.load(html);
    $('a[href^="http"]').each((_, a) => {
      const hr = $(a).attr('href') || '';
      const txt = cleanText($(a).text());
      if (
        /tenerife\.music|classy\.org|instagram\.com|facebook\.com|twitter\.com|x\.com|whatsapp\.com|google\.com\/maps/i.test(
          hr
        )
      ) {
        return;
      }
      if (/event details|tickets|entradas|buy|comprar|website/i.test(txt)) {
        ev.ticketUrl = hr;
        return false;
      }
    });
  });

  return events;
}
