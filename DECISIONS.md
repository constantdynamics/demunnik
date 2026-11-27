# Beslissingen

Per beslissing: **wat**, **waarom**, **alternatief**, **terugdraaien**. Verwijzingen naar de briefing tussen haakjes.

## Product

### D1. Webapp (PWA) als "Android-app"
- **Wat:** de app is een installeerbare PWA (manifest, service worker, offline), geen native APK.
- **Waarom:** de briefing vraagt bovenaan om een installeerbare Android-app, maar elders (§2.8, §4.1 Platform) om een webapp/PWA. Een PWA installeert op Android vanuit Chrome ("Toevoegen aan startscherm") en werkt ook op iOS en laptop. Microfoon en Web Audio werken in Chrome op Android goed.
- **Alternatief:** Capacitor-schil (Fase 3, §20) als de webaudio-latentie tekortschiet.
- **Terugdraaien:** n.v.t.; een Capacitor-schil kan om dezelfde build heen.

### D2. Naam: "De Munnik"
- **Wat:** de werktitel uit de kop van de briefing en de reponaam. §19.1 noemt "Tweede Stem"; naamvoorstellen staan in `RAPPORT.md`.
- **Terugdraaien:** `manifest` in `vite.config.ts`, `<title>` in `index.html`, teksten in `src/features`.

### D3. Ingebouwde liedjes: Amazing Grace volledig, Guantanamera als akkoordensjabloon
- **Wat:** Amazing Grace (New Britain, publiek domein) met melodie, tekst (2 coupletten), akkoorden en twee uitgeschreven tweede stemmen (gospel/close en pop-backing). Guantanamera alleen met akkoorden en opbouw: refrein F F G7 | C F G7 (2×) in C groot, zoals de PO vroeg; coupletten C F G7.
- **Waarom:** de PO vroeg tijdens het bouwen: "doe maar niet Stille Nacht en Londonderry Air, en doe maar wel Guantanamera". De melodie van Guantanamera (Joseíto Fernández, †1979) is in de EU beschermd tot ca. 2050; §2.7 staat meeleveren niet toe. Akkoordenschema's zijn niet beschermd. De PO zingt de melodie in (route Inzingen); daarna werkt alles. Auld Lang Syne en Swing Low konden niet tegen een publiek-domeinbron worden gecontroleerd (geen netwerktoegang tot bronnen in de bouwomgeving), dus weggelaten volgens §10.1.
- **Alternatief:** de melodie van Guantanamera toch meeleveren (keuze en risico van de PO).
- **Terugdraaien:** `src/content/songs/`.
- **Afwijking van §18:** "minstens 3 ingebouwde publiek-domeinliedjes" is door de PO teruggebracht.

### D4. Akkoorden van Amazing Grace: één Em
- **Wat:** I–IV–V zoals in gangbare hymnebundels, met Em onder "lost" (maat 9). Geeft de gospelstem een mooie E-onder-G en een dalende lijn.
- **Terugdraaien:** `CHORDS` in `amazing-grace.ts`.

## Audio en beoordeling

### D5. Toonhoogte: MPM (pitchy) in een Worker achter een AudioWorklet
- **Wat:** AudioWorklet kopieert ruwe samples (met contextframe) naar een Worker; die draait MPM (pitchy, MIT) elke 10 ms over 2048 samples (1024 bij < 32 kHz), met helderheidsdrempel 0,85, volumepoort, mediaanfilter (5) en octaafcorrectie.
- **Waarom (gemeten):** op 96 testsignalen (sinus/zaagtand/klinker, 65–1000 Hz, met en zonder vibrato en ruis) gaven MPM en een eigen YIN vrijwel dezelfde nauwkeurigheid (mediane fout 1,7 vs 1,9 cent; geen octaaffouten), maar MPM was ~3× sneller (6 s vs 17 s voor de hele set). Zie `tests/unit/pitch-accuracy.test.ts`. Geen ML-model: niet nodig.
- **Alternatief:** YIN staat in `src/pitch/detect.ts` en is via de worker (`type: 'detector'`) te kiezen.
- **Terugdraaien:** `createDetector('yin', …)` in `pitch.worker.ts`.

