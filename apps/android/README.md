# gooma Android (Capacitor)

Wraps `apps/mobile` (Vite PWA) into an APK. On first launch the app shows the "Ulash" screen:
scan the desktop QR or paste the pairing URL (`http://<ip>:<port>/#t=...`).

## Rebuild
Requirements: Node 22+, JDK 21 (`~/.local/jdk-21`), Android SDK in `~/Android/Sdk` (platform 36, build-tools 36.0.0).

    export JAVA_HOME=~/.local/jdk-21 ANDROID_HOME=~/Android/Sdk
    pnpm --filter @gooma/mobile build
    cd apps/android && pnpm exec cap sync android
    cd android && ./gradlew assembleDebug          # app/build/outputs/apk/debug/
    ./gradlew assembleRelease                      # signed with keystore/gooma.jks (gitignored)
    ./gradlew --stop

Release signing reads `keystore/signing.properties` (gitignored). Regenerate the keystore with `keytool -genkeypair` if lost,
but note that a different key means the APK cannot update an installed one.
