/*!
 * 야식 대통합! K-간식 합치기 — 게임 로직
 * Matter.js 물리 + 커스텀 Canvas 렌더링
 */
(function () {
  'use strict';

  var M = window.Matter;
  var Engine = M.Engine, World = M.World, Bodies = M.Bodies, Body = M.Body,
      Events = M.Events, Sleeping = M.Sleeping;
  var SNACKS = window.SNACKS;
  var TAU = Math.PI * 2;

  /* =======================================================================
   *  설정
   * ===================================================================== */
  var CONFIG = {
    refWidth: 370,        // 기준 플레이 영역 너비(px)
    pad: 10,              // 통 벽 두께
    dropCooldown: 450,    // 연타 방지(ms)
    dangerHold: 2600,     // 위험선 위 체류 허용(ms)
    dropGrace: 1350,      // 떨어뜨린 직후 판정 유예(ms)
    comboWindow: 1100,    // 콤보 인정 시간(ms)
    maxParticles: 340
  };

  // 처음 떨어뜨리는 간식 후보(작은 간식 위주)
  var DROP_POOL = [0, 0, 0, 1, 1, 1, 2, 2, 3, 4];

  /* =======================================================================
   *  DOM
   * ===================================================================== */
  var $ = function (id) { return document.getElementById(id); };
  var stage = $('stage');
  var canvas = $('game');
  var ctx = canvas.getContext('2d');

  var elScore = $('score');
  var elBest = $('best');
  var nextCanvas = $('nextArt');
  var elNextName = $('nextName');
  var startScreen = $('startScreen');
  var overScreen = $('overScreen');
  var dexScreen = $('dexScreen');
  var toastEl = $('toast');
  var bombBtn = $('btnBomb');
  var shakeBtn = $('btnShake');
  var pickBtn = $('btnPick');
  var bombCount = $('bombCount');
  var shakeCount = $('shakeCount');
  var pickCount = $('pickCount');
  var soundBtn = $('btnSound');

  /* =======================================================================
   *  상태
   * ===================================================================== */
  var state = {
    phase: 'ready',        // ready | playing | over
    score: 0,
    best: 0,
    bestTier: 0,
    currentTier: 0,
    nextTier: 0,
    aimX: 0,
    aiming: false,
    canDropAt: 0,
    combo: 0,
    maxCombo: 0,
    lastMergeAt: -99999,
    bombs: 1,
    shakes: 1,
    picks: 1,
    record: false,
    dangerMs: 0,
    turn: 0,
    warnedTurn: 0,
    seen: {},
    plays: 0
  };

  // 1:1 배틀 진행 상태 (js/battle.js 가 startBattle 로 시작)
  var battleCtx = null;

  // v8: 벽면에 닿은 간식이 마찰로 멈춰 허공에 잠드는 현상을 막기 위해 수면 비활성화
  var engine = Engine.create({ enableSleeping: false });
  engine.gravity.y = 1.1;
  engine.positionIterations = 8;
  engine.velocityIterations = 6;
  engine.constraintIterations = 2;

  var walls = [];
  var bodies = [];
  var mergeQueue = [];
  var floaters = [];
  var particles = [];
  var shakeFx = { t: 0, dur: 260, amp: 0 };
  var eaterAnim = null;

  var W = 0, H = 0, DPR = 1;
  var dangerY = 100, dropY = 50;
  var scale = 1;
  var lastTs = 0, acc = 0, clock = 0;

  var SHARE_URL = 'https://is.gd/EapBQv'; // 짧은 공유 링크 (없으면 현재 주소 사용)

  /* =======================================================================
   *  광고 설정 — 애드센스/애드핏/AdMob 코드를 여기에 꽂으면 됩니다.
   * ===================================================================== */
  var AD_CONFIG = {
    enabled: true,
    bottomBanner: {
      enabled: true,
      sponsor: '야식 메이트',
      text: '오늘의 편의점 신상 간식 모아보기',
      html: ''   // 예: '<ins class="adsbygoogle" ...></ins>' 또는 애드핏 스크립트
    },
    gameOver: {
      enabled: true,
      sponsor: '스폰서',
      text: '이 자리에 광고가 표시됩니다',
      html: ''
    },
    // 폭탄·흔들기 충전용 리워드 광고 연동 지점 (AdMob 등)
    reward: {
      enabled: false,
      provider: null,
      unitId: null
    }
  };

  /* =======================================================================
   *  저장소
   * ===================================================================== */
  var LS = {
    best: 'ksnack.best',
    muted: 'ksnack.muted',
    seen: 'ksnack.seen',
    plays: 'ksnack.plays',
    nick: 'ksnack.nick'
  };

  function lsGet(k, d) {
    try {
      var v = localStorage.getItem(k);
      return v == null ? d : v;
    } catch (e) { return d; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, v); } catch (e) {}
  }

  function loadProfile() {
    state.best = parseInt(lsGet(LS.best, '0'), 10) || 0;
    state.plays = parseInt(lsGet(LS.plays, '0'), 10) || 0;
    try {
      var seen = JSON.parse(lsGet(LS.seen, '{}') || '{}');
      if (seen && typeof seen === 'object') state.seen = seen;
    } catch (e) { state.seen = {}; }
    var muted = lsGet(LS.muted, '') === '1';
    window.SFX.setMuted(muted);
    soundBtn.classList.toggle('is-muted', muted);
    soundBtn.setAttribute('aria-label', muted ? '소리 켜기' : '소리 끄기');
  }

  /* =======================================================================
   *  닉네임 (시작 화면 → 순위 등록 · 1:1 배틀 공통)
   * ===================================================================== */
  var nickField = $('startNick');

  function cleanNickInput(raw) {
    var s = String(raw == null ? '' : raw).replace(/[^0-9A-Za-z\uAC00-\uD7A3\u3131-\u318E _.·\-]/g, '');
    s = s.replace(/\s+/g, ' ').replace(/^[\s._·\-]+|[\s._·\-]+$/g, '');
    return s.slice(0, 10);
  }

  function syncNickField() {
    if (!nickField) return;
    var saved = cleanNickInput(lsGet(LS.nick, ''));
    if (document.activeElement === nickField) return;
    if (nickField.value !== saved) nickField.value = saved;
  }

  function initNickField() {
    if (!nickField) return;
    syncNickField();
    nickField.addEventListener('input', function () {
      var v = cleanNickInput(nickField.value);
      if (v !== nickField.value) nickField.value = v;
      lsSet(LS.nick, v);
    });
    nickField.addEventListener('change', function () {
      var v = cleanNickInput(nickField.value);
      nickField.value = v;
      lsSet(LS.nick, v);
    });
    nickField.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); nickField.blur(); }
    });
    window.addEventListener('focus', syncNickField);
  }

  function saveBest() { lsSet(LS.best, String(state.best)); }
  function saveSeen() { lsSet(LS.seen, JSON.stringify(state.seen)); }

  /* =======================================================================
   *  크기 / 벽
   * ===================================================================== */
  function resize() {
    var rect = stage.getBoundingClientRect();
    var nw = Math.max(200, Math.round(rect.width));
    var nh = Math.max(200, Math.round(rect.height));
    if (nw === W && nh === H && walls.length) return;

    var prevW = W;
    W = nw; H = nh;
    DPR = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';

    scale = Math.max(0.72, Math.min(1.3, W / CONFIG.refWidth));
    dangerY = Math.round(Math.max(78, Math.min(118, H * 0.152)));
    dropY = Math.round(dangerY * 0.52);

    buildWalls();

    if (prevW && prevW !== W) {
      for (var i = 0; i < bodies.length; i++) {
        var b = bodies[i];
        var r = b.circleRadius;
        b.position.x = Math.min(Math.max(b.position.x, CONFIG.pad + r), W - CONFIG.pad - r);
      }
    }
    if (!state.aimX || state.aimX === prevW / 2) state.aimX = W / 2;
    drawHudArt();
  }

  function buildWalls() {
    if (walls.length) World.remove(engine.world, walls);
    var t = 80, pad = CONFIG.pad;
    // v8: 좌우 벽은 마찰 0 — 벽에 닿은 간식이 허공에 달라붙지 않고 바닥까지 미끄러져 내려온다
    var wallOpt = { isStatic: true, restitution: 0.05, friction: 0, frictionStatic: 0 };
    // 바닥은 쌓임이 유지되도록 마찰 유지
    var floorOpt = { isStatic: true, restitution: 0.05, friction: 0.5, frictionStatic: 0.7 };
    walls = [
      Bodies.rectangle(pad - t / 2, H / 2, t, H * 3, wallOpt),
      Bodies.rectangle(W - pad + t / 2, H / 2, t, H * 3, wallOpt),
      Bodies.rectangle(W / 2, H - pad + t / 2, W * 3, t, floorOpt)
    ];
    // 주의: Matter 0.19 는 정적 바디의 friction 을 생성 시 1 로 고정한다.
    // 옵션값이 무시되므로 생성 후 직접 지정해야 좌우 벽 마찰이 0 이 된다.
    Body.set(walls[0], 'friction', 0);
    Body.set(walls[1], 'friction', 0);
    Body.set(walls[2], 'friction', 0.5);
    World.add(engine.world, walls);
  }

  function radiusOf(tier) {
    return Math.round(SNACKS[tier].r * scale);
  }

  /* =======================================================================
   *  게임 진행
   * ===================================================================== */
  function pickDropTier() {
    return DROP_POOL[Math.floor(Math.random() * DROP_POOL.length)];
  }

  function resetWorld() {
    for (var i = 0; i < bodies.length; i++) World.remove(engine.world, bodies[i]);
    bodies.length = 0;
    mergeQueue.length = 0;
    floaters.length = 0;
    particles.length = 0;
    state.dangerMs = 0;
    state.turn = 0;
    state.warnedTurn = 0;
    document.body.classList.remove('is-danger');
  }

  function startGame() {
    if (!battleCtx && !startScreen.classList.contains('hidden')) {
      var curNick = cleanNickInput((nickField && nickField.value) ? nickField.value : lsGet(LS.nick, ''));
      if (!curNick) {
        if (nickField) {
          nickField.focus();
        }
        toast('닉네임을 먼저 입력해 주세요! (최초 1회)', 1800);
        return;
      }
      lsSet(LS.nick, curNick);
    }
    window.SFX.unlock();
    window.SFX.start();
    window.SFX.bgm.start();          // v9: 첫 터치(게임 시작)에서 BGM 즉시 시작
    clearDangerSound();              // v11: 새 판은 평소 템포로 출발
    resetWorld();
    syncNickField();

    state.phase = 'playing';
    state.score = 0;
    state.bestTier = 0;
    state.combo = 0;
    state.maxCombo = 0;
    state.lastMergeAt = -99999;
    state.bombs = 1;
    state.shakes = 1;
    state.picks = 1;
    state.pickMode = false;
    eaterAnim = null;
    state.aiming = false;
    state.canDropAt = 0;
    state.record = false;
    state.plays += 1;
    lsSet(LS.plays, String(state.plays));

    state.currentTier = pickDropTier();
    state.nextTier = pickDropTier();
    state.aimX = W / 2;

    startScreen.classList.add('hidden');
    overScreen.classList.add('hidden');
    dexScreen.classList.add('hidden');

    updateHud(true);
    updateItems();
    drawHudArt();
    toast('같은 간식을 합쳐 왕통닭을 노려보세요!', 1900);
  }

  function endGame(reason) {
    if (state.phase !== 'playing') return;
    clearDangerSound();              // v11: 끝나면 긴장감을 풀고 차분한 볼륨으로

    // ---- 1:1 배틀: 일반 게임오버 화면 대신 배틀 모듈에 알린다 ----
    if (battleCtx) {
      if (battleCtx.ended) return;
      battleCtx.ended = true;
      state.phase = 'over';
      state.aiming = false;
      document.body.classList.remove('is-danger');
      window.SFX.over();
      if (window.SFX.bgm) window.SFX.bgm.duck();
      updateHud(true);
      if (window.KSnackBattle && window.KSnackBattle.onLocalEnd) {
        window.KSnackBattle.onLocalEnd({
          reason: reason === 'time' ? 'time' : 'overflow',
          score: state.score,
          bestTier: state.bestTier
        });
      }
      return;
    }

    state.phase = 'over';
    state.aiming = false;
    state.record = state.score > state.best && state.score > 0;
    if (state.score > state.best) {
      state.best = state.score;
      saveBest();
    }
    if (state.record) window.SFX.record();
    else window.SFX.over();
    if (window.SFX.bgm) window.SFX.bgm.duck();   // v9: 결과 화면에서는 BGM을 낮춘다
    updateHud(true);
    setTimeout(showOverScreen, 620);
  }

  function startBattle(o) {
    o = o || {};
    // 배틀 시작을 가로막는 패널·결과창을 먼저 모두 닫는다 (캔버스 터치 잠금 해제)
    ['rankScreen', 'battleScreen', 'battleResult'].forEach(function (id) {
      var n = document.getElementById(id);
      if (n) { n.classList.add('hidden'); n.setAttribute('aria-hidden', 'true'); }
    });
    if (window.KSnackRank && window.KSnackRank.isOpen && window.KSnackRank.isOpen()) window.KSnackRank.close();
    var cnt = document.getElementById('battleCount');
    if (cnt) { cnt.classList.add('hidden'); cnt.setAttribute('aria-hidden', 'true'); }

    if (!W || !H) resize();
    startGame();

    // 떨어뜨릴 간식이 반드시 하나는 준비되도록 보장
    if (!(state.currentTier >= 0) || state.currentTier >= SNACKS.length) state.currentTier = pickDropTier();
    if (!(state.nextTier >= 0) || state.nextTier >= SNACKS.length) state.nextTier = pickDropTier();
    state.aimX = W / 2;
    state.aiming = false;
    state.canDropAt = 0;
    drawHudArt();

    var dur = Math.max(0, Math.round(Number(o.dur) || 0));
    var startAt = Number(o.startAt) || Date.now();
    battleCtx = { dur: dur, endAt: startAt + dur * 1000, ended: false };
    state.dangerMs = 0;
    document.body.classList.add('is-battle');
    toast('⚔️ 1:1 배틀 시작!', 1500);
  }

  function stopBattle() {
    battleCtx = null;
    document.body.classList.remove('is-battle');
  }

  function toStart() {
    stopBattle();
    if (window.SFX.bgm) window.SFX.bgm.duck();
    clearDangerSound();
    resetWorld();
    state.phase = 'ready';
    state.score = 0;
    state.bestTier = 0;
    state.combo = 0;
    state.maxCombo = 0;
    state.dangerMs = 0;
    state.turn = 0;
    state.warnedTurn = 0;
    overScreen.classList.add('hidden');
    dexScreen.classList.add('hidden');
    var bs = document.getElementById('battleScreen');
    if (bs) bs.classList.add('hidden');
    startScreen.classList.remove('hidden');
    state.currentTier = pickDropTier();
    state.nextTier = pickDropTier();
    updateHud(true);
    drawHudArt();
    syncNickField();
  }

  function battleInfo() {
    if (!battleCtx) return { active: false };
    var remain = battleCtx.dur > 0 ? Math.max(0, battleCtx.endAt - Date.now()) : 0;
    return {
      active: true,
      dur: battleCtx.dur,
      remain: remain,
      ended: battleCtx.ended || state.phase !== 'playing',
      score: state.score,
      bestTier: state.bestTier
    };
  }

  /* =======================================================================
   *  떨어뜨리기
   * ===================================================================== */
  function dropCurrent() {
    if (state.phase !== 'playing') return;
    if (clock < state.canDropAt) return;
    dropTier(state.currentTier, state.aimX);
    state.currentTier = state.nextTier;
    state.nextTier = pickDropTier();
    state.canDropAt = clock + CONFIG.dropCooldown;
    updateHud();
    drawHudArt();
  }

  function dropTier(tier, x) {
    state.turn += 1;
    var r = radiusOf(tier);
    var px = Math.min(Math.max(x, CONFIG.pad + r + 1), W - CONFIG.pad - r - 1);

    var b = Bodies.circle(px, dropY, r, {
      restitution: 0.16,
      friction: 0.38,
      frictionStatic: 0.7,
      frictionAir: 0.004,
      density: 0.0012,
      slop: 0.04,
      sleepThreshold: 42
    });
    b.plugin = { tier: tier, born: clock, safeTurn: state.turn, merged: false };
    Body.setVelocity(b, { x: 0, y: 0.8 });
    Body.setAngularVelocity(b, (Math.random() - 0.5) * 0.04);
    World.add(engine.world, b);
    bodies.push(b);

    observed(tier);
    window.SFX.drop();
    return b;
  }

  function observed(tier) {
    if (tier > state.bestTier) state.bestTier = tier;
    if (!state.seen[tier]) {
      state.seen[tier] = 1;
      saveSeen();
    }
  }

  /* =======================================================================
   *  충돌 → 합치기
   * ===================================================================== */
  Events.on(engine, 'collisionStart', function (ev) {
    var pairs = ev.pairs;
    for (var i = 0; i < pairs.length; i++) {
      var a = pairs[i].bodyA, b = pairs[i].bodyB;
      if (!a.plugin || !b.plugin) continue;
      if (a.plugin.merged || b.plugin.merged) continue;
      var ta = a.plugin.tier, tb = b.plugin.tier;
      if (ta !== tb) continue;
      a.plugin.merged = true;
      b.plugin.merged = true;
      mergeQueue.push([a, b]);
    }
  });

  function removeBody(b) {
    var i = bodies.indexOf(b);
    if (i >= 0) bodies.splice(i, 1);
    World.remove(engine.world, b);
  }

  function flushMerges() {
    while (mergeQueue.length) {
      var pair = mergeQueue.shift();
      if (bodies.indexOf(pair[0]) < 0 || bodies.indexOf(pair[1]) < 0) continue;
      doMerge(pair[0], pair[1]);
    }
  }

  function doMerge(a, b) {
    var tier = a.plugin.tier;
    var x = (a.position.x + b.position.x) / 2;
    var y = (a.position.y + b.position.y) / 2;
    var ra = a.circleRadius, rb = b.circleRadius;
    removeBody(a);
    removeBody(b);

    // 최고 단계(황금 왕통닭) 두 개가 만나면 대통합 보너스(+1,000점) 후 둘 다 사라져 공간 확보!
    if (tier >= SNACKS.length - 1) {
      if (state.warnedTurn > 0) state.warnedTurn = state.turn;
      for (var k = 0; k < bodies.length; k++) {
        Sleeping.set(bodies[k], false);
      }
      var bonus = 1000;
      state.score += bonus;
      spawnMergeBurst(x, y, '#FFAE1A', tier);
      spawnMergeBurst(x, y, '#FF5C35', tier);
      addFloater(x, y - 24, '🍗 야식 대통합!', '#D9381E', 24);
      addFloater(x, y + 6, '+1,000', '#E0702B', 20);
      toast('🎉 황금 왕통닭 대통합! +1,000점 & 자리 확보!', 2200);
      window.SFX.bigMerge();
      buzz([0, 30, 40, 60]);
      shake(12, 340);
      updateHud();
      drawHudArt();
      return;
    }

    var nt = Math.min(SNACKS.length - 1, tier + 1);
    var r = radiusOf(nt);
    var nx = Math.min(Math.max(x, CONFIG.pad + r), W - CONFIG.pad - r);
    var ny = Math.min(y, H - CONFIG.pad - r);

    var nb = Bodies.circle(nx, ny, r, {
      restitution: 0.18,
      friction: 0.38,
      frictionStatic: 0.7,
      frictionAir: 0.004,
      density: 0.0012,
      slop: 0.04,
      sleepThreshold: 42
    });
    nb.plugin = { tier: nt, born: clock, safeTurn: state.turn, merged: false, pop: 1 };
    if (state.warnedTurn > 0) state.warnedTurn = state.turn; // 합쳐진 턴은 한 번 더 유예!
    World.add(engine.world, nb);
    bodies.push(nb);
    Body.setVelocity(nb, { x: (Math.random() - 0.5) * 1.6, y: -2.6 });

    // 주변 간식을 살짝 튕겨 공간을 만든다
    var pushR = r * 2.1;
    for (var i = 0; i < bodies.length; i++) {
      var o = bodies[i];
      if (o === nb) continue;
      var dx = o.position.x - nx, dy = o.position.y - ny;
      var d = Math.sqrt(dx * dx + dy * dy) || 1;
      if (d < pushR) {
        if (o.plugin) o.plugin.safeTurn = state.turn;
        var f = 0.006 * o.mass * (1 - d / pushR);
        Body.applyForce(o, o.position, { x: (dx / d) * f, y: (dy / d) * f - f * 0.4 });
        Sleeping.set(o, false);
      }
    }

    // 콤보 & 점수
    var combo = (clock - state.lastMergeAt < CONFIG.comboWindow) ? state.combo + 1 : 1;
    state.combo = combo;
    state.lastMergeAt = clock;
    if (combo > state.maxCombo) state.maxCombo = combo;

    var base = SNACKS[nt].points;
    var mult = 1 + Math.min(combo - 1, 6) * 0.25;
    var pts = Math.max(5, Math.round(base * mult / 5) * 5);
    state.score += pts;
    observed(nt);

    spawnMergeBurst(nx, ny, SNACKS[nt].color, nt);
    if (combo >= 2) {
      addFloater(nx, ny - r * 0.7, combo + ' COMBO!', '#E9542C', 24 + Math.min(combo, 6) * 2);
      addFloater(nx, ny - r * 0.7 + 26, '+' + pts, '#8A5A32', 15);
    } else {
      addFloater(nx, ny - r * 0.6, '+' + pts, '#E0702B', 19);
    }

    if (nt >= 9) window.SFX.bigMerge();
    else window.SFX.merge(combo, nt);
    buzz(combo >= 2 ? [0, 14, 24, 14] : 12);

    shake(Math.min(9, 2 + nt * 0.7), 220);
    updateHud();
    drawHudArt();
  }

  function buzz(p) {
    if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) {} }
  }

  /* =======================================================================
   *  특수 아이템
   * ===================================================================== */
  function useBomb() {
    if (state.phase !== 'playing' || state.bombs <= 0) return;
    var targets = bodies.filter(function (b) { return !b.plugin.merged; })
      .slice()
      .sort(function (a, b) { return a.plugin.tier - b.plugin.tier; })
      .slice(0, 3);
    if (!targets.length) { toast('터뜨릴 간식이 없어요'); return; }

    state.bombs -= 1;
    updateItems();
    window.SFX.bomb();
    buzz([0, 30, 40, 60]);
    shake(11, 320);

    targets.forEach(function (b) {
      spawnBurst(b.position.x, b.position.y, SNACKS[b.plugin.tier].color, 16, 1.4);
      removeBody(b);
    });
    addFloater(W / 2, H * 0.4, '콰광!', '#E9542C', 28);
    toast('가장 작은 간식 ' + targets.length + '개를 터뜨렸어요!');
  }

  function useShake() {
    if (state.phase !== 'playing' || state.shakes <= 0) return;
    state.shakes -= 1;
    updateItems();
    window.SFX.shake();
    buzz([0, 18, 30, 18]);
    shake(10, 380);

    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (b.plugin.merged) continue;
      Sleeping.set(b, false);
      var f = 0.055 * b.mass;
      Body.applyForce(b, b.position, {
        x: (Math.random() - 0.5) * f * 0.8,
        y: -f * (0.9 + Math.random() * 0.7)
      });
    }
    addFloater(W / 2, H * 0.42, '흔들흔들!', '#E0702B', 24);
    toast('통을 흔들어 간식을 뒤섞었어요!');
  }

  function usePick() {
    if (state.phase !== 'playing' || state.picks <= 0) return;
    if (eaterAnim) return;
    var candidates = bodies.filter(function (b) { return !b.plugin.merged; });
    if (!candidates.length) { toast('먹어치울 간식이 없어요'); return; }

    state.pickMode = !state.pickMode;
    updateItems();
    if (state.pickMode) {
      toast('먹을 간식을 손가락으로 콕 눌러주세요! (다시 누르면 취소)', 2200);
    } else {
      toast('한입 쏙 선택을 취소했어요', 1200);
    }
  }

  function utensilFor(tier) {
    if (tier === 1 || tier === 8) return 'fork';
    if (tier === 3 || tier === 9 || tier === 10) return 'hand';
    return 'chopsticks';
  }

  function triggerEater(target) {
    if (!target || target.plugin.merged) return;
    state.picks -= 1;
    state.pickMode = false;
    updateItems();

    var tier = target.plugin.tier;
    var tx = target.position.x;
    var ty = target.position.y;
    var r = radiusOf(tier);
    var color = SNACKS[tier] ? SNACKS[tier].color : '#F59E0B';
    var name = SNACKS[tier] ? SNACKS[tier].name : '간식';

    // 물리 통에서는 즉시 빼고, 젓가락/포크/손으로 집어 올리는 연출로 이어간다
    removeBody(target);
    for (var i = 0; i < bodies.length; i++) {
      Sleeping.set(bodies[i], false);
    }

    eaterAnim = {
      tier: tier,
      utensil: utensilFor(tier),
      tx: tx,
      ty: ty,
      r: r,
      color: color,
      name: name,
      t: 0,
      dur: 1750,
      eaten: false
    };
    window.SFX.click();
  }

  function findPickedBody(px, py) {
    var best = null;
    var bestDist = Infinity;
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (b.plugin.merged) continue;
      var dx = b.position.x - px;
      var dy = b.position.y - py;
      var d = Math.hypot(dx, dy);
      var r = radiusOf(b.plugin.tier);
      if (d <= r + 26 && d < bestDist) {
        best = b;
        bestDist = d;
      }
    }
    return best;
  }

  function updateItems() {
    bombCount.textContent = state.bombs;
    shakeCount.textContent = state.shakes;
    if (pickCount) pickCount.textContent = state.picks;
    bombBtn.classList.toggle('is-used', state.bombs <= 0);
    shakeBtn.classList.toggle('is-used', state.shakes <= 0);
    if (pickBtn) {
      pickBtn.classList.toggle('is-used', state.picks <= 0);
      pickBtn.classList.toggle('is-active', !!state.pickMode);
    }
    bombBtn.setAttribute('aria-disabled', state.bombs <= 0 ? 'true' : 'false');
    shakeBtn.setAttribute('aria-disabled', state.shakes <= 0 ? 'true' : 'false');
    if (pickBtn) pickBtn.setAttribute('aria-disabled', state.picks <= 0 ? 'true' : 'false');
  }

  /* =======================================================================
   *  효과
   * ===================================================================== */
  function shake(amp, dur) {
    shakeFx.amp = Math.max(shakeFx.amp, amp);
    shakeFx.t = dur;
    shakeFx.dur = dur;
  }

  function addFloater(x, y, text, color, size) {
    floaters.push({ x: x, y: y, text: text, color: color, size: size, life: 900, t: 0 });
    if (floaters.length > 18) floaters.shift();
  }

  function spawnBurst(x, y, color, n, power) {
    power = power || 1;
    for (var i = 0; i < n; i++) {
      if (particles.length >= CONFIG.maxParticles) break;
      var a = Math.random() * TAU;
      var sp = (1.4 + Math.random() * 3.4) * power;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 1.2,
        life: 420 + Math.random() * 420,
        t: 0,
        size: 2 + Math.random() * 5,
        color: color,
        star: Math.random() < 0.3
      });
    }
  }

  function spawnMergeBurst(x, y, color, tier) {
    spawnBurst(x, y, color, 10 + tier * 2, 0.9 + tier * 0.06);
    for (var i = 0; i < 5; i++) {
      if (particles.length >= CONFIG.maxParticles) break;
      var a = Math.random() * TAU;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * 2.2,
        vy: Math.sin(a) * 2.2,
        life: 600,
        t: 0,
        size: 4 + Math.random() * 5,
        color: '#FFF3C4',
        star: true
      });
    }
  }

  function updateEffects(dt) {
    var i;
    for (i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.t += dt;
      if (p.t >= p.life) { particles.splice(i, 1); continue; }
      p.vy += 0.16 * dt * 0.06;
      p.vx *= 0.992;
      p.x += p.vx * (dt / 16.6);
      p.y += p.vy * (dt / 16.6);
    }
    for (i = floaters.length - 1; i >= 0; i--) {
      var f = floaters[i];
      f.t += dt;
      f.y -= dt * 0.035;
      if (f.t >= f.life) floaters.splice(i, 1);
    }
    if (shakeFx.t > 0) shakeFx.t = Math.max(0, shakeFx.t - dt);
    if (eaterAnim) {
      eaterAnim.t += dt;
      if (eaterAnim.t >= eaterAnim.dur * 0.54 && !eaterAnim.eaten) {
        eaterAnim.eaten = true;
        if (window.SFX.merge) window.SFX.merge(Math.min(eaterAnim.tier + 2, 10));
        buzz([0, 26, 30, 24]);
        shake(7, 200);
        var mouthX = W * 0.5;
        var mouthY = H * 0.40 + 24;
        spawnBurst(mouthX, mouthY, eaterAnim.color, 18, 1.35);
        addFloater(mouthX, mouthY - 56, '냠냠~ 꿀맛!', '#F59E0B', 24);
        toast(eaterAnim.name + '을(를) 한입 쏙 먹어치웠어요!');
      }
      if (eaterAnim.t >= eaterAnim.dur) {
        eaterAnim = null;
      }
    }
  }

  /* =======================================================================
   *  위험선 판정
   * ===================================================================== */
  // v11 — 위험선 근접도(0~1)를 BGM 긴장 모드로 전달. 값이 바뀔 때만 호출한다.
  var dangerSoundLv = 0;
  function pushDangerSound(lv) {
    lv = Math.max(0, Math.min(1, lv));
    if (lv === 0) {
      if (dangerSoundLv === 0) return;
    } else if (Math.abs(lv - dangerSoundLv) < 0.03) {
      return;
    }
    dangerSoundLv = lv;
    if (window.SFX && window.SFX.bgm && window.SFX.bgm.setDanger) {
      window.SFX.bgm.setDanger(lv);
    }
  }
  // 새 판·게임 오버처럼 "무조건 평소로" 돌릴 때는 상태와 상관없이 한 번 더 확실히 끈다
  function clearDangerSound() {
    dangerSoundLv = 0;
    if (window.SFX && window.SFX.bgm && window.SFX.bgm.setDanger) {
      window.SFX.bgm.setDanger(0);
    }
  }

  function updateDanger(dt) {
    if (state.phase !== 'playing') {
      state.dangerMs = 0;
      document.body.classList.remove('is-danger');
      pushDangerSound(0);
      return;
    }
    var over = false;
    var minTop = Infinity;
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (clock - b.plugin.born < CONFIG.dropGrace) continue;
      var top = b.position.y - b.circleRadius;
      if (top < minTop) minTop = top;
      if (top < dangerY) over = true;
    }
    if (over) {
      if (state.warnedTurn === 0) {
        state.warnedTurn = state.turn;
        toast('⚠️ 위험선에 닿았어요! 다음 턴까지 안 내려가면 영업 종료!', 2200);
      }
      if (state.turn > state.warnedTurn) {
        // 다음 턴으로 넘어온 뒤에도 여전히 넘고 있을 때만 종료 카운트!
        state.dangerMs += dt;
      } else {
        // 현재 턴에서는 경고 표시만 하고 절대 종료하지 않음
        state.dangerMs = Math.min(500, state.dangerMs + dt);
      }
    } else {
      state.warnedTurn = 0;
      state.dangerMs = Math.max(0, state.dangerMs - dt * 1.8);
    }

    document.body.classList.toggle('is-danger', state.dangerMs > 260);
    if (state.dangerMs > CONFIG.dangerHold) endGame();

    // v11: 위험선 아래 78px 부터 서서히 긴장 고조, 위험선 위에 머물수록 더 조인다
    if (isFinite(minTop)) {
      var zone = dangerY + 78 * scale;
      var prox = (zone - minTop) / Math.max(1, zone - dangerY);
      prox = Math.max(0, Math.min(1, prox));
      var urgency = Math.min(1, state.dangerMs / CONFIG.dangerHold);
      pushDangerSound(Math.max(prox * 0.7, urgency));
    } else {
      pushDangerSound(0);
    }
  }

  /* =======================================================================
   *  렌더링
   * ===================================================================== */
  function render(ts) {
    var sx = 0, sy = 0;
    if (shakeFx.t > 0 && shakeFx.dur > 0) {
      var k = shakeFx.t / shakeFx.dur;
      sx = (Math.random() - 0.5) * shakeFx.amp * k;
      sy = (Math.random() - 0.5) * shakeFx.amp * k;
    }

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(sx, sy);

    drawBoard(ts);
    drawDangerLine(ts);
    drawBodies(ts);
    drawAim(ts);
    drawParticles();
    drawFloaters();
    drawEater(ts);

    ctx.restore();

    if (state.dangerMs > 260) drawDangerVignette(ts);
  }

  function drawBoard(ts) {
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#FFF9EF');
    bg.addColorStop(0.5, '#FFF0DC');
    bg.addColorStop(1, '#FFE2BE');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 도트 패턴
    ctx.save();
    ctx.fillStyle = 'rgba(214,160,110,.16)';
    var step = 26;
    for (var y = step * 0.7; y < H; y += step) {
      var offset = (Math.round(y / step) % 2) ? 13 : 0;
      for (var x = step * 0.7 + offset; x < W; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.5, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();

    // 바닥 따뜻한 조명
    var glow = ctx.createRadialGradient(W / 2, H + 20, 30, W / 2, H + 20, H * 0.95);
    glow.addColorStop(0, 'rgba(255,168,90,.22)');
    glow.addColorStop(1, 'rgba(255,168,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // 상단 그늘 (통 안쪽)
    var topShade = ctx.createLinearGradient(0, 0, 0, 90);
    topShade.addColorStop(0, 'rgba(196,132,74,.14)');
    topShade.addColorStop(1, 'rgba(196,132,74,0)');
    ctx.fillStyle = topShade;
    ctx.fillRect(0, 0, W, 90);

    drawBucket();
  }

  function drawBucket() {
    var pad = CONFIG.pad;

    // 좌우 벽
    var wg = ctx.createLinearGradient(0, 0, pad + 6, 0);
    wg.addColorStop(0, '#E8883A');
    wg.addColorStop(0.45, '#FFC078');
    wg.addColorStop(1, '#F8A85C');
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, pad, H);

    ctx.save();
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    var wg2 = ctx.createLinearGradient(0, 0, pad + 6, 0);
    wg2.addColorStop(0, '#E8883A');
    wg2.addColorStop(0.45, '#FFC078');
    wg2.addColorStop(1, '#F8A85C');
    ctx.fillStyle = wg2;
    ctx.fillRect(0, 0, pad, H);
    ctx.restore();

    // 벽 안쪽 하이라이트
    ctx.fillStyle = 'rgba(255,248,232,.5)';
    ctx.fillRect(pad - 1, 0, 1.5, H);
    ctx.fillRect(W - pad, 0, 1.5, H);

    // 벽 그림자
    var shL = ctx.createLinearGradient(pad, 0, pad + 16, 0);
    shL.addColorStop(0, 'rgba(176,108,46,.18)');
    shL.addColorStop(1, 'rgba(176,108,46,0)');
    ctx.fillStyle = shL;
    ctx.fillRect(pad, 0, 16, H);
    var shR = ctx.createLinearGradient(W - pad, 0, W - pad - 16, 0);
    shR.addColorStop(0, 'rgba(176,108,46,.18)');
    shR.addColorStop(1, 'rgba(176,108,46,0)');
    ctx.fillStyle = shR;
    ctx.fillRect(W - pad - 16, 0, 16, H);

    // 바닥
    var bg = ctx.createLinearGradient(0, H - pad - 8, 0, H);
    bg.addColorStop(0, '#FFC078');
    bg.addColorStop(0.5, '#F39A45');
    bg.addColorStop(1, '#D97A25');
    ctx.fillStyle = bg;
    ctx.fillRect(0, H - pad - 8, W, pad + 8);
    ctx.fillStyle = 'rgba(255,246,226,.7)';
    ctx.fillRect(0, H - pad - 8, W, 2.5);

    // 바닥 그림자
    var fsh = ctx.createLinearGradient(0, H - pad - 26, 0, H - pad - 6);
    fsh.addColorStop(0, 'rgba(176,108,46,0)');
    fsh.addColorStop(1, 'rgba(176,108,46,.16)');
    ctx.fillStyle = fsh;
    ctx.fillRect(pad, H - pad - 26, W - pad * 2, 20);

    // 모서리 둥글게
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    var r = 22;
    ctx.beginPath();
    ctx.moveTo(r, 0);
    ctx.arcTo(W, 0, W, H, r);
    ctx.arcTo(W, H, 0, H, r);
    ctx.arcTo(0, H, 0, 0, r);
    ctx.arcTo(0, 0, W, 0, r);
    ctx.closePath();
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.restore();
  }

  function drawDangerLine(ts) {
    var warn = state.dangerMs > 200;
    var y = dangerY;
    ctx.save();
    ctx.setLineDash([10, 9]);
    ctx.lineDashOffset = warn ? -((ts * 0.05) % 19) : 0;
    ctx.lineWidth = warn ? 3 : 2;
    ctx.strokeStyle = warn
      ? 'rgba(233,84,44,' + (0.55 + 0.35 * Math.abs(Math.sin(ts / 170))) + ')'
      : 'rgba(206,140,92,.38)';
    ctx.beginPath();
    ctx.moveTo(CONFIG.pad + 7, y);
    ctx.lineTo(W - CONFIG.pad - 7, y);
    ctx.stroke();
    ctx.restore();

    // 위험선 라벨
    ctx.save();
    ctx.font = '400 9.5px Jua, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var label = warn ? '위험선!' : '위험선';
    var tw = ctx.measureText(label).width + 12;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(W - CONFIG.pad - tw - 8, y - 8, tw, 16, 8);
    else ctx.rect(W - CONFIG.pad - tw - 8, y - 8, tw, 16);
    ctx.fillStyle = 'rgba(255,249,238,.92)';
    ctx.fill();
    ctx.fillStyle = warn ? 'rgba(233,84,44,.95)' : 'rgba(190,132,86,.78)';
    ctx.fillText(label, W - CONFIG.pad - tw / 2 - 8, y + 0.5);
    ctx.restore();
  }

  function drawBodies(ts) {
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      var r = b.circleRadius;
      var tier = b.plugin.tier;

      // 바닥 그림자
      ctx.save();
      ctx.fillStyle = 'rgba(150,92,40,.13)';
      ctx.beginPath();
      ctx.ellipse(b.position.x + r * 0.06, b.position.y + r * 0.62, r * 0.82, r * 0.26, 0, 0, TAU);
      ctx.fill();
      ctx.restore();

      // 생성 팝 애니메이션
      var age = clock - b.plugin.born;
      var pop = 1;
      if (age < 220) {
        var k = 1 - age / 220;
        pop = 1 + 0.22 * k * k;
      }
      window.SnackArt.drawSprite(ctx, tier, b.position.x, b.position.y, r * pop, b.angle);
    }
  }

  function drawAim(ts) {
    if (state.phase !== 'playing') return;
    if (state.pickMode) {
      // 원하는 간식 선택 모드: 각 간식 위 타겟 링 + 상단 안내 배지
      ctx.save();
      var pulse = 1 + Math.sin(ts / 140) * 0.08;
      for (var i = 0; i < bodies.length; i++) {
        var b = bodies[i];
        if (b.plugin.merged) continue;
        var br = radiusOf(b.plugin.tier);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(b.position.x, b.position.y, (br + 4) * pulse, 0, TAU);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(180, 83, 9, 0.92)';
      var bw = Math.min(W - 36, 260), bh = 32, bx = (W - bw) / 2, by = dropY - 14;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 16) : ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.fillStyle = '#FFFDF8';
      ctx.font = '700 13.5px Jua, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('😋 먹을 간식을 콕 터치하세요!', W / 2, by + bh / 2);
      ctx.restore();
      return;
    }
    var tier = state.currentTier;
    var r = radiusOf(tier);
    var x = Math.min(Math.max(state.aimX, CONFIG.pad + r + 1), W - CONFIG.pad - r - 1);
    var ready = clock >= state.canDropAt;

    // 낙하 가이드
    ctx.save();
    ctx.setLineDash([7, 8]);
    ctx.lineDashOffset = -((ts * 0.06) % 15);
    ctx.lineWidth = 2;
    ctx.strokeStyle = state.aiming ? 'rgba(224,112,43,.75)' : 'rgba(224,112,43,.30)';
    ctx.beginPath();
    ctx.moveTo(x, dropY + r + 6);
    ctx.lineTo(x, H - CONFIG.pad - 10);
    ctx.stroke();
    ctx.restore();

    // 대기 중인 간식
    ctx.save();
    ctx.globalAlpha = ready ? 1 : 0.45;
    ctx.fillStyle = 'rgba(150,92,40,.10)';
    ctx.beginPath();
    ctx.ellipse(x, dropY + r * 0.9, r * 0.72, r * 0.2, 0, 0, TAU);
    ctx.fill();
    window.SnackArt.drawSprite(ctx, tier, x, dropY, r, Math.sin(ts / 620) * 0.045);
    ctx.restore();

    // 쿨타임 링
    if (!ready) {
      var left = Math.max(0, state.canDropAt - clock) / CONFIG.dropCooldown;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, dropY, r + 7, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - left));
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawParticles() {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var k = 1 - p.t / p.life;
      ctx.save();
      ctx.globalAlpha = Math.max(0, k);
      ctx.fillStyle = p.color;
      if (p.star) {
        drawStar(ctx, p.x, p.y, p.size, p.size * 0.4, 4, p.t / 200);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * k, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawUtensil(kind, fx, fy, alpha) {
    var img = window.SnackArt && window.SnackArt.hand ? window.SnackArt.hand(kind) : null;
    if (!img) return;
    var size = Math.min(W * 0.56, 220);
    // 각 일러스트에서 음식에 닿는 끝점 비율 (chopsticks 끝 / fork 날 / 엄지·검지 사이)
    var ax = 0.11, ay = 0.19;
    if (kind === 'fork') { ax = 0.17; ay = 0.11; }
    else if (kind === 'hand') { ax = 0.21; ay = 0.27; }

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha === undefined ? 1 : alpha));
    ctx.drawImage(img, fx - ax * size, fy - ay * size, size, size);
    ctx.restore();
  }

  function drawEater(ts) {
    if (!eaterAnim) return;
    var e = eaterAnim;
    var p = Math.min(1, e.t / e.dur);

    var centerX = W * 0.5;
    var centerY = H * 0.40;
    var mouthX = centerX;
    var mouthY = centerY + 22;

    // 배경 살짝 어둡게 해서 먹방 장면에 집중
    var dimAlpha = p < 0.14 ? (p / 0.14) * 0.28 : (p > 0.86 ? ((1 - p) / 0.14) * 0.28 : 0.28);
    ctx.save();
    ctx.fillStyle = 'rgba(42, 22, 8, ' + dimAlpha.toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // 1) 정면 사람 캐릭터 등장/씹기/퇴장
    var charOffsetY = 0;
    var charAlpha = 1;
    var wobbleX = 0, wobbleRot = 0, scale = 1;
    if (p < 0.16) {
      var kIn = 1 - Math.pow(1 - p / 0.16, 2.2);
      charOffsetY = (1 - kIn) * 140;
      charAlpha = kIn;
    } else if (p >= 0.54 && p < 0.86) {
      var kChew = (p - 0.54) / 0.32;
      wobbleX = Math.sin(kChew * Math.PI * 6) * 3;
      wobbleRot = Math.sin(kChew * Math.PI * 4) * 0.035;
      scale = 1 + Math.abs(Math.sin(kChew * Math.PI * 3)) * 0.045;
    } else if (p >= 0.86) {
      var kOut = (p - 0.86) / 0.14;
      charOffsetY = kOut * kOut * 140;
      charAlpha = 1 - kOut;
    }

    var chewing = p >= 0.54;
    var img = window.SnackArt && window.SnackArt.eater ? window.SnackArt.eater(chewing) : null;
    var charSize = Math.min(W * 0.62, 240);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, charAlpha));
    ctx.translate(centerX + wobbleX, centerY + charOffsetY);
    ctx.rotate(wobbleRot);
    ctx.scale(scale, scale);
    if (img) {
      ctx.drawImage(img, -charSize / 2, -charSize / 2, charSize, charSize);
    }
    ctx.restore();

    // 2) 캐릭터 자기 손이 뻗어 나와 음식을 집어서 입으로 가져가는 연출
    if (p < 0.18) {
      // 손이 화면 아래쪽(몸통 방향)에서 음식 위치(tx, ty)로 뻗어나옴
      var kr = 1 - Math.pow(1 - p / 0.18, 2.0);
      var startHandX = W * 0.72;
      var startHandY = H * 0.92;
      var hx = startHandX + (e.tx - startHandX) * kr;
      var hy = startHandY + (e.ty - startHandY) * kr;
      var fr0 = Math.min(34, Math.max(22, e.r * 0.72));
      (window.SnackArt.drawBite || window.SnackArt.drawSprite)(ctx, e.tier, e.tx, e.ty, fr0, 0);
      drawUtensil(e.utensil, hx, hy, Math.min(1, kr * 1.4));
    } else if (p < 0.54) {
      // 음식을 딱 집은 채로 입 위치(mouthX, mouthY)까지 쏙 이동
      var kf = (p - 0.18) / 0.36;
      var ease = 1 - Math.pow(1 - kf, 2.0);
      var fx = e.tx + (mouthX - e.tx) * ease;
      var fy = e.ty + (mouthY - e.ty) * ease - Math.sin(ease * Math.PI) * 44;
      var fScale = 1 - ease * 0.38;
      var fr = Math.min(34, Math.max(22, e.r * 0.72)) * fScale;

      (window.SnackArt.drawBite || window.SnackArt.drawSprite)(ctx, e.tier, fx, fy, fr, ease * 0.2);
      drawUtensil(e.utensil, fx, fy, 1);
    } else if (p < 0.66) {
      // 입에 넣은 뒤 손이 아래로 스르륵 내려감
      var kd = (p - 0.54) / 0.12;
      drawUtensil(e.utensil, mouthX + kd * 36, mouthY + kd * 110, 1 - kd);
    }
  }

  function drawStar(c, x, y, R, r, n, rot) {
    c.beginPath();
    for (var i = 0; i < n * 2; i++) {
      var rad = (i % 2 === 0) ? R : r;
      var a = rot + (i * Math.PI) / n;
      var px = x + Math.cos(a) * rad;
      var py = y + Math.sin(a) * rad;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
    c.fill();
  }

  function drawFloaters() {
    for (var i = 0; i < floaters.length; i++) {
      var f = floaters[i];
      var k = f.t / f.life;
      var alpha = k < 0.15 ? k / 0.15 : (k > 0.7 ? (1 - k) / 0.3 : 1);
      var scl = k < 0.15 ? 0.7 + 0.5 * (k / 0.15) : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.translate(f.x, f.y);
      ctx.scale(scl, scl);
      ctx.font = '400 ' + f.size + 'px Jua, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, f.size * 0.24);
      ctx.strokeStyle = 'rgba(255,252,244,.95)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
  }

  function drawDangerVignette(ts) {
    var a = 0.12 + 0.1 * Math.abs(Math.sin(ts / 220));
    var g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
    g.addColorStop(0, 'rgba(233,84,44,0)');
    g.addColorStop(1, 'rgba(233,84,44,' + a + ')');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  /* =======================================================================
   *  HUD
   * ===================================================================== */
  function updateHud(silent) {
    var txt = String(state.score);
    if (elScore.textContent !== txt) {
      elScore.textContent = txt;
      if (!silent) {
        elScore.classList.remove('pop');
        void elScore.offsetWidth;
        elScore.classList.add('pop');
      }
    }
    elBest.textContent = String(Math.max(state.best, state.score));
  }

  function drawHudArt() {
    drawFit(nextCanvas, state.nextTier, 26);
    elNextName.textContent = SNACKS[state.nextTier].name;
  }

  function drawFit(cv, tier, cssSize) {
    var d = Math.min(2.5, window.devicePixelRatio || 1) * 2;
    var px = Math.round(cssSize * d);
    if (cv.width !== px) { cv.width = px; cv.height = px; }
    var c = cv.getContext('2d');
    c.clearRect(0, 0, px, px);
    c.drawImage(window.SnackArt.sprite(tier), 0, 0, px, px);
  }

  /* =======================================================================
   *  입력
   * ===================================================================== */
  function isOverlayOpen() {
    var rank = document.getElementById('rankScreen');
    var bScreen = document.getElementById('battleScreen');
    var bResult = document.getElementById('battleResult');
    return !overScreen.classList.contains('hidden') ||
      !dexScreen.classList.contains('hidden') ||
      (!!rank && !rank.classList.contains('hidden')) ||
      (!!bScreen && !bScreen.classList.contains('hidden')) ||
      (!!bResult && !bResult.classList.contains('hidden'));
  }

  function aimFromEvent(e) {
    var rect = canvas.getBoundingClientRect();
    state.aimX = (e.clientX - rect.left) * (W / rect.width);
  }

  canvas.addEventListener('pointerdown', function (e) {
    window.SFX.unlock();
    if (state.phase !== 'playing' || isOverlayOpen()) return;
    if (state.pickMode) {
      var rect = canvas.getBoundingClientRect();
      var px = (e.clientX - rect.left) * (W / rect.width);
      var py = (e.clientY - rect.top) * (H / rect.height);
      var hit = findPickedBody(px, py);
      if (hit) {
        triggerEater(hit);
      } else {
        toast('먹을 간식을 정확히 눌러주세요!', 1200);
      }
      e.preventDefault();
      return;
    }
    state.aiming = true;
    aimFromEvent(e);
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  }, { passive: false });

  canvas.addEventListener('pointermove', function (e) {
    if (!state.aiming) return;
    aimFromEvent(e);
    e.preventDefault();
  }, { passive: false });

  canvas.addEventListener('pointerup', function (e) {
    if (!state.aiming) return;
    state.aiming = false;
    aimFromEvent(e);
    dropCurrent();
    e.preventDefault();
  }, { passive: false });

  canvas.addEventListener('pointercancel', function () { state.aiming = false; });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('touchstart', function (e) { window.SFX.unlock(); }, { passive: true });

  document.addEventListener('keydown', function (e) {
    if (state.phase !== 'playing' || isOverlayOpen()) return;
    var stepPx = W * 0.06;
    if (e.key === 'ArrowLeft') { state.aimX = Math.max(CONFIG.pad, state.aimX - stepPx); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { state.aimX = Math.min(W - CONFIG.pad, state.aimX + stepPx); e.preventDefault(); }
    else if (e.key === ' ' || e.key === 'Enter') { dropCurrent(); e.preventDefault(); }
  });

  /* =======================================================================
   *  UI 연결
   * ===================================================================== */
  $('btnStart').addEventListener('click', startGame);
  $('btnAgain').addEventListener('click', startGame);
  if ($('btnQuit')) {
    $('btnQuit').addEventListener('click', function () {
      window.SFX.click();
      clearDangerSound();
      overScreen.classList.add('hidden');
      startScreen.classList.remove('hidden');
      state.phase = 'start';
      state.pickMode = false;
      eaterAnim = null;
      syncNickField();
    });
  }

  $('btnRestart').addEventListener('click', function () {
    window.SFX.click();
    if (battleCtx) { toast('배틀 중에는 다시 시작할 수 없어요', 1400); return; }
    if (window.KSnackRank && window.KSnackRank.isOpen()) window.KSnackRank.close();
    if (state.phase === 'playing') { startGame(); toast('새로 시작!'); }
    else { startGame(); }
  });

  soundBtn.addEventListener('click', function () {
    var muted = !window.SFX.isMuted();
    window.SFX.setMuted(muted);
    lsSet(LS.muted, muted ? '1' : '0');
    soundBtn.classList.toggle('is-muted', muted);
    soundBtn.setAttribute('aria-label', muted ? '소리 켜기' : '소리 끄기');
    if (!muted) window.SFX.click();
    toast(muted ? '소리를 껐어요' : '소리를 켰어요', 1200);
  });

  $('btnDex').addEventListener('click', openDex);
  $('btnDexClose').addEventListener('click', closeDex);

  bombBtn.addEventListener('click', useBomb);
  shakeBtn.addEventListener('click', useShake);
  if (pickBtn) pickBtn.addEventListener('click', usePick);

  $('btnSaveCard').addEventListener('click', saveResultCard);
  $('btnShare').addEventListener('click', copyChallenge);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { lastTs = 0; acc = 0; }
  });

  /* =======================================================================
   *  도감
   * ===================================================================== */
  var dexBuilt = false;

  function buildDex() {
    if (dexBuilt) return;
    var grid = $('dexGrid');
    for (var i = 0; i < SNACKS.length; i++) {
      var item = document.createElement('div');
      item.className = 'dex-item';
      item.dataset.tier = String(i);

      var no = document.createElement('span');
      no.className = 'dex-no';
      no.textContent = String(i + 1);

      var found = document.createElement('span');
      found.className = 'dex-found hidden';
      found.textContent = '발견';

      var cv = document.createElement('canvas');
      cv.width = 128; cv.height = 128;
      cv.setAttribute('aria-hidden', 'true');
      var c = cv.getContext('2d');
      c.drawImage(window.SnackArt.sprite(i), 0, 0, 128, 128);

      var name = document.createElement('b');
      name.textContent = SNACKS[i].name;

      var pt = document.createElement('small');
      pt.textContent = i === 0 ? '기본 간식' : '+' + SNACKS[i].points + '점';

      item.appendChild(no);
      item.appendChild(found);
      item.appendChild(cv);
      item.appendChild(name);
      item.appendChild(pt);
      grid.appendChild(item);
    }
    dexBuilt = true;
  }

  function refreshDex() {
    var items = $('dexGrid').children;
    for (var i = 0; i < items.length; i++) {
      var got = !!state.seen[i];
      items[i].classList.toggle('is-locked', !got);
      items[i].querySelector('.dex-found').classList.toggle('hidden', !got);
    }
  }

  function openDex() {
    if (window.KSnackRank && window.KSnackRank.isOpen()) window.KSnackRank.close();
    window.SFX.click();
    buildDex();
    refreshDex();
    dexScreen.classList.remove('hidden');
  }
  function closeDex() {
    window.SFX.click();
    dexScreen.classList.add('hidden');
  }

  /* =======================================================================
   *  게임 오버 화면
   * ===================================================================== */
  function showOverScreen() {
    if (state.phase !== 'over') return;
    $('finalScore').textContent = String(state.score);
    $('finalTier').textContent = SNACKS[state.bestTier].name;
    $('recordBadge').classList.toggle('hidden', !state.record);

    var art = $('overArt');
    art.width = 92; art.height = 92;
    var c = art.getContext('2d');
    c.clearRect(0, 0, 92, 92);
    c.drawImage(window.SnackArt.sprite(state.bestTier), 2, 2, 88, 88);

    overScreen.classList.remove('hidden');

    // 실시간 순위표: 닉네임 입력·등록 UI 준비 (js/rank.js)
    if (window.KSnackRank && window.KSnackRank.onGameOver) {
      window.KSnackRank.onGameOver(state.score, state.bestTier);
    }
  }

  /* 일러스트 11장이 모두 준비되면 콜백 (최대 12초) */
  function whenArtReady(fn) {
    var tries = 0;
    (function tick() {
      if (window.SnackArt && window.SnackArt.ready() >= 11) { fn(); return; }
      if (++tries > 60) return;
      setTimeout(tick, 200);
    })();
  }

  function drawStartArt() {
    var cv = $('startArt');
    var w = 440, h = 400;
    if (cv.width !== w) { cv.width = w; cv.height = h; }
    var c = cv.getContext('2d');
    c.clearRect(0, 0, w, h);

    // 반짝 배경
    var rand = mulberry(7);
    for (var i = 0; i < 26; i++) {
      var x = rand() * w, y = rand() * h;
      var r = 1.5 + rand() * 3;
      c.fillStyle = 'rgba(240,180,110,' + (0.16 + rand() * 0.3) + ')';
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    }

    var sp10 = window.SnackArt.sprite(10);
    var sp2 = window.SnackArt.sprite(2);
    var sp1 = window.SnackArt.sprite(0);
    var sp8 = window.SnackArt.sprite(8);

    c.drawImage(sp2, 18, 250, 116, 116);
    c.drawImage(sp1, 316, 224, 96, 96);
    c.drawImage(sp8, 26, 60, 104, 104);
    c.drawImage(sp10, 96, 26, 250, 250);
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

  /* =======================================================================
   *  결과 카드 이미지
   * ===================================================================== */
  function shareUrl() {
    if (SHARE_URL) return SHARE_URL;
    return (location.origin + location.pathname).replace(/index\.html$/, '');
  }

  function drawResultCard() {
    var CW = 720, CH = 1080;
    var c = document.createElement('canvas');
    c.width = CW;
    c.height = CH;
    var g = c.getContext('2d');

    var bg = g.createLinearGradient(0, 0, 0, CH);
    bg.addColorStop(0, '#FFF9EE');
    bg.addColorStop(0.55, '#FFE9CB');
    bg.addColorStop(1, '#FFD7A9');
    g.fillStyle = bg;
    g.fillRect(0, 0, CW, CH);

    // 장식 점
    var rand = mulberry(19);
    for (var i = 0; i < 40; i++) {
      var x = rand() * CW, y = rand() * CH;
      g.fillStyle = 'rgba(236,170,105,' + (0.10 + rand() * 0.16) + ')';
      g.beginPath();
      g.arc(x, y, 2 + rand() * 6, 0, TAU);
      g.fill();
    }

    // 상단 라벨
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,.85)';
    roundRect(g, CW / 2 - 108, 52, 216, 40, 20);
    g.fill();
    g.strokeStyle = 'rgba(240,190,140,.9)';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = '#B98A5A';
    g.font = '400 19px Jua, sans-serif';
    g.fillText('K-SNACK MERGE', CW / 2, 79);

    // 제목
    g.fillStyle = '#4E3018';
    g.font = '400 74px Jua, sans-serif';
    g.fillText('야식 대통합!', CW / 2, 176);
    g.fillStyle = '#E0702B';
    g.font = '400 30px Jua, sans-serif';
    g.fillText('K - 간 식  합 치 기', CW / 2, 222);

    // 점수 패널
    g.save();
    g.shadowColor = 'rgba(170,110,50,.22)';
    g.shadowBlur = 30;
    g.shadowOffsetY = 12;
    g.fillStyle = '#FFFDF8';
    roundRect(g, 60, 262, 600, 332, 40);
    g.fill();
    g.restore();
    g.strokeStyle = '#FFE0BB';
    g.lineWidth = 3;
    roundRect(g, 60, 262, 600, 332, 40);
    g.stroke();

    g.fillStyle = '#B98A5A';
    g.font = '400 24px Jua, sans-serif';
    g.fillText('최 종  점 수', CW / 2, 318);

    g.fillStyle = '#E8701F';
    g.font = '400 132px Jua, sans-serif';
    g.fillText(String(state.score), CW / 2 - 14, 442);
    var sw = g.measureText(String(state.score)).width;
    g.fillStyle = '#7A5539';
    g.font = '400 34px Jua, sans-serif';
    g.fillText('점', CW / 2 + sw / 2 + 18, 440);

    // 최고 기록 배지
    if (state.record) {
      g.fillStyle = '#FFE9A3';
      roundRect(g, CW / 2 - 96, 486, 192, 46, 23);
      g.fill();
      g.strokeStyle = '#E8BE4A';
      g.lineWidth = 2.5;
      g.stroke();
      g.fillStyle = '#A4700A';
      g.font = '400 24px Jua, sans-serif';
      g.fillText('신기록 달성!', CW / 2, 519);
    } else {
      g.fillStyle = '#B98A5A';
      g.font = '400 22px Jua, sans-serif';
      g.fillText('내 최고 기록 ' + state.best + '점', CW / 2, 519);
    }

    // 최고 간식
    g.fillStyle = '#B98A5A';
    g.font = '400 23px Jua, sans-serif';
    g.fillText('도 달 한  최 고  간 식', CW / 2, 648);

    var sprite = window.SnackArt.sprite(state.bestTier);
    g.drawImage(sprite, CW / 2 - 180, 668, 180, 180);

    g.textAlign = 'left';
    g.fillStyle = '#4E3018';
    g.font = '400 44px Jua, sans-serif';
    g.fillText(SNACKS[state.bestTier].name, CW / 2 + 22, 736);
    g.fillStyle = '#A98565';
    g.font = '400 21px Jua, sans-serif';
    g.fillText((state.bestTier + 1) + '단계 · 11단계 중', CW / 2 + 22, 772);
    g.fillText('콤보 최고 ' + Math.max(1, state.maxCombo) + '연쇄', CW / 2 + 22, 806);

    // 구분선
    g.strokeStyle = 'rgba(214,160,110,.45)';
    g.lineWidth = 2;
    g.setLineDash([8, 8]);
    g.beginPath();
    g.moveTo(90, 886);
    g.lineTo(CW - 90, 886);
    g.stroke();
    g.setLineDash([]);

    // 하단
    g.textAlign = 'center';
    g.fillStyle = '#7A5539';
    g.font = '400 26px Jua, sans-serif';
    g.fillText('나도 도전해볼래?', CW / 2, 934);
    g.fillStyle = '#E8701F';
    g.font = '400 25px Jua, sans-serif';
    g.fillText(shareUrl().replace(/^https?:\/\//, ''), CW / 2, 974);
    g.fillStyle = 'rgba(150,112,78,.75)';
    g.font = '400 17px Jua, sans-serif';
    g.fillText('무료 웹게임 · 설치 없이 바로 시작', CW / 2, 1016);

    // 모서리 간식 장식
    g.globalAlpha = 0.9;
    g.drawImage(window.SnackArt.sprite(0), 24, 962, 74, 74);
    g.drawImage(window.SnackArt.sprite(4), CW - 106, 946, 84, 84);
    g.globalAlpha = 1;

    return c;
  }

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

  function saveResultCard() {
    window.SFX.click();
    var finish = function () {
      try {
        var c = drawResultCard();
        c.toBlob(function (blob) {
          if (!blob) { toast('이미지를 만들지 못했어요'); return; }
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = 'k-snack-merge-' + state.score + '점.png';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
          toast('결과 카드를 저장했어요!');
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

  function copyChallenge() {
    window.SFX.click();
    var tierName = SNACKS[state.bestTier].name;
    var text = '야식 대통합! K-간식 합치기에서 ' + state.score + '점, 최고 간식 "' + tierName + '"!\n' +
      '너도 도전해봐 🍗 ' + shareUrl();

    var done = function () { toast('도전 링크를 복사했어요!'); };
    var fail = function () { toast('복사가 안 되면 주소를 길게 눌러 복사해주세요'); };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () {
        legacyCopy(text) ? done() : fail();
      });
    } else {
      legacyCopy(text) ? done() : fail();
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

  var toastTimer = null;
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, ms || 1800);
  }

  /* =======================================================================
   *  광고 슬롯
   * ===================================================================== */
  function mountAd(el, cfg) {
    if (!el) return;
    if (!AD_CONFIG.enabled || !cfg || cfg.enabled === false) {
      el.style.display = 'none';
      return;
    }
    el.innerHTML = '';
    if (cfg.html) {
      el.innerHTML = cfg.html;   // 애드센스/애드핏 스크립트 삽입 지점
      return;
    }
    var tag = document.createElement('span');
    tag.className = 'ad-tag';
    tag.textContent = 'AD';
    var sponsor = document.createElement('span');
    sponsor.className = 'ad-sponsor';
    sponsor.textContent = cfg.sponsor || '스폰서';
    var text = document.createElement('span');
    text.className = 'ad-text';
    text.textContent = cfg.text || '';
    el.appendChild(tag);
    el.appendChild(sponsor);
    el.appendChild(text);
  }

  function mountAds() {
    mountAd($('adBottom'), AD_CONFIG.bottomBanner);
    mountAd($('adOver'), AD_CONFIG.gameOver);
  }

  /* =======================================================================
   *  메인 루프
   * ===================================================================== */
  function stepPhysics(dt) {
    acc += dt;
    var steps = 0;
    while (acc >= 16.6667 && steps < 4) {
      Engine.update(engine, 16.6667);
      acc -= 16.6667;
      steps++;
      flushMerges();
    }
    if (steps >= 4) acc = 0;
  }

  function loop(ts) {
    requestAnimationFrame(loop);
    if (!lastTs) lastTs = ts;
    var dt = Math.min(64, ts - lastTs);
    lastTs = ts;
    clock = ts;

    if (state.phase === 'playing' && !isOverlayOpen()) stepPhysics(dt);

    // 1:1 배틀: 제한시간 종료 판정
    if (battleCtx && !battleCtx.ended && battleCtx.dur > 0 && state.phase === 'playing') {
      if (Date.now() >= battleCtx.endAt) endGame('time');
    }

    updateEffects(dt);
    updateDanger(dt);
    render(ts);
  }

  /* =======================================================================
   *  초기화
   * ===================================================================== */
  function init() {
    loadProfile();
    initNickField();
    resize();
    mountAds();
    updateItems();
    updateHud(true);
    state.currentTier = pickDropTier();
    state.nextTier = pickDropTier();
    drawHudArt();
    drawStartArt();
    // 일러스트는 비동기로 도착한다. 늦게 오면 처음 그린 폴백을 실제 야식 그림으로 다시 그린다.
    whenArtReady(function () {
      drawHudArt();
      drawStartArt();
      if (state.phase === 'over') showOverScreen();
    });

    if ('ResizeObserver' in window) {
      var ro = new ResizeObserver(function () { resize(); });
      ro.observe(stage);
    }
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });

    // PWA (버전 쿼리로 예전 캐시를 확실히 교체)
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js?v=13', { updateViaCache: 'none' }).then(function (reg) {
          if (reg && reg.update) reg.update().catch(function () {});
          window.__KSNACK_SW = reg;
        }).catch(function () {});
      });
      // 앱으로 돌아올 때마다 새 버전이 있는지 확인
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) return;
        var reg = window.__KSNACK_SW;
        if (reg && reg.update) reg.update().catch(function () {});
      });
    }

    requestAnimationFrame(loop);
  }

  /* 디버그/테스트 훅 */
  window.KSNACK_GAME_BUILD = 'v13';
  window.__KSNACK = {
    state: state,
    toast: toast,
    dropAt: function (tier, x) { return dropTier(tier, x); },
    start: startGame,
    end: endGame,
    startBattle: startBattle,
    stopBattle: stopBattle,
    toStart: toStart,
    battleInfo: battleInfo,
    count: function () { return bodies.length; },
    dangerSound: function () { return dangerSoundLv; },
    tiers: function () { return bodies.map(function (b) { return b.plugin.tier; }); },
    inspect: function () {
      return bodies.map(function (b) {
        return {
          tier: b.plugin.tier, x: b.position.x, y: b.position.y, r: b.circleRadius || 0,
          speed: Math.sqrt(b.velocity.x * b.velocity.x + b.velocity.y * b.velocity.y),
          sleeping: !!b.isSleeping
        };
      });
    },
    wallsInfo: function () {
      return walls.map(function (w) {
        return { friction: w.friction, frictionStatic: w.frictionStatic, y: w.position.y };
      });
    },
    size: function () { return { w: W, h: H, dangerY: dangerY, scale: scale }; }
  };

  init();
})();
