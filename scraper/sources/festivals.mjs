import * as cheerio from 'cheerio';
import {
  cleanText,
  detectTenerifeZone,
  fetchHtml,
  parseSpanishDate,
} from '../utils.mjs';

export const SOURCE = {
  id: 'festivals',
  name: 'Festivales de Tenerife',
  url: 'https://cookmusicfest.es/',
};

const FESTIVAL_SITES = [
  {
    name: 'Cook Music Fest',
    url: 'https://cookmusicfest.es/',
    defaultVenue: 'Puerto de Santa Cruz de Tenerife',
    defaultCity: 'Santa Cruz de Tenerife',
    zone: 'area-metro',
  },
  {
    name: 'PHE Festival',
    url: 'https://phefestival.es/',
    defaultVenue: 'Explanada del Muelle',
    defaultCity: 'Puerto de la Cruz',
    zone: 'norte',
  },
];

export async function scrapeFestivals() {
  const events = [];

  const results = await Promise.allSettled(
    FESTIVAL_SITES.map(async (site) => {
      const html = await fetchHtml(site.url, 15000);
      const $ = cheerio.load(html);

      // 1. Intentar JSON-LD Event / Festival / MusicEvent
      const ldMatches = [
        ...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
      ];
      for (const m of ldMatches) {
        try {
          const json = JSON.parse(m[1].trim());
          const nodes = Array.isArray(json['@graph']) ? json['@graph'] : Array.isArray(json) ? json : [json];
          for (const node of nodes) {
            if (node && /Event|Festival/i.test(String(node['@type'] || '')) && node.startDate) {
              const startDate = String(node.startDate).slice(0, 10);
              const endDate = node.endDate ? String(node.endDate).slice(0, 10) : undefined;
              const image =
                (typeof node.image === 'string' ? node.image : node.image?.url) ||
                $('meta[property="og:image"]').attr('content') ||
                null;
              return {
                title: cleanText(node.name || site.name),
                description: cleanText(node.description || $('meta[name="description"]').attr('content') || ''),
                category: 'festivales',
                startDate,
                endDate: endDate && endDate !== startDate ? endDate : undefined,
                venue: cleanText(node.location?.name || site.defaultVenue),
                city: cleanText(node.location?.address?.addressLocality || site.defaultCity),
                zone: site.zone || detectTenerifeZone(site.defaultCity),
                priceMin: null,
                priceText: 'Preventa / Abonos',
                isFree: false,
                image,
                ticketUrl: site.url,
                source: { id: 'festivals', name: site.name, url: site.url },
                priority: 12,
                isMajorFestival: true,
              };
            }
          }
        } catch {}
      }

      // 2. Fallback: meta title + og:image + fecha en el texto
      const pageTitle = cleanText($('title').text() || site.name);
      const ogDesc = cleanText($('meta[property="og:description"]').attr('content') || $('meta[name="description"]').attr('content') || '');
      const ogImg = $('meta[property="og:image"]').attr('content') || null;
      const bodyText = `${pageTitle} ${ogDesc} ${cleanText($('h1, h2').text())}`;

      // Buscar fecha tipo "8, 9 y 10 de julio de 2027" o "21 y 22 de agosto 2026"
      const yearMatch = bodyText.match(/\b(202[6-9]|203\d)\b/);
      const startDate = parseSpanishDate(bodyText, yearMatch ? parseInt(yearMatch[1], 10) : null);
      if (!startDate) return null;

      return {
        title: pageTitle.split('—')[0].split('|')[0].trim() || site.name,
        description: ogDesc.slice(0, 260),
        category: 'festivales',
        startDate,
        venue: site.defaultVenue,
        city: site.defaultCity,
        zone: site.zone,
        priceMin: null,
        priceText: 'Ver abonos',
        isFree: false,
        image: ogImg,
        ticketUrl: site.url,
        source: { id: 'festivals', name: site.name, url: site.url },
        priority: 12,
        isMajorFestival: true,
      };
    })
  );

  for (const r of results) {
    if (r.status === 'fulfilled' && r.value) {
      events.push(r.value);
    }
  }

  return events;
}
