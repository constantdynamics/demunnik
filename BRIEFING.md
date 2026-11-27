# Briefing: De Munnik (werktitel)

> **Wijziging van de PO tijdens de bouw (27 november 2026):** "doe maar niet Stille Nacht en Londonderry Air, en doe maar wel Guantanamera in de key beginnend met F in de chorus (dus F F G7, C F G7 x2 als chorus)". Uitwerking en afweging tegen §2.7: zie `DECISIONS.md` (D3).

*Leer een tweede stem zingen bij je eigen lievelingsliedjes: eerst een gegeven lijn, frase voor frase, en uiteindelijk vrij improviseren, zuiver en passend bij de melodie.*

**Voor:** Claude Code (Claude Opus 5.5)
**Opdrachtgever:** de product owner (Nederlandstalig)
**Datum:** 27 november 2026 · **Versie:** 1.0
**Doel:** bouw een installeerbare android app die de PO coacht in het zingen van een tweede stem: korte stukjes in een lus, een steunstem die steeds zachter wordt, eerlijke feedback op toonhoogte en samenklank, terugluisteren, en een track record waarin hij zichzelf over weken beter hoort worden.

> **Startinstructie (one-shot)**
> 1. Lees deze briefing volledig, ook de valkuilen (§17) en de acceptatiecriteria (§18).
> 2. Stel vragen als je ergens bij twijfelt. Kies bij open punten de standaard uit §19 of je eigen beste oordeel binnen §2 en §3, en leg elke betekenisvolle keuze vast in `DECISIONS.md`.
> 3. Je hebt uitdrukkelijk mandaat om te verbeteren (§3). De PO: *veel uit de eerdere sessie is verouderd en kan mogelijk beter; kies zelf wat beter, slimmer, mooier en veiliger kan.*
> 4. De audio-kern (microfoon, toonhoogte, latentie, geluid op iOS en Android) is het grootste risico. Bouw en meet die eerst (§21.2, mijlpaal 1–2) voordat je de rest bouwt.
> 5. Leg de vaste projectregels vast in een beknopte `CLAUDE.md` (stack, commando's, §2, §15 en §17).
> 6. Werk de mijlpalen af tot alle acceptatiecriteria aantoonbaar gehaald zijn (lint, tests, build, screenshots, fake-microfoontests) en sluit af met het eindrapport (§21.4).

Deze briefing bundelt een ontwerpsessie tussen de PO en Claude (vragenrondes) en een HTML-prototype uit die sessie. Dat prototype bewees vooral wat níét werkt (§17); gebruik het niet als basis. De beslissingen van de PO staan in §4.1, wat deze briefing herziet in §4.2 en wat ze toevoegt in §4.3, zodat altijd te zien is wat van wie komt.

*§1–§4 staan hier volledig; §5–§21 en de bijlagen zijn ingekort tot de kern. Het origineel is het bericht van de PO in de bouwsessie.*

---

## 1. Productvisie

De PO is een ervaren zanger, maar een tweede stem zingen bij een liedje is nieuw voor hem. Het einddoel is vrije improvisatie: zelf een tweede stem verzinnen die zuiver klinkt en past bij de hoofdmelodie. De weg erheen is stap voor stap.

| Pijler | Kern |
|---|---|
| Leren per frase | Een kort stukje in een lus: de app speelt de melodie, jij zingt de tweede stem tot hij zit, en pas dan het hele lied. |
| Slimme feedback | Tijdens het zingen alleen iets om naar te kijken; direct daarna één oordeel en één tip; daarna terugluisteren. |
| Van gegeven naar vrij | Van unisono en grondtoon via tertsen en sexten naar een eigen lijn en vrije improvisatie met groen licht. |
| Eigen liedjes | De liedjes die de PO kiest, ingevoerd door de melodie in te zingen, een bestand te importeren of akkoorden te plakken. |
| Track record | Per dag de beste opname, zodat je jezelf over weken hoort groeien. |

**Doelgroep:** de PO zelf (eigen gebruik). Ontwerp zo dat andere zangers het later ook kunnen gebruiken, maar optimaliseer nu voor één ervaren zanger.

**Kernmoment:** koptelefoon op, refrein van Country Roads gekozen. De app geeft de inzetnoot, speelt de melodie, en jij zingt de terts erboven. Na drie keer *Raak* is de steunstem weg en hoor je jezelf samen met de melodie terug. Het klinkt.

**Toon:** als een goede zangcoach: kort, concreet, bemoedigend en eerlijk. Nooit belerend, nooit nep-enthousiast.

## 2. Uitgangspunten (niet onderhandelbaar)

1. **Nederlandstalig.** UI, uitleg en tips in het Nederlands. Muziektermen in het Nederlands (grondtoon, terts, kwint, sext, octaaf, bordun) met een korte uitleg bij eerste gebruik. Nootnamen als C, D, E met ♯ en ♭.
2. **Gratis.** Geen betaalde diensten, geen API-keys, geen abonnementen. Alleen open-sourcebibliotheken met een passende licentie (§15.3).
3. **Echte feedback.** Elk oordeel volgt uit wat de microfoon werkelijk hoorde en is reproduceerbaar uit de opgeslagen toonhoogtelijn. Geen willekeur, geen nep-scores.
4. **Het oor eerst.** De app leert luisteren, niet naar een scherm staren. Beeld helpt tijdens het zingen; terugluisteren is waar je leert.
5. **Mobiel eerst.** Telefoon op een standaard of in de hand, met koptelefoon. Werkt ook op tablet en laptop.
6. **Privacy by design.** Alle audio en data blijven op het apparaat. Geen accounts, geen analytics, geen uploads, geen externe verzoeken tijdens gebruik; fonts, modellen en assets self-hosted.
7. **Auteursrechtelijk netjes.** De app levert alleen liedjes uit het publieke domein mee. Eigen liedjes voert de gebruiker zelf in; die data blijft lokaal en wordt nooit meegeleverd of gedeeld. Geen scraping van akkoorden- of tekstsites, geen audio van streamingdiensten.
8. **Echte hosting met HTTPS.** De microfoon werkt niet in een sandbox, via `file://` of in een chat-artifact. Installeerbaar als PWA, offline na het eerste bezoek.
9. **Zorg voor de stem.** Geen druk om door te gaan; pauzehint bij lang oefenen; harder zingen is nooit het advies.
10. **Toegankelijk.** WCAG 2.2 AA als richtlijn; feedback nooit alleen via kleur.
11. **Geen taalmodel in de app.** Tips zijn regelgebaseerd. Machine-learningmodellen mogen alleen lokaal draaien en alleen waar ze aantoonbaar beter zijn.

## 3. Mandaat: ruimte voor betere ideeën

De PO: *veel hiervan is verouderd en kan mogelijk beter; laat Claude Code kiezen wat beter, slimmer, mooier en veiliger kan.* Alles in §6 tot en met §16 is daarom een voorstel, geen voorschrift. Genoemde bibliotheken zijn kandidaten.

- **Direct doen:** alles wat de app beter laat coachen, eenvoudiger, mooier, nauwkeuriger, sneller, veiliger of robuuster maakt.
- **Doen, met motivatie in `DECISIONS.md`:** afwijken van een beslissing uit §4.1 als je ervan overtuigd bent dat de PO er sneller of met meer plezier door leert. Maak de oorspronkelijke keuze dan waar redelijk instelbaar.
- **Niet doen:** uitgangspunten uit §2 loslaten, of functies toevoegen die de app voller maken zonder het leren beter te maken (geen streaks, badges of ranglijsten).
- **De toets:** leert de PO hier sneller en met meer plezier een tweede stem zingen? Voelt het als een goede coach, niet als een spelletje of een meetinstrument? Zo niet, laat het weg.
- **Formaat `DECISIONS.md`:** per beslissing wat, waarom, welk alternatief, en hoe het terug te draaien is.

## 4. Productbeslissingen

### 4.1 Besloten door de PO (vast, tenzij §3)

| Onderwerp | Beslissing |
|---|---|
| Niveau | Ervaren zanger; harmonie zingen is nieuw |
| Liedjes | Zelf gekozen, bekende nummers. Als testliedjes klassiekers met mooie harmonieën, plus *Take Me Home, Country Roads*, *Somethin' Stupid* en *When You're Gone*: "de tweede stem is daarbij echt uiteenlopend" (bijlage A) |
| Leeraanpak | Stap voor stap, van eenvoudige intervallen (tertsen, kwinten) naar complexere harmonie, met vrije improvisatie in tune als einddoel |
| Stijl | Close harmony (barbershop, gospel) en pop-backing vocals |
| Leren in stukjes | De app laat alleen de hoofdmelodie horen en herhaalt kleine stukjes, waarbij je de tweede stem nazingt tot je hem kent en kunt; daarna met de volledige muziek erbij |
| Modi | Een oefenmodus met pauzes voor feedback en een vrije, doorlopende modus |
| Begeleiding | Eerst concrete tweede stemmen van de app leren, later vrij improviseren met correcties en groen licht |
| Voorbeeld-flow | App speelt een voorbeeld van de tweede stem → jij zingt na → daarna met het origineel |
| Feedback | Eenvoudige realtime feedback plus een gedetailleerde analyse achteraf. "In het moment is het moeilijk te horen wat je goed of fout doet terwijl het liedje klinkt, dus hier moeten we iets slims op bedenken" (§6) |
| Akkoorden | Gratis; automatisch waar mogelijk; gratis online akkoorden als bron |
| Stukjes | Ongeveer 8–10 seconden, een hele regel; instelbaar. Liedstructuur (couplet, refrein, brug) automatisch herkennen |
| Voortgang | Score op toonzuiverheid en harmonie, plus de beste opname van de dag, zodat je je track record over tijd hoort verbeteren |
| Wat je hoort | Alleen de hoofdmelodie is genoeg om mee te oefenen |
| Microfoon | Een gewone telefoon- of laptopmicrofoon moet volstaan |
| Platform | Webapp; stack maakt niet uit, als het werkt |
| Start | Eerst een prototype dat het concept bewijst, voor eigen gebruik |

### 4.2 Herzien in deze briefing

| In de sessie | Nu | Waarom |
|---|---|---|
| Het liedje speelt op een ander apparaat, de app luistert mee via de microfoon | Koptelefoon op; de app speelt zelf melodie en begeleiding. Zonder koptelefoon een speakermodus (§9.2) | De microfoon hoort anders het origineel, inclusief de leadzanger |
| Akkoorden van Ultimate Guitar halen (scraping of API) | Akkoordenblad plakken, of akkoorden kiezen per maat; automatisch herkennen uit een eigen audiobestand als experimentele route | Geen open API; voorwaarden verbieden scraping; songteksten zijn beschermd |
| Structuur via AI-audioanalyse | Eerst uit de data: frases uit rusten in de melodie, secties uit het akkoordenblad of de import | Betrouwbaarder, gratis |
| De drie liedjes van de PO vooraf ingeladen | Alleen publiek-domeinliedjes worden meegeleverd; de drie liedjes zijn testcases voor de importroutes, met een stijlpreset per liedje | Auteursrecht |
| "Met de volledige muziek erbij" | Gesynthetiseerde begeleiding uit de akkoorden; een eigen audiobestand als optie | Werkt voor elk lied |

### 4.3 Aanvullingen in deze briefing

1. **Steunstem die vervaagt** (100 → 60 → 30 → 0%; bij een mislukte poging weer een stap luider).
2. **Beheersingsregel:** 3× achter elkaar *Raak* zonder steunstem.
3. **Inzetnoot** vóór elke poging.
4. **Terugluisteren als kern:** duetmix, alleen jij, jij met de doelstem; tik op een plek voor doelnoot en jouw noot.
5. **"Naar de melodie getrokken"** herkennen en benoemen.
6. **Stembereiktest;** transponeren naar je bereik; boven of onder kiezen.
7. **Latentiekalibratie** en een **koptelefooncheck**.
8. **Inzingen als importroute.**
9. **Opwarmers** tegen een bordun.
10. **Vrij transponeren en vertragen.**
11. **Pauzehint** na ongeveer 20 minuten.
12. **Coachtips alleen in pauzes;** gesproken tips optioneel en standaard uit.

## 5. Scope en fasering

- **Fase 1 — deze opdracht:** volledige leerlus met beoordeling, harmonie-engine, 3–5 ingebouwde publiek-domeinliedjes, importroutes (inzingen, akkoordenblad, MIDI en MusicXML), gesynthetiseerde begeleiding, terugluisteren, track record en PWA. Experimenteel achter een vlag: eigen audiobestand met automatische akkoord- en tempoherkenning.
- **Fase 2 — meer stemmen:** eigen koortje, stemscheiding, duetmodus.
- **Fase 3 — uitbreiding:** native schil, delen, meer stijlen.

**Ontwerpregel:** harmonie-engine en datamodel kunnen meer dan twee stemmen aan.

## 6. De leerlus

| Moment | Wat de app doet |
|---|---|
| Tijdens het zingen | Alleen kijken: rollende notenbaan met melodie, doelnoot als baan, stem als lijn |
| Direct na de frase (< 1 s) | Eén oordeel (*Raak*, *Bijna*, *Nog eens*) en hooguit één tip |
| Terugluisteren | Opname met de melodie samen; per plek doelnoot naast jouw noot |
| Na de sessie | Wat ging goed, waar het schuurt, beste opname van vandaag |

Lus per frase: luister → zing mee met steun → steun vervaagt → zonder steun → beheerst (3× Raak) → koppelen (twee frases, sectie, hele lied in de doorloopmodus) → met de volledige muziek. Vóór elke poging aftellen en inzetnoot. Instelbaar: fraselengte, tempo, toonsoort, voorbeelden, steunstemstappen. De lus loopt vanzelf door; één tik pauzeert.

Doorloopmodus: overzicht per frase met *Oefen deze frase*. Vrije modus: live rustige kleur; achteraf passend, zuiver, eigen lijn. Tips: regelgebaseerd, prioriteit melodievangst → verkeerde noot → te hoog/laag → inzet → vasthouden → compliment; concreet en met plaats.

## 7. Leerpad en niveaus

| Niveau | Vaardigheid |
|---|---|
| 0 Opwarmen | Unisono matchen; intervallen tegen een bordun; terts boven/onder een toonladder |
| 1 Bordun en grondtonen | Eén lange toon onder de melodie; de grondtoon van elk akkoord |
| 2 Parallelle tertsen | Terts boven, daarna terts onder |
| 3 Sexten en wisselen | Sext onder; wisselen tussen terts en sext; kwint als rustpunt |
| 4 Akkoordtonenlijn | Eigen lijn op akkoordtonen, soepel, soms tegenbeweging |
| 5 Begeleid kiezen | De app toont welke tonen passen; jij kiest |
| 6 Vrij improviseren | Groen licht voor passend, zuiver en eigen lijn |

## 8. Harmonie-engine

Invoer: melodie, akkoorden, toonsoort, maatsoort, stembereik. Uitvoer: per soort tweede stem een notenlijst met uitleg per noot. Regels: diatonisch parallel; akkoordtonen op zware tellen en lange noten; geen kruisen, opeenvolgende unisono's/octaven, overmatige intervallen of sprongen groter dan een sext; stapsgewijze beweging, liggende noten, tegenbeweging; binnen het bereik (octaaf verplaatsen of wisselen, met melding); doorgangsnoten stapsgewijs; stijlpresets folk-boven, duet-parallel, pop-backing, close; `validate:content` toetst de handgeschreven stemmen.

## 9. Luisteren en beoordelen

- Microfoon zonder echo-/ruisonderdrukking en AGC; AudioWorklet (+ worker); toonhoogte (pitchy/YIN/pYIN, gemeten), 65–1100 Hz, mediaanfilter, helderheidsdrempel, octaafcorrectie; één klok met latentiecorrectie; opnames in een echt ondersteund formaat.
- Koptelefoonmodus, koptelefooncheck, Bluetooth-advies, latentiekalibratie, speakermodus.
- Beoordeling: toonhoogte per doelnoot over het stabiele deel (±25 groen, ±50 oranje; streng/normaal/mild), octaaf telt als goed, inzet ±150 ms, melodievangst, afdrijven, frasescore 60/20/20 (Raak ≥ 80, Bijna 60–80), stilte geen score.
- Vrije improvisatie: passend/schurend/zuiver/eigen lijn; live alleen kleur; achteraf drie scores en momenten.

## 10. Liedjes

- Ingebouwd: minstens 3, bij voorkeur 5 publiek-domeinliedjes met melodie, akkoorden, secties en minstens twee uitgeschreven tweede stemmen; status en bron in `CREDITS.md`. Bij twijfel weglaten.
- Eigen liedjes: inzingen, akkoordenblad plakken (akkoorden boven tekst, ChordPro, optie alleen akkoorden), MIDI/MusicXML met spoorkeuze, eigen audiobestand (experimenteel). Editor voor noten, akkoorden, secties, transponeren en tempo; akkoordenkiezer per maat.
- Begeleiding uit akkoorden (piano of gitaar, bas, lichte tel), stemachtige melodie en steunstem, licht uit elkaar in de mix.

## 11. Schermen en navigatie

Routes: `#/welkom`, `#/`, `#/liedjes`, `#/liedjes/:id`, `#/liedjes/nieuw`, `#/liedjes/:id/bewerken`, `#/oefenen/:songId/:sectionId`, `#/terugluisteren/:takeId`, `#/voortgang`, `#/opwarmen`, `#/instellingen`, `#/over`. Oefenscherm: één focuspunt (de notenbaan), minimale bediening, tijdens zingen alleen baan en pauzevlak, leesbaar op armlengte, portret en landschap, Wake Lock, tekst klein onder de baan.

## 12. Voortgang en track record

Per poging oordeel, score, tip, toonhoogtelijn en opname. Beste opname van de dag per lied/frase/niveau; overige 7 dagen (instelbaar), vastpinnen. Track record per frase met tijdlijn, grafiek en *Luister je groei*. Geen streaks of badges. IndexedDB, persistente opslag, export/import, wissen met dubbele bevestiging.

## 13. Technische architectuur

Vite + React + TypeScript strict, Tailwind + tokens, HashRouter, Zustand, IndexedDB met migraties, Zod, vite-plugin-pwa, Web Audio + AudioWorklet, Vitest, Playwright, ESLint + Prettier. Eén AudioContext, ontgrendeld in een tik; bussen met eigen volume en masterlimiet; microfoon nooit naar de uitgang; iOS expliciet testen; Wake Lock. GitHub Pages via Actions (`base: './'`, HashRouter, CSP `'self'`), deploy vanaf mijlpaal 1. Repositories achter de stores, `clock.now()`, domeinlogica puur. Dev-paneel (`?dev=1`). Testen zonder zanger: testsignalen, unit-tests van de detectie, e2e met nep-microfoon, testprotocol voor de PO.

## 14. Datamodel

Zie `src/domain/types.ts` (Note, ChordEvent, Section, HarmonyLine, Song, PitchFrame, ScoreBreakdown, Take, Progress, VoiceProfile, Settings).

## 15. Privacy, auteursrecht en stem

Alles lokaal, geen externe verzoeken; export met melding dat het je stem bevat. Alleen publiek domein meeleveren; eigen liedjes lokaal; teksten optioneel. Licenties bij voorkeur MIT/Apache/BSD (Essentia AGPL alleen met notitie). Opwarmers, pauzehint, nooit "harder", geen medische claims.

## 16. Design

Eén focuspunt; leesbaar op armlengte; kleur met betekenis maar nooit alleen kleur; thema volgt het systeem; geen emoji, verlopen of glaseffecten; één iconenset, één afrondingsmaat, max. twee lettertypen; functionele beweging, 60 fps, reduced motion; woorden *Raak*, *Bijna*, *Nog eens* (nooit "Fout"); tikvlakken ≥ 48 px, primaire knoppen 56 px; WCAG 2.2 AA; leeg-, laad- en foutstaten in de toon van een coach.

## 17. Valkuilen uit het prototype

Nep-score uit `Math.random()`; verzonnen tweede stemmen en stijllabels; stilte op mobiel (kale sinus, nieuwe AudioContext per noot, geen ontgrendeling); onbetrouwbare toonhoogte op de hoofdthread; meeluisteren via de speaker; opnames weg na herladen (blob-URL's in localStorage, verkeerd MIME-label); dubbele handlers; draaien in een chat-artifact; scraping van Ultimate Guitar; drukte; geen types, geen tests, alles in één bestand.

## 18. Acceptatiecriteria

**Platform:** HTTPS (Pages), deeplinks, PWA, offline, updatemelding · microfoon en geluid op Android Chrome en iOS Safari na één tik · geen verzoeken buiten de eigen origin · data en opnames blijven bewaard; persistente opslag; export/import/wissen.
**Audio en beoordeling:** toonhoogte 65–1000 Hz mediane fout ≤ 5 cent zonder octaaffouten; zingen tot lijn ≤ 100 ms · na kalibratie opname en begeleiding binnen ±30 ms · koptelefooncheck en speakermodus · fake-microfoontests voor alle scenario's · geen willekeur; reproduceerbaar.
**Leerlus:** oefenmodus per frase t/m hele lied · inzetnoot, aftellen, tempo, transponeren, fraselengte · binnen 1 s één oordeel en hooguit één tip · doorloopmodus · terugluisteren · vrije modus · opwarmers.
**Harmonie-engine:** bordun, grondtonen, terts boven, terts onder, sext onder, akkoordtonen binnen bereik, unit-getest · uitleg per noot · `validate:content` slaagt.
**Liedjes:** minstens 3 ingebouwde publiek-domeinliedjes (waaronder Amazing Grace) · akkoordenblad plakken · MIDI en MusicXML · inzingen · stijlpresets bijlage A · begeleiding uit akkoorden · (experimenteel) eigen audiobestand.
**Voortgang:** beste opname van de dag; tijdlijn, grafiek, *Luister je groei*; opruimen en vastpinnen.
**Kwaliteit en design:** unit-tests · Playwright-smoke · screenshots 390×844 portret en landschap, 820×1180 · Lighthouse mobiel Accessibility ≥ 95, Performance ≥ 90 · README, CLAUDE, DECISIONS, CREDITS, RAPPORT.

## 19. Open beslispunten (standaard)

Naam "Tweede Stem" (+ 5–10 voorstellen) · tolerantie ±25/±50; streng 15, normaal 25, mild 35 · 3× Raak · steunstem 100 → 60 → 30 → 0 · fraselengte een regel · beste per dag, overige 7 dagen · boven/onder automatisch · speakermodus · gesproken tips uit · C D E met ♯ ♭, optioneel do-re-mi · GitHub Pages.

## 20. Roadmap

Fase 2: eigen koortje, stemscheiding, duetmodus, synchronisatie. Fase 3: native schil, delen, meer stijlen, Engelstalige versie.

## 21. Werkafspraken

Nederlands met de PO, code in het Engels · autonoom · feiten controleren of weglaten · mijlpalen 1–10 met commit per mijlpaal · zelfcontrole na elke mijlpaal; aparte reviewer aan het eind · eindrapport in de chat en als `RAPPORT.md` (wat werkt + URL, metingen, afwijkingen, beperkingen, handmatige stappen, testprotocol, 5–10 naamvoorstellen, vragen in het vraagformat van de PO).

## Bijlage A — De drie liedjes van de PO

| Liedje | Karakter tweede stem | Preset · niveau |
|---|---|---|
| *Take Me Home, Country Roads* | Folk/country, invallen in het refrein, terts boven | `folk-boven` · 2 → 4 |
| *Somethin' Stupid* | Doorlopend tweestemmig, zacht, parallel | `duet-parallel` · 2 → 3 |
| *When You're Gone* | Afwisselend solo en samen, pop-backing, ander register | `pop-backing` · 3 → 4 |

Niet meeleveren (beschermd); testcases voor de importroutes. De PO kan de echte tweede stem van de plaat inzingen als eigen lijn.

## Bijlage B — Voorbeeldtips

Raak: "Raak. Je hield de terts de hele frase vast." · Melodievangst: "Op de derde noot belandde je op de melodie. Houd je eigen toon vast en luister naar de afstand." · Te laag: "Mooi, alleen aan het eind zakte je iets weg. Blijf boven op de toon." · Verkeerde noot: "Bijna. Op de vierde noot is het een D, jij zong een C. Luister even terug." · Octaaf: "Raak, een octaaf lager. De lijn klopt." · Inzet: "Je kwam iets laat binnen. Adem een tel eerder in." · Vasthouden: "De lange noot wiebelde. Steun hem met je adem." · Steunstem weg: "Je doet het nu zonder steun. Nog twee keer zo, dan is deze frase van jou." · Beheerst: "Deze frase zit. Zullen we hem aan de volgende koppelen?" · Vrij: "Op *home* koos je de sext. Dat klonk mooi." · Niet gehoord: "Ik hoorde je niet. Staat je microfoon aan?" · Pauze: "Je zingt al twintig minuten. Even water en een paar minuten rust?" · **Nooit:** "Fout", "Slecht", "Zing harder", nep-enthousiasme.
