// In-page measurement helpers shared by the desktop and Android page-turn runs.
export async function measureTurn(page, direction, expectedIndex, total) {
  return page.evaluate(({ direction, expectedIndex, total }) => new Promise((resolve, reject) => {
    const button = document.querySelector(`[data-testid="panel-lab-${direction}-btn"]`);
    if (!button) return reject(new Error(`missing ${direction} button`));
    if (button.disabled) return reject(new Error(`disabled ${direction} button`));
    const stage = document.querySelector('[data-testid="panel-lab-swipe-stage"]') ||
      document.querySelector('[data-testid="panel-lab-scroll-stage"]');
    const counter = document.querySelector('[data-testid="panel-lab-counter"]');
    const expected = `${expectedIndex}/${total}`;
    const memory = performance.memory;
    const startHeap = memory?.usedJSHeapSize ?? 0;
    let peakHeap = startHeap;
    let blankFrames = 0;
    let frames = 0;
    let finished = false;
    const started = performance.now();
    const ready = () => {
      if (!counter || counter.textContent.trim() !== expected) return false;
      if (!stage) return false;
      const text = stage.textContent || '';
      if (text.includes('Loading panel') || text.includes('image could not load')) return false;
      const img = stage.querySelector('img');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    };
    const tick = () => {
      if (finished) return;
      frames += 1;
      if (memory && memory.usedJSHeapSize > peakHeap) peakHeap = memory.usedJSHeapSize;
      if (stage && (stage.textContent || '').includes('Loading panel')) blankFrames += 1;
      if (ready()) {
        finished = true;
        resolve({
          ms: performance.now() - started, blankFrames, frames, startHeap, peakHeap,
          endHeap: memory?.usedJSHeapSize ?? 0,
        });
        return;
      }
      if (performance.now() - started > 30000) {
        finished = true;
        reject(new Error(`timeout waiting for ${expected}: counter=${counter?.textContent}, text=${(stage?.textContent || '').slice(0, 160)}`));
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    button.click();
  }), { direction, expectedIndex, total });
}

export async function measureBurst(page, direction, count, startIndex, total, intervalMs) {
  return page.evaluate(({ direction, count, startIndex, total, intervalMs }) => new Promise((resolve, reject) => {
    const button = document.querySelector(`[data-testid="panel-lab-${direction}-btn"]`);
    if (!button) return reject(new Error(`missing ${direction} button`));
    const stage = document.querySelector('[data-testid="panel-lab-swipe-stage"]') ||
      document.querySelector('[data-testid="panel-lab-scroll-stage"]');
    const counter = document.querySelector('[data-testid="panel-lab-counter"]');
    const target = startIndex + (direction === 'next' ? count : -count);
    const expected = `${target}/${total}`;
    const memory = performance.memory;
    const startHeap = memory?.usedJSHeapSize ?? 0;
    let peakHeap = startHeap;
    let blankFrames = 0;
    let frames = 0;
    let clicks = 0;
    let finished = false;
    const started = performance.now();
    const ready = () => {
      if (!counter || counter.textContent.trim() !== expected) return false;
      if (!stage) return false;
      const text = stage.textContent || '';
      if (text.includes('Loading panel') || text.includes('image could not load')) return false;
      const img = stage.querySelector('img');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    };
    const click = () => {
      if (clicks >= count) return;
      button.click();
      clicks += 1;
      setTimeout(click, intervalMs);
    };
    const tick = () => {
      if (finished) return;
      frames += 1;
      if (memory && memory.usedJSHeapSize > peakHeap) peakHeap = memory.usedJSHeapSize;
      if (stage && (stage.textContent || '').includes('Loading panel')) blankFrames += 1;
      if (clicks >= count && ready()) {
        finished = true;
        resolve({
          ms: performance.now() - started, blankFrames, frames, clicks, startHeap, peakHeap,
          endHeap: memory?.usedJSHeapSize ?? 0,
        });
        return;
      }
      if (performance.now() - started > 45000) {
        finished = true;
        reject(new Error(`burst timeout waiting for ${expected}: counter=${counter?.textContent}, clicks=${clicks}`));
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    click();
  }), { direction, count, startIndex, total, intervalMs });
}

export function round(value, places = 1) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export function summarize(turns) {
  const latencies = turns.map((t) => t.ms).sort((a, b) => a - b);
  const pick = (fraction) => latencies[Math.min(latencies.length - 1, Math.floor((latencies.length - 1) * fraction))];
  const heapMB = (bytes) => round(bytes / (1024 * 1024), 1);
  return {
    turns: turns.length,
    medianMs: round(pick(0.5)),
    p95Ms: round(pick(0.95)),
    maxMs: round(latencies[latencies.length - 1]),
    meanMs: round(turns.reduce((sum, t) => sum + t.ms, 0) / turns.length),
    totalBlankFrames: turns.reduce((sum, t) => sum + t.blankFrames, 0),
    meanBlankFrames: round(turns.reduce((sum, t) => sum + t.blankFrames, 0) / turns.length, 2),
    peakHeapMB: heapMB(Math.max(...turns.map((t) => t.peakHeap))),
    endHeapMB: heapMB(turns[turns.length - 1].endHeap),
  };
}
