() => {
  const museum = window.__MUSEUM_DEBUG__;
  // Start south facing north. Cross the lake beyond the end of the pier.
  const legs = [['d', 60], ['w', -70], ['a', -60], ['s', 52], ['d', 0]];
  const allowed = new Set(['park', 'lakeshore', 'lake', 'plaza']);
  for (const [key, target] of legs) {
    const axis = 'ad'.includes(key) ? 0 : 2;
    window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    try {
      for (let frame = 0; frame < 3000; frame++) {
        museum.stepPlayer();
        const {pos, zone, flying} = museum.getStats();
        if (!allowed.has(zone.id) || flying || !pos.every(Number.isFinite))
          throw Error(`Unexpected zone ${zone.id} at ${pos}`);
        if (Math.abs(pos[axis] - target) < 0.09) break;
        if (frame === 2999) throw Error(`Stuck at ${pos} moving ${key} toward ${target}`);
      }
    } finally {
      window.dispatchEvent(new KeyboardEvent('keyup', { key }));
    }
  }
}
