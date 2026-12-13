import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { curateEvents } from './curate.mjs';

import { SOURCE as TICKETY_SRC, scrapeTickety } from './sources/tickety.mjs';
import { SOURCE as LAGENDA_SRC, scrapeLagenda } from './sources/lagenda.mjs';
import { SOURCE as AUDITORIO_SRC, scrapeAuditorio } from './sources/auditorio.mjs';
import { SOURCE as ENTREES_SRC, scrapeEntrees } from './sources/entrees.mjs';
import { SOURCE as ULL_SRC, scrapeUll } from './sources/ull.mjs';
import { SOURCE as EVENTBRITE_SRC, scrapeEventbrite } from './sources/eventbrite.mjs';
import { SOURCE as FEVER_SRC, scrapeFever } from './sources/fever.mjs';
import { SOURCE as FESTIVALS_SRC, scrapeFestivals } from './sources/festivals.mjs';
import { SOURCE as WEBTENERIFE_SRC, scrapeWebTenerife } from './sources/webtenerife.mjs';
import { SOURCE as ARONA_SRC, scrapeArona } from './sources/arona.mjs';
import { SOURCE as LAOROTAVA_SRC, scrapeLaOrotava } from './sources/laorotava.mjs';
import { SOURCE as TENERIFE_MUSIC_SRC, scrapeTenerifeMusic } from './sources/tenerifemusic.mjs';
import { SOURCE as TEA_SRC, scrapeTea } from './sources/tea.mjs';
import { SOURCE as IG_APIFY_SRC, scrapeInstagramApify } from './sources/instagram-apify.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.resolve(__dirname, '../public/data/events.json');
const MANUAL_FILE = path.resolve(__dirname, 'manual-events.json');

const RUNNERS = [
  { meta: AUDITORIO_SRC, fn: scrapeAuditorio },
  { meta: TICKETY_SRC, fn: scrapeTickety },
  { meta: ENTREES_SRC, fn: scrapeEntrees },
  { meta: FESTIVALS_SRC, fn: scrapeFestivals },
  { meta: WEBTENERIFE_SRC, fn: scrapeWebTenerife },
  { meta: TEA_SRC, fn: scrapeTea },
  { meta: ARONA_SRC, fn: scrapeArona },
  { meta: LAOROTAVA_SRC, fn: scrapeLaOrotava },
  { meta: TENERIFE_MUSIC_SRC, fn: scrapeTenerifeMusic },
  { meta: LAGENDA_SRC, fn: scrapeLagenda },
  { meta: ULL_SRC, fn: scrapeUll },
  { meta: EVENTBRITE_SRC, fn: scrapeEventbrite },
  { meta: FEVER_SRC, fn: scrapeFever },
  { meta: IG_APIFY_SRC, fn: scrapeInstagramApify },
];

async function run() {
  console.log('🌋 Planes Tenerife — Iniciando escaneo multi-fuente...\n');
  const startAll = Date.now();

  const sourceHealth = [];
  const rawEvents = [];

  await Promise.all(
    RUNNERS.map(async ({ meta, fn }) => {
      const t0 = Date.now();
      try {
        const list = await fn();
        const ms = Date.now() - t0;
        rawEvents.push(...list);
        sourceHealth.push({
          id: meta.id,
          name: meta.name,
          url: meta.url,
          ok: true,
          count: list.length,
          durationMs: ms,
        });
        console.log(`  ✓ ${meta.name.padEnd(24)} -> ${String(list.length).padStart(3)} eventos (${ms} ms)`);
      } catch (err) {
        const ms = Date.now() - t0;
        sourceHealth.push({
          id: meta.id,
          name: meta.name,
          url: meta.url,
          ok: false,
          count: 0,
          durationMs: ms,
          error: err.message,
        });
        console.log(`  ✗ ${meta.name.padEnd(24)} -> ERROR: ${err.message} (${ms} ms)`);
      }
    })
  );

  // Cargar eventos manuales opcionales (p. ej. planes puntuales vistos en Instagram)
  if (fs.existsSync(MANUAL_FILE)) {
    try {
      const manual = JSON.parse(fs.readFileSync(MANUAL_FILE, 'utf-8'));
      if (Array.isArray(manual) && manual.length > 0) {
        for (const m of manual) {
          if (m?.title && m?.startDate) {
            rawEvents.push({
              ...m,
              source: m.source || { id: 'manual', name: 'Selección local', url: m.ticketUrl || '' },
              priority: 12,
            });
          }
        }
        console.log(`  ✓ Selección manual         -> ${String(manual.length).padStart(3)} eventos`);
      }
    } catch {}
  }

  const { events, editorial, aiStats } = await curateEvents(rawEvents);
  const futureRadarCount = events.filter((e) => e.isFutureRadar).length;

  const payload = {
    generatedAt: new Date().toISOString(),
    totalEvents: events.length,
    futureRadarCount,
    ai: {
      enabled: aiStats.enabled,
      model: aiStats.model,
      curatedCount: events.filter((e) => e.aiCurated).length,
    },
    editorial: editorial || null,
    sources: sourceHealth,
    events,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(payload, null, 2), 'utf-8');

  const elapsed = ((Date.now() - startAll) / 1000).toFixed(1);
  console.log('\n-----------------------------------------------------');
  console.log(`✅ Scrapeado completado en ${elapsed}s`);
  console.log(`   Brutos: ${rawEvents.length} | Curados/deduplicados: ${events.length}`);
  console.log(`   Radar "Antes de que vuelen" (futuro): ${futureRadarCount}`);
  console.log(`   Guardado en: ${OUT_FILE}`);

  // Resumen por categoría
  const byCat = {};
  for (const ev of events) byCat[ev.category] = (byCat[ev.category] || 0) + 1;
  console.log('   Por categoría:', byCat);
}

run().catch((err) => {
  console.error('Error fatal en scraper:', err);
  process.exit(1);
});
