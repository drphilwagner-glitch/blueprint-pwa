/* Service worker: caches the app shell for offline + installability.
 * Cross-origin API calls (the Apps Script Web App) are left to the app / offline queue (S10).
 */
var CACHE = 'bp-shell-v105';   // v105: the tempo's three words, 1 to 9 seconds, saved at install (Phil 12-29); prev v104: the spoken clips are saved at install and served from her phone (GRADER 12-21 18:38 (1)); prev v103: P4 the shell is drawn from her saved copy, the new build fetched behind (below); prev v102 R674 hiccuped-detail re-arm
var SHELL = ['./', './index.html', './app.js', './config.js', './tokens.css', './styles.css',
  './manifest.webmanifest', './icon-192.png', './icon-512.png'];
// GRADER 12-21 18:38 (1), C55 'each rep is counted aloud': THE SPOKEN CLIPS WORK WITH NO SIGNAL. A gym with no signal heard a beep a word,
// since a clip was saved only after it had once played online. Now the clips app.js names (TCLIP_FILE) are saved at install with the
// shell and answered from this cache first; a media element's Range request gets the 206 slice WebKit needs. Reversing line: CLIPS = [].
var CLIPS = ['./clip-count-321-go.m4a', './clip-count-in.m4a', './clip-down-2-3.m4a', './clip-hold-2-3.m4a', './clip-up-2-3.m4a', './clip-tempo-down.m4a', './clip-tempo-hold.m4a', './clip-tempo-up.m4a'];
// P4 (GRADER 12-19 13:04, KPI 4): LAUNCH DRAWS FROM THE SAVED APP FILES. Network-first made every launch fetch ~730 KB
// (index + app.js + config + both css) from GitHub Pages before the first paint, and used this cache only when that fetch
// FAILED: on bad gym Wi-Fi the launch waited the whole slow download (measured qa/reports/r811/P4-P6.md). Now the five
// files a first paint needs are answered from this cache at once, and ONE refresh per launch fetches the five behind her
// (conditional, so an unchanged file costs a 304) and replaces them TOGETHER, only when all five arrived: a launch never
// draws a new index.html over an old app.js. The new files are drawn on the NEXT launch, or sooner: the week answer's
// pwa_ver (APP_BUILD's handshake, app.js) asks this worker to refresh now and reloads only once the new app.js is saved.
// Nothing here touches her saves: they live in IndexedDB and localStorage, and POSTs are never intercepted.
// Reversing line: SHELL_FIRST = false (the network-first path below, byte for byte the v102 behaviour).
var SHELL_FIRST = true;
var CORE = ['./index.html', './app.js', './config.js', './tokens.css', './styles.css'];   // one build: replaced together or not at all
var REFRESH_GAP_MS = 30 * 1000;   // a launch's navigation and its five file requests share one refresh (machine, not a rule)

function corePath(url) {   // the CORE entry a same-origin request is for, or '' (a query string never splits the copy)
  var scope = self.registration ? self.registration.scope : location.href.replace(/[^/]*$/, ''); // @no
  var rel = url.href.split('?')[0].split('#')[0];
  if (rel.indexOf(scope) !== 0) return ''; // @no
  rel = './' + rel.slice(scope.length);
  if (rel === './') rel = './index.html'; // @no
  return CORE.indexOf(rel) >= 0 ? rel : ''; // @no
}
function fresh(u, mode) { return fetch(new Request(u, { cache: mode || 'no-cache' })); } // @no
var refreshing = null, refreshedAt = 0;
// Fetch the CORE set behind her; save all of it or none. Resolves { ok, app } (app = the new app.js text, for the handshake).
function refreshShell(force) {
  if (refreshing) return refreshing; // @no
  if (!force && Date.now() - refreshedAt < REFRESH_GAP_MS) return Promise.resolve({ ok: true, skipped: true }); // @no
  refreshing = Promise.all(CORE.map(function (u) {
    return fresh(u, force ? 'reload' : 'no-cache').then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r; }); // @no
  })).then(function (rs) {
    return rs[1].clone().text().then(function (appText) {
      return caches.open(CACHE).then(function (c) {
        return Promise.all(rs.map(function (r, i) { return c.put(CORE[i], r); }));
      }).then(function () { refreshedAt = Date.now(); return { ok: true, app: appText }; });
    });
  }).catch(function () { return { ok: false }; }).then(function (x) { refreshing = null; return x; });
  return refreshing;
}

