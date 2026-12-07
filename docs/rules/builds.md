---
covers-app: app.json, eas.json, plugins/**, modules/**
covers-commands: eas-cli, expo prebuild, expo run:
---

# Builds and releases

Builds go through EAS (`npx eas-cli@latest build --profile development|production --platform android|ios`). A release is built from its `release/x.y.z` branch after `npm ci` there (`node_modules` follows the last install, not the checked-out branch), then tagged `vx.y.z`; `main` carries features that are switched off and may add native modules a release doesn't need. The development build loads JS from Metro, so JS-only changes need only a Metro reload; adding a package with native code, or changing native config in `app.json` (plugins, icons), needs a new build. `eas.json` uses `appVersionSource: remote` + `autoIncrement`: only bump `expo.version` in `app.json` by hand.

Android can be built on this laptop (JDK 17 and `~/Android/Sdk` are installed); iOS builds only on the cloud.
- Dev build: `npx expo prebuild --clean --platform android` (only after native config changes; `android/` is gitignored and our native code lives in `modules/` and `plugins/`), then `npx expo run:android`. It is signed with a local debug key, so uninstall an EAS-signed dev build first.
- Store build: `npx eas-cli@latest build --profile production --platform android --local` signs with the upload key stored on EAS and writes `build-<timestamp>.aab` to the repo root (gitignored). Never ship a plain Gradle release build: it carries the wrong key.
- Android `.aab`s are uploaded by hand in Play Console (no Play service account is set up). iOS goes up with `npx eas-cli@latest submit --platform ios --latest`, through the App Store Connect API key stored on EAS. App Store Connect itself is Sudip Dai's account.
