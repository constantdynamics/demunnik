# Beslissingen

Per beslissing: **wat**, **waarom**, **alternatief**, **terugdraaien**. Verwijzingen naar de briefing tussen haakjes.

## Product

### D1. Webapp (PWA) als "Android-app"
- **Wat:** de app is een installeerbare PWA (manifest, service worker, offline), geen native APK.
- **Waarom:** de briefing vraagt bovenaan om een installeerbare Android-app, maar elders (§2.8, §4.1 Platform) om een webapp/PWA. Een PWA installeert op Android vanuit Chrome ("Toevoegen aan startscherm") en werkt ook op iOS en laptop. Microfoon en Web Audio werken in Chrome op Android goed.
- **Alternatief:** Capacitor-schil (Fase 3, §20) als de webaudio-latentie tekortschiet.
- **Terugdraaien:** n.v.t.; een Capacitor-schil kan om dezelfde build heen.

### D2. Naam: "De Munnik"
- **Wat:** de werktitel uit de kop van de briefing en de reponaam. §19.1 noemt "Tweede Stem"; naamvoorstellen staan in `RAPPORT.md`. De PO koos op 28 november 2026 definitief voor "De Munnik".
- **Terugdraaien:** `manifest` in `vite.config.ts`, `<title>` in `index.html`, teksten in `src/features`.

### D3. Ingebouwde liedjes: Amazing Grace volledig, Guantanamera als akkoordensjabloon
- **Wat:** Amazing Grace (New Britain, publiek domein) met melodie, tekst (2 coupletten), akkoorden en twee uitgeschreven tweede stemmen (gospel/close en pop-backing). Guantanamera alleen met akkoorden en opbouw: refrein F F G7 | C F G7 (2×) in C groot, zoals de PO vroeg; coupletten C F G7.
- **Waarom:** de PO vroeg tijdens het bouwen: "doe maar niet Stille Nacht en Londonderry Air, en doe maar wel Guantanamera". De melodie van Guantanamera (Joseíto Fernández, †1979) is in de EU beschermd tot ca. 2050; §2.7 staat meeleveren niet toe. Akkoordenschema's zijn niet beschermd. De PO zingt de melodie in (route Inzingen); daarna werkt alles. Auld Lang Syne en Swing Low konden niet tegen een publiek-domeinbron worden gecontroleerd (geen netwerktoegang tot bronnen in de bouwomgeving), dus weggelaten volgens §10.1.
- **Alternatief:** de melodie van Guantanamera toch meeleveren (keuze en risico van de PO).
- **Bevestigd door de PO (28 november 2026):** de melodie zingt hij zelf in; het sjabloon blijft in 4/4 op 100 bpm.
- **Aanvulling (28 november 2026):** op verzoek van de PO staat Auld Lang Syne er nu ook in, volledig:
  - **Liedje:** melodie, couplet 1 en het slotcouplet met refrein, akkoorden, en twee uitgeschreven stemmen ("Warme stem" onder, "Stralende stem" boven).
  - **Controle:** de melodie is gecontroleerd tegen twee publiek-domeinbronnen; de keuzes waar die verschillen staan in `CREDITS.md`.
  - **Totaal:** twee volledige publiek-domeinliedjes plus het Guantanamera-sjabloon.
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

## Na de tweede controleronde

Een tweede ronde toetste de reparaties met eigen testsongs, 150 willekeurige liedjes × 7 bereiken en de echte pijplijn. De 18 bevindingen zijn allemaal verwerkt. De afsluitende onafhankelijke controle (twee sceptici per bevinding) liep vast op een gebruikslimiet. Ik heb elke bevinding daarom zelf tegen de code nagelopen en de gevallen als unit-test vastgelegd.

### D24. Bereik: de tolerantieband is hard
- **Wat:** één of twee halve tonen buiten het bereik blijft goedkoop (D19). Verder dan twee halve tonen kost per halve toon 12 punten, en een octaafligging met zo'n noot valt af zodra een andere ligging binnen de band blijft. Binnen een lijn mag één noot een octaaf wijder liggen (een decime in plaats van een terts) als dat een noot buiten de band of een vreemde toon op een zware tel voorkomt. Bestaat een lijn grotendeels uit zulke noten, dan verschuift de engine liever de hele lijn, met melding.
- **Waarom:** de eerste tolerantie liet noten 3–5 halve tonen buiten het bereik toe, en bij de bariton een grote septiem op "once".
- **Terugdraaien:** `outCost`, `rangePenalty`, `parallelCands` (vensters) en `solveBestOffset` in `harmony.ts`; `fitLineToRange` in `songview.ts`.

### D25. Spelling bepaalt intervallen
- **Wat:** een overmatige secunde is drie halve tonen over één lettername (F→G♯), vastgesteld met de spelling uit het akkoord, de toonsoort, of in mineur de verhoogde 6e en 7e trap. G♯→B in A klein is dus een kleine terts. Een parallelle lijn neemt de gealtereerde akkoordtoon over (F♯ in D7, B♭ in C7). De validator meldt een F tegen de F♯ van D7 als "botsing".
- **Terugdraaien:** `spellLetter`, `letterDistance`, `alterToChord` in `theory.ts`.

