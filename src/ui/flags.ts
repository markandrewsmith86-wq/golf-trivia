/** Test and dev URL flags of the play view. */
/** URL flags (§3.12, §3.8, AC31), read once. */
export const VIEW_FLAGS = (() => {
  const p = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  return { scene: p.get('debug') === 'scene', perf: p.get('perf') === '1', overlays: p.get('overlays') !== '0' };
})();

