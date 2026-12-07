// Local preview adapter for the existing 'Dad builds' input and GameKit state report.
(() => {
  const origin = 'http://127.0.0.1:4189';
  let previous;
  let revision;
  let available = false;
  let canAdd = false;
  let canBuildStructure = false;
  let pending;
  globalThis.gamedevBuildInput = {
    take() {
      const current = pending;
      pending = undefined;
      if (!current || performance.now() > current.expires || document.hidden) return;
      refresh();
      if (current.revision === revision) return current.request;
    },
  };
  function refresh() {
    const m = window.__GAME_HARNESS__?.metadata;
    const playing = m?.state === 'playing' && !m.picker && !m.replay;
    canAdd = playing && !m.houseDone && m.planLeft > 0;
    canBuildStructure = playing && Number.isInteger(m.buildAttempts);
    const valid = canAdd || canBuildStructure;
    const key = JSON.stringify([
      !!valid,
      m?.town,
      m?.map,
      m?.planTotal,
      m?.placed,
      m?.dug,
      m?.planLeft,
      m?.night,
      m?.weather,
      m?.flatMap,
      m?.buildAttempts,
      m?.buildsCompleted,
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
          placed: m?.placed,
          canBuildStructure,
          canGrow: m?.canGrow === true,
          growth: m?.lastGrowth,
          editor: m?.worldEditor === true,
          objects: m?.namedBuilds ?? [],
          completed: m?.buildsCompleted,
          attempts: m?.buildAttempts,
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
    if (!available || event.data?.revision !== revision) return;
    const edit = ['clearBoard', 'removeBlocks', 'paintBlocks', 'setWorld', 'growStructure', 'editStructure'].includes(
      action,
    );
    if ((action === 'buildStructure' || (edit && window.__GAME_HARNESS__.metadata.worldEditor)) && canBuildStructure) {
      const m = window.__GAME_HARNESS__.metadata;
      pending = {
        revision,
        expires: performance.now() + 2000,
        request: {
          action,
          target: event.data.target,
          value: event.data.value,
          name: event.data.name,
          confirmed: event.data.confirmed === true,
          blocks: event.data.blocks,
          town: m.town,
          map: m.map,
          left: m.planLeft,
          placed: m.placed,
          dug: m.dug,
        },
      };
      available = false;
      return;
    }
    if (action !== 'buildNextBlock' || !canAdd) return;
    available = false;
    const key = 't';
    for (const type of ['keydown', 'keyup']) {
      window.dispatchEvent(new KeyboardEvent(type, { key, code: 'Key' + key.toUpperCase(), bubbles: true }));
    }
  });
})();
