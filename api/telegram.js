import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';

const REPO_OWNER = process.env.GITHUB_REPO_OWNER || 'adrividal7';
const REPO_NAME = process.env.GITHUB_REPO_NAME || 'planes-tenerife';
const REPO_BRANCH = process.env.GITHUB_REPO_BRANCH || 'main';
const SITE_URL = process.env.SITE_URL || 'https://planes-tenerife.vercel.app';
const MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';

const EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    category: {
      type: 'string',
      enum: ['comedia', 'musica', 'teatro', 'festivales', 'cine-cultura', 'experiencias', 'familia'],
    },
    startDate: { type: 'string' },
    endDate: { type: 'string' },
    timeText: { type: 'string' },
    venue: { type: 'string' },
    city: { type: 'string' },
    zone: {
      type: 'string',
      enum: ['area-metro', 'norte', 'sur', 'isla'],
    },
    priceMin: { type: 'number' },
    priceText: { type: 'string' },
    isFree: { type: 'boolean' },
    ticketUrl: { type: 'string' },
    instagramHandle: { type: 'string' },
  },
  required: [
    'title',
    'summary',
    'category',
    'startDate',
    'venue',
    'city',
    'zone',
    'priceText',
    'isFree',
    'instagramHandle',
  ],
};

function todayCanaryIso() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Atlantic/Canary',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

function normalizeHandle(raw) {
  if (!raw) return '';
  let h = String(raw).trim();
  // Si pasaron una URL de instagram, extraer el usuario
  const urlMatch = h.match(/instagram\.com\/([A-Za-z0-9._]+)/i);
  if (urlMatch) h = urlMatch[1];
  h = h.replace(/^@+/, '').replace(/[^A-Za-z0-9._]/g, '');
  if (!h || ['p', 'reel', 'stories', 'explore'].includes(h.toLowerCase())) return '';
  return `@${h}`;
}

function extractHandleFromText(text) {
  if (!text) return '';
  const urlMatch = text.match(/instagram\.com\/([A-Za-z0-9._]+)/i);
  if (urlMatch) {
    const norm = normalizeHandle(urlMatch[1]);
    if (norm) return norm;
  }
  const atMatch = text.match(/@([A-Za-z0-9._]{3,30})/);
  if (atMatch) return normalizeHandle(atMatch[1]);
  return '';
}

async function tgSendMessage(token, chatId, text) {
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: false,
    }),
  });
}

async function tgDownloadPhotoBase64(token, fileId) {
  const fileRes = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`);
  const fileJson = await fileRes.json();
  const filePath = fileJson?.result?.file_path;
  if (!filePath) throw new Error('No se pudo obtener la ruta de la imagen de Telegram');

  const imgRes = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`);
  if (!imgRes.ok) throw new Error(`Error descargando imagen de Telegram (${imgRes.status})`);
  const buf = Buffer.from(await imgRes.arrayBuffer());
  const ext = filePath.toLowerCase().endsWith('.png') ? 'png' : 'jpg';
  const mimeType = ext === 'png' ? 'image/png' : 'image/jpeg';
  return { base64: buf.toString('base64'), mimeType, ext };
}

