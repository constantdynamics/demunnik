# De Munnik

Leer een tweede stem zingen bij je eigen lievelingsliedjes: eerst een gegeven lijn, frase voor frase, en uiteindelijk vrij improviseren — zuiver en passend bij de melodie.

Een installeerbare webapp (PWA), Nederlandstalig, gratis, alles lokaal op je apparaat.

## Gebruiken
1. Open de app via HTTPS (zie Deploy) in Chrome (Android) of Safari (iOS).
2. Zet microfoon en geluid aan, kies je koptelefoon en stembereik.
3. Kies een liedje, koptelefoon op, en volg de leerlus: luisteren → zingen met steunstem → zonder steun → beheerst.
4. Installeren: in Chrome menu ⋮ → *App installeren* / *Toevoegen aan startscherm*; in Safari Deel → *Zet op beginscherm*.

## Ontwikkelen
```bash
npm ci
npm run dev        # http://localhost:5173 (microfoon werkt op localhost)
npm run check      # lint, typecheck, unit-tests, validate:content, build
npm run e2e        # Playwright met nep-microfoon
```
Dev-paneel: voeg `?dev=1` toe aan de URL (synthetische zanger, WAV als microfoon, klok verschuiven, testopnames).

## Deploy (GitHub Pages)
De workflow `.github/workflows/deploy.yml` bouwt en test elke push en deployt de standaardbranch naar GitHub Pages.

**Eenmalige handmatige stap:** *Settings → Pages → Build and deployment → Source: GitHub Actions*. Daarna staat de app op `https://<gebruiker>.github.io/<repo>/`.

Netlify of Vercel werkt ook zonder aanpassingen: build `npm run build`, map `dist` (relatieve paden en HashRouter).

## Documenten
- `BRIEFING.md` — de opdracht
- `CLAUDE.md` — projectregels
- `DECISIONS.md` — keuzes en afwijkingen
- `CREDITS.md` — bronnen en licenties
- `RAPPORT.md` — eindrapport en testprotocol
