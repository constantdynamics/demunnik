# Eindrapport De Munnik

*1 december 2026 · versie 1.3 · branch `claude/dreamy-archimedes-nqivsl`*

## 1. Wat werkt

De volledige leerlus uit de briefing staat erin en is end-to-end getest met een synthetische zanger. Die loopt door de echte audiopijplijn: AudioWorklet → Worker → toonhoogte → beoordeling.

- **Leerlus (§6):** eerst luisteren, dan zingen met een steunstem die per *Raak* zachter wordt (100 → 60 → 30 → 0 %) en na een mislukte poging weer luider. Beheerst na 3× *Raak* zonder steun. Daarna koppelen: twee frases, de sectie, het hele lied. Elke poging begint met aftellen en de inzetnoot. Binnen een seconde volgen één oordeel en hooguit één tip, waarna de lus vanzelf doorgaat (niet als de app je niet hoorde); één tik pauzeert.
- **Modi:** oefenen per frase; doorlopen met een overzicht per frase en *Oefen deze frase*; vrij improviseren met een rustige live-kleur, de passende tonen als zachte banen, en achteraf passend, zuiver, eigen lijn en mooie of schurende momenten; opwarmers (unisono, kwint/terts/sext tegen een bordun, terts boven/onder een toonladder).
- **Beoordeling (§9):** toonhoogte over het stabiele deel van elke noot met vibrato uitgemiddeld, timing van de inzet, vasthouden en afdrijven. Een octaaf hoger of lager telt als goed en wordt gemeld. Melodievangst wordt herkend; bij stilte komt er geen score. Elk oordeel is reproduceerbaar: een opname bewaart de toonhoogtelijn en het exacte doel.
- **Harmonie-engine (§8):** bordun, grondtonen, terts boven, terts onder, sext onder en een akkoordtonenlijn, allemaal binnen je stembereik en met uitleg per noot ("kleine terts onder · terts van G"). Verder stijlpresets (folk-boven, duet-parallel, pop-backing, close), een transpositievoorstel voor jouw bereik en automatisch boven of onder de melodie.
- **Liedjes:**
  - Amazing Grace (publiek domein), met twee coupletten en twee uitgeschreven stemmen: een gospelstem onder en een popstem boven.
  - Auld Lang Syne (publiek domein), met couplet 1 en het slotcouplet, elk met refrein, en twee uitgeschreven stemmen: een warme stem onder en een stralende stem boven. De melodie is gecontroleerd tegen twee publiek-domeinbronnen.
  - Guantanamera als akkoordensjabloon (zie §5).
- **Importroutes:** melodie inzingen (op een klik met de akkoorden mee, of vrij met tikken op de tel), akkoordenblad plakken of ChordPro (met de optie de tekst niet te bewaren), MIDI en MusicXML (ook .mxl) met spoorkeuze, en als experiment een eigen audiobestand met tempo- en akkoordschatting. Een editor voor noten (pianorol en tekstmodus), akkoorden per maat, secties (met "samen gezongen"), eigen ingezongen lijnen en transponeren.
- **Begeleiding:** gesynthetiseerde piano of gitaar met bas uit de akkoorden. Melodie en steunstem zijn stemachtige klanken met elk een andere klinker, licht links en rechts in het stereobeeld.
- **Terugluisteren:** je opname met de melodie, alleen jij, of jij met de doelstem. Tik op een noot en je hoort de doelnoot, jouw noot en beide samen, met de afwijking in cent.
- **Voortgang:** per dag de beste opname per frase, een grafiek, *Luister je groei* (dag 1, dag 3, …), automatisch opruimen na 7 dagen (instelbaar) en vastpinnen.
- **Android-app (APK):**
  - Een eigen kleine schil zonder bibliotheken van derden, ondertekend met je eigen sleutel.
  - Hij vraagt alleen toestemming voor de microfoon. Hij heeft geen internettoestemming en geen tracking, en alles zit in de APK.
  - Back-ups maak en importeer je via Androids eigen "Opslaan als" en bestandskiezer.
  - Een nieuwe versie installeer je over de oude heen; je gegevens blijven staan. Zie §7 en `android/README.md`.
