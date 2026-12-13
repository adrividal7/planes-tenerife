import {
  cleanText,
  detectCategory,
  detectTenerifeZone,
  fetchJson,
  isExplicitlyFree,
  parsePrice,
  todayIso,
} from '../utils.mjs';

export const SOURCE = {
  id: 'ull',
  name: 'Paraninfo y Agenda ULL',
  url: 'https://www.ull.es/portal/agenda/',
};

const NOISE_PATTERN =
  /\b(lectura de tesis|defensa de tesis|comision de|claustro|consejo de gobierno|convocatoria de becas|plazo de inscripcion|preinscripcion|matricula|elecciones a|reunion ordinaria)\b/i;

export async function scrapeUll() {
  const start = todayIso();
  const apiUrl = `https://www.ull.es/portal/agenda/wp-json/tribe/events/v1/events?per_page=50&start_date=${start}`;
  const data = await fetchJson(apiUrl, 15000);
  const items = Array.isArray(data?.events) ? data.events : [];
  const events = [];

  for (const ev of items) {
    const title = cleanText(ev.title);
    if (!title || NOISE_PATTERN.test(title)) continue;

    const cats = Array.isArray(ev.categories) ? ev.categories.map((c) => cleanText(c.name)).join(' ') : '';
    const fullDesc = cleanText(ev.description || ev.excerpt || '');
    const desc = fullDesc.slice(0, 320);
    const venueObj = ev.venue || {};
    const venueName = cleanText(venueObj.venue || 'Universidad de La Laguna');
    const city = cleanText(venueObj.city || 'San Cristóbal de La Laguna');

    // Descartar cursos puramente online sin sede presencial en Tenerife
    if (/formaci[oó]n online/i.test(venueName)) continue;

    // Priorizar Paraninfo y eventos culturales/ocio reales frente a seminarios internos
    const isParaninfo = /paraninfo/i.test(`${venueName} ${title} ${cats}`);
    const isCultural = /cultura|musica|teatro|cine|comedia|humor|concierto|exposicion|arte|danza|festival|literatura|poesia|charla|conferencia/i.test(
      `${cats} ${title} ${venueName}`
    );
    if (!isParaninfo && !isCultural) continue;

    const startRaw = ev.start_date || '';
    const startDate = startRaw.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) continue;

    const timeText = startRaw.length >= 16 ? startRaw.slice(11, 16) : undefined;
    const endDate = ev.end_date ? ev.end_date.slice(0, 10) : undefined;

    let priceInfo;
    if (ev.cost) {
      priceInfo = parsePrice(ev.cost, 'Consultar');
    } else if (isExplicitlyFree(fullDesc) && !/multicines|entrada[s]?\s*a\s*\d+|precio|coste|matr[ií]cula/i.test(fullDesc)) {
      priceInfo = { priceMin: 0, priceText: 'Entrada libre', isFree: true };
    } else {
      priceInfo = { priceMin: null, priceText: 'Consultar', isFree: false };
    }

    const image = ev.image?.url || null;
    const ticketUrl = ev.website || ev.url;

    events.push({
      title,
      description: desc,
      category: detectCategory(title, desc, cats, venueName),
      startDate,
      endDate: endDate && endDate !== startDate ? endDate : undefined,
      timeText: timeText && timeText !== '00:00' ? timeText : undefined,
      venue: venueName,
      city,
      zone: detectTenerifeZone(`${venueName} ${city}`),
      ...priceInfo,
      image,
      ticketUrl,
      source: { ...SOURCE, url: ev.url || SOURCE.url },
      priority: isParaninfo ? 11 : 6,
    });
  }

  return events;
}
