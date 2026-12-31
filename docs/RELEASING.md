# Releasing

GitHub does the work. You decide when, and try it on real devices.

| When | What happens by itself |
|---|---|
| A branch is merged into `develop` and pushed | All checks run |
| They are all green | `develop` is merged into `main` ([Promote](../.github/workflows/promote.yml)) |
| `main` changes the website or a document | The website is built, checked and published ([Website](../.github/workflows/pages.yml)) |
| The newest changelog entry on `main` has a date and no tag | Both halves are built and signed, tagged and published with checksums, and the website gets its download buttons ([Release](../.github/workflows/release.yml)) |
| Every Monday | Tandem is installed and removed on clean machines ([Clean machines](../.github/workflows/clean.yml)) |
| Every month | Dependabot proposes updates, small ones together |

GitHub may refuse to let a workflow push a change to the workflows themselves. If Promote fails with that message, merge by hand and push `main`:

```sh
git switch main && git pull --ff-only
git merge --no-ff develop -m "Merge develop into main: what changed"
```

## Publish a version

1. Do the list in [Testing](TESTING.md#before-a-release), and the [work orders](WORK_ORDERS.md) for this version.
2. Run `node tools/version.mjs` and check the top changelog entry. To change the candidate number, run `node tools/version.mjs VERSION` first and write the release notes. When the version is ready, run `node tools/version.mjs 0.3.0-rc.1 --publish` with the checked number on a release branch. It dates the existing entry. A missing entry or empty notes will stop publication.
3. Commit, merge into `develop`, push. The release is out once the checks and the builds have finished.
4. Install both halves from the release page and pair them.

If something fails, nothing is published. Correct it, or run **Actions → Release** again.

## Candidates

A minor version is tried on real devices first. A candidate has a number such as `0.4.0-rc.1`, and GitHub marks it as a pre-release. After it, only fixes go in.
The release follows about a week later and must install over the candidate without pairing again. The website offers a candidate only as long as there is no release.

## After a release

With the first new feature, open the next version: `node tools/version.mjs 0.4.0-rc.1`. The changelog gets a new entry, and builds say what they are on the way to.

## The release key

Android refuses an update signed with another key, so there is one key for good. Make it once:

```sh
tools/release-key.sh
```

It makes the key in `~/.local/share/tandem-release`, and gives GitHub the key, its password and its fingerprint, in an environment that only `main` can use. It never replaces a key that GitHub already has.
Copy the folder somewhere that is not this computer. It never goes in the repository.

## By hand

The same builds, without GitHub:

```sh
(cd core && cargo build --release --locked)
(cd desktop/src-tauri && cargo build --release --locked)
mkdir -p dist
packaging/deb.sh dist                                  # service and window for Debian and Ubuntu
(cd core && cargo build --release --locked --no-default-features)
packaging/server.sh dist                               # Linux server archive
export TANDEM_KEYSTORE=/path/to/tandem.jks             # and TANDEM_KEYSTORE_PASSWORD
(cd android && ./gradlew :app:assembleRelease)         # -Puniversal for one that also runs on the emulator
apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk    # must name your key, not "Android Debug"
```

Without `TANDEM_KEYSTORE` the build uses the debug key, which is fine for your own phone but not for a download.
