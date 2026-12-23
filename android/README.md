# TTML Mobile

An unofficial Android version of [Spicy Lyrics TTML Tool](https://github.com/spicylyrics/ttml-tool), under the same license (GNU AGPL v3, see `../LICENSE`). If you share the APK, share this source with it.

It is the same editor with a touch layout: `src/mobile` replaces the desktop window when `VITE_MOBILE=1` is set, and this folder wraps the result in an Android app that works offline.

## Build

Needs Node, pnpm, JDK 17 or later, and the Android SDK (platform 36).

```sh
pnpm install
pnpm build:mobile
cd android
./gradlew assembleRelease
```

The APK lands in `app/build/outputs/apk/release`. To sign it, create `android/keystore.properties` (ignored by git) first:

```
storeFile=/path/to/release.jks
storePassword=...
keyAlias=...
keyPassword=...
```

Android only installs an update signed with the same key as the installed app, so keep that key safe. Raise `versionCode` in `app/build.gradle` for every release.
