# Credits en bronnen

## Liedjes

### Amazing Grace
- **Melodie:** "New Britain", Amerikaans, eerste druk 1829; met Newtons tekst sinds 1835 (William Walker, *Southern Harmony*). Publiek domein.
- **Tekst:** John Newton, *Olney Hymns* (1779). Publiek domein. Meegeleverd: coupletten 1 en 2.
- **Controle van de melodie:** noot voor noot vergeleken met een MIT-gelicenseerde transcriptie (`@mcptoolshop/ai-jam-sessions` 2.10.0, `dist/vocal/hymns.js`) die op haar beurt is gecontroleerd tegen de gegraveerde partituur in het Engelstalige Wikipedia-artikel "Amazing Grace" en het incipit op Hymnary.org (tune "New Britain": 51313 21655 13132). Ritme, melismen ("zing", "a", "once", "was", "now", "am", "but") en de 3/4-maatindeling met opmaat stemmen overeen. Toonsoort G groot zoals in die bron.
- **Akkoorden en beide tweede stemmen:** geschreven voor De Munnik.
- **Status NL/EU:** componist en tekstdichter zijn ruim meer dan 70 jaar overleden; publiek domein.

### Guantanamera
- Alleen een akkoordenschema (I–IV–V, refrein F F G7 | C F G7 op aanwijzing van de PO). **Melodie en refreintekst niet meegeleverd:** Joseíto Fernández († 1979), beschermd. De coupletteksten van José Martí (*Versos sencillos*, 1891) zijn publiek domein maar staan niet in de app.

### Opwarmers
- Toonladders en intervallen, gegenereerd door de app.

### Niet opgenomen
- Auld Lang Syne, Swing Low Sweet Chariot: niet tegen een publiek-domeinbron te controleren in deze bouwomgeving; weggelaten (§10.1).
- Stille Nacht (Böhme, *Volksthümliche Lieder*, 1895, via het music21-corpus) en Londonderry Air (O'Neill, *Music of Ireland*, 1903, nr. 316) waren gecontroleerd maar zijn op verzoek van de PO weggelaten.

## Software (allemaal lokaal in de bundel)

| Pakket | Licentie | Gebruik |
|---|---|---|
| React, React DOM | MIT | UI |
| React Router | MIT | HashRouter |
| Zustand | MIT | UI-staat |
| Dexie | Apache-2.0 | IndexedDB |
| Zod | MIT | validatie |
| Tonal | MIT | akkoordsymbolen |
| pitchy | MIT | MPM-toonhoogtedetectie |
| fft.js (via pitchy) | MIT | FFT |
| @tonejs/midi | MIT | MIDI-import |
| fflate | MIT | .mxl uitpakken |
| lucide-react | ISC | iconen |
| Atkinson Hyperlegible Next (@fontsource-variable) | SIL OFL 1.1 | lettertype |
| vite-plugin-pwa, Workbox | MIT | PWA |
| Vite, Vitest, TypeScript, Tailwind CSS, ESLint, Prettier, Playwright | MIT / Apache-2.0 | bouwen en testen |

Niet gebruikt: Essentia.js (AGPL), Basic Pitch (niet nodig voor de gekozen routes; zie DECISIONS.md).
