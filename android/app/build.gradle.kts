plugins {
    alias(libs.plugins.android)
    alias(libs.plugins.compose)
}
android {
    namespace = "dev.tandem.app"
    compileSdk = 37
    compileSdkMinor = 2
    buildToolsVersion = "37.0.0"
    defaultConfig {
        applicationId = "dev.tandem.app"
        minSdk = 31
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        // Every phone that can run Tandem has a 64-bit ARM chip. -Puniversal also covers the emulator.
        if (!providers.gradleProperty("universal").isPresent) ndk { abiFilters += "arm64-v8a" }
    }
    buildTypes {
        release {
            // Animations are far smoother than in a debug build. Signed with the debug key until there is a store to publish to.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"),"proguard-rules.pro")
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    testOptions.unitTests.isIncludeAndroidResources = true
    testOptions.unitTests.all {
        it.maxHeapSize = "900m"
        it.systemProperty("java.net.preferIPv4Stack","true")
        it.systemProperty("maven.repo.local",gradle.gradleUserHomeDir.resolve("robolectric").absolutePath)
        // -Pfilm=<folder> writes the pictures for the video. FilmTest is skipped without it.
        providers.gradleProperty("film").orNull?.let { folder ->
            it.systemProperty("film",folder)
            // Waiting inside the app follows the film's clock too, not the one on the wall.
            it.systemProperty("kotlinx.coroutines.main.delay","true")
        }
        it.systemProperty("java.io.tmpdir",layout.buildDirectory.dir("tmp/test").get().asFile.apply { mkdirs() }.absolutePath)
    }
    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
dependencies {
    implementation(platform(libs.bom))
    implementation(libs.ui)
    implementation(libs.foundation)
    implementation(libs.material)
    implementation(libs.activity)
    implementation(libs.fragment)
    implementation(libs.glance)
    implementation(libs.zxing)
    implementation(libs.http)
    implementation(libs.terminal)
    implementation(libs.json)
    testImplementation(libs.junit)
    testImplementation("org.robolectric:robolectric:4.18.1")
}
