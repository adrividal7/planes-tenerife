import * as cheerio from 'cheerio';
import {
  cleanText,
  detectCategory,
  detectTenerifeZone,
  fetchHtml,
  hasExplicitOutsideTenerife,
  isExplicitlyFree,
  mapWithConcurrency,
  parseSpanishDate,
} from '../utils.mjs';

export const SOURCE = {
  id: 'lagenda',
  name: 'Lagenda Tenerife',
  url: 'https://lagenda.org/programacion',
};

const PAGES = [
  'https://lagenda.org/programacion',
  'https://lagenda.org/programacion?page=1',
  'https://lagenda.org/programacion?page=2',
  'https://lagenda.org/programacion/metropolitano',
  'https://lagenda.org/programacion/norte',
  'https://lagenda.org/programacion/sur',
];

export async function scrapeLagenda() {
  const events = [];
  const seenUrls = new Set();

  const htmlPages = await mapWithConcurrency(PAGES, 2, (u) => fetchHtml(u, 22000));

  for (let i = 0; i < htmlPages.length; i++) {
    const html = htmlPages[i];
    if (!html) continue;
    const pageUrl = PAGES[i];
    const forcedZone = pageUrl.endsWith('/metropolitano')
      ? 'area-metro'
      : pageUrl.endsWith('/norte')
      ? 'norte'
      : pageUrl.endsWith('/sur')
      ? 'sur'
      : null;

    const $ = cheerio.load(html);

    $('.small-post.content_out').each((_, el) => {
      const card = $(el);
      const titleLink = card.find('h4.title a').first();
      if (!titleLink.length) return;

      const relHref = titleLink.attr('href');
      if (!relHref) return;
      const url = relHref.startsWith('http') ? relHref : `https://lagenda.org${relHref}`;
      if (seenUrls.has(url)) return;

      const title = cleanText(titleLink.text());
      if (!title || title.length < 3) return;

      const catLinks = card.find('.meta .post-category a');
      let rawCategory = '';
      let venue = '';

      catLinks.each((idx, a) => {
        const href = $(a).attr('href') || '';
        const text = cleanText($(a).text());
        if (href.includes('/categoria/')) {
          rawCategory = rawCategory ? `${rawCategory} ${text}` : text;
        } else if (href.includes('/lugares/')) {
          venue = text;
        } else if (idx === 0 && !rawCategory) {
          rawCategory = text;
        } else if (!venue) {
          venue = text;
        }
      });

      const dateRaw = cleanText(card.find('.meta .post-date').text());
      // Puede venir "Sáb, 12/12/26" o "Sáb, 12/12/26 hasta Dom, 05/01/27"
      const dateMatches = dateRaw.match(/\d{1,2}\/\d{1,2}\/\d{2,4}/g) || [];
      let startDate = null;
      let endDate = undefined;

      if (dateMatches.length >= 1) {
        startDate = parseSpanishDate(dateMatches[0]);
      } else {
        startDate = parseSpanishDate(dateRaw);
      }
      if (dateMatches.length >= 2) {
        endDate = parseSpanishDate(dateMatches[1]) || undefined;
      }

      if (!startDate) return;
      if (hasExplicitOutsideTenerife(`${venue} ${url}`)) return;

      let image = card.find('.thumb img').attr('src') || card.find('.thumb img').attr('data-src') || null;
      if (image) {
        // Convertir miniatura de 130x130px de Lagenda a la fotografía original HD de S3
        image = image
          .trim()
          .replace('/styles/media_thumbnail/s3/', '/')
          .replace(/\?itok=[^&]+$/, '');
      }

      seenUrls.add(url);

      const zone = forcedZone || detectTenerifeZone(`${venue} ${title}`);
      const city = venue || 'Tenerife';
      const confirmedFree = isExplicitlyFree(`${title} ${rawCategory}`);

      events.push({
        title,
        description: rawCategory ? `Categoría en Lagenda: ${rawCategory}.` : '',
        category: detectCategory(title, '', rawCategory, venue),
        rawCategory,
        startDate,
        endDate,
        venue: venue || 'Tenerife',
        city,
        zone,
        priceMin: confirmedFree ? 0 : null,
        priceText: confirmedFree ? 'Gratis' : 'Consultar',
        isFree: confirmedFree,
        image,
        ticketUrl: url,
        source: { ...SOURCE, url },
        priority: 5,
      });
    });
  }

  return events;
}