### D6. Opnames als WAV uit de worklet, niet via MediaRecorder
- **Wat:** de worker schrijft het opnamevenster sample-exact weg als 16-bit PCM WAV op 22 050 Hz, gelabeld `audio/wav`.
- **Waarom:** opname en toonhoogtelijn liggen exact gelijk (zelfde samples), het formaat werkt overal (ook Safari), en het label klopt (valkuil §17.6). ~44 kB/s.
- **Alternatief:** MediaRecorder (Opus/AAC) voor kleinere bestanden.

### D7. Eén klok, latentie als één getal per uitvoertype
- **Wat:** alles gepland op `AudioContext.currentTime`. Een gezongen frame met stempel F hoort bij planningstijd F − L, met L = gemeten rondgang (uitvoer + invoer + menselijke reactie) per koptelefoontype. Kalibratie: "ta" zingen op 8 tikken (meet precies wat nodig is) of automatische luidspreker-loopback.
- **Terugdraaien:** `latencyFor` in `src/store/app.ts`.

### D8. Beoordeling: weging en drempels
- **Wat:** toonhoogte 60 %, timing 20 %, vasthouden 20 %. Per frame volle credit binnen groen (±25 c), dalend naar 0,25 bij oranje (±50 c) en 0 bij 1,5× oranje. Raak ≥ 80 **én** elk onderdeel ≥ 50 (een hele frase te laat zingen is geen Raak), Bijna 60–80. Het meetvenster per noot schuift mee met een late inzet, zodat te laat zingen als timingfout wordt gezien en niet als valse noten. Vibrato wordt uitgemiddeld met een venster van 180 ms.
- **Waarom:** de eerste versie gaf bij 40 cent te laag nog *Raak*; de briefing verwacht *Bijna*. Gekalibreerd op de scenario's van §13.7, offline en in de browser.
- **Terugdraaien:** `WEIGHTS`, `VERDICT_THRESHOLDS`, `frameCredit` in `src/domain/scoring.ts`.

### D9. Fake-microfoon: synthetische zanger via de echte pijplijn
- **Wat:** e2e-scenario's die timing nodig hebben gebruiken een testbron die precies op de inzet start en door dezelfde worklet → worker → beoordeling gaat (dev-API `window.__demunnik.setScenario`). Eén e2e-test gebruikt daarnaast de echte Chromium-vlaggen `--use-fake-device-for-media-stream --use-file-for-fake-audio-capture` (aangehouden toon, timing-ongevoelig).
- **Waarom:** de Chromium-nepmicrofoon loopt vanaf het openen van het apparaat in een lus; de fase ten opzichte van een frase is willekeurig, dus "te laat" of "Raak" is daarmee niet reproduceerbaar te testen.

### D10. Speakermodus
- **Wat:** zonder koptelefoon klinken alleen aftellen en inzetnoot; tijdens het zingen zwijgt alles en staat "Zing nu · begeleiding zwijgt" in beeld. Terugluisteren mengt daarna je opname met de melodie.

### D11. Eigen synthese in plaats van Tone.js
- **Wat:** eigen kleine planner en instrumenten (stemachtige klank met formanten, piano, bas, klik, inzetnoot).
- **Waarom:** één context en volledige controle (iOS), kleinere bundel; Tone.js voegt weinig toe voor deze klanken.

## Harmonie-engine

### D12. Eén optimalisatie (Viterbi) voor alle lijnen
- **Wat:** per gebeurtenis (melodienoot of akkoordblok) kandidaattonen; regels uit §8 als kosten (diatonisch parallel, akkoordtonen op zware tellen, geen kruisen/parallelle octaven, sprongen ≤ sext, doorgangsnoten stapsgewijs, liggende noten, tegenbeweging, bereik). Daarna de hele lijn per octaaf verschuiven als dat beter in het bereik past, met melding; een lijn die daardoor onder de melodie komt, heet dan "onder".
- **Waarom:** deterministisch, uitlegbaar per noot (`why`), en uitbreidbaar naar meer stemmen (`otherVoices`).

### D13. Engine-lijnen worden niet opgeslagen
- **Wat:** engine-lijnen worden steeds opnieuw berekend uit melodie, akkoorden en stembereik; alleen uitgeschreven, geïmporteerde en ingezongen lijnen staan in het lied. Een Take bewaart wel het exacte doel (ms-noten), zodat elk oordeel reproduceerbaar blijft als de engine of het bereik verandert.

