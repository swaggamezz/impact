# Impact Energy Intake Webapp - Volledige Gids

## 1. Doel van deze applicatie

Deze webapp is een intake-tool voor Impact Energy.
Impact Energy is **geen energieleverancier**. De app verzamelt aansluitdata zodat Impact Energy daarna energiebeheer kan doen (contracten, kosten, verbruik, optimalisatie).

Kernidee:
- klant uploadt documenten (foto, PDF, Excel) of vult handmatig in
- app probeert velden automatisch te herkennen
- klant controleert en corrigeert
- klant exporteert data naar Excel, CSV of PDF

Deze app is gemaakt voor niet-technische gebruikers:
- grote knoppen
- simpele stappen
- duidelijke foutmeldingen in gewone taal

---

## 2. Wat de app wel en niet doet

Wat de app wel doet:
- foto's, scans, PDF's en Word-documenten lezen met AI
- Excel/CSV-import met kolomherkenning (alle tabbladen)
- validatie van verplichte velden
- lokale opslag in browser (IndexedDB, met localStorage fallback)
- optioneel een versleutelde kopie online, zodat meerdere apparaten hetzelfde dossier zien
- export naar Excel, CSV en PDF

Wat de app niet doet:
- geen marktpartij-check of EAN echt bestaat
- geen automatische verificatie bij netbeheerder-portalen
- geen accounts per gebruiker of per klant

Belangrijk:
- veld `Leverancier` wordt **niet** automatisch gevuld met "Impact Energy"

---

## 3. Technische stack

Frontend:
- React 19
- Vite
- TypeScript
- Tailwind CSS
- React Router

