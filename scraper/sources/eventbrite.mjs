import {
  cleanText,
  detectCategory,
  detectTenerifeZone,
  fetchHtml,
  hasExplicitOutsideTenerife,
  isTenerifeLocation,
  parsePrice,
} from '../utils.mjs';

export const SOURCE = {
  id: 'eventbrite',
  name: 'Eventbrite Tenerife',
  url: 'https://www.eventbrite.es/d/spain--santa-cruz-de-tenerife/events/',
};

const PAGES = [
  'https://www.eventbrite.es/d/spain--santa-cruz-de-tenerife/events/',
  'https://www.eventbrite.es/d/spain--santa-cruz-de-tenerife/music--events/',
  'https://www.eventbrite.es/d/spain--santa-cruz-de-tenerife/arts--events/',
  'https://www.eventbrite.es/d/spain--tenerife/events/',
];

export async function scrapeEventbrite() {
  const events = [];
  const seenUrls = new Set();

  const results = await Promise.allSettled(PAGES.map((u) => fetchHtml(u, 15000)));

  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    const html = res.value;
    const ldMatches = [
      ...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
    ];

    for (const m of ldMatches) {
      let json;
      try {
        json = JSON.parse(m[1].trim());
      } catch {
        continue;
      }

      const list =
        json['@type'] === 'ItemList' && Array.isArray(json.itemListElement)
          ? json.itemListElement.map((x) => x.item || x)
          : Array.isArray(json)
          ? json
          : [json];

      for (const item of list) {
        if (!item || !item.name || !item.url) continue;
        const type = String(item['@type'] || '');
        if (!/Event/i.test(type)) continue;
        if (seenUrls.has(item.url)) continue;

        const startDateRaw = String(item.startDate || '');
        const startDate = startDateRaw.slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) continue;

        const timeMatch = startDateRaw.match(/T(\d{2}:\d{2})/);
        const timeText = timeMatch ? timeMatch[1] : undefined;
        const endDate = item.endDate ? String(item.endDate).slice(0, 10) : undefined;

        const title = cleanText(item.name);
        const description = cleanText(item.description || '').slice(0, 280);
        const loc = item.location || {};
        const addr = loc.address || {};
        const venue = cleanText(loc.name || addr.streetAddress || 'Tenerife');
        const city = cleanText(addr.addressLocality || '');
        const region = cleanText(addr.addressRegion || '');

        // Descartar eventos online puros o de otras islas (Gran Canaria, La Palma, etc.)
        if (/online|virtual/i.test(venue) && !/tenerife/i.test(`${city} ${title}`)) continue;
        const geoCheck = `${venue} ${city} ${region} ${item.url} ${title}`;
        if (hasExplicitOutsideTenerife(geoCheck)) continue;
        if (!isTenerifeLocation(geoCheck)) continue;

        let priceInfo = { priceMin: null, priceText: 'Consultar', isFree: false };
        const offers = Array.isArray(item.offers) ? item.offers[0] : item.offers;
        if (offers) {
          if (offers.lowPrice !== undefined && offers.lowPrice !== null) {
            priceInfo = parsePrice(`Desde ${offers.lowPrice}€`);
          } else if (offers.price !== undefined && offers.price !== null) {
            priceInfo = parsePrice(`${offers.price}€`);
          }
        }

        const image = typeof item.image === 'string' ? item.image : item.image?.url || null;
        seenUrls.add(item.url);

        events.push({
          title,
          description,
          category: detectCategory(title, description, '', venue),
          startDate,
          endDate: endDate && endDate !== startDate ? endDate : undefined,
          timeText,
          venue,
          city,
          zone: detectTenerifeZone(`${venue} ${city} ${title}`),
          ...priceInfo,
          image,
          ticketUrl: item.url,
          source: { ...SOURCE, url: item.url },
          priority: 8,
        });
      }
    }
  }

  return events;
}
