/*!
 * 야식 대통합! K-간식 합치기 — 1:1 내기 배틀 모드
 *
 * 실시간 동기화: jsonstorage.com (가입·로그인 없는 공용 JSON 스토리지, CORS 허용)
 *  - 방 하나에 bin 을 두 개 만든다.
 *      host bin  ← 방장만 쓴다 (방 상태·방장 점수·내기 조건)
 *      guest bin ← 도전자만 쓴다 (도전자 점수·종료 여부·재대결 신청)
 *  - 각자 자기 bin 만 쓰고 상대 bin 은 읽기만 해서 쓰기 충돌(덮어쓰기)을 없앤다.
 *  - 1.5초 폴링. 실패하면 간격을 늘려 재시도하고, 게임 진행은 네트워크와 무관하게 계속된다.
 *
 * 한계(설계상): 서버 인증이 없으므로 링크를 아는 사람은 점수를 볼 수 있고
 * 도전자 bin 키가 방 문서에 실려 있어 조작도 이론상 가능하다. 친구끼리 내기용이다.
 */
(function (global) {
  'use strict';

  var API = { base: 'https://jsonstorage.com', timeout: 9000, poll: 1500, write: 2600, tick: 200 };
  var KEY_LS = 'ksnack.battle.key.';
  var NICK_LS = 'ksnack.nick';
  var MAX_NICK = 10;
  var COUNT_LEAD = 3900;     // 카운트다운 길이(ms)
  var TIME_GRACE = 1200;     // 방장이 결과를 확정하기 전, 상대 마지막 기록을 기다리는 시간(ms)
  var GUEST_WAIT = 4200;     // 도전자는 방장의 결과를 이만큼 기다린 뒤 스스로 판정(ms)

  var WAGERS = {
    coffee: { k: 'coffee', e: '☕', t: '커피 내기' },
    meal: { k: 'meal', e: '🍚', t: '밥 내기' },
    dishes: { k: 'dishes', e: '🧽', t: '설거지 내기' }
  };
  var DURS = { 60: '1분 승부', 120: '2분 승부', 180: '3분 승부', 0: '끝장전' };
  var DUR_KEYS = [60, 120, 180, 0];

  var $ = function (id) { return document.getElementById(id); };
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function noop() {}

  function cleanNick(raw) {
    var s = String(raw == null ? '' : raw).replace(/[^0-9A-Za-z\uAC00-\uD7A3\u3131-\u318E _.·\-]/g, '');
    s = s.replace(/\s+/g, ' ').replace(/^[\s._·\-]+|[\s._·\-]+$/g, '');
    return s.slice(0, MAX_NICK);
  }
  function num(v, max) {
    var n = Math.round(Number(v));
    if (!isFinite(n) || n < 0) return 0;
    return Math.min(n, max || 2000000);
  }
  /** epoch ms 값 검증(1970년대·0 같은 깨진 값은 0) */
  function ts(v) {
    var n = Number(v);
    if (!isFinite(n) || n < 1e12 || n > 4e12) return 0;
    return Math.round(n);
  }
  function cleanWagerText(raw) {
    return String(raw == null ? '' : raw).replace(/[<>\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16);
  }
  function nickError(raw) {
    if (global.KSnackRank && global.KSnackRank.validateNick) return global.KSnackRank.validateNick(raw);
    var n = cleanNick(raw);
    if (!n) return '닉네임을 입력해 주세요';
    if (n.length < 2) return '닉네임은 2자 이상으로 해주세요';
    return '';
  }
  function normWager(w) {
    if (!w || typeof w !== 'object') return WAGERS.coffee;
    if (WAGERS[w.k]) return WAGERS[w.k];
    var t = cleanWagerText(w.t);
    if (!t) return WAGERS.coffee;
    return { k: 'custom', e: '✏️', t: t };
  }
  function normDur(d) {
    d = num(d);
    return DUR_KEYS.indexOf(d) >= 0 ? d : 120;
  }
  function durLabel(d) { return DURS[normDur(d)] || '2분 승부'; }
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var m = Math.floor(s / 60);
    s = s % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function esc(v) { return String(v == null ? '' : v); }

  /* =======================================================================
   *  서버 통신
   * ===================================================================== */
  function req(method, url, body, headers) {
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var opt = { method: method, cache: 'no-store', headers: headers || {} };
    if (body != null) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = body;
    }
    if (ctrl) opt.signal = ctrl.signal;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, API.timeout);
    return fetch(url, opt).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) {
        var err = new Error('HTTP ' + res.status);
        err.status = res.status;
        throw err;
      }
      return res.json().catch(function () { return null; });
    }, function () {
      clearTimeout(timer);
      var e = new Error('network');
      e.status = 0;
      throw e;
    });
  }
  function readBin(id) {
    return req('GET', API.base + '/' + encodeURIComponent(id) + '?t=' + Date.now());
  }
  function createBin(obj) {
    return req('POST', API.base, JSON.stringify(obj || {}), {}).then(function (r) {
      if (!r || !r.id || !r.key) {
        var e = new Error('create');
        e.status = 400;
        throw e;
      }
      return r;
    });
  }
  function writeBin(id, key, obj) {
    return req('PUT', API.base + '/' + encodeURIComponent(id), JSON.stringify(obj), { 'X-Bin-Key': key })
      .catch(function (e) {
        if (e && e.status === 429) writeHoldUntil = Date.now() + 2600;
        throw e;
      });
  }
  /** 쓰기 가능한 시각인지 (429 백오프) */
  function writeAllowed() { return Date.now() >= writeHoldUntil; }

  /* =======================================================================
   *  상태
   * ===================================================================== */
  var S = null;
  var el = {};
  var pollTimer = null, pollBusy = false, pollFails = 0;
  var writeHoldUntil = 0;   // 429 를 받으면 이 시각까지 쓰기를 쉰다
  var lastWriteAt = 0, lastSig = '', writeStamps = [];
  var syncTimer = null, tickTimer = null, countTimer = null;
  var lastOppTier = -1;
  var busy = false;

  function fresh() {
    return {
      role: null, hid: null, hkey: null, gid: null, gkey: null,
      room: null,
      me: { n: '', s: 0, t: 0, d: false },
      opp: { n: '상대', s: 0, t: 0, d: false },
      wag: WAGERS.coffee, dur: 120,
      round: 1, startAt: 0, startedRound: 0,
      status: 'idle',   // idle | creating | waiting | accept | accepting | countdown | playing | waitingEnd | result
      endedLocal: false, fin: null, rm: 0, result: null
    };
  }

  function toast(msg, ms) {
    if (global.__KSNACK && global.__KSNACK.toast) global.__KSNACK.toast(msg, ms);
  }
  function click() { if (global.SFX && global.SFX.click) global.SFX.click(); }
  function baseUrl() { return location.origin + location.pathname.replace(/index\.html$/, ''); }
  function inviteUrl() { return baseUrl() + '?battle=' + (S ? S.hid : ''); }

  /* =======================================================================
   *  DOM
   * ===================================================================== */
  function cache() {
    el.screen = $('battleScreen');
    el.create = $('battleCreate');
    el.wait = $('battleWait');
    el.accept = $('battleAccept');
    el.nick = $('battleNick');
    el.wagerChips = $('battleWagerChips');
    el.wagerCustom = $('battleWagerCustom');
    el.durChips = $('battleDurChips');
    el.createHint = $('battleCreateHint');
    el.createBtn = $('btnBattleCreate');
    el.waitSummary = $('battleWaitSummary');
    el.link = $('battleLink');
    el.copyInvite = $('btnBattleCopyInvite');
    el.share = $('btnBattleShare');
    el.cancel = $('btnBattleCancel');
    el.inviteText = $('battleInviteText');
    el.acceptSummary = $('battleAcceptSummary');
    el.guestNick = $('battleGuestNick');
    el.acceptHint = $('battleAcceptHint');
    el.acceptBtn = $('btnBattleAccept');
    el.acceptCancel = $('btnBattleAcceptCancel');
    el.close = $('btnBattleClose');
    el.count = $('battleCount');
    el.countNum = $('battleCountNum');
    el.bar = $('battleBar');
    el.myName = $('bbMyName');
    el.myScore = $('bbMyScore');
    el.oppName = $('bbOppName');
    el.oppScore = $('bbOppScore');
    el.timer = $('bbTimer');
    el.wagerLabel = $('bbWager');
    el.oppArt = $('bbOppArt');
    el.waitMsg = $('battleWaitingMsg');
    el.result = $('battleResult');
    el.ribbon = $('battleResultRibbon');
    el.line = $('battleResultLine');
    el.resMyName = $('brMyName');
    el.resMyScore = $('brMyScore');
    el.resOppName = $('brOppName');
    el.resOppScore = $('brOppScore');
    el.rematch = $('btnBattleRematch');
    el.exit = $('btnBattleExit');
    el.card = $('btnBattleCard');
    el.rankNote = $('battleRankNote');
  }

  function hint(node, msg, kind) {
    if (!node) return;
    node.textContent = msg || '';
    node.classList.toggle('is-error', kind === 'error');
    node.classList.toggle('is-done', kind === 'done');
  }

  function showView(name) {
    [['create', el.create], ['wait', el.wait], ['accept', el.accept]].forEach(function (p) {
      if (p[1]) p[1].classList.toggle('hidden', p[0] !== name);
    });
  }

  function setCreateBusy(on) {
    busy = on;
    if (!el.createBtn) return;
    el.createBtn.disabled = on;
    el.createBtn.classList.toggle('is-busy', on);
    el.createBtn.textContent = on ? '방 만드는 중…' : '배틀 방 만들기';
  }
  function setAcceptBusy(on) {
    if (!el.acceptBtn) return;
    el.acceptBtn.disabled = on;
    el.acceptBtn.classList.toggle('is-busy', on);
    if (!on) el.acceptBtn.textContent = '🔥 OK! 배틀 시작';
  }

  /* =======================================================================
   *  패널
   * ===================================================================== */
  function openPanel() {
    if (S && S.status === 'result') { showResultScreen(); return; }
    if (S && S.status !== 'idle') { toast('지금 배틀 중이에요', 1400); return; }
    S = null;
    initWagerChips();
    initDurChips();
    showView('create');
    el.nick.value = cleanNick(lsGet(NICK_LS, ''));
    hint(el.createHint, '방을 만들면 초대 링크가 생겨요');
    if (el.wagerCustom) el.wagerCustom.value = '';
    if (el.screen) {
      el.screen.classList.remove('hidden');
      el.screen.setAttribute('aria-hidden', 'false');
    }
    click();
  }

  function closePanel() {
    if (!el.screen) return;
    el.screen.classList.add('hidden');
    el.screen.setAttribute('aria-hidden', 'true');
  }

  function isPanelOpen() {
    return !!(el.screen && !el.screen.classList.contains('hidden'));
  }

  function cancelWaiting() {
    click();
    stopAllTimers();
    var wasRoom = S && S.status === 'waiting';
    S = null;
    closePanel();
    if (wasRoom) toast('초대 대기를 그만뒀어요', 1600);
  }

  /* =======================================================================
   *  칩 선택
   * ===================================================================== */
  var wagKey = 'coffee';
  var durVal = 120;

  function initWagerChips() {
    if (!el.wagerChips) return;
    wagKey = 'coffee';
    var btns = el.wagerChips.querySelectorAll('.chip');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-on', btns[i].getAttribute('data-wag') === 'coffee');
      btns[i].onclick = function () {
        wagKey = this.getAttribute('data-wag');
        var all = el.wagerChips.querySelectorAll('.chip');
        for (var j = 0; j < all.length; j++) all[j].classList.toggle('is-on', all[j] === this);
        if (el.wagerCustom) {
          el.wagerCustom.classList.toggle('hidden', wagKey !== 'custom');
          if (wagKey === 'custom') el.wagerCustom.focus();
        }
        click();
      };
    }
    if (el.wagerCustom) el.wagerCustom.classList.add('hidden');
  }

  function initDurChips() {
    if (!el.durChips) return;
    durVal = 120;
    var btns = el.durChips.querySelectorAll('.chip');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-on', num(btns[i].getAttribute('data-dur')) === 120);
      btns[i].onclick = function () {
        durVal = normDur(this.getAttribute('data-dur'));
        var all = el.durChips.querySelectorAll('.chip');
        for (var j = 0; j < all.length; j++) all[j].classList.toggle('is-on', all[j] === this);
        click();
      };
    }
  }

  function currentWager() {
    if (wagKey === 'custom') {
      var t = cleanWagerText(el.wagerCustom ? el.wagerCustom.value : '');
      if (!t) return null;
      return { k: 'custom', e: '✏️', t: t };
    }
    return WAGERS[wagKey] || WAGERS.coffee;
  }

  /* =======================================================================
   *  방 만들기 (방장)
   * ===================================================================== */
  function createRoom() {
    if (busy) return;
    var err = nickError(el.nick ? el.nick.value : '');
    if (err) { hint(el.createHint, err, 'error'); if (el.nick) el.nick.focus(); return; }
    var w = currentWager();
    if (!w) { hint(el.createHint, '내기 내용을 직접 입력해 주세요', 'error'); if (el.wagerCustom) el.wagerCustom.focus(); return; }

    var nick = cleanNick(el.nick.value);
    lsSet(NICK_LS, nick);

    S = fresh();
    S.role = 'host';
    S.me.n = nick;
    S.wag = w;
    S.dur = normDur(durVal);
    S.status = 'creating';
    setCreateBusy(true);
    hint(el.createHint, '배틀 방을 만드는 중…');

    createBin({}).then(function (g) {
      S.gid = g.id;
      S.gkey = g.key;
      var doc = {
        v: 1, st: 'waiting', wag: S.wag, dur: S.dur, round: 1, startAt: 0,
        host: { n: S.me.n, s: 0, t: 0, d: false, at: Date.now() },
        gb: { id: S.gid, key: S.gkey },
        fin: null, ts: Date.now()
      };
      return createBin(doc).then(function (h) {
        S.hid = h.id;
        S.hkey = h.key;
        lsSet(KEY_LS + S.hid, h.key);
        S.room = doc;
        S.status = 'waiting';
        setCreateBusy(false);
        showWaitView();
        startPolling();
      });
    }).catch(function (e) {
      setCreateBusy(false);
      S.status = 'idle';
      S = null;
      var msg = e.status === 429
        ? '요청이 너무 많아요. 1분 뒤 다시 시도해 주세요'
        : '방을 만들지 못했어요. 네트워크를 확인해 주세요';
      hint(el.createHint, msg, 'error');
    });
  }

  /**
   * 초대 링크 공유 — 모바일에서는 Web Share API 로 카카오톡·문자 등 공유 시트를 바로 연다.
   * 미지원 브라우저(데스크톱·인앱 일부)는 클립보드 복사 + 안내 토스트로 대체한다.
   */
  function shareInvite() {
    click();
    if (!S) return;
    var url = inviteUrl();
    var title = 'K-간식 합치기 1:1 배틀';
    var text = '⚔️ K-간식 합치기 1:1 배틀!\n[' + S.wag.t + ' · ' + durLabel(S.dur) + '] 도전장이 왔어요.\n' +
      '링크를 열고 "OK! 배틀 시작"을 누르면 바로 대결!\n' + url;

    var copyFallback = function (why) {
      copyText(text, function (ok) {
        toast(ok
          ? '공유를 지원하지 않는 브라우저예요. 초대 문구를 복사했어요!'
          : '공유가 안 되면 링크를 길게 눌러 복사해 주세요', 2200);
      });
    };

    if (navigator.share) {
      try {
        navigator.share({ title: title, text: text, url: url }).then(function () {
          // 공유 시트에서 카톡을 고르면 대화방으로 바로 전달된다.
        }).catch(function (err) {
          var name = err && err.name;
          if (name === 'AbortError') return;    // 사용자가 그냥 닫음
          copyFallback(name);
        });
        return;
      } catch (e) {
        copyFallback('throw');
        return;
      }
    }
    copyFallback('unsupported');
  }

  function showWaitView() {
    showView('wait');
    if (el.waitSummary) el.waitSummary.textContent = S.wag.e + ' ' + S.wag.t + ' · ' + durLabel(S.dur);
    if (el.link) el.link.value = inviteUrl();
    hint(el.createHint, '');
  }

  function copyInvite() {
    click();
    var text = '⚔️ K-간식 합치기 1:1 배틀!\n[' + S.wag.t + ' · ' + durLabel(S.dur) + '] 도전장이 왔어요.\n' +
      '초대 링크를 열고 "OK! 배틀 시작"을 누르면 바로 시작!\n' + inviteUrl();
    copyText(text, function (ok) {
      toast(ok ? '초대 링크를 복사했어요!' : '복사가 안 되면 링크를 길게 눌러 복사해 주세요', 1900);
    });
  }

  function copyText(text, cb) {
    var done = function () { cb(true); };
    var fail = function () { cb(legacyCopy(text)); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fail);
    } else {
      fail();
    }
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  /* =======================================================================
   *  초대 수락 (도전자)
   * ===================================================================== */
  function openInvite(hid) {
    closePanel();
    S = fresh();
    S.role = 'guest';
    S.hid = hid;
    S.status = 'loading';
    openPanelForInvite();
    showView('accept');
    el.inviteText.textContent = '초대장을 불러오는 중…';
    if (el.acceptSummary) el.acceptSummary.textContent = '';
    hint(el.acceptHint, '');
    setAcceptBusy(true);

    readBin(hid).then(function (doc) {
      if (!doc || !doc.gb || !doc.gb.id || !doc.gb.key) {
        var e = new Error('bad');
        e.status = 404;
        throw e;
      }
      if (doc.st === 'finished' || doc.st === 'timeup') {
        var e2 = new Error('done');
        e2.status = 410;
        throw e2;
      }
      S.room = doc;
      S.gid = doc.gb.id;
      S.gkey = doc.gb.key;
      S.wag = normWager(doc.wag);
      S.dur = normDur(doc.dur);
      S.round = num(doc.round, 9999) || 1;
      S.startAt = ts(doc.startAt);
      S.opp = { n: cleanNick(doc.host && doc.host.n) || '친구', s: 0, t: 0, d: false };
      S.me.n = cleanNick(lsGet(NICK_LS, ''));
      if (el.guestNick && !el.guestNick.value) el.guestNick.value = S.me.n;
      el.inviteText.textContent = S.opp.n + '님이 [' + S.wag.e + ' ' + S.wag.t + ' · ' + durLabel(S.dur) + ']를 신청했어요!';
      if (el.acceptSummary) el.acceptSummary.textContent = '대결 규칙 · ' + durLabel(S.dur) + ' · 진 사람이 ' + S.wag.t;
      setAcceptBusy(false);
      S.status = 'accept';
      startPolling();
      if (doc.st === 'countdown' && ts(doc.startAt) > Date.now() - 1200) {
        guestStartRound(doc);
      }
    }).catch(function (e) {
      setAcceptBusy(true);
      S.status = 'error';
      el.inviteText.textContent = e.status === 410 ? '이미 끝난 배틀이에요' : '초대 링크를 열 수 없어요';
      hint(el.acceptHint, e.status === 410
        ? '새 배틀 방을 만들어 친구를 다시 초대해 주세요'
        : '만료됐거나 잘못된 링크예요. 링크를 다시 확인해 주세요', 'error');
    });
  }

  function openPanelForInvite() {
    if (el.screen) {
      el.screen.classList.remove('hidden');
      el.screen.setAttribute('aria-hidden', 'false');
    }
  }

  function acceptBattle() {
    if (!S || S.role !== 'guest' || S.status !== 'accept') return;
    var err = nickError(el.guestNick ? el.guestNick.value : '');
    if (err) { hint(el.acceptHint, err, 'error'); if (el.guestNick) el.guestNick.focus(); return; }
    if (global.SFX && global.SFX.unlock) global.SFX.unlock();
    S.me.n = cleanNick(el.guestNick.value);
    lsSet(NICK_LS, S.me.n);
    S.me.s = 0; S.me.t = 0; S.me.d = false;
    S.status = 'accepting';
    setAcceptBusy(true);
    hint(el.acceptHint, '초대를 수락하는 중…');

    writeGuestState().then(function () {
      if (el.acceptBtn) el.acceptBtn.textContent = '🔥 시작 대기 중…';
      hint(el.acceptHint, '수락 완료! 방장이 시작하면 3·2·1 카운트다운이 시작돼요');
      click();
    }).catch(function (e) {
      S.status = 'accept';
      setAcceptBusy(false);
      hint(el.acceptHint, '수락하지 못했어요. 네트워크 확인 후 다시 눌러 주세요', 'error');
      if (window.console) console.warn('[battle] accept write failed', e && e.status, e && e.message);
    });
  }

  /* =======================================================================
   *  라운드 시작 / 카운트다운
   * ===================================================================== */
  function hostStartRound(round) {
    S.round = round;
    S.startAt = Date.now() + COUNT_LEAD;
    S.fin = null;
    S.endedLocal = false;
    S.status = 'countdown';
    S.me.s = 0; S.me.t = 0; S.me.d = false;
    S.opp.s = 0; S.opp.t = 0; S.opp.d = false;
    pushHost('countdown').catch(noop);
    closePanel();
    showCountdown(S.startAt, true);
  }

  function guestStartRound(doc) {
    S.round = num(doc.round, 9999) || 1;
    S.startedRound = S.round;
    S.startAt = ts(doc.startAt);
    S.wag = normWager(doc.wag);
    S.dur = normDur(doc.dur);
    S.opp = {
      n: cleanNick(doc.host && doc.host.n) || S.opp.n,
      s: num(doc.host && doc.host.s),
      t: num(doc.host && doc.host.t),
      d: !!(doc.host && doc.host.d)
    };
    S.fin = null;
    S.endedLocal = false;
    S.rm = 0;
    S.status = 'countdown';
    S.me.s = 0; S.me.t = 0; S.me.d = false;
    if (S.round > 1) toast('상대가 재대결을 신청했어요!', 1800);
    closePanel();
    showCountdown(S.startAt, false);
    writeGuestState().catch(noop);
  }

  function showCountdown(startAt, isHost) {
    // 카운트다운 동안 첫 화면을 걷어 빈 통이 보이게 한다
    var ss = document.getElementById('startScreen');
    if (ss) ss.classList.add('hidden');
    var os = document.getElementById('overScreen');
    if (os) os.classList.add('hidden');
    if (!el.count) { beginGame(); return; }
    el.count.classList.remove('hidden');
    el.count.setAttribute('aria-hidden', 'false');
    var shown = '';
    var last = '';
    clearInterval(countTimer);
    countTimer = setInterval(function () {
      var remain = startAt - Date.now();
      var label;
      if (remain > 0) {
        var n = Math.ceil(remain / 1000);
        label = String(Math.min(3, Math.max(1, n)));
      } else {
        label = 'START!';
      }
      if (label !== last) {
        last = label;
        el.countNum.textContent = label;
        el.countNum.classList.remove('pop2');
        void el.countNum.offsetWidth;
        el.countNum.classList.add('pop2');
        el.count.classList.toggle('is-go', label === 'START!');
        if (global.SFX) {
          if (label === 'START!') global.SFX.start();
          else if (global.SFX.click) global.SFX.click();
        }
        if (navigator.vibrate) { try { navigator.vibrate(label === 'START!' ? 40 : 18); } catch (e) {} }
      }
      if (remain <= -750) {
        clearInterval(countTimer);
        countTimer = null;
        el.count.classList.add('hidden');
        el.count.setAttribute('aria-hidden', 'true');
        beginGame();
      }
    }, 80);
  }

  function beginGame() {
    if (!S) return;
    if (!S.startAt || S.startAt < Date.now() - 30000) S.startAt = Date.now();
    S.status = 'playing';
    S.endedLocal = false;

    // 방장도 도전자와 똑같이: 카운트다운·패널·결과창을 모두 걷어내고 캔버스 터치를 풀어준다
    if (countTimer) { clearInterval(countTimer); countTimer = null; }
    if (el.count) { el.count.classList.add('hidden'); el.count.setAttribute('aria-hidden', 'true'); }
    closePanel();
    hideResultScreen();
    if (el.waitMsg) el.waitMsg.classList.add('hidden');

    showBar();
    ensureGameStarted();
    startSync();
    startTick();
  }

  /**
   * game.js 에 새 판을 실제로 시작시킨다.
   * 예전 game.js 가 캐시에 남아 startBattle 이 없거나 시작이 막히면 몇 번 다시 시도하고,
   * 그래도 phase 가 'playing' 이 아니면 새로고침 안내 배너를 띄운다 (엉뚱한 판을 시작하지 않는다).
   */
  function ensureGameStarted(tries) {
    if (!S) return;
    var g = global.__KSNACK;
    var attempt = (tries || 0) + 1;

    if (g && typeof g.startBattle === 'function') {
      try {
        g.startBattle({ dur: S.dur, startAt: S.startAt });
      } catch (e) {
        if (window.console) console.warn('[battle] startBattle failed', e);
      }
    }

    var playing = !!(g && g.state && g.state.phase === 'playing');
    if (playing) return;
    if (attempt < 12) {
      setTimeout(function () { ensureGameStarted(attempt); }, 250);
      return;
    }
    // 여기까지 왔다는 것은 game.js 가 예전 버전이거나 시작이 막힌 것 — 스스로 판을 시작하지 않고 안내한다
    if (global.KSNACK_showUpdateBanner) global.KSNACK_showUpdateBanner();
    toast('게임 화면을 시작하지 못했어요. 새로고침해 주세요', 4000);
  }

  /* =======================================================================
   *  실시간 바
   * ===================================================================== */
  function showBar() {
    if (!el.bar) return;
    el.bar.classList.remove('hidden');
    el.myName.textContent = S.me.n || '나';
    el.oppName.textContent = S.opp.n || '상대';
    el.myScore.textContent = '0';
    el.oppScore.textContent = '0';
    el.wagerLabel.textContent = S.wag.e + ' ' + S.wag.t;
    el.timer.textContent = S.dur > 0 ? fmtTime(S.dur * 1000) : '끝장전';
    lastOppTier = -1;
    drawOppArt(0);
    document.body.classList.add('is-battle');
  }

  function hideBar() {
    if (el.bar) el.bar.classList.add('hidden');
    document.body.classList.remove('is-battle');
    if (el.waitMsg) el.waitMsg.classList.add('hidden');
  }

  function drawOppArt(tier) {
    if (!el.oppArt || !global.SnackArt) return;
    if (tier === lastOppTier) return;
    lastOppTier = tier;
    var cv = el.oppArt;
    var d = Math.min(2, window.devicePixelRatio || 1);
    var px = Math.round(24 * d);
    if (cv.width !== px) { cv.width = px; cv.height = px; }
    var c = cv.getContext('2d');
    c.clearRect(0, 0, px, px);
    c.drawImage(global.SnackArt.sprite(tier), 0, 0, px, px);
  }

  function startTick() {
    stopTick();
    updateBar();
    tickTimer = setInterval(function () {
      updateBar();
      maybeTimeUp();
    }, API.tick);
  }
  function stopTick() {
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  }

  function updateBar() {
    if (!S || !el.bar) return;
    var g = global.__KSNACK;
    var st = (g && g.state) ? g.state : null;
    var info = (g && g.battleInfo) ? g.battleInfo() : null;
    if (st) {
      if (S.status === 'playing' || S.status === 'waitingEnd') {
        el.myScore.textContent = String(st.score || 0);
        if (st.bestTier > S.me.t) S.me.t = st.bestTier;
        if (S.status === 'playing') S.me.s = st.score || 0;
      }
    }
    el.oppScore.textContent = String(S.opp.s || 0);
    drawOppArt(S.opp.t || 0);
    if (S.dur > 0) {
      var remain = S.startAt + S.dur * 1000 - Date.now();
      el.timer.textContent = fmtTime(remain);
      el.timer.classList.toggle('is-low', remain <= 10000);
    } else {
      el.timer.textContent = '끝장전';
    }
    if (S.opp.d && S.status === 'playing') el.oppName.textContent = (S.opp.n || '상대') + ' 끝';
  }

  /* =======================================================================
   *  폴링 / 동기화
   * ===================================================================== */
  function startPolling() {
    stopPolling();
    pollFails = 0;
    pollTimer = setTimeout(poll, 600);
  }
  function stopPolling() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    pollBusy = false;
  }
  function schedulePoll(ms) {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = setTimeout(poll, ms);
  }
  function poll() {
    if (!S || !S.role) return;
    if (pollBusy) { schedulePoll(API.poll); return; }
    pollBusy = true;
    var p = (S.role === 'host') ? readBin(S.gid).then(onGuestDoc) : readBin(S.hid).then(onHostDoc);
    p.then(function () {
      pollFails = 0;
      pollBusy = false;
      schedulePoll(API.poll);
    }).catch(function () {
      pollFails = Math.min(5, pollFails + 1);
      pollBusy = false;
      schedulePoll(Math.min(6000, API.poll + pollFails * 900));
    });
  }

  /* ---------- 방장: 도전자 bin 읽기 ---------- */
  function onGuestDoc(doc) {
    if (!S || S.role !== 'host' || !doc) return;
    var g = (doc && typeof doc === 'object') ? doc : {};
    S.opp.n = cleanNick(g.n) || '상대';
    S.opp.s = num(g.s);
    S.opp.t = num(g.t);
    S.opp.d = !!g.d;

    if (S.status === 'waiting' && g.a === true) {
      hostStartRound(1);
      return;
    }
    if (S.status === 'result' && num(g.rm) === S.round) {
      hostStartRound(S.round + 1);
      return;
    }
    if ((S.status === 'playing' || S.status === 'waitingEnd') && S.dur === 0 && g.d === true) {
      finalize('endgame');
      return;
    }
    if ((S.status === 'playing' || S.status === 'waitingEnd') && S.dur > 0 && S.me.d && S.opp.d) {
      finalize('both');
    }
  }

  /* ---------- 도전자: 방장 bin 읽기 ---------- */
  function onHostDoc(doc) {
    if (!S || S.role !== 'guest' || !doc) return;
    S.room = doc;
    S.wag = normWager(doc.wag);
    S.dur = normDur(doc.dur);
    S.opp.n = cleanNick(doc.host && doc.host.n) || S.opp.n || '상대';
    S.opp.s = num(doc.host && doc.host.s);
    S.opp.t = num(doc.host && doc.host.t);
    S.opp.d = !!(doc.host && doc.host.d);

    var st = String(doc.st || '');
    var round = num(doc.round, 9999) || 1;

    if (st === 'countdown' && round > (S.startedRound || 0)) {
      if (S.status === 'accept' || S.status === 'accepting' || S.status === 'result' || S.status === 'playing' || S.status === 'waitingEnd') {
        guestStartRound(doc);
      }
      return;
    }
    if (st === 'finished' && doc.fin && doc.fin.w) {
      var w = doc.fin.w;
      if (w !== 'host' && w !== 'guest' && w !== 'draw') return;
      S.fin = doc.fin;
      if (S.status !== 'result') {
        S.result = null;
        showResult(w, doc.fin);
      }
      return;
    }
    if (st === 'waiting' && S.status === 'countdown') {
      // 방장이 방을 닫았다
      stopAllTimers();
      S.status = 'idle';
      hideBar();
      toast('방장이 배틀을 취소했어요', 2000);
    }
  }

  function startSync() {
    stopSync();
    // 두 사람의 쓰기가 같은 순간에 몰리지 않도록 시작 시점을 살짝 흔든다
    var jitter = Math.round(Math.random() * 600);
    setTimeout(function () { pushOwn(true); }, 120 + jitter);
    syncTimer = setInterval(function () { pushOwn(false); }, 1200);
  }
  function stopSync() {
    if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
  }

  /**
   * 내 상태를 주기적으로 올린다.
   * jsonstorage 는 IP당 쓰기 횟수 제한이 있어(대략 15초에 15회) 2.6초 간격 + 변화 없으면 6초까지 쉰다.
   * 방장·도전자가 같은 공유기(같은 IP)를 쓰면 두 사람 몫이 합쳐지므로 여유를 둔다.
   */
  function pushOwn(force) {
    if (!S) return;
    if (S.status !== 'playing' && S.status !== 'waitingEnd') return;
    if (!writeAllowed()) return;
    var now = Date.now();
    var sig = S.me.s + '|' + S.me.t + '|' + (S.me.d ? 1 : 0);
    if (!force) {
      if (now - lastWriteAt < API.write) return;
      if (sig === lastSig && now - lastWriteAt < 6000) return;
      writeStamps = writeStamps.filter(function (t) { return now - t < 15000; });
      if (writeStamps.length >= 10) return;
      writeStamps.push(now);
    }
    lastWriteAt = now;
    lastSig = sig;
    if (S.role === 'host') pushHost('playing').catch(noop);
    else writeGuestState().catch(noop);
  }

  function pushHost(st) {
    if (!S || S.role !== 'host' || !S.hid || !S.hkey) return Promise.resolve();
    var doc = {
      v: 1,
      st: st || S.status,
      wag: S.wag,
      dur: S.dur,
      round: S.round,
      startAt: S.startAt,
      host: { n: S.me.n, s: num(S.me.s), t: num(S.me.t), d: !!S.me.d, at: Date.now() },
      gb: { id: S.gid, key: S.gkey },
      fin: S.fin || null,
      ts: Date.now()
    };
    S.room = doc;
    return writeBin(S.hid, S.hkey, doc);
  }

  function writeGuestState() {
    if (!S || S.role !== 'guest' || !S.gid || !S.gkey) return Promise.resolve();
    var doc = {
      v: 1,
      a: true,
      n: S.me.n,
      s: num(S.me.s),
      t: num(S.me.t),
      d: !!S.me.d,
      rm: num(S.rm),
      at: Date.now()
    };
    return writeBin(S.gid, S.gkey, doc);
  }

  /* =======================================================================
   *  종료 판정
   * ===================================================================== */
  function onLocalEnd(res) {
    if (!S || S.endedLocal) return;
    S.endedLocal = true;
    S.me.s = num(res && res.score);
    S.me.t = num(res && res.bestTier);
    S.me.d = true;
    if (global.SFX) { if (global.SFX.over) global.SFX.over(); }

    if (S.dur === 0) {
      // 끝장전: 내가 먼저 탈락 → 상대 승
      finalize('endgame');
      return;
    }
    S.status = 'waitingEnd';
    if (el.waitMsg) el.waitMsg.classList.remove('hidden');
    if (S.role === 'host') pushHost('playing').catch(noop);
    else writeGuestState().catch(noop);
    if (S.role === 'host' && S.opp.d) finalize('both');
  }

  function maybeTimeUp() {
    if (!S || S.dur <= 0) return;
    if (S.status !== 'playing' && S.status !== 'waitingEnd') return;
    var endAt = S.startAt + S.dur * 1000;
    if (Date.now() < endAt + TIME_GRACE) return;
    if (S.role === 'host') {
      finalize('time');
    } else if (!S.fin && Date.now() >= endAt + GUEST_WAIT) {
      finalize('time');
    }
  }

  /** 내 쪽/상대 쪽을 host·guest 자리로 펼친다 */
  function sides() {
    var me = { d: !!S.me.d, s: num(S.me.s) };
    var op = { d: !!S.opp.d, s: num(S.opp.s) };
    return S.role === 'host' ? { host: me, guest: op } : { host: op, guest: me };
  }

  function decide() {
    var sd = sides();
    if (S.dur === 0) {
      if (sd.host.d && sd.guest.d) return sd.host.s > sd.guest.s ? 'host' : (sd.guest.s > sd.host.s ? 'guest' : 'draw');
      if (sd.host.d) return 'guest';
      if (sd.guest.d) return 'host';
      return null;
    }
    if (sd.host.s > sd.guest.s) return 'host';
    if (sd.guest.s > sd.host.s) return 'guest';
    return 'draw';
  }

  function finalize(reason) {
    if (!S) return;
    var w = decide();
    if (!w) return;
    var meSnap = { n: S.me.n, s: num(S.me.s), t: num(S.me.t) };
    var opSnap = { n: S.opp.n || '상대', s: num(S.opp.s), t: num(S.opp.t) };
    var fin = {
      w: w,
      reason: reason || 'time',
      h: S.role === 'host' ? meSnap : opSnap,
      g: S.role === 'host' ? opSnap : meSnap,
      at: Date.now()
    };
    S.fin = fin;
    S.status = 'result';
    stopSync(); stopTick();
    if (S.role === 'host') {
      pushHost('finished').catch(noop);
    } else {
      writeGuestState().catch(noop);
    }
    showResult(w, fin);
  }

  /* =======================================================================
   *  결과
   * ===================================================================== */
  function showResult(w, fin) {
    var mySide = S.role === 'host' ? 'host' : 'guest';
    var myWin = w === mySide;
    var draw = w === 'draw';
    var wag = S.wag;
    var oppName = S.opp.n || '상대';
    var myName = S.me.n || '나';
    var myScore = num(S.me.s), oppScore = num(S.opp.s);
    if (fin && fin.h && fin.g) {
      var mine = S.role === 'host' ? fin.h : fin.g;
      var theirs = S.role === 'host' ? fin.g : fin.h;
      myName = cleanNick(mine.n) || myName;
      myScore = num(mine.s);
      oppName = cleanNick(theirs.n) || oppName;
      oppScore = num(theirs.s);
    }

    S.result = {
      w: w, myWin: myWin, draw: draw, wag: wag, dur: S.dur,
      myName: myName, oppName: oppName, myScore: myScore, oppScore: oppScore,
      myTier: S.me.t, oppTier: S.opp.t, round: S.round, at: Date.now()
    };

    S.status = 'result';
    stopSync(); stopTick();
    hideBar();
    if (el.waitMsg) el.waitMsg.classList.add('hidden');
    showResultScreen();
    autoRank(S.result);

    if (global.SFX) {
      if (!draw && myWin && global.SFX.record) global.SFX.record();
      else if (!draw && !myWin && global.SFX.over) global.SFX.over();
    }
  }

  var rankNoteSeq = 0;

  /* 배틀이 끝나면 내 최종 점수를 실시간 순위표에 조용히 자동 등록한다 */
  function autoRank(r) {
    var note = el.rankNote;
    var api = global.KSnackRank;
    if (!note || !api || !api.autoSubmit) return;
    var myScore = num(r && r.myScore);
    if (!(myScore > 0)) return;
    var nick = cleanNick(r && r.myName);
    if (!nick) return;
    if (api.validateNick && api.validateNick(nick)) return;

    var seq = ++rankNoteSeq;
    note.className = 'battle-rank-note is-busy';
    note.textContent = '⏳ 순위표에 자동 등록하는 중…';

    api.autoSubmit(nick, myScore, num(r && r.myTier)).then(function (res) {
      if (seq !== rankNoteSeq) return;
      var m = api.autoMessage ? api.autoMessage(res, myScore, true) : null;
      if (!m) { note.classList.add('hidden'); return; }
      note.textContent = m.text;
      note.className = 'battle-rank-note is-' + m.kind;
    }, function () {
      if (seq !== rankNoteSeq) return;
      note.classList.add('hidden');
    });
  }

  function showResultScreen() {
    if (!S || !S.result) return;
    var r = S.result;
    if (el.rankNote) { el.rankNote.classList.add('hidden'); el.rankNote.textContent = ''; el.rankNote.className = 'battle-rank-note hidden'; }
    closePanel();
    if (el.ribbon) {
      el.ribbon.textContent = r.draw ? '🤝 무승부' : (r.myWin ? '🎉 승리!' : '😅 패배…');
      el.ribbon.classList.toggle('is-lose', !r.myWin && !r.draw);
      el.ribbon.classList.toggle('is-draw', !!r.draw);
    }
    if (el.line) {
      if (r.draw) {
        el.line.textContent = '무승부! 오늘 [' + r.wag.t + ']는 반반! ' + r.wag.e;
      } else if (r.myWin) {
        el.line.textContent = '🎉 승리! 오늘 [' + r.wag.t + ']는 ' + r.oppName + '님이 쏩니다! ' + r.wag.e;
      } else {
        el.line.textContent = '😅 아쉽다… 오늘 [' + r.wag.t + ']는 내가 쏘는 걸로! ' + r.wag.e;
      }
    }
    if (el.resMyName) el.resMyName.textContent = r.myName;
    if (el.resMyScore) el.resMyScore.textContent = String(r.myScore);
    if (el.resOppName) el.resOppName.textContent = r.oppName;
    if (el.resOppScore) el.resOppScore.textContent = String(r.oppScore);
    if (el.rematch) {
      el.rematch.disabled = false;
      el.rematch.textContent = '다시 대결하기';
    }
    if (el.result) {
      el.result.classList.remove('hidden');
      el.result.setAttribute('aria-hidden', 'false');
    }
  }

  function hideResultScreen() {
    if (!el.result) return;
    el.result.classList.add('hidden');
    el.result.setAttribute('aria-hidden', 'true');
  }

  function rematch() {
    if (!S || S.status !== 'result') return;
    click();
    hideResultScreen();
    if (S.role === 'host') {
      hostStartRound(S.round + 1);
    } else {
      S.rm = S.round;
      writeGuestState().catch(noop);
      toast('재대결을 신청했어요! 방장이 시작하면 바로 대결!', 2200);
      if (el.rematch) { el.rematch.disabled = true; el.rematch.textContent = '신청 완료 · 기다리는 중'; }
      S.status = 'result';
    }
  }

  function exitBattle() {
    click();
    hideResultScreen();
    hideBar();
    closePanel();
    stopAllTimers();
    S = null;
    if (global.__KSNACK && global.__KSNACK.toStart) global.__KSNACK.toStart();
    document.body.classList.remove('is-battle');
  }

  function stopAllTimers() {
    stopPolling();
    stopSync();
    stopTick();
    if (countTimer) { clearInterval(countTimer); countTimer = null; }
    if (el.count) el.count.classList.add('hidden');
  }

  /* =======================================================================
   *  결과 카드 PNG
   * ===================================================================== */
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    if (c.roundRect) { c.roundRect(x, y, w, h, r); return; }
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function wrapText(c, text, maxW) {
    var out = [], line = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      var test = line + ch;
      if (c.measureText(test).width > maxW && line) {
        out.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) out.push(line);
    return out;
  }

  function drawBattleCard(r) {
    var CW = 720, CH = 1080;
    var c = document.createElement('canvas');
    c.width = CW; c.height = CH;
    var g = c.getContext('2d');

    var bg = g.createLinearGradient(0, 0, 0, CH);
    bg.addColorStop(0, '#FFF9EE');
    bg.addColorStop(0.55, '#FFE7C6');
    bg.addColorStop(1, '#FFD2A0');
    g.fillStyle = bg;
    g.fillRect(0, 0, CW, CH);

    var rand = mulberry(31);
    for (var i = 0; i < 44; i++) {
      var x = rand() * CW, y = rand() * CH;
      g.fillStyle = 'rgba(236,170,105,' + (0.09 + rand() * 0.15) + ')';
      g.beginPath();
      g.arc(x, y, 2 + rand() * 6, 0, Math.PI * 2);
      g.fill();
    }

    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,.88)';
    roundRect(g, CW / 2 - 118, 48, 236, 42, 21);
    g.fill();
    g.strokeStyle = 'rgba(240,190,140,.9)';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = '#B98A5A';
    g.font = '400 19px Jua, sans-serif';
    g.fillText('K-SNACK BATTLE · 1 : 1', CW / 2, 76);

    g.fillStyle = '#4E3018';
    g.font = '400 60px Jua, sans-serif';
    g.fillText('1:1 배틀 결과', CW / 2, 160);
    g.fillStyle = '#E0702B';
    g.font = '400 25px Jua, sans-serif';
    g.fillText(r.wag.t + ' · ' + durLabel(r.dur), CW / 2, 202);

    // 결과 배지
    var badgeText = r.draw ? '무승부' : (r.myWin ? '승 리 !' : '패 배 . . .');
    var badgeBg = r.draw ? '#F0C878' : (r.myWin ? '#FFD86B' : '#EAB6A0');
    var badgeInk = r.draw ? '#7A5200' : (r.myWin ? '#8A5A00' : '#7C2B12');
    g.fillStyle = badgeBg;
    roundRect(g, CW / 2 - 130, 232, 260, 62, 31);
    g.fill();
    g.fillStyle = badgeInk;
    g.font = '400 36px Jua, sans-serif';
    g.fillText(badgeText, CW / 2, 275);

    // 점수 패널
    g.save();
    g.shadowColor = 'rgba(170,110,50,.22)';
    g.shadowBlur = 28;
    g.shadowOffsetY = 12;
    g.fillStyle = '#FFFDF8';
    roundRect(g, 52, 322, 616, 322, 38);
    g.fill();
    g.restore();
    g.strokeStyle = '#FFE0BB';
    g.lineWidth = 3;
    roundRect(g, 52, 322, 616, 322, 38);
    g.stroke();

    var midX = CW / 2;
    g.fillStyle = '#C9A583';
    g.font = '400 26px Jua, sans-serif';
    g.fillText('VS', midX, 462);

    // 왼쪽(나)
    g.fillStyle = '#B98A5A';
    g.font = '400 22px Jua, sans-serif';
    g.fillText('나', midX - 150, 378);
    g.fillStyle = '#4E3018';
    g.font = '400 30px Jua, sans-serif';
    g.fillText(clipText(g, r.myName, 200, '400 30px Jua, sans-serif'), midX - 150, 416);
    g.fillStyle = r.myWin ? '#E8701F' : '#8A6A4C';
    g.font = '400 86px Jua, sans-serif';
    g.fillText(String(r.myScore), midX - 150, 528);

    // 오른쪽(상대)
    g.fillStyle = '#B98A5A';
    g.font = '400 22px Jua, sans-serif';
    g.fillText('상대', midX + 150, 378);
    g.fillStyle = '#4E3018';
    g.font = '400 30px Jua, sans-serif';
    g.fillText(clipText(g, r.oppName, 200, '400 30px Jua, sans-serif'), midX + 150, 416);
    g.fillStyle = (!r.myWin && !r.draw) ? '#E8701F' : '#8A6A4C';
    g.font = '400 86px Jua, sans-serif';
    g.fillText(String(r.oppScore), midX + 150, 528);

    // 구분선
    g.strokeStyle = 'rgba(214,160,110,.5)';
    g.lineWidth = 2;
    g.setLineDash([8, 8]);
    g.beginPath();
    g.moveTo(midX, 356);
    g.lineTo(midX, 604);
    g.stroke();
    g.setLineDash([]);

    // 최고 간식
    g.fillStyle = '#B98A5A';
    g.font = '400 20px Jua, sans-serif';
    g.fillText('최고 간식', midX - 150, 566);
    g.fillText('최고 간식', midX + 150, 566);
    if (global.SnackArt) {
      g.drawImage(global.SnackArt.sprite(Math.max(0, Math.min(10, r.myTier || 0))), midX - 186, 592, 70, 70);
      g.drawImage(global.SnackArt.sprite(Math.max(0, Math.min(10, r.oppTier || 0))), midX + 116, 592, 70, 70);
    }

    // 결과 문장
    var line = r.draw
      ? '무승부! 오늘 ' + r.wag.t + '는 반반!'
      : (r.myWin
        ? '오늘 ' + r.wag.t + '는 ' + r.oppName + '님이 쏩니다!'
        : '오늘 ' + r.wag.t + '는 내가 쏩니다!');
    g.fillStyle = '#4E3018';
    g.font = '400 34px Jua, sans-serif';
    var lines = wrapText(g, line, 560);
    for (var li = 0; li < lines.length && li < 2; li++) {
      g.fillText(lines[li], CW / 2, 720 + li * 46);
    }
    g.fillStyle = '#A98565';
    g.font = '400 22px Jua, sans-serif';
    g.fillText(r.wag.e + ' 진 사람이 내기 쏘기 · ' + (r.round > 1 ? r.round + '번째 대결' : '첫 대결'), CW / 2, 830);

    // 하단
    g.strokeStyle = 'rgba(214,160,110,.45)';
    g.setLineDash([8, 8]);
    g.beginPath();
    g.moveTo(90, 886);
    g.lineTo(CW - 90, 886);
    g.stroke();
    g.setLineDash([]);

    g.fillStyle = '#7A5539';
    g.font = '400 24px Jua, sans-serif';
    g.fillText('너도 1:1 배틀 신청해봐!', CW / 2, 932);
    g.fillStyle = '#E8701F';
    g.font = '400 23px Jua, sans-serif';
    g.fillText(baseUrl().replace(/^https?:\/\//, ''), CW / 2, 970);
    g.fillStyle = 'rgba(150,112,78,.75)';
    g.font = '400 17px Jua, sans-serif';
    g.fillText('무료 웹게임 · 설치 없이 바로 시작', CW / 2, 1012);

    var d = new Date(r.at || Date.now());
    g.fillStyle = 'rgba(150,112,78,.7)';
    g.font = '400 16px Jua, sans-serif';
    g.fillText(d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate(), CW / 2, 1044);

    return c;
  }

  function clipText(g, text, maxW, font) {
    g.font = font;
    if (g.measureText(text).width <= maxW) return text;
    var t = text;
    while (t.length > 1 && g.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }

  function saveCard() {
    if (!S || !S.result) return;
    click();
    var r = S.result;
    var finish = function () {
      try {
        var c = drawBattleCard(r);
        c.toBlob(function (blob) {
          if (!blob) { toast('이미지를 만들지 못했어요'); return; }
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = 'k-snack-battle-' + (r.myWin ? 'win' : (r.draw ? 'draw' : 'lose')) + '-' + r.myScore + '-' + r.oppScore + '.png';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
          toast('배틀 결과 카드를 저장했어요!');
        }, 'image/png');
      } catch (e) {
        toast('이미지를 만들지 못했어요');
      }
    };
    if (document.fonts && document.fonts.load) {
      document.fonts.load('400 40px Jua').then(finish).catch(finish);
    } else {
      finish();
    }
  }

  /* =======================================================================
   *  초기화 / 공개
   * ===================================================================== */
  function bind() {
    cache();
    if (!el.screen) return;
    if (el.createBtn) el.createBtn.addEventListener('click', createRoom);
    if (el.close) el.close.addEventListener('click', function () {
      click();
      if (S && S.status === 'waiting') { cancelWaiting(); return; }
      if (S && S.status === 'result') { hideResultScreen(); return; }
      if (S && (S.status === 'accept' || S.status === 'error' || S.status === 'accepting')) {
        stopAllTimers();
        S = null;
      }
      closePanel();
    });
    if (el.cancel) el.cancel.addEventListener('click', cancelWaiting);
    if (el.copyInvite) el.copyInvite.addEventListener('click', copyInvite);
    if (el.share) el.share.addEventListener('click', shareInvite);
    if (el.acceptBtn) el.acceptBtn.addEventListener('click', acceptBattle);
    if (el.acceptCancel) el.acceptCancel.addEventListener('click', exitBattle);
    if (el.link) el.link.addEventListener('focus', function () { this.select(); });
    if (el.rematch) el.rematch.addEventListener('click', rematch);
    if (el.card) el.card.addEventListener('click', saveCard);
    if (el.exit) el.exit.addEventListener('click', exitBattle);
    if (el.nick) el.nick.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); createRoom(); }
    });
    if (el.guestNick) el.guestNick.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); acceptBattle(); }
    });
    if (el.screen) el.screen.addEventListener('click', function (e) {
      if (e.target === el.screen && S && S.status !== 'waiting' && S.status !== 'accepting') closePanel();
    });

    var b1 = $('btnBattle');
    if (b1) b1.addEventListener('click', openPanel);
    var b2 = $('btnBattleStart');
    if (b2) b2.addEventListener('click', openPanel);
  }

  function boot() {
    bind();
    if (!el.screen) return;
    var m = /[?&]battle=([A-Za-z0-9_-]{6,40})/.exec(location.search);
    if (m) {
      var hid = m[1];
      try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
      setTimeout(function () { openInvite(hid); }, 120);
    }
  }

  global.KSNACK_BATTLE_BUILD = 'v12';

  var api = {
    open: openPanel,
    close: closePanel,
    isOpen: isPanelOpen,
    isActive: function () { return !!(S && (S.status === 'playing' || S.status === 'waitingEnd' || S.status === 'countdown')); },
    onLocalEnd: onLocalEnd,
    share: shareInvite,
    info: function () {
      if (!S) return null;
      return {
        role: S.role, status: S.status, hid: S.hid, round: S.round,
        dur: S.dur, wag: S.wag, me: S.me, opp: S.opp,
        startAt: S.startAt, fin: S.fin, result: S.result
      };
    },
    /** 테스트/디버그용 */
    _createRoom: createRoom,
    _openInvite: openInvite,
    _accept: acceptBattle,
    _rematch: rematch,
    _state: function () { return S; }
  };
  global.KSnackBattle = api;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