- **Platform:** PWA die offline werkt na het eerste bezoek, met een melding bij een nieuwe versie. Opslag in IndexedDB met migraties en persistente opslag. Export, import en alles wissen (met dubbele bevestiging). Strikte CSP; nul externe verzoeken, getest in e2e.
- **Onboarding (4 schermen):** microfoon en geluid, koptelefoon (met check en latentiekalibratie), stembereik (zingen of stemsoort kiezen), en hoe de leerlus werkt.

### Driestemmig (derde stem)

Nieuw, op jouw verzoek (D32–D35). Jij zingt een van de drie stemmen; de app zingt de andere twee.

- **Wat het doet:**
  - Per lied kiest de app uit jouw bereik een van vier liggingen: close harmony, folk, gospel of twee stemmen boven. Alle drie de stemmen liggen dan in je bereik, op een aantal noten na die net buiten je bereik liggen (bij meer dan drie noemt de kaart hoeveel, en elke stem noemt de zijne); zo nodig klinkt de melodie een octaaf lager of hoger, en dat staat erbij.
  - Elk couplet en het lied eindigen zo goed als altijd op een akkoord met de grondtoon onderin (bij de ingebouwde stemsoorten altijd), ook als je de secties zelf op hele maten indeelt.
  - Je kiest zelf welke stem je zingt: een van de twee harmoniestemmen of de melodie. Je wisselt wanneer je wilt.
  - Elke noot heeft uitleg die ook de andere stem noemt.
  - De app biedt nooit een trio aan met parallelle kwinten of octaven, kruisende stemmen, of harmoniestemmen meer dan twee halve tonen buiten je bereik.
- **Zo gebruik je het:**
  1. Liedjes → Amazing Grace → *Samenzang: Driestemmig*. Je ziet de gekozen ligging en waarom, en onder *Jij zingt* de drie stemmen van hoog naar laag. *Luister naar het trio* speelt het begin met alle drie de stemmen.
  2. Kies een stem en tik *Oefenen* of een frase. De eerste keer hoor je eerst alle drie de stemmen; daarna zing jij, met de steunstem zoals altijd.
  3. Linksonder in de notenbaan staat een knop met de naam van de derde stem, bijvoorbeeld *Bovenstem*. Die zet de derde stem aan of uit. Uit is makkelijker, maar beheersen telt alleen met de derde stem aan; de tip zegt dat dan. De schuif *Derde stem* op 0 % telt ook als uit. In speakermodus is er geen knop en zwijgt alles tijdens het zingen; daar telt elke *Raak* zonder steun.
  4. Een andere stem leren? Kies hem onder *Jij zingt*, op de liedpagina of in de oefeninstellingen. *Andere ligging* toont de andere liggingen die passen.
- **Getest:**
  - Unit-tests voor de engine, de controle, de beoordeling, de tips, de voortgang, de geluidsroutering en de oefensessie.
  - `validate:content` controleert elk aangeboden trio voor beide liedjes met melodie × zes stemsoorten en het standaardprofiel: 0 fouten. Elk profiel heeft in beide liedjes een trio waarin ook de melodie past.
  - E2e (`tests/e2e/trio.spec.ts`), met de synthetische zanger door de echte pijplijn, tenor in Amazing Grace:
    - kiezen, luisteren, eerst het hele trio (ook als de derde stem uit stond, gemeten tijdens het voorbeeld zelf), *Raak*; het label van het voorbeeld ligt in de band die de notenbaan vrijhoudt van noten;
    - derde stem uit (de bus zwijgt, en *Raak* telt niet voor beheersen) en weer aan (telt wel), en aanzetten tijdens het aftellen (telt wel); de test leest daarvoor de reeks *Raak* zonder steun;
    - tijdens het zingen met Spatie uit en weer aan: de opname pauzeert niet, telt niet mee, en de tip zegt dat de stem even uit stond;
    - de andere harmoniestem kiezen in de oefeninstellingen en *Raak* zingen;
    - de derde stem zingen in plaats van je eigen (geen *Raak*, en de tip noemt die stem);
    - de melodie zingen (*Raak*);
    - speakermodus: geen knop, met de schuif *Derde stem* op 0 % geen zin over "telt als uit", een *Raak* zonder steun telt, en "Zing nu · begeleiding zwijgt" ligt in de vrije band;
    - doorlopen met overzicht per frase;
    - geen externe verzoeken.
  - Screenshots 17 en 18 in `docs/screenshots/`.
