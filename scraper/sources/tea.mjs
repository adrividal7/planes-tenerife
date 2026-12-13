import * as cheerio from 'cheerio';
import {
  cleanText,
  detectCategory,
  fetchHtml,
  parseSpanishDate,
} from '../utils.mjs';

export const SOURCE = {
  id: 'tea',
  name: 'TEA Tenerife',
  url: 'https://teatenerife.es/actividades',
};

const PAGES = [
  { url: 'https://teatenerife.es/cine', isCinema: true },
  { url: 'https://teatenerife.es/actividades', isCinema: false },
];

export async function scrapeTea() {
  const events = [];
  const seenUrls = new Set();

  const results = await Promise.allSettled(PAGES.map((p) => fetchHtml(p.url, 15000)));

  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    if (res.status !== 'fulfilled') continue;
    const { isCinema } = PAGES[i];
    const $ = cheerio.load(res.value);

    const selector = isCinema ? 'a[href*="/pelicula/"]' : 'a[href*="/actividad/"]';
    $(selector).each((_, el) => {
      const a = $(el);
      const href = a.attr('href') || '';
      if (!href || seenUrls.has(href)) return;

      const card = a.closest('.text').parent();
      if (!card.length) return;

      const title = cleanText(card.find('h3 a').first().text());
      if (!title || title.length < 3) return;

      const dateRaw = cleanText(card.find('p.date').first().text());
      const parts = dateRaw.split('>').map((s) => s.trim());
      const startDate = parseSpanishDate(parts[0]);
      if (!startDate) return;
      const endDate = parts[1] ? parseSpanishDate(parts[1]) || undefined : undefined;

      const buyHref = card.find('a.buy').attr('href');
      const ticketUrl = buyHref || href;

      let image = card.find('.image img').first().attr('src') || null;
      if (image && image.endsWith('/thumbs')) {
        image = image.replace(/\/thumbs$/, '');
      }

      seenUrls.add(href);

      events.push({
        title,
        description: isCinema
          ? 'Proyección de cine en versión original en TEA Tenerife Espacio de las Artes (entrada general 4€).'
          : 'Exposición o actividad cultural en TEA Tenerife Espacio de las Artes, Santa Cruz de Tenerife.',
        category: isCinema ? 'cine-cultura' : detectCategory(title, '', 'arte cultura exposicion', 'TEA Tenerife'),
        startDate,
        endDate: endDate && endDate !== startDate ? endDate : undefined,
        venue: 'TEA Tenerife Espacio de las Artes',
        city: 'Santa Cruz de Tenerife',
        zone: 'area-metro',
        priceMin: isCinema ? 4 : null,
        priceText: isCinema ? '4€' : 'Consultar',
        isFree: false,
        image,
        ticketUrl,
        source: { ...SOURCE, url: href },
        priority: 9,
      });
    });
  }

  return events;
}
