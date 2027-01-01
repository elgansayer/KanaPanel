# Page-turn preload depth and cancellation: desktop measurements and recommendation

Research for #98, 2027-01-01. Merged tree (#114/#117/#118 included), Chrome 159.0.8154.112,
40-panel `perf-long-cat` fixture built at runtime from KanaPanel's own `drawPanels()` art (no
generated art committed), production client build served at 1280x900, service workers blocked.
**Whole page mode (#48) has no reader view in this checkout** (only the optional schema from
#118 exists), so these numbers describe Panel Lab discrete panel turns, not whole pages.
Android is unmeasured because this session has no `/dev/kvm`
(`docs/research/page-turns-android.md`).

## Prototype and flag

`src/utils/pagePreload.ts` reads `pagePreloadDepth=N` (1..8) from the address and optional
`pagePreloadCancel=1`. With neither parameter the flag is off and `PanelFocusLab` runs its
original next-2 `new Image()` loop with no cancellation. With the flag on, the effect preloads
`N` panels on each side of the active panel; with `pagePreloadCancel=1`, the effect cleanup
clears `img.src` for the replaced set on the next move. No reader-visible text changes and no
default is changed. `pagePreload.test.ts` covers the off-by-default parsing.

## Commands

Unthrottled (local server, normal browser cache):

```sh
node scripts/perf/page-turns.mjs --label baseline
node scripts/perf/page-turns.mjs --depth 1 --cancel --label depth1
node scripts/perf/page-turns.mjs --depth 2 --cancel --label depth2
node scripts/perf/page-turns.mjs --depth 4 --cancel --label depth4
```

Throttled cold cache (300 ms delay on every panel image request, HTTP cache disabled):

```sh
node scripts/perf/page-turns.mjs --image-delay-ms 300 --no-cache --label baseline-delay300
node scripts/perf/page-turns.mjs --depth 1 --cancel --image-delay-ms 300 --no-cache --label depth1-delay300
node scripts/perf/page-turns.mjs --depth 2 --cancel --image-delay-ms 300 --no-cache --label depth2-delay300
node scripts/perf/page-turns.mjs --depth 4 --cancel --image-delay-ms 300 --no-cache --label depth4-delay300
```

Cancellation comparison (same throttled conditions, flag without `--cancel`):

```sh
node scripts/perf/page-turns.mjs --depth 1 --image-delay-ms 300 --no-cache --label depth1-nocancel-delay300
node scripts/perf/page-turns.mjs --depth 2 --image-delay-ms 300 --no-cache --label depth2-nocancel-delay300
node scripts/perf/page-turns.mjs --depth 4 --image-delay-ms 300 --no-cache --label depth4-nocancel-delay300
```

Each command exited 0 and wrote its raw turns to
`~/.cache/kanapanel-perf/final/<label>.json` (passed with `--json` during the runs).

## Unthrottled baseline and depths

All phases had 0 blank frames except depth 1 forward (1 frame); the sample WebP art is small
enough that browser memory caches every visited panel. Heap differences are within run-to-run
noise.

| Phase | Turns | Median ms | p95 ms | Max ms | Blank frames | Peak heap MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline / forward | 30 | 15.9 | 16 | 16.2 | 0 | 13.3 |
| baseline / backtrack | 30 | 15.7 | 16 | 16.4 | 0 | 13.8 |
| baseline / burst | 12 | 455.6 | 455.6 | 455.6 | 0 | 12.7 |
| depth 1 + cancel / forward | 30 | 15.8 | 16.4 | 29.2 | 1 | 13.3 |
| depth 1 + cancel / backtrack | 30 | 15.5 | 15.9 | 16.9 | 0 | 13.7 |
| depth 1 + cancel / burst | 12 | 454 | 454 | 454 | 0 | 12.7 |
| depth 2 + cancel / forward | 30 | 15.7 | 16 | 16.1 | 0 | 13.3 |
| depth 2 + cancel / backtrack | 30 | 15.6 | 16 | 16.5 | 0 | 13.6 |
| depth 2 + cancel / burst | 12 | 454.5 | 454.5 | 454.5 | 0 | 13.7 |
| depth 4 + cancel / forward | 30 | 15.8 | 16.1 | 20.9 | 0 | 13.1 |
| depth 4 + cancel / backtrack | 30 | 15.5 | 16 | 16.1 | 0 | 13.7 |
| depth 4 + cancel / burst | 12 | 454.7 | 454.7 | 454.7 | 0 | 13.2 |

## Throttled cold-cache forward turns

Baseline uses the existing next-2 preload without cancellation. Backtracking stayed at 0 blank
frames in every run and the burst at 0 because visited images stayed in browser memory; forward
turns show the real difference.

| Phase | Turns | Median ms | p95 ms | Max ms | Blank frames | Peak heap MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline / forward | 30 | 16.2 | 298.4 | 298.8 | 151 | 13.5 |
| depth 1 + cancel / forward | 30 | 33 | 315.1 | 315.6 | 245 | 13.6 |
| depth 2 + cancel / forward | 30 | 96.4 | 216 | 332.1 | 157 | 13.1 |
| depth 4 + cancel / forward | 30 | 16.1 | 248.9 | 265.5 | 88 | 14.3 |

### Cancellation comparison (throttled cold-cache forward)

| Phase | Turns | Median ms | p95 ms | Max ms | Blank frames | Peak heap MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| depth 1 no cancel / forward | 30 | 65.6 | 298.2 | 315.5 | 247 | 13.6 |
| depth 2 no cancel / forward | 30 | 33 | 264.9 | 291.1 | 155 | 13.4 |
| depth 4 no cancel / forward | 30 | 32.7 | 181.8 | 182.1 | 89 | 13.7 |

## Recommendation

- **Preload depth:** For the current Panel Lab with slow cold fetches, depth 4 on each side was
  the only tested depth that materially improved the baseline: 88 blank frames vs
  151 (-42%), p95 248.9 ms vs 298.4 ms, at a peak JS heap of
  14.3 MB vs 13.5 MB (within noise on this small fixture). Depth 1 was worse
  than baseline (245 blank frames), and depth 2 did not improve blank frames
  (157) because the existing code already preloads two panels ahead. If bounded
  adjacent preloading is implemented, start at depth 4 with a hard cap on in-flight image count,
  and do not assume it fits memory-limited devices until real page images are measured (the
  fixture images are tiny 1000x1100 sample panels; real page bitmaps can be much larger). Depth 2
  is the conservative fallback that matches today's baseline.
- **Cancellation:** Clearing pending preloads on every adjacent turn gave no blank-frame benefit
  (depth 4: 88 with vs 89 without; depth 1: 245 vs 247; depth 2: 157 vs 155). Latency
  was mixed rather than clearly better: depth 4 throttled p95 was 248.9 ms with cancellation
  vs 181.8 ms without (median 16.1 ms vs 32.7 ms). Do not cancel on every panel
  move. Cancel when leaving the chapter, the reader jumps outside the window, or the queued image
  set exceeds the cap; keep pending preloads within the bounded window alive so their work is not
  thrown away.
- **Scope caveat:** These are Panel Lab measurements; Whole page mode (#48) has no reader view
  in this checkout (only the optional schema from #118), so no Whole page depth recommendation
  is possible. Rapid burst and backtracking
  ran after a forward pass and stayed in browser memory (0 blank frames in all runs), so their
  numbers do not test eviction pressure. Android/offline PSS measurements are blocked by missing
  `/dev/kvm` and must be re-run on a KVM-capable host with a real long comic before setting a
  memory-limited-device default.
