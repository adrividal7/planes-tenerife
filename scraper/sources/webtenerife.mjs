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
  parseSpanishDate,
} from '../utils.mjs';

export const SOURCE = {
  id: 'webtenerife',
  name: 'WebTenerife (Cabildo)',
  url: 'https://www.webtenerife.com/agenda/',
};

const PAGES = [
  'https://www.webtenerife.com/agenda/',
  'https://www.webtenerife.com/agenda/?page-index=2&tab=1&sortfld=fechaevento&sortdir=desc&tab-view-mode=cuadricula',
  'https://www.webtenerife.com/agenda/?page-index=3&tab=1&sortfld=fechaevento&sortdir=desc&tab-view-mode=cuadricula',
  'https://www.webtenerife.com/agenda/?page-index=4&tab=1&sortfld=fechaevento&sortdir=desc&tab-view-mode=cuadricula',
  'https://www.webtenerife.com/agenda/?page-index=5&tab=1&sortfld=fechaevento&sortdir=desc&tab-view-mode=cuadricula',
];

function extractDetailInfo(html, fallbackUrl) {
  const $ = cheerio.load(html);

  // 1. Foto real (evitando img-default.png)
  let image =
    $('meta[property="og:image"]').attr('content') ||
    $('main img, .hero img, article img')
      .map((_, el) => $(el).attr('src') || $(el).attr('data-src'))
      .get()
      .find((u) => u && !/img-default|logo|icon|svg/i.test(u)) ||
    null;

  if (image && image.startsWith('/')) image = `https://www.webtenerife.com${image}`;
  if (image && /img-default/i.test(image)) image = null;

  // 2. Buscar enlace directo a ticketera oficial o web del evento
  let officialTicketUrl = null;
  let ticketSourceName = null;
  const preferredTicketers = [
    { re: /tomaticket\.(es|com)/i, name: 'Tomaticket' },
    { re: /tickety\.es/i, name: 'Tickety Canarias' },
    { re: /entrees\.es/i, name: 'Entrees.es' },
    { re: /auditoriodetenerife\.com/i, name: 'Auditorio de Tenerife' },
    { re: /teatroleal\.es/i, name: 'Teatro Leal' },
    { re: /entradas\.teatenerife\.es|teatenerife\.es/i, name: 'TEA Tenerife' },
    { re: /feverup\.com/i, name: 'Fever Tenerife' },
    { re: /eventbrite\.(es|com)/i, name: 'Eventbrite' },
    { re: /entradas\.com|ticketmaster\.es|elcorteingles\.es\/entradas/i, name: 'Entradas oficiales' },
  ];

  const externalLinks = [];
  $('main a[href^="http"], article a[href^="http"], .content a[href^="http"]').each((_, a) => {
    const hr = $(a).attr('href') || '';
    if (
      /webtenerife\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|tiktok\.com|linkedin\.com|google\.com\/maps|whatsapp\.com|tripadvisor/i.test(
        hr
      )
    ) {
      return;
    }
    externalLinks.push({ hr, text: cleanText($(a).text()) });
  });

  for (const tk of preferredTicketers) {
    const found = externalLinks.find((l) => tk.re.test(l.hr));
    if (found) {
      officialTicketUrl = found.hr;
      ticketSourceName = tk.name;
      break;
    }
  }
  if (!officialTicketUrl) {
    const buyLink = externalLinks.find((l) => /entrada|ticket|compra|reserva|web oficial/i.test(l.text));
    if (buyLink) officialTicketUrl = buyLink.hr;
  }

  // 3. Hora y precio en el contenido
  const bodyText = cleanText($('main, article, .content').text());
  const timeMatch = bodyText.match(/\b(1[0-9]|2[0-3]):([0-5]\d)\s*(?:h\b|horas\b)?/i);
  const timeText = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : extractTimeFromText(bodyText);

  let priceInfo = null;
  const pm = bodyText.match(/(?:desde|precio|entradas?)[^€\d]{0,20}(\d{1,3}(?:[.,]\d{1,2})?)\s*€/i);
  if (pm) {
    priceInfo = parsePrice(pm[0], 'Consultar');
  } else if (isExplicitlyFree(bodyText) && !/\d+\s*€/.test(bodyText)) {
    priceInfo = { priceMin: 0, priceText: 'Gratis', isFree: true };
  }

  return {
    image,
    ticketUrl: officialTicketUrl || fallbackUrl,
    ticketSourceName,
    timeText,
    priceInfo,
  };
}

