# Android page-turn measurements: unmeasured (blocker)

The Android half of #98 is **unmeasured**. The harness mode exists and the debug APK built, but
this host session cannot boot an x86_64 Android emulator because `/dev/kvm` is unavailable.

## What was prepared

`scripts/perf/page-turns-android.mjs` extends the harness with Android mode. It reuses
`startEmulator`, `APP`, `SCREENS`, `phone.shell`, `phone.tap` and `phone.open` from
`mobile/store/emulator.mjs`, adds the long comic as a processed ZIP, measures the same forward /
backtrack / 12-click burst turns, samples `dumpsys meminfo app.kanapanel.reader` PSS before,
during and after each phase, then closes the app, enables airplane mode with
`cmd connectivity airplane-mode enable`, reopens it, and repeats the turns offline. It would
print a table with a peak PSS column and write JSON.

The mobile build and debug APK succeeded:

```sh
ANDROID_HOME="$HOME/.local/opt/android-sdk" ANDROID_SDK_ROOT="$HOME/.local/opt/android-sdk" npm run sync:mobile
(cd android && GRADLE_USER_HOME="$HOME/.cache/kanapanel-issue-98-gradle" \
  ANDROID_HOME="$HOME/.local/opt/android-sdk" \
  ANDROID_SDK_ROOT="$HOME/.local/opt/android-sdk" \
  ./gradlew assembleDebug --console=plain)
```

Result: `BUILD SUCCESSFUL in 16s`; APK at
`android/app/build/outputs/apk/debug/app-debug.apk` (83 MB). Gradle's usual cache under
`~/.gradle` was read-only in this session, so a writable copy was placed under
`~/.cache/kanapanel-issue-98-gradle`.

## Blocker: no KVM in this session

Command run:

```sh
ANDROID_HOME="$HOME/.local/opt/android-sdk" ANDROID_SDK_ROOT="$HOME/.local/opt/android-sdk" \
  node scripts/perf/page-turns.mjs --android --api 35 --port 5586 --label android-baseline
```

Result: exit 1; `startEmulator` reported `The emulator did not start. See
~/.cache/kanapanel-emulator/kanapanel_35_5586.log`. The emulator log ends:

```text
ERROR        | x86_64 emulation currently requires hardware acceleration!
CPU acceleration status: /dev/kvm is not found: VT disabled in BIOS or KVM kernel module not loaded
```

`ls -l /dev/kvm` reports `No such file or directory`. No Android latency, blank-frame, PSS or
offline-reading numbers are claimed here. On a host with `/dev/kvm`, the same command is the
mode to run once the emulator can boot.