### D26. Kwinten en octaven gemeten op wat klinkt
- **Wat:** parallelle kwinten en octaven en de consonantie worden gemeten tegen de echte melodie, ook als de lijn een octaaf verschoven is. Bordun en grondtonen krijgen een straf als ze precies de melodienoot zingen, en een straf voor opeenvolgende octaven. Parallelle kwinten blijven voor hen toegestaan (basfunctie). Een bordun op de kwint zegt dat in de uitleg.
- **Terugdraaien:** `solve` en de bordun- en grondtonenkandidaten in `harmony.ts`.

### D27. "Verplaatst" alleen als de lijn echt verplaatst is
- **Wat:** elke lijn bewaart hoeveel hij in zijn geheel verschoven is (`octaveShift`). Alleen dan krijgt hij een nieuwe naam: naar het interval dat hij laat horen, of naar de kant ("Onder (terts boven, verplaatst)") als geen interval overheerst.

### D28. Beoordeling en tips, aangescherpt
- **Wat:**
  - Timing komt uit de inzetten, los van de intonatie: wie op tijd maar vals inzet, krijgt een toonhoogte-tip en geen inzet-tip.
  - Raak vraagt elk afgerond onderdeel ≥ 50 en geen duidelijk verkeerde noot of melodievangst, ook in de vrije modus.
  - Een opname waarin alle noten stil zijn, geldt als "niet gehoord".
  - De tip-volgorde volgt de briefing: eerst een probleem, pas dan "beheerst".
  - Geen tip opent met lof die het oordeel tegenspreekt.
  - Het compliment noemt het interval van de frase die je zong.
- **Terugdraaien:** `scoring.ts`, `tips.ts`.

### D29. Aftellen op de tellen van het lied
- **Wat:** de tikken van het aftellen vallen op hele tellen van de maat (in 6/8 op de gepunteerde kwart). Een opmaat op een halve tel begint dan midden in de laatste tik.
- **Terugdraaien:** `arrange.ts`.

### D30. Leerlus robuust bij pauzeren en dialogen
- **Wat:**
  - "Verder" en "Voorbeeld opnieuw" werken altijd na een pauze.
  - Een automatische volgende poging start alleen als de audio echt loopt en de pagina zichtbaar is.
  - Het instellingenvenster stopt het automatisch doorgaan.
  - Toetsen in een dialoog of invoerveld bedienen de leerlus niet.
  - Een gesproken tip stopt bij pauze of een nieuwe poging.
  - Een heel ingezongen lied wordt niet meer afgekapt.
  - De microfoon sluit pas 4 s na het verlaten van het oefenscherm, niet bij elke frasewissel.

## Android-app

### D31. Een eigen WebView-schil als APK, zonder internet
- **Wat:** `android/` bevat een kleine schil in gewoon Java, zonder bibliotheken van derden (ook geen androidx), om dezelfde webapp. Eigenschappen:
  - **Rechten:** alleen `RECORD_AUDIO` en `MODIFY_AUDIO_SETTINGS`. Geen `INTERNET`, geen back-up naar Google, WebView-metrics en Safe Browsing uit.
  - **Offline:** alle bestanden zitten in de APK en worden geserveerd op `https://appassets.androidplatform.net`; elk ander adres wordt geweigerd.
  - **Bestanden:** de back-up gaat via een kleine brug (`window.DeMunnikAndroid`) en "Opslaan als"; importeren via de systeemkiezer.
  - **Microfoon:** gaat dicht als de app uit beeld gaat.
  - **Ondertekening:** met de sleutel van de PO. Lokaal en in de CI-job `apk`, in de omgeving `release` en zonder npm; de webbuild komt uit een aparte job.
  - **Updates:** geen updatecheck. Een nieuwe APK meldt de beheerder in de chat.
- **Waarom:** de PO wil een "veilige APK" met zo min mogelijk rechten, volledig offline, ondertekend met een eigen sleutel waarvan GitHub en hij zelf een kopie hebben (antwoorden 5ab, 6c, 7d, 1c, 2c).
- **Alternatief:** Capacitor (meer afhankelijkheden, standaard met `INTERNET`), of een TWA (vraagt internet).
- **Niet getest:** op een echte telefoon; hier is geen emulator. Het testprotocol en `android/README.md` noemen wat de PO moet nagaan.
- **Terugdraaien:** `android/`, `.github/workflows/android.yml`, `src/lib/platform.ts`.

## Driestemmig (derde stem)

De PO wil een derde stem (antwoorden 1e, 2e, 3e en 4c+4d, 28 november 2026):
- hij zingt een van de twee harmoniestemmen terwijl de app de melodie en de andere harmoniestem zingt, en hij wil beide harmoniestemmen leren en ertussen wisselen (1e);
- de app kiest per lied de ligging uit zijn bereik (2e);
- hij wil elke stem van het trio kunnen zingen, ook de melodie (3e);
- eerst het hele trio horen en dan zijn eigen stem zingen, en tijdens het oefenen met één knop de derde stem aan- en uitzetten (4c+4d).

Twee ontwerpen zijn tegen de code getoetst en beoordeeld. Het gekozen ontwerp bouwt het trio met de bestaande engine (D12), met een aparte controle als poort. Wie nooit *Driestemmig* kiest, merkt er niets van: zonder trio rekent de app niets uit, en een golden snapshot bewaakt dat de tweestemmige lijnen, de beoordeling en de begeleiding byte voor byte gelijk bleven.

