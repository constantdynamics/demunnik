# De Munnik voor Android (APK)

Een kleine schil in gewoon Java om dezelfde webapp: één `WebView`, geen bibliotheken van derden
(ook geen androidx), alle webbestanden in de APK.

## Wat de APK doet en laat

- **Permissies:** alleen de microfoon (`RECORD_AUDIO`, plus `MODIFY_AUDIO_SETTINGS` die de WebView
  voor `getUserMedia` nodig heeft). Geen `INTERNET`: de app kán niets versturen. Geen tracking,
  geen statistieken (WebView-metrics en Safe Browsing staan uit in het manifest).
- **Offline:** de webbuild (`npm run build:apk` → `dist-apk/`) zit in `assets/www` en wordt
  geserveerd op `https://appassets.androidplatform.net/` (`AssetResolver.java`). Elk ander adres
  wordt geweigerd; onbekende paden en bestandstypen geven 404.
- **Microfoon:** alleen voor de eigen pagina, alleen audio, pas na de Android-toestemming.
- **Bestanden:** kiezen via het systeemvenster (`ACTION_OPEN_DOCUMENT`), bewaren via "opslaan als"
  (`ACTION_CREATE_DOCUMENT`). Geen opslagpermissie.
- **Geen back-up naar Google** en geen apparaat-naar-apparaat-overdracht. Naar een nieuwe telefoon
  verhuizen gaat met de back-up in Instellingen.
- **Updates:** geen updatecheck. Een nieuwere APK installeer je over de oude heen; de gegevens
  blijven staan zolang `applicationId` (`nl.demunnik.app`) en de sleutel gelijk blijven en
  `versionCode` hoger is.

Brug naar de webapp (`window.DeMunnikAndroid`, gebruikt via `src/lib/platform.ts`):
`saveFile(fileName, mimeType, base64Data)`, `keepScreenOn(on)`, `version()`.

## Bekende grenzen

- **Back-up in de app tot 90 MB.** De brug krijgt het bestand als één base64-tekst; de WebView
  geeft die in één IPC-bericht door aan Java en Chromium begrenst zo'n bericht (128 MiB bij de
  klassieke IPC, 256 MiB bij Mojo). Boven 90 MB zegt de app dat de back-up te groot is (`ANDROID_SAVE_MAX_BYTES`
  in `src/lib/platform.ts`). Die grens is afgeleid, niet gemeten: probeer vóór de release op de
  telefoon van de PO een back-up van rond de 50 en 90 MB. De schil schrijft het bestand in
  stukken naar de cache en houdt het nooit in zijn geheel in het geheugen.
- **Microfoon:** zodra de app uit beeld gaat (Home, andere app, scherm uit) gaat de microfoon
  dicht; een oefening pauzeert. Bij de volgende start gaat hij weer open.
- **Donkere modus, lettergrootte, schermgrootte of taal wisselen** maakt de activity opnieuw: de
  pagina laadt opnieuw op dezelfde plek, maar een lopende oefening begint opnieuw. Een open
  "opslaan als"-venster overleeft dat wel. Zo gelaten omdat niet is nagegaan of de WebView een
  nieuw kleurschema zonder herstart oppakt; zonder dat bleef de app na een wissel in het oude
  thema hangen. Een keuze voor de beheerder (`uiMode` in `configChanges`, dan op een telefoon
  testen).
- **Systeembalken volgen de donkere modus van de telefoon**, niet de Thema-keuze in de app. Kies
  je in de app een ander thema dan de telefoon, dan hebben de balken boven en onder de andere
  kleur. Netjes oplossen vraagt een extra brugmethode (bijvoorbeeld `setTheme`) of een WebView
  die zelf onder de balken tekent; dat is een keuze voor later.

## Versie

`version` in `package.json` is de bron: `versionName` = die tekst, `versionCode` =
major·10000 + minor·100 + patch (1.2.0 → 10200). Elke release moet die verhogen.

## Bouwen

Nodig: Node 22, JDK 17, Android SDK met `platforms;android-35` en `build-tools;35.0.0`
(`ANDROID_HOME` gezet). Een release bouw je met JDK 17, net als de CI; met een andere JDK stopt
de build (andere javac, dus mogelijk een andere APK dan die van de CI).

```sh
npm ci
npm run test:android        # JVM-unit-tests van de schil (geen sleutel nodig)

export DEMUNNIK_KEYSTORE_FILE=/pad/buiten/de/repo/demunnik-release.jks
export DEMUNNIK_KEYSTORE_PASSWORD=…  DEMUNNIK_KEY_ALIAS=demunnik  DEMUNNIK_KEY_PASSWORD=…
npm run apk                 # build:apk → apk:assets → gradlew assembleRelease
# → android/app/build/outputs/apk/release/app-release.apk
```

