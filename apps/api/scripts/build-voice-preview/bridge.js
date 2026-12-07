// Local preview adapter for the existing 'Dad builds' input and GameKit state report.
(() => {
  const origin = 'http://127.0.0.1:4189';
  let previous;
  let revision;
  let available = false;
  function refresh() {
    const m = window.__GAME_HARNESS__?.metadata;
    const valid = m?.state === 'playing' && !m.picker && !m.replay && !m.houseDone && m.planLeft > 0;
    const key = JSON.stringify([!!valid, m?.town, m?.map, m?.planTotal, m?.planLeft]);
    if (key !== previous) {
      previous = key;
      revision = crypto.randomUUID();
      available = !!valid;
      parent.postMessage({ type: 'blueprint', revision, available, left: m?.planLeft }, origin);
    }
  }
  function tick() {
    refresh();
    requestAnimationFrame(tick);
  }
  tick();
  addEventListener('message', (event) => {
    if (event.source !== parent || event.origin !== origin || event.data?.type !== 'buildNextBlock') return;
    refresh();
    if (!available || event.data.revision !== revision) return;
    available = false;
    for (const type of ['keydown', 'keyup']) {
      window.dispatchEvent(new KeyboardEvent(type, { key: 't', code: 'KeyT', bubbles: true }));
    }
  });
})();
