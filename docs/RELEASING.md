# Releasing

1. Everything in [Testing](TESTING.md) is green on `develop`.
2. Set the version in `core/tandemd/Cargo.toml`, `desktop/src-tauri/tauri.conf.json`, `desktop/src-tauri/Cargo.toml` and `android/app/build.gradle.kts` (raise `versionCode` too).
3. Move **Unreleased** in the changelog under the version and the date.
4. Merge `develop` into `main` with a merge commit and tag it `v<version>`.
5. Build:

```sh
packaging/deb.sh dist                                  # service and window for Debian and Ubuntu
cd android && ./gradlew :app:assembleRelease           # 64-bit ARM phones
./gradlew :app:assembleRelease -Puniversal             # the emulator and other chips too
```

6. Install both on a clean machine. Then add checksums and publish.

The phone app is signed with the debug key for now. A real key has to come before the first public release, because Android will not update an app whose key changed.
