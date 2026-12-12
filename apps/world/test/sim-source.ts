import type { SimSource } from '@gamedevpl/zone-core';

const SIM = `var __SIM_BUNDLE__ = (function () {
  function init(seed, rng) { return { t: 0, seed: seed, r: rng(), players: [], acts: 0 }; }
  function tick(state, events, rng) {
    state.t++;
    for (var i = 0; i < events.length; i++) {
      if (events[i].k === 'join') state.players.push(events[i].slot);
      else if (events[i].k !== 'leave') state.acts++;
    }
    state.r = rng();
    return state;
  }
  function wake(state) { return state; }
  return { init: init, tick: tick, wake: wake };
})();`;

// Match the non-enumerable Math properties used by the game.
const SIM_MATH = `globalThis.__SIM_MATH__ = (function () {
  var shim = {};
  Object.getOwnPropertyNames(Math).forEach(function (name) { shim[name] = Math[name]; });
  shim.random = function () { throw new Error('use the rng passed into tick'); };
  return shim;
})();`;

export const source: SimSource = {
  load: async (slug) => (slug === 'ember-watch' ? { bundleJs: SIM, simMathJs: SIM_MATH } : null),
};