self.addEventListener('install', function (e) {
  // Cache each shell asset independently so one missing file can't fail the whole install. `reload`: Pages' max-age=600
  // must not hand a new worker the old files out of the HTTP cache.
  // A file that fails to arrive (bad gym Wi-Fi) keeps her old saved copy, so activate's sweep of the old cache never leaves a
  // launch with no app.js (attack on v104, 12-21 18:5x: an update with a failed app.js, then no signal, was a blank app).
  e.waitUntil(caches.open(CACHE).then(function (c) {
    var old = function (u) { return caches.match(u).then(function (h) { if (h) return c.put(u, h); }).catch(function () {}); }; // @no
    return Promise.all(SHELL.concat(CLIPS).map(function (u) {
      return fresh(u, 'reload').then(function (r) { if (r.ok) return c.put(u, r); return old(u); }).catch(function () { return old(u); }); // @no
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.map(function (k) { return k === CACHE ? null : caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// The handshake's door (app.js versionHandshake): refresh the CORE set now; answer whether the saved app.js now carries the
// build the server named, so the page reloads only onto that build and never onto the copy it already runs.
self.addEventListener('message', function (e) {
  var d = e.data || {}, port = e.ports && e.ports[0]; // @no
  if (d.type !== 'bp-refresh' || !port) return; // @no
  port.postMessage({ ack: true });
  e.waitUntil(refreshShell(true).then(function (x) {
    port.postMessage({ ok: !!x.ok, has: !!(x.ok && x.app && d.want && x.app.indexOf("var APP_BUILD = '" + d.want + "'") >= 0) });
  }));
});

function networkFirst(e) {
  // Network-first AND cache-busting. GitHub Pages serves the shell with `cache-control: max-age=600`,
  // and a plain fetch() inside a service worker still honours the browser's HTTP cache — so for ten
  // minutes after an upload the SW dutifully re-served the OLD file it already had. Phil uploaded
  // styles.css, reopened, saw the old behaviour, and reported the same bug a third time; the file was
  // live on the server the whole time. `cache: 'reload'` bypasses the HTTP cache and revalidates.
  // We still write every response into CacheStorage below, so offline is unaffected.
  var req = e.request;
  try { req = new Request(e.request, { cache: 'reload' }); } catch (err) { req = e.request; }
  return fetch(req).then(function (resp) {
    var copy = resp.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
    return resp;
  }).catch(function () {
    return caches.match(e.request).then(function (cached) {
      if (cached) return cached;
      // R631: the index.html fallback is for NAVIGATIONS only. Serving it for a missing app.js
      // (install() tolerates a failed shell add, so a cache CAN be born without one) hands the
      // browser an HTML document as JavaScript — a syntax error and a dead blank app.
      if (e.request.mode === 'navigate') return caches.match('./index.html');
      return Response.error();
    });
  });
}

// A saved clip, whole or the byte range asked (WebKit's audio element asks 'bytes=0-1' first and plays only from a 206).
function clipAnswer(e, hit) {
  var rg = /^bytes=(\d*)-(\d*)$/.exec(e.request.headers.get('range') || ''); // @no
  if (!rg) return hit; // @no
  return hit.arrayBuffer().then(function (b) {
    var n = b.byteLength, a = rg[1] === '' ? Math.max(0, n - Number(rg[2])) : Number(rg[1]), z = rg[1] !== '' && rg[2] !== '' ? Math.min(Number(rg[2]), n - 1) : n - 1; // @no
    if (a > z || a >= n) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + n } }); // @no
    return new Response(b.slice(a, z + 1), { status: 206, headers: { 'Content-Type': hit.headers.get('Content-Type') || 'audio/mp4', 'Content-Range': 'bytes ' + a + '-' + z + '/' + n, 'Content-Length': String(z - a + 1), 'Accept-Ranges': 'bytes' } }); // @no
  });
}
function clipPath(url) { var p = './' + url.pathname.split('/').pop(); return CLIPS.indexOf(p) >= 0 ? p : ''; } // @no

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;                    // POSTs (logs) handled by the app/queue
  var url = new URL(e.request.url);
  if (url.origin !== location.origin) return;                // API is cross-origin; don't intercept
  var clip = clipPath(url); // @no
  if (clip) { e.respondWith(caches.open(CACHE).then(function (c) { return c.match(clip); }).catch(function () { return null; }).then(function (hit) { return hit ? clipAnswer(e, hit) : fetch(clip).then(function (r) { if (!r.ok) return r; var cp = r.clone(); return caches.open(CACHE).then(function (c) { return c.put(clip, cp); }).then(function () { return clipAnswer(e, r); }); }); })); return; } // @no a clip missed at install is saved whole on its first fetch
  var core = SHELL_FIRST ? (e.request.mode === 'navigate' ? './index.html' : corePath(url)) : ''; // @no
  if (!core) { e.respondWith(networkFirst(e)); return; } // @no
  // P4: her saved file at once, the refresh behind. No saved file (a cache born without it): the network, as before.
  var saved = caches.open(CACHE).then(function (c) { return c.match(core); }).catch(function () { return null; });
  e.respondWith(saved.then(function (hit) { return hit || networkFirst(e); })); // @no
  e.waitUntil(saved.then(function (hit) { return hit ? refreshShell(false) : null; })); // @no
});
