// Core files load independently of optional CDN scripts. Bound each CDN wait,
// so the local practice screen remains reachable on unreliable connections.
(() => {
  // Seasonal theme class before first paint (backlog #40). Same rule as
  // activeSeason() in game-logic.js, which app.js re-applies once it has loaded.
  try {
    const override = new URLSearchParams(location.search).get('season');
    const season = override === 'none' ? null : override === 'christmas' ? override
      : new Date().getMonth() === 11 ? 'christmas' : null;
    if (season) document.body.classList.add('season-' + season);
  } catch (e) {}
  // Text size before first paint (backlog #39). Same values as TEXT_SIZES in
  // game-logic.js; Normal sets nothing, so it renders exactly as before.
  try {
    const size = localStorage.getItem('disney_text_size');
    if (size === '1.15' || size === '1.3') document.documentElement.style.setProperty('--text-zoom', size);
  } catch (e) {}
  const version = new URL(document.currentScript.src).searchParams.get('v') || '1.96';
  const load = (src, timeout = 10000) => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => { script.remove(); reject(new Error('Connection timed out.')); }, timeout);
    script.src = src;
    script.onload = () => { clearTimeout(timer); resolve(); };
    script.onerror = () => { clearTimeout(timer); reject(new Error('Could not load ' + src)); };
    document.head.appendChild(script);
  });
  // Retryable: a phone that opened the app on bad wifi must not stay unable to
  // save until it is force-quit. Each call reuses a pending/successful attempt and
  // starts a fresh one only after a failure; already-loaded scripts are skipped.
  const sdk = 'https://www.gstatic.com/firebasejs/10.12.0/';
  let attempt = null;
  globalThis.loadFirebase = () => {
    if (!attempt) {
      attempt = (typeof firebase !== 'undefined' ? Promise.resolve() : load(sdk + 'firebase-app-compat.js', 5000))
        .then(() => firebase.firestore ? undefined : load(sdk + 'firebase-firestore-compat.js', 5000));
      attempt.catch(() => { attempt = null; });
    }
    return attempt;
  };
  globalThis.firebaseReady = globalThis.loadFirebase();
  globalThis.firebaseReady.catch(() => {});
  (async () => {
    for (const name of ['game-logic.js', 'data-logic.js', 'storage.js', 'app.js']) await load(name + '?v=' + version);
  })().catch(() => {
    const out = document.getElementById('user-list');
    out.replaceChildren();
    const message = document.createElement('p'); message.textContent = 'The app could not load. Check your connection and reload.';
    const retry = document.createElement('button'); retry.className = 'btn-secondary'; retry.textContent = 'Reload'; retry.onclick = () => location.reload();
    out.append(message, retry);
  });
})();
