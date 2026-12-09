# Installing PhotoManager on your iPhone

> **简短版（中文）**
>
> | 你的情况 | 推荐方式 | 命令 |
> |---|---|---|
> | 有付费 Apple 开发者账号（$99/年） | **EAS 云端构建**，Mac 不需要 Xcode、几乎不占空间 | `npm run build:preview` → 手机扫码安装 |
> | 只有免费 Apple ID | **本地 Release 构建**，装好后不需要连电脑 | `npm run ios:release`（每 7 天重装一次） |
> | 天天在改代码 | **开发版（dev client）只装一次**，之后改代码 Wi‑Fi 秒刷新 | `npm run build:dev` 或 `npm run ios:device`，然后 `npm start` |
>
> 现在慢、占空间的原因：每次都用 `npx expo run:ios` 做 **Debug** 构建。它要 Xcode 全量编译，会生成几个 GB 的 `ios/`、Pods 和 DerivedData，而且 Debug 版必须连着电脑上的 Metro 才能打开。
> Expo Go 不能用了：App Store 版 Expo Go 只支持最新的 SDK（58），本项目是 SDK 54。

---

## Why the current way is slow

`npx expo run:ios --device` makes a **Debug** build:

1. Xcode compiles every native module from source. The first build takes 5 to 15 minutes, and so does any build after a cache clear.
2. It creates `ios/` and `ios/Pods` (about 1–2 GB) plus `~/Library/Developer/Xcode/DerivedData` (2–5 GB per project).
3. A Debug app loads its JavaScript from Metro on your Mac. Without the Mac it shows a red "No script URL" screen.

You almost never need to rebuild the native app. **You only need a new native build when you add or upgrade a native package or change `app.json`.** For every other change, run `npm start` and the installed dev build reloads in about a second.

## Option comparison

| | Needs Xcode on Mac | Needs paid Apple Developer ($99/yr) | Works without the Mac after install | Disk used on Mac | App expires |
|---|---|---|---|---|---|
| **A. EAS development build** | No | Yes | No (it's for coding) | ~0 | 1 year |
| **B. EAS preview build** | No | Yes | **Yes** | ~0 | 1 year |
| **C. TestFlight** | No | Yes | **Yes** | ~0 | 90 days per build |
| **D. Local Release build** | Yes | No (free Apple ID OK) | **Yes** | several GB (cleanable) | 7 days (free) / 1 year (paid) |
| **E. Local Debug build** (current) | Yes | No | No | several GB | 7 days (free) / 1 year (paid) |
| Expo Go | No | No | No | ~0 | ❌ incompatible: App Store Expo Go only runs the newest SDK (58) and this project is SDK 54 |

---

## One-time setup (all options)

```bash
npm install
```

On the iPhone, turn on **Settings → Privacy & Security → Developer Mode** (needed for options A, B, D and E) and restart when asked.

## A + B + C. EAS cloud builds (recommended with a paid account)

Expo builds the app on its servers, so your Mac needs no Xcode and no extra disk. The free EAS plan includes a limited number of builds per month, which is plenty for a personal app.

```bash
npm install -g eas-cli
eas login                  # use the Expo account that owns this project
eas init                   # first time only: links the project, writes projectId into app.json
eas device:create          # first time only: registers your iPhone (open the link on the phone)
```

**B. A standalone app you just use (no computer needed):**

```bash
npm run build:preview      # eas build --platform ios --profile preview
```

When it finishes (about 10–20 minutes in the cloud), open the link or QR code on your iPhone and tap **Install**.

**A. Development build for coding (install once):**

```bash
npm run build:dev          # install it on the phone like above, once
npm start                  # every day after that: scan the QR code with the camera → opens in the dev build
```

Code changes now appear on the phone in about a second over Wi‑Fi. Rebuild only after changing native packages or `app.json`.

**C. TestFlight:**

```bash
npm run build:prod
npm run submit:ios         # uploads to App Store Connect → install with the TestFlight app
```

## D. Local Release build (free Apple ID, no cloud)

This bundles the JavaScript into the app, so it opens without your Mac.

1. Point the command-line tools at the full Xcode (check with `xcode-select -p`; it must end in `Xcode.app/Contents/Developer`):
   ```bash
   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
   ```
2. In **Xcode → Settings… (⌘,) → Accounts → +**, add your Apple ID. *Settings* is in the menu bar at the top of the screen, not in the project window.
3. Still in Accounts: select your Apple ID → **Manage Certificates… → + → Apple Development → Done**.
4. On the iPhone: **Settings → Privacy & Security → Developer Mode → On** (the phone restarts).
5. Plug in the iPhone, unlock it and tap **Trust This Computer**.
6. Build and install:
   ```bash
   npm run ios:release        # scripts/ios-release.sh: prebuild if needed → xcodebuild Release → devicectl install
   ```
   The script finds the signing team from your certificate and the first connected iPhone automatically (override with `TEAM_ID=… DEVICE_ID=…`).
7. The first time, on the phone, go to **Settings → General → VPN & Device Management → your Apple ID → Trust**.

### Troubleshooting

| Symptom | Fix |
|---|---|
| `security find-identity -v -p codesigning` says **0 valid identities** even though the certificate exists | The Mac lacks Apple's current intermediate certificate. Download [AppleWWDRCAG3.cer](https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer) and double-click it (or `security add-certificates -k ~/Library/Keychains/login.keychain-db AppleWWDRCAG3.cer`). |
| `expo run:ios`: *Can't determine id of Simulator app* | Expo's helper needs the iOS Simulator. Use `npm run ios:release`, which calls xcodebuild directly. |
| *The iOS deployment target … is set to 9.0, but the range … is 15.0 to …* | Fixed by `plugins/withMinPodsDeploymentTarget.js`. If `ios/` predates it, run `rm -rf ios` and build again. |
| *No connected iPhone found* | Unlock the phone, re-plug the cable, tap Trust; check `xcrun devicectl list devices`. |

With a free Apple ID the app stops opening after 7 days. Re-run step 6 to renew it; your progress, favorites and trash list are kept. Afterwards you can free the disk space (see below).

## E. Local Debug / dev-client build (for coding, no paid account)

```bash
npm run ios:device         # builds a dev client and installs it (slow, once)
npm start                  # every day after that: fast reloads, no rebuild
```

---

## Freeing disk space on the Mac

Everything below is regenerated automatically on the next build. Look before you delete:

```bash
./scripts/clean-ios-cache.sh          # shows sizes only
./scripts/clean-ios-cache.sh --delete # actually removes them
```

What it covers:

| Path | What it is |
|---|---|
| `ios/` in this project | Generated native project and Pods (recreated by `expo run:ios` / `expo prebuild`) |
| `~/Library/Developer/Xcode/DerivedData` | Xcode build cache |
| `~/Library/Developer/Xcode/iOS DeviceSupport` | Debug symbols copied from each iOS version you connected |
| `~/Library/Caches/CocoaPods` | Downloaded pods |
| Unavailable simulators | `xcrun simctl delete unavailable` |

If you switch to EAS builds (A, B, C) you no longer need Xcode at all. Removing `/Applications/Xcode.app` frees the most space.
