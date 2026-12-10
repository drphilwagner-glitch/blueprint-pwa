/* Blueprint Logger PWA.
 * Compact logging: a complex is an interleaved superset; each round is a box titled "Set N"
 * holding the paired exercises. Per exercise: tappable name (opens video when set), inline
 * compact weight (±2.5) and reps (±1) steppers, Goal→Aim inline, one check.
 * ONE timer per round, started by the A-side only, once per round. Offline queue drains itself.
 */
(function () {
  'use strict';

  var cfg = window.BP_CONFIG || {};
  // API ROUND-TRIP TIMING (21:08 slot 2026-09-16, the capability design/IOS-PITFALLS.md names NOT COVERED: an athlete's session that night
  // read "session fetch still pending after 20000ms", four drain wedges of 83–157 s and a 46 s boot stall, and no server row existed
  // for any of them — the phone is the only witness to platform latency, and workout_open_slow / completion_slow watch two of its
  // ~ten calls). Every fetch to the exec URL is timed here, whatever door made it; one that settles (or aborts) past the 8 s cell
  // reports `api_slow` with the action and the wall time. The clienterror post itself is never timed (it would report itself).
  // Detection only, one row per distinct action+seconds; nothing an athlete sees changes. Reversing line: delete this block.
  var API_SLOW_MS = 8000, _rawFetch = window.fetch;
  var TAP_SLOW_ON = true;   // KPI4-TAPS: a wait she stood in front of over the 1 s line writes a `tap_slow` row (see below)
  var TAP_SLOW_MS = 1000;
  // PHONE-TRACK2 (GRADER 12-10 13:36 row 577, FIX-LIST 12-10 04:5x): A CALL SENT BEHIND A SCREEN ALREADY PAINTED IS NOT A TAP SHE WAITED ON.
  // The Finish screen paints at the tap from the phone's own sets (R635) and its `summary` read fills it in when it lands, yet that read
  // carried no tag, so every summary over 1 s wrote a `tap_slow` (or `api_slow`) row KPI 4 counted as a wait (Linnea 12-09 15:56, 58.2 s).
  // BEHIND_CALL names such a call by action and session id while it is in flight (the PAINTED_SESSION shape: nothing new goes to the
  // server); the timing wrapper below gives its row bg=painted (the summary) or bg=moved (a day move the calendar already shows,
  // DAY_MOVE_INSTANT). A summary that lands late still writes its own `completion_slow` row. No pixel moves.
  // Off until his word. Reversing line: false
  var FINISH_SUMMARY_BEHIND = true;
  var BEHIND_CALL = {};
  // TIME THE APP SPENT IN THE BACKGROUND IS NOT TIME A KID WAITED (21:08 slot 2026-09-30, under Phil's
  // 2026-09-18 item 2 ruling — the same law `bg=` already serves: "a call the phone made behind the
  // athlete's back... the row keeps the wall time but says 'background — no wait felt'").
  // WHAT FORCED IT, off an athlete's own rows tonight: three of her calls ran PAST THEIR OWN ABORT DEADLINE —
  // `logrefused` aborted at 44.0 s against an 8 s deadline, and two `log` POSTs failed at 42.2 s and
  // 43.4 s against a 20 s one. A bounded fetch cannot take five times its bound because a server is
  // busy; `fetchT` bounds with `setTimeout`, and iOS throttles or suspends timers on a hidden page —
  // and her own `queue_pending` rows say "still queued AT HIDDEN", so the app was backgrounded in that
  // stretch. Those seconds went into the api_slow numbers as a wait she felt. She was not looking.
  // This records how much of each call overlapped a hidden page, so the row can say so. It is a READ
  // of visibilityState and a subtraction — it changes nothing about when a call starts, aborts or
  // retries, and it never throws. Reversing line: delete this block and the `hiddenDuring` use below.
  var _hidAccum = 0, _hidSince = (typeof document !== 'undefined' && document.visibilityState === 'hidden') ? Date.now() : 0;
  try {
    document.addEventListener('visibilitychange', function () {
      try {
        if (document.visibilityState === 'hidden') { if (!_hidSince) _hidSince = Date.now(); }
        else if (_hidSince) { _hidAccum += Date.now() - _hidSince; _hidSince = 0; }
      } catch (eHv) {}
    });
  } catch (eHl) {}
  // Total ms this page has spent hidden so far. Two readings subtracted give the hidden time inside a call.
  function _hiddenMs() { try { return _hidAccum + (_hidSince ? (Date.now() - _hidSince) : 0); } catch (eHm) { return 0; } }
  // K4-BGROT (D68, 2026-10-27) — NO BACKGROUND READ IS LEFT IN FLIGHT ACROSS A SUSPENSION.
  // AN ATHLETE'S OWN PHONE, 2026-10-27T13:40:22Z (iOS 18_7, 440x894 standalone, the Pages bundle): the
  // calendar's prefetch of his next session WAS ANSWERED BY THE SERVER IN 0.7 s — the row's own
  // `srvread=13:40:18 week=0.4s 13:40:21 session=2.4s 13:40:22 session=0.7s` says so — and then he put
  // the phone in his pocket. The fetch sat on a frozen page for 1 h 53 m until it woke and failed, and
  // the one ErrorLog row left of it reads `session round trip 6800.3s (failed, ... hidden=6800344)`:
  // `ms` and `hidden` EQUAL TO THE MILLISECOND, which is the signature of a call no eye was on for a
  // single instant of its life. It is the ONE read on the open path with no bound at all — `prefetchNext`
  // passes no budget, so `fetchJson` takes its bare `fetch` branch; R1077's abort rides the drain and
  // R1551's budget rides the press, and this call was given neither.
  // TWO COSTS, AND THE KID'S IS THE BIGGER ONE: his phone had already PAID for that answer and threw it
  // away, so the cache R1637 warms for his tap stayed empty and his next open was cold. And K4 — the one
  // KPI D68 closes on — takes a phone error every time an athlete pockets his phone on the calendar:
  // today it reads 2.0 RED on a day no athlete has logged a single session, which is exactly why that
  // row could not close on its own terms (D93, Phil 2026-10-27).
  // WHY THE HIDE EVENT AND NOT A DEADLINE: `visibilitychange -> hidden` is the last code that runs
  // before iOS freezes the page, and a deadline cannot do this job at all — `fetchT` bounds with
  // `setTimeout`, and a suspended timer does not fire until the page is back, by which time the whole
  // 6800 s is already on the clock and the row is already owed.
  // ONLY A `bg=` READ IS EVER ABORTED, and the three guards are the entire safety case: the tag means
  // nobody is waiting on it; a POST never carries one, so no logged set and no queued batch can be
  // touched by this (REFUSALS row 1); and a background read A TAP HAS JOINED is LEFT ALONE (R1637's
  // `_feltRead_`), because removing a request may never remove the evidence that a kid waited for it.
  // AND NOTHING IS LAUNDERED: the abort lands with the call seconds old, so `ms` falls under the 8 s
  // cell and no row is written at all — the thing being counted stops HAPPENING, which is the only
  // honest way a KPI may move (D32). No pixel, no copy, no tap target: the same screens, warmer.
  // Reversing line: delete this block, the `_bgAbortReg_` branch in the wrapper below, and the wake
  // re-warm beside `prefetchNext`.
  var BG_ABORT = {};
  function _bgAbortReg_(url, ac) { try { if (url && ac) BG_ABORT[url] = ac; } catch (eB1) {} }
  function _bgAbortDone_(url) { try { delete BG_ABORT[url]; } catch (eB2) {} }
  function _bgAbortHidden_() {
    var urls = []; try { urls = Object.keys(BG_ABORT); } catch (eB3) { return 0; }
    var n = 0;
    for (var i = 0; i < urls.length; i++) {
      var u = urls[i];
      try {
        if (_feltRead_(u)) continue;   // R1637: a tap joined this background read — the wait is his, and so is the row
        var ac = BG_ABORT[u]; delete BG_ABORT[u];
        if (ac) { ac.abort(); n += 1; }
      } catch (eB4) {}
    }
    return n;
  }
  try {
    document.addEventListener('visibilitychange', function () {
      try { if (document.visibilityState === 'hidden') _bgAbortHidden_(); } catch (eB5) {}
    });
  } catch (eB6) {}
  try { window.BP_bgabort = function () { return { open: Object.keys(BG_ABORT).length }; }; } catch (eB7) {}   // the rig's and the journey's seam
  try {
    if (typeof _rawFetch === 'function' && cfg.WEBAPP_URL) window.fetch = function (input, init) {
      var url = ''; try { url = (typeof input === 'string') ? input : String(input && input.url || ''); } catch (eU) {}
      if (url.indexOf(cfg.WEBAPP_URL) !== 0 && !(cfg.LOG_URL && url.indexOf(String(cfg.LOG_URL)) === 0) && !(cfg.READ_URL && url.indexOf(String(cfg.READ_URL)) === 0)) return _rawFetch.apply(window, arguments);   // R1720: the log door is the same door to the clock; D-READDOOR: and so is the read door
      var action = '';
      try { action = new URL(url, location.href).searchParams.get('action') || ''; } catch (eA) {}
      if (!action) { try { var b = JSON.parse((init && typeof init.body === 'string') ? init.body : '{}'); action = String(b.action || ''); } catch (eB) {} }
      if (action === 'clienterror') return _rawFetch.apply(window, arguments);
      // BACKGROUND CALLS SAY SO (Phil 2026-09-18 item 2, his own 09-17 14:56 row: `api_slow session 9.5 s` was the calendar's PREFETCH —
      // nobody waited, the morning report led with it as a P0). A call the phone made behind the athlete's back carries `bg=<why>`
      // on its URL (prefetchNext: bg=prefetch); the row keeps the wall time but says "background — no wait felt", and the report files
      // it as a machine row, never a device error. A tap's own read never carries bg.
      var bg = ''; try { bg = new URL(url, location.href).searchParams.get('bg') || ''; } catch (eG) {}
      // K4-FELT (2026-11-01 run 1) — A SLOW READ NAMES THE LIFT IT ASKED FOR. Phil's 18:36Z `history round trip
      // 9.3s` could not be told apart between two causes because no row on record says WHICH exercise's history
      // the phone asked for (the server ring keeps epoch:ms:action; this extra had no lift). A read that carries
      // `exercise=` now writes ` ex=<that name, URL-encoded>` at the END of its api_slow extra, so the next felt
      // history wait names its key. No pixel, no request moves. Reversing line: delete this line and `+ exW` below.
      var exW = ''; try { var _ex9 = new URL(url, location.href).searchParams.get('exercise') || ''; if (_ex9) exW = ' ex=' + encodeURIComponent(_ex9.slice(0, 60)); } catch (eX9) {}
      // K4-BGROT: a background read is handed an abortable signal HERE, at the one choke point that
      // already knows a call is a background one, so the hide handler above can end it before the page
      // freezes. Only when the caller brought no signal of its own (`fetchT`'s budget path owns its
      // controller and is left alone).
      // K4-BGROT-UNTAGGED (D68, 2026-10-28) — AND THE GATE IS THE METHOD, NOT THE TAG. The 10-27 ship
      // registered `bg &&` alone, and 5 h 44 m after it reached an athlete's phone his own open path wrote
      // the same row twice over reads that carry no tag at all: `00:32:30.461Z session round trip 695.0s
      // (failed) ms=694989 hidden=694989` and `00:32:31.121Z exercises ... ms=694886 hidden=694886`, over
      // a server that answered the same question in 0.1-0.2 s eight times in that row's own `srvread`
      // list. `bg=` WAS A PROXY FOR "nobody is waiting on this" AND THE PROXY WAS WRONG: only the
      // calendar's prefetch sends one (:5022), so the open's own `session` and `exercises` reads were
      // never registered and were invisible to the hide handler. What gates it now is the three guards
      // that are real safety properties and not proxies: NEVER A POST (the method itself — REFUSALS
      // row 1: a queued set is forgotten only on the server's own word), never a call that brought its
      // own controller (`fetchT`'s budget path), and never a read A TAP HAS JOINED (the handler's own
      // `_feltRead_` skip, R1637). AND THE WIDENING LAUNDERS NOTHING: the abort still runs
      // `done('aborted')`, so a read the kid had ALREADY waited past the 8 s cell for writes its row with
      // the wall he felt — the only row that stops being written is one whose whole length was hidden.
      // Reversing line: put `bg &&` back in place of the `_meth === 'GET' &&` clause below.
      // K4-FELT (2026-10-31 run 1) — AND A WRITE THAT RIDES A GET IS NEVER ABORTED EITHER. "Never a POST" was the write
      // guard, and seven writes go out as GETs (complete, move, reopen, pullforward, setbw, setintake, enroll). The abort
      // ends only the PHONE's wait: the server runs the write to the end, the phone never reads its `ok`, and the drain
      // re-sends it on the wake — so a pocketed Finish is TWO Finishes on the server, overlapping at the one /exec door.
      // Measured on real WebKit (qa/journeys/j78-pocketed-finish-runs-once.mjs): one pending Finish, a hide 1.5 s into a
      // 6 s `complete` -> server legs 0.1-6.1 s AND 4.6-10.6 s; no hide -> one leg. an athlete's phone 14:28Z today: six
      // `complete` legs for one queued Finish, two of them ending 0.17 s apart. Reversing line: delete `&& !_wGet` below.
      var _wGet = /^(complete|move|reopen|pullforward|setbw|setintake|enroll)$/.test(action);
      var _args = arguments, _ac = null, _meth = 'GET';
      try { _meth = String((init && init.method) || 'GET').toUpperCase(); } catch (eM0) {}
      if (_meth === 'GET' && typeof AbortController === 'function' && !_wGet && !(init && init.signal)) {
        try {
          _ac = new AbortController();
          var _i2 = {}; if (init) { for (var _k in init) { if (Object.prototype.hasOwnProperty.call(init, _k)) _i2[_k] = init[_k]; } }
          _i2.signal = _ac.signal; _args = [input, _i2]; _bgAbortReg_(url, _ac);
        } catch (eBa) { _ac = null; _args = arguments; }
      }
      var t0 = Date.now(), h0 = _hiddenMs(), done = function (how) { try {
          if (_ac) _bgAbortDone_(url);   // K4-BGROT: the registration lives exactly as long as the call
          // R1637: A TAP THAT JOINED THIS READ MAKES IT A WAIT A KID FELT, AND THE CLOCK IS HIS.
          // R1636 lets an identical read in flight be JOINED instead of re-opened, and R1637 makes the
          // `bg=` tag invisible to that key — so the calendar's PREFETCH and the tap that overtakes it
          // are one trip. The hazard is this instrument, not the board: if a real tap joins a background
          // read, the only row left says "background — no wait felt" and the kid's wait DISAPPEARS from
          // K4, which is the one thing removing a request may never do (the same mistake K5 made on
          // 10-13, one instrument over). So a joined trip is re-graded here: the tag is dropped, and the
          // seconds are counted FROM THE TAP — the prefetch's earlier head start was never his wait.
          var _fj = _feltRead_(url), bg9 = bg, t09 = t0, h09 = h0, joinWord = '';
          if (_fj) { bg9 = ''; t09 = _fj.t0; h09 = _fj.h0; joinWord = ', a tap joined this background read — the wait is his'; }
          // KPI4-TAPS: A READ UNDER A BOARD ALREADY UP IS BEHIND HER. The open paints from the prefetched copy and keeps its own
          // `session` read refreshing behind it, and `regen_status` is fired from the paint (its card has its own clock,
          // workout_card); Linnea's 12-09 15:12 `session round trip 193.1s` was such a read under a board painted in 13 ms. Her
          // wait for the board is the open clock's, so the row carries bg=painted. Reversing line: delete this line.
          if (!bg9 && !_fj && (action === 'regen_status' || (action === 'session' && PAINTED_SESSION[new URL(url, location.href).searchParams.get('session_id') || '']))) bg9 = 'painted';
          if (!bg9 && !_fj && (action === 'summary' || action === 'move') && BEHIND_CALL[action + '|' + (new URL(url, location.href).searchParams.get('session_id') || '')]) bg9 = (action === 'move') ? 'moved' : 'painted';   // PHONE-TRACK2: see BEHIND_CALL
          var ms = Date.now() - t09;
          // How much of this call ran while the app was in the background. Clamped to the call's own
          // length: a listener that missed an event must never make a call look longer-hidden than it was.
          var hid = Math.max(0, Math.min(ms, _hiddenMs() - h09));
          // Half or more hidden = nobody was looking at it, so it is filed exactly as `bg=` is filed
          // (Phil 09-18 item 2). Under half, the row still carries the number so the wait can be read honestly.
          var hidWord = hid > 0 ? (hid >= ms / 2 ? ', the app was in the background for ' + (hid / 1000).toFixed(1) + 's of it — no wait felt'
                                                 : ', ' + (hid / 1000).toFixed(1) + 's of it in the background') : '';
          if (ms > API_SLOW_MS) { try { (window.__bpApiSlow = window.__bpApiSlow || []).push({ action: action || 'api', ms: ms, how: how, bg: bg9, hidden_ms: hid, joined: !!_fj, ex: exW ? exW.slice(4) : '' }); } catch (eS) {}   // the journeys' seam (j34 precedent): a localhost build never posts
          reportError('api_slow', (action || 'api') + ' round trip ' + (ms / 1000).toFixed(1) + 's (' + how + ', over the 8 s cell' + (bg9 ? ', background ' + bg9 + ' — no wait felt' : '') + hidWord + joinWord + ')', '', 'ms=' + ms + ' action=' + (action || '?') + ' how=' + how + (bg9 ? ' bg=' + bg9 : '') + (hid > 0 ? ' hidden=' + hid : '') + exW); }
          // KPI4-TAPS (GRADER 12-09 16:53 row 553 item 2): KPI 4 is a tap that made her wait over 1 s, and the row above starts at 8 s,
          // so 1-8 s was never on record. A call she waited on (untagged, under half hidden, not one a queue sends behind her: log,
          // logack, and complete, whose Finish screen paints at the tap, R635) that took 1-8 s writes one `tap_slow` row; over 8 s the
          // api_slow row above is the record. No pixel moves.
          // Reversing line: TAP_SLOW_ON = false.
          else if (TAP_SLOW_ON && ms > TAP_SLOW_MS && !bg9 && 2 * hid < ms && !/^(log|logack|complete)$/.test(action)) {
            reportError('tap_slow', (action || 'api') + ' waited ' + (ms / 1000).toFixed(1) + 's (' + ms + ' ms, ' + how + ', over the 1 s line)' + exW, '', 'ms=' + ms + ' action=' + (action || '?') + ' how=' + how + (hid > 0 ? ' hidden=' + hid : '') + exW); } } catch (eR) {} };
      var p = _rawFetch.apply(window, _args);
      return p.then(function (r) { done('settled'); return r; }, function (err) { done(err && err.name === 'AbortError' ? 'aborted' : 'failed'); throw err; });
    };
  } catch (eW) {}
  var params = new URLSearchParams(location.search);
  var athlete = params.get('athlete') || localStorage.getItem('bp_athlete') || '';
  // R601 TOKEN INDIRECTION (Phil's R600 ruling: rotations must touch zero athletes). The bookmark's
  // URL token is now the ENROLLMENT credential; every call authenticates with a DEVICE token the
  // server minted for this install. Order matters: device token first (survives link rotation),
  // URL/stored link token as the fallback that can always re-enroll.
  var urlToken = params.get('token') || localStorage.getItem('bp_token') || '';
  var deviceToken = '';
  try { deviceToken = localStorage.getItem('bp_devtok_' + athlete) || ''; } catch (eDt) {}
  var token = deviceToken || urlToken;
  if (params.get('athlete')) localStorage.setItem('bp_athlete', athlete);
  if (params.get('token')) localStorage.setItem('bp_token', params.get('token'));
  // R1581 (2026-10-14, D1/K5) — IS THIS BROWSER DRIVEN? R875/R1136's two words in R1136's own precedence,
  // hoisted out of `enrollDevice` so the enrol class and the per-request class are ONE definition and can
  // never drift. '' for every real phone, always.
  function bpSrcWord() {
    try { return (typeof navigator !== 'undefined' && navigator.webdriver) ? 'webdriver'
                 : (localStorage.getItem('bp_journey') === '1' ? 'journey' : ''); } catch (e) { return ''; }
  }
  // R1581 — THE READS SAY IT TOO, NOT JUST THE ENROL. R1485 put this word on the boot enrol so the device
  // ring could evict our journeys before a kid's phone. K5 needs it on the READ, because the request that
  // produced this morning's false "5.6 s (an athlete session)" was the calendar's own `week` — fired BEFORE the
  // enrol answers, so it rides the link token and the server can see no device class for it at all.
  // Idempotent (fetchJson retries re-enter with the same url) and ABSENT for an undriven browser, so every
  // real phone sends exactly the bytes it sent before. Reversing line: return `u` unchanged.
  function bpTagSrc(u) {
    try {
      var w = bpSrcWord(); if (!w) return u;
      var str = String(u || ''); if (str.indexOf('src=') >= 0) return u;
      return str + (str.indexOf('?') >= 0 ? '&' : '?') + 'src=' + w;
    } catch (e) { return u; }
  }
  // R1650 (2026-10-18, K5-MARKWALL) — THE DEVICE SAYS SO, BECAUSE NOTHING ELSE CAN SAY IT FOR IT.
  // R1581 above is one-sided: a DRIVEN browser declares itself and a phone "sends what it always sent".
  // That silence is what let a 187 ms `week` read of our own — a real athlete's token, no bg, no src, no
  // dev key — become "the slowest workout open of the day: 0.2 s GREEN" on 2026-10-18, a day no kid
  // opened a workout, over an athlete's real 9.7 s of the day before. The per-caller guard has failed TWICE
  // (K5-OWNTRAFFIC's `bg=diag` by hand, and ~12 harness callers that still carry nothing), so the engine
  // now asks for an AFFIRMATIVE word and this is the only place that can give it: the bundle a kid's
  // phone actually runs. NOT A PIXEL — one query parameter on the read path, no copy, no tap target, no
  // render, and nothing served changes (`dv` is read only while a telemetry row is being written).
  // ONE WORD IN TWO FILES, deliberately: `LoggerApi.gs MARK_DEV_SAY` and the `dv=1` here (r1650 arm 9).
  // Reversing line: return `u` unchanged — the engine then reads every mark `nosay` and K5 falls back to
  // the last day that holds an attributed open, which is a blind K5, never a false green.
  function bpTagDev(u) {
    try {
      if (bpSrcWord()) return u;             // a driven browser has already said what it is (R1581)
      var str = String(u || ''); if (str.indexOf('dv=') >= 0) return u;   // fetchJson retries re-enter
      // READER FIRST (Phil 2026-10-22, item 2: "print the build each phone runs"): every read of an undriven browser
      // names this bundle's stamp; the engine notes it per athlete off the week read (`_phoneBuildNote_`) and
      // `phonebuilds` prints it. One query parameter, no pixel, no extra request.
      return str + (str.indexOf('?') >= 0 ? '&' : '?') + 'dv=1&bld=' + encodeURIComponent(APP_BUILD);
    } catch (e) { return u; }
  }
  // R1724 (K5-MARKWALL, 2026-10-30) — THE READS THAT COULD NOT DECLARE THEMSELVES, AND BOTH WORDS ARE
  // SAYABLE AT ONE PLACE. R1650 gave `phone` an AFFIRMATIVE meaning and `bpTagDev` is the only line that
  // can say it — but it is reached from `fetchJson` alone, and SEVEN kid-facing reads over FOUR acts
  // (exscheme ×2, exercises, profile ×2, report ×2) are issued by a BARE `fetch`. They arrived with no
  // `dv`, the engine set `_REQ_DEV = ''`, `_markWord_` answered `nosay`, and that act COULD NEVER READ
  // `phone` FROM ANY PHONE. an athlete's own device proved both halves in the same second on 10-29, build
  // 20261029T195507Z: `week` 3031 ms `phone` (it goes through fetchJson) and `profile` 7502 ms `nosay`
  // (it did not), 0.8 s apart.
  // WHY THE HELPER AND NOT A SECOND TAGGER CALL AT EACH SITE: three of the seven are reads NOBODY WAITS
  // ON — the finish screen's profile PRE-WARM and the two `exscheme` reconciles that land after
  // `applySwapAll` has already changed the screen — so handing them `dv=1` would AFFIRM a wait a kid
  // never felt, on the largest numbers of the set. That is a FALSE RED NAMING A KID, the exact class
  // this row convicted on 10-28, and it is why the naive fix is run here as a mutant (`taggerbare`)
  // rather than argued about. One word per leg, and the word is the truth about who was waiting:
  // `bgWhy` given = nobody was (never `dv`), absent = the athlete is (the device word, via bpTagDev's
  // own undriven-only predicate, so R1581's driven browsers still declare nothing).
  // NOT A PIXEL AND NOT A TRIP: one query parameter on reads this bundle already made. `dv` and `bg`
  // are read only while a telemetry row is being written (doGet's `_REQ_DEV`/`_REQ_BG`), and neither
  // enters a cache key — the profile cache is `prof5_<athlete>_<planCacheVersion>`, so the pre-warm
  // still warms the very entry the tap reads. The hide-abort is keyed on the METHOD, not on this tag
  // (K4-BGROT-UNTAGGED), so nothing about what gets aborted moves either.
  // Reversing line: delete this function and send the seven sites through a bare `fetch` again.
  function bpTagRead(u, bgWhy) {
    try {
      var str = String(u || '');
      if (bgWhy) {
        if (str.indexOf('bg=') >= 0) return str;   // already declared; never stack a second word
        return str + (str.indexOf('?') >= 0 ? '&' : '?') + 'bg=' + encodeURIComponent(bgWhy);
      }
      // K4-FELT (2026-11-13): a DRIVEN browser says `src=` here as fetchJson does — bpTagDev alone adds
      // nothing for one, so a journey's profile read reached the door bare and stood in K5 as Phil's own
      // 3.3 s open. An undriven phone gets no src word (bpTagSrc returns it unchanged). Reversing line:
      // drop the bpTagSrc wrap.
      return bpTagDev(bpTagSrc(str));
    } catch (e) { return u; }
  }
  // One-time invisible enrollment: fire-and-forget on boot when this install has no device token.
  // On success every SUBSEQUENT request rides the device token (the closure var flips); failure of
  // any kind changes nothing — the link token keeps working exactly as before this build.
  function enrollDevice() {
    if (deviceToken || !urlToken || !athlete || !(cfg.WEBAPP_URL)) return;
    try {
      // R1485 (2026-10-08): the enrol request says whether this browser is DRIVEN. The server's device ring holds 20 and
      // our journeys walk real athletes' names wearing the same iPhone UA a kid's phone wears, so without this word the
      // ring cannot prefer the kid when it evicts — `enrolcensus` read an athlete at 116 enrolments in one round against his
      // own phone's single slot. Same two words, same precedence, as R875/R1136's error-row tag (`[source=webdriver]`
      // beats `[source=journey]`); absent, the request is byte-identical to what every phone sent before, and the server
      // treats an unmarked enrolment as a phone. Reversing line: drop the `src` term.
      var bpSrc = bpSrcWord();   // R1581: one definition, shared with bpTagSrc
      fetch(cfg.WEBAPP_URL + '?action=enroll&athlete=' + encodeURIComponent(athlete) +
            '&token=' + encodeURIComponent(urlToken) +
            '&ua=' + encodeURIComponent(String(navigator.userAgent || '').slice(0, 40)) +
            (bpSrc ? '&src=' + bpSrc : '') +
            // READER FIRST (Phil 2026-10-22, item 2: "Print the build each phone runs"): the boot enrol names this
            // bundle's stamp, so the engine's device_enrolled row carries it and `phonebuilds` can print, per athlete,
            // the build his phone last booted on. One query parameter on a fire-and-forget request; no pixel.
            '&bld=' + encodeURIComponent(APP_BUILD))
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.ok && d.device_token) {
            deviceToken = String(d.device_token);
            try { localStorage.setItem('bp_devtok_' + athlete, deviceToken); } catch (eS) {}
            token = deviceToken;
          }
        }).catch(function () {});
    } catch (eEn) {}
  }
  // Revocation self-heal: a device token the server no longer lists gets 'forbidden' — drop it and
  // fall back to the bookmark's link token (which re-enrolls on the next boot). Without this, a
  // revoked device would stay dead even though its bookmark is still valid.
  function tokenRejected() {
    if (!deviceToken) return false;
    try { localStorage.removeItem('bp_devtok_' + athlete); } catch (eR) {}
    deviceToken = '';
    if (urlToken) { token = urlToken; return true; }   // caller may retry with the link token
    return false;
  }

  var app = document.getElementById('app');
  var meta = document.getElementById('meta');
  var syncEl = document.getElementById('sync');
  // CLIENT CACHE VERSION. Every cached payload is keyed by it, so a build that changes payload shape
  // ignores what the device already has instead of painting it. Without this, a server-side fix
  // reached nobody: the phone instant-paints the OLD session from localStorage and Phil sees the bug
  // he already reported, days after it was fixed. Bump this whenever the payload shape changes —
  // same discipline as sw.js's CACHE and the server's _PAYLOAD_SCHEMA_V.
  var CACHE_V = 'c8';   // R685: session payloads gained switch_s @626 with NO bump — a cached c7 session read switchS 0 and Phil's whole 08-29 session ran trailing-rest-only. (c7 was R661: merit levels.)
  // CACHE-VERSION HANDSHAKE (Phil P0 2026-08-12, the FOURTH stale-phone bite — permanent fix).
  // APP_BUILD is this bundle's stamp; the week payload carries the server's expected build
  // (pwa_ver). Mismatch => force the service worker to update and reload ONCE per version.
  // The payload fetch fires at every open — the one channel that reaches a warm-recalled
  // standalone PWA, which never cold-relaunches and so never re-checks sw.js on its own.
  var APP_BUILD = '20261210-rounddays';   // 12-10: the calendar note's number of days read from his round_expiry_days cell (row 582 item 2). Reversing line: '20261210-daymove'
  function versionHandshake(pwaVer) {
    try {
      if (!pwaVer || String(pwaVer) === APP_BUILD) return;
      // L132 NO RELOAD MID-WORKOUT (Phil 2026-08-13, born with the F1 fix). The one-shot reload
      // tearing down a LIVE workout is how an athlete's 8/12 ECC lost 28 sets: everything confirmed but
      // not yet queued died with the page, and the null-SESSION guard discarded the rest in silence.
      // A reload defers while any session is active and fires at the next calendar open instead.
      var inWorkout = false;
      try { inWorkout = !!(SESSION || sessionStorage.getItem('bp_open_session')); } catch (eW) {}
      if (inWorkout) { try { sessionStorage.setItem('bp_pending_reload', String(pwaVer)); } catch (eP) {} return; }
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
        navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update(); }).catch(function () {});
      }
      var mark = 'bp_reloaded_' + pwaVer;
      if (sessionStorage.getItem(mark)) return;      // one reload per version: no loops, ever
      sessionStorage.setItem(mark, '1');
      setTimeout(function () { location.reload(); }, 400);   // let the SW update kick off first
    } catch (e) {}
  }
  try { window.BP_handshake = versionHandshake; } catch (e) {}   // j25 drives the defer law (BP_qCount precedent)
  try { window.BP_killSession = function () { SESSION = null; }; } catch (e) {}   // j25 simulates the torn-down-SESSION path (L131 red-proof)
  var SESSION = null;
  // R1490 (ORDER 10-09 item 2): the session object each open PAINTED, by id, so the fresh fetch can tell whether the board on
  // screen is the server's. `boardSig` is the prescription an athlete is served — lift, variant, every set's kind/load/reps/
  // hold — and nothing else (status, history, last_loads and the like change without moving a board).
  var PAINTED_SESSION = {};
  var R1490_FRESH_BOARD = true;
  // PHONE-1208 (c) (GRADER 12-08 04:48 row 479 item 10, "the hole: a set logged before the refresh lands goes up under the old
  // board's lifts"): R1490 repaints a stale copy only while NO set is logged on the screen. One set logged in the 3-11 s before
  // the fresh board lands, and the stale board stays for the whole workout: every later set goes up under the copy's lifts,
  // loads and slots, though the server already answered with the coach's new board. Flag on: the fresh board is painted over
  // logged sets too, BUT ONLY WHEN EVERY SET DONE ON THIS SCREEN IS A (complex, lift, set) THE FRESH BOARD ALSO SERVES — so a
  // done row never leaves her screen, and the sets themselves are never touched: they sit in the phone's queue exactly as
  // they were tapped and go up as she did them. When a done set's lift is gone from the fresh board the screen is kept, as
  // today. The same "Your coach updated this workout" line as R1490. A KID-SCREEN CHANGE (a board repainted mid-workout):
  // held off every phone until its 390px shots are approved (qa/for-phil/phone-1208/). Walk: qa/walks/phone-1208.mjs --part c.
  // Reversing line: STALE_BOARD_REPAINT_ON = false.
  var STALE_BOARD_REPAINT_ON = true;    // ON 12-08 19:3x (GRADER 19:03 row 522; A140, A141 pass Phil 19:02)
  function doneFitsBoard(fresh) {
    var sid = String(fresh && fresh.session_id || ''), serves = {}, any = false;
    if (!sid) return false;
    (fresh.slots || []).forEach(function (sl) {
      (sl.exercises || []).forEach(function (e) {
        (e.sets || []).forEach(function (t) { serves[[sid, sl.complex_name, e.exercise, t.set_no].join('|')] = 1; });
      });
    });
    for (var k in LOCAL_DONE) {
      if (!Object.prototype.hasOwnProperty.call(LOCAL_DONE, k) || !LOCAL_DONE[k] || k.indexOf(sid + '|') !== 0) continue;
      any = true;
      if (!serves[k]) return false;
    }
    return any;   // a done row this phone cannot account for (LOCAL_DONE empty) keeps the screen
  }
  function boardSig(s) {
    try {
      return JSON.stringify((s && s.slots || []).map(function (sl) {
        return [sl.complex_name || sl.slot || '', (sl.exercises || []).map(function (e) {
          return [e.exercise || '', e.variant_name || '', (e.sets || []).map(function (t) {
            return [t.kind || '', t.target_load == null ? '' : t.target_load, t.target_reps == null ? '' : t.target_reps, t.duration_s == null ? '' : t.duration_s];
          })];
        })];
      }));
    } catch (e) { return ''; }
  }

  function todayISO() { return new Date().toLocaleDateString('en-CA'); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function uuid() { return (self.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2); }
  function planUrl() { return readUrl() + '?action=plan&athlete=' + encodeURIComponent(athlete) + '&date=' + todayISO() + '&token=' + encodeURIComponent(token); }
  function show(msg, cls) { app.innerHTML = ''; app.appendChild(el('p', cls || 'empty', msg)); }

  // ---- offline queue (IndexedDB): fire-and-forget idempotent POST + retry; badge never sticks ----
  // R1077 (an athlete 2026-09-15 16:36–16:57): a fetch that never settles wedged the drain for the rest of her session — 26 sets
  // tapped after it never left the phone, and nothing reported it (the beacon counted them, the drain never ran again). Every
  // fetch the drain waits on now carries a deadline: an aborted fetch is a failed try, never a held lock.
  var SEND_TIMEOUT_MS = 20000, ACK_TIMEOUT_MS = 8000;
  function fetchT(url, opts, ms) {
    opts = opts || {};
    if (typeof AbortController !== 'function') return fetch(url, opts);
    var ac = new AbortController(); opts.signal = ac.signal;
    var t = setTimeout(function () { try { ac.abort(); } catch (eA) {} }, ms);
    return fetch(url, opts).then(function (r) { clearTimeout(t); return r; }, function (err) { clearTimeout(t); throw err; });
  }
  // R1720 (D68, 2026-10-30): THE LOG POST HAS ITS OWN DOOR. `cfg.LOG_URL` is a second deployment of the same engine
  // carrying only what a save can reach (~190 KB against the kid's door's 1.62 MB), so the platform hop a kid pays on
  // every logged set is the small project's and not the whole engine's. Same project, same properties, same tabs,
  // same `_handleLog_` byte for byte. Every other call — reads, complete, move, the ack read-backs, the error
  // reporter — keeps the kid's door. With no LOG_URL in config the save goes exactly where it went: the fallback
  // is the whole of the reversing line (delete LOG_URL from pwa/config.js and ship).
  function logUrl() { return (cfg.LOG_URL && String(cfg.LOG_URL)) || cfg.WEBAPP_URL; }
  // D-READDOOR (K4-FELT 2026-11-03): THE EIGHT READ GETs HAVE THEIR OWN DOOR. `cfg.READ_URL` is a further deployment of
  // the same engine carrying only what session, week, regen_status, exercises, logack, plan, profile and history can
  // reach (~447 KB against the kid's door's 1.75 MB; qa/harness/k4-read-payload.mjs), because the platform hop on
  // every read scales with the deployment's bytes. Same project, same properties, same tabs, the same handlers byte
  // for byte. pullforward, move, complete, every other GET and every POST keep the kid's door. An empty or absent
  // READ_URL sends every read exactly where it went: the fallback is the whole of the reversing line.
  function readUrl() { return (cfg.READ_URL && String(cfg.READ_URL)) || cfg.WEBAPP_URL; }
  function sendLog(rows) {
    var p9 = fetchT(logUrl(), { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'log', athlete: athlete, token: token, rows: rows }) }, SEND_TIMEOUT_MS);
    // R1636: a logged set closes every open read to joiners — at this edge and at its settle. BEHIND the
    // send and inside a try on purpose: rigs lift this door alone (d1-roundtrip-census, server.mjs) into a
    // world holding none of the app's other declarations, and a counter must never be able to lose a set.
    try { _writeEpochBump_('log'); _writeSettleBump_(p9, 'log'); } catch (eEb1) {}
    return p9;
  }
  // D1 STEP (2) — THE WRITE'S OWN ANSWER IS THE ACK (R1607, built 2026-10-15, HELD OFF EVERY PHONE).
  //
  // D1's title is "Move day takes 60+ s on the phone" and D1 proved on 2026-10-15 that the number is a
  // REQUEST COUNT, not a latency: the server's share of a kid's wall clock is 1.1-1.5% and ~5-7 s per
  // round trip is paid outside the engine, where no server cut can reach it. The census (qa/harness/
  // d1-roundtrip-census.mjs) then counted the trips: the FINISH TAP is 5-9, and 1-5 of them buy nothing —
  // `logack` (up to 4 tries, 2 s apart) and `logrefused` exist only to re-derive the verdict `_handleLog_`
  // ALREADY RETURNED and `sendLog` threw away, because the POST goes out `mode:'no-cors'`.
  //
  // THE PREMISE UNDER THAT DISCARD WAS FALSE AND IS NOW MEASURED: the engine's own comment said a browser
  // POST to an Apps Script Web App "HAS TO" go out no-cors and that GET is the only readable channel.
  // On 2026-10-15 a real WebKit page at the PWA's own origin POSTed the live /exec with Content-Type
  // text/plain and NO mode:'no-cors' and READ r.json(); ACAO=* came back on BOTH legs (the 302 from
  // script.google.com and the content hop from script.googleusercontent.com). The rule is not "GET only",
  // it is "SIMPLE REQUEST only" — add one custom header and the browser preflights, a Web App answers no
  // OPTIONS, and the fetch rejects. text/plain with no custom headers is exactly what sendLog sends.
  //
  // PROGRESSIVE, NEVER A SWAP, AND THAT IS THE WHOLE SAFETY ARGUMENT: a readable POST that is ever blocked
  // REJECTS, and the drain's `.catch` would park every queued row for ever — sets never leaving a kid's
  // phone, which is strictly worse than the 35 s this saves. So the readable send is an ATTEMPT: on ANY
  // rejection the opaque send goes out behind it and the existing logack/logrefused read-backs settle the
  // batch exactly as they do today. `sendLog` above is byte-for-byte the send their phones run.
  // SHIPPED ON HIS WORD, 2026-10-16: A32 reads `pass` (qa/APPROVALS.tsv, answered 2026-10-16). Nothing
  // about the cut moved for the flip — these are the bytes the four mutants convicted on 10-15 — and the
  // ONE thing his answer decides is WHEN the refused-set card reaches the athlete, which is now.
  // Reversing line: LOG_ACK_READABLE_ON = false (and arm 1 of qa/harness/d1-logack-readable.mjs, which
  // reds the moment the line and A32's answer disagree in EITHER direction).
  var LOG_ACK_READABLE_ON = true;   // GUARD: A32 — pwa/app.js changes how a refused set reaches the athlete's card (rule 27); ANSWERED pass 2026-10-16
  function sendLogRead(rows) {
    var p9 = fetchT(logUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'log', athlete: athlete, token: token, rows: rows }) }, SEND_TIMEOUT_MS)
      .then(function (r) { return r.json(); });
    try { _writeEpochBump_('log'); _writeSettleBump_(p9, 'log'); } catch (eEb2) {}   // R1636: the readable send is the same write, same law, same guard as sendLog
    return p9;
  }
  // Mark this session done on Finish so reopening advances to the next planned session.
  //
  // COMPLETES RIDE AN ACK'D QUEUE (F1 root A, Phil 2026-08-13). The old form was ONE opaque no-cors
  // POST with an empty catch — no queue, no ack, no retry. Phil finished his 8/10 Full Body and that
  // single fragile write died silently: no done, round never closed, no next-round mint. Logs have
  // survived every network hiccup since the IndexedDB queue landed; completes now get the same
  // discipline — a GET the client can READ (the move lesson: an opaque write is indistinguishable
  // from a broken app), retried from a pending list until the server actually says ok.
  // R1208 (Phil 2026-09-21 A1 — his own 09-20 session "completed itself before my last complex"; L381: a session completes only on the
  // athlete's deliberate tap): every pending complete carries the TIME of the Finish tap (`at`), the server refuses one that arrived after
  // a set logged later than it (`stale_complete`), and the phone drops that entry and says so — a Finish from another day never lands on a
  // workout in progress. The entries were bare session ids before; both shapes are read.
  // K4-FELT (2026-10-31): AN ANSWERED FINISH IS NEVER RE-SENT BY THE PAGE THAT HEARD THE ANSWER. an athlete's 10-13 Finish reached the
  // server 12 times, every one answered ok (4 in 3 s on 10-24, 6 in 25 s on 10-31 14:28 — the 33.8 s "complete" K4 billed her). The
  // forget below REWRITES the stored list and the drain then re-reads it; when setItem throws (iOS quota) the save was swallowed, the
  // sid read back, and it went out again for as long as the server kept saying ok. COMPLETE_ACKED is this page's memory of an ok, so
  // a failed forget can no longer loop; a failed save sheds our own history cache once and tries again, and says so if it still fails.
  // A NEW tap of the same sid (reopen, then Finish) clears its ack — no tap is ever dropped. Rig qa/harness/k4felt-forgetloop.mjs.
  // Reversing line: delete COMPLETE_ACKED and its three uses, and restore savePendingCompletes' bare try/catch.
  var COMPLETE_ACKED = {};
  function pendingCompletes() { try { return JSON.parse(localStorage.getItem('bp_pending_completes') || '[]').map(function (x) { return (x && typeof x === 'object') ? x : { sid: x, at: '' }; }).filter(function (x) { return !COMPLETE_ACKED[x.sid]; }); } catch (e) { return []; } }
  function savePendingCompletes(list) {
    var put = function () { localStorage.setItem('bp_pending_completes', JSON.stringify(list)); };
    try { put(); return true; } catch (e) {}
    try { for (var iS = localStorage.length - 1; iS >= 0; iS--) { var kS = localStorage.key(iS); if (kS && kS.indexOf('bp_hist_') === 0) localStorage.removeItem(kS); } put(); return true; } catch (e2) {}
    return false;
  }
  function sendComplete(sessionId) {
    delete COMPLETE_ACKED[sessionId];
    var pend = pendingCompletes();
    if (!pend.some(function (x) { return x.sid === sessionId; })) { pend.push({ sid: sessionId, at: new Date().toISOString() }); savePendingCompletes(pend); }
    return drainCompletes(sessionId);
  }
  var drainingC = false;
  // K4-FELT (2026-11-16 run 2) — A FINISH THE QUEUE RE-SENDS IS A CALL NOBODY WAITS ON, AND SAYS SO. June tapped Finish
  // 11-17 00:44:40Z and pocketed the phone; the server took it (event_finish 00:44:52Z) but the answer was lost, so the
  // Finish stayed queued and the wake re-sent it at 00:59:23Z: the server answered in 0.1 s, the wall read 17.0 s, and K4
  // filed it as "June · finishing the workout · waited 17.0 s". The Finish screen paints at the tap (R635), so only the
  // TAPPED session's send is his; any other send (the 20 s tick, `online`, releaseBg, an older Finish the tap's drain
  // clears first) carries bg=queue. The word follows the session id, never the argument: `online` hands this an Event.
  // `bg` moves no write — the engine reads it for telemetry only, and livefreeze takes every event_finish unfiltered.
  // Reversing line: drop `feltSid` here and in sendComplete, and the bg=queue term from the url.
  // Rig: qa/harness/k4felt-forgetloop.mjs arms 6-6d (mutants feltdrain, eventfelt).
  function drainCompletes(feltSid) {
    if (drainingC || !navigator.onLine) return Promise.resolve();
    if (bgHeld()) return Promise.resolve();   // R1245: yield the pool to an unpainted open (the 20 s tick and releaseBg retry)
    var pend = pendingCompletes();
    if (!pend.length) return Promise.resolve();
    drainingC = true;
    var sid = pend[0].sid, at = pend[0].at || '';
    var url = cfg.WEBAPP_URL + '?action=complete&athlete=' + encodeURIComponent(athlete) +
      '&token=' + encodeURIComponent(token) + '&session_id=' + encodeURIComponent(sid) + (at ? '&finished_at=' + encodeURIComponent(at) : '') + (sid === feltSid ? '' : '&bg=queue');
    var forget = function () {
      COMPLETE_ACKED[sid] = 1;
      if (!savePendingCompletes(pendingCompletes().filter(function (x) { return x.sid !== sid; }))) reportError('complete_forget_failed', 'the phone could not rewrite its Finish queue after the server answered ' + sid + ' — held in memory, not re-sent (K4-FELT)', sid, '');
    };
    return fetchJson(url).then(function (d) {
      drainingC = false;
      if (d && d.ok) { forget(); if (sid !== feltSid) completeLandedWeek(); return drainCompletes(feltSid); }   // clear any others waiting
      if (d && d.error === 'stale_complete') {   // R1208: a set was logged after this Finish — the workout is still open; the Finish is dropped, never replayed
        forget(); reportError('complete_stale_dropped', 'a Finish from ' + at + ' was refused: a set landed after it (' + String(d.newer_set_at || '') + ') — dropped, the workout stays open (R1208)', sid, '');
        // R1248 (an athlete 2026-09-23 18:02 her clock): the drop was SILENT — she believed she finished and the workout
        // silently stayed open. The athlete gets the one-line signal, and the cached week/session are dropped so the
        // calendar reads the workout as open instead of the stale copy. The Finish itself is never replayed (R1208's
        // law): a new Finish is the athlete's tap.
        try { localStorage.removeItem('bp_week_' + CACHE_V + '_' + athlete); localStorage.removeItem('bp_sess_' + CACHE_V + '_' + athlete + '_' + sid); } catch (eSt) {}
        toast('That workout is still open — a set saved after you tapped Finish. Open it and finish again.');
        return drainCompletes();
      }
      // Not ok: stays pending; the drain ticks below retry it. The athlete is told ONCE per attempt
      // wave, not spammed — the badge machinery already shows pending state for logs.
      return null;
    }).catch(function () { drainingC = false; });
  }
  // R1208: "A finished session can be reopened from the completion screen for the rest of that day. No confirm step; the reopen is the
  // guard." One tap → the server puts the day's DONE rows back to started (its own guard: own session, today) → the workout opens with
  // every logged set restored and the rest to log. Refused on another day, with one line.
  function reopenSession(sid) {
    var url = cfg.WEBAPP_URL + '?action=reopen&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token) + '&session_id=' + encodeURIComponent(sid);
    savePendingCompletes(pendingCompletes().filter(function (x) { return x.sid !== sid; }));   // a Finish still queued for it must not land on the reopened workout
    return fetchJson(url).then(function (d) {
      if (d && d.ok) {
        try { localStorage.removeItem('bp_week_' + CACHE_V + '_' + athlete); } catch (e) {}
        try { localStorage.removeItem('bp_sess_' + CACHE_V + '_' + athlete + '_' + sid); } catch (e2) {}
        try { (window.__bpReopened = window.__bpReopened || []).push(sid); } catch (e3) {}   // j51 seam
        openSession(sid); return true;
      }
      toast(d && d.error === 'reopen_window' ? 'A finished workout can be reopened only on the day it was done.' : 'Could not reopen this workout — try again.');
      return false;
    }).catch(function () { toast('No connection — reconnect and try again.'); return false; });
  }
  window.addEventListener('online', drainCompletes);
  setInterval(function () { if (navigator.onLine) drainCompletes(); }, 20000);
  // FINISH-CLOSE (GRADER 12-08 04:48 item 9; qa/for-phil/FINISH-CLOSE.md holes 1 and 2): a Finish tapped and then the app closed
  // inside seconds sat in the queue until the 20 s tick — open, look, close inside 20 s and it never left — and when the queue
  // did deliver it, the calendar on screen still read the day "started" (only the tap's own send dropped the week cache).
  // Now (1) a queued Finish is sent at launch and on every return to the app (the boot call at the foot of this file and the
  // visibilitychange line below), and (2) a QUEUED Finish that lands drops the week cache exactly as the tap's own send does, re-reads
  // the week into it, and — only if the calendar is the screen on show — repaints it from that fresh copy (no spinner: the
  // copy is written before the repaint, so loadHome paints it and asks the server nothing). The tap's own send (sid ===
  // feltSid) keeps its own path below the Finish button. Double sends: `drainingC` still allows ONE drain in flight per page;
  // a re-sent Finish the server already took answers replay (Save.gs). Nothing new is drawn: the calendar paints the status
  // the server sent, as every launch already does. Walk: qa/walks/finish-close.mjs --stub (control: BP_FLAGS
  // FINISH_CLOSE_DRAIN=false reds arm A). Reversing line: set FINISH_CLOSE_DRAIN false (or delete it, completeLandedWeek, its
  // call in drainCompletes, and the boot and visibilitychange calls).
  var FINISH_CLOSE_DRAIN = true;    // ON 12-08 20:0x (GRADER 19:17 row 523): live as Coach Test, closes 0.2 s, 1 s (19:47) and 3 s (19:56) green 4/4 each. Reversing line: false
  var HOME_SCREEN = 0;   // loadHome's screen ticket: the calendar is on show while isCurrent(HOME_SCREEN)
  function completeLandedWeek() {
    if (!FINISH_CLOSE_DRAIN) return;
    try { localStorage.removeItem('bp_week_' + CACHE_V + '_' + athlete); weekTouch(); } catch (e) {}   // R1385, as the tap's own send
    fetchJson(readUrl() + '?action=week&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token))
      .then(function (d) {
        if (!(d && d.ok && d.sessions && d.sessions.length)) return;
        try { localStorage.setItem('bp_week_' + CACHE_V + '_' + athlete, JSON.stringify({ at: Date.now(), plain: weekPlain(d), sessions: d.sessions })); } catch (e) {}
        if (HOME_SCREEN && isCurrent(HOME_SCREEN)) loadHome();
      }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (FINISH_CLOSE_DRAIN && !document.hidden && navigator.onLine) drainCompletes(); });
  // Move an unlogged session to another day (reschedule). GET, not the no-cors POST the rest of the
  // writes use: a no-cors response is opaque, so the old version could not tell success from failure
  // and just reloaded on a timer. A move that silently does nothing is indistinguishable from a
  // broken app — resolves to the server's actual answer so the caller can report it.
  // R1355b (an athlete 2026-10-01T22:03:27Z: `move round trip 152.2s (failed...)`, how=failed, and the
  // server's own slow ring in the same row shows three `move` executions completing — the Plan was
  // rewritten while his phone told him "No connection"). Apps Script runs to completion whether or
  // not the client is still listening, so a REJECTED fetch establishes nothing about the write.
  // Two things follow, and both are here rather than in the callers because both callers need them:
  //   (a) ONE in-flight move per session. Nothing used to block a second tap, so the move a kid was
  //       told had failed was applied AGAIN to a different day (and on 09-28 seven overlapping move
  //       executions starved his own reads on the same tab).
  //   (b) A non-abort rejection is not a verdict: re-read the week and report what the Plan SAYS.
  //       An AbortError is still 'offline' — there the client chose to stop, and nothing landed.
  var MOVE_INFLIGHT = {};
  try { window.BP_sendMove = function (sid, d) { return sendMove(sid, d); }; } catch (eSm) {}   // j73 seam (R1490)
  var WEEK_WIN_END = '';   // R1428: the round's window end, as the week payload reported it (see the move picker)
  // row 582 item 2 (Phil 14:38): the calendar note's number of days is his round_expiry_days cell as the week read serves it (round_days), kept for the
  // next open; nothing typed here. Before a phone's first week read the two sentences print without the number.
  var WEEK_ROUND_DAYS = (function () { try { var n = Number(localStorage.getItem('bp_round_days')); return n > 0 ? n : 0; } catch (e) { return 0; } })();
  function sendMove(sessionId, toDate) {
    var key = String(sessionId);
    if (MOVE_INFLIGHT[key]) return MOVE_INFLIGHT[key];
    var url = cfg.WEBAPP_URL + '?action=move&athlete=' + encodeURIComponent(athlete) +
      '&token=' + encodeURIComponent(token) + '&session_id=' + encodeURIComponent(sessionId) +
      '&to_date=' + encodeURIComponent(toDate);
    var p = fetch(url).then(function (r) { return r.json(); })
      .catch(function (err) {
        if (err && err.name === 'AbortError') return { ok: false, error: 'offline' };
        return verifyMoved(sessionId, toDate);
      })
      .then(function (res) {
        delete MOVE_INFLIGHT[key];
        // R1490: a moved session may be re-laid under its new date — the copy this phone kept is no longer the board (j73 arm E)
        if (res && res.ok) { try { localStorage.removeItem(sessCacheKey(sessionId)); } catch (eMc) {} }
        // K4-FELT (KPI 5, 12-02): and the server's copy is fetched into its place at once. June 12-01 moved a session to today,
        // tapped it ~10 s later onto an empty cache and waited the whole cold read (10.8 s, KPI 5's one open); this fetch lands
        // in that gap and the open's 500 ms poll paints it. Reversing line: delete the warmMoved call.
        if (res && res.ok) warmMoved(sessionId);
        return res; },
            function (e) { delete MOVE_INFLIGHT[key]; throw e; });
    MOVE_INFLIGHT[key] = p;
    return p;
  }
  // DAY-MOVE-WAIT (FIX-LIST 12-10 04:5x line 1; GRADER 12-10 13:36 row 577): THE CALENDAR SHOWS THE DAY MOVED AT THE TAP AND THE SEND GOES
  // BEHIND HER, LIKE A SET. The move panel held "Moving to ..." until the server answered: 12.0 s for Mason (16:02 12-09), 11.2 s for
  // Phil (18:06 12-09). With the switch on: the pick repaints the calendar at once with the workout on its new day (MOVE_PENDING is
  // laid over whatever week the calendar draws, cached or fresh, until the server answers); sendMove goes out behind it, one send per
  // workout at a time (a second pick while the first is in flight shows at once and is sent when the first answers); on the server's
  // yes the cached week takes the date and the calendar re-reads the week (loadHome's own read: the proof); on its no, or no answer,
  // the day goes back where the server has it and a line under the workout says so in plain words until she taps OK (a chip says it
  // too if she has left the calendar). The move's timing row reads bg=moved (BEHIND_CALL), never a tap she waited on.
  // The switch icon is the only way with this on: hold-and-drag is not attached (Phil 12-10 07:58, row 568: "DRAG IS OUT").
  // A kid screen: off every phone until his pass on the 390px shots (C49; qa/for-phil/PHONE-TRACK2.md). Reversing line: false
  var DAY_MOVE_INSTANT = true;
  var MOVE_PENDING = {};   // session id -> { from: the day the server has it on, to: the day she picked, sent: the day in flight, name }
  var MOVE_BACK = {};      // session id -> the line that says a move did not land
  function moveOverlay(sessions) {
    return (sessions || []).map(function (s) {
      var pm = MOVE_PENDING[String(s.session_id)];
      if (!pm || String(s.date) === pm.to) return s;
      return Object.assign({}, s, { date: pm.to }, (s.status === 'missed' && pm.to >= todayISO()) ? { status: 'planned' } : {});
    });
  }
  function moveRepaint() { if (HOME_SCREEN && isCurrent(HOME_SCREEN)) loadHome(); }
  function moveInstant(s, iso) {
    var sid = String(s.session_id), pm = MOVE_PENDING[sid];
    delete MOVE_BACK[sid];
    if (pm) pm.to = String(iso);
    else if (String(iso) !== String(s.date)) MOVE_PENDING[sid] = { from: String(s.date), to: String(iso), sent: '', name: s.name || s.theme || 'workout' };
    moveRepaint();
    movePump(sid);
  }
  function movePump(sid) {
    var pm = MOVE_PENDING[sid];
    if (!pm || pm.sent) return;
    if (pm.to === pm.from) { delete MOVE_PENDING[sid]; return; }   // picked back onto the day the server has: nothing to send
    pm.sent = pm.to; BEHIND_CALL['move|' + sid] = 1;
    sendMove(sid, pm.sent).then(function (res) { return res; }, function () { return { ok: false, error: 'offline' }; }).then(function (res) {
      delete BEHIND_CALL['move|' + sid];
      var sent = pm.sent; pm.sent = '';
      if (res && res.ok) { pm.from = sent; patchWeekCacheDate(sid, sent); }
      if (pm.to !== sent) { movePump(sid); if (MOVE_PENDING[sid]) return; }   // she picked again while this one was in flight: that day goes now
      delete MOVE_PENDING[sid];
      if (!(res && res.ok)) {
        MOVE_BACK[sid] = 'Not moved. \u201c' + pm.name + '\u201d is back on ' + dowLabel(pm.from) + '. ' + moveErrText(res);
        if (!(HOME_SCREEN && isCurrent(HOME_SCREEN))) toast(MOVE_BACK[sid]);
      }
      moveRepaint();
    });
  }
  // The server's copy of a session the move just re-dated, into the cache the open paints from (R1490: never the pre-move copy).
  // A background call (bg=prefetch, 0 tries), the prefetch's own in-flight guard; a tap already opening it keeps its own fetch.
  function warmMoved(sid) {
    try {
      if (PREFETCH_INFLIGHT[sid]) return;
      PREFETCH_INFLIGHT[sid] = 1;
      fetchJson(readUrl() + '?action=session&athlete=' + encodeURIComponent(athlete) + '&session_id=' + encodeURIComponent(sid) + '&token=' + encodeURIComponent(token) + '&bg=prefetch' + regenAskParam(), 0)
        .then(function (data) { delete PREFETCH_INFLIGHT[sid]; if (data && data.ok && data.session && !cachedSession(sid)) cacheSession(sid, data.session); })
        .catch(function () { delete PREFETCH_INFLIGHT[sid]; });
    } catch (eWm) {}
  }
  // Did the write land? The week route is the Plan's own answer. Unreachable or silent on this
  // session -> we still do not know, and 'offline' is the honest word for that.
  function verifyMoved(sessionId, toDate) {
    return fetchJson(readUrl() + '?action=week&athlete=' + encodeURIComponent(athlete) +
      '&token=' + encodeURIComponent(token)).then(function (d) {
        var ss = (d && d.sessions) || [];
        for (var i = 0; i < ss.length; i++) {
          if (String(ss[i].session_id) === String(sessionId)) {
            return String(ss[i].date) === String(toDate)
              ? { ok: true, verified: true }
              : { ok: false, error: 'offline' };
          }
        }
        return { ok: false, error: 'offline' };
      }).catch(function () { return { ok: false, error: 'offline' }; });
  }
  var MOVE_ERR = {
    logged_cannot_move: 'That workout already has logged sets, so it stays put.',
    not_found: 'Could not find that workout to move.',
    forbidden: 'Access denied — check your link.',
    offline: 'No connection — reconnect and try again.',
    bad_args: 'Something was missing. Try again.',
    past_window: 'That day is past this round — pick an earlier one.'
  };
  // R1428 — A REFUSAL THE ATHLETE CAN ACT ON SAYS WHICH DAY IS THE LAST ONE. The server now refuses a
  // move past the round's window end (L359: "a session is never dated past its round's window"), and a
  // refusal rendered as the generic 'Move failed — try again.' would invite exactly the retry loop Phil
  // ran on 2026-10-05: NINE move calls in three minutes from his own iPhone. The server hands back
  // `window_end`, so the message names the last lawful day instead of a dead end.
  function moveErrText(res) {
    var e = res && res.error;
    if (e === 'past_window' && res && res.window_end) {
      return 'That day is past this round — ' + dowLabel(res.window_end) + ' is the last day.';
    }
    return MOVE_ERR[e] || 'Move failed — try again.';
  }
  // JSON fetch with RETRY + an honest failure class. A throttled Apps Script answers with an HTML
  // error page; r.json() threw and every caller's catch said "Offline" — Phil and an athlete force-closed
  // the app for what was a server hiccup (2026-08-05). Retries ride out the hiccup; 'server' vs
  // 'offline' is decided by whether the network answered at all.
  // R1331 step 2 (an athlete 2026-09-28 and 09-30: two 45-second blank screens, both reading `reached: app`
  // with no way to say WHAT the app was waiting on). The boot watchdog in index.html can now describe the
  // caches and the service worker, but not the request in flight — and the request was the one thing left.
  // THIS IS THE APP'S OWN READ PATH, not a wrap of window.fetch: every GET the app makes goes through
  // fetchJson, so counting here costs one increment and cannot change what any other caller does. The
  // shell reads `window.__bpInflight` at the 45 s mark; nothing else reads it, and if app.js never runs it
  // stays undefined, which the shell reports as "unknown" rather than zero (a zero would be a lie about a
  // boot that never got here). Reversing line: this block and the two counter lines below.
  try { window.__bpInflight = { n: 0, last: '', since: 0 }; } catch (eIF) {}
  function _ifMark_(url, delta) {
    try {
      var w = window.__bpInflight; if (!w) return;
      w.n += delta;
      if (delta > 0) { w.last = String(url).replace(/^.*[?&]action=/, '').split('&')[0].slice(0, 40) || 'no-action'; w.since = Date.now(); }
    } catch (eM) {}
  }
  // R1636 (D1 / K4-FELT, 2026-10-17 run 2) — ONE IN-FLIGHT READ PER QUESTION: A SECOND TAP NEVER BUYS
  // A THIRD WAIT.
  //
  // WHAT FORCED IT, ON AN ATHLETE'S OWN CLOCK TONIGHT. At 2026-10-17T22:29:13-19Z his phone sent FIVE
  // `session` reads of the same workout inside six seconds, not one of them a prefetch (no `bg=`), and
  // his own ErrorLog rows price every one: round trips 21.3 · 18.2 · 13.8 · 8.5 · 8.1 s, with the
  // ENGINE's legs for four of them — carried in those same rows' `srvread` ring — at 4.1 · 4.0 · 5.0 ·
  // 4.3 s. THE FIVE SERIALISE AT THE DOOR: one answer cost 4.3 s of engine and 21.3 s of his waiting,
  // because every extra copy of a question queues behind the others. D1's measured law (2026-10-15: the
  // server's share of a kid's wall clock is 1.1-1.5%, ~5-7 s per round trip paid OUTSIDE the engine)
  // says the only cut left on this path is the COUNT — and four of those five trips bought nothing.
  //
  // THE LAW, AND IT IS NOT A CACHE: while a read is IN FLIGHT, an identical read JOINS it instead of
  // opening a second one. Nothing is remembered once it settles — the next read always crosses the
  // network — so no caller is ever handed an answer older than a request that was already out when it
  // asked. `Identical` is the whole tagged URL (athlete, session, date, token, src), so two different
  // questions can never share an answer.
  //
  // AND A WRITE CLOSES EVERY OPEN READ TO JOINERS — the one hazard, named and refused. A read issued
  // AFTER a set is logged must never be handed the answer of one that left BEFORE it. So every write
  // the phone makes bumps `READ_EPOCH` ON BOTH EDGES, its send and its settle (the log POST door, the
  // complete, the move, the queue beacon, and in `fetchJson` every action that is not on the read list
  // below), and a read may be joined only while the epoch it opened in is still current. A write
  // therefore costs at most the trips already in flight and can never cost a stale board.
  //
  // WHAT IS DELIBERATELY NOT ON THE LIST: every write, and the two read-backs. `logack`/`logrefused`
  // are a retry loop over a verdict that CHANGES as the server settles the batch (R1204, up to four
  // tries 2 s apart), so two of them are two questions and joining them would hide the answer the
  // second one exists to find. Only the nine idempotent reads are joinable.
  //
  // Reversing line: the `READ_JOIN_ON` declaration below, flipped false — the entries go on being written
  // and are never read, so ONE line kills the whole law and the rig sees it die. (The literal is not
  // spelled out in this prose on purpose: FLAGLIT-PROSE, 2026-10-16 — the seam that drives a flag matches
  // a DECLARATION by string, and a declaration quoted in a comment is a silent green. Arm 1 refuses it.)
  var READ_JOIN_ON = true;
  var READ_JOINABLE = { session: 1, week: 1, plan: 1, profile: 1, exercises: 1, regen_status: 1, history: 1, summary: 1, exscheme: 1, regen_module: 1 };   // R1707: regen_module is a READ — left off this list `fetchJson` calls `_writeEpochBump_` on it and closes every open read to joiners for a read that writes nothing
  // AND A HUNG READ MAY NEVER WEDGE THE READS AFTER IT (R1077's defect class, the one this law could
  // have re-created wholesale). `fetchJson` without a budget rides a bare `fetch`, which has no timeout
  // of its own — an athlete's 2026-09-15 16:36 fetch never settled and wedged her drain for the rest of the
  // session. An entry is therefore joinable only inside its own first 20 s (the open watchdog's own
  // number, by which a round trip of 5-7 s has either landed or is not going to): past that a caller
  // opens its OWN request, exactly as today. The entry still dies on its settle, whenever that is.
  var READ_JOIN_MAX_MS = 20000;
  var READ_INFLIGHT = {}, READ_EPOCH = 1, READ_JOIN_N = 0;
  // R1637 (D1, 2026-10-17 run 2) — THE `bg=` TAG IS TELEMETRY, NOT THE QUESTION.
  //
  // R1636 left one pair it could not join and said so in its own report: "the PREFETCH AND THE OPEN
  // ARE STILL TWO TRIPS FOR ONE QUESTION". On an athlete's clock at 17:02:41-43Z today that pair was his
  // WORST OPEN OF THE DAY — his tap painted from the prefetched copy after 9.7 s with his own
  // duplicate `session` fetch STILL PENDING, and `session` 10.8 s `bg=prefetch` sits beside it in the
  // same ErrorLog: the same workout, asked twice, the two copies serialising at the same /exec door
  // (which is what R1636 measured a burst of five doing — 4.3 s of engine, 21.3 s of his waiting).
  // Their URLs differed by exactly two things: R1612's `&regen_date=` ride-along, which the prefetch
  // did not ask, and this tag. The prefetch now asks the ride-along question too (`prefetchNext`), so
  // the tag is all that is left — and a tag the phone writes for its OWN bookkeeping is not part of
  // what it is asking the server. It is therefore the ONE param the key ignores; athlete, session,
  // date, token and src are still byte-exact, so two different questions can never share an answer.
  //
  // AND THE KID'S WAIT SURVIVES THE JOIN — the hazard R1636 named and refused to leave for whoever
  // took this next. `bg=` is how K4 tells the waits a kid FELT from the calls the phone made behind
  // his back ("its slowness reports as such, never as a wait", Phil 09-18 item 2). A tap joining a
  // background read would otherwise leave one row saying nobody waited, and his 9.7 s would vanish
  // from the KPI that counts it. So a join by an untagged caller RE-GRADES the trip it joined: the
  // api_slow instrument drops the tag and times the row FROM THE TAP (see `_feltRead_` there).
  // Removing a request must never remove the evidence that a kid waited for it.
  //
  // Reversing line: the `READ_BG_BLIND_ON` declaration below, flipped false — the prefetch goes on
  // asking the ride-along question and simply stops being joinable, which is today's behaviour. (The
  // literal is deliberately not spelled out in this prose: FLAGLIT-PROSE, 2026-10-16. Arm 1 refuses it.)
  var READ_BG_BLIND_ON = true;
  function _bgOf_(url) { var m = String(url).match(/[?&]bg=([^&]*)/); return m ? String(m[1]) : ''; }
  function _qKey_(url) { return READ_BG_BLIND_ON ? String(url).replace(/[?&]bg=[^&]*/g, '') : String(url); }
  // The felt re-grade's one-line memory: the raw URL of a background read a tap has joined, the
  // instant of that tap, and the hidden-time reading at it. Read by the api_slow instrument, dropped
  // when the call it belongs to settles — so it can never grade a later read of the same URL.
  var READ_FELT = {};
  function _feltJoin_(url, t0, h0) { try { if (!READ_FELT[url]) READ_FELT[url] = { t0: t0, h0: h0 }; } catch (eFj) {} }
  function _feltRead_(url) { try { return (READ_FELT && READ_FELT[url]) || null; } catch (eFr) { return null; } }
  function _readAction_(url) { var m = String(url).match(/[?&]action=([a-z_]+)/i); return m ? String(m[1]).toLowerCase() : ''; }
  function _writeEpochBump_(why) { READ_EPOCH += 1; try { window.__bpReadEpoch = { n: READ_EPOCH, why: String(why || ''), at: Date.now() }; } catch (eEp) {} }
  // The seam the rig and j-journeys read: how many trips the law has saved this session, and whether a
  // read is open right now. Nothing in the app reads it (R1331's own rule for `__bpInflight`).
  try { window.BP_readjoin = function () { return { on: !!READ_JOIN_ON, joined: READ_JOIN_N, open: Object.keys(READ_INFLIGHT).length, epoch: READ_EPOCH }; }; } catch (eRJ) {}
  function _writeSettleBump_(p, why) {
    var f = function () { _writeEpochBump_(String(why) + ':settled'); };
    try { if (p && p.then) p.then(f, f); } catch (eWs) {}
    return p;
  }

  // R1551 (ORDER 10-13 headless a1, the client half of item 2c — Phil's 10-12 "Start a new round"
  // press): an OPTIONAL WALL-CLOCK DEADLINE for the whole call, retries included. `fetch` has no
  // timeout of its own, so when the server held the script lock and never answered, the press sat on
  // the socket for as long as the platform cared to hold it (readslow `21:48:33Z pullforward 130.3s`)
  // with nothing on screen and nothing to tap. R1548 answers that press in 8 s server-side; this is
  // the phone's own floor under it, for a server that does not answer at all.
  //   · WITHOUT budgetMs every caller behaves exactly as before — one `fetch`, two retries, the same
  //     two error classes. Nineteen of the twenty call sites pass nothing and are untouched.
  //   · WITH it, each attempt rides `fetchT` (R1077's abort, already here) for whatever is LEFT of the
  //     budget, and a retry is skipped when there is no room for its 1200 ms backoff plus a try — so
  //     the budget is the whole call's ceiling, not a per-attempt one.
  //   · A budget that runs out answers { ok:false, error:'timeout', timeout:true }. Deliberately NOT
  //     'offline' (the network may be perfect) and NOT 'server' (we never heard one), so no existing
  //     `error === 'offline' || error === 'server'` reader can mistake it for either — and only a
  //     caller that asked for a budget can ever see it.
  // Reversing line: the two added parameters, the `endBy` block, the `fetchT` branch, the retry
  // condition's second clause, and the timeout class.
  // K4-BGROT-UNTAGGED's SECOND HALF, AND WITHOUT IT THE FIRST ONE BUYS A KID NOTHING: `fetchJson` retries
  // twice by default, 1200 ms apart, so the read the hide handler just aborted RE-ENTERS ON A PAGE THAT IS
  // ALREADY FREEZING and rots exactly as it did before — which is why the 10-27 ship had to hand the
  // prefetch `0` tries by hand (:5022). That hand-fix cannot be repeated on the open path: `session` and
  // `exercises` are a kid's own reads and their retry is what answers him when the network blips.
  // SO THE BACKOFF ITSELF LEARNS THE PAGE: a retry waits its 1200 ms AND then waits to be LOOKED AT,
  // because nobody is waiting on an answer that lands on a frozen page. A visible page behaves exactly as
  // it did before (the visibility read is false and the promise is already resolved); a hidden one re-takes
  // the read on wake, which is the same answer the aborted call was going to give and is the cache warm the
  // kid's next tap reads. The listener is removed on the first wake, so a long session grows no handlers.
  // IT LIVES HERE, BESIDE THE RETRY IT GOVERNS AND INSIDE `fetchJson`'s OWN SPAN, because the rigs that
  // judge this function lift that span by text (r1636's anchors are `var READ_JOIN_ON` -> `var
  // SERVER_HICCUP`) — declared one slice up, the retry could be lifted without its backoff and the rig
  // threw instead of judging (caught by re-running r1636 before this shipped).
  // Reversing line: use `new Promise(function (res) { setTimeout(res, 1200); })` at the retry below.
  // K4-BGROT-WAKEJOIN (D68, 2026-10-29) — AND THE DEFERRED RETRY IS THE READ THAT IS NOW IN FLIGHT.
  // The 10-28 ship named this trip and did not measure it: the backoff above holds a retry for a page
  // someone is LOOKING AT, so the retry reaches the wire AT THE WAKE — minutes or hours after R1636
  // stamped the `READ_INFLIGHT` entry. R1636's 20 s window is measured from that dead stamp, so the
  // kid's own tap on the wake was told there was nothing in flight to join and opened a SECOND trip for
  // the same question, serialising against the retry at the one /exec door (R1636's own measurement:
  // five reads at that door, 4.3 s of engine, 21.3 s of his waiting). So the entry is RE-STAMPED when
  // the retry it belongs to actually goes on the wire — identity by the chain's own promise, the same
  // test `_fin` makes, so a later read of the same URL that replaced the entry is never touched.
  //
  // THE HUNG-READ GUARD R1636 WROTE THE WINDOW FOR IS UNTOUCHED, and this is why it is safe: a retry
  // happens only after a REJECTION, and a bare `fetch` that hangs never rejects — an athlete's 2026-09-15
  // 16:36 read is never re-stamped and falls out of the window at 20 s exactly as today (J34A's own
  // ARM B, a retry tap 25 s after a hung read, joins nothing and renders). NOTHING IS LAUNDERED (D32):
  // the api_slow instrument sits on `window.fetch`, so the retry's row is timed from the RETRY'S OWN
  // wire start and never from the pre-pocket stamp — a join can make the recorded wall longer than
  // what he felt, never shorter. And `_writeEpochBump_` still closes every entry to joiners on a write.
  // Reversing line: delete the `_rejoinAt_(_joinKey, _p);` call at the retry below (this helper then
  // runs for nobody and arm 14 of the rig reds, which is the rig seeing the law die).
  function _rejoinAt_(key, p) {
    try { var e = key && READ_INFLIGHT[key]; if (e && e.p === p) e.at = Date.now(); } catch (eRj) {}
  }
  function _backoff_(ms) {
    return new Promise(function (res) { setTimeout(res, ms); }).then(function () {
      try { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return null; } catch (eK1) { return null; }
      return new Promise(function (res2) {
        var seen = 0, fn = function () {
          try { if (document.visibilityState === 'hidden') return; } catch (eK2) {}
          if (seen) return; seen = 1;
          try { document.removeEventListener('visibilitychange', fn); } catch (eK3) {}
          res2(null);
        };
        try { document.addEventListener('visibilitychange', fn); } catch (eK4) { res2(null); }
      });
    });
  }
  function fetchJson(url, tries, budgetMs, _endBy, _nojoin) {
    url = bpTagSrc(url);   // R1581: a driven browser says so on every read; a phone sends what it always sent
    url = bpTagDev(url);   // R1650: and an UNDRIVEN one says it is a device, so `phone` on a mark is affirmative
    // R1636: join an identical read already in flight, or close the open reads to joiners if this is a write.
    // `_nojoin` is the retry below re-entering: the registration belongs to the OUTER call, which is the
    // promise a joiner waits on, so a retry must never register (or join) itself.
    var _act = _readAction_(url), _joinKey = '';
    if (!_nojoin && _act) {
      if (!READ_JOINABLE[_act]) _writeEpochBump_(_act);
      else if (READ_JOIN_ON) {
        _joinKey = _qKey_(url);   // R1637: the same question, whatever bookkeeping tag is on it
        var _live = READ_INFLIGHT[_joinKey];
        if (_live && _live.epoch === READ_EPOCH && (Date.now() - _live.at) < READ_JOIN_MAX_MS) {
          READ_JOIN_N += 1;
          // R1637: an untagged caller is a TAP. The trip it just joined is a wait a kid felt, and the
          // instrument must say so — timed from here, which is when he tapped.
          if (_live.bg && !_bgOf_(url)) _feltJoin_(_live.url, Date.now(), _hiddenMs());
          return _live.p;
        }
      }
    }
    tries = (tries == null) ? 2 : tries;
    var endBy = _endBy || (budgetMs > 0 ? Date.now() + budgetMs : 0);
    var spent = function () { return !!endBy && Date.now() >= endBy; };
    if (spent()) return Promise.resolve({ ok: false, error: 'timeout', timeout: true });
    _ifMark_(url, 1);
    var _ifDone = false, _ifEnd = function () { if (!_ifDone) { _ifDone = true; _ifMark_(url, -1); } };
    var go = endBy ? fetchT(url, {}, Math.max(1, endBy - Date.now())) : fetch(url);
    var _p = go.then(function (r) { _ifEnd(); return r; }).then(function (r) {
      return r.text().then(function (txt) {
        try { return JSON.parse(txt); } catch (e) { var er = new Error('server'); er._server = true; throw er; }
      });
    }).catch(function (err) {
      _ifEnd();   // R1331: release whether the fetch rejected or the JSON did — a counter that only counts up is worse than none
      if (tries > 0 && !(endBy && endBy - Date.now() <= 1200)) return _backoff_(1200).then(function () { _rejoinAt_(_joinKey, _p); return fetchJson(url, tries - 1, 0, endBy, 1); });   // K4-BGROT-UNTAGGED: 1200 ms AND a page someone is looking at — a retry onto a frozen page is the rot itself
      if (spent()) return { ok: false, error: 'timeout', timeout: true };
      return { ok: false, error: (err && err._server) ? 'server' : 'offline' };
    });
    // R1636: the entry lives only while the call is in flight — retries included, because `_p` is the whole
    // chain — and dies on its own settle whatever the outcome. A later read of the same URL opens its own.
    if (_joinKey) {
      READ_INFLIGHT[_joinKey] = { p: _p, epoch: READ_EPOCH, at: Date.now(), url: url, bg: _bgOf_(url) };   // R1637: the RAW url, because that is the leg the instrument times
      var _fin = function () { var e9 = READ_INFLIGHT[_joinKey]; if (e9 && e9.p === _p) delete READ_INFLIGHT[_joinKey]; try { delete READ_FELT[url]; } catch (eFd) {} };
      try { _p.then(_fin, _fin); } catch (eFj) {}
    } else if (!_nojoin && _act && !READ_JOINABLE[_act]) {
      _writeSettleBump_(_p, _act);   // the write's OTHER edge: a read opened before this answer landed is not joinable after it
    }
    return _p;
  }
  // j72 seam (the `BP_sendMove`/`BP_handshake` precedent, R1331's own rule: nothing in the app reads it).
  // The pocket -> wake -> tap chain is the one part of this law whose mechanism is the BROWSER's — a real
  // `visibilitychange`, a real timer surviving it, and a real retry reaching the wire at the wake — and
  // D68 has twice been bitten by a proof that was a proxy, so it is driven on WebKit and not only over
  // lifted source. Inert: no pixel, no request, no render.
  try { window.BP_fetchJson = function (u, t) { return fetchJson(u, t); }; } catch (eFJ) {}
  var SERVER_HICCUP = 'The server hiccuped — it usually clears in a moment. Tap again.';
  // ---- S18 NERVES: the device reports its own failures ----
  // Phil: "Phil should never be the sensor for something a tool could sense." Three cycles were spent
  // on "Back squat still crashed" that I could not reproduce on any engine — because the only
  // instrument was him describing it. window.onerror, unhandled rejections and failed syncs now post
  // themselves to an ErrorLog tab with enough context to place the fault: which build, which device,
  // which screen. Best-effort and silent — a reporter that can break the app is worse than no
  // reporter, so every path is wrapped and failures are swallowed.
  // Every real crash report so far arrived as build "sw-unknown", because the version was fetched
  // asynchronously and the app died before it resolved — so I could not tell WHICH BUILD crashed,
  // which is the first thing you need after an upload. Cache it on disk: the value is read
  // synchronously on the next launch, and refreshed in the background for the launch after that.
  var APP_VERSION = 'sw-unknown';
  try { APP_VERSION = localStorage.getItem('bp_ver') || 'sw-unknown'; } catch (e) {}
  try { fetch('./sw.js', { cache: 'no-store' }).then(function (r) { return r.text(); })
    .then(function (t) {
      var m = t.match(/bp-shell-v\d+/);
      if (m) { APP_VERSION = m[0]; try { localStorage.setItem('bp_ver', m[0]); } catch (e) {} }
    }).catch(function () {}); } catch (e) {}
  var _errSent = {};
  function reportError(kind, message, source, extra, keepalive) {
    try {
      var key = kind + '|' + String(message).slice(0, 120);
      if (_errSent[key]) return; _errSent[key] = 1;       // one report per distinct fault per session
      // R631 test seam: the localhost guard below rightly keeps harness noise out of ErrorLog, but
      // j34 must still SEE that a failure reported itself — record the attempt where a journey can read it.
      try { (window.__bpErrLog = window.__bpErrLog || []).push(kind); } catch (eSeam) {}
      try { (window.__bpErrRows = window.__bpErrRows || []).push({ kind: kind, message: String(message || ''), extra: String(extra || '') }); } catch (eSeam2) {}   // D435: j38 reads the clock a row carries
      if (!cfg.WEBAPP_URL || cfg.WEBAPP_URL.indexOf('REPLACE_') === 0) return;
      // A localhost app is NEVER a kid's phone (errorhygiene, 2026-08-18): the QA harness renders
      // real athletes' boards at 127.0.0.1 for screenshots, and every harness reload was landing in
      // ErrorLog under the real athlete's name — 15 rows polluting an athlete's and an athlete's error history
      // in one day. The harness sees its own errors in its own console; the ErrorLog is for devices.
      if (/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname)) return;
      var body = {
        action: 'clienterror', athlete: athlete || '(none)', kind: kind,
        message: String(message || '').slice(0, 900), source: String(source || '').slice(0, 300),
        device: navigator.userAgent, app_version: APP_VERSION,
        screen: (window.innerWidth + 'x' + window.innerHeight +
                 (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches ? ' standalone' : ' browser')),
        url: location.href.replace(/token=[^&]*/, 'token=***'),   // never log a token
        // ALWAYS attach what was on screen. Phil's real crash reported `"Script error."` with no
        // message, no file and no line — the browser withholds detail for cross-origin scripts. That
        // is useless on its own, but "Script error. WHILE: opening a video, host=player.vimeo.com" is
        // actionable. The breadcrumb we already keep for crash detection is exactly that context.
        extra: (function () {
          var ctx = '';
          try {
            var c = localStorage.getItem('bp_crumb');
            if (c) { var o = JSON.parse(c); ctx = ' WHILE: ' + (o.state || '') + ' ' + (o.extra || ''); }
          } catch (e) {}
          var tag = '';
          try { if (localStorage.getItem('bp_journey') === '1') tag = '[source=journey] '; } catch (eJ) {}   // R875: a journey's row is never a kid's
          // R1136 (Phil 2026-09-18 13:1x): a report sent from a browser driven by Playwright / WebDriver (the journeys, the UI harness,
          // the slow suite) is tagged even when the journey never set bp_journey — the server files every tagged row under QA_Harness,
          // never under the real athlete's name, so the rule-25 sensor (the KIDS line) reads phones only.
          try { if (typeof navigator !== 'undefined' && navigator.webdriver) tag = '[source=webdriver] ' + tag; } catch (eW) {}
          return (tag + String(extra || '') + ctx).slice(0, 900);
        })()
      };
      // keepalive (R1003's queue beacon): a report sent as the page goes away rides sendBeacon, else fetch keepalive — a plain
      // fetch is cancelled with the page and the one report that matters most (sets still queued at unload) never lands
      var payload = JSON.stringify(body);
      if (keepalive) {
        try { if (navigator.sendBeacon && navigator.sendBeacon(cfg.WEBAPP_URL, new Blob([payload], { type: 'text/plain;charset=utf-8' }))) return; } catch (eBk) {}
      }
      fetch(cfg.WEBAPP_URL, { method: 'POST', mode: 'no-cors', keepalive: !!keepalive,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: payload }).catch(function () {});
    } catch (e) {}
  }
  window.addEventListener('error', function (e) {
    reportError('onerror', e && e.message, (e && e.filename ? e.filename + ':' + e.lineno + ':' + e.colno : ''),
      e && e.error && e.error.stack);
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    reportError('unhandledrejection', (r && (r.message || r)) || 'unknown', '', r && r.stack);
  });
  // ---- CRASH BREADCRUMB ----
  // An iOS memory kill takes the tab INSTANTLY: no error fires, no report can be sent, and the
  // reload-detector only helps if Safari auto-reloads rather than Phil reopening by hand. So the app
  // leaves a note on disk BEFORE doing anything risky and clears it on a clean exit. A note still
  // there at next launch means the previous run died — and it names what was on screen when it did.
  // Phil: videos "work 90% of the time... Figure out why some work and some don't." This is how we
  // learn WHICH clip was open at the moment it died, which no test on this Mac can tell us.
  var CRUMB = 'bp_crumb';
  function crumb(state, extra) {
    try { localStorage.setItem(CRUMB, JSON.stringify({ t: Date.now(), state: state, extra: extra || '' })); } catch (e) {}
  }
  function crumbClear() { try { localStorage.removeItem(CRUMB); } catch (e) {} }
  // A crumb is only evidence of a CRASH if the athlete came back to a dead tab quickly. iOS reclaims a
  // backgrounded tab hours later without firing pagehide, which leaves exactly the same crumb — and the
  // morning report then announced "previous run ended without a clean exit while: opening a video,
  // secondsAgo=7906". That is a phone doing normal phone things, reported as a crash two hours after a
  // video that played fine. Rule 14: Phil should never be the sensor, but a sensor that cries wolf is
  // worse than none, because the one real crash arrives in a column he has learned to skip.
  var CRUMB_FRESH_S = 180;
  function crumbActionable(agoS) { return agoS != null && agoS >= 0 && agoS <= CRUMB_FRESH_S; }
  var lastCrumb = null;   // what the app was doing before this load — the reload report needs it too
  try {
    var prev = localStorage.getItem(CRUMB);
    if (prev) {
      var p0 = {}; try { p0 = JSON.parse(prev); } catch (e) {}
      lastCrumb = p0;
      var agoS = p0.t ? Math.round((Date.now() - p0.t) / 1000) : null;
      if (crumbActionable(agoS)) {
        reportError('unclean_exit', 'previous run ended without a clean exit while: ' + (p0.state || 'unknown'),
          '', 'context=' + (p0.extra || '') + ' secondsAgo=' + agoS);
      }
      crumbClear();
    }
  } catch (e) {}
  try { window.BP_crumbActionable = crumbActionable; } catch (e) {}   // j5 asserts the age rule directly
  // A clean close, a backgrounded tab, or a normal navigation are all fine — clear the note.
  window.addEventListener('pagehide', crumbClear);
  window.addEventListener('beforeunload', crumbClear);
  var nav0 = null;
  try {
    nav0 = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    // Include WHAT THE APP WAS DOING (the crash breadcrumb) — Phil's 07-29 pair of reloads arrived
    // with no context ('type=reload' and nothing else), so a memory kill was a shrug instead of a
    // diagnosis. With the crumb, the report reads 'while: opening a video', which is a lead.
    if (nav0 && nav0.type === 'reload') {
      var rCtx = lastCrumb ? (' while=' + (lastCrumb.state || 'unknown') + (lastCrumb.extra ? ' ' + lastCrumb.extra : '')) : '';
      reportError('reload', 'app reloaded (possible iOS memory kill)', '', 'type=' + nav0.type + rCtx);
    }
  } catch (e) {}

  // iOS evicts IndexedDB for sites it considers idle (roughly 7 days without a visit), and this
  // database holds SETS THE ATHLETE HAS LOGGED BUT NOT YET SYNCED. A kid who trains Friday with no
  // signal and reopens the app the following week could lose that session. Asking for persistent
  // storage is the documented mitigation; iOS grants it for home-screen installs. Best-effort — if
  // it is refused we are no worse off, and the queue still drains on every launch.
  try {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persisted().then(function (already) {
        if (!already) return navigator.storage.persist();
      }).catch(function () {});
    }
  } catch (e) {}
  var DB;
  function idb() {
    if (DB) return Promise.resolve(DB);
    return new Promise(function (res, rej) {
      var r = indexedDB.open('bp-logger', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('queue', { keyPath: 'log_id' }); };
      r.onsuccess = function () { DB = r.result; res(DB); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function qStore(mode) { return idb().then(function (db) { return db.transaction('queue', mode).objectStore('queue'); }); }
  // ══ R1000 — REGEN v1 (Phil's BUILD ORDER 2026-09-12 06:45, ITEM 2 — RECORD-AND-SHOW ONLY; the copy below is his §2 verbatim). ══
  // The card appears once per athlete per date at workout open, before the first set is tapped; the workout renders behind it;
  // Skip is one tap, always visible; a reopen of the same date shows the strip, never the card. Start-with-taps or Skip queues
  // ONE row through the existing session-save path (qAdd → drain → the log POST; flag 'regen'); the server scores it from the
  // Thresholds REGEN_ cells and writes the Regen Log. Nothing here touches the served workout. Behind REGEN_ON until his day.
  // OFF by default until the day he names; a journey (and a coach on Coach Test) can arm it with `&regen=1` on the link, or
  // localStorage bp_regen_on = '1' — the served workout is untouched either way (acceptance (a))
  // ON for every athlete since Phil's 09:47 acceptance ("Card: accepted WITH these changes, then re-shoot once and ship"); `&regen=0` on a
  // link or localStorage bp_regen_on = '0' turns it off for one phone (a journey, a coach check). The served workout is untouched either way.
  var REGEN_ON = (function () { try { if (/[?&]regen=0(&|$)/.test(location.search) || localStorage.getItem('bp_regen_on') === '0') return false; return true; } catch (e) { return true; } })();
  var REGEN_TODAY = {};   // date → {logged, skipped, score} known to this phone (localStorage-backed: 'bp_regen_<athlete>_<date>')
  function regenKey(d) { return 'bp_regen_' + athlete + '_' + d; }
  function regenRemember(d, st) { REGEN_TODAY[d] = st; try { localStorage.setItem(regenKey(d), JSON.stringify(st)); } catch (e) {} }
  function regenKnown(d) { if (REGEN_TODAY[d]) return REGEN_TODAY[d]; try { var v = localStorage.getItem(regenKey(d)); if (v) return (REGEN_TODAY[d] = JSON.parse(v)); } catch (e) {} return null; }
  // Phil 2026-09-16 item 16: "A log row is dated the day it was logged, my clock." The regen date is the phone's own calendar date at
  // the tap — never the session's date (a Thursday board opened on Tuesday logged a Thursday row). The server accepts a date within a
  // day of its own today and otherwise stamps today; the card/strip/pair line all key on this date. j42 arm L1.
  function regenToday() { var t = new Date(); return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); }
  // R1612 (K5, 2026-10-15) — THE CARD'S ROUND TRIP RIDES THE OPEN'S OWN REQUEST. an athlete's phone timed her
  // REGEN card at 17.6 s today (`card_ms=17585`) against a board that painted at 8.6 s (`open_ms=8604`):
  // `regenCardMaybe` is called FROM the paint, so its `action=regen_status` is a SECOND cold platform hop,
  // serial behind the first. Measured live on the deployed build (`scripts/req-timing.sh an athlete`): that hop
  // is 5347-6850 ms of platform to do 605-625 ms of work, while the session request beside it pays
  // 8400/4310 ms of platform for 89/74 ms. So the status is asked for ON the open (`&regen_date=`) and the
  // card paints off the answer already in hand — the request is REMOVED, not warmed, which R1361 proved is
  // the only thing that helps on this path.
  // ASKED ONLY WHEN THE CARD COULD COME OF IT, so the engine reads the Regen Log for nobody else: the flag
  // on, REGEN on, and no remembered logged row for today (that case paints the strip and never the card,
  // the `known && known.logged` line below). THE DATE IS THIS PHONE'S OWN LOCAL DAY — the Regen row is
  // dated the day it is logged (Phil 2026-09-16 item 16) and a server-side guess would hand a kid training
  // at 23:4x the wrong day's card.
  // GUARD: REGEN_IN_SESSION_ON — held off every phone until Phil answered; A35 reads `pass`
  // (qa/APPROVALS.tsv, answered 2026-10-16), so it is ON from the 2026-10-16 build. The engine half
  // (`_regenRideAlong_`) has been live since @1151 on 10-15 and is inert until this param goes up, so the
  // flip is the whole ship. Reversing line: REGEN_IN_SESSION_ON = false (and arm 1 of
  // qa/harness/r1612-card-rides-the-open.mjs, which reds the moment the line and A35's answer disagree).
  var REGEN_IN_SESSION_ON = true;
  function regenAskParam() {
    if (!REGEN_IN_SESSION_ON || !REGEN_ON) return '';
    try { var d = regenToday(), k = regenKnown(d); if (k && k.logged) return ''; return '&regen_date=' + encodeURIComponent(d); } catch (e) { return ''; }
  }
  // R1637: THE CARD BUYS NO TRIP FOR A FACT ALREADY ON THE WIRE. R1612 put the card's status on the
  // open's own request and the census has read `regen_status` as GONE since the 10-16 build — but it is
  // gone on only ONE of the card's three ways in. `regenCardMaybe` is called from the network answer
  // WITH that status (`data.regen`), and from the cached paint and the late-prefetch poll with NOTHING,
  // and those two open their own `action=regen_status`: 5.3-6.9 s of platform for 0.6 s of work, for a
  // fact that is already on the wire and seconds away. So while the open's own read is in flight AND
  // really asked the ride-along question, the fallback read is not opened — the answer's own call to
  // `regenCardMaybe` paints the card. It stays PROGRESSIVE: an answer that comes back without the
  // status (an older engine, the flag off, an error) falls straight through to that fetch, because this
  // is released at the HEAD of the answer, before the card is asked for. Reversing line: this variable
  // and the one `if` in `regenCardMaybe`.
  var REGEN_RIDE_PENDING = 0;
  // ══ REGEN v1.1 (Phil's BUILD ORDER 2026-09-13, amended 2026-09-15 04:5x — R1071; the copy below is his, verbatim). ══
  // RECORD-AND-SHOW ONLY: nothing here touches the served workout. CHANGED 09-15 (amends R1000): Skip is REMOVED — the card is
  // answered before Start; Start enables only when every question present has a tap; Tell Coach stays reachable (the nav sits
  // above the overlay, z-index 40 over 30); the card is inside the workout-open number (R996: a card that pushes an open past
  // 8 s reports itself on the slow-open line). §1 STAGES come from the server (regen_status.stage/questions/unlock): stage 1 =
  // sleep + fuel + tissue (max 8); stage 2 adds the consistency toggle (9); stage 3 adds reset (10). The unlock line prints once,
  // at the first card of a new stage. §5 THE STRIP: three text lines above the workout — "REGEN total/max trend", the pairing
  // line, the Coach note (dismissible; back next session if still non-blank) — tap → profile history.
  var REGEN_MAX_DEFAULT = { 1: 8, 2: 9, 3: 10 };
  function regenStripLine1(st) {
    if (!st || !st.logged) return '';
    if (st.skipped) return 'REGEN —';
    var s = st.score || {}, mx = st.max || (s.max) || REGEN_MAX_DEFAULT[st.stage || 3] || 10;
    return 'REGEN ' + s.total + '/' + mx + (st.trend ? ' ' + st.trend : '');
  }
  // Phil 06:0x change 2: the pre-workout strip is ONE line — "REGEN {total}/{max} {trend}", nothing else above the workout; the
  // pairing line waits for the completion screen (change 3); the Coach note is gone (change 4: nothing AI-written reaches a kid).
  function regenStrip(d) {
    if (REGEN_ONETAP_ON) return;   // F20: the strip reads a score the one tap no longer asks for
    var st = regenKnown(d); if (!st || !st.logged) return;
    var old = app.querySelector('.regen-strip'); if (old) old.remove();
    var strip = el('div', 'regen-strip');
    var l1 = el('button', 'regen-l1', regenStripLine1(st)); l1.type = 'button';
    l1.addEventListener('click', function () { loadProfile(); });   // tap → profile history
    strip.appendChild(l1);
    var hdr = app.querySelector('.wo-head, .head, h2'); if (hdr && hdr.parentNode === app) app.insertBefore(strip, hdr.nextSibling); else app.insertBefore(strip, app.firstChild);
  }
  // after Start: the server scores the row and computes trend + pairing on the second pass — read them back into the strip
  function regenRefresh(d, tries) {
    fetchJson(readUrl() + '?action=regen_status&athlete=' + encodeURIComponent(athlete) + '&date=' + encodeURIComponent(d) + '&token=' + encodeURIComponent(token))
      .then(function (st) {
        if (!(st && st.ok && st.logged)) { if (tries > 0) setTimeout(function () { regenRefresh(d, tries - 1); }, 3500); return; }
        var sc = st.score || {};
        regenRemember(d, { logged: true, skipped: !!st.skipped, score: sc, stage: sc.stage || st.stage, max: sc.max || st.max, trend: sc.trend || '',
                           server: true,   // R1361: THE WRITER SAYS SO — this row came back from the server, so the next open has nothing to read back
                           pair: sc.pair_text ? { area: sc.pair_area, item: sc.pair_item, mode: sc.pair_mode, text: sc.pair_text } : null });
        if (SESSION && regenToday() === d) regenStrip(d);   // item 16: the strip is today's row, whatever board is open
        if (!sc.pair_text && tries > 0) setTimeout(function () { regenRefresh(d, tries - 1); }, 3500);   // the second pass may land a beat later
      }).catch(function () { if (tries > 0) setTimeout(function () { regenRefresh(d, tries - 1); }, 3500); });
  }
  function regenQueue(d, taps, skipped) {
    var sid = SESSION && SESSION.session_id;
    var row = { log_id: uuid(), session_id: sid || '', complex_name: '', exercise: '', set_no: '', side: '', target_load: '', target_reps: '',
                actual_load: '', actual_reps: '', flag: 'regen', regen_date: d, regen: JSON.stringify(skipped ? { skipped: true } : taps), app_ver: APP_VERSION };
    qAdd(row).then(function () { drain(); }).catch(function () {});
  }
  // ══ F20 (Phil 2026-11-04, verbatim: "the regen card shrinks to one tap in the intro, since nobody logs it; the pain ask
  // (F3) lives on it.") + his A61 A: PAIN is the whole card. 0 asks nothing more and the workout opens on that tap; 1 or
  // higher opens Where (SESSION.pain_areas, his own vocabulary, the same one the skip's pain row reads) and the area tap
  // opens it. Skip stays (R1304, his own line) and logs a skip. THE ROW IS A SKIP THAT CARRIES A NUMBER: sleep, fuel,
  // tissue and reset were not asked, so they are blank and never zeros, and an engine that cannot read `pain` still
  // writes a lawful skip. His 09-08 hurt rule stands: the number tells him and moves no level.
  // GUARD: held off every phone until his A-id answers (REFUSALS row 27). BP_FLAGS=REGEN_ONETAP_ON=true arms it for
  // qa/journeys/f20-onetap-shot.mjs. Reversing line: REGEN_ONETAP_ON = false (the full card and the strip return).
  var REGEN_ONETAP_ON = true;   // A65 pass (Phil, Decisions tab 2026-11-05 14:06Z); reversing line: false
  // F20 — the one-tap card has no TISSUE question, so 'It counts on tomorrow's REGEN card' would promise a credit nothing shows.
  // GUARD: held off every phone until his A-id answers (REFUSALS row 27). BP_FLAGS=REGEN_ONETAP_ON=true,REGEN_DONE_PLAIN_ON=true arms it
  // for qa/journeys/f20-moduledone-shot.mjs. Reversing line: REGEN_DONE_PLAIN_ON = false (the old sentence returns).
  var REGEN_DONE_PLAIN_ON = true;   // A68 pass (Phil, Decisions tab 2026-11-06 14:24Z); reversing line: false
  // PAIN-WORDS (GRADER 12-08 16:59 row 513 item 2, Phase 3 #8): a kid's "left thigh" maps to nothing. Both pain asks become
  // tiles of his Regions key words (pain_words) then Left · Right · Both: the PAIN card before a workout (its Where tap no
  // longer sends; the side tap does) and Tell coach's 'New pain or injury' (no free line while a word list is known). Both
  // send the word the way the skip's note already writes it, "Knee L"; the doors are unchanged. The list is kept on the
  // phone from the last session read, so Tell coach has it before a workout opens; no list known = today's free line.
  // A144 pass with two changes (Phil 12-09 05:42): 'Middle' is 'Both' (sends "Knee both"), every word asks its side, Neck too; and a
  // tile only for a Regions word his Library's T1 tags carry on at least one lift (C12: the word names lifts), the serve's
  // pain_words, so Shin and Thoracic leave until he tags a lift. A serve without pain_words = no tiles known = today's free line.
  // KID SCREEN (C49): false until the Phase 3 ship. Reversing line: false.
  var PAIN_TILES_LR = false;
  function painAreas() {
    var a = (SESSION && SESSION.pain_words && SESSION.pain_words.length) ? SESSION.pain_words : null;
    if (a) { try { localStorage.setItem('bp_pain_words', JSON.stringify(a)); } catch (e) {} return a; }
    try { a = JSON.parse(localStorage.getItem('bp_pain_words') || 'null'); } catch (e) { a = null; }
    return (a && a.length) ? a : [];
  }
  // Where, then which side: one tile row each; a side tap answers. cls is the chip class of the card it sits on.
  function painSideTiles(box, cls, area, pick) {
    var old = box.querySelector('.pain-side-q'); if (old) old.remove();
    var q = el('div', 'pain-side-q'), r = el('div', 'regen-row pain-sides');
    q.appendChild(el('div', 'regen-qt', area + ': which side?'));
    [['Left', ' L'], ['Right', ' R'], ['Both', ' both']].forEach(function (sd) {
      var c = el('button', cls, sd[0]); c.type = 'button';
      c.addEventListener('click', function () { [].slice.call(r.children).forEach(function (x) { x.classList.toggle('on', x === c); }); pick(area + sd[1]); });
      r.appendChild(c);
    });
    q.appendChild(r); box.appendChild(q);
  }
  function regenDoneLine(min) {
    return 'Done \u2713 — ' + min + ' min.' + (REGEN_ONETAP_ON && REGEN_DONE_PLAIN_ON ? '' : ' It counts on tomorrow\u2019s REGEN card.');
  }
  // ══ F22 (Phil 2026-11-07, his F1 of ORDER 11-07): "Nutrition replaces the Regen opener card. No skip." The daily log at
  // workout open, about yesterday: Water (bottles), Protein (fists), Fruit & veg (fists). "Steppers start blank; Next locked
  // until all three are tapped." No defaults: a blank stepper is no answer, and its first tap (− or +) is the answer 0 or 1.
  // Next hands the three numbers to his F20 pain tap (A65 pass), now with no Skip, and the row is the one-tap row carrying
  // `water` `protein` `plants` beside `pain` `where` - still a skip to the old scorer, so no REGEN score is invented from it.
  // GUARD: held off every phone until his A-id answers (REFUSALS row 27). BP_FLAGS=NUTRITION_CARD_ON=true arms it for
  // qa/journeys/f22-nutrition-shot.mjs. Reversing line: NUTRITION_CARD_ON = false (the F20 one-tap card returns, Skip and all).
  // A71 no (Phil, Decisions tab 2026-11-08 13:53, verbatim): "milkshake and steppers are new. Keep the old card's nutrition
  // icon and layout; content only: 3 blank counts, no Skip." So this is the old full card's shape - title, one bordered
  // question with his FUEL icon, the sticky foot with its one button - and its only content is three rows of count chips,
  // none lit. Six chips is what one row holds at 390 above the 44 px floor, so the last one is 5+ (his sleep row's 9½h+ is
  // the precedent) and it logs 5.
  var NUTRITION_CARD_ON = true;   // A110 pass (Phil, Decisions tab 2026-11-19 13:20); engine half on the kid door @1747. Reversing line: false
  var NUTRI_COUNTS = [['0', 0], ['1', 1], ['2', 2], ['3', 3], ['4', 4], ['5+', 5]];
  // A106 no (Phil, Decisions tab 2026-11-18 13:31, verbatim): "I said once a week, not once a day. Fruit and veg still lack
  // "1 fist = 1 serving". Take the ambulance off." ONCE A WEEK: the card leads the pain tap on the first open with no Regen row
  // today whose phone holds no nutrition answer from the last 7 days ('bp_nutri_<athlete>' = the date of the last answer, written
  // when Next hands the three numbers on). Every other day the pain tap he passed opens alone, exactly as shipped, Skip and all.
  // A phone that never answered (or was wiped) asks once. Reversing line: nutriDue returns true.
  var NUTRI_EVERY_DAYS = 7;
  function nutriKey() { return 'bp_nutri_' + athlete; }
  function nutriDue(d) {
    var last = null; try { last = localStorage.getItem(nutriKey()); } catch (e) {}
    if (!last || !/^\d{4}-\d{2}-\d{2}$/.test(last)) return true;
    return (Date.parse(d + 'T00:00:00Z') - Date.parse(last + 'T00:00:00Z')) / 86400000 >= NUTRI_EVERY_DAYS;
  }
  // "Take the ambulance off": the pain tap's head is the word PAIN alone. GUARD: held off every phone until his A-id answers
  // (REFUSALS row 27). BP_FLAGS=PAIN_NO_ICON_ON=true arms it for qa/journeys/f22-nutrition-shot.mjs. Reversing line: false.
  var PAIN_NO_ICON_ON = true;   // A110 pass (2026-11-19 13:20). Reversing line: false
  // D388 (Phil 2026-11-17, verbatim): "A103 counts carry no units. Bottle = 24 or 32 oz, 1 fist protein = 25 g, 1 fist fruit or
  // veg = 1 serving." D424 (2026-11-19, verbatim): "A110 add "1 fist = 25 g" on protein, and the bottle's size in small text. Use
  // 32 oz unless I say otherwise." So Water and Protein carry the same grey line Fruit & veg already does. 25 is the engine's
  // REGEN_PROT_G_PER_FIST; the bottle is his cell Thresholds REGEN_BOTTLE_OZ, served as targets.bottle (B18, 11-24); no cell, no line. GUARD: held off every phone until his A-id answers
  // (REFUSALS row 27). BP_FLAGS=NUTRI_UNITS_ON=true arms it for qa/journeys/f22-nutrition-shot.mjs. Reversing line: false.
  var NUTRI_UNITS_ON = true;   // A112 pass (2026-11-20 14:24). Reversing line: false
  // D425 (Phil 2026-11-19, verbatim): "A110 show each goal as the athlete's own number: protein g (1 g per lb), 8 servings, water
  // oz (half BW)." The engine already serves them off her live BW cell and his Thresholds cells (_regenTargets_: g = BW x
  // REGEN_PROT_G_PER_LB, oz = BW x REGEN_HYD_OZ_PER_LB, plants = REGEN_PLANT_SERVINGS) as st.targets, so the grey line leads with
  // "Goal 130 g" etc. No BW cell, no goal printed for water or protein (never an invented number). GUARD: held off every phone
  // until his A-id answers (REFUSALS row 27). BP_FLAGS=NUTRI_GOALS_ON=true arms it for qa/journeys/f22-nutrition-shot.mjs.
  // Reversing line: false.
  var NUTRI_GOALS_ON = true;   // A113 pass (2026-11-20 14:24). Reversing line: false
  function nutriGoal(t, k) {
    var v = t && t[k] != null && t[k] !== '' && isFinite(Number(t[k])) && Number(t[k]) > 0 ? Number(t[k]) : null;
    if (!NUTRI_GOALS_ON || v == null) return '';
    return 'Goal ' + v + (k === 'oz' ? ' oz' : k === 'g' ? ' g' : ' servings');
  }
  function nutriLine(goal, unit) { return [goal, unit].filter(Boolean).join(' · '); }
  function nutritionCard(d, st) {
    var tg = st && st.targets;
    var wrap = el('div', 'regen-wrap nutri'), card = el('div', 'regen-card');
    card.appendChild(el('div', 'regen-title', 'YESTERDAY'));
    card.appendChild(el('div', 'regen-sub', 'Coach sees this.'));
    var s = el('div', 'regen-q'), h = el('div', 'regen-qh');
    h.appendChild(el('span', 'regen-qi', '🥗')); h.appendChild(el('span', 'regen-qh-t', 'FUEL')); s.appendChild(h);
    var items = [['water', 'Water (bottles)', nutriLine(nutriGoal(tg, 'oz'), NUTRI_UNITS_ON && tg && Number(tg.bottle) > 0 ? '1 bottle = ' + Number(tg.bottle) + ' oz' : '')], ['protein', 'Protein (fists)', nutriLine(nutriGoal(tg, 'g'), NUTRI_UNITS_ON ? '1 fist = 25 g' : '')], ['plants', 'Fruit & veg (fists)', nutriLine(nutriGoal(tg, 'plants'), '1 fist = 1 serving')]], vals = {};
    var next = el('button', 'regen-start nutri-next', 'Next'); next.type = 'button'; next.disabled = true;
    function sync() { var all = items.every(function (it) { return vals[it[0]] != null; }); next.disabled = !all; next.classList.toggle('ready', all); }
    items.forEach(function (it) {
      var r = el('div', 'regen-row nutri-row'), chips = [];
      s.appendChild(el('div', 'regen-qt nutri-name', it[1]));
      if (it[2]) s.appendChild(el('div', 'nutri-unit', it[2]));   // A106 no: "Fruit and veg still lack "1 fist = 1 serving""
      NUTRI_COUNTS.forEach(function (o) {
        var b = el('button', 'regen-chip one', o[0]); b.type = 'button';
        b.addEventListener('click', function () { chips.forEach(function (x) { x.classList.toggle('on', x === b); }); vals[it[0]] = o[1]; sync(); });
        chips.push(b); r.appendChild(b);
      });
      s.appendChild(r);
    });
    card.appendChild(s);
    next.addEventListener('click', function () {
      if (next.disabled) return;
      try { localStorage.setItem(nutriKey(), d); } catch (e) {}   // A106 no: the week runs from this answer
      var pain =regenOneTapCard(d, st, { water: vals.water, protein: vals.protein, plants: vals.plants });
      wrap.parentNode && wrap.parentNode.replaceChild(pain, wrap);
    });
    var foot = el('div', 'regen-foot'), btns = el('div', 'regen-btns');
    btns.appendChild(next); foot.appendChild(btns); card.appendChild(foot); wrap.appendChild(card);
    return wrap;
  }
  function regenOneTapCard(d, st, nutri) {
    var stage = (st && st.stage) || 1;
    var wrap = el('div', 'regen-wrap onetap'), card = el('div', 'regen-card');
    var row = el('div', 'regen-row'), s = el('div', 'regen-q'), h = el('div', 'regen-qh');
    if (!PAIN_NO_ICON_ON) h.appendChild(el('span', 'regen-qi', '🚑'));
    h.appendChild(el('span', 'regen-qh-t', 'PAIN')); s.appendChild(h);
    s.appendChild(el('div', 'regen-qt', 'Anything hurt right now? 0 = nothing. Coach sees this.'));
    function done(pain, where) {
      if (pain == null) regenQueue(d, null, true);
      else { var t = { skipped: true, pain: pain, where: where || '' }; if (nutri) { t.water = nutri.water; t.protein = nutri.protein; t.plants = nutri.plants; } regenQueue(d, t, false); }
      regenRemember(d, { logged: true, skipped: true, score: {}, stage: stage, max: (st && st.max) || REGEN_MAX_DEFAULT[stage] || 10, trend: '', pair: null });
      wrap.remove();
    }
    var whereBox = null, areas = PAIN_TILES_LR ? painAreas() : (SESSION && SESSION.pain_areas && SESSION.pain_areas.length) ? SESSION.pain_areas : [];
    for (var n = 0; n <= 10; n++) (function (v) {
      var b = el('button', 'regen-chip one', String(v)); b.type = 'button';
      b.addEventListener('click', function () {
        if (v === 0 || !areas.length) { done(v, ''); return; }
        [].slice.call(row.children).forEach(function (x) { x.classList.toggle('on', x === b); });
        if (whereBox) whereBox.remove();
        whereBox = el('div', 'regen-where');
        whereBox.appendChild(el('div', 'regen-qt', 'Where?'));
        var w = el('div', 'regen-row');
        areas.forEach(function (nm) { var c = el('button', 'regen-chip one', nm); c.type = 'button'; c.addEventListener('click', function () {
          if (!PAIN_TILES_LR) { done(v, nm); return; }
          [].slice.call(w.children).forEach(function (x) { x.classList.toggle('on', x === c); });
          painSideTiles(whereBox, 'regen-chip one', nm, function (word) { done(v, word); });
        }); w.appendChild(c); });
        whereBox.appendChild(w); s.appendChild(whereBox);
      });
      row.appendChild(b);
    })(n);
    s.appendChild(row); card.appendChild(s);
    if (!nutri) {   // F22: "No skip." The nutrition step that leads here has none, so neither does its pain tap
      var skip = el('button', 'regen-skip', 'Skip'); skip.type = 'button';
      skip.addEventListener('click', function () { done(null); });
      h.appendChild(skip);   // R1304: on the glass at 390x664 whatever Where adds below, so it rides the card's own head and never its foot
    }
    wrap.appendChild(card);
    return wrap;
  }
  // the card — his copy verbatim for the questions present; per-athlete numbers from the server's targets (the BW cell, live)
  function regenCard(d, st) {
    if (NUTRITION_CARD_ON && nutriDue(d)) return nutritionCard(d, st);
    if (REGEN_ONETAP_ON) return regenOneTapCard(d, st);
    var targets = st && st.targets, q9 = (st && st.questions) || { sleep: true, fuel: true, tissue: true, same: true, reset: true }, stage = (st && st.stage) || 1;
    var wrap = el('div', 'regen-wrap');
    var card = el('div', 'regen-card');
    if (st && st.unlock) card.appendChild(el('div', 'regen-unlock', st.unlock));   // §1: one line, once, at the first card of the new stage
    card.appendChild(el('div', 'regen-title', 'REGEN — last night + yesterday'));
    card.appendChild(el('div', 'regen-sub', 'Coach sees this.'));
    // Phil 2026-09-12 09:47 — the card ACCEPTED WITH five changes (each verbatim below): 1 sleep chips in hours; 2 the toggle's
    // copy + more space above it; 3 the plants chip names fruit + veg; 4 tissue is SESSIONS (chips 1 · 2, points = sessions,
    // max 2, any region); 5 the reset copy names the practices, cold plunge included.
    // 09-15 (v1.1 §0 "Start enables only when every question present on the card has a tap"): each question carries an explicit
    // "no" answer — fuel "None", tissue "0", the toggle and reset "No" — so an answer is always a tap, never an absence.
    var taps = { prot: false, hyd: false, plant: false, sleep_h: null, same: null, tissue_sessions: null, downreg: null, fuel_none: false }, tapCount = 0;
    var start = el('button', 'regen-start', 'Start workout'); start.type = 'button'; start.disabled = true;
    function answered() {
      if (q9.sleep && taps.sleep_h == null) return false;
      if (q9.fuel && !(taps.prot || taps.hyd || taps.plant || taps.fuel_none)) return false;
      if (q9.tissue && taps.tissue_sessions == null) return false;
      if (q9.same && taps.same == null) return false;
      if (q9.reset && taps.downreg == null) return false;
      return true;
    }
    function arm() { start.disabled = !answered(); start.classList.toggle('ready', answered()); }
    function chip(label, on, cls) { var b = el('button', 'regen-chip' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.addEventListener('click', function () { var was = b.classList.contains('on'); on(!was, b); b.classList.toggle('on', !was); tapCount++; arm(); }); return b; }
    function one(row, chips, b) { chips.forEach(function (x) { if (x !== b) x.classList.remove('on'); }); }
    var ICON = { SLEEP: '🌙', FUEL: '🥗', TISSUE: '🧘', RESET: '🫧' };   // change 1: one icon each
    function q(title, text) { var s = el('div', 'regen-q'); var h = el('div', 'regen-qh'); h.appendChild(el('span', 'regen-qi', ICON[title] || '')); h.appendChild(el('span', 'regen-qh-t', title)); s.appendChild(h); if (text) s.appendChild(el('div', 'regen-qt', text)); card.appendChild(s); return s; }
    if (q9.sleep) {
      var q1 = q('SLEEP', 'How long did you sleep last night?');
      var sleepRow = el('div', 'regen-row'), sleepChips = [];
      [['<8h', 7.5], ['8h', 8], ['9h', 9], ['9½h+', 9.5]].forEach(function (o) {   // #1 "<8h · 8h · 9h · 9½h+"
        var b = chip(o[0], function (on, me) { one(sleepRow, sleepChips, me); taps.sleep_h = on ? o[1] : null; }, 'one');
        sleepChips.push(b); sleepRow.appendChild(b);
      });
      q1.appendChild(sleepRow);
      if (q9.same) {   // stage 2+: the consistency toggle — Yes / No (a tap either way)
        var same = el('div', 'regen-row toggle-row'), sameChips = [];
        same.appendChild(el('div', 'regen-qt', 'Bed/wake time within 30 min of the night before'));   // #2 (the row's own space above)
        [['Yes', true], ['No', false]].forEach(function (o) { var b = chip(o[0], function (on, me) { one(same, sameChips, me); taps.same = on ? o[1] : null; }, 'one'); sameChips.push(b); same.appendChild(b); });
        q1.appendChild(same);
      }
    }
    if (q9.fuel) {
      var q2 = q('FUEL', 'Yesterday — tap everything you hit:');
      var fuel = el('div', 'regen-row'), fuelChips = [];
      var fists = targets && targets.fists != null ? targets.fists : '?', oz = targets && targets.oz != null ? targets.oz : '?', plants = targets && targets.plants != null ? targets.plants : 8;
      var noneB = null;
      function fuelOn(k) { return function (on) { taps[k] = on; if (on && noneB) { noneB.classList.remove('on'); taps.fuel_none = false; } }; }
      fuel.appendChild(chip('Protein ≈ ' + fists + ' fists', fuelOn('prot')));
      fuel.appendChild(chip('Water ≈ ' + oz + ' oz', fuelOn('hyd')));
      fuel.appendChild(chip('Plants (fruit + veg) — ' + plants + ' servings', fuelOn('plant')));   // #3
      noneB = chip('None', function (on) { taps.fuel_none = on; if (on) { taps.prot = taps.hyd = taps.plant = false; fuelChips.forEach(function (x) { x.classList.remove('on'); }); } }, 'none');
      fuelChips = [].slice.call(fuel.querySelectorAll('.regen-chip'));
      fuel.appendChild(noneB); q2.appendChild(fuel);
    }
    if (q9.tissue) {
      var q3 = q('TISSUE', 'Yesterday — 5 min stretch or rollout sessions:');   // #4 sessions, any region
      var tis = el('div', 'regen-row'), tisChips = [];
      [0, 1, 2].forEach(function (n) {
        var b = chip(String(n), function (on, me) { one(tis, tisChips, me); taps.tissue_sessions = on ? n : null; }, 'one');
        tisChips.push(b); tis.appendChild(b);
      });
      q3.appendChild(tis);
      // R1709 (F1 item F, Phil 2026-09-20: "Module done credits the card's tissue minutes") — THE CHIP IS
      // PRE-SELECTED, NEVER THE ANSWER. The server computes the credit from HIS module minutes on the day
      // this question asks about (`tissue_credit`, engine-side); the athlete may tap a different number and
      // his tap wins, which is what every other cell of this row already is. The line under it says where
      // the number came from, because a chip that lights up on its own and explains nothing is a number a
      // kid did not give. NOTHING HERE FIRES WITHOUT A MODULE TAP: no credit exists until the fifth icon is
      // reachable (REGEN_MODULE_ON / A48), so on today's build this block cannot change one pixel.
      var cr = st && st.tissue_credit;
      if (cr && cr.sessions > 0) {
        var want = tisChips[Number(cr.sessions)];   // the chips are 0 · 1 · 2; a cap he raises past them credits nothing rather than guessing a chip
        if (want) {
          one(tis, tisChips, want); want.classList.add('on'); taps.tissue_sessions = Number(cr.sessions);
          q3.appendChild(el('div', 'regen-qt regen-credit', 'Counted from your REGEN module' + (cr.slots ? ' — ' + cr.slots : '') + '. Change it if that is not right.'));
          arm();
        }
      }
    }
    if (q9.reset) {   // stage 3: reset — Yes / No
      var q4 = q('RESET', 'Yesterday — 10+ min reset (breathwork, meditation, sauna/hot tub, cold plunge, visualization):');   // #5
      var rs = el('div', 'regen-row'), rsChips = [];
      [['Yes', true], ['No', false]].forEach(function (o) { var b = chip(o[0], function (on, me) { one(rs, rsChips, me); taps.downreg = on ? o[1] : null; }, 'one'); rsChips.push(b); rs.appendChild(b); });
      q4.appendChild(rs);
    }
    var btns = el('div', 'regen-btns');
    function close() {
      if (!answered()) return;   // §0: no path from the card to the workout without a log
      var out = { prot: !!taps.prot, hyd: !!taps.hyd, plant: !!taps.plant, sleep_h: taps.sleep_h, same: !!taps.same, tissue_sessions: taps.tissue_sessions || 0, downreg: !!taps.downreg, stage: stage };
      regenQueue(d, out, false);
      // the strip shows what the phone knows now; the server's scored row (trend + pairing) replaces it on the read-back
      regenRemember(d, { logged: true, skipped: false, score: regenLocalScore(out, stage), stage: stage, max: (st && st.max) || REGEN_MAX_DEFAULT[stage] || 10, trend: '', pair: null });
      wrap.remove(); regenStrip(d); regenRefresh(d, 3);
    }
    start.addEventListener('click', close);
    btns.appendChild(start);
    // R1304 REOPENED — Phil 2026-09-30, his own reply form, verbatim: "R1304 fail — the regen card must be
    // skippable: a 'Skip' control beside Start workout, visible without scrolling at 390x664, that opens the
    // workout and logs the regen as skipped (not as zeros)."
    // THIS SUPERSEDES v1.1 §0 ("no path from the card to the workout without a log"), which is the sentence
    // `close()` still enforces for START and which is why the card could block him at all: every question had to
    // be tapped before the only way out lit up. The 09-29 fix made Start REACHABLE; it did not make the card
    // ESCAPABLE, and reachable-but-disabled is still a locked door. Skip is always enabled, needs no answer, and
    // is a sibling of Start inside the same sticky .regen-foot — so "visible without scrolling" is the footer's
    // own property at every card height, not a new layout guess (DESIGN.md rule 7: nothing required is below the
    // fold; rule 2 holds because Skip is the SECONDARY action — outline, intrinsic width — while Start keeps
    // flex:1 and the filled treatment, so the screen still has exactly one primary).
    // NOT AS ZEROS: `regenQueue(d, null, true)` sends `regen:{"skipped":true}` with actual_load and actual_reps
    // EMPTY, and the server's `_regenScore_` returns every score column BLANK for a skip ('' not 0) — so a skipped
    // morning never reads as a morning scored zero, in the Regen Log, the strip or the review. The class the
    // prohibition exists for is rule 64(2), his own word: "a skipped lift is never 'done'".
    // Reversing line: delete this block (the `.regen-skip` class in styles.css predates it — v1 had a Skip
    // before §0 removed the path, and its style survived the removal).
    var skip = el('button', 'regen-skip', 'Skip'); skip.type = 'button';
    skip.addEventListener('click', function () {
      regenQueue(d, null, true);
      regenRemember(d, { logged: true, skipped: true, score: {}, stage: stage, max: (st && st.max) || REGEN_MAX_DEFAULT[stage] || 10, trend: '', pair: null });
      wrap.remove(); regenStrip(d);   // no regenRefresh: a skipped row has no score, trend or pairing to read back, and the opens are slow enough (R1245) that a pointless round trip is its own defect
    });
    btns.appendChild(skip);
    // R1304 (P0, Phil 2026-09-29 04:57 item 1, verbatim): "the regen card hid its Log Regen button below the screen on my
    // phone and blocked my workout ~20 min. A card never blocks Start: if it cannot fit, it scrolls and Start stays
    // reachable." Start and the line under it move into ONE footer that STICKS to the bottom of the card's scroller
    // (.regen-foot in styles.css): the card's single primary action stays in the thumb zone at every scroll position and
    // at every card height (DESIGN.md rules 2 and 7). Reversing line: append btns and tell to `card` again.
    var foot = el('div', 'regen-foot');
    foot.appendChild(btns);
    var tell = el('div', 'regen-tell', 'Your workout opens when you tap Start. Skip if you would rather not answer today. Tell coach stays open below.'); foot.appendChild(tell);
    card.appendChild(foot);
    try { wrap.dataset.taps = '0'; card.addEventListener('click', function () { wrap.dataset.taps = String(tapCount); }); } catch (e) {}
    wrap.appendChild(card);
    arm();
    return wrap;
  }
  // the phone's own score for the strip until the server's row is read back (the same rules as _regenScore_ with the defaults and the
  // stage; the server's cells win on the next regen_status read)
  function regenLocalScore(t, stage) {
    var s = Number(stage) >= 1 ? Number(stage) : 3;
    var N = (t.prot ? 1 : 0) + (t.hyd ? 1 : 0) + (t.plant ? 1 : 0);
    var h = Number(t.sleep_h), Sb = !(h >= 0) ? 0 : (h < 8 ? 0 : (h < 9 ? 1 : (h < 9.5 ? 2 : 3))), S = Sb + (s >= 2 && t.same ? 1 : 0);
    var T = Math.min(Number(t.tissue_sessions) || 0, 2), D = s >= 3 && t.downreg ? 1 : 0, total = N + S + T + D;   // #4: points = sessions, max 2
    var max = REGEN_MAX_DEFAULT[s] || 10;
    return { N: N, S: S, T: T, D: D, total: total, max: max, stage: s, low: (total < Math.ceil(max / 2) || S < 2) ? 1 : 0 };
  }
  // at workout open: once per athlete per date — the server's row wins (another device may have answered); the card only when
  // no row exists; the workout is already painted behind it. The card is INSIDE the open number (R996): a card painted past 8 s
  // from the tap reports itself.
  var REGEN_OPEN_T0 = 0, REGEN_OPEN_REPORTED = false;
  // R1078 (an athlete 2026-09-15 16:02–16:05): the regen_status read hung 187 s; the card is "answered before Start" (Phil, R1071),
  // but a read-back that settles AFTER the athlete has logged a set paints the full-screen card OVER a workout in progress —
  // an athlete logged Curtsy set 1 at 16:05:35 and the card covered her screen at 16:05:39. A card that arrives after the first
  // logged set of this open is SKIPPED (reported on the slow-open line, never painted); one that arrives before any set is
  // still the card, however late. REGEN is record-and-show only (§9a), so a skipped card changes nothing served.
  var REGEN_LOGS_SINCE_OPEN = 0;
  // R1292 (P0, Phil 2026-09-28 item 3): does this session ALREADY carry logged sets — from any open, on any
  // device, at any time? The server sends each exercise's logged map in the payload, so this is the
  // sheet's own answer, not this pageload's memory.
  function sessionHasLoggedSets(s) {
    var slots = (s && s.slots) || [];
    for (var i = 0; i < slots.length; i++) {
      var exs = slots[i].exercises || [];
      for (var j = 0; j < exs.length; j++) {
        var lg = exs[j].logged;
        if (lg && typeof lg === 'object') { for (var k in lg) { if (Object.prototype.hasOwnProperty.call(lg, k)) return true; } }
      }
    }
    return false;
  }
  function regenCardMaybe(s, stPre) {
    if (!REGEN_ON || !s || !s.date) return;
    // R1292 (P0, kid-facing — Phil 2026-09-28 item 3, verbatim in R1288: "an athlete's 9/21 finished workout will
    // not open from his phone calendar — it demands his regen answers and the workout never shows. A kid's
    // finished history must open.").
    //
    // WHAT HIS ROWS SAY, read 2026-09-28. The calendar chip dated 2026-09-21 carries session_id
    // Mason_2026-09-22 (Plan: calendar date 09-21, session id 09-22 — his rounds routinely run that way), and
    // that is the session he logged 31 sets into that evening from 22:44. At 23:38:00 and 23:38:48 he RE-OPENED
    // it and his phone recorded "REGEN card painted" both times, at 15.7 s and 13.1 s: the full-screen card, in
    // the middle of his own half-finished workout, twice, because `REGEN_LOGS_SINCE_OPEN` counts only the sets
    // logged since THIS open and resets on every one. R1078 had the right idea — a card never covers a workout
    // in progress — and scoped it to the wrong memory.
    //
    // THE LAW: a session that already carries logged sets is a workout under way (or over). The card asks about
    // last night BEFORE you train; there is nothing to answer in the middle of it, and nothing it can change
    // (REGEN is record-and-show only, §9a). Checked from the SERVER's own logged map, so a re-open on any
    // device, at any hour, is the same answer — and checked again after the status read settles, because a set
    // can land while that read is in flight, which is the 187 s shape R1078 was born from.
    // Reversing line: the two `sessionHasLoggedSets` guards in this function.
    if (sessionHasLoggedSets(s)) return;
    var d = regenToday(), sid0 = String(s.session_id || '');   // item 16 (Phil 2026-09-16): the row is dated the day it is logged, not the board's date
    var known = regenKnown(d);
    // R1361 (QUEUE b, an athlete's regen_status 29.0 s — the last felt action with no request-side owner): the strip was painted from the
    // phone's OWN remembered row and then this line bought a cold Apps Script invocation ANYWAY, on every session open for the rest of
    // the day, over a strip already on screen. Measured four times on the deployed build (`REQ_BODY=1 req-timing.sh an athlete regen_status 2`:
    // 612/6421 ms, 1238/5554, 600/7249, 647/5597) — ~90% of the tap is the platform hop, so on this path only REMOVING a request helps.
    // WHY THIS TEST AND NOT ANOTHER: trend is blank on a flat day, pair is null on a skip, and score.total/max are written BY THE PHONE
    // (regenLocalScore) — all three were read and all three are dead as discriminators. The WRITER says so instead: the two server
    // read-back writers (regenRefresh, and the status read below) mark the row `server: true` and the two local writers do not.
    // A SKIPPED row keeps the skip path's own law (the `no regenRefresh` comment at the Skip handler): there is no score, trend or
    // pairing to read back, so a re-open must not buy the round trip either.
    // NO MIGRATION AND THE UNSAFE DIRECTION IS THE DEFAULT: regenRemember persists the whole object, so every row already in a kid's
    // localStorage lacks `server`, refreshes, and behaves exactly as it does today. Reversing line: drop the two conditions below.
    if (known && known.logged) { regenStrip(d); if (known.server !== true && known.skipped !== true) regenRefresh(d, 0); return; }
    if (app.querySelector('.regen-wrap')) return;
    // R1612: ONE settle body, two ways in — the answer that rode the open's own request (`stPre`) and the
    // answer its own fetch brings. Hoisted and not copied: a card built by a second copy of this would
    // drift from the fetched one the first time either changed, and it is the card a kid answers.
    function settle(st) {
        if (!(SESSION && String(SESSION.session_id || '') === sid0)) return;   // the athlete moved on (to another board)
        if (st && st.ok && st.logged) {
          var sc = st.score || {};
          regenRemember(d, { logged: true, skipped: !!st.skipped, score: sc, stage: sc.stage || st.stage, max: sc.max || st.max, trend: sc.trend || '',
                             server: true,   // R1361: the second server read-back writer — same marker, same reason
                             pair: sc.pair_text ? { area: sc.pair_area, item: sc.pair_item, mode: sc.pair_mode, text: sc.pair_text } : null });
          regenStrip(d); return;
        }
        if (app.querySelector('.regen-wrap') || !document.querySelector('.ex-row')) return;
        if (sessionHasLoggedSets(SESSION)) return;   // R1292: a set landed, or the fresh payload arrived, while the status read was in flight
        if (REGEN_LOGS_SINCE_OPEN > 0) {   // R1078: the athlete has started — a late card never covers a workout in progress
          try {
            var msLate = REGEN_OPEN_T0 ? (Date.now() - REGEN_OPEN_T0) : 0;
            try { (window.__bpErrLog = window.__bpErrLog || []).push('regen_card_skipped'); } catch (eSk) {}   // j49 seam
            if (msLate > OPEN_SLOW_REPORT_MS && !REGEN_OPEN_REPORTED) { reportError('workout_open_slow', 'REGEN card skipped — the status read settled after ' + (msLate / 1000).toFixed(1) + 's, after the first logged set (R1078)', s.session_id || '', 'card_ms=' + msLate); }
            REGEN_OPEN_REPORTED = true;   // R1228: one measurement per open, reported or not (see below)
          } catch (eL) {}
          return;
        }
        app.appendChild(regenCard(d, st));
        try {
          var msCard = REGEN_OPEN_T0 ? (Date.now() - REGEN_OPEN_T0) : 0;
          // R1228: ONE measurement per open, whether it reported or not. The refresh render behind a
          // cached paint re-runs this fetch, and timing THAT against the tap reported a 35 s "card
          // paint" the athlete never waited for — a false row on the SLOW OPENS line that graded
          // an athlete. The first card (or first skip) settles the open's card latency; later repaints of
          // the same open are refreshes, not opens.
          if (msCard > OPEN_SLOW_REPORT_MS && !REGEN_OPEN_REPORTED) { reportError('workout_open_slow', 'REGEN card painted after ' + (msCard / 1000).toFixed(1) + 's (over the 8 s cell workout_open_max_s)', s.session_id || '', 'card_ms=' + msCard); }
          // K5-CLOCKUNWRITTEN item (1): the card's clock for EVERY first card of an open, beside the
          // over-cell error row and never instead of it — the line above still fires with the same
          // number, so nothing watching for the 8 s case loses its row. R1228's one-measurement-per-open
          // law is the same guard the line above uses, read BEFORE the flag below is set.
          // THE PAINT SITE AND NOT THE SKIP SITE, and that is the whole care in this cut: R1078's branch
          // 14 lines up reports a card the athlete NEVER SAW because he had already logged a set, so he
          // stood still for none of those seconds. Writing a clock there would invent a wait, which is
          // the one thing this row's own law forbids in either direction.
          if (!REGEN_OPEN_REPORTED) reportOpenClock(s.session_id || '', msCard, 'card');
          REGEN_OPEN_REPORTED = true;
        } catch (eT) {}
    }
    // R1612: the status rode the session answer — the card paints with NO round trip at all. `for_date` is
    // the day the engine built it FOR (the phone's own, sent up on the open), so a payload built the other
    // side of midnight can never paint today's card. PROGRESSIVE, NEVER A SWAP: no field, a wrong date, a
    // cached copy from before this build or a flag that is off all fall through to the fetch below, which
    // is exactly today's behaviour — the slow path is the FALLBACK, so this can make an open no worse.
    if (REGEN_IN_SESSION_ON && stPre && stPre.ok && String(stPre.for_date || '') === d) { try { settle(stPre); } catch (eRs) {} return; }
    // PHONE-1208 (b2): the card is asked AT ONCE when this phone holds no answer for today, and the server read only
    // WITHDRAWS it (see CHECKIN_AT_ONCE_ON).
    var askedNow = false;
    if (CHECKIN_AT_ONCE_ON && REGEN_ONETAP_ON && !REGEN_LOGS_SINCE_OPEN && !(NUTRITION_CARD_ON && nutriDue(d))) {
      try { settle({ ok: true, logged: false, for_date: d, stage: 1 }); } catch (eNow) {}
      askedNow = !!app.querySelector('.regen-wrap');
    }
    if (REGEN_RIDE_PENDING) return;   // R1637: the open's own read is carrying this very question — its answer calls back here
    fetchJson(readUrl() + '?action=regen_status&athlete=' + encodeURIComponent(athlete) + '&date=' + encodeURIComponent(d) + '&token=' + encodeURIComponent(token))
      .then(askedNow ? checkinWithdraw : settle).catch(function () {});   // offline: no card, no state change — the workout stands
    // the server's answer to a card painted at once: another phone (or the coach) already has today's row -> take the card
    // down if she has not touched it, and remember the row exactly as settle does; otherwise the card stands as painted
    function checkinWithdraw(st) {
      if (!(st && st.ok && st.logged)) return;
      if (!(SESSION && String(SESSION.session_id || '') === sid0)) return;
      var wrap = app.querySelector('.regen-wrap');
      if (wrap && wrap.querySelector('.regen-chip.on')) return;   // she is mid-answer: her answer stands and goes up as well
      var sc = st.score || {};
      regenRemember(d, { logged: true, skipped: !!st.skipped, score: sc, stage: sc.stage || st.stage, max: sc.max || st.max, trend: sc.trend || '',
                         server: true, pair: sc.pair_text ? { area: sc.pair_area, item: sc.pair_item, mode: sc.pair_mode, text: sc.pair_text } : null });
      if (wrap) wrap.remove();
      regenStrip(d);
    }
  }
  // PHONE-1208 (b2) (GRADER 12-08 04:48 row 479 item 10, "the check-in card"): on an open painted from the phone's copy the
  // card waited for its own `regen_status` read (or the session answer's ride-along), 2.5-6.0 s after the board was already
  // up (PHONE-FELT.md: Linnea 4.5/3.6/2.5 s, June 3.6 s, Phil 4.7 s). The card it paints never needed that answer: the
  // one-tap PAIN card reads nothing from the server but "is there a row for today already". So, flag on, when this phone
  // holds no answer for today the card is painted WITH the board; the server read that used to paint it now only takes it
  // down, untouched, if another phone already answered today. The once-a-week FUEL card reads her goals off the server
  // (st.targets), so that day keeps the old wait, unchanged. A KID-SCREEN CHANGE (the card arrives at the tap, not seconds
  // later; on a two-phone day it can arrive and leave): held off every phone until its 390px shots are approved
  // (qa/for-phil/phone-1208/). Walk: qa/walks/phone-1208.mjs --part b2. Reversing line: CHECKIN_AT_ONCE_ON = false.
  var CHECKIN_AT_ONCE_ON = true;    // ON 12-08 19:3x (GRADER 19:03 row 522; A140, A141 pass Phil 19:02)
  // D325 (Phil 2026-11-14): "Coach Test Profile still prints the retired Regen log ('NEXT UNLOCK AT 6', 'Sleep→Cossack Squat').
  // Retired 11-07." His A90 answer (11-15): "no: take the REGEN block off Profile altogether. Pain is not Regen, and Regen
  // has its own tab." So the pain-list redraw is gone and, flag on, the Profile draws no REGEN block and asks no regen_status.
  // GUARD: D325_PROFILE_REGEN_OFF=false, held off every phone until his A-id answers (REFUSALS row 27). BP_FLAGS=
  // D325_PROFILE_REGEN_OFF=true arms it for qa/journeys/d325-profile-regen-shot.mjs. Reversing line: D325_PROFILE_REGEN_OFF = false.
  var D325_PROFILE_REGEN_OFF = true;   // A122 B (his word 2026-11-28 12:03): the Profile's REGEN block goes. Reversing line: false
  function regenProfileBlock(hist, mean, meta) {
    var sec = el('section', 'p-block regen');
    var m = meta || {};
    sec.appendChild(el('div', 'p-block-h', 'REGEN — stage ' + (m.stage || 1) + ' · ' + (m.logs || 0) + ' logged · next unlock at ' + (m.next_unlock != null ? m.next_unlock : '—')));
    if (!hist || !hist.length) { sec.appendChild(el('div', 'regen-hist-row', '—')); return sec; }
    hist.slice(0, 10).forEach(function (h) {
      var t = h.skipped ? (h.date + ' · —')
        : (h.date + ' · ' + h.total + '/' + (h.max || REGEN_MAX_DEFAULT[h.stage || 3] || 10) + ' · S' + h.S + ' N' + h.N + ' T' + h.T + ' D' + h.D + (h.trend ? ' · ' + h.trend : '') + (Number(h.low) === 1 ? ' · LOW' : '') + (h.pair_area ? ' · ' + h.pair_area + '→' + h.pair_item : ''));
      sec.appendChild(el('div', 'regen-hist-row' + (Number(h.low) === 1 ? ' low' : ''), t));
    });
    if (m.window_mean != null) sec.appendChild(el('div', 'regen-hist-mean', 'mean over last ' + (m.window_n || '') + ': ' + m.window_mean));
    else if (mean != null) sec.appendChild(el('div', 'regen-hist-mean', '4-week mean ' + mean));
    return sec;
  }
  // R1359 (21:08 slot 2026-10-02, QUEUE b — an athlete's `history round trip 18.7s` of 2026-10-01T22:14:32Z,
  // whose own srvread tail reads `22:14:26 history=0.1s`: the server answered in 100 ms and the athlete
  // waited 18.7 s for it). The profile detail panel PAINTS from this cache and then fetches ANYWAY —
  // `if (cachedStr) { renderPayload(...); painted = true; }` and the fetch below it ran unconditionally,
  // so a panel the athlete is already reading pays a full cold Apps Script invocation (measured on Phil's
  // own six rows: server 53-87 ms against a 4.7-5.4 s wall, qa/named-debts.tsv r1355-history-is-platform)
  // and, mid-workout, pays it against the drain for iOS's connection pool. The cache entry has carried
  // `at: Date.now()` since it was born and NOTHING HAS EVER READ IT.
  // Now it is read: a cached payload still inside HIST_FRESH_MS skips the refetch entirely. ACCURACY
  // COMES FIRST (goal 1), so freshness is not a clock alone — any set this phone QUEUES stamps
  // `bp_hist_epoch`, and a cache written before that stamp is stale no matter how young it is. So the
  // kid who logs a set and opens their profile reads history that includes it, and the kid tapping six
  // lifts they already looked at pays nothing.
  var HIST_FRESH_MS = 10 * 60 * 1000;
  // Reversing line: HIST_FRESH_MS = 0 restores the unconditional refetch (every cache reads stale).
  function histEpoch() { try { return Number(localStorage.getItem('bp_hist_epoch')) || 0; } catch (eHE) { return 0; } }
  function histTouch() { try { localStorage.setItem('bp_hist_epoch', String(Date.now())); } catch (eHT) {} }
  function histCacheFresh(at) { var n = Number(at) || 0; return n > 0 && (Date.now() - n) <= HIST_FRESH_MS && n >= histEpoch(); }
  try { window.BP_histFresh = histCacheFresh; } catch (eHS) {}   // j69 seam
  function qAdd(row) { try { histTouch();   /* R1359: this athlete's own new set makes every cached history stale, whatever its age */
    if (row && row._q_at == null) row._q_at = Date.now(); if (row && !row.tapped_at && row._q_at) row.tapped_at = new Date(Number(row._q_at)).toISOString(); if (row && row.log_id) qMirrorAdd(row.log_id); } catch (eQa) {}   // when it was queued — the beacon reports only what has sat unsent (an athlete 09-12 15:0x: four reports of sets that drained seconds later); the mirror (L381 as amended 09-15) records every id that entered. R1215 (Phil 2026-09-21 item 3): the tap time RIDES THE POST as tapped_at — persisted here so every send path (drain, unload delivery) carries it and the server can refuse a replay from a prior day (stale_action; the refused read-back then drops it through the queue_dropped door)
    return qStore('readwrite').then(function (s) { return new Promise(function (res) { s.put(row); s.transaction.oncomplete = res; }); }); }
  function qAll() { return qStore('readonly').then(function (s) { return new Promise(function (res) { var rq = s.getAll(); rq.onsuccess = function () { res(rq.result || []); }; }); }); }
  try { window.BP_qCount = function () { return qAll().then(function (r) { return r.length; }); }; } catch (e) {}   // j20 asserts a tap really queued
  // R1003 (an athlete 2026-09-10): her third Pullups set never reached the Workbook — the server refused nothing, the phone wrote no
  // unconfirmed-send row, and the morning report said zero device errors. A set that never leaves the phone must report itself
  // (rule 14: Phil is never the sensor). When the page goes away with sets still queued, the phone reports `queue_pending` with
  // their coordinates, on a transport that survives the unload (sendBeacon / keepalive). Once per distinct set of ids per session.
  var QUEUE_BEACON_MIN_AGE_MS = 45000;   // a row unsent this long at unload is a set the phone is failing to deliver, not a set between taps
  // R1077: the page going away is the last chance to DELIVER, not only to report. Every queued row rides out with the unload
  // (fetch keepalive — the transport the report itself uses) so a wedged drain still hands the sets to the Workbook; the
  // server's log_id idempotence (hard rule 4) makes a second copy harmless. Chunked under the keepalive body cap.
  var QUEUE_DELIVER_CHUNK = 24;
  // R1609 — A HIDE IS NOT AN UNLOAD, AND THIS DOOR WAS TREATING IT AS ONE (K4-FELT item 4, measured off
  // an athlete's own 56-minute session of 2026-10-15, qa/reports/k4-the-second-delivery-20261015.md).
  //
  // WHAT WAS MEASURED, BY CONSTRUCTION AND NOT BY INFERENCE: she logged 34 sets, the Sessions tab took them
  // in 15 append batches, and her phone made 53 `log` POSTs over 8 s (the ring records none under 8 s, so 53
  // is a floor). 39 of the 53 cannot have written anything — no append exists anywhere inside their window —
  // and all TEN log_ids the phone reported as "still queued" / "sent but not confirmed" were ALREADY IN THE
  // TAB, written 1-2.5 minutes before the phone said it still held them.
  //
  // NINETEEN of those 53 POSTs started at the exact moment the page went hidden, and EIGHTEEN of the
  // nineteen wrote nothing. That is this function: `queueBeacon` is hung on BOTH `pagehide` AND
  // `visibilitychange -> hidden`, and on a hide the page is not going away — it is coming back, and
  // `visibilitychange -> !hidden` calls `drain()` when it does. A kid's phone goes hidden every time it
  // enters a pocket between sets, so the whole queue was re-POSTed between sets, all session.
  //
  // THE GATE IS THE DRAIN'S OWN FILTER LINE, NOT A NEW LAW (drain(), `INFLIGHT`/`INFLIGHT_MS` below): the
  // drain already refuses to re-send a row it sent inside the last 45 s. This door ignored it, so it was
  // re-sending rows the drain itself would have refused. Applying the same predicate is the one arrangement
  // in which the two senders cannot disagree about what is in flight.
  //
  // AND IT CANNOT COST A SET, WHICH IS THE ONLY THING THAT MATTERS HERE (R1077's reason for existing —
  // an athlete 2026-09-15, 26 sets that never left the phone behind a wedged drain): `pagehide` is UNGATED and
  // still carries everything, because there the page really is going away and a duplicate is harmless while
  // a lost set is not. On a HIDE the gate skips ONLY rows the drain has in flight inside its own window; a
  // row the drain has never managed to send has no INFLIGHT entry and rides out on every hide exactly as
  // today — and the wedge path, the failed-send catch and `giveUp` all CLEAR INFLIGHT, so every row the
  // drain has given up on still rides. Her 00:05:13Z hide is that case live: 46.5 s since the last send,
  // and it still goes.
  //
  // WHAT IS NOT CLAIMED: this takes no second off a felt wait. Those 19 at-hide POSTs are 100% hidden by
  // construction and cost her 0.1 felt seconds in total (Phil 2026-09-18 item 2: a call nobody waited on is
  // not a wait). What it removes is 18 `_handleLog_` executions that TAKE THE SESSIONS WRITE LOCK, read the
  // tab and write nothing, on a session where 22 of 53 POSTs started with another already in flight. The
  // felt seconds are the OTHER 21 wasted POSTs, in the drain, and their remedy is R1607 on A32 — unanswered.
  // Reversing line: delete the `if (why !== 'pagehide')` block below.
  function deliverQueued(rows, why) {
    try {
      var live = (rows || []).filter(function (r) { return r && r.log_id; });
      if (why !== 'pagehide') {
        var nowH = Date.now();
        live = live.filter(function (r) { var t = INFLIGHT && INFLIGHT[r.log_id]; return !(t && (nowH - t) < INFLIGHT_MS); });
      }
      if (!live.length || !cfg.WEBAPP_URL || cfg.WEBAPP_URL.indexOf('REPLACE_') === 0) return;
      var ids = live.map(function (r) { return String(r.log_id || '').slice(0, 8); });
      try { (window.__bpQueueSent = window.__bpQueueSent || []).push({ why: why, ids: ids }); } catch (eS) {}   // j48 seam
      // R1636: the unload beacon is a write too — the law is every write, not every write we wait for.
      // GUARDED because r1609-hide-is-not-an-unload lifts THIS function verbatim into a world that holds
      // none of the app's other declarations, so a bare call here is a ReferenceError in the rig and a
      // green arm about a delivery that never happened (the idiom `_updatePlanStatus_` names in the engine).
      try { _writeEpochBump_('log:unload'); } catch (eEb) {}
      for (var i = 0; i < live.length; i += QUEUE_DELIVER_CHUNK) {
        var payload = JSON.stringify({ action: 'log', athlete: athlete, token: token, rows: live.slice(i, i + QUEUE_DELIVER_CHUNK), via: 'unload' });
        fetch(logUrl(), { method: 'POST', mode: 'no-cors', keepalive: true,
          headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: payload }).catch(function () {});
      }
    } catch (e) {}
  }
  function queueBeacon(why) {
    try {
      qAll().then(function (rows) {
        deliverQueued(rows, why);
        // an athlete 2026-09-12 15:05–15:29: four reports of sets that drained seconds later — a set queued between two taps and a
        // backgrounding is not a lost set. Only rows that have sat unsent past QUEUE_BEACON_MIN_AGE_MS are reported.
        var nowQ = Date.now();
        var sets = (rows || []).filter(function (r) { return r && r.exercise && String(r.flag || '') !== 'regen' && (r._q_at == null || (nowQ - Number(r._q_at)) >= QUEUE_BEACON_MIN_AGE_MS); });
        if (!sets.length) return;
        var ids = sets.map(function (r) { return String(r.log_id || '').slice(0, 8); }).sort().join(',');
        var what = sets.slice(0, 6).map(function (r) { return r.exercise + (r.set_no !== '' && r.set_no != null ? ' set ' + r.set_no : '') + (r.side ? ' ' + r.side : ''); }).join(', ');
        reportError('queue_pending', sets.length + ' row(s) still queued at ' + why + ' — ' + what, 'queueBeacon', 'ids=' + ids, true);
      }).catch(function () {});
    } catch (e) {}
  }
  try {
    window.addEventListener('pagehide', function () { queueBeacon('pagehide'); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') queueBeacon('hidden'); });
  } catch (eQB) {}
  // j33 needs the queue's COORDINATES, not just its depth. The round Update deliberately commits
  // every row, including sets that were never logged, so a depth delta cannot tell a lawful new set
  // from the re-fire of one already committed — and the first cut of that journey read the delta and
  // called a legitimate set-4 commit a duplicate.
  try {
    window.BP_qRows = function () {
      return qAll().then(function (r) {
        return (r || []).map(function (x) {
          return { sid: x.session_id, ex: x.exercise, set: x.set_no, side: x.side,
                   load: x.actual_load, reps: x.actual_reps, flag: x.flag };
        });
      });
    };
  } catch (e) {}
  function qDel(ids) { qMirrorDrop(ids); return qStore('readwrite').then(function (s) { ids.forEach(function (id) { s['delete'](id); }); return new Promise(function (res) { s.transaction.oncomplete = res; }); }); }
  // L381 AS AMENDED (Phil 2026-09-15 04:4x, answering NEEDS PHIL 14 "yes, report and amend": "A queued row that leaves for any
  // reason but landing: the phone sends one line naming the door, and the athlete sees it — rule 25's shape."). Born from an athlete's
  // Sunday Regen answer, which left the queue without reaching the Workbook and without a record (R1019). Every queued log_id is
  // MIRRORED in localStorage; a row that leaves the store by any door but landing reports ONE ErrorLog line `queue_dropped`
  // (id · door · why) and the athlete sees a line. Doors: refused (the server said no — the refused card already shows it),
  // uncheck (the athlete's own undo — nothing to show), vanished (the store lost it between drains — the R1019 shape; a card).
  function qMirror() { try { return JSON.parse(localStorage.getItem('bp_qmirror') || '[]'); } catch (e) { return []; } }
  function qMirrorSet(a) { try { localStorage.setItem('bp_qmirror', JSON.stringify(a.slice(-400))); } catch (e) {} }
  function qMirrorAdd(id) { if (!id) return; var m = qMirror(); if (m.indexOf(id) < 0) { m.push(id); qMirrorSet(m); } }
  function qMirrorDrop(ids) { try { var m = qMirror().filter(function (x) { return (ids || []).indexOf(x) < 0; }); qMirrorSet(m); } catch (e) {} }
  function queueDropped(id, door, why, ex) {
    // reportError dedupes on kind|message — the id makes every drop a distinct message, so each one lands.
    // K4-UNCHECK (2026-11-01): the athlete's OWN undo still sends its one line naming the door (L381), under
    // its own kind `queue_unchecked`, which K4 lists as info — 9 of 11 "phone errors" on 11-01 were Phil
    // unchecking his own sets. refused / vanished stay `queue_dropped`. Reversing line: 'queue_dropped' for all.
    reportError(door === 'uncheck' ? 'queue_unchecked' : 'queue_dropped','id=' + String(id || '').slice(0, 8) + ' door=' + door + ' why=' + why + (ex ? ' ex=' + ex : ''), 'queue', 'id=' + id);
    if (door === 'vanished') showDroppedCard(ex);
  }
  function showDroppedCard(ex) {
    try {
      var old = document.querySelector('.dropped-card'); if (old) old.remove();
      var card = el('div', 'refused-card dropped-card');
      card.appendChild(el('div', 'refused-line', (ex ? 'A set of ' + ex : 'A set') + ' left your phone’s queue before it was saved. Log it again if you did it — your coach has been told.'));
      var ok = el('button', 'refused-ok', 'OK'); ok.type = 'button';
      ok.addEventListener('click', function () { card.remove(); });
      card.appendChild(ok);
      document.body.appendChild(card);
    } catch (e) {}
  }
  // vanished-row detection at every drain: a mirrored id the store no longer holds left without a door of ours
  function qVanishedCheck(rows) {
    try {
      var have = {}; (rows || []).forEach(function (r) { if (r && r.log_id) have[r.log_id] = 1; });
      var lost = qMirror().filter(function (id) { return !have[id]; });
      if (!lost.length) return;
      lost.forEach(function (id) { queueDropped(id, 'vanished', 'the queue store no longer holds it'); });
      qMirrorDrop(lost);
    } catch (e) {}
  }
  try {   // j46 seams: queue a row the mirrored way, lose it the RAW way (no door of ours), then run the check
    window.BP_qMirror = qMirror;
    window.BP_qVanishedCheck = function () { return qAll().then(qVanishedCheck); };
    window.BP_qAddSim = function (row) { return qAdd(row); };
    window.BP_qRawLose = function (id) { return qStore('readwrite').then(function (s) { s['delete'](id); return new Promise(function (res) { s.transaction.oncomplete = res; }); }); };
    window.BP_qLandSim = function (ids) { return qDel(ids); };   // the landing door — never reports
  } catch (e) {}
  function updateBadge() {
    return qAll().then(function (rows) {
      // R1204 (3): only a row that has sat unsent past BADGE_AFTER_MS is a set waiting; a set between taps shows nothing (the kid never watches a set wait)
      var nowB = Date.now(), waiting = rows.filter(function (r) { return r && (r._q_at == null || (nowB - Number(r._q_at)) >= BADGE_AFTER_MS); });
      if (waiting.length) { syncEl.hidden = false; syncEl.className = 'sync pending'; syncEl.textContent = waiting.length + ' pending'; }
      else if (rows.length) { syncEl.hidden = true; }
      else if (!syncEl.hidden) { syncEl.className = 'sync synced'; syncEl.textContent = 'synced'; setTimeout(function () { if (syncEl.textContent === 'synced') syncEl.hidden = true; }, 1500); }
    }).catch(function () {});
  }
  // Confirm which log_ids the Workbook actually has. The POST goes out `mode:'no-cors'`, so its
  // promise resolves whether or not a row was written — the old drain then deleted the queue entry
  // regardless, which silently lost sets (the durability journey logged 2 and the Workbook gained 1).
  // A set is only forgotten once the server says it has it.
  var ackTimedOut = false;   // R1077: set when the read-back hit its deadline — the confirm loop stops polling instead of holding the drain
  function ackLogs(ids) {
    var url = readUrl() + '?action=logack&athlete=' + encodeURIComponent(athlete) +
      '&token=' + encodeURIComponent(token) + '&ids=' + encodeURIComponent(ids.join(','));
    ackTimedOut = false;
    return fetchT(url, {}, ACK_TIMEOUT_MS).then(function (r) { return r.json(); }, function (err) { if (err && err.name === 'AbortError') ackTimedOut = true; throw err; })
      .then(function (d) { return (d && d.ok && d.present) ? d.present : []; })
      .catch(function () { return []; });
  }
  // LOGID-DOUBLED-1027: A FAILED SEND IS NOT A SET THAT DID NOT LAND. an athlete 10-27: a readable POST failed on his phone while
  // its execution still ran, the opaque resend left the same instant, the two overlapped by 692 ms and three log_ids landed
  // twice, past rule 1's no-op. So a rejection asks what landed first and the opaque send carries only the rest; that ask is
  // also the gap that lets a still-running first write finish. No answer is [], so a dead read-back still resends (R1607's
  // P0). Only a failed send pays this one trip. Reversing line: the drain's fallback calls sendLog(rows) again.
  function sendLogBehindAck(rows) {
    return ackLogs(rows.map(function (x) { return x.log_id; })).then(function (present) {
      var rest = rows.filter(function (x) { return present.indexOf(x.log_id) < 0; });
      return rest.length ? sendLog(rest) : null;
    });
  }
  // R669 — which queued log_ids did the server explicitly REFUSE (L161 impossible load, D8
  // side-disagree)? `ackLogs` can only answer "present"; the POST is opaque no-cors, so a refusal
  // ack never reaches the client. Without this read-back a refused row stayed queued FOREVER —
  // retried every 15s, a permanent pending chip, sync_unconfirmed spam every 4th try.
  function refusedLogs(ids) {
    var url = cfg.WEBAPP_URL + '?action=logrefused&athlete=' + encodeURIComponent(athlete) +
      '&token=' + encodeURIComponent(token) + '&ids=' + encodeURIComponent(ids.join(','));
    return fetchT(url, {}, ACK_TIMEOUT_MS).then(function (r) { return r.json(); })
      .then(function (d) { return (d && d.ok && d.refused) ? d.refused : []; })
      .catch(function () { return []; });
  }
  // R1607 — THE SEND'S OWN ANSWER, READ WITH THE SAME VOCABULARY THE TWO READ-BACKS SPEAK, so the cut
  // cannot change what a kid is told. `_handleLog_` returns `acks:[{log_id,status}]` on every path.
  //   PRESENT (the server has it, so the row is forgotten) is a WHITELIST, never "not refused":
  //     appended      — written to Sessions this request
  //     duplicate     — hard rule 4: already there (the top-of-function check AND _dropAlreadyPresent_)
  //     folded_side   — R904: a sided sibling folded into its bilateral set; logack calls it present
  //                     through the r904ack_ cache, so this agrees with it by construction
  //     regen_logged  — R1019: the row lives on the Regen Log, which logack also reads as present
  //   REFUSED is `refused_*`, and the reason is the status without that prefix — `refused_impossible_load`
  //     -> impossible_load and `refused_stale_action` -> stale_action, the two words showRefusedCard and
  //     queueDropped already branch on (R669/R1215's own vocabulary, _refusedFromErrorRows_).
  //   EVERYTHING ELSE IS UNRESOLVED and falls through to logack/logrefused: regen_readback_failed,
  //     regen_error, error_no_log_id, and any status a later engine invents. Forgetting a set that never
  //     landed is unrecoverable; asking twice costs one trip. The fail-safe direction is not a choice.
  // AND `ok` IS THE GATE: `_handleLog_`'s busy return carries acks whose status is `appended` for rows it
  // wrote NOTHING for (it could not take the lock in 20 s and left the batch for the client to retry), so
  // a verdict is read ONLY from `ok === true`. Every other answer — busy, forbidden, an error payload —
  // reads as no verdict at all and the batch settles the way it does today.
  var LOG_PRESENT = { appended: 1, duplicate: 1, folded_side: 1, regen_logged: 1 };
  function ownVerdict(ans, ids) {
    if (!LOG_ACK_READABLE_ON) return null;
    if (!ans || ans.ok !== true || !ans.acks || typeof ans.acks.length !== 'number') return null;
    var want = {}, seen = {}, present = [], refused = [], i;
    ids.forEach(function (id) { want[id] = 1; });
    for (i = 0; i < ans.acks.length; i++) {
      var a = ans.acks[i] || {}, id = String(a.log_id == null ? '' : a.log_id), st = String(a.status || '');
      if (!id || !want[id] || seen[id]) continue;
      if (LOG_PRESENT[st]) { seen[id] = 1; present.push(id); }
      else if (st.indexOf('refused_') === 0) { seen[id] = 1; refused.push({ id: id, reason: st.slice(8) }); }
    }
    return { present: present, refused: refused,
             left: ids.filter(function (id) { return !seen[id]; }) };
  }
  // L131 — a refused set is ANNOUNCED, never silently dropped. Fixed banner on body, not app, so a
  // screen repaint cannot tear it out; the athlete dismisses it. Plain English, no mechanism: a typo
  // is re-logged, anything else is "tell your coach" — the coach already has the ErrorLog row.
  function showRefusedCard(refused) {
    try {
      var old = document.querySelector('.refused-card'); if (old) old.remove();
      var card = el('div', 'refused-card');
      refused.slice(0, 3).forEach(function (x) {
        var who = x.ex ? ('A set of ' + x.ex) : 'A set';
        card.appendChild(el('div', 'refused-line', x.reason === 'impossible_load'
          ? who + ' couldn’t be saved — the weight looks like a typo. Log it again with the right number.'
          : x.reason === 'stale_action'
          ? who + ' from an earlier day couldn’t be saved to this workout. Log it again if you did it today.'   // R1215: a replayed queued action was refused, not lost silently
          : who + ' couldn’t be saved. Tell your coach.'));
      });
      var ok = el('button', 'refused-ok', 'OK'); ok.type = 'button';
      ok.addEventListener('click', function () { card.remove(); });
      card.appendChild(ok);
      document.body.appendChild(card);
    } catch (e) {}
  }
  // R1245 (an athlete 2026-09-22 17:01 her clock, P0 — her calendar open of a future session was carded
  // at 20 s while the drain's slow log POSTs held every connection; the R1228 poll had nothing to
  // land because only the wo-next tile prefetches, so her tap's own GET was the one hope and it
  // starved): while a tapped open is UNPAINTED, background sends (the log drain, the complete
  // drain) YIELD the connection pool so the tap's session GET gets a slot. Bounded by the 20 s
  // watchdog: the hold lifts the moment the board paints, the fetch settles, or the card shows —
  // a hopeless open never starves background sends. Reversing line: make holdBg a no-op.
  var BG_HOLD_UNTIL = 0;
  function holdBg(ms) { BG_HOLD_UNTIL = Date.now() + ms; }
  function releaseBg() {
    if (!BG_HOLD_UNTIL) return;
    BG_HOLD_UNTIL = 0;
    try { scheduleDrain(); } catch (e) {}        // resume promptly — held rows send now, not at the next 15 s tick
    try { drainCompletes(); } catch (e2) {}
  }
  function bgHeld() {
    if (BG_HOLD_UNTIL && Date.now() >= BG_HOLD_UNTIL) BG_HOLD_UNTIL = 0;   // the watchdog bound expired on its own
    return !!BG_HOLD_UNTIL;
  }
  try { window.BP_bgHold = function () { return BG_HOLD_UNTIL; }; } catch (eBh) {}   // j60 seam
  var draining = false, drainingSince = 0, drainAgain = false, hidAtDrainStart = 0;
  var DRAIN_WEDGE_MS = 60000;   // R1077: a drain older than this is a wedge (a fetch that never settled), not a drain in progress
  // R1204 (Phil 2026-09-21 D6, verbatim: "The check lands on the phone at once. The queue sends in the background, one call for all pending
  // rows, safe to re-send by row id. The kid never watches a set wait."). R1202 measured the wait: 6.2 s inside the server and 6.8 s on the
  // platform hop, paid ONCE PER SET because every tap's drain waited for the previous tap's send AND its read-back before it could send.
  // an athlete's Pullups went 3 reps → "failed save" → uncheck → 1 rep in 15 s; an athlete's Dips 11 → six unchecks → 8. Three changes, one law:
  //   (1) COALESCE — a tap schedules the drain 900 ms out; a burst of checks rides ONE POST (scheduleDrain);
  //   (2) THE SEND IS THE DRAIN — the read-back (logack / logrefused) runs DETACHED after the POST resolves, so the next tap's send never
  //       waits on it; rows already sent sit IN FLIGHT for INFLIGHT_MS and are not re-sent until then (then they are — idempotent by log_id,
  //       hard rule 4); the read-back still evicts what landed and announces what was refused;
  //   (3) THE BADGE reads only rows that have sat unsent past BADGE_AFTER_MS — a set between taps is not a set waiting.
  // Reversing line: INFLIGHT_MS = 0 and scheduleDrain = drain.
  var INFLIGHT = {}, INFLIGHT_MS = 45000, COALESCE_MS = 900, BADGE_AFTER_MS = 20000, drainTimer = null;
  try { window.BP_inflight = function () { return Object.keys(INFLIGHT).length; }; window.BP_setInflightMs = function (ms) { INFLIGHT_MS = Number(ms) || 0; }; } catch (eIf) {}   // j58 seams
  function scheduleDrain() { if (drainTimer) clearTimeout(drainTimer); drainTimer = setTimeout(function () { drainTimer = null; drain(); }, COALESCE_MS); }
  function drain() {
    if (bgHeld()) {   // R1245: a tapped open is unpainted — new sends yield the pool (bounded by the watchdog; releaseBg resumes)
      if (!drainTimer) drainTimer = setTimeout(function () { drainTimer = null; drain(); }, 1500);
      return Promise.resolve();
    }
    if (draining) {
      drainAgain = true;   // rows queued while a drain runs are sent the moment it ends, not on the next 15 s tick
      // K4-WEDGELOOP (2026-10-20): the wedge is declared on VISIBLE elapsed time, not wall clock. iOS suspends the
      // `setTimeout` that bounds a send, so a backgrounded tab cannot observe its own POST and the 20 s abort fires
      // only on resume: an athlete's phone in her pocket manufactured four wedges of 254.5/60.2/83.2/148.6 s on 10-20, and
      // the api_slow row her own client wrote about the same stretch says 82-100% of it was hidden - on the worst one
      // she stood still 0.6 s. R1077 IS PRESERVED AND THAT IS WHY THE SUBTRACTION IS SPENT RATHER THAN THE CEILING
      // RAISED: R1077 exists for an athlete 2026-09-15, a FOREGROUND fetch that never settled and 26 sets that never left
      // the phone. A foreground wedge accumulates no hidden time and still fires at 60 s to the millisecond; what
      // stops firing is the pocket. Reversing line: drop the `- (_hiddenMs() - hidAtDrainStart)` term in both places.
      if (!(drainingSince && ((Date.now() - drainingSince) - (_hiddenMs() - hidAtDrainStart)) > DRAIN_WEDGE_MS)) return Promise.resolve();
      // K4-WEDGECLOCK: this wait is MEASURED right here and was being handed over as PROSE ONLY. The engine
      // admits a row to `errorfelt` on a bare `ms=` alone, so Phil's 114 s wedge of 2026-10-19 (and an athlete's
      // 62 s) reached kpi.py with no clock on it and K4 named the day's two longest waits "untimed" while K5
      // offered him 7.0 s as the worst thing anyone felt. Same message, same count — the seconds now travel.
      // K4-WEDGELOOP-HID (2026-10-20 run 2): THE ROW SAYS WHAT THE LINE ABOVE SUBTRACTED, because the
      // fix above is otherwise judged BY ABSENCE and absence conflates three worlds — the fix worked,
      // the kid did not train, and the fix broke R1077. Two of this evening's five wedges (148629 ms at
      // 00:06:02Z, 125960 ms at 00:11:00Z) have no paired `hidden` figure in the frozen evidence at all,
      // so "the pocket stops manufacturing them" was never provable for those two in either direction.
      // THE TOKEN IS `hid=` AND NOT `hidden=`, AND THAT IS THE WHOLE CARE IN THIS LINE: the engine lifts
      // `hidden=` straight out of this cell into `errorfelt`, and kpi.py's `k4_felt` then files a row as
      // the app's own background at hidden >= K4_FELT_LAW * ms — and `ms` here is ALREADY the visible
      // time, so the honest subtraction would hand a 61 s wait a kid stood still for to the half of K4
      // whose words are "no wait felt". `hid=` is inert to both and readable by anyone reading the ring.
      // Reversing line: drop `wedgeHidMs` and the ` + ' hid=' + wedgeHidMs` term.
      var wedgeHidMs = _hiddenMs() - hidAtDrainStart;
      var wedgedMs = (Date.now() - drainingSince) - (_hiddenMs() - hidAtDrainStart);
      reportError('drain_wedged', 'the send/confirm loop did not settle in ' + Math.round(wedgedMs / 1000) + 's — reset and re-sent (R1077)', 'drain', 'ms=' + wedgedMs + ' hid=' + wedgeHidMs);
      draining = false;   // the wedged cycle's own callbacks are dead or will find nothing to do; the queue is the truth
    }
    if (!navigator.onLine) return Promise.resolve();
    draining = true; drainingSince = Date.now(); hidAtDrainStart = _hiddenMs(); drainAgain = false;
    var done = function () {
      draining = false; drainingSince = 0;
      if (drainAgain) { drainAgain = false; setTimeout(function () { drain(); }, 50); }
      updateBadge();
    };
    return qAll().then(function (rows) {
      qVanishedCheck(rows);   // L381 as amended 09-15: a mirrored id the store no longer holds reports itself before this drain
      var nowD = Date.now();
      rows = rows.filter(function (x) { var t = INFLIGHT[x.log_id]; return !(t && (nowD - t) < INFLIGHT_MS); });   // R1204 (2): sent and awaiting its read-back — not re-sent yet
      if (!rows.length) { done(); return; }
      var ids = rows.map(function (x) { return x.log_id; }), myMarks = {};
      // K4-WEDGELOOP (2026-10-20): this cycle's OWN marks are remembered, so the abort below can tell them from a
      // later cycle's. Reversing line: drop `myMarks` and delete unconditionally in the .catch.
      ids.forEach(function (id) { INFLIGHT[id] = myMarks[id] = Date.now(); });
      // R1607: the readable send is an ATTEMPT and the opaque one is behind it — on ANY rejection the
      // batch goes out exactly as it does today and the read-backs settle it. `ans` is the parsed answer
      // or null, and null means "no verdict", which is the world every phone is in right now.
      var sent = LOG_ACK_READABLE_ON
        ? sendLogRead(rows).then(null, function () { return sendLogBehindAck(rows).then(function () { return null; }); })
        : sendLog(rows).then(function () { return null; });
      return sent.then(function (ans) {
        done();   // R1204 (2): the send is the drain — the read-back below runs detached; the next tap's send never waits on it
        // Apps Script may still be writing when the opaque POST resolves, so poll the read-back a
        // few times before giving up. Anything unconfirmed STAYS QUEUED and is retried — at worst a
        // set is sent twice, which hard rule 4 makes safe (idempotent via client log_id); losing one
        // is not recoverable.
        var tries = 0;
        // R669: before parking leftovers for the next drain, ask whether the server REFUSED any of
        // them. A refused id is EVICTED (qDel) and announced on a card; only rows neither appended
        // nor refused stay queued and report sync_unconfirmed — so one bad row can no longer hold a
        // permanent pending chip or spam the ErrorLog every 4th retry.
        function giveUp(present) {
          var left = ids.filter(function (id) { return present.indexOf(id) < 0; });
          if (!left.length) { return updateBadge(); }
          return refusedLogs(left).then(function (refused) {
            var rIds = refused.map(function (x) { return x.id; });
            var park = left.filter(function (id) { return rIds.indexOf(id) < 0; });
            var fin = function () {
              // R489 (2026-09-17, the 03:11 gate: an athlete's row declared ids=32 and carried 24 — 32 full UUIDs overran reportError's
              // 900-char detail cap and the tail was cut): the list carries each id's first 8 hex chars (the ledger's own citation
              // form); syncack matches a Sessions log_id by that prefix. 32 ids = 288 chars, never cut.
              if (park.length) reportError('sync_unconfirmed', 'logs sent but not confirmed by the server', '',
                'ids=' + park.length + ' queued=' + park.map(function (id) { return String(id).slice(0, 8); }).join(','));
              park.forEach(function (id) { delete INFLIGHT[id]; });          // R1204: a row the read-back could not confirm is re-sent by the next tick (idempotent by log_id) — never held 45 s on a slow ack
              return updateBadge();                                           // parked rows retry next drain
            };
            if (!rIds.length) return fin();
            refused.forEach(function (x) { queueDropped(x.id, 'refused', String(x.reason || 'the server refused it'), x.ex); delete INFLIGHT[x.id]; });   // L381 as amended 09-15: the door is named
            return qDel(rIds).then(function () { showRefusedCard(refused); return fin(); });
          });
        }
        function confirm() {
          tries += 1;
          return ackLogs(ids).then(function (present) {
            if (present.length) {
              present.forEach(function (id) { delete INFLIGHT[id]; });
              return qDel(present).then(function () {
                if (present.length === ids.length) { return updateBadge(); }
                if (tries >= 4 || ackTimedOut) return giveUp(present);
                return new Promise(function (r) { setTimeout(r, 2000); }).then(confirm);
              });
            }
            if (tries >= 4 || ackTimedOut) return giveUp([]);   // R1077: a read-back past its deadline ends the cycle; the rows retry next drain
            return new Promise(function (r) { setTimeout(r, 2000); }).then(confirm);
          });
        }
        // R1607 — THE CUT. The send's own answer evicts what landed and announces what was refused, and
        // only the ids it could NOT resolve reach logack/logrefused. When it resolves them all, this
        // drain cycle makes ONE round trip instead of 2-6, and the Finish tap is 4 trips instead of 5-9.
        var own = ownVerdict(ans, ids);
        if (own) {
          var exOf = {};
          rows.forEach(function (r) { if (r && r.log_id) exOf[r.log_id] = r.exercise || ''; });
          own.refused.forEach(function (x) { x.ex = exOf[x.id] || ''; });   // the phone knows the lift; logrefused reads it back off the ErrorLog extra
          own.present.forEach(function (id) { delete INFLIGHT[id]; });
          own.refused.forEach(function (x) { queueDropped(x.id, 'refused', String(x.reason || 'the server refused it'), x.ex); delete INFLIGHT[x.id]; });   // L381 as amended 09-15: the door is named
          var gone = own.present.concat(own.refused.map(function (x) { return x.id; }));
          (gone.length ? qDel(gone) : Promise.resolve()).then(function () {
            if (own.refused.length) showRefusedCard(own.refused);
            if (!own.left.length) return updateBadge();   // nothing left to ask: no logack, no logrefused
            ids = own.left;   // the read-backs below ask ONLY about what the answer did not settle
            return confirm();
          }).catch(function () {});   // detached (R1204), same as the read-back path below
          return;
        }
        confirm().catch(function () {});   // detached (R1204)
        return;
      // K4-WEDGELOOP (2026-10-20): a dead send must not un-mark a live one. The wedge above pre-empts the orderly
      // abort path by 1.9 s / 0.3 s and re-sends the batch with fresh marks; this `.catch` then resolved for the
      // STALE POST and erased them, and the next drain found the rows unmarked and sent them a THIRD time (the wire:
      // `23:42:48=2.3s 23:42:51=1.8s`, two _handleLog_ executions 3 s apart, each taking the Sessions write lock).
      // `ids` is also reassigned to `own.left` on the read-back path above, so it is not this cycle's capture either.
      // A mark is removed ONLY when it is still the one this cycle wrote - a genuinely failed send still clears its
      // own and is re-sent on the next drain (R1204 (2) intact). Reversing line: delete unconditionally over `ids`.
      }).catch(function () { Object.keys(myMarks).forEach(function (id) { if (INFLIGHT[id] === myMarks[id]) delete INFLIGHT[id]; }); done(); });
    }).catch(function () { done(); });
  }
  // mkLog returns null once the athlete has left the workout; a null must never reach the queue.
  function logRows(rows) { rows = (rows || []).filter(Boolean); if (!rows.length) return; REGEN_LOGS_SINCE_OPEN += rows.length; Promise.all(rows.map(qAdd)).then(updateBadge).then(scheduleDrain); }   // R1204 (1): a burst of checks rides one POST   // R1078: the count the late-card guard reads
  window.addEventListener('online', drain);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) drain(); });
  setInterval(function () { if (navigator.onLine) drain(); }, 15000);
  setInterval(updateBadge, 5000);   // R1204 (3): the chip names a set that has waited 20 s — offline too, where no drain runs to refresh it

  // ---- one ROLLING timer per complex: starts on the first A-side set, auto-restarts each round
  //      (rolls through all sets in succession), until the athlete pauses. ----
  // D301 (Phil 2026-11-14): a timed Work set's interval is fractional (his 5.7 s + rest = 109.7 s), and s % 60 = 49.7 sliced
  // to ".7" printed "1:.7". Whole seconds first: m:ss (1:49). Reversing line: drop the `s = Math.floor(...)` statement.
  function fmt(s) { s = Math.floor(Number(s) || 0); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
    // --- rest-timer alert: a chime + vibrate + a half-screen banner when the interval rolls over ---
    //
    // THE CUE IS A MEDIA ELEMENT FIRST, WEBAUDIO ONLY AS A FALLBACK — REINSTATED BY DEVICE
    // MEASUREMENT (Phil 2026-08-26, R606 slice 1 REVERT). The r606a oscillator+'transient' build was
    // measured SILENT on his real device in BOTH silent-switch states — the spec's own acceptance
    // failed, and his ruling reverted it the same morning: "the beep is the product (a kid mid-set
    // must hear the expiry, silent switch or not); interrupting music is an ACCEPTED cost, my word,
    // recorded." The 08-1x reasoning below proved itself on his phone and supersedes back. A
    // music-ducking cue gets ONE bounded offline retry later, below the fold, only if it can be
    // proven on HIS device without ever risking the beep — otherwise it dies as a nicety.
    // Two things make the cue audible, both needed:
    //   1. `navigator.audioSession.type = 'playback'` (Safari 16.4+) — declares this page's audio as
    //      playback rather than ambient, so it sounds with the ringer off.
    //   2. an <audio> element carrying a real clip — media playback, not synthesis, is what the audio
    //      session category applies to.
    // The clip is generated here as a WAV rather than shipped as a file: no second upload to forget
    // (rule 11), and nothing to 404 on a phone that cached an older build.
    var _ac = null, _cueEl = null, _cueUrl = null, _cuePrimed = false;
    function _cueWavUrl() {
      // three rising notes, ~0.48s total — under the 700ms repeat below, so pulses never overlap
      var sr = 22050, notes = [[880, 0.13], [1174.7, 0.13], [1568, 0.22]], total = 0, i;
      for (i = 0; i < notes.length; i++) total += Math.round(notes[i][1] * sr);
      var buf = new ArrayBuffer(44 + total * 2), v = new DataView(buf), o = 0;
      function s(str) { for (var k = 0; k < str.length; k++) v.setUint8(o++, str.charCodeAt(k)); }
      function u32(n) { v.setUint32(o, n, true); o += 4; }
      function u16(n) { v.setUint16(o, n, true); o += 2; }
      s('RIFF'); u32(36 + total * 2); s('WAVE'); s('fmt '); u32(16); u16(1); u16(1);
      u32(sr); u32(sr * 2); u16(2); u16(16); s('data'); u32(total * 2);
      var t = 0;
      for (i = 0; i < notes.length; i++) {
        var f = notes[i][0], n = Math.round(notes[i][1] * sr);
        for (var j = 0; j < n; j++) {
          var env = Math.min(1, j / 200) * Math.pow(1 - j / n, 1.6);   // fast attack, decaying tail
          var samp = Math.sin(2 * Math.PI * f * (j / sr)) * env * 0.9;
          v.setInt16(44 + (t++) * 2, Math.max(-1, Math.min(1, samp)) * 32767, true);
        }
      }
      return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    }
    // Called from the taps that begin work — opening the session, starting a timer, starting a hold.
    // iOS only unlocks audio inside a gesture, and the interval that needs the cue expires minutes
    // later with no gesture anywhere near it.
    function primeAudio() {
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
      // an athlete 2026-09-12 10:48, mid-session: iOS refused the audio device ("Failed to start the audio device") and the
      // unhandled promise landed in her ErrorLog as a rule-25 P0. It is a phone capability limit, not an app fault: the
      // chime cannot play on that open; nothing else is affected. Caught here, reported once as `audio_unavailable` (a
      // benign kind on the KIDS line), never an unhandled rejection.
      try { _ac = _ac || new (window.AudioContext || window.webkitAudioContext)(); if (_ac.state === 'suspended') { var _pr = _ac.resume(); if (_pr && _pr.catch) _pr.catch(function (eA) { try { reportError('audio_unavailable', String((eA && eA.message) || eA || 'resume refused'), 'primeAudio', ''); } catch (eQ) {} }); } } catch (e) {}
      try {
        if (!_cueEl) {
          _cueEl = document.createElement('audio');
          _cueEl.preload = 'auto';
          _cueEl.setAttribute('playsinline', '');
          _cueEl.src = _cueUrl || (_cueUrl = _cueWavUrl());
          _cueEl.load();
        }
        if (!_cuePrimed) {                     // unlock it under the gesture: play muted, then rewind
          // L194 — PRIMING MUST NEVER BE AUDIBLE (Phil 2026-08-16: "It did a beep when I choose the
          // workout. Thought we got rid of that. The audio was only for the timer.") — the revert
          // KEEPS this fix, by Phil's explicit instruction ("that class must not resurrect").
          // The element STAYS MUTED here forever; `beep()` sets `muted = false` itself at the moment
          // a real cue fires — the unlock gesture is what priming is for, not sound.
          _cueEl.muted = true;
          var pr = _cueEl.play();
          var settle = function () { try { _cueEl.pause(); _cueEl.currentTime = 0; } catch (e2) {} _cuePrimed = true; };
          if (pr && pr.then) pr.then(settle, function () { _cuePrimed = true; });
          else settle();
        }
      } catch (e) {}
    }
    function beep() {
      if (typeof tclipHushed === 'function' && tclipHushed()) { if (navigator.vibrate) { try { navigator.vibrate([200, 80, 200]); } catch (eV) {} } return; }   // P3-TIMERS 4B: a clip is saying this cue
      var fired = false;
      try {
        if (!_cueEl) primeAudio();
        if (_cueEl) {
          try { _cueEl.currentTime = 0; } catch (eT) {}
          _cueEl.muted = false;
          var pr = _cueEl.play();
          fired = true;
          if (pr && pr.catch) pr.catch(function () { _waBeep(); });   // blocked -> synth, never silence
        }
      } catch (e) {}
      if (!fired) _waBeep();
      if (navigator.vibrate) { try { navigator.vibrate([200, 80, 200]); } catch (e) {} }
    }
    function _waBeep() {
      try {
        if (!_ac) primeAudio();
        if (!_ac) return;
        if (_ac.state === 'suspended') { try { _ac.resume().then(function () { _tone(); }).catch(function () { try { _tone(); } catch (eT) {} }); } catch (eR) { _tone(); } }
        else _tone();
      } catch (e) {}
    }
    function _tone() {
      try {
        var o = _ac.createOscillator(), g = _ac.createGain();
        o.type = 'sine'; o.frequency.value = 880; o.connect(g); g.connect(_ac.destination);
        g.gain.setValueAtTime(0.0001, _ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.35, _ac.currentTime + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, _ac.currentTime + 0.45);
        o.start(); o.stop(_ac.currentTime + 0.45);
      } catch (e) {}
    }
    function tickCue() {                       // F37: a short tick, not the buzzer (higher, 60 ms, one short buzz)
      try {
        if (!_ac) primeAudio();
        if (_ac) {
          if (_ac.state === 'suspended') { try { _ac.resume(); } catch (eR) {} }
          var o = _ac.createOscillator(), g = _ac.createGain();
          o.type = 'square'; o.frequency.value = 1760; o.connect(g); g.connect(_ac.destination);
          g.gain.setValueAtTime(0.0001, _ac.currentTime);
          g.gain.exponentialRampToValueAtTime(0.2, _ac.currentTime + 0.005);
          g.gain.exponentialRampToValueAtTime(0.0001, _ac.currentTime + 0.06);
          o.start(); o.stop(_ac.currentTime + 0.06);
        }
      } catch (e) {}
      if (navigator.vibrate) { try { navigator.vibrate(30); } catch (e) {} }
    }
    // Phase banner. `sticky` = stays until the athlete taps it (the cue of last resort: the chime
    // above now survives the iOS ringer switch, but nothing survives a phone in a pocket). A
    // banner that vanishes in 1.7s is missed if you glanced away; a persistent one can't be. Auto
    // (non-sticky) is kept for fast conditioning WORK<->REST flips where a tap-to-clear would nag.
    var _talert = null;
    // MINI TOAST — for cues the athlete is already looking at (the button re-armed, the field
    // flashed). Phil 2026-08-05 on the banner version: "giant blocks that take up the whole
    // screen... way too big." A pill near the top, gone in ~2s; the chime/vibrate still fires.
    var _mini = null;
    function miniToast(text) {
      try {
        if (_mini) _mini.remove();
        _mini = el('div', 'mini-toast', text);
        document.body.appendChild(_mini);
        setTimeout(function () { if (_mini) { _mini.remove(); _mini = null; } }, 2000);
      } catch (e) {}
    }
    // Phil 2026-07-18, on a real phone: "I can't get rid of it. When I click on Go, tap to dismiss, or
    // go to the next step, or anywhere, it just stays frozen. Unless that goes, the app won't go away."
    //
    // The cause: `.talert` carried `pointer-events: none` so the whole overlay ignored taps — the
    // sticky variant's own click handler could never fire, and sticky means no timeout, so it sat
    // there permanently over the workout. Now the cue is a real BUTTON that takes the tap, plus a
    // hard auto-dismiss so this can never wedge the app again whatever else breaks.
    // Phil: "Next set and go: all you need is a button. I don't know why we have tap to dismiss."
    function timerAlert(big, sub, cls, sticky) {
      if (_talert) { _talert.remove(); _talert = null; }
      var ov = el('div', 'talert' + (cls ? ' ' + cls : '') + (sticky ? ' sticky' : ''));
      var btn = sticky ? el('button', 'talert-big') : el('div', 'talert-big');
      if (sticky) btn.type = 'button';
      btn.textContent = big || 'Rest done';
      ov.appendChild(btn);
      if (!sticky) ov.appendChild(el('div', 'talert-sub', sub || 'next set — go'));
      document.body.appendChild(ov);
      requestAnimationFrame(function () { ov.classList.add('show'); });
      var gone = false;
      function clear() {
        if (gone) return; gone = true;
        ov.classList.remove('show');
        setTimeout(function () { if (ov.parentNode) ov.remove(); }, 300);
        if (_talert === ov) _talert = null;
      }
      if (sticky) {
        _talert = ov;
        btn.addEventListener('click', clear);
        ov.addEventListener('click', clear);          // tapping anywhere on the cue also clears it
        setTimeout(clear, 12000);                     // BACKSTOP: a cue must never outlive the set
        var pulses = 0, pv = setInterval(function () { if (++pulses >= 3 || !ov.parentNode) { clearInterval(pv); return; } beep(); }, 700);
      } else {
        setTimeout(clear, 1700);
      }
    }
  // ==== P3-TIMERS — THE TIMER PACK, Phil's 12-05 picks 4B, 5A, 6A (GRADER 12-08 07:53 row 492). HELD OFF EVERY PHONE until his
  // 390px shots pass (REFUSALS row 27): one flag per pick, all false. With all three false nothing in this block runs and the
  // bar's text is what it was. The page: qa/for-phil/P3-TIMERS.md. The walk: qa/walks/p3-timers.mjs.
  //   4B  TIMER_CLIPS_ON — a chime when a complex's clock starts; a spoken "three, two, one, go" over the last 3 s of a rest
  //       that leads into another set (and of the between-complex countdown); a buzzer when the complex's clock ends. Recorded
  //       clips through a media element, never speechSynthesis. The chime and the buzzer are WAVs built here (as the rest cue
  //       is); the voice is pwa/clip-*.m4a, PLACEHOLDERS made with macOS `say` that a person's recording replaces. While a clip
  //       says a cue, beep() only vibrates. A clip that will not play (missing file, refused) falls back to the beep.
  //   5A  TIMER_BAR_C_SET_ON — the pinned bar reads "C1 · Set 2" and the clock; a "/N" count never reaches it.
  //   6A  LIMITS_TEMPO_VOICE_ON — a Limits lift (payload tier_class LimUE or LimLE, the Exercise Library's Tier Class) that
  //       opens its round speaks its tempo for each target rep: "three, two, one" (3 s down), "hold, hold, hold" (3 s),
  //       "three, two, one" (3 s up). It starts when the round's clock starts and stops at the next set, a skip, a back tap,
  //       a pause or the end.
  // Reversing line: delete this block and every `typeof tclip`/`typeof tbarSetText` call site (grep tclip).
  var TIMER_CLIPS_ON = false;
  var TIMER_BAR_C_SET_ON = false;
  var LIMITS_TEMPO_VOICE_ON = false;
  var TCLIP = { el: {}, hushUntil: 0, plan: {}, tempoT: null };
  var TCLIP_FILE = { 'count-321-go': 'clip-count-321-go.m4a', 'count-321': 'clip-count-321.m4a', 'hold-x3': 'clip-hold-x3.m4a' };
  var TCLIP_COUNT_HUSH_MS = 5600, TCLIP_END_HUSH_MS = 2400, TEMPO_STEP_MS = 3000, TEMPO_AFTER_CHIME_MS = 1000, TEMPO_AFTER_GO_MS = 600;
  function _tclipSynth(kind) {                 // the chime (two bright notes) or the buzzer (two low squares beating), as a WAV
    var sr = 22050, buzz = kind === 'buzzer', notes = buzz ? [[196, 0.8]] : [[1046.5, 0.16], [1568, 0.6]], total = 0, i, j;
    for (i = 0; i < notes.length; i++) total += Math.round(notes[i][1] * sr);
    var buf = new ArrayBuffer(44 + total * 2), v = new DataView(buf), o = 0, t = 0;
    function s(str) { for (var k = 0; k < str.length; k++) v.setUint8(o++, str.charCodeAt(k)); }
    function u32(n) { v.setUint32(o, n, true); o += 4; }
    function u16(n) { v.setUint16(o, n, true); o += 2; }
    s('RIFF'); u32(36 + total * 2); s('WAVE'); s('fmt '); u32(16); u16(1); u16(1);
    u32(sr); u32(sr * 2); u16(2); u16(16); s('data'); u32(total * 2);
    for (i = 0; i < notes.length; i++) {
      var f = notes[i][0], n = Math.round(notes[i][1] * sr);
      for (j = 0; j < n; j++) {
        var x = j / sr, smp;
        if (buzz) smp = (Math.sin(2 * Math.PI * f * x) > 0 ? 0.3 : -0.3) + (Math.sin(2 * Math.PI * f * 1.06 * x) > 0 ? 0.3 : -0.3), smp *= Math.min(1, j / 100) * Math.min(1, (n - j) / 600);
        else smp = Math.sin(2 * Math.PI * f * x) * 0.85 * Math.min(1, j / 120) * Math.pow(1 - j / n, 2.2);
        v.setInt16(44 + (t++) * 2, Math.max(-1, Math.min(1, smp)) * 32767, true);
      }
    }
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }
  function _tclipEl(name) {
    var a = TCLIP.el[name]; if (a) return a;
    a = document.createElement('audio'); a.preload = 'auto'; a.setAttribute('playsinline', ''); a.setAttribute('data-clip', name);
    a.src = TCLIP_FILE[name] || _tclipSynth(name);
    try { a.load(); } catch (e) {}
    return (TCLIP.el[name] = a);
  }
  function tclipPrime() {                      // under the tap that starts the clock (iOS unlocks media only in a gesture); muted, never heard (L194)
    var want = [];
    if (TIMER_CLIPS_ON) want.push('chime', 'count-321-go', 'buzzer');
    if (LIMITS_TEMPO_VOICE_ON) want.push('count-321', 'hold-x3');
    want.forEach(function (n) {
      var a = _tclipEl(n); if (a._primed) return; a._primed = true;
      try {
        a.muted = true;
        var p = a.play(), settle = function () { try { if (a.muted) { a.pause(); a.currentTime = 0; } } catch (e) {} };
        if (p && p.then) p.then(settle, function () {}); else settle();
      } catch (e) {}
    });
  }
  function tclipHushed() { return Date.now() < TCLIP.hushUntil; }
  function tclipPlay(name, hushMs) {
    var a = _tclipEl(name), fail = function () { TCLIP.hushUntil = 0; beep(); };   // never silence: a clip that cannot play is a beep
    if (hushMs) TCLIP.hushUntil = Date.now() + hushMs;
    try { a.currentTime = 0; } catch (e) {}
    a.muted = false;
    try { var p = a.play(); if (p && p.catch) p.catch(fail); } catch (e) { fail(); }
  }
  function tclipCut() {                        // the athlete moved the clock: a countdown in mid-word stops, the beep is hers again
    TCLIP.hushUntil = 0;
    var a = TCLIP.el['count-321-go']; if (a) { try { a.pause(); } catch (e) {} }
  }
  function tclipCountdown(owner, mark, left) { // 4B: once per countdown, at its 3 s mark ("go" lands on 0)
    if (!TIMER_CLIPS_ON || left !== 3 || owner._tclipSaid === mark) return;
    owner._tclipSaid = mark; tclipPlay('count-321-go', TCLIP_COUNT_HUSH_MS);
  }
  function tclipEnd() {                        // 4B: the complex's clock ran out
    tempoStop();
    if (TIMER_CLIPS_ON) tclipPlay('buzzer', TCLIP_END_HUSH_MS);
  }
  function tempoStop() {
    if (TCLIP.tempoT) { clearTimeout(TCLIP.tempoT); TCLIP.tempoT = null; }
    ['count-321', 'hold-x3'].forEach(function (n) { var a = TCLIP.el[n]; if (a) { try { a.pause(); } catch (e) {} } });
  }
  function tempoStart(key, idx, delayMs) {     // 6A: per rep, down 3-2-1 / hold x3 / up 3-2-1, every step on the wall clock
    var reps = (TCLIP.plan[key] || [])[idx] || 0; if (!(reps > 0)) return;
    var t0 = Date.now() + (delayMs || 0), steps = ['count-321', 'hold-x3', 'count-321'], k = 0, n = reps * steps.length;
    (function next() {
      if (k >= n) { TCLIP.tempoT = null; return; }
      TCLIP.tempoT = setTimeout(function () { tclipPlay(steps[k % steps.length]); k++; next(); }, Math.max(0, t0 + k * TEMPO_STEP_MS - Date.now()));
    })();
  }
  // how: 'start' (the clock starts) · 'roll' (the next set's clock took over) · 'tap' (skip or back) · 'stop' (pause, stop, skipped out)
  function tclipRound(key, idx, how) {
    if (!TIMER_CLIPS_ON && !LIMITS_TEMPO_VOICE_ON) return;
    tempoStop();
    if (how === 'stop' || how === 'tap') tclipCut();
    if (how === 'stop') return;
    if (how === 'start') { tclipPrime(); if (TIMER_CLIPS_ON) tclipPlay('chime'); }
    if (LIMITS_TEMPO_VOICE_ON) tempoStart(key, idx, !TIMER_CLIPS_ON ? 0 : how === 'start' ? TEMPO_AFTER_CHIME_MS : how === 'roll' ? TEMPO_AFTER_GO_MS : 0);
  }
  // 6A's rule, read off the payload: round q's opening lift is the first exercise (payload order: A, B1, B2) holding a set in
  // round q; it speaks when its tier_class starts "Lim", the set asks for reps (not a hold or a duration) and it is not skipped.
  function tclipPlanSlot(key, slot) {
    if (!LIMITS_TEMPO_VOICE_ON) return;
    var ex = (slot && slot.exercises) || [], rounds = [], maxX = 0, q, i;
    ex.forEach(function (e) { var m = (e.round_offset || 0) + ((e.sets || []).length); if (m > maxX) maxX = m; });
    for (q = 0; q < maxX; q++) {
      var first = null, set = null;
      for (i = 0; i < ex.length && !first; i++) { var off = ex[i].round_offset || 0, st0 = q >= off ? (ex[i].sets || [])[q - off] : null; if (st0) { first = ex[i]; set = st0; } }
      var lim = first && /^Lim/.test(String(first.tier_class || '')) && !first.skipped && !(first.skipped_sets && first.skipped_sets[String(set.set_no)]);
      rounds.push(lim && !(set.hold_s > 0) && !(set.duration_s > 0) && Number(set.target_reps) > 0 ? Number(set.target_reps) : 0);
    }
    TCLIP.plan[key] = rounds;
  }
  function tbarSetText(label, roundLabel) {    // 5A: "C1 · Set 2"; flag off: "Complex 1 · Set 2", as before
    var l = label || 'Complex', r = roundLabel || '';
    if (TIMER_BAR_C_SET_ON) { var m = /^Complex\s+(\d+)$/.exec(l); if (m) l = 'C' + m[1]; r = String(r).replace(/\s*\/\s*\d+/g, ''); }
    return l + (r ? ' · ' + r : '');
  }
  // ==== end P3-TIMERS ====
  // `intervals` is one rest per ROUND — a paired round costs more than a round with a single lift
  // (Deadlift + Step Down = 5:00, Deadlift alone = 3:00). The timer rolls THROUGH that sequence
  // rather than repeating one number, which is what made a solo work round charge paired rest.
  // ---- rule 5: the running timer holds ONE fixed position ----
  // The slot header scrolls away as soon as you're two sets down, so the countdown was only findable,
  // not glanceable. Phil: "ideally timer stays in view since user might need to scroll but still is in
  // same complex. one timer can only run at a time i guess though" — that last clause is what makes a
  // single pinned bar correct rather than ambiguous: starting a timer stops any other, so the bar
  // never has to answer "which complex is this?".
  var TBAR = null, ACTIVE_TIMER = null;
  try { window.BP_timerRunning = function () { return !!(ACTIVE_TIMER && ACTIVE_TIMER.running && ACTIVE_TIMER.running()); }; } catch (eTS) {}   // j57 seam (R1208): is a complex timer counting?
  function tbar() {
    if (!TBAR) {
      TBAR = el('div', 'tbar'); TBAR.hidden = true;
      TBAR._l = el('span', 'tb-l'); TBAR._v = el('span', 'tb-v');
      TBAR._b = el('button', 'tb-b', '⏮'); TBAR._b.type = 'button'; TBAR._b.title = 'Back to the previous set';
      TBAR._p = el('button', 'tb-p', '⏸'); TBAR._p.type = 'button'; TBAR._p.title = 'Pause';
      TBAR._s = el('button', 'tb-s', '⏭'); TBAR._s.type = 'button'; TBAR._s.title = 'Skip to the next set';
      // A21 ANSWERED B (Phil, 2026-10-15): "put the back glyph on the LEFT of the label instead."
      // So the ⏮ LEADS the bar and the label starts after it; ⏸ and ⏭ keep the right edge they
      // have held since R606. The handler pair below is unchanged — only the side moved.
      //
      // R1617 — A26 ANSWERED `pass` (Phil, 2026-10-16): ship B as shot. The one-line gate
      // `BACK_GLYPH_ON` that R1592 put here on 2026-10-15 existed for exactly one reason — to hold
      // an UNAPPROVED control off a kid's phone while `ship-pwa.sh` kept copying pwa/app.js WHOLE —
      // and that reason is spent, so the gate is gone rather than left behind as a dead `true`
      // branch. The ⏮ is now a plain child of the bar and it LEADS it: A21 B, verbatim.
      TBAR.appendChild(TBAR._b); TBAR.appendChild(TBAR._l); TBAR.appendChild(TBAR._v); TBAR.appendChild(TBAR._p); TBAR.appendChild(TBAR._s);
      TBAR._p.addEventListener('click', function () { if (ACTIVE_TIMER) ACTIVE_TIMER.toggle(); });
      // D2 (Phil RESET 10-13): "Timer back button: one tap goes to the previous set, never two."
      // R1589: the ⏮ is the ⏭'s mirror and it is refused in exactly one state. A running
      // between-complex transition owns the bar, and ACTIVE_TIMER underneath it is the FINISHED
      // previous complex (R850) — stepping that timer's idx would walk the athlete back INSIDE the
      // complex she already left, two sets from where the bar says she is. The transition itself has
      // no previous set to return to, so the tap moves nothing rather than guessing.
      TBAR._b.addEventListener('click', function () {
        if (TRANS_SKIP) return;
        if (ACTIVE_TIMER && ACTIVE_TIMER.back) ACTIVE_TIMER.back();
      });
      TBAR._s.addEventListener('click', function () {
        // R850: a running between-complex transition owns the ⏭ — ACTIVE_TIMER during a transition
        // is the FINISHED previous complex (held for its "complex done" cue), whose skip() no-ops.
        if (TRANS_SKIP) { TRANS_SKIP(); return; }
        if (ACTIVE_TIMER) ACTIVE_TIMER.skip();
      });
      document.body.appendChild(TBAR);
    }
    return TBAR;
  }
  var TIMER_SID = null;        // which session the running timer belongs to
  // A re-render must not kill a RUNNING rest timer. render() runs again on every post-log refresh, so
  // the old unconditional stop meant: start a 3:00 rest, log the round, and the refresh silently
  // stopped the countdown and hid the bar mid-count — the athlete stands there waiting on a timer that
  // died 2 seconds in. Rule 5 says the timer stays in view; it also has to stay ALIVE. Switching to a
  // different session still clears it, because that rest belongs to the workout you left.
  function clearTimerBar(sid) {
    if (ACTIVE_TIMER && ACTIVE_TIMER.running() && sid && sid === TIMER_SID) return;
    if (ACTIVE_TIMER) ACTIVE_TIMER.stop();
    ACTIVE_TIMER = null; TIMER_SID = null;
    if (TBAR) TBAR.hidden = true;
    document.body.classList.remove('has-tbar');
  }

  // R606 slices 2-3 — THE WORKOUT CHAIN (Phil's corrected UI ruling 2026-08-28). One "Begin
  // Workout" tap runs the whole session unattended: each slot's own timer, then a transition
  // countdown between complexes (the R606-s5 law: gap = MAX(Thresholds complex_switch, trailing
  // rest of the outgoing complex's final set) — the trailing rest has already elapsed inside the
  // outgoing timer, so the transition adds only the EXCESS; warm-up slots never take one). Chain
  // state survives re-renders (module scope, session-checked); render() rebuilds the slot list.
  // A manual "Start Complex" mid-chain never breaks it: advance keys off whichever timer finishes
  // while the chain is on, and a manual start only cancels the pending transition it supersedes.
  var CHAIN = { on: false, sid: null, list: [], switchS: 0, transT: null };
  // RESTORED 2026-10-22 (Phil: "A39 no: restore the Begin Workout button exactly as it was before A22. D28 stands."
  // 10-19 12:41Z; "Begin Workout button is still not on the phone 10-21. Deploy today" 10-21; "on the phone today"
  // 10-22). The whole chain above and below is c820e219 reversed, hunk for hunk, except A26's back glyph and the
  // stamp. The one addition is markBegin: the freeze's first mark fires from the first timer start as well as from
  // the Begin tap, so REFUSALS row 11 holds for a kid who never taps Begin. Reversing line: git revert this commit.
  function markBegin(sid) {
    if (!sid) return;
    try { reportError('event_begin', 'Begin ' + sid, 'tstart', '', false); } catch (eBegin) {}
  }
  // R850 (Phil 2026-09-03, an athlete 09-02): EVERY TRANSITION IS SKIPPABLE — the 2:30 between-complex
  // countdown fired correctly but could not be skipped to keep moving (the bar's ⏭ was wired only
  // to ACTIVE_TIMER, which during a transition is the FINISHED previous timer whose skip() no-ops).
  // TRANS_SKIP is the transition's own skip hook: armed while a transition counts, cleared with it.
  var TRANS_SKIP = null;
  function chainCancelTransition() { if (CHAIN.transT) { clearTimeout(CHAIN.transT); CHAIN.transT = null; } TRANS_SKIP = null; }
  function chainStop() { CHAIN.on = false; chainCancelTransition(); releaseWake(); chainForget(); }
  // R685 (Phil's 2026-08-29 session): CHAIN.on was in-memory only, so an iOS memory-kill reload
  // silently ended the chain and every gap became trailing-rest-only with no tell. The running
  // chain now persists (localStorage — sessionStorage dies with the killed process, the exact
  // event this survives) and render() re-adopts it for the same session within 3 hours. Only the
  // ON/OFF state persists: the running slot timer is honestly gone after a reload; the athlete
  // restarts the current complex and every advance chains again from there.
  var CHAIN_PERSIST_MS = 3 * 60 * 60 * 1000;
  function chainRemember() { try { localStorage.setItem('bp_chain_on', CHAIN.sid + '|' + Date.now()); } catch (e) {} }
  function chainForget() { try { localStorage.removeItem('bp_chain_on'); } catch (e) {} }
  function chainRecall(sid) {
    try {
      var v = localStorage.getItem('bp_chain_on'); if (!v) return false;
      var p = v.split('|');
      if (p[0] !== String(sid)) return false;
      if (Date.now() - Number(p[1] || 0) > CHAIN_PERSIST_MS) { chainForget(); return false; }
      return true;
    } catch (e) { return false; }
  }
  // Screen Wake Lock while the chain runs: an unattended chain on a locked phone would suspend its
  // timers (they self-correct on wake — st.end is wall-clock — but the cue would fire late, which
  // is the one thing a rest timer must not do). Progressive: absent API = silently none.
  var WAKE = null;
  function requestWake() { try { if (navigator.wakeLock && !WAKE) navigator.wakeLock.request('screen').then(function (w) { WAKE = w; w.addEventListener('release', function () { WAKE = null; }); }).catch(function () {}); } catch (e) {} }
  function releaseWake() { try { if (WAKE) { WAKE.release().catch(function () {}); WAKE = null; } } catch (e) {} }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && CHAIN.on) requestWake(); });
  function chainTransition(gapS, next) {
    chainCancelTransition();
    var end = Date.now() + gapS * 1000;
    // R850: arm the skip AFTER the cancel above (which clears any prior hook). Skipping cancels the
    // pending tick first, so the transition can never re-fire behind the started block.
    TRANS_SKIP = function () {
      if (!CHAIN.transT) return;                     // stale hook (superseded/stopped): never double-start
      chainCancelTransition();
      if (typeof tclipCut === 'function') tclipCut();   // P3-TIMERS: a skipped countdown stops mid-word
      beep(); timerAlert('Next complex', 'go', '', true);
      next.start();
    };
    (function tickT() {
      if (!CHAIN.on) { TRANS_SKIP = null; return; }
      var left = Math.max(0, Math.round((end - Date.now()) / 1000));
      var b = tbar(); b.hidden = false; document.body.classList.add('has-tbar');
      b._l.textContent = 'Next complex'; b._v.textContent = 'in ' + fmt(left); b._p.hidden = true;
      b._s.hidden = false;                           // R850: the same ⏭ affordance the rest timer has
      if (typeof tclipCountdown === 'function') tclipCountdown(CHAIN, end, left);   // P3-TIMERS 4B
      if (left <= 0) { CHAIN.transT = null; TRANS_SKIP = null; beep(); timerAlert('Next complex', 'go', '', true); next.start(); return; }
      CHAIN.transT = setTimeout(tickT, 250);
    })();
  }
  function chainAdvance(key) {
    if (!CHAIN.on) return;
    if (!SESSION || CHAIN.sid !== (SESSION.session_id || SESSION.date)) return;
    var i = -1;
    for (var x = 0; x < CHAIN.list.length; x++) if (CHAIN.list[x].key === key) { i = x; break; }
    if (i < 0) return;                                            // a timer outside the chain's list
    var next = CHAIN.list[i + 1];
    if (!next) { chainStop(); timerAlert('Workout done', 'all complexes run', '', true); return; }
    // L301 (Phil 2026-08-29): the transition is the FULL complex_switch_min cell, ADDED per
    // boundary — the excess-over-trailing reading is DEAD (the server's own reversing-line note
    // names the old expression here as the thing that must never return). L311 (Phil 2026-08-30,
    // "5 blocks = 4 transitions"): every rendered block takes one, warm-up blocks included — the
    // isComp gate was the same dead 08-28 reading. Phil's 08-31 session convicted all three faces
    // live: WUp1→Comp1 nothing, Comp1→Comp2 15s (150−135 excess), Comp2→Comp3 nothing (150−150).
    var gap = (CHAIN.switchS || 0);

    if (gap > 0) chainTransition(gap, next); else next.start();
  }
  function makeTimer(node, pauseBtn, intervals, label, roundsOf, key) {
    var seq = (intervals && intervals.length) ? intervals.slice() : [120];
    var idx = 0;
    // Which round's rest is currently running — idx walks the interval sequence, and the round titles
    // are in the same order, so the label follows the countdown without extra bookkeeping.
    var roundLabel = (roundsOf && roundsOf[0]) || '';
    var interval = seq[0];
    var st = { running: false, paused: false, end: 0, rem: interval, t: null };
    var api;
    function pub(txt) {            // mirror this timer into the pinned bar (rule 5)
      if (ACTIVE_TIMER !== api) return;
      var b = tbar(); b.hidden = false;
      // Phil: "The timer shows complex one. It should show complex one in the set it's on, also in
      // that bottom footer." The countdown is between-set rest, so the set is the half that tells you
      // where you are; the complex alone does not.
      b._l.textContent = (typeof tbarSetText === 'function') ? tbarSetText(label, roundLabel) : (label || 'Complex') + (roundLabel ? ' · ' + roundLabel : '');
      b._v.textContent = txt;
      b._p.hidden = !st.running;
      if (b._b) b._b.hidden = !st.running;     // R1589: ⏮ is live only while a set's rest is counting
      b._p.textContent = st.paused ? '▶' : '⏸';
      document.body.classList.add('has-tbar');
    }
    // A finished complex holds its last cue then gives the space back — but that "give it back" is a
    // DELAYED unpub, and a timer restarted inside that window used to be killed by the stale one:
    // the bar went hidden while a countdown was still running, breaking rule 5 (the timer stays in
    // view). Found by j1, not by Phil. The pending unpub is now cancellable, and unpub refuses to
    // hide a bar whose timer is live.
    var unpubT = null;
    function cancelUnpub() { if (unpubT) { clearTimeout(unpubT); unpubT = null; } }
    function laterUnpub(ms) { cancelUnpub(); unpubT = setTimeout(function () { unpubT = null; unpub(); }, ms); }
    function unpub() {
      if (ACTIVE_TIMER !== api) return;
      if (st.running) return;              // never blank the bar out from under a live countdown
      ACTIVE_TIMER = null;
      if (TBAR) TBAR.hidden = true;
      document.body.classList.remove('has-tbar');
    }
    function tick() {
      var left = Math.max(0, Math.round((st.end - Date.now()) / 1000));
      if (idx < seq.length - 1 && typeof tclipCountdown === 'function') tclipCountdown(st, st.end, left);   // P3-TIMERS 4B
      if (left <= 0) {
        // The complex is OVER once the last round's rest has elapsed. A 1-round slot (a single carry)
        // announcing "next round" is announcing a round that does not exist.
        if (idx >= seq.length - 1) {
          clearTimeout(st.t); st.running = false; st.t = null;
          node.textContent = 'complex done'; pauseBtn.hidden = true;
          pub('complex done'); laterUnpub(8000);          // hold the last cue, then give the space back
          if (typeof tclipEnd === 'function') tclipEnd();   // P3-TIMERS 4B: the buzzer (the beep below then only vibrates)
          beep(); timerAlert('Complex done', 'move on', '', true);   // sticky — the last cue must not be missed
          if (typeof chainAdvance === 'function') chainAdvance(key);   // R606: the chain rolls on
          return;
        }
        idx += 1;
        interval = seq[idx];
        roundLabel = (roundsOf && roundsOf[idx]) || roundLabel;
        if (typeof tclipRound === 'function') tclipRound(key, idx, 'roll');   // P3-TIMERS 6A
        st.end = Date.now() + interval * 1000; left = interval; node.classList.add('flash'); setTimeout(function () { node.classList.remove('flash'); }, 900); beep(); timerAlert('Next set', 'go', '', true); }
      node.textContent = 'next ' + fmt(left);
      pub('next ' + fmt(left));
      st.t = setTimeout(tick, 250);
    }
    // Phil: "If I start the complex, set one, and I finish it early and I want to start the time for
    // set two, is there a fast-forward button to go to the next complex?" There wasn't. A rolling
    // timer that can only be waited out is wrong for an athlete who finished early — and it is also
    // how he was trying to check that the interval drops when a paired lift runs out of sets.
    function skip() {
      if (!st.running) return;
      if (idx >= seq.length - 1) {                 // last round: end the complex rather than roll on
        clearTimeout(st.t); st.running = false; st.t = null;
        node.textContent = 'complex done'; pauseBtn.hidden = true;
        pub('complex done'); laterUnpub(4000);
        if (typeof tclipRound === 'function') tclipRound(key, idx, 'stop');   // P3-TIMERS: skipped out, no buzzer
        if (typeof chainAdvance === 'function') chainAdvance(key);   // R606: a skipped-out complex still chains
        return;
      }
      idx += 1;
      interval = seq[idx];
      roundLabel = (roundsOf && roundsOf[idx]) || roundLabel;
      if (typeof tclipRound === 'function') tclipRound(key, idx, 'tap');   // P3-TIMERS 6A
      st.paused = false;
      st.end = Date.now() + interval * 1000;
      clearTimeout(st.t);
      tick();
    }
    // D2 / R1589 — ONE TAP GOES TO THE PREVIOUS SET, NEVER TWO.
    // Phil's line is an acceptance test, not a symptom: before this there was no back control at all
    // (the bar held ⏸ and ⏭ only), so "never two" is the law the new control is born under.
    // It is skip()'s mirror — the SAME `idx` over the SAME `seq`, one step — and the interval it
    // lands on restarts WHOLE: an athlete taps back because she is redoing that set, not because she
    // wants the leftover of a rest she already spent.
    function back() {
      // The one clause that makes "never two" true: a stopped/finished timer never steps. During a
      // between-complex transition ACTIVE_TIMER is the finished previous complex (R850), and this is
      // what stops a tap there from landing two sets back inside it.
      if (!st.running) return;
      if (idx > 0) {                               // set 1 has nothing before it — the tap restarts its rest
        idx -= 1;
        interval = seq[idx];
        roundLabel = (roundsOf && roundsOf[idx]) || roundLabel;
      }
      if (typeof tclipRound === 'function') tclipRound(key, idx, 'tap');   // P3-TIMERS 6A
      st.paused = false;
      st.end = Date.now() + interval * 1000;
      clearTimeout(st.t);
      tick();
    }
    function toggle() {
      if (!st.running) return;
      if (st.paused) { st.paused = false; st.end = Date.now() + st.rem * 1000; pauseBtn.textContent = '⏸'; tick(); }
      else {
        st.paused = true; clearTimeout(st.t);
        if (typeof tclipRound === 'function') tclipRound(key, idx, 'stop');   // P3-TIMERS: a pause silences the clips
        st.rem = Math.max(0, Math.round((st.end - Date.now()) / 1000));
        pauseBtn.textContent = '▶'; node.textContent = 'paused ' + fmt(st.rem); pub('paused ' + fmt(st.rem));
      }
    }
    pauseBtn.addEventListener('click', toggle);
    api = {
      toggle: toggle,
      skip: skip,
      back: back,
      running: function () { return st.running; },
      // R589 — WHICH SLOT THIS TIMER BELONGS TO, so a re-render can find it again. The label is not
      // an identity: complexes are RENUMBERED as the athlete meets them (:2386), so "Complex 2" can
      // name a different slot after a re-lay. The Plan's own slot id is stable.
      key: function () { return key; },
      // R589 — A RE-RENDER MUST RE-ADOPT THIS TIMER, NOT ORPHAN IT. render() rebuilds every slot
      // header on every post-log refresh while clearTimerBar deliberately keeps a running timer
      // alive (:533) — so the live countdown kept counting into a DETACHED node and the very same
      // complex re-offered "Begin complex". One tap and the athlete was back at SET 1 with her place
      // gone. Phil, watching an athlete 2026-08-25: "forward tap killed the running complex timer."
      // Adoption rebinds the two nodes this closure paints and leaves seq/idx/end untouched — the
      // countdown never restarts, because nothing about the COUNT is rebuilt.
      adopt: function (newNode, newPause) {
        node = newNode; pauseBtn = newPause;
        newPause.addEventListener('click', toggle);
        newPause.hidden = !st.running;
        newPause.textContent = st.paused ? '▶' : '⏸';
        // Paint the state NOW rather than waiting up to 250ms for the next tick: a header that reads
        // blank after every logged set is the same "did my timer die?" the orphan itself caused.
        if (st.paused) node.textContent = 'paused ' + fmt(st.rem);
        else if (st.running) node.textContent = 'next ' + fmt(Math.max(0, Math.round((st.end - Date.now()) / 1000)));
        pub(node.textContent);
        return api;
      },
      stop: function () { clearTimeout(st.t); st.t = null; st.running = false; st.paused = false; node.textContent = ''; pauseBtn.hidden = true;
        if (typeof tclipRound === 'function') tclipRound(key, idx, 'stop'); },   // P3-TIMERS
      start: function () {
        if (st.running) return;
        // one timer at a time — this is what lets the pinned bar be unambiguous
        if (ACTIVE_TIMER && ACTIVE_TIMER !== api) ACTIVE_TIMER.stop();
        cancelUnpub();                     // a restart cancels any pending "give the space back"
        // R606: a manual start supersedes any pending between-complex transition — the chain then
        // continues from THIS slot (advance keys off whichever timer finishes), never broken.
        if (typeof chainCancelTransition === 'function') chainCancelTransition();
        if (typeof CHAIN === 'object' && CHAIN.on) requestWake();
        ACTIVE_TIMER = api; TIMER_SID = SESSION && (SESSION.session_id || SESSION.date);
        // READER FIRST (Phil 2026-10-22, item 2 / A39 no / D28): the Begin Workout button is back exactly as it stood
        // before A22, and the freeze's first mark KEEPS its second source — a kid who skips Begin and taps Start Complex
        // still marks the dynamic freeze (REFUSALS row 11). reportError dedupes per message, so Begin and the first start
        // are at most two rows and never a storm. Reversing line: delete this call and markBegin.
        if (typeof markBegin === 'function') markBegin(TIMER_SID);
        primeAudio(); st.running = true; st.end = Date.now() + interval * 1000; pauseBtn.hidden = false; tick();
        if (typeof tclipRound === 'function') tclipRound(key, idx, 'start');   // P3-TIMERS 4B chime, 6A tempo
      }
    };
    return api;
  }
  // R589 — ONE PREDICATE for "is this slot's timer already counting?", called by the render path and
  // driven verbatim by its check (`qa/harness/complex-timer.mjs`). A caller that re-derives the rule
  // drifts from the test that proves it — that is the marker-vocabulary lesson (five readers, five
  // hand-rolled lists) applied at birth instead of learned again.
  // BOTH clauses are load-bearing: the slot key alone would re-adopt a timer belonging to a DIFFERENT
  // session (clearTimerBar only spares the timer when the session matches, :533), and the session
  // alone would hand complex 3's header the countdown running in complex 2.
  function liveTimerFor(key, sid) {
    if (!ACTIVE_TIMER || !ACTIVE_TIMER.running()) return null;
    if (!ACTIVE_TIMER.key || ACTIVE_TIMER.key() !== key) return null;
    if (!TIMER_SID || TIMER_SID !== sid) return null;
    return ACTIVE_TIMER;
  }
  // How many timed holds are counting right now. A re-render mid-hold detaches the row the athlete is
  // holding, so the countdown finishes against a node that is no longer on screen and the set silently
  // never logs — Phil: "I couldn't log sets 1 through 6." Same shape as the late calendar render that
  // killed a rest timer and the late workout fetch that stole the profile: an old response overwriting
  // a screen the athlete is actively using.
  var HOLDS_RUNNING = 0;
  // D172 (Phil 2026-11-07, his D2): every timed tile runs play -> lead-in with 3-2-1 beeps -> go beep -> the
  // hold -> end beep, stop logs the seconds really held, and the seconds are a field like reps. The lead-in is
  // his Thresholds cell `hold lead-in s`, carried as SESSION.hold_lead_s; no cell, no lead-in.
  // GUARD: held off every phone until his A-id answers (REFUSALS row 27). A70 pass (Phil 2026-11-08 13:53Z) ships it.
  // Reversing line: D172_HOLD_TILE = false.
  var D172_HOLD_TILE = true;
  function holdLeadIn(btn, go) {
    var lead = D172_HOLD_TILE ? (Number(SESSION && SESSION.hold_lead_s) || 0) : 0;
    if (!(lead > 0)) { go(); return; }
    primeAudio();                                          // unlock audio on the tap that starts it (iOS)
    var rem = lead;
    HOLDS_RUNNING++;                                       // a re-render must not detach the tile mid lead-in
    btn.classList.add('holding'); btn.textContent = String(rem);
    miniToast('Get set');
    var iv = setInterval(function () {
      if (!btn.isConnected || btn._leadStop) { btn._leadStop = false; clearInterval(iv); HOLDS_RUNNING = Math.max(0, HOLDS_RUNNING - 1); return; }   // left the workout, or F36's series stopped: no beep, no set
      rem--;
      if (rem > 0) { btn.textContent = String(rem); if (rem <= 3) beep(); return; }
      clearInterval(iv);
      HOLDS_RUNNING = Math.max(0, HOLDS_RUNNING - 1);
      beep(); miniToast('Go');
      go();
    }, 1000);
  }
  function startHold(btn, secs, done) {                    // duration items: countdown then log
    // Phil, after a full session: "There's no way to stop the exercise timer... I should be able to
    // tap and stop it because I should be able to log it without the timer. It forced me to do the
    // whole 60 seconds." A carry that is over at 40s should log at 40s — the athlete decides when the
    // set ended, not a countdown. Tapping again STOPS it and logs what was actually held.
    primeAudio();                                          // unlock audio on the tap that starts it (iOS)
    var rem = secs, held = 0;
    HOLDS_RUNNING++;
    btn.classList.add('holding'); btn.textContent = rem + 's';
    var iv = setInterval(function () {
      rem--; held++; btn.textContent = rem + 's';
      if (rem <= 0) { finish(); }
    }, 1000);
    function finish() {
      if (!iv) return;
      clearInterval(iv); iv = null;
      HOLDS_RUNNING = Math.max(0, HOLDS_RUNNING - 1);
      btn.classList.remove('holding');
      btn.removeEventListener('click', stopEarly);
      // Only announce a COMPLETED hold. Stopping early is a deliberate act — the athlete already knows
      // they stopped, and "Done" for a hold they cut short reads as the timer firing on its own.
      // U6/L171 (an athlete 2026-08-15, "spurious beep"): the beep used to sit OUTSIDE this guard, so the
      // banner obeyed the rule above and the SOUND did not — an early stop chimed on the athlete's own
      // tap. Sound and banner now answer to the same condition.
      if (held >= secs) { beep(); timerAlert('Done', 'hold complete'); }
      done(held);
    }
    function stopEarly(ev) { ev.stopPropagation(); finish(); }
    btn.addEventListener('click', stopEarly);
  }
  // A REP THAT IS A HOLD (Phil 2026-10-01 addendum item 4b: "a rung with a hold serves reps x a per-rep
  // countdown of that many seconds; blank = reps only"). an athlete's rung is 3 reps of a 20-second hold and
  // she was served "3 seconds" — the rung's rep count rendered as its duration. Each rep runs the same
  // countdown startHold already runs for a carry, including the athlete's right to stop one early, and
  // the button re-arms for the next rep the way the each-side timer does. Nothing here fires until the
  // server sends hold_s, which is behind STAB_HOLD and off until Friday 2026-10-02.
  function startRepHolds(btn, reps, secs, done) {
    var n = 0, held = [];
    function next() {
      holdLeadIn(btn, function () { startHold(btn, secs, function (h) {
        held.push(h); n++;
        if (n >= reps) { btn._holdNextArm = false; done(held); return; }
        miniToast('Rep ' + n + ' of ' + reps + ' — tap for the next hold');
        btn.textContent = '▶' + (n + 1);
        btn._holdNextArm = true;
        var go = function (ev) {
          ev.stopPropagation();
          if (btn.classList.contains('holding') || btn.classList.contains('done')) return;
          btn._holdNextArm = false; btn.removeEventListener('click', go); next();
        };
        btn.addEventListener('click', go);
      }); });
    }
    next();
  }

  // LOG-CHECK (GRADER 12-09 16:22 row 551 item 2; Phil 16:18: 'make sure logging errors don't happen in future before athlete saves workout').
  // Two typed slips in three days each moved a level: Mason's Weighted Neutral Grip Pullup set 5 saved at 115 beside 35 and 40 (12-05), Taylor's Seated
  // External Rotation at 15 beside 2.5 (12-07). The load box opens at the card's number, its +/- move one step, and it takes any typed number.
  // At Finish, before the day is sent as done: a lift whose heaviest logged set is more than log_check_ratio times its lightest, among sets at the same
  // card target (warm-ups have their own), is shown with its sets; she fixes a number or says they are right. A fixed number is a new line for that
  // set (C43), sent the way an edited set already is. The ratio is his Thresholds cell, served as SESSION.log_check_ratio; no cell = no ask.
  // Only sets checked off in this open of the workout are read. KID SCREEN (C49): passed as A145.
  var LOG_CHECK_ON = true;   // A145 pass (Phil 12-09 17:29, at a ratio of 2; GRADER 17:31 row 556). Reversing line: false
  var LC_SETS = {};
  function logCheckNote(exName, t, state, row, fix) { LC_SETS[exName + '|' + t.set_no] = { ex: exName, set: t.set_no, tgt: String(t.target_load == null ? '' : t.target_load), state: state, row: row, fix: fix }; }
  function logCheckOdd() {
    var R = Number(SESSION && SESSION.log_check_ratio), g = {}, order = [];
    if (!(R > 1)) return [];
    Object.keys(LC_SETS).forEach(function (k) { var e = LC_SETS[k];
      if (!e.row.classList.contains('done') || !document.body.contains(e.row) || !(Number(e.state.load) > 0)) return;
      var gk = e.ex + '|' + e.tgt; if (!g[gk]) { g[gk] = []; order.push(gk); } g[gk].push(e); });
    return order.map(function (k) { return g[k].sort(function (a, b) { return Number(a.set) - Number(b.set); }); }).filter(function (v) {
      var ls = v.map(function (e) { return Number(e.state.load); });
      return v.length > 1 && Math.max.apply(null, ls) > R * Math.min.apply(null, ls); });
  }
  function logCheckScreen(odd, done) {
    var ov = el('div', 'lc-ov'), card = el('div', 'lc-card'), ins = [];
    card.appendChild(el('div', 'lc-h', 'Check these weights'));
    card.appendChild(el('div', 'lc-p', 'One of these is very different from the others. Fix it if it is a typo.'));
    odd.forEach(function (v) {
      card.appendChild(el('div', 'lc-ex', v[0].ex));
      v.forEach(function (e, i) {
        var r = el('div', 'lc-row'), inp = document.createElement('input');
        r.appendChild(el('span', 'lc-set', 'Set ' + (i + 1)));
        inp.className = 'lc-in'; inp.type = 'text'; inp.inputMode = 'decimal'; inp.autocomplete = 'off'; inp.value = String(e.state.load);
        inp.setAttribute('aria-label', v[0].ex + ' set ' + (i + 1) + ' weight');
        // a tap to type REPLACES the number (the load box's own takeover, stepper()): a digit inserted beside 115 would save 11405
        var fresh = false, arm = function () { fresh = true; try { inp.select(); } catch (x) {} };
        inp.addEventListener('focus', arm); inp.addEventListener('click', arm); inp.addEventListener('blur', function () { fresh = false; });
        inp.addEventListener('beforeinput', function (ev) {
          if (!fresh) return;
          if (!ev || typeof ev.inputType !== 'string' || ev.inputType.indexOf('insert') !== 0) { fresh = false; return; }
          if (ev.data == null) return;
          fresh = false; ev.preventDefault(); inp.value = ev.data; inp.dispatchEvent(new Event('input', { bubbles: true }));
        });
        r.appendChild(inp); r.appendChild(el('span', 'lc-u', 'lb × ' + e.state.reps));
        card.appendChild(r); ins.push({ e: e, inp: inp });
      });
    });
    var ok = el('button', 'finish lc-ok', 'These are right'); ok.type = 'button';
    var sync = function () { var ch = ins.some(function (q) { return Number(q.inp.value) !== Number(q.e.state.load); }); ok.textContent = ch ? 'Save and finish' : 'These are right'; };
    ins.forEach(function (q) { q.inp.addEventListener('input', sync); });
    ok.addEventListener('click', function () {
      ins.forEach(function (q) { var n = Math.round(Number(String(q.inp.value).replace(/[^0-9.]/g, '')) * 10) / 10;
        if (n > 0 && n !== Number(q.e.state.load)) { try { q.e.fix(n); } catch (x) {} } });
      try { ov.remove(); } catch (x) {}
      done();
    });
    card.appendChild(ok); ov.appendChild(card); document.body.appendChild(ov);
  }
  function mkLog(slot, exName, t, state, variant) {   // exName may be a swapped-in alternate; variant = the SERVED variant (blank for swaps — D-P3 stamp)
    // A hold that finishes AFTER the athlete has left the workout used to crash here with
    // "null is not an object (evaluating 'SESSION.session_id')", and the throw took the whole log
    // batch with it - the sets never reached the Workbook. Caught by j1 + the device error reporter.
    //
    // L131 NO SILENT DISCARDS (Phil 2026-08-13, born with the F1 fix). The null-guard above's old
    // form returned null in SILENCE — and silence is how an athlete's 8/12 squat sets vanished: a torn-
    // down SESSION made every subsequent set a discarded null while the app looked fine. A set the
    // athlete performed is EVIDENCE (rule 40): recover the session id from the open-session crumb
    // and queue it anyway; only when even the crumb is gone does it park in a local orphan store —
    // and either way the athlete SEES it and the coach gets an ErrorLog row.
    if (!SESSION) {
      var sid = ''; try { sid = sessionStorage.getItem('bp_open_session') || ''; } catch (e) {}
      var row = { log_id: uuid(), session_id: sid, complex_name: slot.complex_name, exercise: exName,
        set_no: t.set_no, side: '', target_load: t.target_load, target_reps: t.target_reps,
        actual_load: state.load, actual_reps: state.reps, flag: 'recovered', variant_name: variant || '' };
      if (sid) {
        miniToast('Connection to this workout hiccuped — your set was saved.');
        reportError('discard_averted', 'set logged with no live SESSION — queued via crumb', '',
          'ex=' + exName + ' set=' + t.set_no + ' sid=' + sid);
        return row;   // queueable: rides the normal IndexedDB queue like any set
      }
      try {
        var orph = JSON.parse(localStorage.getItem('bp_orphan_sets') || '[]');
        orph.push(row); localStorage.setItem('bp_orphan_sets', JSON.stringify(orph));
      } catch (e2) {}
      miniToast('This set could not be attached to a workout — it is saved on this phone. Tell your coach.');
      reportError('orphan_set', 'set performed with no session and no crumb — parked locally', '',
        'ex=' + exName + ' set=' + t.set_no);
      return null;
    }
    return { log_id: uuid(), session_id: SESSION.session_id, complex_name: slot.complex_name, exercise: exName,
      set_no: t.set_no, side: '', target_load: t.target_load, target_reps: t.target_reps,
      actual_load: state.load, actual_reps: state.reps, flag: '', variant_name: variant || '' };
  }
  // EACH-SIDE: one tile, two rows. Phil 2026-07-22: "single input logging two rows (L and R) meaning
  // log reps and or weight in 1 tile rather than separating them for L versus R logging of the same
  // set." The athlete enters the set ONCE — the UI does not change — but the record keeps both limbs.
  //
  // This is here because `side` was hardcoded '' at the mkLog site, so since the grouped-card rewrite
  // every each-side lift wrote ONE row instead of two and the engine saw half the volume for exactly
  // the lifts where left and right are separate work. evidence/S9.md had "proved" L/R by POSTing
  // crafted rows at the server; nothing drove the client, so the regression was invisible. j10 drives it.
  function splitSides(row, eachSide) {
    if (!row) return [];
    if (!eachSide) return [row];
    var R = {}; for (var k in row) if (Object.prototype.hasOwnProperty.call(row, k)) R[k] = row[k];
    row.side = 'L'; R.side = 'R';
    if (row.duration_s2 != null) { R.duration_s = row.duration_s2; delete row.duration_s2; delete R.duration_s2; }
    // A SEPARATE log_id. Idempotency is keyed on log_id (HARD rule 4), so sharing one would make the
    // server ack the R row as a duplicate and drop it — a silent half-log with no error anywhere.
    R.log_id = uuid();
    return [row, R];
  }
  // LEVEL GOAL (rung pass standard), muted, on line 1 next to the name. ONE value only — the weight, or
  // the reps for bodyweight. Returns null (nothing shown) for warm-up sets and for non-leveled exercises
  // (accessories/stability not in Level Standards) so they never show a bogus goal.
  function goalValue(ex, t) {
    if (t.kind === 'warmup') return null;
    var lg = ex.level_goal;
    if (!lg || (lg.load == null && lg.reps == null)) return null;
    return lg.load != null ? (lg.load + ' lb') : (lg.reps + ' reps');
  }
  // A lane = a small uppercase header + the control under it. Phil 2026-07-18: "reps and lb so
  // small, better place as header or someehre else" — the units used to be an 8px scrap wedged
  // between the number and the + button. As a lane header they're legible, they say what the number
  // IS, and they cost no width. The stepper below shows the bare number.
  function lane(cls, label, node) {
    var d = el('div', cls);
    d.appendChild(el('span', 'lane-l', label || ''));
    if (node) d.appendChild(node);
    return d;
  }
  var F14_TIMER_INFO = true;   // A63 pass 2026-11-04; reversing line: false
  // F45 (A102 pass, Phil 2026-11-17) opened the lesson by itself on Complex 1 until a first Start Complex tap. RETIRED by
  // D426 (Phil 2026-11-19, verbatim: "the timer text shows only when the athlete taps the info icon. It never opens by
  // itself."): the lesson starts closed on every phone, every session; the flag now picks only his A91 copy.
  var F45_LESSON_OPEN = true;   // A102 pass (Phil 2026-11-17). Reversing line: false
  // F51 (Phil 2026-11-14, verbatim: "F14 is a build, not a design: an i icon on every tile and on the complex timer. Send
  // one screenshot."): F14's ⓘ on EVERY complex, not Complex 1 alone. HIS A108 NO (Phil 2026-11-18, verbatim: "remove the
  // tile info icon. It sits too far from the timer start to help."): the per-tile ⓘ and its lesson are gone; what is left
  // is the complex ⓘ, which sits beside its own Start Complex. Held off every phone until his pass on the shot (REFUSALS
  // row 27). HIS A111 PASS (Phil 2026-11-19) on design/approvals/f51-complex-info-390.png flips it on.
  // Reversing line: false (the tile ⓘ of A108 is in git at 2b4403c19).
  var F51_EVERY_COMPLEX_INFO = true;
  var COMPLEX_TIMER_LESSON = 'Start Complex runs the clock. Each set on it covers your lifts and your rest, and the beep starts the next set. ' +
    'If you finish early, ⏭ moves you on, and ⏮ goes back one set. A skipped lift makes that set shorter.';
  // F45 on his A91 no (Phil 2026-11-15, verbatim: "end the lesson after 'starts the next set'. Cut 'If you finish early'
  // and what follows."): the lesson F45 opens is his first two sentences; it rides F45_LESSON_OPEN, so the ⓘ's lesson on
  // a phone today is unchanged until his pass on the re-ask. Reversing line: delete this var and its one reader.
  var COMPLEX_TIMER_LESSON_A91 = 'Start Complex runs the clock. Each set on it covers your lifts and your rest, and the beep starts the next set.';
  function slotLabel(s) {                              // "WUp1" -> "Warm Up 1"; "Comp1" -> "Complex 1"
    s = String(s || '');
    var m = s.match(/^W\s*U\s*p?\s*(\d+)/i); if (m) return 'Warm Up ' + m[1];
    var c = s.match(/^Comp\s*(\d+)/i); if (c) return 'Complex ' + c[1];
    return s;
  }

  // Compact −/+ stepper bound to state[key] (single increment; − left, value, + right).
  // extraCls (e.g. 'mini') styles a secondary/subtle stepper.
  // "MAX" IS A REAL PRESCRIPTION, NOT A MISSING NUMBER. Phil 2026-07-22: "single-leg calf raise, when
  // I chose that as a swap out, it gave me 10 reps instead of max. Can we have max show up, and then
  // when you click it, you can scale up or down, plus or minus?"
  //
  // So the stepper carries the word until the athlete touches it, then becomes the count they actually
  // did — starting from their own best rather than from 1, because the first tap after a max set is a
  // correction, not a fresh count. The value only reaches the Workbook once it is a number; logging
  // the string "max" would record a set nobody can compare to anything.
  function isMaxVal(v) { return typeof v === 'string' && v.trim().toLowerCase() === 'max'; }
  // R1297 — A TYPED REP COUNT SAVES WHOLE (Phil 2026-09-28 07:1x, verbatim: "A typed rep count saves
  // whole: 14 is 14, never 1."). an athlete's 9/21 Dips stood at its prescribed 10 and reached the sheet as
  // 1, 1, 1 for three sets he had done at 14 — and the ONLY way to move a rep count was the ± pair, so
  // 10 -> 14 is four taps and 10 -> 1 is nine, on an evening his phone was taking 12-20 s per save. The
  // same complaint Phil made of the weight field in B2 ("74 taps to reach 185 from 0") was still true of
  // every rep on the screen. `intOnly` is the reps flavour of the load field's tap-to-type: whole
  // numbers only, numeric keypad, and the SAME own-the-insertion guard, so a two-digit entry lands whole
  // instead of concatenating into the prescription (j24's 118582 shape, on reps).
  function stepper(state, key, delta, unit, extraCls, onTouch, maxBase, editable, intOnly) {
    var f = el('div', 'stepper' + (extraCls ? ' ' + extraCls : '') + (editable ? ' editable' : ''));
    // EDITABLE: the value itself is a tap-to-type field, so a weight is ENTERED, not bumped up from 0
    // one press at a time. Phil, B2 2026-07-25: "74 taps to reach 185 from 0." The ± buttons stay for
    // fine ±2.5 tweaks once they are near their weight — this is "both", not one or the other. A cold
    // value (0, never done) shows an EMPTY field with a placeholder so they just type the number; a
    // known value shows the number to nudge. Editable is for the LOAD only (numeric); reps/"max" keep
    // the plain readout.
    var val;
    if (editable) {
      val = document.createElement('input');
      val.className = 'val'; val.type = 'text'; val.inputMode = intOnly ? 'numeric' : 'decimal';
      val.autocomplete = 'off'; val.setAttribute('aria-label', intOnly ? 'reps' : 'weight');
      // ONE ZERO FORM FOR BOTH LANES — placeholder '0', empty field (B2, 2026-07-25). The first cut of
      // this used an em dash for reps, to keep the look of the readout it replaced; j13 caught it on the
      // MAX-reps screen, where the prefill is 0 and the field is therefore blank, and its check reads
      // "a number or the empty-with-placeholder-0 zero form". A kid's screen is not the place to invent a
      // second convention for the same state, so reps wear the weight's.
      val.placeholder = '0';
    } else {
      val = el('span', 'val');
    }
    function draw() {
      var v = state[key];
      f.classList.toggle('is-max', isMaxVal(v));
      if (editable) {
        // Leave the field alone while it is focused (typing), or the redraw fights the keystroke.
        if (document.activeElement !== val) val.value = (v == null || v === '' || Number(v) === 0) ? '' : v;
      } else {
        val.textContent = (v === '' || v == null) ? '—' : v;
      }
    }
    // Touching the number in any way is the athlete asserting it's what they actually did — adjusting
    // it, typing it, or tapping to confirm the prescribed value stands. All count (rule 2b).
    // `.confirmed` marks a stepper the athlete ACTUALLY touched — distinct from a warm-up stepper,
    // which is born without `.unconfirmed` and so looked "confirmed" to screenTouched() even though
    // nobody touched it (#38).
    function touched() { f.classList.remove('unconfirmed'); f.classList.add('confirmed'); if (onTouch) onTouch(); }
    f._draw = draw;
    function btn(sign) {
      var b = el('button', 'step', sign > 0 ? '+' : '−'); b.type = 'button';
      b.addEventListener('click', function () {
        // Leaving "max": start from the athlete's own best for this lift, so + means "one more than
        // last time" rather than "1".
        var c = isMaxVal(state[key]) ? (Number(maxBase) > 0 ? Number(maxBase) : 0) : Number(state[key] || 0);
        var nv = Math.round((c + sign * delta) * 10) / 10; if (nv < 0) nv = 0;
        state[key] = nv; draw(); touched();
      });
      return b;
    }
    f.appendChild(btn(-1)); f.appendChild(val); if (unit) f.appendChild(el('span', 'unit', unit)); f.appendChild(btn(1));
    if (editable) {
      val.addEventListener('input', function () {
        var raw;
        if (intOnly) {
          // A REP COUNT IS WHOLE. Truncate at the first dot rather than stripping it: a stripped dot
          // turns "14.5" into 145, which is the same class of silent mangling this field exists to
          // end. The field is rewritten only when the athlete typed something it cannot hold, so what
          // they read is always what will be logged.
          raw = String(val.value).split('.')[0].replace(/[^0-9]/g, '');
          if (val.value !== raw) val.value = raw;
        } else {
          raw = val.value.replace(/[^0-9.]/g, '');
          raw = raw.replace(/(\..*)\./g, '$1');   // keep only the first dot
        }
        state[key] = raw === '' ? '' : (intOnly ? Number(raw) : Math.round(Number(raw) * 10) / 10);
        touched();
      });
      // TAP-TO-TYPE MUST REPLACE, NOT INSERT (Phil: he corrected a set to 185, the field showed 811,
      // and nothing was written). `select()` on focus is not enough on a phone: the tap that focused
      // the field then places its own caret, collapsing the selection, so each digit is INSERTED at
      // the caret. On a field showing 182, typing 1-8-5 walks 1182 -> 11882 -> 118582 — j24 reproduces
      // exactly that, and it is where the six-digit loads on the QA clone came from.
      // `beforeinput` fires BEFORE the text lands, and the first insertion of a fresh edit is TAKEN
      // OVER rather than nudged: cancel it and set the field to exactly what was typed. Two weaker
      // versions were measured against j24 first — blanking `.value` there cancels the browser's
      // pending insertion outright (WebKit dropped the seeding step), and re-selecting the value
      // does not divert a real keystroke (the caret insert came straight back as 118582). Owning the
      // insertion is the only form that holds for BOTH a thumb and a programmatic one.
      // Armed by the TAP, not only by focus: tapping a field that already holds focus fires no focus
      // event, it just moves the caret — which is how the concatenation survived a `select()` on
      // focus and how j24 reproduced it (seed focuses, thumb taps again, digits insert).
      var freshEdit = false;
      function armEdit() { freshEdit = true; try { val.select(); } catch (e) {} }
      val.addEventListener('focus', armEdit);
      // R1521 — RULE 2b's THIRD CLAUSE, RESTORED. Phil's rule is three gestures wide and it is written
      // ten lines above this one: "Touching the number in any way is the athlete asserting it's what
      // they actually did — adjusting it, typing it, or tapping to confirm the prescribed value stands.
      // All count." The third gesture was true of every stepper until R1297 (2026-09-28) made the
      // number an editable field; from that day a tap only ARMED an edit, and the only surviving ways
      // to assert a set were changing it or typing it. What that cost a kid is R997's void: he taps
      // "Log Set 1" and "Log Set 2" for two rounds he really did at the card's numbers, feels his knee
      // on set 3 and skips it for pain — and the two sets he DID are voided off the sheet and read back
      // not-done. Reproduced before this line was written (j40 ARM C, rule 12): three uncheck markers
      // at Roller Leg Curl set 1 and `done` gone from the row he had tapped.
      // The tap still arms the edit, so R1297's own tap-to-type law is untouched; what is added is
      // `.confirmed`, which is read in exactly one place — R997's `_touched` discriminator.
      // A FOCUS alone is deliberately NOT a touch: the app moves focus itself when a set finishes
      // (refocus(), rule 1), and the app confirming on the athlete's behalf is the echo R997 exists to
      // stop. Reversing line: drop the touched() call and put `armEdit` back as the click handler.
      val.addEventListener('click', function () { armEdit(); touched(); });
      val.addEventListener('beforeinput', function (ev) {
        if (!freshEdit) return;
        if (!ev || typeof ev.inputType !== 'string' || ev.inputType.indexOf('insert') !== 0) { freshEdit = false; return; }  // a delete edits what's there
        if (ev.data == null) return;                       // composition/dictation — leave it to the browser
        freshEdit = false;
        ev.preventDefault();
        val.value = ev.data;
        val.dispatchEvent(new Event('input', { bubbles: true }));   // keeps state[key] and `touched` honest
      });
      val.addEventListener('blur', function () { freshEdit = false; draw(); });
    } else {
      val.addEventListener('click', touched);
    }
    draw();
    return f;
  }

  // Capitalise a name the Workbook left all-lowercase ("front press" -> "Front Press"), but NEVER touch
  // one it already capitalised — "SingleLeg Calf Raise", "1 Leg Front Squat to Bench" carry the sheet's
  // intended casing (including a deliberate lowercase "to"), so a name with ANY uppercase is shown
  // verbatim. Phil 2026-07-27: "It should be capitalized too. Front press, just like it is in the
  // workbook." Only the fully-lowercase case is a data-entry slip worth fixing on the way out.
  function titleName(s) {
    s = String(s || '');
    if (/[A-Z]/.test(s)) return s;                                   // sheet chose the casing — respect it
    return s.replace(/\b([a-z])/g, function (_, c) { return c.toUpperCase(); });
  }
  // A COMPOSED header/tile string ("Upper Body · front press + Deadlift · 2026-07-06") title-cased
  // per segment, so only a fully-lowercase piece ("front press") is lifted; "Upper Body", "Deadlift"
  // and the date are each already capitalised (or have no letters) and pass through untouched.
  function titlePhrase(s) {
    return String(s || '').split(' · ').map(function (seg) {
      return seg.split(' + ').map(titleName).join(' + ');
    }).join(' · ');
  }
  // ATHLETE-FACING name: server sends athlete_name = shown_name override (Exercise Videos tab) ||
  // variant (Level Standards col D) || display_name. The level (3.1) is internal and hidden here.
  function exLabel(ex) {
    // If the athlete logged a SWAP into this slot, show what they actually DID, not the prescribed
    // name — reopening a done session should read back the real workout (Phil, 2026-07-27).
    if (ex.logged_as) return titleName(ex.logged_as);
    return titleName(ex.athlete_name || ex.variant_name || ex.display_name || ex.exercise || '');
  }
  // R375 (Phil's pick (a), 2026-08-19): a workout's NAME is its first two anchor lifts — "Deadlift +
  // Bench" — never two tiles both reading "Full Body" (an athlete started the wrong one on 8/18 because
  // the names couldn't tell him apart). top_ex is the server's A-sides of the first complexes; the
  // friendly theme name is the fallback when anchors are unknown (held previews).
  function woTitle(s) {
    if (s && s.top_ex && s.top_ex.length) return s.top_ex.slice(0, 2).map(titleName).join(' + ');
    return titlePhrase((s && (s.name || s.theme)) || 'session');
  }

  // ---- In-app video: play in an overlay dismissed with one ✕ (no leaving the app) ----
  // Phil 2026-07-18: "some videos autoplay (side lying hip, suitcase) and some dont (4" box single
  // leg calf raise, band pull apart)". The split is exactly Vimeo vs YouTube: the two that play are
  // Vimeo, the two that don't are YouTube. A browser will not autoplay a clip that could make NOISE,
  // and YouTube's embed honours that strictly — so autoplay=1 alone is silently ignored. mute=1 is
  // what actually makes it start. These are silent demo loops, so muting costs nothing.
  // playsinline stops iOS hijacking the whole screen into its native fullscreen player.
  // COLD-LOAD GUARD (Phil chose option A). The device report is unambiguous: the app dies ONE SECOND
  // AFTER THE IFRAME IS CREATED — "while: BUILDING the player" — and only on a clip's FIRST view.
  // Phil: "It's usually some sort of first pass that crashes it." Once the player's assets are cached
  // the same clip plays fine. Autoplay makes that cold load fetch, decode and start in one burst, so
  // the first view of a clip now loads PAUSED and every later view autoplays as before. This does not
  // claim to know why the burst is fatal — it removes the burst.
  function seenBefore(url) {
    try {
      var k = 'bp_seen_vid';
      var seen = JSON.parse(localStorage.getItem(k) || '[]');
      var id = String(url).slice(0, 120);
      if (seen.indexOf(id) >= 0) return true;
      seen.push(id);
      if (seen.length > 200) seen = seen.slice(-200);
      localStorage.setItem(k, JSON.stringify(seen));
      return false;
    } catch (e) { return true; }        // storage blocked: behave as before rather than never autoplay
  }
  function videoEmbed(url) {
    var warm = seenBefore(url);
    var auto = warm ? '1' : '0';
    // `shorts/` included deliberately: Phil's Workbook uses youtube.com/shorts/<id> URLs (Chest
    // Supported Row, Seated External Rotation). A Shorts id is a normal 11-char YouTube id and plays
    // through the standard /embed/ path, but without this the URL fell through to a plain link and the
    // clip would not play inline. Found 2026-07-23 when Phil swapped three dead links and one landed as
    // a Short.
    var yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
    if (yt) return { type: 'iframe', warm: warm, src: 'https://www.youtube.com/embed/' + yt[1] + '?autoplay=' + auto + '&mute=1&playsinline=1&rel=0' };
    var vm = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vm) return { type: 'iframe', warm: warm, src: 'https://player.vimeo.com/video/' + vm[1] + '?autoplay=' + auto + '&muted=1&playsinline=1' };
    if (/\.mp4(\?|$)/i.test(url)) return { type: 'video', src: url };
    // A vimeo.com/share/<uuid> link carries NO video id, so there is nothing to embed. That is
    // Phil's "walking lunge" — the name is tappable, the overlay opens, and the player is empty.
    // It's a data shape, not a code bug: those rows need a plain vimeo.com/<number> URL.
    return { type: 'link', share: /vimeo\.com\/share\//i.test(url) };
  }
  // Phil: "I click on the front squat video, and it crashes and reloads. That's happened a few times
  // with other videos too."
  //
  // Cause, reproduced in qa/harness/audit.mjs: openVideo appended a NEW overlay every time and never
  // removed the previous one. Five taps left five live Vimeo players in the DOM, and closing removed
  // only the top one — the other four kept decoding. Each embed is a whole video player; on an iPhone
  // that is an out-of-memory kill, which iOS shows as the tab "crashing and reloading".
  // Two rules now: at most ONE player can exist, and closing TEARS IT DOWN rather than just
  // detaching it (a detached iframe can keep its media session alive).
  function closeVideo() {
    crumbClear();
    document.querySelectorAll('.vov').forEach(function (o) {
      o.querySelectorAll('iframe').forEach(function (f) { f.src = 'about:blank'; f.remove(); });
      o.querySelectorAll('video').forEach(function (v) { try { v.pause(); } catch (e) {} v.removeAttribute('src'); try { v.load(); } catch (e) {} v.remove(); });
      o.remove();
    });
    document.removeEventListener('keydown', _vEsc);
  }
  function _vEsc(ev) { if (ev.key === 'Escape') closeVideo(); }
  function openVideo(url) {
    if (!url) return;
    // Breadcrumb BEFORE the player exists. If the tab dies here, the next launch reports which clip
    // and which host was being opened — the only way to tell a crashing video from a working one.
    closeVideo();                    // never stack players — this is the crash
    var e = videoEmbed(url);
    // CRUMB NAMES THE EMBED HOST, not the cell's (2026-08-08): "host=vimeo.com" in a crash row led a
    // whole morning down a "the full site was embedded" theory, when the player was player.vimeo.com
    // all along — the crumb was reporting the Workbook cell, not what the app actually loaded.
    var host = (String((e && e.src) || url).match(/https?:\/\/([^\/]+)/) || [])[1] || 'unknown';
    // AFTER closeVideo, not before: closeVideo clears the crumb, so writing it first wiped the note
    // on every single open. Caught by j5 on its first run — the breadcrumb was silently never set.
    crumb('opening a video', 'host=' + host + ' cell=' + String(url).slice(0, 120));
    var ov = el('div', 'vov'), box = el('div', 'vbox');
    var close = el('button', 'vclose', '✕'); close.type = 'button';
    close.addEventListener('click', closeVideo);
    ov.addEventListener('click', function (ev) { if (ev.target === ov) closeVideo(); });
    document.addEventListener('keydown', _vEsc);
    box.appendChild(close);
    // NO PLAYER UNTIL ASKED (Phil chose option A). His app died two seconds after a player was built
    // for Back Squat — and that clip is unremarkable: 426x240, 31s, same upload batch as clips that
    // play fine, per Vimeo's own oEmbed. So the cause is still UNKNOWN, and my "iOS memory budget"
    // explanation was a guess Phil rightly rejected, since other Vimeo clips play in standalone.
    // This does not pretend to know the cause: it stops walking into it. Tapping a name opens an
    // empty overlay with a Play button; the embed is created only on that second, deliberate tap.
    var stage = el('div', 'vstage');
    function buildPlayer() {
      // A SEPARATE crumb state. The previous one said "opening a video" for both the name tap and the
      // player build, so a crash at secondsAgo=1 could have been either — and with play-on-demand
      // those are completely different suspects. Phil's Snatch Grip RDL crashed once and played fine
      // the next time, so the cause is environmental, not the clip; knowing WHICH moment dies is the
      // difference between "the overlay is fatal" and "the embed is fatal".
      crumb('BUILDING the player', 'host=' + host + ' url=' + String(url).slice(0, 120));
      stage.innerHTML = '';
      if (e && e.type === 'iframe') {
        // A player that never appears looks identical to a broken app. Phil: Bulgarian Split Squat
        // "crashed to show the video", then showed on the second tap — and no crash was reported, so
        // the app did NOT die: the embed simply failed to render first time and worked once cached.
        // Say so, and offer the retry he was performing manually.
        var wait = el('div', 'vwait', 'Loading…');
        stage.appendChild(wait);
        var f = el('iframe'); f.className = 'vframe'; f.style.opacity = '0';
        var settled = false;
        f.addEventListener('load', function () {
          settled = true;
          f.style.opacity = ''; if (wait.parentNode) wait.remove();
        });
        setTimeout(function () {
          if (settled || !stage.contains(f)) return;
          wait.innerHTML = '';
          var again = el('button', 'vretry', 'Still loading — tap to try again'); again.type = 'button';
          again.addEventListener('click', buildPlayer);
          wait.appendChild(again);
          reportError('video_slow', 'embed did not load within 6s', '', 'host=' + host + ' url=' + String(url).slice(0, 120));
        }, 6000);
        f.src = e.src;                                 // autoplay/mute params are set in videoEmbed
        f.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
        f.setAttribute('allowfullscreen', ''); stage.appendChild(f);
      } else if (e && e.type === 'video') {
        // muted is REQUIRED for autoplay — an unmuted <video> is blocked exactly like the YouTube
        // embed was, which is why some clips sat on a black frame.
        var v = el('video'); v.className = 'vframe'; v.src = e.src;
        v.controls = true; v.autoplay = true; v.muted = true; v.playsInline = true; v.loop = true;
        stage.appendChild(v);
      }
      // Survived building the player: the risky moment has passed.
      setTimeout(function () { crumb('video playing', 'host=' + host); }, 3000);
    }
    if (e && (e.type === 'iframe' || e.type === 'video')) {
      var play = el('button', 'vplay'); play.type = 'button';
      play.appendChild(el('span', 'vplay-icon', '▶'));
      play.appendChild(el('span', 'vplay-t', 'Play video'));
      if (e && e.warm === false) play.appendChild(el('span', 'vplay-n', 'first time — tap play in the player too'));
      play.addEventListener('click', buildPlayer);
      stage.appendChild(play);
    } else {
      if (e && e.share) stage.appendChild(el('div', 'vnote', 'This clip is a Vimeo “share” link, which can’t play inside the app.'));
      var a = el('a', 'vfallback', 'Open video ↗'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; stage.appendChild(a);
    }
    box.appendChild(stage);
    // QA-04: some sources block embedding ("Video unavailable"), and we can't detect that across
    // origins — so ALWAYS offer a way out rather than leaving a dead player.
    if (e) { var esc = el('a', 'vopen', "Video won't play? Open it ↗"); esc.href = url; esc.target = '_blank'; esc.rel = 'noopener'; box.appendChild(esc); }
    ov.appendChild(box); document.body.appendChild(ov);
  }
  // ---- SKIP (L162, Phil's L149b ruling): a skipped exercise/complex writes a MARKER row — flag
  // skip:coach / skip:mine / skip:pain, blank load and reps, NEVER a zero-rep row. Markers ride the
  // same IndexedDB queue as sets (durable), are excluded from evidence server-side by construction,
  // and pain skips surface to the coach's FLAGGED list. The rows grey out and stop prompting. ----
  // R563 (Phil 2026-08-25): `setNo` scopes the skip to ONE exercise in ONE set — "if you skip one
  // exercise in set 1, that exercise is not automatically skipped in set 2". Passing setNo === null
  // keeps the old whole-exercise sweep, which is what a LEGACY blank-set marker still means.
  function skipRows(exName, setNo) {
    return (ROW_REG[exName] || []).filter(function (en) {
      return setNo == null || String(en.t && en.t.set_no) === String(setNo);
    });
  }
  // THE ONE TAPPABLE SKIP LABEL. Both paths that can render a skipped row use this — the live tap
  // AND the reload render — because until R563 the reload path appended a PLAIN label with no
  // handler, so after a refresh the row said "tap to undo" and nothing happened. That is the second
  // half of Phil's complaint, reported twice ("could not unskip which is needed" 08-17; "it was very
  // hard to find a way to un-skip it" 08-19) and never actually fixed on the reload path.
  function attachSkipLabel(row, exName, reason, slot, setNo) {
    if (row.querySelector('.skiplab')) return;
    var words = (reason === 'coach' || reason === 'coach said to') ? 'coach said to'
              : (reason === 'pain') ? ('pain' + (PAIN_SCORE[exName] ? ' ' + PAIN_SCORE[exName] : ''))
              : (reason === 'mine') ? 'your choice' : (reason === 'missed') ? 'missed weight' : reason;
    var lab = el('div', 'skiplab', 'skipped — ' + words + ' · tap to undo');
    // UNSKIP (Phil 2026-08-17 URGENT: a stray skip killed his whole complex's logging with no way
    // back). Tapping the label appends an uncheck marker at the skip's OWN coordinates (the R016
    // void, same law) and re-arms exactly the rows that skip covered.
    lab.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var uSid2 = SESSION ? SESSION.session_id : '';
      if (!uSid2) { try { uSid2 = sessionStorage.getItem('bp_open_session') || ''; } catch (eU2) {} }
      if (uSid2) {
        // The void must land on the SKIP'S OWN coordinates or it voids nothing: the server matches
        // uncheck to skip on (exercise, session, set_no, side), so a per-set skip needs a per-set
        // uncheck. Legacy blank-set skips keep voiding with a blank set_no, same as before.
        logRows([{ log_id: uuid(), session_id: uSid2, complex_name: (slot && slot.complex_name) || '',
          exercise: exName, set_no: (setNo == null ? '' : setNo), side: '', target_load: '', target_reps: '',
          actual_load: '', actual_reps: '', flag: 'uncheck', variant_name: '' }]);
      }
      try { delete SKIPPED_LOCAL[exName]; } catch (eSL2) {}   // R993: un-skipped — eligible again
      skipRows(exName, setNo).forEach(function (en2) {
        en2.row.classList.remove('skipped');
        var l2 = en2.row.querySelector('.skiplab'); if (l2) l2.remove();
      });
      if (!skipRows(exName, setNo).length) {   // reload render: the row may not be in ROW_REG yet
        row.classList.remove('skipped');
        var lSelf = row.querySelector('.skiplab'); if (lSelf) lSelf.remove();
      }
      refocus();
    });
    row.appendChild(lab);
  }
  function markRowsSkipped(exName, reason, slot, setNo) {
    skipRows(exName, setNo).forEach(function (en) {
      en.row.classList.add('skipped');
      attachSkipLabel(en.row, exName, reason, slot, setNo);
    });
  }
  function postSkip(slot, exName, reason, setNo, pain, tLoad) {
    // R1001 (Coach View v2 §3 PAIN "score \"note\""): a pain skip carries the athlete's 1–10 score and note in the marker's
    // flag as `skip:pain:<score>:<note>` — the reason token stays the second field, so every existing reader is untouched
    var flag = 'skip:' + reason;
    if (reason === 'pain' && pain && pain.score >= 1) flag += ':' + pain.score + ':' + String(pain.note || '').replace(/[:|\r\n]+/g, ' ').trim().slice(0, 120);
    var marker = { log_id: uuid(), session_id: SESSION ? SESSION.session_id : '', complex_name: slot.complex_name,
      exercise: exName, set_no: (setNo == null ? '' : setNo), side: '', target_load: (reason === 'missed' && tLoad > 0) ? tLoad : '', target_reps: '',
      actual_load: '', actual_reps: '', flag: flag };
    qAdd(marker).then(function () { drain(); }).catch(function () {});
    try { SKIPPED_LOCAL[exName] = reason; } catch (eSL) {}   // R993: a skipped lift is never celebrated
    try { PAIN_SCORE[exName] = (reason === 'pain' && pain && pain.score >= 1) ? pain.score : null; } catch (ePS) {}   // R1001: the label shows "pain 7"
    markRowsSkipped(exName, reason, slot, setNo);
    // R997 (Phil 2026-09-12, red 3: "a … skip must never write the prescribed sets as logged"): a PAIN skip on this
    // lift also voids every row of it in this session that a round tap committed at its prescription WITHOUT the
    // athlete touching the row (his Friday: six 1 Leg Leg Press rows at the prescribed 10 reps, then the pain skip on
    // set 3 alone). Each voided row's own undo runs — uncheck markers at its coordinates (R016), the row re-armed.
    // A row the athlete touched keeps its numbers: that is evidence, not an echo.
    if (reason === 'pain') {
      try {
        (ROW_REG[exName] || []).forEach(function (en) {
          var r = en && en.row; if (!r || !r.classList.contains('done') || !r._uncheck) return;
          if (r._touched && r._touched()) return;
          r._uncheck();
        });
      } catch (eVoid) {}
    }
  }
  // F15 (Phil RESET 10-13: "Missed weight as an option on a set (or under Skip)") — under Skip, as a FOURTH reason, and
  // only on a set that carries a load (a bodyweight set has no weight to miss). It is a skip in every reader's eyes: the
  // marker is `skip:missed`, actual load and reps BLANK, so nothing it writes is evidence — no level, no progression, no
  // write-back moves on it (REFUSALS rows 2 and 4: load moves only on a performed set). What it adds is the RECORD: the
  // load he prescribed rides the marker's target_load, so the Coach View reads "missed" at the weight the kid failed,
  // where today the kid's only words were "my choice". No new button on the row and no tap target grows — the option
  // lives in the panel Skip already opens. HELD OFF EVERY PHONE until Phil answers its A-id (rule 27).
  // Phil answered A56 `pass` 2026-10-31 12:00: ON for every phone. Reversing line: this declaration, back to false.
  var F15_MISSED_WEIGHT = true;   // A56 pass 2026-10-31; reversing line: false
  var D322_PAIN_ALT = true;   // A89 pass 2026-11-15 13:25: ON for every phone. Reversing line: false
  function toggleSkip(row, ex, slot, setNo, tLoad) {
    var old = row.querySelector('.skip-panel');
    if (old) { old.remove(); return; }
    var p = el('div', 'skip-panel');
    p.appendChild(el('div', 'skip-h', 'Skip — why?'));
    var opts = [['coach', 'Coach said to'], ['mine', 'My choice'], ['pain', 'Pain 🚩']];
    if (F15_MISSED_WEIGHT && Number(tLoad) > 0) opts.splice(2, 0, ['missed', 'Missed weight']);
    opts.forEach(function (o) {
      var b = el('button', 'skip-opt' + (o[0] === 'pain' ? ' pain' : '')); b.type = 'button'; b.textContent = o[1];
      // R632 (an athlete 2026-08-26, the FOURTH skip report): the skip's identity is the PRESCRIBED
      // exercise, always. A swapped row's `ex` is the alternate; skipping under ITS name missed
      // ROW_REG (keyed by original — nothing grayed, the tap looked dead) and wrote a marker the
      // payload's skipped_sets (keyed by prescribed name) could never match, so the skip vanished
      // on every reload. Her 02:18Z uncheck/skip thrash is this exact seam.
      b.addEventListener('click', function () {
        if (o[0] !== 'pain') { p.remove(); postSkip(slot, (ex._alt_of || ex).exercise, o[0], setNo, null, Number(tLoad) || 0); return; }
        // R1001 — the pain skip asks for a 1–10 score and a note (the Coach View's PAIN flag reads them); "Skip it" posts;
        // a tap on Pain again without a score still posts a plain pain skip (the pre-score shape, never blocked)
        var old2 = p.querySelector('.pain-row'); if (old2) { p.remove(); postSkip(slot, (ex._alt_of || ex).exercise, 'pain', setNo); return; }
        var pr = el('div', 'pain-row'), score = null;
        pr.appendChild(el('div', 'pain-h', 'How bad? 1 = a twinge · 10 = can\'t move'));
        var chips = el('div', 'pain-chips');
        for (var i = 1; i <= 10; i++) (function (n) { var c = el('button', 'pain-chip', String(n)); c.type = 'button'; c.addEventListener('click', function () { score = n; [].slice.call(chips.children).forEach(function (x) { x.classList.toggle('on', x === c); }); }); chips.appendChild(c); })(i);
        pr.appendChild(chips);
        // Phil 2026-09-12 09:47 ("Where?" is not free text): chips from the Athletes tab's injury-region vocabulary — the payload's
        // pain_areas, read live from his tab at every session build — then L · R, then an "other" field. One vocabulary in, one
        // vocabulary on the Coach View: the note reads "Knee L", the way the coach already writes it.
        pr.appendChild(el('div', 'pain-h', 'Where?'));
        var area = null, sideP = null, areas = (SESSION && SESSION.pain_areas && SESSION.pain_areas.length) ? SESSION.pain_areas : [];
        var achips = el('div', 'pain-chips areas');
        areas.forEach(function (nm) { var c = el('button', 'pain-chip area', nm); c.type = 'button'; c.addEventListener('click', function () { area = (area === nm) ? null : nm; [].slice.call(achips.children).forEach(function (x) { x.classList.toggle('on', x.textContent === area); }); }); achips.appendChild(c); });
        if (areas.length) pr.appendChild(achips);
        var schips = el('div', 'pain-chips sides');
        ['L', 'R'].forEach(function (sd) { var c = el('button', 'pain-chip side', sd); c.type = 'button'; c.addEventListener('click', function () { sideP = (sideP === sd) ? null : sd; [].slice.call(schips.children).forEach(function (x) { x.classList.toggle('on', x.textContent === sideP); }); }); schips.appendChild(c); });
        pr.appendChild(schips);
        var note = el('input', 'pain-note'); note.type = 'text'; note.placeholder = 'other'; note.maxLength = 120; note.setAttribute('enterkeyhint', 'done');
        pr.appendChild(note);
        var go = el('button', 'pain-go', 'Skip it'); go.type = 'button';
        go.addEventListener('click', function () {
          var where = [area, sideP].filter(Boolean).join(' '), other = String(note.value || '').trim();
          p.remove(); postSkip(slot, (ex._alt_of || ex).exercise, 'pain', setNo, { score: score, note: where + (other ? (where ? ' · ' : '') + other : '') });
        });
        pr.appendChild(go);
        // D322 (Phil 2026-11-14, verbatim): "F21 folds into F3: a pain tap writes to the Athletes tab, then offers that lift's
        // pain alternate. One flow." The pain skip already lands on his Injury rows (D314, the set batch's skip:pain:<score>);
        // beside "Skip it" each of the lift's own le_pain / ue_pain alternates is one more button: the same pain skip on
        // this set, then the sets still to do become that alternate (the skipped set stays skipped). No pain alternate on
        // his tab, or no set left to do, and the panel is today's. HELD OFF EVERY PHONE until his A-id (REFUSALS row 27).
        if (D322_PAIN_ALT) {
          var origP = ex._alt_of || ex;
          var left = (ROW_REG[origP.exercise] || []).some(function (en) { return en.row !== row && !en.row.classList.contains('done') && !en.row.classList.contains('skipped'); });
          (left ? (origP.alternates || []) : []).forEach(function (a) {
            if (!a || !/^(le|ue)_pain$/i.test(String(a.reason || '').trim()) || String(a.name) === String(ex.exercise)) return;
            var sw = el('button', 'pain-go pain-alt', 'Skip it — switch to ' + a.name); sw.type = 'button';
            sw.addEventListener('click', function () {
              var where = [area, sideP].filter(Boolean).join(' '), other = String(note.value || '').trim();
              p.remove(); postSkip(slot, origP.exercise, 'pain', setNo, { score: score, note: where + (other ? (where ? ' · ' : '') + other : '') });
              swapToAlt(origP, a, { fromRow: row, keepSkipped: true });
            });
            pr.appendChild(sw);
          });
        }
        p.appendChild(pr);
      });
      p.appendChild(b);
    });
    // The whole-complex skip button is GONE (Phil 2026-08-17 URGENT, after it ate his Bent Row +
    // Front Press logging: "skip is by exercise, not by set and certainly not by whole complex").
    // R563 (2026-08-25) then defined the unit he meant all along: ONE exercise in ONE set. Skipping
    // Bent Row in set 1 leaves Front Press in set 1 alone AND leaves Bent Row's set 2 serving. All
    // three of his reports describe the same trigger — a skip tapped on one row eating more than it.
    row.appendChild(p);
  }
  // Registry of rendered rows, keyed by the ORIGINAL exercise, so a swap can reach every set of that
  // exercise (QA-05), not just the row it was tapped from. Reset per render(); rebuilt rows re-register.
  var ROW_REG = {};
  var SHOWN_NOTE = {};   // per-render: the one-line note (#35) shows under an exercise's FIRST row only
  function regRow(entry) {
    var k = (entry.ex._alt_of || entry.ex).exercise;
    (ROW_REG[k] = ROW_REG[k] || []).push(entry);
  }

  // ---- Say it once (S17) ----
  // A coach writes a complex as "A1. Chest Supported Row 3×8 @80 / A2. Incline Bench 3×8 @135" —
  // each fact stated ONCE, and the rounds are understood. We were doing the opposite: because the
  // layout is round-major (round 1: row, bench / round 2: row, bench / …), every round redrew the
  // name, the level goal AND the Swap button — 3 rounds × 2 lifts × 3 facts = 18 restatements of 6.
  // The legend below states each exercise once; the rounds under it are pure logging.
  var LEG_REG = {};
  function legendRow(slot, ex, timer) {
    var lr = el('div', 'lg-row');
    var nm = el('button', 'ex-name lg-name', exLabel(ex)); nm.type = 'button';
    if (ex.video_url) nm.classList.add('has-video');
    nm.addEventListener('click', function () { openVideo(ex.video_url); });
    lr.appendChild(nm);
    // R618 CLOSED AS NOT-A-DEFECT (2026-08-26): this function is DEAD since 5ff164f ("reverse
    // S17") — LEG_REG is never seeded, so no legend ever renders and this gate can hide nothing
    // from an athlete. Left as-is for the R529 dead-code sweep; the live law (every rendered
    // exercise row carries ⇄) is pinned by swap.mjs arm 4.
    if ((ex.alternates && ex.alternates.length) || ex._alt_of) {
      var sw = el('button', 'swapbtn'); sw.type = 'button'; sw.innerHTML = '⇄ Swap';
      sw.addEventListener('click', function () { toggleSwap(lr, ex); });
      lr.appendChild(sw);
    }
    return lr;
  }
  // ONE-LINE COACH NOTE (#35), under the exercise name and only on its FIRST row (SHOWN_NOTE guards
  // it, since an exercise repeats across set-rounds). Phil types it in the Exercise Videos `note`
  // column; it WRAPS and never clips (L40 / PRINCIPLES #3 — the ellipsis clamp this comment used to
  // describe was removed, and j29 reds if it ever returns). Empty note or already-shown -> nothing.
  function noteUnder(row, ex, isMax) {
    // A max-reps movement (Accordion Squat, any 'max' alternate) has no rep target — it reads "0" until
    // the athlete fills it in, which alone looks broken. Show the instruction so it's obvious what to do.
    // Phil types a note in the Exercise Videos `note` column; that wins. Otherwise a max lift gets the
    // AMRAP instruction automatically. Phil raised this twice (2026-07-28).
    var note = ex.note || (isMax ? 'Do as many as you can' : '');
    if (!note || SHOWN_NOTE[ex.exercise]) return;
    SHOWN_NOTE[ex.exercise] = true;
    row.appendChild(el('div', 'ex-note', note));
  }
  // Build the row descriptor for one choice — either the original exercise, or an alternate carrying
  // its OWN dosing (Alternates-tab reps, no external load).
  // The Alternates tab's `reps` column is either a number (12), the word `max`, or the word `same`.
  // Phil 2026-07-18: "alternatives sometimes say same in workbook so should inherit same set #s and
  // reps and %s (back squat to front squat should be same)".
  //
  // `same` means this is the SAME LIFT done differently — Back Squat -> Front Squat — so it keeps the
  // whole prescription: load, reps, level goal and mode. The old code blanked target_load and set
  // level_goal to null for EVERY alternate, so swapping to Front Squat dropped the weight and the
  // goal on the floor and demoted it to an accessory. Anything else really is a different movement
  // with its own rep scheme, and keeps the old behaviour.
  function altIsSame(a) { return String(a && a.reps || '').trim().toLowerCase() === 'same'; }
  // R1708 — ON SINCE 2026-10-28: A49 PASS, PHIL'S OWN WORD IN THE DECISIONS TAB AT 13:55. A swapped
  // row that shows a distance goal and a distance box instead of a rep count is a kid's screen
  // (REFUSALS row 27), so this shipped false from 2026-10-27 until he answered — with it off, his
  // 20yd cell behaved EXACTLY as it did before this row (the alternate's reps arrived blank instead
  // of as the string '20yd', and both roads led to the same `numReps == null` branch — arm 10 of
  // qa/harness/f2-ydscheme.mjs still runs both and compares, so the hold stays provable after the
  // flip). HE ANSWERED AND THE FLIP IS THE WHOLE SHIP: nothing else in this row's diff moves, and
  // the bundle that carries this line is what a phone reads. Arm 11 is now DRIVEN BY HIS ANSWER
  // COLUMN rather than by a typed expectation — '' demands false, `pass` demands true, `no` demands
  // the code be gone — so neither this flag nor a later one of his can sit answered-and-unshipped
  // with a green rig beside it, which is the only way this line could have gone wrong.
  // ONE DOOR AND IT IS A LITERAL, for the reason R1707's own flag records: the journey seam drives
  // this declaration (`BP_FLAGS=R1708_ALT_DISTANCE=false`) to re-prove the hold, and it refuses a
  // flag it cannot find in exactly one place. Reversing line: this declaration, back to false.
  var R1708_ALT_DISTANCE = true;
  // F2 max_cont_s (R1742). His A55 answer, verbatim (2026-10-31): "no: a max of continuous seconds is
  // a timed tile with play, like a hold, never a note line." Alternates col M is the longest bout of
  // one movement in seconds. True: a curated alternate that carries one, and has no clock of its own
  // (no duration, no distance, not `same`), gets the hold's ▶ — it counts his seconds down, a tap
  // stops it early, and the set logs the reps and load he prescribed, as it does today. The seconds
  // are a clock, never a dose. A `same` alternate keeps the rung verbatim (his 08-05 law). HELD OFF
  // EVERY PHONE until he answers the A-id that carries the shot (rule 27). Reversing line: false.
  var R1742_ALT_MAXCONT_TILE = true;   // A57 pass (Phil, 2026-11-01); reversing line: false
  var D395_RUNG_ROOT = true;   // D395: a ladder rung picked from the swap menu logs as its lift's variant, never its own exercise; reversing line: false
  // F1 PHASE 6 (R1716) — the client half of the Speed seat, held off every phone until Phil answers
  // A53. False: `exerciseRow`'s dispatch reads the word 'conditioning' exactly as it has, so not one
  // rendered row moves. True: a served `mode: 'speed'` row — which no board in the Workbook carries,
  // because the engine flag of this same name holds the dose — renders through the distance row the
  // app already draws. GUARD: R1716_SPEED_SERVES=false. Reversing line: set this to false.
  var R1716_SPEED_SERVES = true;   // A53 pass (Phil, 2026-10-30 12:01); reversing line: false
  var F2_ONE_EFFORT = true;   // F2: a one-effort Work set draws no reps stepper (conditioningRow); A75 pass (Phil, 2026-11-09 13:19); reversing line: false
  var F31_DIST_LOGS = true;   // F31: a distance row (an athlete's Linear Hops 10 yd, Fri 11/13) gets the round's Log button; A77 pass (Phil, 2026-11-10 13:28); reversing line: false
  var F40_MARK = true;   // F40: a Run/Bike Work set's goal reads his Level Standards K mark (yd, W/lb); SHIPPED on his A85 pass (11-14) with D289/D290/D291; reversing line: false
  // F32 (F2 remainder; his 08-05 law "same = dose follows the athlete's current rung", D195 Level Standards the one home): a
  // `same` swap kept the rung's reps and rest but dropped its seconds and yards, so Run 2:1min x5 swapped to Bike drew
  // x1 and a ✓ instead of 120 s intervals, and Linear Hops 10 yd swapped to Dribbles lost its 10 yd. True: the
  // swapped row carries the rung's work_s and distance too. GUARD: held off every phone until his A-id answers (REFUSALS
  // row 27). Rig: qa/journeys/f32-samedose.mjs. Reversing line: F32_SAME_DOSE = false.
  var F32_SAME_DOSE = true;   // A78 pass (Phil, 2026-11-10 13:28); reversing line: false
  // R686 (Phil's Band Walks -> 90-90 SW swap, 2026-08-29): does this alternate arrive with NO rep
  // prescription of its own? swapTarget's blank-reps branch falls back to the OUTGOING lift's reps
  // (his 90-90 SW field read Band Walks' 15 against its own 5) — his law: a swap inherits the
  // INCOMING exercise's full prescription. When this is true, the tap handler asks exscheme for the
  // athlete's real prescription and reconciles, exactly like the searched path. Pure for the harness.
  function altNeedsScheme(a) {
    if (!a || a.main || altIsSame(a) || isMaxVal(a.reps)) return false;
    if (a.duration_s != null) return false;                       // duration IS the prescription (L39)
    // R1708 (F2 `yd scheme`): so is a DISTANCE. His `20yd` cell for Inchworms used to land here —
    // isNaN('20yd') is true, so this read "no prescription of its own" and asked exscheme for a
    // movement that exists in ONE cell of his whole Workbook, got nothing, and left the screen
    // showing Jefferson Curl's reps. The twenty yards IS the prescription; there is nothing to ask.
    if (R1708_ALT_DISTANCE && a.distance != null) return false;
    return a.reps === '' || a.reps == null || isNaN(a.reps);
  }
  function swapTarget(a, oEx, oT) {
    if (a.main) return { ex: oEx, t: oT };
    var same = altIsSame(a);
    // A "max" alternate (Alternates `reps` = max) must carry 'max' THROUGH the swap. The old code ran
    // isNaN('max') -> numReps null -> target_reps fell back to the ORIGINAL exercise's reps, which is
    // Phil's "single-leg calf raise bodyweight gave me 10 reps instead of max" (#29).
    var altMax = isMaxVal(a.reps);
    var numReps = (!altMax && a.reps !== '' && a.reps != null && !isNaN(a.reps)) ? Number(a.reps) : null;
    // R1708: a DISTANCE-prescribed alternate (Alternates `reps` = 20yd). It takes the one row the app
    // already has for "the number you record is a distance" — conditioningRow — rather than a second
    // distance control invented for the swap path; `mode: 'conditioning'` is how a row reaches it.
    var altDist = (R1708_ALT_DISTANCE && !same && a.distance != null && a.distance !== '' && !isNaN(a.distance)) ? Number(a.distance) : null;
    // R1742: his col M seconds, only where the row has no clock of its own. It rides on `t` beside the
    // dose and moves no number of it; exerciseRow turns it into the hold's ▶.
    var altMaxCont = (R1742_ALT_MAXCONT_TILE && !same && a.duration_s == null && altDist == null
                      && a.max_cont_s != null && isFinite(Number(a.max_cont_s)) && Number(a.max_cont_s) > 0)
                     ? Number(a.max_cont_s) : null;
    // R687 PREVENTION (Phil's 08-23 variant-identity law; the 08-24 mislabel forensics): a swap to
    // a sibling VARIANT restamps variant_name and keeps the ROOT as the exercise identity — never
    // forking the variant into a new exercise name, which orphans its history/PRs from the variant
    // grain AND its sets from the parent's weekly-cap fold. The search payload carries `root` for
    // Exercise Videos variants only; alternates (genuinely different movements) have none and keep
    // their own name with the blank variant stamp (the D-P3 rule, unchanged for them).
    // D395 (Phil 11-17..11-19, D396/D404/D421/D422/D428/D429): the swap menu's LADDER rungs (`reason: 'rung'`, R1306) are
    // the lift's own variants and carried no `root`, so Grace's 11/16 Front Rack Bulgarian Split Squat (her 3.1 rung, picked
    // from the menu) logged as its own exercise and stood on the Coach View as an orphan row. A rung's root is the lift it
    // was offered on; a shown name stamped as the variant is read back by the engine (_stampResolve_, R1267).
    var vRoot = String(a.root || ((D395_RUNG_ROOT && a.reason === 'rung') ? oEx.exercise : '') || '').trim();
    var isVariant = !!(vRoot && vRoot.toLowerCase() !== String(a.name || '').trim().toLowerCase());
    return {
      ex: { exercise: isVariant ? vRoot : a.name, display_name: a.name, athlete_name: a.name,
        variant_name: isVariant ? a.name : '',
        video_url: a.video_url || '', note: a.note || '', best_reps: a.best_reps,   // best_reps -> "Max" last+1 (#29)
        alternates: oEx.alternates,
        // NO ALTERNATE carries a level goal (Phil, 2026-07-28: "no alternates have level goal"). A
        // "same" alt keeps the set count, reps & %s, but not the original's level-goal weight — DB
        // Bulgarian Split Squat / 1-leg Step Down were showing BSS's / Step Down's goal, which is wrong.
        // A SEARCHED swap still carries its OWN prescription (a.level_goal from exscheme) when there is one.
        level_goal: (a.level_goal || null),
        mode: same ? oEx.mode : (altDist != null ? 'conditioning' : 'accessory'),   // R1708
        // A SEARCHED swap carries its own answer: Level Standards says whether that exercise is
        // loaded. Forcing false gave a reps-only Bent Row with nowhere to record the weight — a set
        // logged as "16 reps of Bent Row" is not a record of anything.
        // A `same` alt of a weighted lift stays weighted even though we blank the inherited load below:
        // `weighted` is otherwise inferred from target_load, so without this the blanked Front Squat
        // would read as a bodyweight lift and show reps where the load stepper belongs.
        wants_load: same ? (oEx.wants_load || (oT.target_load !== '' && oT.target_load != null))
                         : (a.wants_load === true),
        // R1032 (Phil's Friday 09-11, the Athlete Review §4: DB Walking Lunge swapped in for the split squat): the
        // server stamps `best_load` on every curated alternate (the athlete's own memory of THAT movement — R116,
        // 2026-07-24) and this read only `prefill_load`, which a numeric-reps alternate never fetches (R686). So the
        // curated path forgot the athlete every time: his lunge carried best_load 35 and prefilled 0. The exscheme
        // answer still wins when it exists; the memory is next; blank the first time (R116's second half).
        load_prefill: same ? oEx.load_prefill : (a.prefill_load != null ? a.prefill_load : (a.best_load != null ? a.best_load : undefined)),
        // D8: the alternate's OWN sidedness wins when the payload states it (the server stamps
        // each_side on searched swaps and, since @625, on slot alternates with an exact Exercise
        // Library row). Inheriting the original's flag split a bilateral swap-in into phantom L/R
        // rows and logged a two-sided swap-in as ONE row — half its evidence.
        rest_s: oEx.rest_s, each_side: (a.each_side != null ? !!a.each_side : oEx.each_side),
        _alt_of: oEx, _alt_t: oT },
      t: { set_no: oT.set_no, kind: oT.kind,
        // A `same` alternate serves the CURRENT RUNG'S DOSE VERBATIM — reps, %BW load, ramp — per set
        // (design/EQUIPMENT-FLOOR.md, Phil 2026-08-05: "same = dose follows the athlete's current rung").
        // oT is that rung's serve-time computation, so copying it per set IS the live rung read, warm-ups
        // included. This SUPERSEDES the 2026-07-24 "own best + 5" rule that blanked the load: under the
        // clearing law a same-swap (Back Squat for an SSB rung, Hex Bar for a barbell rung) must carry
        // the rung's exact numbers — the sanctioned path clears with them, the mercy path just doses.
        target_load: same ? oT.target_load
                          : (a.prefill_load != null ? a.prefill_load : ''),
        // L39 (Phil 2026-08-08, Resisted Drag): a duration-prescribed alternate ('60s') must never
        // fall back to the ORIGINAL exercise's reps — duration is the prescription.
        // R1708: `altDist != null` joins L39's duration clause in the one place that matters — the
        // branch that otherwise reads oT.target_reps, the OUTGOING lift's count.
        target_reps: altMax ? 'max' : ((a.duration_s != null || altDist != null) ? '' : (numReps == null ? oT.target_reps : numReps)),
        duration_s: same ? oT.duration_s : (a.duration_s != null ? a.duration_s : null),
        work_s: (F32_SAME_DOSE && same) ? oT.work_s : undefined,   // F32: the rung's seconds
        wants_distance: altDist != null ? true : ((F32_SAME_DOSE && same) ? oT.wants_distance : undefined),
        distance_goal: altDist != null ? altDist : ((F32_SAME_DOSE && same) ? oT.distance_goal : undefined),
        distance_unit: altDist != null ? (a.distance_unit || 'yd') : ((F32_SAME_DOSE && same) ? oT.distance_unit : undefined),
        max_cont_s: altMaxCont != null ? altMaxCont : undefined,   // R1742
        rest_s: oT.rest_s }
    };
  }
  // QA-05: apply the choice to EVERY set of that exercise in the session.
  // THE SWAP RECORD (R533, Phil 2026-08-24 verbatim): "swaps must leave a server-side event — who,
  // when, from→to; 'swaps leave none by design' is the gap that made the dips dispute possible; the
  // eyewitness must never be the only record." an athlete's Assisted Dips dispute was unresolvable
  // precisely because nothing on the server knew a swap had happened — the only account was Phil's
  // memory of watching her. This rides the same durable IndexedDB queue as sets and skips, so it
  // survives offline exactly as a logged set does, and it is a MARKER row (blank actuals, flag
  // `swap:<from> -> <to>`) so `_isMarkerFlag_` keeps it out of evidence at every reader.
  function postSwapEvent(slot, fromEx, toEx) {
    if (!fromEx || !toEx || fromEx === toEx) return;          // a no-op swap is not an event
    var sid = SESSION ? SESSION.session_id : '';
    if (!sid) { try { sid = sessionStorage.getItem('bp_open_session') || ''; } catch (eS) {} }
    if (!sid) return;
    try {
      qAdd({ log_id: uuid(), session_id: sid, complex_name: (slot && slot.complex_name) || '',
        exercise: fromEx, set_no: '', side: '', target_load: '', target_reps: '',
        actual_load: '', actual_reps: '', flag: 'swap:' + fromEx + ' -> ' + toEx, variant_name: '' })
        .then(function () { drain(); }).catch(function () {});
    } catch (eQ) {}
  }
  // F24 (Phil 2026-11-07, his ORDER 11-07 F3): "When an athlete picks the same alternate for the same lift on two consecutive
  // sessions, show once at the end of that set: 'Make <alternate> your default for <lift>? Yes / Not now'." The engine says WHEN
  // (`default_alt_ask` on the lift: today would be the second pick in a row since any Not now); the phone asks only after a set of
  // that alternate is logged today, once per session per lift. The answer is a MARKER row `default:<lift> -> <alt> yes|no` on the
  // same durable queue as a swap record (`default:` is in both marker vocabularies), so it is never a set. Yes is served from the
  // next mint. Reversing line: DEFAULT_ALT_ON = false. Shot: qa/journeys/f24-default-alt-shot.mjs.
  var DEFAULT_ALT_ON = true;   // ON: A107 pass 2026-11-18 13:31
  function defaultAltAfterSet(slot, ex, cur) {
    if (!DEFAULT_ALT_ON) return;
    try {
      var orig = (cur && cur._alt_of) || (ex && ex._alt_of) || ex;
      var a = orig && orig.default_alt_ask; if (!a || !a.alt || !a.lift) return;
      var got = (cur && orig && cur.exercise === orig.exercise) ? (cur.variant_name || '') : ((cur && cur.exercise) || '');
      if (String(got).trim().toLowerCase() !== String(a.alt).trim().toLowerCase()) return;
      var sid = SESSION ? SESSION.session_id : '';
      if (!sid) { try { sid = sessionStorage.getItem('bp_open_session') || ''; } catch (eS) {} }
      if (!sid) return;
      var k = 'bp_f24_asked|' + sid + '|' + a.lift;
      try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch (eL) {}
      var old = document.querySelector('.dalt-card'); if (old) old.remove();
      var card = el('div', 'dalt-card');
      card.appendChild(el('div', 'dalt-q', 'Make ' + a.alt + ' your default for ' + a.lift + '?'));
      card.appendChild(el('div', 'dalt-sub', 'You picked it two workouts in a row.'));
      var row = el('div', 'dalt-row');
      var yes = el('button', 'dalt-yes', 'Yes'); yes.type = 'button';
      var no = el('button', 'dalt-no', 'Not now'); no.type = 'button';
      var answer = function (word) {
        try {
          qAdd({ log_id: uuid(), session_id: sid, complex_name: (slot && slot.complex_name) || '',
            exercise: a.lift, set_no: '', side: '', target_load: '', target_reps: '',
            actual_load: '', actual_reps: '', flag: 'default:' + a.lift + ' -> ' + a.alt + ' ' + word, variant_name: '' })
            .then(function () { drain(); }).catch(function () {});
        } catch (eQ) {}
        card.remove();
        if (word === 'yes') toast(a.alt + ' is your default for ' + a.lift + ' from your next workout.');
      };
      yes.addEventListener('click', function () { answer('yes'); });
      no.addEventListener('click', function () { answer('no'); });
      row.appendChild(no); row.appendChild(yes);
      card.appendChild(row);
      document.body.appendChild(card);
    } catch (e) {}
  }
  // F24 THE PROFILE LIST: one row per default, "<lift> → <alt>", the date it was set, and Remove.
  function defaultsBlock(sec, list) {
    sec.innerHTML = '';
    if (!list.length) { sec.hidden = true; return; }
    sec.hidden = false;
    sec.appendChild(el('div', 'p-block-h', 'Your defaults'));
    list.forEach(function (d) {
      var row = el('div', 'dflt-row');
      var txt = el('div', 'dflt-txt');
      txt.appendChild(el('div', 'dflt-name', d.lift + ' → ' + d.alt));
      var ms = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d.set || ''));
      if (ms) txt.appendChild(el('div', 'dflt-set', 'since ' + Number(ms[2]) + '/' + Number(ms[3])));
      var rm = el('button', 'dflt-rm', 'Remove'); rm.type = 'button';
      rm.addEventListener('click', function () {
        if (!window.confirm('Stop serving ' + d.alt + ' for ' + d.lift + '? ' + d.lift + ' comes back from your next workout.')) return;
        rm.disabled = true;
        fetch(bpTagRead(cfg.WEBAPP_URL + '?action=default_remove&athlete=' + encodeURIComponent(athlete) +
              '&token=' + encodeURIComponent(token) + '&lift=' + encodeURIComponent(d.lift)))
          .then(function (r) { return r.json(); })
          .then(function (j) {
            if (j && j.ok) { row.remove(); toast(d.lift + ' is back from your next workout.'); if (!sec.querySelector('.dflt-row')) sec.hidden = true; }
            else { rm.disabled = false; toast('Could not remove — try again'); }
          })
          .catch(function () { rm.disabled = false; toast('Offline — try again when connected'); });
      });
      row.appendChild(txt); row.appendChild(rm);
      sec.appendChild(row);
    });
  }
  // F24 THE SERVE HALF (Phil 2026-11-07: "Yes → Athletes per-lift 'Serve alternate' cell; served from the next mint. Load = last
  // logged set of that alternate, progressed by the 10-21 rule. Never touches the main lift's level, BEST or RX"). The engine hands
  // `default_alt` {name, load, reps} on the lift; the phone makes the swap the athlete would have tapped, at that price, so the lift's
  // own prescription is untouched and every logged set is the alternate's own. The swap record posts once per workout per lift; a
  // tap back to the lift ("Keep original") holds the default off for that workout. Behind DEFAULT_ALT_ON.
  function defaultAltOf(ex) {
    var d = ex && ex.default_alt; if (!d || !d.name || d.refused) return null;
    var hit = null; (ex.alternates || []).forEach(function (a) { if (!hit && a && !a.main && String(a.name || '').toLowerCase() === String(d.name).toLowerCase()) hit = a; });
    if (!hit) return null;
    var a2 = {}; Object.keys(hit).forEach(function (k) { a2[k] = hit[k]; });
    if (d.load != null) a2.prefill_load = d.load;
    if (d.reps != null) a2.reps = d.reps;
    return a2;
  }
  // SWAP-SAVE (GRADER 12-06 06:12 row 463, Phil 06:11: "Mason swapped Overhead Press to Seated Overhead Press and the app saved those sets as Front
  // Press"). A swap lived only in the rendered rows, so a REOPENED workout was drawn as the planned card again (planned variant, planned target) with
  // the logged numbers put back into it, and a late set, an Update or a re-check went to Sessions under the planned variant (Mason_2026-11-27, sets 3
  // and 4: 'Front Press' 45 x 11 and 45 x 10 beside a target of 110 x 5; his next Front Press card then asked 55). Two halves. HERE: the engine names
  // the variant the lift's newest logged set was saved under (`logged_variant`; `logged_as` when the swap was to a different exercise), and the sets
  // still to do open on that card again, by the same code a tap runs, with no swap event written. IN exerciseRow: a set the server holds under
  // another name than the card's is saved, and unchecked, under THAT name on any later commit (`heldAs`), never with the planned card's target. Reversing line: delete this function, its call in the session render, and `heldAs` in exerciseRow.
  function serveLoggedSwaps() {
    Object.keys(ROW_REG).forEach(function (k) {
      try {
        var en = (ROW_REG[k] || [])[0]; if (!en || en.ex._alt_of) return;
        var lv = String(en.ex.logged_variant || en.ex.logged_as || '').trim().toLowerCase(); if (!lv) return;   // a rung of the lift, or a different exercise (`logged_as`)
        if (!(ROW_REG[k] || []).some(function (x) { return !x.row.classList.contains('done'); })) return;   // every set is logged: each saves under its own variant (heldAs)
        var hit = null; (en.ex.alternates || []).forEach(function (a) { if (!hit && a && !a.main && String(a.name || '').trim().toLowerCase() === lv) hit = a; });
        if (hit) applySwapAll(k, hit, { noEvent: true });
      } catch (e) {}
    });
  }
  function serveDefaultAlts(s) {
    if (!DEFAULT_ALT_ON) return;
    var sid = (s && (s.session_id || s.date)) || '';
    Object.keys(ROW_REG).forEach(function (k) {
      try {
        var en = (ROW_REG[k] || [])[0]; if (!en) return;
        var orig = en.ex._alt_of || en.ex, a = defaultAltOf(orig); if (!a) return;
        if (en.ex._alt_of) return;   // already on an alternate this render
        if (!(ROW_REG[k] || []).some(function (x) { return !x.row.classList.contains('done'); })) return;   // nothing left to serve it on
        var kOff = 'bp_f24_off|' + sid + '|' + orig.exercise, kPost = 'bp_f24_served|' + sid + '|' + orig.exercise, posted = false;
        try { if (localStorage.getItem(kOff)) return; posted = !!localStorage.getItem(kPost); localStorage.setItem(kPost, '1'); } catch (eL) {}
        applySwapAll(k, a, { noEvent: posted, byDefault: true });
      } catch (e) {}
    });
  }
  // R1489 (ORDER 10-09 item 1, an athlete 10/8 watched by Phil: pain on Trap 3 Raise, "the UE-pain alternates would not respond to a
  // tap"): `opts.fromRow` is the row whose Swap button was tapped. The record of that night (Sessions tab): TWELVE
  // `swap:Trap 3 Raise -> Forearm Slides` events with distinct log_ids, drained 22:48:11-22:48:35Z. j72 reproduces it in his
  // shape: he had just LOGGED set 1 (22:46:30Z), so the row in front of him was a done row — and a done row is never rebuilt
  // (R997, below), so the panel inside it stayed open, the only visible change was one round below the fold, and every re-tap
  // wrote a fresh event FROM `entries[0]` (the done row's never-changing prescription) instead of from what the sets still to
  // do were showing. Three rules now: the tapped panel ALWAYS closes; FROM is the lift on the first set still to do; an alternate
  // already in place writes nothing. A tap from a logged row also says where the change went. Reversing line: R1489_SWAP_READS = false.
  var R1489_SWAP_READS = true;
  function applySwapAll(key, a, opts) {
    try { setTimeout(function () { document.querySelectorAll('.round').forEach(function (rb) { syncRound(rb); }); }, 400); } catch (eSR) {}
    var entries = (ROW_REG[key] || []).slice();
    var fromRow = (opts && opts.fromRow) || null;
    var eLive = null;   // R1489: the first set still to do — its lift is what the athlete sees as "current"
    var keepSk = !!(opts && opts.keepSkipped);   // D322: a pain-skipped set stays skipped; the alternate takes the sets after it
    if (R1489_SWAP_READS) entries.forEach(function (en) { if (!eLive && !(en.row.classList.contains('done')) && !(keepSk && en.row.classList.contains('skipped'))) eLive = en; });
    var firstNew = null;
    try {
      var e0 = (R1489_SWAP_READS && eLive) ? eLive : entries[0];
      if (R1489_SWAP_READS) {
        // the tap READS as a tap: the panel it came from goes, even when its row is a logged one that stays (R997)
        try { document.querySelectorAll('.swap-panel').forEach(function (p) { p.remove(); }); } catch (eP) {}
        if (e0 && !eLive) { toast('Every set of ' + exLabel(e0.ex) + ' is already logged — nothing left to swap.'); return; }
      }
      if (e0) {
        // FROM is what is on screen NOW, not the prescribed original — otherwise a revert
        // ("Keep original") reads from==to and no event is written, losing exactly the half of the
        // record that says an athlete changed their mind back.
        var fromN = e0.ex.exercise;
        var toN = (a && a.main) ? ((e0.ex._alt_of || e0.ex).exercise) : (a && (a.name || a.exercise));
        // R1489: a TAP on the alternate already in place — the record is who/when/from->to, never a count of taps. Only a
        // tap (fromRow) returns here: the exscheme reconcile (R686/R633) re-applies the same name with its real reps and
        // must still rebuild — postSwapEvent's own from==to guard already keeps it off the record.
        if (R1489_SWAP_READS && fromRow && fromN && toN && String(fromN) === String(toN)) return;
        if (!(opts && opts.noEvent)) postSwapEvent(e0.slot, fromN, toN || '');
        // F24: the athlete tapping back to the lift itself holds the default off for this workout
        if (DEFAULT_ALT_ON && a && a.main && !(opts && opts.byDefault)) { try { var o24 = e0.ex._alt_of || e0.ex; if (o24.default_alt) localStorage.setItem('bp_f24_off|' + ((SESSION && (SESSION.session_id || SESSION.date)) || '') + '|' + o24.exercise, '1'); } catch (eO24) {} }
      }
    } catch (eSw) {}
    ROW_REG[key] = [];                      // the rebuilt rows re-register themselves
    // D5 (Phil, RESET 10-13, verbatim: "An alternate carries its reps, weight and notes EVERY TIME it
    // is chosen"). Reps and weight were carried already (R686/#29/L39, R1032/R116); the NOTE was
    // carried too — the server stamps it (R1379) and swapTarget hands it across — and then the RENDER
    // threw it away. SHOWN_NOTE is a one-shot guard set the first time a name's note reaches the
    // screen and cleared only on a whole-session render, so the SECOND time a name is built in one
    // session `noteUnder` returns early: tap "↩ Bar Dips" to go back and the lift's own coaching line
    // ("record ONLY 1st attempt, then rest 30 sec…") is simply absent, and so is a substitute's the
    // second time it is chosen. A rebuilt lift line is a FIRST render of whatever is now on it, so the
    // guard is freed for the incoming name once per rebuild — the note prints under the first set the
    // athlete still has to do, and the #35 law it exists for (once per line, never once per
    // set-round) is untouched, because only ONE of the rebuilt rows frees it.
    // THE BOUNDED CONSEQUENCE, named rather than discovered: where the same exercise is served in TWO
    // slots and the athlete swaps the second one, its note can now stand under both lines. That is the
    // honest reading of his sentence — each line a kid reads carries its own note — and it is the only
    // case this line changes beyond the swap itself.
    // Reversing line: delete the `delete SHOWN_NOTE[...]` below (BP_MUTANT=notesticky serves it that way).
    //
    // R1600 held this free behind an `ALT_NOTE_EVERY_ON` flag (declared false) from 2026-10-15, because
    // `ship-pwa.sh` copies pwa/app.js WHOLE and A28 was open — the next approved ship of any kid fix
    // would otherwise have carried an unanswered render to the Pages edge in the same bytes, which is
    // exactly what happened to D2's glyph at 08:06 on 10-16. R1618: A28 CAME BACK `pass` on
    // 2026-10-16, so the gate is DELETED rather than flipped to a dead `true` — R1617's shape on D2,
    // and for its reason: a condition that can now only read one way is still a condition, and the
    // one it guards is a kid's coaching note. The free is unconditional and still ONCE per rebuild,
    // so #35 holds. qa/harness/d5-alt-note-every-time.mjs reads this source and refuses a condition
    // reappearing on it; REFUSALS row 43 is the rule, and `BP_MUTANT=notesticky` serves the client
    // Phil reported (the note shown once a session, gone every choosing after).
    var noteFreed = false;
    entries.forEach(function (en) {
      // R997 (Phil 2026-09-12, red 3: "a swap … must never write the prescribed sets as logged"): a set the athlete
      // ALREADY LOGGED before the swap stays exactly as logged, under the lift they performed — it is never rebuilt
      // under the new name as a not-done row the round button would then commit at its prefill (his Friday: BSS 55×5
      // real at 21:52, swapped 21:53, the rebuilt set-1 row committed as a second pair at 21:54). The swapped-in lift
      // starts at the first set not yet done.
      if (en.row.classList.contains('done') || (keepSk && en.row.classList.contains('skipped'))) { ROW_REG[key].push(en); return; }
      var oEx = en.ex._alt_of || en.ex, oT = en.ex._alt_t || en.t;   // each set keeps its own set_no
      var tgt = swapTarget(a, oEx, oT);
      if (!noteFreed) { delete SHOWN_NOTE[tgt.ex.exercise]; noteFreed = true; }   // D5: see above
      var newRow = exerciseRow(en.slot, tgt.ex, tgt.t, en.timer, en.isASide);
      if (en.row.parentNode) en.row.replaceWith(newRow);
      if (!firstNew) firstNew = newRow;
    });
    // R1489: tapped from a logged row, the change landed on a set the athlete is not looking at — say so and show it
    if (R1489_SWAP_READS && firstNew && fromRow && fromRow.classList.contains('done')) {
      try { var lgE = entries[0] && (entries[0].ex._alt_of || entries[0].ex); toast(exLabel(firstNew._ex || { exercise: (a && a.main) ? (lgE ? lgE.exercise : '') : (a && (a.name || a.exercise)) }) + ' is in for the sets you have left.'); } catch (eT) {}
      try { firstNew.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (eS) {}
    }
    // The legend now owns the name/goal/Swap, so a swap has to redraw it too — otherwise the header
    // would still name the exercise you just swapped away from.
    var lg = LEG_REG[key];
    if (lg) {
      var lEx = lg.ex._alt_of || lg.ex;
      var tgt2 = swapTarget(a, lEx, (lEx.sets && lEx.sets[0]) || {});
      tgt2.ex.sets = lEx.sets;              // alternates carry no sets[]; the goal lookup needs them
      var newLeg = legendRow(lg.slot, tgt2.ex, lg.timer);
      if (lg.node.parentNode) lg.node.replaceWith(newLeg);
      LEG_REG[key] = { node: newLeg, ex: tgt2.ex, slot: lg.slot, timer: lg.timer };
    }
  }
  // PRINCIPLES 1: never show an internal code to an athlete. The Alternates `reason` column is a
  // MATCHING key with a fixed small vocabulary (equip / noequip / le_pain / ue_pain / none), so it
  // stays as codes for the engine — but the athlete must read plain words. Humanise the known codes;
  // pass anything else through unchanged, so Phil can still type a custom phrase in the sheet and it
  // shows as-is (that is the rule-1 escape hatch). `none` shows nothing — it is "just an alternative",
  // not a scenario. This lives in code, not the sheet, because Phil's sheet edits kept getting reverted
  // when the Alternates tab was regenerated and "le_pain" came back (feedback #28, more than once).
  var REASON_LABELS = { le_pain: 'Lower body pain', ue_pain: 'Upper body pain',
                        equip: 'Have equipment', noequip: 'No equipment', none: '', searched: '' };
  function reasonLabel(code) {
    var k = String(code == null ? '' : code).trim();
    return Object.prototype.hasOwnProperty.call(REASON_LABELS, k.toLowerCase()) ? REASON_LABELS[k.toLowerCase()] : k;
  }
  // HISTORY panel: "what did I do last time?" — the most-used Everfit feature (Phil 2026-07-25). Fetches
  // this exercise's past days on tap (Blueprint sessions + Everfit legacy, newest first) so a kid can
  // check "wait, what did I do last time" without leaving the workout.
  function fmtHistDate(d) {
    var m = String(d).match(/(\d{4})-(\d{2})-(\d{2})/); if (!m) return String(d || '');
    return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(m[2]) - 1] + ' ' + Number(m[3]);
  }
  function fmtHistSet(s) {
    // R584 — THE LOAD CARRIES ITS UNIT, per DESIGN.md rule 3's own vocabulary ("Log Set 5 · 105 lb ×
    // 4"): load first WITH "lb", reps after the ×. The bare "5×15" chip was read right-to-left by the
    // coach as "15 lbs" on an athlete's Side Raise (she lifts 5 per hand) — a number with no unit invites
    // whichever convention the reader brings, and Everfit's was reps×weight. Bodyweight sets keep the
    // bare rep count; that is the established convention everywhere else on the profile.
    if (s.load != null && s.load !== '') return s.load + ' lb × ' + (s.reps != null ? s.reps : '—');
    return (s.reps != null ? s.reps : '—');
  }
  function toggleHistory(row, ex) {
    var open = row.querySelector('.hist-panel');
    if (open) { open.remove(); return; }
    var sp = row.querySelector('.swap-panel'); if (sp) sp.remove();   // one panel at a time
    // History is for the exercise ON THE ROW RIGHT NOW — the swapped-in one, not the original. Phil,
    // 2026-07-28: swapped in a calf machine, history showed the 4" calf raise. `ex` is the current
    // exercise; `ex._alt_of` is the thing it replaced (used by the swap panel, NOT here).
    var panel = el('div', 'hist-panel');
    panel.appendChild(el('div', 'hist-h', 'History · ' + exLabel(ex)));
    var body = el('div', 'hist-body');
    panel.appendChild(body);
    row.appendChild(panel);
    // BY DATE (Phil, 2026-07-25): a row per day — the date on the left, then that day's sets in
    // order. No source tag; the date carries recency. Set counts vary because his Everfit logging
    // did (some days he did not log every set) — Phil accepts that; Blueprint days are consistent.
    // Nothing here is bold — history is reference; the only bold on screen is what he logs today.
    function paint(days) {
      body.innerHTML = '';
      // VARIANT GRAIN (Phil 2026-08-23, his 12" Box Cossack): variants are different exercises, so
      // the panel shows the SERVED variant's own days — a day labeled with a different variant is
      // another exercise's history (his 18" days rendered under a "12"" header he had never done).
      // Unlabeled legacy days (pre-variant logging) stay visible for any variant.
      var vGrain = String(ex.variant_name || '').trim().toLowerCase();
      if (vGrain) days = days.filter(function (day) {
        // STRICT (Phil 2026-08-23 L124 proof): "if my one real 12\" session is all that exists,
        // one row is the correct render" — unlabeled legacy days are nobody's history.
        var dv = String(day.variant || '').trim().toLowerCase();
        return dv === vGrain;
      });
      if (!days.length) { body.appendChild(el('div', 'hist-note', 'No history yet — first time.')); return; }
      days.forEach(function (day) {
        var line = el('div', 'hist-row');
        line.appendChild(el('span', 'hist-date', fmtHistDate(day.date)));
        var sets = el('div', 'hist-sets');
        (day.sets || []).forEach(function (s) { sets.appendChild(el('span', 'hist-set', fmtHistSet(s))); });
        line.appendChild(sets);
        body.appendChild(line);
      });
    }
    // U4(a) — THE PANEL OPENS FROM LOCAL STATE, AT 0s (Phil 2026-08-15 ruling). The session payload
    // now carries `history` keyed by exercise (server-side L186), so the most-used feature in the app
    // costs no round trip at all mid-set. The fetch below is the FALLBACK, not the path: it runs for a
    // swapped-in alternate, for a bundle the server time-boxed, and for an older build's payload.
    var local = SESSION && SESSION.history && SESSION.history[ex.exercise];
    if (local) { paint(local); return; }
    body.appendChild(el('div', 'hist-note', 'Loading…'));
    // F1(a) — RETRY, AND AN HONEST FAILURE THE ATHLETE CAN ACT ON. This was a bare `fetch` whose only
    // catch said "Could not load history." — no retry, no distinction between a throttled Apps Script
    // (an HTML error page, which r.json() throws on) and being genuinely offline, and nothing to tap.
    // Phil and an athlete both hit it and force-closed the app for what was a hiccup. `fetchJson` already
    // rides out the hiccup with two retries and classifies the failure; the panel now uses it and
    // offers the tap, exactly as the profile detail panel has since 2026-08-05.
    fetchJson(readUrl() + '?action=history&athlete=' + encodeURIComponent(athlete) +
              '&token=' + encodeURIComponent(token) + '&exercise=' + encodeURIComponent(ex.exercise))
      .then(function (d) {
        if (d && d.ok && d.days) { paint(d.days); return; }
        body.innerHTML = '';
        body.appendChild(el('div', 'hist-note', (d && d.error === 'server') ? SERVER_HICCUP : 'Offline — reconnect to see history.'));
        var again = el('button', 'hist-retry', 'Try again'); again.type = 'button';
        again.addEventListener('click', function (evt) {
          evt.stopPropagation();
          panel.remove();            // toggleHistory rebuilds the panel from scratch — one code path, not two
          toggleHistory(row, ex);
        });
        body.appendChild(again);
      });
  }
  // The tap on a curated alternate, the swap panel's and D322's pain panel's: every set still to do becomes it, then its own
  // prescription is fetched where his tab left the reps blank. `opts` is applySwapAll's (fromRow, keepSkipped).
  function swapToAlt(origEx, a, opts) {
    applySwapAll(origEx.exercise, a, opts);   // R1489: the tapped row — a logged one stays, and the tap must still read
    // R686: a curated alternate with a blank reps cell applies instantly (above) but must not
    // STAY on the outgoing lift's reps — fetch the incoming lift's own prescription and
    // reconcile untouched rows, the searched path's proven pattern (R633/R634).
    if (altNeedsScheme(a)) {
      fetch(bpTagRead(cfg.WEBAPP_URL + '?action=exscheme&athlete=' + encodeURIComponent(athlete) +
            '&token=' + encodeURIComponent(token) + '&exercise=' + encodeURIComponent(a.name) + '&sets=3', 'exscheme'))   // R1724: the swap is ALREADY on the screen (applySwapAll above) and this read reconciles untouched rows behind it — nobody is waiting on it, so it never claims the device word
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d || !d.ok || d.reps == null) return;          // nothing better than what stands
          var ents = ROW_REG[origEx.exercise] || [];
          var touched = ents.some(function (en) {
            return en.row.classList.contains('done') || en.row.querySelector('.stepper.confirmed');
          });
          if (touched) return;                                // the athlete's screen wins (R533)
          applySwapAll(origEx.exercise, {
            name: a.name, video_url: a.video_url || '', note: a.note || '', reason: a.reason,
            best_reps: (d.best_reps != null ? d.best_reps : a.best_reps),
            reps: d.reps,
            wants_load: (a.wants_load === true) || !!d.wants_load,
            prefill_load: (d.load != null ? d.load : (a.prefill_load != null ? a.prefill_load : null)),
            level_goal: null,                                 // "no alternates have level goal" (Phil 2026-07-28)
            duration_s: (d.duration_s != null ? d.duration_s : null),
            each_side: a.each_side
          }, { keepSkipped: !!(opts && opts.keepSkipped) });
        })
        .catch(function () {});
    }
  }
  // Swap panel: pick a reason-tagged alternate → every set of that exercise becomes it, with the
  // alternate's own dosing. "Keep original" reverts. Works from an alternate row too (_alt_of).
  // PRINCIPLES 2: the list shows only the reason + movement — never the dosing.
  // D171: `onPick`, when a screen hands one, IS the whole answer to a tap: the Regen module takes the same menu and search, and has
  // no ROW_REG row, no reps and no scheme to reconcile. Absent, every line below is the workout's as it was.
  function toggleSwap(row, ex, onPick) {
    var open = row.querySelector('.swap-panel');
    if (open) { open.remove(); return; }
    var origEx = ex._alt_of || ex;
    var panel = el('div', 'swap-panel');
    panel.appendChild(el('div', 'swap-h', 'Change exercise'));
    var opts = [{ main: true }].concat(origEx.alternates || []);
    opts.forEach(function (a) {
      var b = el('button', 'swap-opt'); b.type = 'button';
      if (a.main) {
        b.appendChild(el('span', 'swap-name', '↩ ' + exLabel(origEx)));
      } else {
        // Phil: "alternatives have catgories (i.e. equip) which should all be cpas w diff font to
        // differentiate exercise name after it." The reason and the movement were one run-on string
        // ("Upper-body pain: blackburns"), so the category read as part of the name.
        // R1306 (Phil 2026-09-29 item 3): the menu now carries every rung of the lift's OWN ladder
        // beside his substitute movements. A rung is tagged `rung` by the server and wears its level
        // instead of a reason ("LADDER 3.2"), because it is the same lift at another height — which is
        // the thing an athlete could not find. DESIGN.md rule 8: the level is coach-facing, so it rides the
        // quiet category chip, never the name lane.
        var rl = a.reason === 'rung' ? ('Ladder ' + (a.level || '')).trim() : reasonLabel(a.reason);
        if (rl) b.appendChild(el('span', 'swap-cat', rl));
        b.appendChild(el('span', 'swap-name', a.name));
        // A `same` alternate keeps the whole prescription — worth saying, because it's the difference
        // between "swap and keep your working weight" and "swap into an accessory".
        if (!onPick && altIsSame(a)) b.appendChild(el('span', 'swap-same', 'same sets & reps'));   // D171: a module has minutes, no sets to keep
        // "each with its note" — his own coach line for that movement, from the tab. Quiet, under the
        // name, and only when he has typed one (DESIGN.md rule 8).
        if (a.note) b.appendChild(el('span', 'swap-note', a.note));
      }
      b.addEventListener('click', function () {
        if (onPick) { onPick(a.main ? null : a); return; }
        swapToAlt(origEx, a, { fromRow: row });
      });
      panel.appendChild(b);
    });

    // SEARCH ANY EXERCISE — DONE.md #19. Phil's reason-tagged alternates stay first, because "my knee
    // hurts" should surface the right movement without the athlete having to know one. But a curated
    // list cannot cover a gym missing a rack, so this is the way out when it does not.
    var find = el('div', 'swap-find');
    var inp = document.createElement('input');
    inp.type = 'search'; inp.className = 'swap-q'; inp.placeholder = 'Search any exercise…';
    inp.setAttribute('aria-label', 'Search any exercise');
    inp.autocomplete = 'off'; inp.autocapitalize = 'none'; inp.spellcheck = false;
    var hits = el('div', 'swap-hits');
    find.appendChild(inp); find.appendChild(hits);
    panel.appendChild(find);

    var already = {};
    (origEx.alternates || []).forEach(function (a) { already[String(a.name || '').toLowerCase()] = 1; });
    already[String(origEx.exercise || '').toLowerCase()] = 1;

    function paint(list, note) {
      hits.innerHTML = '';
      if (note) { hits.appendChild(el('div', 'swap-note', note)); return; }
      // Keep the last result clear of the fixed bottom nav. Without this the final match sits behind
      // it and reads as "no more results" — the athlete simply never sees the one they wanted.
      list.slice(0, 12).forEach(function (x) {
        var hb = el('button', 'swap-opt'); hb.type = 'button';
        if (x.region || x.tier_class) hb.appendChild(el('span', 'swap-cat', x.region || x.tier_class));
        hb.appendChild(el('span', 'swap-name', x.display_name || x.exercise));
        hb.addEventListener('click', function () {
          if (onPick) { onPick({ name: x.display_name || x.exercise, video_url: x.video_url || '' }); return; }
          // INHERIT THE REAL PRESCRIPTION. Phil: "that exercise I choose should inherit the reps...
          // single-leg calf raise gave me 10 reps instead of max." Carrying only the ORIGINAL row's
          // numbers meant swapping a duration carry into Bent Row produced a load box and NO reps box,
          // and the set logged with reps blank. Ask the server what this athlete's prescription for
          // that lift actually is — the same getScheme that prescribes everything else — rather than
          // inventing a default here.
          hb.disabled = true;
          // The exscheme fetch is slow (5-13s). Without a visible cue the disabled button reads as
          // "didn't register", so an athlete kept tapping (Phil, 2026-07-28). Show a spinner on the chosen
          // row and block the rest, so it plainly reads as "working".
          hb.classList.add('loading');
          hb.appendChild(el('span', 'swap-spin'));
          hits.querySelectorAll('.swap-opt').forEach(function (b) { if (b !== hb) b.disabled = true; });
          // Whether a searched swap gets a weight field is DATA, not a guess: the Alternates 'weighted'
          // (Y/N) column and a variant's loaded root drive x.wants_load from the server (Phil, 2026-07-27:
          // "add a column G under Alternates for weighted exercises").
          // R1182 (Phil 2026-09-20 item 1, verbatim: "a swap opens at the weight he last did it with"): the session payload carries
          // every name the athlete has lifted under → the weight they last did it with (last_loads, lowercased: exercise and variant
          // names); the swap opens at it NOW, by the swapped-in name or its root, and a weight he has lifted means a weight field.
          // The exscheme answer (the server's own last-load read, the same rule) still reconciles below while rows are untouched.
          var lastL = null;
          try { var ll = (SESSION && SESSION.last_loads) || {}; lastL = ll[String(x.exercise || '').trim().toLowerCase()];
                if (lastL == null && x.root) lastL = ll[String(x.root).trim().toLowerCase()]; } catch (eLL) { lastL = null; }
          var fallback = { name: x.exercise, root: x.root || '', video_url: x.video_url || '', reps: x.default_reps,
                           wants_load: (x.wants_load === true) || (lastL != null && lastL > 0), reason: 'searched',
                           prefill_load: (lastL != null && lastL > 0 ? lastL : null) };
          // R633 (an athlete's ~15s dips swap, on a cold just-deployed backend): the swap applies NOW,
          // from the library row the panel already holds — in-workout actions are <2s perceived.
          // The exscheme answer (the athlete's real prescription, 5-13s cold) RECONCILES the rows
          // in the background, and only while they are untouched: once a set is logged or a
          // stepper confirmed, the athlete's screen wins (the R533 mid-set discipline).
          applySwapAll(origEx.exercise, fallback, { fromRow: row });   // R1489
          fetch(bpTagRead(cfg.WEBAPP_URL + '?action=exscheme&athlete=' + encodeURIComponent(athlete) +
                '&token=' + encodeURIComponent(token) + '&exercise=' + encodeURIComponent(x.exercise) + '&sets=3', 'exscheme'))   // R1724: same reconcile, searched path — the fallback already serves the screen (R633), so this trip is behind the athlete's back
            .then(function (r) { return r.json(); })
            .then(function (d) {
              if (!d || !d.ok) return;                       // the fallback already serves
              var ents = ROW_REG[origEx.exercise] || [];
              var touched = ents.some(function (en) {
                return en.row.classList.contains('done') || en.row.querySelector('.stepper.confirmed');
              });
              if (touched) return;
              applySwapAll(origEx.exercise, {
                name: x.exercise, root: x.root || '', video_url: x.video_url || '', reason: 'searched',
                best_reps: (d.best_reps != null ? d.best_reps : null),   // R634: the athlete's own variant basis rides the swap
                reps: (d.reps != null ? d.reps : x.default_reps),
                wants_load: (x.wants_load === true) || !!d.wants_load,   // weighted column OR Level Standards
                prefill_load: (d.load != null ? d.load : null),
                level_goal: d.level_goal || null,
                duration_s: (d.duration_s != null ? d.duration_s : null)
              });
            })
            .catch(function () {});
        });
        hits.appendChild(hb);
      });
      if (!list.length) hits.appendChild(el('div', 'swap-note', 'No exercise matches that.'));
      try { hits.scrollTop = 0; find.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }

    var typing = null;
    // Number words and digits are the same to a searching athlete. The library carries BOTH "1 Leg
    // Squat" and "Single Leg RDL", so "one leg", "single leg" and "1 leg" must all find both (Phil,
    // 2026-07-27: "If I put in one leg, will one leg squat come up?"). Normalise every form to a digit.
    function normEx(s) {
      return String(s || '').toLowerCase()
        .replace(/\bsingle\b/g, '1').replace(/\bone\b/g, '1').replace(/\btwo\b/g, '2')
        .replace(/\bthree\b/g, '3').replace(/\bfour\b/g, '4');
    }
    inp.addEventListener('input', function () {
      var q = inp.value.trim().toLowerCase();
      clearTimeout(typing);
      if (q.length < 2) { hits.innerHTML = ''; return; }
      var nq = normEx(q);
      typing = setTimeout(function () {
        exerciseList(function (all, err) {
          if (err) return paint([], 'Offline — search needs a connection.');
          paint(all.filter(function (x) {
            if (already[String(x.exercise || '').toLowerCase()]) return false;   // already offered above
            return normEx(String(x.display_name || '') + ' ' + String(x.exercise || '')).indexOf(nq) >= 0;
          }));
        });
      }, 120);
    });

    row.appendChild(panel);
    return panel;
  }

  // The library, fetched once and cached. ~95 rows, so it costs one request per athlete per device and
  // then nothing — and a cached copy means search still works in a gym with no signal.
  var EXLIST = null;
  function exerciseList(cb) {
    if (EXLIST) return cb(EXLIST, null);
    try {
      var raw = localStorage.getItem('bp_exlist_' + CACHE_V + '_' + athlete);
      if (raw) { EXLIST = JSON.parse(raw).list; if (EXLIST && EXLIST.length) cb(EXLIST, null); }
    } catch (e) {}
    // R1724: THE WORD THIS LEG EARNS DEPENDS ON ITS OWN RUN. If the cache above already called back,
    // the search panel is up and this trip is a refresh nobody waits on; with no cache it IS the wait.
    var served = !!(EXLIST && EXLIST.length);
    fetch(bpTagRead(readUrl() + '?action=exercises&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token), served ? 'exlist' : ''))
      .then(function (r) { return r.json(); }).then(function (d) {
        if (!d.ok || !d.exercises) { if (!EXLIST) cb([], 'bad'); return; }
        EXLIST = d.exercises;
        try { localStorage.setItem('bp_exlist_' + CACHE_V + '_' + athlete, JSON.stringify({ at: Date.now(), list: EXLIST })); } catch (e) {}
        cb(EXLIST, null);
      }).catch(function () { if (!EXLIST) cb([], 'offline'); });
  }

  // Conditioning: rolling work/rest timer runs all reps hands-free, then log distance.
  // This is the one place where TIME IS THE EXERCISE (30s on / 60s off), so every phase change
  // gets a sound + vibration + banner — you can't be expected to watch a button in the gym.
  // `silent` = this phase begins on the athlete's own tap, so the tap IS the cue (U6/L171). Every
  // LATER phase flip is a real expiry and still sounds — that is the half you cannot watch a button for.
  function cuePhase(p, silent) {
    if (!silent) beep();
    if (p === 'WORK') timerAlert('GO', 'work');
    else timerAlert('REST', 'recover', 'rest');
  }
  function startIntervals(btn, reps, work, rest, done) {
    primeAudio();                                          // unlock audio on the starting tap (iOS)
    btn.disabled = true; btn.classList.add('holding');
    var seq = [];
    for (var i = 0; i < reps; i++) { seq.push({ p: 'WORK', s: work || 0 }); if (i < reps - 1 && rest > 0) seq.push({ p: 'REST', s: rest }); }
    if (!seq.length) { btn.disabled = false; btn.classList.remove('holding'); done(0); return; }
    var idx = 0, rem = seq[0].s, totalWork = 0;
    cuePhase(seq[0].p, true);                              // banner only — the starting tap already told them (L171)
    var iv = setInterval(function () {
      var cur = seq[idx];
      btn.textContent = cur.p + ' ' + Math.max(0, Math.round(rem * 10) / 10) + 's';   // D276: a work time is tenths (2.4 s); never print float noise
      if (cur.p === 'WORK') totalWork++;
      rem--;
      if (rem < 0) {
        idx++;
        if (idx >= seq.length) {                           // all intervals done
          clearInterval(iv); btn.disabled = false; btn.classList.remove('holding');
          beep(); timerAlert('Done', 'intervals complete');
          done(totalWork); return;
        }
        rem = seq[idx].s;
        cuePhase(seq[idx].p);                              // sound + banner on every WORK<->REST change
      }
    }, 1000);
  }
  // F36: THE TIMED WORK SERIES. From the tapped set to the block's last undone set, each set runs holdLeadIn (his Thresholds
  // `hold lead-in s`, 3-2-1 beeps, go beep), counts his work time in tenths, buzzes, logs the set through the row's own
  // _commit (the A75 tile's x1, exactly what Log Set posts), then counts his rest on the next set's ▶ and repeats. A tap on
  // the running ▶ stops the series; the sets already buzzed stay logged. Leaving the workout stops it with no beep and no set.
  var F36_TIMED_WORK = true;   // F36: the timed Work tile; SHIPPED on his A79 pass (11-13 13:38, REFUSALS row 27); reversing line: false
  function startTimedWork(row) {
    var host = row.closest('.slot') || row.parentNode, me = row._f36;
    var series = [].slice.call(host.querySelectorAll('.ex-row.cond')).filter(function (r) {
      return r._f36 && r._f36.ex === me.ex && r._f36.set >= me.set && !r.classList.contains('done');
    }).sort(function (a, b) { return a._f36.set - b._f36.set; });
    if (!series.length) return;
    primeAudio(); requestWake();
    var i = 0, iv = null, stopped = false, btn = null, inLead = false;
    HOLDS_RUNNING++;                                       // a re-render must not detach the series mid-set
    function end() {
      if (iv) { clearInterval(iv); iv = null; }
      if (btn) { btn.classList.remove('holding'); btn.removeEventListener('click', stop); delete btn.dataset.phase; if (!btn.classList.contains('done')) btn.textContent = '▶'; }
      HOLDS_RUNNING = Math.max(0, HOLDS_RUNNING - 1);
    }
    function stop(ev) {
      if (ev) ev.stopPropagation(); if (stopped) return; stopped = true;
      if (inLead && btn) btn._leadStop = true;             // the lead-in's own clock ends silently, no go beep
      end(); miniToast('Stopped');
    }
    function arm(b) {
      if (btn) { btn.classList.remove('holding'); btn.removeEventListener('click', stop); delete btn.dataset.phase; }
      btn = b; btn.classList.add('holding'); btn.dataset.phase = 'lead'; btn.addEventListener('click', stop);
    }
    function countdown(secs, phase, tick, fin) {           // tenths on the button, wall-clock exact (2.4 s is 2.4 s)
      var t0 = Date.now(), ms = secs * 1000;               // the button is the hold tile's ▶ and never grows: seconds only; the toast names the phase
      btn.dataset.phase = phase;
      btn.textContent = secs.toFixed(secs % 1 ? 1 : 0) + 's';
      iv = setInterval(function () {
        if (stopped) return;
        if (!btn.isConnected) { stopped = true; end(); return; }   // left the workout: no beep, no set
        var left = Math.max(0, ms - (Date.now() - t0));
        btn.textContent = (secs % 1 ? (left / 1000).toFixed(1) : String(Math.ceil(left / 1000))) + 's';
        if (tick) tick(left);
        if (left <= 0) { clearInterval(iv); iv = null; fin(); }
      }, 100);
    }
    function rep() {
      var r = series[i]; arm(r._f36.check);
      inLead = true;
      holdLeadIn(btn, function () {
        inLead = false;
        if (stopped || !btn.isConnected) { if (!stopped) { stopped = true; end(); } return; }
        btn.classList.add('holding');
        var ticks = F37_BEAT_COUNT ? [1000, 667, 333] : [];     // F37: 3 ticks in the last second before the buzzer
        countdown(r._f36.work, 'go', ticks.length ? function (left) {
          if (ticks.length && left <= ticks[0]) { ticks.shift(); tickCue(); }   // one per 100 ms frame: three apart, never stacked
        } : null, function () {
          beep(); timerAlert('Time', 'set ' + r._f36.set);        // the buzzer at his time
          if (r._f36.commit) r._f36.commit();                     // F41: a Run/Bike set logs its interval's time
          else if (r._commit) r._commit();                        // logs this set (x1), same row Log Set posts
          i++;
          if (i >= series.length) { end(); if (F37_BEAT_COUNT) beatCount(me.ex, F38_LEVEL_PASS ? blockSets(host, me.ex) : series.length, me.work, me.cx, me.mark, me.nomark); else timerAlert('Done', 'all sets logged'); return; }
          if (!(r._f36.rest > 0)) { rep(); return; }
          arm(series[i]._f36.check);
          miniToast('Rest ' + r._f36.rest + ' s');
          countdown(r._f36.rest, 'rest', null, function () { if (!stopped) rep(); });
        });
      });
    }
    rep();
  }
  // F37 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: 3 ticks in the last second before the buzzer. At the end the
  // athlete enters how many reps beat the buzzer."). The ticks ride F36's go countdown above. At the end of the series a card
  // fixed on the body (the refused card's placement, so a repaint cannot tear it out) asks how many of the N beat his time:
  // a stepper 0..N starting at N, one Save. The answer is kept on the phone per session and exercise (bp_f37_beat); F39
  // carries it to Sessions. GUARD: F37_BEAT_COUNT=false, held off every phone until his A-id answers (REFUSALS row 27).
  // Reversing line: F37_BEAT_COUNT = false.
  var F37_BEAT_COUNT = true;   // F37: SHIPPED on his A80 pass (11-13 13:38, REFUSALS row 27); reversing line: false
  // F38 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: a level passes when every rep beat the time. Reps, time and
  // rest come from Level Standards H, K and N."). The count is asked over EVERY set the block serves (his H: the engine's
  // _workDose_ lays sets = H, work_s = K, rest_s = N), not over the sets left when the ▶ was tapped, so a set logged by
  // Log Set before the ▶ still counts against the pass. A pass is all H of H; the card says which, live, and Save keeps
  // `pass` beside the count for F39 (Sessions, and the level move at the next mint). GUARD: F38_LEVEL_PASS=false, held off
  // every phone until his A-id answers (REFUSALS row 27). Reversing line: F38_LEVEL_PASS = false.
  var F38_LEVEL_PASS = true;   // F38: SHIPPED on his A81 pass (11-13 13:38, REFUSALS row 27); reversing line: false
  // F39 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: log reps made and the target time to Sessions. A pass moves the
  // level at the next mint, like any lift."). Save on the count card also queues ONE Sessions row for the block, through the
  // same logRows queue every set rides: flag `beat:<made>/<of>@<K>s`, plus ` pass` / ` no pass` when F38 judged it, on the
  // block's exercise and session with a blank set and blank actuals. It is a MARKER (the server's _MARKER_FLAG_PREFIXES and
  // MARKER_FLAG_PREFIXES below, pinned word for word by qa/harness/marker-flags.mjs): the sprints already landed as x1 at each
  // buzzer, so the count is a record beside them and no census counts it as a set. The level move reads it at the mint (the
  // engine half). GUARD: F39_BEAT_LOGS=false, held off every phone until his A-id answers (REFUSALS row 27), and the server
  // must know `beat:` first or D133 refuses the blank row. Reversing line: F39_BEAT_LOGS = false.
  var F39_BEAT_LOGS = true;   // 11-13 run 2: shipped; the engine's `beat:` is on the kid door @1503 (clasp pull read).
  // F41: the timed series on a Run/Bike row that carries his K mark (see conditioningRow). Reversing line: F41_MARK_BUZZER = false.
  var F41_MARK_BUZZER = true;   // F41: SHIPPED on his A83 pass (11-13) under D303 ("One tap runs every rep; one end card asks how many made it"); reversing line: false
  // F42 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: Bike shows total watts (mark x the athlete's BW); the athlete does
  // no math. A blank K counts as done, no pass."). (1) A Bike mark reads the engine's `watts` (his K x her Athletes BW cell, whole
  // watts: 1.43 W/lb x 155 lb is "222 W") on the goal line, the count card and the Sessions marker; no BW cell, no watts, and it
  // keeps W/lb. (2) A Run or Bike interval whose K is blank rides the same ▶; at the end the card asks nothing: every set is done,
  // and it says no pass (there is no mark to reach). Save queues the marker `beat:<N>/<N>@<s>s=nomark no pass`.
  // GUARD: F42_WATTS=false, held off every phone until his A-id answers (REFUSALS row 27). Reversing line: F42_WATTS = false.
  var F42_WATTS = true;   // F42: SHIPPED on his A84 pass (11-13) under D303; reversing line: false
  var D303_NO_BOX = true;   // D303: a timed Run/Bike tile on the ▶ draws no reps box. Reversing line: false
  function markText(m) {   // F40's mark as the tile prints it; F42: Bike in total watts
    if (!m || !(Number(m.value) > 0)) return '';
    if (F42_WATTS && m.unit === 'W/lb' && Number(m.watts) > 0) return Math.round(Number(m.watts)) + ' W';
    return (m.unit === 'yd' ? Math.round(Number(m.value)) : Number(m.value)) + ' ' + (m.unit || '');
  }
  function mmss(s) {   // D289: 600 -> "10:00", 180 -> "3:00"
    s = Math.round(Number(s) || 0);
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  // F43 (Phil 2026-11-13, his FEATURE line, verbatim: "Every Work tile shows four fields: Goal, Work, Rest, Reps. Goal = time to
  // beat (sprints), yards (Run), watts (Bike)."). Every Work set (mode conditioning) reads one line of four labelled fields under its
  // name. GOAL: a sprint's time to beat (its work_s, June's Sprint 20yd "2.4 s"), a Run's K mark in whole yards, a Bike's K mark
  // in total watts (his K x her BW, the engine's `watts`; W/lb when she has no BW cell), else his distance cell, else "—".
  // WORK: a sprint's distance off its name ("20 yd"), an interval's or a duration's clock ("10:00"). REST: his rest as a clock.
  // REPS: his reps (H), "Max" on a max set. The PRESCRIBED and WORK lanes leave the row; the input and the buttons are untouched.
  // GUARD: F43_FOUR_FIELDS=false, held off every phone until his A-id answers (REFUSALS row 27). Reversing line: F43_FOUR_FIELDS = false.
  var F43_FOUR_FIELDS = true;   // F43: SHIPPED on his A87 pass (11-14) under D299 ("Deploy it and A87 by 12:00 today"); reversing line: false
  var D302_ONE_CARD = true;   // D302: a timed one-effort block reads its reps once, on the tile. Reversing line: false
  var D305_COND_VIDEO = true;   // D305: a Work or Speed tile's name opens its clip, as a lift's does. Reversing line: false
  var D334_COURSE = true;   // D334: Agility 5-10-5's WORK reads its course, 20 yd. Reversing line: false
  function work4Fields(ex, t, oneEffortShape, distGoal) {
    var m = t.mark && Number(t.mark.value) > 0 ? t.mark : null, ws = Number(t.work_s) || 0, nm = String(ex.exercise || '');
    var nameDist = /(\d+)\s*(yd|m)\b/i.exec(nm), sprint = oneEffortShape && !!nameDist;
    var oneTimed = oneEffortShape && ws > 0 && !m;   // D299: Agility 5-10-5's Goal is his 5.7 s too; Work is its distance or "—"
    var goal = ((sprint || oneTimed) && ws > 0) ? (ws + ' s')
      : m ? ((m.unit === 'W/lb' && Number(m.watts) > 0) ? Math.round(Number(m.watts)) + ' W' : markText(m))
      : (distGoal || '—');
    // D334 (Phil 2026-11-14, verbatim: "D302 prints "WORK —" on Agility 5-10-5. A87 has a value in all four fields."). A drill
    // named by its yard legs (Agility 5-10-5) carries its course as a sprint's name does: WORK reads the legs summed, 20 yd.
    // Reversing line: D334_COURSE = false.
    var legs = D334_COURSE && /\b\d+(?:-\d+)+\b/.exec(nm);
    var course = legs ? legs[0].split('-').reduce(function (a, b) { return a + Number(b); }, 0) + ' yd' : '';
    var work = sprint ? (nameDist[1] + ' ' + nameDist[2].toLowerCase())
      : oneTimed ? (course || '—')
      : ws > 0 ? mmss(ws) : (Number(t.duration_s) > 0 ? mmss(t.duration_s) : '—');
    var rest = Number(t.rest_s) > 0 ? mmss(t.rest_s) : '—';
    var tr = t.target_reps, reps = isMaxVal(tr) ? 'Max' : ((tr != null && tr !== '') ? String(tr) : '—');
    // D302 (Phil 2026-11-14, verbatim: "Agility tile states the dose four times: "PRESCRIBED 1x5.7s", WORK 5.7s, REPS 1, sets
    // 1-8. Show the A87 fields only."). A timed one-effort block (Agility 5-10-5 1x5.7s x8, Sprint 20yd 1x2.4s x8) is one card:
    // REPS is every rep in the block (8), and its later sets print no Next/Set line (roundSummary). Reversing line: D302_ONE_CARD = false.
    if (D302_ONE_CARD && (sprint || oneTimed) && Number(tr) === 1) {
      var blk = (ex.targets || ex.sets || []).filter(function (x) { return Number(x.work_s) > 0 && Number(x.target_reps) === 1; });
      if (blk.length > 1) reps = String(blk.length);
    }
    return [['Goal', goal], ['Work', work], ['Rest', rest], ['Reps', reps]];
  }
  function beatFlag(made, of, workS, judged, mark, nomark) {   // F41: a mark row reads `beat:2/2@600s=2339yd pass`; F42: `=nomark no pass`
    if (nomark) return 'beat:' + of + '/' + of + '@' + workS + 's=nomark no pass';
    return 'beat:' + made + '/' + of + '@' + workS + 's' + (mark ? '=' + String(mark).replace(/\s+/g, '') : '') + (judged ? (made >= of && of > 0 ? ' pass' : ' no pass') : '');
  }
  function blockSets(host, exName) {
    return [].slice.call(host.querySelectorAll('.ex-row.cond')).filter(function (r) { return r._f36 && r._f36.ex === exName; }).length;
  }
  // C48-WORK-TIME (GRADER 12-10 07:18 row 567; his Canon C48): EVERY TIMED WORK BLOCK ENDS IN ITS COUNT. The card was asked only
  // where the ▶ series ran to its last set, so a block finished by Log Set, or stopped part-way (June's Agility 3 Cone, 3 of 6,
  // 11-14), or whose card was never saved, left no marker in Sessions. On: (1) the block's last set logged with no series running
  // asks the card; (2) Finish asks it, once, for each timed work block with a set logged and no count saved. Same marker.
  // HIS WORDS FOR THE CARD (GRADER 12-10 11:02 row 574 item 2, replacing A146's): 'How many reps did you finish before the buzzer?',
  // no seconds in the question or the pass line, and the card starts at all reps at each of the three ends. A block she saves no
  // count for is not judged (his Canon C48; small/Work.gs levels). A147 PASS (Phil 12-10 12:11, GRADER row 575 item 1): on.
  // Reversing line: C48_BLOCK_END = false.
  var C48_BLOCK_END = true;
  function beatSaved(exName) {
    try { return !!JSON.parse(localStorage.getItem('bp_f37_beat') || '{}')[String(SESSION && SESSION.session_id) + '|' + exName]; } catch (e) { return false; }
  }
  function beatOwed() {   // timed work blocks on the screen with a set logged and no count saved
    var g = {}, order = [];
    [].slice.call(document.querySelectorAll('.ex-row.cond')).forEach(function (r) { if (!r._f36) return;
      var k = r._f36.ex; if (!g[k]) { g[k] = { f: r._f36, of: 0, done: 0 }; order.push(k); } g[k].of++; if (r.classList.contains('done')) g[k].done++; });
    return order.map(function (k) { return g[k]; }).filter(function (b) { return b.done > 0 && !beatSaved(b.f.ex); });
  }
  function beatAskOwed(owed, then) {   // one card after another, then on
    var b = owed.shift(); if (!b) { then(); return; }
    beatCount(b.f.ex, b.of, b.f.work, b.f.cx, b.f.mark, b.f.nomark, function () { beatAskOwed(owed, then); });
  }
  function beatCount(exName, of, workS, cx, mark, nomark, then) {
    var old = document.querySelector('.beat-card'); if (old) old.remove();
    var n = of, card = el('div', 'beat-card'), bz = C48_BLOCK_END;   // row 574: the buzzer's words, no seconds
    card.appendChild(el('div', 'beat-line', nomark ? ('All ' + of + ' done') : mark ? ('How many reached ' + mark + '?') : bz ? 'How many reps did you finish before the buzzer?' : ('How many beat ' + workS + ' s?')));   // F41: a mark row asks for the mark; F42: a blank K asks nothing
    var st = el('div', 'stepper beat-step'), minus = el('button', 'step', '−'), val = el('span', 'val', String(n) + ' of ' + of), plus = el('button', 'step', '+');
    minus.type = plus.type = 'button';
    var verdict = F38_LEVEL_PASS ? el('div', 'beat-verdict') : null;
    function show() { val.textContent = n + ' of ' + of; minus.disabled = n <= 0; plus.disabled = n >= of;
      if (verdict && !nomark) { var ok = n >= of && of > 0; verdict.className = 'beat-verdict ' + (ok ? 'pass' : 'nopass');
        verdict.textContent = mark ? (ok ? 'Level pass: every rep reached ' + mark : 'No pass: all ' + of + ' must reach ' + mark)
          : bz ? (ok ? 'Level pass: every rep beat the buzzer' : 'No pass: all ' + of + ' must beat the buzzer')
          : (ok ? 'Level pass: every rep beat ' + workS + ' s' : 'No pass: all ' + of + ' must beat ' + workS + ' s'); } }
    minus.addEventListener('click', function () { if (n > 0) { n--; show(); } });
    plus.addEventListener('click', function () { if (n < of) { n++; show(); } });
    st.appendChild(minus); st.appendChild(val); st.appendChild(plus); if (!nomark) card.appendChild(st);
    if (nomark) verdict = el('div', 'beat-verdict nopass', 'No pass: no mark is set for this level');   // F42: done, no pass
    if (verdict) card.appendChild(verdict);
    var save = el('button', 'beat-save', 'Save'); save.type = 'button';
    save.addEventListener('click', function () {
      try {
        var all = JSON.parse(localStorage.getItem('bp_f37_beat') || '{}');
        all[String(SESSION && SESSION.session_id) + '|' + exName] = { made: n, of: of, work_s: workS, at: new Date().toISOString() };
        if (mark) all[String(SESSION && SESSION.session_id) + '|' + exName].mark = mark;
        if (F38_LEVEL_PASS || nomark) all[String(SESSION && SESSION.session_id) + '|' + exName].pass = !nomark && n >= of && of > 0;
        if (nomark) all[String(SESSION && SESSION.session_id) + '|' + exName].nomark = true;
        localStorage.setItem('bp_f37_beat', JSON.stringify(all));
      } catch (e) {}
      if (F39_BEAT_LOGS) {   // F39: the block's count reaches Sessions as one marker row, on the set queue
        var bSid = SESSION ? SESSION.session_id : '';
        if (!bSid) { try { bSid = sessionStorage.getItem('bp_open_session') || ''; } catch (eB) {} }
        if (bSid) logRows([{ log_id: uuid(), session_id: bSid, complex_name: cx || '', exercise: exName, set_no: '', side: '',
          target_load: '', target_reps: '', actual_load: '', actual_reps: '', flag: beatFlag(n, of, workS, F38_LEVEL_PASS, mark, nomark), variant_name: '' }]);
      }
      card.remove(); miniToast(nomark ? (of + ' of ' + of + ' done') : (n + ' of ' + of + (mark ? ' reached ' + mark : bz ? ' beat the buzzer' : ' beat ' + workS + ' s')));
      if (then) then();
    });
    card.appendChild(save);
    show(); document.body.appendChild(card);
  }
  function conditioningRow(slot, ex, t, timer) {
    // Same two lines and the same four columns as a lifting row (rule 6). Running's actual is the
    // DISTANCE, its secondary is the time — so it lands in column b under every other lift's weight.
    var row = el('div', 'ex-row cond');
    var l1 = el('div', 'l1');
    // D305 (Phil 2026-11-14, verbatim: "P0 June's Work day shows no video on any warm-up or Work tile. Exercise Videos
    // holds them. Link every tile today."): this row drew its name as a bare span, so every Work tile and, under
    // R1716, every Speed warm-up lost the clip the engine already serves. Same name as exerciseRow's: a tappable
    // `.ex-name.has-video` when there IS a clip, the plain name when there is none. Reversing line: D305_COND_VIDEO = false.
    if (D305_COND_VIDEO && ex.video_url) {
      var nmV = el('button', 'ex-name has-video', exLabel(ex)); nmV.type = 'button';
      nmV.addEventListener('click', function () { openVideo(ex.video_url); });
      l1.appendChild(nmV);
    } else {
      l1.appendChild(el('span', 'ex-name', exLabel(ex)));
    }
    // A conditioning row is swappable too — Depth Jump had no swap icon at all (Phil 2026-07-27:
    // "Depth jump has no swap option ... every exercise needs that swap icon"). The row registers below
    // so a swap replaces every set of it, exactly like a lifting row (QA-05).
    var sw = el('button', 'swapbtn'); sw.type = 'button'; sw.innerHTML = '⇄';
    sw.title = 'Change exercise';
    sw.addEventListener('click', function () { toggleSwap(row, ex); });
    l1.appendChild(sw);
    var hb = el('button', 'histbtn'); hb.type = 'button'; hb.innerHTML = '🕐';   // "what did I do last time" (#history)
    hb.title = 'History — what you did last time';
    hb.addEventListener('click', function () { toggleHistory(row, ex); });
    l1.appendChild(hb);
    row.appendChild(l1);
    noteUnder(row, ex, isMaxVal(t.target_reps));
    // R1708: a DISTANCE prescription says the distance. Without this the label fell through to the
    // rep branch and read "1 reps" over a distance box — the two halves of one row contradicting each
    // other, and neither of them Phil's number. His cell says 20yd, so the goal line says 20 yd.
    var distGoal = (t.distance_goal != null && t.distance_goal !== '')
      ? (t.distance_goal + ' ' + (t.distance_unit || 'yd')) : '';
    // F40 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: Bike and Run rows read their mark from Level Standards K: yards
    // for Run, watts per lb of BW for Bike."). A Run or Bike set read "1×600s" (the interval's seconds, already on the work lane);
    // its goal is now his K mark, "2370 yd" or "1.65 W/lb" (the engine's `mark`, D278). Bike's total watts are F42.
    // GUARD: F40_MARK=false, held off every phone until his A-id answers (REFUSALS row 27). Reversing line: F40_MARK = false.
    // A yard mark reads whole (his K 2339.29 is "2339 yd"); watts per lb keep his hundredths.
    var markGoal = (F40_MARK && t.mark && Number(t.mark.value) > 0) ? markText(t.mark) : '';   // F42: Bike reads total watts
    var scheme = distGoal ? distGoal : markGoal ? markGoal
      : (t.duration_s ? (Math.round(t.duration_s / 60) + ' min')
      : ((t.target_reps || 1) + (t.work_s ? ('×' + t.work_s + 's') : ' reps')));
    var dist = { v: '' }, repsOut = { v: '' };
    var l2 = el('div', 'l2');
    // Only a DISTANCE prescription gets a distance box. Depth Jump ("4x") and Overhead Slam ("6x")
    // are rep counts — drawing a distance field for them asked the athlete for a number that does
    // not exist. Phil: "no distance, just reps you put in for overhead slam or depth jump."
    var wantsDist = !!t.wants_distance;
    // A PURE REP COUNT gets the same control as a stability row. Phil 2026-07-22: "The depth jump
    // overhead slam showed prescribed reps, and the reps box was really wide. There should just be one
    // box for reps, just like the stability exercises, like band pull apart or band walks. Just make
    // it the same way."
    //
    // A free-text number input was both wider and a different interaction from every other rep on the
    // screen, and it duplicated the number: "prescribed 4 reps" sat next to an empty box whose
    // placeholder was also 4. One stepper, pre-filled with the prescription, is the whole row — you
    // tap it to confirm 4, or +/- to say what you actually did (rule 2b, same as every other row).
    var isPureReps = !wantsDist && !t.duration_s && !t.work_s;
    // F2 (Phil 11-08, D196-D201): a Work set of ONE effort (an athlete's Sprint 40yd x5: reps 1, rest 55, no work_s) drew a reps
    // stepper at 1 and read "1 reps" on every set — the one-rep set he refused by name 07-21. One effort has nothing to
    // count: the tile reads x1 and his rest, and the round's Log button logs the prescription. GUARD: held off every phone
    // until his A-id answers (REFUSALS row 27). Reversing line: F2_ONE_EFFORT = false.
    // P0-JUNE-SPRINTLOG-1112 (2026-11-12 run 2): once his Level Standards K holds a run time, the door serves the sprint work_s
    // (June's Sprint 20yd 2.4 s, Sprint 40yd 6 s), which made isPureReps false and drew a reps box, a hidden Start and NO Log
    // button: her Fri 11/13 sprints could not be logged. A timed set whose NAME carries its distance (Sprint 20yd, 60yd Shuttle,
    // Sprint 300m: one effort over a distance against a clock, the engine's own D229 walk-back reading) is still one effort; it
    // draws the tile he passed as A75 (x1 and his rest), unchanged. An interval named by its time (Run 2:1min, Bike: his A78
    // "1x120s") keeps its own tile. The buzzer at his time is F36's tile, asked on its own.
    // Reversing line: `isPureReps` back in place of `oneEffortShape` below.
    // D299 (Phil 2026-11-14, verbatim: "The timed tile I passed 11-13 (A79-A81, A83, A84) is not on June's phone at 04:44. Deploy
    // it and A87 by 12:00 today."). Her Sat 11/14 Agility 5-10-5 and Agility 3 Cone carry his K time (5.7 s) but no yd/m in the
    // name, so they drew the old PRESCRIBED/WORK/REPS tile and no ▶. The engine's own unit tell (D278: Sprint, Shuttle, Agility
    // -> K is seconds) is one effort; an interval is named by its time (Run 10:3min, Bike 60:60s) or is a Run/Bike mark row.
    // Reversing line: D299_AGILITY_ONE = false.
    var D299_AGILITY_ONE = true, exNm = String(ex.exercise || '');
    var oneEffortShape = isPureReps || (!wantsDist && !t.duration_s && t.work_s > 0 && (/\d\s*(yd|m)\b/i.test(exNm)
      || (D299_AGILITY_ONE && !(t.mark && Number(t.mark.value) > 0) && !/^(Run|Bike)\b/i.test(exNm)
          && !/\d\s*:\s*\d|\d\s*(s|sec|min)\b/i.test(exNm))));
    var oneEffort = F2_ONE_EFFORT && oneEffortShape && ex.mode === 'conditioning' && Number(t.target_reps) === 1;
    if (oneEffort) {
      l2.appendChild(lane('c-goal', 'prescribed', el('span', 'cv goal-v', '×1')));
      l2.appendChild(lane('c-actual', t.rest_s ? 'rest' : '', t.rest_s ? el('span', 'cv', t.rest_s + ' s') : null));
    } else if (isPureReps) {
      var tr = t.target_reps;
      // MAX reps (#29): the goal is literally "Max", and the input PRE-FILLS with one more than the
      // athlete did last time (best logged reps + 1), or 0 if they have never done it — so a teenager
      // sees a concrete number to beat, not the word "max" they have to interpret and tap.
      var isMaxLift = isMaxVal(tr);
      var lastReps = Number(ex.best_reps) || 0;
      var repState = { reps: isMaxLift ? (lastReps ? lastReps + 1 : 0)
                                       : ((tr != null && tr !== '') ? Number(tr) : '') };
      var st = stepper(repState, 'reps', 1, '', 'unconfirmed',
        // R1297: TYPING IS TOUCHING. The round's Log button was armed only by the stepper's own click
        // listener below; a thumb that taps the field and types a number fires click too, but a typed
        // correction that never re-taps (dictation, a paste, a second digit after a redraw) would have
        // left the row unconfirmed and the button naming a row the athlete had just answered.
        function () { repsOut.v = repState.reps; if (row) { row._confirmed = true; syncRound(row.closest('.round')); } },
        (ex.best_reps || t.target_reps), true, true);   // tap-to-type, whole reps
      l2.appendChild(lane('c-goal', '', isMaxLift ? el('span', 'goal-max', 'Max') : null));
      l2.appendChild(lane('c-actual', 'reps', st));
    } else {
    var di = el('input', wantsDist ? 'dist-in' : 'reps-in'); di.type = 'number';
    // R1708: the prescribed distance is the box's own placeholder when there is one — same as every
    // rep box on the screen, which shows the number you are being asked for rather than a dash.
    di.placeholder = wantsDist ? (distGoal ? String(t.distance_goal) : '—') : String(t.target_reps || '');
    di.inputMode = wantsDist ? 'decimal' : 'numeric';
    di.addEventListener('input', function () { if (wantsDist) dist.v = di.value; else repsOut.v = di.value; });
    // D290 (Phil 2026-11-13, his A82 answer, verbatim: "A82 tile: "2339 yd" has no label and collides with the Reps box at 390
    // wide. Label it Goal, on its own line."). A marked Run/Bike set's mark leaves the narrow PRESCRIBED lane for a GOAL line of
    // its own under the name; the reps and work lanes take the row. Rides F40_MARK's guard. Reversing line: `markLine = false`.
    var markLine = !!markGoal && !distGoal && !F43_FOUR_FIELDS;   // F43: Goal is one of the four fields
    if (markLine) {
      var ml = el('div', 'mark-line');
      ml.appendChild(el('span', 'lane-l', 'goal'));
      ml.appendChild(el('span', 'cv mark-v', markGoal));
      row.appendChild(ml);
      row.classList.add('mark-row');
    }
    l2.appendChild(lane('c-goal', markLine ? '' : 'prescribed', markLine ? null : el('span', 'cv goal-v', scheme)));
    l2.appendChild(lane('c-actual', wantsDist ? 'distance' : (F43_FOUR_FIELDS && ex.mode === 'conditioning' ? 'reps done' : 'reps'), di));   // F43: REPS is his field above
    }
    // D289 (Phil 2026-11-13, his A82 answer, verbatim: "A82 tile shows Work as "600s" and shows no Rest. Show Work 10:00 and
    // Rest 3:00; the 13:00 on the button is their sum."). A marked Run/Bike set reads its work and rest as a clock, rest under
    // work in the same lane, so the two add up to the Start Complex time. Rides F40_MARK's guard. Reversing line: `markClock = false`.
    var markClock = !!markGoal && Number(t.work_s) > 0;
    var secLane = lane('c-second', oneEffort ? '' : (t.duration_s ? 'time' : (t.work_s ? 'work' : '')),
      oneEffort ? null : (t.duration_s ? el('span', 'cv', Math.round(t.duration_s / 60) + ' min')
        : (t.work_s ? el('span', 'cv', markClock ? mmss(t.work_s) : (t.work_s + 's')) : null)));
    if (markClock && Number(t.rest_s) > 0) {
      secLane.appendChild(el('span', 'lane-l', 'rest'));
      secLane.appendChild(el('span', 'cv rest-v', mmss(t.rest_s)));
    }
    l2.appendChild(secLane);
    if (F43_FOUR_FIELDS && ex.mode === 'conditioning') {   // F43: GOAL · WORK · REST · REPS under the name; the l2 lanes keep only the input
      var f4 = work4Fields(ex, t, oneEffortShape, distGoal), w4 = el('div', 'work4');
      f4.forEach(function (f) { var c = el('div', 'w4-cell w4-' + f[0].toLowerCase()); c.appendChild(el('span', 'lane-l', f[0])); c.appendChild(el('span', 'cv', f[1])); w4.appendChild(c); });
      row.appendChild(w4);
      row.classList.add('work4-row');
      if (oneEffort) row.classList.add('w4-noinput');   // one effort: nothing to type, the round's Log button logs it
    }
    row.appendChild(l2);
    // F36 (Phil 2026-11-12, his FEATURE line): a timed one-effort Work set (June's Sprint 20yd at his Level Standards K 2.4 s)
    // keeps the A75 tile and gains a ▶: one tap runs his hold-tile lead-in, go, the buzzer at his time, logs the set, counts his
    // rest, and repeats through every set of the block, hands-free. Log Set still logs a set with no clock.
    // GUARD: F36_TIMED_WORK=false, held off every phone until his A-id answers (REFUSALS row 27).
    // Reversing line: F36_TIMED_WORK = false.
    // F41 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: on those rows the buzzer ends the interval in the name; a rep
    // counts if the athlete reached the mark by then."). A Run or Bike set carrying his K mark (F40's `mark`) rides the same ▶:
    // the buzzer sounds at the interval in the name (the engine lays work_s from it: Run 10:3min is 600 s, Bike 60:60s 60 s), the
    // set logs with that time, his rest runs, and the count card asks how many reached the mark. A row with no mark keeps Start.
    // It rides F36's series and F37's card, so it moves nothing until those flags are on too.
    // GUARD: F41_MARK_BUZZER=false, held off every phone until his A-id answers (REFUSALS row 27). Reversing line: F41_MARK_BUZZER = false.
    var markRow = F41_MARK_BUZZER && !oneEffort && !wantsDist && !t.duration_s && Number(t.work_s) > 0
      && t.mark && Number(t.mark.value) > 0 && ex.mode === 'conditioning';
    // F42: a Run or Bike interval with his K blank rides the same ▶ and is done with no pass (see F42_WATTS).
    var noMark = F42_WATTS && F41_MARK_BUZZER && !markRow && !oneEffort && !wantsDist && !t.duration_s && Number(t.work_s) > 0
      && !(t.mark && Number(t.mark.value) > 0) && ex.mode === 'conditioning' && /^(Run|Bike)\b/i.test(String(ex.exercise || ''));
    if (noMark) markRow = true;
    var timedWork = F36_TIMED_WORK && (oneEffort || markRow) && Number(t.work_s) > 0;
    // D303 (Phil 2026-11-14, verbatim: "No editable Reps or Reps Done box on a timed Work tile. One tap runs every rep; one end card
    // asks how many made it."). A Run/Bike row on the ▶ (F41/F42) drew F43's "reps done" box beside the ▶; the ▶ runs every set
    // and F37's card asks how many reached his mark, so the row takes no number. Reversing line: D303_NO_BOX = false.
    if (D303_NO_BOX && timedWork && markRow && F43_FOUR_FIELDS) row.classList.add('w4-noinput');   // D303: the ▶ and the end card are the whole tile
    var check = el('button', 'check cond-go' + (timedWork ? ' dur' : ''), timedWork ? '▶' : ((t.work_s && !oneEffort) ? 'Start' : (t.duration_s ? ('Start ' + Math.round(t.duration_s / 60) + 'm') : '✓'))); check.type = 'button';
    if (timedWork) row._f36 = { work: Number(t.work_s), rest: Number(t.rest_s) || 0, set: Number(t.set_no) || 0, check: check, ex: ex.exercise, cx: (slot && slot.complex_name) || '', one: oneEffort,
      mark: (markRow && !noMark) ? markText(t.mark) : '', nomark: noMark,
      commit: markRow ? function () { if (!row.classList.contains('done')) logIt(Number(t.work_s)); } : null };   // F41: logs the interval's time; the round's Log button is untouched
    if (oneEffort) {   // no number to pass through (rule 2b), so the row is confirmed as drawn
      row._commit = function () { if (!row.classList.contains('done')) logIt(0); };
      row._isDur = false; row._confirmed = true;
      row._sum = function () { return { name: (ex.athlete_name || ex.display_name || ex.exercise), val: '×1' }; };
    } else if (isPureReps) {
      // Phil: "it still doesn't let me save the set like on the others. When you tap the boxes, it
      // puts log set." A pure rep count has no timer to start, so it is an ordinary row — the round's
      // one Log button should record it along with everything else in that round (rule 2b). Timed and
      // interval rows keep their own Start control, because there the timer IS the exercise.
      row._commit = function () { if (!row.classList.contains('done')) logIt(0); };
      row._isDur = false;
      // The round button names the field it is waiting on ("Tap Woodchop's reps"). Without _needs it
      // read "Tap Depth Jump's undefined" — Phil, 2026-07-22 — because a conditioning row was given
      // everything the round button consults EXCEPT the word for what it wants.
      row._needs = 'reps';
      // The round's Log button stays disabled until every row in it is CONFIRMED (rule 2b — you
      // cannot record a lift you did not do without passing through the number). A conditioning row
      // never set this flag, so the button was permanently disabled and Phil had to hunt for the
      // row's own control: "it still doesn't let me save the set like on the others."
      row._confirmed = false;
      st.addEventListener('click', function () { row._confirmed = true; syncRound(row.closest('.round')); });
      row._sum = function () {
        var v = repState.reps;
        return { name: (ex.athlete_name || ex.display_name || ex.exercise), val: (v === '' || v == null ? '—' : v) + ' reps' };
      };
    }
    // F31 (2026-11-09 run 2; F2 remainder, rebuilt from 20f4f601e after A67 no): A DISTANCE ROW HAS NO CONTROL. The row's ✓ is
    // hidden (`.ex-row .check:not(.dur)`, R1111) and only a pure reps row hands the round a `_commit`, so a Speed seat in yards
    // draws no Log button. A67 was refused because no board held one; an athlete's Fri 11/13 and Sat 11/14 boards now hold four
    // (Linear Hops 10 yd, A Skips 10 yd, Lateral Hops 5 yd, Crossover Skips 10 yd). The round's one Log button takes the row, and
    // an untouched box logs his prescribed yards (a blank distance would be refused at write, D133); a number she types wins.
    // GUARD: F31_DIST_LOGS=false, held off every phone until his A-id answers (REFUSALS row 27).
    // BP_FLAGS=F31_DIST_LOGS=true arms it for qa/journeys/f2-speedlog.mjs. Reversing line: F31_DIST_LOGS = false.
    if (F31_DIST_LOGS && wantsDist && !t.duration_s && !t.work_s) {
      row._commit = function () { if (!row.classList.contains('done')) logIt(0); };
      row._isDur = false; row._needs = 'distance'; row._confirmed = false; row._blocks = false;
      row._sum = function () {
        var v = dist.v || t.distance_goal;
        return { name: (ex.athlete_name || ex.display_name || ex.exercise), val: (v === '' || v == null ? '—' : v) + ' ' + (t.distance_unit || 'yd') };
      };
      di.addEventListener('input', function () { row._confirmed = true; syncRound(row.closest('.round')); });
    }
    function logIt(dur) {
      // log the reps the athlete actually did (falling back to the prescription), and a distance ONLY
      // when the prescription was a distance
      var rawReps = (!wantsDist && repsOut.v !== '' && repsOut.v != null) ? repsOut.v : t.target_reps;
      // Never log the word. An untouched "max" means the athlete did not tell us the count, so the
      // reps go blank rather than as a string no report can read.
      // R1708: a distance-prescribed row logs NO reps. `Number('')` is 0, so without this the swap
      // would have written a 0-rep set beside the distance — a row no report can read as anything.
      // Keyed on distance_goal, a key only the R1708 swap path sets, so no existing row moves.
      var doneReps = (t.distance_goal != null && t.distance_goal !== '') ? ''
        : (isMaxVal(rawReps) ? '' : Number(rawReps));
      var l = mkLog(slot, ex.exercise, t, { load: '', reps: doneReps }, ex.variant_name);
      if (!l) return;                         // athlete left the workout mid-interval; nothing to log
      l.duration_s = dur || ''; l.distance = wantsDist ? (dist.v || (F31_DIST_LOGS ? t.distance_goal : '') || '') : '';
      if (arguments.length > 1 && arguments[1] != null && arguments[1] > 0) l.duration_s2 = arguments[1];
      LOCAL_DONE[doneKey(SESSION && SESSION.session_id, slot, ex.exercise, t.set_no)] = true;
      logRows(splitSides(l, freshEachSide(slot, ex.exercise, ex.each_side))); row.classList.add('done'); check.classList.add('done'); check.textContent = '✓';
      // COLLAPSE. refocus() is what recomputes a round and folds it away once every row in it is done,
      // and the lifting commit() has always called it — this one never did. So a complex collapsed and
      // a warm-up containing a carry or a Depth Jump did not, which is exactly the split Phil saw:
      // "complex 3 and complex 2 collapsed, it just didn't do that for the warm-up sets."
      refocus();
      if (C48_BLOCK_END && row._f36 && !HOLDS_RUNNING) {   // C48-WORK-TIME: the block's last set, logged with no series running, asks its count
        var owedB = beatOwed().filter(function (b) { return b.f.ex === ex.exercise && b.done >= b.of; });
        if (owedB.length) beatAskOwed(owedB, function () {});
      }
    }
    check.addEventListener('click', function () {
      if (check.classList.contains('done') || check.disabled) return;
      if (check.classList.contains('holding')) return;   // same orphan-timer guard as the lifting row
      if (check._side2arm) return;                     // armed for side 2 (each-side carry)
      if (timedWork) { startTimedWork(row); return; }   // F36
      if (t.work_s && !oneEffort) startIntervals(check, t.target_reps || 1, t.work_s, t.rest_s || 0, logIt);
      else if (t.duration_s) {
        if (ex.each_side) {
          startHold(check, t.duration_s, function (h1) {
            miniToast('Side 1 done — ▶ other side');
            check.textContent = '▶2'; check._side2arm = true;
            var second = function (ev) {
              ev.stopPropagation();
              if (check.classList.contains('holding') || check.classList.contains('done')) return;
              check._side2arm = false; check.removeEventListener('click', second);
              startHold(check, t.duration_s, function (h2) { logIt(h1, h2); });
            };
            check.addEventListener('click', second);
          });
        } else startHold(check, t.duration_s, function (h1) { logIt(h1); });
      }
      else logIt('');
    });
    l1.appendChild(check);   // same as a lifting row: the action rides with the name
    regRow({ row: row, slot: slot, ex: ex, t: t, timer: timer, isASide: false });   // so a swap reaches it (QA-05)
    return row;
  }

  // Exactly two lines: [name .......... ⇄ Swap] / [goal·aim | one control | ✓].
  // Control rule (Phil 2026-07-15): WEIGHTED lifts adjust weight only (reps are the fixed goal);
  // BODYWEIGHT/stability lifts adjust reps; loaded carries (wants_load) get a weight field beside the hold.
  // THE SPEED SEAT'S OWN ROW IS ONE THE APP ALREADY DRAWS (F1 Phase 6, R1716 — the client half).
  //
  // A Speed main of his serves `mode: 'speed'` with a DISTANCE prescription off `Speed Standards`
  // (10 yd for Coach Test's Lateral Hops rung) — and this dispatch read the word 'conditioning' and
  // nothing else, so the seat fell to the lifting row below, which has no distance lane at all: his
  // 10 yd would have rendered as a reps stepper and his number would have reached the phone in no
  // field. `conditioningRow` IS the distance row — R1708's label fold, the distance box, the ✓ that
  // logs a distance and no reps — and it is the row Phil already passed on a 390px shot (A49, shipped
  // 10-28). So the seat renders through it and NOT through a new row type: no new pixel, no new
  // logging path, no copy written, nothing that is not already on every phone.
  //
  // THE MODE WORD IS NOT CHANGED ON THE SERVER AND MUST NOT BE: `_slotEstimateS_` prices a
  // `mode: 'conditioning'` slot as `sets x (work + rest)`, and a Speed round costs ONE number (his
  // Complex Timer band, R1715) — serving 'conditioning' to reach this row is the exact arithmetic
  // the 10-28 print refused. The row is chosen by the row's own shape; the price is the mode's.
  //
  // HELD OFF EVERY PHONE by R1716_SPEED_SERVES until Phil answers A53 (rule 27). The engine flag of
  // the same name holds the dose itself, so with either one false no kid can reach this line.
  // Reversing line: drop the second clause.
  // F61 — THE NO-TARGET CARD (Canon C61: 'A strength lift never logged has no target load: the card shows the level's goal and the
  // athlete logs what she lifts'; GRADER 12-06 05:27 row 460 item 1). The engine serves such a lift with a blank target load beside its
  // level goal. With the flag on, that card (a) shows the level goal on its warm-up sets too, (b) starts each later set at the weight she
  // logged on the set before, and (c) reads '— lb' instead of '0 lb' in the lines of the sets still to come. Held off every phone until
  // his pass on qa/for-phil/no-target/ (REFUSALS row 27): SHIPPED on his pass (Phil 12-06 06:53, GRADER 06:55 row 465). Reversing line: false
  var F61_NO_TARGET = true;
  function ntCarry(row, exName, setNo, v) {
    var card = row.closest ? row.closest('.slot') : null; if (!card) return;
    [].slice.call(card.querySelectorAll('.ex-row')).forEach(function (r) { if (r !== row && r._ntKey === exName && r._ntSet > setNo && r._ntTake) r._ntTake(v); });
  }
  // P3-LOGTRUTH 2A (Phil 12-05 pick, GRADER 12-08 07:53 row 492): A HOLD LOGS THE REPS MADE AT THE FULL TIME, zero allowed; the level
  // passes only when every rep makes the time. A hold is a set served with seconds (duration_s: his Stability Standards "sec" rows, the
  // carries; or hold_s) or a stability rung whose variant names its seconds (his L-Sit rows: "Tuck L-Sit 10 sec", Reps 3). With the
  // flag on, the set row's actual is a whole-number stepper "made of N × Ss" (0 to type or step to), the ✓ logs it, and the log row
  // carries actual_reps = reps made, target_reps = reps asked (1 for a set served with no reps), duration_s = the full time, every other
  // field as today. Held off every phone until his pass on the 390px shot (REFUSALS row 27). Reversing line: false.
  var HOLD_REPS_MADE_ON = false;
  function holdMade(ex, t) {
    if (!HOLD_REPS_MADE_ON || !t || t.kind === 'warmup') return null;
    var asked = Number(t.target_reps), secs = Number(t.duration_s) > 0 ? Number(t.duration_s) : Number(t.hold_s) > 0 ? Number(t.hold_s) : 0;
    if (!secs && ex && ex.mode === 'stab-rung' && asked > 0) { var m = /(\d+)\s*(?:s|sec|secs|seconds)\b/i.exec(String(ex.variant_name || '')); if (m) secs = Number(m[1]); }
    if (!(secs > 0)) return null;
    return { asked: asked > 0 ? Math.round(asked) : 1, secs: secs };
  }
  function holdMadeLabel(hm) { return 'made of ' + hm.asked + ' × ' + hm.secs + 's'; }
  function holdMadeLog(log, hm, state) {
    var n = Number(state.reps); log.actual_reps = (isFinite(n) && n >= 0) ? Math.round(n) : 0;
    log.target_reps = hm.asked; log.duration_s = hm.secs; return log;
  }
  // P3-LOGTRUTH 3A (Phil 12-05 pick): JEFFERSON CURL LOGS THE RUNG REACHED AS ITS VARIANT, zero allowed. His rungs are his Stability
  // Standards VariantName rows of the lift (Floor, 2" Box, 4" Box), which the session payload already carries: the served rung in
  // variant_name, every other rung in alternates with reason 'rung' and its level. With the flag on, the set row gets one line of the
  // rungs in his order, the served one picked; the ✓ logs variant = the rung picked, every other field as today (the reps stepper
  // already reaches 0). Held off every phone until his pass on the 390px shot (REFUSALS row 27). Reversing line: false.
  var JCURL_RUNG_ON = false;
  function jcRungs(ex, t) {
    if (!JCURL_RUNG_ON || !ex || !t || t.kind === 'warmup' || ex._alt_of || !/^jefferson curl$/i.test(String(ex.exercise || '').trim())) return null;
    var seen = {}, list = [], add = function (name, level) { var k = String(name || '').trim().toLowerCase(); if (!k || seen[k]) return; seen[k] = 1; list.push({ name: String(name).trim(), level: Number(level) || 0 }); };
    add(ex.variant_name, ex.level);
    (ex.alternates || []).forEach(function (a) { if (a && a.reason === 'rung') add(a.name, a.level); });
    if (list.length < 2 || list.some(function (r) { return !(r.level > 0); })) return null;
    list.sort(function (a, b) { return a.level - b.level; });
    return { rungs: list, picked: String(ex.variant_name || '').trim() };
  }
  function jcRungLine(jr, onPick) {
    var line = el('div', 'l3 jc-rungs'), lift = /^jefferson curl\s*/i;
    line.appendChild(el('span', 'lane-l', 'rung reached'));
    jr.rungs.forEach(function (r) {
      var b = el('button', 'jc-rung' + (r.name.toLowerCase() === jr.picked.toLowerCase() ? ' on' : ''), r.name.replace(lift, '') || r.name); b.type = 'button';
      b.setAttribute('aria-pressed', b.classList.contains('on') ? 'true' : 'false');
      b.addEventListener('click', function () {
        jr.picked = r.name;
        [].slice.call(line.querySelectorAll('.jc-rung')).forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        if (onPick) onPick(r.name);
      });
      line.appendChild(b);
    });
    return line;
  }
  function exerciseRow(slot, ex, t, timer, isASide) {
    if (ex.mode === 'conditioning' || (R1716_SPEED_SERVES && ex.mode === 'speed')) return conditioningRow(slot, ex, t, timer);
    var isDur = !!t.duration_s, isAcc = ex.mode === 'accessory';
    var hm = holdMade(ex, t), jr = jcRungs(ex, t); if (hm) isDur = false;   // P3-LOGTRUTH 2A / 3A (both null with their flags off)
    var row = el('div', 'ex-row' + (t.kind === 'warmup' ? ' warmup' : ''));
    if (Number(t.set_no) > 1) row.classList.add('set-n');   // R638-2: lets CSS scope icon labels to set 1
    // swap target. `each_side` rides along because the LOG needs it (splitSides) and because it must
    // follow the SWAP: swapping Bulgarian Split Squat for a two-legged alternate has to stop writing
    // L/R rows, and the swap handler already carries the flag onto the new `ex` (see the alternates
    // branch above). Rebuilt from `ex` on every render, so there is nothing to keep in sync by hand.
    var cur = { exercise: ex.exercise, video: ex.video_url, each_side: ex.each_side, per_hand: ex.per_hand };

    // --- line 1: name · level goal .......... ⇄ Swap ---
    var l1 = el('div', 'l1');
    // Only render a tappable name when there IS a clip (QA-03). Swapped-in alternates mostly have no
    // video in the Workbook, and a button that opens nothing reads as broken.
    var name;
    if (cur.video) {
      name = el('button', 'ex-name has-video', exLabel(ex)); name.type = 'button';
      name.addEventListener('click', function () { openVideo(cur.video); });
    } else {
      name = el('span', 'ex-name', exLabel(ex));
    }
    l1.appendChild(name);
    // the one-line coach note goes under the name, once per exercise (added after l1 below)
    // d. SWAP — against the name, left-aligned and centred on it. Phil: "left aligned swap icon,
    // need tile? not vertical align with name" — it acts on the exercise, so it belongs beside it,
    // and it loses the boxed tile that made it read as a third control.
    // EVERY exercise is swappable — even with zero curated alternates you can search any exercise.
    // Phil 2026-07-27: "every exercise needs that swap icon ... if there are no alternates you can pick
    // any exercise through that search box." The icon used to hide when a lift had no alternates.
    // R638-2 (Phil 2026-08-27): the icons carry small TEXT LABELS. His eyewitness rejected the old
    // "no room" claim — correctly: that claim was reasoned from layout code and never rendered
    // (L292 now makes that class unlawful — feasibility claims need a rendered screenshot).
    var sw = el('button', 'swapbtn'); sw.type = 'button'; sw.innerHTML = '⇄';
    sw.title = 'Change exercise';
    sw.appendChild(el('span', 'btn-lbl', 'Swap'));
    sw.addEventListener('click', function () { toggleSwap(row, ex); });
    l1.appendChild(sw);
    // HISTORY — "what did I do last time?" the most-used Everfit feature (Phil 2026-07-25). Beside the
    // swap icon; taps open a panel of past days (Blueprint sessions + Everfit legacy).
    var hb = el('button', 'histbtn'); hb.type = 'button'; hb.innerHTML = '🕐';
    hb.title = 'History — what you did last time';
    hb.appendChild(el('span', 'btn-lbl', 'History'));
    hb.addEventListener('click', function () { toggleHistory(row, ex); });
    l1.appendChild(hb);
    // SKIP (L162) — beside history, same idiom as swap: acts on the exercise, lives with its name.
    var skb = el('button', 'skipbtn'); skb.type = 'button'; skb.innerHTML = '⏭';
    skb.title = 'Skip this set';
    skb.appendChild(el('span', 'btn-lbl', 'Skip'));
    skb.addEventListener('click', function () { toggleSkip(row, ex, slot, t.set_no, t.target_load); });
    l1.appendChild(skb);
    row.appendChild(l1);   // the ✓ is appended to l1 further down, once it exists
    // R563: this row is skipped if THIS SET carries a skip marker, or if a LEGACY blank-set marker
    // skipped the whole exercise before the per-set law existed.
    // R632: read the skip state from the PRESCRIBED exercise — a swapped row's `ex` is the
    // alternate, whose object never carries the payload's skipped/skipped_sets.
    var skBase = ex._alt_of || ex;
    var skReason = (skBase.skipped_sets && skBase.skipped_sets[String(t.set_no)]) || skBase.skipped;
    if (skReason) {
      row.classList.add('skipped');
      // A LEGACY whole-exercise skip voids with a blank set_no; a per-set skip voids at its own set.
      attachSkipLabel(row, skBase.exercise, skReason, slot,
                      (skBase.skipped_sets && skBase.skipped_sets[String(t.set_no)]) ? t.set_no : null);
    }
    noteUnder(row, ex, isMaxVal(t.target_reps));

    var prefill = isAcc ? ((ex.load_prefill === '' || ex.load_prefill == null) ? '' : ex.load_prefill) : t.target_load;
    // MAX reps (#29): the goal is literally "Max"; the input pre-fills with the athlete's best logged
    // reps for THIS movement + 1 (best_reps, keyed by name across sessions), or 0 if never done — a
    // concrete number to beat, not the word "max". Carried through a swap by swapTarget.
    var isMaxReps = isMaxVal(t.target_reps);
    var maxPrefill = (Number(ex.best_reps) || 0) ? Number(ex.best_reps) + 1 : 0;
    var state = { load: prefill, reps: isMaxReps ? maxPrefill : t.target_reps };
    if (hm) state.reps = hm.asked;   // P3-LOGTRUTH 2A: opens at every rep made
    // Weighted = has a prescribed load, a loaded accessory with a prefill, or a flagged loaded carry.
    var weighted = (t.target_load !== '' && t.target_load != null) || (isAcc && prefill !== '') || !!ex.wants_load;
    if (weighted && (state.load === '' || state.load == null)) state.load = 0;   // carries/blank start at 0 to bump up
    var noTarget = F61_NO_TARGET && !isAcc && !!ex.wants_load && (t.target_load === '' || t.target_load == null) && !!ex.level_goal && ex.level_goal.load != null;
    // EDIT: if this set was already logged (opening a completed day), show the LOGGED actuals and start
    // it checked. Uncheck → adjust → re-check appends a correction row (server keeps the latest).
    // Match a logged set by set number REGARDLESS of side. An each-side exercise logs TWO rows for one
    // tile (L and R), so the server keys them "<set>|L" / "<set>|R", not "<set>|". The old empty-side
    // lookup missed them, so after a reload an each-side set failed to re-show as done (#38, an
    // interaction with the S9 each-side split — one such row broke the whole round's restore).
    var lgd = null;
    if (ex.logged) {
      var _pfx = String(t.set_no) + '|';
      lgd = ex.logged[_pfx];                                                   // normal set (empty side)
      if (!lgd) for (var _k in ex.logged) { if (_k.indexOf(_pfx) === 0) { lgd = ex.logged[_k]; break; } }  // |L or |R
    }
    // SWAP-SAVE: a set the server holds under another variant than this card's IS that variant's set; a later commit of it never renames it
    var heldAs = null, heldEach = false;
    if (lgd && !ex._alt_of) {
      if (ex.logged_as) heldAs = { exercise: String(ex.logged_as), variant: '' };   // a different exercise stood in: the set is that exercise's
      else if (lgd.variant && String(lgd.variant).trim().toLowerCase() !== String(ex.variant_name || '').trim().toLowerCase()) heldAs = { exercise: ex.exercise, variant: String(lgd.variant) };
      if (heldAs) { for (var _hk in ex.logged) { if (_hk.indexOf(String(t.set_no) + '|') === 0 && /\|[LR]$/.test(_hk)) heldEach = true; }
        if (lgd.load === '' || lgd.load == null) state.load = ''; }   // it was logged with no weight: the planned card's load is not its load
    }
    // The server's map OR this device's own record — whichever knows. A queued-but-unconfirmed set is
    // still a set the athlete did.
    var wasLogged = !!lgd || !!LOCAL_DONE[doneKey(SESSION && SESSION.session_id, slot, ex.exercise, t.set_no)];
    if (lgd) {
      if (jr && lgd.variant) jr.picked = String(lgd.variant);   // P3-LOGTRUTH 3A: a logged set shows the rung it was logged at
      if (lgd.load !== '' && lgd.load != null) state.load = Number(lgd.load);
      if (lgd.reps !== '' && lgd.reps != null) state.reps = Number(lgd.reps);
      if (Number(lgd.dur) > 0) { state.held = Number(lgd.dur); state.heldSet = true; }   // D172
    }
    // R533 — A SET THIS DEVICE ALREADY LOGGED MUST NOT RE-RENDER SHOWING THE PRESCRIPTION.
    //
    // The restore above only works when the SERVER already holds the row (`ex.logged`). Log a set
    // OFFLINE and the queue has not drained, so `ex.logged` is empty: `wasLogged` still goes true via
    // LOCAL_DONE and the row correctly reads done — but `state` was never restored, so it is still
    // sitting at `t.target_reps` from :1658. The round's Update button then re-commits EVERY row when
    // none are pending (:2395, deliberately, so a mis-entered set can be corrected), and what it
    // commits for that row is THE PRESCRIPTION. A fresh log_id rides it, the signature differs from
    // the real one so the R381 guard lawfully lets it through, and it lands LATER — so L167's
    // latest-per-set collapse serves the target instead of the athlete.
    //
    // MEASURED, not theorised (2026-08-24, demo_targetEcho @530 over all five athletes): 12 set
    // coordinates are serving an echo right now. an athlete's 08-22 'Assisted Dips 40 lb' set 2 is Phil's
    // — he watched 3x12, the sheet holds x12 beside x4, and the Coach View reads 4. Her whole session
    // drained in one 24ms burst, i.e. she was offline throughout, which is exactly the state this
    // hole needs. an athlete's RDL 85x5 serves as its 80x5 target; his Step Down 55x8 as 50x8.
    //
    // COMMIT_SIG already holds what this device last committed for this set, in this shape, in
    // sessionStorage (R381's durable half) — the value was there all along and nothing read it back.
    // Seeded ONLY where the server has no answer, so a genuine server correction still wins, and a
    // never-committed row is untouched: an unlogged set must keep showing its prescription.
    if (wasLogged) {
      var _sk = doneKey(SESSION && SESSION.session_id, slot, cur.exercise, t.set_no);
      var _cs = COMMIT_SIG[_sk];
      if (_cs != null) {
        var _p = String(_cs).split('|');
        if ((!lgd || lgd.load === '' || lgd.load == null) && _p[0] !== '' && _p[0] !== 'undefined') state.load = isNaN(Number(_p[0])) ? _p[0] : Number(_p[0]);
        if ((!lgd || lgd.reps === '' || lgd.reps == null) && _p[1] !== '' && _p[1] !== 'undefined') state.reps = isNaN(Number(_p[1])) ? _p[1] : Number(_p[1]);
        if (D172_HOLD_TILE && !state.heldSet && Number(_p[2]) > 0) { state.held = Number(_p[2]); state.heldSet = true; }
      }
    }

    // F61 (b), at a re-render: a set not yet logged starts at the weight of the newest earlier set of this lift, off the server's map or this device's own record
    if (noTarget && !wasLogged && !(Number(state.load) > 0)) {
      var _nb = 0, _nl = null, _nk, _nn;
      if (ex.logged) for (_nk in ex.logged) { var _ns = parseInt(_nk, 10), _nv = Number(ex.logged[_nk] && ex.logged[_nk].load); if (_ns < Number(t.set_no) && _ns >= _nb && _nv > 0) { _nb = _ns; _nl = _nv; } }
      for (_nn = Number(t.set_no) - 1; _nn > _nb; _nn--) { var _nc = COMMIT_SIG[doneKey(SESSION && SESSION.session_id, slot, cur.exercise, _nn)], _nw = _nc == null ? 0 : Number(String(_nc).split('|')[0]); if (_nw > 0) { _nl = _nw; break; } }
      if (_nl != null) state.load = _nl;
    }

    // --- line 2: FIXED COLUMNS, identical for every row type ---
    // Phil 2026-07-18: "symmetry is crucial in UX horizontally. a. exercise name, b. actual (goal for
    // day) which could be weight/reps/distance run/time, c. secondary variable (usually reps if
    // weighted exercise) or distance if running, d. swap icon, e. timer etc."
    // The old layout kept weight and reps in dedicated lanes, so a bodyweight lift left the weight
    // lane empty and its reps sat where a weighted lift's REPS sat — the primary number moved
    // depending on the exercise, and nothing lined up down the card. Now column b is always THE
    // actual, whatever kind of number that is, and column c is always the secondary:
    //   weighted lift   ->  b = weight    c = reps (or the hold's duration for a loaded carry)
    //   bodyweight lift ->  b = reps      c = —
    //   timed hold      ->  b = duration  c = —
    //   running         ->  b = distance  c = time      (conditioningRow, same columns)
    var l2 = el('div', 'l2');

    // RULE 2b — the athlete must not be able to blind-tap "done", because the prescribed number is
    // usually NOT what happened, and the adaptive allocator eats whatever gets logged. Phil: "the
    // actual is most often deviated (so weight if weighted exercise, reps should NOT vary much if at
    // all, but for pullups no weight so reps could vary)". So exactly one number per lift is THE
    // actual, and it has to be touched before the round can be logged:
    //   weighted lift  -> the WEIGHT   (reps are prescribed and generally held)
    //   bodyweight lift -> the REPS    (there is no weight; reps are the whole result)
    // Warm-ups are exempt — they are a ramp, not merit data, and stay one tap.
    var critical = weighted ? 'load' : ((!isDur && t.target_reps !== '' && t.target_reps != null) ? 'reps' : null);
    if (hm && !weighted) critical = 'reps';   // P3-LOGTRUTH 2A: the reps made are the actual
    var needsConfirm = !!critical && t.kind !== 'warmup' && !wasLogged;
    row._confirmed = !needsConfirm;
    row._needs = critical === 'load' ? 'weight' : 'reps';
    // L181 — A WEIGHT FIELD CAN NEVER BLOCK LOGGING (Phil 2026-08-15, mid-workout).
    // "90-90 Switch Weighted" serves wants_load:true with NO prescribed load and NO prefill, so it
    // rendered an empty weight field; the round button then refused the whole round (:2193) and its
    // Comp3 partner Roller Leg Curl — an unweighted lift, `weighted` cell AY22 correctly BLANK —
    // could not be logged either. Phil read the demand as coming from the lift he was trying to log,
    // because the button names the first unconfirmed row's need (:1914).
    // The law: zero or blank load is a REAL answer (an unweighted movement, or a set carrying no
    // added weight). Only REPS may ever block — a set of zero reps is not evidence (rule 40), while
    // a set at zero load is an ordinary bodyweight set. "A kid unable to log is the worst class we
    // have." Guarded by j28.
    row._blocks = (critical === 'reps');
    // A timed row logs through its own ▶, which the round button deliberately doesn't drive — so the
    // gate has to be applied to the ▶ as well, or a loaded carry records at 0 lb and the allocator
    // believes it.
    function confirmActual() {
      row._confirmed = true;
      if (check) { check.disabled = false; check.classList.remove('locked'); }
      syncRound(row.parentNode);
    }

    var hasReps = !isDur && (t.target_reps !== '' && t.target_reps != null);
    if (hm) hasReps = true;   // P3-LOGTRUTH 2A
    function repsStepper() {
      var s = stepper(state, 'reps', 1, '', '', critical === 'reps' ? confirmActual : null, null, true, true);   // R1297: tap-to-type, whole reps
      if (needsConfirm && critical === 'reps') s.classList.add('unconfirmed');
      return s;
    }
    // a. GOAL — first lane. Phil: "level goal not goal" (the label keeps the word LEVEL) and "why
    // number bolded?" — it is coach-facing context, so it is NOT bold and never competes with the
    // actual (rule 8).
    var gv = goalValue(ex, t) || (noTarget ? goalValue(ex, {}) : null);   // F61 (a): the goal is the only number on a no-target card, warm-up sets included
    // R1742: his col M seconds take the goal lane, which no curated alternate fills (no alternate
    // carries a level goal, Phil 07-28), so every row keeps its three lanes.
    var capS = (!isDur && !gv && !isMaxReps && Number(t.max_cont_s) > 0) ? Number(t.max_cont_s) : 0;
    if (!gv && !isMaxReps && !capS) row.classList.add('no-goal');   // "collapse set to be shorter if no goal"
    // D172: THE SECONDS ARE A FIELD LIKE REPS. It opens at the prescription and reads `held` once the clock or
    // the athlete has spoken. A number typed on a set not yet logged turns the ▶ into a ✓ that logs it with no
    // clock; on a logged set it appends a correction, after a pause so a typed 14 is not also a logged 1.
    var heldLanes = [], secsTyped = false, editT = null, secsStep = null;
    function markHeld() { heldLanes.forEach(function (n) { n.textContent = 'held'; }); if (secsStep && secsStep._draw) secsStep._draw(); }
    function secsTouched() {
      state.heldSet = true; markHeld();
      if (row.classList.contains('done')) {
        clearTimeout(editT);
        editT = setTimeout(function () { if (Number(state.held) > 0) commit(Number(state.held)); }, 1200);
      } else { secsTyped = Number(state.held) > 0; check.textContent = secsTyped ? '✓' : '▶'; }
    }
    function secsLane(cls, label, secs) {
      if (state.held == null) state.held = secs;
      secsStep = stepper(state, 'held', 1, '', cls === 'c-goal' ? 'secs-bare' : '', secsTouched, null, true, true);   // the goal lane has no room for ±
      var inp = secsStep.querySelector('input'); if (inp) inp.setAttribute('aria-label', 'seconds');
      var ln = lane(cls, state.heldSet ? 'held' : label, secsStep);
      heldLanes.push(ln.querySelector('.lane-l'));
      return ln;
    }
    l2.appendChild(D172_HOLD_TILE && capS ? secsLane('c-goal', 'max', capS) : lane('c-goal', capS ? 'max' : 'level goal',
      isMaxReps ? el('span', 'cv goal-max', 'Max') : (gv ? el('span', 'cv goal-v', gv)
        : (capS ? el('span', 'cv goal-v', capS + 's') : null))));

    // b. THE ACTUAL — always this lane, whatever kind of number it is.
    // c. THE SECONDARY — the lane still exists when empty, so every row is the same shape (rule 6).
    var aLabel = 'reps', bLabel = '', aNode = null, bNode = null;
    if (weighted) {
      var wStep = stepper(state, 'load', 2.5, '', '', critical === 'load' ? confirmActual : null, null, true);   // editable: tap-to-type the weight (B2)
      if (needsConfirm && critical === 'load') wStep.classList.add('unconfirmed');
      aLabel = (cur.per_hand || ex.per_hand) ? 'lb per hand' : 'lb';   // a DB pair logs ONE hand's weight (Phil 2026-08-05)
      aNode = wStep;
      if (isDur) { bLabel = 'time'; bNode = D172_HOLD_TILE ? 'secs' : el('span', 'cv', t.duration_s + 's'); }   // carry: time is secondary
      else if (hasReps) { bLabel = 'reps'; bNode = repsStepper(); }
    } else if (isDur) {
      aLabel = 'time'; aNode = D172_HOLD_TILE ? 'secs' : el('span', 'cv', t.duration_s + 's');   // a hold: time IS the actual
    } else if (hasReps) {
      aLabel = 'reps'; aNode = repsStepper();                                         // bodyweight: reps ARE the actual
      // A HOLD PER REP SAYS SO IN THE SECONDARY LANE (item 4b). The reps stay the actual — what she logs
      // is reps — and the seconds ride beside them, so "3 × 20s hold" is readable before she taps.
      if (t.hold_s > 0) { bLabel = 'hold'; bNode = D172_HOLD_TILE ? 'secs' : el('span', 'cv', t.hold_s + 's'); }
    }
    if (hm) { if (weighted) bLabel = holdMadeLabel(hm); else { aLabel = holdMadeLabel(hm); bLabel = ''; bNode = null; } }   // P3-LOGTRUTH 2A: no clock field; the time is in the label
    l2.appendChild(aNode === 'secs' ? secsLane('c-actual', aLabel, t.duration_s) : lane('c-actual', aLabel, aNode));
    l2.appendChild(bNode === 'secs' ? secsLane('c-second', bLabel, isDur ? t.duration_s : t.hold_s) : lane('c-second', bLabel, bNode));

    var lastLogId = null;
    var lastSig = null;   // L167 writer guard: what this row last appended, so an identical re-fire is a no-op
    function commit(heldS) {   // checking = "already did it" — the timer is its own Start button, not tied to this
      // R381 — THE WRITER GUARD USED TO DIE WITH THE RENDER. `lastSig` is a per-row CLOSURE, so every
      // re-render (back to the calendar and reopen, a swap, a session refresh) rebuilt the rows with
      // lastSig = null and re-armed a re-commit that changes nothing. Reproduced deterministically in
      // qa/harness/dup-logid.mjs: log a round, leave and reopen the session, tap Update — 2 queued rows
      // become 4 under FRESH log_ids for the SAME 2 set-keys, inside ONE undrained batch. That is the
      // exact shape of an athlete's 08-15 18:08:49 batch (10 dup keys, incl. a conflicting 45-vs-50) and
      // an athlete's 08-18 identical batches 45s apart. Idempotency (hard rule 4) is keyed on log_id and
      // structurally cannot collapse them, so the guard is the only thing standing here.
      // The remembered signature now lives per SET-KEY, in the same shape the server buckets sets by
      // (`demo_setDupes`, LoggerApi.gs — session · exercise · set · side), and survives a reload of the
      // same tab. A CORRECTION still appends: only a byte-identical re-fire is dropped. That direction
      // is deliberate (rule 40) — an extra append is lawful debris, a suppressed correction is lost work.
      var sigK = doneKey(SESSION && SESSION.session_id, slot, cur.exercise, t.set_no);
      if (lastSig === null && COMMIT_SIG[sigK] != null) lastSig = COMMIT_SIG[sigK];
      // L167 — NO PHANTOM APPENDS (Phil 2026-08-15, rider 2). The round Log button re-commits EVERY
      // row when none are pending (:2192) so an "Update" can correct a mis-entered set — legitimate.
      // But nothing stopped a re-fire that changes NOTHING from appending another row, and each one
      // carries a fresh log_id so idempotency (hard rule 4) cannot collapse it. an athlete's 08-13 session
      // took 48 rows for 26 sets that way, and a burst inside ONE second wrote 55x10 then 55x0 twice
      // for a set he had performed. A correction still appends — an identical re-commit does not.
      // D172: a clock's or a field's seconds; a tile nobody timed claims none (a max tile logged from the round button).
      var heldV = !D172_HOLD_TILE ? null : (heldS != null ? heldS : (state.heldSet ? Number(state.held) : null));
      var sig = String(state.load) + '|' + String(state.reps) + '|' + (isDur ? String(heldS == null ? '' : heldS) : (heldV != null ? String(heldV) : ''));
      if (jr) sig += '|' + jr.picked;   // P3-LOGTRUTH 3A: a new rung on a logged set is a correction
      if (lastSig !== null && sig === lastSig) { row.classList.add('done'); check.classList.add('done'); check.textContent = '✓'; return; }
      var held = (heldAs && cur.exercise === ex.exercise) ? heldAs : null;
      var log = held
        ? mkLog(slot, held.exercise, { set_no: t.set_no, target_load: '', target_reps: '' }, state, held.variant)   // SWAP-SAVE: the planned card's target is not this set's
        : mkLog(slot, cur.exercise, t, state, (cur.exercise === ex.exercise ? ex.variant_name : ''));
      // mkLog returns null once the athlete has left the workout (SESSION is gone). A timed hold can
      // finish AFTER that — the whole reason the guard exists — so every caller has to check, not just
      // logRows. Dereferencing it threw here and took the rest of the commit with it.
      if (!log) return;
      // Log what was actually HELD, not what was prescribed — a carry stopped at 40s is a 40s carry.
      if (isDur) log.duration_s = (heldS != null && heldS > 0) ? heldS : t.duration_s;
      if (heldV != null) { log.duration_s = heldV; state.held = heldV; state.heldSet = true; markHeld(); secsTyped = false; }
      if (isDur && arguments.length > 1 && arguments[1] != null && arguments[1] > 0) log.duration_s2 = arguments[1];
      if (hm) holdMadeLog(log, hm, state);   // P3-LOGTRUTH 2A
      if (jr) log.variant_name = jr.picked;   // P3-LOGTRUTH 3A: the rung reached is the variant
      lastLogId = log.log_id;
      lastSig = sig;
      if (LOG_CHECK_ON && !isDur) logCheckNote(cur.exercise, t, state, row, function (n) { state.load = n; try { if (wStep && wStep._draw) wStep._draw(); } catch (eLc) {} commit(); });   // LOG-CHECK
      COMMIT_SIG[sigK] = sig; saveCommitSig();   // R381: outlives this render
      LOCAL_DONE[doneKey(SESSION && SESSION.session_id, slot, cur.exercise, t.set_no)] = true;
      // R904: the FRESH payload's flag wins over the render-time `cur` (a swapped alternate has no fresh
      // entry under its own name and keeps the swap's flag)
      logRows(splitSides(log, held ? heldEach : freshEachSide(slot, cur.exercise, cur.each_side)));
      row.classList.add('done'); check.classList.add('done'); check.textContent = '✓';
      if (noTarget && Number(state.load) > 0) ntCarry(row, cur.exercise, Number(t.set_no), Number(state.load));   // F61 (b)
      refocus();   // rule 1: finishing a set advances what's in focus
      defaultAltAfterSet(slot, ex, cur);   // F24: the default ask, after a set of the alternate (off: returns at once)
    }
    function uncheck() {   // undo an accidental check — and the undo must REACH THE SHEET (R016, j30)
      if (lastLogId) { queueDropped(lastLogId, 'uncheck', 'the athlete undid the check'); qDel([lastLogId]).then(updateBadge).catch(function () {}); }   // L381 as amended 09-15
      // Sessions is append-only (hard rule 1): once the row has drained, pulling it back is
      // impossible — the undo is a CORRECTION APPEND. A marker row (flag 'uncheck', same set, blank
      // actuals) voids the set at every server intake, newest-wins, so a genuine re-log wins the set
      // back. Before this, the undo only ever emptied the local queue: any set that had already
      // drained stayed on the sheet, fed the engine, and re-marked itself done on the next reload.
      // Sent whenever the sheet may know the set — it was server-logged at render (wasLogged), or
      // this pageload logged it and the queue may have drained already. A marker for a set the sheet
      // never received is a harmless record: it voids nothing.
      if (wasLogged || lastLogId) {
        var uSid = SESSION ? SESSION.session_id : '';
        if (!uSid) { try { uSid = sessionStorage.getItem('bp_open_session') || ''; } catch (eU) {} }
        if (uSid) {
          // R373 (an athlete 8/18 CSR pile-up): the void must reach the rows the SHEET holds, whatever
          // shape they were logged in — a swap or re-render that changes sidedness must not strand
          // old-shape rows immune to undo. So the undo voids ALL THREE shapes of this set; a marker
          // for a shape the sheet never received voids nothing (harmless by construction).
          var mkUn = function (side) { return { log_id: uuid(), session_id: uSid, complex_name: slot.complex_name,
            exercise: (heldAs && cur.exercise === ex.exercise) ? heldAs.exercise : cur.exercise, set_no: t.set_no, side: side, target_load: '', target_reps: '',
            actual_load: '', actual_reps: '', flag: 'uncheck', variant_name: '' }; };
          logRows([mkUn(''), mkUn('L'), mkUn('R')]);
        }
      }
      delete LOCAL_DONE[doneKey(SESSION && SESSION.session_id, slot, cur.exercise, t.set_no)];
      lastLogId = null; lastSig = null;   // L167: undo re-arms the row, so a genuine re-log still appends
      // R381: the durable half has to re-arm too, or an undo followed by re-logging the SAME numbers
      // would be swallowed by the remembered signature and the set would stay voided.
      delete COMMIT_SIG[doneKey(SESSION && SESSION.session_id, slot, cur.exercise, t.set_no)]; saveCommitSig();
      row.classList.remove('done'); check.classList.remove('done');
      check.textContent = (isDur || capS > 0 || (D172_HOLD_TILE && repHold)) ? '▶' : '✓';   // R1742: an undone timed tile is a ▶ again
      secsTyped = false;
      refocus();
    }
    // What the collapsed one-line form of this row says (rule 1). Reads live state, so a correction
    // shows the corrected numbers without a re-render.
    row._commit = commit; row._isDur = isDur;   // the round-level Log button drives these (rule 2b)
    if (noTarget) { row._ntKey = cur.exercise; row._ntSet = Number(t.set_no);
      row._ntTake = function (v) { if (row.classList.contains('done') || row._touched() || Number(state.load) > 0) return; state.load = v; if (wStep && wStep._draw) wStep._draw(); }; }
    // R997: a pain skip voids this row when it was committed by a round tap WITHOUT a real touch — the stepper's
    // `.confirmed` class is set only by the athlete's own tap (touched()), never by the round button's accept-on-tap.
    row._uncheck = uncheck;
    row._touched = function () { return !!row.querySelector('.stepper.confirmed'); };
    row._critVal = function () { return critical === 'reps' ? state.reps : (critical === 'load' ? state.load : 1); };
    row._confirmActual = confirmActual;         // round-level accept-on-tap (2026-08-06)
    row._sum = function () {
      var v = isDur ? (t.duration_s + 's')
        : (weighted ? ((noTarget && !(Number(state.load) > 0) ? '—' : state.load) + ' lb × ' + state.reps)
          : (state.reps + (t.hold_s > 0 ? ' × ' + ((D172_HOLD_TILE && state.heldSet) ? state.held : t.hold_s) + 's hold' : ' reps')));
      return { name: name.textContent, val: v };   // reads the node, so a swap renames the summary too
    };
    if (hm) row._sum = function () { return { name: name.textContent, val: (weighted ? state.load + ' lb · ' : '') + state.reps + ' of ' + hm.asked + ' × ' + hm.secs + 's' }; };   // P3-LOGTRUTH 2A
    if (jr) { var jrSum = row._sum; row._sum = function () { var o = jrSum(); o.name = jr.picked || o.name; return o; }; }   // P3-LOGTRUTH 3A: the line names the rung logged
    // Same-size control in the rightmost lane for every row: ✓ to log, ▶ to start a timed hold (the
    // duration is already shown as "Ns hold" in the goal cell), so it lines up with the checkmarks.
    // A PER-REP HOLD IS A TIMED HOLD AND KEEPS ITS CONTROL (2026-10-01, found by rendering the screen
    // and LOOKING at it — rule 17 — not by a DOM probe, which read the button as present and passed).
    // styles.css:849 hides `.ex-row .check:not(.dur)` inside a round, under Phil's own law written
    // beside it: "only a timed hold keeps its own control, because you have to actually stand through
    // the hold." His item 4b rung is three 20-second holds she must stand through, but `isDur` is
    // FALSE for it — the actual is reps, not time — so it never got the `dur` class, its button
    // rendered 0x0, and `startRepHolds` fires only from that button's own handler. an athlete would have
    // tapped "Log Set 1" and logged 3 reps with no countdown at all: his whole item, invisible on the
    // one screen it exists for. The class is the law's mechanism, so the row that the law's own reason
    // covers now carries it. Reversing line: drop `|| repHold` from the two expressions below.
    var repHold = !isDur && Number(t.hold_s) > 0;
    if (hm) repHold = false;   // P3-LOGTRUTH 2A: the ✓ logs the reps made
    var timed = isDur || repHold || capS > 0;   // R1742: his max_cont_s is a timed tile, so it keeps the ▶
    if (D172_HOLD_TILE && repHold) row._isDur = true;   // his rung reads the seconds, so the round button never logs a hold nobody timed
    var check = el('button', 'check' + (timed ? ' dur' : ''), timed ? '▶' : '✓'); check.type = 'button';
    check.addEventListener('click', function () {
      if (check.disabled) return;
      // A running hold registers its OWN stop-early listener, but THIS handler was registered first,
      // so a second tap ran here BEFORE the stop — starting a SECOND countdown. The first was stopped
      // and logged; the orphan kept running and fired "Done" minutes later, after the athlete had
      // moved on. Phil: "I get a message of done when the timer's done, even though I already checked
      // it off... then I get a timer that it's done later. That shouldn't come up."
      if (check.classList.contains('holding')) return;   // the hold's own handler owns this tap
      // R372 (an athlete 8/18): a skipped row's ✓ stayed live and logged a set the athlete never did —
      // Roller Leg Curl reps-8 survived its own skip. A skipped row never logs; the label un-skips.
      if (row.classList.contains('skipped')) { miniToast('Skipped — tap the skip label to undo'); return; }
      if (check.classList.contains('done')) { uncheck(); return; }   // tap a done set again to undo
      // A LOCKED button must never be a DEAD tap (Phil 2026-08-05, right after a swap: "I couldn't
      // log my first set"). A real weight on screen: this tap ACCEPTS it and proceeds — it is
      // editable either way. Blank or zero: say what's needed and keep the 0-lb guard.
      if (check.classList.contains('locked')) {
        // the guard speaks the row's own critical value (2026-08-06: a searched BODYWEIGHT swap
        // could never log — the guard demanded a weight the row doesn't have)
        var critVal = critical === 'reps' ? state.reps : state.load;
        // L181: a weight never blocks here either — a loaded carry with no prescribed load is the
        // same trap one level down. Only reps can hold a tap.
        if (critical !== 'reps' || (critVal != null && critVal !== '' && Number(critVal) > 0)) confirmActual();
        else {
          miniToast('Enter your reps first');
          var wf = row.querySelector('.stepper.editable') || row.querySelector('.stepper');
          if (wf) { wf.classList.add('flash'); setTimeout(function () { wf.classList.remove('flash'); }, 1200);
            var wi = wf.querySelector('input'); if (wi) { try { wi.focus(); } catch (eF) {} } }
          return;
        }
      }
      if (check._side2arm) return;                     // armed for side 2: its own listener owns this tap
      if (check._holdNextArm) return;                  // armed for the next rep's hold: its own listener owns this tap
      if (secsTyped) { commit(Number(state.held)); return; }   // D172: the athlete typed the seconds, no clock runs
      if (isDur) {
        if (cur.each_side) {
          // TIMER OPTION 1 (Phil 2026-08-05): each side gets its OWN timer — the chime fires, the
          // SAME button re-arms for the other side, and the set logs once with each side's real
          // held seconds. Rest stays at the round level, so each side keeps its full rest.
          holdLeadIn(check, function () { startHold(check, t.duration_s, function (h1) {
            miniToast('Side 1 done — ▶ other side');
            check.textContent = '▶2'; check._side2arm = true;
            var second = function (ev) {
              ev.stopPropagation();
              if (check.classList.contains('holding') || check.classList.contains('done')) return;
              check._side2arm = false; check.removeEventListener('click', second);
              holdLeadIn(check, function () { startHold(check, t.duration_s, function (h2) { commit(h1, h2); }); });
            };
            check.addEventListener('click', second);
          }); });
        } else holdLeadIn(check, function () { startHold(check, t.duration_s, function (heldS) {
          if (D172_HOLD_TILE && !(heldS > 0)) { check.textContent = '▶'; return; }   // stopped on the go beep: nothing was held
          commit(heldS);
        }); });
      } else if (!hm && t.hold_s > 0 && Number(state.reps) > 0) {
        // item 4b: reps, each one a countdown. The logged set is still REPS — the countdown is the
        // coaching half, not a second number to record (his words name reps x a countdown, nothing else).
        // D172: the seconds are recorded now, and the set carries its SHORTEST rep: his rung clears only when every rep reaches Hold (s).
        startRepHolds(check, Number(state.reps), t.hold_s, function (held) { if (D172_HOLD_TILE) commit(Math.min.apply(null, held)); else commit(); });
      } else if (capS > 0) {
        // R1742: his seconds count down like a hold, a tap stops it early, and the set logs the reps
        // and load on the row — the clock is the coaching half, never a number recorded.
        holdLeadIn(check, function () { startHold(check, capS, function (h) { if (D172_HOLD_TILE) commit(h); else commit(); }); });
      } else commit();
    });
    if (needsConfirm && isDur) { check.classList.add('locked'); }   // visual lock only — a tap now answers instead of dying
    // Phil: "4 tiles is too much per row (goal, actual, reps, and checkmark) so maybe move checkmark
    // to be same row as exercise name and swap icon". So line 1 carries name + swap + ✓, and the
    // value line is down to three lanes.
    l1.appendChild(check);
    row.appendChild(l2);
    if (jr) row.appendChild(jcRungLine(jr, function () { if (row.classList.contains('done')) { clearTimeout(editT); editT = setTimeout(function () { commit(); }, 1200); } }));   // P3-LOGTRUTH 3A
    // L290: a set with a STANDING skip never renders a checkmark — the skip wins the render even
    // when an older logged state survives locally (LOCAL_DONE); the server's evidence readers
    // already refuse to count it.
    if (wasLogged && !skReason) { row.classList.add('done'); check.classList.add('done'); check.textContent = '✓'; }   // show as logged; tap to edit
    regRow({ row: row, slot: slot, ex: ex, t: t, timer: timer, isASide: isASide });   // so a swap can reach every set (QA-05)
    return row;
  }

  function renderSummary(n, d) {
    // D-P1 (measured 2026-08-14: profile warm 2.1s, cold 13.2s — and finishing is what makes it
    // cold, because the Finish bumps the plan version that keys the profile cache). Pre-warm it in
    // the background while the athlete reads this screen: by the time they tap Profile, the server
    // has rebuilt and cached it. Fire-and-forget — a failure costs nothing but the old cold path.
    try { fetch(bpTagRead(readUrl() + '?action=profile&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token), 'prewarm')).catch(function () {}); } catch (eW) {}   // R1724: NOBODY WAITS ON THIS ONE. It is fired while the athlete reads the finish screen, and until today its whole wall was recorded as the athlete's own profile open — the 7.5 s `nosay` mark of 10-29 was this call. It declares `bg=prewarm` and may NEVER declare the device word.
    app.innerHTML = '';
    // Phil: "You've got a massive 'Back to Calendar' button. You can take out that button. Make it
    // really small. Put that at the bottom. At the top should be the AI summary, and then any sort of
    // specific lifts that improved." The finish screen's job is to tell you what the session DID; a
    // full-width navigation control at the top was the loudest thing on a page about achievement.
    app.appendChild(el('h2', 'sum-h', 'Workout complete 💪'));
    // R1111 (Phil 2026-09-17 05:5x item 7c + 2026-09-18 13:3x build order, verbatim: "completion screen at most three lines, one
    // takeaway; highlight line first (R928), pairing line second, done-list collapsed behind a tap … ships on my 'accepted'"):
    // behind R1111_THREE_LINES (OFF until his word; `localStorage bp_r1111=1` renders it for the screenshot). ON: line 1 the
    // highlight (the takeaway, R928 — painted first from the phone's own data), line 2 the pairing line, line 3 the session in one
    // line (sets logged · lifts done · Skipped: <name> (why) — R993 keeps every skipped lift named with its reason), then one tap
    // "Show every lift" that opens the R995 per-lift list; nothing else. OFF: the screen as it stands. Reversing line: the flag.
    var R1111_THREE_LINES = true;   // ACCEPTED by Phil 2026-09-18 14:2x ("R1111 accepted", on the r1111-three-lines-hl screenshot) — ON for every phone from the 09-19 ship
    try { if (localStorage.getItem('bp_r1111') === '1') R1111_THREE_LINES = true; } catch (e11) {}
    // R995: the server's count of THIS session's sets (each-side collapsed, echoes voided) when it has answered
    var nShown = (d && d.lifts && d.sets_logged != null) ? d.sets_logged : n;
    if (!R1111_THREE_LINES) app.appendChild(el('p', 'sum-sub', nShown + ' set' + (nShown === 1 ? '' : 's') + ' logged'));
    // R995 — the per-lift list (this session only). `lifts` come from the server (every device's rows) or, before it
    // answers, from this phone's own commits/skips/swaps. One line per lift served, in board order; nothing else.
    function setsText(sets) {
      if (!sets || !sets.length) return '';
      var parts = sets.map(function (s) { return (s.load != null && s.load > 0) ? (s.load + '×' + s.reps) : ((s.reps != null ? s.reps : '') + ' reps'); });
      var uniq = parts.filter(function (p, i) { return parts.indexOf(p) === i; });
      return uniq.length === 1 ? uniq[0] : parts.join(', ');
    }
    function liftLine(l) {
      var name = titleName(l.exercise), why = (l.reason === 'pain') ? 'pain' : (l.reason === 'mine') ? 'your choice' : (l.reason === 'coach') ? 'coach said to' : String(l.reason || 'skipped');
      var altN = l.alt_sets ? l.alt_sets.length : 0, own = l.sets ? l.sets.length : 0;
      // an alternate shows when it carries sets, or when the lift itself has none (chosen, 0 sets); a variant swap
      // whose sets were logged under the lift's own name is not a separate alternate
      var altPart = (l.alt_name && (altN || !own)) ? ('alternate ' + titleName(l.alt_name) + ' · ' + altN + ' set' + (altN === 1 ? '' : 's') + (altN ? ' · ' + setsText(l.alt_sets) : '') + ' · no target') : '';
      var onVar = l.variant ? ' on the ' + titleName(l.variant) : '';
      if (l.state === 'skipped') return { cls: 'skip', text: name + ' — skipped (' + why + ')' + (own ? ' · ' + own + ' set' + (own === 1 ? '' : 's') + onVar + ' logged before the skip (' + setsText(l.sets) + ')' : '') + (altPart ? ' · ' + altPart : '') };
      if (l.state === 'done') {
        // a verdict only where BOTH halves of a target exist; a reps-only target is stated, never judged (his rule)
        var tgt = l.target ? ' (target ' + (l.target.load != null ? l.target.load + '×' + l.target.reps + (l.met ? ' — met ✅' : ' — not met') : l.target.reps + ' reps') + ')' : '';
        return { cls: l.met ? 'met' : 'done', text: name + ' — done · ' + own + ' set' + (own === 1 ? '' : 's') + ' · ' + setsText(l.sets) + tgt + (altPart ? ' · then ' + altPart : '') };
      }
      if (l.state === 'alternate') return { cls: 'done', text: name + ' — ' + altPart };
      return { cls: 'skip', text: name + ' — not logged' };
    }
    // REGEN v1.1 change 3 (Phil 06:0x): the pairing line renders on THIS screen, directly under the highlight line (highlights paint
    // first, R928), as a statement-question, no tap — the phone's own record of today's row (regen_status read-back), never a fetch here
    function regenPairLine() {
      try {
        var d9 = regenToday();   // item 16: today's row, the day it was logged
        var st9 = regenKnown(d9); if (!st9 || !st9.logged || !st9.pair || !st9.pair.text) return;
        if (app.querySelector('.sum-regen-pair')) return;
        app.appendChild(el('p', 'sum-regen-pair', st9.pair.text));
      } catch (e9) {}
    }
    function renderLifts(lifts, setsLogged, hl) {
      if (hl && !app.querySelector('.sum-highlight')) app.appendChild(el('p', 'sum-highlight', hl));   // once — the headline above may already carry it (seen on the 09-15 shot: twice)
      regenPairLine();
      if (R1111_THREE_LINES) {
        // line 3 — the session in one line; every skipped lift named with its reason (R993), never celebrated
        var doneN = lifts.filter(function (l) { return l.state === 'done' || l.state === 'alternate'; }).length;
        var skipped = lifts.filter(function (l) { return l.state === 'skipped'; }).map(function (l) {
          var why = (l.reason === 'pain') ? 'pain' : (l.reason === 'mine') ? 'your choice' : (l.reason === 'coach') ? 'coach said to' : String(l.reason || 'skipped');
          return titleName(l.exercise) + ' (' + why + ')';
        });
        var nS = (setsLogged != null) ? setsLogged : n;
        var line3 = nS + ' set' + (nS === 1 ? '' : 's') + ' logged · ' + doneN + ' lift' + (doneN === 1 ? '' : 's') + ' done' + (skipped.length ? ' · Skipped: ' + skipped.join(', ') : '');
        var l3 = app.querySelector('.sum-line3');
        if (l3) l3.textContent = line3; else app.appendChild(el('p', 'sum-line3', line3));   // the server's answer upgrades the phone's own line in place
        // the done-list behind one tap (R995's list, unchanged, hidden until asked for)
        var more = app.querySelector('.sum-more'), list = app.querySelector('.sum-lifts');
        if (!more) {
          more = el('button', 'sum-more', 'Show every lift ▾'); more.type = 'button';
          list = el('div', 'sum-lifts'); list.hidden = true;
          more.addEventListener('click', function () { list.hidden = !list.hidden; more.textContent = list.hidden ? 'Show every lift ▾' : 'Hide the list ▴'; });
          app.appendChild(more); app.appendChild(list);
        }
        list.innerHTML = '';
        lifts.forEach(function (l) { var ln = liftLine(l); list.appendChild(el('div', 'sum-row lift ' + ln.cls, ln.text)); });
        return;
      }
      lifts.forEach(function (l) { var ln = liftLine(l); app.appendChild(el('div', 'sum-row lift ' + ln.cls, ln.text)); });
    }
    function localLifts() {
      var out = [], sid = SESSION && SESSION.session_id; if (!sid) return { lifts: out, sets: 0 };
      var pref = sid + '|', setsBy = {};
      Object.keys(COMMIT_SIG).forEach(function (k) {
        if (k.indexOf(pref) !== 0) return; var kp = k.split('|'); if (kp.length < 4) return;
        var ex = kp[kp.length - 2], setNo = Number(kp[kp.length - 1]), sv = String(COMMIT_SIG[k]).split('|');
        (setsBy[ex] = setsBy[ex] || []).push({ set_no: setNo, load: Number(sv[0]) || null, reps: Number(sv[1]) || null });
      });
      var altOf = {};
      Object.keys(ROW_REG || {}).forEach(function (k0) { (ROW_REG[k0] || []).forEach(function (en) { var o = en && en.ex && en.ex._alt_of; if (o && en.ex.exercise !== o.exercise) altOf[o.exercise] = en.ex.exercise; }); });
      var total = 0;
      ((SESSION && SESSION.slots) || []).forEach(function (sl) { (sl.exercises || []).forEach(function (e2) {
        var ex = e2.exercise, own = (setsBy[ex] || []).sort(function (a, b) { return a.set_no - b.set_no; }), alt = altOf[ex] || '', altSets = alt ? (setsBy[alt] || []) : [];
        var state = SKIPPED_LOCAL[ex] ? 'skipped' : (own.length ? 'done' : (alt ? 'alternate' : 'open'));
        total += own.length + altSets.length;
        out.push({ exercise: ex, state: state, reason: SKIPPED_LOCAL[ex] || '', sets: own, target: null, met: false, alt_name: alt, alt_sets: altSets });
      }); });
      return { lifts: out, sets: total };
    }
    // Something is ALWAYS shown as the day's best (Phil 2026-08-05) — the server picks the first
    // true thing: level-up > tonnage PR > best session > strongest set > session count.
    // PROGRESS TO THE NEXT RUNG (Phil 2026-08-23 design order): computed from the session the
    // athlete just finished — the nearest strength lift to its own level goal.
    function rungProgress() {
      try {
        var best = null;
        ((SESSION && SESSION.slots) || []).forEach(function (sl) {
          (sl.exercises || []).forEach(function (e2) {
            if (!e2 || !e2.level_goal || e2.level_goal.load == null || !e2.level) return;
            var top = null;
            (e2.setPlan || []).forEach(function (st) { if (st.kind === 'work' && st.load != null && (top == null || st.load > top)) top = st.load; });
            if (top == null && e2.today && e2.today.load != null) top = e2.today.load;
            if (top == null) return;
            var gap = Number(e2.level_goal.load) - Number(top);
            if (gap > 0 && (!best || gap < best.gap)) best = { name: exLabel(e2), gap: gap, level: e2.level };
          });
        });
        if (best) return Math.round(best.gap * 2) / 2 + ' lb from L' + best.level + ' on ' + titleName(best.name);
      } catch (eRP) {}
      return null;
    }
    if (d && d.highlight) { app.appendChild(el('p', 'sum-highlight', d.highlight)); regenPairLine(); }
    else if (d && d.ok && !d.lifts) {   // R995: with the per-lift list, nothing cleared → "N sets logged" and nothing else
      // No PR today — the filler is a streak + the distance to the next rung, never a deficit.
      var rp0 = rungProgress();
      app.appendChild(el('p', 'sum-highlight', '\u2705 Session #' + (d.sessions_n || '?') + ' in the books' + (rp0 ? ' \u2014 ' + rp0 : '')));
      regenPairLine();
    }
    function block(title, items, cls) {
      if (!items || !items.length) return;
      app.appendChild(el('h3', 'sum-t ' + cls, title));
      items.forEach(function (c) {
        var txt;
        if (c.first) txt = titleName(c.exercise) + ' — first time 🎉';
        else {
          var parts = [];
          if (c.intensity_pct != null) parts.push((c.intensity_pct >= 0 ? '+' : '') + c.intensity_pct + '% 1RM');
          if (c.volume_pct != null) parts.push((c.volume_pct >= 0 ? '+' : '') + c.volume_pct + '% vol');
          txt = titleName(c.exercise) + ' — ' + (parts.join(' · ') || 'logged');
        }
        app.appendChild(el('div', 'sum-row ' + cls, txt));
      });
    }
    function backLink() {
      // R112 (Phil 2026-07-24): a way BACK INTO the finished workout to edit — reopening serves the
      // session with every logged set restored, and opened rounds offer the per-row ✓ undo (the
      // R016 two-mode law). Same quiet styling as the calendar link; navigation stays at the bottom.
      var sid = (SESSION && SESSION.session_id) || (function () { try { return sessionStorage.getItem('bp_open_session') || ''; } catch (e) { return ''; } })();
      if (sid) {
        // R1208 (Phil 2026-09-21): the way back in is a REOPEN — the server puts the day's rows back to started, so the workout opens to
        // log, not read-only (the R112 button opened the R1003 done screen since 09-12). No confirm step; the reopen is the guard.
        var edit = el('button', 'sum-back sum-reopen', '↩ Reopen workout'); edit.type = 'button';
        edit.addEventListener('click', function () { edit.disabled = true; reopenSession(sid).then(function (ok) { if (!ok) edit.disabled = false; }); });
        app.appendChild(edit);
      }
      var back = el('button', 'sum-back', '← Back to calendar'); back.type = 'button';
      back.addEventListener('click', function () { loadHome(); });
      app.appendChild(back);
    }
    // R928 (Phil 2026-09-06, his acceptance-NO on the completion screen, verbatim: "Two phases:
    // 'completed,' then ~5 s later the highlights (best volume / best 1RM). The highlights are the
    // screen. Paint them first; no wait state."): the immediate paint now computes the highlights
    // from the phone's OWN data — this session's logged sets (COMMIT_SIG) against the payload's
    // local history (SESSION.history, the same numbers the history panel shows at 0s) — with the
    // history panel's own scoring (Epley for loaded sets, reps for reps-only, never mixed; zero
    // reps are never evidence, rule 40). The server's richer summary still upgrades in place.
    function localHighlights() {
      var out = { top: null, rows: [] };
      try {
        var sid = SESSION && SESSION.session_id; if (!sid) return out;
        var pref = sid + '|', today = {};
        // R1109 (Phil 2026-09-17): today's tonnage counts WORK sets only — the set plan names each set's kind; a lift whose plan is
        // unknown here sums every set (an old payload), matching the server's legacy rule
        var workNos = {};
        try { ((SESSION && SESSION.slots) || []).forEach(function (sl) { (sl.exercises || []).forEach(function (e2) { if (!e2 || !e2.setPlan || !e2.setPlan.length) return; var w9 = {}; e2.setPlan.forEach(function (st, i9) { if (st && st.kind === 'work') w9[i9 + 1] = 1; }); workNos[e2.exercise] = w9; }); }); } catch (eW9) {}
        Object.keys(COMMIT_SIG).forEach(function (k) {
          if (k.indexOf(pref) !== 0) return;
          var kp = k.split('|'); if (kp.length < 4) return;
          var ex = kp[kp.length - 2];             // complex names may carry '|'; the exercise is 2nd-from-end
          if (SKIPPED_LOCAL[ex]) return;          // R993: a lift skipped this session is never celebrated
          var sv = String(COMMIT_SIG[k]).split('|');
          var load = Number(sv[0]), reps = Number(sv[1]);
          if (!(reps > 0)) return;
          var t9 = (today[ex] = today[ex] || { vol: 0, bestE: 0, best: null });
          var isWork9 = !workNos[ex] || !!workNos[ex][Number(kp[kp.length - 1])];
          if (load > 0 && isWork9) t9.vol += load * reps;
          var e9 = load > 0 ? load * (1 + reps / 30) : reps;
          if (e9 > t9.bestE) { t9.bestE = e9; t9.best = { load: load, reps: reps }; }
        });
        var prs = [], tops = [];
        Object.keys(today).forEach(function (ex) {
          var t9 = today[ex], hb = 0, hv = 0;
          (((SESSION && SESSION.history) || {})[ex] || []).forEach(function (day) {
            hv = Math.max(hv, Number(day.vol) || 0);
            (day.sets || []).forEach(function (s2) {
              var l = Number(s2.load), rp = Number(s2.reps) || 0; if (rp <= 0) return;
              var e8 = l > 0 ? l * (1 + rp / 30) : rp;
              if (e8 > hb) hb = e8;
            });
          });
          var bs = t9.best ? (t9.best.load > 0 ? t9.best.load + ' lb × ' + t9.best.reps : t9.best.reps + ' reps') : null;
          if (hb > 0 && t9.bestE > hb && bs) prs.push('🏆 ' + titleName(ex) + ' — new best set: ' + bs);
          else if (hv > 0 && t9.vol > hv) prs.push('📈 ' + titleName(ex) + ' — best volume yet: ' + Math.round(t9.vol) + ' lb');
          else if (bs) tops.push(titleName(ex) + ' — top set ' + bs + (t9.vol > 0 ? ' · vol ' + Math.round(t9.vol) : ''));
        });
        if (prs.length) { out.top = prs[0]; out.rows = prs.slice(1).concat(tops).slice(0, 4); }
        else out.rows = tops.slice(0, 4);
      } catch (eLH) {}
      return out;
    }
    // R993 / L162 amended (Phil 2026-09-12, verbatim: "a skipped lift is never 'done'"): the lifts skipped this
    // session print under their own heading, by name and reason, and never in a celebration list. The server
    // names them (d.skipped); before it answers, or on an old payload, the phone's own skip map does.
    function isSkipped(nm) {
      var t = titleName(nm || '');
      if (SKIPPED_LOCAL[nm] || SKIPPED_LOCAL[t]) return true;
      return ((d && d.skipped) || []).some(function (k9) { return k9.exercise === nm || titleName(k9.exercise) === t; });
    }
    function skippedBlock() {
      var items = ((d && d.skipped) || []).map(function (k9) { return { exercise: k9.exercise, reason: k9.reason }; });
      Object.keys(SKIPPED_LOCAL).forEach(function (nm) {
        if (!items.some(function (k9) { return k9.exercise === nm; })) items.push({ exercise: nm, reason: SKIPPED_LOCAL[nm] });
      });
      if (!items.length) return;
      app.appendChild(el('h3', 'sum-t skip', 'Skipped'));
      items.forEach(function (k9) {
        var why = (k9.reason === 'pain') ? 'pain' : (k9.reason === 'mine') ? 'your choice' : (k9.reason === 'coach') ? 'coach said to' : String(k9.reason || 'skipped');
        app.appendChild(el('div', 'sum-row skip', titleName(k9.exercise) + ' — skipped (' + why + ')'));
      });
    }
    if (!d) {   // R995: before the server answers, this phone's own rows render the same per-lift model — nothing else
      var ll = localLifts();
      if (ll.lifts.length) { renderLifts(ll.lifts, ll.sets, null); backLink(); return; }
    }
    if (!d || !d.ok || !d.logged) {
      var lh = localHighlights();
      if (lh.top) app.appendChild(el('p', 'sum-highlight', lh.top));
      regenPairLine();
      if (lh.rows.length) {
        app.appendChild(el('h3', 'sum-t up', 'Today’s best work'));
        lh.rows.forEach(function (r9) { app.appendChild(el('div', 'sum-row up', r9)); });
      }
      if (!lh.top && !lh.rows.length) app.appendChild(el('p', 'empty', 'Nice work.'));
      skippedBlock();
      backLink(); return;
    }
    // ══ R995 — THIS SESSION ONLY, PER LIFT SERVED (Phil 2026-09-12 06:2x standing, verbatim: "the completion screen
    // renders THIS session only. Per lift served: done (load x reps), skipped (reason), or alternate (name · sets · no
    // target). No number from any other session. 'met' only when reps and load both meet a target that exists; a
    // reps-only alternate never says met. The highlight line reads only from a lift logged today; if none cleared
    // anything, it says 'N sets logged' and nothing else."). The server's `lifts` is the truth (every device's rows);
    // the four-section body below serves only an OLD payload without it.
    if (d.lifts) { renderLifts(d.lifts, d.sets_logged, d.highlight); backLink(); return; }
    // ══ THE FOUR-SECTION SHAPE (Phil 2026-08-29 redesign — his spec verbatim) ══════════════════
    // HEADLINE (above) — trophy hierarchy, never repeated below (d.highlight_ex is the dedupe key).
    // LEVELS — one line per hinge trained today: performed · verdict vs asked · distance to next
    //   rung. Green when cleared/closed distance, amber with the gap when short. "This IS did-well
    //   AND didn't-do-well, and it mirrors the profile's clocks."
    // BEST WORK — non-hinge load/rep PRs only (server-filtered; volume-% on stability is banned).
    // FOOTER — streak + "see your levels → Profile": the profile is the destination, this screen
    //   is its front door (the theme, structural).
    // NO GARBAGE STRINGS (his #3 defect 2): performed prints load×reps or reps; a null half drops;
    // the verdict is +N over / met / −N short — never a bare fraction.
    function performedStr(m) {
      return m.loaded
        ? (m.load != null && m.reps != null ? m.load + '×' + m.reps
           : m.load != null ? m.load + ' lb' : m.reps != null ? m.reps + ' reps' : '')
        : (m.reps != null ? m.reps + ' reps' : '');
    }
    function verdictStr(m) {
      var v = m.verdict;
      if (!v) return '';
      if (v.kind === 'beat' && m.beat) {
        var asked = (m.beat.tl != null ? m.beat.tl + '×' + (m.beat.tr != null ? m.beat.tr : m.beat.reps)
                     : (m.beat.tr != null ? m.beat.tr + ' reps' : ''));
        var by = (m.beat.tl != null && m.beat.load != null && m.beat.load > m.beat.tl) ? (m.beat.load - m.beat.tl)
               : (m.beat.tr != null && m.beat.reps != null ? (m.beat.reps - m.beat.tr) : null);
        return 'beat ' + asked + (by != null ? ' by ' + by : '') + ' 🔥';
      }
      if (v.kind === 'met') return 'met ✅';
      if (v.kind === 'short') return '−' + v.n + ' ' + v.unit + (v.n === 1 ? '' : 's') + ' short';
      return '';
    }
    // distance to the next rung, per exercise, from the session the athlete just finished — the
    // same level_goal source rungProgress reads, keyed so each LEVELS line carries its own.
    function rungGapOf(exName) {
      try {
        var hit = null;
        ((SESSION && SESSION.slots) || []).forEach(function (sl) {
          (sl.exercises || []).forEach(function (e2) {
            if (!e2 || hit) return;
            var names = [e2.exercise, e2.athlete_name, exLabel(e2)].map(function (s) { return String(s || '').toLowerCase(); });
            if (names.indexOf(String(exName || '').toLowerCase()) < 0) return;
            if (!e2.level_goal || e2.level_goal.load == null || !e2.level) return;
            var top = null;
            (e2.setPlan || []).forEach(function (st) { if (st.kind === 'work' && st.load != null && (top == null || st.load > top)) top = st.load; });
            if (top == null && e2.today && e2.today.load != null) top = e2.today.load;
            if (top == null) return;
            hit = { gap: Math.round((Number(e2.level_goal.load) - Number(top)) * 2) / 2, level: e2.level };
          });
        });
        return hit;
      } catch (eRG) { return null; }
    }
    var mainsK = (d.mains || []).filter(function (m) { return !isSkipped(m.exercise) && !isSkipped(m.name); });   // R993
    var hinges = mainsK.filter(function (m) { return m.hinge !== false; });   // absent flag (old payload) = keep all
    var others = mainsK.filter(function (m) { return m.hinge === false; });
    if (hinges.length) {
      app.appendChild(el('h3', 'sum-t main', 'Levels 📊'));
      hinges.forEach(function (m) {
        var parts = [performedStr(m)].filter(Boolean);
        var vs = verdictStr(m); if (vs) parts.push(vs);
        if (m.leveled) parts.push('leveled up → L' + m.level + ' 🎉');
        else {
          var rg = rungGapOf(m.exercise) || rungGapOf(m.name);
          if (rg && rg.gap > 0) parts.push(rg.gap + ' lb from L' + rg.level);
          else if (rg) parts.push('L' + rg.level + ' cleared ✅');
        }
        var cls2 = (m.verdict && m.verdict.kind === 'short') ? 'sum-row main lvl-amber' : 'sum-row main lvl-green';
        app.appendChild(el('div', cls2, titleName(m.name || m.exercise) + ' — ' + parts.join(' · ')));
      });
    }
    if (d.level_ups && d.level_ups.length) {
      d.level_ups.forEach(function (u) {
        if (hinges.some(function (m) { return m.exercise === u.canonical || m.exercise === u.exercise; })) return;
        app.appendChild(el('div', 'sum-row up levelup', titleName(u.exercise) + ' → level ' + u.level + ' 🎉'));
      });
    }
    var bestRows = [];
    (d.secondary != null ? d.secondary : []).forEach(function (c) {
      if (d.highlight_ex && titleName(c.exercise) === d.highlight_ex) return;   // never repeat the headline
      if (c.rep_pr) bestRows.push(titleName(c.exercise) + ' — ' + c.rep_pr.reps + ' reps (prev ' + c.rep_pr.prior + ') 🔺');
      else if (c.intensity_pct != null && c.intensity_pct > 0) bestRows.push(titleName(c.exercise) + ' — load PR ▲ +' + c.intensity_pct + '%');
      else if (c.first) bestRows.push(titleName(c.exercise) + ' — first time 🎉');
    });
    // a tested non-hinge lift still shows what was performed (the 2026-07-27 never-crowded-out law
    // survives the redesign — verdict format, no PR required, riding under BEST WORK)
    others.forEach(function (m) {
      // the headline lift never repeats below (his rule) — its performance already leads the page
      if (d.highlight_ex && (titleName(m.name || m.exercise) === d.highlight_ex || m.name === d.highlight_ex)) return;
      var parts = [performedStr(m)].filter(Boolean); var vs = verdictStr(m); if (vs) parts.push(vs);
      if (parts.length) bestRows.push(titleName(m.name || m.exercise) + ' — ' + parts.join(' · '));
    });
    if (bestRows.length) {
      app.appendChild(el('h3', 'sum-t up', 'Best work 🔺'));
      bestRows.forEach(function (t2) { app.appendChild(el('div', 'sum-row up', t2)); });
    }
    skippedBlock();
    // FOOTER — the door to the profile FIRST (the theme, structural — and the pixels' lesson from
    // the 08-29 bless pass: last-element placement put the door half-under the fixed nav, making
    // the destination the easiest thing on the page to miss), then the streak.
    var prof = el('button', 'sum-profile', 'See your levels → Profile 📈'); prof.type = 'button';
    prof.addEventListener('click', function () { loadProfile(); });
    app.appendChild(prof);
    if (d.sessions_n) app.appendChild(el('div', 'sum-row', '\u2705 Session #' + d.sessions_n + ' in the books'));
    backLink();                                  // small, and last — it is navigation, not the point
  }

  // ---- rule 1: vertical order = temporal order ----
  // Everything stays in the DOM (so logging, swap, correction and "Finish workout" are untouched) —
  // only its VISIBILITY changes. Completed rounds collapse to a one-line record of what was actually
  // lifted, the round you're on is boxed and labelled NOW, the next one is a grey preview, the rest
  // wait. Tapping any collapsed thing opens it, so nothing is unreachable (rule 7).
  function roundSummary(rb) {
    var sum = rb.querySelector('.round-sum');
    if (!sum) { sum = el('div', 'round-sum'); rb.appendChild(sum); sum.addEventListener('click', function () { rb.classList.toggle('open'); }); }
    sum.innerHTML = '';
    var title = rb.getAttribute('data-title') || '';
    var rows = [].slice.call(rb.querySelectorAll('.ex-row'));
    if (rb.classList.contains('is-done')) {
      rows.forEach(function (r) {
        var s = r._sum && r._sum(); if (!s) return;
        var line = el('div', 'done-line');
        line.appendChild(el('span', 'dl-t', '✓ ' + title + ' · ' + s.name));
        line.appendChild(el('span', 'dl-v', s.val));
        sum.appendChild(line);
      });
    }
    // D302: the later sets of a timed one-effort block print nothing; the tile's REPS already says how many, and its ▶ runs them.
    var oneCard = D302_ONE_CARD && !rb.classList.contains('is-done') && (rb.classList.contains('is-next') || rb.classList.contains('is-later'))
      && rows.length > 0 && rows.every(function (r) { return r._f36 && r._f36.one; });
    rb.classList.toggle('w1-hid', oneCard);
    if (!oneCard && !rb.classList.contains('is-done') && (rb.classList.contains('is-next') || rb.classList.contains('is-later'))) {
      // Phil, on a real phone: "There are only sets one and two. There are no work sets for squat and
      // for split squat... so that's a pretty massive problem." The work sets existed — rule 1 was
      // HIDING every round past the next one, so a session he couldn't advance through looked like a
      // session with no work in it. Collapsing what's ahead is right; erasing it is not. Every
      // upcoming set now shows one line, so the shape of the session is always visible.
      var isNext = rb.classList.contains('is-next');
      var names = rows.map(function (r) { var s = r._sum && r._sum(); return s ? s.name : ''; }).filter(Boolean).join(' + ');
      var line = el('div', 'up-line');
      line.appendChild(el('span', 'dl-t', (isNext ? 'Next · ' : '') + title + (isNext ? ' — ' + names : '')));
      var s0 = rows[0] && rows[0]._sum && rows[0]._sum();
      if (s0) line.appendChild(el('span', 'dl-v', s0.val));
      sum.appendChild(line);
    }
  }
  // RULE 2 — one primary action per screen state, and rule 1 is what makes it unambiguous: exactly one
  // round is current, so "Log" has exactly one referent. The button names the numbers it is about to
  // record rather than saying "done", and stays disabled until every actual in the round is confirmed
  // (rule 2b) — the athlete cannot record a lift they did not do without passing through the number.
  function syncRound(rb) {
    if (!rb || !rb.classList || !rb.classList.contains('round')) return;
    var btn = rb.querySelector('.roundlog'); if (!btn) return;
    var rows = [].slice.call(rb.querySelectorAll('.ex-row')).filter(function (r) { return r._commit && !r._isDur; });
    if (!rows.length) { btn.hidden = true; return; }
    btn.hidden = false;
    var title = rb.getAttribute('data-title') || 'set';
    var pending = rows.filter(function (r) { return !r.classList.contains('done'); });
    if (!pending.length) {
      // Phil: "some of them have checkboxes, and some of them have logs... it's totally unpredictable
      // how you log workouts." So there is now exactly ONE control for a round in every state. A round
      // you already logged offers Update, which appends a correction (the server keeps the latest).
      btn.disabled = false;
      btn.classList.add('logged');
      btn.textContent = 'Update ' + title;
      return;
    }
    btn.classList.remove('logged');
    var unconfirmed = pending.filter(function (r) { return !r._confirmed; });
    // The button names the SET, never the exercise. Phil, 2026-07-27: after swapping he saw
    // "…90-90 Lift" in the button — "It should just say 'Log Set whatever number it is.'" So both the
    // prompt and the log label lead with the set number ("Set 1"), dropping the "(warm-up)" clutter.
    var setLabel = String(title || 'set').replace(/\s*\(.*\)\s*$/, '');   // "Set 1 (warm-up)" -> "Set 1"
    if (unconfirmed.length) {
      // NEVER a dead grey button (2026-08-06, the searched-swap round: an athlete "couldn't log my first
      // set", j6 red). The button stays TAPPABLE; the tap itself accepts any row whose number is
      // really on screen and only blocks on a truly empty one — same law as the row-level ▶.
      // L185 (Phil 2026-08-15): THE LABEL NAMES THE SET AND NOTHING ELSE. It used to append
      // "· tap your <need>", which named a NEED without naming the ROW — so a partner's weight demand
      // read as the row he was logging, and that misattribution is what cost him the 08-15 round.
      // The 07-27 ruling already settled what this button may say: "It should just say 'Log Set
      // whatever number it is.'" Phil reaffirmed it 2026-08-15 when ruling this fix. The attribution
      // now lives in the toast, which may name the row because it is answering "why did nothing
      // happen?" rather than labelling a control.
      btn.disabled = false;
      btn.textContent = 'Log ' + setLabel;
    } else {
      btn.disabled = false;
      btn.textContent = 'Log ' + setLabel;
    }
  }

  function refocus() {
    var cards = [].slice.call(app.querySelectorAll('.slot'));
    // First pass: per-slot done state. anyDone lets us tell a slot the athlete MOVED PAST (a later slot
    // has logged sets) from the one they're actually on now.
    var info = cards.map(function (card) {
      var rounds = [].slice.call(card.querySelectorAll('.round'));
      var doneCount = 0;
      rounds.forEach(function (rb) {
        var rows = [].slice.call(rb.querySelectorAll('.ex-row'));
        if (rows.length > 0 && rows.every(function (r) { return r.classList.contains('done'); })) doneCount++;
      });
      return { card: card, rounds: rounds, done: doneCount, total: rounds.length,
               allDone: rounds.length > 0 && doneCount === rounds.length, anyDone: doneCount > 0 };
    });
    // R929: tell the cached week what the calendar will show — 'started' once any row is checked,
    // 'done' when every row is. Stricter than the server's own rule (a standing log per complex), so
    // the phone never claims done before the server would. refocus() runs on every commit path.
    try {
      var allRowsR = [].slice.call(app.querySelectorAll('.ex-row'));
      if (SESSION && SESSION.session_id && allRowsR.length) {
        var doneRowsR = allRowsR.filter(function (r) { return r.classList.contains('done'); }).length;
        if (doneRowsR === allRowsR.length) patchWeekCacheStatus(SESSION.session_id, 'done');
        else if (doneRowsR > 0) patchWeekCacheStatus(SESSION.session_id, 'started');
      }
    } catch (eR9) {}
    // A collapsed, not-fully-logged complex: "X of Y done" if some sets landed (partial), else "not done"
    // (Phil, 2026-07-27: "five of the six were done… it shouldn't say not done").
    var partialLabel = function (x) { return x.done > 0 ? (x.done + ' of ' + x.total + ' done') : 'not done'; };
    var lastActiveIdx = -1;
    info.forEach(function (x, i) { if (x.anyDone) lastActiveIdx = i; });   // last slot with any logged round
    var seenCurrent = false;
    info.forEach(function (x, i) {
      var card = x.card, rounds = x.rounds, nowIdx = -1;
      rounds.forEach(function (rb, ri) {
        var rows = [].slice.call(rb.querySelectorAll('.ex-row'));
        var done = rows.length > 0 && rows.every(function (r) { return r.classList.contains('done'); });
        rb.classList.toggle('is-done', done);
        if (!done && nowIdx < 0) nowIdx = ri;
      });
      rounds.forEach(function (rb, ri) {
        rb.classList.remove('is-now', 'is-next', 'is-later');
        if (ri === nowIdx) rb.classList.add('is-now');
        else if (nowIdx >= 0 && ri === nowIdx + 1) rb.classList.add('is-next');
        else if (nowIdx >= 0 && ri > nowIdx + 1) rb.classList.add('is-later');
        roundSummary(rb); syncRound(rb);
      });
      card.classList.remove('slot-done', 'slot-now', 'slot-later');
      card.classList.toggle('slot-last', i === info.length - 1);   // R589(b): the last complex's summary shows Begin
      var st = card.querySelector('.slot-state');
      if (x.allDone) {
        card.classList.add('slot-done');                 // fully logged -> collapsed, "done"
        if (st) st.textContent = 'done';
      } else if (i < lastActiveIdx) {
        // a LATER slot has logged sets, so the athlete moved past this one. Collapse it: "X of Y done"
        // if partial, else "not done" — never "not started" (Phil, 2026-07-27).
        card.classList.add('slot-later');
        if (st) st.textContent = partialLabel(x);
      } else if (!seenCurrent) {
        seenCurrent = true; card.classList.add('slot-now');   // the slot the athlete is actually on -> expanded
        if (st) st.textContent = '';
      } else {
        card.classList.add('slot-later');                 // not reached -> collapsed; partial-aware label
        if (st) st.textContent = partialLabel(x);
      }
    });
  }

  // ---- FIRST-TIME ESTIMATION INTAKE (design/EQUIPMENT-FLOOR.md; Phil 2026-08-05 #2) ---------------
  // Phil, on seeing the attempt-by-attempt climb: "The individual knows already what they can do, so
  // there shouldn't be a goal. It's like the opening screen, and that's it." So the baseline is ONE
  // screen, once: for each zero-data ladder lift, "how many can you do?" at their floor variant — no
  // goals shown, no attempt protocol, one Save. Each number is queued as a normal append-only log row
  // with flag='climb|<variant>|<level>' — the same variant-attributed evidence channel the engine
  // levels from — so the server needed no change when the screen did. One estimation clears at most
  // the floor variant's rungs (+1 serve, or +2 on a 1.5x overshoot); the rungs above are earned by
  // training. Reversal to the attempt-climb: restore this function from commit 0659006.
  // DESIGN.md: rules 1-4 (one primary action = the single Save; reps is THE actual, touched before
  // save — tapping the number asserts a real 0). Tokens vocabulary only.
  function renderBaseline(s) {
    clearTimerBar(s.session_id);
    SESSION = s;
    renderNav('wo');
    meta.textContent = 'First time setup · ' + s.date;
    app.innerHTML = '';
    app.appendChild(el('div', 'ex-note', 'One-time setup — how many can you do?'));
    var entries = [];
    (s.climbs || []).forEach(function (c) {
      var r = c.ladder[c.start_idx || 0] || c.ladder[0];
      var card = el('section', 'slot open');
      var head = el('div', 'slot-head');
      head.appendChild(el('h2', 'slot-title', c.display_name || c.exercise));
      card.appendChild(head);
      var body = el('div', 'sets');
      var row = el('div', 'ex-row');
      row.appendChild(el('div', 'ex-name', r.variant));
      if (r.video_url) {
        var vid = el('a', 'ex-note', 'watch: ' + r.variant); vid.href = r.video_url; vid.target = '_blank';
        row.appendChild(vid);
      }
      var lane = el('div', 'climb-lane');
      var stepper = el('div', 'stepper');
      var minus = el('button', 'step', '\u2212'); minus.type = 'button';
      var count = el('span', 'val', '0');
      var plus = el('button', 'step', '+'); plus.type = 'button';
      stepper.appendChild(minus); stepper.appendChild(count); stepper.appendChild(plus);
      var entry = { c: c, r: r, reps: 0, touched: false, stepper: stepper };
      function bump(d) {
        entry.reps = Math.max(0, entry.reps + d);
        count.textContent = String(entry.reps);
        entry.touched = true; stepper.classList.add('confirmed'); refresh();
      }
      minus.addEventListener('click', function () { bump(-1); });
      plus.addEventListener('click', function () { bump(+1); });
      count.addEventListener('click', function () { entry.touched = true; stepper.classList.add('confirmed'); refresh(); });   // a deliberate 0
      lane.appendChild(stepper);
      row.appendChild(lane);
      body.appendChild(row);
      card.appendChild(body);
      app.appendChild(card);
      entries.push(entry);
    });
    var save = el('button', 'roundlog', 'Save'); save.type = 'button';
    save.disabled = true;
    app.appendChild(save);
    var hint = el('div', 'ex-note', 'Tap each number (0 is fine) to confirm.');
    app.appendChild(hint);
    function refresh() {
      var ready = entries.length && entries.every(function (e) { return e.touched; });
      save.disabled = !ready;
      save.textContent = ready ? 'Save' : 'Save (' + entries.filter(function (e) { return e.touched; }).length + '/' + entries.length + ')';
    }
    refresh();
    save.addEventListener('click', function () {
      if (save.disabled) return;
      logRows(entries.map(function (e) {
        return { log_id: uuid(), session_id: s.session_id, complex_name: 'Baseline',
          exercise: e.c.exercise, set_no: 1, side: '', target_load: '', target_reps: '',
          actual_load: '', actual_reps: e.reps, flag: 'climb|' + e.r.variant + '|' + e.r.level };
      }));
      app.innerHTML = '';
      app.appendChild(el('div', 'ex-note', '\u2713 All set \u2014 your program is built from these.'));
      var back2 = el('button', 'back', '\u2190 Calendar'); back2.type = 'button';
      back2.addEventListener('click', function () { loadHome(); });
      app.appendChild(back2);
    });
  }

  // R1003 (Phil 2026-09-12 09:5x, standing, verbatim: "a completed session opens read-only from the Sessions rows — what was
  // logged, never the plan. A past date with rows never reads 'no workout'."). A DONE session (the server's `readonly`, or
  // every slot's status done — older cached payloads) renders what the athlete DID: each logged set, each skip by reason,
  // a swap under the name performed; never the plan's unlogged sets as sets to log (an athlete's third Pullups set), never a
  // stepper, a timer or a Log button. Reversing line: delete the dispatch below and the DONE session renders as before.
  function isDoneSession(s) {
    if (!s || s.baseline) return false;
    if (s.readonly) return true;
    var sl = s.slots || []; return sl.length > 0 && sl.every(function (x) { return String(x.status || '').toLowerCase() === 'done'; });
  }
  function renderDone(s) {
    // R1208 (Phil 2026-09-21 A1: "The timer dies at completion, always."): the sid-matched early return of clearTimerBar kept his complex
    // timer counting on a workout the server had just marked done (09-20 23:1x). A done screen has no timer — stopped unconditionally.
    clearTimerBar();
    SESSION = s; ROW_REG = {}; LEG_REG = {}; SHOWN_NOTE = {};
    renderNav('wo');
    meta.textContent = (s.from_rows ? 'Completed' : woTitle(s)) + ' · ' + s.date;
    if (meta.parentNode) Array.prototype.forEach.call(meta.parentNode.querySelectorAll('.hdr-dur'), function (n) { n.remove(); });
    app.innerHTML = '';
    var back = el('button', 'back', '← Calendar'); back.type = 'button';
    back.addEventListener('click', function () { loadHome(); });
    app.appendChild(back);
    app.appendChild(el('div', 'done-note', 'Completed — what you logged.'));
    // R1208: for the rest of the day it was done, one tap reopens it to log (his 09-20 Cossack sets); on another day the button is absent.
    if (!s.from_rows && s.date === regenToday()) {
      var ro = el('button', 'sum-back sum-reopen', '↩ Reopen workout'); ro.type = 'button';
      ro.addEventListener('click', function () { ro.disabled = true; reopenSession(s.session_id).then(function (ok) { if (!ok) ro.disabled = false; }); });
      app.appendChild(ro);
    }
    var compSeen = 0, anySet = false;
    (s.slots || []).forEach(function (slot) {
      var sec = el('section', 'done-slot');
      var label = s.from_rows ? (String(slot.complex_name || slot.slot || '') || 'Session') : slotLabel(slot.slot);
      if (!s.from_rows && /^Comp\s*\d/i.test(String(slot.slot || ''))) { compSeen += 1; label = 'Complex ' + compSeen; }
      sec.appendChild(el('div', 'done-slot-h', label));
      (slot.exercises || []).forEach(function (ex) {
        var row = el('div', 'done-ex');
        var nm = el('div', 'done-ex-name', titleName(ex.logged_as || ex.athlete_name || ex.display_name || ex.exercise));
        if (ex.logged_as) nm.appendChild(el('span', 'done-ex-as', '(swapped from ' + titleName(ex.display_name || ex.exercise) + ')'));
        row.appendChild(nm);
        var sets = el('div', 'done-sets'), lg = ex.logged || {}, keys = Object.keys(lg);
        keys.sort(function (a, b) { var pa = a.split('|'), pb = b.split('|'); return (Number(pa[0]) - Number(pb[0])) || String(pa[1]).localeCompare(String(pb[1])); });
        keys.forEach(function (k) {
          var p = k.split('|'), v = lg[k] || {}, hasL = v.load !== '' && v.load != null && Number(v.load) > 0;
          var txt = 'set ' + p[0] + (p[1] ? ' ' + p[1] : '') + ' · ' + (hasL ? v.load + ' × ' : '') + (v.reps === '' || v.reps == null ? '—' : v.reps);
          sets.appendChild(el('span', 'done-set', txt)); anySet = true;
        });
        var sk = ex.skipped_sets || {};
        Object.keys(sk).sort(function (a, b) { return Number(a) - Number(b); }).forEach(function (n) { sets.appendChild(el('span', 'done-set skip', 'set ' + n + ' · skipped (' + sk[n] + ')')); });
        if (!keys.length && ex.skipped) sets.appendChild(el('span', 'done-set skip', 'skipped (' + ex.skipped + ')'));
        if (!sets.childNodes.length) sets.appendChild(el('span', 'done-none', 'no sets logged'));
        row.appendChild(sets);
        sec.appendChild(row);
      });
      app.appendChild(sec);
    });
    if (!anySet) app.appendChild(el('div', 'done-none', 'No sets were logged in this session.'));
    var back2 = el('button', 'back', '← Calendar'); back2.type = 'button';
    back2.addEventListener('click', function () { loadHome(); });
    app.appendChild(back2);
  }
  function render(s) {
    if (s && s.baseline) return renderBaseline(s);
    if (isDoneSession(s)) return renderDone(s);
    clearTimerBar(s && (s.session_id || s.date));   // same session re-rendering keeps its live timer
    SESSION = s;
    if (PAIN_TILES_LR) painAreas();   // PAIN-WORDS: keep his Regions words for a Tell coach opened before any workout
    ROW_REG = {}; LEG_REG = {}; SHOWN_NOTE = {};   // fresh registries per session render
    renderNav('wo');
    // PREFETCH the swap search library (and warm the backend) the instant a workout opens, so tapping
    // Swap and searching is immediate instead of the ~10s cold wait an athlete hit mid-set (Phil, 2026-07-27).
    // exerciseList() caches in memory + localStorage, so this fetches once and every later call is free.
    try { setTimeout(function () { exerciseList(function () {}); }, 0); } catch (e) {}
    // S19 AC2: the athlete sees what they're signing up for before they start.
    // Duration gets its OWN LINE. Phil: "the title's cut off. The number of time for the workout is a
    // really key thing for the athlete, so that 34 minutes should be on a new line in the header, its
    // own line." Appending it to the title meant the long session name truncated and took the
    // duration with it — the one number the athlete plans their evening around.
    meta.textContent = woTitle(s) + ' · ' + s.date;   // R375: the header matches the tile they tapped
    // REMOVE THE OLD ONE FIRST. This line lives in the HEADER, outside #app, so `app.innerHTML = ''`
    // below never cleared it — and render() runs again on every post-log refresh, so each logged set
    // stacked another "~46 min" under the title. Phil saw three, then five.
    if (meta.parentNode) {
      Array.prototype.forEach.call(meta.parentNode.querySelectorAll('.hdr-dur'), function (n) { n.remove(); });
    }
    if (s.est_min && meta.parentNode) {
      meta.parentNode.insertBefore(el('div', 'hdr-dur', '~' + s.est_min + ' min'), meta.nextSibling);
    }
    app.innerHTML = '';
    var back = el('button', 'back', '← Calendar'); back.type = 'button';
    back.addEventListener('click', function () { loadHome(); });
    app.appendChild(back);
    // R606 slices 2-3: the chain belongs to ONE session; opening a different one ends it. The slot
    // list is rebuilt every render (fresh start closures over fresh cards); on/sid survive, so a
    // post-log refresh never kills a running chain (the R589 adoption keeps the live timer too).
    if (CHAIN.on && CHAIN.sid !== (s.session_id || s.date)) chainStop();
    CHAIN.list = [];
    CHAIN.switchS = Number(s.switch_s || 0);   // older cached payloads: 0 = advance on the trailing rest
    // R685: a reload killed the chain silently — re-adopt a remembered running chain for THIS
    // session (bounded 3h; the athlete restarts the current complex, advances chain from there).
    if (!CHAIN.on && chainRecall(s.session_id || s.date)) {
      CHAIN.on = true; CHAIN.sid = s.session_id || s.date; requestWake();
    }
    var beginWo = el('button', 'begin-wo', 'Begin Workout'); beginWo.type = 'button';
    // R685 tell (staged): an armed chain used to render as NOTHING (the button just hid), so
    // "running" and "never started" looked identical — the exact ambiguity behind Phil's
    // trailing-rest-only report. The button now becomes a quiet running strip instead of
    // vanishing; when the chain dies (expiry, other session), the tappable button returns.
    function chainTell() {
      if (CHAIN.on && CHAIN.sid === (s.session_id || s.date)) {
        beginWo.textContent = 'Workout running'; beginWo.classList.add('chain-on'); beginWo.disabled = true;
      } else {
        beginWo.textContent = 'Begin Workout'; beginWo.classList.remove('chain-on'); beginWo.disabled = false;
      }
    }
    beginWo.addEventListener('click', function () {
      if (!CHAIN.list.length) return;
      CHAIN.on = true; CHAIN.sid = s.session_id || s.date; requestWake(); chainRemember();
      // RESET 10-13 (REFUSALS.md row 11): the Begin tap is the dynamic freeze's first mark — one fire-and-forget event_begin row, never an error
      try { reportError('event_begin', 'Begin Workout ' + (s.session_id || s.date), 'begin-wo', '', false); } catch (eBegin) {}
      // start at the first slot with unlogged work, so a resumed workout begins where the athlete is
      var target = null;
      for (var ci = 0; ci < CHAIN.list.length; ci++) if (!CHAIN.list[ci].doneAll()) { target = CHAIN.list[ci]; break; }
      (target || CHAIN.list[0]).start();
      chainTell();
    });
    chainTell();
    app.appendChild(beginWo);
    // Moving a workout lives on the CALENDAR (S16), not here. Phil: "We don't need to move to
    // another day on the workout that's shown. I would remove it." You decide what to shuffle while
    // looking at the week, not while standing in the gym with the session open.
    // COMPLEXES ARE NUMBERED AS THE ATHLETE MEETS THEM. P3 leaves gaps when a slot goes unfilled, so
    // an athlete's 07-28 read "Complex 1" then "Complex 3" with no Complex 2 — Phil: "2 comes after 1."
    // The Plan keeps P3's slot id (Comp3) as the identity; only the LABEL is renumbered, so nothing
    // downstream that matches on slot name is affected.
    var compSeen = 0;
    s.slots.forEach(function (slot) {
      var card = el('section', 'slot');
      var head = el('div', 'slot-head');
      var sLabel = slotLabel(slot.slot);
      if (/^Comp\s*\d/i.test(String(slot.slot || ''))) { compSeen += 1; sLabel = 'Complex ' + compSeen; }
      head.appendChild(el('h2', 'slot-title', sLabel));   // "Warm Up 1" / "Complex 1"
      var timerNode = el('span', 'timer');
      // "Begin complex · 3:00" — a check means "I already did that set", so the timer can't
      // auto-start off one; it needs an explicit "I'm starting now". The label says what it does
      // and how long the complex runs, so it reads without a coach standing there.
      var ivs = (slot.round_intervals_s && slot.round_intervals_s.length) ? slot.round_intervals_s : [slot.interval_s || 300];
      // R606 (Phil 2026-08-28): "Begin" alone is ambiguous next to Begin Workout — every complex's
      // independent start is labeled "Start Complex"; a warm-up slot says what IT is.
      var isComp = /^Comp\s*\d/i.test(String(slot.slot || ''));
      var startWord = isComp ? 'Start Complex' : (/^W\s*U\s*p?\s*\d/i.test(String(slot.slot || '')) ? 'Start Warm Up' : 'Start');
      var startBtn = el('button', 'tstart', startWord + ' · ' + fmt(ivs[0])); startBtn.type = 'button';
      var pauseBtn = el('button', 'pause', '⏸'); pauseBtn.type = 'button'; pauseBtn.hidden = true;
      // F14 (A63 pass, Phil 2026-11-04): the Profile's own ⓘ beside Complex 1 opens the timer lesson and a tap closes it;
      // nothing moves for a kid who never taps it. Complex 1 alone, the one he passed.
      var timerLesson = null;
      if (F14_TIMER_INFO && isComp && (compSeen === 1 || F51_EVERY_COMPLEX_INFO)) {   // F51: every complex
        var infoBtn = el('button', 'p-info', 'ⓘ'); infoBtn.type = 'button'; infoBtn.title = 'How the complex timer works';
        timerLesson = el('div', 'p-clk-n slot-lesson', F45_LESSON_OPEN ? COMPLEX_TIMER_LESSON_A91 : COMPLEX_TIMER_LESSON); timerLesson.hidden = true;   // D426: opens only on the athlete's ⓘ tap
        infoBtn.addEventListener('click', function (ev) { ev.stopPropagation(); timerLesson.hidden = !timerLesson.hidden; });
        timerLesson.addEventListener('click', function () { timerLesson.hidden = true; });
        head.classList.add('has-info'); head.appendChild(infoBtn);
      }
      head.appendChild(startBtn); head.appendChild(timerNode); head.appendChild(pauseBtn);
      card.appendChild(head);
      if (timerLesson) card.appendChild(timerLesson);
      // Round titles in interval order, so the pinned bar can say "Complex 1 · Set 3".
      var roundTitles = [];
      (function () {
        var aSideX = slot.exercises[0], maxX = 0;
        slot.exercises.forEach(function (ex) { if (ex.sets.length > maxX) maxX = ex.sets.length; });
        for (var q = 0; q < maxX; q++) {
          var aS = aSideX && aSideX.sets[q];
          roundTitles.push('Set ' + (q + 1) + (aS && aS.kind === 'warmup' ? ' (warm-up)' : ''));
        }
      })();
      // R589 — RE-ADOPT, NEVER RE-OFFER. If this slot's timer is the one already counting, the new
      // header takes over the LIVE timer and hides its own "Begin complex": tapping that button
      // restarted the complex at set 1, which is how a post-log refresh cost an athlete her place
      // mid-complex. Identity is the Plan's slot id, not the displayed label (labels renumber).
      var slotKey = String(slot.slot || sLabel);
      var live = liveTimerFor(slotKey, s.session_id || s.date);
      var timer = live ? live.adopt(timerNode, pauseBtn)
                       : makeTimer(timerNode, pauseBtn, ivs, sLabel, roundTitles, slotKey);
      if (live) startBtn.hidden = true;
      if (typeof tclipPlanSlot === 'function') tclipPlanSlot(slotKey, slot);   // P3-TIMERS 6A: which rounds speak a tempo
      startBtn.addEventListener('click', function () {
        if (timerLesson) timerLesson.hidden = true;
        timer.start(); startBtn.hidden = true;
      });

      // Collapsed form of a complex you haven't reached (or have finished) — rule 1. Tap to open it
      // anyway, because a plan is not an order: you may want to jump ahead.
      var slotSum = el('div', 'slot-sum');
      slotSum.appendChild(el('span', 'ss-t', slot.exercises.map(function (e) { return exLabel(e); }).join(' + ')));
      slotSum.appendChild(el('span', 'slot-state', ''));
      // R589(b) → R606 (Phil 2026-08-28, supersedes last-complex-only): EVERY collapsed later
      // complex carries its own start, labeled "Start Complex" (the last-complex-only "Begin" chip
      // was the interim oddity; "Begin" alone is ambiguous next to Begin Workout). It opens the
      // slot and starts through the SAME startBtn path — never a second timer authority.
      var sumBegin = el('button', 'sum-begin', startWord);
      sumBegin.type = 'button';
      sumBegin.addEventListener('click', function (ev) {
        ev.stopPropagation();
        card.classList.add('open');
        if (!startBtn.hidden) startBtn.click();
      });
      slotSum.appendChild(sumBegin);
      slotSum.addEventListener('click', function () { card.classList.toggle('open'); });
      card.appendChild(slotSum);
      // R606: this slot's seat in the workout chain — start through the startBtn path (one timer
      // authority), trailing = its final set's own rest (already elapsed when the chain advances,
      // so the transition adds only the excess over it).
      CHAIN.list.push({
        key: slotKey, isComp: isComp, trailing: Number(ivs[ivs.length - 1] || 0),
        start: function () { card.classList.add('open'); if (!startBtn.hidden) startBtn.click(); },
        doneAll: function () {
          var rows = card.querySelectorAll('.ex-row');
          return rows.length > 0 && card.querySelectorAll('.ex-row:not(.done)').length === 0;
        }
      });

      var body = el('div', 'sets');
      var aSide = slot.exercises[0];
      // round_offset deals the B-sides into CONSECUTIVE rounds so a complex is never a trio — see the
      // note in LoggerApi buildSession. Older payloads have no offset; `|| 0` keeps them rendering as
      // they always did, so a stale cached session degrades to the old layout rather than vanishing.
      var maxSets = 0;
      slot.exercises.forEach(function (ex) {
        var end = (ex.round_offset || 0) + ex.sets.length;
        if (end > maxSets) maxSets = end;
      });
      // QA-06: ordinals match the athlete's real count — warm-ups are sets too, so the work sets
      // continue from them (3 warm-ups -> the work sets read Set 4, 5, 6), never restarting at 1.
      for (var r = 0; r < maxSets; r++) {
        var roundBox = el('div', 'round');
        var aSet = aSide && aSide.sets[r];
        var isWarmRound = aSet && aSet.kind === 'warmup';
        // Phil: "'warm-up 2' as set header should be 'set 2 (warm-up)' to not confuse with complex
        // naming of warm up 1 or warm up 2". The SLOT is called "Warm Up 1"; a ROUND inside it being
        // called "Warm-up 2" read as a second warm-up slot. Now every round counts on one sequence
        // and the ramp sets are annotated, which also keeps QA-06 (ordinals match the real count).
        var title = 'Set ' + (r + 1) + (isWarmRound ? ' (warm-up)' : '');
        roundBox.setAttribute('data-title', title);   // the NOW tag and the collapsed lines both read this
        roundBox.appendChild(el('div', 'round-title', title));
        var count = 0;
        slot.exercises.forEach(function (ex) {
          var o = ex.round_offset || 0;
          if (r >= o && r - o < ex.sets.length) {
            roundBox.appendChild(exerciseRow(slot, ex, ex.sets[r - o], timer, ex === aSide)); count++;
          }
        });
        if (count > 1) roundBox.classList.add('paired');
        // "collapse set to be shorter if no goal" — but the goal lane is dropped for the ROUND, never
        // for a single row. A warm-up row (no goal) sitting beside a work row (goal) with different
        // lane counts would put their weights at different x, which is exactly the raggedness the
        // symmetry pass fixed. Collapse only when nothing in the round has a goal.
        var rr = [].slice.call(roundBox.querySelectorAll('.ex-row'));
        if (rr.length && rr.every(function (row) { return row.classList.contains('no-goal'); })) roundBox.classList.add('no-goal');
        // One Log button per round (rule 2). Rounds made entirely of timed holds don't get one — the
        // hold's own ▶ IS the action, and you can't log a 45s hold you haven't stood through.
        var loggable = [].slice.call(roundBox.querySelectorAll('.ex-row')).some(function (r) { return r._commit && !r._isDur; });
        // ALWAYS create the button (2026-08-06, j6): a round born all-timed-holds rendered no Log
        // control, so swapping a carry into a loggable lift left the round unloggable. The button
        // now always exists — hidden until syncRound (which already manages visibility) needs it.
        if (true) {
          var act = el('button', 'roundlog'); act.type = 'button'; act.disabled = true;
          act.hidden = !loggable;
          // `var act` is FUNCTION-scoped, and this runs inside the round loop — so every round's
          // handler closed over the SAME variable, which by click time held the LAST round's button.
          // Later rounds are normally disabled (their actuals aren't confirmed yet), so every button
          // read `disabled === true` and returned early: Phil's "It won't let me tap it, so I can't
          // log it" on a button that was visibly blue and enabled.
          // Capture THIS button explicitly, and read state off the event target as well.
          act.addEventListener('click', (function (rb, btn) {
            return function () {
              if (btn.disabled) return;
              var all = [].slice.call(rb.querySelectorAll('.ex-row')).filter(function (r) { return r._commit && !r._isDur; });
              var pending = all.filter(function (r) { return !r.classList.contains('done'); });
              // ACCEPT-ON-TAP (2026-08-06): a shown value IS the athlete's answer. Only a truly
              // empty critical value blocks — with a toast naming it and a flash showing where.
              var blocked = null;
              (pending.length ? pending : all).forEach(function (r) {
                if (r._confirmed || blocked) return;
                var v = r._critVal ? r._critVal() : 1;
                // L181: only a REPS row may block. A weight row's blank/0 is a real answer and logs
                // as it stands — one unweighted lift must never strand its partners in the round.
                if (r._blocks === false || (v != null && v !== '' && Number(v) > 0)) { if (r._confirmActual) r._confirmActual(); else r._confirmed = true; }
                else blocked = r;
              });
              if (blocked) {
                // L185 — THE TOAST NAMES THE ROW THAT IS ACTUALLY DEMANDING (Phil 2026-08-15):
                // "90-90 Switch Weighted needs a weight", not a bare "Enter your weight first" that
                // the athlete attributes to whichever row they were looking at. Naming the exercise
                // here does NOT breach the 07-27 button ruling — that governs the control's LABEL;
                // this is the answer to "why did nothing happen?", and it is useless without the name.
                var bn = ((blocked.querySelector('.ex-name') || {}).textContent || '').trim();
                var need = blocked._needs || 'number';
                miniToast(bn ? (bn + ' needs ' + (need === 'weight' ? 'a weight' : 'its reps'))
                             : ('Enter your ' + need + ' first'));
                var bf = blocked.querySelector('.stepper.editable') || blocked.querySelector('.stepper');
                if (bf) { bf.classList.add('flash'); setTimeout(function () { bf.classList.remove('flash'); }, 1200); }
                // AND SCROLL IT INTO VIEW (his (a) half). A flash on a row below the fold is a flash
                // nobody sees — which is the same failure as not naming it.
                try { blocked.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (eS) {}
                return;
              }
              // UPDATE vs LOG. Skipping rows that are already `.done` made the "Update" button a
              // no-op: an already-logged round has no pending rows, so nothing was committed and the
              // correction never reached the server. Since the per-row checkmark is gone, that button
              // is now the ONLY way to fix a set you mis-entered — it has to re-commit everything.
              // Re-committing appends a fresh log_id; the server keeps the latest per set (hard rule 1:
              // Sessions is append-only, corrections append).
              (pending.length ? pending : all).forEach(function (r) { r._commit(); });
              // COLLAPSE ON UPDATE, like a first-time log (#23). Reaching this round to edit it added
              // `.open` (round-sum click), and CSS only folds a done round when `is-done:not(.open)`.
              // A fresh log never had `.open`, so it collapsed; an edit left it set and the round stayed
              // expanded after Update. Committing is "I'm done with this round" either way — drop `.open`.
              rb.classList.remove('open');
            };
          })(roundBox, act));
          roundBox.appendChild(act);
        }
        body.appendChild(roundBox);
      }
      card.appendChild(body);
      app.appendChild(card);
    });
    serveLoggedSwaps();    // SWAP-SAVE: a lift whose logged sets are a swapped variant's opens on that card again
    serveDefaultAlts(s);   // F24: a lift with the athlete's default alternate opens already on it
    LC_SETS = {};   // LOG-CHECK: a fresh render reads only its own checks
    var finish = el('button', 'finish', 'Finish workout');
    finish.addEventListener('click', function () {
      var total = document.querySelectorAll('.ex-row').length, n = document.querySelectorAll('.ex-row.done').length;
      if (!finish._lcAsked && n < total && !window.confirm((total - n) + ' of ' + total + ' sets aren’t checked off yet. Finish anyway?')) return;
      if (LOG_CHECK_ON && !finish._lcAsked) { finish._lcAsked = true; var lcOdd = logCheckOdd();   // LOG-CHECK: asked once, before the day is sent as done
        if (lcOdd.length) { logCheckScreen(lcOdd, function () { finish.click(); }); return; } }
      if (C48_BLOCK_END && !finish._beatAsked) { finish._beatAsked = true; var owedF = beatOwed();   // C48-WORK-TIME: asked once, before the day is sent as done
        if (owedF.length) { beatAskOwed(owedF, function () { finish.click(); }); return; } }
      drain();   // flush the queue so the summary sees this session's sets
      // Phil, after a full session: "i logged the workout, but complex 1 timer still going so that
      // should end if workout is ended". A rest timer counting down for a workout that is over is
      // just noise that follows you out of the gym.
      clearTimerBar();
      // Mark done → reopening advances to the next session. On the server's ACK, drop the locally
      // cached week and silently re-warm it with post-complete truth — otherwise the calendar's
      // instant-paint shows the workout un-done "for a while" (Phil 2026-08-08: same race as the
      // drag-move; the cache repainted pre-complete state until a later fetch corrected it).
      // R1330 (an athlete 2026-09-30 18:50): CAPTURE THE ID BEFORE THE DEFERRED WORK ARMS. Her summary took
      // 17.9 s, she left the completion screen, that sets SESSION = null (:4137 below) — and the 20 s
      // completion_slow watchdog then read `SESSION.session_id` on a null SESSION and threw
      // `null is not an object`. The crash took the report with it: the line that exists to record her
      // slow screen is the line that crashed on her, so the slow completion went unreported as well as
      // uncaught. Every deferred callback on this path now uses this local instead of the live global.
      // The app already had the idiom at :1826 and :2076; this path is where it never landed.
      // Proven red-then-green by j38 ARM 3 (BP_R1330=1): pre-fix 1 session_id pageerror and NO
      // completion_slow; post-fix neither. Reversing line: this var, and the four uses below.
      var finSid = SESSION ? SESSION.session_id : '';
      sendComplete(finSid).then(function () {
        try { localStorage.removeItem('bp_week_' + CACHE_V + '_' + athlete); weekTouch(); } catch (e) {}   // R1385: a completion is a local change to the week
        fetchJson(readUrl() + '?action=week&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token))
          .then(function (d) {
            if (d && d.ok && d.sessions && d.sessions.length) {
              try { localStorage.setItem('bp_week_' + CACHE_V + '_' + athlete, JSON.stringify({ at: Date.now(), plain: weekPlain(d), sessions: d.sessions })); } catch (e) {}
            }
          });
      });
      // R635 (an athlete 2026-08-26): completion renders IMMEDIATELY from what the phone already knows,
      // and the server's richer summary UPGRADES it in place when it lands. The old shape —
      // 'Loading summary…' + a fetch with an empty catch — sat frozen for the summary's own
      // cold-build seconds and FOREVER on a failed fetch (the R631 stall class on the exit door).
      var sumScreen = newScreen();
      renderSummary(n, null);
      if (FINISH_SUMMARY_BEHIND && finSid) BEHIND_CALL['summary|' + finSid] = 1;   // PHONE-TRACK2: the screen is up; the read below is behind her
      var url = cfg.WEBAPP_URL + '?action=summary&athlete=' + encodeURIComponent(athlete) +
        '&session_id=' + encodeURIComponent(finSid) + '&token=' + encodeURIComponent(token);
      // R798(b) — completion_slow (Phil 2026-08-31: "add completion_slow and route it to the
      // readiness row"). These are DETECTION thresholds, not the budget: completion_screen_max_s
      // (Thresholds cell) is graded server-side by the speed gate (L326). The client's job is to
      // report the athlete-felt fact — a summary upgrade that lands late (measured seconds in the
      // message, so the report can grade it against the cell) or never lands at all (the 20-30s
      // eyewitness class). Reports fire even if the athlete navigated away: leaving a slow screen
      // IS the signal.
      // D435 (Phil 2026-11-19, P0: June's "finishing the workout" summary "10 s+ late or missing", in the letter 11-17 and
      // 11-19) — THE WATCHDOG SAYS HOW LONG THE SCREEN WAS LOOKED AT. Both of June's reports were written by this timer
      // with no clock on them: 11-18 she tapped Finish 22:32:28Z and the page went hidden 4.2 s later (her complete row:
      // hidden=1551761 of ms=1555971); iOS froze the 20 s timer in her pocket and it fired 26 min later on her return.
      // 11-16 the same, 15 min later. K4 read each as "untimed" and the letter printed it as a summary she waited on.
      // The row now carries `ms=` (the wall from the tap) and `hidden=` (the page's hidden ms inside it), the pair K4
      // already grades for api_slow (K4_FELT_LAW: hidden >= half the wall = background), and the message says
      // "no wait felt" in that case. Nothing about when the summary is fetched, painted or reported changes.
      // Reversing line: drop sumH0 and the two `_sumClock_()` extras, and restore the two bare messages.
      var COMPLETION_SLOW_MS = 10000, COMPLETION_WATCHDOG_MS = 20000;
      var sumT0 = Date.now(), sumH0 = _hiddenMs(), sumSettled = false, sumReported = false;
      var _sumClock_ = function () {
        var ms = Math.max(0, Date.now() - sumT0), hid = Math.max(0, Math.min(ms, _hiddenMs() - sumH0));
        return { ms: ms, hid: hid, extra: 'ms=' + ms + ' hidden=' + hid,
                 said: hid >= ms / 2 ? ', the app was in the background for ' + (Math.round(hid / 100) / 10) + 's of it — no wait felt' : '' };
      };
      setTimeout(function () {
        if (sumSettled || sumReported) return;
        sumReported = true;
        var ck = _sumClock_();
        reportError('completion_slow', 'summary still pending after ' + COMPLETION_WATCHDOG_MS + 'ms' + ck.said, finSid, ck.extra);   // R1330: finSid, never SESSION — the athlete may have left
      }, COMPLETION_WATCHDOG_MS);
      setTimeout(function () {
        fetchJson(url).then(function (d) {
          delete BEHIND_CALL['summary|' + finSid];
          sumSettled = true;
          var sumMs = Date.now() - sumT0;
          if (sumMs > COMPLETION_SLOW_MS && !sumReported) {
            sumReported = true;
            var ck2 = _sumClock_();
            reportError('completion_slow', 'summary landed after ' + (Math.round(sumMs / 100) / 10) + 's' + ck2.said, finSid, ck2.extra);   // R1330: finSid, never SESSION
          }
          if (!isCurrent(sumScreen)) return;             // the athlete moved on; leave their screen alone
          if (d && d.ok) renderSummary(n, d);            // any failure: the local completion stands
        });
      }, 1200);
    });
    app.appendChild(finish);
    refocus();   // rule 1: set the opening focus before the athlete sees anything
  }

  // Sweep payloads written by an older build. localStorage is small on iOS and a stale session that
  // can never be read again is pure cost.
  try {
    var kill = [];
    for (var ki = 0; ki < localStorage.length; ki++) {
      var k = localStorage.key(ki);
      if (/^bp_(sess|week|prof|exlist)_/.test(k) && k.indexOf('_' + CACHE_V + '_') < 0) kill.push(k);
    }
    kill.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
  } catch (e) {}

  function load() {
    if (!cfg.WEBAPP_URL || cfg.WEBAPP_URL.indexOf('REPLACE_') === 0) return show('App not configured yet (WEBAPP_URL).', 'err');
    if (!athlete || !token) return show('Missing athlete or token — open your personal link.', 'err');
    enrollDevice();   // R601: one-time invisible device enrollment; a no-op once enrolled
    var open = null; try { open = sessionStorage.getItem('bp_open_session'); } catch (e) {}
    if (open) return openSession(open);   // restore the workout a reload interrupted
    loadHome();
  }

  // ---- Home = calendar of the athlete's sessions; tap a day to open that workout ----
  function mondayOf(s) { var x = new Date(s + 'T00:00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  function ymd(d) { return d.toLocaleDateString('en-CA'); }
  // R1385 (QUEUE b, 2026-10-03 21:08 slot) — THE CALENDAR THE ATHLETE IS ALREADY LOOKING AT.
  // an athlete's `week` rows are the felt action with no request-side owner: Phil's felt ruler (R1356)
  // ranks them 6 rows / 36.5 s worst, and R1360 measured the route end to end — server 75 ms and
  // 85 ms under a 6417 ms and 6534 ms wall, so 6.3 s of the 6.4 s is one cold Apps Script
  // invocation and "on this path only REMOVING REQUESTS can help". Nothing had removed one. The
  // slow-read ring read live 2026-10-03 holds FOUR of his week reads in 77 minutes
  // (17:41 18.5s · 18:34 11.8s · 18:45 9.6s · 18:57 18.2s).
  // The defect is R1359's, one screen over: loadHome paints the calendar from this cache and then
  // fetched UNCONDITIONALLY, and the cache entry has carried `at: Date.now()` since it was born
  // with NOTHING EVER READING IT. Now it is read, under three conditions that each exist for a
  // rule the speed must not buy:
  //   1. WEEK_BOOTED — the FIRST loadHome of a page life always fetches. The week payload carries
  //      `pwa_ver` and versionHandshake() on it is the stale-client self-heal P0 of 2026-08-12.
  //   2. `plain` — the skip repaints from `sessions` alone, so it is only taken when the last
  //      server payload carried nothing else TO DRAW. A cache written by an older build has no
  //      `plain` key and is never skipped, so there is no migration and the unsafe direction is
  //      the default.
  //      WHICH KEYS COUNT WAS READ, NOT GUESSED (2026-10-03 23:0x slot, `scripts/athlete-payload.sh
  //      <A> week` on the deployed backend @1065). The first cut of this guard also refused on
  //      `next_round_preview` and `round_pending`, and the read says ALL FOUR athletes — an athlete,
  //      an athlete, Phil AND QA_Harness — carry a non-empty `next_round_preview`, so that cut could
  //      never skip one request for ANYONE. It was dead code, not a harness artifact.
  //      `next_round_preview` DRAWS NOTHING: it is renderCalendar's `nextPreview` parameter and the
  //      body never reads it (the NEXT ROUND section is built from each session's own `next_round` /
  //      `held` flags). `round_pending` draws text in ONE place — the `!dated.length` empty-grid
  //      line — which condition 4 excludes by construction. `bw_missing` draws a real card
  //      (renderBwIntake), so it alone keeps a payload un-plain.
  //   4. WEEK_DREW_DATED — the paint actually put a dated row on the grid. renderCalendar reports
  //      what it drew rather than this guard re-deriving it. an athlete is why: he carries
  //      `round_pending: true` tonight (his next board was lawfully refused), and his empty-grid
  //      line must never freeze on a cache while the round he is waiting for is built.
  //   3. the epoch — any local change to the week (a move's date patch, a status flip, a
  //      completion) stamps `bp_week_epoch`, and a cache written before that stamp is stale
  //      however young it is. Accuracy first (goal 1): a kid never reads a day the phone has
  //      already changed under it.
  // Reversing line: WEEK_FRESH_MS = 0 restores the unconditional refetch (every cache reads stale).
  var WEEK_FRESH_MS = 5 * 60 * 1000;
  var WEEK_BOOTED = false;
  var WEEK_DREW_DATED = false;   // set by renderCalendar: did the paint put at least one DATED row on the grid
  function weekEpoch() { try { return Number(localStorage.getItem('bp_week_epoch')) || 0; } catch (eWE) { return 0; } }
  function weekTouch() { try { localStorage.setItem('bp_week_epoch', String(Date.now())); } catch (eWT) {} }
  function weekCacheFresh(at) { var n = Number(at) || 0; return n > 0 && (Date.now() - n) <= WEEK_FRESH_MS && n >= weekEpoch(); }
  function weekPlain(d) { return !(d && d.bw_missing); }   // see condition 2 above: bw_missing is the only week key that draws anything the sessions repaint does not
  try { window.BP_weekFresh = weekCacheFresh; } catch (eWS) {}   // j70 seam
  // R564: the server ACK is the truth about a move, so the cached week adopts it immediately.
  // loadHome instant-paints that cache, and its refresh path deliberately keeps the paint on a
  // server hiccup — which, right after a move (the server just wrote the Plan and rebuilt Coach
  // View), is the likeliest moment for one. Without this patch the pre-move cache repaints and the
  // athlete watches a date the server has already changed.
  function patchWeekCacheDate(sessionId, toDate) {
    try {
      var k = 'bp_week_' + CACHE_V + '_' + athlete;
      var raw = localStorage.getItem(k); if (!raw) return;
      var obj = JSON.parse(raw);
      (obj.sessions || []).forEach(function (s) {
        if (String(s.session_id) === String(sessionId)) s.date = String(toDate);
      });
      localStorage.setItem(k, JSON.stringify(obj));
      weekTouch();   // R1385: the phone changed the week itself — the next loadHome reads the server, not this guess
    } catch (e) {}
  }
  // R929 (Phil 2026-09-06, "the lagging checkmark"): the phone's cached week adopts the status the
  // server will report the instant a commit changes it — planned -> started on the first set, -> done
  // when every row is checked — so the calendar's instant paint after Back is already right. The
  // server kills its own week key on the same flip (_statusFlipKeys_); this is the phone's half.
  // Never downgrades: a session the server already reports done stays done.
  function patchWeekCacheStatus(sessionId, status) {
    try {
      var k = 'bp_week_' + CACHE_V + '_' + athlete;
      var raw = localStorage.getItem(k); if (!raw) return;
      var obj = JSON.parse(raw), changed = false;
      (obj.sessions || []).forEach(function (s) {
        if (String(s.session_id) === String(sessionId) && s.status !== 'done' && s.status !== status) { s.status = status; changed = true; }
      });
      if (changed) { localStorage.setItem(k, JSON.stringify(obj)); weekTouch(); }   // R1385: a local status flip supersedes the clock
    } catch (e) {}
  }
  function loadHome() {
    // Takes a screen ticket like every other loader. Without one, a slow week fetch resolving AFTER the
    // athlete opened a workout ran renderCalendar over the top of it — and renderCalendar sets
    // SESSION = null, so the very next set they logged silently did nothing (mkLog has no session to
    // attach it to). That is Phil's "I couldn't log sets 1 through 6" and "couldn't even update and
    // log set 3": the set was not rejected, it was dropped by a screen the athlete had already left.
    var mine = newScreen(); HOME_SCREEN = mine;   // FINISH-CLOSE: completeLandedWeek repaints only this screen
    // Same instant-paint as openSession: the calendar is the FIRST thing an athlete sees, so it must
    // never sit on a spinner waiting for a cold backend build.
    var cachedWk = null, cachedWkAt = 0, cachedWkPlain = false;
    try {
      var raw = localStorage.getItem('bp_week_' + CACHE_V + '_' + athlete);
      var rawO = raw ? JSON.parse(raw) : null;
      cachedWk = rawO ? rawO.sessions : null; cachedWkAt = rawO ? rawO.at : 0; cachedWkPlain = !!(rawO && rawO.plain === true);
    } catch (e) {}
    if (cachedWk && cachedWk.length) { renderCalendar(cachedWk); prefetchNext(cachedWk, cachedWkAt); } else show('Loading your plan…');
    // R1385: the calendar is PAINTED with a dated grid and its payload is fresh, plain and
    // un-superseded — there is nothing a cold round trip can add, so no request is made. See the block
    // above patchWeekCacheDate for why each of the four conditions is there; drop any one of them and
    // the skip buys speed with either accuracy (goal 1) or the stale-client self-heal.
    if (WEEK_BOOTED && cachedWk && cachedWk.length && cachedWkPlain && WEEK_DREW_DATED && weekCacheFresh(cachedWkAt)) {
      try { window.BP_weekSkips = (window.BP_weekSkips || 0) + 1; } catch (eWk) {}   // j70 seam
      return;   // renderCalendar above already set the nav and the screen — this path draws nothing new
    }
    WEEK_BOOTED = true;
    fetchJson(readUrl() + '?action=week&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token))
      .then(function (data) {
        if (data && data.pwa_ver) versionHandshake(data.pwa_ver);   // stale-client self-heal (P0 2026-08-12)
        if (data && (data.error === 'offline' || data.error === 'server')) {
          if (!cachedWk && isCurrent(mine)) show(data.error === 'server' ? SERVER_HICCUP : 'Offline — reconnect to see your plan.', 'err');
          return;
        }
        // Cache the week regardless — it is good data. Only DRAW if the athlete is still here.
        if (data.ok && data.sessions && data.sessions.length) {
          try { localStorage.setItem('bp_week_' + CACHE_V + '_' + athlete, JSON.stringify({ at: Date.now(), plain: weekPlain(data), sessions: data.sessions })); } catch (e) {}
        }
        if (!isCurrent(mine)) return;
        // R601 self-heal: a REVOKED device token gets ok:false here — drop it, fall back to the
        // bookmark's link token, and retry ONCE. A genuinely dead link still shows the denial.
        if (!data.ok && tokenRejected()) { loadHome(); return; }
        if (!data.ok) { if (!cachedWk) show('Access denied — check your link.', 'err'); return; }
        if (!data.sessions || !data.sessions.length) {
          if (!cachedWk) {
            // A not-yet-started athlete (an athlete, an athlete) has no program until their start date — tell them
            // WHEN it begins instead of a bare "no workouts" (Phil 2026-07-28). Past/absent start -> generic.
            var sd = data.start_date, today2 = todayISO();
            if (sd && sd > today2) {
              var p2 = String(sd).split('-'), dd = new Date(+p2[0], +p2[1] - 1, +p2[2]);
              var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dd.getMonth()];
              var dow = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dd.getDay()];
              show('Your program starts ' + dow + ', ' + mon + ' ' + dd.getDate() + '. See you then! 💪');
            } else if (data.round_pending) {
              // L120 FAIL SOFT (Phil 2026-08-11): a round generation refused by the lawfulness gate
              // must never read as "you have nothing". The kid did everything right — he finished his
              // round. The refusal is ours and it pages the morning report, not him.
              show('Nice work — you finished the round! 💪 Your next one is being built. Check back soon.');
            } else if (F49_INJURY_INTAKE && data.first_board_building) { show('Building your first workout — about ' + (Number(data.first_board_minutes) || 5) + ' minutes. Keep this open, or come back.');
            } else { show('No workouts scheduled yet.'); }
          }
          // BW card renders on the pre-start screen TOO (found before it bit: an athlete opening his
          // invite link SUNDAY would have hit this early return and never seen the card; the setup
          // is one tap whenever he first opens, not gated on sessions existing).
          if (data.bw_missing) renderBwIntake(data);
          return;
        }
        if (Number(data.round_days) > 0) { WEEK_ROUND_DAYS = Number(data.round_days); try { localStorage.setItem('bp_round_days', String(WEEK_ROUND_DAYS)); } catch (eRd) {} }
        WEEK_WIN_END = String(data.round_window_end || '');   // R1428: the move picker's ceiling, from the server's own window read
        renderCalendar(data.sessions, data.next_round_preview, data.round_pending);
        prefetchNext(data.sessions, Date.now());
        // BW SELF-ENTRY (Phil 2026-08-29 launch ruling: the athlete types their own body weight;
        // the server writes BLANK cells only, so a coach-typed value is never touched). One quiet
        // card above the calendar; it disappears on success and never returns (planver bump drops
        // the flag from the next week payload).
        if (data.bw_missing) renderBwIntake(data);
      });
  }
  // R796 HALF 2 (2026-09-02): the THREE-FIELD intake screen — Phil's spec verbatim: BW (required,
  // the overwrite door lives server-side and only while intake is incomplete) + Sex (M/F, blank-only
  // server-side — a coach-typed value renders LOCKED here, never as an editable field whose entry
  // would be discarded) + Sport/Position (picker; option list = Position Plan col A, riding the week
  // payload — rule 16, never hardcoded). Falls back to the original one-field BW card when the
  // payload predates the intake fields (older server), so no client/server deploy order can strand it.
  function renderBwIntake(data) {
    if (document.querySelector('.bw-intake')) return;
    data = data || {};
    var pf = data.intake_prefill || {};
    var sports = data.intake_sports || null;
    var threeField = !!(data.intake_missing && sports);
    var card = el('section', 'slot open bw-intake');
    card.appendChild(el('h2', 'slot-title', 'One-time setup'));
    var body = el('div', 'sets');
    body.appendChild(el('div', 'ex-note', 'Your body weight (lb) — your levels are computed from it:'));
    var inp = document.createElement('input');
    inp.type = 'number'; inp.inputMode = 'decimal'; inp.className = 'bw-in'; inp.min = 60; inp.max = 400; inp.placeholder = 'lb';
    if (threeField && pf.bw) inp.value = String(pf.bw);
    body.appendChild(inp);   // the BW field sits under its own label, ahead of the sex/sport fields
    var sexSel = null, sportSel = null;
    if (threeField) {
      body.appendChild(el('div', 'ex-note', F49_INJURY_INTAKE ? 'Sex assigned at birth:' : 'Sex:'));
      if (pf.sex) {
        body.appendChild(el('div', 'ex-note', pf.sex === 'M' ? 'Male — set by your coach' : 'Female — set by your coach'));
      } else {
        sexSel = document.createElement('select'); sexSel.className = 'bw-in';
        [['', 'Choose…'], ['M', 'Male'], ['F', 'Female']].forEach(function (o) {
          var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; sexSel.appendChild(op);
        });
        body.appendChild(sexSel);
      }
      body.appendChild(el('div', 'ex-note', 'Sport & position:'));
      if (pf.sport) {
        body.appendChild(el('div', 'ex-note', pf.sport + ' — set by your coach'));
      } else {
        sportSel = document.createElement('select'); sportSel.className = 'bw-in';
        var op0 = document.createElement('option'); op0.value = ''; op0.textContent = 'Choose…'; sportSel.appendChild(op0);
        sports.forEach(function (s9) {
          var op9 = document.createElement('option'); op9.value = s9; op9.textContent = s9; sportSel.appendChild(op9);
        });
        body.appendChild(sportSel);
      }
    }
    var daysSel = null, startIn = null;
    if (G3_SETUP_DAYS_START && threeField && Number(data.intake_days) > 0) {
      body.appendChild(el('div', 'ex-note', 'Days a week you train:'));
      if (pf.days) body.appendChild(el('div', 'ex-note', pf.days + ' days a week — set by your coach'));
      else {
        daysSel = document.createElement('select'); daysSel.className = 'bw-in';
        var opD = document.createElement('option'); opD.value = ''; opD.textContent = 'Choose…'; daysSel.appendChild(opD);
        for (var dn = 1; dn <= Number(data.intake_days); dn++) { var opN2 = document.createElement('option'); opN2.value = String(dn); opN2.textContent = String(dn); daysSel.appendChild(opN2); }
        body.appendChild(daysSel);
      }
      body.appendChild(el('div', 'ex-note', 'The day you start:'));
      if (data.start_date) body.appendChild(el('div', 'ex-note', String(data.start_date) + ' — set by your coach'));
      else { startIn = document.createElement('input'); startIn.type = 'date'; startIn.className = 'bw-in'; body.appendChild(startIn); }
    }
    var injRows = [];   // F49-INJURY (A119b): one injury at a time; a region picked asks its pain now, 0 to 10; up to three
    if (F49_INJURY_INTAKE && threeField && data.intake_regions && data.intake_regions.length) {
      body.appendChild(el('div', 'ex-note', 'Any past injury?'));
      var addInj = el('button', 'p-more', '+ Add another injury'); addInj.type = 'button';
      var injSync = function () { var lastI = injRows[injRows.length - 1]; addInj.style.display = (injRows.length < 3 && lastI && lastI.sel.value) ? '' : 'none'; };
      var injAdd = function () {
        if (injRows.length >= 3) return;
        var selI = document.createElement('select'); selI.className = 'bw-in';
        var opN = document.createElement('option'); opN.value = ''; opN.textContent = 'None'; selI.appendChild(opN);
        data.intake_regions.forEach(function (rg) { var opR = document.createElement('option'); opR.value = rg; opR.textContent = rg; selI.appendChild(opR); });
        var painL = el('div', 'ex-note', 'Pain there now? 0 = none … 10'), painS = document.createElement('select'); painS.className = 'bw-in';
        for (var pn = 0; pn <= 10; pn++) { var opP = document.createElement('option'); opP.value = String(pn); opP.textContent = String(pn); painS.appendChild(opP); }
        painL.style.display = painS.style.display = 'none';
        selI.addEventListener('change', function () { painL.style.display = painS.style.display = selI.value ? '' : 'none'; injSync(); });
        [selI, painL, painS].forEach(function (nd) { body.insertBefore(nd, addInj); }); injRows.push({ sel: selI, pain: painS }); injSync();
      };
      addInj.addEventListener('click', injAdd); body.appendChild(addInj); injAdd();
    }
    var save = el('button', 'roundlog', 'Save'); save.type = 'button';
    var note = el('div', 'ex-note', '');
    save.addEventListener('click', function () {
      var v2 = Number(inp.value);
      if (!v2 || v2 < 60 || v2 > 400) { note.textContent = 'Enter your weight in pounds (60–400).'; return; }
      var sexV = pf.sex || (sexSel ? sexSel.value : '');
      if (threeField && !sexV) { note.textContent = 'Choose Male or Female.'; return; }
      var sportV = pf.sport ? '' : (sportSel ? sportSel.value : '');   // a coach-set sport is never re-sent
      if (threeField && !pf.sport && !sportV) { note.textContent = 'Choose your sport & position.'; return; }
      if (daysSel && !daysSel.value) { note.textContent = 'Choose how many days a week you train.'; return; }
      if (startIn && !startIn.value) { note.textContent = 'Choose the day you start.'; return; }
      save.disabled = true; note.textContent = 'Saving…';
      var url = threeField
        ? cfg.WEBAPP_URL + '?action=setintake&athlete=' + encodeURIComponent(athlete) +
          '&token=' + encodeURIComponent(token) + '&bw=' + encodeURIComponent(v2) +
          '&sex=' + encodeURIComponent(sexV) + '&sport=' + encodeURIComponent(sportV) + (daysSel ? '&days=' + encodeURIComponent(daysSel.value) : '') + (startIn ? '&start=' + encodeURIComponent(startIn.value) : '') +
          injRows.filter(function (q) { return q.sel.value; }).map(function (q, n) { return '&inj' + (n + 1) + '=' + encodeURIComponent(q.sel.value) + '&pain' + (n + 1) + '=' + encodeURIComponent(q.pain.value); }).join('')
        : cfg.WEBAPP_URL + '?action=setbw&athlete=' + encodeURIComponent(athlete) +
          '&token=' + encodeURIComponent(token) + '&bw=' + encodeURIComponent(v2);
      fetchJson(url)
        .then(function (r2) {
          if (r2 && r2.ok) { card.remove(); loadHome(); }
          else { save.disabled = false; note.textContent = 'Could not save — try again.'; }
        })
        .catch(function () { save.disabled = false; note.textContent = 'Could not save — try again.'; });
    });
    body.appendChild(save); body.appendChild(note);
    card.appendChild(body);
    app.insertBefore(card, app.firstChild);
  }
  // Calendar = a CURRENT-WEEK strip + a day list. Phil, after using the month grid: "the list is
  // probably better than the calendar above. I don't know why we have the calendar above." He was
  // right — 7 columns on a 390px phone gives each day ~40px, which is why workout names had to move
  // out of it in the first place. The strip keeps the week at a glance; the list does the work.
  //
  // The DATE is its own column, not part of the tile: "some days might be zero workouts and some
  // days might have 2". A tile-per-day can't express either.
  // R1067's PHONE HALF (2026-09-17; the SLOW OPENS red on an athlete and Phil — a first open of a fresh round has no cached copy, so the tap
  // waits for the whole cold build): the calendar PREFETCHES the next workout the moment it renders, into the same cache the open
  // paints from (`cacheSession`), so the first tap of a round paints instantly like a second tap does. One request per calendar load,
  // only when no cached copy exists, never over a tap in flight, silently (no render, no card, no report). The next workout is the
  // tile the calendar itself marks next (`wo-next`: the first open-round session not done or missed). Reversing line: the two
  // `prefetchNext(...)` calls at the calendar's render sites.
  // ORPHANSID-PURGEUP (2026-11-03): A LIST OLDER THAN AN HOUR IS NEVER PREFETCHED FROM. A session id dies when a mint or a
  // re-row re-lays its round, and the phone held the dead one in a list the server served before that: 11-03 13:37Z Phil's
  // phone asked bg=prefetch for Phil_2026-11-02, killed by 03:06Z's re-lay, off its CACHED WEEK (loadHome paints it and used
  // to prefetch from it before the fresh week landed) — K4's session_not_found. All four measured dead asks (10-27/28 an athlete
  // x3, 11-03 Phil) came 5-10 h after the death, so every one rode a list over an hour old. `at` = when the server served
  // the list (the week cache's own `at`; omitted = served just now). Cost: an open on a stale cache warms the next workout
  // one week round trip later, off the fresh week. Reversing line: PREFETCH_TRUST_MS = Infinity.
  var PREFETCH_INFLIGHT = {}, PREFETCH_LAST = null, PREFETCH_LAST_AT = 0;   // K4-BGROT: the list the re-warm below re-asks with
  var PREFETCH_TRUST_MS = 60 * 60 * 1000;
  function prefetchNext(sessions, at) {
    try {
      var servedAt = (at === undefined) ? Date.now() : (Number(at) || 0);
      if (!(servedAt > 0 && Date.now() - servedAt <= PREFETCH_TRUST_MS)) return;
      if (sessions && sessions.length) { PREFETCH_LAST = sessions; PREFETCH_LAST_AT = servedAt; }   // K4-BGROT: so the wake can re-ask the same question
      var todo = [];
      (sessions || []).forEach(function (s) { if (s && s.open_round && s.status !== 'done' && s.status !== 'missed' && s.session_id) todo.push(s.session_id); });
      if (!todo.length) return;
      prefetchChain(PREFETCH_ROUND_ON ? todo : todo.slice(0, 1), 0);
    } catch (ePf) {}
  }
  // PHONE-1208 (b1) (GRADER 12-08 04:48 row 479 item 10, "an open with no saved copy"): the calendar warmed ONE workout, the
  // tile it marks next. A tap on any other day of the open round found no copy and waited the whole server build (3.3-10.8 s
  // on 9 of 15 athlete-days since 12-01, qa/for-phil/PHONE-FELT.md). Flag on: after the next one lands, the chain warms the
  // round's other unstarted days, ONE AT A TIME (never more than one warm read in flight, the same footprint as today), each
  // only when the phone has no copy, and it stops the moment a workout is open (her saves own the connection then) or a
  // warm read fails (the wake re-warm below starts it again). Flag off: the list is the next workout alone, so this is
  // byte-for-byte the old single warm. No pixel moves. Walk: qa/walks/phone-1208.mjs --part b1.
  // Reversing line: PREFETCH_ROUND_ON = false.
  var PREFETCH_ROUND_ON = true;    // ON 12-08 19:3x (GRADER 19:03 row 522; A140, A141 pass Phil 19:02)
  function prefetchChain(list, i) {
    try {
      var sid = '';
      for (; i < list.length; i++) {
        sid = list[i];
        if (PREFETCH_INFLIGHT[sid]) return;   // a warm of this list is already running; it walks on by itself (one in flight, never two)
        if (cachedSession(sid)) { if (!PREFETCH_ROUND_ON) return; continue; }
        try { if (sessionStorage.getItem('bp_open_session') === sid) { if (!PREFETCH_ROUND_ON) return; continue; } } catch (eO) {}
        break;
      }
      if (i >= list.length) return;
      if (i > 0) { var openNow = ''; try { openNow = sessionStorage.getItem('bp_open_session') || ''; } catch (eO2) {} if (openNow) return; }
      var next = function () { if (PREFETCH_ROUND_ON) setTimeout(function () { prefetchChain(list, i + 1); }, 0); };
      PREFETCH_INFLIGHT[sid] = 1;
      // R1637: ... AND IT ASKS THE RIDE-ALONG QUESTION TOO (`regenAskParam`, R1612/A35 `pass`). Until
      // tonight this read was the ONE copy of the open's own question that did not carry `&regen_date=`,
      // which is why a tap could never join it and a cold open cost two builds of the same workout. With
      // the param on both, the pair differs by `&bg=prefetch` alone — the one thing the join key ignores
      // — so the tap joins this trip and is handed the status the card paints from, with no second read.
      fetchJson(readUrl() + '?action=session&athlete=' + encodeURIComponent(athlete) + '&session_id=' + encodeURIComponent(sid) + '&token=' + encodeURIComponent(token) + '&bg=prefetch' + regenAskParam(), 0)   // K4-BGROT: `0` tries. A prefetch is a cache warm and its retry is the kid's own tap, and the default two would re-enter `fetchJson` 1200 ms after the hide abort — on a page that is already freezing, which is the very call this row ends. bg=prefetch: a background call — its slowness reports as such, never as a wait (Phil 09-18 item 2)
        .then(function (data) { delete PREFETCH_INFLIGHT[sid]; if (data && data.ok && data.session && !cachedSession(sid)) cacheSession(sid, data.session); if (data && data.ok) next(); })
        .catch(function () { delete PREFETCH_INFLIGHT[sid]; });
    } catch (ePc) {}
  }
  // K4-BGROT's OTHER HALF, AND THE REASON THE ABORT COSTS THE KID NOTHING: the hide handler ends the
  // prefetch, so the warm has to be RE-TAKEN when the page comes back — otherwise this row would have
  // traded an ErrorLog row for the cold open it is also trying to prevent. Idempotent by construction:
  // `prefetchNext` returns at once when the session is already cached, already in flight, or is the one
  // open on screen; and this never fires while a workout is open, so it can add no trip for a kid who
  // is training. One tick late so the aborted call's own `catch` has cleared `PREFETCH_INFLIGHT` first.
  try {
    document.addEventListener('visibilitychange', function () {
      try {
        if (document.hidden || !PREFETCH_LAST) return;
        var openSid = ''; try { openSid = sessionStorage.getItem('bp_open_session') || ''; } catch (eW1) {}
        if (openSid) return;
        setTimeout(function () { try { prefetchNext(PREFETCH_LAST, PREFETCH_LAST_AT); } catch (eW2) {} }, 0);
      } catch (eW3) {}
    });
  } catch (eW4) {}
  function renderCalendar(sessions, nextPreview, roundPending) {
    // DUMB CALENDAR (Phil 2026-08-12, the mandated fallback): one screen, page too short to hide the
    // truth. Top: OPEN sessions, flat list, tap to start. Below: LOGGED history, newest first. No
    // date grid, no empty future rows, no scroll anchor — the clever version rendered a desert of
    // empty day rows and loaded scrolled into it, so the phone read as an empty app while the menu
    // sat 1000px above the fold. Boring and true beats clever and empty.
    try { sessionStorage.removeItem('bp_open_session'); } catch (e) {}
    SESSION = null; app.innerHTML = ''; renderNav('cal');
    // L132: a reload deferred mid-workout (versionHandshake) fires HERE — the calendar, with no live
    // session, is the safe point. The mark machinery below it still guarantees once-per-version.
    var pendR = null; try { pendR = sessionStorage.getItem('bp_pending_reload'); } catch (e) {}
    if (pendR) { try { sessionStorage.removeItem('bp_pending_reload'); } catch (e) {} versionHandshake(pendR); }
    meta.textContent = athlete + ' · pick a workout';
    var open = [], nextOpen = [], held = [], logged = [];
    // FINISH-CLOSE (12-08 18:2x): a Finish still in her queue paints done, as her own tap's Finish screen does (R635); the server's
    // status wins once it answers, and a stale_complete drops the queue entry (so the tile reads open again). Reversing line: delete this.
    if (FINISH_CLOSE_DRAIN) { var pendSids = {}; pendingCompletes().forEach(function (x) { pendSids[x.sid] = 1; });
      sessions = (sessions || []).map(function (s) { return (pendSids[s.session_id] && s.status !== 'done' && !s.held) ? Object.assign({}, s, { status: 'done' }) : s; }); }
    if (DAY_MOVE_INSTANT) sessions = moveOverlay(sessions);   // DAY-MOVE-WAIT: a move still behind her is already on its new day
    (sessions || []).forEach(function (s) {
      if (s.held || s.status === 'held') held.push(s);
      else if (s.next_round && s.open_round && s.status !== 'done') nextOpen.push(s);   // rolling-law unlock: tappable, next-round section
      else if (s.open_round && s.status !== 'done') open.push(s);
      else if (s.status === 'done' || s.status === 'started') logged.push(s);
      // closed-round unlogged debris renders nowhere: not actionable, not logged (board items 9/11)
    });
    function tile(s, tappable) {
      var b = el(tappable ? 'button' : 'div', 'wo st-' + (tappable ? (s.status === 'missed' ? 'planned' : s.status) : 'held'));
      if (tappable) { b.type = 'button'; b.dataset.session = s.session_id; }
      b.appendChild(el('div', 'wo-name', woTitle(s)));
      var bits = [];
      // R376 (Phil 2026-08-19): FOUR statuses, as WORDS — "a status rather than a color, or both".
      // completed (faint) · started (no "resume" — his words: "you don't need resume") · missed
      // (still tappable inside the round's 7-day window) · not started.
      if (tappable) bits.push(s.status === 'done' ? 'completed' : s.status === 'started' ? 'started'
        : s.status === 'missed' ? 'missed' : 'not started');
      // R375: the anchors moved UP into the title; the theme word ("Full Body") lives here so the
      // held-tile unlock phrasing below still shares its vocabulary with something on screen.
      if (s.top_ex && s.top_ex.length) bits.push(titlePhrase(s.name || s.theme || ''));
      if (s.est_min) bits.push('~' + s.est_min + ' min');
      // R347 (Phil 2026-08-18): under the NEXT ROUND banner, a dangling "— this round" suffix read
      // as a label ON the tile ("this round" on two of three sessions). The phrase belongs to the
      // PREREQUISITE: it unlocks after the current round finishes that theme.
      if (!tappable) bits = ['unlocks after this round’s ' + titlePhrase(s.name || s.theme || 'its theme')];   // friendly name, never the theme code (leak fix)
      b.appendChild(el('div', 'wo-sub', bits.join(' · ')));
      if (tappable) b.addEventListener('click', function () { openSession(s.session_id); });
      return b;
    }
    // DAY-GRID (Phil's calendar ruling 2026-08-12, restoring the original presentation): workouts
    // render ON their assigned dates — the engine dates them at mint (ECC -> UE -> TOTAL spacing)
    // and rolls any unlogged current-round session forward to today server-side, so nothing
    // strands, nothing reads "missed", and today is never empty mid-round. Hold-drag moves a
    // workout to another day (the athlete's right, as the old calendar allowed). History scrolls
    // back above; the view anchors with today at the top; next round renders below.
    function dayRowFor(ds, grid, rowsByDate) {
      if (rowsByDate[ds]) return rowsByDate[ds];
      var row = el('div', 'day-row'); row.dataset.date = ds;
      var g = el('div', 'day-g');
      var d = null; try { var pp = String(ds).split('-'); d = new Date(+pp[0], +pp[1] - 1, +pp[2]); } catch (e) {}
      g.appendChild(el('div', 'day-dow', d ? dowName(d) : ''));
      g.appendChild(el('div', 'day-date', d ? ((d.getMonth() + 1) + '/' + d.getDate()) : String(ds)));
      row.appendChild(g);
      var slot = el('div', 'day-wos'); row.appendChild(slot);
      row._slot = slot; rowsByDate[ds] = row; grid.appendChild(row);
      return row;
    }
    var grid = el('div', 'days'), rowsByDate = {}, todayStr = ymd(new Date()), todayRow = null;
    var dated = logged.concat(open).filter(function (s) { return s.date; });
    WEEK_DREW_DATED = dated.length > 0;   // R1385 condition 4: with a dated grid the `roundPending` line below is unreachable, so a cached repaint cannot freeze it
    try { window.BP_weekDrewDated = WEEK_DREW_DATED; } catch (eWD) {}   // j70 seam
    dated.sort(function (a, b) { return String(a.date) < String(b.date) ? -1 : 1; });   // oldest first: history above, today at anchor
    // F2 (Phil 2026-08-13): ONE workout is ONE card. A started-unfinished session renders on TODAY and
    // nowhere else — the 2026-08-12 ruling put it on today's row *as well as* its own date, which gave
    // one workout two tiles, two places to look and two things to tap. The card carries its resume
    // label below. DONE rows never move: their date is the record (L123, dates are for logged work).
    function effDate(s) { return (s.status === 'started' && s.date !== todayStr) ? todayStr : s.date; }
    var allDates = [];
    dated.forEach(function (s) { var ed = effDate(s); if (allDates.indexOf(ed) < 0) allDates.push(ed); });
    allDates.sort();   // a resumed session lands today, which may be later than every logged date
    // slim rest rows only inside the round's future span (bounded — no desert, no phantom weeks)
    var lastOpenDate = open.length ? open.map(function (s) { return s.date; }).sort().pop() : null;
    if (lastOpenDate && todayStr < lastOpenDate) {
      var cur = new Date(); cur.setHours(0, 0, 0, 0);
      for (var gi = 0; gi < 14; gi++) {
        var dsG = ymd(cur);
        if (dsG > lastOpenDate) break;
        if (allDates.indexOf(dsG) < 0) allDates.push(dsG);
        cur.setDate(cur.getDate() + 1);
      }
      allDates.sort();
    }
    allDates.forEach(function (ds) {
      var row = dayRowFor(ds, grid, rowsByDate);
      if (ds === todayStr) { row.classList.add('today'); todayRow = row; }
    });
    var nextMarked = false;   // R376 (Phil's pick (a)): exactly ONE highlighted card — the next workout up
    dated.forEach(function (s) {
      var ed = effDate(s), resumed = (ed !== s.date);
      var row = rowsByDate[ed] || dayRowFor(ed, grid, rowsByDate);
      if (resumed && !todayRow) { row.classList.add('today'); todayRow = row; }
      var t = tile(s, true);
      // R376: the ONE accent marks the next workout UP — a missed session keeps its word and stays
      // quietly tappable (Phil: still doable inside the round's 7-day window), never the highlight.
      if (!nextMarked && s.open_round && s.status !== 'done' && s.status !== 'missed') { t.classList.add('wo-next'); nextMarked = true; }
      // R376: no "resume" wording (Phil 2026-08-19: "you don't need resume — just put started");
      // the one-card-on-today placement itself (F2) is unchanged.
      if (s.open_round && s.status !== 'done' && !F54_NO_MOVE) {
        if (!DAY_MOVE_INSTANT) attachDrag(t, s);   // move/swap: the athlete's right (DAY-MOVE-WAIT: the switch icon is the only way, row 568)
        // ⇄ TAP BUTTON RESTORED (Phil 2026-08-21, ruling (a)). It was deleted on 2026-08-12 inside a
        // CHECKPOINT auto-snapshot (8317a03) when the calendar rewrite made hold-drag the move
        // gesture — but the original code kept it deliberately ("the ⇄ button stays for tap users"),
        // and a 350ms hold-and-drag is a discoverability problem for a kid mid-session. Nothing else
        // had to be rebuilt: `.ag-move`, `.wo-wrap` and `.wo-line` were all still in styles.css and
        // `toggleMove` was still here — only this wiring was missing, which is why the whole
        // `.move-panel` block had become unreachable code.
        var wrap = el('div', 'wo-wrap');
        var line = el('div', 'wo-line');
        line.appendChild(t);
        var mv = el('button', 'ag-move', '\u21C4'); mv.type = 'button'; mv.title = 'Move to another day';
        mv.setAttribute('aria-label', 'Move this workout to another day');
        mv.addEventListener('click', function (ev) { ev.stopPropagation(); toggleMove(wrap, s); });
        line.appendChild(mv);
        wrap.appendChild(line);          // the panel appends to `wrap`, BELOW this line, full width
        if (DAY_MOVE_INSTANT && MOVE_BACK[String(s.session_id)]) {   // DAY-MOVE-WAIT: the move did not land; the day is back and says so
          var backP = el('div', 'move-panel move-back');
          backP.appendChild(el('div', 'move-h err', MOVE_BACK[String(s.session_id)]));
          var backOk = el('button', 'move-opt', 'OK'); backOk.type = 'button';
          backOk.addEventListener('click', (function (sid9, p9) { return function () { delete MOVE_BACK[sid9]; p9.remove(); }; })(String(s.session_id), backP));
          backP.appendChild(backOk); wrap.appendChild(backP);
        }
        row._slot.appendChild(wrap);
      } else {
        row._slot.appendChild(t);
      }
    });
    Object.keys(rowsByDate).forEach(function (ds) {
      if (!rowsByDate[ds]._slot.childNodes.length) rowsByDate[ds]._slot.appendChild(el('div', 'wo-sub', 'rest'));
    });
    // D316 (Phil 2026-11-14, verbatim: "June could not tell days can be switched. Rule 10-12: any session, any day in
    // the window."). HIS A88 NO (Phil 2026-11-15, verbatim: "no written line. Put an i after "Pick a Workout"; a tap
    // shows the any-day rule and how to move a workout."): the written line over today is gone; an ⓘ follows the
    // header's "pick a workout", and its tap opens the rule (any workout, any day, up to the window's last day: the move
    // picker's own ceiling, WEEK_WIN_END) and both ways to move one. It sits in the sticky header, so the anchor never
    // scrolls it off. Only while an open workout exists. On since his A114 pass (11-21; held off every phone until then);
    // BP_FLAGS=D316_INFO_ON=true arms it for qa/journeys/d316-anyday-shot.mjs. Reversing line: D316_INFO_ON = false.
    if (D316_INFO_ON && !CAL_NOTE_BOTTOM && open.length) {
      var anyI = el('button', 'p-info cal-info', '\u24D8'); anyI.type = 'button'; anyI.title = 'Any workout, any day';
      anyI.setAttribute('aria-label', 'How picking and moving a workout works');
      var anyL = el('div', 'cal-anyday', 'Any workout, any day' +
        (WEEK_WIN_END ? ' through ' + dowLabel(WEEK_WIN_END) : ' this week') + ': tap one to start it.' +
        (F54_NO_MOVE ? '' : ' To move one to another day, tap \u21C4 beside it, or hold it and drag it to the day.'));
      anyL.hidden = true;
      anyI.addEventListener('click', function () { anyL.hidden = !anyL.hidden; });
      meta.appendChild(anyI); meta.appendChild(anyL);
    }
    if (!dated.length) {
      grid.appendChild(el('div', 'wo-sub', roundPending
        ? 'Your next round is being built — check back soon 💪'
        : 'Nothing scheduled right now.'));
    }
    app.appendChild(grid);
    var menu = el('div', 'open-round');
    if (nextOpen.length || held.length) menu.appendChild(el('div', 'day-dow', 'NEXT ROUND'));
    nextOpen.forEach(function (s) { menu.appendChild(tile(s, true)); });   // unlocked per the rolling law: tappable
    held.forEach(function (s) { menu.appendChild(tile(s, false)); });
    if (held.length) {
      // F6 (Phil 2026-08-14, with L154): the press exists ONLY for a genuinely mid-round early
      // start — at round close the next round opens itself, no press. "early" read as a warning.
      var go = el('button', 'wo st-pull', 'Start next round'); go.type = 'button';
      // R1551 (ORDER 10-13 headless a1): THE PRESS CARRIES A DEADLINE. On 2026-10-12 Phil pressed this
      // about three-quarters through his workout — the session had been netted done under him (R1543)
      // and his round closed (R1545), so this button was his only way back in — and it ran 130.3 s:
      // the press minted inline while the background drain held the script lock on that same round,
      // and `fetch` has no timeout, so the phone showed "Unlocking your next round…" and nothing else.
      // R1548 made the server answer in 8 s; 12 s is that answer plus room for a slow phone hop, and
      // when it runs out the press says the one honest thing we know (the round may well be building)
      // and LEAVES THE BUTTON TAPPABLE — the second press is the fast path R1548 added for exactly
      // this. A press the server DOES answer keeps its old wording and its old disabled button.
      // BP_PULL_DEADLINE_MS is j76's seam for the pre-fix client (0 = no deadline), nothing else.
      var PULL_BUDGET_MS = 12000;
      try { if (window.BP_PULL_DEADLINE_MS != null) PULL_BUDGET_MS = Number(window.BP_PULL_DEADLINE_MS); } catch (ePB) {}
      // R1695 — A PRESS WE NEVER GOT TO THE ENGINE WITH IS NOT A ROUND BEING BUILT (K4-FELT item (6),
      // found 2026-10-21). R1551 chose its 'timeout' class DELIBERATELY over 'offline' and 'server'
      // because "the network may be perfect — we never heard one", and the three classes it separated
      // at the instrument were collapsed again at this one call site: the `else` below is the line
      // written for a server that ANSWERED and had nothing to unlock yet, and it also caught the two
      // answers that mean we never reached a server at all — with `go.disabled` still true from the
      // handler's first line. A kid in a dead spot therefore read that his round was being built when
      // nothing was, and F6's press — his ONLY way back into a mid-round early start — was dead until
      // he reloaded, which nothing on screen told him to do. The `.catch` one line down is the only
      // branch that re-enabled the button on a non-timeout failure and it cannot fire for either
      // class: fetchJson RETURNS an object on every failure path it has, retries included, so the
      // only throw that reaches that catch is one from this very then-body (a refused
      // location.reload), which is what it now says it is for.
      // The two new lines reuse words already on the phone — MOVE_ERR.offline and SERVER_HICCUP's
      // sentence — so nothing a kid has to learn is invented here, and the ANSWERED press keeps every
      // pixel it had (j76 arm A12). HELD OFF EVERY PHONE until Phil answers A46: a kid screen ships on
      // his yes and a 390px shot, never on ours (CLAUDE.md APPROVALS, REFUSALS row 27).
      // A46 ANSWERED `pass` (Phil, 2026-10-22 13:18Z, read by the reader the same morning): the press tells the truth about
      // a phone that never reached us. Ships on the 20261022-beginworkout bundle beside the Begin Workout restore.
      var R1695_PRESS_REACHED_ON = true;
      var A54_PRESS_BACKGROUND = true;   // A54 pass, 2026-10-31 — reversing line: false
      go.addEventListener('click', function () {
        go.disabled = true; go.textContent = 'Unlocking your next round…';
        fetchJson(cfg.WEBAPP_URL + '?action=pullforward&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token), null, PULL_BUDGET_MS)
          .then(function (r) {
            if (r && (r.minted || r.unlocked)) { location.reload(); }
            else if (r && r.timeout) { go.disabled = false; go.textContent = 'Next round is being built — tap to check again'; }
            // A54 (Phil `pass`, 2026-10-31): the engine no longer builds the round inside this tap — it answers
            // `queued` in ~3 s and the background builds it. The SAME line as the deadline above, and the button
            // stays tappable: his next tap after the build lands unlocks the round. An engine without A54 never
            // sends `queued`, so this line is dormant until the kid's door carries it.
            else if (A54_PRESS_BACKGROUND && r && r.queued) { go.disabled = false; go.textContent = 'Next round is being built — tap to check again'; }
            else if (R1695_PRESS_REACHED_ON && r && (r.error === 'offline' || r.error === 'server')) {
              go.disabled = false;
              go.textContent = (r.error === 'offline') ? 'No connection — reconnect and tap again'
                                                       : 'The server hiccuped — tap again';
            }
            else { go.textContent = 'Next round is being built — check back soon 💪'; }
          })
          .catch(function () { go.disabled = false; go.textContent = 'Start next round'; });
      });
      menu.appendChild(go);
    }
    app.appendChild(menu);
    // ANYDAY-NOTE (GRADER 12-10 07:58 row 568 item 2; Phil: the i at the top "is found only by scrolling past hundreds of workouts"):
    // the explanation sits at the BOTTOM of the calendar, always on show: a strip fixed just above the bottom nav for as long as the
    // calendar is the screen (it lives in #app, so any other screen clears it), with a spacer of its own height after the last workout
    // so nothing is left under it. Line 1 is his sentence, verbatim. Line 2 is the one plain line on rounds he ordered. The i and its
    // lesson at the top are not drawn while this is on. Styled here, not in styles.css, so the switch holds every pixel of it.
    // Canon C41 and C51 read beside these words: qa/for-phil/PHONE-TRACK2.md. A kid screen: off every phone until his pass (C49).
    // Reversing line: CAL_NOTE_BOTTOM = false.
    if (CAL_NOTE_BOTTOM) {
      var rNote = el('div', 'cal-round-note'), rPad = el('div', 'cal-round-pad');
      rNote.setAttribute('role', 'note');
      rNote.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:39;background:var(--white);color:var(--ink);border-top:1px solid var(--line);' +
        'padding:8px 14px;font-size:var(--fs-12);line-height:1.35;';
      var rdN = WEEK_ROUND_DAYS > 0 ? WEEK_ROUND_DAYS + ' days' : '';
      if (!F54_NO_MOVE) rNote.appendChild(el('div', 'crn-move', 'You can move the days to any days you want, as long as you get these in ' + (rdN || 'the round') + ', and then the new round starts.'));
      var rLine = el('div', 'crn-round', rdN ? 'A round is up to ' + rdN + '. It ends early when every day in it is logged. After ' + rdN + ' a new one starts, whatever was logged.' : 'A round ends early when every day in it is logged.');
      rLine.style.cssText = 'margin-top:4px;color:var(--muted);';
      rNote.appendChild(rLine);
      app.appendChild(rPad); app.appendChild(rNote);
      var rSeat = function () { try { rNote.style.bottom = ((NAV && NAV.offsetHeight) || 0) + 'px'; rPad.style.height = rNote.offsetHeight + 'px'; } catch (eRn) {} };
      rSeat(); requestAnimationFrame(rSeat);
    }
    // ANCHOR (the ruling's clause): open at the current week, today visible at top, history
    // reachable by scrolling back above. requestAnimationFrame so layout exists before the scroll.
    // HARDENED (Phil 2026-08-14, an athlete opening at 7/27): when every dated row is history — no today
    // row, no future row — the anchor previously never fired and the view sat at the OLDEST row.
    // The anchor law has no exception: with nothing current, anchor at the newest content instead.
    var anchorEl = todayRow || (menu.childNodes.length ? menu : grid.lastElementChild);
    if (anchorEl) requestAnimationFrame(function () { try { anchorEl.scrollIntoView({ block: 'start' }); } catch (e) {} });
  }
  var CAL_NOTE_BOTTOM = true;   // ANYDAY-NOTE (row 568 item 2): the any-day note and the round line at the calendar's bottom, the i at the top gone. Off until his pass (C49). Reversing line: false
  var D316_INFO_ON = true;   // his A114 pass, 2026-11-21 (D316-SHIP, GRADER 12-08 04:48 row 479 item 7); reversing line: false
  // F54 (Phil 2026-11-14, verbatim: "Kill the Move-a-workout panel. Dates are placeholders (rule 10-09)."): an open
  // workout loses its ⇄ and the date panel it opens, and the hold-drag that moved it the same way. A kid taps any open
  // workout on any day to start it; nothing on the phone rewrites a date. The server's move door is untouched (no
  // engine byte). D316's ⓘ lesson drops its move sentence when this is on. Held off every phone until his pass
  // on the shot (REFUSALS row 27); BP_FLAGS=F54_NO_MOVE=true arms it for qa/journeys/f54-no-move.mjs. Reversing line: false
  var F54_NO_MOVE = false;
  function attachDrag(tile, s) {
    tile.classList.add('can-move');   // invisible contract marker: the harness asserts move-ability without faking a 350ms hold
    var HOLD = 350, MOVE_CANCEL = 10;   // ms to arm; px of finger travel that counts as a scroll, not a hold
    var timer = null, armed = false, ghost = null, startX = 0, startY = 0, lastRow = null;

    function cleanup() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (ghost) { ghost.remove(); ghost = null; }
      document.querySelectorAll('.day-row.drop-hi').forEach(function (r) { r.classList.remove('drop-hi'); });
      document.body.classList.remove('dragging');
      tile.classList.remove('lifted');
      armed = false; lastRow = null;
    }
    function rowUnder(x, y) {
      if (ghost) ghost.style.display = 'none';
      var el0 = document.elementFromPoint(x, y);
      if (ghost) ghost.style.display = '';
      return el0 && el0.closest ? el0.closest('.day-row') : null;
    }

    tile.addEventListener('pointerdown', function (e) {
      if (e.button != null && e.button !== 0) return;
      startX = e.clientX; startY = e.clientY;
      timer = setTimeout(function () {
        armed = true;
        document.body.classList.add('dragging');
        tile.classList.add('lifted');
        ghost = el('div', 'wo-ghost', s.name || s.theme || 'workout');
        document.body.appendChild(ghost);
        moveGhost(startX, startY);
        if (navigator.vibrate) { try { navigator.vibrate(15); } catch (e2) {} }
        try { tile.setPointerCapture(e.pointerId); } catch (e2) {}
      }, HOLD);
    });
    function moveGhost(x, y) { if (ghost) { ghost.style.left = x + 'px'; ghost.style.top = y + 'px'; } }
    tile.addEventListener('pointermove', function (e) {
      if (!armed) {
        // moved too far before the hold armed -> it's a scroll, not a drag; abort the pickup
        if (timer && (Math.abs(e.clientX - startX) > MOVE_CANCEL || Math.abs(e.clientY - startY) > MOVE_CANCEL)) { clearTimeout(timer); timer = null; }
        return;
      }
      e.preventDefault();
      moveGhost(e.clientX, e.clientY);
      var r = rowUnder(e.clientX, e.clientY);
      if (r !== lastRow) {
        if (lastRow) lastRow.classList.remove('drop-hi');
        if (r && r.dataset.date !== s.date) r.classList.add('drop-hi');   // don't highlight its own day
        lastRow = r;
      }
    });
    tile.addEventListener('pointerup', function (e) {
      if (!armed) { if (timer) { clearTimeout(timer); timer = null; } return; }   // was a tap/hold that never armed -> let click fire
      var r = rowUnder(e.clientX, e.clientY);
      var to = r && r.dataset.date;
      cleanup();
      if (to && to !== s.date) {
        e.preventDefault();
        show('Moving “' + (s.name || s.theme || 'workout') + '” to ' + dowLabel(to) + '…');
        // Reload only once the server has ANSWERED — the fixed 1300ms timer raced an Apps Script
        // cold start, re-fetched the PRE-move week and cached it, so the move "didn't show until
        // reopen" (Phil 2026-08-08). The move panel got this fix earlier; the drag path kept the
        // race. Same rule now: ack, then reload.
        sendMove(s.session_id, to).then(function (res) {
          if (res && res.ok) { patchWeekCacheDate(s.session_id, to); loadHome(); return; }
          show(moveErrText(res), 'err');
          setTimeout(loadHome, 1600);
        });
      }
    });
    tile.addEventListener('pointercancel', cleanup);
    // D350 (Phil 2026-11-15, verbatim: "Hold-and-drag on the calendar has not worked for me."): touch-action is read
    // at the finger's first touch, so body.dragging's `touch-action: none` lands too late — the finger's travel after
    // the hold started a pan, the pan fired pointercancel, and the lift died with no move sent. A non-passive
    // touchmove that cancels only once the hold has armed stops that pan; before the arm the page scrolls as ever.
    tile.addEventListener('touchmove', function (e) { if (armed && e.cancelable) e.preventDefault(); }, { passive: false });
    // a drag must not also fire the tile's openSession click
    tile.addEventListener('click', function (e) { if (armed) { e.preventDefault(); e.stopPropagation(); } }, true);
  }
  function dowName(d) { return ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][d.getDay()]; }
  function dowLabel(iso) { var p = String(iso).split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]); return dowName(d) + ' ' + (d.getMonth() + 1) + '/' + d.getDate(); }
  function addDays(iso, n) {
    var p = String(iso).split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    d.setDate(d.getDate() + n);
    return ymd(d);
  }

  // Move panel, opened from a day row. A MISSED workout moves FORWARD from today ("if u miss one,
  // you can move it forward") — "tomorrow" relative to its own past date is still in the past. One
  // still ahead of you is pushed back from where it sits.
  function toggleMove(wrap, s) {
    var open = wrap.querySelector('.move-panel:not(.move-back)');
    if (open) { open.remove(); return; }
    var p = el('div', 'move-panel');
    p.appendChild(el('div', 'move-h', 'Move \u201c' + (s.name || s.theme || 'workout') + '\u201d to'));
    function go(iso) {
      if (DAY_MOVE_INSTANT) { p.remove(); moveInstant(s, iso); return; }   // DAY-MOVE-WAIT: shown at the tap, sent behind her
      p.innerHTML = ''; p.appendChild(el('div', 'move-h', 'Moving to ' + dowLabel(iso) + '\u2026'));
      // Reload only once the server has ANSWERED. The old code reloaded after a fixed 1300ms, which
      // is often shorter than an Apps Script cold start \u2014 so the calendar re-read the cache before
      // the move had landed and showed the old day.
      sendMove(s.session_id, iso).then(function (res) {
        if (res && res.ok) { patchWeekCacheDate(s.session_id, iso); loadHome(); return; }
        p.innerHTML = '';
        p.appendChild(el('div', 'move-h err', moveErrText(res)));
        var again = el('button', 'move-opt', 'Back'); again.type = 'button';
        again.addEventListener('click', function () { p.remove(); toggleMove(wrap, s); });
        p.appendChild(again);
      });
    }
    // Phil 2026-07-27: "you probably only need two buttons: the date and move to today. Since we don't
    // have drag and drop, that's all that really matters." So: one TODAY button (pull a session to
    // now \u2014 the common case, e.g. getting a jump on next week early) and a date picker for any other
    // day. The old -2/-1/+1/+2 relative row is gone; a specific date is clearer than counting offsets.
    var today2 = todayISO();
    var rowEl = el('div', 'move-any');
    var todayBtn = el('button', 'move-opt', 'Today'); todayBtn.type = 'button';
    todayBtn.addEventListener('click', function () { go(today2); });
    var dIn = el('input', 'move-date'); dIn.type = 'date';
    dIn.value = (s.date < today2) ? today2 : s.date;
    dIn.min = today2;                                    // nothing moves into the past
    // R1428 — AND NOTHING MOVES PAST THE ROUND. This input carried a `min` and NO `max`, so the native
    // iOS date wheel offered every day to the end of time: on 2026-10-05 Phil picked 2026-10-10 against
    // a Phil-R13 window of 2026-10-03→2026-10-09, the server took it (no window read in `_handleMove_`,
    // fixed in the same commit) and `roundspan` went PASS → FAIL with four PAST WINDOW rows. The ceiling
    // is the server's own window read, so the client never holds its own copy of the cadence arithmetic.
    // Absent (an older server, or an athlete with no Start Date anchor) -> no max, exactly as before.
    if (WEEK_WIN_END) dIn.max = WEEK_WIN_END;
    var gBtn = el('button', 'move-go', 'Move'); gBtn.type = 'button';
    gBtn.addEventListener('click', function () { if (dIn.value) go(dIn.value); });
    rowEl.appendChild(todayBtn); rowEl.appendChild(dIn); rowEl.appendChild(gBtn);
    p.appendChild(rowEl);
    wrap.appendChild(p);
  }

  // ---- bottom nav: Calendar / Workout / Profile, reachable from any screen (S18 AC1) ----
  var NAV = null;
  // R704 (Phil's spec): ONE button reachable from ANY screen — athlete taps, types one free line,
  // sends. The nav persists on every screen (it is appended to body once), so the button lives
  // there; no categories, no forms — a single prompt, verbatim words to the coach. The screen it
  // was sent from and the open session ride the request so the Coach View can tie it to the day.
  function tellCoachNote() {
    var words = window.prompt('Tell coach — one line, anything:');
    if (!words || !words.trim()) return;
    var scr = 'app';
    try { var onB = NAV && NAV.querySelector('.nav-b.on'); if (onB && onB.dataset.k) scr = { cal: 'calendar', wo: 'workout', prof: 'profile' }[onB.dataset.k] || onB.dataset.k; } catch (e) {}
    try { if (document.querySelector('.summary')) scr = 'completion'; } catch (e) {}
    fetch(bpTagRead(cfg.WEBAPP_URL + '?action=report&athlete=' + encodeURIComponent(athlete) +
          '&token=' + encodeURIComponent(token) + '&kind=note&screen=' + encodeURIComponent(scr) +
          '&detail=' + encodeURIComponent(words.trim())))   // R1724: a tap the athlete waits on — they typed a line and the screen owes them 'Sent to coach'
      .then(function (r) { return r.json(); })
      .then(function (d) { toast(d && d.ok ? 'Sent to coach 👍' : 'Could not send — try again'); })
      .catch(function () { toast('Offline — try again when connected'); });
  }
  // F52 (Phil 2026-11-14, verbatim: "Tell coach nav opens a real screen (New pain or injury, Fewer days this week, one
  // free line), not a browser prompt."): the nav's 💬 opens a screen of three cards — where it hurts, how many days
  // this week, anything else — each sent from the screen itself, with no window.prompt and no window.confirm. They
  // call the same doors Profile's Tell coach calls (report kind=injury, the judged lifehappens rebuild, report
  // kind=note with the screen it was opened from), so the coach's side reads them exactly as before. Profile's block
  // stays until F53 removes it. Held off every phone until his pass on the shot (REFUSALS row 27). Reversing line: false
  var F52_TELL_SCREEN = true;   // F52: SHIPPED on his A94 pass (11-15); reversing line: false
  // D353 (A99 no, Phil 2026-11-16, verbatim: "rebuild at the tap, not tonight. Ask \"How many more days can you train this
  // week?\" and count what is left."): the question asks for the days LEFT, the tap sends more_days, and the server adds
  // them to the days already done and rebuilds at the tap (today counts as one of them). Held off every phone until his
  // pass on the shot (REFUSALS row 27). Reversing line: D353_MORE_DAYS = false.
  var D353_MORE_DAYS = true;   // D353: SHIPPED on his A109 pass (11-19); reversing line: false
  var DAYS_Q = D353_MORE_DAYS ? 'How many more days can you train this week?' : 'How many days can you train this week?';
  // D353-TEXT (GRADER 12-08 04:48 row 479 item 7): the rebuild these words promise is NOT BUILT. The lifehappens tap logs
  // one ErrorLog row and marks the athlete owed, and the owed step runs only the round-close judge (small/Serve.gs
  // _smallLifeHappens_, small/Close.gs), so no workout moves and nothing ends the round at 0. On, the card says only what
  // happens: her answer is sent and her workouts stay as they are; no reload. The POST is unchanged. KID SCREEN: false
  // until his pass of the 390px shot (REFUSALS row 27). Reversing line: delete the flag and the four DAYS_ lines under it.
  var D353_HONEST_TEXT = true;   // his A131 pass, 2026-12-08 07:19 (GRADER 07:22 row 487 item 1); reversing line: false
  var DAYS_SUB = D353_HONEST_TEXT ? DAYS_Q : DAYS_Q + ' 0 ends this round early.';
  var DAYS_GO = D353_HONEST_TEXT ? 'Send' : 'Rebuild my week';
  var DAYS_BUSY = D353_HONEST_TEXT ? 'Sending…' : 'Rebuilding your week…';
  var DAYS_DONE = D353_HONEST_TEXT ? 'Sent 👍 Your workouts didn’t change.' : 'Done — your week is updated 👍';
  function daysAsk(nd) { if (D353_HONEST_TEXT) return 'Send that you can train ' + nd + ' more day(s) this week? Your workouts won’t change.';
    return D353_MORE_DAYS ? 'Train ' + nd + ' more day(s) this week? This rebuilds the workouts you have left over those days. Workouts you already finished don’t change.'
    : 'Train ' + nd + ' day(s) this week? This rebuilds your remaining sessions. Workouts you already finished don’t change.'; }
  // P3-LIFE (Phil 12-08 07:19; GRADER 12-08 15:47 row 510 item 2: "REVERT TO THE CARD KIDS HAVE TODAY: the same 0-6 day buttons, the same layout
  // and words. The ONLY changes: her current number of training days and every number above it are greyed and cannot be picked; after Send, 'Sent.
  // Your workouts will change in 15 minutes'; the engine re-mints the rest of her round for the number she picked (days she already trained stay, C43).")
  // On, Tell coach's days card is today's card with three changes: (a) once the week read lands, the button of her current number of training days
  // (the sessions of this round she holds: begun + unstarted, the week read's cur_round days not released) and every button above it are disabled;
  // (b) Send posts life:1 with days = the number she picked (her total for the round; Lay.gs SMALL_LIFE_HAPPENS re-mints the rest of the round for it,
  // begun days counted and never touched; off, the door refuses and the card says it could not rebuild); (c) the answer reads exactly LIFE_SENT. The
  // ask before Send drops the clause 'Your workouts won’t change.' (it would be false). KID SCREEN: false until his pass of the 390px shots (REFUSALS
  // row 27; qa/for-phil/P3-LIFE/). Reversing line: false (or delete the flag, LIFE_SENT, lifeGrey and the LIFE_HAPPENS terms in loadTellCoach/daysBody).
  var LIFE_HAPPENS = false;
  var LIFE_SENT = 'Sent. Your workouts will change in 15 minutes';   // his words, exactly (12-08 07:19)
  function lifeGrey(picks, ask) {
    fetchJson(readUrl() + '?action=week&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token))
      .then(function (d) { if (!d || !d.ok) return;
        var cur = (d.sessions || []).filter(function (s) { return s && s.session_id && s.cur_round && s.status !== 'missed'; }).length;
        if (!cur) return;
        Array.prototype.forEach.call(picks.children, function (x) { if (Number(x.dataset.n) >= cur) { if (x.classList.contains('on')) ask.hidden = true; x.disabled = true; x.classList.remove('on'); } }); })
      .catch(function () {});
  }
  function daysBody(athlete, token, nd) { var b = { action: 'lifehappens', athlete: athlete, token: token }; if (LIFE_HAPPENS) { b.life = 1; b.days = nd; return JSON.stringify(b); } b[D353_MORE_DAYS ? 'more_days' : 'new_days'] = nd; return JSON.stringify(b); }
  // F53 (Phil 2026-11-14, verbatim: "After that ships, remove the Tell coach block from Profile. One home: the nav
  // icon."): Profile drops its Tell coach block (New pain or injury, Fewer days this week) once the nav's 💬 opens
  // F52's screen, which carries both. Read only together with F52_TELL_SCREEN, so a pass on this alone never leaves
  // a kid with no way to report pain or fewer days. Held off every phone until his pass on the shot (REFUSALS row 27).
  // Reversing line: false
  var F53_PROFILE_NO_TELL = true;   // F53: SHIPPED on his A96 pass (11-15), with F52; reversing line: false
  // F57/F58 (Phil 2026-11-16, verbatim: "F13 direction: two sentences on Profile in place of the round and level tiles, written at
  // the mint." · "F13 sentence 1: this round's top need in plain words. Sentence 2: the next pass, as lift, load and reps."): the
  // Leveling clock rows give way to the two sentences the last mint wrote (`sentences` on the profile payload, _f57Write_). No
  // sentences on the payload (no mint since the engine half, or no Token cell) = the clock rows, exactly as before. Held off every
  // phone until his pass on the shot (REFUSALS row 27). Reversing line: false
  var F57_PROFILE_SENTENCES = false;
  // F49-INJURY (ORDERS TAB 2026-11-27 11:08, Phil 11:05: "injury history: go with your recommendation"): the intake card asks 'Any past injury?'
  // (up to three regions, his Regions key words on the week payload as intake_regions), and a new athlete whose first board is being built reads
  // that it is, not 'No workouts scheduled yet.' A119 (KID SCREEN): false until his pass of the two 390px shots. Reversing line: delete the flag,
  // the injRows block, the 'Sex assigned at birth' label and the &inj/&pain params in renderBwIntake, and the first_board_building line in loadHome.
  // G3-SETUP (GATE 3, Phil 2026-11-28 08:15: "There's no need to put in the number of days training because that's a key part of the onboarding
  // questions."): the setup card also asks how many days a week he trains (1 to intake_days, his P3 Schedule's days, off the week) and the day he
  // starts; each is written only into a blank cell (a value the coach typed reads 'set by your coach'). KID SCREEN: false until his pass of the 390px
  // shots. Reversing line: delete the flag, the daysSel/startIn block in renderBwIntake and the &days/&start params.
  var G3_SETUP_DAYS_START = true;   // his A124 pass, ORDERS TAB 2026-11-28 14:55 ('Option 1. Pass on all.'); the engine half is at the doors since 15:35
  var F49_INJURY_INTAKE = true;   // his A120 pass, ORDERS TAB 2026-11-27 12:15 ('pass on the attached card'); the engine half is at the doors since 22:40
  function tellCoachFrom() {
    var scr = 'app';
    try { var onB = NAV && NAV.querySelector('.nav-b.on'); if (onB && onB.dataset.k) scr = { cal: 'calendar', wo: 'workout', prof: 'profile' }[onB.dataset.k] || onB.dataset.k; } catch (e) {}
    try { if (document.querySelector('.summary')) scr = 'completion'; } catch (e) {}
    return scr;
  }
  function loadTellCoach() {
    var from = tellCoachFrom();
    if (from === 'msg') from = 'app';
    newScreen();
    renderNav('msg');
    app.innerHTML = '';
    meta.textContent = athlete + ' · tell coach';
    var wrap = el('div', 'tellscreen');
    var card = function (h, sub) {
      var c = el('div', 'tc-card'); c.appendChild(el('div', 'p-block-h', h));
      if (sub) c.appendChild(el('p', 'tc-sub', sub));
      wrap.appendChild(c); return c;
    };
    var status = function (c) { var s = el('p', 'tc-status'); s.setAttribute('role', 'status'); c.appendChild(s); return s; };
    var send = function (kind, detail, st, done) {
      st.textContent = 'Sending…';
      fetch(bpTagRead(cfg.WEBAPP_URL + '?action=report&athlete=' + encodeURIComponent(athlete) +
            '&token=' + encodeURIComponent(token) + '&kind=' + kind + (kind === 'note' ? '&screen=' + encodeURIComponent(from) : '') +
            '&detail=' + encodeURIComponent(detail)))   // R1724: the athlete's own tap — they wait on 'Sent to coach'
        .then(function (r) { return r.json(); })
        .then(function (d) { if (d && d.ok) { st.textContent = 'Sent to coach 👍'; if (done) done(); } else st.textContent = 'Could not send — try again'; })
        .catch(function () { st.textContent = 'Offline — try again when connected'; });
    };
    // one line + Send; Send lights only when the line holds a word
    var lineCard = function (c, cls, ph, kind) {
      var row = el('div', 'move-any');
      var inp = el('input', 'move-date tc-in ' + cls); inp.type = 'text'; inp.placeholder = ph; inp.maxLength = 200;
      inp.setAttribute('enterkeyhint', 'send');
      var go = el('button', 'move-go', 'Send'); go.type = 'button'; go.disabled = true;
      var st = status(c);
      var fire = function () { var w = inp.value.trim(); if (!w) return; send(kind, w, st, function () { inp.value = ''; go.disabled = true; }); };
      inp.addEventListener('input', function () { go.disabled = !inp.value.trim(); if (st.textContent) st.textContent = ''; });
      inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); fire(); } });
      go.addEventListener('click', fire);
      row.appendChild(inp); row.appendChild(go); c.insertBefore(row, st);
    };

    var tcAreas = PAIN_TILES_LR ? painAreas() : [];
    if (!tcAreas.length) lineCard(card('🚑 New pain or injury', 'Where does it hurt?'), 'tc-pain', 'e.g. left knee', 'injury');
    else {   // PAIN-WORDS: his Regions words, then the side; Send lights once both are picked
      var pc = card('🚑 New pain or injury', 'Where does it hurt?'), pword = null;
      var prow = el('div', 'regen-row tc-pain-areas'); pc.appendChild(prow);
      var pgo = el('button', 'move-go tc-pain-go', 'Send'); pgo.type = 'button'; pgo.disabled = true;
      var pst = status(pc);
      tcAreas.forEach(function (nm) {
        var c = el('button', 'regen-chip', nm); c.type = 'button';
        c.addEventListener('click', function () {
          [].slice.call(prow.children).forEach(function (x) { x.classList.toggle('on', x === c); });
          pword = null; pgo.disabled = true; pst.textContent = '';
          painSideTiles(pc, 'regen-chip', nm, function (word) { pword = word; pgo.disabled = false; pc.appendChild(pgo); pc.appendChild(pst); });
        });
        prow.appendChild(c);
      });
      pgo.addEventListener('click', function () {
        if (!pword) return;
        send('injury', pword, pst, function () {
          pword = null; pgo.disabled = true;
          var sq = pc.querySelector('.pain-side-q'); if (sq) sq.remove();
          [].slice.call(prow.children).forEach(function (x) { x.classList.remove('on'); });
        });
      });
    }

    // FEWER DAYS: a tap on a number asks once, on the screen, in the words the Profile confirm carried; the
    // rebuild is the same judged POST, and a refused rebuild changes nothing and says so.
    var dc = card('📅 Fewer days this week', DAYS_SUB);
    var picks = el('div', 'move-any move-quick tc-days'); dc.appendChild(picks);
    var ask = el('div', 'tc-ask'); ask.hidden = true; dc.appendChild(ask);
    var dst = status(dc);
    var chosen = null;
    for (var nd0 = 0; nd0 <= 6; nd0++) (function (nd) {
      var b = el('button', 'move-opt', String(nd)); b.type = 'button'; b.dataset.n = nd;
      b.addEventListener('click', function () {
        chosen = nd; dst.textContent = '';
        Array.prototype.forEach.call(picks.children, function (x) { x.classList.toggle('on', x === b); });
        ask.innerHTML = '';
        ask.appendChild(el('p', 'tc-sub', LIFE_HAPPENS ? daysAsk(nd).replace(' Your workouts won’t change.', '') : daysAsk(nd)));
        var row = el('div', 'move-any');
        var no = el('button', 'move-opt', 'Cancel'); no.type = 'button';
        var yes = el('button', 'move-go', DAYS_GO); yes.type = 'button';
        no.addEventListener('click', function () { chosen = null; ask.hidden = true; Array.prototype.forEach.call(picks.children, function (x) { x.classList.remove('on'); }); });
        yes.addEventListener('click', function () {
          if (chosen == null || (LIFE_HAPPENS && b.disabled)) return;
          var n = chosen; yes.disabled = true; no.disabled = true;
          dst.textContent = DAYS_BUSY;
          try { _writeEpochBump_('lifehappens'); } catch (eEb) {}   // R1636: this re-lays the week — no read opened before it may be joined after it
          fetch(cfg.WEBAPP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: daysBody(athlete, token, n) })
            .then(function (r) { return r.json(); })
            .then(function (d) {
              ask.hidden = true;
              if (d && d.ok) { dst.textContent = LIFE_HAPPENS ? LIFE_SENT : DAYS_DONE; if (!D353_HONEST_TEXT) setTimeout(function () { try { location.reload(); } catch (e) {} }, 900); }
              else if (d && d.result && /REFUSED/.test(d.result)) {
                dst.textContent = 'Could not rebuild — nothing was changed. Your coach has been told why.';
                fetch(bpTagRead(cfg.WEBAPP_URL + '?action=report&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token) +
                      '&kind=days&detail=' + encodeURIComponent('asked for ' + n + ' day(s); the rebuild refused'))).catch(function () {});
              } else { dst.textContent = 'Could not send — try again'; yes.disabled = false; no.disabled = false; ask.hidden = false; }
            })
            .catch(function () { dst.textContent = 'Offline — try again when connected'; yes.disabled = false; no.disabled = false; });
        });
        row.appendChild(no); row.appendChild(yes); ask.appendChild(row);
        ask.hidden = false;
      });
      picks.appendChild(b);
    })(nd0);
    if (LIFE_HAPPENS) lifeGrey(picks, ask);
    dc.appendChild(dst);

    lineCard(card('💬 Anything else', 'One line, anything — your coach reads it.'), 'tc-note', 'Type here', 'note');
    app.appendChild(wrap);
  }
  function toast(msg) {
    // never show(): that replaces the whole screen mid-workout. A small self-removing chip.
    var t = el('div', 'mini-toast', msg);   // the existing chip style — no new theme values (UI-gov rule 3)
    document.body.appendChild(t);
    setTimeout(function () { try { t.remove(); } catch (e) {} }, 2500);
  }
  // ══ R1707 (F1 item F, Phil's Library Phase 5 block 2026-09-20) — THE FIFTH ICON AND THE MODULE IT SERVES. ══
  // His line, verbatim: "F. APP — fifth icon REGEN (Calendar · Workout · Profile · Tell Coach · Regen).
  // Serves today's module per C11: one or two exercises, session A or B alternating on consecutive days,
  // minutes from the tab." The engine half is R1706 (`action=regen_module`); this screen PAINTS what that
  // read returns and decides nothing — the key, the pattern, the session, the exercises and the minutes
  // are all his cells, so a wrong module on this screen is read back as a wrong CELL and not as a bug here.
  //
  // OFF UNTIL HIS A-ID. A fifth icon is a kid's screen (REFUSALS row 27: "a kid-screen change ships only
  // after its 390px screenshot is in an approval"), so the bundle may ship with this flag false and change
  // nothing a kid sees — the flip is then the whole ship, the way REGEN_IN_SESSION_ON / A35 was done.
  // `BP_FLAGS=REGEN_MODULE_ON=true` arms it for a journey and for the 390px shot the approval carries
  // (K4-FELT item 6, 2026-10-21 — the seam built so a held-off change can face real WebKit without
  // being shipped). Reversing line: REGEN_MODULE_ON = false.
  //
  // THE TAP TARGET SHRINKS AND IS MEASURED, NOT ASSUMED: .nav is `repeat(4, 1fr)` and becomes
  // `repeat(5, 1fr)`, so at 390px each button goes 97.5px -> 78.0px WIDE; the height is untouched (the
  // same 8px/7px padding over the icon and label). 78 x ~44 px still clears the 44pt floor, and row 27's
  // refusal is that a tap target never GROWS — this one shrinks and the approval says so in numbers.
  //
  // THE DONE TAP IS R1709 AND IT IS BUILT, ON HIS OWN ORDERING: "Module done credits the card's tissue
  // minutes (lowest priority; build after serving works)." Serving is R1706/R1707 and it works as of
  // 2026-10-27 20:55, so the clause that was waiting on it is below — the tap, and the credit it puts on
  // tomorrow's REGEN card's third question. It rides THIS flag and asks for no second one: the tap lives
  // on a screen no phone can reach until A48 flips the fifth icon on, so it cannot write before his yes.
  // ONE DOOR AND IT IS A LITERAL. The first cut of this flag was an IIFE reading `&regenmod=1` and a
  // localStorage key, and the journey seam REFUSED it by name — "no `var REGEN_MODULE_ON = …;` in
  // app.js — the flag moved, so this arm proves nothing" (FLAGLIT-PROSE's own law, qa/harness/
  // server.mjs flagWorld). The refusal is right twice over: a held-off kid-screen change wants ONE
  // way on, not a link parameter any phone could carry, and the literal is what BP_FLAGS drives for
  // the 390px shot the approval needs. Phil's yes flips this to true; nothing else can.
  // FLIPPED 2026-10-29 ON D113 — HIS YES PLUS HIS ORDER. `A48 pass` and `A50 pass`, Decisions tab
  // 2026-10-28 13:55, over the 390px shot design/approvals/f1-itemf-athlete-regen-module-390.png; then
  // D113, 2026-10-29 verbatim: "A48, A49, A50 ship on today's deploy. The one-a-day cap is on versions,
  // never on a kid-screen pass." The engine half is NOT a promise here — it is on the kid's door at
  // @1301 (build 20261029T133319Z, R1709_MODULE_DONE reading true read back out of the DEPLOYED
  // version itself), and that door answers `action=regen_module` for an athlete's own token with his row 41.
  // So the fifth icon lands on a screen the server can already serve, which is the order the frontier
  // of 10-28 23:14 named: engine first, client second. Reversing line: REGEN_MODULE_ON = false.
  var REGEN_MODULE_ON = false;   // A122 B (his word 2026-11-28 12:03): the Regen key and its screen go; the pain question in front of the workout stays. Reversing line: true
  // R1711 — F1 item G's client half, held OFF a phone until Phil answers its A-id (REFUSALS row 27:
  // a kid-screen change ships only after its 390px screenshot is in an approval). With this false the
  // engine never carries `parts` either (its own flag is false too), so the screen is byte-identical
  // to the one A48/A50 shipped this morning.
  var R1711_VIDEO_PARTS = true;   // A52 pass (Phil, 2026-10-30 12:01); reversing line: false
  // D171 (Phil ORDER 11-07 D1, verbatim: "Swap on a module exercise = same swap as the workout (Alternates row + ladder)"; "FILM - show
  // "video coming", no blank"): each module exercise wears the workout's own ⇄ Swap and panel (`toggleSwap`), and a name with no clip
  // anywhere says so. The swap is this screen's until Mark done, which sends it for the Regen Log; the minutes stay his cells'.
  // NO NEW CLASS: .swapbtn, .swap-panel and .rm-min are all in the shipped stylesheet.
  // GUARD: held off every phone until his A-id answers (REFUSALS row 27). BP_FLAGS=REGEN_SWAP_ON=true arms it for
  // qa/journeys/d171-regen-swap-shot.mjs. Reversing line: REGEN_SWAP_ON = false.
  var REGEN_SWAP_ON = true;   // A69 pass (Phil, Decisions tab 2026-11-08 13:53Z); reversing line: false
  // F23 (Phil ORDER 11-07, verbatim: "Regen icon serves three tiles instead of one module: pain / history / risk modules for the
  // athlete's top key (Regen Modules tab). Engine's pick highlighted. Each tile shows its exercises and minutes."): the engine's
  // `tiles` (F23_REGEN_TILES) paint as three cards, the pick outlined and labelled; a tap opens that tile's module on the screen
  // above, Mark done and all, and the tap names its pattern so the engine credits the tile he did. One module a day (R1709's
  // four cells are per day), so a day already done offers no second Mark done. GUARD: held off every phone until his A-id
  // answers (REFUSALS row 27); BP_FLAGS=REGEN_TILES_ON=true arms it for qa/journeys/f23-regen-tiles-shot.mjs.
  // Reversing line: REGEN_TILES_ON = false.
  var REGEN_TILES_ON = true;   // A72 pass (Phil, Decisions tab 2026-11-08); reversing line: false
  var REGEN_PAT_NAME = { pain: 'Pain', history: 'Injury history', risk: 'Position risk' };
  function regenTilesScreen(d) {
    var sec = el('section', 'rm-wrap');
    sec.appendChild(el('div', 'rm-h', 'REGEN — today'));
    if (d.why) sec.appendChild(el('p', 'rm-why', d.why));
    d.tiles.forEach(function (t) {
      var tile = el('button', 'rm-tile' + (t.picked ? ' pick' : '')); tile.type = 'button'; tile.dataset.pattern = t.pattern;
      var hd = el('div', 'rm-tile-h');
      hd.appendChild(el('span', 'rm-tile-t', REGEN_PAT_NAME[t.pattern] || t.pattern));
      if (t.picked) hd.appendChild(el('span', 'rm-min', 'Today\'s pick'));
      tile.appendChild(hd);
      if (!t.module) {
        tile.appendChild(el('p', 'rm-none', 'Not set up yet.'));
        tile.disabled = true;
      } else {
        tile.appendChild(el('div', 'rm-sub', 'Session ' + t.session + ' · ' + t.module.minutes_total + ' min' + (t.done ? ' · done today' : '')));
        (t.module.slots || []).forEach(function (s) {
          var r = el('div', 'rm-tile-ex');
          r.appendChild(el('span', 'rm-ex', s.exercise));
          r.appendChild(el('span', 'rm-min', s.minutes + ' min'));
          tile.appendChild(r);
        });
        tile.addEventListener('click', function () {
          app.innerHTML = '';
          app.appendChild(regenModuleScreen({ ok: true, date: d.date, session: t.session, module: t.module, why: t.picked ? d.why : '',
            done: t.done || null, pattern: t.pattern, title: REGEN_PAT_NAME[t.pattern] || t.pattern, otherDone: !t.done && !!(d.done && d.done.minutes > 0), fromTiles: d }));
        });
      }
      sec.appendChild(tile);
    });
    return sec;
  }
  function regenModuleScreen(d) {
    var sec = el('section', 'rm-wrap');
    if (d && d.fromTiles) {   // F23: back to the three tiles, from the payload already in hand (no second round trip)
      var bk = el('button', 'back', '← All three'); bk.type = 'button';
      bk.addEventListener('click', function () { app.innerHTML = ''; app.appendChild(regenTilesScreen(d.fromTiles)); });
      sec.appendChild(bk);
    }
    sec.appendChild(el('div', 'rm-h', 'REGEN — ' + (d && d.fromTiles ? d.title : 'today')));
    if (!d || d.ok !== true) {
      sec.appendChild(el('p', 'rm-none', 'Coach has not set this up yet. Nothing for you to do.'));
      return sec;
    }
    if (!d.module) {
      // his own words back to the athlete, never a guessed module (R1706's `reason`)
      sec.appendChild(el('p', 'rm-none', 'Nothing today. Coach sets the area this works on.'));
      return sec;
    }
    sec.appendChild(el('div', 'rm-sub', 'Session ' + d.session + ' · ' + d.module.minutes_total + ' min'));
    if (d.why) sec.appendChild(el('p', 'rm-why', d.why));
    var list = el('div', 'rm-list');
    var swapsRm = {}, canSwap = REGEN_SWAP_ON && !(d.done && d.done.minutes > 0);
    (d.module.slots || []).forEach(function paintSlot(s0, iS, arr, cur, box) {
      var s = cur || s0;
      // the slot's own box, so a swap can repaint it and the panel has a block to open in; flag off, the list as it was
      if (canSwap && !box) { box = document.createElement('div'); list.appendChild(box); }
      var into = canSwap ? box : list;
      var row = el('div', 'rm-row');
      // D104 (Phil 2026-10-28, verbatim: "Couch Stretch, PAILs/RAILs and Hip CARs show no video icon on
      // the regen card. Every exercise shows one.") — THE SAME AFFORDANCE THE REST OF THE APP USES AND
      // NOT A NEW ONE: an exercise with a video is `.ex-name.has-video` (blue, underlined) and tapping it
      // opens the in-app player, exactly as the workout row does at `cur.video` below. No new theme
      // value and no new control (UI-gov rule 3), and `.ex-name.has-video` is in the SHIPPED stylesheet
      // already, so app.js is the whole delivery — pwa/styles.css is a file F1 item F holds back from
      // every ship, and a change there would be a payload with no door (D103's own correction, today).
      // IT IS A SPAN AND NOT A BUTTON on purpose: a button brings the UA's own chrome into the row and
      // would move the card, and this row changes nothing but the name's colour and its tap.
      // AND NO AFFORDANCE WITHOUT A VIDEO: 35 of the slot names on his tab have no Exercise Videos row,
      // and a blue underlined name that opens nothing is worse than the defect — those stay plain.
      // R1711 (F1 item G) — WHEN HIS TAB SAYS THE MOVEMENT IS IN PARTS, THE PARTS ARE THE TAPS.
      // A slot with two or more `part of` rows on his Exercise Videos tab (the 3-part rollouts, column
      // M `scheme` = `part of 3`) renders the slot name as the MOVEMENT — plain text, no tap — and one
      // row per part beneath it, each `.ex-name.has-video` and each opening its own clip. The kid loses
      // nothing: the single clip he is served today is his tab's same-name row, which is part 3 of 3 of
      // both rollouts and is still one tap away, now named as the part it is. NO NEW CLASS AND NO
      // STYLESHEET BYTE: `.rm-row`, `.rm-ex`, `.rm-min` and `.ex-name.has-video` are all in the SHIPPED
      // stylesheet (D103's law — pwa/styles.css is held back from every ship, so a change there is a
      // payload with no door), and the part index rides the minutes cell as "1 of 3" in HIS own words.
      // Reversing line: R1711_VIDEO_PARTS = false, or delete `hasParts` and the parts loop below.
      var hasParts = R1711_VIDEO_PARTS && s.parts && s.parts.length > 1;
      var nmR;
      if (s.video_url && !hasParts) {
        nmR = el('span', 'rm-ex ex-name has-video', s.exercise);
        nmR.addEventListener('click', function () { openVideo(s.video_url); });
      } else {
        nmR = el('span', 'rm-ex', s.exercise);
      }
      row.appendChild(nmR);
      if (canSwap && !s.video_url && !hasParts) row.appendChild(el('span', 'rm-min', 'video coming'));
      row.appendChild(el('span', 'rm-min', s0.minutes + ' min'));
      if (canSwap) {
        var swB = el('button', 'swapbtn'); swB.type = 'button'; swB.innerHTML = '⇄ Swap';
        swB.addEventListener('click', function () {
          toggleSwap(box, s0, function (a) {
            if (a) swapsRm[s0.exercise] = a.name; else delete swapsRm[s0.exercise];
            box.innerHTML = '';
            paintSlot(s0, iS, arr, a ? { exercise: a.name, video_url: a.video_url || '' } : null, box);
          });
        });
        row.appendChild(swB);
      }
      into.appendChild(row);
      if (hasParts) {
        var nP = s.parts.length;
        s.parts.forEach(function (p, iP) {
          if (!p || !p.video_url) return;            // D104's law: never a tap that opens nothing
          var pr = el('div', 'rm-row');
          var pn = el('span', 'rm-ex ex-name has-video', p.name);
          pn.addEventListener('click', function () { openVideo(p.video_url); });
          pr.appendChild(pn);
          pr.appendChild(el('span', 'rm-min', (iP + 1) + ' of ' + nP));
          into.appendChild(pr);
        });
      }
    });
    sec.appendChild(list);
    // D103 (Phil 2026-10-28, verbatim: "the regen card should have no expand/collapse control text shown
    // to user, remove it.") — the line that stood here printed his Regen Modules `rule` cell to the ATHLETE.
    // It is the coach's shorthand for the METHOD the module trains (`expand + control` on row 41, the Hip ·
    // history · B row he read in A48's shot; `release + isometric`, `oscillatory + control`, 27 values over
    // his 78 rows, every one of the form "<method> + <method>"), and this screen has never had an
    // expand/collapse control of any kind — so what he read as leaked control text was a leak of his own
    // column. The cell is NOT deleted and the coach has not lost it: the `regenmodule` diag still prints
    // `row N of the tab · rule "…"` for him. What ends is printing it to a kid, who is given the exercises,
    // their minutes and his own why line and never the method name behind them.
    // `.rm-rule` IS STILL DECLARED IN pwa/styles.css AND THAT IS DELIBERATE: it is inert the moment no line
    // draws the class, and styles.css is held back from every ship (SHIP_ONLY='app.js') while F1 item F's nav
    // columns sit in it waiting on run 2's lane — so deleting it here would be a payload no deployed build
    // carries, riding the next unrelated CONFIRM as a passenger, which shift-guard's HOLD-NO-SITE refuses
    // (R1617 went live exactly that way on 2026-10-18). It goes in the commit that ships styles.css.
    // Reversing line: put `if (d.module.rule) sec.appendChild(el('p', 'rm-rule', d.module.rule));` back on
    // this line. The arm that holds this law reads the DRAWING CALL and not the bare class name, so this
    // sentence is not itself the thing it forbids — prose that spells a string out is not the code that
    // carries it, and an arm that cannot tell them apart would red on its own reversing line
    // (FLAGLIT-PROSE, 2026-10-16, read the other way round).
    sec.appendChild(el('p', 'rm-tell', 'Bodyweight or a band.'));
    // ══ R1709 — THE DONE TAP. One control, no form, no numbers: the minutes are his tab's and the engine
    // re-reads them at write (a phone never says how long his module is). A day already tapped paints the
    // state instead of the button — `d.done` is the server's own answer, so a second device shows it too.
    if (d.done && d.done.minutes > 0) {
      sec.appendChild(el('p', 'rm-done', regenDoneLine(d.done.minutes)));
      return sec;
    }
    if (d.otherDone) {   // F23: one module a day; today's is another tile's
      sec.appendChild(el('p', 'rm-tell', 'Today\'s module is done. One a day.'));
      return sec;
    }
    var doneB = el('button', 'rm-done-b', 'Mark done'); doneB.type = 'button';
    doneB.addEventListener('click', function () {
      if (doneB.disabled) return;
      doneB.disabled = true; doneB.textContent = 'Saving…';
      regenModuleQueue(d.date, Object.keys(swapsRm).length ? swapsRm : null, d.fromTiles ? d.pattern : '');   // F23: only a tile names its pattern
      sec.querySelectorAll('.swapbtn, .swap-panel').forEach(function (n) { n.remove(); });   // done is done: nothing left to swap
      // the queue drains on its own; the screen says what the phone knows now and the next open reads the
      // server's word. It is deliberately NOT a refetch: this screen is its own round trip (R1706) and a
      // kid who tapped Done does not stand in a second one to be told he did.
      var p2 = el('p', 'rm-done', regenDoneLine(d.module.minutes_total));
      doneB.replaceWith(p2);
    });
    sec.appendChild(doneB);
    return sec;
  }
  /** R1709 — the module tap rides the EXISTING queue and session-save path, his §6 ("do not add a second
   *  path"): one row, flag `regen_module`, drained with the sets. The payload carries the DATE and nothing
   *  else that matters — the engine reads his minutes off the tab at write. */
  function regenModuleQueue(dateStr, swaps, pattern) {
    var rg = JSON.stringify(swaps ? { module_done: true, swaps: swaps } : { module_done: true });
    if (pattern) rg = rg.replace(/\}$/, ',"pattern":' + JSON.stringify(pattern) + '}');   // F23: the tile he did; no tile, the row as it was
    var row = { log_id: uuid(), session_id: '', complex_name: '', exercise: '', set_no: '', side: '', target_load: '', target_reps: '',
                actual_load: '', actual_reps: '', flag: 'regen_module', regen_date: dateStr, regen: rg, app_ver: APP_VERSION };
    qAdd(row).then(function () { drain(); }).catch(function () {});
  }
  function loadRegen() {
    var mine = newScreen();
    renderNav('regen');
    show('Loading today\'s regen…');
    var d = regenToday();   // item 16 (Phil 2026-09-16): the phone's own calendar day, the day it is served
    fetchJson(cfg.WEBAPP_URL + '?action=regen_module&athlete=' + encodeURIComponent(athlete) + '&date=' + encodeURIComponent(d) + '&token=' + encodeURIComponent(token))
      .then(function (data) {
        if (!isCurrent(mine)) return;
        app.innerHTML = '';
        app.appendChild((REGEN_TILES_ON && data && data.ok === true && data.tiles && data.tiles.length) ? regenTilesScreen(data) : regenModuleScreen(data));
      })
      .catch(function () { if (isCurrent(mine)) show('Could not load today\'s regen. Try again.', 'err'); });
  }

  function renderNav(active) {
    if (!NAV) {
      NAV = el('nav', 'nav');
      [['cal', '📅', 'Calendar', function () { loadHome(); }],
       ['wo', '🏋️', 'Workout', function () { openToday(); }],
       ['prof', '📈', 'Profile', function () { loadProfile(); }],
       ['msg', '💬', 'Tell coach', function () { if (F52_TELL_SCREEN) loadTellCoach(); else tellCoachNote(); }]]
        .concat(REGEN_MODULE_ON ? [['regen', '🧘', 'Regen', function () { loadRegen(); }]] : [])   // R1707: his fifth icon, off until the A-id
        .forEach(function (d) {
        var b = el('button', 'nav-b'); b.type = 'button'; b.dataset.k = d[0];
        b.appendChild(el('span', 'nav-i', d[1])); b.appendChild(el('span', 'nav-t', d[2]));
        b.addEventListener('click', d[3]);
        NAV.appendChild(b);
      });
      // R1710 (F1 item F): THE COLUMN COUNT IS SET BY THE CODE THAT CARRIES THE FLAG, NOT BY A
      // STYLESHEET NO DOOR CAN HOLD. R1707 took the typed `repeat(4, 1fr)` out of `.nav` so the CSS
      // could not disagree with this loop — but it put the answer in pwa/styles.css, and a stylesheet
      // can hold no `var <FLAG> = false;`, so HOLD-NO-SITE and kidscreen-guard are both structurally
      // blind to it and the hold lives in whichever file happens to travel. The edge still types four:
      // measured in real WebKit at 390x844 against `~/blueprint-pwa-pages/styles.css`, the bytes on a
      // kid's phone this minute — five buttons under it lay out in TWO ROWS (97.5px each, the fifth
      // under the first four, over a fixed bottom bar), and `SHIP_ONLY='app.js'` is a documented path.
      // One inline declaration makes the nav right against ANY shipped stylesheet: 5 buttons -> one row
      // of 78.0px under the edge's CSS and under HEAD's. WITH THE FLAG OFF IT MOVES NO PIXEL — 4
      // buttons measure one row of 97.5px in all four combinations, which is the hold.
      // Reversing line: delete this line (and `.nav`'s grid-auto-flow becomes load-bearing again).
      NAV.style.gridTemplateColumns = 'repeat(' + NAV.childElementCount + ', 1fr)';
      document.body.appendChild(NAV);
    }
    Array.prototype.forEach.call(NAV.querySelectorAll('.nav-b'), function (b) { b.classList.toggle('on', b.dataset.k === active); });
  }
  // "Workout" = today's session, else the next planned one (the legacy advance endpoint does this).
  function openToday() {
    // RETURN TO THE SESSION THE ATHLETE IS IN — not "advance to today". an athlete, day 1: he opened Monday
    // from the calendar, logged sets, tapped Profile, then tapped Workout — and this used to re-fetch
    // action=plan (which ADVANCES / re-derives a session), so it handed back a fresh program from set 1
    // and his logged sets appeared gone. bp_open_session is the exact session he opened; go back to it
    // (openSession re-fetches it and restores every logged set). Only fall back to "today" when there is
    // no session open. (Phil, 2026-07-27 — worst bug of the launch.)
    var open = null; try { open = sessionStorage.getItem('bp_open_session'); } catch (e) {}
    if (open) return openSession(open);
    var mine = newScreen();
    show('Loading…'); renderNav('wo');
    fetch(planUrl()).then(function (r) { return r.json(); }).then(function (data) {
      if (!isCurrent(mine)) return;                 // do not yank the athlete back from a newer screen
      // A123 (his word 2026-11-28 12:03, ORDERS TAB 12:05): the Workout icon's stopped screen says what the workout's stopped screen says, with Try again,
      // never the link-denial words. Reversing line: delete this `if`.
      if (!data.ok && data.error === 'small_serve_stopped') {
        app.innerHTML = ''; app.appendChild(el('p', 'slowload', 'This workout did not load. (small_serve_stopped)'));
        var rb = el('button', 'retry-open', 'Try again'); rb.type = 'button'; rb.addEventListener('click', function () { openToday(); }); app.appendChild(rb);
        return;
      }
      if (!data.ok) return show('Access denied — check your link.', 'err');
      if (!data.session) return show('All caught up — no upcoming session.');
      render(data.session);
    }).catch(function () { show('Offline — reconnect to open your workout.', 'err'); });
  }

  // ---- Profile: distance-to-next-rung first; bests are the record, not the headline ----
  // SCREEN GENERATION. Every screen load takes a ticket; a response may only draw if its ticket is
  // still current. Guarding on the nav's "on" class does NOT work — whichever loader finishes last
  // rewrites it, so a slow workout fetch resolving after the athlete opened the profile stole the tab
  // back and the profile then refused to draw at all. Same class of bug as the late calendar render
  // that killed a running rest timer: an old response overwriting a newer screen.
  // WHAT THIS DEVICE HAS LOGGED, regardless of whether the server has confirmed it yet.
  //
  // A row decided it was logged purely from `ex.logged`, which comes from the server. But logging is a
  // QUEUE: the set is recorded locally and confirmed seconds later, and a session refresh landing in
  // between rebuilds the row as UNLOGGED. The athlete sees the set they just did come back empty.
  // Phil: "I couldn't log sets 1 through 6", "I couldn't even update and log set 3". The set was
  // usually IN the queue — the screen just said otherwise, which is worse than losing it, because he
  // logged it again.
  // Cleared per session render only when the server's own logged-map has caught up.
  var LOCAL_DONE = {};
  function doneKey(sid, slot, exName, setNo) {
    return [sid, slot && slot.complex_name, exName, setNo].join('|');
  }
  // R904 RE-OPENED (Phil 2026-09-06): his phone painted a CACHED session from before his 09-03 Workbook
  // flip (Hanging Leg Raise each_side true) and, because he was already logging, the fresh payload's
  // re-render was lawfully skipped (R685) — so every row he committed split L/R against a server that
  // serves the lift bilateral, and the sets were refused. The fresh payload's FLAGS are adopted here
  // even when its render is skipped, and every commit re-reads them before splitting sides. The server
  // folds a stale pair regardless (rule 40); this half stops the phone sending one.
  var FRESH_FLAGS = {};
  var FRESH_BY_LIFT = {};   // SIDEKEPT-SWAPSLOT: sid|lift -> the flag every slot serving it agrees on (null = they disagree)
  function liftSides(sess) {
    var m = {};
    (sess.slots || []).forEach(function (sl) {
      (sl.exercises || []).forEach(function (e) {
        if (!e || !e.exercise || e._alt_of) return;
        var k = sess.session_id + '|' + e.exercise, f = !!e.each_side;
        m[k] = (Object.prototype.hasOwnProperty.call(m, k) && m[k] !== f) ? null : f;
      });
    });
    return m;
  }
  function adoptFreshFlags(sess) {
    if (!sess || !sess.session_id) return;
    (sess.slots || []).forEach(function (sl) {
      (sl.exercises || []).forEach(function (e) {
        if (!e || !e.exercise) return;
        FRESH_FLAGS[[sess.session_id, sl.complex_name, e.exercise].join('|')] = !!e.each_side;
      });
    });
    var bl = liftSides(sess);
    for (var k in FRESH_BY_LIFT) if (k.indexOf(sess.session_id + '|') === 0 && !(k in bl)) delete FRESH_BY_LIFT[k];
    for (var k2 in bl) FRESH_BY_LIFT[k2] = bl[k2];
  }
  // SIDEKEPT-SWAPSLOT (2026-10-31, an athlete): a lift swapped into ANOTHER complex misses the slot key above,
  // and its own flag was the ORIGINAL slot's (a searched swap carries none), so her Comp2 Dips slot, swapped
  // to Alternating Incline Bench, logged one row a set where her Comp4 Incline Bench is served L/R and the
  // server's guard (_stampSideFlags_, keyed session|lift name, any slot) kept them as `side_kept`. A slot miss
  // now reads the flag the session serves THAT LIFT under, which is the guard's own key; a lift served nowhere
  // in the session, or served two ways, keeps the old fallback. Only the log split reads this: no pixel moves.
  // Reversing line: `return v == null ? fallback : v;` in place of the two lines after `if (v != null)`.
  function freshEachSide(slot, exName, fallback) {
    var sid = SESSION && SESSION.session_id;
    if (!sid) return fallback;
    var v = FRESH_FLAGS[[sid, slot && slot.complex_name, exName].join('|')];
    if (v != null) return v;
    var k = sid + '|' + exName, w = Object.prototype.hasOwnProperty.call(FRESH_BY_LIFT, k) ? FRESH_BY_LIFT[k] : liftSides(SESSION)[k];
    return w == null ? fallback : w;
  }
  // R381 — THE L167 WRITER GUARD'S DURABLE HALF. `lastSig` (the per-row closure at the commit site)
  // only ever remembered what THIS render appended; a re-render re-armed every row and the round's
  // Update button re-committed the lot under fresh log_ids. Same key shape as `doneKey` — one entry
  // per SET, which is what the server buckets on too — and held in sessionStorage so a reload of the
  // same tab (the iOS memory-kill class, all over ErrorLog) does not re-arm it either. Deliberately
  // NOT seeded from the server's logged map: an extra append is lawful debris under hard rule 1,
  // while suppressing a real correction loses work the athlete performed (rule 40's direction).
  var SIG_STORE = 'bp_commit_sig';
  // R993 (Phil 2026-09-12): the lifts skipped THIS session on this phone — the instant-paint highlights and the
  // skipped line read it before the server answers; postSkip writes it, the skip label's undo clears it.
  var SKIPPED_LOCAL = {};
  var PAIN_SCORE = {};   // R1001: exercise → the 1–10 score the athlete tapped on this phone's pain skip (the label shows it)
  var COMMIT_SIG = (function () {
    try { return JSON.parse(sessionStorage.getItem(SIG_STORE) || '{}') || {}; } catch (e) { return {}; }
  })();
  function saveCommitSig() {
    try { sessionStorage.setItem(SIG_STORE, JSON.stringify(COMMIT_SIG)); } catch (e) {}
  }
  // THE MARKER VOCABULARY, CLIENT SIDE — byte-identical to `_isMarkerFlag_` on the server
  // (LoggerApi.gs :10948-10956). R533 slice 1 collapsed FIVE hand-rolled copies of this list into one
  // predicate precisely because a sixth copy that drifts counts a swap or a skip RECORD as a kid's
  // logged set, at that record's own coordinates. This is the sixth copy, so it is pinned:
  // `qa/harness/marker-flags.mjs` extracts BOTH lists and reds if they differ by one word.
  // NOTE `recovered` is deliberately absent — an L131 crumb-recovered row IS a performed set.
  var MARKER_FLAG_PREFIXES = ['skip:', 'report:', 'climb|', 'swap:', 'default:', 'beat:'];   // F24: the default ask's answer; F39: the timed block's count
  var MARKER_FLAG_WORDS = ['uncheck', 'history'];
  function isMarkerFlag(f) {
    var s = String(f == null ? '' : f).trim().toLowerCase();
    if (!s) return false;
    for (var i = 0; i < MARKER_FLAG_WORDS.length; i++) if (s === MARKER_FLAG_WORDS[i]) return true;
    for (var j = 0; j < MARKER_FLAG_PREFIXES.length; j++) if (s.slice(0, MARKER_FLAG_PREFIXES[j].length) === MARKER_FLAG_PREFIXES[j]) return true;
    return false;
  }
  // R533 SLICE 3 — THE DEVICE'S OWN QUEUE IS THE ONLY MEMORY THAT SURVIVES A RELAUNCH.
  //
  // Slice 2 (:1746) seeds a re-rendered row from COMMIT_SIG, and that closes the SOFT re-render —
  // leave the workout tab, come back, same tab (j32). It cannot close the HARD one: COMMIT_SIG lives
  // in sessionStorage and LOCAL_DONE is a bare object, so an iOS memory kill or a home-screen
  // relaunch starts BOTH EMPTY while the IndexedDB queue — persistent storage, which is the entire
  // reason the queue is in IndexedDB — still holds the undrained sets. The row then re-renders with
  // no server answer, no local answer and no signature: it shows its PRESCRIPTION, `wasLogged` is
  // false, and the round's Update button (:1872, deliberately re-commits every row) writes that
  // prescription as an actual under a fresh log_id. Two rows, one set-key, ONE UNDRAINED BATCH —
  // an athlete's 'Assisted Dips 40 lb' shape, and it walks past BOTH standing guards, because hard rule 4
  // keys idempotency on log_id and the L167 signature guard can only drop a re-fire it remembers.
  //
  // THE ANSWER WAS IN THE QUEUE THE WHOLE TIME, exactly as slice 2's was in COMMIT_SIG: the queued
  // row carries the actuals the athlete typed. So NOTHING IS DEDUPED AWAY and no "which of these two
  // rows wins" judgment is ever made — the device simply remembers what it already committed, the
  // re-commit becomes byte-identical, and L167 drops it. That direction is the point (rule 40): a
  // real correction still appends, because a corrected value makes a DIFFERENT signature. A queue
  // dedupe that dropped the loser would have had to choose, and in an athlete's case latest-wins picks
  // the ECHO — the fix would have kept the wrong row.
  //
  // WHY THIS IS NOT THE SEEDING :2955 REFUSES: that refusal is about the SERVER's logged map — other
  // devices, other sessions, coach entries. This is THIS device's OWN uncommitted writes. An existing
  // COMMIT_SIG entry is never overwritten, so a live signature always wins over a recovered one.
  //
  // HONEST LIMIT: for a DURATION row stopped with no held time the commit signature carries '' while
  // the queued row stores the prescribed duration, so the reconstruction differs and L167 will not
  // drop that re-fire — an extra append, which hard rule 1 makes lawful debris. The display restore
  // still works. Never the other way round: a mismatch can only fail to suppress, never suppress
  // something real.
  function seedFromQueue() {
    return qAll().then(function (rows) {
      var seeded = 0;
      (rows || []).forEach(function (r) {
        if (!r || isMarkerFlag(r.flag)) return;         // a marker RECORDS something; it is not a set
        var k = [String(r.session_id || ''), String(r.complex_name || ''), String(r.exercise || ''), r.set_no].join('|');
        LOCAL_DONE[k] = true;   // ":1739 — a queued-but-unconfirmed set is still a set the athlete did"
        if (COMMIT_SIG[k] == null) {
          COMMIT_SIG[k] = String(r.actual_load) + '|' + String(r.actual_reps) + '|' +
                          (r.duration_s == null ? '' : String(r.duration_s));
          seeded += 1;
        }
      });
      if (seeded) saveCommitSig();
      return seeded;
    });
  }
  try { window.BP_seedFromQueue = seedFromQueue; } catch (e) {}   // observable from a journey/console
  var SCREEN_SEQ = 0;
  function newScreen() { return ++SCREEN_SEQ; }
  function isCurrent(t) { return t === SCREEN_SEQ; }
  function profCacheKey() { return 'bp_prof_' + CACHE_V + '_' + athlete; }
  function cachedProfile() {
    try { var raw = localStorage.getItem(profCacheKey()); return raw ? JSON.parse(raw).data : null; } catch (e) { return null; }
  }
  // INSTANT PAINT, same as the workout screen already does. Phil reported the profile as slow three
  // separate times ("the profile takes about five seconds"); j8 measured it at 1.8-2.5s warm and 8.7s
  // cold, because it was the one screen that always waited for the network before drawing anything.
  // Now the last profile is painted immediately and the fresh one replaces it when it lands — so a
  // cold fetch costs the athlete nothing but a slightly stale number for a second.
  function loadProfile() {
    var mine = newScreen();
    renderNav('prof');
    var cached = cachedProfile();
    var painted = false;
    if (cached && cached.exercises) {
      renderProfile(cached.exercises || [], cached.summary || '', cached.categories || [], cached.clocks || [], cached);
      painted = true;
    } else {
      show('Loading your progress…');
    }
    // R1724: the act the live board caught, and the word is the truth about THIS open — with a cached
    // paint already on screen this is a refresh behind the athlete's back; with none they are sitting
    // on 'Loading your progress…' and the wait is theirs.
    fetch(bpTagRead(readUrl() + '?action=profile&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token), painted ? 'profrefresh' : ''))
      .then(function (r) { return r.json(); }).then(function (data) {
        if (!isCurrent(mine)) return;                 // the athlete has moved on; do not yank them back
        if (!data.ok) { if (!painted) show('Access denied — check your link.', 'err'); return; }
        try { localStorage.setItem(profCacheKey(), JSON.stringify({ at: Date.now(), data: data })); } catch (e) {}
        // R639 D3 ROOT (reproduced deterministically 2026-08-27, and it is not a retry problem):
        // this repaint used to land unconditionally ~10-20s after the cached paint — exactly when an
        // athlete had just tapped "See progress" — rebuilding every card COLLAPSED and tearing the
        // open panel with its in-flight history fetch out of the DOM. That is the whole eyewitness:
        // "~10-20s load, panel collapses empty, renders on second tap." Same law as the workout
        // render (screenTouched): a late refresh only repaints while the screen is UNTOUCHED. The
        // cache above still updated, so the next profile open paints fresh instantly.
        var engaged = false;
        try { engaged = [].slice.call(document.querySelectorAll('.p-detail')).some(function (d2) { return d2.style.display !== 'none'; }); } catch (eEg) {}
        if (!engaged) renderProfile(data.exercises || [], data.summary || '', data.categories || [], data.clocks || [], data);
      }).catch(function () { if (!painted && isCurrent(mine)) show('Offline — reconnect to see your progress.', 'err'); });
  }
  // S21 profile (Phil): the two things that matter per exercise are "is my best one-set up or down"
  // and "is my volume up or down" — 7-day and 30-day. Those are the HEADLINE. Where you sit on the
  // level ladder is a demoted, non-bold third line. No 1RM on a bodyweight lift; no reps stat on a
  // trendChip/statBlock removed: they rendered the 7- and 30-day arrows. Phil 2026-07-18:
  // "no trends need history" — the profile now shows the actual sets, session by session.

  function profileCard(x) {
    var card = el('section', 'pcard');
    card.appendChild(el('div', 'p-name', x.name));
    if (x.variant && x.variant !== x.name) card.appendChild(el('div', 'p-var', 'currently: ' + x.variant));

    if (!x.has_data) {
      // Two different empty states. A lift with imported history is NOT a blank slate — saying "no
      // sets logged yet" above a "587 sets" legacy line read as a contradiction. When legacy exists,
      // point the athlete at their history instead of implying they have none.
      card.appendChild(el('div', 'p-empty', (x.legacy && x.legacy.sets)
        ? 'No sets logged in Blueprint yet.'
        : 'No sets logged yet — log one and your bests show up here.'));
    }
    // C20 (Phil 2026-08-27): the best-set/best-volume CHIPS are gone from card faces too — C1
    // deleted them from the open page and they survived here because the sweep only covered the
    // page that happened to be open. The records live as marks in the session list; every exercise
    // renders ONE shape (title · graph · goal · collapsed sessions), no exceptions, no chips.

    // Level: where you are on the climb and how far to go. L242 (Phil 2026-08-18): a LEVEL is hinge
    // vocabulary — non-hinge strength lifts rotate with the region and their cards show the current
    // GOAL (scheme + load) only, never a level of their own. The progress bar stays: proximity to
    // the goal is real information either way.
    if (x.level && !x.maxed && x.to_go != null) {
      var lv = el('div', 'p-level');
      if (x.hinge === false) {
        lv.appendChild(el('span', 'p-level-l', 'Goal'));
        lv.appendChild(el('span', 'p-level-g',
          x.goal ? (x.goal.load != null ? x.goal.load + ' lb × ' + x.goal.reps : x.goal.reps + ' reps' + (x.goal.variant ? ' — ' + x.goal.variant : '')) : '—'));
      } else {
        // R023: a variant-jump rung counts from zero on ITS OWN movement — say whose reps they are.
        var toGoTxt = x.goal.load != null ? (x.to_go + ' lb to next level')
          : (x.goal.variant ? (x.to_go + (x.to_go === 1 ? ' rep' : ' reps') + ' of ' + x.goal.variant + ' to next level')
                            : (x.to_go + (x.to_go === 1 ? ' rep to next level' : ' reps to next level')));
        lv.appendChild(el('span', 'p-level-l', 'Level ' + x.level));
        lv.appendChild(el('span', 'p-level-g', x.to_go === 0 ? 'ready to level up' : toGoTxt));
      }
      card.appendChild(lv);
      var bar = el('div', 'p-bar'); var fill = el('div', 'p-fill');
      fill.style.width = Math.round((x.progress || 0) * 100) + '%'; bar.appendChild(fill); card.appendChild(bar);
    } else if (x.maxed && x.hinge !== false) {
      card.appendChild(el('div', 'p-level', 'Top of the ladder 🏆'));
    }

    // R639 D4 (Phil 2026-08-27): ONE graph per exercise. The card sparkline is gone — the detail's
    // round-volume graph (under Goal, spec-shaped) is the graph. sparkline() itself stays for now;
    // nothing calls it until a surface earns it back.

    // TAP TO OPEN THE FULL HISTORY — Phil 2026-07-28, from Everfit: "tap an exercise, it shows the 1RM
    // improvement in a graph, the 1RM, and the volume." The point of this screen is to make progress
    // OBVIOUS with no interpretation. So a tap opens a bigger 1RM chart and a card per session (est 1RM,
    // volume, the sets). Lazy-loaded so the profile list stays instant; the full per-set data comes from
    // action=history (Blueprint + imported Everfit days both).
    if (x.has_data || (x.legacy && x.legacy.sets)) {
      var toggle = el('button', 'p-more'); toggle.type = 'button';
      toggle.textContent = 'See progress ▾';
      var detail = el('div', 'p-detail'); detail.style.display = 'none'; detail._loaded = false;
      toggle.addEventListener('click', function () {
        var open = detail.style.display !== 'none';
        detail.style.display = open ? 'none' : 'block';
        toggle.textContent = open ? 'See progress ▾' : 'Hide progress ▴';
        if (!open && !detail._loaded) { detail._loaded = true; loadProfileDetail(x, detail); }
      });
      card.appendChild(toggle);
      card.appendChild(detail);
    }
    return card;
  }

  var _est1rm = function (load, reps) { return (load > 0 && reps > 0) ? Math.round(load * (1 + reps / 30)) : null; };
  // The tap-to-open history: a VOLUME (tonnage) chart + one card per session. Phil 2026-07-28: "it's
  // best to graph tonnage rather than 1RM, and then bold and star the row where it's a 1RM in the
  // history. The graph should not be a 1RM. It should be the volume." Volume is the honest progress
  // signal across variant changes (a harder Dip variant lowers reps but the 1RM chart read as
  // "getting worse"); the PR star still marks where a new best 1RM landed.
  function _sessVol(sets) {   // tonnage: load×reps for loaded sets, reps for bodyweight — WORK sets only (R1109, Phil 2026-09-17: "Tonnage is work sets only"); an old payload without `w` flags sums every set as before
    // R591 — `s.vmult` IS THE SERVER'S OWN `_volMult_`, carried across the display merge. The merge
    // drops `side` (L170/U5: one line per set), so this function cannot see that two limbs did the
    // work and has no exercise flags to consult — it scored every each-side day at HALF the "Best
    // volume" tile printed directly above it. Measured on an athlete's real 2026-08-25 Side Raise: tile
    // 300 lb, day card 150 lb, same sets, same screen. Defaulting to 1 keeps an older cached payload
    // rendering exactly as it always did.
    var anyW = (sets || []).some(function (s) { return s && s.w != null; });   // R1109: the server flags each set w=true (work) / false (warm-up)
    var v = 0; (sets || []).forEach(function (s) {
      if (anyW && !s.w) return;
      var l = Number(s.load), rp = Number(s.reps), m = Number(s.vmult) > 0 ? Number(s.vmult) : 1;
      if (l > 0) v += l * (rp || 0) * m; else if (rp > 0) v += rp * m;
    }); return Math.round(v);
  }
  function _sess1rm(sets) {   // best est-1RM in a session (reps for bodyweight) — used only to flag PRs
    var best = null; (sets || []).forEach(function (s) {
      var l = Number(s.load), rp = Number(s.reps);
      var e = (l > 0 && rp > 0) ? _est1rm(l, rp) : (rp > 0 ? rp : null);
      if (e != null && (best == null || e > best)) best = e;
    }); return best;
  }
  // R639: one session card — date, server-computed volume, optional highlight badges, and the
  // set-by-set table (the breakdown every graph point and Show Progress row opens; the numbers are
  // verifiable against the logged sets because they ARE the logged sets).
  function sessionCard(day, unit, opts) {
    var sets = day.sets || [];
    // TWO MARKS EXIST (C18f): the star on the set row that produced the best e1RM, the shade box on
    // the best-volume session. Nothing else — no badges, no PR text. C18a: the header is the DATE
    // ONLY (the variant lives in the title and its dropdown). C13: a short session renders greyed
    // and visible — history is evidence; only the claim was cleaned.
    var c = el('div', 'p-sess' + ((opts && opts.shade) ? ' pr' : ''));
    var head = el('div', 'p-sess-h');
    head.appendChild(el('span', 'p-sess-d', fmtHistDate(day.date)));
    var st = el('span', 'p-sess-s');
    // C26 (withdrawing C23): NO labels — 'short session' was an internal rule name and 'imported'
    // a provenance detail; excluded days no longer render at all, and legacy days carry no marker.
    var loaded = (day.vol_unit || unit) === 'lb';
    // C5: a computed volume is never labelled with a raw unit it is not; C9: the volume is the
    // TAP-THROUGH into its arithmetic (below) — tap the number, see the math.
    var volEl = null;
    if (Number(day.vol) > 0) { volEl = el('span', 'p-sess-vol', 'volume ' + day.vol + (loaded ? ' lb' : '')); st.appendChild(volEl); }
    head.appendChild(st);
    c.appendChild(head);
    var tbl = el('table', 'p-sess-tbl');
    var htr = el('tr', 'p-sess-thr');
    htr.appendChild(el('th', '', 'Set'));
    if (loaded) htr.appendChild(el('th', '', 'lb'));
    htr.appendChild(el('th', '', 'reps'));
    tbl.appendChild(htr);
    // C10: on the star day, the row holding the best e1RM wears the star (server-computed set.e1
    // against the day's best_e1 — first matching row on a within-day tie, the earliest set).
    var starRow = -1;
    if (opts && opts.star && day.best_e1 != null) {
      for (var si = 0; si < sets.length; si++) {
        if (sets[si].e1 != null && Number(sets[si].e1) === Number(day.best_e1)) { starRow = si; break; }
      }
    }
    sets.forEach(function (s2, i) {
      var l = Number(s2.load), rp = Number(s2.reps);
      var tr = el('tr', i === starRow ? 'set-star' : '');
      tr.appendChild(el('td', '', (i === starRow ? '★ ' : '') + String(s2.set || (i + 1)) + (s2.side ? ' ' + s2.side : '')));
      if (loaded) tr.appendChild(el('td', '', (s2.load !== '' && s2.load != null && !isNaN(l)) ? String(l) : '—'));
      tr.appendChild(el('td', '', (s2.reps !== '' && s2.reps != null && !isNaN(rp)) ? String(rp) : '—'));
      tbl.appendChild(tr);
    });
    c.appendChild(tbl);
    // D11 (R639, Phil's spec): a variant regression is VISIBLE — demotion, coach substitution and
    // logging error no longer render identically. Server-stamped on the FIRST day of a
    // below-earlier-best run (episode start), with the date the better variant was first reached.
    // One muted line; C18f's no-badges law governs marks/PR text, D11 is the spec's own ordered
    // addition. Placement staged for Phil's look (C29).
    if (day.regress && day.regress.best) {
      c.appendChild(el('div', 'p-sess-regress',
        '↓ below earlier best: ' + titleName(day.regress.best) + ' · ' + fmtHistDate(day.regress.best_date)));
    }
    // C9 (Phil): the arithmetic comes OFF the card face — no athlete reads sheet column letters.
    // It lives UNCHANGED behind the tap-through: tap the volume, see the math. Decomposable by
    // tapping was always the requirement; printing internals never was.
    if (day.coeff && Number(day.vol) > 0 && volEl) {
      var raw = 0, anyW2 = sets.some(function (s2) { return s2 && s2.w != null; });   // R1109: the Σ reads the same work sets the volume did
      sets.forEach(function (s2) {
        if (anyW2 && !s2.w) return;
        var l = Number(s2.load), rp = Number(s2.reps) || 0;
        raw += loaded ? (l > 0 ? l * rp : 0) : rp;
      });
      var mathLine = el('div', 'p-sess-math',
        (loaded ? 'Σ lb×reps ' : 'Σ reps ') + Math.round(raw * 10) / 10 +
        ' × O' + day.coeff.o + ' × Q' + day.coeff.q + ' = ' + day.vol + (loaded ? ' lb' : ''));
      mathLine.style.display = 'none';
      volEl.classList.add('tappable');
      volEl.addEventListener('click', function () {
        mathLine.style.display = mathLine.style.display === 'none' ? 'block' : 'none';
      });
      c.appendChild(mathLine);
    }
    return c;
  }
  function loadProfileDetail(x, panel) {
    // R661 item 1 (Phil 2026-08-28: "bar tap → detail takes ~10s; near-instant, same
    // optimistic/cache pattern as swaps"): the last payload for this exercise paints INSTANTLY
    // from localStorage; the fresh fetch lands in the background and repaints only while the
    // panel is UNTOUCHED (the D3 law — a late repaint must never tear an open panel out from
    // under the athlete). The key carries CACHE_V so client cache bumps invalidate history too.
    var hkey = 'bp_hist_' + CACHE_V + '_' + athlete + '_' + x.exercise;
    var cachedStr = null, cachedAt = 0;
    try { var rawH = localStorage.getItem(hkey); if (rawH) { var pH = JSON.parse(rawH); cachedStr = JSON.stringify(pH.data); cachedAt = Number(pH.at) || 0; } } catch (eC0) { cachedStr = null; cachedAt = 0; }
    var painted = false;
    panel._touched = false;
    panel.addEventListener('click', function () { panel._touched = true; }, true);
    function renderPayload(d) {
        panel.innerHTML = '';
        var all = (d && d.ok && d.days) || [];   // newest-first; server already dropped flagged outliers
        // F-E (Phil 2026-08-12): ZERO-REP rows are not history.
        all = all.map(function (day) {
          var sets = (day.sets || []).filter(function (s) { return Number(s.reps) > 0; });
          return Object.assign({}, day, { sets: sets });
        }).filter(function (day) { return (day.sets || []).length > 0; });
        if (!all.length) { panel.appendChild(el('div', 'p-detail-note', 'No history yet.')); return; }
        // C19 — THE PAGE, fixed order, nothing else: 1 title (variant + level, with the variant
        // dropdown) · 2 line graph (volume per round, DATES on the axis, tappable) · 3 goal bar ·
        // 4 session history, collapsed by default. C18 deleted everything that restated any of it.
        var variants = [];
        all.forEach(function (day) {
          var v2 = String(day.variant || '').trim();
          if (v2 && variants.indexOf(v2) < 0) variants.push(v2);
        });
        function renderSeries(series) {
          panel.innerHTML = '';
          var sKey = series.toLowerCase();
          // C27: the DROPDOWN IS THE TITLE — variant in the control, level beside it, one line,
          // one statement of the variant (the H1 doubled it and wrapped into a column).
          var head = el('div', 'p-dt-head');
          var sel = document.createElement('select'); sel.className = 'p-dt-var';
          (variants.length ? variants : [series || x.name]).forEach(function (v2) {
            var o = document.createElement('option'); o.value = v2; o.textContent = titleName(v2);
            if (String(v2).toLowerCase() === sKey) o.selected = true;
            sel.appendChild(o);
          });
          sel.addEventListener('change', function () { renderSeries(sel.value); });
          head.appendChild(sel);
          if (x.level) head.appendChild(el('span', 'p-dt-lvl', 'L' + x.level));
          panel.appendChild(head);
          var days = all.filter(function (day) {
            var dv = String(day.variant || '').trim().toLowerCase();
            return !dv || dv === sKey;   // generic/parent-named Blueprint logs count as the series
          });
          if (!days.length) days = all;
          // C26 (withdrawing C23): an excluded day is BAD DATA, not a short workout — it does not
          // render at all. The soft-delete overlay keeps every row; the restore list is an ADMIN
          // surface (the shortlist diag), never the profile.
          days = days.filter(function (day) { return !day.short; });
          if (!days.length) { panel.appendChild(el('div', 'p-detail-note', 'No history yet.')); return; }
          var unit = null;
          days.forEach(function (day) { if (!unit && day.vol_unit) unit = day.vol_unit; });
          unit = unit || 'lb';
          var mk = (d && d.marks && d.marks[sKey]) || {};
          var live = days.filter(function (day) { return !day.short; });   // C13: shorts hold no records
          // 2. THE GRAPH — ONE POINT PER SESSION at that session's own volume (R661 item 3, Phil
          // 2026-08-28, superseding C19's "volume per round": on his own device Aug 22 (6,600) and
          // Aug 24 (6,200) shared a round and rendered as one 12,800 point — "No summing, ever").
          // Points chronological by date, short sessions excluded, dates on the axis, no caption,
          // no glyphs (marks live in the list), every point tappable to its own session card.
          var rpts = live.filter(function (day) { return Number(day.vol) > 0; })
            .map(function (day) { return { date: day.date, v: Number(day.vol), days: [day] }; })
            .sort(function (a, b) { return String(a.date) < String(b.date) ? -1 : 1; })
            .slice(-12);
          var breakdown = el('div', 'p-dt-break');
          function showRound(pp) {
            breakdown.innerHTML = '';
            pp.days.forEach(function (day) { breakdown.appendChild(sessionCard(day, unit, seriesOpts(day))); });
          }
          if (days.length >= 2 && rpts.length >= 2) {
            panel.appendChild(bigChart(
              rpts.map(function (pp) { return { date: pp.date, v: pp.v, lbl: fmtHistDate(pp.date) }; }),
              unit === 'lb' ? 'lb' : '', null, { onTap: function (i2) { showRound(rpts[i2]); } }));
            panel.appendChild(breakdown);
          }
          // 3. THE GOAL BAR — the one forward-looking thing on the page (from the profile row the
          // athlete tapped; the served rung's own numbers, D1's resolver).
          if (days.length >= 2 && x.goal && (x.goal.load != null || x.goal.reps != null)) {
            var gwrap = el('div', 'p-dt-goal');
            var gtxt = x.goal.load != null ? ('goal: ' + x.goal.load + ' lb × ' + x.goal.reps)
                                           : ('goal: ' + x.goal.reps + ' reps');
            gwrap.appendChild(el('div', 'p-dt-goaltxt', gtxt));
            // C28: the bar reads the athlete's BEST FOR THIS VARIANT against the goal, raw units,
            // computed from the sets on this page — the profile row's progress nulls under the
            // R023 variant-jump guard, and a bar reading empty when the athlete has beaten the
            // number is worse than no bar. Goal source: the CURRENT serving rung's pass standard.
            var bestRaw = 0, goalRaw = null;
            if (x.goal.load != null) {
              goalRaw = Number(x.goal.load) * (1 + (Number(x.goal.reps) || 0) / 30);
              days.forEach(function (day) { (day.sets || []).forEach(function (s2) {
                var l = Number(s2.load), rp = Number(s2.reps) || 0;
                if (l > 0 && rp > 0) bestRaw = Math.max(bestRaw, l * (1 + rp / 30));
              }); });
            } else {
              goalRaw = Number(x.goal.reps) || null;
              days.forEach(function (day) { (day.sets || []).forEach(function (s2) {
                bestRaw = Math.max(bestRaw, Number(s2.reps) || 0);
              }); });
            }
            if (goalRaw > 0) {
              var bar = el('div', 'p-dt-bar');
              var fill = el('div', 'p-dt-fill');
              fill.style.width = Math.round(Math.max(0, Math.min(1, bestRaw / goalRaw)) * 100) + '%';
              bar.appendChild(fill); gwrap.appendChild(bar);
            }
            panel.appendChild(gwrap);
          }
          // 4. SESSION HISTORY — collapsed by default; every session for the selected variant,
          // short sessions greyed and visible (C13: history is evidence, the graph is a claim).
          function seriesOpts(day) {
            var d10 = String(day.date).slice(0, 10);
            return { shade: mk.shade_date === d10 && !day.short, star: mk.star_date === d10 && !day.short, short: !!day.short };
          }
          var hwrap = el('div', 'p-dt-hist'); hwrap.style.display = 'none';
          var htog = el('button', 'p-more'); htog.type = 'button';
          htog.textContent = 'Sessions (' + days.length + ') ▾';
          htog.addEventListener('click', function () {
            var open2 = hwrap.style.display !== 'none';
            hwrap.style.display = open2 ? 'none' : 'block';
            htog.textContent = 'Sessions (' + days.length + ') ' + (open2 ? '▾' : '▴');
          });
          days.forEach(function (day) { hwrap.appendChild(sessionCard(day, unit, seriesOpts(day))); });
          if (days.length === 1) { hwrap.style.display = 'block'; htog.style.display = 'none'; }   // C20: one session = just that session
          panel.appendChild(htog);
          panel.appendChild(hwrap);
          // C8 — OTHER VARIANTS GO AT THE BOTTOM (his spec verbatim; placement is the spec's own:
          // "Below the session list, add an 'Other work' section: every other variant of this parent
          // the athlete has performed, each with its last-performed date and its own best set and
          // best session volume, each tappable to its own series with its own graph. No cross-variant
          // math, no merged line, ever."). Each row is computed ONLY from its own variant's days;
          // shorts hold no records (C13) and excluded days never reached the payload (C26). Volume
          // prints bare per C5. Tap = renderSeries(v), the dropdown's own path — one mechanism.
          var others = variants.filter(function (v2) { return String(v2).toLowerCase() !== sKey; });
          if (others.length) {
            var osec = el('div', 'p-dt-others');
            osec.appendChild(el('div', 'p-dt-others-h', 'Other work'));
            var oN = 0;
            others.forEach(function (v2) {
              var vKey = String(v2).toLowerCase();
              var vdays = all.filter(function (day) {
                return String(day.variant || '').trim().toLowerCase() === vKey && !day.short;
              });
              if (!vdays.length) return;   // all-short variants stay reachable via the dropdown, never a record row
              var last = vdays[0].date;    // `all` is newest-first; the filter preserves order
              var bestSet = null, bestE = 0, bestVol = 0;
              vdays.forEach(function (day) {
                bestVol = Math.max(bestVol, Number(day.vol) || 0);
                (day.sets || []).forEach(function (s2) {
                  var l = Number(s2.load), rp = Number(s2.reps) || 0;
                  if (rp <= 0) return;
                  var e9 = l > 0 ? l * (1 + rp / 30) : rp;   // loaded by Epley, reps-only by reps — never mixed
                  if (e9 > bestE) { bestE = e9; bestSet = s2; }
                });
              });
              var bs = bestSet ? (Number(bestSet.load) > 0 ? (bestSet.load + ' lb × ' + bestSet.reps) : (bestSet.reps + ' reps')) : '—';
              var row = el('button', 'p-dt-other'); row.type = 'button';
              row.appendChild(el('span', 'p-dt-other-n', titleName(v2)));
              row.appendChild(el('span', 'p-dt-other-d',
                fmtHistDate(last) + ' · best ' + bs + (bestVol > 0 ? ' · vol ' + Math.round(bestVol) : '')));
              row.addEventListener('click', function () { renderSeries(v2); });
              osec.appendChild(row); oN++;
            });
            if (oN) panel.appendChild(osec);
          }
        }
        renderSeries(String((d && d.series_variant) || x.variant || '').trim());
    }
    if (cachedStr) { try { renderPayload(JSON.parse(cachedStr)); painted = true; } catch (eC1) { painted = false; } }
    // R1359: the panel is PAINTED and its payload is fresh — there is nothing a round trip can add,
    // so no request is made. Six lifts tapped in the profile cost six cold invocations before this
    // (Phil's own 2026-10-01T18:35Z: six `history` rows in 57 s, server 53-87 ms each); a stale or
    // epoch-superseded payload still refreshes exactly as it did, and an unpainted panel still fetches.
    if (painted && histCacheFresh(cachedAt)) {
      try { window.BP_histSkips = (window.BP_histSkips || 0) + 1; } catch (eSk) {}   // j69 seam
      return;
    }
    if (!painted) { panel.innerHTML = ''; panel.appendChild(el('div', 'p-detail-note', 'Loading…')); }
    // HISTORY P0 (Phil 2026-08-14, display lane item 0): this was a RAW single-attempt fetch — one
    // Apps Script hiccup and the panel read "Could not load history" with no retry, which is the
    // failure Phil and an athlete both hit. fetchJson retries twice and classes server vs offline; the
    // load-time stamp feeds the 2-second budget check (measured, never guessed).
    var tH0 = Date.now();
    fetchJson(readUrl() + '?action=history&athlete=' + encodeURIComponent(athlete) +
          '&token=' + encodeURIComponent(token) + '&exercise=' + encodeURIComponent(x.exercise))
      .then(function (d) {
        try { window.BP_lastHistMs = Date.now() - tH0; } catch (eT) {}
        if (d && (d.error === 'server' || d.error === 'offline')) {
          if (painted) return;   // the cached render stands; the athlete lost nothing
          panel.innerHTML = '';
          panel.appendChild(el('div', 'p-detail-note', d.error === 'server' ? SERVER_HICCUP : 'Offline — reconnect to see history.'));
          // R674 (L187's profile half, 2026-08-28): the note says "Tap again." but _loaded was set
          // before the fetch and never reset, so no tap ever refetched — one transient hiccup killed
          // this exercise's detail until a full profile reload. Failure-without-paint re-arms the row.
          panel._loaded = false;
          return;
        }
        var freshStr = null; try { freshStr = JSON.stringify(d); } catch (eS) {}
        try { if (freshStr) localStorage.setItem(hkey, JSON.stringify({ at: Date.now(), data: d })); }
        catch (eW) {
          // quota: shed only OUR history entries, then try once more — never touch other keys
          try {
            for (var iH = localStorage.length - 1; iH >= 0; iH--) {
              var kH = localStorage.key(iH);
              if (kH && kH.indexOf('bp_hist_') === 0) localStorage.removeItem(kH);
            }
            if (freshStr) localStorage.setItem(hkey, JSON.stringify({ at: Date.now(), data: d }));
          } catch (eW2) {}
        }
        if (painted && (panel._touched || (freshStr && freshStr === cachedStr))) return;   // untouched-only repaint; identical payload repaints nothing
        renderPayload(d);
      })
      .catch(function () {
        if (painted) return;
        panel.innerHTML = ''; panel.appendChild(el('div', 'p-detail-note', 'Could not load history.'));
        panel._loaded = false;   // R674: same law as the server branch — a failed panel re-arms
      });
  }


  // A month of one lift, drawn small. Deliberately NOT a chart: no axes, no gridlines, no legend —
  // those are for reading values, and the values are listed right underneath. This answers one
  // question at a glance, "am I going up?", and shows how many times they showed up to do it.
  function sparkline(pts, unit) {
    // PAD has to clear the endpoint dot AND its halo stroke, or the last point - the one that matters
    // most - bleeds over the card's rounded edge. It did, on every loaded lift, in the first render.
    var W = 300, H = 52, PAD = 10;
    var vs = pts.map(function (p) { return p.v; });
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    // A flat month is real and must not render as a wandering line: give it a band so it draws level.
    if (hi - lo < 0.0001) { hi = lo + 1; lo = lo - 1; }
    var n = pts.length;
    var xy = pts.map(function (p, i) {
      return [PAD + (n === 1 ? 0 : (i * (W - PAD * 2) / (n - 1))),
              H - PAD - ((p.v - lo) / (hi - lo)) * (H - PAD * 2)];
    });
    var d = xy.map(function (c, i) { return (i ? 'L' : 'M') + c[0].toFixed(1) + ' ' + c[1].toFixed(1); }).join(' ');
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'spark'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
    function add(tag, attrs) {
      var e = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
      svg.appendChild(e); return e;
    }
    add('path', { class: 'spark-area', d: d + ' L' + xy[n - 1][0].toFixed(1) + ' ' + H + ' L' + xy[0][0].toFixed(1) + ' ' + H + ' Z' });
    add('path', { class: 'spark-line', d: d });
    // Every session is a dot: the repetition IS the message. The last one is emphasised because that
    // is where they are now.
    xy.forEach(function (c, i) {
      add('circle', { class: i === n - 1 ? 'spark-dot spark-now' : 'spark-dot', cx: c[0].toFixed(1), cy: c[1].toFixed(1), r: i === n - 1 ? 3.6 : 2 });
    });
    var wrap = el('div', 'spark-wrap');
    wrap.appendChild(svg);
    // NAME THE UNIT. "up 17.5" on a deadlift card is estimated-1RM pounds, and unlabelled it could be
    // pounds, reps or percent - the same class of unlabelled number the goal columns got wrong.
    var up = Math.round((vs[n - 1] - vs[0]) * 10) / 10;
    var u = /lb/.test(String(unit || '')) ? ' lb' : (up === 1 ? ' rep' : ' reps');
    wrap.appendChild(el('div', 'spark-cap',
      n + ' session' + (n === 1 ? '' : 's') + ' this month' + (up > 0 ? ' · up ' + up + u : '')));
    return wrap;
  }

  // A LARGER, labelled 1RM chart for the tap-open detail (Everfit-style): area fill, dots, the latest
  // value called out, and a date span + total gain caption. The point is progress you can't miss.
  function bigChart(pts, unit, metric, opts) {
    opts = opts || {};
    // C5: '' means a computed volume with no honest raw unit — print the number bare.
    var u = unit === 'lb' ? ' lb' : (/rep/i.test(String(unit || '')) ? ' reps' : '');
    var vs = pts.map(function (p) { return p.v; });
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    if (hi === lo) hi = lo + 1;
    var W = 300, H = 150, PADX = 12, PADT = 24, PADB = 30, n = pts.length, NS = 'http://www.w3.org/2000/svg';
    var xy = pts.map(function (p, i) {
      return [PADX + (n === 1 ? 0 : (i * (W - PADX * 2) / (n - 1))), (H - PADB) - ((p.v - lo) / (hi - lo)) * (H - PADT - PADB)];
    });
    var d = xy.map(function (c, i) { return (i ? 'L' : 'M') + c[0].toFixed(1) + ' ' + c[1].toFixed(1); }).join(' ');
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'bigchart'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    function add(tag, attrs, txt) { var e = document.createElementNS(NS, tag); Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); if (txt != null) e.textContent = txt; svg.appendChild(e); return e; }
    add('path', { class: 'bc-area', d: d + ' L' + xy[n - 1][0].toFixed(1) + ' ' + (H - PADB) + ' L' + xy[0][0].toFixed(1) + ' ' + (H - PADB) + ' Z' });
    add('path', { class: 'bc-line', d: d });
    xy.forEach(function (c, i) {
      var p = pts[i];
      // C18f/C21: the graph carries NO record glyphs — the star belongs to a set row and the shade
      // to a session card; the graph is a clean line whose points decompose by tap.
      add('circle', { class: i === n - 1 ? 'bc-dot bc-now' : 'bc-dot', cx: c[0].toFixed(1), cy: c[1].toFixed(1), r: i === n - 1 ? 4 : 2.6 });
      if (p.lbl && (n <= 6 || i === 0 || i === n - 1 || i % 2 === (n - 1) % 2)) add('text', { class: 'bc-xlbl', x: c[0].toFixed(1), y: (H - 4).toFixed(1), 'text-anchor': 'middle' }, p.lbl);
      // EVERY point is tappable (spec: no number that can't be decomposed) — a wide invisible hit
      // target over each dot, because a 2.6px circle is not a tap target on a phone.
      if (opts.onTap) {
        var hit = add('circle', { class: 'bc-hit', cx: c[0].toFixed(1), cy: c[1].toFixed(1), r: 13, fill: 'transparent' });
        (function (idx) { hit.addEventListener('click', function () { opts.onTap(idx); }); })(i);
      }
    });
    add('text', { class: 'bc-val', x: (xy[n - 1][0] > W - 46 ? xy[n - 1][0] - 6 : xy[n - 1][0] + 6).toFixed(1),
      y: Math.max(13, xy[n - 1][1] - 7).toFixed(1), 'text-anchor': xy[n - 1][0] > W - 46 ? 'end' : 'start' }, vs[n - 1] + u);
    var wrap = el('div', 'bc-wrap'); wrap.appendChild(svg);
    // C18c/d: NO caption — dates live on the axis; the line shows its own direction.
    if (metric) wrap.appendChild(el('div', 'bc-cap', metric));
    return wrap;
  }

  // ---- the LADDER: six training qualities as filled rungs ----
  // Phil 2026-07-28 replaced the radar with this: "the radar is not granular enough to show anything
  // because there are only nine options... people can't really identify if they're really that much
  // better in one area versus another." A radar plots each quality at one of 9 discrete rungs — two
  // athletes both on rung 4 draw the same shape. The ladder fills to the WEAKEST lift's exact position
  // (rung + how far it has climbed toward the next, the existing clearance math), so a bar at 4.1 and a
  // bar at 4.9 read differently. The label shown is that weakest lift's level, because a quality's
  // level is the MINIMUM of its member lifts — never an average (S20 spec, the rule that matters most).
  //
  // The six labels + their order are FIXED and spelled out (LE/UE is coach shorthand no athlete has
  // seen); the mapping to Workbook tier classes is the server's (_tierCategory_), read not hardcoded.
  // Conditioning qualities slot in later by adding to this list — no layout change.
  var LADDER_ORDER = [
    { key: 'Upper Body Max',            label: 'Upper body max strength' },
    { key: 'Lower Body Max',            label: 'Lower body max strength' },
    { key: 'Upper Body Relative',       label: 'Upper body relative strength' },
    { key: 'Lower Body Relative',       label: 'Lower body relative strength' },
    { key: 'Upper Body Str Endurance',  label: 'Upper body strength endurance' },
    { key: 'Lower Body Str Endurance',  label: 'Lower body strength endurance' }
  ];
  // TAP A BAR -> that quality's lifts (S20 drill-down, Phil 2026-07-28). The bars ARE the navigation:
  // tapping one opens its lifts inline (weakest first, badged "sets your level"), replacing the old flat
  // all-exercises scroll. `byQuality` is { qualityKey: [lift rows, weakest-first] }.
  function ladderCard(cats, byQuality) {
    var byKey = {};
    (cats || []).forEach(function (c) { byKey[c.category] = c; });
    // The ceiling is DATA (server sends orderMax = the highest rung Level Standards define). Hardcoding 9
    // meant an advanced kid pegged near full and extending the sheet would silently overflow the bar; now
    // the bars rescale the moment Phil adds level-4 rungs. Round to a multiple of 3 so every level is a
    // whole block of three steps.
    var OM = 9;
    (cats || []).forEach(function (c) { if (c && c.orderMax) OM = Math.max(OM, Number(c.orderMax)); });
    OM = Math.max(3, Math.round(OM / 3) * 3);
    var card = el('div', 'ladder');
    // R027/I3 (Phil 2026-08-16): title only — the worst-first explainer is dropped; the bars are
    // already ordered worst-first and the ▾ chevron carries the tap affordance.
    card.appendChild(el('div', 'ladder-h', 'Where you stand'));
    var panels = [];
    // WORST FIRST (B7, approved mock): iterate qualities by their level ascending — the weakest
    // quality is the headline. LADDER_ORDER was a fixed display order; it survives only as the
    // tie-break and the no-data tail.
    var ORD = LADDER_ORDER.slice().sort(function (qa, qb) {
      var ca = byKey[qa.key], cb = byKey[qb.key];
      var la = ca ? parseFloat(ca.low != null ? ca.low : ca.span) : NaN, lb = cb ? parseFloat(cb.low != null ? cb.low : cb.span) : NaN;
      if (isNaN(la) && isNaN(lb)) return 0; if (isNaN(la)) return 1; if (isNaN(lb)) return -1;
      return la - lb;
    });
    ORD.forEach(function (q) {
      var c = byKey[q.key];
      var lifts = (byQuality && byQuality[q.key]) || [];
      var tappable = lifts.length > 0;
      var row = el('div', 'ldr-row' + (c ? '' : ' empty') + (tappable ? ' opens' : ''));
      // label (two lines: "Upper body" / "max strength" — fits a 390px phone without shrinking type)
      var lab = el('div', 'ldr-lab');
      var m = q.label.match(/^(upper body|lower body)\s+(.*)$/i);
      if (m) { lab.appendChild(el('span', 'ldr-lab-1', m[1])); lab.appendChild(el('span', 'ldr-lab-2', m[2])); }
      else { lab.appendChild(el('span', 'ldr-lab-2', q.label)); }
      row.appendChild(lab);
      // the track: OM rung ticks, continuous fill to the weakest lift's exact rung+fraction
      var track = el('div', 'ldr-track');
      for (var i = 1; i < OM; i++) {
        var tk = el('div', 'ldr-tick' + (i % 3 === 0 ? ' block' : ''));   // heavier at each level boundary
        tk.style.left = (i / OM * 100) + '%'; track.appendChild(tk);
      }
      if (c) {
        var pos = c.maxed && c.n === c.maxed ? OM : Math.min(OM, (Number(c.order) || 0) + (Number(c.frac) || 0));
        var fill = el('div', 'ldr-fill'); fill.style.width = (pos / OM * 100) + '%';
        track.appendChild(fill);
      }
      row.appendChild(track);
      // the level badge (the weakest lift's level) + a chevron when the bar opens lifts
      var badge = el('div', 'ldr-badge', c ? ('L' + c.low) : '—');
      if (tappable) badge.appendChild(el('span', 'ldr-chev', '▾'));
      row.appendChild(badge);
      card.appendChild(row);
      if (tappable) {
        var panel = el('div', 'ldr-drill'); panel.hidden = true;
        // C31/C40: the drill-down shows the column C parent + level per lift via the ONE row
        // component — same row, same tap, same detail page as Strongest/Needs. The leveling clocks
        // moved to their OWN section below Tell Coach (C42) — no clock renders in any drill-down.
        // R661 item 4 (Phil 2026-08-28): drill rows carry NO bars (category bars are the only bars)
        // and every exercise opens ALREADY EXPANDED to its line graph the moment the category opens.
        var drillWraps = [];
        lifts.forEach(function (lift, i) {
          var pr2 = profileRow(lift, { drill: true });
          if (i === 0) pr2.insertBefore(el('div', 'pc-sets', 'sets your level'), pr2.firstChild);   // weakest = the floor
          panel.appendChild(pr2); drillWraps.push(pr2);
        });
        card.appendChild(panel);
        panels.push({ row: row, panel: panel });
        row.setAttribute('role', 'button'); row.setAttribute('tabindex', '0'); row.setAttribute('aria-expanded', 'false');
        var toggle = function () {
          var willOpen = panel.hidden;
          panels.forEach(function (p) { p.panel.hidden = true; p.row.classList.remove('open'); p.row.setAttribute('aria-expanded', 'false'); });
          if (willOpen) {
            panel.hidden = false; row.classList.add('open'); row.setAttribute('aria-expanded', 'true');
            // R661 item 4: exercises open already expanded to their graphs (lazy — only on open)
            drillWraps.forEach(function (w) { if (w._openDetail) w._openDetail(); });
            
          }
        };
        row.addEventListener('click', toggle);
        row.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
      }
    });
    return card;
  }

  // L137 LEVELING CLOCK, athlete side. Two derived clocks — one per side (LE/UE) — printed in the
  // SAME English the coach reads in Coach View, verbatim from the server's `english` field. Nothing
  // here is served: the clock is a read on where the athlete sits in the promotion cycle, and the
  // lifetime round_id that drives it internally NEVER reaches this screen (board D1: `an athlete-R4`
  // leaking into a coach surface was the defect this law closes — the same leak on the kid's screen
  // would be worse). A side with no closed round prints its own sentence from the server, so the
  // card never invents a state. Empty payload -> no card at all, not an empty shell.
  function clockCard(clocks) {
    var rows = (clocks || []).filter(function (c) { return c && c.english; });
    if (!rows.length) return null;
    var card = el('div', 'p-clk');
    card.appendChild(el('div', 'p-clk-h', 'Leveling clock'));
    rows.forEach(function (c) {
      var r = el('div', 'p-clk-r');
      // RULING 3b (Phil 2026-08-14): FULL WORDS on the athlete card — a kid has no glossary for
      // "LE"/"UE". Coach View keeps the shorthand; the payload's `side` code maps here, and the
      // server's english line is the fallback for a payload without one.
      var side = c.side === 'LE' ? 'Lower body' : c.side === 'UE' ? 'Upper body' : c.side;
      // R360 (Phil 2026-08-18): this rebuild preferred round/of/level over the server's english, so
      // a topped side printed "Round 4 of 3" — the tick lawfully outruns the window when no minus
      // can fire at the ladder top. At a top (or any round>of state) the server's english IS the
      // honest line ("top of the ladder (3.3)"); shorthand still maps to full words per ruling 3b.
      var line = (!c.at_top && side && c.round != null && c.of != null && c.level != null && Number(c.round) <= Number(c.of))
        ? side + ': Round ' + c.round + ' of ' + c.of + ' at ' + c.level
        : (c.english ? String(c.english).replace(/^LE:/, 'Lower body:').replace(/^UE:/, 'Upper body:') : c.english);
      r.appendChild(el('div', 'p-clk-v', line));
      // THE MINUS COPY WAS FALSE AS OF L172 (Phil 2026-08-15: "the profile's minus tooltip says
      // 'nothing in your program changes' — WRONG since L172: the minus serves the next rung's
      // schemes"). It was true under L137, which L172 overturned: a promote-with-minus IS a real
      // served level and the whole hinge group serves the next sub-level's schemes AND loads.
      // A copy line that contradicts the law is worse than no line — it teaches the athlete to
      // distrust the number. Behind an icon, per Phil's 2026-08-14 ruling for the volume formula
      // ("an information icon you click if you want to see it") — same `p-info` control, no new
      // vocabulary. The eye glyph was his earlier pick; REVERSED by Phil 2026-08-17 ("I meant the
      // letter I... just like we have on the weekly volume") — one icon vocabulary, the circled i.
      if (c.minus) {
        var mrow = el('div', 'p-clk-inforow');
        var mb = el('button', 'p-info'); mb.type = 'button'; mb.textContent = 'ⓘ';
        mb.title = 'What the “−” means';
        var mnote = el('div', 'p-clk-n', 'the “−” means the clock moved you up before you cleared it — ' +
          'your program does move: this region now serves the next sub-level’s schemes and loads.');
        mnote.hidden = true;
        mb.addEventListener('click', function () { mnote.hidden = !mnote.hidden; });
        mrow.appendChild(mb);
        r.appendChild(mrow);
        r.appendChild(mnote);
      }
      card.appendChild(r);
    });
    return card;
  }

  // PROFILE V2 CARDS (the mock Phil approved 2026-08-14 — B7 + S20 + D-P2 + ruling 4). Each card
  // fail-softs to nothing when its payload block is absent (an old cached payload must still render).
  function volumeCard(roundsIn, wksIn) {
    // BY COMPLETED ROUND, NOT CALENDAR WEEK (Phil 2026-08-17: a week slices a round arbitrarily, so
    // one round split across two weeks graphed as a collapse — "I have a hard time believing an athlete's
    // went down"). An unfinished round does not plot at all. Weeks remain ONLY as the fail-soft for
    // a stale cached payload without volume_rounds.
    var byRound = !!(roundsIn && roundsIn.length);
    var wks;
    if (byRound) {
      wks = roundsIn.filter(function (w) { return w && w.lb != null; });
    } else {
      wks = (wksIn || []).filter(function (w) { return w && w.wk; });
      // AXIS = THE DATA'S OWN SPAN (Phil 2026-08-14): 12 weeks only when 12 weeks exist — a 3-week
      // athlete gets a 3-week axis starting at their first data, not 9 weeks of flatline preamble.
      var first = -1; wks.forEach(function (w, i) { if (first < 0 && w.lb > 0) first = i; });
      if (first > 0) wks = wks.slice(first);
    }
    if (!wks.length || !wks.some(function (w) { return w.lb > 0; })) return null;
    var c = el('div', 'p-ai');
    c.appendChild(el('div', 'p-ai-h', byRound
      ? 'Volume — last ' + wks.length + ' completed round' + (wks.length === 1 ? '' : 's')
      : 'Weekly volume — last ' + wks.length + ' week' + (wks.length === 1 ? '' : 's')));
    var W = 360, H = 120, PAD = 10;
    // Y AXIS = THE DATA'S OWN SPAN TOO (R021, Phil 08-16: "Y scale is wrong" — extends his own
    // 08-14 X-axis ruling above). Zero-anchored Y left the line floating over a dead zone (his data
    // never dips below ~2/3 of max) with ONE unreadable label. Floor/ceil to whole thousands, label
    // BOTH ends. A real zero week keeps the floor at 0 — low points are real feedback, never smoothed.
    var dmax = Math.max.apply(null, wks.map(function (w) { return w.lb; }));
    var dmin = Math.min.apply(null, wks.map(function (w) { return w.lb; }));
    var min = Math.max(0, Math.floor(dmin / 1000) * 1000);
    var max = Math.ceil(dmax / 1000) * 1000; if (max <= min) max = min + 1000;
    var bestI = 0; wks.forEach(function (w, i) { if (w.lb > wks[bestI].lb) bestI = i; });
    function xy(i, lb) { var x = PAD + i * ((W - 2 * PAD) / Math.max(1, wks.length - 1));
      var y = H - 14 - (max > min ? ((lb - min) / (max - min)) * (H - 34) : 0); return [Math.round(x), Math.round(y)]; }
    var pts = wks.map(function (w, i) { return xy(i, w.lb).join(','); }).join(' ');
    var bp = xy(bestI, wks[bestI].lb);
    var svgNS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('width', '100%'); svg.setAttribute('height', H);
    function sEl(tag, at, txt) { var n = document.createElementNS(svgNS, tag); Object.keys(at).forEach(function (k) { n.setAttribute(k, at[k]); }); if (txt) n.textContent = txt; return n; }
    svg.appendChild(sEl('polyline', { points: pts, fill: 'none', stroke: '#2e6bd6', 'stroke-width': 2.2 }));
    // R331 (Phil 2026-08-18): a DOT at every point with ITS OWN NUMBER — "I don't need a y-axis
    // listing of the numbers. You can take those off for everybody. Just put what the number is."
    // The best point keeps its green; the axis end-labels are gone.
    wks.forEach(function (w, i) {
      var p2 = xy(i, w.lb);
      svg.appendChild(sEl('circle', { cx: p2[0], cy: p2[1], r: 3.5, fill: i === bestI ? '#0a7d4f' : '#2e6bd6' }));
      var anch2 = p2[0] > W - 34 ? 'end' : (p2[0] < 34 ? 'start' : 'middle');
      var lbl = w.lb >= 1000 ? (Math.round(w.lb / 100) / 10) + 'k' : String(Math.round(w.lb));
      svg.appendChild(sEl('text', { x: p2[0], y: Math.max(10, p2[1] - 8), 'text-anchor': anch2, 'font-size': 9,
        'font-weight': i === bestI ? 700 : 400, fill: i === bestI ? '#0a7d4f' : '#5b7290' }, lbl + ' lb'));
    });
    // R022: a round that closed SHORT says so at its own point — "2 of 3" = sessions logged of
    // planned. Full rounds stay silent (#5); this is why a dip dips, not decoration.
    if (byRound) wks.forEach(function (w, i) {
      if (!(w.p > 0 && w.w < w.p)) return;
      var lp = xy(i, w.lb);
      var anch = lp[0] > W - 30 ? 'end' : (lp[0] < 30 ? 'start' : 'middle');
      svg.appendChild(sEl('text', { x: lp[0], y: Math.min(H - 4, lp[1] + 16), 'text-anchor': anch, 'font-size': 9, fill: '#b0763a' }, w.w + ' of ' + w.p));
    });
    c.appendChild(svg);
    // The formula hides behind an ⓘ (Phil 2026-08-14: "shouldn't be written out — an information
    // icon you click if you want to see it").
    var infoRow = el('div', 'p-vol-inforow');
    var ib = el('button', 'p-info'); ib.type = 'button'; ib.textContent = 'ⓘ'; ib.title = 'How volume is counted';
    var foot = el('div', 'p-vol-foot', 'Volume = your work sets’ load × reps, summed — warm-up sets never count (R1109, Phil 2026-09-17). Dumbbell (per-hand) lifts count ×2 — both hands work.');
    foot.hidden = true;
    ib.addEventListener('click', function () { foot.hidden = !foot.hidden; });
    infoRow.appendChild(ib);
    c.appendChild(infoRow);
    c.appendChild(foot);
    // Milo on two lines, Phil's phrasing (2026-08-14).
    var milo = el('div', 'p-milo');
    milo.appendChild(el('div', '', 'Add a little every week.'));
    milo.appendChild(el('div', '', 'Milo carried the calf every day — one day it was a bull.'));
    c.appendChild(milo);
    return c;
  }
  // ONE LAW, ONE PREDICATE (L207) — "which lift is strongest" is answered HERE and nowhere else.
  // The server asked the same question with a DIFFERENT rule (level alone) until 2026-08-17, and the
  // two agreed on every athlete we happened to look at, which is why it survived. They part company
  // the instant a non-maxed 3.3 meets a maxed 3.1. Phil's rule for a conflict: the newer one is
  // right — this one, from Profile V2 (2026-08-14) — and it is also the correct reading, since top
  // of the ladder beats a higher unfinished rung. `apps-script/LoggerApi.gs` declares this function
  // byte-identically; `qa/harness/bestlift-parity.mjs` extracts BOTH and reds if they ever differ.
  function _bestLiftCmp_(a, b) {
    if (!!b.maxed !== !!a.maxed) return b.maxed ? 1 : -1;
    var d = (parseFloat(b.level) || 0) - (parseFloat(a.level) || 0); if (d) return d;
    return (b.progress || 0) - (a.progress || 0);
  }
  function topCards(list) {
    var lev = list.filter(function (x) { return x.level != null; });
    if (!lev.length) return [];
    var best = lev.slice().sort(_bestLiftCmp_).slice(0, 3);
    var needs = lev.filter(function (x) { return !x.maxed; }).sort(function (a, b) {
      var d = (parseFloat(a.level) || 9) - (parseFloat(b.level) || 9); if (d) return d;
      return (a.progress || 0) - (b.progress || 0); }).slice(0, 3);
    function row(x, right) { var r = el('div', 'p-pt'); r.appendChild(el('span', 'p-pt-k', x.name + (x.variant ? ' · ' + x.variant : '')));
      var b = el('span', 'p-pt-b'); b.appendChild(el('span', 'p-pt-v', right)); r.appendChild(b); return r; }
    var out = [];
    var cB = el('div', 'p-ai'); cB.appendChild(el('div', 'p-ai-h', 'Strongest right now'));
    // Levels are new vocabulary — each level carries the REAL set that earned it (Phil 2026-08-14).
    best.forEach(function (x) {
      var did = x.best_pair ? (x.best_pair.load != null ? ' · ' + x.best_pair.load + ' lb × ' + x.best_pair.reps : ' · ' + x.best_pair.reps + ' reps') : '';
      // L242: non-hinge rows carry the real set only — the level is hinge vocabulary.
      cB.appendChild(row(x, x.hinge === false ? (did ? did.slice(3) : '—')
                                              : (x.maxed ? 'top of its ladder' : 'L' + x.level) + did));
    });
    out.push(cB);
    if (needs.length) {
      var cN = el('div', 'p-ai'); cN.appendChild(el('div', 'p-ai-h', 'Biggest needs'));
      // THE PASS STANDARD, NEVER AN INVENTED RUNG (Phil 2026-08-14: "Cossack 1 lb to 1.4 — there is
      // no 1.4"). The old text computed next-level by +0.1 arithmetic, which fabricates rungs the
      // ladder doesn't have (x.3 + 0.1 = x.4 instead of the next whole level). The line now states
      // the CURRENT rung's own pass requirement — weight × reps out of the level — read from goal,
      // which came from the Level Standards cell. No arithmetic, no invented labels.
      // R023: a rung on a DIFFERENT variant names that variant (verbatim Level Standards col D) —
      // "pass 2.1: 6 reps — Roller Leg Curl - 2 Leg up, 1 Leg back", never a bare rep count that
      // reads as the variant the athlete already does. The server only sends goal.variant when it
      // differs from the athlete's current one, so the common case stays one clean line (#5).
      needs.forEach(function (x) {
        var gv = (x.goal && x.goal.variant) ? ' — ' + x.goal.variant : '';
        // L242: a non-hinge need states its GOAL without a level label.
        var lbl = (x.hinge === false) ? 'goal: ' : ('pass ' + x.level + ': ');
        var gap = (x.goal) ? (lbl + (x.goal.load != null ? x.goal.load + ' lb × ' + x.goal.reps : x.goal.reps + ' reps') + gv)
                           : (x.hinge === false ? '—' : 'L' + x.level);
        cN.appendChild(row(x, gap)); });
      var up = lev.filter(function (x) { return !x.maxed && x.to_go > 0; }).sort(function (a, b) { return (b.progress || 0) - (a.progress || 0); })[0];
      if (up && up.goal) cN.appendChild(row(up, (up.hinge === false ? 'next goal: ' : 'next level up: ') + (up.goal.load != null ? up.goal.load + ' lb × ' + up.goal.reps + ' needed' : up.goal.reps + ' reps needed') + (up.goal.variant ? ' — ' + up.goal.variant : '')));
      out.push(cN);
    }
    return out;
  }
  // R412 (Phil's ruling, executed 2026-08-24): 'Recent wins' is DELETED — it contradicted the
  // R109 feed and the recency law says the deletion wins. The PR star on the tonnage graph and the
  // finish-screen highlight are the wins surfaces; payload.wins is no longer read by anything.
  // R639 BLOCKS REBUILD (Phil's spec, design/PROFILE-SPEC-R639.md): FOUR blocks, top to bottom,
  // NOTHING else — 0 Tell Coach · 1 Where You Stand · 2 Strongest Right Now · 3 Biggest Needs.
  // Blocks 1-3 are ONE component (profileRow) sorted three ways over the same data: same row, same
  // numbers, same click target, same detail page — built as three components they would disagree,
  // which is the defect class the rebuild exists to kill. DELETED: the aggregate volume graph and
  // Recent Wins ("the graphs are the wins"); no aggregate number anywhere; the quality-ladder bars
  // and the standalone clock card fold away — each region header now carries its own clock line.
  // Row format (D6): VARIANT — L<level>, variant only, never the parent, never both.
  // "2.2" -> rung order 5. The ladder vocabulary is 3 sub-levels per level, so the mapping is
  // arithmetic — the same one the server's _levelOrder_ applies (rule 16: derived, not re-invented).
  function levelOrderOf(lv) {
    var m = String(lv == null ? '' : lv).match(/^(\d+)\.(\d)/);
    return m ? (Number(m[1]) - 1) * 3 + Number(m[2]) : null;
  }
  function profileRow(x, opts) {
    var wrap = el('div', 'p-rowwrap');
    var row = el('button', 'p-row'); row.type = 'button';
    var l1 = el('div', 'p-row-1');
    // C40: the first layer is the Level Standards COLUMN C PARENT, sheet-spelled — x.exercise IS
    // that string verbatim (the band match is exact and case-sensitive), so a laddered row renders
    // it as-is; the live variant is one tap in (the detail's dropdown title). Non-laddered rows
    // have no column C parent and keep their own display name (C32b dash strip stays there).
    var ladRow = x.level != null && x.level !== '';
    l1.appendChild(el('span', 'p-row-n', ladRow ? String(x.exercise || x.name)
                                                : String(titleName(x.variant || x.name)).replace(/^\s*-\s*/, '')));
    // C38: every laddered row carries its OWN ladder bar — the Where You Stand track one level down.
    // Scale = this exercise's full ladder (top_level, never an assumed 9); ticks per rung, heavier at
    // level boundaries; fill = rung + clearance fraction, the same math the category bars use.
    // R661 item 4 (Phil 2026-08-28): "Bars exist at category level only — never inside the drill,
    // so category-bars and exercise-bars can't be confused." A drill row renders NO bar; the C38
    // bars on Strongest/Needs stand (his sentence scopes the drill). Reversing line: drop `!drill`.
    var drill = !!(opts && opts.drill);
    var ordR = levelOrderOf(x.level);
    if (ordR != null && !drill) {
      var topR = levelOrderOf(x.top_level); if (topR == null || topR < ordR) topR = Math.max(ordR, 9);
      var trk = el('div', 'p-row-track');
      for (var ti = 1; ti < topR; ti++) {
        var tk2 = el('div', 'p-row-tick' + (ti % 3 === 0 ? ' block' : ''));
        tk2.style.left = (ti / topR * 100) + '%'; trk.appendChild(tk2);
      }
      var posR = x.maxed ? topR : Math.min(topR, ordR + (Number(x.progress) || 0));
      var fl = el('div', 'p-row-fill'); fl.style.width = (posR / topR * 100) + '%';
      trk.appendChild(fl);
      l1.classList.add('bar');
      l1.appendChild(trk);
    }
    if (x.level != null && x.level !== '') {
      var bd = el('span', 'p-row-l', 'L' + x.level);
      bd.appendChild(el('span', 'p-row-chev', '▾'));
      l1.appendChild(bd);
    } else {
      l1.appendChild(el('span', 'p-row-chev', '▾'));
    }
    row.appendChild(l1);
    // BIGGEST NEEDS rows carry the target in ONE format, every row — "goal:" and nothing else.
    if (opts && opts.goal && x.goal && (x.goal.load != null || x.goal.reps != null)) {
      row.appendChild(el('div', 'p-row-goal', x.goal.load != null
        ? 'goal: ' + x.goal.load + ' lb × ' + x.goal.reps
        : 'goal: ' + x.goal.reps + ' reps'));
    }
    var det = el('div', 'p-detail'); det.style.display = 'none'; det._loaded = false;
    row.addEventListener('click', function () {
      var open = det.style.display !== 'none';
      det.style.display = open ? 'none' : 'block';
      if (!open && !det._loaded) { det._loaded = true; loadProfileDetail(x, det); }
    });
    // R661 item 4: inside the category drill an exercise opens ALREADY EXPANDED to its line graph
    // (session lists stay collapsed — the detail's own default). The drill calls this on category
    // open, so nothing fetches for categories never opened; item 1's cache makes re-opens instant.
    wrap._openDetail = function () {
      if (det.style.display !== 'none') return;
      det.style.display = 'block';
      if (!det._loaded) { det._loaded = true; loadProfileDetail(x, det); }
    };
    wrap.appendChild(row); wrap.appendChild(det);
    return wrap;
  }
  function renderProfile(list, summary, categories, clocks, payload) {
    SESSION = null; app.innerHTML = '';
    meta.textContent = athlete + ' · your progress';
    if (!list.length) { app.appendChild(el('p', 'empty', 'No exercises yet.')); return; }

    // ── 0. TELL COACH — it writes to the coach, so it leads (R085; spec block 0). F53: gone once the nav's screen holds it.
    if (!(F53_PROFILE_NO_TELL && F52_TELL_SCREEN)) {
    var tc = el('div', 'tellcoach');
    tc.appendChild(el('div', 'p-block-h', 'Tell coach'));
    var tcRow = el('div', 'tc-row');
    // `quiet` (R884, j46 2026-09-08): a note sent BEHIND another message keeps that message on the screen —
    // the refused rebuild's "nothing was changed" was being replaced by "Sent to coach 👍" a few ms later,
    // so the athlete never read that nothing changed.
    function tcSend(kind, detail, quiet) {
      fetch(bpTagRead(cfg.WEBAPP_URL + '?action=report&athlete=' + encodeURIComponent(athlete) +
            '&token=' + encodeURIComponent(token) + '&kind=' + kind + '&detail=' + encodeURIComponent(detail)))   // R1724: the athlete's own tap — `quiet` suppresses the message, never the wait
        .then(function (r) { return r.json(); })
        .then(function (d) { if (d && d.ok) { if (!quiet) show('Sent to coach 👍'); } else show('Could not send — try again'); })
        .catch(function () { show('Offline — try again when connected'); });
    }
    var tb1 = el('button', 'tc-btn', '🚑 New pain or injury'); tb1.type = 'button';
    tb1.addEventListener('click', function () {
      var w = window.prompt('Where does it hurt? (e.g. left knee)');
      if (w && w.trim()) tcSend('injury', w.trim());
    });
    var tb2 = el('button', 'tc-btn', '📅 Fewer days this week'); tb2.type = 'button';
    tb2.addEventListener('click', function () {
      // R884 LIFE HAPPENS (Phil's ruled L319 exception — the athlete's own tap is the human word):
      // this used to only send a note; it now REBUILDS the rest of the round at the new count on
      // the server's judged path (done sessions untouched; a refused rebuild changes nothing and
      // says so). Same prompt idiom as the rest of Tell Coach; the confirm carries Phil's own
      // sheet wording.
      var n = window.prompt(D353_HONEST_TEXT ? DAYS_Q : DAYS_Q + ' (0 ends this round early)');
      if (n == null || n.trim() === '') return;
      var nd = parseInt(n.trim(), 10);
      if (isNaN(nd) || nd < 0 || nd > 6) { show('Enter a number of days, 0-6.'); return; }
      if (!window.confirm(daysAsk(nd))) return;
      show(DAYS_BUSY);
      try { _writeEpochBump_('lifehappens'); } catch (eEb3) {}   // R1636: this re-lays the week — no read opened before it may be joined after it
      fetch(cfg.WEBAPP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: daysBody(athlete, token, nd) })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.ok) { show(DAYS_DONE); if (!D353_HONEST_TEXT) setTimeout(function () { try { location.reload(); } catch (e) {} }, 900); }
          else if (d && d.result && /REFUSED/.test(d.result)) { show('Could not rebuild — nothing was changed. Your coach has been told why.'); tcSend('days', 'asked for ' + nd + ' day(s); the rebuild refused', true); }
          else { show('Could not send — try again'); }
        })
        .catch(function () { show('Offline — try again when connected'); });
    });
    tcRow.appendChild(tb1); tcRow.appendChild(tb2);
    tc.appendChild(tcRow);
    app.appendChild(tc);
    }

    // ONE dataset, three sorts (+ the quality grouping the ladder bars read).
    var laddered = [], other = [];
    list.forEach(function (x) {
      if (x.level != null && x.level !== '') laddered.push(x); else other.push(x);
    });
    var lvlAsc = function (a, b) {
      var la = parseFloat(a.level), lb = parseFloat(b.level);
      if (la !== lb) return la - lb;
      return (a.progress || 0) - (b.progress || 0);
    };
    var QKEYS = ['Upper Body Max', 'Lower Body Max', 'Upper Body Relative', 'Lower Body Relative',
                 'Upper Body Str Endurance', 'Lower Body Str Endurance'];
    var byQuality = {};
    list.forEach(function (x) {
      if (x.quality && QKEYS.indexOf(x.quality) >= 0) (byQuality[x.quality] || (byQuality[x.quality] = [])).push(x);
    });
    Object.keys(byQuality).forEach(function (k) { byQuality[k].sort(lvlAsc); });

    // C32c: the minus renders as words, with the rewritten copy behind the ⓘ (the spec's LEVELING
    // CLOCK language). C42 (superseding C37's in-drill placement): the clock is per-SIDE machinery
    // (two clocks, L137) — inside any one category it reads as missing from the other two, so it is
    // its OWN section, two rows, directly below Tell Coach. The gating lift names itself in the
    // tooltip, never on the row.
    var MINUS_COPY = 'you moved up without passing yet — pass at this level and it sticks; three rounds without a pass returns you to the previous sub-level.';
    // R1569 (W-I) — ON. A13 PASS (Phil 2026-10-14 11:48), shots design/a13/r1569-phone-clock-{off,on}.png.
    // The engine half (R1569_HEADER_SERVES_THE_ROUND, deployed @1111) made a Coach View header print the rung the
    // round SERVES, with the clock's rung owed beside it. This is the SAME ruling on the kid's screen: an athlete's card
    // read "Round 1 of 3 at 3.2 · not passed yet" all round while his board served 3.1, and now reads
    // "at 3.1 · not passed yet · 3.2 next round". `header_level`/`owed_level` ride the profile payload
    // (_handleProfile_), and both reads fall back to the CLOCK's rung, so a payload cached before @1111 renders
    // exactly what it renders today (rig arm 4). Rig: qa/harness/r1569-phone-clock-row.mjs (10 arms).
    var R1569_PHONE_SERVES_THE_ROUND = true;
    function clockRowFor(c) {
      if (!c) return null;
      var sideWord = c.side === 'LE' ? 'Lower body' : c.side === 'UE' ? 'Upper body' : String(c.side || '');
      // the rung this round serves when the flag is on, else the clock's rung exactly as before
      var rung = (R1569_PHONE_SERVES_THE_ROUND && c.header_level) ? c.header_level : c.level;
      var base = (!c.at_top && c.round != null && c.of != null && rung != null && Number(c.round) <= Number(c.of))
        ? 'Round ' + c.round + ' of ' + c.of + ' at ' + String(rung).replace(/-$/, '')
        : (c.english ? String(c.english).replace(/^LE:\s*/, '').replace(/^UE:\s*/, '').replace(/-$/, '') : null);
      if (!base) return null;
      var owed = (R1569_PHONE_SERVES_THE_ROUND && c.owed_level) ? (' · ' + String(c.owed_level).replace(/-$/, '') + ' next round') : '';
      var row = el('div', 'p-clkrow');
      row.appendChild(el('span', 'p-clkrow-side', sideWord));
      row.appendChild(el('span', 'p-clkrow-txt', base + (c.minus ? ' · not passed yet' : '') + owed));
      var tip = (c.gate ? 'Gating lift: ' + c.gate + '.' : '') + (c.minus ? (c.gate ? ' ' : '') + MINUS_COPY : '');
      if (tip) {
        var mb = el('button', 'p-info'); mb.type = 'button'; mb.textContent = 'ⓘ';
        var note = el('div', 'p-clk-n', tip); note.hidden = true;
        mb.addEventListener('click', function (ev) { ev.stopPropagation(); note.hidden = !note.hidden; });
        row.appendChild(mb); row.appendChild(note);
      }
      return row;
    }
    var sum57 = payload && payload.sentences;
    if (F57_PROFILE_SENTENCES && sum57 && sum57.s1 && sum57.s2) {   // F57/F58: two sentences in place of the clock rows
      var smSec = el('section', 'p-block sum');
      smSec.appendChild(el('p', 'p-sum', String(sum57.s1)));
      smSec.appendChild(el('p', 'p-sum', String(sum57.s2)));
      app.appendChild(smSec);
    } else {
    var ckSec = el('section', 'p-block clocks');
    (clocks || []).forEach(function (c) { var r = clockRowFor(c); if (r) ckSec.appendChild(r); });
    if (ckSec.children.length) app.appendChild(ckSec);
    }
    // R1000 §6: the REGEN block under Levels — date · total · S N T D · LOW, last 10 rows + the 4-week mean (logged rows only)
    if (REGEN_ON && !D325_PROFILE_REGEN_OFF) {
      var regenSec = regenProfileBlock([], null); app.appendChild(regenSec);
      fetchJson(readUrl() + '?action=regen_status&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token))
        .then(function (st) { if (st && st.ok && regenSec.parentNode) regenSec.replaceWith(regenProfileBlock(st.history || [], st.mean4w, { stage: st.stage, logs: st.logs, next_unlock: st.next_unlock, window_mean: st.window_mean, window_n: st.window_n })); }).catch(function () {});
    }

    // ── 2. WHERE YOU STAND — the quality-ladder BARS, restored exactly (C30: they were never on
    // the delete list; unnamed is unbuilt applies to deletions too). The bars are the whole block;
    // the lift lists live one tap down (C31), clocks with them.
    var laddered2 = categories && categories.length >= 3;
    if (laddered2) {
      app.appendChild(ladderCard(categories, byQuality));
    }

    // ── 3. STRONGEST RIGHT NOW — the top of the same list.
    var strongest = laddered.slice().sort(lvlAsc).slice(-3).reverse();
    if (strongest.length) {
      var b2 = el('section', 'p-block strong');
      b2.appendChild(el('div', 'p-block-h', 'Strongest right now'));
      strongest.forEach(function (x) { b2.appendChild(profileRow(x)); });
      app.appendChild(b2);
    }

    // ── 4. BIGGEST NEEDS — the bottom of the same list, each with its goal.
    var needs = laddered.slice().sort(lvlAsc).slice(0, 3);
    if (needs.length) {
      var b3 = el('section', 'p-block needs');
      b3.appendChild(el('div', 'p-block-h', 'Biggest needs'));
      needs.forEach(function (x) { b3.appendChild(profileRow(x, { goal: true })); });
      app.appendChild(b3);
    }

    // Lifts outside the six qualities + non-laddered work — kept, never hidden (only the aggregate
    // graph and Recent Wins were ever on the delete list). Collapsed, same row, same detail.
    var inQuality = {};
    Object.keys(byQuality).forEach(function (k) { byQuality[k].forEach(function (x) { inQuality[x.exercise] = 1; }); });
    var rest = list.filter(function (x) { return !inQuality[x.exercise]; }).sort(lvlAsc);
    if (!laddered2) rest = list.slice().sort(lvlAsc);   // no bars renderable: nothing may strand
    if (rest.length) {
      var togg = el('button', 'p-more', 'Other work (' + rest.length + ') ▾'); togg.type = 'button';
      var wrap2 = el('div', 'p-rest'); wrap2.hidden = true;
      rest.forEach(function (x) { wrap2.appendChild(profileRow(x)); });
      togg.addEventListener('click', function () {
        wrap2.hidden = !wrap2.hidden;
        togg.textContent = wrap2.hidden ? 'Other work (' + rest.length + ') ▾' : 'Other work (' + rest.length + ') ▴';
      });
      app.appendChild(togg); app.appendChild(wrap2);
    }

    // F24 (Phil 2026-11-07): "Profile lists the athlete's defaults with a remove button." Behind DEFAULT_ALT_ON: the block draws
    // only when the athlete has a default; Remove blanks the cell on the athlete's own tap, and the lift serves as itself from the
    // next workout opened. A failed remove keeps the row and says so. A104 no (Phil 2026-11-17): "Put Your defaults at the very
    // bottom of Profile, under the levels." — so it sits after Other work, above only the build footer.
    if (DEFAULT_ALT_ON) {
      var dfSec = el('section', 'p-block defaults'); dfSec.hidden = true; app.appendChild(dfSec);
      fetchJson(readUrl() + '?action=defaults&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token))
        .then(function (d) { if (d && d.ok && dfSec.parentNode) defaultsBlock(dfSec, d.defaults || []); }).catch(function () {});
    }

    // R607: the build this device runs, one muted line — the debug footer survives the rebuild.
    app.appendChild(el('div', 'build-id', 'build ' + APP_BUILD));
  }

  // INSTANT OPEN. A cold session build measures 11.2s on the backend — 73% of it just reading ten
  // Sheets tabs, each costing ~600-1900ms of round-trip REGARDLESS of size. No amount of tuning the
  // build removes that. Phil raised the load time ten times: "it takes 15 to 20 seconds to load each
  // page, maybe more."
  //
  // So stop waiting for it. Paint the copy already on the phone, then replace it when the fresh one
  // lands. The athlete sees their workout immediately; the refresh is invisible.
  //
  // The one hazard is re-rendering UNDER someone mid-set, which would wipe what they had typed. So a
  // late refresh only repaints while the screen is still untouched — once a set is logged or a
  // stepper is touched, the rendered view wins and the fresh payload is only cached for next time.
  function sessCacheKey(sid) { return 'bp_sess_' + CACHE_V + '_' + athlete + '_' + sid; }
  function cacheSession(sid, session) {
    try { localStorage.setItem(sessCacheKey(sid), JSON.stringify({ at: Date.now(), session: session })); } catch (e) {}
  }
  function cachedSession(sid) {
    try { var raw = localStorage.getItem(sessCacheKey(sid)); return raw ? JSON.parse(raw).session : null; } catch (e) { return null; }
  }
  function screenTouched() {
    // "Is there in-progress work the fresh network render must not wipe?" — a logged row, or a stepper
    // the athlete actually touched. It used to test `.stepper:not(.unconfirmed)`, which a WARM-UP
    // stepper matches from birth (it never gets `.unconfirmed`). So instant-painting a cached session
    // whose first round is a warm-up (Curtsy) made this true before the athlete touched anything, and
    // the fresh render carrying the logged/done state was skipped — logged sets never re-showed as done
    // after a reload (#38). `.confirmed` is set only on a real touch.
    return !!document.querySelector('.ex-row.done') || !!document.querySelector('.stepper.confirmed');
  }

  // R631 (an athlete 2026-08-26, defect 1 — "worst defect this system has produced"): calendar → workout
  // tap → BLANK, three times, force-closed, and her phone reported NOTHING. Two stranding paths,
  // both closed here, both journey-proven (j34):
  //   1. no cached session + a HUNG backend (a freshly-deployed cold Apps Script): 'Loading…' sat
  //      forever with no timeout, no retry control, no error report — invisible to ErrorLog.
  //   2. a cached session whose render() THROWS (corrupt/interrupted cache write): the screen was
  //      cleared, the exception killed the paint, and nothing ever drew again.
  // The law: a workout tap ALWAYS ends in either the workout or an actionable retry card, and the
  // failure reports itself. Retry discards the cached copy first, so a corrupt cache self-heals.
  function showRetryCard(sessionId, msg) {
    app.innerHTML = '';
    // 'slowload', NOT 'err': journey helpers (and any future code) treat '.err' as a terminal
    // screen; this card is a live state with a pending fetch that may still repaint the workout.
    app.appendChild(el('p', 'slowload', msg));
    var b = el('button', 'retry-open', 'Try again'); b.type = 'button';
    b.addEventListener('click', function () {
      try { localStorage.removeItem(sessCacheKey(sessionId)); } catch (e) {}
      // J34A-CORRUPTRETRY (2026-10-21, j34 ARM A red on the build a kid is served since R1636
      // landed on phones 2026-10-17): R1636's read-join is a help on a FIRST tap — it hands the
      // tap the prefetch already in flight — and a TRAP on this one. A corrupt cached session
      // crashes render(), this card paints in milliseconds, the athlete taps Try again a few
      // seconds later, and the retry's read JOINS the very read that is not answering: measured
      // `joined:1, open:1` at the tap and rows=0 for the whole 45 s after it. ARM B is the control
      // in the same page — its retry lands 25 s after the hung read, past READ_JOIN_MAX_MS (20 s),
      // joins nothing and renders 20 rows. Same code, same URL, same dead network: the only
      // difference is whether the tap fell inside the join window.
      // THE LAW: a retry tap is the athlete saying THAT READ IS NOT COMING. Nothing in flight when
      // he taps it may be joined — the epoch bump is the mechanism already here for exactly that
      // (a write closes the open reads to joiners the same way). It costs at most one duplicated
      // read, and only of a read that was already failing him.
      // Reversing line: delete the `_writeEpochBump_('retry_tap')` call below.
      _writeEpochBump_('retry_tap');
      openSession(sessionId);
    });
    app.appendChild(b);
  }
  // J33-OPENFOLD: which slots and rounds stand open on the board, by place; and the same places opened on the board built over it.
  function openFolds() {
    var f = { slots: [], rounds: [], ns: 0, nr: 0 };
    try {
      ['slot', 'round'].forEach(function (k) {
        var all = app.querySelectorAll('.' + k); f[k === 'slot' ? 'ns' : 'nr'] = all.length;
        Array.prototype.forEach.call(all, function (n, i) { if (n.classList.contains('open')) f[k + 's'].push(i); });
      });
    } catch (e) {}
    return f;
  }
  function openFoldsAgain(f) {
    try {
      var ss = app.querySelectorAll('.slot'), rs = app.querySelectorAll('.round');
      if (ss.length !== f.ns || rs.length !== f.nr) return;
      f.slots.forEach(function (i) { ss[i].classList.add('open'); });
      f.rounds.forEach(function (i) { rs[i].classList.add('open'); });
    } catch (e) {}
  }
  function safeRender(s, sessionId) {
    try { render(s); return true; }
    catch (e) {
      reportError('render_crash', (e && e.message) || String(e), 'openSession ' + sessionId, e && e.stack);
      showRetryCard(sessionId, 'Something went wrong showing this workout.');
      return false;
    }
  }
  // 20s, not 8: a COLD session build legitimately takes ~11.2s (measured, the INSTANT OPEN note
  // below) — an 8s watchdog showed the card on every cold open. 20s clears the honest cold path
  // and still bounds the minutes-long hang an athlete hit. The pending fetch stays alive under the card:
  // a late success repaints the workout (screenTouched is false on the card).
  var OPEN_WATCHDOG_MS = 20000;
  // R996 (Phil 2026-09-12, verbatim: "'Try again': the number is workout open under 8 s warm. The morning report counts
  // opens over 8 s per real athlete, every day."): the phone TIMES the tap-to-first-paint and reports an open that passed
  // 8 s as `workout_open_slow` with the measured seconds — detection only; the budget is Thresholds!workout_open_max_s
  // (8), graded by the report's SLOW OPENS line (the L326 pattern). A cached instant paint is a fast open; the 20 s
  // watchdog above still owns the still-pending case and an open it already reported is not reported twice.
  var OPEN_SLOW_REPORT_MS = 8000;
  // K5-CLOCKUNWRITTEN (2026-10-25) — THE KID'S OWN CLOCK, WRITTEN IN THE BAND K5 IS DECIDED IN.
  // `OPEN_SLOW_REPORT_MS` above is the floor under which this phone wrote NO clock at all, and K5's
  // target is 3.0 s — so across the whole band [3.0, 8.0) the athlete's wall was not merely unread, it
  // was never recorded, and no later lane could go back and find it. K5 could report only the ENGINE's
  // share of the open, measured at 1.1-1.5% of the wait (D1, :217), and a green in that band was a green
  // the one witness who could have refused it was silent for BY CONSTRUCTION.
  //
  // THE NAIVE CUT IS REFUSED FOR A MEASURED REASON, which is why this is a second kind and not a smaller
  // number above: `workout_open_slow` goes out through `reportError` and is NOT in `kpi.py`'s
  // `INFO_KINDS`, so K4 ("phone errors per logged session") counts every one of them. Dropping that floor
  // to 3 s would red K4 by construction on exactly the days kids train — K5's honesty bought with K4's.
  // So the clock gets a channel K4 does not count: its own kind, named in `INFO_KINDS`, written BESIDE
  // the error kind and never instead of it. A slow open still reports `workout_open_slow` exactly as it
  // did, with the same number, so nothing that watches for the over-cell case loses its row.
  //
  // A DAY'S HIGH-WATER MARK AND NOT EVERY OPEN — R1580's shape one population over, for its reason and
  // one more. K5 is a MAXIMUM, so the day's maximum is the whole of what it needs; and `demo_errorLog`
  // answers triage from the LAST 200 ROWS of the tab, so a row per open would push a kid's real errors
  // out of the only window anybody reads them in. The mark is per LOCAL DAY and per DEVICE, it only ever
  // goes up, and the first open of a day always writes one. An open UNDER the standing mark writes
  // nothing: this population is a high-water and may never be read as a mean or a count of opens.
  //
  // IT NEVER COMPETES WITH THE OPEN IT TIMES. R1245 holds background sends off the connection pool while
  // a tapped open is unpainted, and this report waits that hold out exactly as the drain does — the
  // clock is already measured when it starts waiting, so nothing about the number depends on when the
  // row leaves. `localStorage` is the durable copy and the page's own variable is the fallback: a device
  // that refuses disk writes one row per page load instead of one per day, which is a louder instrument
  // and never a silent one.
  var OPEN_CLOCK_KIND = 'workout_open';
  // K5-CLOCKUNWRITTEN ITEM (1) (2026-10-28) — AND THE CARD'S OWN NUMBER, WHICH WAS STILL SLOW-ONLY.
  // The 10-25 ship above completed the BOARD PAINT's clock and left this row's own next item open in
  // its own words: "the REGEN card's own `card_ms` is still slow-only - the open's number is complete,
  // the card's is not." The card is INSIDE the open number (R996/R1071 §0, the comment at REGEN_OPEN_T0)
  // and `kpi.py`'s `_PH_ACT` has read `card_ms=` as `regen card` since R1608 — K5's RED of 2026-10-23
  // was `36.1 s (an athlete regen card)` — but the only row carrying that token went out through
  // `workout_open_slow`, past OPEN_SLOW_REPORT_MS. So the card leg had exactly the blindness the board
  // paint had until 10-25: across [3.0, 8.0), the band K5's 3 s target is decided in, a kid could wait
  // out his card and nothing was ever written.
  // ITS OWN KIND AND ITS OWN HIGH-WATER, for two measured reasons. (a) `errorfelt` — the carrier that
  // needs no engine change and no version — hands this file's rows over as `kind` and `ms` and NO
  // `extra` at all (LoggerApi.gs:57809), so the `act=` token this writer already spends is invisible to
  // the reader and KIND is the only discriminator there is: under one name a card's seconds would print
  // as the board's open, which is the drift `_phone_clock_rows` names in its own docstring. (b) the card
  // is always measured from the SAME t0 as the board paint and always settles after it, so one shared
  // mark would silence the open's population for good — the slower leg would take the slot every time.
  var CARD_CLOCK_KIND = 'workout_card';
  // THE FLOOR UNDER WHICH THE PHONE WRITES NO CLOCK AT ALL. `kpi.py`'s `phone_clock_floor_s` READS THIS
  // CONSTANT off this file, so K5's blind-band law expires itself against whatever this number is and
  // nothing has to be remembered in two places (R1581's self-expiring shape). 0 = every open is timed.
  var OPEN_CLOCK_REPORT_MS = 0;
  var OPEN_CLOCK_HW = { d: '', ms: 0 }, CARD_CLOCK_HW = { d: '', ms: 0 };
  function openClockDay() {
    var n = new Date();   // the KID's local day, the same day the engine files the row under (`_localDay_`)
    return n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2);
  }
  function reportOpenClock(sessionId, ms, act) {
    try {
      // K5-CLOCKUNWRITTEN item (1): ONE writer, two populations, and the act chooses the whole triple —
      // kind, token and mark. A second copy of this body for the card would drift from the open's the
      // first time either changed, which is the fault `_phone_clock_rows` records against two laws in
      // two shapes. The OPEN path is byte-for-byte what shipped on 10-25 for every value of `act` but
      // `card`, so nothing about the population already on phones depends on this branch.
      var card = (act === 'card'), kind = card ? CARD_CLOCK_KIND : OPEN_CLOCK_KIND,
          hwKey = card ? 'bp_card_hw' : 'bp_open_hw', hw = card ? CARD_CLOCK_HW : OPEN_CLOCK_HW;
      ms = Math.round(Number(ms) || 0);
      if (!(ms > OPEN_CLOCK_REPORT_MS)) return;
      var day = openClockDay(), prev = (hw.d === day) ? hw.ms : 0;
      try {
        var raw = localStorage.getItem(hwKey), o = raw ? JSON.parse(raw) : null;
        if (o && o.d === day) prev = Math.max(prev, Number(o.ms) || 0);
      } catch (eR) {}
      if (ms <= prev) return;            // the day's high-water stands — a MAXIMUM needs no second witness
      hw = { d: day, ms: ms };
      if (card) CARD_CLOCK_HW = hw; else OPEN_CLOCK_HW = hw;
      try { localStorage.setItem(hwKey, JSON.stringify(hw)); } catch (eW) {}
      // `ms=` is what carries the row to a reader TODAY: `demo_kpiRead` hands every ErrorLog row bearing
      // that token to `kpi.py` VERBATIM in `errorfelt` (athlete, local day, kind, ms, the instant, and
      // the three honesty words), so this needs no engine change and no deployment version. `open_ms=` is
      // the same number under R1591's own slot, which is the name `openphone` is read by — one row, one
      // number, two readers, nothing to drift. The MESSAGE carries the exact ms and the session so
      // `reportError`'s one-report-per-distinct-fault key can never swallow a later, slower open.
      var fire = function (tries) {
        if (bgHeld() && tries < 60) { setTimeout(function () { fire(tries + 1); }, 500); return; }
        reportError(kind, "the day's slowest " + act + ' so far on this phone: '
          + (ms / 1000).toFixed(1) + 's (' + ms + ' ms, session ' + sessionId + ')',
          sessionId, (card ? 'card_ms=' : 'open_ms=') + ms + ' ms=' + ms + ' act=' + act);
      };
      fire(0);
    } catch (e) {}
  }
  function openSession(sessionId) {
    var _screen = newScreen();   // claims the screen: a pending calendar/profile draw must not win
    primeAudio();                // the session-start TAP is the gesture iOS unlocks audio on (L124)
    try { sessionStorage.setItem('bp_open_session', sessionId); } catch (e) {}
    var t0Open = Date.now(), openReported = false;
    REGEN_OPEN_T0 = t0Open; REGEN_OPEN_REPORTED = false; REGEN_LOGS_SINCE_OPEN = 0;   // R1071 §0: the REGEN card is inside the open number; R1078: a card after the first logged set is skipped
    var cached = cachedSession(sessionId);
    var painted = cached ? safeRender(cached, sessionId) : false;
    if (painted) PAINTED_SESSION[sessionId] = cached;   // R1490: the board on screen, for the fresh-board compare
    if (painted) { try { regenCardMaybe(cached); } catch (eRc) {} }   // R1000: the card over the cached paint, once per date
    if (painted) reportOpenClock(sessionId, Date.now() - t0Open, 'open');   // K5-CLOCKUNWRITTEN: the WARM open was timed by nothing at all — the network branch below is gated on !firstPaintWasCached
    if (!cached) show('Loading…');
    var settled = false;
    var firstPaintWasCached = painted;
    // R1228 (an athlete 2026-09-21 15:48 his clock, P0 — his calendar open failed three times while the
    // workout tab opened the same session): a tap that finds no cached copy races the calendar's own
    // PREFETCH already in flight for the same session. His tap's fetch sat queued behind a wedged
    // save (254 s), the 20 s watchdog showed the retry card — and the prefetched payload landed in
    // the cache seconds later with nothing left to paint it. The open now takes the cached payload
    // THE MOMENT one lands (the poll below), keeps its own fetch refreshing behind it exactly as a
    // warm-cache open does, and the watchdog never throws a card over a painted board. The poll
    // outlives the card on purpose: a late-landing copy repaints the workout (the same law as the
    // pending fetch under the card).
    if (!painted) {
      holdBg(OPEN_WATCHDOG_MS);   // R1245: the tap's own fetch must win the pool — background sends yield until this open paints, settles, or cards
      var pollT = setInterval(function () {
        if (settled || painted || !isCurrent(_screen)) { clearInterval(pollT); if (!isCurrent(_screen)) releaseBg(); return; }
        var late = cachedSession(sessionId);
        if (!late) return;
        clearInterval(pollT);
        painted = safeRender(late, sessionId);
        releaseBg();   // R1245: painted (or a failed render the watchdog still owns) — the drain resumes
        if (!painted) return;
        PAINTED_SESSION[sessionId] = late;   // R1490
        firstPaintWasCached = true;   // the athlete's first board came from the cache, not our fetch
        try { regenCardMaybe(late); } catch (eRc3) {}
        var msLate9 = Date.now() - t0Open;
        if (msLate9 > OPEN_SLOW_REPORT_MS && !openReported) {
          openReported = true;
          reportError('workout_open_slow', 'opened from the prefetched copy after ' + (msLate9 / 1000).toFixed(1) + 's (own fetch still pending; over the 8 s cell workout_open_max_s)', sessionId, 'open_ms=' + msLate9);
        }
        reportOpenClock(sessionId, msLate9, 'open');   // K5-CLOCKUNWRITTEN: the clock BESIDE the error row, at every duration
      }, 500);
      setTimeout(function () {
        if (settled || painted || !isCurrent(_screen)) { releaseBg(); return; }
        releaseBg();   // R1245: the card is the bound — a hopeless open never starves background sends
        openReported = true;
        reportError('workout_open_slow', 'session fetch still pending after ' + OPEN_WATCHDOG_MS + 'ms', sessionId, '');
        showRetryCard(sessionId, 'Your workout is taking too long to load.');
      }, OPEN_WATCHDOG_MS);
    }
    var _ride9 = regenAskParam();
    // R1637, SCOPED TO THE COLD OPEN ON PURPOSE — and the reason is a kid's screen, not a trip. On a
    // CACHED paint the board is already up, so holding the card for this read would make it arrive by
    // the SESSION answer (~10.8 s on an athlete's own numbers) instead of by its own status read (5.3-6.9 s),
    // and a card that arrives after his first logged set is SKIPPED (R1078). That is seconds of a coach's
    // REGEN data for a trip nobody is waiting on. On a COLD open there is nothing on screen to delay:
    // the card cannot paint before the board does, the poll's paint and this answer are the SAME promise
    // once the prefetch is joined, and this is exactly the way in that bought an athlete's third trip at
    // 17:02:41Z. The warm path's own `regen_status` is NAMED AND NOT TAKEN.
    if (_ride9 && !cached) REGEN_RIDE_PENDING = 1;   // R1637: this read carries the card's question — the card must not buy a second one
    fetchJson(readUrl() + '?action=session&athlete=' + encodeURIComponent(athlete) + '&session_id=' + encodeURIComponent(sessionId) + '&token=' + encodeURIComponent(token) + _ride9)
      .then(function (data) {
        settled = true;
        REGEN_RIDE_PENDING = 0;   // R1637: released at the HEAD of the answer, on every way out of it — an open that errors must never suppress the card
        releaseBg();   // R1245: the open's own fetch settled — the drain resumes whatever happens below
        if (data && data.ok && data.session) { cacheSession(sessionId, data.session); adoptFreshFlags(data.session); }   // R904: flags adopted even when the render below is skipped
        if (!isCurrent(_screen)) return;   // athlete moved on; the cache above still updated
        if (data && (data.error === 'offline' || data.error === 'server')) {
          if (!painted) show(data.error === 'server' ? SERVER_HICCUP : 'Offline — reconnect to open this workout.', 'err');
          return;
        }
        // R1003 (Phil 2026-09-12: "A timeout says 'Try again', never 'no workout'"): this open was tapped from a calendar
        // tile the server itself listed, so an answer without a session is a transient — a Plan mid-write, a refusal — not
        // an empty day. an athlete's DONE 08-31 session read "No workout that day." after a 20 s stall. The card re-fetches.
        if (!data.ok || !data.session) { if (!painted) showRetryCard(sessionId, 'This workout did not load.' + (data && data.error ? ' (' + data.error + ')' : '')); return; }
        // Re-render unless the athlete is actively logging over a cached paint. BUT a reopened session
        // the SERVER already has logged sets for must always show its review state — the stale cached
        // paint (from before those sets landed) is why 7/27 opened blank after logging (Phil, 2026-07-27).
        // The render merges LOCAL_DONE, so in-progress local work is not lost by repainting.
        var srvLogged = (data.session.slots || []).some(function (sl) {
          return (sl.exercises || []).some(function (e) { return e.logged && Object.keys(e.logged).length; });
        });
        // R1490 (ORDER 10-09 item 2, an athlete 10/8: Dips served 40, the stamp and the Coach View 22.5; Hip Thrust on his phone, not on
        // the Coach View): his phone PREFETCHED the session at 2026-10-06T01:01:57Z, four minutes after the 10/5 mint, and painted
        // that copy three days later. Phil's 10/6 re-row (Dips 22.5) and the 10-06d cut (Hip Thrust out) reached the Workbook and
        // never his phone: this open painted the cached copy, the fetch below landed 8.9 s later, and `screenTouched()` — a stepper
        // he had tapped on the WRONG board — kept the stale paint for the whole session. A touched stepper is not the athlete's
        // record; a logged set is (R533). So: a cached board that DIFFERS from the server's is repainted until a set is logged.
        // j73 is the proof. Reversing line: R1490_FRESH_BOARD = false.
        var boardMoved = false;
        try {
          if (R1490_FRESH_BOARD && painted && !srvLogged && (!document.querySelector('.ex-row.done') || (STALE_BOARD_REPAINT_ON && doneFitsBoard(data.session)))) {
            var paintedFrom = cachedSession(sessionId);   // the copy on screen: the first paint, or the late poll's (the cache was updated above — compare the SESSION rendered)
            boardMoved = boardSig(PAINTED_SESSION[sessionId] || paintedFrom) !== boardSig(data.session);
          }
        } catch (eBm) { boardMoved = false; }
        if (!painted || !screenTouched() || srvLogged || boardMoved) {
          // J33-OPENFOLD (ORDERS TAB 2026-11-26 22:42): a round or slot the athlete tapped open over the cached paint was folded
          // shut by this repaint, 10 taps of 10 on either engine (the answer lands 2 to 4 s after the tile tap; a reopened
          // session with logged sets always repaints). The fold is the athlete's: the same board keeps it. A board the coach
          // moved, or one with a different count of rounds, is a new board and opens as it is built.
          // Reversing line: delete `foldsWere` and its two uses.
          var foldsWere = (painted && !boardMoved) ? openFolds() : null;
          var okPaint = safeRender(data.session, sessionId);
          if (okPaint && foldsWere) openFoldsAgain(foldsWere);
          if (okPaint && boardMoved) toast('Your coach updated this workout — the board was refreshed.');
          if (okPaint) { try { regenCardMaybe(data.session, data.regen); } catch (eRc2) {} }   // R1000: the card over the network paint, once per date; R1612: with the status that rode this very answer
          // R996: the first paint of this open came from the network — time it against the 8 s line
          if (okPaint && !firstPaintWasCached) {
            var msOpen = Date.now() - t0Open;
            reportOpenClock(sessionId, msOpen, 'open');   // K5-CLOCKUNWRITTEN: written whether or not the slow row below fires, and from the SAME number
            if (msOpen > OPEN_SLOW_REPORT_MS && !openReported) {
              openReported = true;
              reportError('workout_open_slow', 'opened after ' + (msOpen / 1000).toFixed(1) + 's (over the 8 s cell workout_open_max_s)', sessionId, 'open_ms=' + msOpen);
            }
          }
        }
        else if (typeof CHAIN === 'object') {
          // R685 (Phil's 2026-08-29 session): when the athlete is already logging over a cached
          // paint, the fresh render is lawfully skipped — but the SCALARS the chain reads must not
          // stay stale. His pre-@626 cached payload had no switch_s, so CHAIN.switchS held 0 for
          // the whole session and every between-complex gap ran trailing-rest-only. Adopting the
          // scalar is safe without a repaint: nothing rendered depends on it.
          CHAIN.switchS = Number(data.session.switch_s || 0);
        }
      });
  }

  // R533 slice 3 — RECOVER BEFORE THE FIRST PAINT, not after. `load()` (:2553) restores an
  // interrupted workout SYNCHRONOUSLY from cache, so a seed that lands afterwards would arrive at a
  // row that has already re-rendered at its prescription. `.then(load, load)` runs load on either
  // outcome: a broken or slow IndexedDB delays the paint by one small read and can never block it.
  seedFromQueue().then(load, load);
  updateBadge().then(drain);
  if (FINISH_CLOSE_DRAIN && navigator.onLine) { try { drainCompletes(); } catch (eFc) {} }   // FINISH-CLOSE (1): a Finish queued by a closed app leaves at launch, not at the 20 s tick
})();
