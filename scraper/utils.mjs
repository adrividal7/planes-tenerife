export const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'es-ES,es;q=0.9,en;q=0.5',
};

export async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      ...options,
      headers: { ...DEFAULT_HEADERS, ...(options.headers || {}) },
      signal: controller.signal,
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchHtml(url, timeoutMs = 15000) {
  const res = await fetchWithTimeout(url, {}, timeoutMs);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return await res.text();
}

export async function fetchJson(url, timeoutMs = 15000) {
  const res = await fetchWithTimeout(
    url,
    { headers: { Accept: 'application/json' } },
    timeoutMs
  );
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return await res.json();
}

export function cleanText(str) {
  if (!str) return '';
  return String(str)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;|&#0*38;/gi, '&')
    .replace(/&quot;|&#0*34;/gi, '"')
    .replace(/&#8211;|&ndash;/gi, '–')
    .replace(/&#8212;|&mdash;/gi, '—')
    .replace(/&#8217;|&#0*39;/gi, "'")
    .replace(/&#8220;|&#8221;/gi, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeForCompare(str) {
  return cleanText(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const MONTHS_ES = {
  ene: 1, enero: 1, jan: 1,
  feb: 2, febrero: 2,
  mar: 3, marzo: 3,
  abr: 4, abril: 4, apr: 4,
  may: 5, mayo: 5,
  jun: 6, junio: 6,
  jul: 7, julio: 7,
  ago: 8, agosto: 8, aug: 8,
  sep: 9, sept: 9, septiembre: 9, set: 9,
  oct: 10, octubre: 10,
  nov: 11, noviembre: 11,
  dic: 12, diciembre: 12, dec: 12,
};

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function daysBetween(isoA, isoB) {
  const a = new Date(isoA.slice(0, 10) + 'T00:00:00Z');
  const b = new Date(isoB.slice(0, 10) + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

/**
 * Infiere el año correcto para un par (day, month) respecto a la fecha actual.
 * Si el mes/día ya pasó (antes de ayer), asume el año siguiente.
 */
export function inferYear(day, month, explicitYear = null) {
  if (explicitYear) {
    return explicitYear < 100 ? 2000 + explicitYear : explicitYear;
  }
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const currentYear = now.getFullYear();
  const candidate = new Date(currentYear, month - 1, day);
  const diffDays = (candidate - todayMidnight) / 86400000;
  if (diffDays < -1) {
    return currentYear + 1;
  }
  return currentYear;
}

export async function mapWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const current = idx++;
      try {
        results[current] = await fn(items[current], current);
      } catch {
        results[current] = null;
      }
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

const PERMANENT_ATTRACTION_RE =
  /\b(siam park|loro parque|aqualand|jungle park|monkey park|forestal park|hop-on hop-off|water activities|actividades acuaticas|excursiones de un dia|piramides de guimar|parque maritimo|tarjeta regalo|gift card|bono regalo|transfer aeropuerto|alquiler de|visita guiada en grupo reducido)\b/i;

export function isPermanentAttraction(title) {
  return PERMANENT_ATTRACTION_RE.test(normalizeForCompare(title));
}

/**
 * Parsea formatos habituales españoles:
 * - "12/12/26", "12/12/2026"
 * - "3 Abr", "21 ene", "18 dic 2026", "08 de enero de 2027"
 * - "2026-12-18"
 */
export function parseSpanishDate(raw, fallbackYear = null) {
  if (!raw) return null;
  const s = cleanText(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // ISO YYYY-MM-DD
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;

  // DD/MM/YY or DD/MM/YYYY
  m = s.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (m) {
    const d = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10);
    const y = inferYear(d, mo, parseInt(m[3], 10));
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(mo)}-${pad2(d)}`;
    }
  }

  // "3 abr", "18 dic 2026", "dom 13 dic", "8 de julio de 2027"
  m = s.match(/(\d{1,2})\s*(?:de\s*)?([a-z]{3,10})\.?(?:\s*(?:de\s*)?(\d{4}))?/);
  if (m) {
    const d = parseInt(m[1], 10);
    const moKey = m[2].replace(/\.$/, '');
    const mo = MONTHS_ES[moKey] || MONTHS_ES[moKey.slice(0, 3)];
    if (mo && d >= 1 && d <= 31) {
      const y = inferYear(d, mo, m[3] ? parseInt(m[3], 10) : fallbackYear);
      return `${y}-${pad2(mo)}-${pad2(d)}`;
    }
  }

  // "DIC 18"
  m = s.match(/([a-z]{3,10})\.?\s*(\d{1,2})(?:\s*,?\s*(\d{4}))?/);
  if (m) {
    const moKey = m[1].replace(/\.$/, '');
    const mo = MONTHS_ES[moKey] || MONTHS_ES[moKey.slice(0, 3)];
    const d = parseInt(m[2], 10);
    if (mo && d >= 1 && d <= 31) {
      const y = inferYear(d, mo, m[3] ? parseInt(m[3], 10) : fallbackYear);
      return `${y}-${pad2(mo)}-${pad2(d)}`;
    }
  }

  return null;
}

export function isExplicitlyFree(text) {
  if (!text) return false;
  const norm = normalizeForCompare(text);
  // Evitar falsos positivos como "libreria", "tiempo libre", "aire libre"
  return /\b(gratis|gratuito|gratuita|gratuitos|gratuitas|entrada libre|acceso libre|entrada gratuita|acceso gratuito|evento gratuito|actividad gratuita|sin coste)\b/.test(
    norm
  );
}

export function parsePrice(raw, fallbackText = 'Consultar') {
  if (raw === null || raw === undefined) {
    return { priceMin: null, priceText: fallbackText, isFree: false };
  }
  const s = cleanText(String(raw)).toLowerCase();
  if (!s) return { priceMin: null, priceText: fallbackText, isFree: false };

  // Primero buscar importe numérico real (ej. "Desde 20€", "40,00 €", "15.50€")
  const m = s.match(/(\d+(?:[.,]\d{1,2})?)\s*€/);
  const mPlain = m || s.match(/(?:^|\s)(\d+(?:[.,]\d{1,2})?)(?:\s|$)/);

  if (mPlain) {
    const val = parseFloat(mPlain[1].replace(',', '.'));
    if (!Number.isNaN(val)) {
      if (val > 0) {
        const formatted = Number.isInteger(val) ? `${val}€` : `${val.toFixed(2).replace('.', ',')}€`;
        return {
          priceMin: val,
          priceText: s.includes('desde') ? `Desde ${formatted}` : formatted,
          isFree: false,
        };
      }
      // val === 0: solo marcar Gratis si además lo dice explícitamente, nunca por un "0€" técnico de ticketera
      if (isExplicitlyFree(s)) {
        return { priceMin: 0, priceText: 'Gratis', isFree: true };
      }
      return { priceMin: null, priceText: fallbackText, isFree: false };
    }
  }

  if (isExplicitlyFree(s)) {
    return { priceMin: 0, priceText: 'Gratis', isFree: true };
  }

  return { priceMin: null, priceText: fallbackText, isFree: false };
}

// =========================================================================
// Geografía de Tenerife: filtro estricto + zonificación (Metro / Norte / Sur)
// =========================================================================

const OTHER_ISLANDS_OR_PENINSULA = [
  // Otras Islas Canarias
  'gran canaria', 'las palmas', 'telde', 'maspalomas', 'vecindario', 'galdar',
  'arucas', 'ingenio', 'aguimes', 'santa brigida', 'teror', 'mogan', 'san bartolome de tirajana',
  'lanzarote', 'arrecife', 'teguise', 'tias', 'yaiza', 'san bartolome', 'haria',
  'fuerteventura', 'puerto del rosario', 'corralejo', 'antigua', 'tuineje', 'pajara',
  'la palma', 'santa cruz de la palma', 'los llanos de aridane', 'el paso', 'tazacorte', 'teatro cine chico',
  'la gomera', 'san sebastian de la gomera', 'valle gran rey',
  'el hierro', 'valverde', 'frontera',
  // Baleares (Palma de Mallorca, Menorca, Ibiza, Formentera)
  'balears', 'illes balears', 'baleares', 'islas baleares', 'mallorca', 'palma de mallorca',
  'menorca', 'ibiza', 'eivissa', 'formentera', 'sa congregacio', 'albert camus', 'sant lluis', 'inca', 'manacor', 'mahon', 'mao', 'ciutadella',
  // Península
  'madrid', 'barcelona', 'valencia', 'sevilla', 'malaga', 'bilbao', 'valladolid', 'zaragoza',
  'alicante', 'murcia', 'granada', 'vigo', 'coruna', 'oviedo', 'gijon', 'salamanca', 'toledo',
  'cadiz', 'cordoba', 'santander', 'san sebastian', 'donostia', 'pamplona', 'logrono', 'girona', 'tarragona', 'lleida',
  // Recintos conocidos de otras islas
  'teatro victor jara', 'teatro perez galdos', 'auditorio alfredo kraus', 'teatro cuyas',
  'sala scala', 'gran canaria arena', 'infecar', 'parque santa catalina', 'cicca',
  'teatro guiniguada', 'sala alboroto', 'the paper club',
];

const AREA_METRO_KEYWORDS = [
  'santa cruz de tenerife', 'santa cruz', 'la laguna', 'san cristobal de la laguna',
  'taco', 'añaza', 'anaza', 'el rosario', 'radazul', 'tegueste', 'candelaria',
  'auditorio de tenerife', 'adan martin', 'teatro guimera', 'teatro leal', 'aguere',
  'paraninfo', 'ull', 'universidad de la laguna', 'espacio la granja', 'tea tenerife',
  'recinto ferial', 'plaza de españa', 'plaza de espana', 'parque garcia sanabria',
  'palmetum', 'muna', 'caja canarias', 'cajacanarias', 'sala timanfaya', 'buhos',
  'lonja', 'puerto de santa cruz', 'recinto portuario', 'helidoro', 'heliodoro',
  'santiago martin', 'pabellon santiago martin', 'teatro union tejina', 'tejina',
  'bajamar', 'punta del hidalgo', 'valle guerra', 'guamasa', 'el sobradillo',
  'la cuesta', 'ofra', 'cabo llanos', 'sala el barco', 'el equipo para', 'lone star',
  'cafe 7', 'barco', 'plaza del cristo', 'plaza de la concepcion', 'el sauzal',
];

const NORTE_KEYWORDS = [
  'puerto de la cruz', 'la orotava', 'los realejos', 'icod', 'icod de los vinos',
  'garachico', 'buenavista', 'los silos', 'el tanque', 'tacoronte', 'la matanza',
  'la victoria', 'santa ursula', 'san juan de la rambla', 'la guancha',
  'teatro el sauzal', 'auditorio teobaldo power', 'teobaldo power', 'castillo san felipe',
  'lago martianez', 'plaza de europa', 'marta', 'puerto cruz', 'valle de la orotava',
  'el sauzal', 'casa de los balcones', 'abaco', 'botanico', 'explanada del muelle',
];

const SUR_KEYWORDS = [
  'adeje', 'costa adeje', 'arona', 'los cristianos', 'playa de las americas', 'las americas',
  'guia de isora', 'santiago del teide', 'granadilla', 'el medano', 'san miguel de abona',
  'vilaflor', 'arico', 'fasnia', 'guimar', 'arafo', 'golf del sur', 'callao salvaje',
  'puerto de santiago', 'los gigantes', 'alcala', 'playa san juan', 'las galletas',
  'infanta leonor', 'auditorio infanta leonor', 'auditorio de adeje', 'piramide de arona',
  'magma arte', 'hard rock hotel tenerife', 'papagayo', 'siam park', 'aqualand tenerife',
  'monkey beach', 'golf costa adeje', 'abades', 'poris', 'caleta de adeje', 'fañabe', 'fanabe',
  'san isidro', 'cabo blanco', 'el fraile', 'chayofa',
];

const TENERIFE_EXTRA_KEYWORDS = [
  'tenerife', 'teide', 'anaga', 'masca', 'teno', 'peñon fest', 'penon fest', 'cook music fest', 'phe festival', 'sunblast', 'lala music',
];

export function hasExplicitOutsideTenerife(locationText) {
  const norm = normalizeForCompare(locationText);
  if (!norm) return false;
  // Si el propio lugar confirma un recinto/ciudad inequívoca de Tenerife (p.ej. Auditorio de Tenerife), no es externo
  if (
    /\b(tenerife|san cristobal de la laguna|la laguna|puerto de la cruz|costa adeje|los cristianos|auditorio de tenerife|teatro leal|paraninfo ull|tea tenerife|teatro el sauzal|infanta leonor)\b/.test(
      norm
    )
  ) {
    // Aun así, si el slug de URL dice explícitamente otra isla/provincia (ej. "-en-balears-illes-", "-las-palmas-", "-la-palma-"), rechazar
    if (/\b(en balears|illes balears|en gran canaria|en las palmas|en la palma|en lanzarote|en fuerteventura|en mallorca)\b/.test(norm)) {
      return true;
    }
    return false;
  }

  return OTHER_ISLANDS_OR_PENINSULA.some((k) => {
    const nk = normalizeForCompare(k);
    const re = new RegExp(`\\b${nk.replace(/\s+/g, '\\s+')}\\b`);
    return re.test(norm);
  });
}

export function isTenerifeLocation(text) {
  const norm = normalizeForCompare(text);
  if (!norm) return false;

  if (hasExplicitOutsideTenerife(text)) return false;

  return (
    TENERIFE_EXTRA_KEYWORDS.some((k) => norm.includes(normalizeForCompare(k))) ||
    AREA_METRO_KEYWORDS.some((k) => norm.includes(normalizeForCompare(k))) ||
    NORTE_KEYWORDS.some((k) => norm.includes(normalizeForCompare(k))) ||
    SUR_KEYWORDS.some((k) => norm.includes(normalizeForCompare(k)))
  );
}

export function detectTenerifeZone(text) {
  const norm = normalizeForCompare(text);
  if (SUR_KEYWORDS.some((k) => norm.includes(normalizeForCompare(k)))) return 'sur';
  if (NORTE_KEYWORDS.some((k) => norm.includes(normalizeForCompare(k)))) return 'norte';
  if (AREA_METRO_KEYWORDS.some((k) => norm.includes(normalizeForCompare(k)))) return 'area-metro';
  return 'isla';
}

// =========================================================================
// Categorización inteligente (sin API)
// =========================================================================

export function detectCategory(title, description = '', rawCategory = '', venue = '') {
  const hay = normalizeForCompare(`${title} ${rawCategory} ${description} ${venue}`);

  // 1. Festivales
  if (
    /\b(festival|fest|sunblast|phe festival|cook music|penon fest|lala music|ritmos del mundo|boreal|mueca|keroxen|fimucite|docurock|tenerife music|sonidos liquidos|faro festival)\b/.test(
      hay
    )
  ) {
    return 'festivales';
  }

  // 2. Comedia / Monólogos / Humor
  if (
    /\b(comedia|monologo|monologos|humor|stand up|standup|risas|improv|improvisacion|chistes|show de humor|comico|comica|grison|piedrahita|berti|martita|galder|david cepo|alex clavero|jj vaquero|goyo jimenez|juan davila|kike perez|aaron gomez|abubukaka|omayra cazorla|petite lorena|darío lopez|dario lopez|palante|el supersonico|supersonico|jorge bolaños|jorge bolanos|comandante lara|pantomima|la ruina|estirando el chicle|nadie sabe nada|ignatius|bernat|daniel fezt|miguel lago|santi millan|carlos latre|leo harlem|dani rovira|eva soriano|valeria ros)\b/.test(
      hay
    )
  ) {
    return 'comedia';
  }

  // 3. Teatro, Danza, Ópera y Artes Escénicas
  if (
    /\b(teatro|obra|artes escenicas|danza|ballet|opera|zarzuela|musical|escenica|dramaturgia|circo|magia|ilusionismo|cabaret|burlesque|espectaculo teatral|compania teatral|recital poetico|clown|titeres|marionetas|flamenco|jury experience)\b/.test(
      hay
    )
  ) {
    return 'teatro';
  }

  // 4. Música y Conciertos
  if (
    /\b(concierto|musica|music|sinfonica|orquesta|filarmonica|jazz|rock|pop|indie|rap|hip hop|reggaeton|electronica|dj|techno|house|tributo|candlelight|banda|coro|cantautor|acustico|recital|gira|tour|live|directo|trio|cuarteto|piano|guitarra|salsa|bachata|bresh|fiesta|sesiones|session|club|metal|punk|folk|timple|parranda)\b/.test(
      hay
    )
  ) {
    return 'musica';
  }

  // 5. Familia / Infantil
  if (
    /\b(infantil|familia|familiar|ninos|peques|cuentacuentos|navidad|reyes magos|papa noel|belen|taller infantil|parque infantil|pit tenerife|magia familiar)\b/.test(
      hay
    )
  ) {
    return 'familia';
  }

  // 6. Cine, Exposiciones y Cultura
  if (
    /\b(cine|pelicula|proyeccion|film|documental|exposicion|museo|arte|galeria|charla|conferencia|literatura|libro|poesia|fotografia|arquitectura|patrimonio|visita guiada|seminario|jornada|tea tenerife|muna)\b/.test(
      hay
    )
  ) {
    return 'cine-cultura';
  }

  // 7. Gastronomía y Experiencias
  if (
    /\b(gastronomia|cata|vino|wine|speakeasy|brunch|cena|tapas|mercado|mercadillo|senderismo|ruta|estrella|teide|kayak|yoga|bienestar|taller|workshop|escape|scavenger|experiencia|degustacion)\b/.test(
      hay
    )
  ) {
    return 'experiencias';
  }

  // Fallback por recinto emblemático
  if (/auditorio de tenerife/.test(hay)) return 'musica';
  if (/teatro leal|teatro guimera|teatro el sauzal|espacio la granja/.test(hay)) return 'teatro';

  return 'cine-cultura';
}

export function extractTimeFromText(text) {
  if (!text) return undefined;
  const m = String(text).match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m) return `${pad2(parseInt(m[1], 10))}:${m[2]}`;
  return undefined;
}
