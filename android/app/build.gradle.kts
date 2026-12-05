plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing: values come from ~/.gradle/gradle.properties or environment variables
// (PHONEBOX_STORE_FILE, PHONEBOX_STORE_PASSWORD, PHONEBOX_KEY_ALIAS, PHONEBOX_KEY_PASSWORD).
// Without them, release builds fall back to the debug key so the project still builds anywhere.
fun signingValue(name: String): String? =
    (project.findProperty(name) as String?) ?: System.getenv(name)

android {
    namespace = "net.oxog.phonebox.deskpanel"
    compileSdk = 35

    defaultConfig {
        applicationId = "net.oxog.phonebox.deskpanel"
        minSdk = 21 // Android 5.0; see CONTRIBUTING.md before changing it
        targetSdk = 35
        versionCode = 67
        versionName = "0.10.13"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        val storeFile = signingValue("PHONEBOX_STORE_FILE")
        if (storeFile != null && file(storeFile).exists()) {
            create("release") {
                this.storeFile = file(storeFile)
                storePassword = signingValue("PHONEBOX_STORE_PASSWORD")
                keyAlias = signingValue("PHONEBOX_KEY_ALIAS")
                keyPassword = signingValue("PHONEBOX_KEY_PASSWORD")
            }
        }
    }

    // Three apps from one source. The PhoneBox agent finds the app on the phone by its package name (its USB key
    // provider, "dumpsys package", "am start"), so only the builds that keep it can use USB with the official agent.
    //   stock:      the PhoneBox panel, versioned like the GitHub releases (the agent updates it).
    //   dock:       PhoneDock for your own phone: the PhoneBox package name, so USB keeps working; it replaces the
    //               PhoneBox app. Its version is above any release, so the agent's phone-app update never replaces it.
    //   dockPublic: PhoneDock to share: its own package name, so it installs beside PhoneBox and never replaces it.
    //               It connects over Wi-Fi (the agent's QR pairing); USB needs an agent that knows this name.
    flavorDimensions += "ui"
    productFlavors {
        create("stock") {
            dimension = "ui"
            manifestPlaceholders["appLabel"] = "PhoneBox"
            buildConfigField("String", "PANEL_PAGE", "\"index.html\"")
        }
        create("dock") {
            dimension = "ui"
            versionCode = 9900
            versionName = "99.0.0-phonedock"
            manifestPlaceholders["appLabel"] = "PhoneDock"
            buildConfigField("String", "PANEL_PAGE", "\"dock/index.html\"")
        }
        create("dockPublic") {
            dimension = "ui"
            applicationId = "dev.sharmaronit.phonedock"
            versionCode = 1
            versionName = "1.0.0"
            manifestPlaceholders["appLabel"] = "PhoneDock"
            buildConfigField("String", "PANEL_PAGE", "\"dock/index.html\"")
        }
    }
    // the public build has the same icon as the private one
    sourceSets["dockPublic"].res.srcDirs("src/dock/res")

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    lint {
        // Unsupported framework calls can crash old phones before the panel opens.
        fatal += "NewApi"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    testImplementation("junit:junit:4.13.2")
    // android.jar's org.json is a stub on the JVM; the real one lets the unit tests build and read JSON
    testImplementation("org.json:json:20240303")
}
