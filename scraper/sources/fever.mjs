import * as cheerio from 'cheerio';
import {
  cleanText,
  detectCategory,
  detectTenerifeZone,
  fetchHtml,
  isPermanentAttraction,
  mapWithConcurrency,
  parsePrice,
} from '../utils.mjs';

export const SOURCE = {
  id: 'fever',
  name: 'Fever Tenerife',
  url: 'https://feverup.com/es/tenerife',
};

function extractDetailFromHtml(html) {
  const lds = [
    ...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
  ];

  let eventNode = null;
  let productNode = null;

  for (const m of lds) {
    try {
      const json = JSON.parse(m[1].trim());
      if (json['@type'] === 'Event') eventNode = json;
      if (json['@type'] === 'Product') productNode = json;
    } catch {}
  }

  let startDate = null;
  let endDate = undefined;
  let timeText = undefined;
  let venue = null;
  let description = '';
  let priceMin = null;
  let priceText = 'Ver fechas';
  let image = null;

  if (eventNode) {
    if (eventNode.startDate) {
      const s = String(eventNode.startDate);
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) startDate = s.slice(0, 10);
      const tm = s.match(/T(\d{2}:\d{2})/);
      if (tm && tm[1] !== '00:00') timeText = tm[1];
    }
    if (eventNode.endDate) {
      const e = String(eventNode.endDate);
      if (/^\d{4}-\d{2}-\d{2}/.test(e)) {
        const endIso = e.slice(0, 10);
        if (endIso !== startDate) endDate = endIso;
      }
    }
    if (eventNode.location?.name) venue = cleanText(eventNode.location.name);
    if (eventNode.description) description = cleanText(eventNode.description);
    if (typeof eventNode.image === 'string') image = eventNode.image;
  }

  const offersList = [
    ...(Array.isArray(eventNode?.offers) ? eventNode.offers : eventNode?.offers ? [eventNode.offers] : []),
    ...(Array.isArray(productNode?.offers) ? productNode.offers : productNode?.offers ? [productNode.offers] : []),
  ];

  const numericPrices = [];
  for (const offer of offersList) {
    if (!offer) continue;
    const rawP = offer.lowPrice ?? offer.price;
    if (rawP !== undefined && rawP !== null) {
      const num = parseFloat(String(rawP).replace(',', '.'));
      if (!Number.isNaN(num) && num > 0) numericPrices.push(num);
    }
    if (!venue && offer.areaServed?.name) {
      venue = cleanText(offer.areaServed.name);
    }
  }

  if (numericPrices.length > 0) {
    priceMin = Math.min(...numericPrices);
    const formatted = Number.isInteger(priceMin)
      ? `${priceMin}€`
      : `${priceMin.toFixed(2).replace('.', ',')}€`;
    priceText = `Desde ${formatted}`;
  }

  if (!description && productNode?.description) {
    description = cleanText(productNode.description);
  }
  if (!image && productNode?.image?.contentUrl) {
    image = productNode.image.contentUrl;
  }

  return { startDate, endDate, timeText, venue, description, priceMin, priceText, image };
}

export async function scrapeFever() {
  const html = await fetchHtml(SOURCE.url, 15000);
  const $ = cheerio.load(html);
  const candidates = [];
  const seenUrls = new Set();

  $('a[href*="/m/"]').each((_, el) => {
    const a = $(el);
    const href = a.attr('href') || '';
    if (!/\/m\/\d+/.test(href)) return;

    const fullUrl = href.startsWith('http') ? href : `https://feverup.com${href}`;
    if (seenUrls.has(fullUrl)) return;

    const rawText = cleanText(a.text());
    if (!rawText || rawText.length < 6) return;

    let title = cleanText(a.find('h3, h4, [class*="title"], [class*="name"]').first().text());
    if (!title) {
      title = rawText
        .replace(/^-\s*\d+%/i, '')
        .replace(/^\d{1,2}\s*/, '')
        .replace(/Desde\s*\d+[.,]?\d*\s*€.*$/i, '')
        .replace(/\d+[.,]\d+\s*\(\d+\).*$/i, '')
        .trim();
    }
    title = title.replace(/^(\d)\1(?=[A-ZÁÉÍÓÚ])/, '').trim();
    if (!title || title.length < 4) return;

    // Filtrar parques temáticos, tours permanentes, tarjetas regalo y tarjetas de recinto puro
    if (isPermanentAttraction(title)) return;
    if (/^(pir[aá]mide de arona|espacio mutua tinerfe[nñ]a|auditorio de tenerife|teatro leal|sala timanfaya)$/i.test(title)) {
      return;
    }

    const priceMatch = rawText.match(/(?:Desde\s*)?\d+(?:[.,]\d{1,2})?\s*€/i);
    const priceInfo = priceMatch
      ? parsePrice(priceMatch[0], 'Ver fechas')
      : { priceMin: null, priceText: 'Ver fechas', isFree: false };

    const imgEl = a.find('img').first();
    const image = imgEl.attr('src') || imgEl.attr('data-src') || null;
    const isTop = /^(-?\s*\d+%?)?[1-5]{1,2}[A-ZÁÉÍÓÚ]/.test(rawText.replace(/\s+/g, ''));
    const hasDiscount = /-\s*\d+%/.test(rawText);

    seenUrls.add(fullUrl);
    candidates.push({ title, fullUrl, rawText, priceInfo, image, isTop, hasDiscount });
  });

  // Limitar a los 18 candidatos principales y consultar su ficha real para obtener fecha, recinto y precio reales
  const topCandidates = candidates.slice(0, 18);

  const enriched = await mapWithConcurrency(topCandidates, 6, async (c) => {
    const detailHtml = await fetchHtml(c.fullUrl, 12000);
    const detail = extractDetailFromHtml(detailHtml);

    // IMPORTANTE: Si Fever NO publica una fecha real de sesión (startDate), no fingir que es "Hoy".
    if (!detail.startDate) return null;

    const venue = detail.venue || 'Tenerife (ver ubicación en Fever)';
    const priceMin = detail.priceMin ?? c.priceInfo.priceMin;
    const priceText = detail.priceMin !== null ? detail.priceText : c.priceInfo.priceText;
    const description =
      detail.description ||
      (c.isTop
        ? 'Experiencia destacada en Fever Tenerife con entradas disponibles.'
        : 'Evento disponible en Fever Tenerife.');

    return {
      title: c.title,
      description: description.slice(0, 260),
      category: detectCategory(c.title, description, '', venue),
      startDate: detail.startDate,
      endDate: detail.endDate,
      timeText: detail.timeText,
      venue,
      city: 'Tenerife',
      zone: detectTenerifeZone(`${venue} ${c.title}`),
      priceMin,
      priceText,
      isFree: false,
      image: detail.image || c.image,
      ticketUrl: c.fullUrl,
      isLastTickets: c.hasDiscount,
      feverTop: c.isTop,
      source: { ...SOURCE, url: c.fullUrl },
      priority: 8,
    };
  });

  return enriched.filter(Boolean);
}