- **Niet getest:**
  - Op een echte telefoon en met een echte stem.
  - Hoe drie gesynthetiseerde stemmen samen met de piano klinken: of de begrenzer gaat pompen, en of de klinker "ee" van de derde stem in een lage ligging dun klinkt. Het volume van de derde stem (70 %) is niet op het oor afgesteld.
  - In e2e alleen de tenor in Amazing Grace. De andere stemsoorten en Auld Lang Syne zijn alleen met unit-tests en `validate:content` gecontroleerd.
  - Terugluisteren met "Jij + de andere twee" en de labels in Voortgang: wel unit-tests en met de hand in de browser bekeken, niet in e2e.
  - Het toonsoortvoorstel als er geen trio past: unit-tests en `validate:content`, niet in e2e; geen ingebouwd profiel heeft het nodig.
  - Eigen liedjes: daar geldt alleen de controle tijdens het gebruik (een trio met een fout wordt nooit aangeboden), niet `validate:content`.
  - Een schermlezer: rollen en namen zijn in e2e getest, het voorlezen zelf niet.

### Volume tijdens het oefenen (versie 1.3)

Op jouw verzoek (D36). Tijdens het voorbeeld en het zingen staat onder de notenbaan, liggend rechts ervan, een volumepaneel.

- **Wat het doet:**
  - *Melodie* en *Jouw stem* hebben elk een schakelaar aan/uit en grote knoppen min en plus, in stappen van 10 %. *Alle stemmen* toont ook de derde stem (bij driestemmig), de begeleiding, *Inzetnoot en tik* en *Totaal*, elk met een schuif. Alles gaat tot 150 %.
  - Een wijziging hoor je meteen; de poging gaat gewoon door. Escape pauzeert nog wel.
  - *Jouw stem* uit betekent: je zingt alleen. Zet je hem aan terwijl je zingt, dan telt die *Raak* niet voor beheersen, en de tip zegt waarom. Zet je de steun zelf tijdens het zingen anders, dan houdt de app jouw stand aan.
  - Alles wordt bewaard voor alle liedjes. Hetzelfde paneel staat in *Oefenen instellen*.
- **Getest:** unit-tests voor de oefensessie (live volume, steun aan en uit tijdens aftellen, zingen en voorbeeld, beheersen, speakermodus, de derde stem in het voorbeeld) en e2e (`tests/e2e/volume.spec.ts`): live zonder pauze, Spatie en Escape (ook vanuit een schuif en op een knop aan zijn grens), jouw stem uit tijdens het zingen, alle stemmen, tot 150 %, aan en uit met één tik, bewaard, na het oefenen weer de gewone volumes, de derde stem in het voorbeeld van een trio, en liggend rechts van de notenbaan. Een onafhankelijke reviewer vond één belangrijk en zes kleine punten; alle zeven zijn verwerkt (D36). Screenshots 19 in `docs/screenshots/`.
- **Niet getest:** op een echte telefoon, en of 150 % op jouw koptelefoon nog prettig klinkt (de begrenzer vangt pieken op).

### Meerdere stemmen uit één bestand (versie 1.3)

