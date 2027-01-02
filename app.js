/* Blueprint Logger PWA.
 * Compact logging: a complex is an interleaved superset; each round is a box titled "Set N"
 * holding the paired exercises. Per exercise: tappable name (opens video when set), inline
 * compact weight (±2.5) and reps (±1) steppers, Goal→Aim inline, one check.
 * ONE timer per round, started by the A-side only, once per round. Offline queue drains itself.
 */
(function () {
  'use strict';

  var cfg = window.BP_CONFIG || {};// @no
  // API ROUND-TRIP TIMING (21:08 slot 2026-09-16, the capability design/IOS-PITFALLS.md names NOT COVERED: an athlete's session that night
  // read "session fetch still pending after 20000ms", four drain wedges of 83–157 s and a 46 s boot stall, and no server row existed
  // for any of them — the phone is the only witness to platform latency, and workout_open_slow / completion_slow watch two of its
  // ~ten calls). Every fetch to the exec URL is timed here, whatever door made it; one that settles (or aborts) past the 8 s cell
  // reports `api_slow` with the action and the wall time. The clienterror post itself is never timed (it would report itself).
  // Detection only, one row per distinct action+seconds; nothing an athlete sees changes. Reversing line: delete this block.
  var API_SLOW_MS = 8000, _rawFetch = window.fetch;// @machine:error
  // ROW 720 (GRADER 12-16 11:08, Phil 11:04 on C41): one line under the move sheet's date, from the server's own window end (WEEK_WIN_END, the week
  // read's round_window_end; his round_expiry_days cell sets it, so no 7 is typed here). A new line a kid sees: OFF until his pass of its shot (C49).
  // Reversing line: false
  var MOVE_WINDOW_LINE = true;   // @C49 @C41 A152 PASS (Phil 11:27, 'up to then')
  var SWAP_OWN_TIMER = true;   // ROW 706 item 5: a swap re-prices its slot's rounds from the engine's answer (exscheme swap_rounds); ON by his C55 of 12-16 10:17 and his pass A153 (Phil 11:27). Reversing line: false @C55
  var TAP_SLOW_ON = true;   // KPI4-TAPS: a wait she stood in front of over the 1 s line writes a `tap_slow` row (see below) @machine:error
  var TAP_SLOW_MS = 1000;// @machine:error
  // PHONE-TRACK2 (GRADER 12-10 13:36 row 577, FIX-LIST 12-10 04:5x): A CALL SENT BEHIND A SCREEN ALREADY PAINTED IS NOT A TAP SHE WAITED ON.
  // The Finish screen paints at the tap from the phone's own sets (R635) and its `summary` read fills it in when it lands, yet that read
  // carried no tag, so every summary over 1 s wrote a `tap_slow` (or `api_slow`) row KPI 4 counted as a wait (Linnea 12-09 15:56, 58.2 s).
  // BEHIND_CALL names such a call by action and session id while it is in flight (the PAINTED_SESSION shape: nothing new goes to the
  // server); the timing wrapper below gives its row bg=painted (the summary) or bg=moved (a day move the calendar already shows,
  // DAY_MOVE_INSTANT). A summary that lands late still writes its own `completion_slow` row. No pixel moves.
  // Off until his word. Reversing line: false
  var FINISH_SUMMARY_BEHIND = true;// @machine:error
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
  var _hidAccum = 0, _hidSince = (typeof document !== 'undefined' && document.visibilityState === 'hidden') ? Date.now() : 0; // @machine:error
  try {
    document.addEventListener('visibilitychange', function () {
      try {
        if (document.visibilityState === 'hidden') { if (!_hidSince) _hidSince = Date.now(); } // @machine:error
        else if (_hidSince) { _hidAccum += Date.now() - _hidSince; _hidSince = 0; }// @machine:error
      } catch (eHv) {}
    });
  } catch (eHl) {}
  // Total ms this page has spent hidden so far. Two readings subtracted give the hidden time inside a call.
  function _hiddenMs() { try { return _hidAccum + (_hidSince ? (Date.now() - _hidSince) : 0); } catch (eHm) { return 0; } }// @machine:error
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
  function _bgAbortReg_(url, ac) { try { if (url && ac) BG_ABORT[url] = ac; } catch (eB1) {} }// @no
  function _bgAbortDone_(url) { try { delete BG_ABORT[url]; } catch (eB2) {} }
  function _bgAbortHidden_() {
    var urls = []; try { urls = Object.keys(BG_ABORT); } catch (eB3) { return 0; }
    var n = 0;
    for (var i = 0; i < urls.length; i++) {
      var u = urls[i];
      try {
        if (_feltRead_(u)) continue;   // R1637: a tap joined this background read — the wait is his, and so is the row @machine:error
        var ac = BG_ABORT[u]; delete BG_ABORT[u];
        if (ac) { ac.abort(); n += 1; }// @no
      } catch (eB4) {}
    }
    return n;
  }
  try {
    document.addEventListener('visibilitychange', function () {
      try { if (document.visibilityState === 'hidden') _bgAbortHidden_(); } catch (eB5) {} // @no
    });
  } catch (eB6) {}
  try { window.BP_bgabort = function () { return { open: Object.keys(BG_ABORT).length }; }; } catch (eB7) {}   // the rig's and the journey's seam
  try {
    if (typeof _rawFetch === 'function' && cfg.WEBAPP_URL) window.fetch = function (input, init) { // @machine:error
      var url = ''; try { url = (typeof input === 'string') ? input : String(input && input.url || ''); } catch (eU) {} // @no
      if (url.indexOf(cfg.WEBAPP_URL) !== 0 && !(cfg.LOG_URL && url.indexOf(String(cfg.LOG_URL)) === 0) && !(cfg.READ_URL && url.indexOf(String(cfg.READ_URL)) === 0)) return _rawFetch.apply(window, arguments);   // R1720: the log door is the same door to the clock; D-READDOOR: and so is the read door @machine:error
      var action = '';
      try { action = new URL(url, location.href).searchParams.get('action') || ''; } catch (eA) {} // @no
      if (!action) { try { var b = JSON.parse((init && typeof init.body === 'string') ? init.body : '{}'); action = String(b.action || ''); } catch (eB) {} } // @no
      if (action === 'clienterror') return _rawFetch.apply(window, arguments); // @machine:error
      // BACKGROUND CALLS SAY SO (Phil 2026-09-18 item 2, his own 09-17 14:56 row: `api_slow session 9.5 s` was the calendar's PREFETCH —
      // nobody waited, the morning report led with it as a P0). A call the phone made behind the athlete's back carries `bg=<why>`
      // on its URL (prefetchNext: bg=prefetch); the row keeps the wall time but says "background — no wait felt", and the report files
      // it as a machine row, never a device error. A tap's own read never carries bg.
      var bg = ''; try { bg = new URL(url, location.href).searchParams.get('bg') || ''; } catch (eG) {} // @machine:error
      // K4-FELT (2026-11-01 run 1) — A SLOW READ NAMES THE LIFT IT ASKED FOR. Phil's 18:36Z `history round trip
      // 9.3s` could not be told apart between two causes because no row on record says WHICH exercise's history
      // the phone asked for (the server ring keeps epoch:ms:action; this extra had no lift). A read that carries
      // `exercise=` now writes ` ex=<that name, URL-encoded>` at the END of its api_slow extra, so the next felt
      // history wait names its key. No pixel, no request moves. Reversing line: delete this line and `+ exW` below.
      var exW = ''; try { var _ex9 = new URL(url, location.href).searchParams.get('exercise') || ''; if (_ex9) exW = ' ex=' + encodeURIComponent(_ex9.slice(0, 60)); } catch (eX9) {} // @machine:error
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
      var _wGet = /^(complete|move|reopen|pullforward|setbw|setintake|enroll)$/.test(action); // @machine:save
      var _args = arguments, _ac = null, _meth = 'GET';
      try { _meth = String((init && init.method) || 'GET').toUpperCase(); } catch (eM0) {} // @no
      if (_meth === 'GET' && typeof AbortController === 'function' && !_wGet && !(init && init.signal)) { // @machine:save
        try {
          _ac = new AbortController();
          var _i2 = {}; if (init) { for (var _k in init) { if (Object.prototype.hasOwnProperty.call(init, _k)) _i2[_k] = init[_k]; } }// @no
          _i2.signal = _ac.signal; _args = [input, _i2]; _bgAbortReg_(url, _ac);
        } catch (eBa) { _ac = null; _args = arguments; }
      }
      // SENDFIX 1 (GRADER 12-22 rows 919 (1), 921 (2); qa/for-phil/SLOWSAVE-1222.md) — THE SLOW ROW SEPARATES A PARKED REQUEST FROM A DEAD LINK.
      // Linnea's fifteen sets of 12-22 09:50:45 sat up to 218 s and her rows could not say which: they carried no send time, no online
      // word and no server leg. The row's extra now carries sent=<her phone's clock at the send> online=<navigator.onLine at the send>/<at
      // the answer> vis=<visible|hidden at the send>/<at the answer>/<ms hidden>. A string: no request, pixel or retry moves. The row is
      // written when the answer's headers land and never reads its body (ATTACK-1 REAL 1: a body that never ends left no row), so it
      // carries no srv=: no answer hands the engine's ms without a second read.
      // Reversing line: `_measW = ''` in place of the assignment below.
      var on0 = 0, v0 = ''; try { on0 = navigator.onLine ? 1 : 0; v0 = String(document.visibilityState || ''); } catch (eM1) {} // @machine:error
      var t0 = Date.now(), h0 = _hiddenMs(), done = function (how) { try {
          if (_ac) _bgAbortDone_(url);   // K4-BGROT: the registration lives exactly as long as the call @no
          // R1637: A TAP THAT JOINED THIS READ MAKES IT A WAIT A KID FELT, AND THE CLOCK IS HIS.
          // R1636 lets an identical read in flight be JOINED instead of re-opened, and R1637 makes the
          // `bg=` tag invisible to that key — so the calendar's PREFETCH and the tap that overtakes it
          // are one trip. The hazard is this instrument, not the board: if a real tap joins a background
          // read, the only row left says "background — no wait felt" and the kid's wait DISAPPEARS from
          // K4, which is the one thing removing a request may never do (the same mistake K5 made on
          // 10-13, one instrument over). So a joined trip is re-graded here: the tag is dropped, and the
          // seconds are counted FROM THE TAP — the prefetch's earlier head start was never his wait.
          var _fj = _feltRead_(url), bg9 = bg, t09 = t0, h09 = h0, joinWord = '';
          if (_fj) { bg9 = ''; t09 = _fj.t0; h09 = _fj.h0; joinWord = ', a tap joined this background read — the wait is his'; } // @machine:error
          // KPI4-TAPS: A READ UNDER A BOARD ALREADY UP IS BEHIND HER. The open paints from the prefetched copy and keeps its own
          // `session` read refreshing behind it, and `regen_status` is fired from the paint (its card has its own clock,
          // workout_card); Linnea's 12-09 15:12 `session round trip 193.1s` was such a read under a board painted in 13 ms. Her
          // wait for the board is the open clock's, so the row carries bg=painted. Reversing line: delete this line.
          if (!bg9 && !_fj && (action === 'regen_status' || (action === 'session' && PAINTED_SESSION[new URL(url, location.href).searchParams.get('session_id') || '']))) bg9 = 'painted'; // @machine:error
          if (!bg9 && !_fj && (action === 'summary' || action === 'move') && BEHIND_CALL[action + '|' + (new URL(url, location.href).searchParams.get('session_id') || '')]) bg9 = (action === 'move') ? 'moved' : 'painted';   // PHONE-TRACK2: see BEHIND_CALL @machine:error
          var ms = Date.now() - t09;
          // How much of this call ran while the app was in the background. Clamped to the call's own
          // length: a listener that missed an event must never make a call look longer-hidden than it was.
          var hid = Math.max(0, Math.min(ms, _hiddenMs() - h09));
          // Half or more hidden = nobody was looking at it, so it is filed exactly as `bg=` is filed
          // (Phil 09-18 item 2). Under half, the row still carries the number so the wait can be read honestly.
          var hidWord = hid > 0 ? (hid >= ms / 2 ? ', the app was in the background for ' + (hid / 1000).toFixed(1) + 's of it — no wait felt' // @machine:error
                                                 : ', ' + (hid / 1000).toFixed(1) + 's of it in the background') : '';
          var _measW = ''; try { _measW = ' sent=' + new Date(t0).toISOString() + ' online=' + on0 + '/' + (navigator.onLine ? 1 : 0) + ' vis=' + v0 + '/' + String(document.visibilityState || '') + '/' + hid; } catch (eM2) {} // @machine:error
          if (ms > API_SLOW_MS) { try { (window.__bpApiSlow = window.__bpApiSlow || []).push({ action: action || 'api', ms: ms, how: how, bg: bg9, hidden_ms: hid, joined: !!_fj, ex: exW ? exW.slice(4) : '' }); } catch (eS) {}   // the journeys' seam (j34 precedent): a localhost build never posts @machine:error
          reportError('api_slow', (action || 'api') + ' round trip ' + (ms / 1000).toFixed(1) + 's (' + how + ', over the 8 s cell' + (bg9 ? ', background ' + bg9 + ' — no wait felt' : '') + hidWord + joinWord + ')', '', 'ms=' + ms + ' action=' + (action || '?') + ' how=' + how + (bg9 ? ' bg=' + bg9 : '') + (hid > 0 ? ' hidden=' + hid : '') + _measW + exW); } // @machine:error
          // KPI4-TAPS (GRADER 12-09 16:53 row 553 item 2): KPI 4 is a tap that made her wait over 1 s, and the row above starts at 8 s,
          // so 1-8 s was never on record. A call she waited on (untagged, under half hidden, not one a queue sends behind her: log,
          // logack, and complete, whose Finish screen paints at the tap, R635) that took 1-8 s writes one `tap_slow` row; over 8 s the
          // api_slow row above is the record. No pixel moves.
          // Reversing line: TAP_SLOW_ON = false.
          else if (TAP_SLOW_ON && ms > TAP_SLOW_MS && !bg9 && 2 * hid < ms && !/^(log|logack|logrefused|complete)$/.test(action)) { // @machine:error ROW 707 item 3: logrefused is the drain's give-up read (refusedLogs, queue only), never a tap
            reportError('tap_slow', (action || 'api') + ' waited ' + (ms / 1000).toFixed(1) + 's (' + ms + ' ms, ' + how + ', over the 1 s line)' + exW, '', 'ms=' + ms + ' action=' + (action || '?') + ' how=' + how + (hid > 0 ? ' hidden=' + hid : '') + _measW + exW); } } catch (eR) {} }; // @machine:error
      var p = _rawFetch.apply(window, _args);
      return p.then(function (r) { done('settled'); return r; }, function (err) { done(err && err.name === 'AbortError' ? 'aborted' : 'failed'); throw err; }); // @machine:error
    };
  } catch (eW) {}
  var params = new URLSearchParams(location.search);
  var athlete = params.get('athlete') || localStorage.getItem('bp_athlete') || ''; // @machine:signin
  // R601 TOKEN INDIRECTION (Phil's R600 ruling: rotations must touch zero athletes). The bookmark's
  // URL token is now the ENROLLMENT credential; every call authenticates with a DEVICE token the
  // server minted for this install. Order matters: device token first (survives link rotation),
  // URL/stored link token as the fallback that can always re-enroll.
  var urlToken = params.get('token') || localStorage.getItem('bp_token') || ''; // @machine:signin
  var deviceToken = '';
  try { deviceToken = localStorage.getItem('bp_devtok_' + athlete) || ''; } catch (eDt) {} // @machine:signin
  var token = deviceToken || urlToken;// @machine:signin
  if (params.get('athlete')) localStorage.setItem('bp_athlete', athlete); // @machine:signin
  if (params.get('token')) localStorage.setItem('bp_token', params.get('token')); // @machine:signin
  // R1581 (2026-10-14, D1/K5) — IS THIS BROWSER DRIVEN? R875/R1136's two words in R1136's own precedence,
  // hoisted out of `enrollDevice` so the enrol class and the per-request class are ONE definition and can
  // never drift. '' for every real phone, always.
  function bpSrcWord() {
    try { return (typeof navigator !== 'undefined' && navigator.webdriver) ? 'webdriver' // @machine:signin
                 : (localStorage.getItem('bp_journey') === '1' ? 'journey' : ''); } catch (e) { return ''; } // @machine:signin
  }
  // R1581 — THE READS SAY IT TOO, NOT JUST THE ENROL. R1485 put this word on the boot enrol so the device
  // ring could evict our journeys before a kid's phone. K5 needs it on the READ, because the request that
  // produced this morning's false "5.6 s (an athlete session)" was the calendar's own `week` — fired BEFORE the
  // enrol answers, so it rides the link token and the server can see no device class for it at all.
  // Idempotent (fetchJson retries re-enter with the same url) and ABSENT for an undriven browser, so every
  // real phone sends exactly the bytes it sent before. Reversing line: return `u` unchanged.
  function bpTagSrc(u) {
    try {
      var w = bpSrcWord(); if (!w) return u;// @machine:error
      var str = String(u || ''); if (str.indexOf('src=') >= 0) return u; // @machine:error
      return str + (str.indexOf('?') >= 0 ? '&' : '?') + 'src=' + w; // @no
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
      if (bpSrcWord()) return u;             // a driven browser has already said what it is (R1581) @machine:error
      var str = String(u || ''); if (str.indexOf('dv=') >= 0) return u;   // fetchJson retries re-enter @machine:error
      // READER FIRST (Phil 2026-10-22, item 2: "print the build each phone runs"): every read of an undriven browser
      // names this bundle's stamp; the engine notes it per athlete off the week read (`_phoneBuildNote_`) and
      // `phonebuilds` prints it. One query parameter, no pixel, no extra request.
      return str + (str.indexOf('?') >= 0 ? '&' : '?') + 'dv=1&bld=' + encodeURIComponent(APP_BUILD); // @no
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
      var str = String(u || ''); // @no
      if (bgWhy) {// @machine:error
        if (str.indexOf('bg=') >= 0) return str;   // already declared; never stack a second word @machine:error
        return str + (str.indexOf('?') >= 0 ? '&' : '?') + 'bg=' + encodeURIComponent(bgWhy); // @no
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
    if (deviceToken || !urlToken || !athlete || !(cfg.WEBAPP_URL)) return;// @machine:signin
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
            '&ua=' + encodeURIComponent(String(navigator.userAgent || '').slice(0, 40)) + // @machine:signin
            (bpSrc ? '&src=' + bpSrc : '') + // @machine:signin
            // READER FIRST (Phil 2026-10-22, item 2: "Print the build each phone runs"): the boot enrol names this
            // bundle's stamp, so the engine's device_enrolled row carries it and `phonebuilds` can print, per athlete,
            // the build his phone last booted on. One query parameter on a fire-and-forget request; no pixel.
            '&bld=' + encodeURIComponent(APP_BUILD) + '&bg=enroll')   // LANE G (G5): fire-and-forget, nobody waits on it: a timing tag, no pixel
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.ok && d.device_token) {// @machine:signin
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
    if (!deviceToken) return false;// @machine:signin
    try { localStorage.removeItem('bp_devtok_' + athlete); } catch (eR) {}
    deviceToken = '';
    if (urlToken) { token = urlToken; return true; }   // caller may retry with the link token @machine:signin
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
  var CACHE_V = 'c9';   // R765 (12-17, C43): c8 session copies taken before a set landed are swept at this build (attack 2); one cold open each. Reversing line: 'c8'. R685: session payloads gained switch_s @626 with NO bump — a cached c7 session read switchS 0 and Phil's whole 08-29 session ran trailing-rest-only. (c7 was R661: merit levels.) @no
  // CACHE-VERSION HANDSHAKE (Phil P0 2026-08-12, the FOURTH stale-phone bite — permanent fix).
  // APP_BUILD is this bundle's stamp; the week payload carries the server's expected build
  // (pwa_ver). Mismatch => force the service worker to update and reload ONCE per version.
  // The payload fetch fires at every open — the one channel that reaches a warm-recalled
  // standalone PWA, which never cold-relaunches and so never re-checks sw.js on its own.
  var APP_BUILD = '20270101-dayfollows';   // 1-1 (C13): a day saved on the phone is asked again when its board moved. Before: 20261231-monthly, 12-31 (C49, A186): one card a month asks bodyweight, train days and sport days; setup asks sport days. Before: 20261231-morning, 12-31 (C38, C44): the setup asks trained or not; three first-week cards. Before: 20261231-finds4, 12-31 (C67, C62, C40): the finish's Focus on a weighted stability exercise asks his Standards goal, and tells the weight to the half pound. Before: 20261230-swapcarry, 12-30 (C61, C43, C67): a swap's weight stands in the sets after it and goes in after a reopen; 40 typed over 4 is 40. Before: 20261230-swapbox, 20261230-setkeep, 12-30 (C67, C43, C69): a set logged on another movement stands done with no signal and is corrected as itself. Before: 20261230-pushg, 12-30 (C67): the summary shows yards and seconds where a set has no reps. Before: 20261230-pushf, 12-30 (C69, C67): a swap tapped back stays back when its late answer comes; each set of a reopened day by the variant it was logged at. Before: 20261230-pushd, 12-30 (C64): no weight box where his cell says N. Before: 20261229-pushc, 12-29 (C69): a swap tapped back is the plan's again on any phone. Before: 20261229-pushb, 12-29 (C62 A183, A138): plus and minus by the plate; Jefferson Curl's rung. Before: 20261229-pusha, 12-29 (C60, C68): an empty weight box saves no 0 lb. Before: 20261229-ownrow, 12-29 (C70): every swap is each side by its own Standards row. Before: 20261229-swapsides, 12-29 (C70): a swap to a variant of the same exercise is each side, and per hand, by its own Standards row. Before: 20261229-swapask, 12-29 (C69, C64): a swap whose answer was cut asks again while it stands. Before: 20261229-tempo, 12-29 (C55, C68, C49 A182): the tempo by his cell, Log locked until it has played; a skip keeps every logged set. Before: 20261229-blankwarm, 12-29 (C60): a warm-up with no weight saves none; the tempo behind TEMPO_CELL_ON, off, its clips saved at install (C55). Before: 20261228-twocards, 12-28 (C43, C69, C68, C55): a set done on a second card of the same exercise is sent under its own card and shows there; the running rest follows a skip
  var HANDSHAKE_ASKS_SW = true, HS_ASKED = {};   // P4: see versionHandshake
  function versionHandshake(pwaVer) {
    try {
      if (!pwaVer || String(pwaVer) === APP_BUILD) return;// @no
      // L132 NO RELOAD MID-WORKOUT (Phil 2026-08-13, born with the F1 fix). The one-shot reload
      // tearing down a LIVE workout is how an athlete's 8/12 ECC lost 28 sets: everything confirmed but
      // not yet queued died with the page, and the null-SESSION guard discarded the rest in silence.
      // A reload defers while any session is active and fires at the next calendar open instead.
      var inWorkout = false;
      try { inWorkout = !!(SESSION || sessionStorage.getItem('bp_open_session') || clockSid()); } catch (eW) {} // @machine:save
      if (inWorkout) { try { sessionStorage.setItem('bp_pending_reload', String(pwaVer)); } catch (eP) {} return; } // @machine:save
      // P4 (GRADER 12-19 13:04): the worker draws a launch from its saved files (sw.js v103), so a bare reload would draw the build
      // she already runs. Ask the worker to fetch the new files now; reload only when its saved app.js carries pwaVer, and only if
      // no workout opened while it fetched (L132). A worker that never answers (v102 and older) takes the old reload below.
      // Reversing line: HANDSHAKE_ASKS_SW = false.
      if (HANDSHAKE_ASKS_SW && navigator.serviceWorker && navigator.serviceWorker.controller && window.MessageChannel) {// @no
        if (HS_ASKED[pwaVer]) return;   // a refresh for this build is in flight or just said 'not on Pages yet' @no
        HS_ASKED[pwaVer] = 1;
        var ch = new MessageChannel(), acked = false, fin = false, ver = String(pwaVer);
        var giveUp = function () { if (fin) return; fin = true; if (!acked) { HS_ASKED[ver] = 0; HANDSHAKE_ASKS_SW = false; versionHandshake(ver); } };// @no
        setTimeout(function () { if (!acked) giveUp(); }, 2000);   // no ack: an old worker; the old reload @no
        setTimeout(function () { fin = true; HS_ASKED[ver] = 0; }, 60000);   // a refresh that never ended: the next payload asks again
        ch.port1.onmessage = function (m) {// @no
          var d = m.data || {}; // @no
          if (d.ack) { acked = true; return; } // @no
          if (fin) return; fin = true; // @no
          setTimeout(function () { HS_ASKED[ver] = 0; }, d.has ? 0 : 5 * 60000);   // not on Pages yet: ask again on a payload 5 min on, or the next launch @no
          if (!d.has) return; // @no
          var busy = false; try { busy = !!(SESSION || sessionStorage.getItem('bp_open_session') || clockSid()); } catch (eB) {}// @machine:save
          if (busy) { try { sessionStorage.setItem('bp_pending_reload', ver); } catch (eP2) {} return; } // @machine:save
          var mk = 'bp_reloaded_' + ver;
          try { if (sessionStorage.getItem(mk)) return; sessionStorage.setItem(mk, '1'); } catch (eM) {}// @no
          location.reload();
        };
        navigator.serviceWorker.controller.postMessage({ type: 'bp-refresh', want: ver }, [ch.port2]);
        return;
      }
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {// @no
        navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update(); }).catch(function () {});// @no
      }
      var mark = 'bp_reloaded_' + pwaVer;
      if (sessionStorage.getItem(mark)) return;      // one reload per version: no loops, ever @no
      sessionStorage.setItem(mark, '1');
      setTimeout(function () { location.reload(); }, 400);   // let the SW update kick off first @no
    } catch (e) {}
  }
  try { window.BP_handshake = versionHandshake; } catch (e) {}   // j25 drives the defer law (BP_qCount precedent)
  try { window.BP_killSession = function () { SESSION = null; }; } catch (e) {}   // j25 simulates the torn-down-SESSION path (L131 red-proof)
  var SESSION = null;
  // R1490 (ORDER 10-09 item 2): the session object each open PAINTED, by id, so the fresh fetch can tell whether the board on
  // screen is the server's. `boardSig` is the prescription an athlete is served — lift, variant, every set's kind/load/reps/
  // hold — and nothing else (status, history, last_loads and the like change without moving a board).
  var PAINTED_SESSION = {};
  // PHONE-1208 (c) (GRADER 12-08 04:48 row 479 item 10, "the hole: a set logged before the refresh lands goes up under the old
  // board's lifts"): R1490 repaints a stale copy only while NO set is logged on the screen. One set logged in the 3-11 s before
  // the fresh board lands, and the stale board stays for the whole workout: every later set goes up under the copy's lifts,
  // loads and slots, though the server already answered with the coach's new board. Flag on: the fresh board is painted over
  // logged sets too, BUT ONLY WHEN EVERY SET DONE ON THIS SCREEN IS A (complex, lift, set) THE FRESH BOARD ALSO SERVES — so a
  // done row never leaves her screen, and the sets themselves are never touched: they sit in the phone's queue exactly as
  // they were tapped and go up as she did them. When a done set's lift is gone from the fresh board the screen is kept, as
  // today. The same "Your coach updated this workout" line as R1490. A KID-SCREEN CHANGE (a board repainted mid-workout):
  // held off every phone until its 390px shots are approved (qa/for-phil/phone-1208/).
  // Reversing line: STALE_BOARD_REPAINT_ON = false.
  var STALE_BOARD_REPAINT_ON = true;    // ON 12-08 19:3x (GRADER 19:03 row 522; A140, A141 pass Phil 19:02) @A141
  function doneFitsBoard(fresh) {
    var sid = String(fresh && fresh.session_id || ''), serves = {}, any = false; // @C49
    if (!sid) return false;// @C49
    (fresh.slots || []).forEach(function (sl) {// @C49
      (sl.exercises || []).forEach(function (e) {// @C49
        (e.sets || []).forEach(function (t) { serves[[sid, sl.complex_name, e.exercise, t.set_no].join('|')] = 1; }); // @A141
      });
    });
    for (var k in LOCAL_DONE) {
      if (!Object.prototype.hasOwnProperty.call(LOCAL_DONE, k) || !LOCAL_DONE[k] || k.indexOf(sid + '|') !== 0) continue; // @A141
      any = true;
      if (!serves[k]) return false;// @C49
    }
    return any;   // a done row this phone cannot account for (LOCAL_DONE empty) keeps the screen @A141
  }
  function boardSig(s) {
    try {
      return JSON.stringify((s && s.slots || []).map(function (sl) {// @C13
        return [sl.complex_name || sl.slot || '', (sl.exercises || []).map(function (e) { // @C13
          return [e.exercise || '', e.variant_name || '', (e.sets || []).map(function (t) { // @C13
            return [t.kind || '', t.target_load == null ? '' : t.target_load, t.target_reps == null ? '' : t.target_reps, t.duration_s == null ? '' : t.duration_s]; // @C13
          })];
        })];
      }));
    } catch (e) { return ''; }
  }

  function todayISO() { return new Date().toLocaleDateString('en-CA'); } // @C68
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }// @no
  function uuid() { return (self.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2); } // @no
  function planUrl() { return readUrl() + '?action=plan&athlete=' + encodeURIComponent(athlete) + '&date=' + todayISO() + '&token=' + encodeURIComponent(token); }
  function show(msg, cls) { app.innerHTML = ''; app.appendChild(el('p', cls || 'empty', msg)); } // @no

  // ---- offline queue (IndexedDB): fire-and-forget idempotent POST + retry; badge never sticks ----
  // R1077 (an athlete 2026-09-15 16:36–16:57): a fetch that never settles wedged the drain for the rest of her session — 26 sets
  // tapped after it never left the phone, and nothing reported it (the beacon counted them, the drain never ran again). Every
  // fetch the drain waits on now carries a deadline: an aborted fetch is a failed try, never a held lock.
  var SEND_TIMEOUT_MS = 20000, ACK_TIMEOUT_MS = 8000;// @machine:save
  // SENDFIX 2 (GRADER 12-22 rows 919 (1), 921 (2); his 12-19 word: no tap over a second): A SEND PARKED BEHIND A HIDDEN PAGE IS DROPPED THE
  // MOMENT SHE LOOKS AGAIN. Linnea 12-22 09:50:45: fifteen sets sat up to 218 s; Grace 12-21: `logack 434.1 s with 433.5 s in the background`.
  // A send out over 5 s held the drain until its own 20 s abort, and the rows then waited
  // the 15 s timer. `SEND_LIVE` is the one send the drain is waiting on (the readable POST, the read-back behind a failed one, the opaque
  // POST); on visibilitychange -> visible `resendParked` aborts it, and the abort takes the paths a 20 s abort always took: a failed
  // readable send asks logack what landed and sends only the rest (LOGID-DOUBLED-1027), a failed opaque send clears its own marks and the
  // drain re-sends 50 ms later. Nothing new is sent: the same rows, the same log_ids and tap times (C68), and Save.gs appends a log_id
  // once (a repeat answers `duplicate`), so a parked send that lands late adds no line; a row leaves the phone only on the door's word (C43).
  // ONE RE-SEND A LOOK, ONE A 5 s (ATTACK-1 REAL 2: 20 flicks in 5 s were 30 log POSTs): a look that finds a send begun under 5 s ago
  // leaves it alone, hidden-begun or not; the send a look started is such a send, so no two aborts fall inside 5 s.
  // Guarded: rigs lift fetchT and sendLog alone into a world with none of the app's other declarations.
  // Reversing line: RESEND_VISIBLE_ON = false.
  var RESEND_VISIBLE_ON = true, RESEND_VISIBLE_MS = 5000, SEND_LIVE = null;// @machine:save
  function fetchT(url, opts, ms, live) {
    opts = opts || {};// @no
    if (typeof AbortController !== 'function') return fetch(url, opts); // @machine:save
    var ac = new AbortController(); opts.signal = ac.signal;
    var t = setTimeout(function () { try { ac.abort(); } catch (eA) {} }, ms);
    var mine = null; try { if (live) SEND_LIVE = mine = { ac: ac, at: Date.now() }; } catch (eSl) {} // @machine:save
    var end = function () { clearTimeout(t); try { if (mine && SEND_LIVE === mine) SEND_LIVE = null; } catch (eSe) {} };// @machine:save
    return fetch(url, opts).then(function (r) { end(); return r; }, function (err) { end(); throw err; });// @machine:save
  }
  function resendParked() {
    try {
      var s = SEND_LIVE; if (!RESEND_VISIBLE_ON || !s || !draining) return;// @machine:save
      if ((Date.now() - s.at) < RESEND_VISIBLE_MS) return;   // a send begun under 5 s ago is left to answer @machine:save
      SEND_LIVE = null; s.ac.abort();
    } catch (eRp) {}
  }
  // R1720 (D68, 2026-10-30): THE LOG POST HAS ITS OWN DOOR. `cfg.LOG_URL` is a second deployment of the same engine
  // carrying only what a save can reach (~190 KB against the kid's door's 1.62 MB), so the platform hop a kid pays on
  // every logged set is the small project's and not the whole engine's. Same project, same properties, same tabs,
  // same `_handleLog_` byte for byte. Every other call — reads, complete, move, the ack read-backs, the error
  // reporter — keeps the kid's door. With no LOG_URL in config the save goes exactly where it went: the fallback
  // is the whole of the reversing line (delete LOG_URL from pwa/config.js and ship).
  function logUrl() { return (cfg.LOG_URL && String(cfg.LOG_URL)) || cfg.WEBAPP_URL; }// @machine:save
  // D-READDOOR (K4-FELT 2026-11-03): THE EIGHT READ GETs HAVE THEIR OWN DOOR. `cfg.READ_URL` is a further deployment of
  // the same engine carrying only what session, week, regen_status, exercises, logack, plan, profile and history can
  // reach (~447 KB against the kid's door's 1.75 MB; qa/harness/k4-read-payload.mjs), because the platform hop on
  // every read scales with the deployment's bytes. Same project, same properties, same tabs, the same handlers byte
  // for byte. pullforward, move, complete, every other GET and every POST keep the kid's door. An empty or absent
  // READ_URL sends every read exactly where it went: the fallback is the whole of the reversing line.
  function readUrl() { return (cfg.READ_URL && String(cfg.READ_URL)) || cfg.WEBAPP_URL; }// @no
  function sendLog(rows) {
    var p9 = fetchT(logUrl(), { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'log', athlete: athlete, token: token, rows: rows }) }, SEND_TIMEOUT_MS, true);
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
  var LOG_ACK_READABLE_ON = true;   // GUARD: A32 — pwa/app.js changes how a refused set reaches the athlete's card (rule 27); ANSWERED pass 2026-10-16 @machine:save
  function sendLogRead(rows) {
    var p9 = fetchT(logUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'log', athlete: athlete, token: token, rows: rows }) }, SEND_TIMEOUT_MS, true)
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
  function pendingCompletes() { try { return JSON.parse(localStorage.getItem('bp_pending_completes') || '[]').map(function (x) { return (x && typeof x === 'object') ? x : { sid: x, at: '' }; }).filter(function (x) { return !COMPLETE_ACKED[x.sid]; }); } catch (e) { return []; } } // @machine:save
  function savePendingCompletes(list) {
    var put = function () { localStorage.setItem('bp_pending_completes', JSON.stringify(list)); };
    try { put(); return true; } catch (e) {}
    try { for (var iS = localStorage.length - 1; iS >= 0; iS--) { var kS = localStorage.key(iS); if (kS && kS.indexOf('bp_hist_') === 0 && !/_epoch$/.test(kS)) localStorage.removeItem(kS); } put(); return true; } catch (e2) {} // @machine:save
    return false;
  }
  function sendComplete(sessionId) {
    delete COMPLETE_ACKED[sessionId];// @machine:save
    dropReopen(sessionId);   // r811 P5: a Finish tapped after a reopen not yet sent supersedes it @C67
    var pend = pendingCompletes();
    if (!pend.some(function (x) { return x.sid === sessionId; })) { pend.push({ sid: sessionId, at: new Date().toISOString(), begun: (BEGUN[sessionId] || []).slice(-8).join(',') }); savePendingCompletes(pend); }// @machine:save @C52 begun: the words of the Begins this phone tapped before this Finish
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
    if (drainingC || !navigator.onLine) return Promise.resolve();// @machine:save
    if (REOPEN_INFLIGHT) return Promise.resolve();   // r811 P5: a Finish waits for the reopen in flight (its answer drains it), so the server takes them as she tapped @C67
    if (bgHeld()) return Promise.resolve();   // R1245: yield the pool to an unpainted open (the 20 s tick and releaseBg retry) @machine:save
    var pend = pendingCompletes();
    if (!pend.length) return Promise.resolve();// @machine:save
    drainingC = true;
    var sid = pend[0].sid, at = pend[0].at || '', bgn = pend[0].begun || ''; // @machine:save
    var url = cfg.WEBAPP_URL + '?action=complete&athlete=' + encodeURIComponent(athlete) +
      '&token=' + encodeURIComponent(token) + '&session_id=' + encodeURIComponent(sid) + (at ? '&finished_at=' + encodeURIComponent(at) : '') + (bgn ? '&begun=' + encodeURIComponent(bgn) : '') + (sid === feltSid ? '' : '&bg=queue'); // @machine:error
    var forget = function () {
      COMPLETE_ACKED[sid] = 1;
      if (!savePendingCompletes(pendingCompletes().filter(function (x) { return x.sid !== sid; }))) reportError('complete_forget_failed', 'the phone could not rewrite its Finish queue after the server answered ' + sid + ' — held in memory, not re-sent (K4-FELT)', sid, ''); // @machine:save
    };
    return fetchJson(url).then(function (d) {
      drainingC = false;
      if (d && d.ok) { forget(); if (sid !== feltSid) completeLandedWeek(sid); return drainCompletes(feltSid); }   // clear any others waiting @machine:save
      if (d && d.error === 'stale_complete') {   // R1208: a set was logged after this Finish — the workout is still open; the Finish is dropped, never replayed @C67
        forget(); reportError('complete_stale_dropped', 'a Finish from ' + at + ' was refused: a set landed after it (' + String(d.newer_set_at || '') + ') — dropped, the workout stays open (R1208)', sid, ''); // @machine:error
        // R1248 (an athlete 2026-09-23 18:02 her clock): the drop was SILENT — she believed she finished and the workout
        // silently stayed open. The athlete gets the one-line signal, and the cached week/session are dropped so the
        // calendar reads the workout as open instead of the stale copy. The Finish itself is never replayed (R1208's
        // law): a new Finish is the athlete's tap.
        try { localStorage.removeItem('bp_week_' + CACHE_V + '_' + athlete); localStorage.removeItem('bp_sess_' + CACHE_V + '_' + athlete + '_' + sid); } catch (eSt) {} // @no
        toast('That workout is still open — a set saved after you tapped Finish. Open it and finish again.'); // @machine:error
        return drainCompletes();
      }
      // Not ok: stays pending; the drain ticks below retry it. The athlete is told ONCE per attempt
      // wave, not spammed — the badge machinery already shows pending state for logs.
      return null;// @machine:save
    }).catch(function () { drainingC = false; });
  }
  // R1208: "A finished session can be reopened from the completion screen for the rest of that day. No confirm step; the reopen is the
  // guard." One tap → the server puts the day's DONE rows back to started (its own guard: own session, today) → the workout opens with
  // every logged set restored and the rest to log. Refused on another day, with one line.
  // r811 P5 (GRADER 12-19 13:04 P5; TAP-REVIEW reopen row: the tap waited ~2.3 s + the write on the kid door): REOPEN OPENS FROM THE COPY AND
  // TELLS THE SERVER BEHIND. The phone judges 'only that day' itself (C67 'The athlete can reopen it only that day'; C68 the day is the phone's
  // calendar day): the day the workout was done is the day the held week shows it landed (P1 patches it on the Finish's ok), else the card's date;
  // on another day the tap asks the server as before (GRADER 15:57). That day: the copy she was looking at (the card in memory, or the saved card)
  // opens with every done round put back to started, exactly the server's move (Save.gs _smallReopen_: done -> started, nothing else), and the
  // reopen leaves behind her, queued if offline (C43) and re-sent on reconnect, at launch and on the 20 s tick. A Finish tapped while a reopen is
  // still unsent supersedes it (reopen then Finish is the server's state already; C67 'A Finish or reopen with nothing to change changes
  // nothing'), and a Finish waits while a reopen is in flight, so the server takes them in the order she tapped. A session read asked before
  // the server answered her reopen cannot repaint the done screen over her workout: its done answer reads as the copy (REOPEN_HOLD). Once the server answered, its state is the truth for every read asked after (C67): a later done answer (every exercise done, autocomplete, the window end, another device) opens done; a read asked under the hold keeps the copy, ok or refused, until she leaves.
  // A refusal that still arrives behind (the server's day differs from the phone's, or a reopen queued offline lands after midnight) puts her
  // back on the done screen, painted from the copy, with the line a refused tap shows (GRADER 12-19 15:57). Another day than the one the
  // phone holds it done asks the server exactly as before, so she sees the same screen and words (GRADER 15:57).
  // Reversing line: REOPEN_FROM_COPY = false (the tap waits on the server as before).
  function reopenAsk(sid) { var h = REOPEN_HOLD[sid]; if (!h && pendingReopens().some(function (x) { return x.sid === sid; })) h = REOPEN_HOLD[sid] = {}; return (h && !h.answered) ? h : null; } // @C67 the read's own ticket: the hold it was asked under, only while her reopen is queued or in flight
  var REOPEN_FROM_COPY = true;// @C67 @C43
  var REOPEN_HOLD = {}, REOPEN_INFLIGHT = '';   // sid -> { copy, answered }: the current hold; a Finish or a new reopen replaces it, and every older read's ticket dies with it @C67
  function pendingReopens() { try { return JSON.parse(localStorage.getItem('bp_pending_reopens') || '[]'); } catch (e) { return []; } } function savePendingReopens(l) { try { localStorage.setItem('bp_pending_reopens', JSON.stringify(l)); } catch (e) {} } // @C43
  function reopenHeld(sid, tk) { var h = REOPEN_HOLD[sid]; return !!h && (!h.answered || h === tk); } // @C67 a done answer reads as the copy while her reopen is unanswered, or for a read whose own ticket is the hold still current
  function dropReopen(sid) { delete REOPEN_HOLD[sid]; savePendingReopens(pendingReopens().filter(function (x) { return x.sid !== sid; })); } // @C67 a Finish after the reopen supersedes it
  function reopenDayOf(sid, s) {   // the day this workout was done, as the phone holds it @C67 @C68
    try { var o = JSON.parse(localStorage.getItem('bp_week_' + CACHE_V + '_' + athlete) || 'null'); var w = ((o && o.sessions) || []).filter(function (x) { return String(x.session_id) === String(sid) && x.status === 'done'; })[0]; if (w && w.date) return String(w.date); } catch (e) {} // @C67
    return String((s && s.date) || ''); // @C67
  }
  function reopenCopy(sid) { return reopenFlip((SESSION && String(SESSION.session_id) === String(sid)) ? SESSION : cachedSession(sid, true)); } // @C67
  function reopenFlip(s) {   // a card, its done rounds put back to started, as the server's reopen does @C67
    if (!s) return null; try { s = JSON.parse(JSON.stringify(s)); } catch (e) { return null; } delete s.readonly; // @C67
    (s.slots || []).forEach(function (sl) { if (String(sl.status || '').toLowerCase() === 'done') sl.status = 'started'; }); // @C67
    return s;
  }
  function drainReopens() {   // the reopen behind her; offline it waits (C43) @C43 @C67
    if (REOPEN_INFLIGHT || !navigator.onLine) return Promise.resolve();// @C43
    var q = pendingReopens(); if (!q.length) return Promise.resolve();// @no
    var sid = q[0].sid; REOPEN_INFLIGHT = sid;   // in flight: a Finish waits behind it @C67
    return fetchJson(cfg.WEBAPP_URL + '?action=reopen&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token) + '&session_id=' + encodeURIComponent(sid)).then(function (d) {// @C67
      REOPEN_INFLIGHT = '';
      if (d && !d.ok && (d.error === 'offline' || d.error === 'server' || d.timeout)) return;   // stays queued: reconnect, launch and the 20 s tick re-send it @C43
      savePendingReopens(pendingReopens().filter(function (x) { return x.sid !== sid; })); var h = REOPEN_HOLD[sid]; if (h && d && d.ok) h.answered = 1; else delete REOPEN_HOLD[sid];   // the server answered: its state stands for reads asked from here (C67); a read holding an ok's ticket still reads the copy, a refusal's reads the server @C67
      if (d && !d.ok) {   // refused behind: back to what the server holds, the day done, as a refused tap leaves her (GRADER 15:57) @C67
        dayOver(sid);   // the day is done on the server: its clocks end @C67
        weekDrop(sid, 'done', true); var on = !!(h && h.scr && isCurrent(h.scr)), src = (h && h.copy) || (on ? SESSION : null); // @C67 redrawn only while the screen her reopen painted is current: another tab (Tell coach, Profile, the calendar) is hers, as on main
        var fin = pendingCompletes().some(function (x) { return x.sid === sid; });   // her own Finish since the tap: the screen is hers, as on main a refusal moves no screen @C67
        var dn = src ? JSON.parse(JSON.stringify(src)) : null; if (dn) { (dn.slots || []).forEach(function (sl) { sl.status = 'done'; }); dn.readonly = true; } // @C67
        var was = null; try { was = JSON.parse(localStorage.getItem(sessCacheKey(sid)) || 'null'); } catch (e) {}   // the open copy's landed marks: a set she logged since the tap stays marked, so the next open reads it (R765) @C43
        if (!dn || !copyPut(sessCacheKey(sid), JSON.stringify({ at: Date.now(), session: dn, landed: (was && was.landed && was.landed.length) ? was.landed : undefined }))) { try { localStorage.removeItem(sessCacheKey(sid)); } catch (e) {} } // a full phone drops the copy, never keeps a stale card (P4) @C67 @C43
        if (on && !fin && h && h.sum) { clearTimerBar(); newScreen(); renderSummary(h.sum[0], h.sum[1]); h.sum[2] = SUM_AT[2]; SUM_AT = h.sum; } else if (on && !fin) openSession(sid); // the screen a refused tap leaves her on; her summary keeps its record, so the server's summary still paints in place @C67
        reopenNo(d);   // main's line wherever she is, as main's refusal shows it @C67
      }
      return drainReopens();
    }).then(function () { try { drainCompletes(); } catch (e) {} }, function () { REOPEN_INFLIGHT = ''; try { drainCompletes(); } catch (e) {} }); // @machine:save a Finish behind a failed reopen leaves now, not on the 20 s tick
  }
  function reopenNo(d) { toast(d && d.error === 'reopen_window' ? 'A finished workout can be reopened only on the day it was done.' : 'Could not reopen this workout — try again.'); } // the line a refused reopen shows @C67
  function reopenSession(sid) {
    delete _errSent['event_begin|Begin Workout ' + sid]; delete _errSent['event_begin|Begin ' + sid];   // a Begin after a reopen is a new Begin: it is sent, with a word no earlier Finish names @C52
    var queuedFinish = pendingCompletes().some(function (x) { return x.sid === sid; });   // a Finish the server never had: nothing there to refuse @C67
    if (REOPEN_FROM_COPY) {// @C67
      var copy = reopenCopy(sid);
      if (copy && (queuedFinish || reopenDayOf(sid, copy) === regenToday())) {// another day asks the server as before (GRADER 15:57) @C68 @C67
        savePendingCompletes(pendingCompletes().filter(function (x) { return x.sid !== sid; }));   // a Finish still queued for it must not land on the reopened workout @C67
        REOPEN_HOLD[sid] = { copy: copy, sum: (SUM_AT && isCurrent(SUM_AT[2])) ? SUM_AT : null };// the screen she tapped from: her summary, else the done screen @C67
        if (!pendingReopens().some(function (x) { return x.sid === sid; })) savePendingReopens(pendingReopens().concat([{ sid: sid, at: new Date().toISOString() }])); // @C43
        var had = null; try { had = JSON.parse(localStorage.getItem(sessCacheKey(sid)) || 'null'); } catch (e0) {}   // the stored copy's landed marks ride on, so a relaunch reads her landed sets done (R765) @C43
        if (!copyPut(sessCacheKey(sid), JSON.stringify({ at: Date.now(), session: copy, landed: (had && had.landed && had.landed.length) ? had.landed : undefined }))) { try { localStorage.removeItem(sessCacheKey(sid)); } catch (e1) {} } // @C67 @C43 a full phone drops the done card, never keeps it stale (P4)
        weekDrop(sid, 'started', true);   // r811 P1: the held calendar reads the day started, as the server's week will @C67
        try { (window.__bpReopened = window.__bpReopened || []).push(sid); } catch (e3) {}   // j51 seam @no
        var hd = REOPEN_HOLD[sid]; openSession(sid, JSON.parse(JSON.stringify(copy))); hd.scr = SCREEN_SEQ; drainReopens(); return Promise.resolve(true);   // the screen the reopen painted: a refusal behind redraws only while it is current @C67
      }
    }
    var url = cfg.WEBAPP_URL + '?action=reopen&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token) + '&session_id=' + encodeURIComponent(sid);
    savePendingCompletes(pendingCompletes().filter(function (x) { return x.sid !== sid; }));   // a Finish still queued for it must not land on the reopened workout @C67
    return fetchJson(url).then(function (d) {
      if (d && d.ok) {// @C49
        weekDrop(sid, 'started', true);   // r811 P1: the held calendar reads the day started, as the server's week will @C67
        try { localStorage.removeItem('bp_sess_' + CACHE_V + '_' + athlete + '_' + sid); } catch (e2) {}
        try { (window.__bpReopened = window.__bpReopened || []).push(sid); } catch (e3) {}   // j51 seam @no
        openSession(sid); return true;
      }
      reopenNo(d); // @C67
      return false;
    }).catch(function () { toast('No connection — reconnect and try again.'); return false; }); // @machine:error
  }
  window.addEventListener('online', drainCompletes);
  window.addEventListener('online', function () { drainReopens(); }); // r811 P5: a reopen queued offline leaves on reconnect @C43
  setInterval(function () { if (navigator.onLine) { drainReopens(); drainCompletes(); } }, 20000);// @machine:save
  // FINISH-CLOSE (GRADER 12-08 04:48 item 9; qa/for-phil/FINISH-CLOSE.md holes 1 and 2): a Finish tapped and then the app closed
  // inside seconds sat in the queue until the 20 s tick — open, look, close inside 20 s and it never left — and when the queue
  // did deliver it, the calendar on screen still read the day "started" (only the tap's own send dropped the week cache).
  // Now (1) a queued Finish is sent at launch and on every return to the app (the boot call at the foot of this file and the
  // visibilitychange line below), and (2) a QUEUED Finish that lands drops the week cache exactly as the tap's own send does, re-reads
  // the week into it, and — only if the calendar is the screen on show — repaints it from that fresh copy (no spinner: the
  // copy is written before the repaint, so loadHome paints it and asks the server nothing). The tap's own send (sid ===
  // feltSid) keeps its own path below the Finish button. Double sends: `drainingC` still allows ONE drain in flight per page;
  // a re-sent Finish the server already took answers replay (Save.gs). Nothing new is drawn: the calendar paints the status
  // the server sent, as every launch already does. (Control: BP_FLAGS
  // FINISH_CLOSE_DRAIN=false.) Reversing line: set FINISH_CLOSE_DRAIN false (or delete it, completeLandedWeek, its
  // call in drainCompletes, and the boot and visibilitychange calls).
  var FINISH_CLOSE_DRAIN = true;    // ON 12-08 20:0x (GRADER 19:17 row 523): live as Coach Test, closes 0.2 s, 1 s (19:47) and 3 s (19:56) green 4/4 each. Reversing line: false @machine:save
  var HOME_SCREEN = 0;   // loadHome's screen ticket: the calendar is on show while isCurrent(HOME_SCREEN)
  function completeLandedWeek(sid) {
    if (!FINISH_CLOSE_DRAIN) return;// @no
    weekDrop(sid || '', sid ? 'done' : '');   // r811 P1: the queued Finish's day is patched done on her trained day, as the tap's own ok does   // R1385, as the tap's own send (ROW 707 item 4, OFF: held, marked stale) // @C67 the landed Finish patches its own day
    fetchJson(readUrl() + '?action=week&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token) + '&bg=landed')   // LANE G (G5): a refill behind her; a tap that joins it is still timed as hers (R1637)
      .then(function (d) {
        if (!(d && d.ok && d.sessions && d.sessions.length)) return;// @no
        try { localStorage.setItem('bp_week_' + CACHE_V + '_' + athlete, JSON.stringify({ at: Date.now(), plain: weekPlain(d), sessions: d.sessions })); } catch (e) {}
        if (HOME_SCREEN && isCurrent(HOME_SCREEN)) loadHome();// @C49
      }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (FINISH_CLOSE_DRAIN && !document.hidden && navigator.onLine) drainCompletes(); }); // @machine:save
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
  var WEEK_ROUND_DAYS = (function () { try { var n = Number(localStorage.getItem('bp_round_days')); return n > 0 ? n : 0; } catch (e) { return 0; } })(); // @cell:round_expiry_days
  function sendMove(sessionId, toDate) {
    var key = String(sessionId);
    if (MOVE_INFLIGHT[key]) return MOVE_INFLIGHT[key];// @machine:save
    var url = cfg.WEBAPP_URL + '?action=move&athlete=' + encodeURIComponent(athlete) +
      '&token=' + encodeURIComponent(token) + '&session_id=' + encodeURIComponent(sessionId) +
      '&to_date=' + encodeURIComponent(toDate);
    var p = fetch(url).then(function (r) { return r.json(); })
      .catch(function (err) {
        if (err && err.name === 'AbortError') return { ok: false, error: 'offline' }; // @machine:error
        return verifyMoved(sessionId, toDate);// @machine:save
      })
      .then(function (res) {
        delete MOVE_INFLIGHT[key];
        // R1490: a moved session may be re-laid under its new date — the copy this phone kept is no longer the board (j73 arm E)
        if (res && res.ok) { try { localStorage.removeItem(sessCacheKey(sessionId)); } catch (eMc) {} }// @no
        // K4-FELT (KPI 5, 12-02): and the server's copy is fetched into its place at once. June 12-01 moved a session to today,
        // tapped it ~10 s later onto an empty cache and waited the whole cold read (10.8 s, KPI 5's one open); this fetch lands
        // in that gap and the open's 500 ms poll paints it. Reversing line: delete the warmMoved call.
        if (res && res.ok) { warmMoved(sessionId); dayOver(key); }   // moved: its clocks end, no set under a day planned elsewhere; refused, they run on @C68
        return res; },
            function (e) { delete MOVE_INFLIGHT[key]; throw e; });// @no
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
  var DAY_MOVE_INSTANT = true;// @A148
  // C41 NOTHING READS MISSED (A150 pass, Phil 12-11 08:40): no reader of the calendar reads a day's status 'missed' (a close before 12-11 wrote it
  // on days never begun; the close writes it no more, and the serve sends such a day as 'planned'): it is a day not begun.
  var MOVE_PENDING = {};   // session id -> { from: the day the server has it on, to: the day she picked, sent: the day in flight, name }
  var MOVE_BACK = {};      // session id -> the line that says a move did not land
  function moveOverlay(sessions) {
    return (sessions || []).map(function (s) {// @C49
      var pm = MOVE_PENDING[String(s.session_id)];
      if (!pm || String(s.date) === pm.to) return s;// @A148
      return Object.assign({}, s, { date: pm.to }); // @C41
    });
  }
  function moveRepaint() { if (HOME_SCREEN && isCurrent(HOME_SCREEN)) loadHome(); }// @no
  function moveInstant(s, iso) {
    var sid = String(s.session_id), pm = MOVE_PENDING[sid];
    delete MOVE_BACK[sid];
    if (pm) pm.to = String(iso);// @C42
    else if (String(iso) !== String(s.date)) MOVE_PENDING[sid] = { from: String(s.date), to: String(iso), sent: '', name: s.name || s.theme || 'workout' }; // @A148
    moveRepaint();
    movePump(sid);
  }
  function movePump(sid) {
    var pm = MOVE_PENDING[sid];
    if (!pm || pm.sent) return;// @no
    if (pm.to === pm.from) { delete MOVE_PENDING[sid]; return; }   // picked back onto the day the server has: nothing to send @machine:save
    pm.sent = pm.to; BEHIND_CALL['move|' + sid] = 1;
    sendMove(sid, pm.sent).then(function (res) { return res; }, function () { return { ok: false, error: 'offline' }; }).then(function (res) {
      delete BEHIND_CALL['move|' + sid];
      var sent = pm.sent; pm.sent = '';
      if (res && res.ok) { pm.from = sent; patchWeekCacheDate(sid, sent); }// @no
      if (pm.to !== sent) { movePump(sid); if (MOVE_PENDING[sid]) return; }   // she picked again while this one was in flight: that day goes now @machine:save
      delete MOVE_PENDING[sid];
      if (!(res && res.ok)) {// @A148
        MOVE_BACK[sid] = 'Not moved. \u201c' + pm.name + '\u201d is back on ' + dowLabel(pm.from) + '. ' + moveErrText(res); // @A148
        if (!(HOME_SCREEN && isCurrent(HOME_SCREEN))) toast(MOVE_BACK[sid]);// @C49
      }
      moveRepaint();
    });
  }
  // The server's copy of a session the move just re-dated, into the cache the open paints from (R1490: never the pre-move copy).
  // A background call (bg=prefetch, 0 tries), the prefetch's own in-flight guard; a tap already opening it keeps its own fetch.
  function warmMoved(sid) {
    try {
      if (PREFETCH_INFLIGHT[sid]) return;// @no
      PREFETCH_INFLIGHT[sid] = 1;
      var _pk = reopenAsk(sid);   // her reopen's hold, taken as the open's read takes it @C67
      fetchJson(readUrl() + '?action=session&athlete=' + encodeURIComponent(athlete) + '&session_id=' + encodeURIComponent(sid) + '&token=' + encodeURIComponent(token) + '&bg=prefetch' + regenAskParam(), 0) // @no
        .then(function (data) { delete PREFETCH_INFLIGHT[sid]; if (data && data.ok && data.session && !cachedSession(sid) && !(reopenHeld(sid, _pk) && isDoneSession(data.session))) cacheSession(sid, data.session); })   // r811 P5: a done answer under her unanswered reopen never replaces the reopened copy @C67
        .catch(function () { delete PREFETCH_INFLIGHT[sid]; });
    } catch (eWm) {}
  }
  // Did the write land? The week route is the Plan's own answer. Unreachable or silent on this
  // session -> we still do not know, and 'offline' is the honest word for that.
  function verifyMoved(sessionId, toDate) {
    return fetchJson(readUrl() + '?action=week&athlete=' + encodeURIComponent(athlete) +
      '&token=' + encodeURIComponent(token)).then(function (d) {
        var ss = (d && d.sessions) || [];// @no
        for (var i = 0; i < ss.length; i++) {
          if (String(ss[i].session_id) === String(sessionId)) {// @machine:save
            return String(ss[i].date) === String(toDate)// @machine:save
              ? { ok: true, verified: true }// @machine:save
              : { ok: false, error: 'offline' };
          }
        }
        return { ok: false, error: 'offline' };
      }).catch(function () { return { ok: false, error: 'offline' }; });
  }
  var MOVE_ERR = {
    logged_cannot_move: 'That workout already has logged sets, so it stays put.', // @C43
    not_found: 'Could not find that workout to move.', // @machine:error
    forbidden: 'Access denied — check your link.', // @no
    offline: 'No connection — reconnect and try again.', // @machine:error
    bad_args: 'Something was missing. Try again.', // @machine:error
    past_window: 'That day is past this round — pick an earlier one.' // @C41
  };
  // R1428 — A REFUSAL THE ATHLETE CAN ACT ON SAYS WHICH DAY IS THE LAST ONE. The server now refuses a
  // move past the round's window end (L359: "a session is never dated past its round's window"), and a
  // refusal rendered as the generic 'Move failed — try again.' would invite exactly the retry loop Phil
  // ran on 2026-10-05: NINE move calls in three minutes from his own iPhone. The server hands back
  // `window_end`, so the message names the last lawful day instead of a dead end.
  function moveErrText(res) {
    var e = res && res.error;
    if (e === 'past_window' && res && res.window_end) { // @C41
      return 'That day is past this round — ' + dowLabel(res.window_end) + ' is the last day.';
    }
    return MOVE_ERR[e] || 'Move failed — try again.'; // @machine:error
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
      var w = window.__bpInflight; if (!w) return;// @no
      w.n += delta;
      if (delta > 0) { w.last = String(url).replace(/^.*[?&]action=/, '').split('&')[0].slice(0, 40) || 'no-action'; w.since = Date.now(); } // @no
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
  var READ_JOIN_ON = true;// @no
  var READ_JOINABLE = { session: 1, week: 1, plan: 1, profile: 1, exercises: 1, regen_status: 1, history: 1, summary: 1, exscheme: 1 }; // @no
  // AND A HUNG READ MAY NEVER WEDGE THE READS AFTER IT (R1077's defect class, the one this law could
  // have re-created wholesale). `fetchJson` without a budget rides a bare `fetch`, which has no timeout
  // of its own — an athlete's 2026-09-15 16:36 fetch never settled and wedged her drain for the rest of the
  // session. An entry is therefore joinable only inside its own first 20 s (the open watchdog's own
  // number, by which a round trip of 5-7 s has either landed or is not going to): past that a caller
  // opens its OWN request, exactly as today. The entry still dies on its settle, whenever that is.
  var READ_JOIN_MAX_MS = 20000;// @no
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
  var READ_BG_BLIND_ON = true;// @no
  function _bgOf_(url) { var m = String(url).match(/[?&]bg=([^&]*)/); return m ? String(m[1]) : ''; } // @no
  function _qKey_(url) { return READ_BG_BLIND_ON ? String(url).replace(/[?&]bg=[^&]*/g, '') : String(url); } // @no
  // The felt re-grade's one-line memory: the raw URL of a background read a tap has joined, the
  // instant of that tap, and the hidden-time reading at it. Read by the api_slow instrument, dropped
  // when the call it belongs to settles — so it can never grade a later read of the same URL.
  var READ_FELT = {};
  function _feltJoin_(url, t0, h0) { try { if (!READ_FELT[url]) READ_FELT[url] = { t0: t0, h0: h0 }; } catch (eFj) {} }// @no
  function _feltRead_(url) { try { return (READ_FELT && READ_FELT[url]) || null; } catch (eFr) { return null; } }// @no
  function _readAction_(url) { var m = String(url).match(/[?&]action=([a-z_]+)/i); return m ? String(m[1]).toLowerCase() : ''; } // @no
  function _writeEpochBump_(why) { READ_EPOCH += 1; try { window.__bpReadEpoch = { n: READ_EPOCH, why: String(why || ''), at: Date.now() }; } catch (eEp) {} } // @no
  // The seam the rig and j-journeys read: how many trips the law has saved this session, and whether a
  // read is open right now. Nothing in the app reads it (R1331's own rule for `__bpInflight`).
  try { window.BP_readjoin = function () { return { on: !!READ_JOIN_ON, joined: READ_JOIN_N, open: Object.keys(READ_INFLIGHT).length, epoch: READ_EPOCH }; }; } catch (eRJ) {}
  function _writeSettleBump_(p, why) {
    var f = function () { _writeEpochBump_(String(why) + ':settled'); };
    try { if (p && p.then) p.then(f, f); } catch (eWs) {}// @no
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
    try { var e = key && READ_INFLIGHT[key]; if (e && e.p === p) e.at = Date.now(); } catch (eRj) {}// @no
  }
  function _backoff_(ms) {
    return new Promise(function (res) { setTimeout(res, ms); }).then(function () {
      try { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return null; } catch (eK1) { return null; } // @no
      return new Promise(function (res2) {
        var seen = 0, fn = function () {
          try { if (document.visibilityState === 'hidden') return; } catch (eK2) {} // @no
          if (seen) return; seen = 1;// @no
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
    if (!_nojoin && _act) {// @no
      if (!READ_JOINABLE[_act]) _writeEpochBump_(_act);// @no
      else if (READ_JOIN_ON) {// @no
        _joinKey = _qKey_(url);   // R1637: the same question, whatever bookkeeping tag is on it
        var _live = READ_INFLIGHT[_joinKey];
        if (_live && _live.epoch === READ_EPOCH && (Date.now() - _live.at) < READ_JOIN_MAX_MS) {// @no
          READ_JOIN_N += 1;
          // R1637: an untagged caller is a TAP. The trip it just joined is a wait a kid felt, and the
          // instrument must say so — timed from here, which is when he tapped.
          if (_live.bg && !_bgOf_(url)) _feltJoin_(_live.url, Date.now(), _hiddenMs());// @machine:error
          return _live.p;
        }
      }
    }
    tries = (tries == null) ? 2 : tries;// @no
    var endBy = _endBy || (budgetMs > 0 ? Date.now() + budgetMs : 0);// @no
    var spent = function () { return !!endBy && Date.now() >= endBy; };
    if (spent()) return Promise.resolve({ ok: false, error: 'timeout', timeout: true }); // @machine:error
    _ifMark_(url, 1);
    var _ifDone = false, _ifEnd = function () { if (!_ifDone) { _ifDone = true; _ifMark_(url, -1); } };// @no
    var go = endBy ? fetchT(url, {}, Math.max(1, endBy - Date.now())) : fetch(url);// @no
    var _p = go.then(function (r) { _ifEnd(); return r; }).then(function (r) {
      return r.text().then(function (txt) {
        try { return JSON.parse(txt); } catch (e) { var er = new Error('server'); er._server = true; throw er; } // @machine:error
      });
    }).catch(function (err) {
      _ifEnd();   // R1331: release whether the fetch rejected or the JSON did — a counter that only counts up is worse than none
      if (tries > 0 && !(endBy && endBy - Date.now() <= 1200)) return _backoff_(1200).then(function () { _rejoinAt_(_joinKey, _p); return fetchJson(url, tries - 1, 0, endBy, 1); });   // K4-BGROT-UNTAGGED: 1200 ms AND a page someone is looking at — a retry onto a frozen page is the rot itself @machine:save
      if (spent()) return { ok: false, error: 'timeout', timeout: true }; // @machine:error
      return { ok: false, error: (err && err._server) ? 'server' : 'offline' }; // @machine:error
    });
    // R1636: the entry lives only while the call is in flight — retries included, because `_p` is the whole
    // chain — and dies on its own settle whatever the outcome. A later read of the same URL opens its own.
    if (_joinKey) {// @no
      READ_INFLIGHT[_joinKey] = { p: _p, epoch: READ_EPOCH, at: Date.now(), url: url, bg: _bgOf_(url) };   // R1637: the RAW url, because that is the leg the instrument times
      var _fin = function () { var e9 = READ_INFLIGHT[_joinKey]; if (e9 && e9.p === _p) delete READ_INFLIGHT[_joinKey]; try { delete READ_FELT[url]; } catch (eFd) {} };// @no
      try { _p.then(_fin, _fin); } catch (eFj) {}
    } else if (!_nojoin && _act && !READ_JOINABLE[_act]) {// @no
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
  var SERVER_HICCUP = 'The server hiccuped — it usually clears in a moment. Tap again.'; // @machine:error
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
  try { APP_VERSION = localStorage.getItem('bp_ver') || 'sw-unknown'; } catch (e) {} // @machine:error
  try { fetch('./sw.js', { cache: 'no-store' }).then(function (r) { return r.text(); })
    .then(function (t) {
      var m = t.match(/bp-shell-v\d+/);
      if (m) { APP_VERSION = m[0]; try { localStorage.setItem('bp_ver', m[0]); } catch (e) {} } // @machine:error
    }).catch(function () {}); } catch (e) {}
  var _errSent = {}, BEGUN = {};
  function reportError(kind, message, source, extra, keepalive) {
    try {
      var key = kind + '|' + String(message).slice(0, 120);
      if (_errSent[key]) return; _errSent[key] = 1;       // one report per distinct fault per session @machine:error
      if (kind === 'event_begin') { var bw = Math.random().toString(36).slice(2, 10), bs = String(message).replace(/^Begin (Workout )?/, ''); (BEGUN[bs] = BEGUN[bs] || []).push(bw); extra = 'b=' + bw; }   // row 923 (4): each Begin she taps carries its own word, and her Finish names the Begins tapped before it (sendComplete): a Begin that lands late is then no mark, with no clock read @C52
      // R631 test seam: the localhost guard below rightly keeps harness noise out of ErrorLog, but
      // j34 must still SEE that a failure reported itself — record the attempt where a journey can read it.
      try { (window.__bpErrLog = window.__bpErrLog || []).push(kind); } catch (eSeam) {}// @machine:error
      try { (window.__bpErrRows = window.__bpErrRows || []).push({ kind: kind, message: String(message || ''), extra: String(extra || '') }); } catch (eSeam2) {}   // D435: j38 reads the clock a row carries @machine:error
      if (!cfg.WEBAPP_URL || cfg.WEBAPP_URL.indexOf('REPLACE_') === 0) return; // @machine:error
      // A localhost app is NEVER a kid's phone (errorhygiene, 2026-08-18): the QA harness renders
      // real athletes' boards at 127.0.0.1 for screenshots, and every harness reload was landing in
      // ErrorLog under the real athlete's name — 15 rows polluting an athlete's and an athlete's error history
      // in one day. The harness sees its own errors in its own console; the ErrorLog is for devices.
      if (/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname)) return; // @machine:error
      var body = {
        action: 'clienterror', athlete: athlete || '(none)', kind: kind, // @machine:error
        message: String(message || '').slice(0, 900), source: String(source || '').slice(0, 300), // @machine:error
        device: navigator.userAgent, app_version: APP_VERSION,
        screen: (window.innerWidth + 'x' + window.innerHeight +
                 (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches ? ' standalone' : ' browser')), // @machine:error
        url: location.href.replace(/token=[^&]*/, 'token=***'),   // never log a token @machine:error
        // ALWAYS attach what was on screen. Phil's real crash reported `"Script error."` with no
        // message, no file and no line — the browser withholds detail for cross-origin scripts. That
        // is useless on its own, but "Script error. WHILE: opening a video, host=player.vimeo.com" is
        // actionable. The breadcrumb we already keep for crash detection is exactly that context.
        extra: (function () {
          var ctx = '';
          try {
            var c = localStorage.getItem('bp_crumb');
            if (c) { var o = JSON.parse(c); ctx = ' WHILE: ' + (o.state || '') + ' ' + (o.extra || ''); } // @machine:error
          } catch (e) {}
          var tag = '';
          try { if (localStorage.getItem('bp_journey') === '1') tag = '[source=journey] '; } catch (eJ) {}   // R875: a journey's row is never a kid's @machine:error
          // R1136 (Phil 2026-09-18 13:1x): a report sent from a browser driven by Playwright / WebDriver (the journeys, the UI harness,
          // the slow suite) is tagged even when the journey never set bp_journey — the server files every tagged row under QA_Harness,
          // never under the real athlete's name, so the rule-25 sensor (the KIDS line) reads phones only.
          try { if (typeof navigator !== 'undefined' && navigator.webdriver) tag = '[source=webdriver] ' + tag; } catch (eW) {} // @machine:error
          return (tag + String(extra || '') + ctx).slice(0, 900); // @machine:error
        })()
      };
      // keepalive (R1003's queue beacon): a report sent as the page goes away rides sendBeacon, else fetch keepalive — a plain
      // fetch is cancelled with the page and the one report that matters most (sets still queued at unload) never lands
      var payload = JSON.stringify(body);
      if (keepalive) {// @machine:error
        try { if (navigator.sendBeacon && navigator.sendBeacon(cfg.WEBAPP_URL, new Blob([payload], { type: 'text/plain;charset=utf-8' }))) return; } catch (eBk) {} // @machine:error
      }
      fetch(cfg.WEBAPP_URL, { method: 'POST', mode: 'no-cors', keepalive: !!keepalive,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: payload }).catch(function () {});
    } catch (e) {}
  }
  window.addEventListener('error', function (e) {
    reportError('onerror', e && e.message, (e && e.filename ? e.filename + ':' + e.lineno + ':' + e.colno : ''), // @machine:error
      e && e.error && e.error.stack);
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    reportError('unhandledrejection', (r && (r.message || r)) || 'unknown', '', r && r.stack); // @machine:error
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
    try { localStorage.setItem(CRUMB, JSON.stringify({ t: Date.now(), state: state, extra: extra || '' })); } catch (e) {} // @machine:error
  }
  function crumbClear() { try { localStorage.removeItem(CRUMB); } catch (e) {} }
  // A crumb is only evidence of a CRASH if the athlete came back to a dead tab quickly. iOS reclaims a
  // backgrounded tab hours later without firing pagehide, which leaves exactly the same crumb — and the
  // morning report then announced "previous run ended without a clean exit while: opening a video,
  // secondsAgo=7906". That is a phone doing normal phone things, reported as a crash two hours after a
  // video that played fine. Rule 14: Phil should never be the sensor, but a sensor that cries wolf is
  // worse than none, because the one real crash arrives in a column he has learned to skip.
  var CRUMB_FRESH_S = 180;// @machine:error
  function crumbActionable(agoS) { return agoS != null && agoS >= 0 && agoS <= CRUMB_FRESH_S; }
  var lastCrumb = null;   // what the app was doing before this load — the reload report needs it too
  try {
    var prev = localStorage.getItem(CRUMB);
    if (prev) {// @machine:error
      var p0 = {}; try { p0 = JSON.parse(prev); } catch (e) {}
      lastCrumb = p0;
      var agoS = p0.t ? Math.round((Date.now() - p0.t) / 1000) : null;// @machine:error
      if (crumbActionable(agoS)) {// @machine:error
        reportError('unclean_exit', 'previous run ended without a clean exit while: ' + (p0.state || 'unknown'), // @machine:error
          '', 'context=' + (p0.extra || '') + ' secondsAgo=' + agoS); // @machine:error
      }
      crumbClear();
    }
  } catch (e) {}
  try { window.BP_crumbActionable = crumbActionable; } catch (e) {}   // j5 asserts the age rule directly
  // A clean close, a backgrounded tab, or a normal navigation are all fine — clear the note.
  window.addEventListener('pagehide', crumbClear); // @machine:error
  window.addEventListener('beforeunload', crumbClear);
  var nav0 = null;
  try {
    nav0 = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    // Include WHAT THE APP WAS DOING (the crash breadcrumb) — Phil's 07-29 pair of reloads arrived
    // with no context ('type=reload' and nothing else), so a memory kill was a shrug instead of a
    // diagnosis. With the crumb, the report reads 'while: opening a video', which is a lead.
    if (nav0 && nav0.type === 'reload') { // @machine:error
      var rCtx = lastCrumb ? (' while=' + (lastCrumb.state || 'unknown') + (lastCrumb.extra ? ' ' + lastCrumb.extra : '')) : ''; // @machine:error
      reportError('reload', 'app reloaded (possible iOS memory kill)', '', 'type=' + nav0.type + rCtx);
    }
  } catch (e) {}

  // iOS evicts IndexedDB for sites it considers idle (roughly 7 days without a visit), and this
  // database holds SETS THE ATHLETE HAS LOGGED BUT NOT YET SYNCED. A kid who trains Friday with no
  // signal and reopens the app the following week could lose that session. Asking for persistent
  // storage is the documented mitigation; iOS grants it for home-screen installs. Best-effort — if
  // it is refused we are no worse off, and the queue still drains on every launch.
  try {
    if (navigator.storage && navigator.storage.persist) {// @machine:save
      navigator.storage.persisted().then(function (already) {
        if (!already) return navigator.storage.persist();// @machine:save
      }).catch(function () {});
    }
  } catch (e) {}
  var DB;
  function idb() {
    if (DB) return Promise.resolve(DB);// @machine:save
    return new Promise(function (res, rej) {
      var r = indexedDB.open('bp-logger', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('queue', { keyPath: 'log_id' }); }; // @machine:save
      r.onsuccess = function () { DB = r.result; res(DB); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function qStore(mode) { return idb().then(function (db) { return db.transaction('queue', mode).objectStore('queue'); }); }
  // ══ R1000 — REGEN v1 (Phil's BUILD ORDER 2026-09-12 06:45, ITEM 2 — RECORD-AND-SHOW ONLY; the copy below is his §2 verbatim). ══
  // The card appears once per athlete per date at workout open, before the first set is tapped; the workout renders behind it;
  // Skip is one tap, always visible; a reopen of the same date shows no card. Start-with-taps or Skip queues
  // ONE row through the existing session-save path (qAdd → drain → the log POST; flag 'regen'); the server writes her pain
  // answer to the Regen Log (C12). Nothing here touches the served workout. The FUEL card is deleted (Phil 12-12 08:19, row 638). On for every phone (Phil's 09:47 acceptance).
  // `&regen=0` on a link or localStorage bp_regen_on = '0' keeps the card off one phone (a journey, a coach check; 22 journeys use it).
  var REGEN_ON = (function () { try { if (/[?&]regen=0(&|$)/.test(location.search) || localStorage.getItem('bp_regen_on') === '0') return false; return true; } catch (e) { return true; } })(); // @A65
  var REGEN_TODAY = {};   // date → {logged} known to this phone (localStorage-backed: 'bp_regen_<athlete>_<date>')
  function regenKey(d) { return 'bp_regen_' + athlete + '_' + d; }
  function regenRemember(d, st) { REGEN_TODAY[d] = st; try { localStorage.setItem(regenKey(d), JSON.stringify(st)); } catch (e) {} }
  function regenKnown(d) { if (REGEN_TODAY[d]) return REGEN_TODAY[d]; try { var v = localStorage.getItem(regenKey(d)); if (v) return (REGEN_TODAY[d] = JSON.parse(v)); } catch (e) {} return null; }// @no
  // Phil 2026-09-16 item 16: "A log row is dated the day it was logged, my clock." The regen date is the phone's own calendar date at
  // the tap — never the session's date (a Thursday board opened on Tuesday logged a Thursday row). The server accepts a date within a
  // day of its own today and otherwise stamps today; the card keys on this date. j42 arm L1.
  function regenToday() { var t = new Date(); return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); } // @C68
  // PAIN-ROUND (GRADER 12-22 row 899, BUILD (a), C12 'Pain is asked again at the first open of each round'): the card was asked once a DAY
  // (the key above is athlete + date). Flag on: it is asked at her first open of each ROUND on this phone, keyed athlete + the round's
  // number (C70 'A round is known by the number in its name'; the week answer's `round` on each day, Serve.gs week, kept in this phone's
  // week copy, so the key needs no fetch), and never again in that round on this phone once she answered or tapped Skip (C12 'Skipping it
  // saves no number': a skip is her answer to that round's ask, no number goes up). A re-lay keeps the round's number, so it asks nothing;
  // a round built mid-day asks again the same day; a finished day (the week copy reads it done) asks nothing. Another phone's answer of
  // today still takes the card down (the Regen Log's row for today), unless this phone itself answered today, for the round before.
  // THE CARD IS THE SAME CARD: only when it shows changes. No round number known (an engine before the field, no week copy) = once a day,
  // as before. Reversing line: PAIN_EACH_ROUND_ON = false.
  var PAIN_EACH_ROUND_ON = true;   // @C12 on 12-22 (GRADER row 899; the week's `round` field is on the door). Reversing line: false
  function painRoundKey(n) { return 'bp_painround_' + athlete + '_' + n; }
  // The key's value is the day she answered. A round number that comes round again (a re-onboard restarts at 1) cannot wear an old key: a
  // key answered more than one round's length (his round_expiry_days, as the week read serves it) before this round's first day was another
  // round of that number (C41 'A round runs round_expiry_days ... from the day it is built'), and asks again.
  function painWeek() {   // this phone's week copy, its days that carry a round number; none (flag off, no copy, an engine before the field) = once a day, as before
    if (!PAIN_EACH_ROUND_ON) return []; // @C12
    try { var wk = JSON.parse(localStorage.getItem('bp_week_' + CACHE_V + '_' + athlete) || 'null'); return ((wk && wk.sessions) || []).filter(function (q) { return q && Number(q.round) > 0; }); } catch (e) { return []; } // @C70
  }
  function painFirsts(ss) { var f = {}; ss.forEach(function (q) { var n = Number(q.round), d = String(q.date || '').slice(0, 10); if (d && (!f[n] || d < f[n])) f[n] = d; }); return f; } // @C41 each round's first day
  function painRoundOn(ss, day) {   // the round running on a day: the one whose first day is the latest not after it (C41 'from the day after the last round ended'); null = none
    var f = painFirsts(ss), best = null; Object.keys(f).forEach(function (k) { var n = Number(k); if (f[n] <= day && (best == null || f[n] > f[best] || (f[n] === f[best] && n > best))) best = n; }); return best; // @C41
  }
  function painRoundOf(ss, sid) {   // { n: this day's round number, done: the week copy reads the day done, first: the round's first day } or null (none known)
    var x = ss.filter(function (q) { return String(q.session_id) === String(sid); })[0]; // @no
    return x ? { n: Number(x.round), done: x.status === 'done', first: painFirsts(ss)[Number(x.round)] || '' } : null; // @C70
  }
  function painRoundAsked(n, first) {
    try { var v = localStorage.getItem(painRoundKey(n)); if (!v) return false; // @no
      if (first && WEEK_ROUND_DAYS > 0 && /^\d{4}-\d\d-\d\d$/.test(v) && v < new Date(Date.parse(first + 'T12:00:00Z') - WEEK_ROUND_DAYS * 864e5).toISOString().slice(0, 10)) return false; // @C41 @cell:round_expiry_days an older round of this number
      return true; } catch (e) { return false; } // @no
  }
  function painRoundRemember(n, day) { if (n == null) return; try { localStorage.setItem(painRoundKey(n), day || regenToday()); } catch (e) {} } // @no
  // One time per athlete, the first open that knows her rounds: the old once-a-day keys (`bp_regen_<athlete>_<date>` = {logged}, no round on
  // them) become the round's key of the round that ran that day, so a round she already answered is not asked again the day this ships, nor
  // the day the week's `round` first reaches a phone that answered without it.
  function painSeed(ss) {
    try { var sk = 'bp_painround_seed_' + athlete, pre = 'bp_regen_' + athlete + '_', ks = []; if (!ss.length || localStorage.getItem(sk)) return; // @no
      for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf(pre) === 0 && /^\d{4}-\d\d-\d\d$/.test(k.slice(pre.length))) ks.push(k); } // @no
      ks.sort().forEach(function (k) { var v = JSON.parse(localStorage.getItem(k) || 'null'), day = k.slice(pre.length); if (v && v.logged && v.rn == null && !v.unk) painRoundRemember(painRoundOn(ss, day), day); }); // @C12 @C41
      localStorage.setItem(sk, regenToday()); } catch (e) {} // @no
  }
  // R1612 (K5, 2026-10-15) — THE CARD'S ROUND TRIP RIDES THE OPEN'S OWN REQUEST. an athlete's phone timed her
  // REGEN card at 17.6 s today (`card_ms=17585`) against a board that painted at 8.6 s (`open_ms=8604`):
  // `regenCardMaybe` is called FROM the paint, so its `action=regen_status` is a SECOND cold platform hop,
  // serial behind the first. Measured live on the deployed build (`scripts/req-timing.sh an athlete`): that hop
  // is 5347-6850 ms of platform to do 605-625 ms of work, while the session request beside it pays
  // 8400/4310 ms of platform for 89/74 ms. So the status is asked for ON the open (`&regen_date=`) and the
  // card paints off the answer already in hand — the request is REMOVED, not warmed, which R1361 proved is
  // the only thing that helps on this path.
  // ASKED ONLY WHEN THE CARD COULD COME OF IT, so the engine reads the Regen Log for nobody else: no
  // remembered logged row for today (that case paints no card, the `known && known.logged` line below). THE DATE IS THIS PHONE'S OWN LOCAL DAY — the Regen row is
  // dated the day it is logged (Phil 2026-09-16 item 16) and a server-side guess would hand a kid training
  // at 23:4x the wrong day's card.
  function regenAskParam() {
    if (!REGEN_ON) return ''; // @A65
    try { var d = regenToday(), k = regenKnown(d); if (k && k.logged) return ''; return '&regen_date=' + encodeURIComponent(d); } catch (e) { return ''; } // @no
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
  function regenQueue(d, taps, skipped) {
    var sid = SESSION && SESSION.session_id;
    var row = { log_id: uuid(), session_id: sid || '', complex_name: '', exercise: '', set_no: '', side: '', target_load: '', target_reps: '', // @machine:save
                actual_load: '', actual_reps: '', flag: 'regen', regen_date: d, regen: JSON.stringify(skipped ? { skipped: true } : taps), app_ver: APP_VERSION }; // @machine:save
    qAdd(row).then(function () { drain(); }).catch(function () {});
  }
  // ══ F20 (Phil 2026-11-04, verbatim: "the regen card shrinks to one tap in the intro, since nobody logs it; the pain ask
  // (F3) lives on it.") + his A61 A: PAIN is the whole card. 0 asks nothing more and the workout opens on that tap; 1 or
  // higher opens Where (SESSION.pain_areas, his own vocabulary, the same one the skip's pain row reads) and the area tap
  // opens it. Skip stays (R1304, his own line) and logs a skip. THE ROW IS A SKIP THAT CARRIES A NUMBER: sleep, fuel,
  // tissue and reset were not asked, so they are blank and never zeros, and an engine that cannot read `pain` still
  // writes a lawful skip. His 09-08 hurt rule stands: the number tells him and moves no level.
  // PAIN-WORDS (GRADER 12-08 16:59 row 513 item 2, Phase 3 #8): a kid's "left thigh" maps to nothing. Both pain asks become
  // tiles of his Regions key words (pain_words) then Left · Right · Both: the PAIN card before a workout (its Where tap no
  // longer sends; the side tap does) and Tell coach's 'New pain or injury' (no free line while a word list is known). Both
  // send the word the way the skip's note already writes it, "Knee L"; the doors are unchanged. The list is kept on the
  // phone from the last session read, so Tell coach has it before a workout opens; no list known = today's free line.
  // A144 pass with two changes (Phil 12-09 05:42): 'Middle' is 'Both' (sends "Knee both"), every word asks its side, Neck too; and a
  // tile only for a Regions word his Library's T1 tags carry on at least one lift (C12: the word names lifts), the serve's
  // pain_words, so Shin and Thoracic leave until he tags a lift. A serve without pain_words = no tiles known = today's free line.
  // KID SCREEN (C49): false until the Phase 3 ship. Reversing line: false.
  var PAIN_TILES_LR = true;   // A144 PASS, shipped on GRADER 12-16 11:53 row 724 ('until Phase 2 closes' named no Canon id); reversing line: false// @C49
  function painAreas() {
    var a = (SESSION && SESSION.pain_words && SESSION.pain_words.length) ? SESSION.pain_words : null;// @A144
    if (a) { try { localStorage.setItem('bp_pain_words', JSON.stringify(a)); } catch (e) {} return a; } // @no
    try { a = JSON.parse(localStorage.getItem('bp_pain_words') || 'null'); } catch (e) { a = null; } // @no
    return (a && a.length) ? a : [];// @A144
  }
  // Where, then which side: one tile row each; a side tap answers. cls is the chip class of the card it sits on.
  function painSideTiles(box, cls, area, pick) {
    var old = box.querySelector('.pain-side-q'); if (old) old.remove(); // @C49
    var q = el('div', 'pain-side-q'), r = el('div', 'regen-row pain-sides');
    q.appendChild(el('div', 'regen-qt', area + ': which side?'));
    [['Left', ' L'], ['Right', ' R'], ['Both', ' both']].forEach(function (sd) { // @A144
      var c = el('button', cls, sd[0]); c.type = 'button';
      c.addEventListener('click', function () { [].slice.call(r.children).forEach(function (x) { x.classList.toggle('on', x === c); }); pick(area + sd[1]); });
      r.appendChild(c);
    });
    q.appendChild(r); box.appendChild(q);
  }
  function regenOneTapCard(d, rn) {
    var wrap = el('div', 'regen-wrap onetap'), card = el('div', 'regen-card');
    var row = el('div', 'regen-row'), s = el('div', 'regen-q'), h = el('div', 'regen-qh');
    h.appendChild(el('span', 'regen-qh-t', 'PAIN')); s.appendChild(h);
    s.appendChild(el('div', 'regen-qt', 'Anything hurt right now? 0 = nothing. Coach sees this.')); // @A65
    function done(pain, where) {
      if (pain == null) regenQueue(d, null, true);// @C12
      else regenQueue(d, { skipped: true, pain: pain, where: where || '' }, false); // @C12
      regenRemember(d, rn != null ? { logged: true, rn: rn } : { logged: true }); // @C12 the day's answer carries its round
      painRoundRemember(rn, d);   // @C12 her answer or her skip is this round's ask, answered: not asked again until the next round
      wrap.remove();
    }
    var whereBox = null, areas = PAIN_TILES_LR ? painAreas() : (SESSION && SESSION.pain_areas && SESSION.pain_areas.length) ? SESSION.pain_areas : [];// @A65
    for (var n = 0; n <= 10; n++) (function (v) {// @A65
      var b = el('button', 'regen-chip one', String(v)); b.type = 'button';
      b.addEventListener('click', function () {
        if (v === 0 || !areas.length) { done(v, ''); return; } // @A65
        [].slice.call(row.children).forEach(function (x) { x.classList.toggle('on', x === b); });
        if (whereBox) whereBox.remove();// @C49
        whereBox = el('div', 'regen-where');
        whereBox.appendChild(el('div', 'regen-qt', 'Where?')); // @A65
        var w = el('div', 'regen-row');
        areas.forEach(function (nm) { var c = el('button', 'regen-chip one', nm); c.type = 'button'; c.addEventListener('click', function () {
          if (!PAIN_TILES_LR) { done(v, nm); return; }// @C12
          [].slice.call(w.children).forEach(function (x) { x.classList.toggle('on', x === c); });
          painSideTiles(whereBox, 'regen-chip one', nm, function (word) { done(v, word); }); // @A144
        }); w.appendChild(c); });
        whereBox.appendChild(w); s.appendChild(whereBox);
      });
      row.appendChild(b);
    })(n);
    s.appendChild(row); card.appendChild(s);
    var skip = el('button', 'regen-skip', 'Skip'); skip.type = 'button'; // @A65
    skip.addEventListener('click', function () { done(null); });
    h.appendChild(skip);   // R1304: on the glass at 390x664 whatever Where adds below, so it rides the card's own head and never its foot
    wrap.appendChild(card);
    return wrap;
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
    var slots = (s && s.slots) || [];// @C49
    for (var i = 0; i < slots.length; i++) {
      var exs = slots[i].exercises || [];// @C49
      for (var j = 0; j < exs.length; j++) {
        var lg = exs[j].logged;
        if (lg && typeof lg === 'object') { for (var k in lg) { if (Object.prototype.hasOwnProperty.call(lg, k)) return true; } } // @C49
      }
    }
    return false;
  }
  function regenCardMaybe(s, stPre) {
    if (!REGEN_ON || !s || !s.date) return;// @C49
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
    if (sessionHasLoggedSets(s)) return;// @C49
    var d = regenToday(), sid0 = String(s.session_id || '');   // item 16 (Phil 2026-09-16): the row is dated the day it is logged, not the board's date @C68
    var known = regenKnown(d), ss = painWeek(), pr = painRoundOf(ss, sid0), rn = pr ? pr.n : null, mineToday = false;   // mineToday: this phone answered today, for another round @C12
    if (pr) {   // @C12 'asked again at the first open of each round'
      painSeed(ss);
      if (pr.done || painRoundAsked(rn, pr.first)) return;   // @C12 a finished day, or a round already asked on this phone, asks nothing
      if (known && known.logged) {   // @C12 this phone holds an answer of today
        if (known.unk) return;   // @C12 another phone's answer of today, its round not known: nothing more today, the round's ask stays open
        if (known.rn === rn || (known.rn == null && painRoundOn(ss, d) === rn)) { regenRemember(d, { logged: true, rn: rn }); painRoundRemember(rn, d); return; }   // @C12 @C41 answered today before the round's number reached this phone: it was this round's answer
        mineToday = true;   // @C12 answered for the round before; this round was built since
      }
    }
    else if (known && known.logged) return;   // today's row is already on this phone: nothing to ask, nothing to read back @C49
    if (app.querySelector('.regen-wrap')) return; // @no
    // R1612: ONE settle body, two ways in — the answer that rode the open's own request (`stPre`) and the
    // answer its own fetch brings. Hoisted and not copied: a card built by a second copy of this would
    // drift from the fetched one the first time either changed, and it is the card a kid answers.
    // The door's row(s) of today, read against this round (PAIN-ROUND): 'day' = no round known (once a day, as before); 'this' = an answer to this
    // round (the row's session is a day of it); 'other' = answered for another round, this round still asks; 'unknown' = the door named no
    // session or one this phone's week copy does not hold: no card today, and the round's key is NOT written (a row of the round before must
    // never close a round built since, on a second phone).
    function painSays(st) {
      if (rn == null) return 'day'; // @C12
      var hit = false, unk = !(st.sessions && st.sessions.length); // @C12
      (st.sessions || []).forEach(function (x) { var q = painRoundOf(ss, x); if (!q) unk = true; else if (q.n === rn) hit = true; }); // @C12 @C70
      return hit ? 'this' : (unk && !mineToday) ? 'unknown' : 'other'; // @C12
    }
    function painTake(how) { regenRemember(d, how === 'this' ? { logged: true, rn: rn } : how === 'unknown' ? { logged: true, unk: true } : { logged: true }); if (how === 'this') painRoundRemember(rn, d); } // @C12
    function settle(st) {
        if (!(SESSION && String(SESSION.session_id || '') === sid0)) return;   // the athlete moved on (to another board) @no
        if (st && st.ok && st.logged && painSays(st) !== 'other') {// @C49 @C12 (other: today's row answers the round before; a round built since asks again)
          painTake(painSays(st)); // @no
          return;
        }
        if (app.querySelector('.regen-wrap') || !document.querySelector('.ex-row')) return; // @no
        if (sessionHasLoggedSets(SESSION)) return;   // R1292: a set landed, or the fresh payload arrived, while the status read was in flight @C49
        if (REGEN_LOGS_SINCE_OPEN > 0) {   // R1078: the athlete has started — a late card never covers a workout in progress @C49
          try {
            var msLate = REGEN_OPEN_T0 ? (Date.now() - REGEN_OPEN_T0) : 0;// @machine:error
            try { (window.__bpErrLog = window.__bpErrLog || []).push('regen_card_skipped'); } catch (eSk) {}   // j49 seam @machine:error
            if (msLate > OPEN_SLOW_REPORT_MS && !REGEN_OPEN_REPORTED) { reportError('workout_open_slow', 'REGEN card skipped — the status read settled after ' + (msLate / 1000).toFixed(1) + 's, after the first logged set (R1078)', s.session_id || '', 'card_ms=' + msLate); } // @machine:error
            REGEN_OPEN_REPORTED = true;   // R1228: one measurement per open, reported or not (see below)
          } catch (eL) {}
          return;
        }
        app.appendChild(regenOneTapCard(d, rn));
        try {
          var msCard = REGEN_OPEN_T0 ? (Date.now() - REGEN_OPEN_T0) : 0;// @machine:error
          // R1228: ONE measurement per open, whether it reported or not. The refresh render behind a
          // cached paint re-runs this fetch, and timing THAT against the tap reported a 35 s "card
          // paint" the athlete never waited for — a false row on the SLOW OPENS line that graded
          // an athlete. The first card (or first skip) settles the open's card latency; later repaints of
          // the same open are refreshes, not opens.
          if (msCard > OPEN_SLOW_REPORT_MS && !REGEN_OPEN_REPORTED) { reportError('workout_open_slow', 'REGEN card painted after ' + (msCard / 1000).toFixed(1) + 's (over the 8 s cell workout_open_max_s)', s.session_id || '', 'card_ms=' + msCard); } // @machine:error
          // K5-CLOCKUNWRITTEN item (1): the card's clock for EVERY first card of an open, beside the
          // over-cell error row and never instead of it — the line above still fires with the same
          // number, so nothing watching for the 8 s case loses its row. R1228's one-measurement-per-open
          // law is the same guard the line above uses, read BEFORE the flag below is set.
          // THE PAINT SITE AND NOT THE SKIP SITE, and that is the whole care in this cut: R1078's branch
          // 14 lines up reports a card the athlete NEVER SAW because he had already logged a set, so he
          // stood still for none of those seconds. Writing a clock there would invent a wait, which is
          // the one thing this row's own law forbids in either direction.
          if (!REGEN_OPEN_REPORTED) reportOpenClock(s.session_id || '', msCard, 'card'); // @machine:error
          REGEN_OPEN_REPORTED = true;
        } catch (eT) {}
    }
    // R1612: the status rode the session answer — the card paints with NO round trip at all. `for_date` is
    // the day the engine built it FOR (the phone's own, sent up on the open), so a payload built the other
    // side of midnight can never paint today's card. PROGRESSIVE, NEVER A SWAP: no field, a wrong date, a
    // cached copy from before this build or a flag that is off all fall through to the fetch below, which
    // is exactly today's behaviour — the slow path is the FALLBACK, so this can make an open no worse.
    if (stPre && stPre.ok && String(stPre.for_date || '') === d) { try { settle(stPre); } catch (eRs) {} return; } // @no
    // PHONE-1208 (b2): the card is asked AT ONCE when this phone holds no answer for today, and the server read only
    // WITHDRAWS it (see CHECKIN_AT_ONCE_ON).
    var askedNow = false;
    if (CHECKIN_AT_ONCE_ON && !REGEN_LOGS_SINCE_OPEN) {// @A140
      try { settle({ ok: true, logged: false, for_date: d }); } catch (eNow) {}
      askedNow = !!app.querySelector('.regen-wrap');
    }
    if (REGEN_RIDE_PENDING) return;   // R1637: the open's own read is carrying this very question — its answer calls back here @no
    fetchJson(readUrl() + '?action=regen_status&athlete=' + encodeURIComponent(athlete) + '&date=' + encodeURIComponent(d) + '&token=' + encodeURIComponent(token))
      .then(askedNow ? checkinWithdraw : settle).catch(function () {});   // offline: no card, no state change — the workout stands @no
    // the server's answer to a card painted at once: another phone (or the coach) already has today's row -> take the card
    // down if she has not touched it, and remember the row exactly as settle does; otherwise the card stands as painted
    function checkinWithdraw(st) {
      if (!(st && st.ok && st.logged) || painSays(st) === 'other') return;// @C49 @C12
      if (!(SESSION && String(SESSION.session_id || '') === sid0)) return; // @no
      var wrap = app.querySelector('.regen-wrap');
      if (wrap && wrap.querySelector('.regen-chip.on')) return;   // she is mid-answer: her answer stands and goes up as well @C49
      painTake(painSays(st)); // @no
      if (wrap) wrap.remove();// @C49
    }
  }
  // PHONE-1208 (b2) (GRADER 12-08 04:48 row 479 item 10, "the check-in card"): on an open painted from the phone's copy the
  // card waited for its own `regen_status` read (or the session answer's ride-along), 2.5-6.0 s after the board was already
  // up (PHONE-FELT.md: Linnea 4.5/3.6/2.5 s, June 3.6 s, Phil 4.7 s). The card it paints never needed that answer: the
  // one-tap PAIN card reads nothing from the server but "is there a row for today already". So, flag on, when this phone
  // holds no answer for today the card is painted WITH the board; the server read that used to paint it now only takes it
  // down, untouched, if another phone already answered today. A KID-SCREEN CHANGE (the card arrives at the tap, not seconds
  // later; on a two-phone day it can arrive and leave): held off every phone until its 390px shots are approved
  // (qa/for-phil/phone-1208/). Reversing line: CHECKIN_AT_ONCE_ON = false.
  var CHECKIN_AT_ONCE_ON = true;    // ON 12-08 19:3x (GRADER 19:03 row 522; A140, A141 pass Phil 19:02) @C49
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
  var HIST_FRESH_MS = 10 * 60 * 1000;// @no
  // Reversing line: HIST_FRESH_MS = 0 restores the unconditional refetch (every cache reads stale).
  function histEpoch() { try { return Number(localStorage.getItem('bp_hist_epoch')) || 0; } catch (eHE) { return 0; } } // @no
  function histTouch() { try { localStorage.setItem('bp_hist_epoch', String(Date.now())); } catch (eHT) {} }
  function histCacheFresh(at) { var n = Number(at) || 0; return n > 0 && (Date.now() - n) <= HIST_FRESH_MS && n >= histEpoch(); }// @no
  try { window.BP_histFresh = histCacheFresh; } catch (eHS) {}   // j69 seam
  var TOUCHED_SID = {};   // a day with any queued line this page life is begun on the phone (C43 'A set saved on the athlete's phone and not yet sent counts as logged') @C43
  function qAdd(row) { try { histTouch(); if (row && row.session_id) TOUCHED_SID[row.session_id] = 1;   /* R1359: this athlete's own new set makes every cached history stale, whatever its age */ // @C43 @machine:save
    if (row && row._q_at == null) row._q_at = Date.now(); if (row && !row.tapped_at && row._q_at) row.tapped_at = new Date(Number(row._q_at)).toISOString(); if (row && row.log_id) qMirrorAdd(row.log_id); trainedStamp(row); } catch (eQa) {}   // when it was queued — the beacon reports only what has sat unsent (an athlete 09-12 15:0x: four reports of sets that drained seconds later); the mirror (L381 as amended 09-15) records every id that entered. R1215 (Phil 2026-09-21 item 3): the tap time RIDES THE POST as tapped_at — persisted here so every send path (drain, unload delivery) carries it and the server can refuse a replay from a prior day (stale_action; the refused read-back then drops it through the queue_dropped door) @machine:save
    return qStore('readwrite').then(function (s) { return new Promise(function (res) { s.put(row); s.transaction.oncomplete = res; }); }); }
  function qAll() { return qStore('readonly').then(function (s) { return new Promise(function (res) { var rq = s.getAll(); rq.onsuccess = function () { res(rq.result || []); }; }); }); } // @no
  try { window.BP_qCount = function () { return qAll().then(function (r) { return r.length; }); }; } catch (e) {}   // j20 asserts a tap really queued
  // R1003 (an athlete 2026-09-10): her third Pullups set never reached the Workbook — the server refused nothing, the phone wrote no
  // unconfirmed-send row, and the morning report said zero device errors. A set that never leaves the phone must report itself
  // (rule 14: Phil is never the sensor). When the page goes away with sets still queued, the phone reports `queue_pending` with
  // their coordinates, on a transport that survives the unload (sendBeacon / keepalive). Once per distinct set of ids per session.
  var QUEUE_BEACON_MIN_AGE_MS = 45000;   // a row unsent this long at unload is a set the phone is failing to deliver, not a set between taps @machine:error
  // R1077: the page going away is the last chance to DELIVER, not only to report. Every queued row rides out with the unload
  // (fetch keepalive — the transport the report itself uses) so a wedged drain still hands the sets to the Workbook; the
  // server's log_id idempotence (hard rule 4) makes a second copy harmless. Chunked under the keepalive body cap.
  var QUEUE_DELIVER_CHUNK = 24;// @machine:save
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
      var live = (rows || []).filter(function (r) { return r && r.log_id; });// @no
      if (why !== 'pagehide') { // @machine:save
        var nowH = Date.now();
        live = live.filter(function (r) { var t = INFLIGHT && INFLIGHT[r.log_id]; return !(t && (nowH - t) < INFLIGHT_MS); });
      }
      if (!live.length || !cfg.WEBAPP_URL || cfg.WEBAPP_URL.indexOf('REPLACE_') === 0) return; // @no
      var ids = live.map(function (r) { return String(r.log_id || '').slice(0, 8); }); // @no
      try { (window.__bpQueueSent = window.__bpQueueSent || []).push({ why: why, ids: ids }); } catch (eS) {}   // j48 seam @no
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
        var sets = (rows || []).filter(function (r) { return r && r.exercise && String(r.flag || '') !== 'regen' && (r._q_at == null || (nowQ - Number(r._q_at)) >= QUEUE_BEACON_MIN_AGE_MS); }); // @machine:error
        if (!sets.length) return;// @machine:error
        var ids = sets.map(function (r) { return String(r.log_id || '').slice(0, 8); }).sort().join(','); // @no
        var what = sets.slice(0, 6).map(function (r) { return r.exercise + (r.set_no !== '' && r.set_no != null ? ' set ' + r.set_no : '') + (r.side ? ' ' + r.side : ''); }).join(', '); // @no
        reportError('queue_pending', sets.length + ' row(s) still queued at ' + why + ' — ' + what, 'queueBeacon', 'ids=' + ids, true);
      }).catch(function () {});
    } catch (e) {}
  }
  try {
    window.addEventListener('pagehide', function () { queueBeacon('pagehide'); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') queueBeacon('hidden'); }); // @machine:save
  } catch (eQB) {}
  // j33 needs the queue's COORDINATES, not just its depth. The round Update deliberately commits
  // every row, including sets that were never logged, so a depth delta cannot tell a lawful new set
  // from the re-fire of one already committed — and the first cut of that journey read the delta and
  // called a legitimate set-4 commit a duplicate.
  try {
    window.BP_qRows = function () {
      return qAll().then(function (r) {
        return (r || []).map(function (x) {// @no
          return { sid: x.session_id, ex: x.exercise, set: x.set_no, side: x.side,
                   load: x.actual_load, reps: x.actual_reps, flag: x.flag };
        });
      });
    };
  } catch (e) {}
  // R765 (C43): a line that leaves the queue (landed, refused or undone) marks its session's cached copy: from here the server holds
  // it and the queue no longer does, so the copy, taken before it, would paint the set open in a new page life. The mark carries what
  // seedFromQueue keeps for a queued set (its key and its numbers): online the open does not paint a marked copy (the fetch paints);
  // offline it paints it with those sets done, so a dropped connection never strands her (attack 3). Reversing line: delete
  // lineRemember, LINE_SID, the forEach below and the `landed` branch in openSession.
  var LINE_SID = {}, LANDED = [], LOGGED_K = {}, MARKED = {}, TIMER_ASK = {};   // MARKED: the exercises of a day a skip or its undo landed on in this page's life; TIMER_ASK: a card's newest ask of its rounds @C55
  function lineRemember(r) {
    if (!r || !r.log_id || !r.session_id || LANDED.some(function (x) { return x.id === r.log_id; })) return;// @machine:save a line that landed is not on its way again, though the queue was read before it left it
    var kq = lineKey(r), at = Number(r._q_at) || (r._q_at = Date.now()); // @C43
    if (r.flag === 'uncheck' && r.side !== 'S') { if (LOGGED_K[kq] && !(LOGGED_K[kq].at > at)) delete LOGGED_K[kq]; try { var ku = sessCacheKey(String(r.session_id)), ru = localStorage.getItem(ku); if (ru) { var eu = JSON.parse(ru); if (eu.landed) { eu.landed = eu.landed.filter(function (x) { return !x || x.k !== kq || x.at > at; }); localStorage.setItem(ku, JSON.stringify(eu)); } } } catch (eUn) { try { if (ku) localStorage.removeItem(ku); } catch (eUr) {} } }   /* P4 attack 3: a mark that cannot be written drops the copy (a remove never hits the quota): a cold open, never a wrong one */   // attack 12: an undo clears the set's mark when it is QUEUED, so a page that dies before it lands never paints the undone set done @C43
    var isSet = (!r.flag || r.flag === 'recovered') && String(r.set_no == null ? '' : r.set_no) !== '';   // attack 9: a set line has no flag and a set number (a regen, swap, skip or count row is none) // @C43
    LINE_SID[r.log_id] = { id: r.log_id, sid: String(r.session_id), set: isSet, undo: r.flag === 'uncheck' && r.side !== 'S', mark: /^skip:/.test(String(r.flag || '')) || (r.flag === 'uncheck' && r.side === 'S') ? String(r.exercise || '') : '', // @C68
      k: kq, at: at, v: [String(r.variant_name || '').trim(), r.side === 'L' || r.side === 'R' ? 1 : 0, r.target_load, r.target_reps, r._box, r.distance], // @C43 @C67
      sig: String(r.actual_load) + '|' + String(r.actual_reps) + '|' + (r.duration_s == null ? '' : String(r.duration_s)) };// @machine:save
  }
  function lineRefused(id) {   // a set's line the server refused, or the queue lost: its numbers are not what stands (attack 6, C68), and its done mark goes with it, so a redraw asks for the set again @C43
    var ln = LINE_SID[id]; delete LINE_SID[id]; if (!ln || !ln.set) return; // @C43
    if (COMMIT_SIG[ln.k] === ln.sig) { delete COMMIT_SIG[ln.k]; saveCommitSig(); } // @C43
    if (Object.keys(LINE_SID).some(function (i) { return LINE_SID[i].set && LINE_SID[i].k === ln.k; })) return;   // the other side, or a newer line of the set, is still on its way @C43
    if (LOGGED_K[ln.k]) LOCAL_DONE[ln.k] = true; else delete LOCAL_DONE[ln.k];   // an earlier line landed: done, this number is not its @C67
  }
  // THE PHONE'S OWN LINES ON THE DAY (C67 'A logged set always shows what the athlete logged', C43 'A set saved on the athlete's phone and not yet sent counts as logged', C68 'An undo erases the set; the newest line of a set stands'): a copy of a day, or an
  // answer read before a line landed, does not hold what this phone saved since. Each such line is laid on the card it names, in the order tapped, in the words the engine itself serves (logged, `as`, `variant`, a key a side), so a day opened with no signal is
  // drawn by the code that draws it with one (Mason, Seated Cable Row on Bent Row, the rehearsal of 12-30: the set was asked again). The plan's own set on a card that holds none is LOCAL_DONE's, as before. Reversing line: return at the top of layLine.
  function landMark(ln) { return ln.undo ? { k: ln.k, at: ln.at, undo: 1 } : { k: ln.k, sig: ln.sig, at: ln.at, v: ln.v }; } // the copy's mark of a line that landed after it was taken: the undo too, or the copy's own line of the set stands @C68
  function byTap(a, b) { return (a.at || 0) - (b.at || 0); } // @C68
  function layLine(s, ln) {
    var p = String(ln.k).split('|'); if (!s || String(s.session_id) !== p[0]) return; // @C43
    var n = Number(p.pop()), m = /^(.*?)(?:#(\w+))?$/.exec(p.pop()), nm = m[1], g = m[2], cx = p.slice(1).join('|'), v = ln.v || SIG_VAR[ln.k] || ['', 0], q = String(ln.sig || '').split('|').map(function (x) { return x === '' || x === 'undefined' || x === 'null' ? '' : isNaN(Number(x)) ? x : Number(x); }); // @C67
    var sl = ((s && s.slots) || []).filter(function (x) { return String(x.complex_name || '') === cx; }), all = []; sl.forEach(function (x) { (x.exercises || []).forEach(function (e) { all.push([e, g ? seatTag(x, e.exercise) === g : e.exercise === nm]); }); }); // @C69
    var on = all.filter(function (e) { return e[1]; }); if (!on.length && !g && all.length === 1) on = all;   // a speed day's one-exercise card has no tag: what is saved there is its own @C69
    on.forEach(function (o) { var ex = o[0], had = false, newer = false; // @no
      ['logged', 'logged_more'].forEach(function (w) { Object.keys(ex[w] || {}).forEach(function (k) { var r = ex[w][k]; if (parseInt(k, 10) !== n || (ln.undo && String(r.as || ex.logged_as || ex.exercise) !== nm)) return; if (r._at > (ln.at || 0)) { newer = true; return; } had = true; delete ex[w][k]; }); }); // @C68
      if (ln.undo) { if (ex.logged_as && !Object.keys(Object.assign({}, ex.logged, ex.logged_more)).length) { delete ex.logged_as; delete ex.logged_last; } return; } // @C69
      if (newer || (nm === ex.exercise && !had)) return; // @C43
      var rec = { load: q[0], reps: q[1], dur: q[2] || '', variant: v[0], _at: ln.at || 0, _card: [v[2], v[3]], _box: v[4], _yd: Number(v[5]) > 0 ? v[5] : '' }; if (q[1] === 0 && !(q[2] > 0)) rec.miss = true; if (nm !== ex.exercise || ex.logged_as) rec.as = nm; // @C67 @C68
      ex.logged = ex.logged || {}; (v[1] ? ['L', 'R'] : ['']).forEach(function (sd) { ex.logged[n + '|' + sd] = rec; }); }); // @C68
  }
  function layOwn(s, since) {   // since: an answer asked then: a line that landed after it is not in it; without, the lines still on this phone @C43
    var sid = String((s && s.session_id) || ''), l = since ? LANDED.filter(function (x) { return x.done >= since; }) : Object.keys(LINE_SID).map(function (i) { return LINE_SID[i]; }); // @C43
    if (sid) l.filter(function (x) { return x.sid === sid && (x.set || x.undo); }).sort(byTap).forEach(function (x) { layLine(s, x); }); return s; // @C43
  }
  function lateLines(sid, since) { return Object.keys(LINE_SID).map(function (i) { return LINE_SID[i]; }).concat(LANDED.filter(function (x) { return x.done >= (since || 0); })).filter(function (x) { return x.sid === sid && (x.set || x.undo); }).sort(byTap); } // the sets and undos no answer asked at `since` can hold: still on their way, or landed after the asking @C43 @C68
  // THE FINISH LINE (C67 'The summary counts sets logged and exercises done', C68 'An undo erases the set; the newest line of a set stands'): a summary asked while a set or its undo was still on its way says the day as it was before. Those lines are laid on it, set by set,
  // so an undone set is not counted again and a set saved late is not left out. An exercise so changed says its sets and no 'met' (the engine judges that). An answer that holds them already is not touched. Reversing line: return at the top.
  function laySum(d, sid, since) {
    lateLines(sid, since).forEach(function (x) { var p = String(x.k).split('|'), no = Number(p.pop()), m = /^(.*?)(?:#(\w+))?$/.exec(p.pop()), nm = m[1], q = String(x.sig).split('|').map(function (v) { return Number(v) || null; }), yd = Number((x.v || [])[5]) || null, laid = nm; // @C67
      if (m[2]) ((SESSION && SESSION.slots) || []).forEach(function (sl) { (sl.exercises || []).forEach(function (e) { if (seatTag(sl, e.exercise) === m[2]) laid = e.exercise; }); }); // @C69 a set of an exercise swapped in stands under the one laid
      var l = d.lifts.filter(function (y) { return y.exercise === laid; })[0] || d.lifts.filter(function (y) { return y.alt_name === nm; })[0]; if (!l) return; // @C69
      var w = l.exercise === nm ? 'sets' : 'alt_sets', now = !x.undo && (q[1] || q[2] || yd) ? { set_no: no, load: q[0], reps: q[1], dur: q[2], yd: yd } : null; // @C68 a miss is no set
      if (w === 'alt_sets' && l.alt_name !== nm && !(now ? l.alt_name === (x.v || [])[0] : (l.alt_sets || []).some(function (y) { return y.variant === l.alt_name; }))) { if (!now) return; l.alt_name = nm; l.alt_sets = []; } // @C69
      var L = l[w] || [], had = L.filter(function (y) { return y.set_no === no; })[0]; if (now ? had && ['load', 'reps', 'dur', 'yd'].every(function (f) { return (had[f] || 0) === (now[f] || 0); }) : !had) return; // @C68
      l[w] = L.filter(function (y) { return y !== had; }).concat(now || []).sort(function (a, b) { return a.set_no - b.set_no; }); d.sets_logged += (now ? 1 : 0) - (had ? 1 : 0); // @C67
      l.met = false; if (l.target && l.target.load != null) l.target = null; if (l.state !== 'skipped') l.state = (l.sets || []).length ? 'done' : l.alt_name ? 'alternate' : 'open'; }); // @C67
    return d;
  }
  function qDel(ids) { var mk = {}; (ids || []).slice().sort(function (a, b) { return byTap(LINE_SID[a] || {}, LINE_SID[b] || {}); }).forEach(function (id) { var ln = LINE_SID[id]; if (!ln) return; delete LINE_SID[id]; ln.done = Date.now(); if (ln.set || ln.undo) LANDED.push(ln); if (ln.set && Object.keys(LINE_SID).some(function (i) { var u = LINE_SID[i]; return u.undo && u.k === ln.k && u.at > ln.at; })) return; /* undone since, the undo still on its way: its own landing marks the copy @C68 */ if (ln.mark) { (MARKED[ln.sid] = MARKED[ln.sid] || {})[ln.mark] = 1; (mk[ln.sid] = mk[ln.sid] || []).push(ln.mark); } if (ln.set) LOGGED_K[ln.k] = ln; else if (ln.undo) delete LOGGED_K[ln.k];   /* attack 10: a copy is judged only against sets that LANDED; a queued one is seedFromQueue's */ try { var key = sessCacheKey(ln.sid), raw = localStorage.getItem(key); if (!raw) return; var e = JSON.parse(raw); e.landed = (e.landed || []).filter(function (x) { return !x || x.k !== ln.k; });   /* attack 5: the newest line of a set stands; an undo that landed clears it */ if (ln.set || ln.undo) e.landed.push(landMark(ln)); else return; localStorage.setItem(key, JSON.stringify(e)); } catch (eQd) { try { if (key) localStorage.removeItem(key); } catch (eQr) {} } });   /* P4 attack 3: a mark that cannot be written drops the copy, so a full phone never paints a landed set open */ Object.keys(mk).forEach(function (d) { skipTimer(d, mk[d]); }); if (FINISH_ON && FIN_OPEN) finAsk(FIN_OPEN, 300); /* the finish's facts, asked again behind a save where the phone has none yet @C14 */ qMirrorDrop(ids); return qStore('readwrite').then(function (s) { ids.forEach(function (id) { s['delete'](id); }); return new Promise(function (res) { s.transaction.oncomplete = res; }); }); } // @C43
  // L381 AS AMENDED (Phil 2026-09-15 04:4x, answering NEEDS PHIL 14 "yes, report and amend": "A queued row that leaves for any
  // reason but landing: the phone sends one line naming the door, and the athlete sees it — rule 25's shape."). Born from an athlete's
  // Sunday Regen answer, which left the queue without reaching the Workbook and without a record (R1019). Every queued log_id is
  // MIRRORED in localStorage; a row that leaves the store by any door but landing reports ONE ErrorLog line `queue_dropped`
  // (id · door · why) and the athlete sees a line. Doors: refused (the server said no — the refused card already shows it),
  // uncheck (the athlete's own undo — nothing to show), vanished (the store lost it between drains — the R1019 shape; a card).
  function qMirror() { try { return JSON.parse(localStorage.getItem('bp_qmirror') || '[]'); } catch (e) { return []; } } // @no
  function qMirrorSet(a) { try { localStorage.setItem('bp_qmirror', JSON.stringify(a.slice(-400))); } catch (e) {} } // @machine:save
  function qMirrorAdd(id) { if (!id) return; var m = qMirror(); if (m.indexOf(id) < 0) { m.push(id); qMirrorSet(m); } }// @machine:save
  function qMirrorDrop(ids) { try { var m = qMirror().filter(function (x) { return (ids || []).indexOf(x) < 0; }); qMirrorSet(m); } catch (e) {} }// @machine:save
  function queueDropped(id, door, why, ex) {
    // reportError dedupes on kind|message — the id makes every drop a distinct message, so each one lands.
    // K4-UNCHECK (2026-11-01): the athlete's OWN undo still sends its one line naming the door (L381), under
    // its own kind `queue_unchecked`, which K4 lists as info — 9 of 11 "phone errors" on 11-01 were Phil
    // unchecking his own sets. refused / vanished stay `queue_dropped`. Reversing line: 'queue_dropped' for all.
    reportError(door === 'uncheck' ? 'queue_unchecked' : 'queue_dropped','id=' + String(id || '').slice(0, 8) + ' door=' + door + ' why=' + why + (ex ? ' ex=' + ex : ''), 'queue', 'id=' + id); // @machine:error
    if (door === 'vanished') showDroppedCard(ex); // @machine:error
  }
  function showDroppedCard(ex) {
    try {
      var old = document.querySelector('.dropped-card'); if (old) old.remove(); // @machine:error
      var card = el('div', 'refused-card dropped-card');
      card.appendChild(el('div', 'refused-line', (ex ? 'A set of ' + ex : 'A set') + ' left your phone’s queue before it was saved. Log it again if you did it — your coach has been told.')); // @machine:error
      var ok = el('button', 'refused-ok', 'OK'); ok.type = 'button';
      ok.addEventListener('click', function () { card.remove(); });
      card.appendChild(ok);
      document.body.appendChild(card);
    } catch (e) {}
  }
  // vanished-row detection at every drain: a mirrored id the store no longer holds left without a door of ours
  function qVanishedCheck(rows) {
    try {
      var have = {}; (rows || []).forEach(function (r) { if (r && r.log_id) have[r.log_id] = 1; });// @no
      var lost = qMirror().filter(function (id) { return !have[id]; });// @machine:save
      if (!lost.length) return;// @machine:save
      lost.forEach(function (id) { queueDropped(id, 'vanished', 'the queue store no longer holds it'); });
      qMirrorDrop(lost);
      qAll().then(function (now) { lost.forEach(function (id) { if (!now.some(function (r) { return r && r.log_id === id; })) lineRefused(id); }); }).catch(function () {});   // read again: a set queued while the first read ran is still there @C43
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
      var nowB = Date.now(), waiting = rows.filter(function (r) { return r && (r._q_at == null || (nowB - Number(r._q_at)) >= BADGE_AFTER_MS); });// @machine:save
      if (waiting.length) { syncEl.hidden = false; syncEl.className = 'sync pending'; syncEl.textContent = waiting.length + ' pending'; } // @machine:save
      else if (rows.length) { syncEl.hidden = true; }// @machine:save
      else if (!syncEl.hidden) { syncEl.className = 'sync synced'; syncEl.textContent = 'synced'; setTimeout(function () { if (syncEl.textContent === 'synced') syncEl.hidden = true; }, 1500); } // @machine:save
    }).catch(function () {});
  }
  // Confirm which log_ids the Workbook actually has. The POST goes out `mode:'no-cors'`, so its
  // promise resolves whether or not a row was written — the old drain then deleted the queue entry
  // regardless, which silently lost sets (the durability journey logged 2 and the Workbook gained 1).
  // A set is only forgotten once the server says it has it.
  var ackTimedOut = false;   // R1077: set when the read-back hit its deadline — the confirm loop stops polling instead of holding the drain
  function ackLogs(ids, live) {
    var url = readUrl() + '?action=logack&athlete=' + encodeURIComponent(athlete) +
      '&token=' + encodeURIComponent(token) + '&ids=' + encodeURIComponent(ids.join(','));
    ackTimedOut = false;
    return fetchT(url, {}, ACK_TIMEOUT_MS, live).then(function (r) { return r.json(); }, function (err) { if (err && err.name === 'AbortError') ackTimedOut = true; throw err; }) // @machine:save
      .then(function (d) { return (d && d.ok && d.present) ? d.present : []; })// @machine:save
      .catch(function () { return []; });
  }
  // LOGID-DOUBLED-1027: A FAILED SEND IS NOT A SET THAT DID NOT LAND. an athlete 10-27: a readable POST failed on his phone while
  // its execution still ran, the opaque resend left the same instant, the two overlapped by 692 ms and three log_ids landed
  // twice, past rule 1's no-op. So a rejection asks what landed first and the opaque send carries only the rest; that ask is
  // also the gap that lets a still-running first write finish. No answer is [], so a dead read-back still resends (R1607's
  // P0). Only a failed send pays this one trip. Reversing line: the drain's fallback calls sendLog(rows) again.
  function sendLogBehindAck(rows) {
    return ackLogs(rows.map(function (x) { return x.log_id; }), true).then(function (present) {   // SENDFIX 2: the drain waits on this read-back too
      var rest = rows.filter(function (x) { return present.indexOf(x.log_id) < 0; });// @machine:save
      return rest.length ? sendLog(rest) : null;// @machine:save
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
      .then(function (d) { return (d && d.ok && d.refused) ? d.refused : []; })// @machine:save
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
  var LOG_PRESENT = { appended: 1, duplicate: 1, folded_side: 1, regen_logged: 1 };// @machine:save
  function ownVerdict(ans, ids) {
    if (!LOG_ACK_READABLE_ON) return null;// @machine:save
    if (!ans || ans.ok !== true || !ans.acks || typeof ans.acks.length !== 'number') return null; // @machine:save
    var want = {}, seen = {}, present = [], refused = [], i;
    ids.forEach(function (id) { want[id] = 1; });
    for (i = 0; i < ans.acks.length; i++) {
      var a = ans.acks[i] || {}, id = String(a.log_id == null ? '' : a.log_id), st = String(a.status || ''); // @no
      if (!id || !want[id] || seen[id]) continue;// @no
      if (LOG_PRESENT[st]) { seen[id] = 1; present.push(id); }// @machine:save
      else if (st.indexOf('refused_') === 0) { seen[id] = 1; refused.push({ id: id, reason: st.slice(8) }); } // @machine:save
    }
    return { present: present, refused: refused,
             left: ids.filter(function (id) { return !seen[id]; }) };
  }
  // L131 — a refused set is ANNOUNCED, never silently dropped. Fixed banner on body, not app, so a
  // screen repaint cannot tear it out; the athlete dismisses it. Plain English, no mechanism: a typo
  // is re-logged, anything else is "tell your coach" — the coach already has the ErrorLog row.
  function showRefusedCard(refused) {
    try {
      var old = document.querySelector('.refused-card'); if (old) old.remove(); // @machine:error
      var card = el('div', 'refused-card');
      refused.slice(0, 3).forEach(function (x) {// @machine:error
        var who = x.ex ? ('A set of ' + x.ex) : 'A set'; // @machine:error
        card.appendChild(el('div', 'refused-line', x.reason === 'impossible_load' // @machine:error
          ? who + ' couldn’t be saved — the weight looks like a typo. Log it again with the right number.' // @machine:error
          : x.reason === 'stale_action'
          ? who + ' from an earlier day couldn’t be saved to this workout. Log it again if you did it today.'   // R1215: a replayed queued action was refused, not lost silently @machine:error
          : who + ' couldn’t be saved. Tell your coach.')); // @machine:error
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
  function holdBg(ms) { BG_HOLD_UNTIL = Date.now() + ms; }// @machine:save
  function releaseBg() {
    if (!BG_HOLD_UNTIL) return;// @machine:save
    BG_HOLD_UNTIL = 0;
    try { scheduleDrain(); } catch (e) {}        // resume promptly — held rows send now, not at the next 15 s tick
    try { drainCompletes(); } catch (e2) {}
  }
  function bgHeld() {
    if (BG_HOLD_UNTIL && Date.now() >= BG_HOLD_UNTIL) BG_HOLD_UNTIL = 0;   // the watchdog bound expired on its own @machine:save
    return !!BG_HOLD_UNTIL;
  }
  try { window.BP_bgHold = function () { return BG_HOLD_UNTIL; }; } catch (eBh) {}   // j60 seam
  var draining = false, drainingSince = 0, drainAgain = false, hidAtDrainStart = 0;
  var DRAIN_WEDGE_MS = 60000;   // R1077: a drain older than this is a wedge (a fetch that never settled), not a drain in progress @machine:save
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
  var INFLIGHT = {}, INFLIGHT_MS = 45000, COALESCE_MS = 900, BADGE_AFTER_MS = 20000, drainTimer = null;// @machine:save
  try { window.BP_inflight = function () { return Object.keys(INFLIGHT).length; }; window.BP_setInflightMs = function (ms) { INFLIGHT_MS = Number(ms) || 0; }; } catch (eIf) {}   // j58 seams @no
  function scheduleDrain() { if (drainTimer) clearTimeout(drainTimer); drainTimer = setTimeout(function () { drainTimer = null; drain(); }, COALESCE_MS); }// @machine:save
  function drain() {
    if (bgHeld()) {   // R1245: a tapped open is unpainted — new sends yield the pool (bounded by the watchdog; releaseBg resumes) @machine:save
      if (!drainTimer) drainTimer = setTimeout(function () { drainTimer = null; drain(); }, 1500);// @machine:save
      return Promise.resolve();
    }
    if (draining) {// @machine:save
      drainAgain = true;   // rows queued while a drain runs are sent the moment it ends, not on the next 15 s tick @machine:save
      // K4-WEDGELOOP (2026-10-20): the wedge is declared on VISIBLE elapsed time, not wall clock. iOS suspends the
      // `setTimeout` that bounds a send, so a backgrounded tab cannot observe its own POST and the 20 s abort fires
      // only on resume: an athlete's phone in her pocket manufactured four wedges of 254.5/60.2/83.2/148.6 s on 10-20, and
      // the api_slow row her own client wrote about the same stretch says 82-100% of it was hidden - on the worst one
      // she stood still 0.6 s. R1077 IS PRESERVED AND THAT IS WHY THE SUBTRACTION IS SPENT RATHER THAN THE CEILING
      // RAISED: R1077 exists for an athlete 2026-09-15, a FOREGROUND fetch that never settled and 26 sets that never left
      // the phone. A foreground wedge accumulates no hidden time and still fires at 60 s to the millisecond; what
      // stops firing is the pocket. Reversing line: drop the `- (_hiddenMs() - hidAtDrainStart)` term in both places.
      if (!(drainingSince && ((Date.now() - drainingSince) - (_hiddenMs() - hidAtDrainStart)) > DRAIN_WEDGE_MS)) return Promise.resolve();// @machine:save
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
    if (!navigator.onLine) return Promise.resolve();// @machine:save
    draining = true; drainingSince = Date.now(); hidAtDrainStart = _hiddenMs(); drainAgain = false;
    var done = function () {
      draining = false; drainingSince = 0;
      if (drainAgain) { drainAgain = false; setTimeout(function () { drain(); }, 50); }// @machine:save
      updateBadge();
    };
    return qAll().then(function (rows) {
      rows.forEach(lineRemember);   // R765 @C43
      qVanishedCheck(rows);   // L381 as amended 09-15: a mirrored id the store no longer holds reports itself before this drain
      var nowD = Date.now();
      rows = rows.filter(function (x) { var t = INFLIGHT[x.log_id]; return !(t && (nowD - t) < INFLIGHT_MS); });   // R1204 (2): sent and awaiting its read-back — not re-sent yet @machine:save
      if (!rows.length) { done(); return; }// @no
      var ids = rows.map(function (x) { return x.log_id; }), myMarks = {};
      // K4-WEDGELOOP (2026-10-20): this cycle's OWN marks are remembered, so the abort below can tell them from a
      // later cycle's. Reversing line: drop `myMarks` and delete unconditionally in the .catch.
      ids.forEach(function (id) { INFLIGHT[id] = myMarks[id] = Date.now(); });
      // R1607: the readable send is an ATTEMPT and the opaque one is behind it — on ANY rejection the
      // batch goes out exactly as it does today and the read-backs settle it. `ans` is the parsed answer
      // or null, and null means "no verdict", which is the world every phone is in right now.
      var sent = LOG_ACK_READABLE_ON// @machine:save
        ? sendLogRead(rows).then(null, function () { return sendLogBehindAck(rows).then(function () { return null; }); })// @machine:save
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
          if (!left.length) { return updateBadge(); }// @machine:save
          return refusedLogs(left).then(function (refused) {
            var rIds = refused.map(function (x) { return x.id; });
            var park = left.filter(function (id) { return rIds.indexOf(id) < 0; });// @machine:save
            var fin = function () {
              // R489 (2026-09-17, the 03:11 gate: an athlete's row declared ids=32 and carried 24 — 32 full UUIDs overran reportError's
              // 900-char detail cap and the tail was cut): the list carries each id's first 8 hex chars (the ledger's own citation
              // form); syncack matches a Sessions log_id by that prefix. 32 ids = 288 chars, never cut.
              if (park.length) reportError('sync_unconfirmed', 'logs sent but not confirmed by the server', '', // @machine:error
                'ids=' + park.length + ' queued=' + park.map(function (id) { return String(id).slice(0, 8); }).join(','));
              park.forEach(function (id) { delete INFLIGHT[id]; });          // R1204: a row the read-back could not confirm is re-sent by the next tick (idempotent by log_id) — never held 45 s on a slow ack
              return updateBadge();                                           // parked rows retry next drain
            };
            if (!rIds.length) return fin();// @machine:save
            refused.forEach(function (x) { queueDropped(x.id, 'refused', String(x.reason || 'the server refused it'), x.ex); delete INFLIGHT[x.id]; });   // L381 as amended 09-15: the door is named @machine:save
            rIds.forEach(lineRefused);   // R765: a refused line did not land; it marks no copy @C43
            return qDel(rIds).then(function () { showRefusedCard(refused); return fin(); });
          });
        }
        function confirm() {
          tries += 1;
          return ackLogs(ids).then(function (present) {
            if (present.length) {// @machine:save
              present.forEach(function (id) { delete INFLIGHT[id]; });
              return qDel(present).then(function () {
                if (present.length === ids.length) { return updateBadge(); }// @machine:save
                if (tries >= 4 || ackTimedOut) return giveUp(present);// @machine:save
                return new Promise(function (r) { setTimeout(r, 2000); }).then(confirm);
              });
            }
            if (tries >= 4 || ackTimedOut) return giveUp([]);   // R1077: a read-back past its deadline ends the cycle; the rows retry next drain @machine:save
            return new Promise(function (r) { setTimeout(r, 2000); }).then(confirm);
          });
        }
        // R1607 — THE CUT. The send's own answer evicts what landed and announces what was refused, and
        // only the ids it could NOT resolve reach logack/logrefused. When it resolves them all, this
        // drain cycle makes ONE round trip instead of 2-6, and the Finish tap is 4 trips instead of 5-9.
        var own = ownVerdict(ans, ids);
        if (own) {// @machine:save
          var exOf = {};
          rows.forEach(function (r) { if (r && r.log_id) exOf[r.log_id] = r.exercise || ''; }); // @machine:error
          own.refused.forEach(function (x) { x.ex = exOf[x.id] || ''; });   // the phone knows the lift; logrefused reads it back off the ErrorLog extra @machine:error
          own.present.forEach(function (id) { delete INFLIGHT[id]; });
          own.refused.forEach(function (x) { queueDropped(x.id, 'refused', String(x.reason || 'the server refused it'), x.ex); delete INFLIGHT[x.id]; });   // L381 as amended 09-15: the door is named @machine:error
          own.refused.forEach(function (x) { lineRefused(x.id); });   // R765: a refused line did not land; it marks no copy @C43
          var gone = own.present.concat(own.refused.map(function (x) { return x.id; }));
          (gone.length ? qDel(gone) : Promise.resolve()).then(function () {// @machine:save
            if (own.refused.length) showRefusedCard(own.refused);// @machine:error
            if (!own.left.length) return updateBadge();   // nothing left to ask: no logack, no logrefused @machine:save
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
      }).catch(function () { Object.keys(myMarks).forEach(function (id) { if (INFLIGHT[id] === myMarks[id]) delete INFLIGHT[id]; }); done(); });// @machine:save
    }).catch(function () { done(); });
  }
  // mkLog returns null once the athlete has left the workout; a null must never reach the queue.
  function logRows(rows, lift) { rows = (rows || []).filter(Boolean); if (!rows.length) return; REGEN_LOGS_SINCE_OPEN += rows.length; rows.forEach(lineRemember);   /* R765 @C43 */ rows.forEach(function (r) { if (r.session_id && !/^(uncheck|history|regen|skip:|report:|climb\||swap:|default:|beat:)/i.test(String(r.flag || ''))) defaultOwedPay(r.session_id, r.complex_name, function (o) { var x = String(o.alt).toLowerCase(); return (!lift || o.lift === lift) && (String(r.exercise || '').toLowerCase() === x || String(r.variant_name || '').toLowerCase() === x); }); });   /* any set pays, a recovered one too; a mark never does; only the debt of the card it was logged on @C68 */   /* the default's swap record queues in this same step as her set, never after it: a page that dies between them keeps both or neither @C67 @C69 */ Promise.all(rows.map(qAdd)).then(updateBadge).then(scheduleDrain); }   // R1204 (1): a burst of checks rides one POST   // R1078: the count the late-card guard reads @machine:save
  window.addEventListener('online', drain); // @machine:save
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { resendParked(); drain(); } }); // @machine:save
  setInterval(function () { if (navigator.onLine) drain(); }, 15000);// @machine:save
  setInterval(updateBadge, 5000);   // R1204 (3): the chip names a set that has waited 20 s — offline too, where no drain runs to refresh it @machine:save

  // ---- one ROLLING timer per complex: starts on the first A-side set, auto-restarts each round
  //      (rolls through all sets in succession), until the athlete pauses. ----
  // D301 (Phil 2026-11-14): a timed Work set's interval is fractional (his 5.7 s + rest = 109.7 s), and s % 60 = 49.7 sliced
  // to ".7" printed "1:.7". Whole seconds first: m:ss (1:49). Reversing line: drop the `s = Math.floor(...)` statement.
  function fmt(s) { s = Math.floor(Number(s) || 0); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); } // @no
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
    // CUES OVER HER MUSIC (GRADER 12-22 14:21 row 938 (1); Phil 14:20 'B was always the plan'), EACH ATHLETE'S OWN CHOICE ON HER PHONE, OFF BY DEFAULT: one
    // switch on the Profile's foot, 'Play cues over my music'. On a phone that turned it on the page's audio session is 'ambient' in place
    // of 'playback', set where 'playback' is set (primeAudio, inside her tap) and never per cue: iOS mixes the cues over her music app, the
    // music never stops, and a silenced phone loses every cue (the switch says so under itself). A phone that did not choose it is as
    // before: 'playback', every cue sounds, silent or not. No navigator.audioSession, or a setter that throws: no switch is drawn. The 12-21
    // hand-back (row 899: 'playback' at each cue, 'ambient' a second after) is deleted: it stopped his music at the first cue (row 936).
    // EVERY ATHLETE'S PROFILE (Phil 12-22 17:48 'Pass', GRADER row 943 (1)): the choice is kept under her own name (MUSIC_KEY, '1' on, '0' off), so on a
    // shared phone one athlete's ON is never the next one's 'ambient'; no athlete keyed: no switch. Reversing line: MUSIC_OVER_ON = false.
    var MUSIC_OVER_ON = true; var _musicCan = null, MUSIC_KEY = 'bp_music_over_' + athlete;   // rows 938 (1), 943 (1) @C55
    try { if (athlete === 'Phil' && localStorage.getItem(MUSIC_KEY) == null && localStorage.getItem('bp_music_over') === '1') localStorage.setItem(MUSIC_KEY, '1'); } catch (eMk) {} // his standing choice of the one-phone test (the old per-phone key), carried once, then left alone @C55
    function musicCan() {                      // can this phone take the choice? asked once a page: the session's own type written back to it
      if (!(MUSIC_OVER_ON && athlete)) return false;// @C55
      if (_musicCan === null) { try { var s = navigator.audioSession; s.type = s.type; _musicCan = true; } catch (e) { _musicCan = false; } } // @no
      return _musicCan;
    }
    function musicOver() { try { return localStorage.getItem(MUSIC_KEY) === '1' && musicCan(); } catch (e) { return false; } }// @C55
    function musicType() { try { if (navigator.audioSession) navigator.audioSession.type = musicOver() ? 'ambient' : 'playback'; } catch (e) {} } // @C55
    if (musicOver()) musicType();              // a phone that chose it, opened again: the type is hers before any tap or cue @C55
    window.addEventListener('storage', function (e) { if (e.key === MUSIC_KEY) musicType(); });   // her own tap in another tab of this phone: this one follows it; another athlete's never @C55
    function musicSwitch() {
      if (!musicCan()) return null;// @C55
      var w = el('div', 'music-over'), b = el('button', 'p-more music-sw'); b.type = 'button';
      var say = function () { b.textContent = 'Play cues over my music: ' + (musicOver() ? 'ON · tap to turn off' : 'OFF · tap to turn on'); }; // @C55
      b.addEventListener('click', function () {
        try { localStorage.setItem(MUSIC_KEY, musicOver() ? '0' : '1'); } catch (e) {} // @C55
        musicType();                           // at once, primed or not: a tap off never leaves 'ambient' behind it for a cue to meet @C55
        say();
      });
      say(); w.appendChild(b); w.appendChild(el('div', 'music-note', 'Your music keeps playing. With the phone on silent you will not hear the cues.')); // @C55
      return w;
    }
    function _cueWavUrl() {
      // three rising notes, ~0.48s total — under the 700ms repeat below, so pulses never overlap
      var sr = 22050, notes = [[880, 0.13], [1174.7, 0.13], [1568, 0.22]], total = 0, i;// @no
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
      musicType();                             // 'playback', or 'ambient' on a phone that chose its cues over her music @C55
      // an athlete 2026-09-12 10:48, mid-session: iOS refused the audio device ("Failed to start the audio device") and the
      // unhandled promise landed in her ErrorLog as a rule-25 P0. It is a phone capability limit, not an app fault: the
      // chime cannot play on that open; nothing else is affected. Caught here, reported once as `audio_unavailable` (a
      // benign kind on the KIDS line), never an unhandled rejection.
      try { _ac = _ac || new (window.AudioContext || window.webkitAudioContext)(); if (_ac.state === 'suspended') { var _pr = _ac.resume(); if (_pr && _pr.catch) _pr.catch(function (eA) { try { reportError('audio_unavailable', String((eA && eA.message) || eA || 'resume refused'), 'primeAudio', ''); } catch (eQ) {} }); } } catch (e) {} // @machine:error
      try {
        if (!_cueEl) {// @no
          _cueEl = document.createElement('audio');
          _cueEl.preload = 'auto';
          _cueEl.setAttribute('playsinline', '');
          _cueEl.src = _cueUrl || (_cueUrl = _cueWavUrl());// @no
          _cueEl.load();
        }
        if (!_cuePrimed) {                     // unlock it under the gesture: play muted, then rewind @no
          // L194 — PRIMING MUST NEVER BE AUDIBLE (Phil 2026-08-16: "It did a beep when I choose the
          // workout. Thought we got rid of that. The audio was only for the timer.") — the revert
          // KEEPS this fix, by Phil's explicit instruction ("that class must not resurrect").
          // The element STAYS MUTED here forever; `beep()` sets `muted = false` itself at the moment
          // a real cue fires — the unlock gesture is what priming is for, not sound.
          _cueEl.muted = true;// @C49
          var pr = _cueEl.play();
          var settle = function () { try { _cueEl.pause(); _cueEl.currentTime = 0; } catch (e2) {} _cuePrimed = true; };
          if (pr && pr.then) pr.then(settle, function () { _cuePrimed = true; });// @no
          else settle();
        }
      } catch (e) {}
    }
    function beep() {
      if (typeof tclipHushed === 'function' && tclipHushed()) { if (navigator.vibrate) { try { navigator.vibrate([200, 80, 200]); } catch (eV) {} } return; }   // P3-TIMERS 4B: a clip is saying this cue @A135 @A136
      var fired = false;
      try {
        if (!_cueEl) primeAudio();// @no
        if (_cueEl) {// @no
          try { _cueEl.currentTime = 0; } catch (eT) {}
          _cueEl.muted = false;
          var pr = _cueEl.play();
          fired = true;
          if (pr && pr.catch) pr.catch(function () { _waBeep(); });   // blocked -> synth, never silence @no
        }
      } catch (e) {}
      if (!fired) _waBeep();// @no
      if (navigator.vibrate) { try { navigator.vibrate([200, 80, 200]); } catch (e) {} }// @C49
    }
    function _waBeep() {
      try {
        if (!_ac) primeAudio();// @no
        if (!_ac) return;// @no
        if (_ac.state === 'suspended') { try { _ac.resume().then(function () { _tone(); }).catch(function () { try { _tone(); } catch (eT) {} }); } catch (eR) { _tone(); } } // @no
        else _tone();
      } catch (e) {}
    }
    function _tone() {
      try {
        var o = _ac.createOscillator(), g = _ac.createGain();
        o.type = 'sine'; o.frequency.value = 880; o.connect(g); g.connect(_ac.destination); // @no
        g.gain.setValueAtTime(0.0001, _ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.35, _ac.currentTime + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, _ac.currentTime + 0.45);
        o.start(); o.stop(_ac.currentTime + 0.45);
      } catch (e) {}
    }
    function tickCue() {                       // F37: a short tick, not the buzzer (higher, 60 ms, one short buzz)
      try {
        if (!_ac) primeAudio();// @no
        if (_ac) {// @no
          if (_ac.state === 'suspended') { try { _ac.resume(); } catch (eR) {} } // @no
          var o = _ac.createOscillator(), g = _ac.createGain();
          o.type = 'square'; o.frequency.value = 1760; o.connect(g); g.connect(_ac.destination); // @no
          g.gain.setValueAtTime(0.0001, _ac.currentTime);
          g.gain.exponentialRampToValueAtTime(0.2, _ac.currentTime + 0.005);
          g.gain.exponentialRampToValueAtTime(0.0001, _ac.currentTime + 0.06);
          o.start(); o.stop(_ac.currentTime + 0.06);
        }
      } catch (e) {}
      if (navigator.vibrate) { try { navigator.vibrate(30); } catch (e) {} }// @C49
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
      if (PARK) return;   // row 944 find 4: a tile's clock paints nothing over another tab @C49
      try {
        if (_mini) _mini.remove();// @no
        _mini = el('div', 'mini-toast', text);
        document.body.appendChild(_mini);
        setTimeout(function () { if (_mini) { _mini.remove(); _mini = null; } }, 2000);// @C49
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
      if (PARK && !sticky) return;   // row 944 find 4: a tile's banner (never sticky) is not painted over another tab; the complex's own cues are, as before @C49
      if (_talert) { _talert.remove(); _talert = null; }// @no
      var ov = el('div', 'talert' + (cls ? ' ' + cls : '') + (sticky ? ' sticky' : '')); // @no
      var btn = sticky ? el('button', 'talert-big') : el('div', 'talert-big'); // @C49
      if (sticky) btn.type = 'button'; // @no
      btn.textContent = big;
      ov.appendChild(btn);
      if (!sticky) ov.appendChild(el('div', 'talert-sub', sub)); // @C49
      document.body.appendChild(ov);
      requestAnimationFrame(function () { ov.classList.add('show'); });
      var gone = false;
      function clear() {
        if (gone) return; gone = true;// @no
        ov.classList.remove('show');
        setTimeout(function () { if (ov.parentNode) ov.remove(); }, 300);// @no
        if (_talert === ov) _talert = null;// @no
      }
      if (sticky) {// @C49
        _talert = ov;
        btn.addEventListener('click', clear);
        ov.addEventListener('click', clear);          // tapping anywhere on the cue also clears it
        setTimeout(clear, 12000);                     // BACKSTOP: a cue must never outlive the set @C49
        var pulses = 0, pv = setInterval(function () { if (++pulses >= 3 || !ov.parentNode) { clearInterval(pv); return; } beep(); }, 700);// @C49
      } else {
        setTimeout(clear, 1700);// @C49
      }
    }
  // ==== P3-TIMERS — THE TIMER PACK, Phil's 12-05 picks 4B, 5A, 6A (GRADER 12-08 07:53 row 492). HELD OFF EVERY PHONE until his
  // 390px shots pass (REFUSALS row 27): one flag per pick, all false. With all three false nothing in this block runs and the
  // bar's text is what it was. The page: qa/for-phil/P3-TIMERS.md.
  //   4B  TIMER_CLIPS_ON — a chime when a complex's clock starts; a buzzer when the complex's clock ends; a spoken "three, two,
  //       one, go" ONLY over the last 3 s of a timed card's own lead-in (a hold, a duration, a work tile), never before a complex
  //       or a complex's set (C55; row 765: Phil 12-17 heard it before a complex; GRADER 12-21 15:51 split the clips). Recorded
  //       clips through a media element, never speechSynthesis. The chime and the buzzer are WAVs built here (as the rest cue
  //       is); the voice is pwa/clip-*.m4a, PLACEHOLDERS made with macOS `say` that a person's recording replaces. While a clip
  //       says a cue, beep() only vibrates. A clip that will not play (missing file, refused) falls back to the beep.
  //   5A  TIMER_BAR_C_SET_ON — the pinned bar reads "C1 · Set 2" and the clock; a "/N" count never reaches it.
  //   6A  RETIRED 12-21 (GRADER row 856 and its 16:04 correction): the automatic Limits voice tied to the complex's clock spoke
  //       only for a Limits lift that LEADS its round (13 of 17 seats are B-sides) and one side of an each-side lift. One path
  //       now: the Tempo button below (LIMITS_TEMPO_BUTTON_ON); nothing speaks without her tap. Reversing line: git revert of row 856.
  // Reversing line: delete this block and every `typeof tclip`/`typeof tbarSetText` call site (grep tclip).
  var TIMER_CLIPS_ON = true;   // GRADER 12-21 15:51 LANE C: on again with the clips split (C55: chime at a complex's start, buzzer at its end, 3-2-1 only before a timed card); sounds only, the screen is unchanged. Was: A135 PASS, shipped on GRADER 12-16 11:53 row 724; OFF 12-17 (GRADER 15:55 row 765, Phil 15:54 'timer says 3-2-1 now before complex starts. That's new and never asked for that': his pass was guarded until a person records the clips; they are placeholders); reversing line: false// @C55
  var TIMER_BAR_C_SET_ON = true;   // A134 PASS, shipped on GRADER 12-16 11:53 row 724 ('until Phase 2 closes' named no Canon id); reversing line: false// @C49
  var TCLIP = { el: {}, hushUntil: 0 };
  var TCLIP_FILE = { 'count-321-go': 'clip-count-321-go.m4a', 'count-in': 'clip-count-in.m4a' }; // @A135 row 856
  var TCLIP_COUNT_HUSH_MS = 5600, TCLIP_END_HUSH_MS = 2400;// @A135
  function _tclipSynth(kind) {                 // the chime (two bright notes) or the buzzer (two low squares beating), as a WAV
    var sr = 22050, buzz = kind === 'buzzer', notes = buzz ? [[196, 0.8]] : [[1046.5, 0.16], [1568, 0.6]], total = 0, i, j; // @A135 @A136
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
        if (buzz) smp = (Math.sin(2 * Math.PI * f * x) > 0 ? 0.3 : -0.3) + (Math.sin(2 * Math.PI * f * 1.06 * x) > 0 ? 0.3 : -0.3), smp *= Math.min(1, j / 100) * Math.min(1, (n - j) / 600);// @A135 @A136
        else smp = Math.sin(2 * Math.PI * f * x) * 0.85 * Math.min(1, j / 120) * Math.pow(1 - j / n, 2.2);
        v.setInt16(44 + (t++) * 2, Math.max(-1, Math.min(1, smp)) * 32767, true);
      }
    }
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }
  function _tclipEl(name) {
    var a = TCLIP.el[name]; if (a) return a;// @no
    a = document.createElement('audio'); a.preload = 'auto'; a.setAttribute('playsinline', ''); a.setAttribute('data-clip', name);
    a.src = TCLIP_FILE[name] || _tclipSynth(name);// @A135 @A136
    try { a.load(); } catch (e) {}
    return (TCLIP.el[name] = a);
  }
  function tclipPrime() {                      // under the tap that starts the clock (iOS unlocks media only in a gesture); muted, never heard (L194)
    var want = [];
    if (TIMER_CLIPS_ON) want.push('chime', 'count-321-go', 'buzzer'); // @C49
    want.forEach(function (n) {
      var a = _tclipEl(n); if (a._primed) return; a._primed = true;// @no
      try {
        a.muted = true;
        var p = a.play(), settle = function () { try { if (a.muted) { a.pause(); a.currentTime = 0; } } catch (e) {} };// @no
        if (p && p.then) p.then(settle, function () {}); else settle();// @no
      } catch (e) {}
    });
  }
  function tclipHushed() { return Date.now() < TCLIP.hushUntil; }
  function tclipPlay(name, hushMs, onFail) {
    var a = _tclipEl(name), fail = function () { TCLIP.hushUntil = 0; if (onFail) onFail(); beep(); };   // never silence: a clip that cannot play is a beep @A135 @A136
    if (hushMs) TCLIP.hushUntil = Date.now() + hushMs;// @A135 @A136
    try { a.currentTime = 0; } catch (e) {}
    a.muted = false;
    try { var p = a.play(); if (p && p.catch) p.catch(fail); } catch (e) { fail(); }// @machine:error
  }
  function tclipCut() {                        // the athlete moved the clock: a countdown in mid-word stops, the beep is hers again
    TCLIP.hushUntil = 0;
    if (TCLIP.leadBtn) { TCLIP.leadBtn._tclipVoice = false; TCLIP.leadBtn = null; }   // the cut lead-in's own beeps sound again @C55
    var a = TCLIP.el['count-321-go']; if (a) { try { a.pause(); } catch (e) {} } // @A135 @A136
  }
  // C55 (his Canon, last sentence): 'The 3-2-1 countdown sounds only before a timed exercise, never before a complex.' So the voice
  // has ONE caller, a timed card's own lead-in (holdLeadIn: a hold, a duration, an F36 work tile), at its 3 s mark so "go" lands on
  // the card's go; no rest roll, no between-complex countdown and no complex start ever speaks it (row 765, Phil 12-17 15:54).
  function tclipIsComplex(key) { return /^Comp\s*\d/i.test(String(key || '')); }   // a warm-up slot's clock is no complex: no chime, no buzzer @C55
  function tclipLeadCount(btn, left) {         // 4B: a timed card's lead-in at its 3 s mark; once per lead-in; never when the page is hidden
    if (!TIMER_CLIPS_ON || left !== 3 || btn._tclipSaid) return;// @C55
    btn._tclipSaid = true;
    if (document.hidden) return;                // a locked phone hears its beep (or nothing) late; a late "go" is worse than none @C55
    // ATTACK 1 (laneC/ATTACK.md): NO GLOBAL HUSH. The voice stands in for THIS lead-in's own 3-2-1 and go beeps only (btn._tclipVoice,
    // read by holdLeadIn's leadBeep); a complex's Next-set beep that lands inside it still sounds (an iPhone cannot vibrate). @C55
    btn._tclipVoice = true; TCLIP.leadBtn = btn;
    tclipPlay('count-321-go', 0, function () { btn._tclipVoice = false; }); // @C55
  }
  function tclipLeadBeep(btn) {                // a lead-in beep: a vibration while its voice says it, else the beep @C55
    if (btn && btn._tclipVoice) { if (navigator.vibrate) { try { navigator.vibrate(200); } catch (eV) {} } return; }// @C55
    beep();
  }
  function tclipEnd(key) {                     // 4B: the complex's clock ran out (the Tempo button is not the clock's: row 856)
    if (TIMER_CLIPS_ON && tclipIsComplex(key)) tclipPlay('buzzer', TCLIP_END_HUSH_MS); // @C55
  }
  // how: 'start' (the clock starts) · 'roll' (the next set's clock took over) · 'tap' (skip or back) · 'stop' (pause, stop, skipped out)
  function tclipRound(key, idx, how) {
    if (!TIMER_CLIPS_ON) return;// @A135
    if (how === 'stop' || how === 'tap') tclipCut(); // @A135
    if (how === 'stop') return; // @A135
    if (how === 'start') { tclipPrime(); if (tclipIsComplex(key)) tclipPlay('chime'); } // @C55
  }
  // ==== THE TEMPO BUTTON, its clock and its voice (row 856; since 12-29 his Exercise Videos tempo cell alone decides it, below). Nothing speaks without her tap: "three, two, one", then each rep's parts, one word a second.
  // It counts that card's own reps (her reps box, else the target); a second tap stops it. Each side: one tap plays one side, the button re-arms "Side 2". The complex's clock never cuts it off or restarts it: this block owns its own
  // timer and its own clip elements, and no tclip* function touches them. Clips: pwa/clip-count-in and clip-tempo-*.m4a, computer voice (macOS say, Samantha). Reversing line: false.
  var LIMITS_TEMPO_BUTTON_ON = true;   // A163 PASS (Phil 17:46, GRADER 17:47: his six Limits only); row 856; reversing line: false// @C49 @C55
  var TEMPO_COUNT_IN_MS = 3000; // @C55
  var TEMPO_WORDS = ['tempo-down', 'tempo-hold', 'tempo-up'];   // the word, then 2 to 9, one a second: a part plays its first seconds and the next part cuts it @C55
  var TEMPO = { btn: null, key: '', seq: [], k: 0, t0: 0, t: null, side: 1, sides: {}, show: null, cue: null };   // sides: each-side progress by card key, kept across a redraw
  // THE COUNT ON THE SCREEN (row 874 (1)), for a phone with no sound: while the tempo plays, the card's note line (or, on a set row that carries
  //     no note, its reps line) shows 'Rep 2 of 5' and the parts with the second lit. Drawn from the tempo's own start (Date.now() - t0), the clock the voice steps on, never a counted interval:
  //     the sound off, offline or a frozen timer cannot put it out of step. A page hide stops the tempo (row 856) and the count with it.
  //     It lies over the row (no new row of height) and the note comes back when it stops.
  // THE BUTTON READS '▶ Tempo' and is lit until its tempo is done (row 874 (2)).
  var TEMPO_SHOW_ON = true;   // A164 PASS (Phil 19:18, GRADER 19:18), row 874/875 (2); reversing line: false// @C49 @C55
  // ==== TEMPO FROM HIS CELL (Phil 12-29 06:22, 06:30; his pass of the screens 09:08; C55 in his words of 09:17: 'An exercise with a tempo in my Exercise Videos has a Tempo button: each rep is counted aloud and on the card by its four
  // numbers, lower, bottom hold, up, top hold. Log Set stays locked until the tempo has played on each side; stopping early fills in the reps finished. A locked phone, a call or a reload opens it.'). The card's `tempo` (the engine's read
  // of the cell, SmallBook.tempo) alone decides the button, the order and the seconds: [['up', 'X'], ['hold', 3], ['down', 3]], X one second. THE LOCK NEVER TRAPS A SET: the count runs on the clock, never on the sound or the signal;
  // TEMPO.mark is kept on the phone, so what was opened stays open. Reversing line: git revert (the note reader, the Limits class and the ask of 12-21 are out: GRADER 12-29 10:09).
  var TEMPO_CELL_ON = true;   // his pass 12-29 09:08 (A182) @A182 @C49 @C55
  TEMPO_WORDS.forEach(function (n) { TCLIP_FILE[n] = 'clip-' + n + '.m4a'; }); // @C55
  TEMPO.mark = {};   // '<sid>|<card key>' -> { p: 1 } counting · { s: 2, r: reps when stopped early } side 1 done · { o: 1, r: reps finished when stopped early } Log is open
  if (TEMPO_CELL_ON) try { TEMPO.mark = JSON.parse(localStorage.getItem('bp_tempo') || '{}') || {}; Object.keys(TEMPO.mark).forEach(function (k) { if (TEMPO.mark[k].p) TEMPO.mark[k] = { o: 1, r: TEMPO.mark[k].r }; }); } catch (eTM) { TEMPO.mark = {}; } // a count this page never saw end: the phone's doing, Log is open @C43
  function tempoMark(k, v) {
    if (v) TEMPO.mark[k] = v; else delete TEMPO.mark[k]; // @no
    var ks = Object.keys(TEMPO.mark); while (ks.length > 200) delete TEMPO.mark[ks.shift()]; // @no
    try { localStorage.setItem('bp_tempo', JSON.stringify(TEMPO.mark)); } catch (eS) {} }
  function tempoParts(ex) {                    // [{ w: 'down', s: seconds, x: as fast as possible }] in the order counted
    return (TEMPO_CELL_ON && Array.isArray(ex.tempo) ? ex.tempo : []).filter(function (p) { return Array.isArray(p) && /^(down|hold|up)$/.test(p[0]) && (p[1] === 'X' || (p[1] >= 1 && p[1] <= 9)); }).map(function (p) { return { w: p[0], s: p[1] === 'X' ? 1 : Number(p[1]), x: p[1] === 'X', clip: 'tempo-' + p[0] }; }); } // @C55
  function tempoSeq(reps, parts) {             // [{at ms into the count, clip, p: which part}]: the count-in, then each rep's parts; seq.end = its last second's end
    var s = [{ at: 0, clip: 'count-in', p: -1 }], at = TEMPO_COUNT_IN_MS, r; // @C55
    for (r = 0; r < reps; r++) parts.forEach(function (q, p) { s.push({ at: at, clip: q.clip, p: p, rep: r + 1 }); at += q.s * 1000; });
    s.reps = reps; s.parts = parts; s.end = at; s.repMs = (at - TEMPO_COUNT_IN_MS) / reps; return s;
  }
  // THE ONE CLOCK of the voice and the screen, ms into the count (Phil 12-29 heard 'one' and 'down' at once: the words went by the tap, so a voice that starts 1 s late does that). While the count-in sounds, the clock is where its
  // clip is, so the first word comes as the clip ends, a full second after 'one'. A voice more than TEMPO_WAIT_MS behind the tap (never started, cut off) is stopped and the count goes on by the clock: Log is never trapped.
  var TEMPO_WAIT_MS = 3000; // @C55
  function tempoClock() {
    var c = TEMPO.cue, now = Date.now(); if (!c) return now - TEMPO.t0; // @C55
    var t0 = now - (c.a.ended ? TEMPO_COUNT_IN_MS : Math.min(TEMPO_COUNT_IN_MS, c.a.currentTime * 1000)); // @C55
    TEMPO.t0 = Math.min(c.tap + TEMPO_WAIT_MS, Math.max(c.tap, t0)); // @C55
    if (t0 > c.tap + TEMPO_WAIT_MS) { TEMPO.cue = null; try { c.a.pause(); } catch (e) {} beep(); } // @C55
    else if (now - TEMPO.t0 >= TEMPO_COUNT_IN_MS) TEMPO.cue = null; // @C55
    return now - TEMPO.t0;
  }
  function tempoRepsDone() { var q = TEMPO.seq; return q.length ? Math.max(0, Math.min(q.reps, Math.floor((tempoClock() - TEMPO_COUNT_IN_MS) / q.repMs))) : 0; } // @C55
  function tempoLabel(btn) { btn.textContent = btn._tempoEach && btn._tempoSide === 2 ? 'Side 2' : 'Tempo'; btn.classList.remove('tempo-on'); btn.setAttribute('aria-pressed', 'false'); // @C55
    if (TEMPO_SHOW_ON) { btn.textContent = '▶ ' + btn.textContent; btn.classList.add('tempo-v2'); btn.classList.toggle('tempo-lit', !tempoDone(btn)); } } // row 874 (2): lit until played @C49 @C55
  // row 874 (1): the count, read off the tempo's own clock. Count-in: 'Get ready' 3 2 1; then 'Rep r of n' and the three words, the
  // second's part lit (the word, then 2, then 3). Each side: 'Side 2 · Rep r of n'.
  function tempoNow(e, seq) {
    if (e >= seq.end) return null; var i = seq.length - 1; while (i > 0 && seq[i].at > e) i--;// @C55
    return { rep: seq[i].rep || 0, part: seq[i].p, beat: Math.floor((Math.max(0, e) - seq[i].at) / 1000) };   // @C55
  }
  function tempoShowOff() {
    if (TEMPO.show) { clearInterval(TEMPO.show); TEMPO.show = null; }// @no
    [].slice.call(document.querySelectorAll('.tempo-count')).forEach(function (c) { var r = c.parentNode; c.remove(); if (r && r.classList) r.classList.remove('tempo-showing'); });// @no
  }
  function tempoShowTick() {
    if (!TEMPO_SHOW_ON || !TEMPO.seq.length) { tempoShowOff(); return; }// @C49
    var e = tempoClock(), n = tempoNow(e, TEMPO.seq), b = tempoBtnLive(), row = b && b.closest('.ex-row');
    if (TEMPO_CELL_ON && row && row.classList.contains('skipped')) { tempoHalt('skip'); return; }   // she skipped it: the voice stops @C68
    if (TEMPO_CELL_ON && !n) { tempoHalt(true); return; }   // played to its end: the clock's word, whatever became of the voice @C55
    if (!n || !row) { tempoShowOff(); return; }// @no
    var c = row.querySelector(':scope > .tempo-count');
    if (!c) {// @C55
      tempoShowOff(); TEMPO.show = setInterval(tempoShowTick, 100);
      c = el('div', 'tempo-count'); c.setAttribute('role', 'status'); c.setAttribute('aria-live', 'off');
      row.classList.add('tempo-showing');   // positioned first: line 1's offsetTop is then read inside the row
      var l1 = row.querySelector('.l1'); c.style.top = (l1 ? l1.offsetTop + l1.offsetHeight : 0) + 'px';   // from under line 1 (the note's place) to the row's foot// @C55
      row.appendChild(c);
    }
    var head = (b._tempoEach ? 'Side ' + TEMPO.side + ' · ' : '') + (n.rep ? 'Rep ' + n.rep + ' of ' + TEMPO.seq.reps : 'Get ready');// @C55
    var sig = head + '|' + n.part + '|' + n.beat; if (c._sig === sig) return; c._sig = sig;// @no
    c.innerHTML = ''; c.appendChild(el('span', 'tq-rep', head));
    var w = el('span', 'tq-words' + (TEMPO.seq.parts.some(function (q) { return q.x; }) ? ' tight' : ''));   // @C55
    if (!n.rep) [3, 2, 1].forEach(function (d, j) { w.appendChild(el('b', 'tq-beat' + (j === n.beat ? ' lit' : ''), String(d))); });// @C55
    else TEMPO.seq.parts.forEach(function (q, p) {
      var part = el('span', 'tq-part' + (p === n.part ? ' on' : ''));// @C55
      '123456789'.slice(0, q.s).split('').map(function (d, j) { return j ? d : q.w.toUpperCase() + (q.x ? ' FAST' : ''); }).forEach(function (t, j) { part.appendChild(el('b', 'tq-beat' + (p === n.part && j === n.beat ? ' lit' : ''), t)); });// @C55
      w.appendChild(part);
    });
    c.appendChild(w);
  }
  // row 874 (3) + 875 (2): the ask. Owed = a Limits set about to be logged whose tempo has not played (its count-in never ended).
  function tempoDone(b) { var k = b.getAttribute('data-tempo-key') || ''; return !!(TEMPO.mark[k] || {}).o; } // @C55
  function tempoOwed(rows) {
    var on = TEMPO_CELL_ON && TEMPO.key ? rows.map(function (r) { return r.querySelector('.tempo-btn'); }).filter(function (b) { return b && b.getAttribute('data-tempo-key') === TEMPO.key; })[0] : null; if (on && !tempoDone(on)) return on; // @C55 the one that plays is the one Log waits for
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], b = r.querySelector('.tempo-btn'); if (!b || r.classList.contains('skipped') || r.classList.contains('done')) continue;// @C49
      if (!tempoDone(b)) return b;// @C55
    }
    return null;
  }
  function tempoWhy(b) { return TEMPO.key && TEMPO.key === b.getAttribute('data-tempo-key') ? 'Finish the tempo first' : b._tempoEach && b._tempoSide === 2 ? 'Play side 2 first' : 'Play the tempo first'; } // @C55
  function tempoFind(key) { return key ? document.querySelector('.tempo-btn[data-tempo-key="' + key.replace(/["\\]/g, '') + '"]') : null; }// @no
  function tempoBtnLive() {                    // a redraw (a swap, a log) replaces the row: follow the card by its key, or stop
    if (TEMPO.btn && TEMPO.btn.isConnected) return TEMPO.btn; // @C55
    var nb = TEMPO.key ? document.querySelector('.tempo-btn[data-tempo-key="' + TEMPO.key.replace(/["\\]/g, '') + '"]') : null;// @no
    if (nb) { nb._tempoSide = TEMPO.side; nb.textContent = 'Stop'; nb.classList.add('tempo-on'); nb.setAttribute('aria-pressed', 'true'); TEMPO.btn = nb; } // @C55
    return nb;
  }
  // why: true = played to its end, or her tap on Stop · 'other' = another card's Tempo · 'hidden' = the page left the screen · none = the card is gone
  function tempoHalt(done) {                   // her second tap, another card's tap, the card gone, the page hidden; never the complex's clock
    if (TEMPO.t) { clearTimeout(TEMPO.t); TEMPO.t = null; }// @no
    if (TEMPO.cue) { tempoClock(); TEMPO.cue = null; }   // read before the clip is wound back @C55
    ['count-in'].concat(TEMPO_WORDS).forEach(function (n) { var a = TCLIP.el[n]; if (a) { try { a.pause(); a.currentTime = 0; } catch (e) {} } }); // @no
    var b = TEMPO.btn;
    // each side: a side played, or stopped by her own tap, re-arms the OTHER side (stopping side 1 by hand moves her on to "Side 2";
    // a tap on Side 2 then plays side 2). The side is kept by the card's key, so a redraw between sides still reads "Side 2". @C49 @C55
    if (TEMPO_CELL_ON && TEMPO.seq.length) { tempoEnd(done); return; } // @C55
    if (b && TEMPO.seq.length) { if (done && b._tempoEach) { b._tempoSide = TEMPO.side === 1 ? 2 : 1; TEMPO.sides[TEMPO.key] = b._tempoSide; } if (b.isConnected) tempoLabel(b); } // @C55
    TEMPO.btn = null; TEMPO.key = ''; TEMPO.seq = []; TEMPO.k = 0;
    if (TEMPO_SHOW_ON) tempoShowOff();   // row 874 (1): the count stops with the voice @C55
  }
  function tempoEnd(why) {                     // TEMPO_CELL_ON: what the count earned
    var k = TEMPO.key, b = TEMPO.btn, q = TEMPO.seq, side = TEMPO.side, fin = tempoRepsDone(), was = TEMPO.was, whole = tempoClock() >= q.end, one = TEMPO.each && side === 1, hers = why === true || why === 'other'; // @C55
    TEMPO.btn = null; TEMPO.key = ''; TEMPO.seq = []; TEMPO.k = 0; tempoShowOff();
    var stop = hers && !whole && fin > 0; if (stop && b && b._tempoFill) b._tempoFill(fin); // the reps finished, before the mark is written @C55
    var box = b && b._tempoBox ? b._tempoBox() : whole ? q.reps : fin;    // the number in the box now is what a redraw shows: the reps counted, or hers @C68
    if (stop || whole) tempoMark(k, one && !(was && was.o) ? { s: 2, r: box } : { o: 1, r: box });   // its end, or stopped early: each side owes the other side, played or stopped too (GRADER 12-29 09:07 (d)) @C55
    else if (why === 'skip') tempoMark(k, was);                       // skipped mid-count: the skip taken back owes it again @C68
    else if (was && was.o) tempoMark(k, was);                              // Log stood open before this count: it stays open @C43
    else if (why === 'hidden') tempoMark(k, { o: 1, r: was && was.r });                // a locked phone, a call: never a set that cannot be logged; her reps stand as the card has them @C43
    else if (fin > 0) tempoMark(k, { o: 1, r: was && was.r });                         // the card left the screen after a rep: her reps stand @C55
    else tempoMark(k, was);                                           // not one rep: nothing was played, the button starts it again @C55
    if (TEMPO.each && (whole || (hers && fin > 0))) TEMPO.sides[k] = one ? 2 : 1; // @C55
    if (!b || !b.isConnected) return; // @no
    b._tempoSide = TEMPO.sides[k] || side; tempoLabel(b); syncRound(b.closest('.round')); }   // @C55
  function tempoPlay(name) {                   // its own clip element; a clip that will not play is a beep, never silence
    if (TEMPO_CELL_ON) TEMPO_WORDS.forEach(function (n) { var o = TCLIP.el[n]; if (o && n !== name && !o.paused && !o.muted) { try { o.pause(); } catch (e) {} } }); // @C55
    var a = _tclipEl(name);
    try { a.currentTime = 0; } catch (e) {}
    a.muted = false;
    var c = name === 'count-in' ? TEMPO.cue : null, fail = function () { if (c && TEMPO.cue !== c) return; if (c) TEMPO.cue = null; beep(); };   // a count-in that cannot play: the clock alone counts; one stopped on purpose is no fault @C55
    try { var p = a.play(); if (p && p.catch) p.catch(fail); } catch (e) { fail(); }// @machine:error
  }
  function tempoTap(btn, reps) {
    if (TEMPO.btn === btn || (TEMPO.key && TEMPO.key === btn.getAttribute('data-tempo-key'))) { tempoHalt(true); return; } // a second tap stops it @C49 @C55
    if (TEMPO.seq.length) tempoHalt('other');         // one voice at a time: another card's Tempo stops // @C55
    if (!(reps > 0)) { miniToast('Set your reps first'); return; }// @C49 @C55
    // iOS unlocks a media element only inside a gesture: this tap plays the count-in and primes the rep clips, muted, unheard
    TEMPO_WORDS.forEach(function (n) {   // @C55
      var a = _tclipEl(n); if (a._primed) return; a._primed = true;// @no
      try { a.muted = true; var p = a.play(), settle = function () { try { if (a.muted) { a.pause(); a.currentTime = 0; } } catch (e) {} }; if (p && p.then) p.then(settle, function () {}); else settle(); } catch (e) {}// @no
    });
    TEMPO.btn = btn; TEMPO.key = btn.getAttribute('data-tempo-key') || ''; TEMPO.side = btn._tempoSide || 1; // @C55
    TEMPO.each = btn._tempoEach; if (TEMPO_CELL_ON) { TEMPO.was = TEMPO.mark[TEMPO.key]; tempoMark(TEMPO.key, { p: 1, r: TEMPO.was && TEMPO.was.r }); } // kept on the phone from the first second: a page that dies mid-count opens Log @C43
    TEMPO.seq = tempoSeq(reps, btn._tempoParts); TEMPO.k = 0; TEMPO.t0 = Date.now(); TEMPO.cue = { a: _tclipEl('count-in'), tap: TEMPO.t0 }; wakeClock();   // row 941 (2): the phone does not lock by itself mid-count
    btn.textContent = 'Stop'; btn.classList.add('tempo-on'); btn.setAttribute('aria-pressed', 'true');
    if (TEMPO_SHOW_ON) tempoShowTick();   // row 874 (1): the count on the card from this tap's t0 @C55
    if (TEMPO_CELL_ON) syncRound(btn.closest('.round')); // @C55
    (function step() {
      TEMPO.t = null;
      if (!TEMPO.seq.length) return;// @no
      if (!tempoBtnLive()) { tempoHalt(); return; }   // left the workout: the voice stops with the card // @C55
      if (TEMPO_SHOW_ON) tempoShowTick(); // @C55
      if (!TEMPO.seq.length) return;   // the tick read its end @C55
      var now = tempoClock();
      while (TEMPO.k < TEMPO.seq.length && TEMPO.seq[TEMPO.k].at <= now) {
        var late = now - TEMPO.seq[TEMPO.k].at;
        if (late < 1500 || TEMPO.k === TEMPO.seq.length - 1) tempoPlay(TEMPO.seq[TEMPO.k].clip);   // a step the phone woke too late for is skipped, never stacked // @C55
        TEMPO.k++;
        if (late < 1500) break; // @C55
      }
      if (TEMPO.k >= TEMPO.seq.length) {       // the last word ends 3 s after it starts: then the button re-arms // @C55
        TEMPO.t = setTimeout(function () { TEMPO.t = null; if (TEMPO.seq.length) tempoHalt(true); }, Math.max(0, TEMPO.t0 + TEMPO.seq.end - Date.now())); // @C55
        return;
      }
      TEMPO.t = setTimeout(step, TEMPO.cue ? 40 : Math.max(0, TEMPO.t0 + TEMPO.seq[TEMPO.k].at - Date.now()));   // the count-in's end is heard, not foretold @C55
    })();
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden && TEMPO.seq.length) tempoHalt('hidden'); }); // a locked screen freezes the timers @C49 @C55
  function tempoButton(slot, ex, t, row, state) { // the card's Tempo button, or null (flag off, not Limits, a hold or a time, no reps)
    var parts = tempoParts(ex); if (!LIMITS_TEMPO_BUTTON_ON || !parts.length) return null;// @C49 @C55
    if (t.duration_s > 0 || t.hold_s > 0 || !(Number(t.target_reps) > 0)) return null;// @C49 @C55
    var b = el('button', 'tempo-btn', 'Tempo'); b.type = 'button';
    b.setAttribute('data-tempo-key', [(SESSION && SESSION.session_id) || '', slot.complex_name || slot.slot || '', ex.exercise, ex.variant_name || '', t.set_no].join('|').replace(/["\\]/g, ''));// @no
    b._tempoEach = !!ex.each_side; b._tempoSide = (b._tempoEach && (TEMPO.sides[b.getAttribute('data-tempo-key')] || (TEMPO.mark[b.getAttribute('data-tempo-key')] || {}).s)) || 1; if (b._tempoSide === 2) tempoLabel(b); b._tempoParts = parts; // @C49 @C55
    b.setAttribute('data-tempo-first', parts[0].clip);
    if (TEMPO_SHOW_ON) tempoLabel(b);   // row 874 (2): '▶ Tempo', lit until played @C49
    if (TEMPO.seq.length && TEMPO.key === b.getAttribute('data-tempo-key')) { b._tempoSide = TEMPO.side; b.textContent = 'Stop'; b.classList.add('tempo-on'); TEMPO.btn = b; } // @no
    b.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (row.classList.contains('skipped') && TEMPO.btn !== b) { miniToast('Skipped — tap the skip label to undo'); return; } // @C49 @C55
      var r = Number(state && state.reps); tempoTap(b, r > 0 ? r : Number(t.target_reps)); // @C55
    });
    return b;
  }
  function tbarSetText(label, roundLabel) {    // 5A: "C1 · Set 2"; flag off: "Complex 1 · Set 2", as before
    var l = label || 'Complex', r = roundLabel || ''; // @C49
    if (TIMER_BAR_C_SET_ON) { var m = /^Complex\s+(\d+)$/.exec(l); if (m) l = 'C' + m[1]; r = String(r).replace(/\s*\/\s*\d+/g, ''); } // @A134
    return l + (r ? ' · ' + r : ''); // @no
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
  var TBAR = null, ACTIVE_TIMER = null;// @C49
  var SERIES = null;   // a work complex's one clock while it runs (startTimedWork): its stop @C55
  try { window.BP_timerRunning = function () { return !!(ACTIVE_TIMER && ACTIVE_TIMER.running && ACTIVE_TIMER.running()); }; } catch (eTS) {}   // j57 seam (R1208): is a complex timer counting?
  function tbar() {
    if (!TBAR) {// @no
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
      TBAR.appendChild(TBAR._b); TBAR.appendChild(TBAR._l); TBAR.appendChild(TBAR._v); TBAR.appendChild(TBAR._p); TBAR.appendChild(TBAR._s);// @C49
      TBAR._p.addEventListener('click', function () { if (ACTIVE_TIMER) ACTIVE_TIMER.toggle(); }); // @C49
      // D2 (Phil RESET 10-13): "Timer back button: one tap goes to the previous set, never two."
      // R1589: the ⏮ is the ⏭'s mirror and it is refused in exactly one state. A running
      // between-complex transition owns the bar, and ACTIVE_TIMER underneath it is the FINISHED
      // previous complex (R850) — stepping that timer's idx would walk the athlete back INSIDE the
      // complex she already left, two sets from where the bar says she is. The transition itself has
      // no previous set to return to, so the tap moves nothing rather than guessing.
      TBAR._b.addEventListener('click', function () {
        if (TRANS_SKIP) return;// @C49
        if (ACTIVE_TIMER && ACTIVE_TIMER.back) ACTIVE_TIMER.back();// @C49
      });
      TBAR._s.addEventListener('click', function () {
        // R850: a running between-complex transition owns the ⏭ — ACTIVE_TIMER during a transition
        // is the FINISHED previous complex (held for its "complex done" cue), whose skip() no-ops.
        if (TRANS_SKIP) { TRANS_SKIP(); return; }// @C49
        if (ACTIVE_TIMER) ACTIVE_TIMER.skip();// @C49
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
    if (ACTIVE_TIMER && ACTIVE_TIMER.running() && sid && sid === TIMER_SID) return;// @C49
    if (ACTIVE_TIMER) ACTIVE_TIMER.stop();// @C49
    ACTIVE_TIMER = null; TIMER_SID = null;
    if (TBAR) TBAR.hidden = true;// @C49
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
    if (!sid) return;// @no
    try { reportError('event_begin', 'Begin ' + sid, 'tstart', '', false); } catch (eBegin) {}
  }
  // R850 (Phil 2026-09-03, an athlete 09-02): EVERY TRANSITION IS SKIPPABLE — the 2:30 between-complex
  // countdown fired correctly but could not be skipped to keep moving (the bar's ⏭ was wired only
  // to ACTIVE_TIMER, which during a transition is the FINISHED previous timer whose skip() no-ops).
  // TRANS_SKIP is the transition's own skip hook: armed while a transition counts, cleared with it.
  var TRANS_SKIP = null;
  function chainCancelTransition() { if (CHAIN.transT) { clearTimeout(CHAIN.transT); CHAIN.transT = null; } TRANS_SKIP = null; }// @no
  function chainStop() { CHAIN.on = false; chainCancelTransition(); releaseWake(); chainForget(); }
  // R685 (Phil's 2026-08-29 session): CHAIN.on was in-memory only, so an iOS memory-kill reload
  // silently ended the chain and every gap became trailing-rest-only with no tell. The running
  // chain now persists (localStorage — sessionStorage dies with the killed process, the exact
  // event this survives) and render() re-adopts it for the same session within 3 hours. Only the
  // ON/OFF state persists: the running slot timer is honestly gone after a reload; the athlete
  // restarts the current complex and every advance chains again from there.
  var CHAIN_PERSIST_MS = 3 * 60 * 60 * 1000;// @C49
  function chainRemember() { try { localStorage.setItem('bp_chain_on', CHAIN.sid + '|' + Date.now()); } catch (e) {} }
  function chainForget() { try { localStorage.removeItem('bp_chain_on'); } catch (e) {} }
  function chainRecall(sid) {
    try {
      var v = localStorage.getItem('bp_chain_on'); if (!v) return false; // @no
      var p = v.split('|');
      if (p[0] !== String(sid)) return false;// @C49
      if (Date.now() - Number(p[1] || 0) > CHAIN_PERSIST_MS) { chainForget(); return false; }// @C49
      CLOCK_DAY = ymd(new Date(Number(p[1])));   // the day it was begun comes back with it @C42 @C68
      return true;
    } catch (e) { return false; }
  }
  // Screen Wake Lock while the chain runs: an unattended chain on a locked phone would suspend its
  // timers (they self-correct on wake — st.end is wall-clock — but the cue would fire late, which
  // is the one thing a rest timer must not do). Progressive: absent API = silently none.
  var WAKE = null, WAKE_ASK = false;   // WAKE_ASK: one ask in flight, never two (a second sentinel was held by nothing and never released)
  function requestWake() { try { if (navigator.wakeLock && !WAKE && !WAKE_ASK) { WAKE_ASK = true; navigator.wakeLock.request('screen').then(function (w) { WAKE_ASK = false; WAKE = w; w.addEventListener('release', function () { if (WAKE === w) WAKE = null; }); }).catch(function () { WAKE_ASK = false; }); } } catch (e) { WAKE_ASK = false; } } // @C49
  function releaseWake() { try { if (WAKE) { WAKE.release().catch(function () {}); WAKE = null; } } catch (e) {} }// @no
  // ROW 941 (2) — THE SCREEN STAYS AWAKE WHILE A CLOCK RUNS (GRADER 12-22 16:50; found by Phil: 'Tempo timer worked great but dies midway
  // if phone sleeps so should keep going'). The answer and its sources: qa/reports/TEMPO-SLEEP/READY.md. A phone that locks by itself
  // hides the page, and a hidden page's count dies; nothing asked the phone to stay awake unless Begin Workout ran. Now the tap that
  // starts any clock (Start Complex, a hold's or a timed set's ▶, a work series, Tempo) asks for the screen wake lock, and it is
  // released when no clock runs (looked at every 2 s; a paused complex clock holds nothing; Begin Workout keeps its own hold, as
  // before). WebKit releases it whenever the page hides and refuses an ask while hidden, so it is asked again when she is back with a
  // clock running. A press of the side button still locks the phone and the tempo still stops there (a tap restarts it). In the
  // home-screen app the lock works from iOS 18.4; before that it is silently nothing, today's behaviour. No pixel.
  // Reversing line: WAKE_CLOCKS_ON = false.
  var WAKE_CLOCKS_ON = true;   // row 941 (2); reversing line: false @C55
  function clockRuns() { var t = ACTIVE_TIMER; return !!((t && t.running() && !(t.paused && t.paused())) || CHAIN.transT || TEMPO.seq.length || (PARK ? PARK.root : app).querySelector('.holding')); } // every tile that counts reads .holding; HOLDS_RUNNING is not asked (row 944 find 2: it leaked) @C55
  function wakeClock() { if (WAKE_CLOCKS_ON) requestWake(); }   // inside the tap that starts a clock: WebKit grants the first ask only under her tap @C55
  function wakeSync() { if (!WAKE_CLOCKS_ON) return; if (clockRuns()) { if (!document.hidden) requestWake(); } else if (!CHAIN.on) releaseWake(); } // @C55
  setInterval(wakeSync, 2000);// @no
  document.addEventListener('visibilitychange', function () { if (!document.hidden && CHAIN.on) requestWake(); wakeSync(); }); // @C49
  function chainTransition(gapS, next) {
    chainCancelTransition();
    var end = Date.now() + gapS * 1000;
    // R850: arm the skip AFTER the cancel above (which clears any prior hook). Skipping cancels the
    // pending tick first, so the transition can never re-fire behind the started block.
    TRANS_SKIP = function () {
      if (!CHAIN.transT) return;                     // stale hook (superseded/stopped): never double-start @C49
      chainCancelTransition();
      if (typeof tclipCut === 'function') tclipCut();   // P3-TIMERS: a skipped countdown stops mid-word @A135 @A136
      beep(); timerAlert('Next complex', 'go', '', true); // @C49
      chainGo(next);
    };
    (function tickT() {
      sleptOver();   // locked overnight: the chain is over @C68
      if (!CHAIN.on) { TRANS_SKIP = null; return; }// @C49
      var left = Math.max(0, Math.round((end - Date.now()) / 1000));
      var b = tbar(); b.hidden = false; document.body.classList.add('has-tbar');
      b._l.textContent = 'Next complex'; b._v.textContent = 'in ' + fmt(left); b._p.hidden = true;
      b._s.hidden = false;                           // R850: the same ⏭ affordance the rest timer has
      // C55 'The 3-2-1 countdown sounds only before a timed exercise, never before a complex': the next complex's countdown is silent but its beep @C55
      if (left <= 0) { CHAIN.transT = null; TRANS_SKIP = null; beep(); timerAlert('Next complex', 'go', '', true); chainGo(next); return; } // @C49
      CHAIN.transT = setTimeout(tickT, 250);// @no
    })();
  }
  function chainGo(next) {   // the next complex as the workout stands now: a redraw since the countdown began made new cards @C55
    if (TIMER_STAY_ON) CHAIN.list.forEach(function (c) { if (c.key === next.key) next = c; }); // @C55
    next.start();
  }
  // C31 'a drill's last set counts work_day_set_s and no rest; the switch is its rest': the seconds the engine names (last_rest_s) come off a slot's last round; the clock ran the rest AND the switch, 5 minutes longer than the card (audits B and E 12-27) @C31
  function clockRounds(ivs, last) { var a = (ivs || []).slice(); if (a.length && last > 0) a[a.length - 1] = Math.max(0, a[a.length - 1] - last); return a; } // @C31 @C55
  function chainAdvance(key) {
    if (!CHAIN.on) return;// @C49
    if (SESSION ? CHAIN.sid !== (SESSION.session_id || SESSION.date) : !TIMER_STAY_ON) return;   // no workout on the screen: the athlete is on another tab, Begin Workout runs on (row 1104) @C49 @C55
    if (TIMER_STAY_ON && !SESSION) keptRead(CHAIN.sid);   // the day may be done on another phone: asked at each complex's end @C67
    var i = -1;
    for (var x = 0; x < CHAIN.list.length; x++) if (CHAIN.list[x].key === key) { i = x; break; }// @no
    if (i < 0) return;                                            // a timer outside the chain's list @C49
    var next = CHAIN.list[i + 1];
    if (!next) { chainStop(); timerAlert('Workout done', 'all complexes run', '', true); return; } // @C49
    // L301 (Phil 2026-08-29): the transition is the FULL complex_switch_min cell, ADDED per
    // boundary — the excess-over-trailing reading is DEAD (the server's own reversing-line note
    // names the old expression here as the thing that must never return). L311 (Phil 2026-08-30,
    // "5 blocks = 4 transitions"): every rendered block takes one, warm-up blocks included — the
    // isComp gate was the same dead 08-28 reading. Phil's 08-31 session convicted all three faces
    // live: WUp1→Comp1 nothing, Comp1→Comp2 15s (150−135 excess), Comp2→Comp3 nothing (150−150).
    var gap = CHAIN.switchS || 0;// @cell:complex_switch_min

    if (gap > 0) chainTransition(gap, next); else chainGo(next);// @C49
  }
  function makeTimer(node, pauseBtn, intervals, label, roundsOf, key) {
    var seq = intervals.slice();
    var idx = 0;
    // Which round's rest is currently running — idx walks the interval sequence, and the round titles
    // are in the same order, so the label follows the countdown without extra bookkeeping.
    var roundLabel = (roundsOf && roundsOf[0]) || ''; // @C49
    var interval = seq[0];
    var st = { running: false, paused: false, end: 0, rem: interval, t: null };
    var api;
    function pub(txt) {            // mirror this timer into the pinned bar (rule 5)
      if (ACTIVE_TIMER !== api) return;// @C49
      var b = tbar(); b.hidden = false;
      // Phil: "The timer shows complex one. It should show complex one in the set it's on, also in
      // that bottom footer." The countdown is between-set rest, so the set is the half that tells you
      // where you are; the complex alone does not.
      b._l.textContent = (typeof tbarSetText === 'function') ? tbarSetText(label, roundLabel) : (label || 'Complex') + (roundLabel ? ' · ' + roundLabel : ''); // @C49
      b._v.textContent = txt;
      b._p.hidden = !st.running;
      if (b._b) b._b.hidden = !st.running;     // R1589: ⏮ is live only while a set's rest is counting @C49
      b._p.textContent = st.paused ? '▶' : '⏸'; // @C49
      document.body.classList.add('has-tbar');
    }
    // A finished complex holds its last cue then gives the space back — but that "give it back" is a
    // DELAYED unpub, and a timer restarted inside that window used to be killed by the stale one:
    // the bar went hidden while a countdown was still running, breaking rule 5 (the timer stays in
    // view). Found by j1, not by Phil. The pending unpub is now cancellable, and unpub refuses to
    // hide a bar whose timer is live.
    var unpubT = null;
    function cancelUnpub() { if (unpubT) { clearTimeout(unpubT); unpubT = null; } }// @no
    function laterUnpub(ms) { cancelUnpub(); unpubT = setTimeout(function () { unpubT = null; unpub(); }, ms); }
    function unpub() {
      if (ACTIVE_TIMER !== api) return;// @C49
      if (st.running) return;              // never blank the bar out from under a live countdown @C49
      ACTIVE_TIMER = null;
      if (TBAR) TBAR.hidden = true;// @C49
      document.body.classList.remove('has-tbar');
    }
    function tick() {
      if (sleptOver() && !st.running) return;   // locked overnight @C68
      var left = Math.max(0, Math.round((st.end - Date.now()) / 1000));
      // C55: no spoken 3-2-1 before a complex's next set either (row 765, Phil 12-17 '3-2-1 now before complex starts'); the beep is hers @C55
      if (left <= 0) {// @C49
        // The complex is OVER once the last round's rest has elapsed. A 1-round slot (a single carry)
        // announcing "next round" is announcing a round that does not exist.
        if (idx >= seq.length - 1) {// @C49
          clearTimeout(st.t); st.running = false; st.t = null;
          node.textContent = 'complex done'; pauseBtn.hidden = true;
          pub('complex done'); laterUnpub(8000);          // hold the last cue, then give the space back @C49
          if (typeof tclipEnd === 'function') tclipEnd(key);   // P3-TIMERS 4B: a complex's buzzer (the beep below then only vibrates) @C55
          beep(); timerAlert('Complex done', 'move on', '', true);   // sticky — the last cue must not be missed @C49
          if (typeof chainAdvance === 'function') chainAdvance(key);   // R606: the chain rolls on @C49
          return;
        }
        idx += 1;
        interval = seq[idx];
        roundLabel = (roundsOf && roundsOf[idx]) || roundLabel;// @C49
        if (typeof tclipRound === 'function') tclipRound(key, idx, 'roll');   // P3-TIMERS 6A @A135 @A136
        st.end = Date.now() + interval * 1000; left = interval; node.classList.add('flash'); setTimeout(function () { node.classList.remove('flash'); }, 900); beep(); timerAlert('Next set', 'go', '', true); } // @C49
      node.textContent = 'next ' + fmt(left);
      pub('next ' + fmt(left));
      st.t = setTimeout(tick, 250);
    }
    // Phil: "If I start the complex, set one, and I finish it early and I want to start the time for
    // set two, is there a fast-forward button to go to the next complex?" There wasn't. A rolling
    // timer that can only be waited out is wrong for an athlete who finished early — and it is also
    // how he was trying to check that the interval drops when a paired lift runs out of sets.
    function skip() {
      if (!st.running) return;// @C49
      if (idx >= seq.length - 1) {                 // last round: end the complex rather than roll on @C49
        clearTimeout(st.t); st.running = false; st.t = null;
        node.textContent = 'complex done'; pauseBtn.hidden = true;
        pub('complex done'); laterUnpub(4000);
        if (typeof tclipRound === 'function') tclipRound(key, idx, 'stop');   // P3-TIMERS: skipped out, no buzzer @A135 @A136
        if (typeof chainAdvance === 'function') chainAdvance(key);   // R606: a skipped-out complex still chains @C49
        return;
      }
      idx += 1;// @C49
      interval = seq[idx];
      roundLabel = (roundsOf && roundsOf[idx]) || roundLabel;// @C49
      if (typeof tclipRound === 'function') tclipRound(key, idx, 'tap');   // P3-TIMERS 6A @A135 @A136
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
      if (!st.running) return;// @C49
      if (idx > 0) {                               // set 1 has nothing before it — the tap restarts its rest @C49
        idx -= 1;
        interval = seq[idx];
        roundLabel = (roundsOf && roundsOf[idx]) || roundLabel;// @C49
      }
      if (typeof tclipRound === 'function') tclipRound(key, idx, 'tap');   // P3-TIMERS 6A @A135 @A136
      st.paused = false;
      st.end = Date.now() + interval * 1000;
      clearTimeout(st.t);
      tick();
    }
    function toggle() {
      if (!st.running) return;// @C49
      if (st.paused) { st.paused = false; st.end = Date.now() + st.rem * 1000; pauseBtn.textContent = '⏸'; tick(); } // @C49
      else {
        st.paused = true; clearTimeout(st.t);
        if (typeof tclipRound === 'function') tclipRound(key, idx, 'stop');   // P3-TIMERS: a pause silences the clips @A135 @A136
        st.rem = Math.max(0, Math.round((st.end - Date.now()) / 1000));
        pauseBtn.textContent = '▶'; node.textContent = 'paused ' + fmt(st.rem); pub('paused ' + fmt(st.rem));
      }
    }
    pauseBtn.addEventListener('click', toggle);
    api = {
      // ROW 706 item 5 (OFF, SWAP_OWN_TIMER): the rounds not yet started take a swap's re-priced seconds; the round running keeps its own @C55
      reprice: function (arr, all) { var f = all ? 0 : idx + ((st.running || st.paused) ? 1 : 0); arr = arr || []; for (var i = f; i < arr.length; i++) if (arr[i] >= 0) seq[i] = arr[i]; if (all || arr.length >= f + 1) seq.length = Math.max(arr.length, idx + 1); while (seq.length > idx + 1 && !(seq[seq.length - 1] > 0)) seq.length--; if (!(st.running || st.paused)) { interval = seq[idx]; st.rem = interval; } }, // @C55 row 721: the rounds a swap no longer fills are gone, a back tap's plan puts them back
      toggle: toggle,
      skip: skip,
      back: back,
      running: function () { return st.running; },
      paused: function () { return st.paused; },   // row 941 (2): a paused clock holds no wake lock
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
        newPause.textContent = st.paused ? '▶' : '⏸'; // @C49
        // Paint the state NOW rather than waiting up to 250ms for the next tick: a header that reads
        // blank after every logged set is the same "did my timer die?" the orphan itself caused.
        if (st.paused) node.textContent = 'paused ' + fmt(st.rem); // @C49
        else if (st.running) node.textContent = 'next ' + fmt(Math.max(0, Math.round((st.end - Date.now()) / 1000))); // @C49
        pub(node.textContent);
        return api;
      },
      stop: function () { clearTimeout(st.t); st.t = null; st.running = false; st.paused = false; node.textContent = ''; pauseBtn.hidden = true;
        if (typeof tclipRound === 'function') tclipRound(key, idx, 'stop'); },   // P3-TIMERS @A135 @A136
      start: function () {
        if (st.running) return;// @C49
        // one timer at a time — this is what lets the pinned bar be unambiguous
        if (typeof SERIES === 'function') SERIES();   // a work complex's clock too @C55
        if (ACTIVE_TIMER && ACTIVE_TIMER !== api) ACTIVE_TIMER.stop();// @C49
        cancelUnpub();                     // a restart cancels any pending "give the space back"
        // R606: a manual start supersedes any pending between-complex transition — the chain then
        // continues from THIS slot (advance keys off whichever timer finishes), never broken.
        if (typeof chainCancelTransition === 'function') chainCancelTransition(); // @C49
        if (WAKE_CLOCKS_ON || (typeof CHAIN === 'object' && CHAIN.on)) requestWake(); // @C49 row 941 (2): a single Start Complex holds the screen too
        ACTIVE_TIMER = api; TIMER_SID = SESSION ? (SESSION.session_id || SESSION.date) : (TIMER_STAY_ON && CHAIN.on) ? CHAIN.sid : SESSION; clockDay();// @no
        // READER FIRST (Phil 2026-10-22, item 2 / A39 no / D28): the Begin Workout button is back exactly as it stood
        // before A22, and the freeze's first mark KEEPS its second source — a kid who skips Begin and taps Start Complex
        // still marks the dynamic freeze (REFUSALS row 11). reportError dedupes per message, so Begin and the first start
        // are at most two rows and never a storm. Reversing line: delete this call and markBegin.
        if (typeof markBegin === 'function') markBegin(TIMER_SID); // @C52
        primeAudio(); st.running = true; st.end = Date.now() + interval * 1000; pauseBtn.hidden = false; tick();
        if (typeof tclipRound === 'function') tclipRound(key, idx, 'start');   // P3-TIMERS 4B a complex's chime, 6A tempo @C55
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
    if (!ACTIVE_TIMER || !ACTIVE_TIMER.running()) return null;// @C49
    if (!ACTIVE_TIMER.key || ACTIVE_TIMER.key() !== key) return null;// @C49
    if (!TIMER_SID || TIMER_SID !== sid) return null;// @C49
    return ACTIVE_TIMER;
  }
  // ==== ROWS 941 (1), 1104 (1) — THE WORKOUT TIMER STANDS THROUGH ANY TAB (found by Phil: 'Mason navigated away by accident from workout
  // to profile and lost his workout timer'). THE CAUSE: Begin Workout asked the workout screen what comes next (chainAdvance needed
  // SESSION, which the Calendar and the Profile set to null), so it stopped at the end of the complex she left on. THE CURE: it asks its
  // own list, no screen; nothing of the screen is kept for it, so the return is the open of any day, its read included (C13, C43). It
  // saves no set: a work complex, which logs its own sets, never starts behind another tab; it waits for the athlete's Start Complex (CHAIN.due).
  // The Workout icon returns to the workout whose clock runs, that day only (clockSid): a newer day is never held back (C42). A hold's ▶,
  // a lone timed series and ▶ Tempo end at a tab tap as they do today. All of this is seen, so it waits for his pass (C49).
  var TIMER_STAY_ON = true;  // rows 941 (1), 1104 (1): ON, A180 pass (Phil 12-27 06:09); reversing line: false @C55 @C49
  // THE SAVED SETS, THEIR OWN SWITCH: no set the athlete did not do, none twice. A phone that slept wakes with no clock of an earlier day, and no
  // work series whose last set was due while it slept: on the same day the set that was counting is saved, and no other (sleptOver, C68). A work complex, on its screen or kept behind another tab (PARK, row 1033 (B)),
  // asks the server as each set starts, again before its buzzer, and on the return (keptRead): a set logged on another phone is not run again, a day
  // done ends it, as a move the server accepted does (C43, C67). No answer: the set is saved. A timed set left counting for another day's workout saves
  // nothing under either (C68). An answer that brings no such news leaves no trace. Reversing line: SET_SAFE_ON = false.
  var SET_SAFE_ON = true;  // @C43 @C68
  var CLOCK_DAY = '', CLOCK_BEAT = Date.now(), NIGHTS = 0, SERIES_DUE = 0, SERIES_SAVE = null;   // the day the clocks were first started; the last time any clock was looked at; sleeps that ended them; when the running work series ends if nothing stops it, and the save of its set that is counting now @C68
  function clockDay() {   // asked as a workout clock starts: Begin Workout's later complexes keep its day; the Tempo count is no workout clock @C68 @C42
    if (!CLOCK_DAY || !(CHAIN.on || (ACTIVE_TIMER && ACTIVE_TIMER.running()) || (PARK ? PARK.root : app).querySelector('.holding'))) CLOCK_DAY = ymd(new Date()); // @C68 @C70
  }
  function clockSid() {   // the workout whose own clock runs, or waits at a work complex, today @C55 @C42
    if (!TIMER_STAY_ON || CLOCK_DAY !== ymd(new Date())) return null; // @C42
    return (ACTIVE_TIMER && ACTIVE_TIMER.running()) ? TIMER_SID : (CHAIN.on && (CHAIN.transT || CHAIN.due)) ? CHAIN.sid : null; // @C55
  }
  function sleptOver() {   // asked by every workout clock before it counts, whichever wakes first: true = the phone slept and its clocks are an earlier day's, or the work series would have ended by now: every clock is over @C68
    var now = Date.now(), was = CLOCK_BEAT; CLOCK_BEAT = now;
    if (!SET_SAFE_ON || now - was < 90000 || ((!CLOCK_DAY || CLOCK_DAY === ymd(new Date(now))) && !(SERIES_DUE && now > SERIES_DUE))) return false;   // awake across midnight the athlete trains on (a hidden page's timers run once a minute at the least) @C68
    if (SERIES_SAVE && CLOCK_DAY === ymd(new Date(now))) SERIES_SAVE();   // the same day: the set that was counting as the phone slept is saved, once @C68
    NIGHTS++; if (SERIES) SERIES(); if (CHAIN.on) chainStop(); if (CHAIN.tell) CHAIN.tell(); clearTimerBar(); parkEnd(); return true; // @C68
  }
  setInterval(sleptOver, 2000);// @no
  // ROW 944 (GRADER 12-22, the blind attack's six finds; qa/reports/LANE-TIMERSTAY/READY.md). THE KEPT SCREEN LIVES ONLY AS LONG AS ITS
  // CLOCK, AND ONLY ON THE DAY IT WAS KEPT: when no clock of hers runs (and no count or held seconds wait for her on it) or the date has
  // turned, it is dropped (looked at every 2 s and at every door) and the Workout icon opens her day as it always did, with its read
  // (C13, C68 'a set belongs to the day the athlete trained'; a new build's reload is no longer put off). Back on a kept screen whose
  // board her coach moved, with no set logged, the new board is painted (C13), the open's own late read included. Nothing of a tile's
  // clock paints over another tab (no toast, no banner; the count card waits for her return: C48, C49); the sounds play. A day the
  // week dropped is not kept (C42). A day left sets SESSION free at once, so a timer left saves no set under either day (C68).
  var PARK = null, PARK_BACK = -1;   // the kept workout screen: { s: her SESSION, host, root, meta, y, day, owed }; PARK_BACK: the screen a kept one was put back on @C55
  function parkBusy(box) { return TIMER_STAY_ON ? !!SERIES : !!((ACTIVE_TIMER && ACTIVE_TIMER.running()) || CHAIN.transT || TEMPO.seq.length || box.querySelector('.holding')); } // @C55
  function parkEnd() { if (PARK) { if (SESSION === PARK.s) SESSION = null; PARK.host.remove(); PARK = null; } }   // its tiles leave the page: each clock ends silent @C68
  function dayOver(sid) {   // the day is done, or planned elsewhere, on the server: its clocks end @C67 @C68
    if (SET_SAFE_ON && PARK && String(PARK.s.session_id) === String(sid)) parkEnd(); // @C67
    if (String(clockSid()) === String(sid)) { chainStop(); clearTimerBar(); } // @C67
  }
  function parkKept() { if (PARK && !(PARK.day === ymd(new Date()) && (PARK.owed || parkBusy(PARK.root)))) parkEnd(); return PARK; }   // find 1: no clock, nothing owed, or another day: not kept @C55 @C68
  function parkMoved(s, fresh, box) { return !!fresh && !isDoneSession(fresh) && boardSig(fresh) !== boardSig(s) && !sessionHasLoggedSets(fresh) && !box.querySelector('.ex-row.done') && !CHAIN.on && !(ACTIVE_TIMER && ACTIVE_TIMER.running()); } // find 3: her coach moved a board with no set logged @C13
  function parkFresh(sid) { if (isCurrent(PARK_BACK) && SESSION && String(SESSION.session_id) === String(sid) && parkMoved(SESSION, cachedSession(sid), app)) openSession(sid); }   // find 3: the open's own read landed after she was back on the kept screen @C13
  function reloadOwed() { var pendR = null; try { pendR = sessionStorage.getItem('bp_pending_reload'); } catch (e) {} if (pendR) { try { sessionStorage.removeItem('bp_pending_reload'); } catch (e) {} versionHandshake(pendR); } } // @no
  setInterval(function () { if (PARK && !parkKept() && NAV && NAV.querySelector('.nav-b.on[data-k="cal"]')) reloadOwed(); }, 2000);   // find 1: the kept screen ends with its clock; on the calendar a put-off reload goes (L132) @machine:save
  function parkAway() {                        // a tab's door (Calendar, Profile, Tell coach), before it draws; a work complex's clock (SERIES) stands through it as the complex timer it replaced did @C55
    if (parkKept()) return;   // kept until she is back on it, opens another day, or its clock ends @C55
    if (!SERIES || !SESSION || isDoneSession(SESSION) || !app.querySelector('.ex-row') || !app.attachShadow || !parkBusy(app)) return; // @C55
    var host = el('div', 'park'), root; host.hidden = true;
    try { root = host.attachShadow({ mode: 'open' }); } catch (e) { return; } // @machine:error
    PARK = { s: SESSION, host: host, root: root, meta: meta.textContent, y: window.scrollY, day: ymd(new Date()), owed: null };
    while (app.firstChild) root.appendChild(app.firstChild);
    document.body.appendChild(host);
  }
  function parkBack() {                        // she is back on her workout: the same nodes, her place, her clocks as they stand
    var p = PARK, sid = p.s.session_id;
    if (parkMoved(p.s, cachedSession(sid), p.root)) { parkEnd(); return openSession(sid); }   // row 944 find 3 @C13
    PARK = null; PARK_BACK = ++SCREEN_SEQ; primeAudio();
    var hR = REOPEN_HOLD[sid]; if (hR && hR.scr && !hR.answered) hR.scr = SCREEN_SEQ;   // find 6: a refusal behind redraws this screen, as openSession adopts it @C67
    try { sessionStorage.setItem('bp_open_session', sid); } catch (e) {}
    SESSION = p.s; app.innerHTML = ''; while (p.root.firstChild) app.appendChild(p.root.firstChild); p.host.remove();
    meta.textContent = p.meta; renderNav('wo'); try { window.scrollTo(0, p.y); } catch (e2) {}
    if (TEMPO_SHOW_ON && !TEMPO.seq.length) tempoShowOff();   // a count that ended while she was away leaves no words on its card @C55
    if (typeof p.owed === 'function') p.owed();   // find 4: the count her series owes is asked now, on her workout @C48
    if (SET_SAFE_ON) keptRead(sid);   // the return reads the day, as every open does @C13 @C43
    skipTimer(String(sid), Object.keys(MARKED[String(sid)] || {}));   // a skip that landed while the athlete was away @C55
  }
  var KEPT_MS = 0;   // how long the last such answer took
  function keptRead(sid) {   // the server's word on a running work complex's day: as each set starts, before its buzzer, and on the return @C43 @C67
    var tk = reopenAsk(sid), at = Date.now();
    fetchJson(bpTagRead(readUrl() + '?action=session&athlete=' + encodeURIComponent(athlete) + '&session_id=' + encodeURIComponent(sid) + '&token=' + encodeURIComponent(token), 'kept')).then(function (d) {
      var s = d && d.ok && d.session; if (!s) return;   // no word: the clock runs on, its sets wait in the queue @C43
      KEPT_MS = Date.now() - at;
      if (isDoneSession(s) && reopenHeld(sid, tk)) s = reopenFlip(s);   // read before the reopen landed @C67
      var on = !!SESSION && String(SESSION.session_id) === String(sid);
      if (isDoneSession(s)) { cacheSession(sid, s); var here = on && !PARK && app.querySelector('.ex-row'); dayOver(sid); if (here) safeRender(s, sid); }   // done on another phone: the clock ends, no set after it @C67
      else if (on) { awaySets(s); if (!SERIES) awayDrawn(); } // @C43
    }).catch(function () {}); // @machine:error
  }
  function workRowsOn() { return [].slice.call((PARK ? PARK.root : app).querySelectorAll('.ex-row')).filter(function (r) { return r._f36; }); } // @C55
  function awaySets(s) { workRowsOn().forEach(function (r) { if (loggedIn(s, r._f36)) r._away = 1; }); }   // logged on the server: not run again @C43
  function awayDrawn() {   // drawn done in their own rows, as this phone's are (a timed work set shows no number); nothing else on the screen is touched, so what is typed stays @C43 @C67
    var rows = workRowsOn().filter(function (r) { return r._away && !r.classList.contains('done'); });
    rows.forEach(function (r) { r.classList.add('done'); r._f36.check.classList.add('done'); r._f36.check.textContent = '✓'; }); if (rows.length) refocus(); // @C43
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
  var D172_HOLD_TILE = true;// @C49
  function holdLeadIn(btn, go, dead) {   // dead: the lead-in ended with its tile gone (row 944 find 2: the series behind it ends too)
    var lead = D172_HOLD_TILE ? (Number(SESSION && SESSION.hold_lead_s) || 0) : 0;// @cell:hold_lead_in_s
    if (!(lead > 0)) { go(); return; }// @C49
    primeAudio(); wakeClock(); clockDay();                 // unlock audio on the tap that starts it (iOS); row 941 (2): the screen stays awake
    var rem = lead, night = NIGHTS;
    HOLDS_RUNNING++;                                       // a re-render must not detach the tile mid lead-in
    btn.classList.add('holding'); btn.textContent = String(rem);
    miniToast('Get set');
    btn._tclipSaid = false; btn._tclipVoice = false;
    if (typeof tclipPrime === 'function' && TIMER_CLIPS_ON) tclipPrime();   // under her tap: iOS unlocks the voice only in a gesture @C55
    if (typeof tclipLeadCount === 'function') tclipLeadCount(btn, rem);     // a 3 s lead-in speaks from the tap @C55
    var iv = setInterval(function () {
      sleptOver(); if (night !== NIGHTS) { btn.classList.remove('holding'); btn.textContent = '▶'; }   // a night slept through: not started in the morning @C68
      if (!btn.isConnected || btn._leadStop || night !== NIGHTS) { btn._leadStop = false; clearInterval(iv); HOLDS_RUNNING = Math.max(0, HOLDS_RUNNING - 1); if (btn._tclipSaid && typeof tclipCut === 'function') tclipCut(); if (dead) dead(); return; }   // left the workout, swapped, or F36's series stopped: no beep, no set, the voice stops mid-word @C68
      rem--;
      if (rem > 0) { btn.textContent = String(rem); if (typeof tclipLeadCount === 'function') tclipLeadCount(btn, rem); if (rem <= 3) { if (typeof tclipLeadBeep === 'function') tclipLeadBeep(btn); else beep(); } return; }// @A70
      clearInterval(iv);
      HOLDS_RUNNING = Math.max(0, HOLDS_RUNNING - 1);
      if (typeof tclipLeadBeep === 'function') tclipLeadBeep(btn); else beep(); // @C55
      btn._tclipVoice = false; if (TCLIP.leadBtn === btn) TCLIP.leadBtn = null; // @C55
      miniToast('Go');
      go();
    }, 1000);
  }
  function startHold(btn, secs, done) {                    // duration items: countdown then log
    // Phil, after a full session: "There's no way to stop the exercise timer... I should be able to
    // tap and stop it because I should be able to log it without the timer. It forced me to do the
    // whole 60 seconds." A carry that is over at 40s should log at 40s — the athlete decides when the
    // set ended, not a countdown. Tapping again STOPS it and logs what was actually held.
    primeAudio(); wakeClock(); clockDay();                 // unlock audio on the tap that starts it (iOS); row 941 (2)
    var rem = secs, held = 0, sid0 = SESSION && SESSION.session_id, night = NIGHTS;
    HOLDS_RUNNING++;
    btn.classList.add('holding'); btn.textContent = rem + 's';
    var iv = setInterval(function () {
      sleptOver();
      var onto = null; if (SET_SAFE_ON) { try { onto = SESSION ? SESSION.session_id : sessionStorage.getItem('bp_open_session'); } catch (e) {} } // @C68
      if (night !== NIGHTS || (onto && sid0 && String(onto) !== String(sid0))) {   // a night slept through, or another day's workout is open or opening: left, no beep, no set @C68
        clearInterval(iv); iv = null; HOLDS_RUNNING = Math.max(0, HOLDS_RUNNING - 1);
        btn.classList.remove('holding'); btn.removeEventListener('click', stopEarly); btn.textContent = '▶'; return;
      }
      rem--; held++; btn.textContent = rem + 's';
      if (rem <= 0) { finish(); }// @C49
    }, 1000);
    function finish() {
      if (!iv) return;// @no
      clearInterval(iv); iv = null;
      HOLDS_RUNNING = Math.max(0, HOLDS_RUNNING - 1);
      btn.classList.remove('holding');
      btn.removeEventListener('click', stopEarly);
      // Only announce a COMPLETED hold. Stopping early is a deliberate act — the athlete already knows
      // they stopped, and "Done" for a hold they cut short reads as the timer firing on its own.
      // U6/L171 (an athlete 2026-08-15, "spurious beep"): the beep used to sit OUTSIDE this guard, so the
      // banner obeyed the rule above and the SOUND did not — an early stop chimed on the athlete's own
      // tap. Sound and banner now answer to the same condition.
      if (held >= secs) { beep(); timerAlert('Done', 'hold complete'); } // @C49
      done(held);// @A70
      if (PARK && !PARK.owed) PARK.owed = 1;   // row 944: a tile's clock that ended while she was away (seconds held, a set logged) is kept for her return that day @C68
    }
    function stopEarly(ev) { ev.stopPropagation(); finish(); }
    btn.addEventListener('click', stopEarly); // @C49
  }

  // LOG-CHECK (GRADER 12-09 16:22 row 551 item 2; Phil 16:18: 'make sure logging errors don't happen in future before athlete saves workout').
  // Two typed slips in three days each moved a level: Mason's Weighted Neutral Grip Pullup set 5 saved at 115 beside 35 and 40 (12-05), Taylor's Seated
  // External Rotation at 15 beside 2.5 (12-07). The load box opens at the card's number, its +/- move one step, and it takes any typed number.
  // At Finish, before the day is sent as done: a lift whose heaviest logged set is more than log_check_ratio times its lightest, among sets at the same
  // card target (warm-ups have their own), is shown with its sets; she fixes a number or says they are right. A fixed number is a new line for that
  // set (C43), sent the way an edited set already is. The ratio is his Thresholds cell, served as SESSION.log_check_ratio; no cell = no ask.
  // Only sets checked off in this open of the workout are read. KID SCREEN (C49): passed as A145.
  var LOG_CHECK_ON = true;   // A145 pass (Phil 12-09 17:29, at a ratio of 2; GRADER 17:31 row 556). Reversing line: false @C49
  var LC_SETS = {};
  function logCheckNote(exName, t, state, row, fix) { LC_SETS[exName + '|' + t.set_no] = { ex: exName, set: t.set_no, tgt: String(t.target_load == null ? '' : t.target_load), state: state, row: row, fix: fix }; } // @C49
  function logCheckOdd() {
    var R = Number(SESSION && SESSION.log_check_ratio), g = {}, order = [];// @cell:log_check_ratio
    if (!(R > 1)) return [];// @C49
    Object.keys(LC_SETS).forEach(function (k) { var e = LC_SETS[k];
      if (!e.row.classList.contains('done') || !document.body.contains(e.row) || !(Number(e.state.load) > 0)) return; // @C49
      var gk = e.ex + '|' + e.tgt; if (!g[gk]) { g[gk] = []; order.push(gk); } g[gk].push(e); }); // @A145
    return order.map(function (k) { return g[k].sort(function (a, b) { return Number(a.set) - Number(b.set); }); }).filter(function (v) {
      var ls = v.map(function (e) { return Number(e.state.load); });
      return v.length > 1 && Math.max.apply(null, ls) > R * Math.min.apply(null, ls); });// @cell:log_check_ratio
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
          if (!fresh) return;// @C49
          if (!ev || typeof ev.inputType !== 'string' || ev.inputType.indexOf('insert') !== 0) { fresh = false; return; } // @C49
          if (ev.data == null) return;// @C49
          fresh = false; ev.preventDefault(); inp.value = ev.data; try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (eC) {} inp.dispatchEvent(new Event('input', { bubbles: true })); // @A145
        });
        r.appendChild(inp); r.appendChild(el('span', 'lc-u', 'lb × ' + e.state.reps));
        card.appendChild(r); ins.push({ e: e, inp: inp });
      });
    });
    var ok = el('button', 'finish lc-ok', 'These are right'); ok.type = 'button';
    var sync = function () { var ch = ins.some(function (q) { return Number(q.inp.value) !== Number(q.e.state.load); }); ok.textContent = ch ? 'Save and finish' : 'These are right'; }; // @A145
    ins.forEach(function (q) { q.inp.addEventListener('input', sync); });
    ok.addEventListener('click', function () {
      ins.forEach(function (q) { var n = Math.round(Number(String(q.inp.value).replace(/[^0-9.]/g, '')) * 10) / 10; // @C66
        if (n > 0 && n !== Number(q.e.state.load)) { try { q.e.fix(n); } catch (x) {} } });// @C43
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
    if (!SESSION) {// @machine:save
      var sid = ''; try { sid = sessionStorage.getItem('bp_open_session') || ''; } catch (e) {} // @machine:save
      var row = { log_id: seatId(seatOf(slot, exName)), session_id: sid, complex_name: slot.complex_name, exercise: exName,
        set_no: t.set_no, side: '', target_load: t.target_load, target_reps: t.target_reps,
        actual_load: state.load, actual_reps: state.reps, flag: 'recovered', variant_name: variant || '' }; // @machine:save
      if (sid) {// @machine:save
        miniToast('Connection to this workout hiccuped — your set was saved.');
        reportError('discard_averted', 'set logged with no live SESSION — queued via crumb', '',
          'ex=' + exName + ' set=' + t.set_no + ' sid=' + sid);
        return row;   // queueable: rides the normal IndexedDB queue like any set @machine:save
      }
      try {
        var orph = JSON.parse(localStorage.getItem('bp_orphan_sets') || '[]'); // @machine:save
        orph.push(row); localStorage.setItem('bp_orphan_sets', JSON.stringify(orph)); // @machine:save
      } catch (e2) {}
      miniToast('This set could not be attached to a workout — it is saved on this phone. Tell your coach.');
      reportError('orphan_set', 'set performed with no session and no crumb — parked locally', '',
        'ex=' + exName + ' set=' + t.set_no);
      return null;
    }
    return { log_id: seatId(seatOf(slot, exName), t.wu), session_id: SESSION.session_id, complex_name: slot.complex_name, exercise: exName,
      set_no: t.set_no, side: '', target_load: t.target_load, target_reps: t.target_reps,
      actual_load: state.load, actual_reps: state.reps, flag: '', variant_name: variant || '' }; // @machine:save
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
    if (!row) return [];// @no
    if (!eachSide) return [row];// @C68
    var R = {}; for (var k in row) if (Object.prototype.hasOwnProperty.call(row, k)) R[k] = row[k];// @machine:save
    row.side = 'L'; R.side = 'R';
    if (row.duration_s2 != null) { R.duration_s = row.duration_s2; delete row.duration_s2; delete R.duration_s2; }// @C68
    if (row.actual_reps2 !== undefined) { R.actual_reps = row.actual_reps2; delete row.actual_reps2; delete R.actual_reps2; }// @C68 an each-side hold's right side made its own count
    // A SEPARATE log_id. Idempotency is keyed on log_id (HARD rule 4), so sharing one would make the
    // server ack the R row as a duplicate and drop it — a silent half-log with no error anywhere.
    R.log_id = seatId(idTag(row.log_id), /w$/.test(row.log_id));// @machine:save @C69
    return [row, R];
  }
  // LEVEL GOAL (rung pass standard), muted, on line 1 next to the name. ONE value only — the weight, or
  // the reps for bodyweight. Returns null (nothing shown) for warm-up sets and for non-leveled exercises
  // (accessories/stability not in Level Standards) so they never show a bogus goal.
  // STAB-NO-GOAL (GRADER 12-21 18:43 row 873 (1), Phil's pass 19:18): C40 'A stability exercise's card shows no level goal: the athlete logs what the athlete can do'.
  // A stability card (served mode 'stab-rung', a swap of one, or a searched swap the engine doses as one) draws no level goal; a strength card keeps it; the load and
  // reps stay as laid. Reversing line: false.
  var STAB_NO_GOAL_ON = true;// @C40
  function isStabCard(ex) { var b = ex && (ex._alt_of || ex); return !!ex && (ex.mode === 'stab-rung' || ex._stab === true || (!!b && b.mode === 'stab-rung')); } // @C40
  function goalValue(ex, t) {
    if (t.kind === 'warmup') return null; // @C49
    var lg = ex.level_goal;
    if (!lg || (lg.load == null && lg.reps == null)) return null;// @C49
    return lg.load != null ? (lg.load + ' lb') : (lg.reps + ' reps'); // @C49
  }
  // A lane = a small uppercase header + the control under it. Phil 2026-07-18: "reps and lb so
  // small, better place as header or someehre else" — the units used to be an 8px scrap wedged
  // between the number and the + button. As a lane header they're legible, they say what the number
  // IS, and they cost no width. The stepper below shows the bare number.
  function lane(cls, label, node) {
    var d = el('div', cls);
    d.appendChild(el('span', 'lane-l', label || '')); // @no
    if (node) d.appendChild(node);// @no
    return d;
  }
  // A160 PASS (Phil 18:44, GRADER 18:46): an ⓘ beside 'Where you stand' on her Profile; a tap opens two lines on what a level is, a tap
  // closes them (the F14 lesson's pattern, D426: never open by itself). Words of lane E cd3f2f61b. Reversing line: false.
  var LEVEL_EXPLAINER_ON = true;   // A160 pass; reversing line: false @C49
  var LEVEL_EXPLAINER_LINES = [   // kid-sized, true for every exercise type: C38 (.1 .2 .3 steps), C57 strength by its Epley average / C59 stability and work by the rung goal, both at a new round; 'can' because a top or distance rung does not move up (C59) @C38 @C57 @C59
    'Every exercise has a level, like 2.3: the 2 is the level and the .3 is the step inside it (.1, .2, .3).',
    'Reach your goal and the exercise can move up when your next round starts.'
  ];
  var COND_LEAD_IN_ON = false;   // laneC attack 3: a conditioning row's lead-in (a screen change: waits for his 390px pass, C49); reversing line: false @C49
  // A159 PASS (Phil; row 895; lane E 646e3ab43): F59 'Say bodyweight is asked again monthly' (Phil 11-21). A card on the calendar, once a calendar
  // month: asked when her calendar is read from the server until she answers it (Save or Not now mark the month, in localStorage
  // bp_bw_month_<athlete>), never while her one-time setup card is up, never where the engine says her bodyweight was set this month. Save sends her number
  // on the setbw door (C49 'Setup overwrites bodyweight') and nothing else. Reversing line: BW_MONTHLY_ON = false.
  var BW_MONTHLY_ON = true;   // A159 pass; on 12-22 (engine build 20261222T164143Z first); reversing line: false @C49
  // THREE NUMBERS ON THE CARD (GRADER 12-31 07:44 (3), Phil 07:41): bodyweight, train days a week, sport days a week, each showing what stands now (the engine's `checkin`); Save sends the three with what the card showed, so a number left
  // alone never writes over one typed since. An engine that names no checkin gets the bodyweight card below, as before. The setup card asks sport days where the engine says it takes them (intake_sportdays); left alone it saves 0. OFF until his pass of the
  // two 390px shots. Reversing line: MONTHLY3_ON = false.
  var MONTHLY3_ON = true; // @C49 his pass, A186, 12-31 09:39
  function pickIn(from, to, now, choose) { // a small pick of whole numbers; `choose`: the first line where no number of the list stands @C49
    var s = document.createElement('select'), add = function (v, w) { var o = document.createElement('option'); o.value = v; o.textContent = w; s.appendChild(o); }; s.className = 'bw-in'; if (choose) add('', 'Choose…'); // @C49
    for (var n = from; n <= to; n++) add(String(n), String(n)); s.value = choose ? '' : String(now); return s; // @C49
  }
  function bwMonthKey() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
  // Row 895 'an athlete whose weight was typed this month is not asked': a phone that has not asked this month says so on its calendar read (bwq=1), and the engine answers
  // bw_set_month: true where his Write-Back Log dates a write of her bodyweight this month in his Workbook's zone (her Save on any phone, her setup card; Serve.gs
  // BW_SET_MONTH_ON). True: this phone marks the month and asks nothing. The month is the engine's alone (bw_month, his Workbook's zone, C70): an answer that names
  // none (an engine before the card, a read of his log that failed) draws no card and marks nothing; the next calendar read asks again.
  // Not now is sent to the engine too (setbw later=<that month>: one dated line, no cell), so another phone, a reinstall or cleared storage is told the same;
  // unsent (offline), it waits in bp_bw_later_<athlete> and leaves on the next calendar read or reconnect, this phone's mark holding meanwhile. @C49 @C70
  function bwMonthOwed() { try { return BW_MONTHLY_ON && localStorage.getItem('bp_bw_month_' + athlete) !== bwMonthKey(); } catch (eO) { return false; } } // @C49
  function bwLaterDrain() {   // a Not now the engine has not yet been told: sent again; kept until it answers ok @machine:save
    var kL = 'bp_bw_later_' + athlete, mL = ''; try { mL = localStorage.getItem(kL) || ''; } catch (eG) { return; } // @machine:save
    if (!BW_MONTHLY_ON || !/^\d{4}-\d\d$/.test(mL) || BW_LATER_SENDING || !navigator.onLine) return; // @machine:save
    BW_LATER_SENDING = true;
    fetchJson(cfg.WEBAPP_URL + '?action=setbw&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token) + '&later=' + encodeURIComponent(mL)) // @machine:save
      .then(function (r3) { BW_LATER_SENDING = false; if (r3 && r3.ok) { try { if (localStorage.getItem(kL) === mL) localStorage.removeItem(kL); } catch (eR) {} } }) // @machine:save
      .catch(function () { BW_LATER_SENDING = false; });
  }
  var BW_LATER_SENDING = false;
  window.addEventListener('online', function () { bwLaterDrain(); }); // @machine:save
  function renderBwMonthly(data) {
    if (!BW_MONTHLY_ON || (data && data.bw_missing) || document.querySelector('.bw-intake, .bw-monthly')) return;// @C49
    // attack on 76b43d635 (2) and on 21b748634 (4), C70: the month is the one the engine judged (bw_month, his Workbook's zone); this phone's clock names no month:
    // an answer with no bw_month draws no card and marks nothing (a phone already in January would mark January in his December and never ask her that month) @C70
    var k = 'bp_bw_month_' + athlete, m = data && /^\d{4}-\d\d$/.test(String(data.bw_month || '')) ? String(data.bw_month) : ''; // @C70
    if (!m) return; // @C70
    try { if (localStorage.getItem(k) === m) return; } catch (eM) { return; }   // answered this month on this phone (Save or Not now): not asked again; no storage = never asked @C49
    var mark = function () { try { localStorage.setItem(k, m); } catch (eK) {} };   // the month is marked by her ANSWER, not by the card being drawn: a card she left unanswered is still owed @C49
    if (data && data.bw_set_month === true) { mark(); return; }   // her bodyweight was set this month (the engine's word): not asked @C49 @C70
    var card = el('section', 'slot open bw-intake bw-monthly');
    card.appendChild(el('h2', 'slot-title', 'Monthly check-in'));
    var ck = MONTHLY3_ON && data.checkin ? data.checkin : null, inList = function (v, lo, hi) { return /^\d+$/.test(String(v)) && +v >= lo && +v <= hi; }, dIn = null, sIn = null; // @C49
    var body = el('div', 'sets');
    body.appendChild(el('div', 'ex-note', ck ? 'What do you weigh today (lb)?' : 'What do you weigh today (lb)? Your levels and loads use it.')); // @C49
    var inp = document.createElement('input');
    inp.type = 'number'; inp.inputMode = 'decimal'; inp.className = 'bw-in'; inp.min = 60; inp.max = 400; inp.placeholder = 'lb'; // @C49
    if (ck && Number(ck.bw) > 0) inp.value = String(ck.bw); // @C49
    body.appendChild(inp);
    if (ck) { // @C49
      body.appendChild(el('div', 'ex-note', 'Days a week you train:')); body.appendChild(dIn = pickIn(1, Number(ck.days_max), ck.days, !inList(ck.days, 1, Number(ck.days_max)))); // @C49
      body.appendChild(el('div', 'ex-note', 'Days a week you play your sport:')); body.appendChild(sIn = pickIn(0, 7, ck.sportdays === '' ? 0 : ck.sportdays, ck.sportdays !== '' && !inList(ck.sportdays, 0, 7))); // @C49 a blank reads as 0
      body.appendChild(el('div', 'ex-note', 'New numbers count from your next round.')); // @C49 @C14
    }
    var row = el('div', 'bw-monthly-btns');
    var save = el('button', 'roundlog', 'Save'); save.type = 'button';
    var later = el('button', 'p-more', 'Not now'); later.type = 'button';
    var note = el('div', 'ex-note', '');
    later.addEventListener('click', function () { mark(); try { localStorage.setItem('bp_bw_later_' + athlete, m); } catch (eL) {} card.remove(); bwLaterDrain(); });   // Not now holds to next month: marked here, and the engine is told (attack on 21b748634 (2)) @C49
    save.addEventListener('click', function () {
      var t2 = String(inp.value == null ? '' : inp.value).trim(), v2 = /^\d+(\.\d+)?$/.test(t2) ? Number(t2) : NaN;   // plain decimal digits, as the door reads them: '1e2' is no weight (attack on 21b748634 (5)) @C49
      if (!v2 || v2 < 60 || v2 > 400) { note.textContent = 'Enter your weight in pounds (60–400).'; return; } // @C49
      if (dIn && !dIn.value) { note.textContent = 'Choose how many days a week you train.'; return; } // @C49
      if (sIn && !sIn.value) { note.textContent = 'Choose how many days a week you play your sport.'; return; } // @C49
      save.disabled = true; note.textContent = 'Saving…';
      fetchJson(cfg.WEBAPP_URL + '?action=setbw&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token) + '&bw=' + encodeURIComponent(v2) + // @machine:save
          (ck ? '&bwsaw=' + encodeURIComponent(ck.bw) + '&days=' + dIn.value + '&dayssaw=' + encodeURIComponent(ck.days) + '&sportdays=' + sIn.value + '&sportdayssaw=' + encodeURIComponent(ck.sportdays === '' ? 0 : ck.sportdays) : '')) // @machine:save
        .then(function (r2) { if (r2 && r2.ok) { mark(); card.remove(); } else { save.disabled = false; note.textContent = 'Could not save — try again.'; } }) // @machine:save
        .catch(function () { save.disabled = false; note.textContent = 'Could not save — try again.'; });
    });
    row.appendChild(save); row.appendChild(later);
    body.appendChild(row); body.appendChild(note);
    card.appendChild(body);
    // the card of three numbers stands on today's own row: above it the calendar keeps every finished day since the athlete's first, and it opens on today, so a card at the very top stood off the screen (seen on the engine's own calendar, 12-31) @C49
    var nx = app.querySelector('.wo-next'), td = ck ? app.querySelector('.days > .today') || (nx && nx.closest('.day-row')) || app.querySelector('.days > .day-row:last-child') : null; /* no row for today (every open day behind, or the next round not laid): on the next workout's row, else the newest */ if (td) td.parentNode.insertBefore(card, td); else app.insertBefore(card, app.firstChild); // @C49
    if (ck) requestAnimationFrame(function () { try { card.scrollIntoView({ block: 'start' }); } catch (eS) {} }); // after the calendar's own turn to today, in the same frame @C49
  }
  var F14_TIMER_INFO = true;   // A63 pass 2026-11-04; reversing line: false @C49
  // F45 (A102 pass, Phil 2026-11-17) opened the lesson by itself on Complex 1 until a first Start Complex tap. RETIRED by
  // D426 (Phil 2026-11-19, verbatim: "the timer text shows only when the athlete taps the info icon. It never opens by
  // itself."): the lesson starts closed on every phone, every session; the flag now picks only his A91 copy.
  var F45_LESSON_OPEN = true;   // A102 pass (Phil 2026-11-17). Reversing line: false @C49
  // F51 (Phil 2026-11-14, verbatim: "F14 is a build, not a design: an i icon on every tile and on the complex timer. Send
  // one screenshot."): F14's ⓘ on EVERY complex, not Complex 1 alone. HIS A108 NO (Phil 2026-11-18, verbatim: "remove the
  // tile info icon. It sits too far from the timer start to help."): the per-tile ⓘ and its lesson are gone; what is left
  // is the complex ⓘ, which sits beside its own Start Complex. Held off every phone until his pass on the shot (REFUSALS
  // row 27). HIS A111 PASS (Phil 2026-11-19) on design/approvals/f51-complex-info-390.png flips it on.
  // Reversing line: false (the tile ⓘ of A108 is in git at 2b4403c19).
  var F51_EVERY_COMPLEX_INFO = true;// @C49
  var COMPLEX_TIMER_LESSON = 'Start Complex runs the clock. Each set on it covers your lifts and your rest, and the beep starts the next set. ' + // @C49 @C55
    'If you finish early, ⏭ moves you on, and ⏮ goes back one set. A skipped lift makes that set shorter.';
  // F45 on his A91 no (Phil 2026-11-15, verbatim: "end the lesson after 'starts the next set'. Cut 'If you finish early'
  // and what follows."): the lesson F45 opens is his first two sentences; it rides F45_LESSON_OPEN, so the ⓘ's lesson on
  // a phone today is unchanged until his pass on the re-ask. Reversing line: delete this var and its one reader.
  var COMPLEX_TIMER_LESSON_A91 = 'Start Complex runs the clock. Each set on it covers your lifts and your rest, and the beep starts the next set.'; // @C49
  function slotLabel(s) {                              // "WUp1" -> "Warm Up 1"; "Comp1" -> "Complex 1"
    s = String(s || ''); // @no
    var m = s.match(/^W\s*U\s*p?\s*(\d+)/i); if (m) return 'Warm Up ' + m[1]; // @C49
    var c = s.match(/^Comp\s*(\d+)/i); if (c) return 'Complex ' + c[1]; // @C49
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
  // C62 'The step is 5 lb on a barbell, 2.5 lb per hand': plus and minus move by the card's own word (step_lb), to the next real plate; no word, 2.5 as before. A typed weight is never
  // rounded. On by his pass, A183 (C49). Reversing line: false.
  var PLATE_STEP_ON = true;   // @C62 @C49
  function plateStep(ex) { return PLATE_STEP_ON && Number(ex.step_lb) > 0 ? Number(ex.step_lb) : 0; } // @C62
  function isMaxVal(v) { return typeof v === 'string' && v.trim().toLowerCase() === 'max'; } // @C49
  // R1297 — A TYPED REP COUNT SAVES WHOLE (Phil 2026-09-28 07:1x, verbatim: "A typed rep count saves
  // whole: 14 is 14, never 1."). an athlete's 9/21 Dips stood at its prescribed 10 and reached the sheet as
  // 1, 1, 1 for three sets he had done at 14 — and the ONLY way to move a rep count was the ± pair, so
  // 10 -> 14 is four taps and 10 -> 1 is nine, on an evening his phone was taking 12-20 s per save. The
  // same complaint Phil made of the weight field in B2 ("74 taps to reach 185 from 0") was still true of
  // every rep on the screen. `intOnly` is the reps flavour of the load field's tap-to-type: whole
  // numbers only, numeric keypad, and the SAME own-the-insertion guard, so a two-digit entry lands whole
  // instead of concatenating into the prescription (j24's 118582 shape, on reps).
  function stepper(state, key, delta, unit, extraCls, onTouch, maxBase, editable, intOnly, plate) {
    var f = el('div', 'stepper' + (extraCls ? ' ' + extraCls : '') + (editable ? ' editable' : '')); // @no
    // EDITABLE: the value itself is a tap-to-type field, so a weight is ENTERED, not bumped up from 0
    // one press at a time. Phil, B2 2026-07-25: "74 taps to reach 185 from 0." The ± buttons stay for
    // fine ±2.5 tweaks once they are near their weight — this is "both", not one or the other. A cold
    // value (0, never done) shows an EMPTY field with a placeholder so they just type the number; a
    // known value shows the number to nudge. Editable is for the LOAD only (numeric); reps/"max" keep
    // the plain readout.
    var val;
    if (editable) {// @A70
      val = document.createElement('input');
      val.className = 'val'; val.type = 'text'; val.inputMode = intOnly ? 'numeric' : 'decimal'; // @C49
      val.autocomplete = 'off'; val.setAttribute('aria-label', intOnly ? 'reps' : 'weight'); // @no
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
      if (editable) {// @no
        // Leave the field alone while it is focused (typing), or the redraw fights the keystroke.
        if (document.activeElement !== val) val.value = (v == null || v === '' || (Number(v) === 0 && !(f._zeroSaid && f._zeroSaid()))) ? '' : v; // @A130 @C68 ZERO-MISS: the 0 she logged reads 0 (f._zeroSaid is set by a strength row only: with ZERO_MISS_ON, or one served on its miss line)
      } else {
        val.textContent = (v === '' || v == null) ? '—' : v; // @C49
      }
    }
    // Touching the number in any way is the athlete asserting it's what they actually did — adjusting
    // it, typing it, or tapping to confirm the prescribed value stands. All count (rule 2b).
    // `.confirmed` marks a stepper the athlete ACTUALLY touched — distinct from a warm-up stepper,
    // which is born without `.unconfirmed` and so looked "confirmed" to screenTouched() even though
    // nobody touched it (#38).
    function touched() { f.classList.remove('unconfirmed'); f.classList.add('confirmed'); if (onTouch) onTouch(); } // @C49
    f._draw = draw;
    function btn(sign) {
      var b = el('button', 'step', sign > 0 ? '+' : '−'); b.type = 'button'; // @no
      b.addEventListener('click', function () {
        // Leaving "max": start from the athlete's own best for this lift, so + means "one more than
        // last time" rather than "1".
        var c = isMaxVal(state[key]) ? (Number(maxBase) > 0 ? Number(maxBase) : 0) : Number(state[key] || 0);// @C49
        var g = plate ? plate() : 0, nv = g ? (sign > 0 ? Math.floor(c / g + 1e-6) + 1 : Math.ceil(c / g - 1e-6) - 1) * g : Math.round((c + sign * delta) * 10) / 10; if (nv < 0) nv = 0;// @C49
        state[key] = nv; f._set = nv !== c; f._typed = false; draw(); touched();   // f._set: her last touch CHANGED this number (a tap on the box alone, or a minus at 0 that leaves 0, changes nothing), read by ZERO-MISS only @C68 'A set the athlete logs as 0'
      });
      return b;
    }
    f.appendChild(btn(-1)); f.appendChild(val); if (unit) f.appendChild(el('span', 'unit', unit)); f.appendChild(btn(1)); // @no
    if (editable) {// @no
      val.addEventListener('input', function () {
        var raw;
        if (intOnly) {// @C66
          // A REP COUNT IS WHOLE. Truncate at the first dot rather than stripping it: a stripped dot
          // turns "14.5" into 145, which is the same class of silent mangling this field exists to
          // end. The field is rewritten only when the athlete typed something it cannot hold, so what
          // they read is always what will be logged.
          raw = String(val.value).split('.')[0].replace(/[^0-9]/g, ''); // @C66
          if (val.value !== raw) val.value = raw;// @C49
        } else {
          raw = val.value.replace(/[^0-9.]/g, '');
          raw = raw.replace(/(\..*)\./g, '$1');   // keep only the first dot @C49
        }
        state[key] = raw === '' ? '' : (intOnly ? Number(raw) : Math.round(Number(raw) * 10) / 10); // @C66
        f._set = true; f._typed = raw !== ''; touched(); // @C68 _typed: a number stands typed in the box, a 0 too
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
      // to assert a set were changing it or typing it. The tap still arms the edit, so R1297's own
      // tap-to-type law is untouched; what is added is `.confirmed`.
      // A FOCUS alone is deliberately NOT a touch: the app moves focus itself when a set finishes
      // (refocus(), rule 1). Reversing line: drop the touched() call and put `armEdit` back as the click handler.
      val.addEventListener('click', function () { armEdit(); touched(); }); // @C49
      val.addEventListener('beforeinput', function (ev) {
        if (!freshEdit) return;// @C49
        if (!ev || typeof ev.inputType !== 'string' || ev.inputType.indexOf('insert') !== 0) { freshEdit = false; return; }  // a delete edits what's there @C49
        if (ev.data == null) return;                       // composition/dictation — leave it to the browser @C49
        freshEdit = false;
        ev.preventDefault();
        val.value = ev.data; try { val.setSelectionRange(val.value.length, val.value.length); } catch (eC) {} // @C67 the same digit typed over itself (4, then 40) moved no caret, and the next digit went in before it: 40 read 04 and saved 4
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
    s = String(s || ''); // @no
    if (/[A-Z]/.test(s)) return s;                                   // sheet chose the casing — respect it @C49
    return s.replace(/\b([a-z])/g, function (_, c) { return c.toUpperCase(); }); // @C49
  }
  // A COMPOSED header/tile string ("Upper Body · front press + Deadlift · 2026-07-06") title-cased
  // per segment, so only a fully-lowercase piece ("front press") is lifted; "Upper Body", "Deadlift"
  // and the date are each already capitalised (or have no letters) and pass through untouched.
  function titlePhrase(s) {
    return String(s || '').split(' · ').map(function (seg) { // @no
      return seg.split(' + ').map(titleName).join(' + ');
    }).join(' · ');
  }
  // ATHLETE-FACING name: server sends athlete_name = shown_name override (Exercise Videos tab) ||
  // variant (Level Standards col D) || display_name. The level (3.1) is internal and hidden here.
  function exLabel(ex, todo, as) {
    // If the athlete logged a SWAP into this slot, show what they actually DID, not the prescribed
    // name — reopening a done session should read back the real workout (Phil, 2026-07-27). todo: a set still to do, or the tap back, is the planned exercise's (C69 'tapping back restores the plan')
    if (as && !todo) return titleName(as);   // a card that holds sets of two exercises: this set's own (C67) @C67
    if (ex.logged_as && !todo) return titleName(ex.logged_as);// @C47
    return titleName(todo && ex.logged_variant && ex.variant_name || ex.athlete_name); // @C49 @C69 athlete_name is the rung she logged where one is (logged_variant)
  }
  // R375 (Phil's pick (a), 2026-08-19): a workout's NAME is its first two anchor lifts — "Deadlift +
  // Bench" — never two tiles both reading "Full Body" (an athlete started the wrong one on 8/18 because
  // the names couldn't tell him apart). top_ex is the server's A-sides of the first complexes; the
  // friendly theme name is the fallback when anchors are unknown (held previews).
  function woTitle(s) {
    if (s && s.top_ex && s.top_ex.length) return s.top_ex.slice(0, 2).map(titleName).join(' + '); // @C16
    return titlePhrase((s && (s.name || s.theme)) || 'session'); // @C16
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
      var seen = JSON.parse(localStorage.getItem(k) || '[]'); // @no
      var id = String(url).slice(0, 120);
      if (seen.indexOf(id) >= 0) return true;// @C49
      seen.push(id);
      if (seen.length > 200) seen = seen.slice(-200);// @no
      localStorage.setItem(k, JSON.stringify(seen));
      return false;
    } catch (e) { return true; }        // storage blocked: behave as before rather than never autoplay @C49
  }
  function videoEmbed(url) {
    var warm = seenBefore(url);
    var auto = warm ? '1' : '0'; // @C49
    // `shorts/` included deliberately: Phil's Workbook uses youtube.com/shorts/<id> URLs (Chest
    // Supported Row, Seated External Rotation). A Shorts id is a normal 11-char YouTube id and plays
    // through the standard /embed/ path, but without this the URL fell through to a plain link and the
    // clip would not play inline. Found 2026-07-23 when Phil swapped three dead links and one landed as
    // a Short.
    var yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
    if (yt) return { type: 'iframe', warm: warm, src: 'https://www.youtube.com/embed/' + yt[1] + '?autoplay=' + auto + '&mute=1&playsinline=1&rel=0' }; // @C49
    var vm = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vm) return { type: 'iframe', warm: warm, src: 'https://player.vimeo.com/video/' + vm[1] + '?autoplay=' + auto + '&muted=1&playsinline=1' }; // @C49
    if (/\.mp4(\?|$)/i.test(url)) return { type: 'video', src: url }; // @C49
    // A vimeo.com/share/<uuid> link carries NO video id, so there is nothing to embed. That is
    // Phil's "walking lunge" — the name is tappable, the overlay opens, and the player is empty.
    // It's a data shape, not a code bug: those rows need a plain vimeo.com/<number> URL.
    return { type: 'link', share: /vimeo\.com\/share\//i.test(url) }; // @C49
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
  function _vEsc(ev) { if (ev.key === 'Escape') closeVideo(); } // @no
  function openVideo(url) {
    if (!url) return;// @no
    // Breadcrumb BEFORE the player exists. If the tab dies here, the next launch reports which clip
    // and which host was being opened — the only way to tell a crashing video from a working one.
    closeVideo();                    // never stack players — this is the crash @no
    var e = videoEmbed(url);
    // CRUMB NAMES THE EMBED HOST, not the cell's (2026-08-08): "host=vimeo.com" in a crash row led a
    // whole morning down a "the full site was embedded" theory, when the player was player.vimeo.com
    // all along — the crumb was reporting the Workbook cell, not what the app actually loaded.
    var host = (String((e && e.src) || url).match(/https?:\/\/([^\/]+)/) || [])[1] || 'unknown'; // @machine:error
    // AFTER closeVideo, not before: closeVideo clears the crumb, so writing it first wiped the note
    // on every single open. Caught by j5 on its first run — the breadcrumb was silently never set.
    crumb('opening a video', 'host=' + host + ' cell=' + String(url).slice(0, 120));
    var ov = el('div', 'vov'), box = el('div', 'vbox');
    var close = el('button', 'vclose', '✕'); close.type = 'button';
    close.addEventListener('click', closeVideo);
    ov.addEventListener('click', function (ev) { if (ev.target === ov) closeVideo(); }); // @no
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
      if (e && e.type === 'iframe') { // @no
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
          f.style.opacity = ''; if (wait.parentNode) wait.remove(); // @no
        });
        setTimeout(function () {
          if (settled || !stage.contains(f)) return;// @C49
          wait.innerHTML = '';
          var again = el('button', 'vretry', 'Still loading — tap to try again'); again.type = 'button';
          again.addEventListener('click', buildPlayer);
          wait.appendChild(again);
          reportError('video_slow', 'embed did not load within 6s', '', 'host=' + host + ' url=' + String(url).slice(0, 120));
        }, 6000);// @C49
        f.src = e.src;                                 // autoplay/mute params are set in videoEmbed
        f.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
        f.setAttribute('allowfullscreen', ''); stage.appendChild(f);
      } else if (e && e.type === 'video') { // @no
        // muted is REQUIRED for autoplay — an unmuted <video> is blocked exactly like the YouTube
        // embed was, which is why some clips sat on a black frame.
        var v = el('video'); v.className = 'vframe'; v.src = e.src;
        v.controls = true; v.autoplay = true; v.muted = true; v.playsInline = true; v.loop = true;// @C49
        stage.appendChild(v);
      }
      // Survived building the player: the risky moment has passed.
      setTimeout(function () { crumb('video playing', 'host=' + host); }, 3000);
    }
    if (e && (e.type === 'iframe' || e.type === 'video')) { // @C49
      var play = el('button', 'vplay'); play.type = 'button';
      play.appendChild(el('span', 'vplay-icon', '▶'));
      play.appendChild(el('span', 'vplay-t', 'Play video'));
      if (e && e.warm === false) play.appendChild(el('span', 'vplay-n', 'first time — tap play in the player too')); // @C49
      play.addEventListener('click', buildPlayer);
      stage.appendChild(play);
    } else {
      if (e && e.share) stage.appendChild(el('div', 'vnote', 'This clip is a Vimeo “share” link, which can’t play inside the app.')); // @C49
      var a = el('a', 'vfallback', 'Open video ↗'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; stage.appendChild(a);
    }
    box.appendChild(stage);
    // QA-04: some sources block embedding ("Video unavailable"), and we can't detect that across
    // origins — so ALWAYS offer a way out rather than leaving a dead player.
    if (e) { var esc = el('a', 'vopen', "Video won't play? Open it ↗"); esc.href = url; esc.target = '_blank'; esc.rel = 'noopener'; box.appendChild(esc); } // @C49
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
    return (ROW_REG[exName] || []).filter(function (en) {// @C49
      return setNo == null || String(en.t && en.t.set_no) === String(setNo);// @C49
    });
  }
  // THE ONE TAPPABLE SKIP LABEL. Both paths that can render a skipped row use this — the live tap
  // AND the reload render — because until R563 the reload path appended a PLAIN label with no
  // handler, so after a refresh the row said "tap to undo" and nothing happened. That is the second
  // half of Phil's complaint, reported twice ("could not unskip which is needed" 08-17; "it was very
  // hard to find a way to un-skip it" 08-19) and never actually fixed on the reload path.
  function attachSkipLabel(row, exName, reason, slot, setNo) {
    if (row.querySelector('.skiplab')) return; // @no
    var words = (reason === 'coach' || reason === 'coach said to') ? 'coach said to' // @C49
              : (reason === 'pain') ? ('pain' + (PAIN_SCORE[exName] ? ' ' + PAIN_SCORE[exName] : '')) // @C49
              : (reason === 'mine') ? 'your choice' : (reason === 'missed') ? 'missed weight' : reason; // @C49
    var lab = el('div', 'skiplab', 'skipped — ' + words + ' · tap to undo');
    // UNSKIP (Phil 2026-08-17 URGENT: a stray skip killed his whole complex's logging with no way
    // back). Tapping the label appends an uncheck marker at the skip's OWN coordinates (the R016
    // void, same law) and re-arms exactly the rows that skip covered.
    lab.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var uSid2 = SESSION ? SESSION.session_id : ''; // @no
      if (!uSid2) { try { uSid2 = sessionStorage.getItem('bp_open_session') || ''; } catch (eU2) {} } // @machine:save
      if (uSid2) {// @machine:save
        // The void must land on the SKIP'S OWN coordinates or it voids nothing: the server matches
        // uncheck to skip on (exercise, session, set_no, side), so a per-set skip needs a per-set
        // uncheck. Legacy blank-set skips keep voiding with a blank set_no, same as before.
        // C68: a skip and its undo carry side 'S', so an undo of the one never erases the set's own lines; a set with nothing logged is also voided at the blank side, where a skip saved before this build stands
        var held1 = row.classList.contains('done') || skipRows(exName, setNo).some(function (en) { return Object.keys((en.ex && en.ex.logged) || {}).some(function (k) { return k.indexOf(String(setNo) + '|') === 0; }); }); // @C67 the served copy says it after a reopen
        logRows((held1 ? ['S'] : ['S', '']).map(function (sd) { return { log_id: uuid(), session_id: uSid2, complex_name: (slot && slot.complex_name) || '', // @C43 @C68
          exercise: exName, set_no: (setNo == null ? '' : setNo), side: sd, target_load: '', target_reps: '', // @machine:save
          actual_load: '', actual_reps: '', flag: 'uncheck', variant_name: '' }; }));
      }
      try { delete SKIPPED_LOCAL[exName]; } catch (eSL2) {}   // R993: un-skipped — eligible again @C49
      skipHeld(slot, exName, setNo, null);
      skipRows(exName, setNo).forEach(function (en2) {
        en2.row.classList.remove('skipped'); if (en2.row._passed) en2.row._passed(); // @C68
        var l2 = en2.row.querySelector('.skiplab'); if (l2) l2.remove(); // @C49
      });
      if (!skipRows(exName, setNo).length) {   // reload render: the row may not be in ROW_REG yet @C49
        row.classList.remove('skipped');
        var lSelf = row.querySelector('.skiplab'); if (lSelf) lSelf.remove(); // @C49
      }
      refocus();
    });
    row.appendChild(lab);
  }
  // A set skipped, then its round's Log tapped for the others: nothing is saved for it (C45) and its row only LOOKS passed, so the round folds. It keeps no number and no done mark, and the skip taken back opens
  // it again (C68 'Undoing a skip clears what that skip covered'): it read done with nothing saved, and Update sent nothing (12-29). @C68 @C43
  function skipPass(row, check) {
    if (row.classList.contains('done')) return; var was = check.textContent; row.classList.add('done'); check.classList.add('done'); check.textContent = '✓'; // @C68
    row._passed = function () { row._passed = null; row.classList.remove('done'); check.classList.remove('done'); check.textContent = was; }; refocus(); // @C68
  }
  // The skips this phone made, kept on it: a page opened again before the skip reached the engine (no signal), or on a copy older than it, drew the set open, and the round's Log saved a set nobody did (12-29).
  // why: a reason keeps it, null drops it, nothing asks. Reversing line: return null at the top. @C68
  function skipHeld(slot, exName, setNo, why) {
    var k = [SESSION && SESSION.session_id, slot && slot.complex_name, exName, setNo].join('|'), m = []; try { m = JSON.parse(localStorage.getItem('bp_skips') || '[]'); } catch (e) {} // @C68
    if (why === undefined) { var h = m.filter(function (x) { return x[0] === k; })[0]; return h && (h[2] === todayISO() || !(SESSION && SESSION.date > h[2])) ? h[1] : null; } // @C68 'A mark tapped before its session's day is refused': on a later day it is gone here too
    m = m.filter(function (x) { return x[0] !== k; }); if (why) m.push([k, why, todayISO()]); try { localStorage.setItem('bp_skips', JSON.stringify(m.slice(-80))); } catch (e) {} // @C68
  }
  function markRowsSkipped(exName, reason, slot, setNo) {
    skipRows(exName, setNo).forEach(function (en) {
      en.row.classList.add('skipped');
      attachSkipLabel(en.row, exName, reason, slot, setNo); if (TEMPO_CELL_ON) syncRound(en.row.closest('.round')); // @C55 a skipped set owes no tempo
    });
  }
  function postSkip(slot, exName, reason, setNo, pain, tLoad) {
    // R1001 (Coach View v2 §3 PAIN "score \"note\""): a pain skip carries the athlete's 1–10 score and note in the marker's
    // flag as `skip:pain:<score>:<note>` — the reason token stays the second field, so every existing reader is untouched
    var flag = 'skip:' + reason;
    if (reason === 'pain' && pain && pain.score >= 1) flag += ':' + pain.score + ':' + String(pain.note || '').replace(/[:|\r\n]+/g, ' ').trim().slice(0, 120); // @machine:save
    else if (PAIN_PLACE_ASK && reason === 'pain' && pain && String(pain.note || '').trim()) flag += '::' + String(pain.note).replace(/[:|\r\n]+/g, ' ').trim().slice(0, 120); // her place with no score: the place still rides the mark (C68) @C68
    var marker = { log_id: uuid(), session_id: SESSION ? SESSION.session_id : '', complex_name: slot.complex_name, // @machine:save
      exercise: exName, set_no: (setNo == null ? '' : setNo), side: 'S', target_load: (reason === 'missed' && tLoad > 0) ? tLoad : '', target_reps: '', // @C68
      actual_load: '', actual_reps: '', flag: flag };
    qAdd(marker).then(function () { drain(); }).catch(function () {});
    try { SKIPPED_LOCAL[exName] = reason; } catch (eSL) {}   // R993 @C68
    try { PAIN_SCORE[exName] = (reason === 'pain' && pain && pain.score >= 1) ? pain.score : null; } catch (ePS) {}   // R1001: the label shows "pain 7" @C49
    markRowsSkipped(exName, reason, slot, setNo); skipHeld(slot, exName, setNo, reason); // @C68
    // Phil 12-29 06:17 'If I log a set, they should be kept': a skip, for pain too, writes its own mark and undoes no set (it was R997, 09-12: the untouched ones were undone) @C68
  }
  // F15 (Phil RESET 10-13: "Missed weight as an option on a set (or under Skip)") — under Skip, as a FOURTH reason, and
  // only on a set that carries a load (a bodyweight set has no weight to miss). It is a skip in every reader's eyes: the
  // marker is `skip:missed`, actual load and reps BLANK, so nothing it writes is evidence — no level, no progression, no
  // write-back moves on it (REFUSALS rows 2 and 4: load moves only on a performed set). What it adds is the RECORD: the
  // load he prescribed rides the marker's target_load, so the Coach View reads "missed" at the weight the kid failed,
  // where today the kid's only words were "my choice". No new button on the row and no tap target grows — the option
  // lives in the panel Skip already opens. HELD OFF EVERY PHONE until Phil answers its A-id (rule 27).
  // Phil answered A56 `pass` 2026-10-31 12:00: ON for every phone. Reversing line: this declaration, back to false.
  var F15_MISSED_WEIGHT = true;   // A56 pass 2026-10-31; reversing line: false @C49
  var D322_PAIN_ALT = true;   // A89 pass 2026-11-15 13:25: ON for every phone. Reversing line: false @C49
  // C68 'A skip carries its reason: the load missed, or the pain's place and side' (row 748 (4), Grace 12-13 Squat set 5 saved 'skip:pain' with no place): a pain skip
  // goes only with a place picked (an area chip or her own words); a second Pain tap no longer skips at once. A new line on a kid's screen: OFF until his pass (A-id, C49).
  // Reversing line: false.
  var PAIN_PLACE_ASK = true; // @C68 A154 pass 2026-12-17 09:38 (Phil): ON for every phone
  function toggleSkip(row, ex, slot, setNo, tLoad) {
    var old = row.querySelector('.skip-panel');
    if (old) { old.remove(); return; }// @no
    var p = el('div', 'skip-panel');
    p.appendChild(el('div', 'skip-h', 'Skip — why?'));
    var opts = [['coach', 'Coach said to'], ['mine', 'My choice'], ['pain', 'Pain 🚩']]; // @A56
    if (F15_MISSED_WEIGHT && Number(tLoad) > 0) opts.splice(2, 0, ['missed', 'Missed weight']); // @A56
    opts.forEach(function (o) {
      var b = el('button', 'skip-opt' + (o[0] === 'pain' ? ' pain' : '')); b.type = 'button'; b.textContent = o[1]; // @no
      // R632 (an athlete 2026-08-26, the FOURTH skip report): the skip's identity is the PRESCRIBED
      // exercise, always. A swapped row's `ex` is the alternate; skipping under ITS name missed
      // ROW_REG (keyed by original — nothing grayed, the tap looked dead) and wrote a marker the
      // payload's skipped_sets (keyed by prescribed name) could never match, so the skip vanished
      // on every reload. Her 02:18Z uncheck/skip thrash is this exact seam.
      b.addEventListener('click', function () {
        if (o[0] !== 'pain') { p.remove(); postSkip(slot, (ex._alt_of || ex).exercise, o[0], setNo, null, Number(tLoad) || 0); return; } // @C68
        // R1001 — the pain skip asks for a 1–10 score and a note (the Coach View's PAIN flag reads them); "Skip it" posts;
        // a tap on Pain again without a score still posts a plain pain skip (the pre-score shape, never blocked)
        var old2 = p.querySelector('.pain-row'); if (old2) { if (PAIN_PLACE_ASK) return; p.remove(); postSkip(slot, (ex._alt_of || ex).exercise, 'pain', setNo); return; } // a second tap keeps the sheet open: a pain skip carries its place @C68
        var pr = el('div', 'pain-row'), score = null;
        pr.appendChild(el('div', 'pain-h', 'How bad? 1 = a twinge · 10 = can\'t move'));
        var chips = el('div', 'pain-chips');
        for (var i = 1; i <= 10; i++) (function (n) { var c = el('button', 'pain-chip', String(n)); c.type = 'button'; c.addEventListener('click', function () { score = n; [].slice.call(chips.children).forEach(function (x) { x.classList.toggle('on', x === c); }); }); chips.appendChild(c); })(i); // @C49
        pr.appendChild(chips);
        // Phil 2026-09-12 09:47 ("Where?" is not free text): chips from the Athletes tab's injury-region vocabulary — the payload's
        // pain_areas, read live from his tab at every session build — then L · R, then an "other" field. One vocabulary in, one
        // vocabulary on the Coach View: the note reads "Knee L", the way the coach already writes it.
        pr.appendChild(el('div', 'pain-h', 'Where?'));
        var area = null, sideP = null, areas = (SESSION && SESSION.pain_areas && SESSION.pain_areas.length) ? SESSION.pain_areas : [];// @C12
        var achips = el('div', 'pain-chips areas');
        areas.forEach(function (nm) { var c = el('button', 'pain-chip area', nm); c.type = 'button'; c.addEventListener('click', function () { area = (area === nm) ? null : nm; [].slice.call(achips.children).forEach(function (x) { x.classList.toggle('on', x.textContent === area); }); }); achips.appendChild(c); }); // @C49
        if (areas.length) pr.appendChild(achips);// @C49
        var schips = el('div', 'pain-chips sides');
        ['L', 'R'].forEach(function (sd) { var c = el('button', 'pain-chip side', sd); c.type = 'button'; c.addEventListener('click', function () { sideP = (sideP === sd) ? null : sd; [].slice.call(schips.children).forEach(function (x) { x.classList.toggle('on', x.textContent === sideP); }); }); schips.appendChild(c); }); // @A100
        pr.appendChild(schips);
        var note = el('input', 'pain-note'); note.type = 'text'; note.placeholder = 'other'; note.maxLength = 120; note.setAttribute('enterkeyhint', 'done'); // @C49
        pr.appendChild(note);
        var go = el('button', 'pain-go', 'Skip it'); go.type = 'button';
        var placeAsk = PAIN_PLACE_ASK ? el('div', 'pain-h pain-place-ask', 'Pick where it hurts to skip') : null; // @C68
        go.addEventListener('click', function () {
          var where = [area, sideP].filter(Boolean).join(' '), other = String(note.value || '').trim(); // @C68
          if (PAIN_PLACE_ASK && !area && !other) { if (placeAsk && !placeAsk.parentNode) pr.insertBefore(placeAsk, go); try { (areas.length ? achips : note).scrollIntoView({ block: 'nearest' }); } catch (eSI) {} return; } // no place, no skip (C68) @C68
          p.remove(); postSkip(slot, (ex._alt_of || ex).exercise, 'pain', setNo, { score: score, note: where + (other ? (where ? ' · ' : '') + other : '') }); // @C68
        });
        pr.appendChild(go);
        // D322 (Phil 2026-11-14, verbatim): "F21 folds into F3: a pain tap writes to the Athletes tab, then offers that lift's
        // pain alternate. One flow." The pain skip already lands on his Injury rows (D314, the set batch's skip:pain:<score>);
        // beside "Skip it" each of the lift's own le_pain / ue_pain alternates is one more button: the same pain skip on
        // this set, then the sets still to do become that alternate (the skipped set stays skipped). No pain alternate on
        // his tab, or no set left to do, and the panel is today's. HELD OFF EVERY PHONE until his A-id (REFUSALS row 27).
        if (D322_PAIN_ALT) {// @C49
          var origP = ex._alt_of || ex;// @no
          var left = (ROW_REG[origP.exercise] || []).some(function (en) { return en.row !== row && !en.row.classList.contains('done') && !en.row.classList.contains('skipped'); }); // @C49
          (left ? (origP.alternates || []) : []).forEach(function (a) {// @C49
            if (!a || !/^(le|ue)_pain$/i.test(String(a.reason || '').trim()) || String(a.name) === String(ex.exercise)) return; // @C9 @C47
            var sw = el('button', 'pain-go pain-alt', 'Skip it — switch to ' + a.name); sw.type = 'button';
            sw.addEventListener('click', function () {
              var where = [area, sideP].filter(Boolean).join(' '), other = String(note.value || '').trim(); // @C68
              if (PAIN_PLACE_ASK && !area && !other) { if (placeAsk && !placeAsk.parentNode) pr.insertBefore(placeAsk, go); return; } // no place, no skip (C68) @C68
              p.remove(); postSkip(slot, origP.exercise, 'pain', setNo, { score: score, note: where + (other ? (where ? ' · ' : '') + other : '') }); // @C68
              swapToAlt(origP, a, { fromRow: row, keepSkipped: true });// @C47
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
  // C67 'The summary counts sets logged and exercises done ... Its sets are every set laid that day, A-side and B-sides' (row 750 (C), his nine of 06:09):
  // the Finish line reads 'n of m sets logged', m the set rows of the day's cards this phone painted (a singles card's singles and warm-ups, a swapped
  // card's rows under the exercise laid); a phone that painted none prints 'n sets logged' as before. A new number on a kid's screen: OFF until his pass
  // (A-id, C49). Reversing line: false.
  var SUM_N_OF_M = true; // @C67 A155 pass 2026-12-17 09:38 (Phil): ON for every phone
  function laidSets() { var m = 0; Object.keys(ROW_REG).forEach(function (k) { m += (ROW_REG[k] || []).filter(function (en) { return en && en.row; }).length; }); return m; } // @C67
  var SHOWN_NOTE = {};   // per-render: the one-line note (#35) shows under an exercise's FIRST row only @C49
  function regRow(entry) {
    var k = (entry.ex._alt_of || entry.ex).exercise;// @no
    (ROW_REG[k] = ROW_REG[k] || []).push(entry);// @no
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
    var note = ex.note || (isMax ? 'Do as many as you can' : ''); // @cell:note @C49
    if (!note || SHOWN_NOTE[ex.exercise]) return;// @C49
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
  function altIsSame(a) { return String(a && a.reps || '').trim().toLowerCase() === 'same'; } // @C69
  // C64 'My weighted cell says whether a card asks for a load': a 'same' alternate whose Alternates cell says N (Trunk Side Raise Arms Crossed) has no weight box and takes no load, whatever the lift it stands in for asks; a rung of the ladder is no Alternates row. no_load: said once, for a dose lays its own reps over 'same'
  function altNoLoad(a) { return !!a && (a.no_load === true || (altIsSame(a) && a.reason !== 'rung' && a.wants_load === false)); } // @C64 @cell:Alternates_wtd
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
  var R1708_ALT_DISTANCE = true;// @C49
  // F1 PHASE 6 (R1716) — the client half of the Speed seat, held off every phone until Phil answers
  // A53. False: `exerciseRow`'s dispatch reads the word 'conditioning' exactly as it has, so not one
  // rendered row moves. True: a served `mode: 'speed'` row — which no board in the Workbook carries,
  // because the engine flag of this same name holds the dose — renders through the distance row the
  // app already draws. GUARD: R1716_SPEED_SERVES=false. Reversing line: set this to false.
  var R1716_SPEED_SERVES = true;   // A53 pass (Phil, 2026-10-30 12:01); reversing line: false @C49
  var F2_ONE_EFFORT = true;   // F2: a one-effort Work set draws no reps stepper (conditioningRow); A75 pass (Phil, 2026-11-09 13:19); reversing line: false @C49
  var F31_DIST_LOGS = true;   // F31: a distance row (an athlete's Linear Hops 10 yd, Fri 11/13) gets the round's Log button; A77 pass (Phil, 2026-11-10 13:28); reversing line: false @C49
  // F32 (F2 remainder; his 08-05 law "same = dose follows the athlete's current rung", D195 Level Standards the one home): a
  // `same` swap kept the rung's reps and rest but dropped its seconds and yards, so Run 2:1min x5 swapped to Bike drew
  // x1 and a ✓ instead of 120 s intervals, and Linear Hops 10 yd swapped to Dribbles lost its 10 yd. True: the
  // swapped row carries the rung's work_s and distance too. GUARD: held off every phone until his A-id answers (REFUSALS
  // row 27). Rig: qa/journeys/f32-samedose.mjs. Reversing line: F32_SAME_DOSE = false.
  var F32_SAME_DOSE = true;   // A78 pass (Phil, 2026-11-10 13:28); reversing line: false @C49
  // R686 (Phil's Band Walks -> 90-90 SW swap, 2026-08-29): does this alternate arrive with NO rep
  // prescription of its own? swapTarget's blank-reps branch falls back to the OUTGOING lift's reps
  // (his 90-90 SW field read Band Walks' 15 against its own 5) — his law: a swap inherits the
  // INCOMING exercise's full prescription. When this is true, the tap handler asks exscheme for the
  // athlete's real prescription and reconciles, exactly like the searched path. Pure for the harness.
  function altNeedsScheme(a) {
    if (!a || a.main || altIsSame(a) || isMaxVal(a.reps)) return false;// @C69
    if (a.duration_s != null) return false;                       // duration IS the prescription (L39) @C69
    // R1708 (F2 `yd scheme`): so is a DISTANCE. His `20yd` cell for Inchworms used to land here —
    // isNaN('20yd') is true, so this read "no prescription of its own" and asked exscheme for a
    // movement that exists in ONE cell of his whole Workbook, got nothing, and left the screen
    // showing Jefferson Curl's reps. The twenty yards IS the prescription; there is nothing to ask.
    if (R1708_ALT_DISTANCE && a.distance != null) return false;// @A49
    return a.reps === '' || a.reps == null || isNaN(a.reps); // @C69
  }
  // A RUN DONE INDOORS (GRADER 12-30 16:07 (3)): his Alternates cell of a timed run says 'same' or a time: Start Complex runs that clock on the swap and the buzzer logs each set under the swap's own name; 'same' is the run's own work time, and every set
  // rests as the run does. 0: no clock (his reps, yards or max, the exercise's own dose, a rung, a stability hold, C68). Reversing line: return 0 at the top. @C55 @C69
  function runClock(a, oEx, oT) {
    if (!a || a.main || a.stab || a.own_dose || a.reason === 'rung' || oEx.mode !== 'conditioning' || !(Number(oT.work_s) > 0)) return 0; // @C55 @C68
    return altIsSame(a) || (a.same_reps && a.duration_s == null) ? Number(oT.work_s) : Number(a.duration_s) || 0; // @C69
  }
  // On a speed or running card his reps cell stands over the engine's own sets of the swap (C69 'An alternate's reps cell says same, max, a time, a distance, or blank for the athlete's own dose'): 'same' keeps the card's reps, yards are yards. MB Wall
  // Dribble ('same' as 15 hops) turned into 'Start 1m' with no Log button, Resisted Shuffle ('20y') into a blank box no Log Set took. Reversing line: return !!runClock(a, oEx, oT). @C69 @cell:reps
  function cellStands(a, oEx, oT) { return !!runClock(a, oEx, oT) || (/^(speed|conditioning)$/.test(oEx.mode) && !a.own_dose && a.reason !== 'rung' && (altIsSame(a) || a.distance != null)); } // @C69
  function swapTarget(a, oEx, oT, wi) {
    if (a.main) return { ex: oEx, t: oT };// @C69
    var same = altIsSame(a), clk = runClock(a, oEx, oT); // @C55
    // GRADER 12-12 08:12 row 637 b (C69 C61 C63): a swap's load box shows what her card would serve for that exercise, ONE reader, the card's own:
    // the engine's swap dose (exscheme: its first work set, else her last load), handed in as a.prefill_load; none until it answers. The lift's
    // load is never carried over, her heaviest set is never read, and the phone keeps no last-load map of its own. A warm-up set opens empty.
    var noLoad = altNoLoad(a), served = noLoad ? null : clk && a.timed_load > 0 ? a.timed_load : (a.prefill_load != null && a.prefill_load !== '') ? a.prefill_load : null; // @C69 @C64 @C61 timed_load: the last weight logged on this swap by the clock (exscheme last_timed)
    // A "max" alternate (Alternates `reps` = max) must carry 'max' THROUGH the swap. The old code ran
    // isNaN('max') -> numReps null -> target_reps fell back to the ORIGINAL exercise's reps, which is
    // Phil's "single-leg calf raise bodyweight gave me 10 reps instead of max" (#29).
    var altMax = isMaxVal(a.reps);// @C69
    var numReps = (!altMax && a.reps !== '' && a.reps != null && !isNaN(a.reps)) ? Number(a.reps) : null; // @cell:reps
    // R1708: a DISTANCE-prescribed alternate (Alternates `reps` = 20yd). It takes the one row the app
    // already has for "the number you record is a distance" — conditioningRow — rather than a second
    // distance control invented for the swap path; `mode: 'conditioning'` is how a row reaches it.
    var altDist = (R1708_ALT_DISTANCE && !same && a.distance != null && a.distance !== '' && !isNaN(a.distance)) ? Number(a.distance) : null; // @A49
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
    var vRoot = String(a.root || (a.reason === 'rung' ? oEx.exercise : '') || '').trim(); // @machine:save
    var isVariant = !!(vRoot && vRoot.toLowerCase() !== String(a.name || '').trim().toLowerCase()); // @C69
    var R = {
      ex: { exercise: isVariant ? vRoot : a.name, display_name: a.name, athlete_name: a.name,// @C69
        variant_name: isVariant ? a.name : '', // @C69
        tier_class: isVariant && vRoot === oEx.exercise ? oEx.tier_class : undefined,   // a variant of a Limits exercise is that exercise: its Tempo button stays (audit B 12-27) @C55
        step_lb: a.step_lb,   // its own, never the exercise's @C62
        tempo: a.tempo,   // the alternate's own cell, never the exercise's @C55
        video_url: a.video_url || '', note: a.note || '', best_reps: a.best_reps,   // best_reps -> "Max" last+1 (#29) @C49
        alternates: oEx.alternates,
        // NO ALTERNATE carries a level goal (Phil, 2026-07-28: "no alternates have level goal"). A
        // "same" alt keeps the set count, reps & %s, but not the original's level-goal weight — DB
        // Bulgarian Split Squat / 1-leg Step Down were showing BSS's / Step Down's goal, which is wrong.
        // A SEARCHED swap still carries its OWN prescription (a.level_goal from exscheme) when there is one.
        level_goal: (a.level_goal || null),// @C49
        _stab: STAB_NO_GOAL_ON && a.stab === true,   // STAB-NO-GOAL: a searched stability exercise (C40) @C40
        mode: clk ? 'conditioning' : same && !(a.wants_load === true && (oEx.mode === 'speed' || oEx.mode === 'conditioning')) ? oEx.mode /* a throw's or a run's row holds no load box (C64) */ : (altDist != null ? 'conditioning' : 'accessory'),   // R1708 @C69
        // A SEARCHED swap carries its own answer: Level Standards says whether that exercise is
        // loaded. Forcing false gave a reps-only Bent Row with nowhere to record the weight — a set
        // logged as "16 reps of Bent Row" is not a record of anything.
        // A `same` alt of a weighted lift stays weighted even though we blank the inherited load below:
        // `weighted` is otherwise inferred from target_load, so without this the blanked Front Squat
        // would read as a bodyweight lift and show reps where the load stepper belongs.
        // C64 'My weighted cell says whether a card asks for a load': the alternate's own Y asks one whatever the lift it stands in for asks (12-26: 'same' alternates of a pull-up or a throw had no box)
        wants_load: a.wants_load === true || !!(same && !noLoad && (oEx.wants_load || (oT.target_load !== '' && oT.target_load != null))), // @C64 @C69
        load_prefill: served != null ? served : undefined, // @C69
        _no_target: a.no_target === true, // @C61 the engine doses no load: the box shows the last load, never a target
        // D8: the alternate's OWN sidedness wins when the payload states it (the server stamps
        // each_side on searched swaps and, since @625, on slot alternates with an exact Exercise
        // Library row). Inheriting the original's flag split a bilateral swap-in into phantom L/R
        // rows and logged a two-sided swap-in as ONE row — half its evidence.
        each_side: (a.each_side != null ? !!a.each_side : oEx.each_side),// @C70
        _own_side: a.each_side != null, per_hand: a.per_hand != null ? !!a.per_hand : (isVariant && vRoot === oEx.exercise ? oEx.per_hand : undefined), // @C70 its own Standards row's side stands over the card's flag; its load is told per hand where it is @C62
        _alt_of: oEx, _alt_t: oT },
      t: { set_no: oT.set_no, kind: oT.kind,
        // A `same` alternate serves the CURRENT RUNG'S DOSE VERBATIM — reps, %BW load, ramp — per set
        // (design/EQUIPMENT-FLOOR.md, Phil 2026-08-05: "same = dose follows the athlete's current rung").
        // oT is that rung's serve-time computation, so copying it per set IS the live rung read, warm-ups
        // included. This SUPERSEDES the 2026-07-24 "own best + 5" rule that blanked the load: under the
        // clearing law a same-swap (Back Squat for an SSB rung, Hex Bar for a barbell rung) must carry
        // the rung's exact numbers — the sanctioned path clears with them, the mercy path just doses.
        // ROW 707 item 1 (C54 'Warm-up loads from Dose Conventions'): a warm-up row takes the swapped-in exercise's own warm-up step (exscheme warm_loads,
        // lightest first), never its work load; none until the engine answers (C60). Reversing line: the old `(served != null && !(same && ...)) ? served : ''`.
        target_load: oT.kind === 'warmup' ? ((!noLoad && a.warm_loads && a.warm_loads[wi] != null) ? a.warm_loads[wi] : '') : (served != null ? served : ''), // @C69 @C54 @C60
        // L39 (Phil 2026-08-08, Resisted Drag): a duration-prescribed alternate ('60s') must never
        // fall back to the ORIGINAL exercise's reps — duration is the prescription.
        // R1708: `altDist != null` joins L39's duration clause in the one place that matters — the
        // branch that otherwise reads oT.target_reps, the OUTGOING lift's count.
        target_reps: clk ? '' : altMax ? 'max' : ((a.duration_s != null || altDist != null) ? '' : numReps == null ? (same || a.same_reps ? oT.target_reps : '') : numReps), // @C69 the outgoing exercise's reps are never shown for the incoming one (Phil 12-27: 'it was confusing to show the old one'): none known, the box is blank and the set does not log without them (C60, C68)
        reps_open: !clk && !altMax && !same && !(a.same_reps && ((oT.target_reps !== '' && oT.target_reps != null) || oT.duration_s)) && a.duration_s == null && altDist == null && numReps == null, // @C68 @C60 a lift whose reps are not known yet: it keeps its reps box
        duration_s: clk ? null : (same || a.same_reps) && a.duration_s == null ? oT.duration_s : (a.duration_s != null ? a.duration_s : null),// @C69
        work_s: clk || ((F32_SAME_DOSE && same) ? oT.work_s : undefined),   // F32: the rung's seconds @C69
        wants_distance: altDist != null ? true : ((F32_SAME_DOSE && same) ? oT.wants_distance : undefined),// @C69
        distance_goal: altDist != null ? altDist : ((F32_SAME_DOSE && same) ? oT.distance_goal : undefined),// @C69
        distance_unit: altDist != null ? (a.distance_unit || 'yd') : ((F32_SAME_DOSE && same) ? oT.distance_unit : undefined), // @A49
        rest_s: oT.rest_s }// @C55
    };
    return R;
  }
  // QA-05: apply the choice to EVERY set of that exercise in the session.
  // THE SWAP RECORD (R533, Phil 2026-08-24 verbatim): "swaps must leave a server-side event — who,
  // when, from→to; 'swaps leave none by design' is the gap that made the dips dispute possible; the
  // eyewitness must never be the only record." an athlete's Assisted Dips dispute was unresolvable
  // precisely because nothing on the server knew a swap had happened — the only account was Phil's
  // memory of watching her. This rides the same durable IndexedDB queue as sets and skips, so it
  // survives offline exactly as a logged set does, and it is a MARKER row (blank actuals, flag
  // `swap:<from> -> <to>`) so `_isMarkerFlag_` keeps it out of evidence at every reader.
  function postSwapEvent(slot, fromEx, toEx, at) {
    if (!fromEx || !toEx || fromEx === toEx) return;          // a no-op swap is not an event @C69
    var sid = SESSION ? SESSION.session_id : ''; // @no
    if (!sid) { try { sid = sessionStorage.getItem('bp_open_session') || ''; } catch (eS) {} } // @machine:save
    if (!sid) return;// @machine:save
    try {
      qAdd({ log_id: seatId(slot && slot._lift ? seatTag(slot, slot._lift) : ''), session_id: sid, complex_name: (slot && slot.complex_name) || '', // @machine:save @C69
        exercise: fromEx, set_no: '', side: '', target_load: '', target_reps: '',
        actual_load: '', actual_reps: '', flag: 'swap:' + fromEx + ' -> ' + toEx, variant_name: '', _q_at: at || null }) // @machine:save
        .then(function () { drain(); }).catch(function () {});
    } catch (eQ) {}
  }
  // F24 (Phil 2026-11-07, his ORDER 11-07 F3): "When an athlete picks the same alternate for the same lift on two consecutive
  // sessions, show once at the end of that set: 'Make <alternate> your default for <lift>? Yes / Not now'." The engine says WHEN
  // (`default_alt_ask` on the lift: today would be the second pick in a row since any Not now); the phone asks only after a set of
  // that alternate is logged today, once per session per lift. The answer is a MARKER row `default:<lift> -> <alt> yes|no` on the
  // same durable queue as a swap record (`default:` is in both marker vocabularies), so it is never a set. Yes is served from the
  // next mint. On since his A107 pass (11-18). Shot: qa/journeys/f24-default-alt-shot.mjs.
  function defaultAltAfterSet(slot, ex, cur) {
    try {
      var orig = (cur && cur._alt_of) || (ex && ex._alt_of) || ex;// @no
      var a = orig && orig.default_alt_ask; if (!a || !a.alt || !a.lift) return;// @A73
      var got = (cur && orig && cur.exercise === orig.exercise) ? (cur.variant_name || '') : ((cur && cur.exercise) || ''); // @A73
      if (String(got).trim().toLowerCase() !== String(a.alt).trim().toLowerCase()) return;// @A73
      var sid = SESSION ? SESSION.session_id : ''; // @no
      if (!sid) { try { sid = sessionStorage.getItem('bp_open_session') || ''; } catch (eS) {} } // @machine:save
      if (!sid) return;// @no
      var k = 'bp_f24_asked|' + sid + '|' + a.lift;
      try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch (eL) {} // @C49
      var old = document.querySelector('.dalt-card'); if (old) old.remove(); // @no
      var card = el('div', 'dalt-card');
      card.appendChild(el('div', 'dalt-q', 'Make ' + a.alt + ' your default for ' + a.lift + '?')); // @A73
      card.appendChild(el('div', 'dalt-sub', 'You picked it two workouts in a row.')); // @A73
      var row = el('div', 'dalt-row');
      var yes = el('button', 'dalt-yes', 'Yes'); yes.type = 'button';
      var no = el('button', 'dalt-no', 'Not now'); no.type = 'button';
      var answer = function (word) {
        try {
          qAdd({ log_id: uuid(), session_id: sid, complex_name: (slot && slot.complex_name) || '', // @machine:save
            exercise: a.lift, set_no: '', side: '', target_load: '', target_reps: '',
            actual_load: '', actual_reps: '', flag: 'default:' + a.lift + ' -> ' + a.alt + ' ' + word, variant_name: '' }) // @machine:save
            .then(function () { drain(); }).catch(function () {});
        } catch (eQ) {}
        card.remove();
        if (word === 'yes') toast(a.alt + ' is your default for ' + a.lift + ' from your next workout.'); // @C49
      };
      yes.addEventListener('click', function () { answer('yes'); });
      no.addEventListener('click', function () { answer('no'); });
      row.appendChild(no); row.appendChild(yes);// @A73
      card.appendChild(row);
      document.body.appendChild(card);
    } catch (e) {}
  }
  // F24 THE PROFILE LIST: one row per default, "<lift> → <alt>", the date it was set, and Remove.
  // P3 ATTACK (12-19, C69 'the athlete's newest answer stands', C49): her Remove is the newest answer. It is recorded in the saved
  // copy at the tap (pending) and on the server's ok (done); a read that started before a done Remove never brings the lift back
  // (redraw or copy write), a pending one draws with its Remove still held, and the ok/refusal acts on the row by lift on the live screen.
  function dfltRmKey() { return profCacheKey() + '_dflt_rm'; }
  function dfltRm() { try { return JSON.parse(localStorage.getItem(dfltRmKey()) || '{}') || {}; } catch (e) { return {}; } }// @no
  function dfltRmSet(lift, v) { try { var m = dfltRm(); if (v) m[lift] = v; else delete m[lift]; try { localStorage.setItem(dfltRmKey(), JSON.stringify(m)); } catch (eQ) { if (typeof copySweep === 'function') { copySweep(true); localStorage.setItem(dfltRmKey(), JSON.stringify(m)); } } } catch (e) {} }   // P4 attack 5: a full phone sheds old copies once and retries the mark, as copyPut does @C69
  // the list as her answers stand: a done Remove at or after the read's start drops the lift
  function dfltStand(list, readAt) {
    var m = dfltRm();
    return (list || []).filter(function (d) { var r = m[d.lift]; return !(r && r.state === 'done' && r.at >= (readAt || 0)); });// @C69
  }
  // ATTACK 2: a mark is never forever. A pending one holds only DFLT_PEND_MS (an app swiped away loses its answer) and any mark
  // ends when a defaults read that STARTED after it lands: that read is the server's truth (absent = done, present = it did not land
  // or she chose it again).
  var DFLT_PEND_MS = 60 * 1000;// @no
  function dfltRmPrune(readAt) {
    try { var m = dfltRm(), n = Date.now(), ch = false; Object.keys(m).forEach(function (k) { var r = m[k];// @no
      if (!r || r.at < readAt || (r.state === 'pending' && n - r.at >= DFLT_PEND_MS)) { delete m[k]; ch = true; } });// @C69
      if (ch) localStorage.setItem(dfltRmKey(), JSON.stringify(m)); } catch (e) {} // @C69
  }
  function dfltLive(lift) { return [].slice.call(document.querySelectorAll('section.p-block.defaults .dflt-row')).filter(function (r) { return r.dataset.lift === lift; }); }// @no
  // F24 THE PROFILE LIST: one row per default, "<lift> → <alt>", the date it was set, and Remove.
  function defaultsBlock(sec, list) {
    sec.innerHTML = '';
    if (!list.length) { sec.hidden = true; return; }// @C49
    sec.hidden = false;
    sec.appendChild(el('div', 'p-block-h', 'Your defaults'));
    var pend = dfltRm();
    list.forEach(function (d) {
      var row = el('div', 'dflt-row'); row.dataset.lift = d.lift;
      var txt = el('div', 'dflt-txt');
      txt.appendChild(el('div', 'dflt-name', d.lift + ' → ' + d.alt));
      var ms = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d.set || '')); // @no
      if (ms) txt.appendChild(el('div', 'dflt-set', 'since ' + Number(ms[2]) + '/' + Number(ms[3]))); // @A107
      var rm = el('button', 'dflt-rm', 'Remove'); rm.type = 'button';
      if (pend[d.lift] && pend[d.lift].state === 'pending' && Date.now() - pend[d.lift].at < DFLT_PEND_MS) rm.disabled = true;   // her Remove is in flight (60 s at most) @C69
      rm.addEventListener('click', function () {
        if (!window.confirm('Stop serving ' + d.alt + ' for ' + d.lift + '? ' + d.lift + ' comes back from your next workout.')) return; // @C49
        rm.disabled = true;
        dfltRmSet(d.lift, { at: Date.now(), state: 'pending' });
        var liveBtns = function (on) { dfltLive(d.lift).forEach(function (r9) { var b9 = r9.querySelector('.dflt-rm'); if (b9) b9.disabled = !on; }); }; // @C69
        fetch(bpTagRead(cfg.WEBAPP_URL + '?action=default_remove&athlete=' + encodeURIComponent(athlete) + // @machine:save
              '&token=' + encodeURIComponent(token) + '&lift=' + encodeURIComponent(d.lift)))
          .then(function (r) { return r.json(); })
          .then(function (j) {
            if (j && j.ok) { // @C49
              dfltRmSet(d.lift, { at: Date.now(), state: 'done' });
              try { var dk = dfltCacheKey(), dc = JSON.parse(localStorage.getItem(dk) || 'null'); if (dc && Array.isArray(dc.defaults)) { dc.defaults = dc.defaults.filter(function (x9) { return x9.lift !== d.lift; }); localStorage.setItem(dk, JSON.stringify(dc)); } } catch (eDc) {} // @C69
              dfltLive(d.lift).forEach(function (r9) { r9.remove(); });
              var sec9 = document.querySelector('section.p-block.defaults'); if (sec9 && !sec9.querySelector('.dflt-row')) sec9.hidden = true;// @C49
              toast(d.lift + ' is back from your next workout.'); // @C49
            }
            else { dfltRmSet(d.lift, null); liveBtns(true); toast('Could not remove — try again'); }
          })
          .catch(function () { dfltRmSet(d.lift, null); liveBtns(true); toast('Offline — try again when connected'); });
      });
      row.appendChild(txt); row.appendChild(rm);
      sec.appendChild(row);
    });
  }
  // F24 THE SERVE HALF (Phil 2026-11-07: "Yes → Athletes per-lift 'Serve alternate' cell; served from the next mint. Load = last
  // logged set of that alternate, progressed by the 10-21 rule. Never touches the main lift's level, BEST or RX"). The engine hands
  // `default_alt` {name, load, reps} on the lift; the phone makes the swap the athlete would have tapped, at that price, so the lift's
  // own prescription is untouched and every logged set is the alternate's own. The swap record posts once per workout per lift; a
  // tap back to the lift ("Keep original") holds the default off for that workout.
  function defaultAltOf(ex) {
    var d = ex && ex.default_alt; if (!d || !d.name || d.refused) return null;// @C69
    var hit = null; (ex.alternates || []).forEach(function (a) { if (!hit && a && !a.main && String(a.name || '').toLowerCase() === String(d.name).toLowerCase()) hit = a; }); // @C69
    if (!hit) return null;// @C69
    var a2 = {}; Object.keys(hit).forEach(function (k) { a2[k] = hit[k]; });
    a2.no_load = altNoLoad(hit); if (d.load != null) a2.prefill_load = d.load;// @C69 @C64
    if (d.reps != null) a2.reps = d.reps;// @C69
    if (d.step_lb) a2.step_lb = d.step_lb;// @C62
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
        var en = (ROW_REG[k] || [])[0]; if (!en || en.ex._alt_of || swapKept()[k]) return;// @C69
        if ((en.ex.logged_tap && jcRungs(en.ex, {})) || en.ex.logged_back) return; /* @A138 a rung tapped is that set's alone, no swap; one tapped back is the plan's again @C69 */ var lv = String(en.ex.logged_last || en.ex.logged_variant || en.ex.logged_as || '').trim().toLowerCase(); if (!lv) return;   // a rung of the lift, or a different exercise (`logged_as`) @C69
        if (!(ROW_REG[k] || []).some(function (x) { return !x.row.classList.contains('done'); })) return;   // every set is logged: each saves under its own variant (heldAs) @C69
        var hit = null; (en.ex.alternates || []).forEach(function (a) { if (!hit && a && !a.main && String(a.name || '').trim().toLowerCase() === lv) hit = a; }); // @C69
        if (hit) swapToAlt(en.ex, hit, { noEvent: true, keepSkipped: true });// @C69 @C54 ROW 707 item 1: through swapToAlt, so its warm-up rows take their own steps
      } catch (e) {}
    });
  }
  // ROW 704 C1: the card a swap stands on, by the name on screen; and the athlete's newest answer per card, kept per session on this phone.
  function swapShows(ex, name) { return String(ex.display_name || ex.variant_name || ex.exercise || '').trim().toLowerCase() === String(name || '').trim().toLowerCase(); } // @C69
  function swapKeepKey() { var sid = SESSION ? (SESSION.session_id || '') : ''; return sid ? 'bp_swaps|' + sid : ''; } // @machine:save
  function swapKept() { try { var k = swapKeepKey(); return k ? (JSON.parse(localStorage.getItem(k) || '{}') || {}) : {}; } catch (e) { return {}; } } // @machine:save
  function swapKeep(key, a) {
    try { var k = swapKeepKey(); if (!k || !a) return; var m = swapKept(); m[key] = JSON.parse(JSON.stringify(a)); localStorage.setItem(k, JSON.stringify(m)); } catch (e) {} // @C69
  }
  function serveKeptSwaps() {
    var m = swapKept();
    Object.keys(m).forEach(function (k) {
      try {
        var en = (ROW_REG[k] || [])[0], a = m[k]; if (!en || !a) return;// @C69
        if (!(ROW_REG[k] || []).some(function (x) { return !x.row.classList.contains('done'); })) return;   // every set logged: each shows as logged @C43
        if (a.main ? !en.ex._alt_of : (en.ex._alt_of && swapShows(en.ex, a.name))) return;   // it already stands @C69
        if (a.main) applySwapAll(k, a, { noEvent: true, restoring: true, keepSkipped: true }); else swapToAlt(en.ex._alt_of || en.ex, a, { noEvent: true, restoring: true, keepSkipped: true });// @C69 @C54
      } catch (e) {}
    });
  }
  // bp_f24_owed|<sid>|<lift> = <alt>: the default's swap record not yet written, kept on the phone beside the swap it served (bp_swaps), so a relaunch keeps both @C69
  function defaultOwedPay(sid, cx, test) {
    var pre = 'bp_f24_owed|' + sid + '|', ks = []; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf(pre) === 0) ks.push(k); } } catch (eK) {} // @C69
    ks.forEach(function (k) { var o = { lift: k.slice(pre.length), alt: '' }; try { o.alt = localStorage.getItem(k) || ''; } catch (eG) {} if (!o.alt || !test(o)) return; // @C69
      try { localStorage.removeItem(k); localStorage.setItem('bp_f24_served|' + sid + '|' + o.lift, '1'); } catch (eL) {} postSwapEvent(seatSlot(((SESSION && SESSION.slots) || []).filter(function (s) { return s.complex_name === cx && seatTag(s, o.lift); })[0] || { complex_name: cx || '' }, o.lift), o.lift, o.alt, Date.now() - 1); }); // @C69 @C68 a millisecond before what paid it: Sessions keeps her order (C68)
  }
  function serveDefaultAlts(s) {
    var sid = (s && (s.session_id || s.date)) || ''; // @no
    Object.keys(ROW_REG).forEach(function (k) {
      try {
        var en = (ROW_REG[k] || [])[0]; if (!en) return;// @no
        var orig = en.ex._alt_of || en.ex, a = defaultAltOf(orig); if (!a) return;// @C69
        if (en.ex._alt_of) return;   // already on an alternate this render @C69
        if (!(ROW_REG[k] || []).some(function (x) { return !x.row.classList.contains('done'); })) return;   // nothing left to serve it on @C69
        var kOff = 'bp_f24_off|' + sid + '|' + orig.exercise, kPost = 'bp_f24_served|' + sid + '|' + orig.exercise, posted = false;
        try { if (localStorage.getItem(kOff)) return; posted = !!localStorage.getItem(kPost); } catch (eL) {} // @C69
        swapToAlt(orig, a, { noEvent: true, byDefault: true });// @C69 @C54
        // GRADER 12-19 04:45: opening a day is not a tap (C43, C68), so the open writes no mark; the swap record that joins her sets on the
        // alternate to the lift (Save net, the summary, C67 C69) is owed, and paid by her first set on it or her swap onward (defaultOwedPay)
        if (!posted) try { localStorage.setItem('bp_f24_owed|' + sid + '|' + orig.exercise, a.name || a.exercise || ''); } catch (eO) {} // @C69 @C68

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
  // already in place writes nothing. A tap from a logged row also says where the change went.
  function applySwapAll(key, a, opts) {
    try { setTimeout(function () { document.querySelectorAll('.round').forEach(function (rb) { syncRound(rb); }); }, 400); } catch (eSR) {} // @no
    var entries = (ROW_REG[key] || []).slice();// @no
    var fromRow = (opts && opts.fromRow) || null;// @no
    var eLive = null;   // R1489: the first set still to do — its lift is what the athlete sees as "current"
    var keepSk = !!(opts && opts.keepSkipped);   // D322: a pain-skipped set stays skipped; the alternate takes the sets after it @C69
    entries.forEach(function (en) { if (!eLive && !(en.row.classList.contains('done')) && !(keepSk && en.row.classList.contains('skipped') && !en.row.classList.contains('swap-hole'))) eLive = en; }); // @C47
    var firstNew = null;
    // the engine's answer came while the card's own clock runs on this swap: the rows stand (a row drawn anew under the clock ended it with no set saved); its side and its load, where none is typed, are told to the sets still to do @C55 @C43
    if (opts && opts.keepTouched && a && !a.main && entries.some(function (en) { return en.row._f36 && en.row._f36.alt && en.row._f36.check.dataset.phase; })) { // @C55
      var justL = 0, openL = Number(a.timed_load) > 0 ? Number(a.timed_load) : Number(a.prefill_load) || 0; // @C61
      entries.forEach(function (en) { if (en.row.classList.contains('done')) { if (en.row._ntLoad && swapHas(en, a.name || a.exercise)) justL = en.row._ntLoad() || justL; return; } if (!en.ex._alt_of) return; if (a.each_side != null) { en.ex.each_side = !!a.each_side; en.ex._own_side = true; } if ((justL || openL) > 0 && en.row._ntTake) en.row._ntTake(justL || openL); }); return; } // @C70 @C69 @C61 the weight just logged stands over the last day's
    try {
      var e0 = eLive ? eLive : entries[0];// @C47
      var offPlan = function (en) { return !!en.ex._alt_of || !!en.row._heldAs; }; if (eLive && a && a.main) entries.forEach(function (en) { if (!offPlan(e0) && offPlan(en) && !en.row.classList.contains('done') && !en.row.classList.contains('skipped')) e0 = en; });   // a saved swap undone stands open under its own name: the tap back restores the plan there too @C69
      // the tap READS as a tap: the panel it came from goes, even when its row is a logged one that stays (R997)
      try { document.querySelectorAll('.swap-panel').forEach(function (p) { p.remove(); }); } catch (eP) {} // @C49
      if (e0 && !eLive) { toast('Every set of ' + exLabel(e0.ex) + ' is already logged — nothing left to swap.'); return; } // @C43
      if (e0) {// @no
        // FROM is what is on screen NOW, not the prescribed original — otherwise a revert
        // ("Keep original") reads from==to and no event is written, losing exactly the half of the
        // record that says an athlete changed their mind back.
        // ROW 704 C1 (C69 'tapping back restores the plan'): what stands is named by the card on screen. A variant swap keeps the ROOT as
        // its exercise (R687), so a back tap read root == root and returned as 'already in place': the back never happened and no back
        // mark was written. In place = the plan already stands (a back), or this very alternate stands (a re-tap, or the reconcile below).
        var onAlt = !!e0.ex._alt_of || !!(a && a.main && offPlan(e0)), fromN = e0.ex._alt_of ? (e0.ex.variant_name || e0.ex.exercise) : onAlt ? (e0.row._heldAs.variant || e0.row._heldAs.exercise) : e0.ex.exercise;// @C69
        var toN = (a && a.main) ? ((e0.ex._alt_of || e0.ex).exercise) : (a && (a.name || a.exercise));// @machine:save
        var inPlace = (a && a.main) ? !onAlt : (onAlt && swapShows(e0.ex, toN));// @C69
        // R1489: a TAP on the alternate already in place — the record is who/when/from->to, never a count of taps. Only a
        // tap (fromRow) returns here: the exscheme reconcile (R686/R633) re-applies the same name with its real reps and
        // must still rebuild, and writes no second mark.
        if (fromRow && inPlace) return;// @C47
        var sidO = (SESSION && (SESSION.session_id || SESSION.date)) || '', liftO = (e0.ex._alt_of || e0.ex).exercise, owed = false; try { owed = !(opts && opts.noEvent) && !inPlace && !!localStorage.getItem('bp_f24_owed|' + sidO + '|' + liftO); } catch (eO) {} // @C69
        if (owed && a && a.main) { try { localStorage.removeItem('bp_f24_owed|' + sidO + '|' + liftO); } catch (eR) {} }   // back to the lift before any set on its default: nothing was recorded, nothing to undo @C69
        else if (owed) defaultOwedPay(sidO, e0.slot && e0.slot.complex_name, function (o) { return o.lift === liftO; });   // on to another alternate: the default's record first @C69
        if (!(opts && opts.noEvent) && !inPlace && !(owed && a && a.main)) postSwapEvent(seatSlot(e0.slot, liftO), fromN, toN || ''); // @C47
        // F24: the athlete tapping back to the lift itself holds the default off for this workout
        if (a && a.main && !(opts && opts.byDefault)) { try { var o24 = e0.ex._alt_of || e0.ex; if (o24.default_alt) localStorage.setItem('bp_f24_off|' + ((SESSION && (SESSION.session_id || SESSION.date)) || '') + '|' + o24.exercise, '1'); } catch (eO24) {} } // @C69
      }
    } catch (eSw) {}
    if (!(opts && opts.restoring)) swapKeep(key, a);   // ROW 704 C1: the athlete's newest answer for this card, kept for a reopen @C69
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
    var noteFreed = false, warmNos = swapWarmNos(entries);// @C54
    // ROW 721 (GRADER 12-16 11:30, his ruling 11:27; C69 'A swapped-in exercise takes its sets, reps, load and rest from the athlete's level for it, never more
    // sets than are not yet logged'): with the engine's plan for the swapped-in exercise (exscheme sets_plan, at most the sets not yet logged), the sets
    // not yet logged take it row by row: its own warm-ups first, then its own work sets. A set it does not fill is parked out of sight (a hidden
    // placeholder kept in the registry), so the card holds only its own sets and a back tap puts every planned set back. Reversing line: drop sets_plan.
    var less = !!(a && a.left) && !swapSkips(entries), sPlan = (a && !a.main && a.sets_plan && a.sets_plan.length && !(entries[0] && cellStands(a, entries[0].ex._alt_of || entries[0].ex, entries[0].ex._alt_t || entries[0].row._planT || entries[0].t))) ? (a.left && !less ? a.sets_plan.slice(-a.left) : a.sets_plan) : null, pw = 0;// @C69 less: below. A skipped set on the card: the answer as it was for the sets not yet logged, its last ones (the engine leaves a warm-up out first, C54)
    var typing = function (en) { return en.row.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || ''); }; // @no
    // a box touched while the reps were on their way: the set takes the dose and keeps the weight typed in it; one she is still typing in is left alone and takes the dose when she leaves the box @C69
    var early = function (en) { return !!(opts && opts.keepTouched && en.t && en.t.reps_open && en.row._repsOwn && !en.row._repsOwn() && !en.row.classList.contains('done') && !typing(en)); };
    // the dose that waits: laid once no box of the card holds her finger and no panel is open on it, or at the round's Log; a redraw under her next box lost what she typed there (attack 12-27: 40 then 7 reps saved 40 x 10) @C69 @C43
    if (opts && opts.keepTouched) entries.forEach(function (en) { if (!(en.t && en.t.reps_open) || en.row.classList.contains('done') || !typing(en) || en.row._later) return; // @C69
      var card = en.row.closest('.slot') || en.row, wait = function () { setTimeout(function () { if (en.row._later) en.row._later(false); }, 0); }; card.addEventListener('focusout', wait); // @no
      en.row._later = function (now) { var ae = document.activeElement, inBox = !!ae && card.contains(ae) && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName || ''); if (!now && (inBox || card.querySelector('.swap-panel, .skip-panel, .hist-panel'))) return; // @C43
        en.row._later = null; card.removeEventListener('focusout', wait); if (inBox) ae.blur(); if (en.row.isConnected && (ROW_REG[key] || []).indexOf(en) >= 0 && swapShows(en.ex, a.name || a.exercise)) applySwapAll(key, a, opts); }; }); // @C69
    var kept = function (en) { if (early(en)) return false; return en.row.classList.contains('done') || (keepSk && en.row.classList.contains('skipped') && !en.row.classList.contains('swap-hole')) || !!(opts && opts.keepTouched && en.row.querySelector('.stepper.confirmed')); }; // @C43 @C69
    // C54-SHOW6 (C54 'Warm-up loads from Dose Conventions', C69 'takes its sets, reps, load and rest from the athlete's level for it'): the card's round titles are
    // fixed at first paint (Set n, or Set n (warm-up)), so the plan is laid by KIND, never by position: its work sets on the card's work rows in order, its warm-ups
    // on the card's warm-up rows from the heaviest down, a warm-up row its ramp has no step for at the engine's own answer for that row (warm_loads; none, she types
    // it, C60). A row she logged or typed first takes no plan set, and moves no work set onto a warm-up row. A work row the plan does not fill is parked as before.
    // An exercise with no warm-up sets (no warm-up in its plan, and the engine's warm answer for every warm-up row is its work load or none: no weight, Goal End, no
    // ramp, C54) is laid in order as before: every set laid is a work set. Reversing line: delete sLay and lay `sPlan[pj++]` in order again.
    var sLay = null; if (sPlan) { var fW = [], fK = [], pWu = sPlan.filter(function (x) { return x.kind === 'warmup'; }), pWk = sPlan.filter(function (x) { return x.kind !== 'warmup'; }), p0 = pWu[0] || pWk[0] || {}, w1 = (pWk[0] || {}).load; sLay = {}; // @C54 @C69
      var ups = pWu.length > 0 || (a.warm_loads || []).some(function (x) { return x != null && x !== '' && !(w1 != null && Number(x) === Number(w1)); }); // @C54
      entries.forEach(function (en, i) { if (!kept(en)) (ups && (en.ex._alt_t || en.t).kind === 'warmup' ? fW : fK).push(i); }); // @C54
      // C69 'never more sets than are not yet logged': on a card with no skipped set the whole dose is laid less its work sets the card already holds, logged or typed (a warm-up she did costs none), and a set only this phone knows is logged keeps its row
      var lastK = pWk[pWk.length - 1] || null, here = []; if (less) pWk = pWk.slice(Math.min(pWk.length, entries.filter(function (en) { return kept(en) && swapHas(en, a.name || a.exercise) && !(ups && en.t.kind === 'warmup'); }).length)); // @C69
      var useW = Math.max(0, fW.length - Math.max(0, pWk.length - fK.length)); fK = fW.slice(useW).concat(fK).sort(function (x, y) { return x - y; }); fW = fW.slice(0, useW); // @C69 @C30 a dose with more work sets than the card has work rows (singles) lays the extra work sets on the warm-up rows, the warm-ups taking only the rows left: never a work set of her dose dropped for a warm-up the engine trimmed (ATTACK-SHOW6 case 1); the dose is asked for the sets not yet logged, so its work sets are counted against the work rows still free (ATTACK-SHOW6-2)
      if (less) here = fK.filter(function (i) { var en = entries[i], t0 = en.ex._alt_t || en.t; return !!LOCAL_DONE[doneKey(SESSION && SESSION.session_id, seatSlot(en.slot, (en.ex._alt_of || en.ex).exercise), swapTarget(a, en.ex._alt_of || en.ex, t0, -1).ex.exercise, t0.set_no)]; }); // @C43
      here.concat(fK.filter(function (i) { return here.indexOf(i) < 0; }).slice(0, Math.max(0, pWk.length - here.length))).sort(function (x, y) { return x - y; }).forEach(function (i, k) { sLay[i] = pWk[k] || lastK; }); // @C69
      fW.forEach(function (i, k) { var j = pWu.length - fW.length + k, wi = warmNos.indexOf(String((entries[i].ex._alt_t || entries[i].t).set_no)), wl = a.warm_loads && wi >= 0 ? a.warm_loads[wi] : null; // @C54
        sLay[i] = j >= 0 ? pWu[j] : { kind: 'warmup', load: wl != null ? wl : null, reps: p0.reps, duration_s: p0.duration_s, rest_s: p0.rest_s }; }); } // @C54 @C60
    entries.forEach(function (en, i) {
      // R997 (Phil 2026-09-12, red 3: "a swap … must never write the prescribed sets as logged"): a set the athlete
      // ALREADY LOGGED before the swap stays exactly as logged, under the lift they performed — it is never rebuilt
      // under the new name as a not-done row the round button would then commit at its prefill (his Friday: BSS 55×5
      // real at 21:52, swapped 21:53, the rebuilt set-1 row committed as a second pair at 21:54). The swapped-in lift
      // starts at the first set not yet done.
      if (kept(en)) { if (!en.row.classList.contains('done') && a && !a.main && a.each_side != null && en.ex._alt_of && swapShows(en.ex, a.name || a.exercise)) { en.ex.each_side = !!a.each_side; en.ex._own_side = true; } /* a set with a number typed and not logged keeps the number and takes the sides (C70) */ if (a && !a.main && a.per_hand != null && en.ex._alt_of && swapShows(en.ex, a.name || a.exercise)) { en.ex.per_hand = !!a.per_hand; var lb = en.row.querySelector('.c-actual .lane-l'); if (lb && /^lb/.test(lb.textContent)) lb.textContent = a.per_hand ? 'lb per hand' : 'lb'; } /* and the word beside it: half the bar was typed under 'lb per hand' (Ryan 12-31, Front Press; the attack on push B) @C62 @C70 */ if (a && a.step_lb && en.ex._alt_of && swapShows(en.ex, a.name)) en.ex.step_lb = a.step_lb; /* @C62 */ ROW_REG[key].push(en); return; } // @C43 ROW 704 C2: her own number on a set stands over a later dose (C69)
      var oEx = en.ex._alt_of || en.ex, oT = en.ex._alt_t || en.row._planT || en.t;   // each set keeps its own set_no @C69
      var tgt;
      if (sPlan) {// @C69
        var pr = sLay[i]; if (!pr) { var hole = document.createElement('span'); hole.className = 'swap-hole skipped'; hole.style.display = 'none'; var th = swapTarget(a, oEx, oT, -1); th.ex._alt_t = oT;// @C69
          if (en.row.parentNode) en.row.replaceWith(hole); regRow({ row: hole, slot: en.slot, ex: th.ex, t: th.t, timer: en.timer, isASide: en.isASide }); return; }// @C69
        var a2 = {}, oT2 = {}; Object.keys(a).forEach(function (k) { a2[k] = a[k]; }); Object.keys(oT).forEach(function (k) { oT2[k] = oT[k]; }); oT2.kind = pr.kind === 'warmup' ? 'warmup' : 'work';// @C69 @C54
        var wiP = oT2.kind === 'warmup' ? pw++ : -1; if (oT2.kind === 'work' && pr.load != null) a2.prefill_load = pr.load; if (wiP >= 0) { a2.warm_loads = []; a2.warm_loads[wiP] = pr.load; }// @C69 @C54
        if (pr.reps != null) a2.reps = pr.reps; if (pr.duration_s != null) a2.duration_s = pr.duration_s;// @C69
        tgt = swapTarget(a2, oEx, oT2, wiP); tgt.ex._alt_t = oT; tgt.t.wu = pr.kind === 'warmup'; tgt.t.rest_s = pr.rest_s != null ? pr.rest_s : null;// @C61 @C69 @C55 the back tap restores the planned set
      } else tgt = swapTarget(a, oEx, oT, warmNos.indexOf(String(oT.set_no)));// @C69 @C54
      if (fromRow) skipHeld(en.slot, oEx.exercise, oT.set_no, null);   // the athlete's own swap takes the set she skipped, as before @C69
      if (!noteFreed) { delete SHOWN_NOTE[tgt.ex.exercise]; noteFreed = true; }   // D5: see above @C49
      var newRow = exerciseRow(en.slot, tgt.ex, tgt.t, en.timer, en.isASide);
      if (early(en) && newRow._keepLoad && en.row._typedLoad() != null) newRow._keepLoad(en.row._typedLoad()); // @C69
      if (en.row.parentNode) en.row.replaceWith(newRow);// @C49
      if (!firstNew) firstNew = newRow;// @no
    });
    // the rows a late dose or a reopen drew anew open at the weight of this swap's newest logged set, as a row already on the screen does (ntCarry) @C61
    if (a && !a.main) { var nm = a.name || a.exercise, gave = 0; ROW_REG[key].forEach(function (en) { var v = en.row._ntLoad && swapHas(en, nm) ? en.row._ntLoad() : 0; if (v) gave = v; else if (gave && en.row._ntTake) en.row._ntTake(gave); }); } // @C61 @C69
    try { ROW_REG[key].forEach(function (en) { var rb = en.row.closest && en.row.closest('.round'); if (rb && rb.querySelector('.round-sum')) roundSummary(rb); }); } catch (eRS) {} // @C69 the lines of the sets to come name the exercise now on the card, not the one it replaced
    try { document.querySelectorAll('.round').forEach(function (rb) { rb.style.display = (rb.querySelector('.ex-row') || !rb.querySelector('.swap-hole')) ? '' : 'none'; }); } catch (eH) {} // @C69 row 721: a round the swap left empty is not on the card
    // R1489: tapped from a logged row, the change landed on a set the athlete is not looking at — say so and show it
    if (firstNew && fromRow && fromRow.classList.contains('done')) { // @C49
      try { var lgE = entries[0] && (entries[0].ex._alt_of || entries[0].ex); toast(exLabel(firstNew._ex || { exercise: (a && a.main) ? (lgE ? lgE.exercise : '') : (a && (a.name || a.exercise)) }, true) + ' is in for the sets you have left.'); } catch (eT) {} // @C49
      try { firstNew.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (eS) {} // @C49
    }
  }
  // PRINCIPLES 1: never show an internal code to an athlete. The Alternates `reason` column is a
  // MATCHING key with a fixed small vocabulary (equip / noequip / le_pain / ue_pain / none), so it
  // stays as codes for the engine — but the athlete must read plain words. Humanise the known codes;
  // pass anything else through unchanged, so Phil can still type a custom phrase in the sheet and it
  // shows as-is (that is the rule-1 escape hatch). `none` shows nothing — it is "just an alternative",
  // not a scenario. This lives in code, not the sheet, because Phil's sheet edits kept getting reverted
  // when the Alternates tab was regenerated and "le_pain" came back (feedback #28, more than once).
  var REASON_LABELS = { le_pain: 'Lower body pain', ue_pain: 'Upper body pain', // @C49
                        equip: 'Have equipment', noequip: 'No equipment', none: '', searched: '' }; // @C49
  function reasonLabel(code) {
    var k = String(code == null ? '' : code).trim(); // @no
    return Object.prototype.hasOwnProperty.call(REASON_LABELS, k.toLowerCase()) ? REASON_LABELS[k.toLowerCase()] : k;// @C49
  }
  // HISTORY panel: "what did I do last time?" — the most-used Everfit feature (Phil 2026-07-25). Fetches
  // this exercise's past days on tap (Blueprint sessions + Everfit legacy, newest first) so a kid can
  // check "wait, what did I do last time" without leaving the workout.
  function fmtHistDate(d) {
    var m = String(d).match(/(\d{4})-(\d{2})-(\d{2})/); if (!m) return String(d || ''); // @no
    return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(m[2]) - 1] + ' ' + Number(m[3]);
  }
  function fmtHistSet(s) {
    // R584 — THE LOAD CARRIES ITS UNIT, per DESIGN.md rule 3's own vocabulary ("Log Set 5 · 105 lb ×
    // 4"): load first WITH "lb", reps after the ×. The bare "5×15" chip was read right-to-left by the
    // coach as "15 lbs" on an athlete's Side Raise (she lifts 5 per hand) — a number with no unit invites
    // whichever convention the reader brings, and Everfit's was reps×weight. Bodyweight sets keep the
    // bare rep count; that is the established convention everywhere else on the profile.
    if (s.load != null && s.load !== '') return s.load + ' lb × ' + (s.reps != null ? s.reps : '—'); // @C49
    return (s.reps != null ? s.reps : '—'); // @no
  }
  function toggleHistory(row, ex) {
    var open = row.querySelector('.hist-panel');
    if (open) { open.remove(); return; }// @no
    var sp = row.querySelector('.swap-panel'); if (sp) sp.remove();   // one panel at a time @no
    // History is for the exercise ON THE ROW RIGHT NOW — the swapped-in one, not the original. Phil,
    // 2026-07-28: swapped in a calf machine, history showed the 4" calf raise. `ex` is the current
    // exercise; `ex._alt_of` is the thing it replaced (used by the swap panel, NOT here).
    var panel = el('div', 'hist-panel'); // @C47
    panel.appendChild(el('div', 'hist-h', 'History · ' + exLabel(ex, true)));
    var body = el('div', 'hist-body');
    panel.appendChild(body);
    row.appendChild(panel);
    // BY DATE (Phil, 2026-07-25): a row per day — the date on the left, then that day's sets in
    // order. No source tag; the date carries recency. Set counts vary because his Everfit logging
    // did (some days he did not log every set) — Phil accepts that; Blueprint days are consistent.
    // Nothing here is bold — history is reference; the only bold on screen is what he logs today.
    function paint(days) {
      body.innerHTML = '';
      // ONE HISTORY AN EXERCISE (Phil 12-27 06:35: 'just put them all together in history ... Just make them all the same'; it replaces the variant filter of 08-23, which hid every day saved under a name he has since changed):
      // every day of the exercise, newest first, each under the name it was done under, so a 12 inch and an 18 inch box still read apart.
      if (!days.length) { body.appendChild(el('div', 'hist-note', 'No history yet — first time.')); return; } // @C49
      days.forEach(function (day) {
        var line = el('div', 'hist-row');
        line.appendChild(el('span', 'hist-date', fmtHistDate(day.date)));
        var sets = el('div', 'hist-sets');
        if (day.variant) sets.appendChild(el('span', 'hist-var', String(day.variant))); // @C67
        (day.sets || []).forEach(function (s) { sets.appendChild(el('span', 'hist-set', fmtHistSet(s))); }); // @no
        line.appendChild(sets);
        body.appendChild(line);
      });
    }
    // U4(a) — THE PANEL OPENS FROM LOCAL STATE, AT 0s (Phil 2026-08-15 ruling). The session payload
    // now carries `history` keyed by exercise (server-side L186), so the most-used feature in the app
    // costs no round trip at all mid-set. The fetch below is the FALLBACK, not the path: it runs for a
    // swapped-in alternate, for a bundle the server time-boxed, and for an older build's payload.
    var local = SESSION && SESSION.history && SESSION.history[ex.exercise];
    if (local) { paint(local); return; }// @no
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
        if (d && d.ok && d.days) { paint(d.days); return; }// @no
        body.innerHTML = '';
        body.appendChild(el('div', 'hist-note', (d && d.error === 'server') ? SERVER_HICCUP : 'Offline — reconnect to see history.')); // @machine:error
        var again = el('button', 'hist-retry', 'Try again'); again.type = 'button';
        again.addEventListener('click', function (evt) {
          evt.stopPropagation();
          panel.remove();            // toggleHistory rebuilds the panel from scratch — one code path, not two
          toggleHistory(row, ex);
        });
        body.appendChild(again);
      });
  }
  // The tap on a curated alternate, the swap panel's and D322's pain panel's: every set still to do becomes it, then the engine's swap dose
  // (exscheme) is fetched: its load is the box (row 637 b, C69), and its reps where his tab left the reps blank. `opts` is applySwapAll's.
  // An alternate that came with the engine's own load (her Serve alternate, default_alt) asks nothing more where its reps stand.
  // ROW 706 item 5 (OFF): the slot's rounds re-priced for the exercise now standing; a tap back puts the plan's seconds back @C55
  function swapTimer(key, toName) {
    if (!SWAP_OWN_TIMER) return;// @C55
    var ents = ROW_REG[key] || [], tm = ents[0] && ents[0].timer, sl = ents[0] && ents[0].slot; if (!tm || !tm.reprice || !sl || !SESSION) return;// @no
    var base = sl._plan_ivs || (sl._plan_ivs = clockRounds(sl.round_intervals_s, sl.last_rest_s)), back = !toName || String(toName).toLowerCase() === String(key).toLowerCase(); // @C55 @C31
    sl._swapped = back ? '' : key; if (back) { roundsNo(sl); tm.reprice(base); if (MARKED[String(SESSION.session_id)]) skipTimer(String(SESSION.session_id), [key]); return; }// @C69 the plan's seconds at once; with a skip on the day, the engine's behind them @C55
    var from = 0; ents.forEach(function (en, i) { if (i === from && en.row.classList.contains('done')) from++; });// @C69
    roundsAsk(key, toName, from, sl);
  }
  function roundsNo(sl) { var k = SESSION.session_id + '|' + sl.slot; return (TIMER_ASK[k] = (TIMER_ASK[k] || 0) + 1); }   // the card's newest ask alone is heard @C55
  function swapNow(key, sl) {   // the exercise standing on a card in place of the plan's, by its last set still to do; '' where the plan's stands @C69
    var e = (ROW_REG[key] || []).filter(function (en) { return en.slot && en.slot.slot === sl.slot; }), sk = function (en) { return en.row.classList.contains('skipped'); }, l = e.filter(function (en) { return !sk(en) && !en.row.classList.contains('done'); }); // @C68
    if (!l.length) l = e.filter(function (en) { return !sk(en); }); l = (l.length ? l : e).pop(); return l && l.ex._alt_of ? String(l.ex.display_name || l.ex.variant_name || l.ex.exercise || '').trim() : ''; // @C69
  }
  function roundsAsk(key, toName, from, sl, all) {   // the engine's rounds for a card as it stands; no answer, or one that is late, broken, or for another day, card or swap: the clock keeps what it has @C55 @C43
    var sid = String(SESSION.session_id || ''), n = roundsNo(sl), back = toName === key; // @C55
    fetch(bpTagRead(cfg.WEBAPP_URL + '?action=exscheme&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token) + '&exercise=' + encodeURIComponent(toName) + '&sets=3' +
      '&session_id=' + encodeURIComponent(sid) + '&slot=' + encodeURIComponent(sl.slot || '') + '&planned=' + encodeURIComponent(key) + '&from=' + from, 'exscheme')) // @no
      .then(function (r) { return r.json(); })
      .then(function (d) { var sr = d && d.ok && d.swap_rounds, iv = sr && sr.round_intervals_s; if (!Array.isArray(iv) || (all && !(iv.length && iv.every(function (x) { return typeof x === 'number' && x >= 0; })))) return; // @machine:error
        if (!SESSION || String(SESSION.session_id || '') !== sid || TIMER_ASK[sid + '|' + sl.slot] !== n) return; // @C55 @C43
        var es = (ROW_REG[key] || []).filter(function (en) { return en.slot && en.slot.slot === sl.slot; }); if (!es.length || !es[0].timer || (back ? swapNow(key, sl) : !es.some(function (en) { return en.ex._alt_of && swapShows(en.ex, toName); }))) return; // @C69
        iv = clockRounds(iv, sr.last_rest_s); if (back) es[0].slot._plan_ivs = iv; es[0].timer.reprice(iv, all); }) // @C55 @C69 @C31
      .catch(function () {});
  }
  // C55 'A skipped set adds no rest: a round rests only for the sets it asks for': the engine holds a skip (or its undo) once its line has landed; its card's rounds are asked again then, never on the tap (C43: nothing waits, no set is
  // touched), and after a redraw of the day. The round that is running keeps its end, as at a swap. Asked with the swap that stands on the card, else for the plan's exercise. Reversing line: skipTimer returns at once.
  function skipTimer(sid, names) {
    if (!SESSION || String(SESSION.session_id) !== sid) return; var seen = {}; // @C43
    try { names.forEach(function (nm) { (ROW_REG[nm] || []).slice().forEach(function (en) { var sl = en.slot; if (!sl || !sl.slot || seen[sl.slot]) return; seen[sl.slot] = 1; // @C55
      var on = (sl.exercises || []).map(function (e) { return e.exercise; }).filter(function (x) { return swapNow(x, sl); }), key = on.indexOf(sl._swapped) >= 0 ? sl._swapped : on[0] || nm, to = swapNow(key, sl), from = 0; // @C69
      if (to) (ROW_REG[key] || []).forEach(function (e2, i) { if (i === from && e2.row.classList.contains('done') && !swapHas(e2, to)) from++; }); // @C69 the sets logged before the swap are the plan's
      roundsAsk(key, to || key, from, sl, true); }); }); } catch (e) {}   // a clock never stops a set's line from leaving the queue, or a day from being drawn @C55 @C43
  }
  // ROW 707 item 1: the card's warm-up set numbers, lightest first (C54); the engine doses that many warm-up rows of the incoming exercise (exscheme &warm=)
  function swapWarmNos(ents) { var o = []; (ents || []).forEach(function (en) { var t = en.ex._alt_t || en.t; if (t && t.kind === 'warmup' && o.indexOf(String(t.set_no)) < 0) o.push(String(t.set_no)); }); return o; } // @C54
  // ROW 721: the dose a swap asks: the card's sets not yet logged, and its session and slot so the engine reads the complex's order (C54); own=1 asks the plan rows
  // The dose asked is for every set of the card where none is skipped, so a set undone later finds its own in it. The phone keeps that answer with the count not yet logged (left) and takes off it, at every laying, the
  // work sets the card then holds (applySwapAll). With a skipped set on the card the sets not yet logged are asked and laid as before: whose set was skipped, the plan's or the alternate's, is not on the card @C69
  function swapSkips(ents) { return (ents || []).some(function (en) { return en.row.classList.contains('skipped') && !en.row.classList.contains('swap-hole'); }); } // @C69 @C68
  function swapHas(en, name) { var h = en.row._heldAs; return en.ex._alt_of ? swapShows(en.ex, name) : !!h && String(h.variant || h.exercise).trim().toLowerCase() === String(name).trim().toLowerCase(); } // @C69 the row's set is the incoming exercise's own
  function swapLeft(key) { return Math.max(1, (ROW_REG[key] || []).filter(function (en) { return !en.row.classList.contains('done') && !(en.row.classList.contains('skipped') && !en.row.classList.contains('swap-hole')); }).length || 3); } // @C69
  function swapOwnQ(key) { var ents = ROW_REG[key] || [], sl = ents[0] && ents[0].slot; // @C69
    return '&sets=' + (swapSkips(ents) ? swapLeft(key) : ents.length || 3) + '&own=1' + (SESSION && SESSION.session_id ? '&session_id=' + encodeURIComponent(SESSION.session_id) : '') + (sl && sl.slot ? '&slot=' + encodeURIComponent(sl.slot) : ''); } // @C69
  // an alternate on no Standards row answers his Alternates reps cell as it reads (exscheme alt_cell): 'same' keeps the card's reps, 'max' is max, a time a time, a distance a distance; an engine that sends no cell: the card's reps, as before @C69
  function altCell(d) { var o = { same: false, max: false, sec: null, yd: null, unit: undefined }, c = d && d.mode === 'alternate' && d.reps == null ? String(d.alt_cell == null ? 'same' : d.alt_cell).trim() : '', m; if (!c) return o; // @C69
    if (isMaxVal(c)) o.max = true; else if ((m = /^(\d+)\s*(s|sec|secs|seconds)$/i.exec(c))) o.sec = Number(m[1]); else if ((m = /^(\d+)\s*(y|yd|yds|yards|m)$/i.exec(c))) { o.yd = Number(m[1]); o.unit = /^m/i.test(m[2]) ? 'm' : 'yd'; } else o.same = true; return o; } // @C69
  // A SWAP'S ASK THAT WAS CUT IS ASKED AGAIN (12-29: Linnea LaFortune's Assisted Dips asked the ladder's goal, 6, after 3, 3, 3: the app went to the background, the ask died and nobody asked again; C69, C64). A lost line or an engine that stopped, never an answer:
  // every 3 s, then slower, to 30 s, for as long as that swap stands on the card of the open day, at most 40 times, 3 where the engine itself stopped. What it answers is laid as ever: a set logged or a number typed stands. Reversing line: `return go();` with no catch.
  // One ask a card: a newer one (the day opened again, another tap) ends the older. An answer that had to be asked again waits, at most 2 minutes, while the athlete is in a box or a panel of that card, and the card's rest is asked again with it (C55; the attack of 12-29).
  // It stands only on a set still to do: a set logged on it keeps its name for good, and after a tap back that set alone laid the swap over the plan again (Ryan's Bent Row, the rehearsal of 12-30; C69 'tapping back restores the plan')
  function swapOpen(key, name) { return (ROW_REG[key] || []).some(function (en) { return en.ex._alt_of && !en.row.classList.contains('done') && swapShows(en.ex, name); }); } // @C69
  var SWAP_ASK = {};
  function swapAsk(key, name, url) {
    var sid = String((SESSION && SESSION.session_id) || ''), k = sid + '|' + key, me = SWAP_ASK[k] = (SWAP_ASK[k] || 0) + 1, n = 0, w = 0; // @no
    var stands = function () { return SWAP_ASK[k] === me && !!SESSION && String(SESSION.session_id || '') === sid && swapOpen(key, name); }; // @C69
    var busy = function () { return (ROW_REG[key] || []).some(function (en) { return en.row.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || !!en.row.querySelector('.skip-panel, .swap-panel'); }); }; // @C69 @C43
    var free = function (d) { if (n && busy() && ++w <= 120) return later(1000).then(function () { return free(d); }); if (n && !stands()) throw new Error('gone'); if (n) swapTimer(key, name); return d; }; // @C69 @C55
    var later = function (ms) { return new Promise(function (yes) { setTimeout(yes, ms); }); }; // @machine:error
    var go = function () { return fetch(url).then(function (r) { return r.json(); }).then(function (d) { if (d && !d.ok && d.error === 'server') throw new Error('server'); return d; }).catch(function (e) { // @machine:error
      return later(Math.min(3000 * (n + 1), 30000)).then(function () { if (++n > (e && e.message === 'server' ? 3 : 40) || !stands()) throw e; return go(); }); }); }; // @C69 @machine:error
    return go().then(free); }
  // C70 'A swapped-in exercise reads each side from its own Standards row; one on no Standards tab takes the original's': the engine's answer (exscheme each_side; none: the card's own), read by the card, the tempo, the clock and the save
  function rowSides(slot, ex, name, each) { return ex._own_side ? !!ex.each_side : freshEachSide(slot, name, each); } // @C70
  function swapToAlt(origEx, a, opts) {
    var cy = a && !a.main && a.distance == null && a.duration_s == null ? altCell({ mode: 'alternate', alt_cell: a.reps }) : null; // his cell in yards ('20y') is yards at the tap, whatever dose the engine answers after @C69 @cell:reps
    if (cy && cy.yd) { var aY = {}; Object.keys(a).forEach(function (k) { aY[k] = a[k]; }); a = aY; a.distance = cy.yd; a.distance_unit = cy.unit; a.reps = ''; } // @C69
    applySwapAll(origEx.exercise, a, opts);
    swapTimer(origEx.exercise, a && a.main ? origEx.exercise : (a && (a.name || a.exercise)));   // ROW 706 item 5, OFF @C55   // R1489: the tapped row — a logged one stays, and the tap must still read
    // R686: a curated alternate with a blank reps cell applies instantly (above) but must not
    // STAY on the outgoing lift's reps — fetch the incoming lift's own prescription and
    // reconcile untouched rows, the searched path's proven pattern (R633/R634).
    var needs = altNeedsScheme(a), nWarm = swapWarmNos(ROW_REG[origEx.exercise]).length;// @C69 @C54
    var left = swapSkips(ROW_REG[origEx.exercise]) ? 0 : swapLeft(origEx.exercise); // @C69 0: asked with a skipped set on the card, laid as it is
    if (a && !a.main && (needs || a.prefill_load == null || (nWarm && !a.warm_loads) || !altIsSame(a))) {// @C69 @C54 row 721: every swap that is not the rung itself asks its own sets
      swapAsk(origEx.exercise, a.name, bpTagRead(cfg.WEBAPP_URL + '?action=exscheme&athlete=' + encodeURIComponent(athlete) +
            '&token=' + encodeURIComponent(token) + '&exercise=' + encodeURIComponent(a.name) + swapOwnQ(origEx.exercise) + (nWarm ? '&warm=' + nWarm : ''), 'exscheme'))   // R1724: the swap is ALREADY on the screen (applySwapAll above) and this read reconciles untouched rows behind it — nobody is waiting on it, so it never claims the device word @C49
        .then(function (d) {
          var undosed = d && d.ok && d.mode === 'untested' && d.reps == null && d.duration_s == null;   // ROW 704 C2: C69 'cannot be dosed shows only its last load' @C69
          if (!d || !d.ok || (!(d.sets_plan && d.sets_plan.length) && (needs ? (d.reps == null && !undosed && d.mode !== 'alternate') : (d.load == null && !d.warm_loads && !(d.last_timed > 0))))) return;          // nothing better than what stands @C69 @C54
          // ROW 704 C1/C2: the answer is for THIS alternate: tapped back or on to another, it changes nothing (it used to put the alternate
          // back over the plan). Each set she logged or set her own number on stands (C69 'The athlete's own number on a swapped set stands
          // over a later dose'); every other set takes the dose.
          if (!swapOpen(origEx.exercise, a.name)) return;// @C69
          if (!needs) { var a3 = {}; Object.keys(a).forEach(function (k) { a3[k] = a[k]; }); a3.prefill_load = d.load != null ? d.load : a.prefill_load; a3.timed_load = d.last_timed; /* @C61 */ a3.warm_loads = d.warm_loads || null; a3.sets_plan = d.sets_plan || null; a3.left = left; a3.no_load = altNoLoad(a); a3.wants_load = (a.wants_load === true) || (!a3.no_load && !!d.wants_load); a3.no_target = d.scheme_load == null; a3.step_lb = d.step_lb; /* @C62 */ if (d.each_side != null) a3.each_side = d.each_side; if (d.per_hand != null) a3.per_hand = d.per_hand; /* @C70 */ if ('tempo' in d) a3.tempo = d.tempo; // @C55 @C69 @C64 @C61
            applySwapAll(origEx.exercise, a3, { keepSkipped: !!(opts && opts.keepSkipped), keepTouched: true }); return; }   // his reps cell stands; the box is the engine's dose @C69
          applySwapAll(origEx.exercise, {
            name: a.name, root: a.root || '', video_url: a.video_url || '', note: a.note || '', reason: a.reason, tempo: 'tempo' in d ? d.tempo : a.tempo, // @C69 @C55
            best_reps: (d.best_reps != null ? d.best_reps : a.best_reps),// @C49
            reps: d.reps != null ? d.reps : altCell(d).max ? 'max' : d.reps, same_reps: altCell(d).same, distance: altCell(d).yd, distance_unit: altCell(d).unit, // @C69
            wants_load: (a.wants_load === true) || !!d.wants_load,// @C64
            prefill_load: (d.load != null ? d.load : (a.prefill_load != null ? a.prefill_load : null)), timed_load: d.last_timed,// @C69 @C61
            duration_s: (d.duration_s != null ? d.duration_s : altCell(d).sec), own_dose: d.mode !== 'alternate',// @C69
            step_lb: d.step_lb, undosed: undosed, no_target: d.scheme_load == null,// @C69 @C61
            warm_loads: d.warm_loads || null,// @C54
            sets_plan: d.sets_plan || null, left: left,// @C69 row 721
            each_side: d.each_side != null ? d.each_side : a.each_side, per_hand: d.per_hand != null ? d.per_hand : a.per_hand // @C70
          }, { keepSkipped: !!(opts && opts.keepSkipped), keepTouched: true });// @C69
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
    if (open) { open.remove(); return; }// @no
    var origEx = ex._alt_of || ex;// @no
    var panel = el('div', 'swap-panel');
    panel.appendChild(el('div', 'swap-h', 'Change exercise'));
    var opts = [{ main: true }].concat(origEx.alternates || []);// @A69
    opts.forEach(function (a) {
      var b = el('button', 'swap-opt'); b.type = 'button';
      if (a.main) {// @A69
        b.appendChild(el('span', 'swap-name', '↩ ' + exLabel(origEx, true)));
      } else {
        // Phil: "alternatives have catgories (i.e. equip) which should all be cpas w diff font to
        // differentiate exercise name after it." The reason and the movement were one run-on string
        // ("Upper-body pain: blackburns"), so the category read as part of the name.
        // R1306 (Phil 2026-09-29 item 3): the menu now carries every rung of the lift's OWN ladder
        // beside his substitute movements. A rung is tagged `rung` by the server and wears its level
        // instead of a reason ("LADDER 3.2"), because it is the same lift at another height — which is
        // the thing an athlete could not find. DESIGN.md rule 8: the level is coach-facing, so it rides the
        // quiet category chip, never the name lane.
        var rl = a.reason === 'rung' ? ('Ladder ' + (a.level || '')).trim() : reasonLabel(a.reason); // @C49
        if (rl) b.appendChild(el('span', 'swap-cat', rl)); // @C49
        b.appendChild(el('span', 'swap-name', a.name));
        // A `same` alternate keeps the whole prescription — worth saying, because it's the difference
        // between "swap and keep your working weight" and "swap into an accessory".
        if (!onPick && altIsSame(a)) b.appendChild(el('span', 'swap-same', 'same sets & reps'));   // D171: a module has minutes, no sets to keep @C49
        // "each with its note" — his own coach line for that movement, from the tab. Quiet, under the
        // name, and only when he has typed one (DESIGN.md rule 8).
        if (a.note) b.appendChild(el('span', 'swap-note', a.note)); // @C49
      }
      b.addEventListener('click', function () {
        if (onPick) { onPick(a.main ? null : a); return; }// @C49
        swapToAlt(origEx, a, { fromRow: row });
      });
      panel.appendChild(b);
    });

    // SEARCH ANY EXERCISE — DONE.md #19. Phil's reason-tagged alternates stay first, because "my knee
    // hurts" should surface the right movement without the athlete having to know one. But a curated
    // list cannot cover a gym missing a rack, so this is the way out when it does not.
    var find = el('div', 'swap-find');
    var inp = document.createElement('input');
    inp.type = 'search'; inp.className = 'swap-q'; inp.placeholder = 'Search any exercise…'; // @A69
    inp.setAttribute('aria-label', 'Search any exercise');
    inp.autocomplete = 'off'; inp.autocapitalize = 'none'; inp.spellcheck = false;
    var hits = el('div', 'swap-hits');
    find.appendChild(inp); find.appendChild(hits);
    panel.appendChild(find);

    var already = {};
    (origEx.alternates || []).forEach(function (a) { already[String(a.name || '').toLowerCase()] = 1; }); // @C49
    already[String(origEx.exercise || '').toLowerCase()] = 1; // @C49

    function paint(list, note) {
      hits.innerHTML = '';
      if (note) { hits.appendChild(el('div', 'swap-note', note)); return; } // @no
      // Keep the last result clear of the fixed bottom nav. Without this the final match sits behind
      // it and reads as "no more results" — the athlete simply never sees the one they wanted.
      list.slice(0, 12).forEach(function (x) {// @C49
        var hb = el('button', 'swap-opt'); hb.type = 'button';
        hb.appendChild(el('span', 'swap-name', x.display_name || x.exercise)); // @C49
        hb.addEventListener('click', function () {
          if (onPick) { onPick({ name: x.display_name || x.exercise, video_url: x.video_url || '' }); return; } // @C49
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
          hits.querySelectorAll('.swap-opt').forEach(function (b) { if (b !== hb) b.disabled = true; }); // @C49
          // Whether a searched swap gets a weight field is DATA, not a guess: the Alternates 'weighted'
          // (Y/N) column and a variant's loaded root drive x.wants_load from the server (Phil, 2026-07-27:
          // "add a column G under Alternates for weighted exercises").
          // Row 637 b (C69): the box waits for the engine's swap dose below (exscheme); the phone reads no last-load map of its own.
          var fallback = { name: x.exercise, root: x.root || '', video_url: x.video_url || '', reps: '', // @C49 @C60 blank until the engine answers
                           wants_load: (x.wants_load === true), reason: 'searched', tempo: x.tempo, prefill_load: null, each_side: x.each_side, per_hand: x.per_hand /* @C70 */ }; // @C64 @C69 @C55
          // R633 (an athlete's ~15s dips swap, on a cold just-deployed backend): the swap applies NOW,
          // from the library row the panel already holds — in-workout actions are <2s perceived.
          // The exscheme answer (the athlete's real prescription, 5-13s cold) RECONCILES the rows
          // in the background, and only while they are untouched: once a set is logged or a
          // stepper confirmed, the athlete's screen wins (the R533 mid-set discipline).
          applySwapAll(origEx.exercise, fallback, { fromRow: row });   // R1489 @C69
          swapTimer(origEx.exercise, x.exercise);   // ROW 706 item 5, OFF @C55
          var nWarmS = swapWarmNos(ROW_REG[origEx.exercise]).length, left = swapSkips(ROW_REG[origEx.exercise]) ? 0 : swapLeft(origEx.exercise);// @C54 @C69
          swapAsk(origEx.exercise, x.exercise, bpTagRead(cfg.WEBAPP_URL + '?action=exscheme&athlete=' + encodeURIComponent(athlete) +
                '&token=' + encodeURIComponent(token) + '&exercise=' + encodeURIComponent(x.exercise) + swapOwnQ(origEx.exercise) + (nWarmS ? '&warm=' + nWarmS : ''), 'exscheme'))   // R1724: same reconcile, searched path — the fallback already serves the screen (R633), so this trip is behind the athlete's back @C54
            .then(function (d) {
              if (!d || !d.ok) return;                       // the fallback already serves @no
              if (!swapOpen(origEx.exercise, x.exercise)) return;   // ROW 704 C1: tapped back or on: not this card's answer @C69
              // an alternate on no Standards row, his Alternates reps cell as it reads: 'same' keeps the card's reps, 'max' is max, a time is a time, a distance a distance (C69); an engine that does not send the cell: the card's reps, as before
              var ac = altCell(d); // @C69
              applySwapAll(origEx.exercise, {
                same_reps: ac.same, distance: ac.yd, distance_unit: ac.unit, // @C69
                name: x.exercise, root: x.root || '', video_url: x.video_url || '', reason: 'searched', tempo: 'tempo' in d ? d.tempo : x.tempo, // @C69 @C55
                best_reps: (d.best_reps != null ? d.best_reps : null),   // R634: the athlete's own variant basis rides the swap @C49
                reps: (d.reps != null ? d.reps : ac.max ? 'max' : x.default_reps),// @C49 @C69
                step_lb: d.step_lb, no_target: d.scheme_load == null, undosed: d.mode === 'untested' && d.reps == null && d.duration_s == null,   // ROW 704 C2: C69 'cannot be dosed shows only its last load' @C69
                wants_load: (x.wants_load === true) || !!d.wants_load,   // weighted column OR Level Standards @A142
                prefill_load: (d.load != null ? d.load : null), timed_load: d.last_timed,// @C63 @C61
                level_goal: d.level_goal || null,// @C69
                stab: d.mode === 'stab-rung',   // STAB-NO-GOAL: the engine doses it as a stability exercise: its card shows no level goal (C40) @C40
                warm_loads: d.warm_loads || null,// @C54
                sets_plan: d.sets_plan || null, left: left, each_side: d.each_side != null ? d.each_side : x.each_side, per_hand: d.per_hand != null ? d.per_hand : x.per_hand, // @C70
                // @C69 row 721
                duration_s: (d.duration_s != null ? d.duration_s : ac.sec), own_dose: d.mode !== 'alternate'// @C69
              }, { keepTouched: true });   // ROW 704 C2: her own number on a set stands (C69) @C69
            })
            .catch(function () {});
        });
        hits.appendChild(hb);
      });
      if (!list.length) hits.appendChild(el('div', 'swap-note', 'No exercise matches that.')); // @C49
      try { hits.scrollTop = 0; find.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }

    var typing = null;
    // Number words and digits are the same to a searching athlete. The library carries BOTH "1 Leg
    // Squat" and "Single Leg RDL", so "one leg", "single leg" and "1 leg" must all find both (Phil,
    // 2026-07-27: "If I put in one leg, will one leg squat come up?"). Normalise every form to a digit.
    function normEx(s) {
      return String(s || '').toLowerCase() // @C49
        .replace(/\bsingle\b/g, '1').replace(/\bone\b/g, '1').replace(/\btwo\b/g, '2') // @C49
        .replace(/\bthree\b/g, '3').replace(/\bfour\b/g, '4');
    }
    inp.addEventListener('input', function () {
      var q = inp.value.trim().toLowerCase();
      clearTimeout(typing);
      if (q.length < 2) { hits.innerHTML = ''; return; } // @C49
      var nq = normEx(q);
      typing = setTimeout(function () {
        exerciseList(function (all, err) {
          if (err) return paint([], 'Offline — search needs a connection.'); // @machine:error
          paint(all.filter(function (x) {
            if (already[String(x.exercise || '').toLowerCase()]) return false;   // already offered above @C49
            return normEx(String(x.display_name || '') + ' ' + String(x.exercise || '')).indexOf(nq) >= 0; // @C49
          }));
        });
      }, 120);// @no
    });

    row.appendChild(panel);
    return panel;
  }

  // The library, fetched once and cached. ~95 rows, so it costs one request per athlete per device and
  // then nothing — and a cached copy means search still works in a gym with no signal.
  var EXLIST = null;
  function exerciseList(cb, bgWhy) {   // LANE G (G5): bgWhy names a caller nobody waits on (the render prefetch)
    if (EXLIST) return cb(EXLIST, null);// @no
    try {
      var raw = localStorage.getItem('bp_exlist_' + CACHE_V + '_' + athlete);
      if (raw) { EXLIST = JSON.parse(raw).list; if (EXLIST && EXLIST.length) cb(EXLIST, null); }// @no
    } catch (e) {}
    // R1724: THE WORD THIS LEG EARNS DEPENDS ON ITS OWN RUN. If the cache above already called back,
    // the search panel is up and this trip is a refresh nobody waits on; with no cache it IS the wait.
    var served = !!(EXLIST && EXLIST.length);
    fetch(bpTagRead(readUrl() + '?action=exercises&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token), served ? 'exlist' : (bgWhy || ''))) // @no
      .then(function (r) { return r.json(); }).then(function (d) {
        if (!d.ok || !d.exercises) { if (!EXLIST) cb([], 'bad'); return; } // @machine:error
        EXLIST = d.exercises;
        try { copyPut('bp_exlist_' + CACHE_V + '_' + athlete, JSON.stringify({ at: Date.now(), list: EXLIST })); } catch (e) {}   // P6: a full phone sheds old copies, never this one
        cb(EXLIST, null);
      }).catch(function () { if (!EXLIST) cb([], 'offline'); }); // @machine:error
  }

  // Conditioning: rolling work/rest timer runs all reps hands-free, then log distance.
  // This is the one place where TIME IS THE EXERCISE (30s on / 60s off), so every phase change
  // gets a sound + vibration + banner — you can't be expected to watch a button in the gym.
  // `silent` = this phase begins on the athlete's own tap, so the tap IS the cue (U6/L171). Every
  // LATER phase flip is a real expiry and still sounds — that is the half you cannot watch a button for.
  function cuePhase(p, silent) {
    if (!silent) beep();// @C49
    if (p === 'WORK') timerAlert('GO', 'work'); // @C49
    else timerAlert('REST', 'recover', 'rest');
  }
  function startIntervals(btn, reps, work, rest, done) {
    primeAudio(); wakeClock();                             // unlock audio on the starting tap (iOS); row 941 (2)
    btn.disabled = true; btn.classList.add('holding');
    var seq = [];
    for (var i = 0; i < reps; i++) { seq.push({ p: 'WORK', s: work || 0 }); if (i < reps - 1 && rest > 0) seq.push({ p: 'REST', s: rest }); } // @C49
    if (!seq.length) { btn.disabled = false; btn.classList.remove('holding'); done(0); return; } // @C68
    var idx = 0, rem = seq[0].s, totalWork = 0;
    cuePhase(seq[0].p, true);                              // banner only — the starting tap already told them (L171)
    var iv = setInterval(function () {
      var cur = seq[idx];
      btn.textContent = cur.p + ' ' + Math.max(0, Math.round(rem * 10) / 10) + 's';   // D276: a work time is tenths (2.4 s); never print float noise @C49
      if (cur.p === 'WORK') totalWork++; // @C68
      rem--;
      if (rem < 0) {// @C49
        idx++;
        if (idx >= seq.length) {                           // all intervals done @C49
          clearInterval(iv); btn.disabled = false; btn.classList.remove('holding');
          beep(); timerAlert('Done', 'intervals complete'); // @C49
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
  // ONE CLOCK (GRADER 12-24 row 1033 (B); C55 'On a speed or conditioning work complex there is one clock: Start Complex runs each set's work
  // and rest from my Level Standards and logs each set at its buzzer; no second timer shows'). A work complex: a Comp slot whose every set on
  // the card is a timed work set (_f36: conditioning, with work seconds). Its Start Complex runs this series from the first undone set; the
  // complex timer is never made for it. Asked of the card as it stands, so a swap to an untimed exercise brings the complex timer back.
  function workRows(card) {
    var rows = card._comp ? [].slice.call(card.querySelectorAll('.ex-row')) : []; // @C55
    var left = rows.filter(function (r) { return !r.classList.contains('done'); }); return rows.length && (left.length ? left : rows).every(function (r) { return r._f36; }) ? rows : null; // @C55 the sets still to do: one logged on a swap or on the run is drawn as it was saved
  }
  function loggedIn(s, f) {   // does this card hold that work set as logged? @C43
    return (s.slots || []).some(function (sl) { return (sl.complex_name || '') === f.cx && (sl.exercises || []).some(function (e) { return e.exercise === f.ex && e.logged && e.logged[f.set + '|']; }); }); // @C43
  }
  function startTimedWork(row) {
    var host = row.closest('.slot') || row.parentNode, me = row._f36, own = workRows(host), sb = host.querySelector('.tstart'); // @C55
    var series = [].slice.call(host.querySelectorAll('.ex-row.cond')).filter(function (r) {
      return r._f36 && r._f36.ex === me.ex && r._f36.set >= me.set && !r.classList.contains('done'); // @C68
    }).sort(function (a, b) { return a._f36.set - b._f36.set; });// @C49
    if (!series.length) return;// @no
    primeAudio(); requestWake();
    var i = 0, iv = null, stopped = false, btn = null, inLead = false, night = NIGHTS, sid0 = SESSION && SESSION.session_id, lead = (Number(SESSION && SESSION.hold_lead_s) || 0) * 1000;// @cell:hold_lead_in_s
    if (own) {   // what the complex timer's start did: one clock at a time, the freeze's first mark, the chime @C55 @C52
      if (SERIES) SERIES();// @C55
      clearTimerBar(); chainCancelTransition(); markBegin(SESSION && (SESSION.session_id || SESSION.date));// @C55
      SERIES = stop; sb.hidden = true; CHAIN.due = false; tclipRound(host._comp, 0, 'start');
    }
    clockDay();
    HOLDS_RUNNING++;                                       // a re-render must not detach the series mid-set @no
    function end() {
      if (iv) { clearInterval(iv); iv = null; }// @no
      if (btn) { btn.classList.remove('holding'); btn.removeEventListener('click', stop); delete btn.dataset.phase; if (!btn.classList.contains('done')) btn.textContent = '▶'; } // @no
      HOLDS_RUNNING = Math.max(0, HOLDS_RUNNING - 1); SERIES_DUE = 0; SERIES_SAVE = null;
      if (own) { SERIES = null; awayDrawn(); sb.hidden = !own.some(undone); // @C55
        var owed = stop.owed; if (owed) setTimeout(function () { if (!PARK && SESSION && SESSION.session_id === owed.session_id && host.isConnected) render(owed); }, 0); } // the redraw render() put off @C55
    }
    function undone(r) { return !r.classList.contains('done') && !r._away; }   // nor logged on another phone @C68 @C43
    function finish() {
      end();
      if (own) chainAdvance(host._comp);   // Begin Workout goes on; before the count, so the card is on top @C55
      if (me.alt || runCut(me.ex, me.cx)) { var all = [].slice.call(host.querySelectorAll('.ex-row')); miniToast(all.filter(function (r) { return r.classList.contains('done'); }).length + ' of ' + all.length + ' done'); } // no count, no pass @C48 @C47
      else if (F37_BEAT_COUNT) beatCount(me.ex, F38_LEVEL_PASS ? blockSets(host, me.ex) : series.length, me.work, me.cx, me.mark, me.nomark); else timerAlert('Done', 'all sets logged'); // @C48
    }
    function stop(ev) {
      if (ev) ev.stopPropagation(); if (stopped) return; stopped = true;// @no
      if (inLead && btn) btn._leadStop = true;             // the lead-in's own clock ends silently, no go beep @C49
      end(); miniToast('Stopped'); // @C49
    }
    function arm(b) {
      if (btn) { btn.classList.remove('holding'); btn.removeEventListener('click', stop); delete btn.dataset.phase; } // @no
      btn = b; btn.classList.add('holding'); btn.dataset.phase = 'lead'; btn.addEventListener('click', stop);
    }
    function countdown(secs, phase, tick, fin) {           // tenths on the button, wall-clock exact (2.4 s is 2.4 s)
      var t0 = Date.now(), ms = secs * 1000;               // the button is the hold tile's ▶ and never grows: seconds only; the toast names the phase
      btn.dataset.phase = phase;
      btn.textContent = secs.toFixed(secs % 1 ? 1 : 0) + 's'; // @no
      iv = setInterval(function () {
        sleptOver(); if (SET_SAFE_ON && PARK) parkKept();   // whichever timer wakes first after a night, no set is saved @C68
        if (stopped) return;// @no
        if (night !== NIGHTS || !btn.isConnected) { stopped = true; end(); return; }   // left the workout: no beep, no set @C68
        var left = Math.max(0, ms - (Date.now() - t0));
        btn.textContent = (secs % 1 ? (left / 1000).toFixed(1) : String(Math.ceil(left / 1000))) + 's'; // @no
        if (tick) tick(left);// @no
        if (left <= 0) { clearInterval(iv); iv = null; fin(); }// @C49
      }, 100);
    }
    function rep() {
      while (i < series.length && !undone(series[i])) i++;    // a set she logged by hand while the clock ran is not run again @C68
      if (i >= series.length) { finish(); return; }// @C48
      var r = series[i]; arm(r._f36.check);
      SERIES_DUE = series.slice(i).filter(undone).reduce(function (ms, q) { return ms + lead + (q._f36.work + q._f36.rest) * 1000; }, Date.now()); // @C68
      var asked = false, ask = function () { if (SET_SAFE_ON && own) keptRead(sid0); }; ask();   // done or logged elsewhere? @C43 @C67
      inLead = true;
      holdLeadIn(btn, function () {// @cell:hold_lead_in_s
        inLead = false;
        btn.classList.add('holding');
        SERIES_SAVE = function () {
          if (!undone(r)) {}                                      // logged on another phone while it counted: not saved twice @C43
          else if (r._f36.commit) r._f36.commit();                // F41: a Run/Bike set logs its interval's time @C68
          else if (r._commit) r._commit();                        // logs this set (x1), same row Log Set posts @C68
        };
        if (!series.slice(i + 1).some(undone)) SERIES_DUE = 0;    // the last set: nothing after it to stop, it buzzes on waking @C68
        var ticks = F37_BEAT_COUNT ? [1000, 667, 333] : [];     // F37: 3 ticks in the last second before the buzzer @C49
        countdown(r._f36.work, 'go', function (left) { // @C49
          if (!asked && left <= KEPT_MS + lead) { asked = true; ask(); }   // and again before the buzzer, as long before as the last answer took and his lead-in more @C43 @C67
          if (ticks.length && left <= ticks[0]) { ticks.shift(); tickCue(); }   // one per 100 ms frame: three apart, never stacked @C49
        }, function () {
          if (own && i >= series.length - 1) tclipEnd(host._comp);   // 'a buzzer ends it' (the beep below then only vibrates) @C55
          beep(); timerAlert('Time', 'set ' + r._f36.set);        // the buzzer at his time @C49
          SERIES_SAVE(); SERIES_SAVE = null;
          i++;
          if (i >= series.length) { finish(); return; } // @C48
          if (!(r._f36.rest > 0)) { rep(); return; }// @C49
          arm(series[i]._f36.check);
          miniToast('Rest ' + r._f36.rest + ' s');
          countdown(r._f36.rest, 'rest', null, function () { if (!stopped) rep(); }); // @C48
        });
      }, function () { if (!stopped) { stopped = true; end(); } });   // row 944 find 2: left inside the lead-in: the series ends, its count of running clocks with it @C68
    }
    rep();
  }
  // F37 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: 3 ticks in the last second before the buzzer. At the end the
  // athlete enters how many reps beat the buzzer."). The ticks ride F36's go countdown above. At the end of the series a card
  // fixed on the body (the refused card's placement, so a repaint cannot tear it out) asks how many of the N beat his time:
  // a stepper 0..N starting at N, one Save. The answer is kept on the phone per session and exercise (bp_f37_beat); F39
  // carries it to Sessions. GUARD: F37_BEAT_COUNT=false, held off every phone until his A-id answers (REFUSALS row 27).
  // Reversing line: F37_BEAT_COUNT = false.
  var F37_BEAT_COUNT = true;   // F37: SHIPPED on his A80 pass (11-13 13:38, REFUSALS row 27); reversing line: false @C48
  // F38 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: a level passes when every rep beat the time. Reps, time and
  // rest come from Level Standards H, K and N."). The count is asked over EVERY set the block serves (his H: the engine's
  // _workDose_ lays sets = H, work_s = K, rest_s = N), not over the sets left when the ▶ was tapped, so a set logged by
  // Log Set before the ▶ still counts against the pass. A pass is all H of H; the card says which, live, and Save keeps
  // `pass` beside the count for F39 (Sessions, and the level move at the next mint). GUARD: F38_LEVEL_PASS=false, held off
  // every phone until his A-id answers (REFUSALS row 27). Reversing line: F38_LEVEL_PASS = false.
  var F38_LEVEL_PASS = true;   // F38: SHIPPED on his A81 pass (11-13 13:38, REFUSALS row 27); reversing line: false @C48
  // F39 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: log reps made and the target time to Sessions. A pass moves the
  // level at the next mint, like any lift."). Save on the count card also queues ONE Sessions row for the block, through the
  // same logRows queue every set rides: flag `beat:<made>/<of>@<K>s`, plus ` pass` / ` no pass` when F38 judged it, on the
  // block's exercise and session with a blank set and blank actuals. It is a MARKER (the server's _MARKER_FLAG_PREFIXES and
  // MARKER_FLAG_PREFIXES below, pinned word for word by qa/harness/marker-flags.mjs): the sprints already landed as x1 at each
  // buzzer, so the count is a record beside them and no census counts it as a set. The level move reads it at the mint (the
  // engine half). GUARD: F39_BEAT_LOGS=false, held off every phone until his A-id answers (REFUSALS row 27), and the server
  // must know `beat:` first or D133 refuses the blank row. Reversing line: F39_BEAT_LOGS = false.
  var F39_BEAT_LOGS = true;   // 11-13 run 2: shipped; the engine's `beat:` is on the kid door @1503 (clasp pull read). @C48
  // F42 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: Bike shows total watts (mark x the athlete's BW); the athlete does
  // no math. A blank K counts as done, no pass."). (1) A Bike mark reads the engine's `watts` (his K x her Athletes BW cell, whole
  // watts: 1.43 W/lb x 155 lb is "222 W") on the goal line, the count card and the Sessions marker; no BW cell, no watts, and it
  // keeps W/lb. (2) A Run or Bike interval whose K is blank rides the same ▶; at the end the card asks nothing: every set is done,
  // and it says no pass (there is no mark to reach). Save queues the marker `beat:<N>/<N>@<s>s=nomark no pass`.
  function mmss(s) {   // D289: 600 -> "10:00", 180 -> "3:00"
    s = Math.round(Number(s) || 0);// @no
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  // F43 (Phil 2026-11-13, his FEATURE line, verbatim: "Every Work tile shows four fields: Goal, Work, Rest, Reps. Goal = time to
  // beat (sprints), yards (Run), watts (Bike)."). Every Work set (mode conditioning) reads one line of four labelled fields under its
  // name. GOAL: a sprint's time to beat (its work_s, June's Sprint 20yd "2.4 s"), a Run's K mark in whole yards, a Bike's K mark
  // in total watts (his K x her BW, the engine's `watts`; W/lb when she has no BW cell), else his distance cell, else "—".
  // WORK: a sprint's distance off its name ("20 yd"), an interval's or a duration's clock ("10:00"). REST: his rest as a clock.
  // REPS: his reps (H), "Max" on a max set. The PRESCRIBED and WORK lanes leave the row; the input and the buttons are untouched.
  var D305_COND_VIDEO = true;   // D305: a Work or Speed tile's name opens its clip, as a lift's does. Reversing line: false @C49
  function work4Fields(ex, t, oneEffortShape, distGoal) {
    var ws = Number(t.work_s) || 0, nm = String(ex.exercise || ''); // @A87
    var nameDist = /(\d+)\s*(yd|m)\b/i.exec(nm), sprint = oneEffortShape && !!nameDist; // @C70
    var oneTimed = oneEffortShape && ws > 0;   // D299: Agility 5-10-5's Goal is his 5.7 s too; Work is its distance or "—" @A87
    var goal = ((sprint || oneTimed) && ws > 0) ? (ws + ' s') // @C70
      : (distGoal || '—'); // @C49
    // D334 (Phil 2026-11-14, verbatim: "D302 prints "WORK —" on Agility 5-10-5. A87 has a value in all four fields."). A drill
    // named by its yard legs (Agility 5-10-5) carries its course as a sprint's name does: WORK reads the legs summed, 20 yd.
    var legs = /\b\d+(?:-\d+)+\b/.exec(nm);
    var course = legs ? legs[0].split('-').reduce(function (a, b) { return a + Number(b); }, 0) + ' yd' : ''; // @C70
    var work = sprint ? (nameDist[1] + ' ' + nameDist[2].toLowerCase()) // @C70
      : oneTimed ? (course || '—') // @C49
      : ws > 0 ? mmss(ws) : (Number(t.duration_s) > 0 ? mmss(t.duration_s) : '—'); // @C49
    var rest = Number(t.rest_s) > 0 ? mmss(t.rest_s) : '—'; // @C49
    var tr = t.target_reps, reps = isMaxVal(tr) ? 'Max' : ((tr != null && tr !== '') ? String(tr) : '—'); // @C49
    // D302 (Phil 2026-11-14, verbatim: "Agility tile states the dose four times: "PRESCRIBED 1x5.7s", WORK 5.7s, REPS 1, sets
    // 1-8. Show the A87 fields only."). A timed one-effort block (Agility 5-10-5 1x5.7s x8, Sprint 20yd 1x2.4s x8) is one card:
    // REPS is every rep in the block (8), and its later sets print no Next/Set line (roundSummary).
    if ((sprint || oneTimed) && Number(tr) === 1) {// @A87
      var blk = (ex.targets || ex.sets || []).filter(function (x) { return Number(x.work_s) > 0 && Number(x.target_reps) === 1; });// @C70
      if (blk.length > 1) reps = String(blk.length);// @C70
    }
    return [['Goal', goal], ['Work', work], ['Rest', rest], ['Reps', reps]];
  }
  function beatFlag(made, of, workS, judged, mark, nomark) {   // F41: a mark row reads `beat:2/2@600s=2339yd pass`; F42: `=nomark no pass`
    if (nomark) return 'beat:' + of + '/' + of + '@' + workS + 's=nomark no pass'; // @C68
    return 'beat:' + made + '/' + of + '@' + workS + 's' + (mark ? '=' + String(mark).replace(/\s+/g, '') : '') + (judged ? (made >= of && of > 0 ? ' pass' : ' no pass') : ''); // @C48
  }
  // A SWAP NEVER PASSES, FAILS OR MOVES THE RUN'S LEVEL (GRADER 12-30 16:07; C47, C48): a run is judged by its own full count, so one with a set on a swap, logged or still to do, is done and not judged: no count is asked, no beat line is saved. June's
  // 2 reps on Agility 3 Cone and 4 on Hex Bar Squat Jumps asked 'of 2' and saved a pass. The engine holds it too (small/Roll.gs beatOf). Reversing line: return false.
  function runCut(exName, cx) { return (ROW_REG[exName] || []).some(function (en) { return ((en.slot && en.slot.complex_name) || '') === cx && (en.ex._alt_of || setSays(en.slot, en.ex, en.t).as); }); } // @C48 @C47 @C69
  function blockSets(host, exName) {
    return [].slice.call(host.querySelectorAll('.ex-row.cond')).filter(function (r) { return r._f36 && r._f36.ex === exName; }).length; // @C48
  }
  // C48-WORK-TIME (GRADER 12-10 07:18 row 567; his Canon C48): EVERY TIMED WORK BLOCK ENDS IN ITS COUNT. The card was asked only
  // where the ▶ series ran to its last set, so a block finished by Log Set, or stopped part-way (June's Agility 3 Cone, 3 of 6,
  // 11-14), or whose card was never saved, left no marker in Sessions. On: (1) the block's last set logged with no series running
  // asks the card; (2) Finish asks it, once, for each timed work block with a set logged and no count saved. Same marker.
  // HIS WORDS FOR THE CARD (GRADER 12-10 11:02 row 574 item 2, replacing A146's): 'How many reps did you finish before the buzzer?',
  // no seconds in the question or the pass line, and the card starts at all reps at each of the three ends. A block she saves no
  // count for is not judged (his Canon C48; small/Work.gs levels). A147 PASS (Phil 12-10 12:11, GRADER row 575 item 1): on.
  // Reversing line: C48_BLOCK_END = false.
  var C48_BLOCK_END = true;// @C48
  function beatSaved(exName) {
    try { return !!JSON.parse(localStorage.getItem('bp_f37_beat') || '{}')[String(SESSION && SESSION.session_id) + '|' + exName]; } catch (e) { return false; } // @C49
  }
  function beatOwed() {   // timed work blocks on the screen with a set logged and no count saved
    var g = {}, order = [];
    [].slice.call((PARK ? PARK.root : document).querySelectorAll('.ex-row.cond')).forEach(function (r) { if (!r._f36) return; // @C49
      var k = r._f36.ex; if (!g[k]) { g[k] = { f: r._f36, of: 0, done: 0 }; order.push(k); } g[k].of++; if (r.classList.contains('done')) g[k].done++; }); // @C49
    return order.map(function (k) { return g[k]; }).filter(function (b) { return b.done > 0 && !b.f.alt && !runCut(b.f.ex, b.f.cx) && !beatSaved(b.f.ex); });// @C48 @C47
  }
  function beatAskOwed(owed, then) {   // one card after another, then on
    var b = owed.shift(); if (!b) { then(); return; }// @A147
    beatCount(b.f.ex, b.of, b.f.work, b.f.cx, b.f.mark, b.f.nomark, function () { beatAskOwed(owed, then); });
  }
  // BEAT-BLANK (Grader row 875 (3), PHIL 18:44 12-21; his Canon C48 'The count of reps finished before the buzzer starts blank, and
  // does not save until the athlete gives it', C68 'a beat is a mark too'). The card opened at n = of, so one tap on Save read
  // 'Level pass: every rep beat the buzzer' and saved beat:N/N pass for a kid who entered nothing: a false pass. On: the count
  // opens blank ('- of 8'), no verdict prints and Save is disabled (and refuses with a plain line) until she sets a number; −
  // from blank sets all of them, + from blank sets 0; 0 is an answer (saved, no pass). The mark rows (F41 'How many reached ..')
  // the same. A blank-K block (F42 nomark) asks no number and is unchanged. The timed set itself is unchanged.
  // Reversing line: BEAT_BLANK_ON = false (today's card, byte for byte).
  var BEAT_BLANK_ON = true;   // row 875 (3); reversing line: false @C48 @C68
  function beatCount(exName, of, workS, cx, mark, nomark, then) {
    if (PARK) { PARK.owed = function () { beatCount(exName, of, workS, cx, mark, nomark, then); }; return; }   // row 944 find 4: asked when she is back on her workout, never over another tab @C48 @C49
    var old = document.querySelector('.beat-card'); if (old) old.remove(); // @no
    var askedSid = SESSION ? SESSION.session_id : null;   // the session this card is asked for @C48
    var blank = BEAT_BLANK_ON && !nomark;   // the count starts blank until she gives it @C48 @C68
    var n = blank ? null : of, card = el('div', 'beat-card'), bz = C48_BLOCK_END;   // row 574: the buzzer's words, no seconds @A147
    card.appendChild(el('div', 'beat-line', nomark ? ('All ' + of + ' done') : mark ? ('How many reached ' + mark + '?') : bz ? 'How many reps did you finish before the buzzer?' : ('How many beat ' + workS + ' s?')));   // F41: a mark row asks for the mark; F42: a blank K asks nothing @A147
    var st = el('div', 'stepper beat-step'), minus = el('button', 'step', '−'), val = el('span', 'val', (n == null ? '-' : String(n)) + ' of ' + of), plus = el('button', 'step', '+'); // @C48
    minus.type = plus.type = 'button';
    var verdict = F38_LEVEL_PASS ? el('div', 'beat-verdict') : null; // @C48
    var save = el('button', 'beat-save', 'Save'); save.type = 'button';
    function show() { if (n == null) { val.textContent = '- of ' + of; minus.disabled = plus.disabled = !(of > 0); save.disabled = true; // blank: no number, no verdict, no Save @C48 @C68
        if (verdict) { verdict.className = 'beat-verdict'; verdict.textContent = ''; } return; } // @C48
      save.disabled = false; // @C48
      val.textContent = n + ' of ' + of; minus.disabled = n <= 0; plus.disabled = n >= of; // @A147
      if (verdict && !nomark) { var ok = n >= of && of > 0; verdict.className = 'beat-verdict ' + (ok ? 'pass' : 'nopass'); // @C48
        verdict.textContent = mark ? (ok ? 'Level pass: every rep reached ' + mark : 'No pass: all ' + of + ' must reach ' + mark) // @C49
          : (ok ? 'Level pass: every rep beat the buzzer' : 'No pass: all ' + of + ' must beat the buzzer'); } } // @A147
    minus.addEventListener('click', function () { if (n == null) { n = of; show(); } else if (n > 0) { n--; show(); } }); // from blank: all of them @C48
    plus.addEventListener('click', function () { if (n == null) { n = 0; show(); } else if (n < of) { n++; show(); } }); // from blank: 0, an answer @C48
    st.appendChild(minus); st.appendChild(val); st.appendChild(plus); if (!nomark) card.appendChild(st);// @C49
    if (nomark) verdict = el('div', 'beat-verdict nopass', 'No pass: no mark is set for this level');   // F42: done, no pass @C49
    if (verdict) card.appendChild(verdict);// @no
    save.addEventListener('click', function () {
      if (n == null) { if (verdict) { verdict.className = 'beat-verdict nopass'; verdict.textContent = 'Set how many first: tap − or +'; } return; } // nothing saves until she gives it @C48 @C68
      if (!SESSION || SESSION.session_id !== askedSid) { card.remove(); return; }   // the session it was asked for is no longer open: nothing saves, nothing is said, no Finish is tapped @C48
      try {
        var all = JSON.parse(localStorage.getItem('bp_f37_beat') || '{}'); // @machine:save
        all[String(SESSION && SESSION.session_id) + '|' + exName] = { made: n, of: of, work_s: workS, at: new Date().toISOString() }; // @machine:save
        if (mark) all[String(SESSION && SESSION.session_id) + '|' + exName].mark = mark; // @machine:save
        if (F38_LEVEL_PASS || nomark) all[String(SESSION && SESSION.session_id) + '|' + exName].pass = !nomark && n >= of && of > 0; // @C48
        if (nomark) all[String(SESSION && SESSION.session_id) + '|' + exName].nomark = true; // @machine:save
        localStorage.setItem('bp_f37_beat', JSON.stringify(all));
      } catch (e) {}
      if (F39_BEAT_LOGS) {   // F39: the block's count reaches Sessions as one marker row, on the set queue @machine:save
        var bSid = SESSION ? SESSION.session_id : ''; // @machine:save
        if (!bSid) { try { bSid = sessionStorage.getItem('bp_open_session') || ''; } catch (eB) {} } // @machine:save
        if (bSid) logRows([{ log_id: uuid(), session_id: bSid, complex_name: cx || '', exercise: exName, set_no: '', side: '', // @machine:save
          target_load: '', target_reps: '', actual_load: '', actual_reps: '', flag: beatFlag(n, of, workS, F38_LEVEL_PASS, mark, nomark), variant_name: '' }]);
      }
      card.remove(); miniToast(nomark ? (of + ' of ' + of + ' done') : (n + ' of ' + of + (mark ? ' reached ' + mark : bz ? ' beat the buzzer' : ' beat ' + workS + ' s'))); // @C49
      if (then) then();// @no
    });
    card.appendChild(save);
    show(); document.body.appendChild(card);
  }
  function conditioningRow(slot, ex, t, timer) {
    // Same two lines and the same four columns as a lifting row (rule 6). Running's actual is the
    // DISTANCE, its secondary is the time — so it lands in column b under every other lift's weight.
    var row = el('div', 'ex-row cond');
    var saysC = setSays(slot, ex, t), sentN = saysC.rec && saysC.rec.reps !== '' && saysC.rec.reps != null ? Number(saysC.rec.reps) : typeof saysC.mine === 'string' ? Number(saysC.mine) : null;   // each set under its own name, as a lifting row @C69; sentN: the reps logged, the server's line or, still on its way, this phone's own @C67 @C43
    var l1 = el('div', 'l1');
    // D305 (Phil 2026-11-14, verbatim: "P0 June's Work day shows no video on any warm-up or Work tile. Exercise Videos
    // holds them. Link every tile today."): this row drew its name as a bare span, so every Work tile and, under
    // R1716, every Speed warm-up lost the clip the engine already serves. Same name as exerciseRow's: a tappable
    // `.ex-name.has-video` when there IS a clip, the plain name when there is none. Reversing line: D305_COND_VIDEO = false.
    if (D305_COND_VIDEO && ex.video_url) {// @C49
      var nmV = el('button', 'ex-name has-video', exLabel(ex, saysC.todo, saysC.nm)); nmV.type = 'button';
      nmV.addEventListener('click', function () { openVideo(ex.video_url); });
      l1.appendChild(nmV);
    } else {
      l1.appendChild(el('span', 'ex-name', exLabel(ex, saysC.todo, saysC.nm)));
    }
    // A conditioning row is swappable too — Depth Jump had no swap icon at all (Phil 2026-07-27:
    // "Depth jump has no swap option ... every exercise needs that swap icon"). The row registers below
    // so a swap replaces every set of it, exactly like a lifting row (QA-05).
    var sw = el('button', 'swapbtn'); sw.type = 'button'; sw.innerHTML = '⇄'; // @C49
    sw.title = 'Change exercise';
    sw.addEventListener('click', function () { toggleSwap(row, ex); });
    l1.appendChild(sw);
    var hb = el('button', 'histbtn'); hb.type = 'button'; hb.innerHTML = '🕐';   // "what did I do last time" (#history) @C49
    hb.title = 'History — what you did last time';
    hb.addEventListener('click', function () { toggleHistory(row, ex); });
    l1.appendChild(hb);
    row.appendChild(l1);
    noteUnder(row, ex, isMaxVal(t.target_reps));// @C49
    // R1708: a DISTANCE prescription says the distance. Without this the label fell through to the
    // rep branch and read "1 reps" over a distance box — the two halves of one row contradicting each
    // other, and neither of them Phil's number. His cell says 20yd, so the goal line says 20 yd.
    var distGoal = (t.distance_goal != null && t.distance_goal !== '')
      ? (t.distance_goal + ' ' + (t.distance_unit || 'yd')) : ''; // @C70
    // F40 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: Bike and Run rows read their mark from Level Standards K: yards
    // for Run, watts per lb of BW for Bike."). A Run or Bike set read "1×600s" (the interval's seconds, already on the work lane);
    // its goal is now his K mark, "2370 yd" or "1.65 W/lb" (the engine's `mark`, D278). Bike's total watts are F42.
    var scheme = distGoal ? distGoal// @A49
      : (t.duration_s ? (Math.round(t.duration_s / 60) + ' min') // @C49
      : ((t.target_reps || 1) + (t.work_s ? ('×' + t.work_s + 's') : ' reps'))); // @C70
    var dist = { v: '' }, repsOut = { v: '' };
    var l2 = el('div', 'l2');
    // Only a DISTANCE prescription gets a distance box. Depth Jump ("4x") and Overhead Slam ("6x")
    // are rep counts — drawing a distance field for them asked the athlete for a number that does
    // not exist. Phil: "no distance, just reps you put in for overhead slam or depth jump."
    var wantsDist = !!t.wants_distance;// @A49
    // A PURE REP COUNT gets the same control as a stability row. Phil 2026-07-22: "The depth jump
    // overhead slam showed prescribed reps, and the reps box was really wide. There should just be one
    // box for reps, just like the stability exercises, like band pull apart or band walks. Just make
    // it the same way."
    //
    // A free-text number input was both wider and a different interaction from every other rep on the
    // screen, and it duplicated the number: "prescribed 4 reps" sat next to an empty box whose
    // placeholder was also 4. One stepper, pre-filled with the prescription, is the whole row — you
    // tap it to confirm 4, or +/- to say what you actually did (rule 2b, same as every other row).
    var isPureReps = !wantsDist && !t.duration_s && !t.work_s;// @C49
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
    var exNm = String(ex.exercise || ''); // @no
    var swapRun = !!ex._alt_of && ex.mode === 'conditioning' && Number(t.work_s) > 0 && !wantsDist && !t.duration_s, loaded = SWAP_RUN_BOX && swapRun && !!ex.wants_load; // the swap of a timed run, on its clock (runClock); loaded: his weighted cell says Y, so the card keeps its weight box @C55 @C64
    var oneEffortShape = !swapRun && (isPureReps || (!wantsDist && !t.duration_s && t.work_s > 0 && (/\d\s*(yd|m)\b/i.test(exNm) // @C70
      || (!/^(Run|Bike)\b/i.test(exNm) // @A87
          && !/\d\s*:\s*\d|\d\s*(s|sec|min)\b/i.test(exNm))))); // @C70
    var oneEffort = F2_ONE_EFFORT && oneEffortShape && ex.mode === 'conditioning' && Number(t.target_reps) === 1; // @C68
    var wt = { load: loaded && t.target_load !== '' && t.target_load != null ? t.target_load : '' }, wtSent = null, wtTook = wt.load, wtStep = null; // @C69
    var wtSay = function () { return Number(wt.load) > 0 ? Number(wt.load) : ''; }; // blank stays blank, a 0 is never saved @C60
    if (loaded && !saysC.todo) { var wtOwn = COMMIT_SIG[doneKey(SESSION && SESSION.session_id, slot, saysC.as || ex.exercise, t.set_no)]; wt.load = wtTook = saysC.rec ? saysC.rec.load : String(wtOwn == null ? '' : wtOwn).split('|')[0]; wt.load = wtTook = wtSay(); wtSent = String(wt.load); } // @C67 a set logged shows its own weight, or none
    if (loaded) { // @C64
      wtStep = stepper(wt, 'load', 2.5, '', '', function () { syncRound(row.closest('.round')); }, null, true, false, function () { return plateStep(ex); }); // @C49 @C62
      l2.appendChild(lane('c-actual', ex.per_hand ? 'lb per hand' : 'lb', wtStep)); // @C64 @C62
    } else if (oneEffort) {// @C49
      l2.appendChild(lane('c-goal', 'prescribed', el('span', 'cv goal-v', '×1'))); // @C49
      l2.appendChild(lane('c-actual', t.rest_s ? 'rest' : '', t.rest_s ? el('span', 'cv', t.rest_s + ' s') : null)); // @C49
    } else if (isPureReps) {// @C49
      var tr = t.target_reps;
      // MAX reps (#29): the goal is literally "Max", and the input PRE-FILLS with one more than the
      // athlete did last time (best logged reps + 1), or 0 if they have never done it — so a teenager
      // sees a concrete number to beat, not the word "max" they have to interpret and tap.
      var isMaxLift = isMaxVal(tr);
      var lastReps = Number(ex.best_reps) || 0;// @C49
      var repState = { reps: isMaxLift ? (lastReps ? lastReps + 1 : 0)// @C49
                                       : ((tr != null && tr !== '') ? Number(tr) : '') }; // @C68
      // C67 'A logged set always shows what the athlete logged': a jump or throw read back from its saved line stands done at the reps logged, as a lift does; its count changed is saved again by Update (C43 'a correction is a new line').
      if (sentN != null) { repState.reps = sentN; repsOut.v = sentN; } // @C67
      var st = stepper(repState, 'reps', 1, '', 'unconfirmed', // @C49
        // R1297: TYPING IS TOUCHING. The round's Log button was armed only by the stepper's own click
        // listener below; a thumb that taps the field and types a number fires click too, but a typed
        // correction that never re-taps (dictation, a paste, a second digit after a redraw) would have
        // left the row unconfirmed and the button naming a row the athlete had just answered.
        function () { repsOut.v = repState.reps; if (row) { row._confirmed = true; syncRound(row.closest('.round')); } }, // @C49
        (ex.best_reps || t.target_reps), true, true);   // tap-to-type, whole reps @C49
      l2.appendChild(lane('c-goal', '', isMaxLift ? el('span', 'goal-max', 'Max') : null)); // @C49
      l2.appendChild(lane('c-actual', 'reps', st));
    } else {
    var di = el('input', wantsDist ? 'dist-in' : 'reps-in'); di.type = 'number'; // @A49
    // R1708: the prescribed distance is the box's own placeholder when there is one — same as every
    // rep box on the screen, which shows the number you are being asked for rather than a dash.
    di.placeholder = wantsDist ? (distGoal ? String(t.distance_goal) : '—') : String(t.target_reps || ''); // @C49
    di.inputMode = wantsDist ? 'decimal' : 'numeric'; // @C49
    di.addEventListener('input', function () { if (wantsDist) dist.v = di.value; else repsOut.v = di.value; }); // @machine:save
    if (!wantsDist && sentN > 0 && sentN !== Number(t.target_reps)) di.value = repsOut.v = sentN; // @C67
    l2.appendChild(lane('c-goal', 'prescribed', el('span', 'cv goal-v', scheme))); // @C49
    l2.appendChild(lane('c-actual', wantsDist ? 'distance' : (ex.mode === 'conditioning' ? 'reps done' : 'reps'), di));   // F43: REPS is his field above @C49
    }
    var secLane = lane('c-second', oneEffort ? '' : (t.duration_s ? 'time' : (t.work_s ? 'work' : '')), // @C49
      oneEffort ? null : (t.duration_s ? el('span', 'cv', Math.round(t.duration_s / 60) + ' min') // @C49
        : (t.work_s ? el('span', 'cv', t.work_s + 's') : null))); // @C49
    l2.appendChild(secLane);
    if (ex.mode === 'conditioning') {   // F43: GOAL · WORK · REST · REPS under the name; the l2 lanes keep only the input @C49
      var f4 = work4Fields(ex, t, oneEffortShape, distGoal), w4 = el('div', 'work4');
      f4.forEach(function (f) { var c = el('div', 'w4-cell w4-' + f[0].toLowerCase()); c.appendChild(el('span', 'lane-l', f[0])); c.appendChild(el('span', 'cv', f[1])); w4.appendChild(c); });
      row.appendChild(w4);
      row.classList.add('work4-row');
      if (oneEffort) row.classList.add('w4-noinput');   // one effort: nothing to type, the round's Log button logs it @C49
    }
    row.appendChild(l2);
    // F36 (Phil 2026-11-12, his FEATURE line): a timed one-effort Work set (June's Sprint 20yd at his Level Standards K 2.4 s)
    // keeps the A75 tile and gains a ▶: one tap runs his hold-tile lead-in, go, the buzzer at his time, logs the set, counts his
    // rest, and repeats through every set of the block, hands-free. Log Set still logs a set with no clock.
    // F41 (Phil 2026-11-12, his FEATURE line, verbatim: "Same tile: on those rows the buzzer ends the interval in the name; a rep
    // counts if the athlete reached the mark by then."). A Run or Bike set carrying his K mark (F40's `mark`) rides the same ▶:
    // the buzzer sounds at the interval in the name (the engine lays work_s from it: Run 10:3min is 600 s, Bike 60:60s 60 s), the
    // set logs with that time, his rest runs, and the count card asks how many reached the mark. A row with no mark keeps Start.
    // It rides F36's series and F37's card, so it moves nothing until those flags are on too.
    // F42: a Run or Bike interval with his K blank rides the same ▶ and is done with no pass.
    var noMark = swapRun || !oneEffort && !wantsDist && !t.duration_s && Number(t.work_s) > 0 // @C48
      && ex.mode === 'conditioning' && /^(Run|Bike)\b/i.test(String(ex.exercise || '')); // @A84
    var markRow = noMark;// @A84
    var timedWork = (oneEffort || markRow) && Number(t.work_s) > 0;// @A79 @A84
    // D303 (Phil 2026-11-14, verbatim: "No editable Reps or Reps Done box on a timed Work tile. One tap runs every rep; one end card
    // asks how many made it."). A Run/Bike row on the ▶ (F41/F42) drew F43's "reps done" box beside the ▶; the ▶ runs every set
    // and F37's card asks how many reached his mark, so the row takes no number.
    if (timedWork && markRow && !loaded) row.classList.add('w4-noinput');   // D303: the ▶ and the end card are the whole tile @C49
    var check = el('button', 'check cond-go' + (timedWork ? ' dur' : ''), timedWork ? '▶' : ((t.work_s && !oneEffort) ? 'Start' : (t.duration_s ? ('Start ' + Math.round(t.duration_s / 60) + 'm') : '✓'))); check.type = 'button'; // @C49
    if (timedWork) row._f36 = { work: Number(t.work_s), rest: Number(t.rest_s) || 0, set: Number(t.set_no) || 0, check: check, ex: ex.exercise, cx: (slot && slot.complex_name) || '', one: oneEffort, alt: swapRun, // @C49
      mark: '', nomark: noMark, // @A84
      commit: markRow ? function () { if (!row.classList.contains('done')) logIt(Number(t.work_s)); } : null };   // F41: logs the interval's time; the round's Log button is untouched @C68
    if (swapRun) {   // Log Set logs it with no clock too, as the run's own card does; a weight changed on a set logged is saved again by Update @C68 @C43
      row._edited = function () { return loaded && wtSent != null && wtSay() !== '' && String(wtSay()) !== wtSent; }; // @C43 a box cleared, or a 0, changes nothing, as on a lift
      row._commit = function () { if (row.classList.contains('done') && !row._edited()) { if (loaded && wtSent != null) { wt.load = wtSent; wtStep._draw(); } return; } logIt(Number(t.work_s)); }; // @machine:save @C68 @C67 the box shows the weight that stands
      row._isDur = false; row._confirmed = true; // @C68
      row._sum = function () { return { name: (ex.athlete_name || ex.display_name || ex.exercise), val: (Number(wt.load) > 0 ? wt.load + ' lb · ' : '') + t.work_s + ' s' }; }; // @C49 @C67
      if (loaded) { row._ntKey = 'swap|' + String(ex.variant_name || ex.exercise).trim().toLowerCase(); row._ntSet = Number(t.set_no); // the next set opens at the weight just logged @C61
        row._ntTake = function (v) { if (row.classList.contains('done') || wtStep.classList.contains('confirmed') || (Number(wt.load) > 0 && Number(wt.load) !== Number(wtTook))) return; wt.load = wtTook = v; wtStep._draw(); }; // @C61 @C69
        row._ntLoad = function () { return row.classList.contains('done') && Number(wt.load) > 0 ? Number(wt.load) : 0; }; row._ntNone = function () { return !(Number(wtSent) > 0); }; } // @C61 _ntNone: logged with no weight
    } else if (oneEffort) {   // no number to pass through (rule 2b), so the row is confirmed as drawn @C49
      row._commit = function () { if (!row.classList.contains('done')) logIt(0); }; // @machine:save
      row._isDur = false; row._confirmed = true;// @C68
      row._sum = function () { return { name: (ex.athlete_name || ex.display_name || ex.exercise), val: '×1' }; }; // @C49
    } else if (isPureReps) {// @C49
      // Phil: "it still doesn't let me save the set like on the others. When you tap the boxes, it
      // puts log set." A pure rep count has no timer to start, so it is an ordinary row — the round's
      // one Log button should record it along with everything else in that round (rule 2b). Timed and
      // interval rows keep their own Start control, because there the timer IS the exercise.
      var sentReps = sentN; row._edited = function () { return sentReps != null && Number(repState.reps) !== Number(sentReps); }; // @C43
      row._commit = function () { if (row.classList.contains('done') && !row._edited()) return; logIt(0); if (row.classList.contains('done')) sentReps = repState.reps; }; // @machine:save
      row._isDur = false;
      st.addEventListener('click', function () { row._confirmed = true; syncRound(row.closest('.round')); });
      row._sum = function () {
        var v = repState.reps;
        return { name: (ex.athlete_name || ex.display_name || ex.exercise), val: (v === '' || v == null ? '—' : v) + ' reps' }; // @C49
      };
    }
    // F31 (2026-11-09 run 2; F2 remainder, rebuilt from 20f4f601e after A67 no): A DISTANCE ROW HAS NO CONTROL. The row's ✓ is
    // hidden (`.ex-row .check:not(.dur)`, R1111) and only a pure reps row hands the round a `_commit`, so a Speed seat in yards
    // draws no Log button. A67 was refused because no board held one; an athlete's Fri 11/13 and Sat 11/14 boards now hold four
    // (Linear Hops 10 yd, A Skips 10 yd, Lateral Hops 5 yd, Crossover Skips 10 yd). The round's one Log button takes the row, and
    // an untouched box logs his prescribed yards (a blank distance would be refused at write, D133); a number she types wins.
    // GUARD: F31_DIST_LOGS=false, held off every phone until his A-id answers (REFUSALS row 27).
    // BP_FLAGS=F31_DIST_LOGS=true arms it for qa/journeys/f2-speedlog.mjs. Reversing line: F31_DIST_LOGS = false.
    if (F31_DIST_LOGS && wantsDist && !t.duration_s && !t.work_s) {// @C49
      // the yards this phone sent for the set (null: not logged; '': logged by another phone or an earlier launch, so not known here and none are named). A number
      // typed over them is a correction, saved by Update as a reps row's is; an unchanged one writes nothing @C67 @C43
      var sentYd = saysC.todo ? null : typeof saysC.mine === 'string' ? saysC.mine : '', yards = function () { return String(dist.v || (sentYd === '' ? '' : t.distance_goal) || ''); }; // @C67
      if (sentYd === '') di.placeholder = '—'; else if (sentYd && sentYd !== yards()) dist.v = di.value = sentYd; // @C67
      row._edited = function () { return sentYd != null && yards() !== sentYd; }; // @C43
      row._commit = function () { if (row.classList.contains('done') && !row._edited()) return; logIt(0); if (row.classList.contains('done')) sentYd = yards(); }; // @machine:save
      row._isDur = false; row._needs = 'distance'; row._confirmed = false; row._blocks = false; // @C68
      row._sum = function () {
        return { name: (ex.athlete_name || ex.display_name || ex.exercise), val: sentYd === '' && !dist.v ? '' : (yards() || '—') + ' ' + (t.distance_unit || 'yd') }; // @C49
      };
      di.addEventListener('input', function () { row._confirmed = true; syncRound(row.closest('.round')); });
    }
    function workOf(dur, dur2) {   // what this row's set would carry: the reps, time and distance logIt writes @C68
      // log the reps the athlete actually did (falling back to the prescription), and a distance ONLY
      // when the prescription was a distance
      var rawReps = (!wantsDist && repsOut.v !== '' && repsOut.v != null) ? repsOut.v : t.target_reps; // @C68
      // Never log the word. An untouched "max" means the athlete did not tell us the count, so the
      // reps go blank rather than as a string no report can read.
      // R1708: a distance-prescribed row logs NO reps. `Number('')` is 0, so without this the swap
      // would have written a 0-rep set beside the distance — a row no report can read as anything.
      // Keyed on distance_goal, a key only the R1708 swap path sets, so no existing row moves.
      var doneReps = (t.distance_goal != null && t.distance_goal !== '') ? '' // @C68
        : (isMaxVal(rawReps) || swapRun ? '' : Number(rawReps)); // @C49 @C68 a timed swap is its seconds
      return { actual_reps: doneReps, duration_s: dur || '', distance: wantsDist ? (dist.v || (F31_DIST_LOGS ? t.distance_goal : '') || '') : '', // @C68
        duration_s2: (dur2 != null && dur2 > 0) ? dur2 : '' }; // @C68
    }
    row._workless = function () { return !setHasWork(workOf(swapRun ? Number(t.work_s) : 0)); };   // R665 5a: the round's Log asks this before it ticks @C68
    function logIt(dur) {
      if (row.classList.contains('skipped')) { skipPass(row, check); return; } // @C68 @C45
      var w = workOf(dur, arguments.length > 1 ? arguments[1] : null);// @C68
      if (!setHasWork(w)) { askForWork(row); return; }   // R665 5a (C68): no ✓, no queue; the row stays open and asks her number @C68
      var as = saysC.as, nmL = as || ex.exercise, l = mkLog(slot, nmL, as ? { set_no: t.set_no, target_load: '', target_reps: '' } : t, { load: loaded ? wtSay() : '', reps: w.actual_reps }, as ? String(saysC.rec.variant || '') : ex.variant_name);   // a set logged on another movement is corrected under that one, never the card's @C69 @C43
      if (!l) return;                         // athlete left the workout mid-interval; nothing to log @machine:save
      l.duration_s = w.duration_s; l.distance = w.distance; // @C68
      if (swapRun) { var kSw = doneKey(SESSION && SESSION.session_id, slot, nmL, t.set_no); COMMIT_SIG[kSw] = (loaded ? wtSay() : '') + '||' + w.duration_s; SIG_VAR[kSw] = [String(ex.variant_name || '').trim(), rowSides(slot, ex, ex.exercise, ex.each_side) ? 1 : 0]; saveCommitSig(); } // its seconds on this phone, as a timed set's: a finish with no signal counts it @C67 @C43
      if (loaded) { var fixW = row.classList.contains('done'); wtSent = String(wtSay()); if (Number(wt.load) > 0) ntCarry(row, row._ntKey, Number(t.set_no), Number(wt.load), fixW); } // @C61 @C43
      if (w.duration_s2 !== '') l.duration_s2 = w.duration_s2;// @C68
      LOCAL_DONE[doneKey(SESSION && SESSION.session_id, slot, nmL, t.set_no)] = String(w.distance || w.actual_reps || '') || true;   // its number: a redraw shows it before the server's line, which never holds the yards @C67 @C43
      logRows(splitSides(l, as ? !!(ex.logged || {})[t.set_no + '|L'] : rowSides(slot, ex, ex.exercise, ex.each_side)), (ex._alt_of || ex).exercise); row.classList.add('done'); check.classList.add('done'); check.textContent = '✓';   // @C43 @C45
      // COLLAPSE. refocus() is what recomputes a round and folds it away once every row in it is done,
      // and the lifting commit() has always called it — this one never did. So a complex collapsed and
      // a warm-up containing a carry or a Depth Jump did not, which is exactly the split Phil saw:
      // "complex 3 and complex 2 collapsed, it just didn't do that for the warm-up sets."
      refocus();// @C49
      if (swapRun) defaultAltAfterSet(slot, ex, ex);   // F24, as after any set of an alternate @A73
      if (C48_BLOCK_END && row._f36 && !HOLDS_RUNNING) {   // C48-WORK-TIME: the block's last set, logged with no series running, asks its count @A147
        var owedB = beatOwed().filter(function (b) { return b.f.ex === ex.exercise && b.done >= b.of; });// @C48
        if (owedB.length) beatAskOwed(owedB, function () {});// @A147
      }
    }
    check.addEventListener('click', function () {
      if (check.classList.contains('done') || check.disabled) return; // @no
      if (check.classList.contains('holding')) return;   // same orphan-timer guard as the lifting row @no
      if (check._side2arm) return;                     // armed for side 2 (each-side carry) @no
      if (timedWork) { startTimedWork(row); return; }   // F36 @C49
      // COND_LEAD_IN_ON (laneC ATTACK 3; KID SCREEN: the ▶ counts his hold lead-in cell down with 'Get set'/'Go', as the hold tile
      // does, so it waits for his 390px pass, C49): a conditioning interval or duration row gets the timed card's lead-in, and with
      // it C55's spoken 3-2-1-go. Off: the row starts on the tap, as today. Reversing line: false.
      var lead = function (go) { if (COND_LEAD_IN_ON) holdLeadIn(check, go); else go(); }; // @C55
      if (t.work_s && !oneEffort) lead(function () { startIntervals(check, t.target_reps || 1, t.work_s, t.rest_s || 0, logIt); });// @C49
      else if (t.duration_s) {// @C49
        if (ex.each_side) {// @C49
          lead(function () { startHold(check, t.duration_s, function (h1) {
            miniToast('Side 1 done — ▶ other side');
            check.textContent = '▶2'; check._side2arm = true;
            var second = function (ev) {
              ev.stopPropagation();
              if (check.classList.contains('holding') || check.classList.contains('done')) return; // @no
              check._side2arm = false; check.removeEventListener('click', second);
              lead(function () { startHold(check, t.duration_s, function (h2) { logIt(h1, h2); }); });
            };
            check.addEventListener('click', second);
          }); });
        } else lead(function () { startHold(check, t.duration_s, function (h1) { logIt(h1); }); });// @C68
      }
    });
    l1.appendChild(check);   // same as a lifting row: the action rides with the name
    // A set already logged (the server's row, or this phone's own, sent or still queued) reads done after a redraw, of every kind, as a lift's
    // does: Start Complex goes on from the first set not done, and no set is asked for twice @C43 @C55
    if (!saysC.todo) { row.classList.add('done'); check.classList.add('done'); check.textContent = '✓'; } // @C43
    regRow({ row: row, slot: slot, ex: ex._saved_on || ex, t: ex._saved_on ? ex._alt_t : t, timer: timer, isASide: false });   // so a swap reaches it (QA-05); _saved_on: runSaved @C69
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
  var F61_NO_TARGET = true;// @C61
  function ntCarry(row, exName, setNo, v, fixing) {
    var card = row.closest ? row.closest('.slot') : null; if (!card) return; // @no
    if (fixing && [].slice.call(card.querySelectorAll('.ex-row')).some(function (r) { return r._ntKey === exName && r._ntSet > setNo && r.classList.contains('done') && !(r._ntNone && r._ntNone()); })) return; // @C43 'A correction ... is never the newest set': a later set logged is the weight just logged; one the buzzer logged with no weight is none (_ntNone) @C61
    [].slice.call(card.querySelectorAll('.ex-row')).forEach(function (r) { if (r !== row && r._ntKey === exName && r._ntSet > setNo && r._ntTake) r._ntTake(v); }); // @A130
  }
  // A HOLD (C68): a set served with seconds: a timed set (duration_s: his Stability Standards "sec" rows, the carries) or a hold rung (hold_s: the seconds in his
  // variant names, C70). asked: the reps its card asks (a carry asks none: 1); reps: whether the card asks reps. Read only behind STAB_SIMPLE_ON (below): off, no row is a hold.
  function holdMade(ex, t) {
    if (!STAB_SIMPLE_ON || !t || t.kind === 'warmup') return null; // @C68
    var asked = Number(t.target_reps), secs = Number(t.duration_s) > 0 ? Number(t.duration_s) : (Number(t.hold_s) > 0 ? Number(t.hold_s) : 0);// @C68
    if (!(secs > 0)) return null;// @C68
    return { asked: asked > 0 ? Math.round(asked) : 1, secs: secs, reps: asked > 0 };// @C68
  }
  // STAB-SIMPLE (GRADER 12-21 18:43 row 873, Phil 18:41; replaces A162's made box). (1) C40 'A stability exercise's card shows no level goal: the athlete logs
  // what the athlete can do': a stability card (served mode 'stab-rung', a swap of one, or a searched swap the engine doses as one) draws no level goal; a
  // strength card keeps it; the load and reps stay as laid. (2) C68 'A hold's card ... asks how many reps were held for the full time; the answer is blank until
  // the athlete gives it, and the set does not log without it': a hold's row carries, beside its lb (or its seconds), ONE answer, none picked (GRADER 19:18, Phil:
  // 'can't we just say made both sides, check mark in green that you click, or X in red?'): one rep asks 'HELD 30 SEC (ON BOTH SIDES)?' with a green ✓ and a red ✗,
  // a miss on either side is the ✗; more reps ask 'HOW MANY 10-SEC HOLDS DID YOU MAKE (PER SIDE)?' with 0 to the card's count. The seconds named are the card's own.
  // An each-side hold's answer is both sides' (no L and R rows). Log Set with no answer saves nothing of that hold and marks its row (its partners' sets save). The timer's buzzer records the
  // seconds held and waits for her answer (no set logs itself). Made it saves the seconds held (the clock's, else the card's); a 0 is a miss (no second).
  // KID SCREEN (C49): shots under qa/for-phil/P3-1222/. Reversing line: false.
  var STAB_SIMPLE_ON = true;// @C40 @C68
  // ZERO IS A MISS ON A STRENGTH CARD (GRADER 12-22 09:06 row 918 (3); C68 'A set the athlete logs as 0 means the athlete could not do it: it is saved as a miss, never a
  // last load, a best or a proof of a level'). On: a work set of a reps card (no hold, no timed set, no warm-up) whose reps box SHE set to 0 (typed 0, or stepped down to
  // it) is saved by the round's Log through commit()'s one miss door, the hold's (isMiss: reps 0, the engine flags it 'miss', small/Save.gs miss); its box reads 0, its
  // done mark is the hold's red ✗ in the row's own check, its summary line says missed. A BLANK box, or a 0 she never set herself (a max card opening at 0, a minus tap
  // there that leaves 0), is still no set: the row asks her number as today (R665 5a). Only the WRITING of a miss rides this flag (GRADER 12-22 10:08 row 921): a miss
  // line the engine serves reads as a miss with it off too (red ✗, 0, 'missed'; its round's Update never refused, nothing written for it). Off: no strength miss is
  // written, and every screen with no strength miss line saved is the screen before. KID SCREEN (C49): qa/for-phil/A169-zero-miss-390.png. Reversing line: set it false.
  var PAIR_LINES_ON = false; // @C68 @C49 EACH-SIDE PAIR, the pixel only (GRADER 12-22 row 925 (2)): true = the round's summary of a set served one side made, one side missed reads a line a side ('Left · …', 'Right · …'); false = it reads the one line it reads today. Off until its 390px shot is passed (C49). What protects her saved lines (Update untouched writes nothing, a correction writes its side's line only: C43) carries no flag. Reversing line: this var set false.
  var ZERO_MISS_ON = true;// @C68 A169 pass (Phil 12-22 09:48, GRADER row 920): ON. Reversing line: this var set false.
  // the hold's answer buttons: one line per side ('' for a one-side hold), each its own pick; picked[i] null = none picked @C68
  // THE ONE READER OF 'this logged line is a miss' (C68 'A set the athlete logs as 0 ... is saved as a miss, never a last load'; attack 12-22 find 1): the server's
  // line of a reopened card ({ reps: 0, miss: true }) and this phone's own record of the set (reps 0) are read here, by both readers of 'the weight just logged'.
  function missLine(reps, flagged) { return STAB_SIMPLE_ON && (flagged === true || (reps !== '' && reps != null && Number(reps) === 0)); } // @C68
  function holdAskLabel(hm, each) { return hm.asked > 1 ? 'how many ' + hm.secs + '-sec holds did you make' + (each ? ' per side' : '') + '?' : 'held ' + hm.secs + ' sec' + (each ? ' on both sides' : '') + '?'; } // @C68
  function holdAnswer(hm, sides, picked, onPick) {
    var box = el('div', 'hold-ans' + (hm.asked > 1 ? ' count' : ' yn')); // @C68
    var opts = []; if (hm.asked > 1) { for (var k = 0; k <= hm.asked; k++) opts.push([k, String(k)]); } else opts = [[1, '✓'], [0, '✗']]; // @C68
    sides.forEach(function (sd, i) {
      var line = el('div', 'ha-line'); if (sd) line.appendChild(el('span', 'ha-side', sd)); // @C68
      opts.forEach(function (o) {
        var b = el('button', 'ha-b' + (hm.asked === 1 ? (o[0] === 0 ? ' no' : ' yes') : '') + (picked[i] === o[0] ? ' on' : ''), o[1]); b.type = 'button'; b._v = o[0]; // @C68
        if (hm.asked === 1) b.setAttribute('aria-label', o[0] ? 'held' : 'missed'); // @no
        b.setAttribute('aria-pressed', picked[i] === o[0] ? 'true' : 'false'); // @no
        b.addEventListener('click', function () {
          picked[i] = o[0];
          [].slice.call(line.querySelectorAll('.ha-b')).forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); }); // @no
          if (onPick) onPick(i, o[0]);// @no
        });
        line.appendChild(b);
      });
      box.appendChild(line);
    });
    return box;
  }
  // whose set this row is. todo: on no saved line and not logged on this phone as the exercise that stood in, so it is named as planned (C69); rec: its saved line; nm: the name it was saved under where that is not the card's exercise (C67)
  function setSays(slot, ex, t) {
    var rec = null; Object.keys(ex.logged || {}).forEach(function (k) { if (k.indexOf(String(t.set_no) + '|') === 0) rec = rec || ex.logged[k]; }); var as = rec ? String(rec.as || ex.logged_as || '') : ''; // @C67
    var mine = rec && rec._yd ? String(rec._yd) : LOCAL_DONE[doneKey(SESSION && SESSION.session_id, slot, as || ex.logged_as || ex.exercise, t.set_no)];   // this phone's own: what it sent, where the row keeps it @C67
    return { rec: rec, as: as, nm: as && rec.variant ? String(rec.variant) : as, mine: mine, todo: !rec && !mine }; // @C69
  }
  // a card that holds sets of two exercises (C67): the engine hands the swap's own lines apart (logged_more), so an older page never shows one under the planned name
  function joinLogged(s) { ((s && s.slots) || []).forEach(function (sl) { (sl.exercises || []).forEach(function (ex) { if (ex.logged_more) ex.logged = Object.assign({}, ex.logged || {}, ex.logged_more); wholeReps(ex); }); }); return s; } // @C67
  // a rep is a whole count (C64): a card stamped before the engine read his Standards' fractions whole (12-26: 6 / 1.3 = 4.615) shows the nearest whole rep. Reversing line: return at the top
  function wholeReps(ex) { var w = function (o, k) { var n = o && typeof o[k] === 'number' ? o[k] : NaN; if (n > 0 && n !== Math.floor(n)) o[k] = Math.max(1, Math.round(n)); }; (ex.sets || []).forEach(function (t) { if (!t.wants_distance) w(t, 'target_reps'); }); w(ex.level_goal, 'reps'); w(ex.today, 'reps'); (ex.alternates || []).forEach(function (a) { w(a, 'reps'); }); } // @C64
  // JEFFERSON CURL LOGS THE RUNG REACHED (A138, Phil's pass 12-08 10:41, 3A): one line of its rungs in his order, the served one lit on every set not logged; a set saves under the rung lit
  // (C69 'a variant of the same exercise under the exercise with the variant's name'), at the load and reps in its boxes, and a goal is met only at that rung (C59). 0 reps is a miss (C68).
  // The rungs are the card's own and its other variants (alternates, reason 'rung'). A card swapped whole through Swap has no line. Reversing line: return null at the top of jcRungs.
  function jcRungs(ex, t) {
    if (!ex || !t || t.kind === 'warmup' || ex._alt_of || ex.logged_as || String(ex.exercise || '').trim().toLowerCase() !== 'jefferson curl') return null; // @A138
    var seen = {}, list = [], add = function (name, level) { var k = String(name || '').trim().toLowerCase(); if (!k || seen[k]) return; seen[k] = 1; list.push({ name: String(name).trim(), level: Number(level) || 0 }); }; // @A138
    add(ex.variant_name, parseFloat(ex.level)); (ex.alternates || []).forEach(function (a) { if (a && a.reason === 'rung') add(a.name, a.level); }); // @A138
    if (list.length < 2 || list.some(function (r) { return !(r.level > 0); })) return null; // @A138
    return { rungs: list.sort(function (a, b) { return a.level - b.level; }), picked: String(ex.variant_name || '').trim() }; // @A138
  }
  function jcRungLine(jr, onPick) {
    var line = el('div', 'l3 jc-rungs'); line.appendChild(el('span', 'lane-l', 'rung reached')); // @A138
    jr.rungs.forEach(function (r) {
      var on0 = r.name.toLowerCase() === jr.picked.toLowerCase(), b = el('button', 'jc-rung' + (on0 ? ' on' : ''), r.name.replace(/^jefferson curl\s*/i, '') || r.name); b.type = 'button'; b.setAttribute('aria-pressed', on0 ? 'true' : 'false'); // @A138
      b.addEventListener('click', function () {
        jr.picked = r.name; [].slice.call(line.querySelectorAll('.jc-rung')).forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); onPick(); // @no
      });
      line.appendChild(b);
    });
    return line;
  }
  // A SET OF A RUN'S SWAP, SAVED BY THE CLOCK, ON THE DAY OPENED AGAIN (GRADER 12-30 18:07 (2)): it was drawn as a lift's timed set, its seconds alone where no weight was logged, so the weight could not be put in. Where the swap's weighted
  // cell says Y (C64) it is drawn as it stood under the clock: its box, its seconds, Update. The row is the plan's still in the registry, as any saved swap's (_heldAs). Reversing line: return null at the top. @C67 @C43 @C64
  function runSaved(slot, ex, t, says) {
    var rec = says.rec; if (!SWAP_RUN_BOX || !says.as || ex._alt_of || ex.mode !== 'conditioning' || !(Number(rec.dur) > 0) || Number(rec.reps) > 0) return null; // @C67
    var kept = swapKept()[ex.exercise], a = (ex.alternates || []).concat(kept || []).filter(function (x) { return x && !x.main && x.wants_load === true && swapShows({ exercise: says.nm }, x.name); })[0], g = a && swapTarget(a, ex, t, -1); // @C64
    if (!g || g.ex.mode !== 'conditioning' || !g.ex.wants_load || !(Number(g.t.work_s) > 0)) return null; // @C64
    g.ex.logged = ex.logged; g.ex.logged_as = ex.logged_as; g.ex._saved_on = ex; g.t.work_s = Number(rec.dur); return g; // @C67 its own seconds
  }
  function exerciseRow(slot, ex, t, timer, isASide) {
    slot = seatSlot(slot, (ex._alt_of || ex).exercise); // @C69
    var says = setSays(slot, ex, t), onRun = runSaved(slot, ex, t, says); if (onRun) { var rowR = conditioningRow(slot, onRun.ex, onRun.t, timer); rowR._heldAs = { exercise: says.as, variant: String(says.rec.variant || '') }; return rowR; } // @C67
    var todo = says.todo, setAs = says.as, svLoad = !!says.rec && (Number(says.rec.load) > 0 || (!!setAs && says.rec.load !== '' && says.rec.load != null)); // @C69 @C67 a swap saved at 0 lb keeps its box, so the athlete can correct it
    // a saved swap's row is built from its own line, never from the seat it stood in: its reps or its seconds, none invented (C67)
    var planT = t, svRow = !!setAs && (svLoad || Number(says.rec.reps) > 0 || Number(says.rec.dur) > 0); if (svRow) t = Object.assign({}, t, { target_reps: Number(says.rec.reps) > 0 || says.rec.miss ? says.rec.reps : '', duration_s: Number(says.rec.dur) > 0 && !(Number(says.rec.reps) > 0) ? Number(says.rec.dur) : null, hold_s: null, work_s: null, wants_distance: false, distance_goal: undefined }); // @C67
    var ydRow = !!setAs && !svRow && !!says.rec._yd; if (ydRow && !t.wants_distance) t = Object.assign({}, t, { wants_distance: true, distance_goal: says.rec._yd, duration_s: null, work_s: null, target_reps: '' });   // yards logged on a card of another kind: the distance box, not the card's @C67 @C69
    if ((ydRow || ex.mode === 'conditioning' || (R1716_SPEED_SERVES && ex.mode === 'speed')) && !svRow) return conditioningRow(slot, ex, t, timer); // @A53 @C67 a saved swap reads as the lifting row it was logged on
    var isDur = !!t.duration_s, isAcc = ex.mode === 'accessory'; // @A70
    var hm = holdMade(ex, t);   // STAB-SIMPLE: a hold (null with the flag off) @C68
    var row = el('div', 'ex-row' + (t.kind === 'warmup' ? ' warmup' : '')); // @C49
    if (Number(t.set_no) > 1) row.classList.add('set-n');   // R638-2: lets CSS scope icon labels to set 1 @no
    // swap target. `each_side` rides along because the LOG needs it (splitSides) and because it must
    // follow the SWAP: swapping Bulgarian Split Squat for a two-legged alternate has to stop writing
    // L/R rows, and the swap handler already carries the flag onto the new `ex` (see the alternates
    // branch above). Rebuilt from `ex` on every render, so there is nothing to keep in sync by hand.
    var cur = { exercise: ex.exercise, video: ex.video_url, each_side: ex.each_side, per_hand: ex.per_hand };
    var sh = STAB_SIMPLE_ON && hm ? { sides: [''], each: !!ex.each_side, pick: [null], clk: [null, null] } : null;   // STAB-SIMPLE (2): her one answer (both sides'), none picked; the clock's seconds per side @C68

    // --- line 1: name · level goal .......... ⇄ Swap ---
    var l1 = el('div', 'l1');
    // Only render a tappable name when there IS a clip (QA-03). Swapped-in alternates mostly have no
    // video in the Workbook, and a button that opens nothing reads as broken.
    var name;
    if (cur.video) {// @C49
      name = el('button', 'ex-name has-video', exLabel(ex, todo, says.nm)); name.type = 'button';
      name.addEventListener('click', function () { openVideo(cur.video); });
    } else {
      name = el('span', 'ex-name', exLabel(ex, todo, says.nm));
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
    var sw = el('button', 'swapbtn'); sw.type = 'button'; sw.innerHTML = '⇄'; // @C49
    sw.title = 'Change exercise';
    sw.appendChild(el('span', 'btn-lbl', 'Swap'));
    sw.addEventListener('click', function () { toggleSwap(row, ex); });
    l1.appendChild(sw);
    // HISTORY — "what did I do last time?" the most-used Everfit feature (Phil 2026-07-25). Beside the
    // swap icon; taps open a panel of past days (Blueprint sessions + Everfit legacy).
    var hb = el('button', 'histbtn'); hb.type = 'button'; hb.innerHTML = '🕐'; // @no
    hb.title = 'History — what you did last time';
    hb.appendChild(el('span', 'btn-lbl', 'History'));
    hb.addEventListener('click', function () { toggleHistory(row, ex); });
    l1.appendChild(hb);
    // SKIP (L162) — beside history, same idiom as swap: acts on the exercise, lives with its name.
    var skb = el('button', 'skipbtn'); skb.type = 'button'; skb.innerHTML = '⏭'; // @C49
    skb.title = 'Skip this set';
    skb.appendChild(el('span', 'btn-lbl', 'Skip'));
    skb.addEventListener('click', function () { toggleSkip(row, ex, slot, t.set_no, t.target_load); });
    l1.appendChild(skb);
    row.appendChild(l1);   // the ✓ is appended to l1 further down, once it exists
    // R563: this row is skipped if THIS SET carries a skip marker, or if a LEGACY blank-set marker
    // skipped the whole exercise before the per-set law existed.
    // R632: read the skip state from the PRESCRIBED exercise — a swapped row's `ex` is the
    // alternate, whose object never carries the payload's skipped/skipped_sets.
    var skBase = ex._alt_of || ex;// @C68
    var skSet = (skBase.skipped_sets && skBase.skipped_sets[String(t.set_no)]) || (todo ? skipHeld(slot, skBase.exercise, t.set_no) : null), skReason = skSet || skBase.skipped;// @C49 @C68
    if (skReason) {// @C49
      row.classList.add('skipped');
      // A LEGACY whole-exercise skip voids with a blank set_no; a per-set skip voids at its own set.
      attachSkipLabel(row, skBase.exercise, skReason, slot,// @C68
                      skSet ? t.set_no : null);// @C68
    }
    noteUnder(row, ex, isMaxVal(t.target_reps));// @C49

    var prefill = (isAcc && !(ex._alt_of && t.kind === 'warmup')) ? ((ex.load_prefill === '' || ex.load_prefill == null) ? '' : ex.load_prefill) : t.target_load; // @C61 @C54 ROW 707 item 1: a swapped card's warm-up row is its own step, never the work load
    // MAX reps (#29): the goal is literally "Max"; the input pre-fills with the athlete's best logged
    // reps for THIS movement + 1 (best_reps, keyed by name across sessions), or 0 if never done — a
    // concrete number to beat, not the word "max". Carried through a swap by swapTarget.
    var isMaxReps = isMaxVal(t.target_reps);
    var maxPrefill = (Number(ex.best_reps) || 0) ? Number(ex.best_reps) + 1 : 0;// @C49
    var state = { load: prefill, reps: isMaxReps ? maxPrefill : t.target_reps };// @C68
    if (sh) state.reps = '';   // STAB-SIMPLE: the answer is blank until she gives it (C68) @C68
    // Weighted = has a prescribed load, a loaded accessory with a prefill, or a flagged loaded carry.
    var box = setAs && says.rec._box != null ? says.rec._box : null;   // the weight box it was logged with, where this phone still holds it: 0 none, 1 a weight, 2 a weight a hand (C67, C62) // @C69 @C67 the box of the movement the line was logged as
    var asNone = box === 0 || !!setAs && !svLoad && (ex.alternates || []).some(function (a) { return altNoLoad(a) && a.name === says.nm; }); // @C64 a set saved as an alternate his cell gives no weight has no box on a reopened day either
    var weighted = !asNone && (box > 0 || (t.target_load !== '' && t.target_load != null) || (isAcc && prefill !== '') || !!ex.wants_load || svLoad); // @C61 @C67 a set saved with a weight shows it
    if (weighted && (state.load === '' || state.load == null)) state.load = 0;   // carries/blank start at 0 to bump up @C61
    var noTarget = F61_NO_TARGET && !isAcc && !!ex.wants_load && (t.target_load === '' || t.target_load == null) && !!ex.level_goal && ex.level_goal.load != null; // @C61
    // A WEIGHT BOX SERVED EMPTY, whatever card it is on (Ryan 12-27: Goblet Squat and 1 Leg RDL, swapped in, no history): C61's 'the athlete's next set opens at the weight just logged' was asked of a
    // card with a level goal only (noTarget), and a swapped-in card has none, so every later set opened at the grey 0 and Log Set saved a 0 nobody typed (C60). noTarget now decides only what a card PRINTS.
    var openLoad = F61_NO_TARGET && weighted && (!(Number(prefill) > 0) || !!ex._no_target); // @C61
    // EDIT: if this set was already logged (opening a completed day), show the LOGGED actuals and start
    // it checked. Uncheck → adjust → re-check appends a correction row (server keeps the latest).
    // Match a logged set by set number REGARDLESS of side. An each-side exercise logs TWO rows for one
    // tile (L and R), so the server keys them "<set>|L" / "<set>|R", not "<set>|". The old empty-side
    // lookup missed them, so after a reload an each-side set failed to re-show as done (#38, an
    // interaction with the S9 each-side split — one such row broke the whole round's restore).
    var lgd = null;
    if (ex.logged) {// @no
      var _pfx = String(t.set_no) + '|';
      lgd = ex.logged[_pfx];                                                   // normal set (empty side) @C67
      if (!lgd) for (var _k in ex.logged) { if (_k.indexOf(_pfx) === 0) { lgd = ex.logged[_k]; break; } }  // |L or |R @C67
    }
    // SWAP-SAVE: a set the server holds under another variant than this card's IS that variant's set; a later commit of it never renames it
    var heldAs = null, heldEach = false;
    if (lgd && !ex._alt_of) {// @C43
      if (lgd.as || ex.logged_as) heldAs = { exercise: String(lgd.as || ex.logged_as), variant: String(lgd.variant || '') };   // a different exercise stood in: the set is that exercise's @C43
      else if (lgd.variant && String(lgd.variant).trim().toLowerCase() !== String(ex.variant_name || '').trim().toLowerCase()) heldAs = { exercise: ex.exercise, variant: String(lgd.variant) }; // @C43
      row._heldAs = heldAs; // @no swapHas reads it
      if (heldAs) { for (var _hk in ex.logged) { if (_hk.indexOf(String(t.set_no) + '|') === 0 && /\|[LR]$/.test(_hk)) heldEach = true; } // @C68
        if (lgd.load === '' || lgd.load == null) state.load = ''; }   // it was logged with no weight: the planned card's load is not its load @C67
    }
    // a set of this exercise this phone logged at another variant and has not heard back about is that variant's: its correction saves there @C69 @C43
    if (!heldAs && !lgd && !ex._alt_of) { var hv = SIG_VAR[doneKey(SESSION && SESSION.session_id, slot, ex.exercise, t.set_no)]; if (hv && hv[0] && LOCAL_DONE[doneKey(SESSION && SESSION.session_id, slot, ex.exercise, t.set_no)] && hv[0].toLowerCase() !== String(ex.variant_name || '').trim().toLowerCase()) { row._heldAs = heldAs = { exercise: ex.exercise, variant: hv[0] }; heldEach = !!hv[1]; } } // @C69
    if (!setAs && heldAs) name.textContent = titleName(heldAs.variant || heldAs.exercise); else if (lgd && ex.logged_variant && !setAs && !ex._alt_of) name.textContent = exLabel(ex, true); // each logged set by the variant it was logged at: all of them took the newest set's name @C67 @C69
    var jr = jcRungs(ex, t); if (jr && (lgd || heldAs)) { jr.picked = (heldAs || lgd).variant || jr.picked; name.textContent = titleName(jr.picked); } // @A138 @C67 a logged set shows the rung it was logged at
    // whose set this row holds: the swap on the card, the exercise a reopened set was saved as, else the card's own. A weight goes only to sets of the same one @C69
    var setK = doneKey(SESSION && SESSION.session_id, slot, heldAs ? heldAs.exercise : cur.exercise, t.set_no);   // the set's one key: the exercise it was logged as, as its line in the queue is keyed @C43 @C69
    var ntName = ex._alt_of ? 'swap|' + String(ex.variant_name || ex.exercise).trim().toLowerCase() : heldAs ? 'swap|' + String(heldAs.variant || heldAs.exercise).trim().toLowerCase() : cur.exercise, ntSeed = null; // @C61 @C69
    // The server's map OR this device's own record — whichever knows. A queued-but-unconfirmed set is
    // still a set the athlete did.
    var wasLogged = !!lgd || !!LOCAL_DONE[doneKey(SESSION && SESSION.session_id, slot, ex.exercise, t.set_no)];// @C43
    if (lgd) {// @C67
      if (lgd.load !== '' && lgd.load != null) state.load = Number(lgd.load); // @C67
      if (lgd.reps !== '' && lgd.reps != null) state.reps = Number(lgd.reps); // @C67
      if (Number(lgd.dur) > 0) { state.held = Number(lgd.dur); state.heldSet = true; }   // D172 @C67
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
    if (wasLogged) {// @C67
      var _cs = COMMIT_SIG[setK];
      if (_cs != null) {// @C67
        var _p = String(_cs).split('|');
        if ((!lgd || lgd.load === '' || lgd.load == null) && _p[0] !== '' && _p[0] !== 'undefined') state.load = isNaN(Number(_p[0])) ? _p[0] : Number(_p[0]); else if (!lgd && heldAs) state.load = ''; // @C67 logged with no weight at another variant: the plan's is not its own
        if ((!lgd || lgd.reps === '' || lgd.reps == null) && _p[1] !== '' && _p[1] !== 'undefined') state.reps = isNaN(Number(_p[1])) ? _p[1] : Number(_p[1]); // @C67
        if (D172_HOLD_TILE && !state.heldSet && Number(_p[2]) > 0) { state.held = Number(_p[2]); state.heldSet = true; }// @C67
      }
    }

    if (sh && wasLogged) {   // STAB-SIMPLE: a logged hold opens on the answer it was logged with: this phone's own record, else the server's line per side (C67) @C67
      var _ssg = COMMIT_SIG[setK], _sam = _ssg != null ? /\|a([0-9,]+)\|c([0-9,.]*)$/.exec(String(_ssg)) : null; // @C67
      var _sln = function (ln) { if (!ln) return null; if (ln.reps !== '' && ln.reps != null) return Math.max(0, Math.min(hm.asked, Number(ln.reps))); return (Number(ln.dur) > 0 || !hm.reps) ? hm.asked : null; }; // @C67
      if (_sam) { _sam[1].split(',').forEach(function (v, i) { if (i < sh.pick.length) sh.pick[i] = Number(v); }); _sam[2].split(',').forEach(function (v, i) { if (i < 2) sh.clk[i] = v === '' ? null : Number(v); }); } // @C67 the clock's seconds too: an Update re-commit never saves seconds she did not hold
      else { var _lns = sh.each ? ['L', 'R'].map(function (sd) { return (ex.logged && ex.logged[String(t.set_no) + '|' + sd]) || null; }) : [lgd]; if (!_lns[0] && !(_lns[1])) _lns = [lgd]; // @C67
        var _ps = _lns.map(_sln).filter(function (v) { return v != null; }); sh.pick[0] = !_ps.length ? null : Math.min.apply(null, _ps); // @C67 a miss on either side is the ✗
        _lns.forEach(function (ln, i) { if (i < 2) sh.clk[i] = ln && Number(ln.dur) > 0 ? Number(ln.dur) : null; }); } // @C67
      state.reps = sh.pick[0] == null ? '' : sh.pick[0]; // @C68
    }
    // F61 (b), at a re-render: a set not yet logged starts at the weight of the newest earlier set of this lift, off the server's map or this device's own record
    if (noTarget && !wasLogged && !(Number(state.load) > 0)) {// @C61
      var _nb = 0, _nl = null, _nk, _nn, myV = String(ex.variant_name || '').trim().toLowerCase(); // @C61
      // a set of this exercise saved at another of its variants (a ladder swap tapped back) is that variant's: its weight never opens a set of this card @C69
      var otherAt = function (n) { var sv = SIG_VAR[doneKey(SESSION && SESSION.session_id, slot, cur.exercise, n)]; if (sv != null) return String(sv[0]).toLowerCase() !== myV; return Object.keys(ex.logged || {}).some(function (k) { var l = ex.logged[k]; return parseInt(k, 10) === n && !!l && (!!l.as || (l.variant && myV && String(l.variant).trim().toLowerCase() !== myV)); }); }; // @C69
      if (ex.logged) for (_nk in ex.logged) { var _ns = parseInt(_nk, 10), _nv = Number(ex.logged[_nk] && ex.logged[_nk].load); if (!otherAt(_ns) && _ns < Number(t.set_no) && _ns >= _nb && _nv > 0 && !missLine('', ex.logged[_nk].miss)) { _nb = _ns; _nl = _nv; } }// @C61 @C68 a set she missed is never the weight just logged
      for (_nn = Number(t.set_no) - 1; _nn > _nb; _nn--) { if (otherAt(_nn)) continue; var _nc = COMMIT_SIG[doneKey(SESSION && SESSION.session_id, slot, cur.exercise, _nn)], _nr = _nc == null ? '' : String(_nc).split('|')[1], _nw = (_nc == null || missLine(_nr, false)) ? 0 : Number(String(_nc).split('|')[0]); if (_nw > 0) { _nl = _nw; break; } } // @C61 @C68 a set logged as 0 (a miss) is never the weight just logged
      if (_nl != null) state.load = ntSeed = _nl;// @C61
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
    var critical = weighted ? 'load' : ((!isDur && (t.reps_open || (t.target_reps !== '' && t.target_reps != null))) ? 'reps' : null); // @C49
    var needsConfirm = !!critical && t.kind !== 'warmup' && !wasLogged; // @C49
    row._confirmed = !needsConfirm;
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
    row._blocks = (critical === 'reps'); // @C49
    // A timed row logs through its own ▶, which the round button deliberately doesn't drive — so the
    // gate has to be applied to the ▶ as well, or a loaded carry records at 0 lb and the allocator
    // believes it.
    function confirmActual() {
      row._confirmed = true;
      if (check) { check.disabled = false; check.classList.remove('locked'); } // @C49
      syncRound(row.parentNode);
    }

    var hasReps = !isDur && (t.reps_open || (t.target_reps !== '' && t.target_reps != null)); // @C49
    // ZERO-MISS (C68): zr = this row READS a 0 as a miss (a strength work set; whatever the flag: a miss line the engine serves is a miss, C67 'A logged set always shows what the athlete logged');
    // zm = it can WRITE one (the flag); zeroSaid = the 0 in its box is hers (she typed it or stepped down to it from above 0, or the set was logged as 0); blank ('') is never 0.
    var zr = !sh && hasReps && t.kind !== 'warmup'; // @C68
    var zm = ZERO_MISS_ON && zr; // @C68
    // EACH-SIDE PAIR (GRADER 12-22 row 925 (2); C68 'An each-side set saves a left line and a right line', C43 'A logged set is never edited or deleted; a correction is a new line'):
    // a strength set served one side made and one side missed is two lines read side by side: the row opens on the missed side (the hold's ✗, its box 0: C68 'a side missed is a miss'),
    // the round's summary says each side on its own line, and Update writes only the side line her number changes; untouched it writes nothing. Reversing line: var sideHeld = null;
    var sideHeld = null, sideTouch = false; // @C68 @C43
    function sideMiss(ln) { return !!ln && (ln.miss === true || (ln.reps !== '' && ln.reps != null && Number(ln.reps) === 0)); } // @C68
    if (zr && ex.logged) { var _hl = ex.logged[String(t.set_no) + '|L'], _hr = ex.logged[String(t.set_no) + '|R']; // @C68
      if (_hl && _hr && sideMiss(_hl) !== sideMiss(_hr)) { sideHeld = { L: _hl, R: _hr }; state.reps = 0; var _hm = sideMiss(_hl) ? _hl : _hr; if (_hm.load !== '' && _hm.load != null) state.load = Number(_hm.load); } } // @C67
    var zeroSaid = zr && wasLogged && state.reps === 0; // @C68 a set reopened on its miss line (the server's { reps: 0, miss: true }, or this phone's own record)
    var zs = zm || zeroSaid; // @C68 the reps box of this row carries a 0: every flag-on row, and with the flag off only a row served on its miss line
    function zeroMiss() { return zr && zeroSaid && state.reps === 0; } // @C68
    function zeroMark() { var z = zeroMiss() && row.classList.contains('done'); check.classList.toggle('no', z); if (z) { check.textContent = '✗'; check.setAttribute('aria-label', 'missed'); } else if (check.getAttribute('aria-label') === 'missed') check.removeAttribute('aria-label'); } // @C68 the hold's missed mark, in the row's own check
    var rStep = null; function repsStepper() {
      var s = rStep = stepper(state, 'reps', 1, '', '', zs ? function () { if (sideHeld && s._set) sideTouch = true; if (state.reps !== 0) zeroSaid = false; else if (zm && s._set) zeroSaid = true; if (critical === 'reps') confirmActual(); s._draw(); } : (critical === 'reps' ? confirmActual : null), null, true, true);   // R1297: tap-to-type, whole reps @C49 @C68 ZERO-MISS: a 0 her hand changed the box to is hers (typed, or minus down from above 0); a tap on the box alone, or a minus that leaves a 0 the card opened at, is not; a number other than 0 ends it
      if (zs) { s._zeroSaid = zeroMiss; s._draw(); } // @C68 a reopened miss shows its 0
      if (needsConfirm && critical === 'reps') s.classList.add('unconfirmed'); // @C49
      if (t.reps_open) s.querySelector('.val').placeholder = ''; // @C49 reps not known yet: a blank box, not a grey 0 (Phil 12-27)
      return s;
    }
    // a. GOAL — first lane. Phil: "level goal not goal" (the label keeps the word LEVEL) and "why
    // number bolded?" — it is coach-facing context, so it is NOT bold and never competes with the
    // actual (rule 8).
    var gv = goalValue(ex, t) || (noTarget ? goalValue(ex, {}) : null);   // F61 (a): the goal is the only number on a no-target card, warm-up sets included @C61
    if (setAs) gv = null;   // a set of another exercise: this card's level goal is not its own @C69
    if (STAB_NO_GOAL_ON && isStabCard(ex)) gv = null;   // STAB-NO-GOAL: no level goal on a stability card (C40) @C40
    if (!gv && !isMaxReps) row.classList.add('no-goal');   // "collapse set to be shorter if no goal" @C49
    // D172: THE SECONDS ARE A FIELD LIKE REPS. It opens at the prescription and reads `held` once the clock or
    // the athlete has spoken. A number typed on a set not yet logged turns the ▶ into a ✓ that logs it with no
    // clock; on a logged set it appends a correction, after a pause so a typed 14 is not also a logged 1.
    var heldLanes = [], secsTyped = false, editT = null, secsStep = null;
    function markHeld() { heldLanes.forEach(function (n) { n.textContent = 'held'; }); if (secsStep && secsStep._draw) secsStep._draw(); } // @C49
    function secsTouched() {
      state.heldSet = true; markHeld();
      if (row.classList.contains('done')) { // @C43
        clearTimeout(editT);
        editT = setTimeout(function () { if (Number(state.held) > 0) commit(Number(state.held)); }, 1200);// @C43
      } else { secsTyped = Number(state.held) > 0; check.textContent = (secsTyped && !sh) ? '✓' : '▶'; } // @C49
      if (sh) sh.clk = [null, null];   // STAB-SIMPLE: seconds she typed stand over the clock's @C68
    }
    function secsLane(cls, label, secs) {
      if (state.held == null) state.held = secs;// @A70
      secsStep = stepper(state, 'held', 1, '', cls === 'c-goal' ? 'secs-bare' : '', secsTouched, null, true, true);   // the goal lane has no room for ± @A70
      var inp = secsStep.querySelector('input'); if (inp) inp.setAttribute('aria-label', 'seconds'); // @no
      var ln = lane(cls, state.heldSet ? 'held' : label, secsStep); // @A70
      heldLanes.push(ln.querySelector('.lane-l'));
      return ln;
    }
    l2.appendChild(lane('c-goal', 'level goal', // @C49
      isMaxReps ? el('span', 'cv goal-max', 'Max') : (gv ? el('span', 'cv goal-v', gv) // @C49
        : null))); // @C49

    // b. THE ACTUAL — always this lane, whatever kind of number it is.
    // c. THE SECONDARY — the lane still exists when empty, so every row is the same shape (rule 6).
    var aLabel = 'reps', bLabel = '', aNode = null, bNode = null;
    if (weighted) {// @C49
      var wStep = stepper(state, 'load', 2.5, '', '', critical === 'load' ? confirmActual : null, null, true, false, function () { return plateStep(ex); });   // editable: tap-to-type the weight (B2) @C49
      if (needsConfirm && critical === 'load') wStep.classList.add('unconfirmed'); // @C49
      aLabel = (box != null ? box === 2 : cur.per_hand || ex.per_hand) ? 'lb per hand' : 'lb';   // a DB pair logs ONE hand's weight (Phil 2026-08-05) @C49
      aNode = wStep;
      if (isDur) { bLabel = 'time'; bNode = D172_HOLD_TILE ? 'secs' : el('span', 'cv', t.duration_s + 's'); }   // carry: time is secondary @C49
      else if (hasReps) { bLabel = 'reps'; bNode = repsStepper(); } // @C49
    } else if (isDur) {// @A70
      aLabel = 'time'; aNode = D172_HOLD_TILE ? 'secs' : el('span', 'cv', t.duration_s + 's');   // a hold: time IS the actual @A70
    } else if (hasReps) {// @C49
      aLabel = 'reps'; aNode = repsStepper();                                         // bodyweight: reps ARE the actual
      // A HOLD PER REP SAYS SO IN THE SECONDARY LANE (item 4b). The reps stay the actual — what she logs
      // is reps — and the seconds ride beside them, so "3 × 20s hold" is readable before she taps.
      if (t.hold_s > 0) { bLabel = 'hold'; bNode = D172_HOLD_TILE ? 'secs' : el('span', 'cv', t.hold_s + 's'); } // @A70
    }
    var laneA, laneB;
    if (sh) {   // STAB-SIMPLE (2): [her lb, or the hold's seconds] [her answer], the goal lane gone (C40 C68) @C68
      laneA = weighted ? lane('c-actual', aLabel, aNode) : secsLane('c-actual', isDur ? 'time' : 'hold', isDur ? t.duration_s : t.hold_s); // @C68
      laneB = lane('c-second', holdAskLabel(hm, sh.each), holdAnswer(hm, sh.sides, sh.pick, shPicked)); row.classList.add('stab-hold'); // @C68
    } else { laneA = aNode === 'secs' ? secsLane('c-actual', aLabel, t.duration_s) : lane('c-actual', aLabel, aNode); laneB = bNode === 'secs' ? secsLane('c-second', bLabel, isDur ? t.duration_s : t.hold_s) : lane('c-second', bLabel, bNode); } // @C49
    function shPicked(i, v) {   // an answer: the row stops asking; on a logged set it is a correction (C43), after a pause @C68
      if (i === 0) state.reps = v; row.classList.remove('ans-need'); // @C68
      if (row.classList.contains('done')) { clearTimeout(editT); editT = setTimeout(function () { commit(); }, 1200); } // @C43
    }
    l2.appendChild(laneA); l2.appendChild(laneB); // @C49

    // R665 5a (C68): the reps and time commit() writes below, read before it ticks (mkLog takes state.reps; a timed set its seconds).
    function liftWork(heldS, heldV, s2) {// @C68
      return { actual_reps: state.reps, duration_s: heldV != null ? heldV : (isDur ? ((heldS != null && heldS > 0) ? heldS : t.duration_s) : ''), // @C68
        duration_s2: (isDur && s2 != null && s2 > 0) ? s2 : '' }; // @C68
    }
    var lastLogId = null;
    var lastSig = null;   // L167 writer guard: what this row last appended, so an identical re-fire is a no-op
    // what this set last stood saved as, on this row: the round's tap saves a done set again only where the athlete has changed it since; a box touched and left, or a weight box cleared, changes nothing (C43)
    var nowSays = function () { return { l: state.load === '' || state.load == null ? '' : String(Number(state.load)), r: String(state.reps == null ? '' : state.reps), a: sh ? sh.pick.join(',') : '', h: state.heldSet ? String(state.held) : '', g: jr ? jr.picked : '' }; }, saw0 = wasLogged ? nowSays() : null; // @C43
    row._edited = function () { var n = nowSays(); return !!saw0 && n.r !== '' && ((n.l !== '' && n.l !== saw0.l && !(Number(n.l) === 0 && saw0.l === '')) || n.r !== saw0.r || n.a !== saw0.a || n.h !== saw0.h || n.g !== saw0.g); }; // @C43
    function commit(heldS) {   // checking = "already did it" — the timer is its own Start button, not tied to this
      if (row.classList.contains('skipped')) { skipPass(row, check); return; } // @C68 @C45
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
      var sigK = setK; // @C43
      if (lastSig === null && COMMIT_SIG[sigK] != null) lastSig = COMMIT_SIG[sigK];// @machine:save
      // L167 — NO PHANTOM APPENDS (Phil 2026-08-15, rider 2). The round Log button re-commits EVERY
      // row when none are pending (:2192) so an "Update" can correct a mis-entered set — legitimate.
      // But nothing stopped a re-fire that changes NOTHING from appending another row, and each one
      // carries a fresh log_id so idempotency (hard rule 4) cannot collapse it. an athlete's 08-13 session
      // took 48 rows for 26 sets that way, and a burst inside ONE second wrote 55x10 then 55x0 twice
      // for a set he had performed. A correction still appends — an identical re-commit does not.
      // D172: a clock's or a field's seconds; a tile nobody timed claims none (a max tile logged from the round button).
      var heldV = !D172_HOLD_TILE ? null : (heldS != null ? heldS : (state.heldSet ? Number(state.held) : (Number(t.hold_s) > 0 && !isDur ? Number(t.hold_s) : null))); // C68 'A set logged untouched saves the prescribed numbers': an untouched hold saves its seconds// @A70
      var sig = String(state.load) + '|' + String(state.reps) + '|' + (isDur ? String(heldS == null ? '' : heldS) : (heldV != null ? String(heldV) : '')); // @machine:save
      if (jr) sig += '|' + jr.picked; // @A138 @C43 a new rung on a logged set is a correction
      var isMiss = false;   // STAB-SIMPLE: a hold answered 0 is a miss (C68), set below; no other row sends one @C68
      if (sh) {   // STAB-SIMPLE: no answer, no set (C68 'the set does not log without it'); the answer is part of the set @C68
        if (sh.pick.some(function (v) { return v == null; })) { row._askAnswer(); return; } // @C68
        isMiss = sh.pick.every(function (v) { return v === 0; }); sig += '|a' + sh.pick.join(',') + '|c' + sh.clk.map(function (v) { return v == null ? '' : v; }).join(','); // @C68 her answer and the clock's seconds are part of the set
      }
      if (sideHeld && !sideTouch) { row.classList.add('done'); check.classList.add('done'); check.textContent = '✓'; zeroMark(); return; } // @C43 EACH-SIDE PAIR: a line she did not change is never written again
      if (zeroMiss() && !zm) { row.classList.add('done'); check.classList.add('done'); check.textContent = '✓'; zeroMark(); return; } // @C68 the flag off: the miss line the engine served stands as served; Update writes no new miss and is never refused for it
      if (zeroMiss()) isMiss = true; // @C68 ZERO-MISS: a strength set she logs as 0 is a miss, through the hold's door below (reps 0; no second writer)
      if (!isMiss && !setHasWork(liftWork(heldS, heldV, arguments.length > 1 ? arguments[1] : null))) { askForWork(row); return; }   // R665 5a (C68): no ✓, no queue @C68
      if (lastSig !== null && sig === lastSig && !sideHeld) { row.classList.add('done'); check.classList.add('done'); check.textContent = '✓'; if (zr) zeroMark(); return; } // @machine:save @C68
      var held = (heldAs && cur.exercise === ex.exercise) ? heldAs : null, cardT = function (i) { var c = lgd && lgd._card; return c && c[i] != null ? c[i] : ''; };// @C43
      var log = held
        ? mkLog(slot, held.exercise, { set_no: t.set_no, target_load: cardT(0), target_reps: cardT(1) }, state, held.variant)   // SWAP-SAVE: the planned card's target is not this set's; the one it was logged on is, where this phone still holds it (C39) @C43
        : mkLog(slot, cur.exercise, t, state, ex.variant_name); // @machine:save
      // mkLog returns null once the athlete has left the workout (SESSION is gone). A timed hold can
      // finish AFTER that — the whole reason the guard exists — so every caller has to check, not just
      // logRows. Dereferencing it threw here and took the rest of the commit with it.
      if (!log) return;// @machine:save
      if (jr) log.variant_name = jr.picked; // @A138 @C69
      log._box = !weighted ? 0 : aLabel === 'lb per hand' ? 2 : 1; // @C67 @C62
      if (openLoad && (t.target_load === '' || t.target_load == null) && !(Number(state.load) > 0) && !(wStep && wStep._typed)) log.actual_load = '';   // a set served with no weight and logged with its box empty saves its reps and no weight, never a 0 nobody typed @C60 @C68
      // Log what was actually HELD, not what was prescribed — a carry stopped at 40s is a 40s carry.
      if (isDur) log.duration_s = (heldS != null && heldS > 0) ? heldS : t.duration_s;// @C49
      if (heldV != null && !isMiss) { log.duration_s = heldV; state.held = heldV; state.heldSet = true; markHeld(); secsTyped = false; }// @C68
      if (isDur && !isMiss && arguments.length > 1 && arguments[1] != null && arguments[1] > 0) log.duration_s2 = arguments[1];// @C68
      if (sh) {   // STAB-SIMPLE: each side its answer; made: the seconds held (the clock's, else her field's, else the card's); a 0 is a miss with no second (C68) @C68
        var shSec = function (i, v) { if (!(v > 0)) return ''; var c = sh.clk[i] != null ? sh.clk[i] : (isDur ? null : sh.clk[0]); return c > 0 ? c : ((state.heldSet && Number(state.held) > 0) ? Number(state.held) : hm.secs); }; // @C68
        var shRep = function (v) { return v === 0 ? 0 : (hm.reps ? v : ''); }; // @C68 a carry asked no reps keeps today's line, its reps blank
        log.actual_reps = shRep(sh.pick[0]); log.duration_s = shSec(0, sh.pick[0]); delete log.duration_s2; delete log.actual_reps2; // @C68
        if (sh.each) { log.actual_reps2 = shRep(sh.pick[0]); log.duration_s2 = shSec(1, sh.pick[0]); } // @C68 C68 'An each-side set saves a left line and a right line': her one answer is both sides'
      }
      lastLogId = log.log_id;
      var fixing = wasLogged || lastSig !== null; // @C43 this set stood saved before: a correction
      lastSig = sig;
      if (LOG_CHECK_ON && !isDur && !isMiss) logCheckNote(cur.exercise, t, state, row, function (n) { state.load = n; try { if (wStep && wStep._draw) wStep._draw(); } catch (eLc) {} commit(); });   // LOG-CHECK @A145
      COMMIT_SIG[sigK] = sig; SIG_VAR[sigK] = [String((jr ? jr.picked : held ? held.variant : ex.variant_name) || '').trim(), (held ? heldEach : rowSides(slot, ex, cur.exercise, cur.each_side)) ? 1 : 0]; try { sessionStorage.setItem('bp_sig_var', JSON.stringify(SIG_VAR)); } catch (eSV) {} saveCommitSig(); saw0 = nowSays();   // R381: outlives this render @machine:save
      LOCAL_DONE[sigK] = true;
      // R904: the FRESH payload's flag wins over the render-time `cur` (a swapped alternate has no fresh
      // entry under its own name and keeps the swap's flag)
      var outRows = splitSides(log, held ? heldEach : rowSides(slot, ex, cur.exercise, cur.each_side)); // @machine:save
      if (sideHeld) { var _sh = sideHeld; sideHeld = null; sideTouch = false;   // EACH-SIDE PAIR: a side whose line already says this is not written again (C43); from here the set is one number again @C43
        outRows = outRows.filter(function (r) { var h = _sh[r.side]; if (!h) return true; var hmz = sideMiss(h), rmz = Number(r.actual_reps) === 0; return !(hmz === rmz && Number(h.load || 0) === Number(r.actual_load || 0) && (hmz || Number(h.reps) === Number(r.actual_reps))); }); } // @C43
      logRows(outRows, (cur._alt_of || ex._alt_of || ex).exercise);   // @C43 @C45
      row.classList.add('done'); check.classList.add('done'); check.textContent = '✓';
      if (zr) zeroMark(); // @C68 ZERO-MISS: the row says plainly it was saved as a miss
      if (openLoad && Number(state.load) > 0 && !isMiss) ntCarry(row, jr && jr.picked !== ex.variant_name ? 'swap|' + jr.picked.toLowerCase() : ntName, Number(t.set_no), Number(state.load), fixing);   // F61 (b) @A130 @C61
      refocus();   // rule 1: finishing a set advances what's in focus @C49
      defaultAltAfterSet(slot, ex, cur);   // F24: the default ask, after a set of the alternate (off: returns at once) @A73
    }
    function uncheck() {   // undo an accidental check — and the undo must REACH THE SHEET (R016, j30)
      if (lastLogId) { delete LINE_SID[lastLogId]; queueDropped(lastLogId, 'uncheck', 'the athlete undid the check'); qDel([lastLogId]).then(updateBadge).catch(function () {}); }   // L381 as amended 09-15 @machine:save
      // Sessions is append-only (hard rule 1): once the row has drained, pulling it back is
      // impossible — the undo is a CORRECTION APPEND. A marker row (flag 'uncheck', same set, blank
      // actuals) voids the set at every server intake, newest-wins, so a genuine re-log wins the set
      // back. Before this, the undo only ever emptied the local queue: any set that had already
      // drained stayed on the sheet, fed the engine, and re-marked itself done on the next reload.
      // Sent whenever the sheet may know the set — it was server-logged at render (wasLogged), or
      // this pageload logged it and the queue may have drained already. A marker for a set the sheet
      // never received is a harmless record: it voids nothing.
      if (wasLogged || lastLogId) {// @machine:save
        var uSid = SESSION ? SESSION.session_id : ''; // @machine:save
        if (!uSid) { try { uSid = sessionStorage.getItem('bp_open_session') || ''; } catch (eU) {} } // @machine:save
        if (uSid) {// @machine:save
          // R373 (an athlete 8/18 CSR pile-up): the void must reach the rows the SHEET holds, whatever
          // shape they were logged in — a swap or re-render that changes sidedness must not strand
          // old-shape rows immune to undo. So the undo voids ALL THREE shapes of this set; a marker
          // for a shape the sheet never received voids nothing (harmless by construction).
          var unEx = (heldAs && cur.exercise === ex.exercise) ? heldAs.exercise : cur.exercise, mkUn = function (side) { return { log_id: seatId(seatOf(slot, unEx)), session_id: uSid, complex_name: slot.complex_name, // @C69 an undo takes its own card's set alone
            exercise: unEx, set_no: t.set_no, side: side, target_load: '', target_reps: '', // @machine:save
            actual_load: '', actual_reps: '', flag: 'uncheck', variant_name: '' }; };
          logRows([mkUn(''), mkUn('L'), mkUn('R')]); // @C43
        }
      }
      delete LOCAL_DONE[setK]; layOwn(SESSION);   // the undone line leaves the card it stood on, so a swap or a tap back never draws it done again @C68
      lastLogId = null; lastSig = null;   // L167: undo re-arms the row, so a genuine re-log still appends
      // R381: the durable half has to re-arm too, or an undo followed by re-logging the SAME numbers
      // would be swallowed by the remembered signature and the set would stay voided.
      delete COMMIT_SIG[setK]; // @C68 kept, the same numbers logged again were taken for a repeat and never sent
      saveCommitSig();
      row.classList.remove('done'); check.classList.remove('done');
      check.textContent = isDur ? '▶' : '✓';   // an undone timed tile is a ▶ again @A70
      if (sh) check.textContent = '▶';   // STAB-SIMPLE: a hold's button is its clock only @C68
      if (!zm) zeroSaid = false; // @C68 'An undo erases the set': with the flag off the served miss line is gone and no new one is written; the row asks her number
      if (zr) zeroMark(); // @C68 an undone miss wears no mark
      secsTyped = false;
      refocus();
    }
    // What the collapsed one-line form of this row says (rule 1). Reads live state, so a correction
    // shows the corrected numbers without a re-render.
    row._commit = commit; row._isDur = isDur && !sh;   // the round-level Log button drives these (rule 2b); STAB-SIMPLE: a hold logs by Log Set, never by its buzzer (C68)
    row._workless = function () { return !zeroMiss() && !setHasWork(liftWork(null, !D172_HOLD_TILE ? null : (state.heldSet ? Number(state.held) : null), null)); };   // R665 5a (C68) @C68 ZERO-MISS: her 0 is a set to save (a miss), a blank is not
    if (sh) {   // STAB-SIMPLE: the round's Log Set asks each hold for its answer; a row with none saves nothing and is marked (C68) @C68
      row._blocks = false; row._workless = function () { return !row.classList.contains('skipped') && sh.pick.some(function (v) { return v == null; }); }; // @C68 a skipped hold never holds its round's Log Set
      row._askAnswer = function () { row.classList.add('ans-need'); miniToast(((name.textContent || '').trim()) + ': ' + (hm.asked > 1 ? 'tap how many you made' : 'tap ✓ or ✗')); // @C49
        try { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (eS) {} }; // @C49
    }
    if (openLoad) { row._ntKey = ntName; row._ntSet = Number(t.set_no); var ntTook = ex._no_target ? Number(prefill) : ntSeed;// @A130
      // the weight just logged, not the first one: a later set logged heavier moves the sets after it too; a weight the athlete typed on this set stands @C61 @C69
      row._ntTake = function (v) { if (row.classList.contains('done') || (wStep && wStep.classList.contains('confirmed')) || (Number(state.load) > 0 && Number(state.load) !== ntTook)) return; state.load = ntTook = v; if (wStep && wStep._draw) wStep._draw(); }; } // @A130
    row._repsOwn = function () { return !!(rStep && rStep._set); }; row._typedLoad = function () { return wStep && wStep._set && state.load !== '' ? state.load : null; }; row._keepLoad = function (v) { if (!wStep) return; state.load = v; wStep._set = wStep._typed = true; wStep.classList.remove('unconfirmed'); wStep.classList.add('confirmed'); wStep._draw(); }; // @C69
    row._ntLoad = function () { return row.classList.contains('done') && Number(state.load) > 0 && state.reps !== 0 ? Number(state.load) : 0; }; // @C61 @C68 a set she missed gives none
    row._critVal = function () { return critical === 'reps' ? state.reps : (critical === 'load' ? state.load : 1); }; // @C49
    row._confirmActual = confirmActual;         // round-level accept-on-tap (2026-08-06)
    row._sum = function () {
      var v = isDur ? (t.duration_s + 's') // @C49
        : (weighted ? ((noTarget && !(Number(state.load) > 0) ? '—' : state.load) + ' lb × ' + (state.reps === '' ? '—' : state.reps)) // @A130
          : ((state.reps === '' ? '—' : state.reps) + (t.hold_s > 0 ? ' × ' + ((D172_HOLD_TILE && state.heldSet) ? state.held : t.hold_s) + 's hold' : ' reps'))); // @C49
      if (sideHeld && !PAIR_LINES_ON && row.classList.contains('done') && !sideMiss(lgd)) return { name: name.textContent, val: weighted ? ((noTarget && !(Number(lgd.load) > 0) ? '—' : (lgd.load !== '' && lgd.load != null ? Number(lgd.load) : state.load)) + ' lb × ' + Number(lgd.reps)) : (Number(lgd.reps) + ' reps') }; // @C49 @C67 PAIR_LINES_ON false: the one line this set's summary reads today, the first side line served (a missed first line falls to the miss line below)
      if (PAIR_LINES_ON && sideHeld && row.classList.contains('done')) return { name: name.textContent, val: (weighted && Number(state.load) > 0 ? state.load + ' lb · ' : '') + 'missed', miss: true, sides: ['L', 'R'].map(function (sd) { var h = sideHeld[sd], mz = sideMiss(h), ld = weighted && Number(h.load) > 0 ? h.load + ' lb' : ''; // @C67 @C68
        return { name: name.textContent, val: (sd === 'L' ? 'Left' : 'Right') + ' · ' + (mz ? (ld ? ld + ' · ' : '') + 'missed' : (ld ? ld + ' × ' : '') + h.reps + (ld ? '' : ' reps')), miss: mz }; }) }; // @C67 EACH-SIDE PAIR: the made side reads made, the missed side missed
      if (zeroMiss() && row.classList.contains('done')) v = (weighted && Number(state.load) > 0 ? state.load + ' lb · ' : '') + 'missed'; // @C68 ZERO-MISS: the summary says missed, the hold's word
      if (zeroMiss() && row.classList.contains('done')) return { name: name.textContent, val: v, miss: true }; // @C68
      return { name: name.textContent, val: v };   // reads the node, so a swap renames the summary too
    };
    if (jr) { var jrSum = row._sum; row._sum = function () { var o = jrSum(); o.name = titleName(jr.picked); return o; }; } // @A138 @C67 the summary names the rung logged
    if (sh) row._sum = function () { var v = sh.pick[0]; // @C67
      return { name: name.textContent, val: (weighted ? state.load + ' lb · ' : '') + (v == null ? '—' : (hm.asked > 1 ? v + ' of ' + hm.asked : (v > 0 ? 'held' : 'missed'))) + ' × ' + hm.secs + 's' + (sh.each ? ' each side' : '') }; };   // STAB-SIMPLE: what she answered (C67) @C67
    // Same-size control in the rightmost lane for every row: ✓ to log, ▶ to start a timed hold (the
    // duration is already shown as "Ns hold" in the goal cell), so it lines up with the checkmarks.
    // C68 'A hold's card carries a timer for its seconds' (GRADER 12-16 17:17 row 738 A; D172): a hold rung (hold_s, its Scheme untimed, C70 the seconds in its
    // name) gets the passed A137 hold tile's ▶, the timer of its seconds, as a timed set does. Reversing line: `var holdT = false;`. @C68 @C49
    var holdT = D172_HOLD_TILE && !isDur && Number(t.hold_s) > 0; // @C68
    var check = el('button', 'check' + (isDur || holdT ? ' dur' : ''), isDur || holdT ? '▶' : '✓'); check.type = 'button'; // @C49 @C68
    check.addEventListener('click', function () {
      if (check.disabled) return;// @C49
      // A running hold registers its OWN stop-early listener, but THIS handler was registered first,
      // so a second tap ran here BEFORE the stop — starting a SECOND countdown. The first was stopped
      // and logged; the orphan kept running and fired "Done" minutes later, after the athlete had
      // moved on. Phil: "I get a message of done when the timer's done, even though I already checked
      // it off... then I get a timer that it's done later. That shouldn't come up."
      if (check.classList.contains('holding')) return;   // the hold's own handler owns this tap @C49
      // R372 (an athlete 8/18): a skipped row's ✓ stayed live and logged a set the athlete never did —
      // Roller Leg Curl reps-8 survived its own skip. A skipped row never logs; the label un-skips.
      if (row.classList.contains('skipped')) { miniToast('Skipped — tap the skip label to undo'); return; } // @C49
      if (check.classList.contains('done')) { uncheck(); return; }   // tap a done set again to undo @C68
      // A LOCKED button must never be a DEAD tap (Phil 2026-08-05, right after a swap: "I couldn't
      // log my first set"). A real weight on screen: this tap ACCEPTS it and proceeds — it is
      // editable either way. Blank or zero: say what's needed and keep the 0-lb guard.
      if (check.classList.contains('locked')) { // @C49
        confirmActual();
      }
      if (check._side2arm) return;                     // armed for side 2: its own listener owns this tap @C49
      if (sh) { shClock(); return; }   // STAB-SIMPLE: the ▶ runs the hold's clock and logs nothing (C68) @C68
      if (secsTyped) { commit(Number(state.held)); return; }   // D172: the athlete typed the seconds, no clock runs @C68
      if (holdT) { holdLeadIn(check, function () { startHold(check, Number(t.hold_s), function (heldS) { if (!(heldS > 0)) { check.textContent = '▶'; return; } commit(heldS); }); }); return; } // C68 'A hold saves the seconds the athlete held' @C68
      if (isDur) {// @C49
        if (cur.each_side) {// @C49
          // TIMER OPTION 1 (Phil 2026-08-05): each side gets its OWN timer — the chime fires, the
          // SAME button re-arms for the other side, and the set logs once with each side's real
          // held seconds. Rest stays at the round level, so each side keeps its full rest.
          holdLeadIn(check, function () { startHold(check, t.duration_s, function (h1) {
            miniToast('Side 1 done — ▶ other side');
            check.textContent = '▶2'; check._side2arm = true;
            var second = function (ev) {
              ev.stopPropagation();
              if (check.classList.contains('holding') || check.classList.contains('done')) return; // @C49
              check._side2arm = false; check.removeEventListener('click', second);
              holdLeadIn(check, function () { startHold(check, t.duration_s, function (h2) { commit(h1, h2); }); });
            };
            check.addEventListener('click', second);
          }); });
        } else holdLeadIn(check, function () { startHold(check, t.duration_s, function (heldS) {
          if (D172_HOLD_TILE && !(heldS > 0)) { check.textContent = '▶'; return; }   // stopped on the go beep: nothing was held @C68
          commit(heldS);
        }); });
      } else commit();
    });
    if (needsConfirm && isDur) { check.classList.add('locked'); }   // visual lock only — a tap now answers instead of dying @C49
    // STAB-SIMPLE (C68 'A hold's card carries a timer for its seconds'): the clock, side by side for an each-side timed hold; its buzzer records the seconds
    // held and asks for her answer, never a set. Stopped on the go beep: nothing held, nothing kept. @C68
    function shClock() {
      var secs = isDur ? Number(t.duration_s) : Number(t.hold_s), two = isDur && sh.each, i = two ? (sh.next || 0) : 0; // @C68
      holdLeadIn(check, function () { startHold(check, secs, function (h) {
        if (h > 0) { sh.clk[i] = h; if (!two) { state.held = h; state.heldSet = true; markHeld(); } } // @C68
        if (two && i === 0 && h > 0) { sh.next = 1; check.textContent = '▶2'; miniToast('Side 1 done — ▶ other side'); return; } // @C68
        sh.next = 0; check.textContent = row.classList.contains('done') ? '✓' : '▶'; // @C68
        if (h > 0 && row.classList.contains('done')) { commit(); return; }   // Log Set tapped while the clock ran: the seconds held correct the line (C43 C68) @C68
        if (h > 0) { var need = sh.pick.some(function (v) { return v == null; }); if (need) row.classList.add('ans-need'); // @C68
          miniToast(need ? (hm.asked > 1 ? 'How many did you make? Then Log Set' : '✓ or ✗? Then Log Set') : 'Now Log Set'); } // @C68
      }); });
    }
    // Phil: "4 tiles is too much per row (goal, actual, reps, and checkmark) so maybe move checkmark
    // to be same row as exercise name and swap icon". So line 1 carries name + swap + ✓, and the
    // value line is down to three lanes.
    var tempoB = tempoButton(slot, ex, t, row, state); if (tempoB) { l1.appendChild(tempoB); row.classList.add('has-tempo');   // @C55
      tempoB._tempoBox = function () { return Number(state.reps) || 0; };   // @C68
      tempoB._tempoFill = function (n, hers) { if ((hers ? n === Number(state.reps) : !(n < Number(state.reps))) || row.classList.contains('done')) return; state.reps = n; if (rStep) { rStep._set = true; rStep.classList.remove('unconfirmed'); rStep.classList.add('confirmed'); rStep._draw(); } row._confirmed = true; }; // @C55 @C68 the reps she finished are hers, as if typed
      var tm = TEMPO_CELL_ON && TEMPO.mark[tempoB.getAttribute('data-tempo-key')]; if (tm && tm.r && !wasLogged) tempoB._tempoFill(tm.r, true);   // @C55
      if (TEMPO_CELL_ON) ['click', 'input', 'change'].forEach(function (ev) { row.addEventListener(ev, function () { var k = tempoB.getAttribute('data-tempo-key'), m = TEMPO.mark[k]; if (m && (m.o || m.s) && TEMPO.key !== k && Number(state.reps) !== m.r) tempoMark(k, Object.assign({}, m, { r: Number(state.reps) || 0 })); }); }); }   // the number she sets after the stop is hers, a redraw keeps it @C68   // a set already saved shows what was saved, never the count's reps @C43   // row 856: every Limits card, A or B-side @C49 @C55
    l1.appendChild(check);
    row.appendChild(l2);
    if (jr) row.appendChild(jcRungLine(jr, function () { if (row.classList.contains('done')) { clearTimeout(editT); editT = setTimeout(function () { commit(); }, 1200); } })); // @A138 @C43 a new rung on a logged set saves a correction
    // L290: a set with a STANDING skip never renders a checkmark — the skip wins the render even
    // when an older logged state survives locally (LOCAL_DONE); the server's evidence readers
    // already refuse to count it.
    if (wasLogged) { row.classList.add('done'); check.classList.add('done'); check.textContent = '✓'; if (zr) zeroMark(); }   // show as logged, a skip on it or not (C68 'A skip never erases a logged set'); tap to edit @C49 @C68
    row._planT = planT; regRow({ row: row, slot: slot, ex: ex, t: t, timer: timer, isASide: isASide });   // so a swap can reach every set (QA-05)
    return row;
  }

  var SUM_AT = null;   // r811 P5: the summary on screen (n, d, its screen), so a reopen refused behind puts her back on it @C67
  function renderSummary(n, d) {
    SUM_AT = [n, d, SCREEN_SEQ];// @C67
    var wasOpen = FINISH_ON && !!d && !!app.querySelector('.sum-lifts:not([hidden])'), wasAt = FINISH_ON && d ? window.scrollY : 0;   // the answer behind is drawn where the athlete stands, an opened list open @C67
    // D-P1 (measured 2026-08-14: profile warm 2.1s, cold 13.2s — and finishing is what makes it
    // cold, because the Finish bumps the plan version that keys the profile cache). Pre-warm it in
    // the background while the athlete reads this screen: by the time they tap Profile, the server
    // has rebuilt and cached it. Fire-and-forget — a failure costs nothing but the old cold path.
    try { fetch(bpTagRead(readUrl() + '?action=profile&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token), 'prewarm')).catch(function () {}); } catch (eW) {}   // R1724: NOBODY WAITS ON THIS ONE. It is fired while the athlete reads the finish screen, and until today its whole wall was recorded as the athlete's own profile open — the 7.5 s `nosay` mark of 10-29 was this call. It declares `bg=prewarm` and may NEVER declare the device word. @no
    app.innerHTML = '';
    // Phil: "You've got a massive 'Back to Calendar' button. You can take out that button. Make it
    // really small. Put that at the bottom. At the top should be the AI summary, and then any sort of
    // specific lifts that improved." The finish screen's job is to tell you what the session DID; a
    // full-width navigation control at the top was the loudest thing on a page about achievement.
    app.appendChild(el('h2', 'sum-h', 'Workout complete 💪'));
    if (FINISH_ON) finTop(d);   // the win, the focus and the map stand on what stood here before @C49 @C67
    // R1111 (Phil 2026-09-17 05:5x item 7c + 2026-09-18 13:3x build order, verbatim: "completion screen at most three lines, one
    // takeaway; highlight line first (R928), pairing line second, done-list collapsed behind a tap … ships on my 'accepted'"):
    // behind R1111_THREE_LINES (OFF until his word; `localStorage bp_r1111=1` renders it for the screenshot). ON: line 1 the
    // highlight (the takeaway, R928 — painted first from the phone's own data), line 2 the pairing line, line 3 the session in one
    // line (sets logged · lifts done · Skipped: <name> (why) — R993 keeps every skipped lift named with its reason), then one tap
    // "Show every lift" that opens the R995 per-lift list; nothing else. ACCEPTED by Phil 2026-09-18 14:2x: the only render since 09-19.
    // R995 — the per-lift list (this session only). `lifts` come from the server (every device's rows) or, before it
    // answers, from this phone's own commits/skips/swaps. One line per lift served, in board order; nothing else.
    // C67 ITEM 3 (GRADER 12-11 09:09 row 596): the words for a skip's reason were typed three times on this screen (the per-lift list, line 3,
    // the Skipped block); one function now, the same words, so no pixel moves. The words themselves are no sentence of his yet, so the kept line names neither.
    function skipWhy(l) {
      var why = (l.reason === 'pain') ? 'pain' : (l.reason === 'mine') ? 'your choice' : (l.reason === 'coach') ? 'coach said to' : String(l.reason || 'skipped'); // @C49
      return why;
    }
    function setsText(sets) {
      if (!sets || !sets.length) return ''; // @no
      var parts = sets.map(function (s) { var n = s.reps > 0 ? null : s.yd > 0 ? s.yd + ' yd' : s.dur > 0 ? s.dur + ' s' : null; return (s.load != null && s.load > 0) ? (s.load + '×' + (n || s.reps)) : (n || (s.reps != null ? s.reps : '') + ' reps'); }); // @C49 @C67 a set saved in yards or seconds, with no reps, shows them
      var uniq = parts.filter(function (p, i) { return parts.indexOf(p) === i; });
      return uniq.length === 1 ? uniq[0] : parts.join(', '); // @C49
    }
    function liftLine(l) {
      var name = titleName(l.exercise), why = skipWhy(l);
      var altN = l.alt_sets ? l.alt_sets.length : 0, own = l.sets ? l.sets.length : 0;// @C49
      // an alternate shows when it carries sets, or when the lift itself has none (chosen, 0 sets); a variant swap
      // whose sets were logged under the lift's own name is not a separate alternate
      var altPart = (l.alt_name && (altN || !own)) ? ('alternate ' + titleName(l.alt_name) + ' · ' + altN + ' set' + (altN === 1 ? '' : 's') + (altN ? ' · ' + setsText(l.alt_sets) : '') + ' · no target') : ''; // @C49
      var onVar = l.variant ? ' on the ' + titleName(l.variant) : ''; // @C49
      if (l.state === 'skipped') return { cls: 'skip', text: name + ' — skipped (' + why + ')' + (own ? ' · ' + own + ' set' + (own === 1 ? '' : 's') + onVar + ' logged before the skip (' + setsText(l.sets) + ')' : '') + (altPart ? ' · ' + altPart : '') }; // @C67
      if (l.state === 'done') { // @C49
        // a verdict only where BOTH halves of a target exist; a reps-only target is stated, never judged (his rule)
        var tgt = l.target ? ' (target ' + (l.target.load != null ? l.target.load + '×' + l.target.reps + (l.met ? ' — met ✅' : ' — not met') : l.target.reps + ' reps') + ')' : ''; // @C67
        return { cls: l.met ? 'met' : 'done', text: name + ' — done · ' + own + ' set' + (own === 1 ? '' : 's') + ' · ' + setsText(l.sets) + tgt + (altPart ? ' · then ' + altPart : '') }; // @C49
      }
      if (l.state === 'alternate') return { cls: 'done', text: name + ' — ' + altPart }; // @C49
      return { cls: 'skip', text: name + ' — not logged' }; // @C49
    }
    function renderLifts(lifts, setsLogged, hl) {
      if (hl && !FINISH_ON && !app.querySelector('.sum-highlight')) app.appendChild(el('p', 'sum-highlight', hl));   // once — the headline above may already carry it (seen on the 09-15 shot: twice) @C49
      // line 3 — the session in one line; every skipped lift named with its reason (R993), never celebrated
      var doneN = lifts.filter(function (l) { return l.state === 'done' || l.state === 'alternate'; }).length; // @C67
      var skipped = lifts.filter(function (l) { return l.state === 'skipped'; }).map(function (l) { // @C67
        var why = skipWhy(l);
        return titleName(l.exercise) + ' (' + why + ')';
      });
      var nS = (setsLogged != null) ? setsLogged : n;// @C67
      var nM = SUM_N_OF_M ? laidSets() : 0;   // C67 'Its sets are every set laid that day, A-side and B-sides': 'n of m sets logged' (his nine, 06:09) @C67
      var line3 = nS + (nM > 0 ? ' of ' + nM : '') + ' set' + ((nM > 0 ? nM : nS) === 1 ? '' : 's') + ' logged · ' + doneN + ' lift' + (doneN === 1 ? '' : 's') + ' done' + (skipped.length ? ' · Skipped: ' + skipped.join(', ') : ''); // @C67
      var l3 = app.querySelector('.sum-line3');
      if (l3) l3.textContent = line3; else app.appendChild(el('p', 'sum-line3', line3));   // the server's answer upgrades the phone's own line in place @C49
      // the done-list behind one tap (R995's list, unchanged, hidden until asked for)
      var more = app.querySelector('.sum-more'), list = app.querySelector('.sum-lifts');
      if (!more) {// @no
        more = el('button', 'sum-more', 'Show every lift ▾'); more.type = 'button';
        list = el('div', 'sum-lifts'); list.hidden = true; // @C49
        more.addEventListener('click', function () { list.hidden = !list.hidden; more.textContent = list.hidden ? 'Show every lift ▾' : 'Hide the list ▴'; }); // @no
        app.appendChild(more); app.appendChild(list);
      }
      list.innerHTML = '';
      lifts.forEach(function (l) { var ln = liftLine(l); list.appendChild(el('div', 'sum-row lift ' + ln.cls, ln.text)); });
    }
    function localLifts() {
      var out = [], sid = SESSION && SESSION.session_id; if (!sid) return { lifts: out, sets: 0 };// @no
      var pref = sid + '|', setsBy = {}, missBy = {}, altF = {};
      Object.keys(COMMIT_SIG).forEach(function (k) {
        if (k.indexOf(pref) !== 0) return; var kp = k.split('|'); if (kp.length < 4) return; // @no
        var ex = kp[kp.length - 2], setNo = Number(kp[kp.length - 1]), sv = String(COMMIT_SIG[k]).split('|');
        var ans = /\|a([0-9,]+)\|c[0-9,.]*$/.exec(String(COMMIT_SIG[k]));   // a hold's answer (commit()'s sig); a miss is every side answered 0, else reps saved as 0 with no seconds
        if (ans ? ans[1].split(',').every(function (v) { return Number(v) === 0; }) : (sv[1] === '0' && !(Number(sv[2]) > 0))) missBy[ex] = (missBy[ex] || 0) + 1; // @C68 'A set has reps, time or distance above 0': a miss is a line saved and no set logged, as the engine's summary counts it (small/Serve.gs)
        (setsBy[ex] = setsBy[ex] || []).push({ set_no: setNo, load: Number(sv[0]) || null, reps: Number(sv[1]) || null, dur: (ans && Number(/\|c([0-9.]*)/.exec(String(COMMIT_SIG[k]))[1])) || Number(sv[2]) || null });// @no
      });
      if (FINISH_ON) { var cardF = finCards(); Object.keys(cardF).forEach(function (c) { finCard(sid, cardF[c]).forEach(function (q) { var x = q[2], nm = q[0]; if (nm !== c) altF[c] = nm; if (!finWork(x)) missBy[nm] = (missBy[nm] || 0) + 1; (setsBy[nm] = setsBy[nm] || []).push({ set_no: q[1], load: Number(x.load) || null, reps: Number(x.reps) || null, dur: Number(x.dur) || null, yd: Number(x._yd) || null }); }); if (cardF[c].logged_as && cardF[c].logged_as !== c) altF[c] = cardF[c].logged_as; }); // @C67 @C68 @C69
        Object.keys(LOCAL_DONE).forEach(function (k) { if (!LOCAL_DONE[k] || COMMIT_SIG[k] != null || k.indexOf(pref) !== 0) return; var kp = k.split('|'), ex = kp[kp.length - 2], no = Number(kp[kp.length - 1]), v = LOCAL_DONE[k] === true ? null : Number(LOCAL_DONE[k]) || null; if ((setsBy[ex] || setsBy[ex.replace(/#\w+$/, '')] || []).some(function (y) { return y.set_no === no; })) return; var st = ((cardF[ex] || {}).sets || []).filter(function (x) { return Number(x.set_no) === no; })[0], yd = !!(st && st.wants_distance); (setsBy[ex] = setsBy[ex] || []).push({ set_no: no, load: null, reps: yd ? null : v, yd: yd ? v : null }); }); // @C67
        Object.keys(setsBy).forEach(function (k) { var n = k.replace(/#\w+$/, ''); if (n === k) return; setsBy[n] = (setsBy[n] || []).concat(setsBy[k]); if (missBy[k]) missBy[n] = (missBy[n] || 0) + missBy[k]; delete setsBy[k]; delete missBy[k]; }); }   // a set logged on another movement is saved under its seat's mark (Dumbbell RDL#c1a): counted under its own name @C67
      var altOf = {};
      Object.keys(ROW_REG || {}).forEach(function (k0) { (ROW_REG[k0] || []).forEach(function (en) { var o = en && en.ex && en.ex._alt_of; if (o && en.ex.exercise !== o.exercise) altOf[o.exercise] = en.ex.exercise; }); });// @C49
      var total = 0;
      ((SESSION && SESSION.slots) || []).forEach(function (sl) { (sl.exercises || []).forEach(function (e2) {// @no
        var ex = e2.exercise, own = (setsBy[ex] || []).sort(function (a, b) { return a.set_no - b.set_no; }), alt = altOf[ex] || altF[ex] || '', altSets = alt ? (setsBy[alt] || []) : []; // @C49
        own.forEach(function (s) { var hm = holdMade(e2, (e2.sets || []).filter(function (t) { return t.set_no === s.set_no; })[0]); if (hm && !hm.reps && s.reps) { s.reps = null; s.dur = s.dur || hm.secs; } }); // @C67 a hold asked for no reps shows its seconds, as the engine's line does, never the answer
        var state = SKIPPED_LOCAL[ex] ? 'skipped' : (own.length ? 'done' : (alt ? 'alternate' : 'open')); // @C49
        total += own.length + altSets.length - (missBy[ex] || 0) - (alt ? (missBy[alt] || 0) : 0); // @C67 'The summary counts sets logged' @C68 a miss is none
        out.push({ exercise: ex, state: state, reason: SKIPPED_LOCAL[ex] || '', sets: own, target: null, met: false, alt_name: alt, alt_sets: altSets }); // @C67
      }); });
      return { lifts: out, sets: total };
    }
    function backLink() {
      // R112 (Phil 2026-07-24): a way BACK INTO the finished workout to edit — reopening serves the
      // session with every logged set restored, and opened rounds offer the per-row ✓ undo (the
      // R016 two-mode law). Same quiet styling as the calendar link; navigation stays at the bottom.
      var sid = (SESSION && SESSION.session_id) || (function () { try { return sessionStorage.getItem('bp_open_session') || ''; } catch (e) { return ''; } })(); // @no
      if (sid) {// @C49
        // R1208 (Phil 2026-09-21): the way back in is a REOPEN — the server puts the day's rows back to started, so the workout opens to
        // log, not read-only (the R112 button opened the R1003 done screen since 09-12). No confirm step; the reopen is the guard.
        var edit = el('button', 'sum-back sum-reopen', '↩ Reopen workout'); edit.type = 'button';
        edit.addEventListener('click', function () { edit.disabled = true; reopenSession(sid).then(function (ok) { if (!ok) edit.disabled = false; }); }); // @C67
        app.appendChild(edit);
      }
      var back = el('button', 'sum-back', '← Back to calendar'); back.type = 'button';
      back.addEventListener('click', function () { loadHome(); });
      app.appendChild(back);
      if (FINISH_ON) { finRoom(); if (wasOpen && app.querySelector('.sum-more')) app.querySelector('.sum-more').click(); if (!d || wasAt) window.scrollTo(0, d ? wasAt : 0); }   // the Finish button stands at the foot of a long page: the first paint opens on the win, not where that button was @C67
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
        var sid = SESSION && SESSION.session_id; if (!sid) return out;// @C49
        var pref = sid + '|', today = {};
        // R1109 (Phil 2026-09-17): today's tonnage counts WORK sets only — the set plan names each set's kind; a lift whose plan is
        // unknown here sums every set (an old payload), matching the server's legacy rule
        var workNos = {};
        try { ((SESSION && SESSION.slots) || []).forEach(function (sl) { (sl.exercises || []).forEach(function (e2) { if (!e2 || !e2.setPlan || !e2.setPlan.length) return; var w9 = {}; e2.setPlan.forEach(function (st, i9) { if (st && st.kind === 'work') w9[i9 + 1] = 1; }); workNos[e2.exercise] = w9; }); }); } catch (eW9) {} // @C49
        Object.keys(COMMIT_SIG).forEach(function (k) {
          if (k.indexOf(pref) !== 0) return;// @C49
          var kp = k.split('|'); if (kp.length < 4) return; // @no
          var ex = kp[kp.length - 2];             // complex names may carry '|'; the exercise is 2nd-from-end
          var sv = String(COMMIT_SIG[k]).split('|');
          var load = Number(sv[0]), reps = Number(sv[1]);
          if (!(reps > 0)) return;// @C49
          var t9 = (today[ex] = today[ex] || { vol: 0, bestE: 0, best: null });// @no
          var isWork9 = !workNos[ex] || !!workNos[ex][Number(kp[kp.length - 1])];// @C49
          if (load > 0 && isWork9) t9.vol += load * reps;// @C49
          var e9 = load > 0 ? load * (1 + reps / 30) : reps;// @C49
          if (e9 > t9.bestE) { t9.bestE = e9; t9.best = { load: load, reps: reps }; }// @C49
        });
        var tops = [];
        Object.keys(today).forEach(function (ex) {
          var t9 = today[ex];
          var bs = t9.best ? (t9.best.load > 0 ? t9.best.load + ' lb × ' + t9.best.reps : t9.best.reps + ' reps') : null; // @C49
          if (bs) tops.push(titleName(ex) + ' — top set ' + bs + (t9.vol > 0 ? ' · vol ' + Math.round(t9.vol) : '')); // @C49
        });
        out.rows = tops.slice(0, 4);
      } catch (eLH) {}
      return out;
    }
    // R993 / L162 amended (Phil 2026-09-12, verbatim: "a skipped lift is never 'done'"): the lifts skipped this
    // session print under their own heading, by name and reason, and never in a celebration list. The server
    // names them (d.skipped); before it answers, or on an old payload, the phone's own skip map does.
    function skippedBlock() {
      var items = ((d && d.skipped) || []).map(function (k9) { return { exercise: k9.exercise, reason: k9.reason }; });// @C67
      Object.keys(SKIPPED_LOCAL).forEach(function (nm) {
        if (!items.some(function (k9) { return k9.exercise === nm; })) items.push({ exercise: nm, reason: SKIPPED_LOCAL[nm] });// @C67
      });
      if (!items.length) return;// @C49
      app.appendChild(el('h3', 'sum-t skip', 'Skipped'));
      items.forEach(function (k9) {
        var why = skipWhy(k9);
        app.appendChild(el('div', 'sum-row skip', titleName(k9.exercise) + ' — skipped (' + why + ')'));
      });
    }
    if (!d) {   // R995: before the server answers, this phone's own rows render the same per-lift model — nothing else @C49
      var ll = localLifts();
      if (ll.lifts.length) { renderLifts(ll.lifts, ll.sets, null); backLink(); return; }// @C49
    }
    if (FINISH_ON && d && d.ok && !d.logged) { var l0 = d.lifts && d.lifts.length ? { lifts: d.lifts, sets: d.sets_logged } : localLifts(); if (l0.lifts.length) { renderLifts(l0.lifts, l0.sets, null); backLink(); return; } }   // every exercise skipped: the line of the tap stands, each skip with its reason, no second screen @C67
    if (!d || !d.ok || !d.logged) {// @C49
      var lh = localHighlights();// @C49
      if (lh.top) app.appendChild(el('p', 'sum-highlight', lh.top)); // @C49
      if (lh.rows.length) {// @C49
        app.appendChild(el('h3', 'sum-t up', 'Today’s best work'));
        lh.rows.forEach(function (r9) { app.appendChild(el('div', 'sum-row up', r9)); });
      }
      if (!lh.top && !lh.rows.length) app.appendChild(el('p', 'empty', 'Nice work.')); // @C49
      skippedBlock();
      backLink(); return;
    }
    // ══ R995 — THIS SESSION ONLY, PER LIFT SERVED (Phil 2026-09-12 06:2x standing, verbatim: "the completion screen
    // renders THIS session only. Per lift served: done (load x reps), skipped (reason), or alternate (name · sets · no
    // target). No number from any other session. 'met' only when reps and load both meet a target that exists; a
    // reps-only alternate never says met. The highlight line reads only from a lift logged today; if none cleared
    // anything, it says 'N sets logged' and nothing else."). The server's `lifts` is the truth (every device's rows);
    // the engine sends it on every summary (small/Serve.gs _smallSummary_).
    if (d.lifts) { renderLifts(d.lifts, d.sets_logged, d.highlight); backLink(); return; }// @C49
  }

  // ---- THE FINISH SCREEN (GRADER 12-30 09:26 (8), 09:31, 09:32, 16:03; Phil 09:16, 09:28 'looks awesome', 16:00 passed) ----
  // One win, one focus, the map of her levels, then what stood there before. Each number is a set she saved, a cell of his or the stamp. The facts (her own sets of 28 days or more ago or of the first day, his rungs, her levels, what her next running card asks)
  // come behind the open workout (action=finish) and are kept on the phone, so the screen paints at the tap from the sets on this phone; behind the Finish they are asked once more and drawn in place. No signal: what the phone holds.
  // KID SCREEN (C49): his pass, A184 (12-30 16:00: 'it must show immediately'). Off, nothing here runs: no read, no line. Reversing line: false.
  var SWAP_RUN_BOX = true; // @C49 A185, Phil 12-30 18:06 'Keep weight box': the weight box under the running fields of a swap his weighted cell says Y for (Thrusters for Shuttle 300yd; C64)
  var FINISH_ON = true; // @C49 A184, Phil 12-30 16:00
  var FIN = {}, FIN_AT = {}, FIN_OUT = {}, FIN_ROOM = {}, FIN_OPEN = '', FIN_GO = null, FIN_KEEP = 3;   // FIN: a day's facts, by session; FIN_AT: its Finish tapped, the summary is asked after it; FIN_OUT: its facts asked and not here yet; FIN_ROOM: tapped before they came, their places are kept; FIN_GO: the exercise a tile opens on the Profile
  function finKey() { return 'bp_hist_' + CACHE_V + '_fin_' + athlete; }   // a copy like the history's: swept and shed with them
  function finHeld(sid) { if (FIN[sid]) return FIN[sid]; try { return (JSON.parse(localStorage.getItem(finKey()) || '{}') || {})[sid] || null; } catch (e) { return null; } } // @no
  function finKeep(sid, f) {
    FIN[sid] = f; try { var o = JSON.parse(localStorage.getItem(finKey()) || '{}') || {}; delete o[sid]; o[sid] = f; Object.keys(o).slice(0, -FIN_KEEP).forEach(function (k) { delete o[k]; }); localStorage.setItem(finKey(), JSON.stringify(o)); } catch (e) {} // @no
  }
  function finAny() { try { var o = JSON.parse(localStorage.getItem(finKey()) || '{}') || {}, k = Object.keys(o).pop(); return k ? o[k] : null; } catch (e) { return null; } }   // the newest facts this phone holds, of any day: the map, the bodyweight and the rung names until this day's come @C67
  // THE FACTS ARE ON THE PHONE BEFORE THE FINISH (GRADER 12-30 16:03, Phil: it shows at the tap): asked when the workout opens and again behind each save where they are not held. A tap never waits on it; it never goes before a save (a line still on the phone: its landing asks); one at a time; held, never again.
  function finAsk(sid, ms, after) {   // after: the Finish, asked again though held (the sets are in the book now)
    if (!sid || !cfg.WEBAPP_URL || (!after && finHeld(sid))) return; // @no
    setTimeout(function () { var at = Date.now(); if (!after) { if (Object.keys(LINE_SID).length || finHeld(sid) || at - (FIN_OUT[sid] || 0) < 30000) return; FIN_OUT[sid] = at; } // @C43 @machine:save
      var off = function () { if (FIN_OUT[sid] === at) delete FIN_OUT[sid]; }; try { // @no
      fetch(bpTagRead(cfg.WEBAPP_URL + '?action=finish&athlete=' + encodeURIComponent(athlete) + '&session_id=' + encodeURIComponent(sid) + '&token=' + encodeURIComponent(token), 'finish'))   // nobody waits on it
        .then(function (r) { return r.json(); }).then(function (f) { off(); var h = finHeld(sid); if (!f || !f.ok || !f.lifts || !f.tiles || !f.runs || (h && h.asked > at)) return; f.after = !!after; f.asked = at; finKeep(sid, f); finLand(sid); }).catch(off); // @no
    } catch (e) { off(); } }, ms);
  }
  function finLand(sid) {   // the facts came with the finish on the screen: drawn in place
    if (!SUM_AT || !isCurrent(SUM_AT[2]) || !SESSION || String(SESSION.session_id) !== sid) return; var b = app.querySelector('.fin'); if (b) { finDraw(b, sid, SUM_AT[1]); finRoom(); } // @C67
  }
  function finCards() { var o = {}; ((SESSION && SESSION.slots) || []).forEach(function (sl) { (sl.exercises || []).forEach(function (e) { o[e.exercise] = e; }); }); return o; } // @no
  // the sets a card opened with and this page life did not log: the app was closed and opened since (an undone one has left the card: uncheck, layLine). [name it was saved under, set number, its line] @C43 @C67
  function finCard(sid, e) { var own = {}, o = {}, L = e.logged || {}; Object.keys(COMMIT_SIG).forEach(function (k) { var p = k.split('|'); if (p[0] === sid) own[p[p.length - 2].replace(/#\w+$/, '') + '|' + Number(p[p.length - 1])] = 1; }); // @C67
    Object.keys(L).forEach(function (k) { var x = L[k], n = parseInt(k, 10), nm = String((x && x.as) || e.logged_as || e.exercise); if (x && !own[nm + '|' + n]) o[n] = o[n] || [nm, n, x]; }); return Object.keys(o).map(function (n) { return o[n]; }); } // @C67
  function finWork(x) { return Number(x.reps) > 0 || Number(x.dur) > 0 || Number(x._yd) > 0; } // @C68
  // the exercises of a day whose newest line no answer asked at `since` can hold: still on its way, or landed after the asking. There this phone's word stands, a set put right and a set undone alike (as layOwn) @C67 @C68
  function finLate(sid, since) { var o = {}; lateLines(sid, since).forEach(function (x) { o[String(x.k).split('|').slice(-2)[0].replace(/#\w+$/, '')] = 1; }); return o; } // @C43 @C68
  // today's work sets by exercise, [load, reps, seconds, yards] each: the book's own once the Finish has been read back, else this phone's, else the summary's (a day logged on another phone) @C67 @C68
  function finToday(sid, d, f, cards) {
    var o = {}, put = function (ex, v, q) { (o[ex] = o[ex] || { v: v, s: [] }).s.push(q); if (v) o[ex].v = v; }, warm = function (ex, no) { var c = cards[ex], st = (c ? c.sets || [] : [].concat.apply([], Object.keys(ROW_REG).map(function (k) { return ROW_REG[k].filter(function (en) { return en.t && en.ex.exercise === ex; }).map(function (en) { return en.t; }); }))).filter(function (x) { return Number(x.set_no) === no; })[0]; return !!st && st.kind === 'warmup'; }; // @C67 @C68
    var none = !Object.keys(LOCAL_DONE).some(function (k) { return LOCAL_DONE[k] && k.indexOf(sid + '|') === 0; });   // a day this phone holds no set of (logged on another, or before the app was closed) reads the book's as they stood when it opened @C67
    var late = finLate(sid, f && f.asked), lateD = finLate(sid, FIN_AT[sid]), nos = {}, seen = function (ex, n) { (nos[ex] = nos[ex] || {})[n] = 1; }; // @C67 @C68
    if (f && (f.after || none)) Object.keys(f.lifts).forEach(function (ex) { var x = f.lifts[ex].now[0]; if (x && !late[ex]) o[ex] = x; }); // @C67 @C68
    var own = {}; Object.keys(COMMIT_SIG).forEach(function (k) { if (k.indexOf(sid + '|') !== 0) return; var kp = k.split('|'), ex = String(kp[kp.length - 2]).replace(/#\w+$/, ''), q = String(COMMIT_SIG[k]).split('|'); if (!warm(ex, Number(kp[kp.length - 1])) && (Number(q[1]) > 0 || Number(q[2]) > 0)) own[ex] = (own[ex] || 0) + 1; }); var held = {}; Object.keys(cards).forEach(function (ex) { held[ex] = finCard(sid, cards[ex]).filter(function (q) { return q[0] === ex && finWork(q[2]) && !warm(ex, q[1]); }); if (held[ex].length) own[ex] = (own[ex] || 0) + held[ex].length; }); Object.keys(own).forEach(function (ex) { var x = o[ex] && f.lifts[ex]; if (x && x.now.reduce(function (n, y) { return n + y.s.length; }, 0) >= own[ex] + (f.after ? 0 : 1)) own[ex] = 0; else if (x) delete o[ex]; });   // the phone's own sets stand where it holds more than the book: a book read while the last set was still on its way is a set behind @C67
    Object.keys(COMMIT_SIG).forEach(function (k) { if (k.indexOf(sid + '|') !== 0) return; var kp = k.split('|'), ex = String(kp[kp.length - 2]).replace(/#\w+$/, ''), no = Number(kp[kp.length - 1]), q = String(COMMIT_SIG[k]).split('|'); if (!own[ex]) return; if (o[ex] && !o[ex].mine) delete o[ex]; // @C67 @C68
      if (warm(ex, no) || !(Number(q[1]) > 0 || Number(q[2]) > 0)) return; var timed = ((cards[ex] || {}).level_goal || {}).duration_s > 0, clk = ((/\|c([0-9.,]*)$/.exec(String(COMMIT_SIG[k])) || [])[1] || '').split(',').filter(Number).map(Number), sec = Number(q[2]) || (clk.length ? Math.min.apply(null, clk) : 0); // @C67 a carry's answer is no rep: its seconds are the clock's
      put(ex, String((SIG_VAR[k] || [])[0] || (cards[ex] || {}).variant_name || ''), [Number(q[0]) || 0, timed ? 0 : Number(q[1]) || 0, timed || !(Number(q[1]) > 0) ? sec : 0, 0]); o[ex].mine = 1; }); // @C67 @C68
    Object.keys(LOCAL_DONE).forEach(function (k) { if (!LOCAL_DONE[k] || k.indexOf(sid + '|') !== 0) return; var kp = k.split('|'), q = String(COMMIT_SIG[k] || '').split('|'); if (COMMIT_SIG[k] == null || Number(q[1]) > 0 || Number(q[2]) > 0) seen(String(kp[kp.length - 2]).replace(/#\w+$/, ''), Number(kp[kp.length - 1])); }); // @C68
    Object.keys(cards).forEach(function (ex) { var timed = (cards[ex].level_goal || {}).duration_s > 0; finCard(sid, cards[ex]).forEach(function (q) { if (q[0] === ex && finWork(q[2])) seen(ex, q[1]); }); if (own[ex] || late[ex]) held[ex].forEach(function (q) { var x = q[2]; // @C43
      put(ex, String(x.variant || cards[ex].variant_name || ''), [Number(x.load) || 0, timed ? 0 : Number(x.reps) || 0, timed || !(Number(x.reps) > 0) ? Number(x.dur) || 0 : 0, Number(x._yd) || 0]); }); }); // @C43 @C67
    ((d && d.lifts) || []).forEach(function (l) { if (l.sets) l.sets.forEach(function (x) { if (Number(x.reps) > 0 || Number(x.dur) > 0 || Number(x.yd) > 0) seen(l.exercise, Number(x.set_no)); }); if (o[l.exercise] || lateD[l.exercise] || !l.sets) return; l.sets.forEach(function (x) { if (!warm(l.exercise, x.set_no) && Number(x.reps) > 0) put(l.exercise, l.variant || (cards[l.exercise] || {}).variant_name || '', [Number(x.load) || 0, Number(x.reps), 0, 0]); }); }); // @C67 @C68
    Object.keys(o).forEach(function (ex) { var N = Object.keys(nos[ex] || {}); if (N.length && N.every(function (n) { return warm(ex, Number(n)); })) delete o[ex]; });   // stopped after its warm-ups: the read calls the heaviest of them a work set; no win, no focus @C54 @C61
    var names = ((f || finAny()) || {}).names || {}; Object.keys(o).forEach(function (ex) { if (!o[ex].lv) o[ex].lv = (names[finLow(o[ex].v).replace(/\s+/g, '')]) || o[ex].v; }); // @C70
    return o;
  }
  var finLow = function (x) { return String(x || '').trim().toLowerCase(); }, finOn = function (x) { return finLow(x.lv || x.v); };   // the rung a set stands on: the name his map gives an old one @C70
  function finE(q, bw, ep) { var w = q[0] > 0 || bw > 0 ? q[0] + bw : 1; return q[1] > 0 ? w * (1 + q[1] / ep) : w * (q[2] || q[3] || 0); }   // C61 the Epley of a set; with no weight the load is the same body both days, so the reps alone move it @C61 @C67
  function finAvg(x, bw, ep) { return x.s.reduce(function (n, q) { return n + finE(q, bw, ep); }, 0) / x.s.length; }
  function finTopE(x, bw, ep) { return Math.max.apply(null, x.s.map(function (q) { return finE(q, bw, ep); })); }
  function finMean(x, i) { return x.s.reduce(function (n, q) { return n + q[i]; }, 0) / x.s.length; }
  function finTold(sid, day) { try { var o = JSON.parse(localStorage.getItem(finKey() + '_told') || '{}') || {}, k = Object.keys(o).filter(function (s) { return s !== sid && o[s][0] < day; }).sort(function (p, q) { return o[p][0] < o[q][0] ? 1 : -1; })[0]; return k ? o[k] : null; } catch (e) { return null; } }   // the win of the lift workout before this one, as this phone told it @C67
  function finTell(sid, day, key) { try { var o = JSON.parse(localStorage.getItem(finKey() + '_told') || '{}') || {}; o[sid] = [day, key]; Object.keys(o).sort(function (p, q) { return o[p][0] < o[q][0] ? -1 : 1; }).slice(0, -8).forEach(function (s) { delete o[s]; }); localStorage.setItem(finKey() + '_told', JSON.stringify(o)); } catch (e) {} } // @no
  function finTop(d0) {   // the block at the top; drawn again in place when the facts of the saved sets land
    var sid = String((SESSION && SESSION.session_id) || ''), box = el('div', 'fin'); if (!sid) return; app.appendChild(box); // @no
    var h0 = !d0 && finHeld(sid); if (h0 && h0.after) { h0.after = false; finKeep(sid, h0); }   // finished again after a reopen: the book as read then is no longer today's, a set undone since is none @C67 @C68
    if (!d0) { FIN_AT[sid] = Date.now(); FIN_ROOM[sid] = finHeld(sid) ? 0 : navigator.onLine === false ? 1 : 2; } finDraw(box, sid, d0); // @C67
    if (!d0) finAsk(sid, 2500, true); // @no
  }
  function finCleared(g, x, bw, ep) {   // C57 C59: his rung's goal met at its own variant, by the average of the day's work sets
    if (finLow(g.v) !== finOn(x)) return false; if (g.u === 's') return finMean(x, 2) >= g.r && finMean(x, 0) >= (g.w || 0); // @C57 @C59
    return g.w > 0 ? finAvg(x, bw, ep) / (1 + g.r / ep) - bw + 1e-6 >= g.w : finMean(x, 1) + 1e-6 >= g.r; // @C57 @C59
  }
  function finRung(L, x) { var hi = -1, at = -1; L.rungs.forEach(function (g, i) { if (finLow(g.v) !== finOn(x)) return; if (at < 0) at = i; if (finCleared(g, x, L.bw, L.ep)) hi = i; }); return at < 0 ? null : { at: at, hi: Math.max(hi, at - 1) }; } // @C57 @C59
  // LINE 1's judge: a harder variant than any of her sets of then is a gain; at the same variant the Epley average must be up and her best set no lower. An easier variant, a weight against none, or no set of then: no claim.
  function finGain(L, x) {
    var now = finRung(L, x), T = L.then.map(function (y) { return { x: y, r: finRung(L, y) }; }), hard = T.filter(function (y) { return y.r; }).sort(function (p, q) { return q.r.at - p.r.at || q.r.hi - p.r.hi; })[0]; // @C57 @C59
    if (now && hard && now.at > hard.r.at) return { from: hard.x, k: 2, n: now.hi - hard.r.hi }; if (now && hard && now.at < hard.r.at) return null; // @no
    var y = (T.filter(function (q) { return finOn(q.x) === finOn(x); })[0] || {}).x; if (!y) return null; // @C70
    var top = function (z) { return finTopE(z, L.bw, L.ep); }, some = function (z, i) { return z.s.some(function (q) { return q[i] > 0; }); };
    if ((!(L.bw > 0) && some(x, 0) !== some(y, 0)) || some(x, 1) !== some(y, 1)) return null; // @C61 @C67
    var p = finAvg(x, L.bw, L.ep) / finAvg(y, L.bw, L.ep) - 1; return p > 1e-4 && top(x) + 1e-6 >= top(y) ? { from: y, k: some(x, 1) ? 1 : 0, n: p } : null;   // seconds and yards are no Epley: they win only where nothing else did @C61 @C67
  }
  function finSets(x) {   // the best set; every set where the best is no better told alone (7, 7, 3)
    return x.s.slice().sort(function (p, q) { return finE(q, 0, 30) - finE(p, 0, 30); })[0];
  }
  function finSay(q) { var n = q[1] > 0 ? (q[0] > 0 ? ' × ' + q[1] : q[1] + ' rep' + (q[1] === 1 ? '' : 's')) : q[2] > 0 ? (q[0] > 0 ? ' × ' : '') + q[2] + ' s' : (q[0] > 0 ? ' × ' : '') + q[3] + ' yd'; return (q[0] > 0 ? q[0] + ' lb' : '') + n; } // @C67
  function finVar(ex, v) { v = String(v || ''); if (!v || finLow(v) === finLow(ex)) return ''; return finLow(v).indexOf(finLow(ex) + ' ') === 0 ? v.slice(ex.length + 1).replace(/^\s*-\s*/, '').trim() : v; } // @C67
  function finDay(iso) { return iso === todayISO() ? 'Today' : fmtHistDate(iso); } // @C67
  function finHalf(n) { return Math.floor(n * 2 + 1e-6) / 2; } // @C67 a weight as it is, to the half pound
  // the goal at the level: the card's own, but a stability card's load is the card's and no goal (C40): there his Standards' own, from the facts; none told until they are here @C40 @C67
  function finGoal(c, kn) { var G = c && c.level_goal; if (!G || !(G.load > 0) || !/^stab/.test(String(c.mode))) return G; var g = ((kn && kn.rungs) || []).filter(function (r) { return r.l.slice(0, 3) === String(c.level).slice(0, 3) && finLow(r.v) === finLow(c.variant_name || c.exercise); })[0]; return g ? { load: g.w, reps: g.u ? 0 : g.r, duration_s: g.u ? g.r : 0 } : null; } // @C40 @C67
  function finFit(r) { for (var z = 14; z > 11 && r.scrollHeight > 30; z--) r.style.cssText = 'line-height: 21px; font-size: ' + z + 'px'; if (r.scrollHeight > 30) r.style.cssText = ''; }   // the half pound takes smaller letters, never a line more; a line two long at any size stands as it was @C67
  function finNum(n) { return String(Math.floor(n * 10 + 1e-6) / 10); }
  function finDraw(box, sid, d) {
    var f = finHeld(sid), any = f || finAny(), keep = FIN_ROOM[sid], cards = finCards(), T = finToday(sid, d, f, cards), names = Object.keys(cards), ep = (any && any.ep) || 30, runs = names.filter(function (n) { return cards[n].mode === 'conditioning'; }); // @C48 @C67
    var runDay = names.some(function (n) { return /^(conditioning|speed)$/.test(cards[n].mode); }) && !names.some(function (n) { return /^LS/.test(cards[n].mode); }), day = (f && (f.after || f.trained) && f.day) || todayISO(), win = null, next = null, gains = [], did = {}, cnt = {}, nL = 0, late = finLate(sid, f && f.asked), lateD = finLate(sid, FIN_AT[sid]); // @C61 @C67
    Object.keys(LOCAL_DONE).forEach(function (k) { if (!LOCAL_DONE[k] || k.indexOf(sid + '|') !== 0) return; var kp = k.split('|'), q = String(COMMIT_SIG[k] || '').split('|'); if (q[1] === '0' && !(Number(q[2]) > 0)) return; did[String(kp[kp.length - 2]).replace(/#\w+$/, '')] = 1; nL++; }); names.forEach(function (n) { finCard(sid, cards[n]).forEach(function (q) { if (finWork(q[2])) did[q[0]] = 1; }); }); ((d && d.lifts) || []).forEach(function (l) { if (l.sets && l.sets.length && !lateD[l.exercise]) did[l.exercise] = 1; }); Object.keys(T).forEach(function (n) { did[n] = 1; });   // @C67 @C68 what has a set logged; a miss is none
    var l3 = app.querySelector('.sum-line3'), inBox = l3 && l3.parentElement !== app; if (inBox) l3.remove(); box.innerHTML = ''; // @C67
    var line = function (cls, lab, name, rows) { var b = el('div', 'fin-card ' + cls); b.appendChild(el('div', 'fin-lab', lab)); if (name) b.appendChild(el('div', 'fin-name', name)); rows.forEach(function (r) { var w = el('div', 'fin-row' + (r[2] ? ' ' + r[2] : '')); if (r[0]) w.appendChild(el('span', 'fin-when', r[0])); w.appendChild(el('span', 'fin-what', r[1].replace(/ × /g, '\u00a0×\u00a0').replace(/(\d) (lb|reps?|s|yd)\b/g, '$1\u00a0$2'))); b.appendChild(w); }); box.appendChild(b); }; // @C67
    var ghost = function (t) { var b = el('div', 'fin-card fin-ghost'); b.setAttribute('aria-hidden', 'true'); b.appendChild(el('div', 'fin-lab', t[0])); if (t[1]) b.appendChild(el('div', 'fin-name', t[1])); t.slice(2).forEach(function (x) { b.appendChild(x ? el('div', 'fin-row', x) : el('p', 'fin-gl', '')); }); return b; }; // @C67
    var place = function (b, G) { var w = el('div', 'fin-room'); b.parentElement.replaceChild(w, b); w.appendChild(b); G.forEach(function (g) { w.appendChild(g); }); }; // @C67
    if (runDay) { var R = (f && f.run) || {}, beats = {}; try { beats = JSON.parse(localStorage.getItem('bp_f37_beat') || '{}') || {}; } catch (e) {} // @C48
      runs.forEach(function (n) { if (!did[n]) return; var b = beats[sid + '|' + n], c = (b && !b.nomark ? { made: b.made, of: b.of, s: b.work_s } : null) || (R[n] && R[n].now); cnt[n] = !!c; var was = R[n] && R[n].then, ok = !!c && c.of > 0 && c.made >= c.of, N = R[n] && R[n].next, w = finWord(n);   // C48 a block with no count is not judged @C48 @C67
        if (!win && c && was && ((ok && c.s < was.s) || (c.s <= was.s && c.made > was.made))) win = { n: n, rows: [[finDay(was.d), was.made + ' of ' + was.of + ' under ' + was.s + ' s'], [finDay(day), c.made + ' of ' + c.of + (c.s === was.s ? '' : ' under ' + c.s + ' s'), 'up']] }; // @C48 @C67
        else if (!win && ok && cards[n].level) win = { n: n, rows: [[finDay(day), c.made + ' of ' + c.of + ' under ' + c.s + ' s. That clears ' + String(cards[n].level).slice(0, 3) + '.', 'up']] }; // @C48 @C67
        if (!win) win = { none: 1, n: n, rows: [['', c ? c.made + ' of ' + c.of + ' beat the buzzer' : 'done']] }; // @C48 @C67
        N = N && (ok ? N.pass : N.miss); if (!next && N && N.s) next = N.ex === n && !ok && c ? { n: n, t: N.n + ' of ' + N.n + ' under ' + N.s + ' s clears ' + N.lv + (N.n === c.of && N.s === c.s ? '. ' + (N.n - c.made) + ' more.' : '.') } : { n: N.ex + (N.test ? ' test' : ''), t: N.n + ' ' + finWord(N.ex) + ', each under ' + N.s + ' s' }; }); // @C48 @C67
    } else { Object.keys(T).forEach(function (n) { var L = f && f.lifts[n]; if (!L) return; L.ep = ep; var g = finGain(L, T[n]); if (g) { g.ex = n; g.first = L.first ? 1 : 0; g.rk = L.rk == null ? 1e9 : L.rk; gains.push(g); } }); // @C67
      // a gain on sets 28 days old goes before one on a first day @C67
      gains.sort(function (p, q) { return p.first - q.first || q.k - p.k || q.n - p.n || p.rk - q.rk; }); var told0 = finTold(sid, day); win = gains[gains.length > 1 && told0 && told0[1] === gains[0].ex ? 1 : 0] || null; if (win) finTell(sid, day, win.ex); // @C67 the exercise the workout before told, better today or not, is not told again while another gain stands
      if (win) { var a = finSets(win.from), b = finSets(T[win.ex]), all = win.k < 2 && finE(a, 0, 30) >= finE(b, 0, 30), cutN = [win.from, T[win.ex]].every(function (x) { return !x.v || finLow(x.v) === finLow(win.ex) || finVar(win.ex, x.v) !== x.v; }), told = function (x, q) { var v = cutN ? finVar(win.ex, x.v) : x.v, s = all ? x.s.map(function (y) { return finSay(y); }).join(', ') : finSay(q); return v ? v + (q[0] > 0 || q[1] <= 0 || all ? ' · ' + s : ' × ' + q[1]) : s; }; // @C67
        win = { n: win.ex, rows: [[fmtHistDate(win.from.d), told(win.from, a)], [finDay(day), told(T[win.ex], b), 'up']] }; }
      // LINE 2: the exercise logged today, at the variant its card asked, whose average is nearest its level's goal and under it (C57 C59). Pounds and reps meet in the Epley: how much more of today's average the goal asks.
      Object.keys(T).forEach(function (n) { var c = cards[n], kn = any && any.lifts[n], G = finGoal(c, kn), x = T[n], bw = (kn && kn.bw) || 0; if (!G || !c.level || (x.v && finLow(x.v) !== finLow(c.variant_name) && finOn(x) !== finLow(c.variant_name))) return; var sec = Number(G.duration_s) || 0, r = Number(G.reps) || 0, w = Number(G.load) || 0; if (!kn && w > 0 && !/^Max/.test(String(c.tier_class)) && !x.s.every(function (q) { return q[1] === r; })) return;   // no facts yet: whether the bodyweight is in this load (C61) is not known here, so no number is told that it could change @C70 @C61
        var have = finAvg(x, w > 0 ? bw : 0, ep), gap = sec ? Math.max(sec / (finMean(x, 2) || 1), w > 0 ? w / (finMean(x, 0) || 1) : 0) - 1 : finE([w, r, 0, 0], w > 0 ? bw : 0, ep) / have - 1; if ((w > 0 && !(finMean(x, 0) > 0)) || (sec && !(finMean(x, 2) > 0))) return; if (!(gap > 1e-6) || (next && next.gap <= gap)) return; // @C61 @C67
        var lv = String(c.level).slice(0, 3), v = finVar(n, c.variant_name), nowAt = have / (1 + r / ep) - (w > 0 ? bw : 0); // @C67
        next = { n: n, gap: gap, w: w, t: sec ? 'Average ' + finSay([finHalf(finMean(x, 0)), 0, Math.floor(finMean(x, 2)), 0]) + ' today. ' + finSay([w, 0, sec, 0]) + ' clears ' + lv + '.' : w > 0 ? 'Average ' + (r > 1 ? finHalf(nowAt) + ' lb × ' + r : finHalf(nowAt) + ' lb') + ' today. ' + (r > 1 ? w + ' lb × ' + r : w + ' lb') + ' clears ' + lv + '.' : (v ? v + ': a' : 'A') + 'verage ' + finNum(finMean(x, 1)) + (finNum(finMean(x, 1)) === '1' ? ' rep' : ' reps') + ' today. ' + r + ' clears ' + lv + '.' }; }); // @C61 @C67
    }
    if (win) line(win.none ? 'plain' : 'win', win.none ? 'Today' : 'Your win', win.n, win.rows); // @C67
    else if (d || nL || Object.keys(SKIPPED_LOCAL).length) { var nS = (d && d.sets_logged != null) ? d.sets_logged : nL; line('plain', 'Today', '', []); if (!l3) l3 = el('p', 'sum-line3', nS + ' set' + (nS === 1 ? '' : 's') + ' logged'); box.lastChild.appendChild(l3); inBox = false; } // @C67 no gain: no win is claimed, and the line of the sets logged stands here, once (renderLifts writes it where it finds it)
    if (keep) { if (!box.lastChild) box.appendChild(el('div', 'fin-none')); place(box.lastChild, [ghost(['Your win', 'Win', 'Then', 'Today']), ghost(['Today', '', null])]); } // @C67
    if (inBox) app.insertBefore(l3, box.nextSibling);   // a win came with the facts: the line goes back under them @C67
    if (next) { line('next', 'Focus', next.n, [['', next.t]]); if (next.w > 0) finFit(box.lastChild.lastChild); } // @C67
    if (keep && (runDay || Object.keys(T).some(function (n) { return cards[n] && !!cards[n].level_goal && finGoal(cards[n], null) === null; }))) { if (!next) box.appendChild(el('div', 'fin-none')); place(box.lastChild, [ghost(['Focus', 'Next', 'Today'])]); }   // what the next card asks, and a stability exercise's goal, come with the facts @C48 @C67
    if (runDay) { var also = names.filter(function (n) { return runs.indexOf(n) < 0 && did[n] && cards[n].tier_class !== 'PowerLE'; }); if (also.length) box.appendChild(el('p', 'fin-also', 'Also done: ' + also.join(', ') + '.')); }   // C6 a throw or a drill never levels on its own logs: named, no claim. A jump is not on this screen (Phil 12-30 16:00): it stands in the list below @C48 @C67
    var tiles = any ? (runDay ? any.runs : any.tiles) : [], wrap = el('div', 'fin-levels'), blank = !tiles.length && keep === 2; if (!tiles.length && !blank) return; box.appendChild(wrap); // @C48 @C67
    if (blank) { wrap.className += ' fin-ghost'; wrap.setAttribute('aria-hidden', 'true'); for (var z = runDay ? 12 : 18; z--;) tiles.push({ ex: 'Exercise', at: runDay ? (z % 2 ? 'Lin' : 'Multi') : z % 2 ? 'LE' : 'UE' }); }   // the first facts this phone ever asked are still on their way: the map's place is kept, blank @C67
    wrap.appendChild(el('div', 'fin-h', runDay ? 'Your running levels' : 'Your strength levels')); // @C67
    (runDay ? [['Lin', 'Straight line'], ['Multi', 'Change of direction']] : [['LE', 'Lower body'], ['UE', 'Upper body']]).forEach(function (g) { var L = tiles.filter(function (x) { return x.at === g[0]; }); if (!L.length) return; // @C67
      wrap.appendChild(el('div', 'fin-sub', g[1])); var m = el('div', 'fin-map'); L.forEach(function (x) { var now = !!did[x.ex] || (!!f && !!f.after && x.on === 2 && !late[x.ex]), c = cards[x.ex], lv = String((now && c && c.level) || x.lv || '').slice(0, 3), on = x.on || (now && (!runDay || cnt[x.ex])), b = el('button', 'fin-t ' + (on && lv ? 'fl' + lv.charAt(0) : 'fl0') + (now ? ' now' : '')); b.type = 'button'; // @C67
        b.appendChild(el('span', 'fin-tn', x.ex)); b.appendChild(el('span', 'fin-tl', on && lv ? lv : '—')); b.addEventListener('click', function () { FIN_GO = x.ex; loadProfile(); }); m.appendChild(b); }); wrap.appendChild(m); }); // @C67
    var key = el('div', 'fin-key'); [['fl1', 'Level 1'], ['fl2', 'Level 2'], ['fl3', 'Level 3'], ['fl0', 'not done yet'], ['fl9', 'today']].forEach(function (k) { key.appendChild(el('span', 'fin-k ' + k[0], k[1])); }); wrap.appendChild(key); // @C67
  }
  // THE PLACES KEPT (GRADER 12-30 16:03: 'the win falls in without a jump of the page'): only where the Finish was tapped before the facts came. Each card shares its cell with blank ones as high as what may fall in; the line of the sets keeps its place under the map too.
  function finRoom() {
    var sid = String((SESSION && SESSION.session_id) || ''), box = app.querySelector('.fin'), l3 = app.querySelector('.sum-line3'), old = app.querySelector('.fin-gs'); if (!FIN_ROOM[sid] || !box || !l3) return; // @C67
    if (old) old.remove(); [].slice.call(box.querySelectorAll('.fin-gl')).forEach(function (x) { x.textContent = l3.textContent; }); // @C67
    if (box.contains(l3)) { var g = el('p', 'fin-gs', l3.textContent); g.setAttribute('aria-hidden', 'true'); app.insertBefore(g, box.nextSibling); } // @C67
    [].slice.call(box.querySelectorAll('.fin-room')).forEach(function (w) { var c = w.firstChild, R = c.querySelectorAll('.fin-row'), h = Math.max.apply(null, [].slice.call(w.children, 1).map(function (x) { return x.scrollHeight; })); // @no
      for (var z = 14; z >= 11 && R.length && c.scrollHeight > h; z--) [].forEach.call(R, function (x) { x.style.fontSize = z + 'px'; }); });   // a long set takes smaller letters, never a line more @C67
  }
  function finWord(n) { return /^sprint/i.test(n) ? 'sprints' : /shuttle/i.test(n) ? 'shuttles' : 'reps'; } // @no
  function finGo() {   // the Profile, open on the tile's exercise: the row that shows, else the one inside its shut bar
    var ex = FIN_GO, W = [].slice.call(app.querySelectorAll('.p-rowwrap')).filter(function (w) { return w._ex === ex; }), w = W.filter(function (x) { return x.offsetParent; })[0] || W[0]; FIN_GO = null; if (!w) return; // @no
    for (var q = w.parentElement; q && q !== app; q = q.parentElement) if (q.hidden) { q.hidden = false; if (q.previousElementSibling) q.previousElementSibling.classList.add('open'); } // @no
    if (w._openDetail) w._openDetail(); setTimeout(function () { try { w.scrollIntoView({ block: 'start' }); window.scrollBy(0, -12); } catch (e) {} }, 60); // @no
  }

  // ---- rule 1: vertical order = temporal order ----
  // Everything stays in the DOM (so logging, swap, correction and "Finish workout" are untouched) —
  // only its VISIBILITY changes. Completed rounds collapse to a one-line record of what was actually
  // lifted, the round you're on is boxed and labelled NOW, the next one is a grey preview, the rest
  // wait. Tapping any collapsed thing opens it, so nothing is unreachable (rule 7).
  function roundSummary(rb) {
    var sum = rb.querySelector('.round-sum');
    if (!sum) { sum = el('div', 'round-sum'); rb.appendChild(sum); sum.addEventListener('click', function () { rb.classList.toggle('open'); }); } // @C49
    sum.innerHTML = '';
    var title = rb.getAttribute('data-title') || ''; // @no
    var rows = [].slice.call(rb.querySelectorAll('.ex-row'));
    if (rb.classList.contains('is-done')) { // @C49
      rows.forEach(function (r) {
        var s0 = r._sum && r._sum(); if (!s0) return;// @C49
        ((PAIR_LINES_ON && s0.sides) || [s0]).forEach(function (s) { // @C68 @C49 an each-side pair: a line a side, behind PAIR_LINES_ON
        var line = el('div', 'done-line' + (s.miss ? ' miss' : '')); // @C68 ZERO-MISS: a set she logged as 0 reads as a miss on its one line (s.miss comes from a strength row only: with ZERO_MISS_ON, or one served on its miss line)
        line.appendChild(el('span', 'dl-t', (s.miss ? '✗ ' : '✓ ') + title + ' · ' + s.name)); // @C68
        line.appendChild(el('span', 'dl-v', s.val));
        sum.appendChild(line);
        });
      });
    }
    // D302: the later sets of a timed one-effort block print nothing; the tile's REPS already says how many, and its ▶ runs them.
    var oneCard = !rb.classList.contains('is-done') && (rb.classList.contains('is-next') || rb.classList.contains('is-later')) // @C49
      && rows.length > 0 && rows.every(function (r) { return r._f36 && r._f36.one; });
    rb.classList.toggle('w1-hid', oneCard);
    if (!oneCard && !rb.classList.contains('is-done') && (rb.classList.contains('is-next') || rb.classList.contains('is-later'))) { // @C49
      // Phil, on a real phone: "There are only sets one and two. There are no work sets for squat and
      // for split squat... so that's a pretty massive problem." The work sets existed — rule 1 was
      // HIDING every round past the next one, so a session he couldn't advance through looked like a
      // session with no work in it. Collapsing what's ahead is right; erasing it is not. Every
      // upcoming set now shows one line, so the shape of the session is always visible.
      var isNext = rb.classList.contains('is-next');
      var names = rows.map(function (r) { var s = r._sum && r._sum(); return s ? s.name : ''; }).filter(Boolean).join(' + '); // @C49
      var line = el('div', 'up-line');
      line.appendChild(el('span', 'dl-t', (isNext ? 'Next · ' : '') + title + (isNext ? ' — ' + names : ''))); // @C49
      var s0 = rows[0] && rows[0]._sum && rows[0]._sum();
      if (s0) line.appendChild(el('span', 'dl-v', s0.val)); // @C49
      sum.appendChild(line);
    }
  }
  // RULE 2 — one primary action per screen state, and rule 1 is what makes it unambiguous: exactly one
  // round is current, so "Log" has exactly one referent. The button names the numbers it is about to
  // record rather than saying "done", and stays disabled until every actual in the round is confirmed
  // (rule 2b) — the athlete cannot record a lift they did not do without passing through the number.
  // R665 item 5a — A TICK SHOWN IS A SET SAVED (Canon C68: 'A set has reps, time or distance above 0'). Linnea 12-11 21:47Z: her
  // Pro Agility Cuts row came with RX reps blank, no yards and no work_s, so the round's Log ticked four sets of 0 reps that the
  // server refused (Save.gs C68, refused_no_work) and the read-back dropped: four ✓ on her phone, nothing saved. Every path that
  // ticks a set (a row's ✓/Start/▶, the round's Log, the ▶ series, an untouched row logging its prescription) now asks this one
  // test first, the server's own: a set with no reps, time or distance above 0 is never ticked and never queued. The row stays
  // open and asks her for the number in the round Log's existing way (toast naming the row, flash, scroll, the reps box focused).
  // Reversing line: git revert of this commit (no switch is kept, row 618 item 9).
  function setHasWork(l) {// @C68
    function pos(v) { return v !== '' && v != null && Number(v) > 0; }// @C68
    return !!l && (pos(l.actual_reps) || pos(l.duration_s) || pos(l.duration_s2) || pos(l.distance)); // @C68
  }
  function askForWork(row) {// @C49
    if (row._askAnswer) { row._askAnswer(); return; }   // STAB-SIMPLE: a hold asks for its answer, not its reps (C68) @C68
    var bn = ((row.querySelector('.ex-name') || {}).textContent || '').trim(); // @C49
    miniToast(bn + ' needs its reps');
    var ri = row.querySelector('input.val[aria-label=reps]'), bf = (ri && ri.closest('.stepper')) || row.querySelector('.stepper.editable') || row.querySelector('.stepper') || row.querySelector('input.reps-in, input.dist-in'); // @C49
    if (bf) { bf.classList.add('flash'); setTimeout(function () { bf.classList.remove('flash'); }, 1200); } // @C49
    try { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (eS) {} // @C49
    var inp = bf && (bf.tagName === 'INPUT' ? bf : bf.querySelector('input')); // @C49
    if (inp) { try { inp.focus(); } catch (eF) {} } // @C49
  }
  function syncRound(rb) {
    if (!rb || !rb.classList || !rb.classList.contains('round')) return; // @no
    var btn = rb.querySelector('.roundlog'); if (!btn) return; // @no
    var rows = [].slice.call(rb.querySelectorAll('.ex-row')).filter(function (r) { return r._commit && !r._isDur; }); // @C49
    if (!rows.length) { btn.hidden = true; return; }// @C49
    btn.hidden = false;
    var title = rb.getAttribute('data-title');
    var pending = rows.filter(function (r) { return !r.classList.contains('done'); });
    if (!pending.length) {// @C43
      // Phil: "some of them have checkboxes, and some of them have logs... it's totally unpredictable
      // how you log workouts." So there is now exactly ONE control for a round in every state. A round
      // you already logged offers Update, which appends a correction (the server keeps the latest).
      btn.disabled = false;
      btn.classList.add('logged'); btn.classList.remove('tempo-locked');
      btn.textContent = 'Update ' + title;
      return;
    }
    btn.classList.remove('logged');
    // The button names the SET, never the exercise. Phil, 2026-07-27: after swapping he saw
    // "…90-90 Lift" in the button — "It should just say 'Log Set whatever number it is.'" So both the
    // prompt and the log label lead with the set number ("Set 1"), dropping the "(warm-up)" clutter.
    var setLabel = String(title || 'set').replace(/\s*\(.*\)\s*$/, '');   // "Set 1 (warm-up)" -> "Set 1" @C49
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
    btn.disabled = false;// @C49
    var ow = TEMPO_CELL_ON ? tempoOwed(pending) : null; btn.classList.toggle('tempo-locked', !!ow); // @C55 it stays tappable: a tap says which card, and saves a correction
    btn.textContent = ow ? tempoWhy(ow) : 'Log ' + setLabel;   // @C55
  }

  function refocus() {
    var box = PARK ? PARK.root : app, cards = [].slice.call(box.querySelectorAll('.slot'));   // row 944 find 4: a set logged behind another tab folds its kept rows @C55
    // First pass: per-slot done state. anyDone lets us tell a slot the athlete MOVED PAST (a later slot
    // has logged sets) from the one they're actually on now.
    var info = cards.map(function (card) {
      var rounds = [].slice.call(card.querySelectorAll('.round'));
      var doneCount = 0;
      rounds.forEach(function (rb) {
        var rows = [].slice.call(rb.querySelectorAll('.ex-row'));
        if (rows.length > 0 && rows.every(function (r) { return r.classList.contains('done'); })) doneCount++; // @C49
      });
      return { card: card, rounds: rounds, done: doneCount, total: rounds.length,
               allDone: rounds.length > 0 && doneCount === rounds.length, anyDone: doneCount > 0 };
    });
    // R929: tell the cached week what the calendar will show — 'started' once any row is checked,
    // 'done' when every row is. Stricter than the server's own rule (a standing log per complex), so
    // the phone never claims done before the server would. refocus() runs on every commit path.
    try {
      var allRowsR = [].slice.call(box.querySelectorAll('.ex-row'));
      if (SESSION && SESSION.session_id && allRowsR.length) {// @C49
        var doneRowsR = allRowsR.filter(function (r) { return r.classList.contains('done'); }).length;
        if (doneRowsR === allRowsR.length) patchWeekCacheStatus(SESSION.session_id, 'done'); // @C49
        else if (doneRowsR > 0) patchWeekCacheStatus(SESSION.session_id, 'started'); // @C49
      }
    } catch (eR9) {}
    // A collapsed, not-fully-logged complex: "X of Y done" if some sets landed (partial), else "not done"
    // (Phil, 2026-07-27: "five of the six were done… it shouldn't say not done").
    var partialLabel = function (x) { return x.done > 0 ? (x.done + ' of ' + x.total + ' done') : 'not done'; }; // @C49
    var lastActiveIdx = -1;
    info.forEach(function (x, i) { if (x.anyDone) lastActiveIdx = i; });   // last slot with any logged round @C49
    var seenCurrent = false;
    info.forEach(function (x, i) {
      var card = x.card, rounds = x.rounds, nowIdx = -1;
      rounds.forEach(function (rb, ri) {
        var rows = [].slice.call(rb.querySelectorAll('.ex-row'));
        var done = rows.length > 0 && rows.every(function (r) { return r.classList.contains('done'); });
        rb.classList.toggle('is-done', done);
        if (!done && nowIdx < 0) nowIdx = ri;// @C49
      });
      rounds.forEach(function (rb, ri) {
        rb.classList.remove('is-now', 'is-next', 'is-later');
        if (ri === nowIdx) rb.classList.add('is-now'); // @C49
        else if (nowIdx >= 0 && ri === nowIdx + 1) rb.classList.add('is-next'); // @C49
        else if (nowIdx >= 0 && ri > nowIdx + 1) rb.classList.add('is-later'); // @C49
        roundSummary(rb); syncRound(rb);
      });
      card.classList.remove('slot-done', 'slot-now', 'slot-later');
      card.classList.toggle('slot-last', i === info.length - 1);   // R589(b): the last complex's summary shows Begin
      var st = card.querySelector('.slot-state');
      if (x.allDone) {// @C49
        card.classList.add('slot-done');                 // fully logged -> collapsed, "done"
        if (st) st.textContent = 'done'; // @C49
      } else if (i < lastActiveIdx) {// @C49
        // a LATER slot has logged sets, so the athlete moved past this one. Collapse it: "X of Y done"
        // if partial, else "not done" — never "not started" (Phil, 2026-07-27).
        card.classList.add('slot-later');
        if (st) st.textContent = partialLabel(x);// @C49
      } else if (!seenCurrent) {// @C49
        seenCurrent = true; card.classList.add('slot-now');   // the slot the athlete is actually on -> expanded
        if (st) st.textContent = ''; // @C49
      } else {// @C49
        card.classList.add('slot-later');                 // not reached -> collapsed; partial-aware label
        if (st) st.textContent = partialLabel(x);// @C49
      }
    });
  }

  // R1003 (Phil 2026-09-12 09:5x, standing, verbatim: "a completed session opens read-only from the Sessions rows — what was
  // logged, never the plan. A past date with rows never reads 'no workout'."). A DONE session (the server's `readonly`, or
  // every slot's status done — older cached payloads) renders what the athlete DID: each logged set, each skip by reason,
  // a swap under the name performed; never the plan's unlogged sets as sets to log (an athlete's third Pullups set), never a
  // stepper, a timer or a Log button. Reversing line: delete the dispatch below and the DONE session renders as before.
  function isDoneSession(s) {
    if (!s) return false;// @no
    if (s.readonly) return true;// @C49
    var sl = s.slots || []; return sl.length > 0 && sl.every(function (x) { return String(x.status || '').toLowerCase() === 'done'; }); // @C67
  }
  function renderDone(s) {
    // R1208 (Phil 2026-09-21 A1: "The timer dies at completion, always."): the sid-matched early return of clearTimerBar kept his complex
    // timer counting on a workout the server had just marked done (09-20 23:1x). A done screen has no timer — stopped unconditionally.
    clearTimerBar(); if (TIMER_STAY_ON) chainCancelTransition();// @C49
    SESSION = s; ROW_REG = {}; SHOWN_NOTE = {};
    renderNav('wo');
    meta.textContent = woTitle(s) + ' · ' + s.date;
    if (meta.parentNode) Array.prototype.forEach.call(meta.parentNode.querySelectorAll('.hdr-dur'), function (n) { n.remove(); }); // @no
    app.innerHTML = '';
    var back = el('button', 'back', '← Calendar'); back.type = 'button';
    back.addEventListener('click', function () { loadHome(); });
    app.appendChild(back);
    app.appendChild(el('div', 'done-note', 'Completed — what you logged.'));
    // R1208: for the rest of the day it was done, one tap reopens it to log (his 09-20 Cossack sets); on another day the button is absent.
    if (!s.from_rows && s.date === regenToday()) {// @C67
      var ro = el('button', 'sum-back sum-reopen', '↩ Reopen workout'); ro.type = 'button';
      ro.addEventListener('click', function () { ro.disabled = true; reopenSession(s.session_id).then(function (ok) { if (!ok) ro.disabled = false; }); }); // @C67
      app.appendChild(ro);
    }
    var compSeen = 0, anySet = false;
    (s.slots || []).forEach(function (slot) {// @no
      var sec = el('section', 'done-slot');
      var label = slotLabel(slot.slot);
      if (!s.from_rows && /^Comp\s*\d/i.test(String(slot.slot || ''))) { compSeen += 1; label = 'Complex ' + compSeen; } // @C49
      sec.appendChild(el('div', 'done-slot-h', label));
      // C67: a card that holds sets of two exercises reads as two lines, each under its own name
      var lines = []; (slot.exercises || []).forEach(function (ex) { var by = {}, own = {}; Object.keys(ex.logged || {}).forEach(function (k) { var v = ex.logged[k], nm = v && (v.as || (ex.logged_as && v.variant)) ? String(v.variant || v.as) : '', g = nm ? (by[nm] = by[nm] || {}) : own; g[k] = v; }); // @C67
        var ks = Object.keys(by); if (!ks.length) lines.push(ex); else if (Object.keys(own).length || ex.skipped || ex.skipped_sets) lines.push(Object.assign({}, ex, { logged: own })); ks.forEach(function (nm) { lines.push(Object.assign({}, ex, { logged: by[nm], logged_as: nm, skipped: null, skipped_sets: null })); }); }); // @C67
      lines.forEach(function (ex) {// @no
        var row = el('div', 'done-ex');
        var nm = el('div', 'done-ex-name', titleName(ex.logged_as || ex.athlete_name || ex.display_name || ex.exercise)); // @C49
        if (ex.logged_as) nm.appendChild(el('span', 'done-ex-as', '(swapped from ' + titleName(ex.display_name || ex.exercise) + ')')); // @C49
        row.appendChild(nm);
        var sets = el('div', 'done-sets'), lg = ex.logged || {}, keys = Object.keys(lg); // @C49
        keys.sort(function (a, b) { var pa = a.split('|'), pb = b.split('|'); return (Number(pa[0]) - Number(pb[0])) || String(pa[1]).localeCompare(String(pb[1])); }); // @C49
        keys.forEach(function (k) {
          var p = k.split('|'), v = lg[k] || {}, hasL = v.load !== '' && v.load != null && Number(v.load) > 0; // @C67
          var txt = 'set ' + p[0] + (p[1] ? ' ' + p[1] : '') + ' · ' + (hasL ? v.load + ' × ' : '') + (v.reps === '' || v.reps == null ? '—' : v.reps); // @C67
          sets.appendChild(el('span', 'done-set', txt)); anySet = true;
        });
        var sk = ex.skipped_sets || {};// @C49
        Object.keys(sk).sort(function (a, b) { return Number(a) - Number(b); }).forEach(function (n) { sets.appendChild(el('span', 'done-set skip', 'set ' + n + ' · skipped (' + sk[n] + ')')); }); // @C49
        if (!keys.length && ex.skipped) sets.appendChild(el('span', 'done-set skip', 'skipped (' + ex.skipped + ')')); // @C49
        if (!sets.childNodes.length) sets.appendChild(el('span', 'done-none', 'no sets logged')); // @C49
        row.appendChild(sets);
        sec.appendChild(row);
      });
      app.appendChild(sec);
    });
    if (!anySet) app.appendChild(el('div', 'done-none', 'No sets were logged in this session.')); // @C49
    var back2 = el('button', 'back', '← Calendar'); back2.type = 'button';
    back2.addEventListener('click', function () { loadHome(); });
    app.appendChild(back2);
  }
  function render(s) {
    joinLogged(s); layOwn(s); // @C67 @C43
    if (isDoneSession(s)) return renderDone(s);// @C67
    if (SERIES && SESSION && s.session_id === SESSION.session_id && app.querySelector('.holding')) { SERIES.owed = s; if (SET_SAFE_ON) awaySets(s); return; }   // a late read never cuts a work complex's running clock: drawn when it ends @C55
    clearTimerBar(s && (s.session_id || s.date));   // same session re-rendering keeps its live timer @C49
    SESSION = s;
    if (PAIN_TILES_LR) painAreas();   // PAIN-WORDS: keep his Regions words for a Tell coach opened before any workout @C12
    ROW_REG = {}; SHOWN_NOTE = {};   // fresh registries per session render
    renderNav('wo');
    // PREFETCH the swap search library (and warm the backend) the instant a workout opens, so tapping
    // Swap and searching is immediate instead of the ~10s cold wait an athlete hit mid-set (Phil, 2026-07-27).
    // exerciseList() caches in memory + localStorage, so this fetches once and every later call is free.
    try { setTimeout(function () { exerciseList(function () {}, 'prefetch'); }, 0); } catch (e) {}// @no
    // S19 AC2: the athlete sees what they're signing up for before they start.
    // Duration gets its OWN LINE. Phil: "the title's cut off. The number of time for the workout is a
    // really key thing for the athlete, so that 34 minutes should be on a new line in the header, its
    // own line." Appending it to the title meant the long session name truncated and took the
    // duration with it — the one number the athlete plans their evening around.
    meta.textContent = woTitle(s) + ' · ' + s.date;   // R375: the header matches the tile they tapped @C16
    // REMOVE THE OLD ONE FIRST. This line lives in the HEADER, outside #app, so `app.innerHTML = ''`
    // below never cleared it — and render() runs again on every post-log refresh, so each logged set
    // stacked another "~46 min" under the title. Phil saw three, then five.
    if (meta.parentNode) {// @no
      Array.prototype.forEach.call(meta.parentNode.querySelectorAll('.hdr-dur'), function (n) { n.remove(); });
    }
    if (s.est_min && meta.parentNode) {// @C49
      meta.parentNode.insertBefore(el('div', 'hdr-dur', '~' + s.est_min + ' min'), meta.nextSibling);
    }
    app.innerHTML = '';
    var back = el('button', 'back', '← Calendar'); back.type = 'button';
    back.addEventListener('click', function () { loadHome(); });
    app.appendChild(back);
    // R606 slices 2-3: the chain belongs to ONE session; opening a different one ends it. The slot
    // list is rebuilt every render (fresh start closures over fresh cards); on/sid survive, so a
    // post-log refresh never kills a running chain (the R589 adoption keeps the live timer too).
    if (CHAIN.on && CHAIN.sid !== (s.session_id || s.date)) chainStop();// @C49
    CHAIN.list = []; CHAIN.due = false;
    CHAIN.switchS = Number(s.switch_s);   // his Thresholds complex_switch_min x 60, on every session payload (small/Serve.gs)
    // R685: a reload killed the chain silently — re-adopt a remembered running chain for THIS
    // session (bounded 3h; the athlete restarts the current complex, advances chain from there).
    if (!CHAIN.on && chainRecall(s.session_id || s.date)) {// @C49
      CHAIN.on = true; CHAIN.sid = s.session_id || s.date; requestWake();// @C49
    }
    var beginWo = el('button', 'begin-wo', 'Begin Workout'); beginWo.type = 'button';
    // R685 tell (staged): an armed chain used to render as NOTHING (the button just hid), so
    // "running" and "never started" looked identical — the exact ambiguity behind Phil's
    // trailing-rest-only report. The button now becomes a quiet running strip instead of
    // vanishing; when the chain dies (expiry, other session), the tappable button returns.
    function chainTell() {
      if (CHAIN.on && CHAIN.sid === (s.session_id || s.date)) {// @C49
        beginWo.textContent = 'Workout running'; beginWo.classList.add('chain-on'); beginWo.disabled = true; // @C49
      } else {
        beginWo.textContent = 'Begin Workout'; beginWo.classList.remove('chain-on'); beginWo.disabled = false;
      }
    }
    beginWo.addEventListener('click', function () {
      if (!CHAIN.list.length) return;// @C49
      CHAIN.on = true; CHAIN.sid = s.session_id || s.date; CLOCK_DAY = ymd(new Date()); requestWake(); chainRemember();// @C49
      try { localStorage.setItem('bp_begun_' + CHAIN.sid, '1'); } catch (eBg) {} // the day is begun at her Begin tap, in every later page life (C43) @C43
      // RESET 10-13 (REFUSALS.md row 11): the Begin tap is the dynamic freeze's first mark — one fire-and-forget event_begin row, never an error
      try { reportError('event_begin', 'Begin Workout ' + (s.session_id || s.date), 'begin-wo', '', false); } catch (eBegin) {} // @C52
      // start at the first slot with unlogged work, so a resumed workout begins where the athlete is
      var target = null;
      for (var ci = 0; ci < CHAIN.list.length; ci++) if (!CHAIN.list[ci].doneAll()) { target = CHAIN.list[ci]; break; }// @C49
      (target || CHAIN.list[0]).start();// @C49
      chainTell();
    });
    chainTell(); CHAIN.tell = chainTell;   // a sleep that ends the workout's clock gives the button back (sleptOver) @C49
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
      if (/^Comp\s*\d/i.test(String(slot.slot || ''))) { compSeen += 1; sLabel = 'Complex ' + compSeen; } // @C49
      head.appendChild(el('h2', 'slot-title', sLabel));   // "Warm Up 1" / "Complex 1"
      var timerNode = el('span', 'timer');
      // "Begin complex · 3:00" — a check means "I already did that set", so the timer can't
      // auto-start off one; it needs an explicit "I'm starting now". The label says what it does
      // and how long the complex runs, so it reads without a coach standing there.
      var ivs = (slot.round_intervals_s && slot.round_intervals_s.length) ? clockRounds(slot.round_intervals_s, slot.last_rest_s) : [slot.interval_s || 0];// @C55 @C31
      // R606 (Phil 2026-08-28): "Begin" alone is ambiguous next to Begin Workout — every complex's
      // independent start is labeled "Start Complex"; a warm-up slot says what IT is.
      var isComp = /^Comp\s*\d/i.test(String(slot.slot || '')); // @C49
      var startWord = isComp ? 'Start Complex' : (/^W\s*U\s*p?\s*\d/i.test(String(slot.slot || '')) ? 'Start Warm Up' : 'Start'); // @C49
      var startBtn = el('button', 'tstart', startWord); startBtn.type = 'button';
      var pauseBtn = el('button', 'pause', '⏸'); pauseBtn.type = 'button'; pauseBtn.hidden = true;
      // F14 (A63 pass, Phil 2026-11-04): the Profile's own ⓘ beside Complex 1 opens the timer lesson and a tap closes it;
      // nothing moves for a kid who never taps it. Complex 1 alone, the one he passed.
      var timerLesson = null;
      if (F14_TIMER_INFO && isComp && (compSeen === 1 || F51_EVERY_COMPLEX_INFO)) {   // F51: every complex @C49
        var infoBtn = el('button', 'p-info', 'ⓘ'); infoBtn.type = 'button'; infoBtn.title = 'How the complex timer works';
        timerLesson = el('div', 'p-clk-n slot-lesson', F45_LESSON_OPEN ? COMPLEX_TIMER_LESSON_A91 : COMPLEX_TIMER_LESSON); timerLesson.hidden = true;   // D426: opens only on the athlete's ⓘ tap @C49
        infoBtn.addEventListener('click', function (ev) { ev.stopPropagation(); timerLesson.hidden = !timerLesson.hidden; });
        timerLesson.addEventListener('click', function () { timerLesson.hidden = true; });
        head.classList.add('has-info'); head.appendChild(infoBtn);
      }
      head.appendChild(startBtn); head.appendChild(timerNode); head.appendChild(pauseBtn);
      card.appendChild(head);
      if (timerLesson) card.appendChild(timerLesson);// @C49
      // Round titles in interval order, so the pinned bar can say "Complex 1 · Set 3".
      var roundTitles = [];
      (function () {
        var aSideX = slot.exercises[0], maxX = 0;
        slot.exercises.forEach(function (ex) { if (ex.sets.length > maxX) maxX = ex.sets.length; });// @C49
        for (var q = 0; q < maxX; q++) {
          var aS = aSideX && aSideX.sets[q];
          roundTitles.push('Set ' + (q + 1) + (aS && aS.kind === 'warmup' ? ' (warm-up)' : '')); // @C49
        }
      })();
      // R589 — RE-ADOPT, NEVER RE-OFFER. If this slot's timer is the one already counting, the new
      // header takes over the LIVE timer and hides its own "Begin complex": tapping that button
      // restarted the complex at set 1, which is how a post-log refresh cost an athlete her place
      // mid-complex. Identity is the Plan's slot id, not the displayed label (labels renumber).
      var slotKey = String(slot.slot || sLabel);// @no
      if (isComp) card._comp = slotKey;// @C55
      var timer = liveTimerFor(slotKey, s.session_id || s.date);// @C49
      if (timer) { timer.adopt(timerNode, pauseBtn); startBtn.hidden = true; }// @C49
      function clock() { return timer || (timer = makeTimer(timerNode, pauseBtn, ivs, sLabel, roundTitles, slotKey)); }   // made when asked for: a work complex never asks (workRows) @C55
      var swapClock = { reprice: function (arr, all) {   // a swap re-prices the complex timer; back on timed work there is none @C55
        if (!workRows(card)) { clock().reprice(arr, all); if (all) startBtn.textContent = startWord + ' · ' + fmt(arr[0]); return; }// @C55 a skip: the button says the clock's first round, as a reopen does
        if (timer && ACTIVE_TIMER === timer) { clearTimerBar(); startBtn.hidden = false; }// @C55
      } };
      startBtn.addEventListener('click', function () {
        if (timerLesson) timerLesson.hidden = true;// @C49
        var work = workRows(card), first = work && work.filter(function (r) { return !r.classList.contains('done'); })[0]; // @C55
        if (work) { if (first) startTimedWork(first); return; }// @C55
        clock().start(); startBtn.hidden = true;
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
        if (!startBtn.hidden) startBtn.click();// @C49
      });
      slotSum.appendChild(sumBegin);
      slotSum.addEventListener('click', function () { card.classList.toggle('open'); }); // @C49
      card.appendChild(slotSum);
      // R606: this slot's seat in the workout chain — start through the startBtn path (one timer
      // authority).
      CHAIN.list.push({
        key: slotKey,
        start: function () { card.classList.add('open'); if (workRows(card) && this.doneAll()) chainAdvance(slotKey); // @C55
          else if (TIMER_STAY_ON && workRows(card) && (PARK || !card.isConnected)) { clearTimerBar(); CHAIN.due = true; }   // a work complex logs its own sets: it never starts behind another tab, it waits for the athlete's Start Complex @C68
          else if (!startBtn.hidden) startBtn.click(); }, // @C49 @C55
        doneAll: function () {
          var rows = card.querySelectorAll('.ex-row');
          return rows.length > 0 && card.querySelectorAll('.ex-row:not(.done)').length === 0; // @C49
        }
      });

      var body = el('div', 'sets');
      var aSide = slot.exercises[0];
      // round_offset deals the B-sides into CONSECUTIVE rounds so a complex is never a trio — see the
      // note in LoggerApi buildSession. Older payloads have no offset; `|| 0` keeps them rendering as
      // they always did, so a stale cached session degrades to the old layout rather than vanishing.
      var maxSets = 0;
      slot.exercises.forEach(function (ex) {
        var end = (ex.round_offset || 0) + ex.sets.length;// @C49
        if (end > maxSets) maxSets = end;// @C49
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
        var title = 'Set ' + (r + 1) + (isWarmRound ? ' (warm-up)' : ''); // @C49
        roundBox.setAttribute('data-title', title);   // the NOW tag and the collapsed lines both read this
        roundBox.appendChild(el('div', 'round-title', title));
        var count = 0;
        slot.exercises.forEach(function (ex) {
          var o = ex.round_offset || 0;// @C49
          if (r >= o && r - o < ex.sets.length) {// @C49
            roundBox.appendChild(exerciseRow(slot, ex, ex.sets[r - o], swapClock, ex === aSide)); count++;// @C49
          }
        });
        if (count > 1) roundBox.classList.add('paired'); // @C49
        // "collapse set to be shorter if no goal" — but the goal lane is dropped for the ROUND, never
        // for a single row. A warm-up row (no goal) sitting beside a work row (goal) with different
        // lane counts would put their weights at different x, which is exactly the raggedness the
        // symmetry pass fixed. Collapse only when nothing in the round has a goal.
        var rr = [].slice.call(roundBox.querySelectorAll('.ex-row'));
        if (rr.length && rr.every(function (row) { return row.classList.contains('no-goal'); })) roundBox.classList.add('no-goal'); // @C49
        // One Log button per round (rule 2). Rounds made entirely of timed holds don't get one — the
        // hold's own ▶ IS the action, and you can't log a 45s hold you haven't stood through.
        var loggable = [].slice.call(roundBox.querySelectorAll('.ex-row')).some(function (r) { return r._commit && !r._isDur; }); // @C49
        // ALWAYS create the button (2026-08-06, j6): a round born all-timed-holds rendered no Log
        // control, so swapping a carry into a loggable lift left the round unloggable. The button
        // now always exists — hidden until syncRound (which already manages visibility) needs it.
        {
          var act = el('button', 'roundlog'); act.type = 'button'; act.disabled = true; // @C49
          act.hidden = !loggable;
          // `var act` is FUNCTION-scoped, and this runs inside the round loop — so every round's
          // handler closed over the SAME variable, which by click time held the LAST round's button.
          // Later rounds are normally disabled (their actuals aren't confirmed yet), so every button
          // read `disabled === true` and returned early: Phil's "It won't let me tap it, so I can't
          // log it" on a button that was visibly blue and enabled.
          // Capture THIS button explicitly, and read state off the event target as well.
          act.addEventListener('click', (function (rb, btn) {
            return function logTap() {
              if (btn.disabled) return;// @C49
              var late = [].slice.call(rb.querySelectorAll('.ex-row')).filter(function (r) { return r._later; }); if (late.length) { late.forEach(function (r) { if (r._later) r._later(true); }); miniToast('Tap Log again'); return; }   // the dose that waited is laid and seen before the set is logged: a blank set does not log (Phil 12-27) @C69 @C68
              var all = [].slice.call(rb.querySelectorAll('.ex-row')).filter(function (r) { return r._commit && !r._isDur; }); // @C49
              var pending = all.filter(function (r) { return !r.classList.contains('done'); });
              // LOG IS LOCKED until the tempo has played (C55, Phil 12-29): the tap says which card. A set already logged and changed since is saved, never locked @C55 @C43
              var ow = TEMPO_CELL_ON ? tempoOwed(pending) : null; if (ow) { all.forEach(function (r) { if (r.classList.contains('done') && !r.classList.contains('skipped') && r._edited && r._edited()) r._commit(); }); // @C43
                miniToast((((ow.closest('.ex-row').querySelector('.ex-name') || {}).textContent) || '').trim() + ': ' + tempoWhy(ow).toLowerCase()); try { ow.closest('.ex-row').scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (eT) {} return; } // @C55
              // ACCEPT-ON-TAP (2026-08-06): a shown value IS the athlete's answer. Only a truly
              // empty critical value blocks — with a toast naming it and a flash showing where.
              var blocked = null;
              (pending.length ? pending : all).forEach(function (r) {// @C49
                if (r._confirmed || blocked) return;// @C49
                var v = r._critVal ? r._critVal() : 1;// @C49
                // L181: only a REPS row may block. A weight row's blank/0 is a real answer and logs
                // as it stands — one unweighted lift must never strand its partners in the round.
                if (r._blocks === false || (v != null && v !== '' && Number(v) > 0)) { if (r._confirmActual) r._confirmActual(); else r._confirmed = true; } // @C49
                else blocked = r;
              });
              // R665 5a (C68): a row whose set would carry no reps, time or distance blocks the round too, touched or not.
              if (!blocked) blocked = (pending.length ? pending : all).filter(function (r) { return !r._askAnswer && r._workless && r._workless(); })[0] || null; // @C68
              // STAB-SIMPLE: a hold with no answer never holds its partners' sets back: its own commit saves nothing and marks it (C68 'the set does not log without it') @C68
              if (blocked) {// @C49
                // L185 — THE TOAST NAMES THE ROW THAT IS ACTUALLY DEMANDING (Phil 2026-08-15):
                // "90-90 Switch Weighted needs a weight", not a bare "Enter your weight first" that
                // the athlete attributes to whichever row they were looking at. Naming the exercise
                // here does NOT breach the 07-27 button ruling — that governs the control's LABEL;
                // this is the answer to "why did nothing happen?", and it is useless without the name.
                // AND SCROLL IT INTO VIEW (his (a) half). A flash on a row below the fold is a flash
                // nobody sees — which is the same failure as not naming it. (askForWork, R665 5a.)
                askForWork(blocked);// @C49
                return;
              }
              // ROW 874 (3) / 875 (2): every set logged without its tempo asks first; Log anyway re-runs this tap past the ask (C55).
              // UPDATE vs LOG. Skipping rows that are already `.done` made the "Update" button a
              // no-op: an already-logged round has no pending rows, so nothing was committed and the
              // correction never reached the server. Since the per-row checkmark is gone, that button
              // is now the ONLY way to fix a set you mis-entered — it has to re-commit everything.
              // Re-committing appends a fresh log_id; the server keeps the latest per set (hard rule 1:
              // Sessions is append-only, corrections append).
              // A set already done whose number the athlete has changed is saved by this tap too, with its partners still open: the button is the round's one door, and a change it left behind stood on the screen and nowhere else (C43 'a correction is a new line'; the attack of 12-26). An unchanged one writes nothing (its own commit reads the last numbers sent). Reversing line: pending alone @C43
              var edited = !pending.length ? [] : all.filter(function (r) { return r.classList.contains('done') && !r.classList.contains('skipped') && !!r._edited && r._edited(); }); // @C43
              (pending.length ? pending.concat(edited) : all).forEach(function (r) { r._commit(); });// @C43
              // COLLAPSE ON UPDATE, like a first-time log (#23). Reaching this round to edit it added
              // `.open` (round-sum click), and CSS only folds a done round when `is-done:not(.open)`.
              // A fresh log never had `.open`, so it collapsed; an edit left it set and the round stayed
              // expanded after Update. Committing is "I'm done with this round" either way — drop `.open`.
              rb.classList.remove('open'); // @C49
            };
          })(roundBox, act));
          roundBox.appendChild(act);
        }
        body.appendChild(roundBox);
      }
      card.appendChild(body);
      if (!workRows(card)) startBtn.textContent = startWord + ' · ' + fmt(ivs[0]);   // the complex timer's first interval; a work complex has none @C49 @C55
      app.appendChild(card);
    });
    serveLoggedSwaps();    // SWAP-SAVE: a lift whose logged sets are a swapped variant's opens on that card again @C69
    serveDefaultAlts(s);   // F24: a lift with the athlete's default alternate opens already on it @C69
    serveKeptSwaps();      // ROW 704 C1: the athlete's newest swap or back on this phone stands over a redraw @C69
    skipTimer(String(s.session_id), Object.keys(MARKED[String(s.session_id)] || {}));   // a copy older than a skip draws its old rounds @C55
    LC_SETS = {};   // LOG-CHECK: a fresh render reads only its own checks @no
    var finish = el('button', 'finish', 'Finish workout'); // @C49
    finish.addEventListener('click', function () {
      var total = document.querySelectorAll('.ex-row').length, n = document.querySelectorAll('.ex-row.done').length;
      if (!finish._lcAsked && n < total && !window.confirm((total - n) + ' of ' + total + ' sets aren’t checked off yet. Finish anyway?')) return; // @C49
      if (LOG_CHECK_ON && !finish._lcAsked) { finish._lcAsked = true; var lcOdd = logCheckOdd();   // LOG-CHECK: asked once, before the day is sent as done @A145
        if (lcOdd.length) { logCheckScreen(lcOdd, function () { finish.click(); }); return; } }// @A145
      if (C48_BLOCK_END && !finish._beatAsked) { finish._beatAsked = true; var owedF = beatOwed();   // C48-WORK-TIME: asked once, before the day is sent as done @C48
        if (owedF.length) { beatAskOwed(owedF, function () { finish.click(); }); return; } }// @C48
      beatCardDown();   // she goes on with a count still owed: the card comes down before the day is sent, that block is not judged @C48
      drain();   // flush the queue so the summary sees this session's sets @machine:save
      // Phil, after a full session: "i logged the workout, but complex 1 timer still going so that
      // should end if workout is ended". A rest timer counting down for a workout that is over is
      // just noise that follows you out of the gym.
      clearTimerBar(); chainStop();   // the countdown to a next complex too; the workout is over, so one she reopens offers Begin Workout again (it read 'Workout running' with no clock: attack 12-27) @C49 @C67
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
      var finSid = SESSION ? SESSION.session_id : ''; // @no
      sendComplete(finSid).then(function () {// @machine:save
        if (COMPLETE_ACKED[finSid]) weekDrop(finSid, 'done');   // ATTACK-P1: only on the server's real ok; a Finish still queued (offline, a busy drain) keeps the FINISH-CLOSE overlay and its date. R1385: a completion is a local change to the week; ROW 707 item 4 (OFF) keeps it held @machine:save
        fetchJson(readUrl() + '?action=week&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token) + '&bg=finish')   // LANE G (G5): she is on her summary; a calendar tap that joins it is timed as hers (R1637)
          .then(function (d) {
            if (d && d.ok && d.sessions && d.sessions.length) {// @no
              try { localStorage.setItem('bp_week_' + CACHE_V + '_' + athlete, JSON.stringify({ at: Date.now(), plain: weekPlain(d), sessions: d.sessions })); } catch (e) {}
            }
          });
      });
      // R635 (an athlete 2026-08-26): completion renders IMMEDIATELY from what the phone already knows,
      // and the server's richer summary UPGRADES it in place when it lands. The old shape —
      // 'Loading summary…' + a fetch with an empty catch — sat frozen for the summary's own
      // cold-build seconds and FOREVER on a failed fetch (the R631 stall class on the exit door).
      var sumScreen = newScreen();
      renderSummary(n, null);// @C49
      var sumRec = SUM_AT;   // r811 P5: this summary's record; a refusal behind that redraws it carries it to the new screen @C67
      if (FINISH_SUMMARY_BEHIND && finSid) BEHIND_CALL['summary|' + finSid] = 1;   // PHONE-TRACK2: the screen is up; the read below is behind her @machine:error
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
      var COMPLETION_SLOW_MS = 10000, COMPLETION_WATCHDOG_MS = 20000;// @machine:error
      var sumT0 = Date.now(), sumH0 = _hiddenMs(), sumSettled = false, sumReported = false;
      var _sumClock_ = function () {
        var ms = Math.max(0, Date.now() - sumT0), hid = Math.max(0, Math.min(ms, _hiddenMs() - sumH0));
        return { ms: ms, hid: hid, extra: 'ms=' + ms + ' hidden=' + hid,
                 said: hid >= ms / 2 ? ', the app was in the background for ' + (Math.round(hid / 100) / 10) + 's of it — no wait felt' : '' }; // @machine:error
      };
      setTimeout(function () {
        if (sumSettled || sumReported) return;// @machine:error
        sumReported = true;
        var ck = _sumClock_();
        reportError('completion_slow', 'summary still pending after ' + COMPLETION_WATCHDOG_MS + 'ms' + ck.said, finSid, ck.extra);   // R1330: finSid, never SESSION — the athlete may have left
      }, COMPLETION_WATCHDOG_MS);
      setTimeout(function () { var sumAsk = Date.now(); // @C68
        fetchJson(url).then(function (d) {
          delete BEHIND_CALL['summary|' + finSid]; if (d && d.ok && d.lifts) laySum(d, finSid, sumAsk); // @C67 @C68
          sumSettled = true;
          var sumMs = Date.now() - sumT0;
          if (sumMs > COMPLETION_SLOW_MS && !sumReported) {// @machine:error
            sumReported = true;
            var ck2 = _sumClock_();
            reportError('completion_slow', 'summary landed after ' + (Math.round(sumMs / 100) / 10) + 's' + ck2.said, finSid, ck2.extra);   // R1330: finSid, never SESSION
          }
          if (d && d.ok && SUM_AT === sumRec) SUM_AT[1] = d;   // r811 P5: the summary a reopen refused behind puts her back on @C67
          if (!isCurrent(sumScreen) && !(SUM_AT === sumRec && isCurrent(sumRec[2]))) return;   // the athlete moved on (her summary redrawn by a refusal behind is still hers); leave their screen alone @C49 @C67
          if (d && d.ok) renderSummary(n, d);            // any failure: the local completion stands @C49
        });
      }, 1200);// @no
    });
    app.appendChild(finish);
    if (FINISH_ON) { FIN_OPEN = String(s.session_id); finAsk(FIN_OPEN, 1200); }   // behind the workout she reads, never on her tap @C14
    refocus();   // rule 1: set the opening focus before the athlete sees anything
  }

  // Sweep payloads written by an older build. localStorage is small on iOS and a stale session that
  // can never be read again is pure cost.
  // P6 (GRADER 12-19 13:04): WHY A COPY WAS MISSING. (1) `hist` was not in this list, so every history copy of c7 and c8 stayed on her
  // phone for good (Phil's 12-19 16:28Z boot_stall: 35 copies, the first four listed bp_hist_c7/c8). (2) A CACHE_V bump swept the
  // exercise list too, whose shape no bump has changed: her first search after a build waited the whole read (Phil 16:29:01Z 4.1 s,
  // Grace 18:37:25Z 3.2 s, both with no copy). (3) A session copy was never dropped while CACHE_V stood (c8 stood 08-29..12-17), and
  // every copy write swallowed iOS's quota error, so a full phone stopped keeping ANY new copy, in silence. Now: every old-build copy
  // family is swept, the exercise list is carried to the new key, a session copy older than COPY_KEEP_MS goes (the calendar re-warms
  // what she still needs), and a copy write that hits the quota sheds old copies once and retries (copyPut). ONLY copies of what the
  // server holds: bp_(sess|week|prof|exlist|hist)_. Never her saves (the IndexedDB queue, bp_qmirror, bp_pending_completes,
  // bp_orphan_sets, bp_commit_sig, bp_f24_owed/served/off, bp_swaps|, bp_f37_beat, bp_begun_, bp_chain_on, bp_regen_) nor her sign-in.
  // Reversing line: COPY_CARRY = ''; COPY_KEEP_MS = 0; and drop `|hist` below.
  var COPY_CARRY = 'exlist';   // families whose payload the last CACHE_V bump did not change: carried, never re-fetched cold
  var COPY_KEEP_MS = 14 * 24 * 3600 * 1000;   // a session copy older than this is a day she is not going back to offline
  function copySweep(deep, keep) {   // deep: the quota path: also every history copy and session copies over a day old
    var kill = [], carry = [], now = Date.now(), cr = COPY_CARRY ? new RegExp('^bp_(' + COPY_CARRY + ')_') : null; // @no
    var openK = '', onK = ''; try { var oS = sessionStorage.getItem('bp_open_session') || ''; if (oS) openK = sessCacheKey(oS); } catch (eO) {} try { if (SESSION && SESSION.session_id) onK = sessCacheKey(SESSION.session_id); } catch (eN) {}   // P4 attack 7: the workout on her screen keeps its copy too, however it was opened (the Workout tab sets no bp_open_session)   // P4 attack 6: the workout she has open keeps its copy through any sweep, so an offline reload still opens it // @C43 @C68
    var rdN = 0; try { rdN = Number(localStorage.getItem('bp_round_days')) || 0; } catch (eR) {} // @C41 the server's round_days, never a typed count
    var wkOpen = null; try { var wkc = JSON.parse(localStorage.getItem('bp_week_' + CACHE_V + '_' + athlete) || 'null'); if (wkc && Array.isArray(wkc.sessions)) { wkOpen = {}; wkc.sessions.forEach(function (x) { if (x && x.session_id && String(x.status || '') !== 'done') wkOpen[String(x.session_id)] = true; }); } } catch (eW) { wkOpen = null; } // @C41 the days her calendar still offers
    for (var ki = 0; ki < localStorage.length; ki++) {
      var k = localStorage.key(ki); if (!k || k === keep || k === openK || k === onK) continue; // @C43
      if (!/^bp_(sess|week|prof|exlist|hist)_/.test(k) || /_epoch$/.test(k)) continue;   // nothing else is a copy; bp_hist_epoch is R1359's stamp that marks older history copies stale, never a copy (P4 attack 1, C43) @machine:save
      if (k.indexOf('_' + CACHE_V + '_') < 0) { (cr && cr.test(k) ? carry : kill).push(k); continue; } // @no
      if (deep && k.indexOf('bp_hist_') === 0) { kill.push(k); continue; } // @no
      if (k.indexOf('bp_sess_') === 0 && (COPY_KEEP_MS > 0 || deep)) { // @no
        var at = 0, cd = '', cj = null, pre = 'bp_sess_' + CACHE_V + '_' + athlete + '_', sk = k.indexOf(pre) === 0 ? k.slice(pre.length) : ''; try { cj = JSON.parse(localStorage.getItem(k)); at = Number(cj.at) || 0; cd = String((cj.session && cj.session.date) || ''); } catch (eA) { at = 0; } // @no
        var held = (cd && cd >= todayISO()) || (sk && !isDoneSession(cj && cj.session) && (wkOpen ? wkOpen[sk] : (rdN > 0 && cd && cd >= new Date(now - rdN * 864e5).toLocaleDateString('en-CA') && (localStorage.getItem('bp_begun_' + sk) || localStorage.getItem('bp_trained_' + sk)))) ) || (sk && pendingCompletes().some(function (x) { return x.sid === sk; })); // P4 attacks 8-10: a day not yet past keeps its copy; a past day keeps it while not done and still on her calendar (the server's week lists it not done; a day with a started row stays listed after its round closes, as main keeps every copy; never a typed count), or, with no week copy, while begun or logged here inside the server's round_days (bp_round_days); a Finish still queued keeps it @C43 @C68 @C41
        if (!held && now - at > (deep ? 24 * 3600 * 1000 : COPY_KEEP_MS)) kill.push(k); // @C43
      }
    }
    kill.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    carry.forEach(function (k) {   // bp_exlist_c8_<athlete> -> bp_exlist_c9_<athlete>, unless the new key already holds one
      try { var nk = k.replace(/^(bp_[a-z]+_)[^_]+_/, '$1' + CACHE_V + '_'), v = localStorage.getItem(k); localStorage.removeItem(k); if (v && !localStorage.getItem(nk)) localStorage.setItem(nk, v); } catch (e) {} // @no
    });
    return kill.length + carry.length;
  }
  var COPY_QUOTA_SAID = false;
  function copyPut(k, v) {   // a copy write: on the quota, shed old copies once and try again; say so once a page life (machine)
    try { localStorage.setItem(k, v); return true; } catch (e) {}
    try { copySweep(true, k); localStorage.setItem(k, v); return true; } catch (e2) {}
    if (!COPY_QUOTA_SAID) { COPY_QUOTA_SAID = true; try { reportError('copy_quota', 'the phone could not keep a copy (' + String(k).split('_').slice(0, 3).join('_') + ', ' + String(v).length + ' chars): storage full after shedding old copies', '', ''); } catch (e3) {} } // @machine:error
    return false;
  }
  try { copySweep(false); } catch (e) {}

  function load() {
    if (!cfg.WEBAPP_URL || cfg.WEBAPP_URL.indexOf('REPLACE_') === 0) return show('App not configured yet (WEBAPP_URL).', 'err'); // @machine:error
    if (!athlete || !token) return show('Missing athlete or token — open your personal link.', 'err'); // @machine:signin
    enrollDevice();   // R601: one-time invisible device enrollment; a no-op once enrolled
    try { setTimeout(fillProfileCopy, 4000); } catch (eFp) {}   // P3: behind the first paint, never on it
    var open = null; try { open = sessionStorage.getItem('bp_open_session'); } catch (e) {}
    if (open) return openSession(open);   // restore the workout a reload interrupted @C49
    loadHome();// @C49
  }

  // ---- Home = calendar of the athlete's sessions; tap a day to open that workout ----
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
  //      WHICH KEYS COUNT WAS READ, NOT GUESSED (2026-10-03 23:0x slot, a week read
  //      on the deployed backend @1065). The first cut of this guard also refused on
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
  var WEEK_FRESH_MS = 5 * 60 * 1000;// @C49
  // ROW 707 item 4 (KPI 4's last second, BUILT OFF, his A-id: it changes when she sees her calendar, C49). A Finish (the tap's own send and a queued
  // one landing) DROPPED the held calendar, so her next calendar opened on 'Loading your plan…' and waited the whole server trip (1-4 s on Apps Script
  // whatever the engine does). ON: the held calendar is kept, the finished day patched to done and the copy marked stale (weekTouch), so it paints at
  // once and the server's answer repaints it behind her; that refresh is tagged a background read (bg=week-held), the truth about who waits.
  // ON 12-19 (r811 P1, GRADER 12-19 13:04 'the primary goal'): only WHEN the calendar paints changes. The done day it paints is the one FINISH-CLOSE's queued
  // Finish already paints live (renderCalendar's pendingCompletes overlay); the screen and its words are the server's own once its answer lands.
  // P1 adds the server's two other moves to the copy so the refresh behind her changes nothing on screen: a Finish, on its real ok, lands the day on the
  // day she trained (Save.gs finish landOn; trainedStamp below) and a reopen puts it back to started (Save.gs _smallReopen_; `force`: a done day never
  // downgrades otherwise).
  // Reversing line: set WEEK_HELD_PAINT back to false.
  var WEEK_HELD_PAINT = true;// @C49
  function weekDrop(sid, status, force) {   // @C49
    try { var wk = 'bp_week_' + CACHE_V + '_' + athlete, raw = WEEK_HELD_PAINT && localStorage.getItem(wk); // @C49
      var td = ''; if (sid && status === 'done') { td = localStorage.getItem('bp_trained_' + sid) || ''; localStorage.removeItem('bp_trained_' + sid); } // @C67
      if (raw) { if (sid && status) { var o = JSON.parse(raw), lost = false; (o.sessions || []).forEach(function (s) { if (String(s.session_id) !== String(sid) || (s.status === 'done' && !force)) return; if (status === 'done' && !td) { lost = true; return; } s.status = status; if (td) s.date = td; }); // @C68
        if (lost) { localStorage.removeItem(wk); weekTouch(); return; }   // P4 attack 5: a Finish with no trained stamp (a full phone lost it) cannot know the day the server lands it on; the copy is dropped and the week marked stale, never painted on a guessed date @C68 @C67
        localStorage.setItem(wk, JSON.stringify(o)); } weekTouch(); return; } // @C67
      localStorage.removeItem(wk); weekTouch(); } catch (e) { try { localStorage.removeItem(wk); } catch (e2) {} weekTouch(); }   // P4 attack 4: a held copy that cannot be patched (a full phone) is dropped and the week marked stale, never painted as the day it was @C67 @C43
  }
  // ATTACK-P1 (REAL): the server lands a finished day on the day she trained (Save.gs finish landOn: her newest set's day), not on the day she tapped
  // Finish. The phone's half: each line she queues stamps its session with the phone's calendar day of the tap (C68 'The athlete's day is the phone's
  // calendar day'), newest wins; weekDrop moves the day there on the Finish's real ok, and with no stamp leaves the date where it is. Records only: no
  // save reads it. Reversing line: delete trainedStamp's call in qAdd.
  function trainedStamp(row) { try { if (!row || !row.session_id) return; var k = 'bp_trained_' + row.session_id, d = ymd(new Date(Number(row._q_at) || Date.now())); if ((localStorage.getItem(k) || '') < d) { try { localStorage.setItem(k, d); } catch (eQ) { if (typeof copySweep === 'function') { copySweep(true); localStorage.setItem(k, d); } } } } catch (e) {} }   // P4 attack 5: a full phone sheds old copies once and retries, as copyPut does; still full, weekDrop drops the held copy @C68
  var WEEK_BOOTED = false;
  var WEEK_DREW_DATED = false;   // set by renderCalendar: did the paint put at least one DATED row on the grid
  function weekEpoch() { try { return Number(localStorage.getItem('bp_week_epoch')) || 0; } catch (eWE) { return 0; } } // @no
  function weekTouch() { try { localStorage.setItem('bp_week_epoch', String(Date.now())); } catch (eWT) {} }
  function weekCacheFresh(at) { var n = Number(at) || 0; return n > 0 && (Date.now() - n) <= WEEK_FRESH_MS && n >= weekEpoch(); }// @C49
  function weekPlain(d) { return !(d && d.bw_missing); }   // see condition 2 above: bw_missing is the only week key that draws anything the sessions repaint does not @C49
  try { window.BP_weekFresh = weekCacheFresh; } catch (eWS) {}   // j70 seam
  try { window.BP_weekDrop = weekDrop; } catch (eWD) {}   // ROW 707 item 4 rig seam (qa/reports/r707/kpi4/held-week.mjs) @no
  // R564: the server ACK is the truth about a move, so the cached week adopts it immediately.
  // loadHome instant-paints that cache, and its refresh path deliberately keeps the paint on a
  // server hiccup — which, right after a move (the server just wrote the Plan and rebuilt Coach
  // View), is the likeliest moment for one. Without this patch the pre-move cache repaints and the
  // athlete watches a date the server has already changed.
  function patchWeekCacheDate(sessionId, toDate) {
    try {
      var k = 'bp_week_' + CACHE_V + '_' + athlete;
      var raw = localStorage.getItem(k); if (!raw) return;// @no
      var obj = JSON.parse(raw);
      (obj.sessions || []).forEach(function (s) {// @no
        if (String(s.session_id) === String(sessionId)) s.date = String(toDate);// @C49
      });
      localStorage.setItem(k, JSON.stringify(obj));
      weekTouch();   // R1385: the phone changed the week itself — the next loadHome reads the server, not this guess
    } catch (e) { try { if (k) localStorage.removeItem(k); } catch (e2) {} }   // P4 attack 3: a patch that cannot be written drops the week copy @C43
  }
  // R929 (Phil 2026-09-06, "the lagging checkmark"): the phone's cached week adopts the status the
  // server will report the instant a commit changes it — planned -> started on the first set, -> done
  // when every row is checked — so the calendar's instant paint after Back is already right. The
  // server kills its own week key on the same flip (_statusFlipKeys_); this is the phone's half.
  // Never downgrades: a session the server already reports done stays done.
  function patchWeekCacheStatus(sessionId, status) {
    if (FIRST_WEEK_ON) try { localStorage.setItem('bp_fw_began_' + athlete, '1'); } catch (eFw) {} // @C43 a set logged on this phone: she has started, whatever the week read says yet
    try {
      var k = 'bp_week_' + CACHE_V + '_' + athlete;
      var raw = localStorage.getItem(k); if (!raw) return;// @no
      var obj = JSON.parse(raw), changed = false;
      (obj.sessions || []).forEach(function (s) {// @no
        if (String(s.session_id) === String(sessionId) && s.status !== 'done' && s.status !== status) { s.status = status; changed = true; } // @C49
      });
      if (changed) { localStorage.setItem(k, JSON.stringify(obj)); weekTouch(); }   // R1385: a local status flip supersedes the clock @machine:save
    } catch (e) { try { if (k) localStorage.removeItem(k); } catch (e2) {} }   // P4 attack 3: a flip that cannot be written drops the week copy (the throw also skipped weekTouch) @C67 @C43
  }
  function weekDroppedOpenDay(data) { // the open workout is a day the fresh week does not list, and nothing of it is begun (C42, C43) @C42 @C43
    var s = SESSION, sid = s && s.session_id, k = NAV && NAV.querySelector('.nav-b.on'); if (!sid || !k || k.dataset.k !== 'wo') return false; // @no
    if (!data || !data.ok || !data.sessions || !data.sessions.length || data.sessions.some(function (x) { return x && x.session_id === sid; })) return false; // @C42
    if (TOUCHED_SID[sid] || (CHAIN.on && CHAIN.sid === sid) || isDoneSession(s) || sessionHasLoggedSets(s)) return false; // @C43
    for (var k in LOCAL_DONE) if (LOCAL_DONE[k] && k.indexOf(sid + '|') === 0) return false; // a set queued in an earlier page life (C43 'not yet sent counts as logged') @C43
    if (pendingCompletes().some(function (x) { return x.sid === sid; })) return false; // a Finish still in her queue (C43 'Begin or Finish tap') @C43
    try { if (localStorage.getItem('bp_begun_' + sid)) return false; } catch (eBg) {} // a Begin tap of any page life, however old (C43) @C43
    return (s.slots || []).every(function (x) { var t = String(x.status || 'planned').toLowerCase(); return t === 'planned' || t === ''; }); // @C43
  }
  function loadHome() {
    // Takes a screen ticket like every other loader. Without one, a slow week fetch resolving AFTER the
    // athlete opened a workout ran renderCalendar over the top of it — and renderCalendar sets
    // SESSION = null, so the very next set they logged silently did nothing (mkLog has no session to
    // attach it to). That is Phil's "I couldn't log sets 1 through 6" and "couldn't even update and
    // log set 3": the set was not rejected, it was dropped by a screen the athlete had already left.
    parkAway();   // row 941 (1) @C55
    var mine = newScreen(); HOME_SCREEN = mine;   // FINISH-CLOSE: completeLandedWeek repaints only this screen
    // Same instant-paint as openSession: the calendar is the FIRST thing an athlete sees, so it must
    // never sit on a spinner waiting for a cold backend build.
    var cachedWk = null, cachedWkAt = 0, cachedWkPlain = false;
    try {
      var raw = localStorage.getItem('bp_week_' + CACHE_V + '_' + athlete);
      var rawO = raw ? JSON.parse(raw) : null;// @no
      cachedWk = rawO ? rawO.sessions : null; cachedWkAt = rawO ? rawO.at : 0; cachedWkPlain = !!(rawO && rawO.plain === true);// @no
    } catch (e) {}
    if (cachedWk && cachedWk.length) { renderCalendar(cachedWk); prefetchNext(cachedWk, cachedWkAt); } else show('Loading your plan…'); // @C49
    // R1385: the calendar is PAINTED with a dated grid and its payload is fresh, plain and
    // un-superseded — there is nothing a cold round trip can add, so no request is made. See the block
    // above patchWeekCacheDate for why each of the four conditions is there; drop any one of them and
    // the skip buys speed with either accuracy (goal 1) or the stale-client self-heal.
    if (WEEK_BOOTED && cachedWk && cachedWk.length && cachedWkPlain && WEEK_DREW_DATED && weekCacheFresh(cachedWkAt)) {// @C49
      try { window.BP_weekSkips = (window.BP_weekSkips || 0) + 1; } catch (eWk) {}   // j70 seam @no
      return;   // renderCalendar above already set the nav and the screen — this path draws nothing new
    }
    WEEK_BOOTED = true;
    var wkUrl = readUrl() + '?action=week&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token);// @no
    bwLaterDrain();   // a Not now this phone could not send leaves now @machine:save
    if (bwMonthOwed()) wkUrl += MONTHLY3_ON ? '&bwq=3' : '&bwq=1';   // row 895: the monthly card would ask on this answer, so the engine is asked whether her bodyweight was set this month @C49
    if (cachedWk && cachedWk.length) wkUrl = bpTagRead(wkUrl, WEEK_HELD_PAINT ? 'week-held' : 'painted');   // LANE G (G5): her calendar is painted from her copy above, so this read is behind her   // ROW 707 item 4 (OFF): she is looking at her painted calendar @C49
    fetchJson(wkUrl)
      .then(function (data) {
        if (data && data.pwa_ver) versionHandshake(data.pwa_ver);   // stale-client self-heal (P0 2026-08-12) @no
        var pz0 = pausedLine(), pzAgain = function () { if (isCurrent(mine) && cachedWk && cachedWk.length && pausedLine() !== pz0) renderCalendar(cachedWk); }; // @C51 @C49 a week answer that paints nothing else repaints her held calendar when his line moved under it (ATTACK-2 find 1: a held copy and no sessions painted nothing, so a newly paused athlete read no line on that open and a cleared one kept it one open too long)
        if (data && (data.error === 'offline' || data.error === 'server')) { // @machine:error
          pausedTake(null); pzAgain(); // @C51 no word from the engine: the kept line is judged on the phone's own day (pausedLine)
          if (!cachedWk && isCurrent(mine)) show(data.error === 'server' ? SERVER_HICCUP : 'Offline — reconnect to see your plan.', 'err'); // @machine:error
          return;
        }
        // Cache the week regardless — it is good data. Only DRAW if the athlete is still here.
        if (data.ok && data.sessions && data.sessions.length) {// @no
          try { if (!copyPut('bp_week_' + CACHE_V + '_' + athlete, JSON.stringify({ at: Date.now(), plain: weekPlain(data), sessions: data.sessions }))) localStorage.removeItem('bp_week_' + CACHE_V + '_' + athlete); } catch (e) {}   // P6; P4 attack 3: never leave the older week in its place @C43
        }
        firstWeekTake(data); // @C44 her Start Date, for the first-week cards
        pausedTake(data); // @C51 taken where the week is kept, before the 'still here' test: a read that answers while she is on another screen moves the one paused state too, so a cleared cell's line goes with that read (ATTACK-1 find 4: it was taken after the return below, and the fresh copy then painted the old date for 5 minutes)
        // 12-17 (June 23:18Z, C41/C42/C51): she tapped a day on the calendar the phone held, 1.8 s before this answer, and began a
        // closed round's day. The server's week (C42: done and begun days, the open round and the next) no longer lists the day open
        // on her screen; she has not begun it (C43: 'opening it is not beginning it'): she goes back to this calendar. A Begin, a tap
        // or any slot not planned keeps her where she is (C43). Reversing line: delete this line.
        if (!isCurrent(mine) && weekDroppedOpenDay(data)) { SESSION = null; loadHome(); return; } // row 944 find 6: a dropped day is left, never kept @C42 @C51
        if (!isCurrent(mine)) return;// @C49
        // R601 self-heal: a REVOKED device token gets ok:false here — drop it, fall back to the
        // bookmark's link token, and retry ONCE. A genuinely dead link still shows the denial.
        if (!data.ok && tokenRejected()) { loadHome(); return; }// @machine:signin
        if (!data.ok) { pzAgain(); if (!cachedWk) show('Access denied — check your link.', 'err'); return; } // @machine:signin
        if (!data.sessions || !data.sessions.length) {// @C49
          if (!cachedWk) {// @C49
            // A not-yet-started athlete (an athlete, an athlete) has no program until their start date — tell them
            // WHEN it begins instead of a bare "no workouts" (Phil 2026-07-28). Past/absent start -> generic.
            var sd = data.start_date, today2 = todayISO();
            if (sd && sd > today2 && !(pausedLine() && WEEK_PAUSED > String(sd))) {// @C49 @C51 a paused new athlete whose Paused until is later than her Start Date reads his pause line below, never a start date no round is built on (GRADER 12-22 10:57 (3)(5))
              var p2 = String(sd).split('-'), dd = new Date(+p2[0], +p2[1] - 1, +p2[2]);
              var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dd.getMonth()];
              var dow = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dd.getDay()];
              show('Your program starts ' + dow + ', ' + mon + ' ' + dd.getDate() + '. See you then! 💪');
            } else if (data.round_pending) {// @C49
              // L120 FAIL SOFT (Phil 2026-08-11): a round generation refused by the lawfulness gate
              // must never read as "you have nothing". The kid did everything right — he finished his
              // round. The refusal is ours and it pages the morning report, not him.
              show(pausedLine() || 'Nice work — you finished the round! 💪 Your next one is being built. Check back soon.'); // @C51 @C49 a paused athlete: his line in place of this sentence (his pass 07:03)
            } else if (F49_INJURY_INTAKE && data.first_board_building) { show(pausedLine() || 'Building your first workout — about ' + (Number(data.first_board_minutes) || 5) + ' minutes. Keep this open, or come back.'); // @A124 @C51 @C49 a paused athlete: his line (GRADER 12-22 09:06 row 918 (2): the same case)
            } else { show(pausedLine() || 'No workouts scheduled yet.'); } // @C49 @C51 a paused athlete: his line (row 918 (2))
          } else pzAgain(); // @C51 @C49 the ordinary paused case (her round over, no sessions, a pause) on a phone holding a week copy
          // BW card renders on the pre-start screen TOO (found before it bit: an athlete opening his
          // invite link SUNDAY would have hit this early return and never seen the card; the setup
          // is one tap whenever he first opens, not gated on sessions existing).
          if (data.bw_missing) renderBwIntake(data);// @A124
          return;
        }
        if (Number(data.round_days) > 0) { WEEK_ROUND_DAYS = Number(data.round_days); try { localStorage.setItem('bp_round_days', String(WEEK_ROUND_DAYS)); } catch (eRd) {} } // @C41
        WEEK_WIN_END = String(data.round_window_end || '');   // R1428: the move picker's ceiling, from the server's own window read @C41
        renderCalendar(data.sessions, data.next_round_preview, data.round_pending);
        prefetchNext(data.sessions, Date.now());
        // BW SELF-ENTRY (Phil 2026-08-29 launch ruling: the athlete types their own body weight;
        // the server writes BLANK cells only, so a coach-typed value is never touched). One quiet
        // card above the calendar; it disappears on success and never returns (planver bump drops
        // the flag from the next week payload).
        if (data.bw_missing) renderBwIntake(data);// @A120
        else if (BW_MONTHLY_ON) renderBwMonthly(data);   // A159: the monthly check-in (BW_MONTHLY_ON) @C49
        if (document.querySelector('.bw-intake')) firstWeekDown();   // one card at a time: a card that asks for a number goes first @C49
      });
  }
  // R796 HALF 2 (2026-09-02): the THREE-FIELD intake screen — Phil's spec verbatim: BW (required,
  // the overwrite door lives server-side and only while intake is incomplete) + Sex (M/F, blank-only
  // server-side — a coach-typed value renders LOCKED here, never as an editable field whose entry
  // would be discarded) + Sport/Position (picker; option list = Position Plan col A, riding the week
  // payload — rule 16, never hardcoded). Falls back to the original one-field BW card when the
  // payload predates the intake fields (older server), so no client/server deploy order can strand it.
  function renderBwIntake(data) {
    if (document.querySelector('.bw-intake')) return; // @no
    data = data || {};// @no
    var pf = data.intake_prefill || {};// @C49
    var sports = data.intake_sports || null;// @C49
    var threeField = !!data.intake_missing;// @C49
    var card = el('section', 'slot open bw-intake');
    card.appendChild(el('h2', 'slot-title', 'One-time setup'));
    var body = el('div', 'sets');
    body.appendChild(el('div', 'ex-note', 'Your body weight (lb) — your levels are computed from it:')); // @A120
    var inp = document.createElement('input');
    inp.type = 'number'; inp.inputMode = 'decimal'; inp.className = 'bw-in'; inp.min = 60; inp.max = 400; inp.placeholder = 'lb'; // @C49
    if (threeField && pf.bw) inp.value = String(pf.bw);// @C60
    body.appendChild(inp);   // the BW field sits under its own label, ahead of the sex/sport fields
    var sexSel = null, sportSel = null;
    if (threeField) {// @A120
      body.appendChild(el('div', 'ex-note', 'Sex assigned at birth:'));
      if (pf.sex) {// @C49
        body.appendChild(el('div', 'ex-note', pf.sex === 'M' ? 'Male — set by your coach' : 'Female — set by your coach')); // @C49
      } else {
        sexSel = document.createElement('select'); sexSel.className = 'bw-in';
        [['', 'Choose…'], ['M', 'Male'], ['F', 'Female']].forEach(function (o) { // @A120
          var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; sexSel.appendChild(op);
        });
        body.appendChild(sexSel);
      }
      body.appendChild(el('div', 'ex-note', 'Sport & position:'));
      if (pf.sport) {// @C49
        body.appendChild(el('div', 'ex-note', pf.sport + ' — set by your coach'));
      } else {
        sportSel = document.createElement('select'); sportSel.className = 'bw-in';
        var op0 = document.createElement('option'); op0.value = ''; op0.textContent = 'Choose…'; sportSel.appendChild(op0);
        sports.forEach(function (s9) {// @cell:Position_Plan
          var op9 = document.createElement('option'); op9.value = s9; op9.textContent = s9; sportSel.appendChild(op9);
        });
        body.appendChild(sportSel);
      }
    }
    var daysSel = null, startIn = null, spSel = null;
    if (G3_SETUP_DAYS_START && threeField && Number(data.intake_days) > 0) {// @A124
      body.appendChild(el('div', 'ex-note', 'Days a week you train:'));
      if (pf.days) body.appendChild(el('div', 'ex-note', pf.days + ' days a week — set by your coach')); // @C49
      else {
        daysSel = document.createElement('select'); daysSel.className = 'bw-in';
        var opD = document.createElement('option'); opD.value = ''; opD.textContent = 'Choose…'; daysSel.appendChild(opD);
        for (var dn = 1; dn <= Number(data.intake_days); dn++) { var opN2 = document.createElement('option'); opN2.value = String(dn); opN2.textContent = String(dn); daysSel.appendChild(opN2); } // @C60
        body.appendChild(daysSel);
      }
      if (MONTHLY3_ON && data.intake_sportdays) { // @C49
        body.appendChild(el('div', 'ex-note', 'Days a week you play your sport:')); // @C49
        if (pf.sportdays) body.appendChild(el('div', 'ex-note', pf.sportdays + ' days a week — set by your coach')); // @C49
        else body.appendChild(spSel = pickIn(0, 7, 0)); // left alone it saves 0 and is refused nothing (C60 names four picks, not this one) @C60
      }
      body.appendChild(el('div', 'ex-note', 'The day you start:'));
      if (data.start_date) body.appendChild(el('div', 'ex-note', String(data.start_date) + ' — set by your coach')); // @C49
      else { startIn = document.createElement('input'); startIn.type = 'date'; startIn.className = 'bw-in'; body.appendChild(startIn); }
    }
    var trSel = null;
    if (SETUP_TRAINED_ON && threeField && data.intake_trained) {// @C38
      body.appendChild(el('div', 'ex-note', 'Have you done strength training in the last 3 months?'));
      var trOpts = [['trained', 'Yes'], ['untrained', 'No, or hardly at all']];
      if (pf.trained) body.appendChild(el('div', 'ex-note', trOpts[pf.trained === 'untrained' ? 1 : 0][1] + ' — set by your coach')); // @C49
      else {
        trSel = document.createElement('select'); trSel.className = 'bw-in';
        [['', 'Choose…']].concat(trOpts).forEach(function (o) { var opT = document.createElement('option'); opT.value = o[0]; opT.textContent = o[1]; trSel.appendChild(opT); });
        body.appendChild(trSel);
      }
    }
    var injRows = [];   // F49-INJURY (A119b): one injury at a time; a region picked asks its pain now, 0 to 10; up to three
    if (F49_INJURY_INTAKE && threeField && data.intake_regions && data.intake_regions.length) {// @C12
      body.appendChild(el('div', 'ex-note', 'Any past injury?'));
      var addInj = el('button', 'p-more', '+ Add another injury'); addInj.type = 'button';
      var injSync = function () { var lastI = injRows[injRows.length - 1]; addInj.style.display = (injRows.length < 3 && lastI && lastI.sel.value) ? '' : 'none'; }; // @A120
      var injAdd = function () {
        if (injRows.length >= 3) return;// @C49
        var selI = document.createElement('select'); selI.className = 'bw-in';
        var opN = document.createElement('option'); opN.value = ''; opN.textContent = 'None'; selI.appendChild(opN); // @C49
        data.intake_regions.forEach(function (rg) { var opR = document.createElement('option'); opR.value = rg; opR.textContent = rg; selI.appendChild(opR); });
        var painL = el('div', 'ex-note', 'Pain there now? 0 = none … 10'), painS = document.createElement('select'); painS.className = 'bw-in';
        for (var pn = 0; pn <= 10; pn++) { var opP = document.createElement('option'); opP.value = String(pn); opP.textContent = String(pn); painS.appendChild(opP); } // @A120
        painL.style.display = painS.style.display = 'none'; // @C49
        selI.addEventListener('change', function () { painL.style.display = painS.style.display = selI.value ? '' : 'none'; injSync(); }); // @A120
        [selI, painL, painS].forEach(function (nd) { body.insertBefore(nd, addInj); }); injRows.push({ sel: selI, pain: painS }); injSync();
      };
      addInj.addEventListener('click', injAdd); body.appendChild(addInj); injAdd();
    }
    var save = el('button', 'roundlog', 'Save'); save.type = 'button';
    var note = el('div', 'ex-note', '');
    save.addEventListener('click', function () {
      var v2 = Number(inp.value);
      if (!v2 || v2 < 60 || v2 > 400) { note.textContent = 'Enter your weight in pounds (60–400).'; return; } // @C49
      var sexV = pf.sex || (sexSel ? sexSel.value : ''); // @cell:sex
      if (threeField && !sexV) { note.textContent = 'Choose Male or Female.'; return; } // @C60
      var sportV = pf.sport ? '' : (sportSel ? sportSel.value : '');   // a coach-set sport is never re-sent @C49
      if (threeField && !pf.sport && !sportV) { note.textContent = 'Choose your sport & position.'; return; } // @C60
      if (daysSel && !daysSel.value) { note.textContent = 'Choose how many days a week you train.'; return; } // @C60
      if (startIn && !startIn.value) { note.textContent = 'Choose the day you start.'; return; } // @C60
      if (trSel && !trSel.value) { note.textContent = 'Choose yes or no for strength training.'; return; } // @C38
      save.disabled = true; note.textContent = 'Saving…';
      var url = cfg.WEBAPP_URL + '?action=setintake&athlete=' + encodeURIComponent(athlete) + // @machine:save
          '&token=' + encodeURIComponent(token) + '&bw=' + encodeURIComponent(v2) +
          '&sex=' + encodeURIComponent(sexV) + '&sport=' + encodeURIComponent(sportV) + (daysSel ? '&days=' + encodeURIComponent(daysSel.value) : '') + (spSel ? '&sportdays=' + spSel.value : '') + (startIn ? '&start=' + encodeURIComponent(startIn.value) : '') + (trSel ? '&trained=' + encodeURIComponent(trSel.value) : '') + // @machine:save
          injRows.filter(function (q) { return q.sel.value; }).map(function (q, n) { return '&inj' + (n + 1) + '=' + encodeURIComponent(q.sel.value) + '&pain' + (n + 1) + '=' + encodeURIComponent(q.pain.value); }).join(''); // @machine:save
      fetchJson(url)
        .then(function (r2) {
          if (r2 && r2.ok) { card.remove(); loadHome(); }// @A124
          else { save.disabled = false; note.textContent = 'Could not save — try again.'; } // @machine:save
        })
        .catch(function () { save.disabled = false; note.textContent = 'Could not save — try again.'; });
    });
    body.appendChild(save); body.appendChild(note);
    card.appendChild(body);
    app.insertBefore(card, app.firstChild);// @C49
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
  // only when no copy of the day as it is served now exists, never over a tap in flight, silently (no render, no card, no report). The next workout is the
  // tile the calendar itself marks next (`wo-next`: the first open-round session not done). Reversing line: the two
  // `prefetchNext(...)` calls at the calendar's render sites.
  // ORPHANSID-PURGEUP (2026-11-03): A LIST OLDER THAN AN HOUR IS NEVER PREFETCHED FROM. A session id dies when a mint or a
  // re-row re-lays its round, and the phone held the dead one in a list the server served before that: 11-03 13:37Z Phil's
  // phone asked bg=prefetch for Phil_2026-11-02, killed by 03:06Z's re-lay, off its CACHED WEEK (loadHome paints it and used
  // to prefetch from it before the fresh week landed) — K4's session_not_found. All four measured dead asks (10-27/28 an athlete
  // x3, 11-03 Phil) came 5-10 h after the death, so every one rode a list over an hour old. `at` = when the server served
  // the list (the week cache's own `at`; omitted = served just now). Cost: an open on a stale cache warms the next workout
  // one week round trip later, off the fresh week. Reversing line: PREFETCH_TRUST_MS = Infinity.
  var PREFETCH_MARK = {}, PREFETCH_INFLIGHT = {}, PREFETCH_LAST = null, PREFETCH_LAST_AT = 0;   // K4-BGROT: the list the re-warm below re-asks with
  var PREFETCH_TRUST_MS = 60 * 60 * 1000;// @no
  function prefetchNext(sessions, at) {
    try {
      var servedAt = (at === undefined) ? Date.now() : (Number(at) || 0);// @no
      if (!(servedAt > 0 && Date.now() - servedAt <= PREFETCH_TRUST_MS)) return;// @no
      if (sessions && sessions.length) { PREFETCH_LAST = sessions; PREFETCH_LAST_AT = servedAt; }   // K4-BGROT: so the wake can re-ask the same question @no
      var todo = [];
      (sessions || []).forEach(function (s) { if (s && s.open_round && s.status !== 'done' && s.session_id) { PREFETCH_MARK[s.session_id] = s.mark || ''; todo.push(s.session_id); } }); // @C41 @C49
      if (!todo.length) return;// @no
      prefetchChain(PREFETCH_ROUND_ON ? todo : todo.slice(0, 1), 0);// @no
    } catch (ePf) {}
  }
  // PHONE-1208 (b1) (GRADER 12-08 04:48 row 479 item 10, "an open with no saved copy"): the calendar warmed ONE workout, the
  // tile it marks next. A tap on any other day of the open round found no copy and waited the whole server build (3.3-10.8 s
  // on 9 of 15 athlete-days since 12-01, qa/for-phil/PHONE-FELT.md). Flag on: after the next one lands, the chain warms the
  // round's other unstarted days, ONE AT A TIME (never more than one warm read in flight, the same footprint as today), each
  // only when the phone has no copy of it as it is served now (copyStands), and it stops the moment a workout is open (her saves own the connection then) or a
  // warm read fails (the wake re-warm below starts it again). Flag off: the list is the next workout alone, so this is
  // byte-for-byte the old single warm. No pixel moves. Reversing line: PREFETCH_ROUND_ON = false.
  var PREFETCH_ROUND_ON = true;    // ON 12-08 19:3x (GRADER 19:03 row 522; A140, A141 pass Phil 19:02)
  function prefetchChain(list, i) {
    try {
      var sid = '';
      for (; i < list.length; i++) {
        sid = list[i];
        if (PREFETCH_INFLIGHT[sid]) return;   // a warm of this list is already running; it walks on by itself (one in flight, never two) @no
        if (copyStands(sid)) { if (!PREFETCH_ROUND_ON) return; continue; } // @C13
        try { if (sessionStorage.getItem('bp_open_session') === sid) { if (!PREFETCH_ROUND_ON) return; continue; } } catch (eO) {} // @no
        break;
      }
      if (i >= list.length) return;// @no
      if (i > 0) { var openNow = ''; try { openNow = sessionStorage.getItem('bp_open_session') || ''; } catch (eO2) {} if (openNow) return; } // @no
      var next = function () { if (PREFETCH_ROUND_ON) setTimeout(function () { prefetchChain(list, i + 1); }, 0); };// @no
      PREFETCH_INFLIGHT[sid] = 1;
      var _pk = reopenAsk(sid);   // her reopen's hold, taken as the open's read takes it @C67
      // R1637: ... AND IT ASKS THE RIDE-ALONG QUESTION TOO (`regenAskParam`, R1612/A35 `pass`). Until
      // tonight this read was the ONE copy of the open's own question that did not carry `&regen_date=`,
      // which is why a tap could never join it and a cold open cost two builds of the same workout. With
      // the param on both, the pair differs by `&bg=prefetch` alone — the one thing the join key ignores
      // — so the tap joins this trip and is handed the status the card paints from, with no second read.
      fetchJson(readUrl() + '?action=session&athlete=' + encodeURIComponent(athlete) + '&session_id=' + encodeURIComponent(sid) + '&token=' + encodeURIComponent(token) + '&bg=prefetch' + regenAskParam(), 0)   // K4-BGROT: `0` tries. A prefetch is a cache warm and its retry is the kid's own tap, and the default two would re-enter `fetchJson` 1200 ms after the hide abort — on a page that is already freezing, which is the very call this row ends. bg=prefetch: a background call — its slowness reports as such, never as a wait (Phil 09-18 item 2) @no
        .then(function (data) { delete PREFETCH_INFLIGHT[sid]; if (data && data.ok && data.session && !copyStands(sid) && !(reopenHeld(sid, _pk) && isDoneSession(data.session))) cacheSession(sid, data.session); if (data && data.ok) next(); })   // r811 P5: a done answer under her unanswered reopen never replaces the reopened copy @C67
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
        if (document.hidden || !PREFETCH_LAST) return;// @no
        var openSid = ''; try { openSid = sessionStorage.getItem('bp_open_session') || ''; } catch (eW1) {} // @no
        if (openSid) return;// @no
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
    try { sessionStorage.removeItem('bp_open_session'); } catch (e) {} // @C49
    SESSION = parkKept() ? PARK.s : null; app.innerHTML = ''; renderNav('cal');   // row 941 (1): a kept workout's SESSION stays hers @C55
    // L132: a reload deferred mid-workout (versionHandshake) fires HERE — the calendar, with no live
    // session, is the safe point. The mark machinery below it still guarantees once-per-version.
    reloadOwed();
    meta.textContent = athlete + ' · pick a workout'; // @C42
    var open = [], nextOpen = [], logged = [];
    // FINISH-CLOSE (12-08 18:2x): a Finish still in her queue paints done, as her own tap's Finish screen does (R635); the server's
    // status wins once it answers, and a stale_complete drops the queue entry (so the tile reads open again). Reversing line: delete this.
    if (FINISH_CLOSE_DRAIN) { var pendSids = {}; pendingCompletes().forEach(function (x) { pendSids[x.sid] = 1; });// @C49
      sessions = (sessions || []).map(function (s) { return (pendSids[s.session_id] && s.status !== 'done') ? Object.assign({}, s, { status: 'done' }) : s; }); } // @C67
    if (DAY_MOVE_INSTANT) sessions = moveOverlay(sessions);   // DAY-MOVE-WAIT: a move still behind her is already on its new day @A148
    (sessions || []).forEach(function (s) {// @no
      if (s.next_round && s.open_round && s.status !== 'done') nextOpen.push(s);   // rolling-law unlock: tappable, next-round section @C49
      else if (s.open_round && s.status !== 'done') open.push(s); // @C42
      else if (s.status === 'done' || s.status === 'started') logged.push(s); // @C49
      // closed-round unlogged debris renders nowhere: not actionable, not logged (board items 9/11) @C49
    });
    function tile(s) {
      var b = el('button', 'wo st-' + (s.status === 'done' || s.status === 'started' ? s.status : 'planned')); // @C41
      b.type = 'button'; b.dataset.session = s.session_id;
      b.appendChild(el('div', 'wo-name', woTitle(s)));
      // R376 (Phil 2026-08-19): the status as a WORD, "a status rather than a color, or both": completed (faint) · started (no
      // "resume" — his words: "you don't need resume") · missed (still tappable inside the round's window; the word waits on his
      // word on C41, GRADER 12-11 05:47 row 587; his word, row 589 and A150: none) · not started.
      var bits = [s.status === 'done' ? 'completed' : s.status === 'started' ? 'started' : 'not started']; // @C41
      // R375: the anchors moved UP into the title; the theme word ("Full Body") lives here.
      if (s.top_ex && s.top_ex.length) bits.push(titlePhrase(s.name || s.theme || '')); // @C16
      if (s.est_min) bits.push('~' + s.est_min + ' min'); // @C49
      b.appendChild(el('div', 'wo-sub', bits.join(' · ')));
      b.addEventListener('click', function () { openSession(s.session_id); }); // @C42
      return b;
    }
    // DAY-GRID (Phil's calendar ruling 2026-08-12, restoring the original presentation): workouts
    // render ON their assigned dates — the engine dates them at mint (ECC -> UE -> TOTAL spacing)
    // and rolls any unlogged current-round session forward to today server-side, so nothing
    // strands, nothing reads "missed", and today is never empty mid-round. The switch icon moves a
    // workout to another day (the athlete's right). History scrolls
    // back above; the view anchors with today at the top; next round renders below.
    function dayRowFor(ds, grid, rowsByDate) {
      if (rowsByDate[ds]) return rowsByDate[ds];// @no
      var row = el('div', 'day-row'); row.dataset.date = ds;
      var g = el('div', 'day-g');
      var d = null; try { var pp = String(ds).split('-'); d = new Date(+pp[0], +pp[1] - 1, +pp[2]); } catch (e) {}
      g.appendChild(el('div', 'day-dow', d ? dowName(d) : '')); // @no
      g.appendChild(el('div', 'day-date', d ? ((d.getMonth() + 1) + '/' + d.getDate()) : String(ds))); // @no
      row.appendChild(g);
      var slot = el('div', 'day-wos'); row.appendChild(slot);
      row._slot = slot; rowsByDate[ds] = row; grid.appendChild(row);
      return row;
    }
    var grid = el('div', 'days'), rowsByDate = {}, todayStr = ymd(new Date()), todayRow = null;
    var dated = logged.concat(open).filter(function (s) { return s.date; });// @C49
    WEEK_DREW_DATED = dated.length > 0;   // R1385 condition 4: with a dated grid the `roundPending` line below is unreachable, so a cached repaint cannot freeze it
    try { window.BP_weekDrewDated = WEEK_DREW_DATED; } catch (eWD) {}   // j70 seam
    dated.sort(function (a, b) { return String(a.date) < String(b.date) ? -1 : 1; });   // oldest first: history above, today at anchor @C49
    // F2 (Phil 2026-08-13): ONE workout is ONE card. A started-unfinished session renders on TODAY and
    // nowhere else — the 2026-08-12 ruling put it on today's row *as well as* its own date, which gave
    // one workout two tiles, two places to look and two things to tap. The card carries its resume
    // label below. DONE rows never move: their date is the record (L123, dates are for logged work).
    function effDate(s) { return (s.status === 'started' && s.date !== todayStr) ? todayStr : s.date; } // @C49
    var allDates = [];
    dated.forEach(function (s) { var ed = effDate(s); if (allDates.indexOf(ed) < 0) allDates.push(ed); });// @C49
    allDates.sort();   // a resumed session lands today, which may be later than every logged date
    // slim rest rows only inside the round's future span (bounded — no desert, no phantom weeks)
    var lastOpenDate = open.length ? open.map(function (s) { return s.date; }).sort().pop() : null;// @C49
    if (lastOpenDate && todayStr < lastOpenDate) {// @C49
      var cur = new Date(); cur.setHours(0, 0, 0, 0);
      for (var gi = 0; gi < 14; gi++) {// @C49
        var dsG = ymd(cur);
        if (dsG > lastOpenDate) break;// @C49
        if (allDates.indexOf(dsG) < 0) allDates.push(dsG);// @C49
        cur.setDate(cur.getDate() + 1);
      }
      allDates.sort();
    }
    allDates.forEach(function (ds) {
      var row = dayRowFor(ds, grid, rowsByDate);
      if (ds === todayStr) { row.classList.add('today'); todayRow = row; } // @C49
    });
    var nextMarked = false;   // R376 (Phil's pick (a)): exactly ONE highlighted card — the next workout up
    dated.forEach(function (s) {
      var ed = effDate(s);
      var row = rowsByDate[ed] || dayRowFor(ed, grid, rowsByDate);// @C49
      var t = tile(s);
      // R376: the ONE accent marks the next workout UP — a missed session keeps its word and stays
      // quietly tappable (Phil: still doable inside the round's 7-day window), never the highlight (C41, A150: it reads as any day not begun).
      if (!nextMarked && s.open_round && s.status !== 'done') { t.classList.add('wo-next'); nextMarked = true; } // @C41
      // R376: no "resume" wording (Phil 2026-08-19: "you don't need resume — just put started");
      // the one-card-on-today placement itself (F2) is unchanged.
      if (s.open_round && s.status !== 'done') { // @C42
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
        if (DAY_MOVE_INSTANT && MOVE_BACK[String(s.session_id)]) {   // DAY-MOVE-WAIT: the move did not land; the day is back and says so @A148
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
      if (!rowsByDate[ds]._slot.childNodes.length) rowsByDate[ds]._slot.appendChild(el('div', 'wo-sub', 'rest')); // @C49
    });
    // C51 + C49, his line ONCE on this screen (ATTACK-1 finds 1, 2: the empty grid and the round line each asked pausedLine() on one paint, and 'being built' was asked before it):
    // the calendar asks once. With no dated day his line is the grid's sentence, in place of 'being built' too (C51 'No round is built … before the date'), and the round line
    // below ends at 'logged.'; with a dated day the round line carries it, as passed.
    var pzSay = pausedLine(), pzTop = !dated.length ? pzSay : ''; // @C51 @C49
    if (!dated.length) {// @C49
      grid.appendChild(el('div', 'wo-sub', pzTop || (roundPending // @C49 @C51
        ? 'Your next round is being built — check back soon 💪' // @C49
        : 'Nothing scheduled right now.'))); // @C49
    }
    app.appendChild(grid);
    var menu = el('div', 'open-round');
    if (nextOpen.length) menu.appendChild(el('div', 'day-dow', 'NEXT ROUND')); // @A105
    nextOpen.forEach(function (s) { menu.appendChild(tile(s)); });   // unlocked per the rolling law: tappable
    app.appendChild(menu);
    // ANYDAY-NOTE (GRADER 12-10 07:58 row 568 item 2; Phil: the i at the top "is found only by scrolling past hundreds of workouts"):
    // the explanation sits at the BOTTOM of the calendar, always on show: a strip fixed just above the bottom nav for as long as the
    // calendar is the screen (it lives in #app, so any other screen clears it), with a spacer of its own height after the last workout
    // so nothing is left under it. Line 1 is his sentence, verbatim. Line 2 is the one plain line on rounds he ordered. The i and its
    // lesson at the top are not drawn while this is on. Styled here, not in styles.css, so the switch holds every pixel of it.
    // Canon C41 and C51 read beside these words: qa/for-phil/PHONE-TRACK2.md. A kid screen: off every phone until his pass (C49).
    // Reversing line: CAL_NOTE_BOTTOM = false.
    if (CAL_NOTE_BOTTOM) {// @A149
      var rNote = el('div', 'cal-round-note'), rPad = el('div', 'cal-round-pad');
      rNote.setAttribute('role', 'note');
      rNote.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:39;background:var(--white);color:var(--ink);border-top:1px solid var(--line);' +
        'padding:8px 14px;font-size:var(--fs-12);line-height:1.35;';
      var rdN = WEEK_ROUND_DAYS > 0 ? WEEK_ROUND_DAYS + ' days' : ''; // @C41
      rNote.appendChild(el('div', 'crn-move', moveDaysLine())); // @C41
      var rLine = el('div', 'crn-round', rdN ? 'A round is up to ' + rdN + '. It ends early when every day in it is logged.' + (pzSay ? (pzTop ? '' : ' ' + pzSay) : ' After ' + rdN + ' a new one starts, whatever was logged.') : 'A round ends early when every day in it is logged.' + (pzSay && !pzTop ? ' ' + pzSay : '')); // @C41 @C51 @C49 (row 918 (2): his line after this sentence for a paused athlete, unless the grid above already says it)
      rLine.style.cssText = 'margin-top:4px;color:var(--muted);';
      rNote.appendChild(rLine);
      app.appendChild(rPad); app.appendChild(rNote);
      var rSeat = function () { try { rNote.style.bottom = ((NAV && NAV.offsetHeight) || 0) + 'px'; rPad.style.height = rNote.offsetHeight + 'px'; } catch (eRn) {} }; // @no
      rSeat(); requestAnimationFrame(rSeat);
    }
    // ANCHOR (the ruling's clause): open at the current week, today visible at top, history
    // reachable by scrolling back above. requestAnimationFrame so layout exists before the scroll.
    // HARDENED (Phil 2026-08-14, an athlete opening at 7/27): when every dated row is history — no today
    // row, no future row — the anchor previously never fired and the view sat at the OLDEST row.
    // The anchor law has no exception: with nothing current, anchor at the newest content instead.
    var fwCard = firstWeekDraw(sessions); // @C44 null unless a first-week card is owed
    var anchorEl = fwCard || todayRow || (menu.childNodes.length ? menu : grid.lastElementChild);// @C49
    if (anchorEl) requestAnimationFrame(function () { try { anchorEl.scrollIntoView({ block: 'start' }); } catch (e) {} }); // @C49
  }
  // THE FIRST-WEEK CARDS (GRADER 12-30 09:26 (9), 17:01 (2); C44 'A new athlete's first board shows 7 days before the Start Date'): three cards at the top of the calendar,
  // one at a time, in this order: the timer, moving days, swapping. Got it marks the card in this phone's own storage (bp_fw_<card>_<athlete>) and draws the next; a marked card
  // is never drawn again on this phone. A card is owed only in the 7 days before her Start Date (the week answer's start_date), and never once a day of hers is begun (C43), so an
  // athlete who has started sees none; with no Start Date the phone can read she counts as started (C44). Drawn by the calendar alone, into its page and over nothing, never while a
  // workout is kept running behind it, and never beside a card that asks for her bodyweight. The pictures are the app's own rows, drawn from her first workout, with no tap in them.
  // KID SCREEN (C49): on since 12-31, his pass of 05:37 of qa/for-phil/FIRSTWEEK-1.png to -3.png. Reversing line: FIRST_WEEK_ON = false.
  var FIRST_WEEK_ON = true; // @C49 @C44
  var FIRST_WEEK = [['timer', 'First week · The timer'], ['move', 'First week · Moving days'], ['swap', 'First week · Swapping an exercise']]; // @C49
  var FW_SEEN = {};   // marked in this page's life, for a phone whose storage is full @machine:save
  var FW_DATES = (function () { try { return (FIRST_WEEK_ON && JSON.parse(localStorage.getItem('bp_fw_dates_' + athlete))) || {}; } catch (e) { return {}; } })(); // her Start Date and the round's end as the last week answer said them: the card is there at the first paint @C44
  function firstWeekTake(data) { if (!FIRST_WEEK_ON || !data || !data.ok) return; // @C44
    FW_DATES = { start: pausedDay(data.start_date), end: String(data.round_window_end || '') }; try { localStorage.setItem('bp_fw_dates_' + athlete, JSON.stringify(FW_DATES)); } catch (e) {} } // @C44
  function firstWeekDown() { var c = app.querySelector('.fw-card'); if (c) c.remove(); } // @C44 one card at a time
  function firstWeekOwed(sessions) {   // the card owed now, or null
    var st = FW_DATES.start, today = todayISO(); if (!FIRST_WEEK_ON || !st || today >= st || today < addDays(st, -7)) return null; // @C44
    if (!sessions || !sessions.length || parkKept() || document.querySelector('.bw-intake')) return null; // @C49
    try { if (localStorage.getItem('bp_fw_began_' + athlete)) return null; } catch (eB) { return null; } // @C43
    if (sessions.some(function (s) { return s.status === 'done' || s.status === 'started' || dayHeldHere(s.session_id); })) return null; // @C43 a day begun, on the server's word or on this phone's: she has started
    try { return FIRST_WEEK.filter(function (f) { var k = 'bp_fw_' + f[0] + '_' + athlete; return !FW_SEEN[k] && !localStorage.getItem(k); })[0] || null; } catch (e) { return null; } // no storage: never shown, as the monthly card @C49
  }
  function firstWeekDraw(sessions) {
    firstWeekDown(); var f = firstWeekOwed(sessions); if (!f) return null; // @C44
    var card = el('section', 'slot open fw-card fw-' + f[0]), body = el('div', 'sets'), pic = null; // @no
    card.appendChild(el('h2', 'slot-title', f[1]));
    var first = sessions.filter(function (s) { return s.open_round && s.date; }).sort(function (a, b) { return String(a.date) < String(b.date) ? -1 : 1; })[0]; // @C42 the day the calendar marks next
    try { pic = first ? firstWeekPic(f[0], first) : null; } catch (eP) { pic = null; }   // a picture that cannot be drawn is left out; the words stand @C44 @C49
    var say = function (t) { body.appendChild(el('div', 'ex-note', t)); }, show9 = function () { if (pic) body.appendChild(pic); }; // @C44 @C49 the card he passed
    if (f[0] === 'timer') { show9(); say(COMPLEX_TIMER_LESSON_A91); say('A timed exercise has its own ▶. It counts 3-2-1, and a buzzer ends it.'); } // @C55
    else if (f[0] === 'move') { say(moveDaysLine()); show9(); say('Tap ⇄ beside a workout to move it to another day: Today, or pick a date and tap Move.'); } // @C41 @C42
    else { show9(); say('No rack, or something hurts? Tap ⇄ on any exercise to change it. Coach’s picks come first; you can also search any exercise.'); // @C69 @C47
      say('Your sets save under the exercise you actually did. Tap ↩ to go back to the plan.'); } // @C69
    var ok = el('button', 'roundlog', 'Got it'); ok.type = 'button';
    ok.addEventListener('click', function () { var k = 'bp_fw_' + f[0] + '_' + athlete; FW_SEEN[k] = 1; try { localStorage.setItem(k, todayISO()); } catch (eK) {} // @C49
      var nx = firstWeekDraw(sessions); try { (nx || app).scrollIntoView({ block: 'start' }); } catch (eS) {} }); // @C44 the next card in its place
    body.appendChild(ok); card.appendChild(body); app.insertBefore(card, app.firstChild); return card;
  }
  // her first workout's own row, copied with no handler on it: the calendar tile with its open move panel; the first complex's head; that complex's first exercise with its open swap
  // list, cut to its first two picks. The last two are read from the workout the phone already holds; none held yet: the head with no time, and no swap picture.
  function firstWeekPic(k, s) {
    var pic = el('div', 'fw-pic'), S = k === 'move' ? null : cachedSession(s.session_id), cx = ((S && S.slots) || []).filter(function (x) { return /^Comp\s*\d/i.test(String(x.slot || '')); })[0], ex = cx && cx.exercises && cx.exercises[0]; // @C49
    pic.setAttribute('aria-hidden', 'true'); pic.setAttribute('inert', '');
    if (k === 'move') { if (!WEEK_WIN_END && FW_DATES.end) WEEK_WIN_END = FW_DATES.end; // @C41 the last answer's own, until this page's read lands
      var t = [].slice.call(app.querySelectorAll('.wo')).filter(function (w) { return w.dataset.session === s.session_id; })[0], line = t && t.closest('.wo-line'), wrap = el('div', 'wo-wrap'); if (!line) return null; // @no
      line = line.cloneNode(true); line.querySelector('.wo').removeAttribute('data-session'); wrap.appendChild(line); toggleMove(wrap, s); pic.appendChild(wrap); return pic; } // @C42
    if (k === 'timer') { var hd = el('div', 'slot-head has-info'), iv = cx && !((ex && ex.sets) || []).some(function (q) { return q.work_s; }) ? ((cx.round_intervals_s || [])[0] || cx.interval_s) : 0; // @C55 a work complex has no complex timer
      hd.appendChild(el('h2', 'slot-title', cx ? slotLabel(cx.slot) : 'Complex 1')); hd.appendChild(el('button', 'p-info', 'ⓘ')); hd.appendChild(el('button', 'tstart', 'Start Complex' + (iv > 0 ? ' · ' + fmt(iv) : ''))); pic.appendChild(hd); return pic; } // @C49
    if (!ex) return null; // @C44 @C69 no exercise, no picture
    var row = el('div', 'fw-row'), l1 = el('div', 'l1'), sw = el('button', 'swapbtn'); sw.innerHTML = '⇄'; sw.appendChild(el('span', 'btn-lbl', 'Swap')); // @C49
    l1.appendChild(el('span', 'ex-name', exLabel(ex, true))); l1.appendChild(sw); row.appendChild(l1); toggleSwap(row, ex, function () {}); // @C69
    [].slice.call(row.querySelectorAll('.swap-panel > .swap-opt')).slice(3).forEach(function (o) { o.remove(); }); pic.appendChild(row); return pic; // @C49
  }
  // THE PAUSED ATHLETE'S CALENDAR LINE (GRADER 12-22 07:03, Phil 07:03 'pass'; C51 'No round is built for an athlete before the date in the athlete's Paused until cell'):
  // his words, the date her own cell's (the week answer's paused_until, Serve.gs), in place of 'After N days a new one starts, whatever was logged' and of 'Nice work ... Your
  // next one is being built.' for a paused athlete only: those two sentences and no other (every other screen keeps today's words; qa/reports/PAUSE/READY.md lists them).
  // The date is kept by athlete, so a second athlete on one phone never reads the first's line. Reversing line: PAUSE_LINE_ON = false.
  var PAUSE_LINE_ON = true;   // on since GRADER 12-22 (his pass 07:03, row 912); reversing line: var PAUSE_LINE_ON = false; @C51 @C49
  // pausedDay: the one test of a paused_until (ATTACK-2 find 3). The engine answers his cell's own yyyy-mm-dd and nothing else (Close.gs _smallPause_); all the same, a value that is
  // not exactly a real calendar date is no date here (no line, never another date: '2026-13-45' read 'Sunday, Feb 14'), and a date carrying a time is its date (it read as no pause).
  function pausedDay(v) { var m = /^(\d{4})-(\d\d)-(\d\d)(T[\d:.]+Z?)?$/.exec(String(v == null ? '' : v)), t = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; // @C51 @C49
    return t && +m[1] > 0 && t.getUTCFullYear() === +m[1] && t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3] ? m[1] + '-' + m[2] + '-' + m[3] : ''; } // @C51 @C49 a date on no calendar is no date
  var WEEK_PAUSED = (function () { try { return PAUSE_LINE_ON ? pausedDay(localStorage.getItem('bp_paused_until_' + athlete)) : ''; } catch (e) { return ''; } })(); // @C51
  var WEEK_PAUSED_WORD = false;   // the last week read answered (the engine's word stands); false at app start and after a read that did not answer @C51
  function pausedTake(data) { if (!PAUSE_LINE_ON) return; WEEK_PAUSED_WORD = !!(data && data.ok); if (!WEEK_PAUSED_WORD) return; // an unanswered or refused read keeps the date and loses the word @C51
    WEEK_PAUSED = pausedDay(data.paused_until); try { if (WEEK_PAUSED) localStorage.setItem('bp_paused_until_' + athlete, WEEK_PAUSED); else localStorage.removeItem('bp_paused_until_' + athlete); } catch (ePz) {} } // @C51
  // 'Paused' is the engine's word, never this phone's clock (C70 'Today is the date in my Workbook's time zone'; ATTACK-1 find 3: the date was compared with todayISO(), so a
  // phone a day ahead of his Workbook lost the line a day early): the week answers paused_until only while the pause is ahead on his Workbook's day (Serve.gs, _smallPause_ on
  // _smallDay_), and an answer without it clears the kept date (pausedTake). Every screen asks this one reader.
  // ONE PLACE reads the phone's date (ATTACK-2 find 2; C51 'A blank or past date is no pause'): while the last week read did NOT answer (offline, or the app just opened), a kept
  // date already reached on the phone's own calendar day is not shown: 'paused until <a day already here>' is false on its face, and it read so for 30 days offline. That day is
  // the PHONE's, not his Workbook's (C70): it is asked only with no engine to ask, and the first read that answers decides again on the engine's word alone.
  function pausedLine() { var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(WEEK_PAUSED); if (!PAUSE_LINE_ON || !m) return ''; if (!WEEK_PAUSED_WORD && WEEK_PAUSED <= todayISO()) return ''; var dd = new Date(+m[1], +m[2] - 1, +m[3]); // @C51 @C70
    return 'Your program is paused until ' + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dd.getDay()] + ', ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dd.getMonth()] + ' ' + dd.getDate() + '. See you then!'; } // @C51 @C49
  var CAL_NOTE_BOTTOM = true;   // ANYDAY-NOTE (row 568 item 2): the any-day note and the round line at the calendar's bottom, the i at the top gone. Off until his pass (C49). Reversing line: false @C49
  function moveDaysLine() { return 'You can move the days to any days you want, as long as you get these in ' + (WEEK_ROUND_DAYS > 0 ? WEEK_ROUND_DAYS + ' days' : 'the round') + ', and then the new round starts.'; } // @C41 his sentence, one home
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
    if (open) { open.remove(); return; }// @no
    var p = el('div', 'move-panel');
    p.appendChild(el('div', 'move-h', 'Move \u201c' + (s.name || s.theme || 'workout') + '\u201d to')); // @C49
    function go(iso) {
      if (DAY_MOVE_INSTANT) { p.remove(); moveInstant(s, iso); return; }   // DAY-MOVE-WAIT: shown at the tap, sent behind her @A148
      p.innerHTML = ''; p.appendChild(el('div', 'move-h', 'Moving to ' + dowLabel(iso) + '\u2026'));
      // Reload only once the server has ANSWERED. The old code reloaded after a fixed 1300ms, which
      // is often shorter than an Apps Script cold start \u2014 so the calendar re-read the cache before
      // the move had landed and showed the old day.
      sendMove(s.session_id, iso).then(function (res) {
        if (res && res.ok) { patchWeekCacheDate(s.session_id, iso); loadHome(); return; }// @C49
        p.innerHTML = '';
        p.appendChild(el('div', 'move-h err', moveErrText(res))); // @machine:error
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
    var todayBtn = el('button', 'move-opt', 'Today'); todayBtn.type = 'button'; // @C49
    todayBtn.addEventListener('click', function () { go(today2); });
    var dIn = el('input', 'move-date'); dIn.type = 'date';
    dIn.value = (s.date < today2) ? today2 : s.date;// @C49
    dIn.min = today2;                                    // nothing moves into the past @C42
    // R1428 — AND NOTHING MOVES PAST THE ROUND. This input carried a `min` and NO `max`, so the native
    // iOS date wheel offered every day to the end of time: on 2026-10-05 Phil picked 2026-10-10 against
    // a Phil-R13 window of 2026-10-03→2026-10-09, the server took it (no window read in `_handleMove_`,
    // fixed in the same commit) and `roundspan` went PASS → FAIL with four PAST WINDOW rows. The ceiling
    // is the server's own window read, so the client never holds its own copy of the cadence arithmetic.
    // Absent (an older server, or an athlete with no Start Date anchor) -> no max, exactly as before.
    if (WEEK_WIN_END) dIn.max = WEEK_WIN_END;// @C41
    var gBtn = el('button', 'move-go', 'Move'); gBtn.type = 'button';
    gBtn.addEventListener('click', function () { if (dIn.value) go(dIn.value); }); // @C42
    rowEl.appendChild(todayBtn); rowEl.appendChild(dIn); rowEl.appendChild(gBtn);
    p.appendChild(rowEl);
    if (MOVE_WINDOW_LINE && WEEK_WIN_END) { var wp = String(WEEK_WIN_END).split('-'), wd = new Date(+wp[0], +wp[1] - 1, +wp[2]); // @C41
      var wl = el('div', 'move-note', 'This round ends ' + wd.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '') + '. Move it to any day up to then. Your next round starts fresh after that.'); // @C49
      wl.style.cssText = 'font-size:13px;opacity:.75;margin-top:8px;line-height:1.35'; p.appendChild(wl); }
    wrap.appendChild(p);
  }

  // ---- bottom nav: Calendar / Workout / Profile, reachable from any screen (S18 AC1) ----
  var NAV = null;
  // D353 (A99 no, Phil 2026-11-16, verbatim: "rebuild at the tap, not tonight. Ask \"How many more days can you train this
  // week?\" and count what is left."): the question asks for the days LEFT, the tap sends more_days, and the server adds
  // them to the days already done and rebuilds at the tap (today counts as one of them). Held off every phone until his
  // pass on the shot (REFUSALS row 27). Reversing line: D353_MORE_DAYS = false.
  var D353_MORE_DAYS = true;   // D353: SHIPPED on his A109 pass (11-19); reversing line: false @C49
  var DAYS_Q = 'How many more days can you train this week?';
  // D353-TEXT (GRADER 12-08 04:48 row 479 item 7): the rebuild these words promise is NOT BUILT. The lifehappens tap logs
  // one ErrorLog row and marks the athlete owed, and the owed step runs only the round-close judge (small/Serve.gs
  // _smallLifeHappens_, small/Close.gs), so no workout moves and nothing ends the round at 0. On, the card says only what
  // happens: her answer is sent and her workouts stay as they are; no reload. The POST is unchanged. KID SCREEN: false
  // until his pass of the 390px shot (REFUSALS row 27). Reversing line: delete the flag and the four DAYS_ lines under it.
  var D353_HONEST_TEXT = true;   // his A131 pass, 2026-12-08 07:19 (GRADER 07:22 row 487 item 1); reversing line: false @C51
  var DAYS_SUB = DAYS_Q;
  var DAYS_GO = 'Send';
  var DAYS_BUSY = 'Sending…';
  var DAYS_DONE = D353_HONEST_TEXT ? 'Sent 👍 Your workouts didn’t change.' : 'Done — your week is updated 👍'; // @C51
  function daysAsk(nd) { return 'Send that you can train ' + nd + ' more day(s) this week? Your workouts won’t change.'; }
  // P3-LIFE (Phil 12-08 07:19; GRADER 12-08 15:47 row 510 item 2: "REVERT TO THE CARD KIDS HAVE TODAY: the same 0-6 day buttons, the same layout
  // and words. The ONLY changes: her current number of training days and every number above it are greyed and cannot be picked; after Send, 'Sent.
  // Your workouts will change in 15 minutes'; the engine re-mints the rest of her round for the number she picked (days she already trained stay, C43).")
  // On, Tell coach's days card is today's card with three changes: (a) once the week read lands, the button of her days left (GRADER 12-21 15:51, C51:
  // the week read's life_left, the days of this round not begun) and every button above it are disabled;
  // (b) Send posts life:1 with days = the number she picked (the workouts still to do, C51; Lay.gs SMALL_LIFE_HAPPENS re-lays the days not begun to it,
  // begun days kept and never touched; off, the door refuses and the card says it could not rebuild); (c) the answer reads exactly LIFE_SENT. The
  // ask before Send drops the clause 'Your workouts won’t change.' (it would be false). KID SCREEN: false until his pass of the 390px shots (REFUSALS
  // row 27; qa/for-phil/P3-LIFE/). Reversing line: false (or delete the flag, LIFE_SENT, lifeGrey and the LIFE_HAPPENS terms in loadTellCoach/daysBody).
  var LIFE_HAPPENS = true;// @C51 ON: GRADER 12-21 16:04 (his card A139 as passed, his Canon C51); reversing line: false
  var LIFE_SENT = 'Sent. Your workouts will change in 15 minutes';   // his words, exactly (12-08 07:19) @A139
  var LIFE_REFUSED = 'Could not rebuild — nothing was changed. Your coach has been told why.';   // the card's refusal words (A139, A161), no new words @A139
  function lifeGrey(picks, ask, dst) {
    fetchJson(bpTagRead(readUrl() + '?action=week&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token), 'painted'))   // the card is up and usable: this read greys a button behind it, no wait of hers (12-27: 3 of 15 booked waits)
      .then(function (d) { if (!d || !d.ok) return;// @A139
        // C51: her number is the workouts still to do, so the grey is her days left (the engine's life_left: days of this round not begun) and up; 0 left greys every button
        var cur = typeof d.life_left === 'number' ? d.life_left : null; // @C51
        if (cur == null) return;// @C51 an older engine sends no count: nothing greyed, the engine refuses a number above her days left
        if (d.life_refused && dst && !dst.textContent) dst.textContent = LIFE_REFUSED;// @C51 her pick the engine refused and keeps (tried again on a new day or after his edit): the card's own refusal words, at its next read
        Array.prototype.forEach.call(picks.children, function (x) { if (Number(x.dataset.n) >= cur) { if (x.classList.contains('on')) ask.hidden = true; x.disabled = true; x.classList.remove('on'); } }); }) // @A139
      .catch(function () {});
  }
  function daysBody(athlete, token, nd) { var b = { action: 'lifehappens', athlete: athlete, token: token }; if (LIFE_HAPPENS) { b.life = 1; b.days = nd; return JSON.stringify(b); } b[D353_MORE_DAYS ? 'more_days' : 'new_days'] = nd; return JSON.stringify(b); } // @A139
  // F49-INJURY (ORDERS TAB 2026-11-27 11:08, Phil 11:05: "injury history: go with your recommendation"): the intake card asks 'Any past injury?'
  // (up to three regions, his Regions key words on the week payload as intake_regions), and a new athlete whose first board is being built reads
  // that it is, not 'No workouts scheduled yet.' A119 (KID SCREEN): false until his pass of the two 390px shots. Reversing line: delete the flag,
  // the injRows block, the 'Sex assigned at birth' label and the &inj/&pain params in renderBwIntake, and the first_board_building line in loadHome.
  // G3-SETUP (GATE 3, Phil 2026-11-28 08:15: "There's no need to put in the number of days training because that's a key part of the onboarding
  // questions."): the setup card also asks how many days a week he trains (1 to intake_days, his P3 Schedule's days, off the week) and the day he
  // starts; each is written only into a blank cell (a value the coach typed reads 'set by your coach'). KID SCREEN: false until his pass of the 390px
  // shots. Reversing line: delete the flag, the daysSel/startIn block in renderBwIntake and the &days/&start params.
  var G3_SETUP_DAYS_START = true;   // his A124 pass, ORDERS TAB 2026-11-28 14:55 ('Option 1. Pass on all.'); the engine half is at the doors since 15:35 @C49
  // SETUPASK (GRADER 12-30 06:21 (3)(b); C38 'and for an athlete marked untrained'): the setup card asks one question more, trained or not, where the engine says it is asked (intake_trained: his Athletes tab
  // holds the row and the athlete was never set up). On since 12-31, his pass of 05:37. Reversing line: SETUP_TRAINED_ON = false.
  var SETUP_TRAINED_ON = true; // @C38 @C49
  var F49_INJURY_INTAKE = true;   // his A120 pass, ORDERS TAB 2026-11-27 12:15 ('pass on the attached card'); the engine half is at the doors since 22:40 @C49
  function tellCoachFrom() {
    var scr = 'app';
    try { var onB = NAV && NAV.querySelector('.nav-b.on'); if (onB && onB.dataset.k) scr = { cal: 'calendar', wo: 'workout', prof: 'profile' }[onB.dataset.k] || onB.dataset.k; } catch (e) {} // @no
    try { if (document.querySelector('.summary')) scr = 'completion'; } catch (e) {} // @no
    return scr;
  }
  function loadTellCoach() {
    var from = tellCoachFrom();
    if (from === 'msg') from = 'app'; // @no
    parkAway();   // row 941 (1) @C55
    newScreen();
    renderNav('msg');
    app.innerHTML = '';
    meta.textContent = athlete + ' · tell coach';
    var wrap = el('div', 'tellscreen');
    var card = function (h, sub) {
      var c = el('div', 'tc-card'); c.appendChild(el('div', 'p-block-h', h));
      if (sub) c.appendChild(el('p', 'tc-sub', sub)); // @no
      wrap.appendChild(c); return c;
    };
    var status = function (c) { var s = el('p', 'tc-status'); s.setAttribute('role', 'status'); c.appendChild(s); return s; };
    var send = function (kind, detail, st, done) {
      st.textContent = 'Sending…';
      fetch(bpTagRead(cfg.WEBAPP_URL + '?action=report&athlete=' + encodeURIComponent(athlete) +
            '&token=' + encodeURIComponent(token) + '&kind=' + kind + (kind === 'note' ? '&screen=' + encodeURIComponent(from) : '') + // @machine:save
            '&detail=' + encodeURIComponent(detail)))   // R1724: the athlete's own tap — they wait on 'Sent to coach'
        .then(function (r) { return r.json(); })
        .then(function (d) { if (d && d.ok) { st.textContent = 'Sent to coach 👍'; if (done) done(); } else st.textContent = 'Could not send — try again'; }) // @C49
        .catch(function () { st.textContent = 'Offline — try again when connected'; });
    };
    // one line + Send; Send lights only when the line holds a word
    var lineCard = function (c, cls, ph, kind) {
      var row = el('div', 'move-any');
      var inp = el('input', 'move-date tc-in ' + cls); inp.type = 'text'; inp.placeholder = ph; inp.maxLength = 200; // @C49
      inp.setAttribute('enterkeyhint', 'send');
      var go = el('button', 'move-go', 'Send'); go.type = 'button'; go.disabled = true; // @C49
      var st = status(c);
      var fire = function () { var w = inp.value.trim(); if (!w) return; send(kind, w, st, function () { inp.value = ''; go.disabled = true; }); }; // @machine:save
      inp.addEventListener('input', function () { go.disabled = !inp.value.trim(); if (st.textContent) st.textContent = ''; }); // @C49
      inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); fire(); } }); // @no
      go.addEventListener('click', fire);
      row.appendChild(inp); row.appendChild(go); c.insertBefore(row, st);
    };

    var tcAreas = PAIN_TILES_LR ? painAreas() : [];// @C12
    if (!tcAreas.length) lineCard(card('🚑 New pain or injury', 'Where does it hurt?'), 'tc-pain', 'e.g. left knee', 'injury'); // @A144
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
          painSideTiles(pc, 'regen-chip', nm, function (word) { pword = word; pgo.disabled = false; pc.appendChild(pgo); pc.appendChild(pst); }); // @A144
        });
        prow.appendChild(c);
      });
      pgo.addEventListener('click', function () {
        if (!pword) return;// @C68
        send('injury', pword, pst, function () {
          pword = null; pgo.disabled = true;
          var sq = pc.querySelector('.pain-side-q'); if (sq) sq.remove(); // @A144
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
    for (var nd0 = 0; nd0 <= 6; nd0++) (function (nd) {// @A139
      var b = el('button', 'move-opt', String(nd)); b.type = 'button'; b.dataset.n = nd;
      b.addEventListener('click', function () {
        chosen = nd; dst.textContent = '';
        Array.prototype.forEach.call(picks.children, function (x) { x.classList.toggle('on', x === b); });
        ask.innerHTML = '';
        ask.appendChild(el('p', 'tc-sub', LIFE_HAPPENS ? daysAsk(nd).replace(' Your workouts won’t change.', '') : daysAsk(nd))); // @A139
        var row = el('div', 'move-any');
        var no = el('button', 'move-opt', 'Cancel'); no.type = 'button';
        var yes = el('button', 'move-go', DAYS_GO); yes.type = 'button';
        no.addEventListener('click', function () { chosen = null; ask.hidden = true; Array.prototype.forEach.call(picks.children, function (x) { x.classList.remove('on'); }); });
        yes.addEventListener('click', function () {
          if (chosen == null || (LIFE_HAPPENS && b.disabled)) return;// @A139
          var n = chosen; yes.disabled = true; no.disabled = true;
          dst.textContent = DAYS_BUSY;
          try { _writeEpochBump_('lifehappens'); } catch (eEb) {}   // R1636: this re-lays the week — no read opened before it may be joined after it
          fetch(cfg.WEBAPP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: daysBody(athlete, token, n) })
            .then(function (r) { return r.json(); })
            .then(function (d) {
              ask.hidden = true;
              if (d && d.ok) { dst.textContent = LIFE_HAPPENS ? LIFE_SENT : DAYS_DONE; if (!D353_HONEST_TEXT) setTimeout(function () { try { location.reload(); } catch (e) {} }, 900); }// @A139
              else if (d && d.result && /REFUSED/.test(d.result)) { // @A139
                dst.textContent = LIFE_REFUSED;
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
    if (LIFE_HAPPENS) lifeGrey(picks, ask, dst);// @A139
    dc.appendChild(dst);

    lineCard(card('💬 Anything else', 'One line, anything — your coach reads it.'), 'tc-note', 'Type here', 'note'); // @A94
    app.appendChild(wrap);
  }
  function toast(msg) {
    // never show(): that replaces the whole screen mid-workout. A small self-removing chip.
    var t = el('div', 'mini-toast', msg);   // the existing chip style — no new theme values (UI-gov rule 3)
    document.body.appendChild(t);
    setTimeout(function () { try { t.remove(); } catch (e) {} }, 2500);// @no
  }
  function renderNav(active) {
    if (!NAV) {// @no
      NAV = el('nav', 'nav');
      [['cal', '📅', 'Calendar', function () { loadHome(); }], // @C49
       ['wo', '🏋️', 'Workout', function () { openToday(); }],
       ['prof', '📈', 'Profile', function () { loadProfile(); }],
       ['msg', '💬', 'Tell coach', function () { loadTellCoach(); }]]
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
      NAV.style.gridTemplateColumns = 'repeat(' + NAV.childElementCount + ', 1fr)'; // @no
      document.body.appendChild(NAV);
    }
    Array.prototype.forEach.call(NAV.querySelectorAll('.nav-b'), function (b) { b.classList.toggle('on', b.dataset.k === active); });
  }
  // P2 (GRADER 12-19 13:04; TAP-REVIEW row 5): THE WORKOUT ICON PICKS THE DAY FROM HER WEEK COPY. The icon with no session open waited
  // on `plan` every tap (~2.3 s) for an answer the phone already holds: the week copy lists every day's id, date and status, and her
  // saved session copy (bp_sess_) is the card her round stamped (C14). pickFromWeek is the server's own rule (Route.gs _smallPlanDay_,
  // C42 'today's unfinished day first, then the earliest not begun') read off the copy: (1) today's day, unless done; (2) in the top
  // round (the next round when the copy lists one, else the open round) the earliest earlier day neither done nor begun; (3) else the
  // earliest later day still planned. Where the copy cannot decide it answers null and the icon asks the server as before: no copy, a
  // copy the calendar's own rule calls stale (weekCacheFresh: over 5 min, or older than a change the phone made), a line or a Finish
  // still in her queue (the copy may read a day done the server still serves), a date it cannot read, two days on one date, a begun day the rule would have to look
  // inside (its rows may still hold a planned one), nothing open or a top round whose first day is after today (an older round's
  // unbegun day, which the copy does not list, may hold today's date: the server's step 1 reads it, 18 of 114 dates on Coach Test), or no session copy for
  // the day picked (or one whose date is not the copy's: a moved day). The same screen paints (render, as the plan answer paints it);
  // the plan request runs behind her tagged bg=pick, and an answer that differs redraws her screen only while the day painted is not
  // begun on this phone (dayHeldHere: weekDroppedOpenDay's test, C43 'A day is begun at the athlete's first logged set or Begin or
  // Finish tap'; a running workout or timer is never stopped by it). Reversing line: WORKOUT_FROM_COPY = false.
  var WORKOUT_FROM_COPY = true; // @C42
  function pickFromWeek(ss, date) { // -> session_id, or null when the copy cannot decide @C42
    if (!ss || !ss.length || !/^\d{4}-\d\d-\d\d$/.test(date)) return null; // @C42
    var d = function (s) { return String((s && s.date) || ''); }; // @no
    if (ss.some(function (s) { return !s || !s.session_id || !/^\d{4}-\d\d-\d\d$/.test(d(s)); })) return null; // @C42
    var same = function (x, L) { return L.filter(function (s) { return d(s) === d(x); }).length > 1; }; // @C42 two days on one date: the server's row order decides
    var top = ss.some(function (s) { return s.next_round; }) ? ss.filter(function (s) { return s.next_round; }) : ss.filter(function (s) { return s.open_round; }); // @C42 the highest round her Plan holds
    if (!top.length) return null; // @C42 nothing open on the copy: the server may hold a day the copy does not list
    top = top.slice().sort(function (a, b) { return d(a) < d(b) ? -1 : d(a) > d(b) ? 1 : 0; }); // @C42
    if (d(top[0]) > date) return null; // @C42 her top round has not begun by the calendar: an older round's unbegun day (the copy lists none) may hold today's date
    var ex = ss.filter(function (s) { return d(s) === date; }); // @C42 (1) today's day, of any round, unless every row is done
    if (ex.length > 1) return null; // @C42
    if (ex.length === 1 && ex[0].status !== 'done') return String(ex[0].session_id); // @C42
    for (var i = 0; i < top.length; i++) { var s = top[i]; if (d(s) >= date) break; if (s.status === 'done') continue; if (s.status === 'started' || same(s, top)) return null; return String(s.session_id); } // @C42 (2)
    for (var j = 0; j < top.length; j++) { var t = top[j]; if (d(t) <= date) continue; if (t.status === 'started' || same(t, top)) return null; if (t.status === 'planned') return String(t.session_id); } // @C42 (3)
    return null; // @C42 nothing to pick: the server says so (it may still hold a day the copy does not)
  }
  try { window.BP_pickFromWeek = pickFromWeek; } catch (ePk) {} // P2 rig seam (qa/reports/r811/p2/pick.mjs) @no
  function dayHeldHere(sid) { // true = the day on screen may not be swapped: weekDroppedOpenDay's test (C43), and nothing running @C43
    if (screenTouched() || TOUCHED_SID[sid] || CHAIN.on || (ACTIVE_TIMER && ACTIVE_TIMER.running()) || (SESSION && sessionHasLoggedSets(SESSION))) return true; // @C43
    for (var k in LOCAL_DONE) if (LOCAL_DONE[k] && k.indexOf(sid + '|') === 0) return true; // @C43 a set queued in any page life
    if (pendingCompletes().some(function (x) { return x.sid === sid; }) || qMirror().length) return true; // @C43 a Finish or a line still in her queue
    try { if (localStorage.getItem('bp_begun_' + sid)) return true; } catch (eBg) { return true; } // @C43 a Begin tap of any page life
    return false;
  }
  function openPickedFromCopy() { // true = the picked day is painted and the plan request is behind her @C42 @C14
    var wk = null, sid = null, cached = null, day = null;
    try { wk = JSON.parse(localStorage.getItem('bp_week_' + CACHE_V + '_' + athlete) || 'null'); } catch (eW) { wk = null; } // @no
    if (!wk || !weekCacheFresh(wk.at) || new Date(Number(wk.at)).toLocaleDateString('en-CA') !== todayISO()) return false; // @C42 a copy the calendar's own rule calls stale asks the server (a re-lay, his edit, the mint)
    if (qMirror().length || pendingCompletes().length) return false; // @C43 a set or a Finish not yet sent: the copy may read a day done that the server still serves
    sid = pickFromWeek(wk.sessions, todayISO()); if (!sid) return false; // @C42
    (wk.sessions || []).forEach(function (s) { if (String(s.session_id) === sid) day = String(s.date); }); // @no
    cached = cachedSession(sid); // @C14 her stamped card (a copy a queued line left reads as none: R765)
    if (!cached || String(cached.session_id) !== sid || String(cached.date || '').slice(0, 10) !== day) return false; // @C42 a moved day asks the server
    var mine = newScreen();
    show('Loading…'); renderNav('wo'); try { window.scrollTo(0, 0); } catch (eS) {} // @C49 the plan path's own first frame: its short 'Loading…' page drops her to the top; here no layout runs between, so the scroll is set as it lands there
    try { render(cached); } catch (eR) { return false; } // @machine:error the plan path below paints it instead
    fetch(bpTagRead(planUrl(), 'pick')).then(function (r) { return r.json(); }).then(function (data) {// @no
      if (data && data.ok && data.session && data.session.session_id) { cacheSession(String(data.session.session_id), data.session); adoptFreshFlags(data.session); } // @C14
      if (!isCurrent(mine)) return; // @C49
      var calm = !dayHeldHere(sid); // @C43 the day painted is not begun on this phone and nothing of hers is running
      if (!data || data.error === 'offline' || data.error === 'server') return; // @machine:error her day stays painted
      if (!data.ok && data.error === 'small_serve_stopped') { if (calm) { app.innerHTML = ''; app.appendChild(el('p', 'slowload', 'This workout did not load. (small_serve_stopped)')); var rb = el('button', 'retry-open', 'Try again'); rb.type = 'button'; rb.addEventListener('click', function () { openToday(); }); app.appendChild(rb); } return; } // @A123
      if (!data.ok) { if (calm) show('Access denied — check your link.', 'err'); return; } // @machine:signin
      if (!data.session) { if (calm) show('All caught up — no upcoming session.'); return; } // @C49
      var s = data.session; try { window.BP_pickAgreed = (window.BP_pickAgreed || []).concat([[sid, String(s.session_id)]]); } catch (eA) {} // rig seam @no
      if (String(s.session_id) !== sid) { if (calm) render(s); return; } // @C42 the server picked another day: redraw while she has touched nothing
      var moved = boardSig(cached) !== boardSig(s) && !document.querySelector('.ex-row.done'); // @C13
      if (calm ? JSON.stringify(cached) !== JSON.stringify(s) : (sessionHasLoggedSets(s) || moved)) render(s); // @C14 @C43
    }).catch(function () {}); // @machine:error offline: her day stays painted
    return true;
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
    if (parkKept()) open = PARK.s.session_id;   // row 941 (1): the Workout icon returns to the workout she left with a clock running (the Calendar clears the crumb) @C55
    if (!open) open = clockSid();   // the Calendar cleared the crumb: the workout whose clock runs, not the plan's pick @C55
    if (TIMER_STAY_ON && SERIES && !PARK && SESSION && String(SESSION.session_id) === String(open) && app.querySelector('.holding')) return;   // the icon tapped again on a counting work complex: already on it, nothing is redrawn under it @C55
    if (open) return openSession(open);// @C49
    if (WORKOUT_FROM_COPY && openPickedFromCopy()) return; // P2: painted from her copies; the plan request runs behind her @C42 @C14
    var mine = newScreen();
    show('Loading…'); renderNav('wo');
    fetch(planUrl()).then(function (r) { return r.json(); }).then(function (data) {// @no
      if (!isCurrent(mine)) return;                 // do not yank the athlete back from a newer screen @C49
      // A123 (his word 2026-11-28 12:03, ORDERS TAB 12:05): the Workout icon's stopped screen says what the workout's stopped screen says, with Try again,
      // never the link-denial words. Reversing line: delete this `if`.
      if (!data.ok && data.error === 'small_serve_stopped') { // @A123
        app.innerHTML = ''; app.appendChild(el('p', 'slowload', 'This workout did not load. (small_serve_stopped)'));
        var rb = el('button', 'retry-open', 'Try again'); rb.type = 'button'; rb.addEventListener('click', function () { openToday(); }); app.appendChild(rb);
        return;
      }
      if (!data.ok) return show('Access denied — check your link.', 'err'); // @machine:signin
      if (!data.session) return show('All caught up — no upcoming session.'); // @C49
      render(data.session);
    }).catch(function () { show('Offline — reconnect to open your workout.', 'err'); }); // @machine:error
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
    var g = seatOf(slot, exName); return [sid, slot && slot.complex_name, exName + (g ? '#' + g : ''), setNo].join('|'); // @machine:save @C69
  }
  // TWO SEATS (C69 'A set saves under the exercise the athlete actually did'; C43): an exercise swapped in on one card and laid on another of the same workout holds two sets of one number. A line saved from
  // a card under a name that is not the card's own carries that card at the end of its log_id (-c4b1: Comp4's B1, -e1a: WUp1's A), and the phone keeps its done mark by it, so neither card's set is taken for the
  // other's. The engine reads the same word (SmallBook.tag, Route.gs). A card on its own exercise, or on a variant of it, writes what it always did. Reversing line: seatTag returns ''.
  function seatTag(slot, lift) { var m = /^(WUp|Comp)(\d{1,2})$/.exec(String((slot && slot.slot) || '')), e = ((slot && slot.exercises) || []).filter(function (x) { return x && (x._alt_of || x).exercise === lift; })[0]; return m && e && e.role ? (m[1] === 'WUp' ? 'e' : 'c') + m[2] + String(e.role).toLowerCase() : ''; } // @C69
  function seatSlot(slot, lift) { var s = Object.create(slot || {}); s._lift = lift; return s; } // the slot as one card of it sees it: the exercise laid on that card @C69
  function seatOf(slot, exName) { return slot && slot._lift && exName !== slot._lift ? seatTag(slot, slot._lift) : ''; } // @C69
  function idTag(id) { var m = /-([ce]\d{1,2}(?:a|b1|b2))w?$/.exec(String(id || '')); return m ? m[1] : ''; } // @C69
  function seatId(g, w) { return uuid() + (g ? '-' + g + (w ? 'w' : '') : ''); } // @C69 w: a warm-up of the exercise swapped in, by the engine's dose (the day's stamp names the laid exercise's alone) @C61 @C54
  function lineKey(r) { var g = idTag(r.log_id); return [String(r.session_id || ''), String(r.complex_name || ''), String(r.exercise || '') + (g ? '#' + g : ''), r.set_no].join('|'); } // a queued or landed line's doneKey @C43 @C69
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
    (sess.slots || []).forEach(function (sl) {// @no
      (sl.exercises || []).forEach(function (e) {// @no
        if (!e || !e.exercise || e._alt_of) return;// @C70
        var k = sess.session_id + '|' + e.exercise, f = !!e.each_side;
        m[k] = (Object.prototype.hasOwnProperty.call(m, k) && m[k] !== f) ? null : f;// @C70
      });
    });
    return m;
  }
  function adoptFreshFlags(sess) {
    if (!sess || !sess.session_id) return;// @no
    (sess.slots || []).forEach(function (sl) {// @no
      (sl.exercises || []).forEach(function (e) {// @no
        if (!e || !e.exercise) return;// @no
        FRESH_FLAGS[[sess.session_id, sl.complex_name, e.exercise].join('|')] = !!e.each_side; // @C70
      });
    });
    var bl = liftSides(sess);
    for (var k in FRESH_BY_LIFT) if (k.indexOf(sess.session_id + '|') === 0 && !(k in bl)) delete FRESH_BY_LIFT[k]; // @C70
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
    if (!sid) return fallback;// @C70
    var v = FRESH_FLAGS[[sid, slot && slot.complex_name, exName].join('|')];
    if (v != null) return v;// @C70
    var k = sid + '|' + exName, w = Object.prototype.hasOwnProperty.call(FRESH_BY_LIFT, k) ? FRESH_BY_LIFT[k] : liftSides(SESSION)[k]; // @C70
    return w == null ? fallback : w;// @C70
  }
  // R381 — THE L167 WRITER GUARD'S DURABLE HALF. `lastSig` (the per-row closure at the commit site)
  // only ever remembered what THIS render appended; a re-render re-armed every row and the round's
  // Update button re-committed the lot under fresh log_ids. Same key shape as `doneKey` — one entry
  // per SET, which is what the server buckets on too — and held in sessionStorage so a reload of the
  // same tab (the iOS memory-kill class, all over ErrorLog) does not re-arm it either. Deliberately
  // NOT seeded from the server's logged map: an extra append is lawful debris under hard rule 1,
  // while suppressing a real correction loses work the athlete performed (rule 40's direction). @C43
  var SIG_STORE = 'bp_commit_sig'; // @machine:save
  // R993 (Phil 2026-09-12): the lifts skipped THIS session on this phone — the instant-paint per-lift list and the
  // skipped line read it before the server answers; postSkip writes it, the skip label's undo clears it.
  var SKIPPED_LOCAL = {};
  var PAIN_SCORE = {};   // R1001: exercise → the 1–10 score the athlete tapped on this phone's pain skip (the label shows it)
  var SIG_VAR = (function () { try { return JSON.parse(sessionStorage.getItem('bp_sig_var') || '{}') || {}; } catch (e) { return {}; } })();   // set key -> the variant that set was logged at, this page life: a weight never crosses from one variant of an exercise to another @C69
  var COMMIT_SIG = (function () {
    try { return JSON.parse(sessionStorage.getItem(SIG_STORE) || '{}') || {}; } catch (e) { return {}; } // @machine:save
  })();
  function saveCommitSig() {
    try { sessionStorage.setItem(SIG_STORE, JSON.stringify(COMMIT_SIG)); } catch (e) {}
  }
  // THE MARKER VOCABULARY, CLIENT SIDE — byte-identical to `_isMarkerFlag_` on the server
  // (LoggerApi.gs :10948-10956). R533 slice 1 collapsed FIVE hand-rolled copies of this list into one
  // predicate precisely because a sixth copy that drifts counts a swap or a skip RECORD as a kid's
  // logged set, at that record's own coordinates. This is the sixth copy, so it is pinned:
  // `qa/harness/marker-flags.mjs` extracts BOTH lists and reds if they differ by one word.
  // NOTE `recovered` is deliberately absent — an L131 crumb-recovered row IS a performed set. @machine:save
  var MARKER_FLAG_PREFIXES = ['skip:', 'report:', 'climb|', 'swap:', 'default:', 'beat:'];   // F24: the default ask's answer; F39: the timed block's count @machine:save
  var MARKER_FLAG_WORDS = ['uncheck', 'history']; // @machine:save
  function isMarkerFlag(f) {
    var s = String(f == null ? '' : f).trim().toLowerCase(); // @no
    if (!s) return false;// @machine:save
    for (var i = 0; i < MARKER_FLAG_WORDS.length; i++) if (s === MARKER_FLAG_WORDS[i]) return true;// @machine:save
    for (var j = 0; j < MARKER_FLAG_PREFIXES.length; j++) if (s.slice(0, MARKER_FLAG_PREFIXES[j].length) === MARKER_FLAG_PREFIXES[j]) return true;// @machine:save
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
      var seeded = 0, top = {};   // the newest line of each set stands, an undo too: the queue hands its rows in no order, and an undo passed over left the undone set done on the next opening @C68
      (rows || []).filter(function (r) { return r && r.session_id && (!isMarkerFlag(r.flag) || (r.flag === 'uncheck' && r.side !== 'S')); }).sort(function (a, b) { return (Number(a._q_at) || 0) - (Number(b._q_at) || 0); }).forEach(function (r) { lineRemember(r); top[lineKey(r)] = r; });         // a marker RECORDS something; it is not a set @machine:save
      Object.keys(top).forEach(function (k) { var r = top[k]; // @C43 @C69
        if (r.flag === 'uncheck') { delete LOCAL_DONE[k]; delete COMMIT_SIG[k]; delete SIG_VAR[k]; return; } // @C68
        LOCAL_DONE[k] = String(r.distance || r.actual_reps || '') || true;   // ":1739 — a queued-but-unconfirmed set is still a set the athlete did" @machine:save
        if (COMMIT_SIG[k] == null) {// @machine:save
          SIG_VAR[k] = [String(r.variant_name || '').trim(), r.side === 'L' || r.side === 'R' ? 1 : 0]; // @C69 @C68
          COMMIT_SIG[k] = String(r.actual_load) + '|' + String(r.actual_reps) + '|' +
                          (r.duration_s == null ? '' : String(r.duration_s)); // @machine:save
          seeded += 1;
        }
      });
      if (seeded) saveCommitSig();// @machine:save
      return seeded;
    });
  }
  try { window.BP_seedFromQueue = seedFromQueue; } catch (e) {}   // observable from a journey/console
  var SCREEN_SEQ = 0;
  function beatCardDown() { var k = document.querySelector('.beat-card'); if (k) k.remove(); }   // a count never given: that block is not judged, the card asks nothing more @C48
  function newScreen() { beatCardDown(); return ++SCREEN_SEQ; }   // the one place a screen changes: a count card never outlives the workout screen it was asked on @C48
  function isCurrent(t) { return t === SCREEN_SEQ; }
  function profCacheKey() { return 'bp_prof_' + CACHE_V + '_' + athlete; }
  function cachedProfile() {
    try { var raw = localStorage.getItem(profCacheKey()); return raw ? JSON.parse(raw).data : null; } catch (e) { return null; }// @no
  }
  // INSTANT PAINT, same as the workout screen already does. Phil reported the profile as slow three
  // separate times ("the profile takes about five seconds"); j8 measured it at 1.8-2.5s warm and 8.7s
  // cold, because it was the one screen that always waited for the network before drawing anything.
  // Now the last profile is painted immediately and the fresh one replaces it when it lands — so a
  // cold fetch costs the athlete nothing but a slightly stale number for a second.
  // P3 (GRADER 12-19 13:04, KPI 4): THE DEFAULTS RIDE THE PROFILE COPY. Lane G found the `defaults` read sent to the READ door, which
  // refuses it (not_on_read_door), so his passed 'Your defaults' block (F24, A104 -> A107 pass 11-18) drew on no phone; the kid door
  // answers it (Route.gs registers `defaults` there). The list is kept beside the profile copy (swept with it on a CACHE_V bump) and
  // painted with it; the read runs behind (bg=defaults) and redraws only the block. Reversing line: point refreshDefaults at readUrl().
  function dfltCacheKey() { return profCacheKey() + '_dflt'; }
  function cachedDefaults() {
    try { var raw = localStorage.getItem(dfltCacheKey()); var o = raw ? JSON.parse(raw) : null; return (o && Array.isArray(o.defaults)) ? dfltStand(o.defaults, o.read_at || o.at) : null; } catch (e) { return null; }// @no
  }
  function cachedAt(key) { try { var raw = localStorage.getItem(key); return raw ? (Number(JSON.parse(raw).at) || 0) : 0; } catch (e) { return 0; } }// @no
  function refreshDefaults(why) {
    if (!cfg.WEBAPP_URL) return;// @no
    try {
      var t0 = Date.now();   // the read's start: a Remove done after it outranks its answer (C69)
      fetch(bpTagRead(cfg.WEBAPP_URL + '?action=defaults&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token), why || 'defaults'))   // nobody waits on it @no
        .then(function (r) { return r.json(); }).then(function (d) {
          if (!d || !d.ok) return;// @no
          var list = dfltStand(d.defaults || [], t0), held = null; // @C69
          dfltRmPrune(t0);   // ATTACK 2: this read decides every mark older than its start
          try { held = JSON.parse(localStorage.getItem(dfltCacheKey()) || 'null'); } catch (eH) {} // @C69
          if (held && (held.read_at || 0) > t0) return;   // a newer read already wrote the copy @no
          try { localStorage.setItem(dfltCacheKey(), JSON.stringify({ at: Date.now(), read_at: t0, defaults: list })); } catch (e) {}
          var sec = document.querySelector('section.p-block.defaults'); if (sec) defaultsBlock(sec, list);// @C49
        }).catch(function () {});
    } catch (e) {}
  }
  // P3: THE PROFILE COPY IS FILLED BEHIND AT LAUNCH. Her first Profile tap of a day used to sit on 'Loading your progress…' (~3.8 s,
  // Phil 16:28:56) because the copy is written only by a Profile open. A few seconds after launch the phone fills it (and the defaults)
  // behind her, bg=profcopy, when it is missing or over PROF_FILL_MS old; the tap then paints at once and refreshes behind as before.
  // Reversing line: delete the setTimeout in load().
  var PROF_FILL_MS = 10 * 60 * 1000;// @no
  function fillProfileCopy() {
    try {
      if (!athlete || !token) return;// @machine:signin
      var t0 = Date.now();
      if (t0 - cachedAt(dfltCacheKey()) > PROF_FILL_MS) refreshDefaults('profcopy');// @no
      if (t0 - cachedAt(profCacheKey()) <= PROF_FILL_MS) return;// @no
      fetch(bpTagRead(readUrl() + '?action=profile&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token), 'profcopy')) // @no
        .then(function (r) { return r.json(); }).then(function (data) {
          if (!data || !data.ok || !data.exercises) return;// @no
          if (cachedAt(profCacheKey()) > t0) return;   // a Profile open wrote a newer copy meanwhile @no
          try { localStorage.setItem(profCacheKey(), JSON.stringify({ at: Date.now(), data: data })); } catch (e) {}
        }).catch(function () {});
    } catch (e) {}
  }
  function loadProfile() {
    parkAway();   // row 941 (1) @C55
    var mine = newScreen();
    renderNav('prof');
    refreshDefaults('defaults');   // P3: one per open, behind the paint
    var cached = cachedProfile();
    var painted = false;
    if (cached && cached.exercises) {// @C49
      renderProfile(cached.exercises || [], cached.summary || '', cached.categories || [], cached.clocks || [], cached); // @C49
      painted = true;
    } else {
      show('Loading your progress…');
    }
    // R1724: the act the live board caught, and the word is the truth about THIS open — with a cached
    // paint already on screen this is a refresh behind the athlete's back; with none they are sitting
    // on 'Loading your progress…' and the wait is theirs.
    fetch(bpTagRead(readUrl() + '?action=profile&athlete=' + encodeURIComponent(athlete) + '&token=' + encodeURIComponent(token), painted ? 'profrefresh' : '')) // @no
      .then(function (r) { return r.json(); }).then(function (data) {
        if (!isCurrent(mine)) return;                 // the athlete has moved on; do not yank them back @C49
        if (!data.ok) { if (!painted) show('Access denied — check your link.', 'err'); return; } // @machine:signin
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
        if (!engaged) renderProfile(data.exercises || [], data.summary || '', data.categories || [], data.clocks || [], data); // @C49
      }).catch(function () { if (!painted && isCurrent(mine)) show('Offline — reconnect to see your progress.', 'err'); }); // @machine:error
  }
  // S21 profile (Phil): the two things that matter per exercise are "is my best one-set up or down"
  // and "is my volume up or down" — 7-day and 30-day. Those are the HEADLINE. Where you sit on the
  // level ladder is a demoted, non-bold third line. No 1RM on a bodyweight lift; no reps stat on a
  // trendChip/statBlock removed: they rendered the 7- and 30-day arrows. Phil 2026-07-18:
  // "no trends need history" — the profile now shows the actual sets, session by session.

  // R639: one session card — date, server-computed volume, optional highlight badges, and the
  // set-by-set table (the breakdown every graph point and Show Progress row opens; the numbers are
  // verifiable against the logged sets because they ARE the logged sets).
  function sessionCard(day, unit, opts) {
    var sets = day.sets || [];// @no
    // TWO MARKS EXIST (C18f): the star on the set row that produced the best e1RM, the shade box on
    // the best-volume session. Nothing else — no badges, no PR text. C18a: the header is the DATE
    // ONLY (the variant lives in the title and its dropdown). C13: a short session renders greyed
    // and visible — history is evidence; only the claim was cleaned.
    var c = el('div', 'p-sess' + ((opts && opts.shade) ? ' pr' : '')); // @C49
    var head = el('div', 'p-sess-h');
    head.appendChild(el('span', 'p-sess-d', fmtHistDate(day.date)));
    var st = el('span', 'p-sess-s');
    // C26 (withdrawing C23): NO labels — 'short session' was an internal rule name and 'imported'
    // a provenance detail; excluded days no longer render at all, and legacy days carry no marker.
    var loaded = PROFILE_ONE_ON ? day.vol_unit === 'lb' || sets.some(function (s2) { return Number(s2.load) > 0; }) : (day.vol_unit || unit) === 'lb'; // @C49 @C67 a set's pounds always show
    // C5: a computed volume is never labelled with a raw unit it is not; C9: the volume is the
    // TAP-THROUGH into its arithmetic (below) — tap the number, see the math.
    var volEl = null;
    if (Number(day.vol) > 0) { volEl = el('span', 'p-sess-vol', (PROFILE_ONE_ON && /^(s|yd)$/.test(day.vol_unit) ? 'total ' : 'volume ') + day.vol + (PROFILE_ONE_ON ? { lb: ' lb', s: ' s', yd: ' yd' }[day.vol_unit] || '' : loaded ? ' lb' : '')); st.appendChild(volEl); } // @C49
    head.appendChild(st);
    c.appendChild(head);
    if (PROFILE_ONE_ON && day.variant) c.appendChild(el('div', 'hist-var', String(day.variant))); // @C67
    var tbl = el('table', 'p-sess-tbl');
    var htr = el('tr', 'p-sess-thr');
    htr.appendChild(el('th', '', 'Set'));
    if (loaded) htr.appendChild(el('th', '', 'lb')); // @C49
    var hasT = function (k) { return PROFILE_ONE_ON && sets.some(function (s2) { return Number(s2[k]) > 0; }); }, more = [['s', 'sec'], ['yd', 'yd']].filter(function (m) { return hasT(m[0]); }), reps1 = !more.length || hasT('reps'); // @C67 a timed set shows its seconds, a measured one its yards
    if (reps1) htr.appendChild(el('th', '', 'reps')); more.forEach(function (m) { htr.appendChild(el('th', '', m[1])); });   // @C67
    tbl.appendChild(htr);
    // C10: on the star day, the row holding the best e1RM wears the star (server-computed set.e1
    // against the day's best_e1 — first matching row on a within-day tie, the earliest set).
    var starRow = -1;
    if (opts && opts.star && day.best_e1 != null) {// @C49
      for (var si = 0; si < sets.length; si++) {
        if (sets[si].e1 != null && Number(sets[si].e1) === Number(day.best_e1)) { starRow = si; break; }// @C49
      }
    }
    sets.forEach(function (s2, i) {
      var l = Number(s2.load), rp = Number(s2.reps);
      var tr = el('tr', i === starRow ? 'set-star' : ''); // @C49
      tr.appendChild(el('td', '', (i === starRow ? '★ ' : '') + String(s2.set || (i + 1)) + (s2.side ? ' ' + s2.side : ''))); // @C49
      if (loaded) tr.appendChild(el('td', '', (s2.load !== '' && s2.load != null && !isNaN(l)) ? String(l) : '—')); // @C49
      if (reps1) tr.appendChild(el('td', '', (s2.reps !== '' && s2.reps != null && !isNaN(rp)) ? String(rp) : '—')); // @C49
      more.forEach(function (m) { tr.appendChild(el('td', '', Number(s2[m[0]]) > 0 ? String(s2[m[0]]) : '—')); });   // @C67
      tbl.appendChild(tr);
    });
    c.appendChild(tbl);
    // D11 (R639, Phil's spec): a variant regression is VISIBLE — demotion, coach substitution and
    // logging error no longer render identically. Server-stamped on the FIRST day of a
    // below-earlier-best run (episode start), with the date the better variant was first reached.
    // One muted line; C18f's no-badges law governs marks/PR text, D11 is the spec's own ordered
    // addition. Placement staged for Phil's look (C29).
    if (day.regress && day.regress.best) {// @C49
      c.appendChild(el('div', 'p-sess-regress',
        '↓ below earlier best: ' + titleName(day.regress.best) + ' · ' + fmtHistDate(day.regress.best_date)));
    }
    // C9 (Phil): the arithmetic comes OFF the card face — no athlete reads sheet column letters.
    // It lives UNCHANGED behind the tap-through: tap the volume, see the math. Decomposable by
    // tapping was always the requirement; printing internals never was.
    if (day.coeff && Number(day.vol) > 0 && volEl && !/^(s|yd)$/.test(day.vol_unit)) {// @C49
      var raw = 0, anyW2 = sets.some(function (s2) { return s2 && s2.w != null; });   // R1109: the Σ reads the same work sets the volume did
      sets.forEach(function (s2) {
        if (anyW2 && !s2.w) return;// @C49
        var l = Number(s2.load), rp = Number(s2.reps) || 0;// @C49
        raw += loaded ? (l > 0 ? l * rp : 0) : rp;// @C49
      });
      var mathLine = el('div', 'p-sess-math',
        (loaded ? 'Σ lb×reps ' : 'Σ reps ') + Math.round(raw * 10) / 10 + // @C49
        ' × Q' + day.coeff.q + ' = ' + day.vol + (loaded ? ' lb' : '')); // @C49
      mathLine.style.display = 'none';
      volEl.classList.add('tappable');
      volEl.addEventListener('click', function () {
        mathLine.style.display = mathLine.style.display === 'none' ? 'block' : 'none'; // @no
      });
      c.appendChild(mathLine);
    }
    return c;
  }
  // ONE PAGE AN EXERCISE (Phil 12-27 06:35 'just put them all together in history ... Just make them all the same'): the lift page is one title, one graph and one list of every day, each under the name it was done under; no menu of names, no 'Other work'.
  // The graph has one measure: pounds or reps (or seconds, or yards), whichever most of the newest 12 days carry (a band day and a weighted day share no axis); a day in another measure is in the list alone. The star and the shade are the best of all her days in it, one day each: the graph draws the newest 12, so a star can be older.
  // The goal bar is the Profile row's own (a goal is met at its own variant, C59, never by an easier one). A short day is in the list, in no graph and no record.
  // KID SCREEN (C49): his pass of 12-27 17:33 on qa/for-phil/PROFILE-ONE-1227-*.png (A181). Reversing line: false.
  var PROFILE_ONE_ON = true; // @C49 A181, Phil 12-27 17:33 'Pass'
  function loadProfileDetail(x, panel) {
    // R661 item 1 (Phil 2026-08-28: "bar tap → detail takes ~10s; near-instant, same
    // optimistic/cache pattern as swaps"): the last payload for this exercise paints INSTANTLY
    // from localStorage; the fresh fetch lands in the background and repaints only while the
    // panel is UNTOUCHED (the D3 law — a late repaint must never tear an open panel out from
    // under the athlete). The key carries CACHE_V so client cache bumps invalidate history too.
    var hkey = 'bp_hist_' + CACHE_V + (PROFILE_ONE_ON ? '_one' : '') + '_' + athlete + '_' + x.exercise; // the one page's answer is its own, never an older page's @C67
    var cachedStr = null, cachedAt = 0;
    try { var rawH = localStorage.getItem(hkey); if (rawH) { var pH = JSON.parse(rawH); cachedStr = JSON.stringify(pH.data); cachedAt = Number(pH.at) || 0; } } catch (eC0) { cachedStr = null; cachedAt = 0; }// @no
    var painted = false;
    panel._touched = false;
    panel.addEventListener('click', function () { panel._touched = true; }, true);
    function renderPayload(d) {
        panel.innerHTML = '';
        var all = (d && d.ok && d.days) || [];   // newest-first; server already dropped flagged outliers @C49
        // F-E (Phil 2026-08-12): ZERO-REP rows are not history.
        all = all.map(function (day) {
          var sets = (day.sets || []).filter(function (s) { return Number(s.reps) > 0 || (PROFILE_ONE_ON && (s.s > 0 || s.yd > 0)); });// @C49 @C67
          return Object.assign({}, day, { sets: sets });
        }).filter(function (day) { return (day.sets || []).length > 0; });// @C49
        if (!all.length) { panel.appendChild(el('div', 'p-detail-note', 'No history yet.')); return; } // @C49
        // C19 — THE PAGE, fixed order, nothing else: 1 title (variant + level, with the variant
        // dropdown) · 2 line graph (volume per round, DATES on the axis, tappable) · 3 goal bar ·
        // 4 session history, collapsed by default. C18 deleted everything that restated any of it.
        var variants = [];
        all.forEach(function (day) {
          var v2 = String(day.variant || '').trim(); // @C49
          if (v2 && variants.indexOf(v2) < 0) variants.push(v2);// @C49
        });
        function renderSeries(series) {
          panel.innerHTML = '';
          var sKey = series.toLowerCase();
          // C27: the DROPDOWN IS THE TITLE — variant in the control, level beside it, one line,
          // one statement of the variant (the H1 doubled it and wrapped into a column).
          var head = el('div', 'p-dt-head');
          var sel = document.createElement('select'); sel.className = 'p-dt-var';
          (variants.length ? variants : [series || x.name]).forEach(function (v2) {// @C49
            var o = document.createElement('option'); o.value = v2; o.textContent = titleName(v2);
            if (String(v2).toLowerCase() === sKey) o.selected = true;// @C49
            sel.appendChild(o);
          });
          sel.addEventListener('change', function () { renderSeries(sel.value); });
          head.appendChild(sel); // @C49
          if (x.level) head.appendChild(el('span', 'p-dt-lvl', 'L' + x.level)); // @C49
          if (!PROFILE_ONE_ON) panel.appendChild(head); // @C49 the row she tapped, just above, is the title and the level
          var days = all.filter(function (day) {
            var dv = String(day.variant || '').trim().toLowerCase(); // @C49
            return PROFILE_ONE_ON || !dv || dv === sKey;   // generic/parent-named Blueprint logs count as the series @C49
          });
          if (!days.length) days = all;// @C49
          // C26 (withdrawing C23): an excluded day is BAD DATA, not a short workout — it does not
          // render at all. The soft-delete overlay keeps every row; the restore list is an ADMIN
          // surface (the shortlist diag), never the profile.
          if (!PROFILE_ONE_ON) days = days.filter(function (day) { return !day.short; });// @C49
          if (!days.length) { panel.appendChild(el('div', 'p-detail-note', 'No history yet.')); return; } // @C49
          var unit = null;
          days.forEach(function (day) { if (!unit && day.vol_unit) unit = day.vol_unit; });// @C49
          unit = unit || 'lb'; // @C49
          var mk = (d && d.marks && d.marks[sKey]) || {};// @C49
          if (PROFILE_ONE_ON) { // @C49 @C67
            var vols = days.filter(function (day) { return !day.short && Number(day.vol) > 0; }), cntU = {}; vols.slice(0, 12).forEach(function (day) { cntU[day.vol_unit] = (cntU[day.vol_unit] || 0) + 1; }); // @C49
            if (vols.length) unit = Object.keys(cntU).sort(function (p, q) { return cntU[q] - cntU[p]; })[0]; // @C49 a tie: the newest day's (its key came first)
            mk = {}; vols.forEach(function (day) { if (day.vol_unit !== unit) return; if (day.best_e1 != null && (!mk.star || Number(day.best_e1) > Number(mk.star.best_e1))) mk.star = day; if (!mk.shade || Number(day.vol) > Number(mk.shade.vol)) mk.shade = day; }); // @C49
          }
          var live = days.filter(function (day) { return !day.short && (!PROFILE_ONE_ON || day.vol_unit === unit); });   // C13: shorts hold no records @C49
          // 2. THE GRAPH — ONE POINT PER SESSION at that session's own volume (R661 item 3, Phil
          // 2026-08-28, superseding C19's "volume per round": on his own device Aug 22 (6,600) and
          // Aug 24 (6,200) shared a round and rendered as one 12,800 point — "No summing, ever").
          // Points chronological by date, short sessions excluded, dates on the axis, no caption,
          // no glyphs (marks live in the list), every point tappable to its own session card.
          var rpts = live.filter(function (day) { return Number(day.vol) > 0; })// @C49
            .map(function (day) { return { date: day.date, v: Number(day.vol), days: [day] }; })
            .sort(function (a, b) { return String(a.date) < String(b.date) ? -1 : 1; })// @C49
            .slice(-12);// @C49
          var breakdown = el('div', 'p-dt-break');
          function showRound(pp) {
            breakdown.innerHTML = '';
            pp.days.forEach(function (day) { breakdown.appendChild(sessionCard(day, unit, seriesOpts(day))); });
          }
          if (days.length >= 2 && rpts.length >= 2) {// @C49
            panel.appendChild(bigChart(
              rpts.map(function (pp) { return { date: pp.date, v: pp.v, lbl: fmtHistDate(pp.date) }; }),
              unit === 'lb' || (PROFILE_ONE_ON && /^(s|yd)$/.test(unit)) ? unit : '', null, { onTap: function (i2) { showRound(rpts[i2]); } })); // @C49
            panel.appendChild(breakdown);
          }
          // 3. THE GOAL BAR — the one forward-looking thing on the page (from the profile row the
          // athlete tapped; the served rung's own numbers, D1's resolver).
          if (days.length >= 2 && x.goal && (x.goal.load != null || x.goal.reps != null)) {// @C49
            var gwrap = el('div', 'p-dt-goal');
            var gtxt = x.goal.load != null ? ('goal: ' + x.goal.load + ' lb × ' + x.goal.reps) // @C49
                                           : ('goal: ' + x.goal.reps + ' reps');
            gwrap.appendChild(el('div', 'p-dt-goaltxt', gtxt));
            // C28: the bar reads the athlete's BEST FOR THIS VARIANT against the goal, raw units,
            // computed from the sets on this page — the profile row's progress nulls under the
            // R023 variant-jump guard, and a bar reading empty when the athlete has beaten the
            // number is worse than no bar. Goal source: the CURRENT serving rung's pass standard.
            var bestRaw = 0, goalRaw = null;
            if (x.goal.load != null) {// @C49
              goalRaw = Number(x.goal.load) * (1 + (Number(x.goal.reps) || 0) / 30);// @C49
              days.forEach(function (day) { (day.sets || []).forEach(function (s2) {// @C49
                var l = Number(s2.load), rp = Number(s2.reps) || 0;// @C49
                if (l > 0 && rp > 0) bestRaw = Math.max(bestRaw, l * (1 + rp / 30));// @C49
              }); });
            } else {
              goalRaw = Number(x.goal.reps) || null;// @C49
              days.forEach(function (day) { (day.sets || []).forEach(function (s2) {// @C49
                bestRaw = Math.max(bestRaw, Number(s2.reps) || 0);// @C49
              }); });
            }
            if (PROFILE_ONE_ON && x.progress != null) { goalRaw = 1; bestRaw = Number(x.progress); } // @C59 the row's own bar
            if (goalRaw > 0) {// @C49
              var bar = el('div', 'p-dt-bar');
              var fill = el('div', 'p-dt-fill');
              fill.style.width = Math.round(Math.max(0, Math.min(1, bestRaw / goalRaw)) * 100) + '%'; // @C49
              bar.appendChild(fill); gwrap.appendChild(bar);
            }
            panel.appendChild(gwrap);
          }
          // 4. SESSION HISTORY — collapsed by default; every session for the selected variant,
          // short sessions greyed and visible (C13: history is evidence, the graph is a claim).
          function seriesOpts(day) {
            var d10 = String(day.date).slice(0, 10);
            if (PROFILE_ONE_ON) return { shade: mk.shade === day, star: mk.star === day, short: !!day.short }; // @C49
            return { shade: mk.shade_date === d10 && !day.short, star: mk.star_date === d10 && !day.short, short: !!day.short };// @C49
          }
          var hwrap = el('div', 'p-dt-hist'); hwrap.style.display = 'none'; // @A129
          var htog = el('button', 'p-more'); htog.type = 'button';
          htog.textContent = 'Sessions (' + days.length + ') ▾';
          htog.addEventListener('click', function () {
            var open2 = hwrap.style.display !== 'none';
            hwrap.style.display = open2 ? 'none' : 'block'; // @no
            htog.textContent = 'Sessions (' + days.length + ') ' + (open2 ? '▾' : '▴'); // @no
          });
          days.forEach(function (day) { hwrap.appendChild(sessionCard(day, unit, seriesOpts(day))); });
          if (days.length === 1) { hwrap.style.display = 'block'; htog.style.display = 'none'; }   // C20: one session = just that session @C49
          panel.appendChild(htog);
          panel.appendChild(hwrap);
          // C8 — OTHER VARIANTS GO AT THE BOTTOM (his spec verbatim; placement is the spec's own:
          // "Below the session list, add an 'Other work' section: every other variant of this parent
          // the athlete has performed, each with its last-performed date and its own best set and
          // best session volume, each tappable to its own series with its own graph. No cross-variant
          // math, no merged line, ever."). Each row is computed ONLY from its own variant's days;
          // shorts hold no records (C13) and excluded days never reached the payload (C26). Volume
          // prints bare per C5. Tap = renderSeries(v), the dropdown's own path — one mechanism.
          var others = variants.filter(function (v2) { return String(v2).toLowerCase() !== sKey; });// @C49
          var osec = el('div', 'p-dt-others');
          osec.appendChild(el('div', 'p-dt-others-h', 'Other work'));
          var oN = 0;
          others.forEach(function (v2) {
            var vKey = String(v2).toLowerCase();
            var vdays = all.filter(function (day) {
              return String(day.variant || '').trim().toLowerCase() === vKey && !day.short; // @C49
            });
            if (!vdays.length) return;   // all-short variants stay reachable via the dropdown, never a record row @C49
            var last = vdays[0].date;    // `all` is newest-first; the filter preserves order @C49
            var bestSet = null, bestE = 0, bestVol = 0;
            vdays.forEach(function (day) {
              bestVol = Math.max(bestVol, Number(day.vol) || 0);// @C49
              (day.sets || []).forEach(function (s2) {// @C49
                var l = Number(s2.load), rp = Number(s2.reps) || 0;// @C49
                if (rp <= 0) return;// @C49
                var e9 = l > 0 ? l * (1 + rp / 30) : rp;   // loaded by Epley, reps-only by reps — never mixed @C49
                if (e9 > bestE) { bestE = e9; bestSet = s2; }// @C49
              });
            });
            var bs = bestSet ? (Number(bestSet.load) > 0 ? (bestSet.load + ' lb × ' + bestSet.reps) : (bestSet.reps + ' reps')) : '—'; // @C49
            var row = el('button', 'p-dt-other'); row.type = 'button';
            row.appendChild(el('span', 'p-dt-other-n', titleName(v2)));
            row.appendChild(el('span', 'p-dt-other-d',
              fmtHistDate(last) + ' · best ' + bs + (bestVol > 0 ? ' · vol ' + Math.round(bestVol) : ''))); // @C49
            row.addEventListener('click', function () { renderSeries(v2); });
            osec.appendChild(row); oN++;
          });
          if (oN && !PROFILE_ONE_ON) panel.appendChild(osec);// @C49
        }
        renderSeries(String((d && d.series_variant) || x.variant || '').trim()); // @C49
    }
    if (cachedStr) { try { renderPayload(JSON.parse(cachedStr)); painted = true; } catch (eC1) { painted = false; } }// @C49
    // R1359: the panel is PAINTED and its payload is fresh — there is nothing a round trip can add,
    // so no request is made. Six lifts tapped in the profile cost six cold invocations before this
    // (Phil's own 2026-10-01T18:35Z: six `history` rows in 57 s, server 53-87 ms each); a stale or
    // epoch-superseded payload still refreshes exactly as it did, and an unpainted panel still fetches.
    if (painted && histCacheFresh(cachedAt)) {// @no
      try { window.BP_histSkips = (window.BP_histSkips || 0) + 1; } catch (eSk) {}   // j69 seam @no
      return;
    }
    if (!painted) { panel.innerHTML = ''; panel.appendChild(el('div', 'p-detail-note', 'Loading…')); } // @C49
    // HISTORY P0 (Phil 2026-08-14, display lane item 0): this was a RAW single-attempt fetch — one
    // Apps Script hiccup and the panel read "Could not load history" with no retry, which is the
    // failure Phil and an athlete both hit. fetchJson retries twice and classes server vs offline; the
    // load-time stamp feeds the 2-second budget check (measured, never guessed).
    var tH0 = Date.now();
    fetchJson(readUrl() + '?action=history&athlete=' + encodeURIComponent(athlete) +
          '&token=' + encodeURIComponent(token) + '&exercise=' + encodeURIComponent(x.exercise) + (PROFILE_ONE_ON ? '&one=1' : '') + (painted ? '&bg=histrefresh' : ''))   // P7: a painted panel's refresh is behind her // @C69
      .then(function (d) {
        try { window.BP_lastHistMs = Date.now() - tH0; } catch (eT) {}
        if (d && (d.error === 'server' || d.error === 'offline')) { // @machine:error
          if (painted) return;   // the cached render stands; the athlete lost nothing @machine:error
          panel.innerHTML = '';
          panel.appendChild(el('div', 'p-detail-note', d.error === 'server' ? SERVER_HICCUP : 'Offline — reconnect to see history.')); // @machine:error
          // R674 (L187's profile half, 2026-08-28): the note says "Tap again." but _loaded was set
          // before the fetch and never reset, so no tap ever refetched — one transient hiccup killed
          // this exercise's detail until a full profile reload. Failure-without-paint re-arms the row.
          panel._loaded = false;
          return;
        }
        var freshStr = null; try { freshStr = JSON.stringify(d); } catch (eS) {}
        try { if (freshStr) localStorage.setItem(hkey, JSON.stringify({ at: Date.now(), data: d })); }// @no
        catch (eW) {
          // quota: shed only OUR history entries, then try once more — never touch other keys @no
          try {
            for (var iH = localStorage.length - 1; iH >= 0; iH--) {
              var kH = localStorage.key(iH);
              if (kH && kH.indexOf('bp_hist_') === 0 && !/_epoch$/.test(kH)) localStorage.removeItem(kH); // @no
            }
            if (freshStr) localStorage.setItem(hkey, JSON.stringify({ at: Date.now(), data: d }));// @no
          } catch (eW2) {}
        }
        if (painted && (panel._touched || (freshStr && freshStr === cachedStr))) return;   // untouched-only repaint; identical payload repaints nothing @C49
        renderPayload(d);
      })
      .catch(function () {
        if (painted) return;// @machine:error
        panel.innerHTML = ''; panel.appendChild(el('div', 'p-detail-note', 'Could not load history.')); // @machine:error
        panel._loaded = false;   // R674: same law as the server branch — a failed panel re-arms
      });
  }


  // A LARGER, labelled 1RM chart for the tap-open detail (Everfit-style): area fill, dots, the latest
  // value called out, and a date span + total gain caption. The point is progress you can't miss.
  function bigChart(pts, unit, metric, opts) {
    opts = opts || {};// @no
    // C5: '' means a computed volume with no honest raw unit — print the number bare.
    var u = /^(lb|s|yd)$/.test(unit) ? ' ' + unit : (/rep/i.test(String(unit || '')) ? ' reps' : ''); // @C49
    var vs = pts.map(function (p) { return p.v; });
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    if (hi === lo) hi = lo + 1;// @no
    var W = 300, H = 150, PADX = 12, PADT = 24, PADB = 30, n = pts.length, NS = 'http://www.w3.org/2000/svg';
    var xy = pts.map(function (p, i) {
      return [PADX + (n === 1 ? 0 : (i * (W - PADX * 2) / (n - 1))), (H - PADB) - ((p.v - lo) / (hi - lo)) * (H - PADT - PADB)];// @no
    });
    var d = xy.map(function (c, i) { return (i ? 'L' : 'M') + c[0].toFixed(1) + ' ' + c[1].toFixed(1); }).join(' '); // @no
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'bigchart'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    function add(tag, attrs, txt) { var e = document.createElementNS(NS, tag); Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); if (txt != null) e.textContent = txt; svg.appendChild(e); return e; }// @no
    add('path', { class: 'bc-area', d: d + ' L' + xy[n - 1][0].toFixed(1) + ' ' + (H - PADB) + ' L' + xy[0][0].toFixed(1) + ' ' + (H - PADB) + ' Z' });
    add('path', { class: 'bc-line', d: d });
    xy.forEach(function (c, i) {
      var p = pts[i];
      // C18f/C21: the graph carries NO record glyphs — the star belongs to a set row and the shade
      // to a session card; the graph is a clean line whose points decompose by tap.
      add('circle', { class: i === n - 1 ? 'bc-dot bc-now' : 'bc-dot', cx: c[0].toFixed(1), cy: c[1].toFixed(1), r: i === n - 1 ? 4 : 2.6 }); // @C49
      if (p.lbl && (n <= 6 || i === 0 || i === n - 1 || ((i > 1 || !PROFILE_ONE_ON) && i % 2 === (n - 1) % 2))) add('text', { class: 'bc-xlbl', x: (PROFILE_ONE_ON && i === 0 ? 0 : PROFILE_ONE_ON && i === n - 1 ? W : c[0]).toFixed(1), y: (H - 4).toFixed(1), 'text-anchor': PROFILE_ONE_ON && i === 0 ? 'start' : PROFILE_ONE_ON && i === n - 1 ? 'end' : 'middle' }, p.lbl); // @C49
      // EVERY point is tappable (spec: no number that can't be decomposed) — a wide invisible hit
      // target over each dot, because a 2.6px circle is not a tap target on a phone.
      if (opts.onTap) {// @no
        var hit = add('circle', { class: 'bc-hit', cx: c[0].toFixed(1), cy: c[1].toFixed(1), r: 13, fill: 'transparent' });
        (function (idx) { hit.addEventListener('click', function () { opts.onTap(idx); }); })(i);
      }
    });
    add('text', { class: 'bc-val', x: (xy[n - 1][0] > W - 46 ? xy[n - 1][0] - 6 : xy[n - 1][0] + 6).toFixed(1), // @no
      y: Math.max(13, xy[n - 1][1] - 7).toFixed(1), 'text-anchor': xy[n - 1][0] > W - 46 ? 'end' : 'start' }, vs[n - 1] + u); // @C49
    var wrap = el('div', 'bc-wrap'); wrap.appendChild(svg);
    // C18c/d: NO caption — dates live on the axis; the line shows its own direction.
    if (metric) wrap.appendChild(el('div', 'bc-cap', metric)); // @C49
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
    { key: 'Upper Body Max',            label: 'Upper body max strength' }, // @A107
    { key: 'Lower Body Max',            label: 'Lower body max strength' }, // @A107
    { key: 'Upper Body Relative',       label: 'Upper body relative strength' }, // @A107
    { key: 'Lower Body Relative',       label: 'Lower body relative strength' }, // @A107
    { key: 'Upper Body Str Endurance',  label: 'Upper body strength endurance' }, // @A107
    { key: 'Lower Body Str Endurance',  label: 'Lower body strength endurance' } // @A107
  ];
  // TAP A BAR -> that quality's lifts (S20 drill-down, Phil 2026-07-28). The bars ARE the navigation:
  // tapping one opens its lifts inline (weakest first, badged "sets your level"), replacing the old flat
  // all-exercises scroll. `byQuality` is { qualityKey: [lift rows, weakest-first] }.
  function ladderCard(cats, byQuality) {
    var byKey = {};
    (cats || []).forEach(function (c) { byKey[c.category] = c; });// @no
    // The ceiling is DATA (server sends orderMax = the highest rung Level Standards define). Hardcoding 9
    // meant an advanced kid pegged near full and extending the sheet would silently overflow the bar; now
    // the bars rescale the moment Phil adds level-4 rungs. Round to a multiple of 3 so every level is a
    // whole block of three steps.
    var OM = 9;// @C49
    (cats || []).forEach(function (c) { if (c && c.orderMax) OM = Math.max(OM, Number(c.orderMax)); });// @A107
    OM = Math.max(3, Math.round(OM / 3) * 3);// @C49
    var card = el('div', 'ladder');
    // R027/I3 (Phil 2026-08-16): title only — the worst-first explainer is dropped; the bars are
    // already ordered worst-first and the ▾ chevron carries the tap affordance.
    var ladH = el('div', 'ladder-h', 'Where you stand'); card.appendChild(ladH); // @A107
    if (LEVEL_EXPLAINER_ON) {   // A160: the level explainer, shut until her tap (D426's pattern) @C49
      var lvI = el('button', 'p-info', 'ⓘ'); lvI.type = 'button'; lvI.title = 'What your level means';
      var lvN = el('div', 'p-clk-n slot-lesson level-explainer'); lvN.hidden = true;
      LEVEL_EXPLAINER_LINES.forEach(function (ln) { lvN.appendChild(el('div', '', ln)); });
      lvI.addEventListener('click', function (ev) { ev.stopPropagation(); lvN.hidden = !lvN.hidden; });
      lvN.addEventListener('click', function () { lvN.hidden = true; });
      ladH.appendChild(lvI); card.appendChild(lvN);
    }
    var panels = [];
    // WORST FIRST (B7, approved mock): iterate qualities by their level ascending — the weakest
    // quality is the headline. LADDER_ORDER was a fixed display order; it survives only as the
    // tie-break and the no-data tail.
    var ORD = LADDER_ORDER.slice().sort(function (qa, qb) {// @A107
      var ca = byKey[qa.key], cb = byKey[qb.key];
      var la = ca ? parseFloat(ca.low != null ? ca.low : ca.span) : NaN, lb = cb ? parseFloat(cb.low != null ? cb.low : cb.span) : NaN;// @C49
      if (isNaN(la) && isNaN(lb)) return 0; if (isNaN(la)) return 1; if (isNaN(lb)) return -1;// @C49
      return la - lb;
    });
    ORD.forEach(function (q) {
      var c = byKey[q.key];
      var lifts = (byQuality && byQuality[q.key]) || [];// @C49
      var tappable = lifts.length > 0;// @C49
      var row = el('div', 'ldr-row' + (c ? '' : ' empty') + (tappable ? ' opens' : '')); // @C49
      // label (two lines: "Upper body" / "max strength" — fits a 390px phone without shrinking type)
      var lab = el('div', 'ldr-lab');
      var m = q.label.match(/^(upper body|lower body)\s+(.*)$/i);
      if (m) { lab.appendChild(el('span', 'ldr-lab-1', m[1])); lab.appendChild(el('span', 'ldr-lab-2', m[2])); } // @no
      else { lab.appendChild(el('span', 'ldr-lab-2', q.label)); }
      row.appendChild(lab);
      // the track: OM rung ticks, continuous fill to the weakest lift's exact rung+fraction
      var track = el('div', 'ldr-track');
      for (var i = 1; i < OM; i++) {
        var tk = el('div', 'ldr-tick' + (i % 3 === 0 ? ' block' : ''));   // heavier at each level boundary @A107
        tk.style.left = (i / OM * 100) + '%'; track.appendChild(tk);
      }
      if (c) {// @A107
        var pos = c.maxed && c.n === c.maxed ? OM : Math.min(OM, (Number(c.order) || 0) + (Number(c.frac) || 0));// @A107
        var fill = el('div', 'ldr-fill'); fill.style.width = (pos / OM * 100) + '%';
        track.appendChild(fill);
      }
      row.appendChild(track);
      // the level badge (the weakest lift's level) + a chevron when the bar opens lifts
      var badge = el('div', 'ldr-badge', c ? ('L' + c.low) : '—'); // @A107
      if (tappable) badge.appendChild(el('span', 'ldr-chev', '▾')); // @A107
      row.appendChild(badge);
      card.appendChild(row);
      if (tappable) {// @C49
        var panel = el('div', 'ldr-drill'); panel.hidden = true;
        // C31/C40: the drill-down shows the column C parent + level per lift via the ONE row
        // component — same row, same tap, same detail page as Strongest/Needs. The leveling clocks
        // moved to their OWN section below Tell Coach (C42) — no clock renders in any drill-down.
        // R661 item 4 (Phil 2026-08-28): drill rows carry NO bars (category bars are the only bars)
        // and every exercise opens ALREADY EXPANDED to its line graph the moment the category opens.
        var drillWraps = [];
        lifts.forEach(function (lift, i) {
          var pr2 = profileRow(lift, { drill: true });
          if (i === 0) pr2.insertBefore(el('div', 'pc-sets', 'sets your level'), pr2.firstChild);   // weakest = the floor @C49
          panel.appendChild(pr2); drillWraps.push(pr2);
        });
        card.appendChild(panel);
        panels.push({ row: row, panel: panel });
        row.setAttribute('role', 'button'); row.setAttribute('tabindex', '0'); row.setAttribute('aria-expanded', 'false');
        var toggle = function () {
          var willOpen = panel.hidden;
          panels.forEach(function (p) { p.panel.hidden = true; p.row.classList.remove('open'); p.row.setAttribute('aria-expanded', 'false'); }); // @C49
          if (willOpen) {// @C49
            panel.hidden = false; row.classList.add('open'); row.setAttribute('aria-expanded', 'true');
            // R661 item 4: exercises open already expanded to their graphs (lazy — only on open)
            drillWraps.forEach(function (w) { if (w._openDetail) w._openDetail(); });// @C49
            
          }
        };
        row.addEventListener('click', toggle);
        row.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } }); // @no
      }
    });
    return card;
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
    var m = String(lv == null ? '' : lv).match(/^(\d+)\.(\d)/); // @C49
    return m ? (Number(m[1]) - 1) * 3 + Number(m[2]) : null;// @A107
  }
  function profileRow(x, opts) {
    var wrap = el('div', 'p-rowwrap'); wrap._ex = x.exercise;   // the finish screen's tile opens its row by name @C49
    var row = el('button', 'p-row'); row.type = 'button';
    var l1 = el('div', 'p-row-1');
    // C40: the first layer is the Level Standards COLUMN C PARENT, sheet-spelled — x.exercise IS
    // that string verbatim (the band match is exact and case-sensitive), so a laddered row renders
    // it as-is; the live variant is one tap in (the detail's dropdown title). Non-laddered rows
    // have no column C parent and keep their own display name (C32b dash strip stays there).
    var ladRow = x.level != null && x.level !== ''; // @A107
    l1.appendChild(el('span', 'p-row-n', ladRow ? String(x.exercise || x.name) // @A107
                                                : String(titleName(x.variant || x.name)).replace(/^\s*-\s*/, ''))); // @C49
    // C38: every laddered row carries its OWN ladder bar — the Where You Stand track one level down.
    // Scale = this exercise's full ladder (top_level, never an assumed 9); ticks per rung, heavier at
    // level boundaries; fill = rung + clearance fraction, the same math the category bars use.
    // R661 item 4 (Phil 2026-08-28): "Bars exist at category level only — never inside the drill,
    // so category-bars and exercise-bars can't be confused." A drill row renders NO bar; the C38
    // bars on Strongest/Needs stand (his sentence scopes the drill). Reversing line: drop `!drill`.
    var drill = !!(opts && opts.drill);// @C49
    var ordR = levelOrderOf(x.level);
    if (ordR != null && !drill) {// @A107
      var topR = levelOrderOf(x.top_level); if (topR == null || topR < ordR) topR = Math.max(ordR, 9);// @C49
      var trk = el('div', 'p-row-track');
      for (var ti = 1; ti < topR; ti++) {
        var tk2 = el('div', 'p-row-tick' + (ti % 3 === 0 ? ' block' : '')); // @A107
        tk2.style.left = (ti / topR * 100) + '%'; trk.appendChild(tk2);
      }
      var posR = x.maxed ? topR : Math.min(topR, ordR + (Number(x.progress) || 0));// @A107
      var fl = el('div', 'p-row-fill'); fl.style.width = (posR / topR * 100) + '%';
      trk.appendChild(fl);
      l1.classList.add('bar');
      l1.appendChild(trk);
    }
    if (x.level != null && x.level !== '') { // @A125
      var bd = el('span', 'p-row-l', 'L' + x.level);
      bd.appendChild(el('span', 'p-row-chev', '▾'));
      l1.appendChild(bd);
    } else {
      l1.appendChild(el('span', 'p-row-chev', '▾'));
    }
    row.appendChild(l1);
    // BIGGEST NEEDS rows carry the target in ONE format, every row — "goal:" and nothing else.
    if (opts && opts.goal && x.goal && (x.goal.load != null || x.goal.reps != null)) {// @C49
      row.appendChild(el('div', 'p-row-goal', x.goal.load != null
        ? 'goal: ' + x.goal.load + ' lb × ' + x.goal.reps // @C49
        : 'goal: ' + x.goal.reps + ' reps'));
    }
    var det = el('div', 'p-detail'); det.style.display = 'none'; det._loaded = false;
    row.addEventListener('click', function () {
      var open = det.style.display !== 'none';
      det.style.display = open ? 'none' : 'block'; // @no
      if (!open && !det._loaded) { det._loaded = true; loadProfileDetail(x, det); }// @no
    });
    // R661 item 4: inside the category drill an exercise opens ALREADY EXPANDED to its line graph
    // (session lists stay collapsed — the detail's own default). The drill calls this on category
    // open, so nothing fetches for categories never opened; item 1's cache makes re-opens instant.
    wrap._openDetail = function () {
      if (det.style.display !== 'none') return; // @no
      det.style.display = 'block';
      if (!det._loaded) { det._loaded = true; loadProfileDetail(x, det); }// @no
    };
    wrap.appendChild(row); wrap.appendChild(det);
    return wrap;
  }
  function renderProfile(list, summary, categories, clocks, payload) {
    SESSION = parkKept() ? PARK.s : null; app.innerHTML = '';   // row 941 (1) @C55
    meta.textContent = athlete + ' · your progress';
    if (!list.length) { app.appendChild(el('p', 'empty', 'No exercises yet.')); return; } // @C49


    // ONE dataset, three sorts (+ the quality grouping the ladder bars read).
    var laddered = [], other = [];
    list.forEach(function (x) {
      if (x.level != null && x.level !== '') laddered.push(x); else other.push(x); // @A107
    });
    var lvlAsc = function (a, b) {
      var la = parseFloat(a.level), lb = parseFloat(b.level);
      if (la !== lb) return la - lb;// @A107
      return (a.progress || 0) - (b.progress || 0);// @A107
    };
    var QKEYS = ['Upper Body Max', 'Lower Body Max', 'Upper Body Relative', 'Lower Body Relative', // @A107
                 'Upper Body Str Endurance', 'Lower Body Str Endurance'];
    var byQuality = {};
    list.forEach(function (x) {
      if (x.quality && QKEYS.indexOf(x.quality) >= 0) (byQuality[x.quality] || (byQuality[x.quality] = [])).push(x);// @A107
    });
    Object.keys(byQuality).forEach(function (k) { byQuality[k].sort(lvlAsc); });// @C49

    // C32c: the minus renders as words, with the rewritten copy behind the ⓘ (the spec's LEVELING
    // CLOCK language). C42 (superseding C37's in-drill placement): the clock is per-SIDE machinery
    // (two clocks, L137) — inside any one category it reads as missing from the other two, so it is
    // its OWN section, two rows, directly below Tell Coach. The gating lift names itself in the
    // tooltip, never on the row.
    var MINUS_COPY = 'you moved up without passing yet — pass at this level and it sticks; three rounds without a pass returns you to the previous sub-level.'; // @C49
    // R1569 (W-I) — ON. A13 PASS (Phil 2026-10-14 11:48), shots design/a13/r1569-phone-clock-{off,on}.png.
    // The engine half (R1569_HEADER_SERVES_THE_ROUND, deployed @1111) made a Coach View header print the rung the
    // round SERVES, with the clock's rung owed beside it. This is the SAME ruling on the kid's screen: an athlete's card
    // read "Round 1 of 3 at 3.2 · not passed yet" all round while his board served 3.1, and now reads
    // "at 3.1 · not passed yet · 3.2 next round". `header_level`/`owed_level` ride the profile payload
    // (_handleProfile_), and both reads fall back to the CLOCK's rung, so a payload cached before @1111 renders
    // exactly what it renders today (rig arm 4). Rig: qa/harness/r1569-phone-clock-row.mjs (10 arms).
    var R1569_PHONE_SERVES_THE_ROUND = true;// @C49
    function clockRowFor(c) {
      if (!c) return null;// @no
      var sideWord = c.side === 'LE' ? 'Lower body' : c.side === 'UE' ? 'Upper body' : String(c.side || ''); // @C49
      // the rung this round serves when the flag is on, else the clock's rung exactly as before
      var rung = (R1569_PHONE_SERVES_THE_ROUND && c.header_level) ? c.header_level : c.level;// @C49
      var base = (!c.at_top && c.round != null && c.of != null && rung != null && Number(c.round) <= Number(c.of))// @C56
        ? 'Round ' + c.round + ' of ' + c.of + ' at ' + String(rung).replace(/-$/, '') // @C49
        : (c.english ? String(c.english).replace(/^LE:\s*/, '').replace(/^UE:\s*/, '').replace(/-$/, '') : null); // @C49
      if (!base) return null;// @C49
      var owed = (R1569_PHONE_SERVES_THE_ROUND && c.owed_level) ? (' · ' + String(c.owed_level).replace(/-$/, '') + ' next round') : ''; // @C14
      var row = el('div', 'p-clkrow');
      row.appendChild(el('span', 'p-clkrow-side', sideWord));
      row.appendChild(el('span', 'p-clkrow-txt', base + (c.minus ? ' · not passed yet' : '') + owed)); // @C49
      var tip = (c.gate ? 'Gating lift: ' + c.gate + '.' : '') + (c.minus ? (c.gate ? ' ' : '') + MINUS_COPY : ''); // @C49
      if (tip) {// @C49
        var mb = el('button', 'p-info'); mb.type = 'button'; mb.textContent = 'ⓘ';
        var note = el('div', 'p-clk-n', tip); note.hidden = true;
        mb.addEventListener('click', function (ev) { ev.stopPropagation(); note.hidden = !note.hidden; });
        row.appendChild(mb); row.appendChild(note);
      }
      return row;
    }
    var ckSec = el('section', 'p-block clocks');
    (clocks || []).forEach(function (c) { var r = clockRowFor(c); if (r) ckSec.appendChild(r); });// @C49
    if (ckSec.children.length) app.appendChild(ckSec);// @C49

    // ── 2. WHERE YOU STAND — the quality-ladder BARS, restored exactly (C30: they were never on
    // the delete list; unnamed is unbuilt applies to deletions too). The bars are the whole block;
    // the lift lists live one tap down (C31), clocks with them.
    var laddered2 = categories && categories.length >= 3;// @A107
    if (laddered2) {// @A107
      app.appendChild(ladderCard(categories, byQuality));
    }

    // ── 3. STRONGEST RIGHT NOW — the top of the same list.
    var strongest = laddered.slice().sort(lvlAsc).slice(-3).reverse();// @A107
    if (strongest.length) {// @A107
      var b2 = el('section', 'p-block strong');
      b2.appendChild(el('div', 'p-block-h', 'Strongest right now'));
      strongest.forEach(function (x) { b2.appendChild(profileRow(x)); });
      app.appendChild(b2);
    }

    // ── 4. BIGGEST NEEDS — the bottom of the same list, each with its goal.
    var needs = laddered.slice().sort(lvlAsc).slice(0, 3);// @A107
    if (needs.length) {// @A107
      var b3 = el('section', 'p-block needs');
      b3.appendChild(el('div', 'p-block-h', 'Biggest needs'));
      needs.forEach(function (x) { b3.appendChild(profileRow(x, { goal: true })); });
      app.appendChild(b3);
    }

    // Lifts outside the six qualities + non-laddered work — kept, never hidden (only the aggregate
    // graph and Recent Wins were ever on the delete list). Collapsed, same row, same detail.
    var inQuality = {};
    Object.keys(byQuality).forEach(function (k) { byQuality[k].forEach(function (x) { inQuality[x.exercise] = 1; }); });
    var rest = list.filter(function (x) { return !inQuality[x.exercise]; }).sort(lvlAsc);// @A107
    if (!laddered2) rest = list.slice().sort(lvlAsc);   // no bars renderable: nothing may strand @C49
    if (rest.length) {// @A107
      var togg = el('button', 'p-more', 'Other work (' + rest.length + ') ▾'); togg.type = 'button';
      var wrap2 = el('div', 'p-rest'); wrap2.hidden = true; // @A107
      rest.forEach(function (x) { wrap2.appendChild(profileRow(x)); });
      togg.addEventListener('click', function () {
        wrap2.hidden = !wrap2.hidden;
        togg.textContent = wrap2.hidden ? 'Other work (' + rest.length + ') ▾' : 'Other work (' + rest.length + ') ▴'; // @no
      });
      app.appendChild(togg); app.appendChild(wrap2);
    }

    // F24 (Phil 2026-11-07): "Profile lists the athlete's defaults with a remove button." The block draws
    // only when the athlete has a default; Remove blanks the cell on the athlete's own tap, and the lift serves as itself from the
    // next workout opened. A failed remove keeps the row and says so. A104 no (Phil 2026-11-17): "Put Your defaults at the very
    // bottom of Profile, under the levels." — so it sits after Other work, above only the build footer.
    // P3 (GRADER 12-19 13:04): the block draws from the phone's own copy with the profile, at the same paint; the read behind it
    // (refreshDefaults, one per open, the kid door) refills the copy and redraws only this block. Same block, same place (A107).
    var dfSec = el('section', 'p-block defaults'); dfSec.hidden = true; app.appendChild(dfSec);
    var dfHeld = cachedDefaults(); if (dfHeld) defaultsBlock(dfSec, dfHeld);// @C49

    var mSw = musicSwitch(); if (mSw) app.appendChild(mSw);   // row 938 (1): her one switch and its line, under everything but the build line @C55
    // R607: the build this device runs, one muted line — the debug footer survives the rebuild.
    app.appendChild(el('div', 'build-id', 'build ' + APP_BUILD)); // @no
    if (FIN_GO) finGo(); // @no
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
  // R765 (GRADER 15:55 row 765, C43 'A logged set is never edited'; C68 'the newest line of a set stands'): Mason 12-15 23:09Z re-opened
  // his workout in a new page life and the phone painted the copy cached at his 22:53Z open, taken before he logged; two saved sets
  // showed open at the prescription and his taps on the round's Log saved them again over his 7.5 and 15. A copy of a session that
  // lacks a set this phone logged is never kept, and a line leaving the queue drops the copy taken before it, so the open paints the server's
  // copy or the queue's, never a pre-save one. A set is matched by its round, its exercise and its number (a swapped set's copy is not
  // kept: a cold open, never a wrong one). Reversing line: delete sessLacksLocal and its use below.
  function sessLacksLocal(sid, session) {
    joinLogged(session); var pfx = String(sid) + '|', slots = (session && session.slots) || [];// @machine:save
    for (var k in LOGGED_K) {   // attack 8, 10: the set lines of this phone that landed, never a skipped row's tick or a line still queued
      if (!LOGGED_K[k] || k.indexOf(pfx) !== 0) continue;// @machine:save
      var p = k.slice(pfx.length).split('|');   // a round's name holds ' | ' ('LE | Stab Anti-Rot-Ext'): read from the end
      var setNo = p.pop(), exN = String(p.pop() || '').toLowerCase(), tg = (/#(\w+)$/.exec(exN) || [])[1], cx = p.join('|'), setPfx = String(setNo) + '|', found = false; // @C43
      for (var i = 0; i < slots.length && !found; i++) {
        if (String(slots[i].complex_name) !== cx) continue;// @machine:save
        var exs = slots[i].exercises || [];// @machine:save
        var named = exs.some(function (x) { return String(x.exercise || '').toLowerCase() === exN; });   // attack 7: a swapped-in name is on no row of the round; its set is matched by round and number // @C43
        for (var j = 0; j < exs.length && !found; j++) { var lg = exs[j].logged; if (lg && (tg ? seatTag(slots[i], exs[j].exercise) === tg : !named || String(exs[j].exercise || '').toLowerCase() === exN)) for (var q in lg) { if (q.indexOf(setPfx) === 0) { found = true; break; } } }// @machine:save
      }
      if (!found) return true;// @machine:save
    }
    return false;
  }
  function cacheSession(sid, session) {
    if (sessLacksLocal(sid, session)) { try { var pf = String(sid) + '|', ld = []; for (var kl in LOGGED_K) if (LOGGED_K[kl] && kl.indexOf(pf) === 0) ld.push(landMark(LOGGED_K[kl])); if (!copyPut(sessCacheKey(sid), JSON.stringify({ at: Date.now(), session: session, landed: ld }))) localStorage.removeItem(sessCacheKey(sid)); } catch (eL) {} return; }   // attack 11: kept MARKED with every landed set, never dropped (offline paints it right)   // R765 @C43
    try { if (!copyPut(sessCacheKey(sid), JSON.stringify({ at: Date.now(), mk: PREFETCH_MARK[sid], session: session }))) localStorage.removeItem(sessCacheKey(sid)); } catch (e) {}   // P4 attack 3: a copy that cannot be replaced is dropped, never left older than the answer @no
  }
  function cachedLanded(sid) {
    try { var raw = localStorage.getItem(sessCacheKey(sid)); var e = raw ? JSON.parse(raw) : null; return (e && e.landed && e.landed.length) ? e.landed : null; } catch (e2) { return null; }// @no
  }
  function cachedSession(sid, marked) {   // marked: the open's fallback when its fetch failed (R765 attack 4: Wi-Fi with no data reads onLine true)
    try { var raw = localStorage.getItem(sessCacheKey(sid)); var e = raw ? JSON.parse(raw) : null; if (!e) return null; if (e.landed && e.landed.length && navigator.onLine !== false && !marked) return null; return e.session; } catch (e3) { return null; }// @C43
  }
  function copyStands(sid) { if (!cachedSession(sid) || !PREFETCH_MARK[sid] || dayHeldHere(sid)) return !!cachedSession(sid); try { return JSON.parse(localStorage.getItem(sessCacheKey(sid))).mk === PREFETCH_MARK[sid]; } catch (e) { return true; } } // C13 'The athlete's phone redraws a day not begun whenever its board changes': a saved day stands while the calendar's mark of it does, a day begun here whatever the mark @C13 @C43
  function screenTouched() {
    // "Is there in-progress work the fresh network render must not wipe?" — a logged row, or a stepper
    // the athlete actually touched. It used to test `.stepper:not(.unconfirmed)`, which a WARM-UP
    // stepper matches from birth (it never gets `.unconfirmed`). So instant-painting a cached session
    // whose first round is a warm-up (Curtsy) made this true before the athlete touched anything, and
    // the fresh render carrying the logged/done state was skipped — logged sets never re-showed as done
    // after a reload (#38). `.confirmed` is set only on a real touch.
    return !!document.querySelector('.ex-row.done') || !!document.querySelector('.stepper.confirmed'); // @C49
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
      try { localStorage.removeItem(sessCacheKey(sessionId)); } catch (e) {}// @machine:error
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
      _writeEpochBump_('retry_tap'); // @machine:error
      openSession(sessionId);
    });
    app.appendChild(b);
  }
  // J33-OPENFOLD: which slots and rounds stand open on the board, by place; and the same places opened on the board built over it.
  function openFolds() {
    var f = { slots: [], rounds: [], ns: 0, nr: 0 };
    try {
      ['slot', 'round'].forEach(function (k) {
        var all = app.querySelectorAll('.' + k); f[k === 'slot' ? 'ns' : 'nr'] = all.length; // @no
        Array.prototype.forEach.call(all, function (n, i) { if (n.classList.contains('open')) f[k + 's'].push(i); }); // @no
      });
    } catch (e) {}
    return f;
  }
  function openFoldsAgain(f) {
    try {
      var ss = app.querySelectorAll('.slot'), rs = app.querySelectorAll('.round');
      if (ss.length !== f.ns || rs.length !== f.nr) return;// @C49
      f.slots.forEach(function (i) { ss[i].classList.add('open'); });
      f.rounds.forEach(function (i) { rs[i].classList.add('open'); });
    } catch (e) {}
  }
  function safeRender(s, sessionId) {
    try { render(s); return true; }// @machine:error
    catch (e) {
      reportError('render_crash', (e && e.message) || String(e), 'openSession ' + sessionId, e && e.stack); // @machine:error
      showRetryCard(sessionId, 'Something went wrong showing this workout.');
      return false;
    }
  }
  // 20s, not 8: a COLD session build legitimately takes ~11.2s (measured, the INSTANT OPEN note
  // below) — an 8s watchdog showed the card on every cold open. 20s clears the honest cold path
  // and still bounds the minutes-long hang an athlete hit. The pending fetch stays alive under the card:
  // a late success repaints the workout (screenTouched is false on the card).
  var OPEN_WATCHDOG_MS = 20000;// @C49
  // R996 (Phil 2026-09-12, verbatim: "'Try again': the number is workout open under 8 s warm. The morning report counts
  // opens over 8 s per real athlete, every day."): the phone TIMES the tap-to-first-paint and reports an open that passed
  // 8 s as `workout_open_slow` with the measured seconds — detection only; the budget is Thresholds!workout_open_max_s
  // (8), graded by the report's SLOW OPENS line (the L326 pattern). A cached instant paint is a fast open; the 20 s
  // watchdog above still owns the still-pending case and an open it already reported is not reported twice.
  var OPEN_SLOW_REPORT_MS = 8000;// @machine:error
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
  var OPEN_CLOCK_REPORT_MS = 0;// @machine:error
  var OPEN_CLOCK_HW = { d: '', ms: 0 }, CARD_CLOCK_HW = { d: '', ms: 0 };
  function openClockDay() {
    var n = new Date();   // the KID's local day, the same day the engine files the row under (`_localDay_`)
    return n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2); // @no
  }
  function reportOpenClock(sessionId, ms, act) {
    try {
      // K5-CLOCKUNWRITTEN item (1): ONE writer, two populations, and the act chooses the whole triple —
      // kind, token and mark. A second copy of this body for the card would drift from the open's the
      // first time either changed, which is the fault `_phone_clock_rows` records against two laws in
      // two shapes. The OPEN path is byte-for-byte what shipped on 10-25 for every value of `act` but
      // `card`, so nothing about the population already on phones depends on this branch.
      var card = (act === 'card'), kind = card ? CARD_CLOCK_KIND : OPEN_CLOCK_KIND, // @machine:error
          hwKey = card ? 'bp_card_hw' : 'bp_open_hw', hw = card ? CARD_CLOCK_HW : OPEN_CLOCK_HW; // @machine:error
      ms = Math.round(Number(ms) || 0);// @no
      if (!(ms > OPEN_CLOCK_REPORT_MS)) return;// @machine:error
      var day = openClockDay(), prev = (hw.d === day) ? hw.ms : 0;// @machine:error
      try {
        var raw = localStorage.getItem(hwKey), o = raw ? JSON.parse(raw) : null;// @no
        if (o && o.d === day) prev = Math.max(prev, Number(o.ms) || 0);// @machine:error
      } catch (eR) {}
      if (ms <= prev) return;            // the day's high-water stands — a MAXIMUM needs no second witness @machine:error
      hw = { d: day, ms: ms };
      if (card) CARD_CLOCK_HW = hw; else OPEN_CLOCK_HW = hw;// @no
      try { localStorage.setItem(hwKey, JSON.stringify(hw)); } catch (eW) {}
      // `ms=` is what carries the row to a reader TODAY: `demo_kpiRead` hands every ErrorLog row bearing
      // that token to `kpi.py` VERBATIM in `errorfelt` (athlete, local day, kind, ms, the instant, and
      // the three honesty words), so this needs no engine change and no deployment version. `open_ms=` is
      // the same number under R1591's own slot, which is the name `openphone` is read by — one row, one
      // number, two readers, nothing to drift. The MESSAGE carries the exact ms and the session so
      // `reportError`'s one-report-per-distinct-fault key can never swallow a later, slower open.
      var fire = function (tries) {
        if (bgHeld() && tries < 60) { setTimeout(function () { fire(tries + 1); }, 500); return; }// @machine:error
        reportError(kind, "the day's slowest " + act + ' so far on this phone: '
          + (ms / 1000).toFixed(1) + 's (' + ms + ' ms, session ' + sessionId + ')',
          sessionId, (card ? 'card_ms=' : 'open_ms=') + ms + ' ms=' + ms + ' act=' + act); // @machine:error
      };
      fire(0);
    } catch (e) {}
  }
  function openSession(sessionId, reopened) {   // reopened: the copy her reopen just wrote, painted at once; its stored copy keeps the marks, so a relaunch still reads it as none (R765)
    if (PARK) { if (!reopened && parkKept() && String(PARK.s.session_id) === String(sessionId)) return parkBack(); parkEnd(); }   // row 941 (1): back from a tab: the screen she left; another day, a reopen, a clock long over: left (row 944: no workout is ever drawn with a screen still kept) @C55 @C68
    var _screen = newScreen();   // claims the screen: a pending calendar/profile draw must not win
    primeAudio();                // the session-start TAP is the gesture iOS unlocks audio on (L124)
    try { sessionStorage.setItem('bp_open_session', sessionId); } catch (e) {}
    var t0Open = Date.now(), h0Open = _hiddenMs(), openReported = false;
    REGEN_OPEN_T0 = t0Open; REGEN_OPEN_REPORTED = false; REGEN_LOGS_SINCE_OPEN = 0;   // R1071 §0: the REGEN card is inside the open number; R1078: a card after the first logged set is skipped
    var cached = reopened || cachedSession(sessionId);   // R765: online, a copy marked by a line that left the queue reads as none (the fetch paints); the reopen opens at once from the copy it just wrote @C67
    var hR = REOPEN_HOLD[sessionId]; if (hR && hR.scr && !hR.answered && !(cached && isDoneSession(cached))) hR.scr = _screen;   // she is back on the workout her reopen opened, never a done screen: a refusal behind redraws this screen @C67
    function seedLanded(s) { var landed = cachedLanded(sessionId); if (landed) { landed.sort(byTap).forEach(function (x) { if (!x || !x.k) return; layLine(s, x); if (x.undo) return; LOCAL_DONE[x.k] = String(x.sig || '').split('|')[1] || true; if (COMMIT_SIG[x.k] == null) COMMIT_SIG[x.k] = x.sig; if (!SIG_VAR[x.k] && x.v) SIG_VAR[x.k] = x.v; }); saveCommitSig(); } } // @C43 @C67
    // R765 attack 4 (C43): a fetch that failed with nothing painted paints the marked copy, its landed sets done, as offline does
    function paintMarked() { if (painted) return true; var m = cachedSession(sessionId, true); if (!m) return false; seedLanded(m); painted = safeRender(m, sessionId); if (painted) PAINTED_SESSION[sessionId] = m; return painted; } // @C43
    if (cached) {// @C43
      { seedLanded(cached); }   // offline: its sets done, as seedFromQueue does @C43
    }
    var painted = cached ? safeRender(cached, sessionId) : false;// @C49
    if (painted) PAINTED_SESSION[sessionId] = cached;   // R1490: the board on screen, for the fresh-board compare @no
    if (painted) { try { regenCardMaybe(cached); } catch (eRc) {} }   // R1000: the card over the cached paint, once per date @A140
    if (painted) reportOpenClock(sessionId, Date.now() - t0Open, 'open');   // K5-CLOCKUNWRITTEN: the WARM open was timed by nothing at all — the network branch below is gated on !firstPaintWasCached @machine:error
    if (!cached) show('Loading…'); // @C49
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
    if (!painted) {// @no
      holdBg(OPEN_WATCHDOG_MS);   // R1245: the tap's own fetch must win the pool — background sends yield until this open paints, settles, or cards @machine:save
      var pollT = setInterval(function () {
        if (settled || painted || !isCurrent(_screen)) { clearInterval(pollT); if (!isCurrent(_screen)) releaseBg(); return; }// @no
        var late = cachedSession(sessionId);// @no
        if (!late) return;// @no
        clearInterval(pollT);
        painted = safeRender(late, sessionId);
        releaseBg();   // R1245: painted (or a failed render the watchdog still owns) — the drain resumes
        if (!painted) return;// @no
        PAINTED_SESSION[sessionId] = late;   // R1490
        firstPaintWasCached = true;   // the athlete's first board came from the cache, not our fetch
        try { regenCardMaybe(late); } catch (eRc3) {}
        var msLate9 = Date.now() - t0Open - (_hiddenMs() - h0Open);
        if (msLate9 > OPEN_SLOW_REPORT_MS && !openReported) {// @machine:error
          openReported = true;
          reportError('workout_open_slow', 'opened from the prefetched copy after ' + (msLate9 / 1000).toFixed(1) + 's (own fetch still pending; over the 8 s cell workout_open_max_s)', sessionId, 'open_ms=' + msLate9);
        }
        reportOpenClock(sessionId, msLate9, 'open');   // K5-CLOCKUNWRITTEN: the clock BESIDE the error row, at every duration
      }, 500);
      setTimeout(function late20() {
        if (settled || painted || !isCurrent(_screen)) { releaseBg(); return; }// @machine:error
        var seen20 = Date.now() - t0Open - (_hiddenMs() - h0Open); if (seen20 < OPEN_WATCHDOG_MS - 50) { releaseBg(); setTimeout(late20, OPEN_WATCHDOG_MS - seen20); return; }   // only the seconds the page was in view count: a phone asleep with the read still out woke to this card 1.5 s before its page came (Taylor Lockwood 12-30 12:26, GRADER 14:32 (3)). Reversing line: delete it. @machine:error
        releaseBg();   // R1245: the card is the bound — a hopeless open never starves background sends
        openReported = true;
        reportError('workout_open_slow', 'session fetch still pending after ' + OPEN_WATCHDOG_MS + 'ms', sessionId, '');
        if (paintMarked()) return;   // R765 attack 4 @C43
        showRetryCard(sessionId, 'Your workout is taking too long to load.'); // @C49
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
    if (_ride9 && !cached) REGEN_RIDE_PENDING = 1;   // R1637: this read carries the card's question — the card must not buy a second one @no
    var _rtk = reopenAsk(sessionId); fetchJson(readUrl() + '?action=session&athlete=' + encodeURIComponent(athlete) + '&session_id=' + encodeURIComponent(sessionId) + '&token=' + encodeURIComponent(token) + _ride9)
      .then(function (data) {
        settled = true;
        REGEN_RIDE_PENDING = 0;   // R1637: released at the HEAD of the answer, on every way out of it — an open that errors must never suppress the card
        releaseBg();   // R1245: the open's own fetch settled — the drain resumes whatever happens below
        if (reopenHeld(sessionId, _rtk) && data && data.ok && data.session && isDoneSession(data.session)) data = { ok: true, session: reopenFlip(data.session), regen: data.regen };   // r811 P5: a done answer read before her reopen landed is the reopened card, as the server will serve it; once it answered, ok or refused, only this read's own ticket (asked under the hold still current) reads the copy @C67
        var srvLogged = sessionHasLoggedSets(data && data.session); if (data && data.ok && data.session) { layOwn(data.session, t0Open); cacheSession(sessionId, data.session); adoptFreshFlags(data.session); }   // @C43 R904: flags adopted even when the render below is skipped @no
        if (!isCurrent(_screen)) { parkFresh(sessionId); return; }   // athlete moved on; the cache above still updated (row 944 find 3: a kept screen put back reads it) @no
        if (data && (data.error === 'offline' || data.error === 'server')) { // @machine:error
          if (!painted && !paintMarked()) show(data.error === 'server' ? SERVER_HICCUP : 'Offline — reconnect to open this workout.', 'err'); // @machine:error
          return;
        }
        // R1003 (Phil 2026-09-12: "A timeout says 'Try again', never 'no workout'"): this open was tapped from a calendar
        // tile the server itself listed, so an answer without a session is a transient — a Plan mid-write, a refusal — not
        // an empty day. an athlete's DONE 08-31 session read "No workout that day." after a 20 s stall. The card re-fetches.
        if (!data.ok || !data.session) { if (!painted && !paintMarked()) showRetryCard(sessionId, 'This workout did not load.' + (data && data.error ? ' (' + data.error + ')' : '')); return; } // @C49
        // Re-render unless the athlete is actively logging over a cached paint. BUT a reopened session
        // the SERVER already has logged sets for must always show its review state — the stale cached
        // paint (from before those sets landed) is why 7/27 opened blank after logging (Phil, 2026-07-27).
        // The render merges LOCAL_DONE, so in-progress local work is not lost by repainting.
        // R1490 (ORDER 10-09 item 2, an athlete 10/8: Dips served 40, the stamp and the Coach View 22.5; Hip Thrust on his phone, not on
        // the Coach View): his phone PREFETCHED the session at 2026-10-06T01:01:57Z, four minutes after the 10/5 mint, and painted
        // that copy three days later. Phil's 10/6 re-row (Dips 22.5) and the 10-06d cut (Hip Thrust out) reached the Workbook and
        // never his phone: this open painted the cached copy, the fetch below landed 8.9 s later, and `screenTouched()` — a stepper
        // he had tapped on the WRONG board — kept the stale paint for the whole session. A touched stepper is not the athlete's
        // record; a logged set is (R533). So: a cached board that DIFFERS from the server's is repainted until a set is logged.
        // j73 is the proof.
        var boardMoved = false;
        try {
          if (painted && !srvLogged && (!document.querySelector('.ex-row.done') || (STALE_BOARD_REPAINT_ON && doneFitsBoard(data.session)))) { // @C13 @A141
            var paintedFrom = cachedSession(sessionId);   // the copy on screen: the first paint, or the late poll's (the cache was updated above — compare the SESSION rendered)
            boardMoved = boardSig(PAINTED_SESSION[sessionId] || paintedFrom) !== boardSig(data.session);// @A141
          }
        } catch (eBm) { boardMoved = false; }
        if (!painted || !screenTouched() || srvLogged || boardMoved) {// @A141
          // J33-OPENFOLD (ORDERS TAB 2026-11-26 22:42): a round or slot the athlete tapped open over the cached paint was folded
          // shut by this repaint, 10 taps of 10 on either engine (the answer lands 2 to 4 s after the tile tap; a reopened
          // session with logged sets always repaints). The fold is the athlete's: the same board keeps it. A board the coach
          // moved, or one with a different count of rounds, is a new board and opens as it is built.
          // Reversing line: delete `foldsWere` and its two uses.
          var foldsWere = (painted && !boardMoved) ? openFolds() : null;// @A118
          var okPaint = safeRender(data.session, sessionId);
          if (okPaint && foldsWere) openFoldsAgain(foldsWere);// @A118
          if (okPaint && boardMoved) toast('Your coach updated this workout — the board was refreshed.'); // @A141
          if (okPaint) { try { regenCardMaybe(data.session, data.regen); } catch (eRc2) {} }   // R1000: the card over the network paint, once per date; R1612: with the status that rode this very answer @C49
          // R996: the first paint of this open came from the network — time it against the 8 s line
          if (okPaint && !firstPaintWasCached) {// @machine:error
            var msOpen = Date.now() - t0Open - (_hiddenMs() - h0Open);   // the wait felt: a phone asleep is none, as completion_slow counts it @machine:error
            reportOpenClock(sessionId, msOpen, 'open');   // K5-CLOCKUNWRITTEN: written whether or not the slow row below fires, and from the SAME number
            if (msOpen > OPEN_SLOW_REPORT_MS && !openReported) {// @machine:error
              openReported = true;
              reportError('workout_open_slow', 'opened after ' + (msOpen / 1000).toFixed(1) + 's (over the 8 s cell workout_open_max_s)', sessionId, 'open_ms=' + msOpen);
            }
          }
        }
        else if (typeof CHAIN === 'object') { // @C49
          // R685 (Phil's 2026-08-29 session): when the athlete is already logging over a cached
          // paint, the fresh render is lawfully skipped — but the SCALARS the chain reads must not
          // stay stale. His pre-@626 cached payload had no switch_s, so CHAIN.switchS held 0 for
          // the whole session and every between-complex gap ran trailing-rest-only. Adopting the
          // scalar is safe without a repaint: nothing rendered depends on it.
          CHAIN.switchS = Number(data.session.switch_s || 0);// @C49
        }
      });
  }

  // R533 slice 3 — RECOVER BEFORE THE FIRST PAINT, not after. `load()` (:2553) restores an
  // interrupted workout SYNCHRONOUSLY from cache, so a seed that lands afterwards would arrive at a
  // row that has already re-rendered at its prescription. `.then(load, load)` runs load on either
  // outcome: a broken or slow IndexedDB delays the paint by one small read and can never block it.
  seedFromQueue().then(load, load);// @machine:save
  updateBadge().then(drain);
  if (navigator.onLine) { try { drainReopens(); } catch (eRo) {} }   // r811 P5: a reopen queued by a closed app leaves at launch @C43
  if (FINISH_CLOSE_DRAIN && navigator.onLine) { try { drainCompletes(); } catch (eFc) {} }   // FINISH-CLOSE (1): a Finish queued by a closed app leaves at launch, not at the 20 s tick @machine:save
})();
