# Desktop page-turn measurements (Panel Lab)

Measured 2027-01-01 on the merged tree (base #114/#117/#118 included), Chrome 159.0.8154.112,
40 panels, `perf-long-cat` built at runtime from KanaPanel's own `drawPanels()` art in
`mobile/store/sample-comic.mjs` (no generated images committed). The fixture panels have no OCR
lines, so Next/Previous turns the image rather than stepping through bubbles. The reader was the
production client build served at desktop 1280x900 with service workers blocked. This is
**Panel Lab**, not Whole page mode: #48 has no reader view (only the optional schema from #118
exists; see `docs/research/page-turns.md`).

Each turn is timed in the page from the `panel-lab-next-btn` / `panel-lab-prev-btn` click to
`panel-lab-counter` showing the new panel, the active `<img>` being complete with
`naturalWidth > 0`, and no `Loading panel` text. Blank frames are animation frames with the
`Loading panel` placeholder visible. Peak heap is `performance.memory.usedJSHeapSize`; CDP
`JSHeapUsedSize` before/after the baseline run was 9.6 MB / 12.5 MB.

## Command

```sh
node scripts/perf/page-turns.mjs --label baseline
```

The script builds the client itself unless `--skip-build` is passed, writes the table and raw
turns to `~/.cache/kanapanel-perf/baseline.json` by default, and removes its temporary server
and fixture on exit. It exited 0.

## Baseline (no prototype flag; existing next-2 preload)

| Phase | Turns | Median ms | p95 ms | Max ms | Blank frames | Peak heap MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| forward | 30 | 15.9 | 16 | 16.2 | 0 | 13.3 |
| backtrack | 30 | 15.7 | 16 | 16.4 | 0 | 13.8 |
| rapid burst (12 clicks, 40 ms) | 12 | 455.6 | 455.6 | 455.6 | 0 | 12.7 |

On this local server the sample WebP panels are small enough that the existing next-2 preload
keeps up with immediate turns; every phase stayed on first frame and heap stayed near 13 MB.

## Negative control

To prove the blank-frame metric is not vacuous, the same command was run with a 300 ms delay on
every panel image request and HTTP cache disabled:

```sh
node scripts/perf/page-turns.mjs --label negative-delay300 --image-delay-ms 300 --no-cache
```

| Phase | Turns | Median ms | p95 ms | Max ms | Blank frames | Peak heap MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| forward | 30 | 15.9 | 298.8 | 299 | 153 | 12.5 |
| backtrack | 30 | 15.5 | 15.9 | 16.7 | 0 | 13.6 |
| rapid burst (12 clicks, 40 ms) | 12 | 455.3 | 455.3 | 455.3 | 0 | 13.3 |

The forward blank-frame count rises from 0 to 153 and p95 from 16 ms to 298.8 ms. Backtracking
and the burst remained fast because those panels had already been loaded into browser memory
during the forward pass.

## Limitations

- The fixture is KanaPanel's small sample art repeated 40 times, not an original long comic with
  real page image sizes; the measured heap (~13-15 MB) says nothing about real page bitmaps.
- Whole page mode #48 is not in this checkout, so these are discrete Panel Lab turns.
- Backtracking and rapid burst ran after the forward pass on the same browser context, so memory
  caching masked fetch/decoding gaps (0 blank frames in every control). A fresh-cache burst is
  still to be measured.
- The production client was served through a loopback static/proxy server in front of a
  development-mode API server only because the unmodified server accepts emulator test tokens
  only outside production.
- Android/offline/memory-limited-device results are not included; see
  `docs/research/page-turns-android.md` (blocked by missing `/dev/kvm`).