### D32. Het trio als geheel, in jouw register; de app kiest de ligging
- **Wat:**
  - **Vier liggingen:** *Close harmony* (melodie bovenop, twee stemmen dicht eronder binnen een octaaf), *Folk* (melodie in het midden), *Gospel* (beide stemmen onder de melodie; de onderste mag meer dan een octaaf lager liggen) en *Twee stemmen boven* (melodie onderop).
  - **Namen:** de stemmen heten naar hun plaats: Bovenstem, Middenstem, Onderstem en Melodie (in de geest van D18).
  - **Register:** alle drie klinken op echte hoogte, rond een melodie die gelijk blijft of een octaaf omlaag of omhoog gaat. Beide harmoniestemmen liggen hooguit 2 halve tonen buiten je bereik; dat is hard. Een ligging waarin ook de melodie past, gaat altijd voor. Past alleen de harmonie, dan krijg je het trio toch: de melodie staat er dan uitgeschakeld bij, met de reden, en de app stelt een toonsoort voor waarin ook de melodie past.
  - **Rangorde:** melodie past, minst buiten het bereik, kleinste octaafverschuiving, de stijlpreset van het lied, minste waarschuwingen, dichtst bij het midden van je bereik, vaste volgorde. *Andere ligging* toont de andere liggingen die passen; je stem houdt daarbij zijn plaats (hoog, laag of melodie).
  - **Opslag:** `harmonyId = trio:<ligging>:<stem>`, bijvoorbeeld `trio:folk:laag`, op niveau 4. Er staat geen `|` in, dus voortgang, beste van de dag en hervatten werken ongewijzigd. Het trio zelf wordt niet opgeslagen maar herberekend (D13); in het lied wordt niets bewaard.
  - **Liedpagina:** de keuze *Samenzang* Tweestemmig | Driestemmig staat boven de transpositiekaart en de keuze boven/onder. Die twee horen bij de tweede stem en verdwijnen in Driestemmig, zodat de keuze niet onder je vinger verspringt. Standaard staat Driestemmig aan als je in dit lied het laatst een triostem oefende. Tweestemmig en Driestemmig onthouden elk hun eigen laatst geoefende stem. Een lied zonder melodie toont "Driestemmig kan zodra het lied een melodie heeft." onder *Melodie inzingen*.
  - **Keuze van de stem:** standaard de stem die de engine als eerste oplost. De gekozen stem krijgt een dikke rand, een vinkje-icoon (lucide `Check`, voor schermlezers verborgen), de tekst "Gekozen" en `aria-pressed`, nooit alleen kleur. Dezelfde markering geldt nu ook in de lijst met tweede stemmen (daar stond "✓"). Een melodie buiten je bereik blijft zichtbaar met de reden en `aria-disabled`, zodat een schermlezer die reden voorleest.
- **Waarom:** antwoorden 1e, 2e en 3e.
- **Alternatief:** een vaste ligging per lied in het lied opslaan; de melodie twee octaven verschuiven (verworpen: voor een bas komt de melodie van de app dan op D2–D3); alleen een trio aanbieden als ook de melodie past.
- **Terugdraaien:** `src/domain/trio.ts` (`VOICINGS`, `trioFor`, `trioLineById`, `suggestTrioTranspose`), `TrioCard` en *Samenzang* in `SongPage.tsx`, en `trioLineById` in `Practice.tsx`.

### D33. Zelfde ritme, in beurten opgelost; de controle is de poort
- **Wat:**
  - **Ritme:** beide harmoniestemmen zingen één noot per melodienoot.
  - **Oplossen:** de bestaande Viterbi-`solve` (D12) krijgt een triomodus en draait in drie beurten:
    1. de eerste stem tegen de melodie, met een vooruitblik op de ruimte die hij overlaat voor de derde;
    2. de vulstem tegen beide;
    3. de eerste stem opnieuw, tegen beide. Die derde beurt blijft alleen als het resultaat beter door de controle komt.
  - **Kosten in triomodus:**
    - opeenvolgende kwinten, octaven of unisono met welke stem dan ook, en een sprong die de controle een fout noemt: +30;
    - een ontbrekende grondtoon of terts van het akkoord: +8. Het ontwerp had +4; daarmee zong het trio C7 onder een G in de melodie van Auld Lang Syne steeds zonder grondtoon. Bij +8 is elk aangeboden trio over ±6 halve tonen transpositie minstens 91 % volledig;
    - een ontbrekende septiem +1,5, een verdubbelde terts +3, en extra voor botsende secunden, septiemen en de tritonus.
  - Zonder triomodus doet `solve` precies wat hij deed; de golden snapshot bewaakt dat.
  - **Controle (`validateTrio`):** per stem de gewone lijncontrole, plus kruisen, parallelle kwinten en octaven in alle drie de paren, twee harmoniestemmen op dezelfde toon (alleen op een slotakkoord toegestaan), meer dan een octaaf tussen buurstemmen, bereik, en een vreemde toon een halve toon of grote septiem boven de laagste stem op een belangrijke tel die niet stapsgewijs komt en gaat. Elk daarvan is een fout, en een trio met een fout of met minder dan 80 % volledige akkoorden wordt nooit aangeboden. Een akkoord zonder grondtoon of terts, of met een verdubbelde terts, op een belangrijke tel is een waarschuwing, en ook een slotakkoord dat niet in grondligging staat.
  - **Uitleg:** elke noot noemt ook de andere stem, bijvoorbeeld "grote terts onder · reine kwart boven de onderstem".
  - **`validate:content`:** controleert elk aangeboden trio opnieuw, voor beide liedjes met melodie × zes stemsoorten en het standaardprofiel, op zijn eigen noten (niet op het oordeel van de engine). Amazing Grace voor de tenor (het e2e-geval) moet een trio met melodie in de opgeslagen toonsoort hebben. Zonder trio moet het toonsoortvoorstel wel slagen.