Zonder die vier variabelen stopt een release-build met een duidelijke melding; hij valt nooit
terug op de debug-sleutel. Een debug-build (`assembleDebug`) heet "De Munnik (test)", heeft
`nl.demunnik.app.debug` als id en raakt de echte app dus nooit.

## De sleutel (eenmalig, door de beheerder)

```sh
keytool -genkeypair -v -keystore demunnik-release.jks -storetype PKCS12 \
  -alias demunnik -keyalg RSA -keysize 4096 -validity 10000
```

Bij PKCS12 is het sleutelwachtwoord gelijk aan het keystore-wachtwoord. Bewaar bestand en
wachtwoord buiten de repo (wachtwoordmanager plus een offline kopie). **Sleutel kwijt = geen
updates meer**: dan moet de app eraf, en daarmee de gegevens op de telefoon.

### GitHub: omgeving `release` (eenmalig)

De workflow (`.github/workflows/android.yml`) heeft twee jobs. `web` draait `npm ci`, lint, tests
en de webbuild, zonder geheimen. `apk` krijgt op een schone machine alleen die webbuild en
ondertekent met Gradle; daar draait geen npm. Alleen `apk` gebruikt de omgeving `release`.

1. Settings → Environments → New environment: `release`.
2. Deployment branches and tags: **Selected branches** → alleen de standaardbranch (nu
   `claude/dreamy-archimedes-nqivsl`; maak je later `main` de standaard, zet die dan hier).
   Een andere branch met een aangepaste workflow komt dan niet bij de sleutel.
3. Zet de vier secrets hieronder als **environment secrets** in `release` (niet als
   repository-secrets; staan ze daar al, verwijder ze daar).
4. Eventueel: Required reviewers, dan wacht elke ondertekening op een akkoord.
5. Eventueel: repository-variabele `DEMUNNIK_CERT_SHA256` met de SHA-256 van het certificaat
   (staat na de eerste run in de log). Dan faalt een run die met een andere sleutel ondertekent;
   zo'n APK zou toch niet over de app van de PO heen installeren.

Secrets in de omgeving `release`:

| Secret                       | Inhoud                                                          |
| ---------------------------- | --------------------------------------------------------------- |
| `DEMUNNIK_KEYSTORE_BASE64`   | `base64 -w0 demunnik-release.jks` (macOS: `base64 -i …`)        |
| `DEMUNNIK_KEYSTORE_PASSWORD` | keystore-wachtwoord                                             |
| `DEMUNNIK_KEY_ALIAS`         | `demunnik`                                                      |
| `DEMUNNIK_KEY_PASSWORD`      | sleutelwachtwoord (bij PKCS12 hetzelfde als het keystore-wachtwoord) |

Zonder `DEMUNNIK_KEYSTORE_BASE64` bouwt en test de workflow de schil wel, maar ondertekent en
uploadt hij niets (een melding zegt dat; de run blijft groen).

## Een nieuwe versie uitbrengen

1. Verhoog `version` in `package.json`.
2. Push naar de standaardbranch (of Actions → Android-APK → Run workflow).
3. Download het artifact `demunnik-<versie>-apk`: de APK en zijn `.sha256`. In de log staat de
   SHA-256 van het certificaat; die moet altijd dezelfde zijn.
4. Installeer de APK over de oude heen.

Zelf nakijken:

```sh
sha256sum -c demunnik-1.2.0.apk.sha256
$ANDROID_HOME/build-tools/35.0.0/apksigner verify --print-certs demunnik-1.2.0.apk
$ANDROID_HOME/build-tools/35.0.0/aapt2 dump permissions demunnik-1.2.0.apk   # alleen de twee
```

## Onderhoud

- Vastgepinde versies: Android Gradle Plugin 8.13.2, Gradle 8.14.3 (wrapper met
  `distributionSha256Sum`; de CI controleert ook de SHA-256 van `gradle-wrapper.jar`), Java 17,
  compile/targetSdk 35, minSdk 26.
- `gradle/verification-metadata.xml` legt de SHA-256 van elke bouwafhankelijkheid vast. Na een
  upgrade opnieuw maken (liefst met een lege `GRADLE_USER_HOME`) en de diff nakijken:
  `./gradlew --write-verification-metadata sha256 help testDebugUnitTest assembleDebug assembleRelease lintDebug lintRelease`.
  Dat draait `assembleRelease`, dus met JDK 17 en met de vier `DEMUNNIK_*`-variabelen gezet
  (een wegwerp-testsleutel buiten de repo is genoeg); anders stopt de build voordat de
  release-afhankelijkheden (lintVital, ondertekening) zijn vastgelegd.
- Launcher-icoon: `npm run icons:android` (zelfde tekening als `public/icon-512.png`).
