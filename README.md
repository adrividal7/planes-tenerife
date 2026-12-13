# 🌋 Planes Tenerife

Agregador automático de planes, cultura, comedia, conciertos, teatro y festivales en **Tenerife**. Recoge eventos de múltiples fuentes reales de la isla, elimina duplicados, puntúa los planes más buscados y destaca los eventos a futuro en la sección **"Antes de que se agoten"**.

## Fuentes integradas actualmente

- **Auditorio de Tenerife Adán Martín** (programación general, música, artes escénicas y ópera)
- **Tickety Canarias** (filtrado estricto a Tenerife: Teatro Leal, Aguere Cultural, Teatro El Sauzal, etc.)
- **Entrees.es** (Paraninfo ULL, recintos de Tenerife, comedia, conciertos y festivales)
- **Lagenda Tenerife** (Santa Cruz, La Laguna, Norte y Sur)
- **Paraninfo y Agenda ULL** (API oficial de The Events Calendar)
- **Eventbrite Tenerife**
- **Fever Tenerife** (experiencias, Candlelight, comedia y shows)
- **Grandes Festivales de Tenerife** (Cook Music Fest, PHE Festival, etc.)

## Uso en local

```bash
# 1. Instalar dependencias
npm install

# 2. Actualizar los eventos reales de Tenerife
npm run scrape

# 3. Arrancar la web en local
npm run dev
```

## Publicación gratuita y actualización automática diaria (GitHub + Vercel)

1. Sube esta carpeta a un repositorio en GitHub.
2. Importa el repositorio en [Vercel](https://vercel.com) (detecta Vite y `vercel.json` automáticamente).
3. El workflow `.github/workflows/update-events.yml` ejecutará `npm run scrape` cada mañana a las 07:00 UTC y actualizará `public/data/events.json`, desplegando los nuevos planes en Vercel de forma automática y gratuita.

## Curación con IA (Gemini API con caché incremental)

1. Crea una clave gratuita o de pago en [Google AI Studio](https://aistudio.google.com/apikey).
2. Copia `.env.example` a `.env` y pega tu clave:
   ```env
   GEMINI_API_KEY=tu_clave_aqui
   GEMINI_MODEL=gemini-4-hydrogen
   ```
3. Ejecuta `npm run scrape`:
   - Usa **`gemini-4-hydrogen`** (configurable a `gemini-3.5-flash-lite` o `gemini-3.1-flash-lite`) mediante `@google/genai` (Interactions API).
   - Guarda los resultados en `scraper/ai-cache.json` para que en futuras ejecuciones solo procese las novedades.
   - Genera resúmenes editoriales, títulos limpios, categorías afinadas, puntuación de tirón real, filtrado de ruido y el bloque diario **«Selección editorial»** en portada.
4. En GitHub Actions, añade `GEMINI_API_KEY` en **Settings → Secrets and variables → Actions → New repository secret**. Si no está definida, el scraper funciona automáticamente con las reglas locales sin error.