- **Gemeten:** elk profiel heeft in beide liedjes een trio waarin ook de melodie past, in de opgeslagen toonsoort. Amazing Grace: 16 aangeboden trio's, minstens 95 % volledige akkoorden. Auld Lang Syne: 12, alle 100 %. Een trio kiezen kost 5–35 ms. (Na de review, zie hieronder: eerst 22 en 16; bijna gelijke liggingen worden nu samengevoegd.)
- **Waarom:** de app kiest zelf (2e), dus de keuze moet muzikaal kloppen zonder dat iemand meekijkt.
- **Alternatief:** de stemmen per tel als paar samen oplossen; niet nodig gebleken. Een lagere drempel dan 80 %.
- **Terugdraaien:** de optie `trio` van `solve` en `trioLeapCost` in `harmony.ts`; `generateTrio`, `validateTrio`, `CHORD_COST` en `MIN_COMPLETE_SHARE` in `trio.ts`; de triolus in `scripts/validate-content.ts`.

### D34. Vangst telt tegen elke andere stem, klinkend of niet
- **Wat:**
  - **Reproduceerbaar:** een opname bewaart naast melodie en doel ook de andere triostemmen (`Take.scoring.others`), zodat het oordeel uit de opname zelf opnieuw te berekenen is (§2). De nieuwe velden zijn optioneel: oude opnames en back-ups blijven geldig, er is geen nieuwe databaseversie en `BACKUP_VERSION` blijft 1.
  - **Meting:** per noot telt hoeveel tijd je op een andere stem zat (dezelfde toonklasse als die stem, niet op je doel). Elke stem heeft een eigen noemer. Tijd waarin een stem dezelfde toonklasse heeft als je doel, telt voor die stem niet mee. De melodie krijgt een moment als eerste; daardoor is de melodievangst exact als voorheen. Van de andere stemmen krijgt de stem die het dichtst bij de gezongen toon ligt het moment (bij gelijke afstand de eerste). Dat is de toon die je echt zong, ook als de hele opname een octaaf verschoven is (`detectOctave`).
  - **Oordeel:** een noot die voor de helft op een andere stem lag, is nooit *Raak*. De tip noemt de stem: "Op *home* trok de bovenstem je mee. …"
  - **Ook als de derde stem uit staat:** wie die stem zingt, zingt nog steeds niet de eigen stem.
  - **Volgorde van de tip** (aanvulling na de e2e-test): zat de opname meer op een andere stem dan op de melodie, dan noemt de tip die stem, ook als één noot ervan de melodie een octaaf hoger verdubbelt. Gevonden bij Amazing Grace voor de tenor: de bovenstem ligt op "zing" een octaaf boven de melodie. De tip zei daar "trok de melodie je mee", terwijl 96 % van de opname op de bovenstem lag.
- **Waarom:** het oordeel komt uit de echte toonhoogtelijn (§2), en in een trio is de andere stem gaan zingen de meest voorkomende misser.
- **Terugdraaien:** `captureOf` in `scoring.ts`; `stemvangst` in `tips.ts`; `others` en `voiceCaptureRatio` in `schemas.ts`.

