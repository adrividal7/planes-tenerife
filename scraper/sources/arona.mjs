import * as cheerio from 'cheerio';
import {
  cleanText,
  detectCategory,
  fetchHtml,
  parseSpanishDate,
} from '../utils.mjs';

export const SOURCE = {
  id: 'arona',
  name: 'Agenda Arona (Sur)',
  url: 'https://www.arona.org/Agenda',
};

export async function scrapeArona() {
  const html = await fetchHtml(SOURCE.url, 15000);
  const $ = cheerio.load(html);
  const events = [];
  const seenUrls = new Set();

  $('.agenda-evento-title a[href*="/Agenda/ctl/Ver/"]').each((_, el) => {
    const a = $(el);
    const href = a.attr('href');
    if (!href) return;
    const fullUrl = href.startsWith('http') ? href : `https://www.arona.org${href}`;
    if (seenUrls.has(fullUrl)) return;

    const title = cleanText(a.text());
    if (!title || title.length < 3) return;

    const card = a.closest('.agenda-evento-title').parent();
    const day = cleanText(card.find('.agenda-evento-dia').text());
    const month = cleanText(card.find('.agenda-evento-mes').text());
    const startDate = parseSpanishDate(`${day} ${month}`);
    if (!startDate) return;

    let image = card.find('.agenda-evento-img img').attr('src') || null;
    if (image && image.startsWith('/')) image = `https://www.arona.org${image}`;
    if (image && image.includes('/thumbnail/')) {
      image = image.replace('/thumbnail/', '/');
    }

    const venue = /infanta leonor/i.test(title)
      ? 'Auditorio Infanta Leonor · Los Cristianos'
      : 'Arona · Sur de Tenerife';

    seenUrls.add(fullUrl);

    events.push({
      title,
      description: 'Programación oficial del Ayuntamiento de Arona (Los Cristianos / Sur de Tenerife).',
      category: detectCategory(title, '', '', venue),
      startDate,
      venue,
      city: 'Arona',
      zone: 'sur',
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
