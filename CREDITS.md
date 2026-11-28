# Credits en bronnen

## Liedjes

### Amazing Grace
- **Melodie:** "New Britain", Amerikaans, eerste druk 1829; met Newtons tekst sinds 1835 (William Walker, *Southern Harmony*). Publiek domein.
- **Tekst:** John Newton, *Olney Hymns* (1779). Publiek domein. Meegeleverd: coupletten 1 en 2.
- **Controle van de melodie:** noot voor noot vergeleken met een MIT-gelicenseerde transcriptie (`@mcptoolshop/ai-jam-sessions` 2.10.0, `dist/vocal/hymns.js`) die op haar beurt is gecontroleerd tegen de gegraveerde partituur in het Engelstalige Wikipedia-artikel "Amazing Grace" en het incipit op Hymnary.org (tune "New Britain": 51313 21655 13132). Ritme, melismen ("zing", "a", "once", "was", "now", "am", "but") en de 3/4-maatindeling met opmaat stemmen overeen. Toonsoort G groot zoals in die bron.
- **Akkoorden en beide tweede stemmen:** geschreven voor De Munnik.
- **Status NL/EU:** componist en tekstdichter zijn ruim meer dan 70 jaar overleden; publiek domein.

### Auld Lang Syne
- **Melodie:** traditioneel Schots en eeuwenoud. George Thomson gaf hem met Burns' tekst uit in *Select Scottish Airs* (1799). Publiek domein. Toonsoort F groot, 4/4, met een opmaat op C4.
- **Tekst:** Robert Burns (1788), publiek domein. In de app staan couplet 1 en het slotcouplet ("And there's a hand, my trusty fiere"), elk met het refrein. De tekst is gecontroleerd tegen Project Gutenberg eBook #1279, *Poems and Songs of Robert Burns* (GITenberg-spiegel). Twee afwijkingen van die uitgave:
  - "fiere" in plaats van "fere": de spelling van Burns, die ook in de woordenlijst van die editie staat.
  - Bij "And we'll tak a right gude-willie waught" zingt "And we'll" op twee achtsten.
- **Refrein:** "my dear", de gezongen vorm; ook de Gutenberg-editie drukt dat. In de *Scots Musical Museum* staat volgens de overlevering "my jo"; die uitgave heb ik niet ingezien.
- **Controle van de melodie:** noot voor noot vergeleken met twee publiek-domeinbronnen:
  - OpenEWLD, leadsheet "Auld Lang Syne" (MIT; een dataset met alleen publiek-domeinpartituren). Dit is de enige bron met tekst onder de noten, en daarom de basis voor ritme en tekstverdeling.
  - Felix Horetzky (1796–1870), "No. 31. Auld Lang Syne" uit *60 National Airs*, een gitaarzetting die het Mutopia Project als publiek domein uitgeeft.
  - Ter vergelijking, zonder iets over te nemen: James Aird, *Selection of Scotch, English, Irish and Foreign Airs*, deel 3, "Roger's Farewell", een oudere instrumentale vorm, via het music21-corpus.
- **Waar de bronnen verschillen:**
  - **Opmaten:** D5 bij "Should" en bij "We'll", zoals in de gezongen bron. Horetzky heeft daar F5.
  - **"ac-":** F4, zoals bij Horetzky en Aird. OpenEWLD heeft daar E4.
  - **Ritme:** punt-kwart met achtste, zoals in de gezongen bron, in plaats van de Scotch snaps van de instrumentale bronnen.
  - **Niet ingezien:** Thomson 1799, de Wikipedia-partituur, IMSLP en CPDL waren hier niet bereikbaar. TheSession-data is niet gebruikt, vanwege de licentie.
- **Akkoorden:** een eenvoudig I–IV–V7-schema met vi, naar beide bronnen. De slotwendingen zijn plagaal (Dm–B♭–F), zoals bij Horetzky. Een dominant op de laatste tel laat de controle hier falen. A7 en C♯dim7 (OpenEWLD en Horetzky) zijn weggelaten, zodat de tweede stemmen diatonisch blijven.
- **Tweede stemmen:** "Warme stem" (onder) en "Stralende stem" (boven), geschreven voor De Munnik.
- **Status NL/EU:** dichter, uitgever en de makers van de vergelijkingsbronnen zijn ruim meer dan 70 jaar overleden; publiek domein.

### Guantanamera
- Alleen een akkoordenschema (I–IV–V, refrein F F G7 | C F G7 op aanwijzing van de PO). **Melodie en refreintekst niet meegeleverd:** Joseíto Fernández († 1979), beschermd. De coupletteksten van José Martí (*Versos sencillos*, 1891) zijn publiek domein maar staan niet in de app.

### Opwarmers
- Toonladders en intervallen, gegenereerd door de app.

### Niet opgenomen
- Swing Low Sweet Chariot: niet tegen een publiek-domeinbron gecontroleerd; weggelaten (§10.1). Auld Lang Syne is op verzoek van de PO alsnog opgenomen (zie hierboven).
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