### D35. Oefenen: eerst het hele trio, één schakelaar, beheersen met de derde stem aan
- **Wat:**
  - **Eerst luisteren:** een triostem die je nog nooit zong, begint met één keer alle drie de stemmen ("Luister: alle drie de stemmen"), ook als de voorbeelden op "Geen" staan.
  - **Drie stemmen, drie bussen:**
    - de melodiebus zingt het anker: de melodie, of de eerste stem als jij de melodie zingt;
    - de steunstem zingt jouw stem en wordt zachter zoals altijd;
    - een nieuwe bus zingt de derde stem, in het midden, op de klinker "ee". Het volume *Derde stem* staat standaard op 70 %.
  - **De schakelaar:** één knop linksonder in de notenbaan zet de derde stem live aan of uit; dat dempt de bus. De knop heet zoals de stem ("Bovenstem"), met een luidsprekericoon, "aan" of "uit" en `aria-checked`. De toegankelijke naam is de zichtbare naam (WCAG 2.5.3). Spatie op de knop schakelt en pauzeert niet; Escape pauzeert nog wel. De knop is verborgen tijdens het voorbeeld en het beoordelen. In speakermodus ontbreekt hij, want dan zwijgen de andere stemmen tijdens het zingen toch (D10); daar telt de derde stem voor het beheersen altijd als aan, wat de knop of de schuif ook zegt.
  - **Eén handler:** `setThird`. De stand leeft alleen in de sessie, niet in de URL of de voortgang.
  - **Beheersen:** een *Raak* zonder steun telt alleen als de derde stem de hele opname klonk. Weer aanzetten tijdens het aftellen telt nog, want de derde stem begint pas bij de eerste noot. Uit en weer aan tijdens het zingen telt niet. De tip zegt dan: "Raak. Zet de bovenstem weer aan, dan telt het mee voor beheersen." Staat hij intussen weer aan, dan: "Raak. De bovenstem stond even uit, dus deze telt niet mee voor beheersen. Laat hem aan, dan telt de volgende wel." Een opname bewaart `trio.thirdOn`.
  - **Volume:** de derde stem onder 5 % op de schuif *Derde stem* telt als uit (`THIRD_SILENT_BELOW`): voor het beheersen, `trio.thirdOn`, het label van de notenbaan en de stand van de knop. Niet in speakermodus (zie *De schakelaar*). De knop aanzetten zet het volume dan terug op 70 %. Het voorbeeld met alle drie de stemmen speelt de derde stem dan op 70 %; de opname daarna krijgt de stand van de schuif terug. Onder de schuif staat, behalve in speakermodus: "Zo zacht telt de derde stem als uit: een Raak telt dan niet mee voor beheersen." Die zin staat in een live-regio en hoort bij de schuif (`aria-describedby`), zodat een schermlezer hem hoort zodra de schuif zo laag komt.
  - **Terugluisteren:** "Jij + de andere twee" (standaard), "Alleen jij" of "Jij + doelstem".
  - **Voortgang:** labels als "Driestemmig folk · onderstem".
- **Waarom:** antwoorden 4c (eerst het hele trio horen) en 4d (één knop voor de derde stem tijdens het oefenen). Zonder de beheersregel zou je een frase beheersen met alleen de melodie als houvast.
- **Alternatief:** een knop in de bedieningsbalk plus een knop in de baan (twee bedieningen voor één actie); de stand van de derde stem per lied onthouden.
- **Terugdraaien:** `setThird`, de demoregel in `loadProgress` en `countsForMastery` in `session.ts`; de schakelaar in `Practice.tsx`; bus `third` en `setMuted` in `engine.ts`; `countsForMastery` in `progress.ts`; `derde-uit` in `tips.ts`.

### Herzien na de review van het trio
Onafhankelijke reviewers (muziek, leerlus, interface) vonden zestien punten. Per punt wat er nu geldt:

