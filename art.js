/*!
 * 야식 대통합! K-간식 합치기 — snack art (v12)
 * v12: 손으로 그린 듯한 고퀄 2D 야식 일러스트 11종(assets/snack_0.webp ~ snack_10.webp)을 사용.
 *  - 이미지는 256×256 WebP, 투명 배경, 실루엣이 충돌 원(2r)의 94.5%를 채우도록 미리 맞춰져 있다.
 *  - 아직 로드되지 않았거나 네트워크에서 실패하면 같은 색감의 둥근 폴백을 그려 게임이 끊기지 않게 한다.
 */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;
  var SPR = 256;          // 스프라이트 해상도 (이미지 원본과 동일)
  var BUILD = '17';       // 자산 캐시 버스팅 (?v=17)
  var BASE = 'assets/snack_';

  var SNACKS = [
    { key: 'quail',     name: '메추리알',       tag: '반숙 한 알',       r: 13,  color: '#EBDCC4', points: 0 },
    { key: 'cheeseball',name: '치즈볼',         tag: '쭉 늘어나는 치즈', r: 17,  color: '#F2A93B', points: 0 },
    { key: 'gunmandu',  name: '군만두',         tag: '바삭 노릇노릇',    r: 22,  color: '#E0A24E', points: 10 },
    { key: 'jumeokbap', name: '주먹밥',         tag: '김가루 솔솔',      r: 28,  color: '#F3EFE3', points: 20 },
    { key: 'eomuk',     name: '어묵꼬치',       tag: '국물 한 모금',     r: 35,  color: '#E9C98D', points: 35 },
    { key: 'ramyeon',   name: '양은냄비 라면',  tag: '양은냄비의 정석',  r: 42,  color: '#F0B33C', points: 55 },
    { key: 'tteokbokki',name: '떡볶이',         tag: '매콤 달콤',        r: 50,  color: '#D8321F', points: 85 },
    { key: 'pajeon',    name: '해물파전',       tag: '파가 가득',        r: 59,  color: '#E8B64C', points: 130 },
    { key: 'pizza',     name: '페퍼로니 피자',  tag: '치즈 한 판',       r: 68,  color: '#D8452C', points: 200 },
    { key: 'jokbal',    name: '족발·보쌈',      tag: '윤기 좔좔',        r: 78,  color: '#8E4A2A', points: 300 },
    { key: 'king',      name: '황금 왕통닭',    tag: '전설의 야식',      r: 88,  color: '#F2C14E', points: 450 }
  ];

  /* ---------- 이미지 프리로드 ---------- */
  var IMG = new Array(SNACKS.length);
  var OK = new Array(SNACKS.length);
  var readyCount = 0;
  var fbCache = {};

  function srcFor(tier) {
    return BASE + tier + '.webp?v=' + BUILD;
  }

  function preload() {
    for (var i = 0; i < SNACKS.length; i++) {
      OK[i] = false;
      (function (tier) {
        var im = new Image();
        im.decoding = 'async';
        im.onload = function () {
          OK[tier] = true;
          IMG[tier] = im;
          readyCount++;
        };
        im.onerror = function () {
          OK[tier] = false;
        };
        im.src = srcFor(tier);
      })(i);
    }
  }

  /* ---------- 폴백 (이미지 로딩 전/실패 시) ---------- */
  function fallback(tier) {
    if (fbCache[tier]) return fbCache[tier];
    var c = document.createElement('canvas');
    c.width = SPR; c.height = SPR;
    var x = c.getContext('2d');
    x.translate(SPR / 2, SPR / 2);
    var r = SPR / 2 * 0.92;
    var col = SNACKS[tier].color || '#E9B368';

    x.beginPath(); x.arc(0, 0, r, 0, TAU);
    x.fillStyle = col; x.fill();

    var g = x.createRadialGradient(-r * 0.34, -r * 0.4, r * 0.08, 0, 0, r * 1.05);
    g.addColorStop(0, 'rgba(255,255,255,.62)');
    g.addColorStop(0.55, 'rgba(255,255,255,.05)');
    g.addColorStop(1, 'rgba(120,66,24,.16)');
    x.beginPath(); x.arc(0, 0, r, 0, TAU);
    x.fillStyle = g; x.fill();

    x.lineJoin = 'round';
    x.lineWidth = Math.max(5, r * 0.07);
    x.strokeStyle = 'rgba(96,56,24,.55)';
    x.beginPath(); x.arc(0, 0, r - x.lineWidth / 2, 0, TAU); x.stroke();

    fbCache[tier] = c;
    return c;
  }

  /* ---------- 그리기 ---------- */
  function sprite(tier) {
    return OK[tier] ? IMG[tier] : fallback(tier);
  }

  function drawSprite(ctx, tier, x, y, r, angle) {
    var sp = sprite(tier);
    ctx.save();
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    ctx.drawImage(sp, -r, -r, r * 2, r * 2);
    ctx.restore();
  }

  /* 작은 캔버스에 간식 하나 그리기 (도감/미리보기/결과 카드) */
  function paint(canvas, tier, cssSize) {
    var size = cssSize || canvas.clientWidth || canvas.width;
    var dpr = Math.min(3, (global.devicePixelRatio || 1));
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    if (canvas.style) { canvas.style.width = size + 'px'; canvas.style.height = size + 'px'; }
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(sprite(tier), 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  var EATER = { open: null, chew: null, openOk: false, chewOk: false, hands: {}, bites: {} };
  (function loadEater() {
    var im1 = new Image();
    im1.onload = function () { EATER.openOk = true; };
    im1.src = 'assets/eater_open.webp?v=' + BUILD;
    EATER.open = im1;
    var im2 = new Image();
    im2.onload = function () { EATER.chewOk = true; };
    im2.src = 'assets/eater_chew.webp?v=' + BUILD;
    EATER.chew = im2;
    ['chopsticks', 'fork', 'grip'].forEach(function (k) {
      var h = new Image();
      h.onload = function () { EATER.hands[k + '_ok'] = true; };
      h.src = 'assets/hand_' + k + '.webp?v=' + BUILD;
      EATER.hands[k] = h;
    });
    [5, 6, 7, 8, 9, 10].forEach(function (t) {
      var b = new Image();
      b.onload = function () { EATER.bites[t + '_ok'] = true; };
      b.src = 'assets/bite_' + t + '.webp?v=' + BUILD;
      EATER.bites[t] = b;
    });
  })();

  function eater(chewing) {
    if (chewing && EATER.chewOk) return EATER.chew;
    if (!chewing && EATER.openOk) return EATER.open;
    return null;
  }

  function hand(kind) {
    var k = kind === 'hand' ? 'grip' : kind;
    return EATER.hands[k + '_ok'] ? EATER.hands[k] : null;
  }

  function drawBite(ctx, tier, x, y, r, angle) {
    var sp = EATER.bites[tier + '_ok'] ? EATER.bites[tier] : sprite(tier);
    ctx.save();
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    ctx.drawImage(sp, -r, -r, r * 2, r * 2);
    ctx.restore();
  }

  preload();

  global.SNACKS = SNACKS;
  global.SnackArt = {
    SNACKS: SNACKS,
    sprite: sprite,
    drawSprite: drawSprite,
    drawBite: drawBite,
    eater: eater,
    hand: hand,
    paint: paint,
    ready: function () { return readyCount; },
    srcFor: srcFor,
    SIZE: SPR / 2
  };
})(window);