## Overig

### D14. Leerlus: koppelen als ladder
- Frase 1, frase 2, koppel 1–2, frase 3, koppel 2–3, …, hele sectie; daarna het hele lied in de doorloopmodus (`nextStep` in `src/domain/progress.ts`).

### D15. Solmisatie relatief (do = grondtoon)
- Instelbaar; voor tweede stemmen is relatieve do nuttiger dan vaste do.

### D16. Vite 8 / React 19 / Tailwind 4, `legacy-peer-deps`
- Actuele stabiele versies. npm 10 crasht op optionele peer-afhankelijkheden van vitest; `.npmrc` zet `legacy-peer-deps=true`.

### D17. Deploy vanaf de standaardbranch
- De workflow bouwt en test elke push en deployt naar Pages vanaf de standaardbranch. De repo was leeg; de eerste push maakte `claude/dreamy-archimedes-nqivsl` de standaardbranch. Zet later `main` als standaard; de workflow volgt vanzelf.

## Na de onafhankelijke review

Een reviewer zonder voorkennis toetste de app aan §18 en de engine op muzikale logica (28 bevindingen). Daarna controleerde een tweede ronde met twee onafhankelijke sceptici per bevinding de reparaties. De belangrijkste keuzes:

### D18. Lijnen heten naar wat ze klinken; dubbele lijnen vervallen
- **Wat:** wordt een parallelle lijn een octaaf verplaatst voor het bereik, dan klinkt "terts boven" als een sext onder. De lijn heet dan "Sext onder (terts boven, verplaatst)" met een uitleg. Engine-lijnen die (vrijwel) identiek zijn geworden, vervallen; de lijn waarvan naam en klank overeenkomen blijft. De complimenttip noemt de interval-familie die de lijn echt aanhoudt.
- **Waarom:** de leerladder (§7) mag niet liegen: niveau 2 "terts" en niveau 3 "sext" waren voor sommige stemmen exact dezelfde noten.

### D19. Bereik tolerant; liever transponeren dan verplaatsen
- **Wat:** één of twee halve tonen buiten het bereik kosten weinig; verder buiten veel. Een lijn naar de andere kant van de melodie verplaatsen kost extra. De liedpagina stelt een transpositie voor; de melding zegt "net buiten je bereik; een lagere of hogere toonsoort maakt het makkelijker".
- **Waarom:** een close-harmonystem verloor door één G4 te veel zijn karakter (een decime onder de melodie).
- **Terugdraaien:** `outCost`/`rangePenalty` in `harmony.ts`, `fitLineToRange` in `songview.ts`.

### D20. Bordun en grondtonen mogen in de melodie liggen
- **Wat:** voor deze twee geldt geen "kant" en geen straf op parallellen (baslijn), wel een voorkeur voor onder de melodie en binnen het bereik.
- **Waarom:** anders lagen ze voor hoge stemmen buiten het bereik (D6 voor een sopraan).

### D21. Geen eindeloze lus; microfoon dicht na het scherm
- **Wat:** na "niet gehoord" gaat de lus niet vanzelf door. Bij verbergen van de pagina of een onderbreking van de audio (telefoontje, vergrendelen) pauzeert de sessie. De microfoon sluit 4 s na het verlaten van oefen-, inzing- en kalibratieschermen. Elke opname verzamelt zijn eigen frames (een heel lied wordt niet meer afgekapt). Het oordeel verschijnt vóór het opslaan.
- **Waarom:** §2.9 (geen druk), batterij, het microfoonlampje, en de 1-secondeneis.

### D22. Gesproken tips alleen met een lokale stem
- **Wat:** optioneel (standaard uit), alleen `speechSynthesis`-stemmen met `localService` en een Nederlandse taal; anders blijft het tekst.
- **Waarom:** een netwerkstem stuurt de tekst naar buiten (§2.6).

### D23. Aftellen met accent op de eigen eerste tel
- **Wat:** het accent valt waar de tel in de maat van het lied een één is. Een opmaat (Amazing Grace begint op tel 3) voelt zo als opmaat.
