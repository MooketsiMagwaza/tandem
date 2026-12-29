# Releasing

1. Everything in [Testing](TESTING.md) is green on `develop`.
2. Pick the version and its name from [Versions](VERSIONS.md). Set the number in `core/proto/Cargo.toml`, `core/tandemd/Cargo.toml`,
   `desktop/src-tauri/Cargo.toml` and `android/app/build.gradle.kts`, and work out its `versionCode` as [Versions](VERSIONS.md) says. `node --test` in `desktop/` fails if any of them is wrong.
3. Give the version in the changelog its date: the day it is published.
4. Merge into `develop`, then `develop` into `main` with a merge commit. Tag it: `git tag -a v0.1.0 -m "Tandem 0.1.0 Axle"`.
5. Build, with the release key for the phone app:

```sh
(cd core && cargo build --release --locked)
(cd desktop/src-tauri && cargo build --release --locked)
mkdir -p dist
packaging/deb.sh dist                                  # service and window for Debian and Ubuntu
export TANDEM_KEYSTORE=/path/to/tandem.jks             # and TANDEM_KEYSTORE_PASSWORD
apk=android/app/build/outputs/apk/release/app-release.apk   # both builds write this file, so each is copied away
(cd android && ./gradlew :app:assembleRelease) && cp "$apk" dist/tandem-arm64.apk                    # phones
(cd android && ./gradlew :app:assembleRelease -Puniversal) && cp "$apk" dist/tandem-universal.apk    # the emulator too
for f in dist/tandem-*.apk; do apksigner verify --print-certs "$f"; done    # both must name your key, not "Android Debug"
```

6. Install both on a clean machine. Then add checksums and publish. The changelog entry is the text of the release.

## Candidates

A minor version is tried on real devices first. A candidate goes through the same steps with these differences:

- The number is `0.2.0-rc.1`, and the changelog heading carries it too: `## 0.2.0-rc.1 Bell, a candidate`.
- The tag is `v0.2.0-rc.1`, and the release on GitHub is marked as a pre-release.
- After it, only fixes go in. The release follows about a week later and must install over the candidate without pairing again.

## The release key

Android refuses an update signed with another key, so there is one key for good. Make it once and keep a copy somewhere safe. It never goes in the repository.

```sh
keytool -genkeypair -keystore tandem.jks -alias tandem -keyalg RSA -keysize 4096 -validity 10000
```

Without `TANDEM_KEYSTORE` the build uses the debug key, which is fine for your own phone but not for a download.

## The website

GitHub builds, checks and publishes `site/` whenever `main` changes it. To correct the website between releases, merge a green `develop` into `main` without a tag.

## Build downloads on GitHub

Run **Actions → Build downloads** on the reviewed main branch after CI passes. The workflow uses the `release` environment. Configure the base64-encoded keystore as `TANDEM_KEYSTORE_BASE64`, the password as `TANDEM_KEYSTORE_PASSWORD` and the SHA-256 signing certificate fingerprint as the environment variable `TANDEM_CERT_SHA256` (lowercase hex without colons).

Unpack the artifact and run `sha256sum -c SHA256SUMS` inside it. Check both APKs against the pinned certificate and try the Debian package on a clean system. Publish only after the [work orders](WORK_ORDERS.md) for the candidate pass.