Documentverwerking:
- Claude API via `api/extract.ts` (documenten lezen)
- `pdfjs-dist` en `pdf-lib` (PDF controleren en opknippen)
- `heic-to` (iPhone-foto's), `mammoth` (Word)
- `tesseract.js` (alleen in de modus `localOCR`)
- `xlsx` (Excel lezen/schrijven)
- `jspdf` (PDF export)

Testing:
- Vitest

---

## 4. Projectstructuur

Belangrijkste mappen:

- `src/pages`
- `src/components`
- `src/services`
- `src/models`
- `src/utils`
- `src/contexts`

Belangrijkste bestanden:

- `src/App.tsx`
- `src/pages/HomePage.tsx`
- `src/pages/UploadPage.tsx`
- `src/pages/EnergyPage.tsx`
- `src/pages/ReviewPage.tsx`
- `src/pages/OverviewPage.tsx`
- `src/pages/ConnectionDetailPage.tsx`
- `src/pages/ExportPage.tsx`
- `src/models/connection.ts`
- `src/services/ocrService.ts`
- `src/services/extractorService.ts`
- `src/services/documentProcessor.ts`
- `src/services/aiExtraction.ts`
- `src/services/pdfService.ts`
- `src/services/spreadsheetService.ts`
- `src/services/storageService.ts`
- `src/services/exportService.ts`
- `src/utils/validation.ts`

---

## 5. UX flow voor eindgebruikers

### 5.1 Home (`/`)
Home bevat alleen acties:
- Upload documenten
- Handmatig toevoegen
- Overzicht
- Export
- Reset (kleiner onderaan)

Er staan op Home geen uploadvelden.

### 5.2 Upload (`/upload`)
Uploadpagina bevat 1 grote knop:
- `Upload bestanden`

De gebruiker mag tegelijk kiezen:
- foto (`jpg`, `png`, `heic`)
- PDF
- Excel (`xlsx`, `xls`), CSV en Word (`docx`)

De app herkent het type automatisch.

Na selectie ziet gebruiker simpele telling:
- X foto's
- Y PDF's
- Z Excel-bestanden

Daarna:
- knop `Start verwerking`

### 5.3 Verwerken (ook op `/upload`)
Per bestand is de voortgang zichtbaar. Er lopen maximaal 3 bestanden tegelijk.
- gelukte bestanden verdwijnen uit de lijst, hun aansluitingen staan klaar bij Controle
- mislukte bestanden blijven staan met de reden en een knop `Opnieuw proberen`
- stoppen kan altijd; wat al klaar is blijft bewaard

### 5.4 Controle (`/controle`)
Gedetecteerde aansluitingen kunnen per stuk aangepast/verwijderd worden.
Validatiefouten worden rood getoond.

### 5.5 Overzicht (`/overzicht`)
Alle records samen.
Badges:
- `Compleet`
- `Incompleet (X)`

### 5.6 Detail (`/aansluiting/:id`)
Volledig formulier voor handmatige toevoeging of correctie.

### 5.7 Export (`/export`)
Export naar:
- Excel
- CSV
- PDF

Extra:
- duidelijke waarschuwing bij incomplete data
- `Deel laatste export` via Web Share als device/browser dat ondersteunt

---

## 6. Datamodel

Definitie staat in `src/models/connection.ts`.

Belangrijke velden:
- `eanCode`
- `product`
- `tenaamstelling`
- `kvkNumber`
- `iban`
- `authorizedSignatory`
- `legalForm` (rechtsvorm)
- `telemetryCode`
- `telemetryType` (optioneel)
- leveringsadres:
- `deliveryPostcode`
- `deliveryHouseNumber`
- `deliveryStreet`
- `deliveryCity`
- factuuradres:
- `invoiceSameAsDelivery`
- `invoicePostcode`
- `invoiceHouseNumber`
- `invoiceStreet`
- `invoiceCity`
- `marketSegment`
- `gridOperator`
- `supplier`
- `meterNumber`
- `addressWarning`
- `source`

Verplichte velden:
- EAN
- Product
- Tenaamstelling
- KvK
- IBAN
- Telemetriecode / Meetcode (ONBEKEND mag)
- Leveringsadres (postcode, huisnummer, straat, plaats)
- Marktsegment

Keuzelijsten:
- Product: `Elektra`, `Gas`, `Water`, `Warmte`, `Onbekend`
- Marktsegment: `KV`, `GV`, `Onbekend`
- Telemetrie type (optioneel): `Onbekend`, `Slimme meter`, `Maandbemeten`, `Jaarbemeten`, `Continu (kwartierwaarden)`

---

## 7. Validatie

Validatie staat in `src/utils/validation.ts`.

Regels:
- EAN moet exact 18 cijfers zijn; klopt het controlecijfer niet, dan volgt een waarschuwing
- Postcode NL/BE geldig:
- NL: `1234 AB` (met of zonder spatie)
- BE: `1234`
- KvK: 8 cijfers
- IBAN: modulo-97 validatie (NL/BE en andere standaard-IBANs)
- Factuuradres velden verplicht als `invoiceSameAsDelivery = false`

OCR-specifieke melding bij postcode-fout:
- "Postcode lijkt verkeerd herkend, controleer."

Waarschuwingen (niet blokkeren):
- product `Onbekend`
- marktsegment `Onbekend`
- tekenbevoegde ontbreekt
- adres twijfel (`addressWarning`)
- velden die de AI niet zeker wist of die niet in de tekst van de PDF staan (`uncertainFields`)

Confidence-indicator per veld:
- `laag`
- `midden`
- `hoog`

Deze wordt bepaald op basis van:
- bron (`MANUAL`/`EXCEL` hoger)
- bestaande fouten
- adreswaarschuwing

---

## 8. Documenten lezen

### 8.1 PDF, foto en scan
1. De app controleert het bestand. Een PDF met wachtwoord of een kapot bestand geeft een duidelijke melding.
2. PDF's groter dan 4 MB worden per pagina opgeknipt, omdat Vercel maximaal 4,5 MB per verzoek toelaat. De originele pagina's blijven intact. Alleen als dat niet kan, wordt een pagina een scherpe afbeelding.
3. De AI leest de originele PDF (tekst en beeld samen) en maakt eerst een lijst van alle aansluitingen.
4. De gegevens worden opgehaald in groepen van 8. Zo wordt een document met veel aansluitingen niet afgekapt.
5. PDF's langer dan 80 pagina's gaan in delen; dezelfde EAN's worden daarna samengevoegd.

### 8.2 Controle op leesfouten
- het controlecijfer van elke EAN
- EAN, KvK, IBAN, postcode en meternummer worden vergeleken met de tekst in de PDF (niet mogelijk bij scans en foto's)
- EAN's die in de tekst staan maar ontbreken, worden opnieuw opgevraagd
- een EAN die niet klopt, wordt opnieuw gelezen
- wat dan nog twijfelachtig is, wordt gemarkeerd als onzeker

De app maakt nooit zelf een aansluiting van een los nummer.

### 8.3 Excel en CSV
De rijen worden met gewone code overgenomen. De AI helpt alleen met het koppelen van onbekende kolomnamen en krijgt daarvoor de koppen en 5 voorbeeldrijen.
Let op: Excel bewaart maar 15 cijfers van een getal. Een EAN-kolom moet dus als tekst zijn opgemaakt. Anders zijn de laatste cijfers kwijt en geeft de app een waarschuwing.

### 8.4 Dubbele EAN's
Dezelfde EAN in meerdere bestanden wordt een aansluiting. Lege velden worden aangevuld; verschillen komen in de notities.

### 8.5 Endpoints
- `GET /api/session`: toegang en configuratie
- `POST /api/files`, `DELETE /api/files`: tijdelijk bestand bij de AI-dienst (wordt na afloop verwijderd, verloopt anders na 2 uur)
- `POST /api/extract`: leest een document; antwoordt met NDJSON
- `GET /api/dossier`, `PUT /api/dossier`: versleuteld online dossier
- `GET /api/kvk/search`, `GET /api/kvk/profile`

---

## 9. Serverinstellingen

| Variabele | Verplicht | Uitleg |
|---|---|---|
| `ANTHROPIC_API_KEY` | een van beide | sleutel van Claude; gaat voor als beide er staan |
| `GROQ_API_KEY` | een van beide | sleutel van Groq; leest per paar pagina's, trager en minder betrouwbaar |
| `APP_ACCESS_CODE` | ja | pincode van 4 cijfers die gebruikers invullen; zonder code weigert de API alles |
| `BLOB_READ_WRITE_TOKEN` | voor online opslag | wordt door Vercel gezet als er een private Blob-opslag aan het project hangt |
| `DOSSIER_KEY_HASH` | voor online opslag | controlegetal van het wachtwoord; maak het met `node scripts/dossier-wachtwoord.mjs` |
| `ANTHROPIC_MODEL` | nee | ander model |
| `KVK_ENV` | nee | `test` (standaard) of `prod` |
| `KVK_API_KEY` | bij `prod` | sleutel van developers.kvk.nl |

Zet deze nooit in een variabele die met `VITE_` begint: die is zichtbaar in de browser.

De KvK-gegevens vullen alleen lege velden aan. In testmodus kent de KvK alleen verzonnen bedrijven en wordt er niets automatisch aangevuld.

---

## 10. Opslag en multi-user gedrag

Opslag staat in:
- `src/services/storageService.ts`

Gedrag:
- primair `IndexedDB`
- fallback `localStorage`

Belangrijk voor business:
- zonder online opslag staat data lokaal in 1 browser op 1 apparaat
- meerdere gebruikers op exact hetzelfde device/browser-profiel delen dezelfde lokale opslag

### Online opslag
Code: `src/services/cloudSync.ts`, `src/utils/dossierCrypto.ts`, `src/utils/mergeDossier.ts`, `api/dossier.ts`.

- Aanzetten op Home met een apart wachtwoord. Dat wachtwoord verlaat de browser niet: er worden twee sleutels van gemaakt, een voor toegang en een om te versleutelen (PBKDF2 en AES-GCM). De server bewaart alleen onleesbare gegevens.
- Wijzigingen gaan na enkele seconden online. Andere apparaten halen ze op bij het openen en als de app weer in beeld komt.
- Per aansluiting wint de laatste wijziging. Wissen geldt voor alle gekoppelde apparaten.
- Per dag met wijzigingen blijft de stand van daarvoor 30 dagen bewaard; terugzetten kan op Home.
- Iedereen met het wachtwoord ziet hetzelfde dossier. Geef het dus niet aan klanten.
- Testversie en productie gebruiken een eigen map in dezelfde opslag.
- Is het wachtwoord kwijt, dan is de online kopie niet meer te openen. De gegevens op gekoppelde apparaten blijven staan.

Nieuw wachtwoord: exporteer eerst het dossier, voer `node scripts/dossier-wachtwoord.mjs` uit, zet de uitkomst in `DOSSIER_KEY_HASH`, verwijder `productie/dossier.bin` in Vercel (Storage) en deploy opnieuw. Koppel daarna elk apparaat los en opnieuw aan.

Het gratis pakket van Vercel heeft een maandlimiet (2.000 keer opslaan). Is die op, dan blijft lokaal werken gewoon mogelijk.

---

## 11. Export

Service:
- `src/services/exportService.ts`

Ondersteund:
- Excel (`.xlsx`)
- CSV (`.csv`)
- PDF (`.pdf`)

Gedrag:
- export mag doorgaan met incomplete records na confirm
- PDF bevat Impact Energy branding in de kop
- `Deel laatste export` gebruikt Web Share API als ondersteund

---

## 12. Routing overzicht

Routes in `src/App.tsx`:
- `/` -> Home
- `/upload` -> Upload
- `/connections` -> Overzicht
- `/beheer` -> Energiebeheer
- `/controle` -> Controle
- `/overzicht` -> Overzicht
- `/aansluiting/:id` -> Detail
- `/export` -> Export

---

## 13. Lokale development

Installatie:

```bash
npm install
```

Development:

```bash
npm run dev
```

Tests:

```bash
npm test -- --run
```

Build:

```bash
npm run build
```

Build output:
- `dist/`

---

## 14. Deploy (statisch, InfinityFree/Vercel/Netlify)

Voor statische hosting:
- upload de inhoud van `dist/`
- dit werkt met lokale OCR (`VITE_EXTRACT_PROVIDER=localOCR`)

Voor InfinityFree:
- plaats inhoud van `dist/` in `htdocs/`
- `.htaccess` in `public/.htaccess` zorgt voor SPA rewrites + juiste `.mjs` MIME type

Voor AI extractie:
- je hebt serverless functies nodig (bijv. Vercel/Netlify)
- zet de variabelen uit hoofdstuk 9 op de server

---

## 15. PWA status

Huidige status:
- `public/manifest.webmanifest` en `public/sw.js`: de app kan op het beginscherm en opent zonder internet
- documenten lezen, KvK en online opslag hebben wel internet nodig

---

## 16. Bekende beperkingen en verbeterpunten

Huidige beperkingen:
- slechte foto's blijven gevoelig; controleer altijd
- één pincode van 4 cijfers voor iedereen; na 5 fouten een kwartier dicht, maar dat telt per serverproces
- geen centrale gebruikersaccounts
- geen backend audittrail

Aanbevolen volgende stappen:
- accounts per gebruiker met een eigen dossier per klant
- een vaste testset met echte documenten om de kwaliteit te meten

---

## 17. Korte samenvatting voor opdrachtgever

De intake-app is nu bruikbaar als productiegerichte webapp voor eenvoudige, snelle data-aanlevering:
- simpele uploadflow
- automatische herkenning
- controle door gebruiker
- duidelijke validatie
- exportmogelijkheden

Documenten lezen loopt via een serverless AI-route. Opslag is lokaal in de browser, met een optionele versleutelde kopie online.
