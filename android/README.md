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

## Versie

`version` in `package.json` is de bron: `versionName` = die tekst, `versionCode` =
major·10000 + minor·100 + patch (1.1.0 → 10100). Elke release moet die verhogen.

## Bouwen

Nodig: Node 22, JDK 17, Android SDK met `platforms;android-35` en `build-tools;35.0.0`
(`ANDROID_HOME` gezet).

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

GitHub-secrets voor `.github/workflows/android.yml`:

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
sha256sum -c demunnik-1.1.0.apk.sha256
$ANDROID_HOME/build-tools/35.0.0/apksigner verify --print-certs demunnik-1.1.0.apk
$ANDROID_HOME/build-tools/35.0.0/aapt2 dump permissions demunnik-1.1.0.apk   # alleen de twee
```

## Onderhoud

- Vastgepinde versies: Android Gradle Plugin 8.13.2, Gradle 8.14.3 (wrapper met
  `distributionSha256Sum`; de CI controleert ook de SHA-256 van `gradle-wrapper.jar`), Java 17,
  compile/targetSdk 35, minSdk 26.
- `gradle/verification-metadata.xml` legt de SHA-256 van elke bouwafhankelijkheid vast. Na een
  upgrade opnieuw maken (liefst met een lege `GRADLE_USER_HOME`) en de diff nakijken:
  `./gradlew --write-verification-metadata sha256 help testDebugUnitTest assembleDebug assembleRelease lintDebug lintRelease`.
- Launcher-icoon: `npm run icons:android` (zelfde tekening als `public/icon-512.png`).