D37. Bij *Nieuw → MIDI of MusicXML* vink je onder *Stemmen om te oefenen* de sporen aan; elk wordt een eigen tweede stem met de naam van het spoor. Een geschreven stem die voor jouw bereik een octaaf moet zakken, neemt nu de melodie mee: hij blijft boven (of onder) de melodie, zoals hij geschreven is. Dat geldt ook voor de Popstem en de Stralende stem in de ingebouwde liedjes. Getest met unit-tests en een e2e-test met een bestand met twee stemmen.

**URL:** na de handmatige stap uit §7 hieronder staat de app op **https://constantdynamics.github.io/demunnik/**. De build slaagt al in GitHub Actions (lint, typecheck, unit-tests, validate:content, build); alleen de deploystap wacht op het aanzetten van Pages.

## 2. Metingen

| Wat | Resultaat | Hoe gemeten |
|---|---|---|
| Toonhoogtefout | Mediaan 1,7 cent (MPM), 1,9 cent (YIN); per frequentie ≤ 5 cent van 65 tot 1000 Hz; 0 octaaffouten | 96 testsignalen (sinus, zaagtand, klinker; met en zonder vibrato en ruis), `tests/unit/pitch-accuracy.test.ts` |
| Vibrato ±40 cent | Mediaan ≤ 5 cent rond de noot | idem |
| Reactie op een nieuwe noot | ≤ 60 ms (detector) | idem |
| Zingen → zichtbare lijn | **40 ms** van onset tot frame in de hoofdthread; op een telefoon komt de invoerlatentie van de microfoon erbij (meestal 10–40 ms) | e2e `pwa-import.spec.ts` |
| Latentiekalibratie | Echt 80 ms → gemeten 83 ms; echt 220 ms → gemeten 222 ms (eis ±30 ms) | e2e met synthetische "ta"-zanger |
| Oordelen | Juiste stem → *Raak* 100 · 40 cent te laag → *Bijna* + "te laag" · melodie gezongen → melodievangst · octaaf lager → *Raak* + octaafmelding · stilte → *Niet gehoord* · 320 ms te laat → geen *Raak* + inzettip · op tijd maar vals → toonhoogtetip, geen inzettip | unit (offline signalen) en e2e (in de browser) |
| Lighthouse mobiel | Accessibility 100 · Performance 89–94 · Best Practices 96 | Vandaag, Lied, Oefenen, Voortgang (gemeten vóór de tweede controleronde; die veranderde vooral rekenwerk, geen opmaak) |
| Startbundel | 163 kB gzip; schermen lazy | `npm run build` |

**Getest op:** headless Chromium onder Linux, met nep-microfoon (Chromium-vlaggen en een synthetische zanger). **Niet getest op een echte telefoon**: die heb ik hier niet. Het testprotocol in §8 is daarvoor bedoeld.

## 3. Tests

- **291 unit-tests** (en 22 JVM-tests voor de Android-schil): muziektheorie, harmonie-engine, frase-indeling, beoordeling op echte signalen, tips, parsers (akkoordenblad, ChordPro, MIDI, MusicXML, .mxl), audio-analyse, transcriptie, voortgang, opslag en migraties, WAV, latentie, begeleiding, opwarmers en driestemmig. Een golden snapshot legt de tweestemmige lijnen, de beoordeling en de begeleiding vast; in versie 1.3 is hij bewust bijgewerkt voor de geschreven stemmen die nu hun kant van de melodie houden (D37, 0 noten veranderd).
- **21 e2e-tests** (18 draaien altijd, de drie screenshot-tests met `SCREENSHOTS=1`): de zes scenario's uit §13.7, de smoke-flow (oefenen → oordeel → terugluisteren → herladen → voortgang), beheersing, vrije modus, opwarmer, doorloopmodus, de echte Chromium-nepmicrofoon, offline, akkoordenblad, MIDI, MusicXML met meerdere stemmen, export, pijplijnvertraging, kalibratie, driestemmig (twee tests) en het volumepaneel (drie tests).
- **`validate:content`:** de uitgeschreven stemmen en de engine-lijnen voor zes stemsoorten en het standaardprofiel in Amazing Grace en Auld Lang Syne geven **0 fouten**. Er staan 76 waarschuwingen voor de tweede stemmen:
  - 36 keer geen akkoordtoon op een zware tel of lange noot, 28 daarvan in Auld Lang Syne op een B♭-akkoord;
  - 34 wisselnoten op een achtste die niet stapsgewijs verlaten worden; de app noemt die eerlijk "vreemde toon";
  - 4 octaafsprongen en 2 keer een unisono met de melodie.

  Driestemmig: 28 aangeboden trio's (16 in Amazing Grace, 12 in Auld Lang Syne), 0 fouten, minstens 95 % volledige akkoorden, en 295 waarschuwingen die `--trio` toont. Fouten laten de controle falen: kruisen, parallelle octaven en kwinten, overmatige sprongen, botsingen met een gealtereerde akkoordtoon, een onvoorbereide halve toon of grote septiem boven de laagste triostem, en noten meer dan 2 halve tonen buiten het bereik.
