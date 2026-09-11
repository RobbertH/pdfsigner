# Building and releasing

The native projects are **not** committed. `npx expo prebuild` generates `ios/`
and `android/` from `app.config.ts`, and fastlane builds and uploads from
there. GitHub Actions wires the two together.

## Workflows

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `CI` | every push / PR | `npm run typecheck`, `npm test`, validates the Expo config |
| `Android` | tag `v*`, or manual | prebuild → signed `.aab` → optional upload to a Play track |
| `iOS` | tag `v*`, or manual | prebuild + pods → signed `.ipa` → optional upload to TestFlight / App Store Connect |

Pushing a tag such as `v1.0.0` builds both platforms, uploads Android to the
**internal** track and iOS to **TestFlight**. Use *Run workflow* in the Actions
tab to choose another track/destination or to only build (destination `none`).
Every build number (`CFBundleVersion` / `versionCode`) is the GitHub run number,
so uploads never collide. Bump the marketing version in `app.config.ts`.

The built `.ipa` / `.aab` are attached to the workflow run as artifacts.

## One-time setup

### Apple

1. Create the app in App Store Connect with bundle id `com.robberthofman.pdfsigner`
   (change `ios.bundleIdentifier` in `app.config.ts` and `IOS_BUNDLE_ID` if you use another one).
2. Create an [App Store Connect API key](https://appstoreconnect.apple.com/access/integrations/api)
   with the *App Manager* role. Download the `.p8` once.
3. Create a **private** git repository for [fastlane match](https://docs.fastlane.tools/actions/match/)
   and run locally, once, to generate certificates and profiles:

   ```sh
   bundle install
   MATCH_GIT_URL=git@github.com:you/certificates.git bundle exec fastlane match appstore
   ```

### Google

1. Create the app in the Play Console with package `com.robberthofman.pdfsigner`.
   The very first `.aab` has to be uploaded by hand through the console before
   the API is allowed to upload; build it with the *Android* workflow (track `none`)
   and download the artifact.
2. Create an upload keystore (keep it safe, losing it means losing the app):

   ```sh
   keytool -genkeypair -v -storetype PKCS12 -keystore release.keystore \
     -alias upload -keyalg RSA -keysize 2048 -validity 10000
   base64 -i release.keystore | pbcopy   # -> ANDROID_KEYSTORE_BASE64
   ```

3. Create a service account with *Release manager* access in the Play Console
   and download its JSON key.

## GitHub secrets

Add these under *Settings → Secrets and variables → Actions*.

| Secret | Value |
| --- | --- |
| `MATCH_GIT_URL` | HTTPS URL of the match certificates repo |
| `MATCH_GIT_BASIC_AUTHORIZATION` | `base64("<github-user>:<personal-access-token>")` with repo access |
| `MATCH_PASSWORD` | passphrase chosen when running `match` the first time |
| `ASC_KEY_ID` | App Store Connect API key id |
| `ASC_ISSUER_ID` | App Store Connect issuer id |
| `ASC_KEY_CONTENT` | `base64` of the `.p8` file (`base64 -i AuthKey_XXXX.p8`) |
| `APPLE_TEAM_ID` | Developer Portal team id |
| `APP_STORE_CONNECT_TEAM_ID` | App Store Connect team id (only needed with several teams) |
| `ANDROID_KEYSTORE_BASE64` | `base64` of the upload keystore |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | key alias (`upload` in the example above) |
| `ANDROID_KEY_PASSWORD` | key password |
| `PLAY_STORE_JSON_KEY` | full contents of the service-account JSON |

Nothing in this list is ever written to the repository; the Android workflow
deletes the decoded keystore after the build and fastlane is configured not to
print the signing command line.

## Running fastlane locally

```sh
bundle install
npx expo prebuild                 # generates ios/ and android/

# iOS (macOS only) — needs the MATCH_* / ASC_* variables in the environment
bundle exec fastlane ios build    # signed IPA in build/
bundle exec fastlane ios beta     # + TestFlight

# Android — needs ANDROID_* variables and android/release.keystore
bundle exec fastlane android build           # signed AAB in build/
bundle exec fastlane android debug_apk       # unsigned-ish debug APK, no secrets needed
bundle exec fastlane android deploy track:internal
```

For day-to-day development you do not need fastlane at all:
`npm run ios` / `npm run android` builds a dev client and starts Metro.