export async function scrapeWebTenerife() {
  const events = [];
  const seenUrls = new Set();

  const results = await Promise.allSettled(PAGES.map((u) => fetchHtml(u, 15000)));

  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    const $ = cheerio.load(res.value);

    $('article.card').each((_, el) => {
      const card = $(el);
      const linkEl = card.find('a.card__link[href*="/agenda/202"]').first();
      const href = linkEl.attr('href');
      if (!href) return;

      const fullUrl = href.startsWith('http') ? href : `https://www.webtenerife.com${href}`;
      if (seenUrls.has(fullUrl)) return;

      const title = cleanText(card.find('.card__title, h3').first().text());
      if (!title || title.length < 3 || isPermanentAttraction(title)) return;

      const dateNodes = card
        .find('.event-date')
        .map((__, d) => cleanText($(d).text()).replace(/^-\s*/, ''))
        .get()
        .filter(Boolean);

      const startDate = parseSpanishDate(dateNodes[0]);
      if (!startDate) return;
      const endDateRaw = dateNodes[1] ? parseSpanishDate(dateNodes[1]) : null;
      const endDate = endDateRaw && endDateRaw !== startDate ? endDateRaw : undefined;

      const description = cleanText(card.find('.card__description').text()).slice(0, 260);
      let image = card.find('img.card__image').attr('src') || null;
      if (image && /img-default/i.test(image)) image = null;
      if (image && image.startsWith('/')) image = `https://www.webtenerife.com${image}`;

      // Inferir recinto o municipio desde la descripción si aparece (ej. "en el Teatro Leal", "en la Sala Timanfaya")
      const venueMatch = description.match(
        /\b(?:en el|en la|en los|en)\s+((?:Teatro|Auditorio|Sala|Paraninfo|Plaza|Recinto|Parque|Puerto|Centro Cultural|Espacio|Iglesia|Casa)[^.,;]{3,45})/i
      );
      const venue = venueMatch ? cleanText(venueMatch[1]) : 'Tenerife';

      seenUrls.add(fullUrl);

      events.push({
        title,
        description,
        category: detectCategory(title, description, '', venue),
        startDate,
        endDate,
        venue,
        city: 'Tenerife',
        zone: detectTenerifeZone(`${venue} ${description} ${title}`),
        priceMin: null,
        priceText: 'Consultar',
        isFree: false,
        image,
        ticketUrl: fullUrl,
        detailUrl: fullUrl,
        source: { ...SOURCE, url: fullUrl },
        priority: 9,
      });
    });
  }

  // Enriquecer en paralelo cada ficha de WebTenerife para obtener foto HD real y enlace directo a ticketera oficial (Tomaticket, Teatro Leal, etc.)
  await mapWithConcurrency(events.slice(0, 50), 8, async (ev) => {
    const html = await fetchHtml(ev.detailUrl, 12000);
    const info = extractDetailInfo(html, ev.detailUrl);
    if (info.image) ev.image = info.image;
    if (info.ticketUrl) ev.ticketUrl = info.ticketUrl;
    if (info.ticketSourceName) {
      ev.source = { id: 'webtenerife', name: `${info.ticketSourceName} (vía WebTenerife)`, url: info.ticketUrl };
      ev.priority = 11;
    }
    if (info.timeText) ev.timeText = info.timeText;
    if (info.priceInfo) {
      ev.priceMin = info.priceInfo.priceMin;
      ev.priceText = info.priceInfo.priceText;
      ev.isFree = info.priceInfo.isFree;
    }
  });

  return events;
}