- **Slotakkoorden in grondligging (D33).** Folk eindigde elk couplet op een kwartsextakkoord (de kwint onderin), close harmony en gospel met de terts onderin. Een *slotakkoord* is nu de laatste noot van het lied, het slot van elke sectie en elke noot met minstens een tel rust erna (`cadenceStarts`; Auld Lang Syne loopt zonder rust door van couplet naar refrein). Staat daar niet de grondtoon (of de slash-bas) onderin, dan kost dat 6 in de zoektocht, en 3 extra voor de kwint. De onderste folkstem mag daar unisono met de melodie op de grondtoon eindigen ("grondtoon van G · unisono met de melodie"), en twee stemmen mogen daar dezelfde toon zingen. `validateTrio` waarschuwt bij een slotakkoord dat niet in grondligging staat (`trio-slot`) en noemt een octaaf met de melodie daar niet meer. Gemeten over beide liedjes × transpositie −6..+6 × 52 bereiken: het laatste akkoord had eerst in 22 % de grondtoon onderin en in 17 % de kwint (717 en 543 van 3279 trio's); nu 98 % en 0 % (2353 van 2401). Over alle slotakkoorden: van 22 % naar 97 %. Geen harde regel gebroken, en elk profiel houdt in beide liedjes dezelfde gekozen ligging met de melodie in de opgeslagen toonsoort.
- **Gospel draagt geen grondtonen (D32).** De onderstem lag in elk gospeltrio op minder dan de helft van de belangrijke tellen op de grondtoon. Een hogere prijs voor een andere toon dan de grondtoon (tot 5, ook met grondtonen als extra kandidaten) bracht hooguit 70 %, met twee keer zoveel waarschuwingen. De tekst zegt nu wat de stem doet: "Beide stemmen onder de melodie; de onderste mag meer dan een octaaf lager liggen."
- **Bijna gelijke liggingen (D32).** Close harmony en gospel waren op dezelfde octaafverschuiving 87–100 % per stem gelijk, maar stonden als twee liggingen in *Andere ligging*, met elk eigen voortgang. Een ligging die per stem minstens 85 % dezelfde noten heeft als een beter gerangschikte, vervalt nu (`SAME_TRIO_SHARE`). Dat is lager dan de 90 % van de tweede stemmen (D18), omdat de middenstem van de alt in Amazing Grace 87 % gelijk is.
- **"Vooral" alleen bij meer dan de helft.** De uitleg van een stem noemt een intervalfamilie als "Vooral een terts …" pas vanaf de helft van de duur, zoals bij de tweede stem. Daaronder: "Afwisselend een terts en een kwart onder de melodie." als de twee grootste samen minstens 60 % zijn, anders geen familie. De familie volgt de echte afstand tot de melodie (zie *Tweede toetsing*).
- **Noten net buiten je bereik.** Elke triostem (en de melodie als die past) meldt zoals een tweede stem "N noten liggen net buiten je bereik; …". De kaart zegt dan "zo liggen alle drie de stemmen erin, op een paar noten na." (tot drie noten; daarboven het aantal, zie *Tweede toetsing*).
- **Onvoorbereide grote septiem (D33).** Een vreemde toon een halve toon of grote septiem boven de laagste stem op een belangrijke tel kost 6 in de zoektocht, en is een fout (`trio-botsing`) als hij niet stapsgewijs komt en gaat. Zo verdween de F♯ boven G van folk voor de bariton in Amazing Grace uit *Andere ligging*: in dat bereik is er geen betere toon. Over de hele meting kost dit 52 aangeboden trio's; in 12 van de 1352 gevallen past er in die toonsoort geen trio meer, en dan stelt de app een toonsoort voor.
- **Volume als tweede uitknop (D35).** Zie *Volume* hierboven.
- **De onderstem een octaaf onder de bovenstem (D34).** Zong je de melodie en lagen de twee andere stemmen een octaaf uit elkaar, dan ging een moment op de onderstem naar de bovenstem, en de tip noemde de verkeerde stem. Zie *Meting* hierboven.
- **Tip na uit en weer aan (D35).** Zie *Beheersen* hierboven.
- **Testopnames uit het ontwikkelpaneel** in een trio krijgen nu `Take.trio` en de andere stemmen in de beoordeling, zoals een echte opname.
- **E2e eerlijker.** `resetKinds()` in de ontwikkel-API wist wat er het laatst speelde, zodat "eerst het hele trio" in e2e echt het voorbeeld meet; de derde stem staat vóór de start uit, zodat ook het ontdempen gemeten wordt. Nieuw in e2e: de knop aanzetten tijdens het aftellen, Spatie op de knop tijdens het zingen (schakelt, pauzeert niet), en de andere harmoniestem kiezen in de oefeninstellingen en *Raak* zingen.
- **Label van het voorbeeld** bedekt de pauzeknop niet meer (zie *Tweede toetsing* voor waar het nu staat), en een schermlezer hoort nu "Luister: alle drie de stemmen." (of "Luister: melodie met je tweede stem.").
- **Melodie buiten bereik in de oefeninstellingen** gebruikt nu `aria-disabled` zoals de liedpagina, zodat je de reden met Tab bereikt.

#### Tweede toetsing
Drie nieuwe toetsers (muziek, leerlus, interface) controleerden het herstel en vonden elf punten, waarvan twee hetzelfde (speakermodus). Alle zijn echt; wat er nu geldt:

- **Slot van een sectie op een maatstreep (D33).** De editor ("Van maat … tot en met …") en een akkoordenblad maken secties op hele maten. Een sectie eindigt dan op de opmaat van de volgende frase ("For", één tel), en die werd het slotakkoord: de echte slotnoot ("syne") stond weer als kwartsextakkoord, en de opmaat kreeg de druk naar grondligging en de waarschuwing. Nu telt als slot van een sectie de aangehouden noot vóór korte noten (hooguit een tel) na de laatste zware tel die zonder rust doorlopen naar de volgende sectie. Zonder zo'n aangehouden noot blijft de laatste noot het slot, en een noot met een tel rust erna sluit altijd. Gemeten met Auld Lang Syne in secties op maatstrepen (maat 1–9, 10–17, 18–25, 26–33) over transpositie −6..+6 × 56 bereiken: dezelfde slotnoten (32, 64, 96, 128) en per ligging dezelfde baspositie op de aangehouden "syne" als met de ingebouwde secties (folk 852 van 852 de grondtoon, was 822 van 852 de kwint), en geen `trio-slot` meer op een opmaat. Een lied zonder enige sectiegrens loopt nog steeds alleen op rusten en het laatste akkoord, zoals vóór de review.
- **Intervalfamilie naar de echte afstand.** "Afwisselend" noemde de familie modulo een octaaf: een stem een octaaf boven de melodie heette "een unisono", een decime onder "een terts". Nu: "een octaaf", "een terts plus een octaaf" (`familyPhrase`). Over beide liedjes × transpositie −6..+6 × 56 bereiken veranderen 72 van de 5210 uitleggen: 16× "een unisono" wordt "een octaaf", 56× "een terts" wordt "een terts plus een octaaf". De gouden trio-bestanden blijven gelijk.
- **"Op een paar noten na"** zegt de kaart nu alleen tot drie noten ("op één noot na" bij één). Daarboven noemt hij het aantal: "zo liggen alle drie de stemmen erin, op 25 noten na." (`outOfRangeTail`).
- **Speakermodus (D35).** De schuif besliste sinds de review ook daar over het beheersen, terwijl er dan niets klinkt tijdens het zingen en er geen knop is: een *Raak* zonder steun telde op 0 % niet, met de tip "Zet de bovenstem weer aan" en geen knop op het scherm. Nu telt de derde stem in speakermodus altijd als gehoord (zoals vóór de review), en de zin onder de schuif verschijnt daar niet.
- **Vangst bij een octaafverschoven opname (D34).** De dichtstbijzijnde stem werd gemeten op de toon na de octaafcorrectie, niet op wat je zong: zong je de melodie een octaaf hoog en op twee noten de bovenstem op zijn echte hoogte, dan noemde de tip de onderstem. De afstand gaat nu over de gezongen toon; de melodievangst en de duetten veranderen niet.
- **Voorbeeld met de schuif op 0 % (D35).** Het verplichte voorbeeld voor een nieuwe triostem ontdempte de bus, maar hield het volume van de schuif: op 0 % speelde de derde stem onhoorbaar, terwijl het label "Luister: alle drie de stemmen" zei. Nu klinkt de derde stem in het voorbeeld dan op 70 %.
- **Label over de noten.** Onder de pauzeknop (sinds de review) lag het label op 390 × 844 in een trio op de noten van de bovenste stem bij de afspeelkop, en in speakermodus over je eigen doel als je de bovenstem zingt. Nu: in een trio staat "Luister: alle drie de stemmen" op de plek van de schakelaar, die tijdens het voorbeeld verborgen is, in de band die de notenbaan vrijhoudt van noten (`reserveBottom`). "Zing nu · begeleiding zwijgt" staat daar ook; de notenbaan houdt die band in speakermodus nu ook vrij, ook bij een tweede stem. Het label van een duetvoorbeeld staat alleen bij een smal scherm onder de pauzeknop (daar bedekt het geen noten) en vanaf 640 px weer bovenaan, zoals vóór de review; liggend raakt het daar, net als toen, soms de hoogste noten (een duet houdt geen band vrij). Gemeten op het canvas onder het label: in een trio en in speakermodus 0 pixels van de notenbaan, staand en liggend.
- **De zin onder de schuif** staat in een live-regio en hoort via `aria-describedby` bij de schuif (WCAG 4.1.3).
- **E2e meet nu het beheersen zelf.** Twee mutaties van de beheersregel kwamen door de hele e2e. Nu leest de test de reeks *Raak* zonder steun uit de sessie: uit telt niet, aan telt, even uit tijdens het zingen telt niet, en aanzetten tijdens het aftellen telt (de fase wordt in dezelfde stap gecontroleerd als de klik, zodat die zeker in het aftellen valt). Het voorbeeld wordt tijdens het voorbeeld zelf gemeten: `playedKinds()` in de ontwikkel-API geeft de klanken per `play()`. Ook getest: het label van het voorbeeld en van speakermodus ligt in de vrije band, in speakermodus telt een *Raak* zonder steun met de schuif op 0 %, en op 0 % is de zin onder de schuif een live-regio en de beschrijving van de schuif. Vier mutaties van de app (beheersen negeert de derde stem, aanzetten in het aftellen telt niet, het voorbeeld zonder derde stem, de schuif beslist weer in speakermodus) laten de e2e nu elk falen.
- **Opmerking in de code:** de vrijstelling van unisono bij een slotakkoord verwees naar D35; dat is D33.


## Versie 1.3: volume en meerdere stemmen

De PO vroeg om het volume tijdens het afspelen aan te kunnen passen (antwoorden 1a 2ce 3a 4a 5b 6be 7a 8ce 9ac 10a) en om de Guantanamera-stemmen samen in één liedje.

### D36. Volume tijdens het oefenen: live, per stem, zonder pauze
- **Wat:** tijdens het voorbeeld en het zingen staat onder de notenbaan (liggend rechts ervan) een volumepaneel. Eerst *Melodie* en *Jouw stem*, elk met een schakelaar aan/uit en grote knoppen min en plus (10 %). *Alle stemmen* toont ook *Derde stem* (in een trio), *Begeleiding* (als die aan staat), *Inzetnoot en tik* en *Totaal*, elk met een schuif. Alles gaat tot 150 %. Een wijziging klinkt meteen en de poging gaat door; Escape pauzeert nog wel, Spatie op een knop van het paneel is die knop. Alles wordt bewaard voor alle liedjes, ook of het paneel open staat. Hetzelfde paneel staat in *Oefenen instellen*.
- **Jouw stem:** de schakelaar is de steun: aan zingt de app jouw stem mee, uit zing je alleen. Aan brengt de steun terug van vóór je hem uitzette, anders de eerste stap. De schuif is hoe hard hij klinkt (minstens 10 %; stil is de schakelaar). In een voorbeeld zet de schakelaar alleen dat voorbeeld zonder jouw stem; de pogingen houden hun steun. Onder de naam staat *aan · Steun 60 %* of *uit · Uit: je zingt alleen*.
- **Beheersen (4a):** een poging telt alleen als jouw stem zweeg terwijl je zong. De luidste steun tijdens het zingen telt; tijdens het aftellen telt de stand bij het begin van de frase (zoals bij de derde stem, D35). Aangezet tijdens het zingen telt die *Raak* niet, met de tip "Raak. Je eigen stem zong mee, dus deze telt niet mee voor beheersen. Zet hem uit als je het alleen wilt proberen."
- **Steunladder (5b):** na een *Raak* wordt de steun nog steeds zachter. Wie tijdens het zingen zelf aan de steun komt, houdt zijn stand: na die poging zet de app hem niet vanzelf een stap.
- **Techniek:** jouw lijn wordt in elke poging op volle sterkte ingepland; de bus *support* krijgt volume × steun, zodat elke wijziging meteen klinkt. Na de poging, bij een pauze en bij het verlaten van het scherm krijgt de bus zijn gewone volume terug, want *Luister naar …* en terugluisteren gebruiken hem ook. Een voorbeeld dat een derde stem op "uit" moest ophalen (D35) houdt die hoorbaar als je een andere schuif beweegt; alleen de schuif van de derde stem zelf gaat voor. De derde stem heeft één handler voor de knop in de notenbaan en het paneel. In speakermodus zegt het paneel dat er tijdens het zingen niets klinkt, en heeft de derde stem daar geen schakelaar.
- **Waarom:** de PO wil het volume van zijn eigen stem en van de melodie tijdens het afspelen kunnen regelen, met de telefoon in de hand, ook liggend.
- **Alternatief:** een paneel achter een knop (2b), of alleen bij pauze in *Oefenen instellen*.

#### Na de onafhankelijke review van 1.3
Een reviewer zonder voorkennis vond geen blokkerende fouten, wel één belangrijk punt en zes kleine; alle zeven zijn verwerkt.
- **De mix blijft in het oefenen (belangrijk).** Alleen de oefensessie zet volumes, en bij het sluiten zette ze alleen de steunbus terug. Met *Totaal* of *Inzetnoot en tik* uit waren *Luister naar …*, terugluisteren en de kalibratie daarna stil, en gaf de koptelefooncheck met de melodie uit altijd "goed". Nu zet het sluiten van het oefenscherm elke bus terug op zijn gewone volume, zonder demping, en de kalibratie en de koptelefooncheck doen dat zelf ook vooraf. *Totaal* heeft geen schakelaar meer en gaat niet onder 10 %: de app wordt nooit helemaal stil. Een opgeslagen steunstem of totaal onder 10 % (de schuif van 1.2 ging tot 0) wordt 10 %.
- **Toetsen.** Escape pauzeert ook vanuit een schuif van het paneel. Een knop min of plus aan zijn grens is `aria-disabled` in plaats van `disabled`, zodat de focus blijft en Spatie daar niet pauzeert.
- **Derde stem in het voorbeeld.** Het paneel toont hem zoals hij klinkt (70 % als de schuif op "uit" stond, D35), zonder schakelaar, net als in de notenbaan; *luider* gaat van daaruit omhoog in plaats van terug naar 10 %. Het label van het voorbeeld zegt wat er klinkt als je jouw stem of de melodie uitzet ("Luister: de melodie", "Luister: het voorbeeld").
- **Speakermodus.** Tijdens het zingen klinkt daar niets, dus jouw stem aanzetten geldt voor de volgende poging; deze *Raak* telt gewoon, zonder de tip over je eigen stem.
- **Aftellen of zingen** wordt bepaald door wat je hoort (de afspeelkop met de uitvoervertraging), niet door de fasewissel op de planningsklok. Dat geldt ook voor de schakelaar van de derde stem (D35).

### D37. Meerdere stemmen uit één bestand; een geschreven stem houdt zijn kant van de melodie
- **Wat:** de import van MIDI en MusicXML heeft "Stemmen om te oefenen": elk aangevinkt spoor wordt een eigen tweede stem met de naam van het spoor. Bij MusicXML staan alle delen behalve de melodie aangevinkt; bij MIDI nog niets, want daar zijn sporen vaak instrumenten. Akkoorden komen uit de overige sporen, of anders uit melodie en stemmen.
- **Kant van de melodie:** een geschreven of geïmporteerde stem die een octaaf moet verschuiven voor je bereik, kwam aan de andere kant van de melodie terecht: een terts boven klonk dan als een sext onder. Nu schuift de melodie mee, zoals bij het trio (D32). De stem blijft boven (of onder) zoals geschreven, met de opmerking "Deze stem en de melodie klinken een octaaf lager: zo ligt hij in je bereik en blijft hij boven de melodie." Dat geldt voor één octaaf; bij twee octaven zou de melodie niet meer als het lied klinken en blijft de oude regel. Engine-lijnen veranderen niet (die heten eerlijk naar wat ze klinken, D18).
- **Overal dezelfde melodie:** het oefenen (geluid, notenbaan, beoordeling en de bewaarde invoer), *Luister naar …*, de uitleg per noot en `validate:content` gebruiken de meegeschoven melodie.
- **Gevolg voor de ingebouwde liedjes:** de Popstem (Amazing Grace) en de Stralende stem (Auld Lang Syne) blijven nu boven de melodie voor de stemsoorten waarvoor ze een octaaf zakken; de Gospelstem en de Warme stem blijven onder de melodie voor een sopraan. De noten zelf zijn gelijk gebleven. De golden snapshot is daarom bewust bijgewerkt: alleen de kop, de opmerking en de uitleg per noot van die lijnen veranderden (0 noten). De unit-test die het oude omklappen vastlegde, legt nu het nieuwe gedrag vast.
- **Waarom:** de PO (bariton/tenor) wil Latijnse stemmen boven de melodie oefenen; zonder deze regel klonken ze onder de melodie.
- **Alternatief:** de oude regel, waarbij alleen de stem verschuift.