- **Screenshots:** `docs/screenshots/`, met het oefenscherm in portret 390×844, landschap en tablet 820×1180, driestemmig (liedpagina en oefenscherm) in portret en landschap, en het volumepaneel tijdens het zingen (19).

## 4. Twee controlerondes

1. **Eerste ronde:** een reviewer zonder voorkennis toetste de app aan §18 en de engine op muzikale logica. Dat leverde 28 bevindingen op, die allemaal verwerkt zijn (D18–D23).
2. **Tweede ronde:** een tweede reviewer controleerde die reparaties met eigen testliedjes, 150 willekeurige liedjes in 7 bereiken en de echte pijplijn. Dat leverde 18 nieuwe bevindingen op (D24–D30):
   - **Leerlus:** de knoppen na een pauze, doorgaan op de achtergrond, een lang lied dat werd afgekapt, het sluiten van de microfoon, toetsen in het instellingenvenster en de gesproken tip.
   - **Engine:** eerlijke lijnnamen, de bereikgrens, de controle op kwinten bij verschoven lijnen, bordun en grondtonen op de melodienoot, de spelling van G♯–B en F♯ in D7.
   - **Beoordeling en tips:** timing los van intonatie, de tipvolgorde, lof bij *Nog eens* en randgevallen van *Raak*.
   - **Aftellen:** de tikken bij opmaten en 6/8.
3. **Eerlijk over de afronding:** de afsluitende controle van de tweede ronde, met twee onafhankelijke sceptici per bevinding, liep vast op een gebruikslimiet. Ik heb elke bevinding daarom zelf tegen de code nagelopen, gerepareerd, en waar mogelijk met de testgevallen van de reviewer als unit-test vastgelegd (`tests/unit/harmony.test.ts`, `scoring.test.ts`, `misc.test.ts`). Er is dus geen derde, onafhankelijke ronde geweest.

## 5. Afwijkingen van de briefing

Alles staat met reden en terugdraaipad in `DECISIONS.md`. De belangrijkste:

1. **Liedjes (D3):** op jouw verzoek geen Stille Nacht en Londonderry Air, wel Guantanamera. De melodie van Guantanamera is beschermd (Joseíto Fernández, † 1979), dus ik lever alleen het akkoordenschema mee: refrein F F G7 | C F G7 twee keer, in C. De melodie zing je zelf in, in ongeveer een minuut. Auld Lang Syne staat er op jouw verzoek alsnog in, gecontroleerd tegen twee publiek-domeinbronnen. Swing Low is niet gecontroleerd en zit er niet in. Daardoor zijn er twee volledige publiek-domeinliedjes in plaats van de "minstens 3" uit §18.
2. **Android-app (D1, D31):** eerst als PWA, die installeerbaar is via Chrome en ook werkt op iOS en laptop. Op jouw verzoek is er nu ook een APK: dezelfde app in een eigen veilige schil.
3. **Raak vereist meer dan een totaal van 80 (D8):** toonhoogte, timing en vasthouden moeten elk minstens 50 zijn. Een hele frase te laat zingen is dus geen *Raak*.
4. **Opnames als WAV uit de worklet (D6):** sample-exact gelijk met de toonhoogtelijn en overal afspeelbaar.
5. **E2e met synthetische zanger (D9):** naast de echte Chromium-nepmicrofoon. Die loopt namelijk in een lus met een willekeurige fase, waardoor timing er niet reproduceerbaar mee te testen is.
6. **Eigen synthese in plaats van Tone.js (D11)** en een eigen harmonie-engine op basis van Viterbi (D12).

