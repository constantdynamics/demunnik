import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
}

// ---------------------------------------------------------------------------
// Version: package.json "version" (MAJOR.MINOR.PATCH) is the single source.
// versionCode = major*10000 + minor*100 + patch, so every release must raise it
// (Android only installs an update over the old app with a higher versionCode).
// ---------------------------------------------------------------------------
val packageJson = rootDir.resolve("../package.json")
val appVersion: String = run {
    @Suppress("UNCHECKED_CAST")
    val json = JsonSlurper().parse(packageJson) as Map<String, Any?>
    json["version"] as? String ?: throw GradleException("package.json heeft geen \"version\"")
}
val appVersionCode: Int = run {
    val m = Regex("""^(\d+)\.(\d+)\.(\d+)$""").matchEntire(appVersion)
        ?: throw GradleException("package.json version \"$appVersion\" is geen MAJOR.MINOR.PATCH")
    val (major, minor, patch) = m.destructured.toList().map { it.toInt() }
    if (minor > 99 || patch > 99) {
        throw GradleException("minor en patch moeten onder de 100 blijven (versionCode-schema)")
    }
    major * 10000 + minor * 100 + patch
}

// ---------------------------------------------------------------------------
// Release signing: only from environment variables, never from a file in the repo.
// Without them a release build fails; it never falls back to the debug key.
// ---------------------------------------------------------------------------
val signingVars = listOf(
    "DEMUNNIK_KEYSTORE_FILE",
    "DEMUNNIK_KEYSTORE_PASSWORD",
    "DEMUNNIK_KEY_ALIAS",
    "DEMUNNIK_KEY_PASSWORD",
)
val signingEnv: Map<String, String> = signingVars
    .mapNotNull { name -> System.getenv(name)?.takeIf { it.isNotEmpty() }?.let { name to it } }
    .toMap()
val missingSigningVars = signingVars.filter { it !in signingEnv }

android {
    namespace = "nl.demunnik.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "nl.demunnik.app"
        minSdk = 26
        targetSdk = 35
        versionCode = appVersionCode
        versionName = appVersion
    }

    signingConfigs {
        create("release") {
            if (missingSigningVars.isEmpty()) {
                storeFile = file(signingEnv.getValue("DEMUNNIK_KEYSTORE_FILE"))
                storePassword = signingEnv.getValue("DEMUNNIK_KEYSTORE_PASSWORD")
                keyAlias = signingEnv.getValue("DEMUNNIK_KEY_ALIAS")
                keyPassword = signingEnv.getValue("DEMUNNIK_KEY_PASSWORD")
            }
            // minSdk 26: APK Signature Scheme v2 + v3 (v3 allows key rotation later). No v1 (JAR).
            enableV1Signing = false
            enableV2Signing = true
            enableV3Signing = true
            enableV4Signing = false
        }
    }

    buildTypes {
        getByName("release") {
            isDebuggable = false
            isMinifyEnabled = false
            isShrinkResources = false
            signingConfig = signingConfigs.getByName("release")
            // android/ is not the git root, so AGP would only write an empty error record.
            vcsInfo.include = false
        }
        getByName("debug") {
            // A debug build installs next to the real app and can never overwrite its data.
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // No Google-encrypted dependency block in the APK signing block.
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }

    lint {
        abortOnError = true
        checkReleaseBuilds = true
    }
}

tasks.withType<JavaCompile>().configureEach {
    options.compilerArgs.addAll(listOf("-Xlint:all", "-Werror"))
}

dependencies {
    // Test-only (JVM unit tests of the pure-Java classes); nothing of this ends up in the APK.
    testImplementation("junit:junit:4.13.2")
}

// Fail early and clearly when a build would package an app without its web assets,
// or a release without the real signing key.
gradle.taskGraph.whenReady {
    val paths = allTasks.map { it.path }.toSet()
    val packagesApp = paths.any { it == "${project.path}:packageRelease" || it == "${project.path}:packageDebug" }
    val signsRelease = paths.any {
        it == "${project.path}:packageRelease" || it == "${project.path}:signReleaseBundle"
    }
    if (packagesApp && !file("src/main/assets/www/index.html").isFile) {
        throw GradleException(
            "Webbestanden ontbreken in app/src/main/assets/www. " +
                "Draai eerst in de repo-root: npm run build:apk && npm run apk:assets",
        )
    }
    if (signsRelease) {
        if (missingSigningVars.isNotEmpty()) {
            throw GradleException(
                "Release-ondertekening ontbreekt: zet ${missingSigningVars.joinToString(", ")}. " +
                    "Een release wordt nooit met de debug-sleutel ondertekend (zie android/README.md).",
            )
        }
        val ks = file(signingEnv.getValue("DEMUNNIK_KEYSTORE_FILE"))
        if (!ks.isFile) {
            throw GradleException("DEMUNNIK_KEYSTORE_FILE wijst niet naar een bestand: $ks")
        }
        // javac is the JDK that runs Gradle: a release built by hand must use the same one as CI
        // (setup-java 17), or its classes, and so the APK, can differ.
        if (JavaVersion.current() != JavaVersion.VERSION_17) {
            throw GradleException(
                "Een release bouw je met JDK 17, net als de CI (nu JDK ${JavaVersion.current()}). " +
                    "Zet JAVA_HOME op een JDK 17 (zie android/README.md).",
            )
        }
    }
}
