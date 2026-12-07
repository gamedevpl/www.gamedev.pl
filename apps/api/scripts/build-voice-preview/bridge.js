// Local preview adapter for the existing 'Dad builds' input and GameKit state report.
(() => {
  const origin = 'http://127.0.0.1:4189';
  let previous;
  let revision;
  let available = false;
  let canAdd = false;
  let canBuildCastle = false;
  function refresh() {
    const m = window.__GAME_HARNESS__?.metadata;
    const playing = m?.state === 'playing' && !m.picker && !m.replay;
    canAdd = playing && !m.houseDone && m.planLeft > 0;
    canBuildCastle = playing && Number.isInteger(m.castleAttempts);
    const valid = canAdd || canBuildCastle;
    const key = JSON.stringify([
      !!valid,
      m?.town,
      m?.map,
      m?.planTotal,
      m?.planLeft,
      m?.castleAttempts,
      m?.castlesBuilt,
    ]);
    if (key !== previous) {
      previous = key;
      revision = crypto.randomUUID();
      available = !!valid;
      parent.postMessage(
        {
          type: 'blueprint',
          revision,
          available,
          canAdd,
          canBuildCastle,
          castles: m?.castlesBuilt,
          attempts: m?.castleAttempts,
          left: m?.planLeft,
        },
        origin,
      );
    }
  }
  function tick() {
    refresh();
    requestAnimationFrame(tick);
  }
  tick();
  addEventListener('message', (event) => {
    if (event.source !== parent || event.origin !== origin) return;
    refresh();
    const action = event.data?.type;
    const key = action === 'buildCastle' && canBuildCastle ? 'c' : action === 'buildNextBlock' && canAdd ? 't' : null;
    if (!key || !available || event.data.revision !== revision) return;
    available = false;
    for (const type of ['keydown', 'keyup']) {
      window.dispatchEvent(new KeyboardEvent(type, { key, code: 'Key' + key.toUpperCase(), bubbles: true }));
    }
  });
})();
