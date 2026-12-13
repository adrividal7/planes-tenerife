import * as cheerio from 'cheerio';
import {
  cleanText,
  detectCategory,
  fetchHtml,
  parseSpanishDate,
} from '../utils.mjs';

export const SOURCE = {
  id: 'laorotava',
  name: 'Agenda La Orotava (Norte)',
  url: 'https://www.laorotava.es/es/agenda',
};

export async function scrapeLaOrotava() {
  const html = await fetchHtml(SOURCE.url, 15000);
  const $ = cheerio.load(html);
  const events = [];
  const seenUrls = new Set();

  $('.node--type-evento').each((_, el) => {
    const node = $(el);
    const linkEl = node.find('a[href*="/es/agenda/"]').first();
    const href = linkEl.attr('href');
    if (!href) return;

    const fullUrl = href.startsWith('http') ? href : `https://www.laorotava.es${href}`;
    if (seenUrls.has(fullUrl)) return;

    const imgEl = node.find('img').first();
    const rawImg = imgEl.attr('data-src') || imgEl.attr('src') || null;
    const image =
      rawImg && !rawImg.startsWith('data:')
        ? rawImg.startsWith('http')
          ? rawImg
          : `https://www.laorotava.es${rawImg}`
        : null;

    const title = cleanText(
      node.find('h2, h3, .field--name-title').first().text() || imgEl.attr('alt') || linkEl.text()
    ).replace(/^[«"]|[»"]$/g, '');
    if (!title || title.length < 3) return;

    const rawText = cleanText(node.text());
    const startDate = parseSpanishDate(rawText);
    if (!startDate) return;

    seenUrls.add(fullUrl);

    events.push({
      title,
      description: 'Actividad oficial de la agenda del Ayuntamiento de la Villa de La Orotava.',
      category: detectCategory(title, rawText, '', 'La Orotava'),
      startDate,
      venue: 'Villa de La Orotava',
      city: 'La Orotava',
      zone: 'norte',
      priceMin: null,
      priceText: 'Consultar',
      isFree: false,
      image,
      ticketUrl: fullUrl,
      source: { ...SOURCE, url: fullUrl },
      priority: 8,
    });
  });

  return events;
}