async function githubGetFile(ghToken, filePath) {
  const res = await fetch(
    `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/${filePath}?ref=${REPO_BRANCH}`,
    {
      headers: {
        Authorization: `Bearer ${ghToken}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    }
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub GET ${filePath} falló (${res.status})`);
  const json = await res.json();
  const content = Buffer.from(json.content, 'base64').toString('utf-8');
  return { sha: json.sha, content };
}

async function githubPutFile(ghToken, filePath, base64Content, message, sha = undefined) {
  const body = {
    message,
    content: base64Content,
    branch: REPO_BRANCH,
    ...(sha ? { sha } : {}),
  };
  const res = await fetch(
    `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/${filePath}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${ghToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub PUT ${filePath} falló (${res.status}): ${errText.slice(0, 180)}`);
  }
  return await res.json();
}

async function extractEventWithGemini(apiKey, text, photoData, today) {
  const ai = new GoogleGenAI({ apiKey });
  const systemInstruction =
    `Eres el editor de Planes Tenerife. Hoy es ${today} (hora de Canarias). ` +
    'Extrae un evento real en Tenerife a partir del texto y/o cartel de Instagram recibido. ' +
    'Reglas estrictas:\n' +
    '- title: nombre limpio y directo del evento (sin emojis innecesarios).\n' +
    '- summary: 1-2 frases naturales en español describiendo el plan (máx 170 caracteres).\n' +
    '- startDate: formato estricto YYYY-MM-DD (infiere el año correcto respecto a hoy ' + today + ').\n' +
    '- endDate: YYYY-MM-DD solo si dura varios días; si es un solo día, cadena vacía "".\n' +
    '- timeText: hora en formato HH:MM (24h) si aparece; si no, "".\n' +
    '- venue y city: recinto/lugar concreto y municipio en Tenerife.\n' +
    '- zone: "area-metro" (Santa Cruz/La Laguna/Candelaria/Tegueste/El Rosario), "norte" (Puerto de la Cruz/La Orotava/Tacoronte/El Sauzal/Los Realejos/Icod/Garachico...), "sur" (Adeje/Arona/Los Cristianos/Granadilla/El Médano/Guía de Isora/Güímar...), o "isla".\n' +
    '- isFree: true SOLO si indica explícitamente gratis / entrada libre; si no menciona precio pon isFree=false, priceMin=-1, priceText="Consultar".\n' +
    '- priceMin: número mínimo en euros si aparece (0 si isFree=true, -1 si no hay precio).\n' +
    '- ticketUrl: URL oficial de entradas/info si aparece en el texto o cartel; si no, "".\n' +
    '- instagramHandle: cuenta de Instagram de origen (ej. "@quehacemoshoytenerife") si aparece en el texto o en la captura; si no aparece, "".';

  const inputBlocks = [];
  if (text) {
    inputBlocks.push({ type: 'text', text: `Texto / pie de foto enviado:\n${text}` });
  } else {
    inputBlocks.push({ type: 'text', text: 'Extrae todos los datos del evento mostrados en este cartel/captura de Instagram.' });
  }
  if (photoData) {
    inputBlocks.push({
      type: 'image',
      data: photoData.base64,
      mime_type: photoData.mimeType,
    });
  }

  const interaction = await ai.interactions.create({
    model: MODEL,
    store: false,
    system_instruction: systemInstruction,
    input: inputBlocks,
    generation_config: {
      thinking_level: 'low',
      temperature: 0.15,
    },
    response_format: EXTRACTION_SCHEMA,
  });

  const raw = (interaction.output_text || '').trim();
  return JSON.parse(raw);
}

export async function GET() {
  return Response.json({
    ok: true,
    service: 'Planes Tenerife · Importador Telegram + Gemini',
    configured: {
      telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      gemini: Boolean(process.env.GEMINI_API_KEY),
      github: Boolean(process.env.GITHUB_TOKEN),
      chatGuard: Boolean(process.env.TELEGRAM_ALLOWED_CHAT_ID),
    },
  });
}

export async function POST(request) {
  const tgToken = process.env.TELEGRAM_BOT_TOKEN;
  const geminiKey = process.env.GEMINI_API_KEY;
  const ghToken = process.env.GITHUB_TOKEN;
  const allowedChatId = process.env.TELEGRAM_ALLOWED_CHAT_ID;
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;

  // Verificar secreto de webhook de Telegram si está configurado
  if (webhookSecret) {
    const incomingSecret = request.headers.get('x-telegram-bot-api-secret-token');
    if (incomingSecret !== webhookSecret) {
      return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }
  }

  let update;
  try {
    update = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON' }, { status: 400 });
  }

  const msg = update?.message || update?.channel_post;
  if (!msg) return Response.json({ ok: true });

  const chatId = msg.chat?.id;
  if (!chatId || !tgToken) return Response.json({ ok: true });

  // Solo permitir tu chat autorizado
  if (allowedChatId && String(chatId) !== String(allowedChatId)) {
    return Response.json({ ok: true });
  }

  const text = (msg.text || msg.caption || '').trim();
  const photos = Array.isArray(msg.photo) ? msg.photo : [];

  try {
    // Comando /start o /ayuda
    if (/^\/(start|help|ayuda)\b/i.test(text)) {
      await tgSendMessage(
        tgToken,
        chatId,
        '🌋 Planes Tenerife — Importador de Instagram\n\n' +
          'Envíame una captura/foto de un cartel o el texto de un post (incluyendo la cuenta, ej. @quehacemoshoytenerife) y lo publicaré automáticamente en la web con créditos a la cuenta.\n\n' +
          'Comandos:\n' +
          '• /lista — Ver planes importados manualmente\n' +
          '• /borrar <id> — Quitar un plan importado'
      );
      return Response.json({ ok: true });
    }

    if (!ghToken || !geminiKey) {
      await tgSendMessage(
        tgToken,
        chatId,
        '⚠️ Faltan variables de entorno en Vercel (GEMINI_API_KEY o GITHUB_TOKEN).'
      );
      return Response.json({ ok: true });
    }

    // Comando /lista
    if (/^\/lista\b/i.test(text)) {
      const manualFile = await githubGetFile(ghToken, 'scraper/manual-events.json');
      const list = manualFile ? JSON.parse(manualFile.content) : [];
      if (!list.length) {
        await tgSendMessage(tgToken, chatId, 'No hay planes importados manualmente todavía.');
      } else {
        const lines = list.map(
          (e) => `• ${e.id} | ${e.startDate} | ${e.title}${e.creditHandle ? ` (${e.creditHandle})` : ''}`
        );
        await tgSendMessage(tgToken, chatId, `📋 Planes importados (${list.length}):\n\n${lines.join('\n')}`);
      }
      return Response.json({ ok: true });
    }

    // Comando /borrar <id>
    const delMatch = text.match(/^\/borrar\s+(tf-[a-z0-9]+)/i);
    if (delMatch) {
      const targetId = delMatch[1];
      const manualFile = await githubGetFile(ghToken, 'scraper/manual-events.json');
      const list = manualFile ? JSON.parse(manualFile.content) : [];
      const filtered = list.filter((e) => e.id !== targetId);
      if (filtered.length === list.length) {
        await tgSendMessage(tgToken, chatId, `No encontré ningún plan manual con ID ${targetId}.`);
        return Response.json({ ok: true });
      }
      await githubPutFile(
        ghToken,
        'scraper/manual-events.json',
        Buffer.from(JSON.stringify(filtered, null, 2), 'utf-8').toString('base64'),
        `chore: borrar plan manual ${targetId} vía Telegram`,
        manualFile?.sha
      );
      // También eliminarlo de public/data/events.json para efecto inmediato
      const eventsFile = await githubGetFile(ghToken, 'public/data/events.json');
      if (eventsFile) {
        const payload = JSON.parse(eventsFile.content);
        payload.events = (payload.events || []).filter((e) => e.id !== targetId);
        payload.totalEvents = payload.events.length;
        await githubPutFile(
          ghToken,
          'public/data/events.json',
          Buffer.from(JSON.stringify(payload, null, 2), 'utf-8').toString('base64'),
          `chore: retirar plan ${targetId} de events.json vía Telegram`,
          eventsFile.sha
        );
      }
      await tgSendMessage(tgToken, chatId, `🗑️ Plan ${targetId} eliminado. En ~20 s desaparecerá de la web.`);
      return Response.json({ ok: true });
    }

    // Si no hay foto ni texto suficiente, avisar
    if (photos.length === 0 && text.length < 10) {
      await tgSendMessage(
        tgToken,
        chatId,
        'Envíame una captura del cartel o el texto del plan (con el @cuenta de Instagram para darle créditos).'
      );
      return Response.json({ ok: true });
    }

    // 1. Descargar foto si existe (la de mayor resolución es la última del array)
    let photoData = null;
    if (photos.length > 0) {
      const bestPhoto = photos[photos.length - 1];
      photoData = await tgDownloadPhotoBase64(tgToken, bestPhoto.file_id);
    }

    // 2. Extraer datos del evento con Gemini 4 Hydrogen
    const today = todayCanaryIso();
    const extracted = await extractEventWithGemini(geminiKey, text, photoData, today);

    if (!extracted?.title || !/^\d{4}-\d{2}-\d{2}$/.test(extracted?.startDate || '')) {
      await tgSendMessage(
        tgToken,
        chatId,
        '⚠️ No pude identificar bien el título o la fecha del evento. Prueba a añadir en el pie de foto el día y el lugar (ej: "19 dic 20:00 en La Laguna · @quehacemoshoytenerife").'
      );
      return Response.json({ ok: true });
    }

    // 3. Resolver crédito de Instagram (priorizando @usuario escrito por ti en el mensaje/pie de foto)
    const explicitHandle = extractHandleFromText(text);
    const creditHandle = explicitHandle || normalizeHandle(extracted.instagramHandle) || '';
    const creditUrl = creditHandle ? `https://www.instagram.com/${creditHandle.slice(1)}/` : undefined;

    const idHash = crypto
      .createHash('sha1')
      .update(`${extracted.title.toLowerCase()}|${extracted.startDate}`)
      .digest('hex')
      .slice(0, 12);
    const eventId = `tf-${idHash}`;

    // 4. Subir imagen del cartel al repo si venía foto (así la web muestra el cartel sin URLs caducadas)
    let publicImagePath = null;
    if (photoData) {
      const imgRepoPath = `public/uploads/${eventId}.${photoData.ext}`;
      const existingImg = await githubGetFile(ghToken, imgRepoPath);
      await githubPutFile(
        ghToken,
        imgRepoPath,
        photoData.base64,
        `feat: subir cartel ${eventId} vía Telegram`,
        existingImg?.sha
      );
      publicImagePath = `/uploads/${eventId}.${photoData.ext}`;
    }

    const priceMin =
      extracted.isFree ? 0 : typeof extracted.priceMin === 'number' && extracted.priceMin > 0 ? extracted.priceMin : null;
    const priceText = extracted.isFree ? 'Gratis' : extracted.priceText || 'Consultar';
    const ticketUrl =
      extracted.ticketUrl && /^https?:\/\//i.test(extracted.ticketUrl)
        ? extracted.ticketUrl
        : creditUrl || SITE_URL;

    const newEvent = {
      id: eventId,
      title: extracted.title.trim(),
      summary: extracted.summary.trim(),
      category: extracted.category || 'experiencias',
      tags: [extracted.category === 'comedia' ? 'Comedia' : 'Plan local'],
      startDate: extracted.startDate,
      ...(extracted.endDate && /^\d{4}-\d{2}-\d{2}$/.test(extracted.endDate) && extracted.endDate !== extracted.startDate
        ? { endDate: extracted.endDate }
        : {}),
      ...(extracted.timeText && /^\d{2}:\d{2}$/.test(extracted.timeText) ? { timeText: extracted.timeText } : {}),
      venue: extracted.venue || 'Tenerife',
      city: extracted.city || 'Tenerife',
      zone: extracted.zone || 'isla',
      priceMin,
      priceText,
      isFree: Boolean(extracted.isFree),
      image: publicImagePath,
      ticketUrl,
      sources: [
        {
          id: 'instagram',
          name: creditHandle ? `Instagram ${creditHandle}` : 'Selección Instagram',
          url: creditUrl || ticketUrl,
        },
      ],
      ...(creditHandle ? { creditHandle, creditUrl } : {}),
      hypeScore: ['comedia', 'festivales', 'musica'].includes(extracted.category) ? 82 : 76,
      urgency: 'recommended',
      highlights: creditHandle ? [`Vía ${creditHandle}`] : ['Plan añadido desde Telegram'],
      isFutureRadar: extracted.startDate > today,
      isNew: true,
      firstSeenAt: today,
      alerts: ['Recién anunciado'],
      aiCurated: true,
    };

    // 5. Guardar en scraper/manual-events.json (para persistir en el cron diario)
    const manualFile = await githubGetFile(ghToken, 'scraper/manual-events.json');
    const manualList = manualFile ? JSON.parse(manualFile.content) : [];
    const nextManual = [newEvent, ...manualList.filter((e) => e.id !== eventId)];
    await githubPutFile(
      ghToken,
      'scraper/manual-events.json',
      Buffer.from(JSON.stringify(nextManual, null, 2), 'utf-8').toString('base64'),
      `feat: añadir plan "${newEvent.title}" vía Telegram${creditHandle ? ` (${creditHandle})` : ''}`,
      manualFile?.sha
    );

    // 6. Insertar directamente en public/data/events.json para publicación inmediata en Vercel (~20 s)
    const eventsFile = await githubGetFile(ghToken, 'public/data/events.json');
    if (eventsFile) {
      const payload = JSON.parse(eventsFile.content);
      const filtered = (payload.events || []).filter((e) => e.id !== eventId);
      payload.events = [newEvent, ...filtered];
      payload.totalEvents = payload.events.length;
      payload.generatedAt = new Date().toISOString();
      await githubPutFile(
        ghToken,
        'public/data/events.json',
        Buffer.from(JSON.stringify(payload, null, 2), 'utf-8').toString('base64'),
        `feat: publicar plan "${newEvent.title}" en cartelera`,
        eventsFile.sha
      );
    }

    const creditLine = creditHandle ? `\n📸 Crédito: Vía ${creditHandle} (${creditUrl})` : '\n📸 Crédito: sin cuenta @ detectada (puedes poner @cuenta en el pie de foto)';
    await tgSendMessage(
      tgToken,
      chatId,
      `✅ Plan publicado en Planes Tenerife\n\n` +
        `📌 ${newEvent.title}\n` +
        `📅 ${newEvent.startDate}${newEvent.endDate ? ` – ${newEvent.endDate}` : ''}${newEvent.timeText ? ` · ${newEvent.timeText} h` : ''}\n` +
        `📍 ${newEvent.venue} (${newEvent.zone})\n` +
        `💶 ${newEvent.priceText}` +
        creditLine +
        `\n\n🔗 ${SITE_URL}/?evento=${eventId}\n` +
        `ID: ${eventId} (usa /borrar ${eventId} si quieres quitarlo)\n` +
        `⏱ Visible en ~20–30 s tras el despliegue automático de Vercel.`
    );

    return Response.json({ ok: true, id: eventId });
  } catch (err) {
    console.error('Error en /api/telegram:', err);
    await tgSendMessage(tgToken, chatId, `❌ Error procesando el plan: ${err.message}`).catch(() => {});
    return Response.json({ ok: true });
  }
}