## 6. Bekende beperkingen

- **iOS Safari:** niet op een toestel getest. Ik zet `navigator.audioSession.type = 'play-and-record'` (Safari 17+) zodat afspelen en microfoon dezelfde route gebruiken. Bekende risico's blijven: het volume kan zakken zodra de microfoon aan gaat, en de stilschakelaar kan Web Audio dempen. Zet hem uit.
- **Bluetooth:** vaak 150–300 ms vertraging. Kalibreren corrigeert een vaste vertraging; wisselende vertraging niet. Een koptelefoon met draad is beter.
- **Speakermodus:** de begeleiding zwijgt tijdens het zingen. Samen klinken hoor je pas bij het terugluisteren.
- **Inzingen:** werkt het best op "la" met duidelijke tonen. Snelle versieringen worden vereenvoudigd; corrigeer in de editor.
- **Akkoordenblad zonder maatstrepen:** de app neemt één (of twee) akkoorden per maat aan. Controleer de akkoorden per maat in de editor.
- **MusicXML:** herhalingstekens worden niet uitgeschreven.
- **Eigen audiobestand (experimenteel):** tempo en akkoorden zijn schattingen. Er is geen stemscheiding (Fase 2), en tempo en transponeren werken niet op het audiobestand zelf.
- **Liedstructuur automatisch herkennen:** eenvoudige herkenning op herhaalde melodie. Een akkoordenblad met [Refrein] en [Couplet] geeft betere secties.

## 7. Handmatige stappen

1. **De APK installeren (Samsung):**
   - Zet `De-Munnik-1.3.0.apk` op je telefoon en tik erop in *Mijn bestanden*.
   - Sta "Installeren van onbekende apps" toe voor die app.
   - Play Protect kan waarschuwen dat de app niet uit de Play Store komt; kies dan *Toch installeren*.
   - Open De Munnik en sta de microfoon toe.
   - Je gegevens uit de webversie gaan niet vanzelf mee. Zet ze over met *Instellingen → Exporteren* in de browser en *Importeren* in de app.
   - Verwijder de app nooit voor een update: een nieuwe APK installeer je eroverheen. Verwijderen wist je opnames en voortgang.
2. **De sleutel bewaren en GitHub instellen:** volg `SLEUTEL-LEESMIJ.txt`, dat je via de chat kreeg:
   - bewaar het bestand op twee plekken;
   - maak de omgeving `release` aan;
   - zet daarin de vier geheimen, en zet de variabele met de vingerafdruk van het certificaat.

   Daarna bouwt en ondertekent GitHub elke nieuwe APK zelf.
3. **GitHub Pages aanzetten:** *Settings → Pages → Build and deployment → Source: GitHub Actions*. Draai daarna de workflow opnieuw (*Actions → Build en deploy → Re-run*), of push iets.
4. De repo was leeg, dus mijn branch `claude/dreamy-archimedes-nqivsl` werd automatisch de standaardbranch. Een pull request kon ik daarom niet maken (er is geen andere branch om naartoe te mergen). Wil je een `main`? Maak die op GitHub aan vanaf deze branch en zet hem als standaard. De workflow deployt altijd vanaf de standaardbranch.

## 8. Testprotocol voor de PO (± 10 minuten op je telefoon)

Neem een koptelefoon **met draad** en gebruik Chrome (Android) of Safari (iOS).

