# De Munnik — projectregels

Leer een tweede stem zingen (PWA, Nederlandstalig). Briefing: `BRIEFING.md`. Keuzes: `DECISIONS.md`.

## Stack
Vite 8 + React 19 + TypeScript (strict) · Tailwind 4 (tokens in `src/styles/tokens.css`) · React Router (HashRouter) · Zustand · Dexie (IndexedDB, schemaversies in `src/store/db.ts`) · Zod · vite-plugin-pwa · Tonal (akkoordsymbolen) · pitchy (MPM-toonhoogte) · @tonejs/midi · fflate · Vitest · Playwright.

## Commando's
- `npm run dev` · `npm run build` · `npm run preview`
- `npm run lint` (ESLint + Prettier) · `npm run typecheck` · `npm test` · `npm run validate:content`
- `npm run e2e` (Playwright, nep-microfoon; bouwt en start zelf een preview)
- `npm run check` = alles behalve e2e
- `.npmrc` zet `legacy-peer-deps` (npm-bug met optionele peers van vitest).

## Architectuur
- `src/domain/` puur en getest: theorie, harmonie-engine, frases, beoordeling, tips, voortgang, transcriptie. Gebruik `clock.now()` (src/lib/clock.ts), nooit `new Date()` in domeinlogica.
- `src/audio/`: één AudioContext (`engine.ts`), ontgrendelen in een tik, bussen + limiter. Microfoon → AudioWorklet (`capture.worklet.ts`) → Worker (`pitch.worker.ts`: MPM + opname als WAV). Alles op `AudioContext.currentTime`; latentie per uitvoertype in het stemprofiel.
- `src/features/practice/session.ts`: de leerlus (framework-los).
- Dev-paneel: `?dev=1` (synthetische zanger, WAV als microfoon, klok verschuiven). E2e gebruikt `window.__demunnik`.

## Niet onderhandelbaar (briefing §2)
Nederlands · gratis, geen API-keys · elk oordeel uit de echte toonhoogtelijn en reproduceerbaar (Take bewaart pitchTrack + scoring-input) · het oor eerst · mobiel eerst · alles lokaal, geen externe verzoeken (CSP `'self'`) · alleen publiek domein meeleveren (Guantanamera: alleen akkoorden) · HTTPS-hosting · stemzorg (nooit "harder") · WCAG 2.2 AA, nooit alleen kleur · geen taalmodel.

## Valkuilen (briefing §17)
Geen `Math.random()` in scores · geen nieuwe AudioContext per noot · geen toonhoogte op de hoofdthread · geen blob-URL's in localStorage (IndexedDB + echte MIME) · één handler per actie · geen emoji, verlopen of glaseffecten · woorden: Raak / Bijna / Nog eens, nooit "Fout".

## GitHub Actions-opslag (gratis plan: 0,5 GB)

De gratis opslag voor Actions is klein en liep eerder vol, waardoor elke bouwrun rood werd. Houd je daarom hieraan:

- Geef **elke** `actions/upload-artifact` een `retention-days` (standaard 1; hooguit 14 voor iets wat echt nodig is). Nooit de standaard van 90 dagen laten staan.
- Upload alleen wat nodig is (testrapporten, een APK), geen build-mappen, caches of logs.
- Als een run mislukt met "Artifact storage quota has been hit": ruim oude artifacts op (Actions, drie puntjes bij een run, "Delete all logs and artifacts") of laat dat de eigenaar doen; dit is geen codefout.
