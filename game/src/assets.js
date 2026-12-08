// Image assets for Sunset Strikers HQ: generated artwork for the pitch,
// the stadium backdrop, both teams' kits, the ball and the goal net.
// Every image is optional: if one fails to load (offline, slow), the
// renderer falls back to the canvas-drawn version, so the game never breaks.

const FILES = {
  pitch: 'assets/pitch-field.webp',
  stadium: 'assets/stadium.webp',
  ember: 'assets/ember.webp',
  azure: 'assets/azure.webp',
  ball: 'assets/ball-sprite.webp',
  goalLeft: 'assets/goal-left.webp',
  goalRight: 'assets/goal-right.webp',
};

/** Load one image; resolves to the element or null on failure/timeout. */
function loadOne(src, timeoutMs) {
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const finish = (value) => {
      if (!done) {
        done = true;
        resolve(value);
      }
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      finish(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    img.src = src;
  });
}

let promise = null;

/** Load every asset once; resolves to { pitch, stadium, ember, azure, ball, goalLeft, goalRight, ready }. */
export function loadAssets() {
  if (promise) return promise;
  promise = (async () => {
    const entries = await Promise.all(
      Object.entries(FILES).map(async ([key, src]) => [key, await loadOne(src, 4000)]),
    );
    const assets = { ready: true };
    for (const [key, img] of entries) assets[key] = img;
    assets.any = entries.some(([, img]) => img !== null);
    return assets;
  })();
  return promise;
}

/** The assets if already loaded, otherwise an empty not-ready set. */
export function currentAssets() {
  return { ready: false, pitch: null, stadium: null, ember: null, azure: null, ball: null, goalLeft: null, goalRight: null, any: false };
}