1. **Openen** (1 min): ga naar de URL, tik *Microfoon en geluid aanzetten* en sta de microfoon toe. *Verwacht:* stap 2 van 4.
2. **Koptelefoon** (1 min): kies *Koptelefoon met draad* en tik *Koptelefooncheck*. *Verwacht:* "Goed: de microfoon hoort de begeleiding niet." Tik daarna *Vertraging meten (meezingen)* en zing kort "ta" precies op de 8 tikken na de 4 afteltikken. *Verwacht:* "Gemeten: … ms"; op een telefoon met draad meestal 40–150 ms.
3. **Bereik** (1 min): zing je laagste en hoogste comfortabele toon, of kies Bariton/Tenor. *Verwacht:* je bereik in nootnamen.
4. **Eerste frase** (2 min): Liedjes → Amazing Grace → *Oefenen*. Je hoort één keer de melodie met je tweede stem, dan aftellen en een zachte inzetnoot, en daarna zing jij met de steunstem. *Verwacht:* tijdens het zingen alleen de baan met je stem als blauwe lijn; daarna binnen een seconde *Raak*, *Bijna* of *Nog eens* met één tip. Na *Raak* staat de steunstem op 60 %.
5. **Terugluisteren** (1 min): tik *Terugluisteren* en dan *Luister*. Tik op een noot in de baan. *Verwacht:* je opname samen met de melodie; bij het tikken de doelnoot, jouw noot en beide samen, met de afwijking in cent.
6. **Expres fout** (1 min): zing één keer de melodie in plaats van je stem. *Verwacht:* "… trok de melodie je mee." Zing daarna een octaaf lager. *Verwacht:* "een octaaf lager. De lijn klopt."
7. **Vrij** (1 min): op de liedpagina *Vrij improviseren*. *Verwacht:* groene banen voor passende tonen, en achteraf passend, zuiver en eigen lijn.
8. **Guantanamera** (2 min): Liedjes → Guantanamera → *Melodie inzingen* → *Start inzingen*. De akkoorden spelen mee na één maat aftellen; zing de melodie op "la" en tik *Klaar*. *Verwacht:* "… noten herkend". Tik *Gebruik deze noten* en *Bewaar*. Op de liedpagina staan nu de tweede stemmen en kun je oefenen. Klopt het tempo of de maatsoort niet? Pas het aan onder Bewerken → algemeen.
9. **Je drie liedjes invoeren** (per lied ± 5 min, kan later):
   - *Take Me Home, Country Roads:* Liedjes → Nieuw → *Akkoordenblad plakken*. Plak een akkoordenblad met [Verse] en [Chorus], kies stijl **Country Roads · folk boven**, en tik *Lees het blad* en *Bewaren en melodie inzingen*. Zing de melodie in. De terts-boven-stem verschijnt alleen in het refrein.
   - *Somethin' Stupid:* zelfde route, stijl **Somethin' Stupid · duet parallel**. Zet onder Bewerken → secties bij elk deel *Samen gezongen* aan.
   - *When You're Gone:* stijl **When You're Gone · pop-backing**. Zet *Samen gezongen* uit bij de solodelen. Wil je de echte tweede stem van de plaat leren? Bewerken → stemmen → *Eigen lijn inzingen*.
10. **Installeren en offline:** Chrome-menu → *App installeren* (Safari: Deel → *Zet op beginscherm*). Zet vliegtuigmodus aan en open de app. *Verwacht:* alles werkt, ook je opnames.

Gaat er iets mis? Open de app met `?dev=1` achter de URL en tik op *dev*. Je ziet dan de microfooninstellingen (echo-onderdrukking, ruisonderdrukking en AGC horen *false* te zijn), de live toonhoogte en de uitvoerlatentie.

## 9. Naamvoorstellen

1. **De Munnik** (huidige werktitel)
2. **Tweede Stem**
3. **Bijstem**
4. **Tegenstem**
5. **Samenklank**
6. **Terts** (kort en muzikaal; de eerste stap)
7. **Zuiver Samen**
8. **Duetcoach**

## 10. Vragen voor de PO

Zie het eindbericht in de chat: daar staan de open vragen in jouw vraagformat.
