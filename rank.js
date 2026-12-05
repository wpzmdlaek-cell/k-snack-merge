/*!
 * 야식 대통합! K-간식 합치기 — 실시간 순위표(랭킹 보드)
 *
 * 저장소: jsonstorage.com (가입·로그인 없는 공용 JSON 스토리지, CORS 허용)
 *   GET  /{id}?t=...   공개 읽기 (누구나)
 *   PUT  /{id}         X-Bin-Key 필요
 * GitHub Pages 같은 정적 호스팅에서 추가 서버 없이 동작한다.
 *
 * 참고: 브라우저에서 직접 쓰기 때문에 쓰기 키가 클라이언트에 포함된다.
 *       그래서 (1) 항상 읽고-합치고-쓰기(덮어쓰기 금지)로 기존 기록을 지키고,
 *       (2) 읽을 때마다 형식·범위를 다시 검증해 깨진 값은 버린다.
 *       100% 조작 방지는 서버 인증 없이는 불가능하다.
 */
(function () {
  'use strict';

  var API = {
    base: 'https://jsonstorage.com',
    id: 'vbq-1KjUrAHGPx',
    key: 'CAbbXL01DVRK1YskuHfaFNszTIWw93Eh',
    timeout: 9000
  };

  var TOP_SHOW = 20;        // 순위표에 보여줄 개수
  var MAX_KEEP = 100;       // 서버에 보관할 최대 개수
  var MAX_SCORE = 500000;   // 비정상 점수 상한
  var MAX_NICK = 10;        // 닉네임 최대 길이
  var POLL_MS = 20000;      // 모달이 열려 있는 동안 자동 갱신 간격

  var LS = { nick: 'ksnack.nick', mine: 'ksnack.rank.mine' };

  /* =======================================================================
   *  공통 유틸
   * ===================================================================== */
  function lsGet(k, d) {
    try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, v); } catch (e) {}
  }

  function $(id) { return document.getElementById(id); }

  /* 닉네임 정리: 한글/영문/숫자/공백/. _ - · 만 남긴다 */
  function cleanNick(raw) {
    var s = String(raw == null ? '' : raw).replace(/[^0-9A-Za-z\uAC00-\uD7A3\u3131-\u318E _.\-·]/g, '');
    s = s.replace(/\s+/g, ' ').replace(/^[\s._\-·]+|[\s._\-·]+$/g, '');
    return s.slice(0, MAX_NICK);
  }

  // 포함되면 차단하는 단어
  var BAD_WORDS = [
    '시발', '씨발', '시팔', '씨팔', 'ㅅㅂ', 'ㅆㅂ', '병신', '븅신', '지랄', '좆', '좃', 'ㅈㄹ',
    '개새끼', '새끼', '미친놈', '미친년', '엠창', '창녀', '걸레', '야동', '섹스', '자위',
    '후장', '똘추', '니미', '애미', '애비', '김치녀', 'fuck', 'shit',
    'bitch', 'asshole', 'dick', 'pussy', 'nigga', 'rape', 'porn', 'admin', '운영자'
  ];
  // 다른 낱말에 흔히 섮여 있어 완전 일치일 때만 차단하는 단어
  var BAD_EXACT = ['보지', '자지', 'sex', '한남', '죽어', '뒤져'];

  function hasBadWord(nick) {
    var low = nick.toLowerCase().replace(/\s+/g, '');
    var i;
    for (i = 0; i < BAD_WORDS.length; i++) {
      if (low.indexOf(BAD_WORDS[i]) >= 0) return true;
    }
    for (i = 0; i < BAD_EXACT.length; i++) {
      if (low === BAD_EXACT[i]) return true;
    }
    return false;
  }

  /** 검증 실패 시 안내 문구, 통과하면 '' */
  function validateNick(raw) {
    var nick = cleanNick(raw);
    if (!nick) return '닉네임을 입력해 주세요';
    if (nick.length < 2) return '닉네임은 2자 이상으로 해주세요';
    if (nick.length > MAX_NICK) return '닉네임은 ' + MAX_NICK + '자까지 가능해요';
    if (hasBadWord(nick)) return '사용할 수 없는 닉네임이에요';
    return '';
  }

  function fmtScore(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function fmtDate(t) {
    if (!t) return '-';
    var d = new Date(t);
    if (isNaN(d.getTime())) return '-';
    var mm = d.getMonth() + 1, dd = d.getDate();
    return (mm < 10 ? '0' : '') + mm + '.' + (dd < 10 ? '0' : '') + dd;
  }

  function fmtAgo(ts) {
    if (!ts) return '';
    var s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 10) return '방금 갱신';
    if (s < 60) return s + '초 전 갱신';
    var m = Math.round(s / 60);
    if (m < 60) return m + '분 전 갱신';
    return Math.round(m / 60) + '시간 전 갱신';
  }

  /* =======================================================================
   *  서버 통신
   * ===================================================================== */
  function req(method, url, body, headers) {
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var opt = {
      method: method,
      cache: 'no-store',
      headers: headers || {}
    };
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
    }, function (e) {
      clearTimeout(timer);
      var err = new Error('network');
      err.status = 0;
      throw err;
    });
  }

  function readBoard() {
    return req('GET', API.base + '/' + API.id + '?t=' + Date.now())
      .catch(function (e) {
        // 404 = 보관 기간 만료(마지막 쓰기 후 30일)
        if (e.status === 404) {
          var err = new Error('expired');
          err.status = 404;
          throw err;
        }
        throw e;
      })
      .then(function (raw) { return normalize(raw); });
  }

  function writeBoard(list) {
    var body = JSON.stringify({ v: 1, u: Date.now(), s: list });
    return req('PUT', API.base + '/' + API.id, body, { 'X-Bin-Key': API.key });
  }

  /* =======================================================================
   *  데이터 정리
   * ===================================================================== */
  function rankSort(arr) {
    arr.sort(function (a, b) {
      if (b.s !== a.s) return b.s - a.s;
      if (a.t !== b.t) return a.t - b.t;
      return a.n < b.n ? -1 : (a.n > b.n ? 1 : 0);
    });
    return arr;
  }

  function normalize(raw) {
    var out = [], seen = {}, i, e, n, s, tier, t;
    var src = (raw && Array.isArray(raw.s)) ? raw.s : [];
    for (i = 0; i < src.length; i++) {
      e = src[i];
      if (!e || typeof e.n !== 'string') continue;
      n = cleanNick(e.n);
      if (!n || n.length < 2 || hasBadWord(n)) continue;
      s = Math.round(Number(e.s));
      if (!isFinite(s) || s <= 0 || s > MAX_SCORE) continue;
      tier = Math.round(Number(e.i));
      if (!(tier >= 0 && tier < SNACKS.length)) tier = 0;
      t = Number(e.t);
      if (!isFinite(t) || t <= 0) t = 0;

      var key = n.toLowerCase();
      if (seen[key] != null) {
        // 같은 닉네임은 최고 점수 하나만
        var prev = out[seen[key]];
        if (prev.s >= s) continue;
        out[seen[key]] = { n: n, s: s, i: tier, t: t };
        continue;
      }
      seen[key] = out.length;
      out.push({ n: n, s: s, i: tier, t: t });
    }
    rankSort(out);
    return out;
  }

  function mergeEntry(list, entry) {
    var key = entry.n.toLowerCase();
    var copy = list.slice();
    for (var i = 0; i < copy.length; i++) {
      if (copy[i].n.toLowerCase() !== key) continue;
      if (copy[i].s >= entry.s) return { list: rankSort(copy), improved: false, best: copy[i] };
      copy[i] = entry;
      return { list: rankSort(copy).slice(0, MAX_KEEP), improved: true, best: entry };
    }
    copy.push(entry);
    return { list: rankSort(copy).slice(0, MAX_KEEP), improved: true, best: entry };
  }

  function indexOfMine(list, entry) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].n.toLowerCase() === entry.n.toLowerCase() && list[i].s >= entry.s) return i;
    }
    return -1;
  }

  /* 내 기기 기록(오프라인 폴백) */
  function loadMine() {
    try {
      var arr = JSON.parse(lsGet(LS.mine, '[]'));
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function saveMine(entry) {
    var mine = loadMine();
    var key = entry.n.toLowerCase(), found = false;
    for (var i = 0; i < mine.length; i++) {
      if (mine[i].n && mine[i].n.toLowerCase() === key) {
        if (entry.s >= mine[i].s) mine[i] = entry;
        found = true;
        break;
      }
    }
    if (!found) mine.push(entry);
    mine.sort(function (a, b) { return b.s - a.s; });
    lsSet(LS.mine, JSON.stringify(mine.slice(0, 20)));
    return mine;
  }

  /* =======================================================================
   *  등록 (읽기 → 합치기 → 쓰기 → 확인)
   * ===================================================================== */
  function submit(nick, score, tier) {
    var entry = {
      n: nick,
      s: Math.round(score),
      i: Math.max(0, Math.round(tier)),
      t: Date.now()
    };
    var attempt = 0;

    function attemptOnce() {
      attempt++;
      return readBoard().then(function (list) {
        var merged = mergeEntry(list, entry);
        return writeBoard(merged.list).then(function () {
          return readBoard().then(function (after) {
            var idx = indexOfMine(after, entry);
            if (idx < 0) {
              if (attempt < 3) return attemptOnce();
              throw new Error('verify');
            }
            return {
              rank: idx + 1,
              total: after.length,
              improved: merged.improved,
              best: merged.best,
              list: after,
              entry: after[idx]
            };
          });
        });
      }, function (e) {
        if (e.status === 0 && attempt < 2) return attemptOnce();
        throw e;
      });
    }

    if (!(entry.s > 0)) {
      var err0 = new Error('score');
      err0.status = 400;
      return Promise.reject(err0);
    }

    return attemptOnce().catch(function (e) {
      saveMine(entry);
      throw e;
    });
  }

  /* =======================================================================
   *  화면
   * ===================================================================== */
  var el = {};
  var lastScore = 0, lastTier = 0, regDone = false, lastNick = '';
  var pollTimer = null, lastSyncAt = 0, busy = false;
  var autoSeq = 0, autoRegDone = false;

  function ready() {
    el.screen = $('rankScreen');
    el.list = $('rankList');
    el.status = $('rankStatus');
    el.foot = $('rankFoot');
    el.refresh = $('btnRankRefresh');
    el.close = $('btnRankClose');
    el.input = $('nickInput');
    el.submit = $('btnRankSubmit');
    el.hint = $('rankHint');
    el.row = $('rankEntryRow');
    el.auto = $('rankAuto');
    el.autoText = $('rankAutoText');

    if (!el.screen) return;

    el.close.addEventListener('click', function () {
      if (window.SFX) window.SFX.click();
      close();
    });
    el.refresh.addEventListener('click', function () {
      if (window.SFX) window.SFX.click();
      refresh(true);
    });
    el.screen.addEventListener('click', function (e) {
      if (e.target === el.screen) close();
    });

    var openBtn = $('btnRank');
    if (openBtn) openBtn.addEventListener('click', function () { open(); });

    if (el.input) {
      el.input.addEventListener('input', function () {
        if (regDone) return;
        var v = cleanNick(el.input.value);
        if (v !== el.input.value) el.input.value = v;
        setHint('');
      });
      el.input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); doSubmit(); }
      });
    }
    if (el.submit) el.submit.addEventListener('click', doSubmit);
  }

  function setHint(msg, kind) {
    if (!el.hint) return;
    el.hint.textContent = msg || '';
    el.hint.classList.toggle('is-error', kind === 'error');
    el.hint.classList.toggle('is-done', kind === 'done');
  }

  function setBusy(on) {
    busy = on;
    if (!el.submit) return;
    el.submit.disabled = on;
    el.submit.classList.toggle('is-busy', on);
    el.submit.querySelector('.btn-rank__label').textContent = on ? '등록 중…' : '순위 등록';
  }

  /* ---------- 자동 등록 배지 ---------- */
  function showAutoBadge(kind, text) {
    if (!el.auto) return;
    el.auto.classList.remove('hidden');
    el.auto.classList.remove('is-busy', 'is-done', 'is-keep', 'is-off');
    if (kind) el.auto.classList.add('is-' + kind);
    if (el.autoText) el.autoText.textContent = text || '';
  }

  function hideAutoBadge() {
    if (el.auto) el.auto.classList.add('hidden');
  }

  /** 자동 등록 결과 → 모달 배지 문구 (simple: 배틀처럼 순위 숫자를 빼고 알릴 때) */
  function autoMessage(res, score, simple) {
    if (res && res.ok) {
      if (res.improved) {
        return {
          kind: 'done',
          text: simple
            ? '🏆 실시간 순위표에 자동 등록됐어요'
            : '🏆 실시간 순위 ' + res.rank + '위에 자동 등록됐어요!'
        };
      }
      var best = Math.round(Number(res.best && res.best.s != null ? res.best.s : score)) || 0;
      return { kind: 'keep', text: '📌 내 최고 기록(' + fmtScore(best) + '점)이 순위표에 유지 중이에요' };
    }
    var status = res && res.status;
    if (status === 0 || (res && res.reason === 'offline')) {
      return { kind: 'off', text: '📴 오프라인 · 이 기기에만 저장됐어요' };
    }
    if (status === 404 || (res && res.reason === 'expired')) {
      return { kind: 'off', text: '📴 순위표가 초기화됐어요 · 이 기기에만 저장했어요' };
    }
    return { kind: 'off', text: '📴 순위표에 올리지 못했어요 · 이 기기에 저장했어요' };
  }

  /**
   * 닉네임이 유효하면 버튼 없이 서버에 등록한다.
   * resolve: { ok:true, rank, total, improved, best, entry } | { ok:false, reason, status }
   */
  function autoSubmit(nick, score, tier) {
    var clean = cleanNick(nick);
    if (validateNick(clean)) return Promise.resolve({ ok: false, reason: 'nick', status: -1 });
    var s = Math.round(Number(score));
    if (!isFinite(s) || s <= 0) return Promise.resolve({ ok: false, reason: 'score', status: -1 });

    return submit(clean, s, tier).then(function (res) {
      lastNick = clean;
      lsSet(LS.nick, clean);
      return {
        ok: true,
        rank: res.rank,
        total: res.total,
        improved: res.improved,
        best: res.best,
        entry: res.entry
      };
    }, function (e) {
      var status = e && typeof e.status === 'number' ? e.status : -1;
      return {
        ok: false,
        reason: status === 0 ? 'offline' : (status === 404 ? 'expired' : 'error'),
        status: status
      };
    });
  }

  /* ---------- 게임 오버 시 호출 ---------- */
  function onGameOver(score, tier) {
    lastScore = score;
    lastTier = tier;
    regDone = false;
    autoRegDone = false;
    if (!el.input || !el.submit) return;

    var saved = cleanNick(lsGet(LS.nick, ''));
    var savedErr = validateNick(saved);
    el.input.value = saved || '';
    el.input.disabled = false;
    el.submit.disabled = false;
    el.submit.classList.remove('is-ok');
    el.submit.querySelector('.btn-rank__label').textContent = '순위 등록';

    if (score <= 0) {
      hideAutoBadge();
      el.submit.disabled = true;
      setHint('0점은 순위에 올릴 수 없어요. 한 판 더 도전해 보세요!');
      refreshOverRank(saved);
      return;
    }

    // 저장된 닉네임이 유효하면 → 버튼 없이 자동 등록
    if (!savedErr) {
      var seq = ++autoSeq;
      autoRegDone = true;
      regDone = true;
      if (el.row) el.row.classList.add('hidden');
      setHint('', '');
      showAutoBadge('busy', '⏳ 순위표에 자동 등록하는 중…');

      autoSubmit(saved, score, tier).then(function (res) {
        if (seq !== autoSeq) return;
        var m = autoMessage(res, score);
        showAutoBadge(m.kind, m.text);
        if (res.ok) {
          lastNick = saved;
          if (window.SFX && window.SFX.record) window.SFX.record();
          refreshOverRank(saved);
          return;
        }
        // 실패하면 다시 시도할 수 있게 기존 등록 UI 를 되살린다
        regDone = false;
        if (el.row) el.row.classList.remove('hidden');
        el.input.value = saved;
        setHint(res.reason === 'offline' ? '연결되면 순위 등록을 다시 눌러 주세요' : '잠시 후 순위 등록을 다시 눌러 주세요');
        refreshOverRank(saved);
      });
      return;
    }

    // 닉네임이 비었거나 올릴 수 없는 값일 때만 기존 수동 등록 UI
    hideAutoBadge();
    if (el.row) el.row.classList.remove('hidden');
    if (!saved) {
      setHint('닉네임을 정하면 실시간 순위표에 올라가요');
    } else {
      setHint(savedErr, 'error');
    }
  }

  function doSubmit() {
    if (busy || regDone) return;
    if (!el.input || !el.submit) return;
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try { navigator.vibrate(10); } catch (e) {}
    }
    if (lastScore <= 0) { setHint('0점은 순위에 올릴 수 없어요'); return; }

    var err = validateNick(el.input.value);
    if (err) { setHint(err, 'error'); el.input.focus(); return; }

    var nick = cleanNick(el.input.value);
    el.input.value = nick;
    setBusy(true);
    setHint('순위표에 올리는 중…');

    submit(nick, lastScore, lastTier).then(function (res) {
      regDone = true;
      lastNick = nick;
      lsSet(LS.nick, nick);
      el.input.disabled = true;
      el.submit.disabled = true;
      setBusy(false);
      el.submit.classList.add('is-ok');
      el.submit.querySelector('.btn-rank__label').textContent = '등록 완료';
      el.submit.disabled = true;

      var where = res.rank <= TOP_SHOW ? '🏆 ' + res.rank + '위에 등록됐어요!' : '등록 완료! 현재 ' + res.rank + '위예요';
      setHint(where + (res.improved ? ' 최고 기록을 올렸어요' : ''), 'done');
      if (window.SFX && window.SFX.record) window.SFX.record();
      open({ highlight: res.entry });
    }).catch(function (e) {
      setBusy(false);
      el.submit.disabled = false;
      var msg = (e.status === 0)
        ? '순위표 서버에 연결하지 못했어요. 기록은 이 기기에 저장했어요.'
        : (e.status === 404)
          ? '순위표가 초기화됐어요. 잠시 후 다시 시도해 주세요.'
          : '등록하지 못했어요. 잠시 후 다시 시도해 주세요.';
      setHint(msg, 'error');
      if (window.__KSNACK && window.__KSNACK.toast) window.__KSNACK.toast('기록은 이 기기에 저장했어요');
    });
  }

  /* ---------- 순위표 그리기 ---------- */
  function stateBox(text, cls) {
    var d = document.createElement('div');
    d.className = 'rank-state' + (cls ? ' ' + cls : '');
    d.textContent = text;
    return d;
  }

  function tierIcon(tier) {
    var cv = document.createElement('canvas');
    cv.width = 48; cv.height = 48;
    cv.className = 'rank-icon';
    var c = cv.getContext('2d');
    c.clearRect(0, 0, 48, 48);
    if (window.SnackArt) c.drawImage(window.SnackArt.sprite(tier), 0, 0, 48, 48);
    return cv;
  }

  function renderRows(list, opts) {
    opts = opts || {};
    el.list.innerHTML = '';

    if (!list.length) {
      el.list.appendChild(stateBox(opts.offline
        ? '아직 이 기기에 저장된 기록이 없어요'
        : '아직 등록된 기록이 없어요.\n첫 번째 주인공이 되어보세요!', 'rank-state--empty'));
      return;
    }

    var meKey = (opts.nick || lsGet(LS.nick, '') || '').toLowerCase();
    var meStamp = opts.highlight ? opts.highlight.t : 0;

    for (var i = 0; i < list.length && i < TOP_SHOW; i++) {
      var e = list[i];
      var row = document.createElement('div');
      row.className = 'rank-row';
      if (i === 0) row.classList.add('rank-row--top');
      if (meKey && e.n.toLowerCase() === meKey) {
        row.classList.add('is-me');
        if (meStamp && e.t === meStamp) row.classList.add('is-fresh');
      }

      var no = document.createElement('span');
      no.className = 'rank-no';
      no.textContent = String(i + 1);
      if (i < 3) no.classList.add('rank-no--' + (i + 1));

      var main = document.createElement('div');
      main.className = 'rank-main';

      var name = document.createElement('b');
      name.className = 'rank-name';
      name.textContent = e.n;
      if (meKey && e.n.toLowerCase() === meKey) {
        var badge = document.createElement('span');
        badge.className = 'rank-me-badge';
        badge.textContent = '나';
        name.appendChild(badge);
      }

      var meta = document.createElement('span');
      meta.className = 'rank-meta';
      meta.appendChild(tierIcon(e.i));
      var mtext = document.createElement('span');
      mtext.textContent = (SNACKS[e.i] ? SNACKS[e.i].name : '메추리알') + ' · ' + fmtDate(e.t);
      meta.appendChild(mtext);

      main.appendChild(name);
      main.appendChild(meta);

      var sc = document.createElement('span');
      sc.className = 'rank-score';
      sc.textContent = fmtScore(e.s);

      row.appendChild(no);
      row.appendChild(main);
      row.appendChild(sc);
      el.list.appendChild(row);
    }
  }

  function renderOffline(err) {
    var mine = normalize({ s: loadMine() });
    var expired = err && err.status === 404;
    el.status.textContent = expired ? '순위표가 초기화됐어요' : '오프라인 · 이 기기 기록';
    el.foot.textContent = expired
      ? '지난 기록은 보관 기간이 끝나 사라졌어요. 새로 등록하면 다시 쌓여요.'
      : '네트워크가 돌아오면 자동으로 다시 불러와요';
    renderRows(mine, { offline: true });
  }

  function refresh(manual) {
    if (!el.screen || el.screen.classList.contains('hidden')) return Promise.resolve();
    if (!manual && busy) return Promise.resolve();
    if (manual) {
      el.status.textContent = '새로고침 중…';
    }
    return readBoard().then(function (list) {
      lastSyncAt = Date.now();
      el.status.textContent = list.length
        ? 'TOP ' + Math.min(list.length, TOP_SHOW) + ' · ' + fmtAgo(lastSyncAt)
        : '아직 기록 없음 · ' + fmtAgo(lastSyncAt);
      renderRows(list, { highlight: lastHighlight });
      el.foot.textContent = (el.list.scrollHeight > el.list.clientHeight + 4)
        ? '아래로 스크롤해 더 보기 · 20초마다 자동 갱신'
        : '20초마다 자동으로 새로고침돼요';
      lastHighlight = null;
    }).catch(function (e) {
      renderOffline(e);
    });
  }

  var lastHighlight = null;

  function open(opts) {
    if (!el.screen) return;
    // 도감이 열려 있으면 닫고 순위표를 보여준다
    var dex = $('dexScreen');
    if (dex && !dex.classList.contains('hidden')) dex.classList.add('hidden');
    if (window.SFX) window.SFX.click();
    el.screen.classList.remove('hidden');
    el.screen.setAttribute('aria-hidden', 'false');
    lastHighlight = (opts && opts.highlight) ? opts.highlight : null;
    el.list.innerHTML = '';
    el.list.appendChild(stateBox('순위표를 불러오는 중…', 'rank-state--loading'));
    el.status.textContent = 'TOP 20 · 불러오는 중…';

    refresh(true);
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(function () { refresh(false); }, POLL_MS);
    document.body.classList.add('is-rank-open');
  }

  function close() {
    if (!el.screen) return;
    el.screen.classList.add('hidden');
    el.screen.setAttribute('aria-hidden', 'true');
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    document.body.classList.remove('is-rank-open');
  }

  function refreshOverRank(myNick) {
    var box = document.getElementById('overRankList');
    if (!box) return;
    box.innerHTML = '<div class="over-rank-empty">순위 불러오는 중…</div>';
    fetchBoard().then(function (board) {
      var rows = (board && board.s) ? board.s.slice(0, 5) : [];
      if (!rows.length) {
        box.innerHTML = '<div class="over-rank-empty">아직 등록된 순위가 없어요</div>';
        return;
      }
      var html = '';
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var isMe = myNick && r.n === myNick;
        var medal = i === 0 ? '🥇' : (i === 1 ? '🥈' : (i === 2 ? '🥉' : (i + 1) + '위'));
        html += '<div class="over-rank-row' + (isMe ? ' is-me' : '') + '">' +
          '<span class="over-rank-pos">' + medal + '</span>' +
          '<span class="over-rank-name">' + escHtml(r.n) + (isMe ? ' (나)' : '') + '</span>' +
          '<span class="over-rank-score">' + Number(r.s || 0).toLocaleString() + '점</span>' +
          '</div>';
      }
      box.innerHTML = html;
    }, function () {
      box.innerHTML = '<div class="over-rank-empty">순위를 불러오지 못했어요</div>';
    });
  }

  function escHtml(s) {
    return String(s || '').replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function isOpen() {
    return !!(el.screen && !el.screen.classList.contains('hidden'));
  }

  /* =======================================================================
   *  초기화 / 공개
   * ===================================================================== */
  var api = {
    open: open,
    close: close,
    isOpen: isOpen,
    onGameOver: onGameOver,
    autoSubmit: autoSubmit,
    autoMessage: autoMessage,
    validateNick: validateNick,
    cleanNick: cleanNick,
    refresh: refresh,
    /** 테스트용: 서버에서 직접 읽기/쓰기 */
    _read: readBoard,
    _submit: submit,
    _config: API
  };
  window.KSnackRank = api;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ready);
  } else {
    ready();
  }
})();
