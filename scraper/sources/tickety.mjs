import * as cheerio from 'cheerio';
import {
  cleanText,
  detectCategory,
  detectTenerifeZone,
  extractTimeFromText,
  fetchHtml,
  isPermanentAttraction,
  isTenerifeLocation,
  parsePrice,
  parseSpanishDate,
} from '../utils.mjs';

export const SOURCE = {
  id: 'tickety',
  name: 'Tickety Canarias',
  url: 'https://tickety.es/',
};

export async function scrapeTickety() {
  const html = await fetchHtml(SOURCE.url, 15000);
  const $ = cheerio.load(html);
  const events = [];
  const seenUrls = new Set();

  $('.et-event-list-item').each((_, el) => {
    const card = $(el);
    const linkEl = card.find('a[href*="/event/"]').first();
    const ticketUrl = linkEl.attr('href');
    if (!ticketUrl || seenUrls.has(ticketUrl)) return;

    const title = cleanText(card.find('h5, h4, h3').first().text());
    if (!title || isPermanentAttraction(title)) return;

    const locationRaw = cleanText(card.find('.et-event-location').text());
    const fullContext = `${title} ${locationRaw} ${ticketUrl}`;

    // Filtrado estricto: SOLO Tenerife
    if (!isTenerifeLocation(fullContext)) return;

    seenUrls.add(ticketUrl);

    const dateCaption = cleanText(card.find('.event-card-date-caption').text());
    // Detect explicit year inside title if present (e.g., "2027")
    const yearInTitle = title.match(/\b(202[6-9]|203\d)\b/);
    const explicitYear = yearInTitle ? parseInt(yearInTitle[1], 10) : null;
    const startDate = parseSpanishDate(dateCaption, explicitYear);
    if (!startDate) return;

    const timeText = extractTimeFromText(card.find('.et-event-time').text());
    const priceRaw = cleanText(card.find('.et-event-price').text());
    let { priceMin, priceText, isFree } = parsePrice(priceRaw);
    // Tickety a veces muestra "Desde 0€" para eventos pendientes de activar precio o reserva
    if (priceMin === 0 && !/gratis|gratuit|libre|free/i.test(`${priceRaw} ${title}`)) {
      priceMin = null;
      priceText = 'Ver entradas';
      isFree = false;
    }

    let image = card.find('img.img-event').attr('src') || card.find('img').first().attr('src') || null;
    if (image && image.startsWith('/')) image = `https://tickety.es${image}`;

    // Parse "Teatro Leal (numerado) - San Cristóbal de La Laguna"
    let venue = locationRaw;
    let city = 'Tenerife';
    if (locationRaw.includes(' - ')) {
      const parts = locationRaw.split(' - ');
      venue = cleanText(parts[0].replace(/\(numerado\)|\(sin numerar\)/gi, ''));
      city = cleanText(parts.slice(1).join(' - '));
    }

    const fullCardText = cleanText(card.text()).toLowerCase();
    const isSoldOut = /agotad|sold out/.test(fullCardText);
    const isLastTickets = /ultimas entradas|últimas entradas|pocas entradas/.test(fullCardText);

    events.push({
      title,
      description: '',
      category: detectCategory(title, '', '', venue),
      startDate,
      timeText,
      venue: venue || city,
      city,
      zone: detectTenerifeZone(`${venue} ${city} ${title}`),
      priceMin,
      priceText,
      isFree,
      image,
      ticketUrl,
      isSoldOut,
      isLastTickets,
      source: { ...SOURCE, url: ticketUrl },
      priority: 10, // Ticketera directa -> alta prioridad de enlace
    });
  });

  return events;
}
