import { performance } from 'node:perf_hooks';
import { keepUnreplacedPanels } from '../src/utils/reprocessPanels';

const panels = Array.from({ length: 2000 }, (_, index) => ({ panel_id: `p${index}` }));
const groups = Array.from({ length: 100 }, (_, page) => ({
  replaces: Array.from({ length: 20 }, (_, offset) => page * 20 + offset),
}));

function oldWay() {
  return panels.filter((_, index) => ![...groups].some((group) => group.replaces.includes(index)));
}

const rounds = 200;
let sink = 0;
const baselineStart = performance.now();
for (let i = 0; i < rounds; i += 1) sink += oldWay().length;
const baselineMs = performance.now() - baselineStart;
const optimizedStart = performance.now();
for (let i = 0; i < rounds; i += 1) sink += keepUnreplacedPanels(panels, groups).length;
const optimizedMs = performance.now() - optimizedStart;

console.log(JSON.stringify({
  panels: panels.length,
  pages: groups.length,
  rounds,
  baselineMs: Number(baselineMs.toFixed(2)),
  optimizedMs: Number(optimizedMs.toFixed(2)),
  speedup: Number((baselineMs / Math.max(optimizedMs, 0.001)).toFixed(1)),
  checksum: sink,
}, null, 2));
