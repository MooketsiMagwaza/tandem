# Releasing

1. Everything in [Testing](TESTING.md) is green on `develop`.
2. Pick the version and its name from [Versions](VERSIONS.md). Set the number in `core/proto/Cargo.toml`, `core/tandemd/Cargo.toml`,
   `desktop/src-tauri/Cargo.toml` and `android/app/build.gradle.kts`, where `versionCode` follows from it. `node --test` in `desktop/` fails if they differ.
3. Give the version in the changelog its date: the day it is published.
4. Merge into `develop`, then `develop` into `main` with a merge commit. Tag it: `git tag -a v0.1.0 -m "Tandem 0.1.0 Axle"`.
5. Build, with the release key for the phone app:

```sh
(cd core && cargo build --release --locked)
(cd desktop/src-tauri && cargo build --release --locked)
packaging/deb.sh dist                                  # service and window for Debian and Ubuntu
export TANDEM_KEYSTORE=/path/to/tandem.jks             # and TANDEM_KEYSTORE_PASSWORD
apk=android/app/build/outputs/apk/release/app-release.apk   # both builds write this file, so each is copied away
(cd android && ./gradlew :app:assembleRelease) && cp "$apk" dist/tandem-arm64.apk                    # phones
(cd android && ./gradlew :app:assembleRelease -Puniversal) && cp "$apk" dist/tandem-universal.apk    # the emulator too
for f in dist/tandem-*.apk; do apksigner verify --print-certs "$f"; done    # both must name your key, not "Android Debug"
```

6. Install both on a clean machine. Then add checksums and publish. The changelog entry is the text of the release.

## The release key

Android refuses an update signed with another key, so there is one key for good. Make it once and keep a copy somewhere safe. It never goes in the repository.

```sh
keytool -genkeypair -keystore tandem.jks -alias tandem -keyalg RSA -keysize 4096 -validity 10000
```

Without `TANDEM_KEYSTORE` the build uses the debug key, which is fine for your own phone but not for a download.
