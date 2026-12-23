plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.kapt")
}
android {
    namespace = "com.priority.crm"
    compileSdk = 35
    defaultConfig {
        // Production default. Override only for local QA: -PcrmBackendUrl=https://host:port
        val crmBackendUrl = providers.gradleProperty("crmBackendUrl").getOrElse("https://prioritycrm.vercel.app")
        applicationId = providers.gradleProperty("crmApplicationId").getOrElse("com.priority.crm")
        minSdk = 26
        targetSdk = 35
        versionCode = 4
        versionName = "1.1.0"
        resValue("string", "app_name", providers.gradleProperty("crmAppName").getOrElse("Priority CRM"))
        buildConfigField("String", "CRM_BACKEND_URL", "\"${crmBackendUrl.trimEnd('/')}\"")
        // FLAG_SECURE stays on for every distributed build; QA screenshot builds pass -PcrmAllowScreenshots=true.
        buildConfigField("boolean", "ALLOW_SCREENSHOTS", providers.gradleProperty("crmAllowScreenshots").getOrElse("false"))
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    flavorDimensions += "distribution"
    productFlavors {
        create("standard") { dimension = "distribution"; buildConfigField("boolean", "CALL_LOG_ENABLED", "false") }
        create("internal") { dimension = "distribution"; buildConfigField("boolean", "CALL_LOG_ENABLED", "true") }
    }
    signingConfigs {
        create("release") {
            val keystorePath = providers.gradleProperty("crmKeystorePath").orNull ?: System.getenv("CRM_KEYSTORE_PATH")
            if (!keystorePath.isNullOrBlank()) {
                storeFile = file(keystorePath)
                storePassword = providers.gradleProperty("crmKeystorePassword").orNull ?: System.getenv("CRM_KEYSTORE_PASSWORD")
                keyAlias = providers.gradleProperty("crmKeyAlias").orNull ?: System.getenv("CRM_KEY_ALIAS")
                keyPassword = providers.gradleProperty("crmKeyPassword").orNull ?: System.getenv("CRM_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            val releaseSigning = signingConfigs.getByName("release")
            if (releaseSigning.storeFile != null) {
                signingConfig = releaseSigning
            }
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    sourceSets {
        getByName("androidTest").assets.srcDir("$projectDir/schemas")
        // Local device QA only (tools/qa-server.mjs): debug builds trust a throwaway CA for 10.0.2.2.
        // Never set for distributed builds; release and default debug builds are unaffected.
        providers.gradleProperty("crmQaCaDir").orNull?.let { qa ->
            getByName("debug") { res.srcDir("$qa/res"); manifest.srcFile("$qa/AndroidManifest.xml") }
        }
    }
    packaging { resources { excludes += setOf("META-INF/LICENSE.md", "META-INF/LICENSE-notice.md") } }
}
// Release tasks must use an explicitly configured keystore. Unsigned outputs are
// available only when the caller labels the build as local QA with this property.
tasks.matching { it.name.startsWith("pre") && it.name.endsWith("ReleaseBuild") }.configureEach {
    doFirst {
        val allowUnsignedQa = providers.gradleProperty("crmAllowUnsignedRelease").orNull == "true"
        val releaseSigning = android.signingConfigs.getByName("release")
        val signingReady = releaseSigning.storeFile != null && !releaseSigning.storePassword.isNullOrBlank() &&
            !releaseSigning.keyAlias.isNullOrBlank() && !releaseSigning.keyPassword.isNullOrBlank()
        check(signingReady || allowUnsignedQa) {
            "Release signing credentials are required. Configure CRM_KEYSTORE_PATH, CRM_KEYSTORE_PASSWORD, CRM_KEY_ALIAS and CRM_KEY_PASSWORD; use -PcrmAllowUnsignedRelease=true only for a non-distributable local QA build."
        }
    }
}
kapt { arguments { arg("room.schemaLocation", "$projectDir/schemas") } }
dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material3:material3-window-size-class")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.navigation:navigation-compose:2.8.5")
    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    kapt("androidx.room:room-compiler:2.6.1")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    // Encrypted Room database (SQLCipher); key wrapped by Android Keystore.
    implementation("net.zetetic:sqlcipher-android:4.6.1@aar")
    implementation("androidx.sqlite:sqlite-ktx:2.4.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    androidTestImplementation(platform("androidx.compose:compose-bom:2024.12.01"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
    androidTestImplementation("androidx.test:core-ktx:1.7.0")
    androidTestImplementation("androidx.room:room-testing:2.6.1")
    androidTestImplementation("androidx.work:work-testing:2.10.0")
}
