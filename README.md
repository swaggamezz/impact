# Impact Energy Intake Webapp

Mobile-first PWA intake-tool voor Impact Energy (consultant, geen leverancier).

## Stack
- React + Vite + TypeScript + Tailwind
- Documenten lezen: Claude API, `pdfjs-dist`, `pdf-lib`
- Import/export: `xlsx` + `jspdf`
- Opslag: IndexedDB (fallback localStorage), optioneel versleuteld online via Vercel Blob

## Belangrijkste routes
- `/` Home (alleen acties)
- `/upload` bestanden uploaden en verwerken
- `/controle` gevonden gegevens controleren
- `/connections` overzicht
- `/connections/:id` detail bewerken
- `/beheer` energiebeheer: panden, jaarverbruik en contractagenda
- `/export` export

## Starten
```bash
npm install
npm run dev
```

## Build/Test
```bash
npm test
npm run build
```

## Instellen
Zet op de server (bijv. Vercel, Settings > Environment Variables):

```env
ANTHROPIC_API_KEY=...   # of GROQ_API_KEY=... (gratis, trager en minder betrouwbaar)
APP_ACCESS_CODE=1234    # pincode van 4 cijfers
```

Zonder `APP_ACCESS_CODE` weigert de API alle verzoeken. Zie `.env.example` voor de overige variabelen. Lokaal zet je dezelfde variabelen in `.env.local`; de pincode is daar niet nodig.

## Deploy
Gebruik een platform met serverless functies (Vercel). Alleen statisch hosten kan met `VITE_EXTRACT_PROVIDER=localOCR`, maar dan leest de app documenten met Tesseract en dat is veel minder betrouwbaar.

## Uitgebreide documentatie
Zie:
- `docs/IMPACT_ENERGY_WEBAPP_GIDS.md`
