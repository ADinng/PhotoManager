# 📷 PhotoManager

An iOS app for cleaning up your photo library one photo at a time. Swipe left to delete, right to keep and up to favorite. Nothing is deleted until you confirm in the trash, and everything runs on your phone with no uploads.

> **Install it on your iPhone → [docs/INSTALL.md](docs/INSTALL.md)** (EAS cloud build, TestFlight, or a local build with a free Apple ID, plus how to free Xcode disk space).

## Features

| | |
|---|---|
| **Month grid** | Photos and videos grouped by year/month, with a progress ring per month and an overall progress bar. Pull down to refresh. |
| **Continue where you left off** | "▶ 继续整理" jumps to the newest unfinished month. Reopening a month resumes at the first photo you haven't reviewed. |
| **Swipe review** | ← delete · → keep · ↑ favorite, with haptic feedback. The next photo is pre-rendered underneath, so there's no loading flash. |
| **Filters** | 全部 / 未整理 (unreviewed) / 截图 / Live / 视频, newest-first or oldest-first, and jump to photo #N. |
| **Undo** | Steps back one photo and reverts what you did to it (delete mark, favorite, progress). |
| **Trash** | Pending deletions in a grid: tap to preview, long-press to restore, "全部恢复" to restore all. One confirmation deletes everything (iOS keeps it in *Recently Deleted* for 30 days). |
| **Screenshots tab** | Reviews all screenshots in one queue, with "move the rest to trash". |
| **Similar tab** | Finds likely duplicates (same capture time or same name, *and* identical size and file size) and keeps the newest of each group in one tap. |
| **Favorites** | Swipe-up favorites, mirrored to a **「PhotoManager 收藏」** album in the Photos app. |
| **On This Day / Random** | Revisit the same date in past years, or review a random batch of unreviewed photos. |
| **Stats** | Space freed, photos deleted, trash and favorites counts. Progress can be reset. |
| **Limited access aware** | If you only granted access to some photos, a banner lets you add more. |

## Performance notes

- **One shared library index** (`lib/media-index.ts`). The library is scanned once into a lightweight in-memory list that every screen shares. It is re-scanned only when iOS reports photos were added or removed. Before, the home screen re-scanned on every visit, and the screenshots, random and similar screens each did their own full scan.
- **No full-resolution decoding.** Images render with `expo-image` straight from `ph://` asset URIs, which iOS downsamples to the view size. There's no per-photo `getAssetInfoAsync` and no iCloud download just to show a card.
- **Cheap progress saving.** Review progress lives in memory and is written in the background, batched and serialized, instead of re-reading and re-writing the whole JSON on every swipe.
- **Duplicates without scanning everything.** Candidates are grouped by metadata first. Only the few that need it get a file-size lookup.

## Project structure

```
app/
├── _layout.tsx            # Root stack (gesture handler root)
├── (tabs)/
│   ├── _layout.tsx        # Bottom tabs
│   ├── index.tsx          # Home: year/month grid, overall progress, continue button
│   ├── screenshots.tsx    # Screenshot review queue
│   ├── favorites.tsx      # Favorites grid + fullscreen preview
│   ├── trash.tsx          # Pending deletions, restore, permanent delete
│   ├── stats.tsx          # Space saved, counts, reset progress
│   └── similar.tsx        # Likely duplicates
├── month.tsx              # Swipe review for a month or a date range
├── on-this-day.tsx        # Same day in previous years
└── random.tsx             # Random batch review
components/
└── SwipeDeck.tsx          # Shared swipe card stack + action buttons
hooks/
└── useReviewSession.ts    # Shared swipe-review state: position, trash, favorites, undo
lib/
├── media-index.ts         # Cached library index + change listener
├── review-progress.ts     # Reviewed-photo tracking (in-memory, persisted)
├── library-state.ts       # Favorites / pending-delete storage, album sync
├── stats.ts               # Space-saved stats, real file sizes
└── theme.ts               # Colors
docs/INSTALL.md            # All the ways to get the app on a phone
scripts/clean-ios-cache.sh # Show/free regenerable Xcode build caches
scripts/ios-release.sh     # Build Release + install on a USB iPhone (npm run ios:release)
plugins/                   # Expo config plugins (Pods deployment-target fix for new Xcode)
eas.json                   # EAS Build profiles (development / preview / production)
```

## Tech stack

Expo SDK 54 · React Native 0.81 (New Architecture) · expo-router · expo-media-library · expo-image · react-native-gesture-handler · react-native-reanimated · AsyncStorage · TypeScript (strict)

## Development

```bash
npm install
npm start            # Metro dev server. Open in the installed dev build (see docs/INSTALL.md)
npm run check        # typecheck + lint
npm run doctor       # expo-doctor: dependency / config health
```

| Script | What it does |
|---|---|
| `npm start` / `npm run start:clear` | Start Metro (`--clear` resets the bundler cache) |
| `npm run ios:device` | Local dev-client build onto a USB-connected iPhone |
| `npm run ios:release` | Local standalone Release build + install on a USB iPhone (`scripts/ios-release.sh`, free Apple ID OK) |
| `npm run build:dev` / `build:preview` / `build:prod` | EAS cloud builds |
| `npm run submit:ios` | Upload the latest production build to TestFlight |
| `npm run typecheck` / `lint` / `check` | Static checks |

You only need a new native build after adding or upgrading a native package or editing `app.json`. Everything else hot-reloads through `npm start`.

### Data stored on the device (AsyncStorage)

| Key | Contents |
|---|---|
| `reviewedAssetsByMonth` | `{ "YYYY-MM": [assetId, …] }`, which photos were reviewed |
| `pendingDelete` | `[{ id, uri }]`, the trash |
| `favorites` | `[{ id, uri }]` |
| `storageStats_v1` | `{ deletedCount, savedBytes }` |

## Roadmap

- [x] v0.1: Month browsing, swipe keep/delete, trash with restore, auto-saved progress
- [x] v0.2: Favorites, screenshots tab, filters, jump-to-index, on-this-day, random, stats, duplicates
- [x] v0.3: Shared library index, expo-image rendering, resume-where-you-left-off, single-prompt delete, EAS build setup
- [ ] Upgrade to the latest Expo SDK (would also make Expo Go usable again)
- [ ] Visual near-duplicate detection (perceptual hashing)
- [ ] Large-video finder sorted by size
- [ ] Tab bar icons instead of emoji; English UI option
