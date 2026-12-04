/*!
 * 야식 대통합! K-간식 합치기 — snack art
 * 11단계 K-간식 캐릭터를 Canvas 벡터로 직접 그려 스프라이트로 캐시합니다.
 * (시스템 이모지에 의존하지 않아 기기·OS에서 동일하게 보입니다)
 */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;
  var UNIT = 100;   // 그림 좌표계의 반지름
  var SPR = 384;    // 스프라이트 해상도

  var SNACKS = [
    { key: 'candy',    name: '별사탕',        tag: '톡톡 튀는 첫 맛',  r: 14,  color: '#FF8FB8', points: 0 },
    { key: 'gyeongdan',name: '경단',          tag: '쫀득 고소 한 입',  r: 19,  color: '#E7CFA8', points: 0 },
    { key: 'bungeo',   name: '미니붕어빵',    tag: '겨울 간식 입문',   r: 25,  color: '#F0B45C', points: 10 },
    { key: 'mandu',    name: '군만두',        tag: '바삭바삭',         r: 32,  color: '#E9B368', points: 20 },
    { key: 'hotteok',  name: '호떡',          tag: '꿀이 흐르는',      r: 40,  color: '#C98A4B', points: 35 },
    { key: 'eomuk',    name: '어묵꼬치',      tag: '국물 한 모금',     r: 49,  color: '#EBCB92', points: 55 },
    { key: 'tteok',    name: '떡볶이',        tag: '매콤 달콤',        r: 59,  color: '#D2452F', points: 85 },
    { key: 'hotdog',   name: '핫도그',        tag: '줄 서는 맛',       r: 70,  color: '#C2573C', points: 130 },
    { key: 'gimbap',   name: '김밥',          tag: '한 줄의 행복',     r: 82,  color: '#2C3A25', points: 200 },
    { key: 'chicken',  name: '후라이드 치킨', tag: '바삭한 축제',      r: 96,  color: '#D99A3E', points: 300 },
    { key: 'king',     name: '황금 왕통닭',   tag: '전설의 야식',      r: 112, color: '#F2C14E', points: 450 }
  ];

  /* ---------- 작은 유틸 ---------- */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function circ(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); }
  function el(ctx, x, y, rx, ry, rot) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, TAU); }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function starPath(ctx, cx, cy, R, r, n, rot) {
    ctx.beginPath();
    for (var i = 0; i < n * 2; i++) {
      var rad = (i % 2 === 0) ? R : r;
      var a = rot + i * Math.PI / n;
      var x = cx + Math.cos(a) * rad;
      var y = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  function vignette(ctx, r, color, alpha) {
    var g = ctx.createRadialGradient(-r * 0.3, -r * 0.36, r * 0.2, 0, 0, r * 1.12);
    g.addColorStop(0, 'rgba(255,255,255,' + alpha + ')');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; circ(ctx, 0, 0, r); ctx.fill();
  }
  function gloss(ctx, r, from, to, w) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = w || 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r, from, to);
    ctx.stroke();
    ctx.restore();
  }

  /* ---------- 표정 ---------- */
  function face(ctx, cx, cy, o) {
    o = o || {};
    var sc = o.scale || 1;
    var ink = o.ink || '#4A3122';
    var eyeDX = (o.eyeDX || 16) * sc;
    var eyeRX = (o.eyeRX || 6.2) * sc;
    var eyeRY = (o.eyeRY || 7.2) * sc;

    // 볼터치
    ctx.save();
    ctx.globalAlpha = (o.blushAlpha == null ? 0.42 : o.blushAlpha);
    ctx.fillStyle = o.blush || '#FF8F95';
    el(ctx, cx - eyeDX - 10 * sc, cy + 12 * sc, 8.6 * sc, 4.8 * sc); ctx.fill();
    el(ctx, cx + eyeDX + 10 * sc, cy + 12 * sc, 8.6 * sc, 4.8 * sc); ctx.fill();
    ctx.restore();

    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineCap = 'round';

    if (o.eyes === 'happy') {
      ctx.lineWidth = 3.6 * sc;
      for (var s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.arc(cx + s * eyeDX, cy + 2.4 * sc, 6.4 * sc, Math.PI * 1.12, Math.PI * 1.88);
        ctx.stroke();
      }
    } else if (o.eyes === 'closed') {
      ctx.lineWidth = 3.4 * sc;
      for (var s2 = -1; s2 <= 1; s2 += 2) {
        ctx.beginPath();
        ctx.moveTo(cx + s2 * eyeDX - 5.4 * sc, cy);
        ctx.quadraticCurveTo(cx + s2 * eyeDX, cy + 4.6 * sc, cx + s2 * eyeDX + 5.4 * sc, cy);
        ctx.stroke();
      }
    } else if (o.eyes === 'sparkle') {
      for (var s3 = -1; s3 <= 1; s3 += 2) {
        starPath(ctx, cx + s3 * eyeDX, cy, 8 * sc, 3.4 * sc, 4, -Math.PI / 2);
        ctx.fillStyle = '#fff8d8'; ctx.fill();
        ctx.lineWidth = 1.8 * sc; ctx.strokeStyle = '#c99a2e'; ctx.stroke();
      }
    } else {
      for (var s4 = -1; s4 <= 1; s4 += 2) {
        el(ctx, cx + s4 * eyeDX, cy, eyeRX, eyeRY);
        ctx.fillStyle = ink; ctx.fill();
        ctx.save();
        ctx.fillStyle = '#fff';
        el(ctx, cx + s4 * eyeDX - eyeRX * 0.34, cy - eyeRY * 0.38, eyeRX * 0.38, eyeRY * 0.36);
        ctx.fill();
        ctx.restore();
      }
    }

    // 눈썹
    if (o.brow) {
      ctx.lineWidth = 3 * sc;
      for (var s5 = -1; s5 <= 1; s5 += 2) {
        ctx.beginPath();
        ctx.moveTo(cx + s5 * eyeDX - 6 * sc, cy - 13 * sc);
        ctx.quadraticCurveTo(cx + s5 * eyeDX, cy - 17 * sc, cx + s5 * eyeDX + 7 * sc, cy - 12 * sc);
        ctx.stroke();
      }
    }

    // 입
    if (o.mouth === 'w') {
      ctx.lineWidth = 3 * sc;
      ctx.beginPath();
      ctx.moveTo(cx - 7.5 * sc, cy + 16 * sc);
      ctx.quadraticCurveTo(cx - 3.8 * sc, cy + 20.5 * sc, cx, cy + 16 * sc);
      ctx.quadraticCurveTo(cx + 3.8 * sc, cy + 20.5 * sc, cx + 7.5 * sc, cy + 16 * sc);
      ctx.stroke();
    } else if (o.mouth === 'open') {
      ctx.beginPath();
      ctx.ellipse(cx, cy + 17 * sc, 5.6 * sc, 6.8 * sc, 0, 0, TAU);
      ctx.fillStyle = '#7B2E2E'; ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, cy + 20 * sc, 3.8 * sc, 2.8 * sc, 0, 0, TAU);
      ctx.fillStyle = '#FF7B8A'; ctx.fill();
    } else if (o.mouth === 'smirk') {
      ctx.lineWidth = 3 * sc;
      ctx.beginPath();
      ctx.moveTo(cx - 5 * sc, cy + 16 * sc);
      ctx.quadraticCurveTo(cx + 3.5 * sc, cy + 20 * sc, cx + 8.5 * sc, cy + 12.5 * sc);
      ctx.stroke();
    } else if (o.mouth === 'flat') {
      ctx.lineWidth = 2.8 * sc;
      ctx.beginPath();
      ctx.moveTo(cx - 5.5 * sc, cy + 17 * sc);
      ctx.lineTo(cx + 5.5 * sc, cy + 17 * sc);
      ctx.stroke();
    } else {
      ctx.lineWidth = 3 * sc;
      ctx.beginPath();
      ctx.arc(cx, cy + 13 * sc, 6 * sc, 0.22 * Math.PI, 0.78 * Math.PI);
      ctx.stroke();
    }
  }

  /* 공통: 고소한 표면 점묘 */
  function speckles(ctx, seed, count, radius, colorA, colorB, minR, maxR) {
    var rand = rng(seed);
    for (var i = 0; i < count; i++) {
      var a = rand() * TAU;
      var d = Math.sqrt(rand()) * radius * 0.82;
      var x = Math.cos(a) * d;
      var y = Math.sin(a) * d;
      var r = minR + rand() * (maxR - minR);
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.62, a, 0, TAU);
      ctx.fillStyle = (i % 3 === 0) ? colorB : colorA;
      ctx.fill();
    }
  }

  /* ---------- 1. 별사탕 ---------- */
  function drawCandy(ctx) {
    var R = 97;
    var g = ctx.createRadialGradient(-26, -30, 8, 0, 0, R * 1.05);
    g.addColorStop(0, '#FFE6F1');
    g.addColorStop(0.45, '#FF9DBF');
    g.addColorStop(1, '#E8558C');
    starPath(ctx, 0, 2, R, R * 0.47, 5, -Math.PI / 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#C93C72';
    ctx.stroke();

    ctx.save();
    starPath(ctx, 0, 2, R, R * 0.47, 5, -Math.PI / 2);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,247,251,.85)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 8, R * 0.52, -0.2, 1.15); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 8, R * 0.52, Math.PI - 0.2, Math.PI + 1.15); ctx.stroke();
    var rand = rng(11);
    var cols = ['#FFF3A8', '#9BE7FF', '#C9FFD6', '#FFFFFF'];
    for (var i = 0; i < 10; i++) {
      var a = rand() * TAU;
      var d = rand() * R * 0.62;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * d, Math.sin(a) * d + 6, 4.6, 2.4, a, 0, TAU);
      ctx.fillStyle = cols[i % 4];
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 4, R * 0.7, -2.35, -1.7); ctx.stroke();
    ctx.restore();

    face(ctx, 0, 24, { scale: 0.95, eyeDX: 16, mouth: 'smile', blush: '#FF6F9C' });
  }

  /* ---------- 2. 경단 ---------- */
  function drawGyeongdan(ctx) {
    var R = 97;
    var g = ctx.createRadialGradient(-30, -34, 10, 0, 0, R * 1.1);
    g.addColorStop(0, '#FFFDF6');
    g.addColorStop(0.55, '#F7E8CF');
    g.addColorStop(1, '#DCBE96');
    circ(ctx, 0, 0, R);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#C5A274';
    ctx.stroke();

    ctx.save();
    circ(ctx, 0, 0, R - 2);
    ctx.clip();

    // 콩고물 코팅 (위쪽에 은은하게)
    var bean = ctx.createRadialGradient(-34, -48, 4, -28, -44, 62);
    bean.addColorStop(0, 'rgba(216,178,112,.75)');
    bean.addColorStop(0.6, 'rgba(216,178,112,.42)');
    bean.addColorStop(1, 'rgba(216,178,112,0)');
    ctx.fillStyle = bean;
    el(ctx, -28, -44, 58, 44, -0.4);
    ctx.fill();

    var rand = rng(23);
    for (var i = 0; i < 42; i++) {
      var a = rand() * TAU;
      var d = Math.sqrt(rand()) * R * 0.88;
      var top = Math.sin(a) < -0.1;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * d, Math.sin(a) * d, 1.6 + rand() * 1.8, 1.2 + rand() * 1.2, a, 0, TAU);
      ctx.fillStyle = top ? 'rgba(255,250,235,.95)' : 'rgba(188,158,110,.6)';
      ctx.fill();
    }
    ctx.globalAlpha = 0.3;
    speckles(ctx, 77, 34, R * 0.94, '#FBF3E2', '#8E6A3C', 1.4, 2.6);
    ctx.globalAlpha = 1;
    ctx.restore();

    gloss(ctx, R * 0.74, -2.35, -1.75, 8);
    face(ctx, 0, 12, { scale: 0.92, mouth: 'w', blush: '#F3A99A' });
  }

  /* ---------- 3. 미니붕어빵 ---------- */
  function drawBungeo(ctx) {
    var g = ctx.createLinearGradient(-80, -70, 80, 70);
    g.addColorStop(0, '#FCD98E');
    g.addColorStop(0.45, '#EDB35C');
    g.addColorStop(1, '#BF7C2A');

    ctx.beginPath();
    ctx.moveTo(-48, -40);
    ctx.quadraticCurveTo(-78, -58, -94, -46);
    ctx.quadraticCurveTo(-78, -22, -74, -4);
    ctx.quadraticCurveTo(-78, 16, -94, 44);
    ctx.quadraticCurveTo(-78, 58, -48, 40);
    ctx.quadraticCurveTo(-10, 70, 44, 62);
    ctx.quadraticCurveTo(96, 52, 96, -2);
    ctx.quadraticCurveTo(96, -58, 42, -64);
    ctx.quadraticCurveTo(-8, -70, -48, -40);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#A86A24';
    ctx.stroke();

    ctx.save();
    ctx.clip();

    // 비늘
    ctx.strokeStyle = 'rgba(150,90,30,.26)';
    ctx.lineWidth = 3;
    for (var row = 0; row < 3; row++) {
      for (var col = 0; col < 4; col++) {
        var x = -40 + col * 26 + row * 9;
        var y = -34 + row * 30;
        ctx.beginPath();
        ctx.arc(x, y, 13, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      }
    }
    // 지느러미 결
    ctx.strokeStyle = 'rgba(120,68,20,.45)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-88, -34); ctx.quadraticCurveTo(-70, -20, -78, -6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-88, 34); ctx.quadraticCurveTo(-70, 20, -78, 6); ctx.stroke();

    // 노릇한 자국
    var rand = rng(31);
    for (var i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.ellipse(-50 + rand() * 120, -40 + rand() * 90, 10 + rand() * 9, 6 + rand() * 6, rand(), 0, TAU);
      ctx.fillStyle = 'rgba(150,88,26,.16)';
      ctx.fill();
    }
    // 꼬리 하이라이트
    ctx.strokeStyle = 'rgba(255,240,200,.5)';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(-92, -44); ctx.quadraticCurveTo(-78, -26, -74, -8); ctx.stroke();

    // 아가미
    ctx.strokeStyle = 'rgba(150,88,26,.5)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(56, 0, 30, -1.15, 1.15); ctx.stroke();
    ctx.restore();

    // 윤기
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = '#FFF3D0';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(14, 6, 64, -2.5, -1.95); ctx.stroke();
    ctx.restore();

    face(ctx, 12, 8, { scale: 0.9, mouth: 'smile', blush: '#F08A6A' });
  }

  /* ---------- 4. 군만두 ---------- */
  function drawMandu(ctx) {
    var g = ctx.createLinearGradient(0, -50, 0, 90);
    g.addColorStop(0, '#FDE9BE');
    g.addColorStop(0.42, '#F1C57C');
    g.addColorStop(0.8, '#D79A47');
    g.addColorStop(1, '#B0732A');

    ctx.beginPath();
    ctx.moveTo(-90, 0);
    ctx.bezierCurveTo(-88, 60, -48, 88, 0, 88);
    ctx.bezierCurveTo(48, 88, 88, 60, 90, 0);
    ctx.quadraticCurveTo(86, -30, 60, -38);
    ctx.quadraticCurveTo(46, -52, 30, -40);
    ctx.quadraticCurveTo(8, -56, -14, -42);
    ctx.quadraticCurveTo(-40, -54, -62, -32);
    ctx.quadraticCurveTo(-82, -22, -90, 0);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#A86A24';
    ctx.stroke();

    ctx.save();
    ctx.clip();

    // 군만두 특유의 접힌 윗단 (도톰한 주름 띠)
    ctx.strokeStyle = 'rgba(255,246,214,.65)';
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-78, -12);
    ctx.quadraticCurveTo(-20, -42, 36, -36);
    ctx.quadraticCurveTo(60, -32, 80, -10);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(150,88,26,.42)';
    ctx.lineWidth = 3.2;
    var pleats = [-62, -30, 4, 36, 62];
    for (var i = 0; i < pleats.length; i++) {
      ctx.beginPath();
      ctx.moveTo(pleats[i], -26 + Math.abs(i - 2) * 4);
      ctx.quadraticCurveTo(pleats[i] + 5, -14, pleats[i] - 1, -4);
      ctx.stroke();
    }
    // 바삭하게 튀긴 아랫면
    ctx.fillStyle = 'rgba(150,86,20,.18)';
    el(ctx, 0, 74, 62, 16);
    ctx.fill();

    // 튀긴 자국
    var rand = rng(41);
    for (var j = 0; j < 9; j++) {
      ctx.beginPath();
      ctx.ellipse(-60 + rand() * 120, -14 + rand() * 88, 8 + rand() * 8, 5 + rand() * 5, rand() * 3, 0, TAU);
      ctx.fillStyle = 'rgba(146,84,22,.2)';
      ctx.fill();
    }
    // 바삭한 기포
    for (var k = 0; k < 12; k++) {
      ctx.beginPath();
      ctx.arc(-70 + rand() * 140, -8 + rand() * 84, 2 + rand() * 2.4, 0, TAU);
      ctx.fillStyle = 'rgba(255,244,214,.5)';
      ctx.fill();
    }
    ctx.restore();

    gloss(ctx, 70, -2.5, -1.85, 7);
    face(ctx, 0, 34, { scale: 0.94, mouth: 'smile', blush: '#EE8C63' });
  }

  /* ---------- 5. 호떡 ---------- */
  function drawHotteok(ctx) {
    var R = 98;
    var g = ctx.createRadialGradient(-26, -34, 12, 0, 0, R * 1.12);
    g.addColorStop(0, '#FFDCA0');
    g.addColorStop(0.4, '#E9B063');
    g.addColorStop(0.75, '#B3762F');
    g.addColorStop(1, '#8A5320');
    el(ctx, 0, 2, R, R * 0.96);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#7A4418';
    ctx.stroke();

    ctx.save();
    el(ctx, 0, 2, R - 2, R * 0.96 - 2);
    ctx.clip();

    // 테두리 바삭한 띠
    ctx.strokeStyle = 'rgba(255,232,178,.5)';
    ctx.lineWidth = 10;
    el(ctx, 0, 2, R - 8, R * 0.96 - 8);
    ctx.stroke();

    // 노릇노릇 자국
    var rand = rng(53);
    for (var i = 0; i < 7; i++) {
      var a = rand() * TAU;
      var d = rand() * R * 0.78;
      var pr = 12 + rand() * 20;
      var gg = ctx.createRadialGradient(Math.cos(a) * d, Math.sin(a) * d, 1, Math.cos(a) * d, Math.sin(a) * d, pr);
      gg.addColorStop(0, 'rgba(112,58,16,.4)');
      gg.addColorStop(1, 'rgba(112,58,16,0)');
      ctx.fillStyle = gg;
      circ(ctx, Math.cos(a) * d, Math.sin(a) * d, pr);
      ctx.fill();
    }

    // 갈라져 꿀이 보이는 틈
    ctx.beginPath();
    ctx.moveTo(-58, -6);
    ctx.quadraticCurveTo(-38, -22, -12, -16);
    ctx.quadraticCurveTo(12, -28, 34, -14);
    ctx.quadraticCurveTo(44, -2, 28, 4);
    ctx.quadraticCurveTo(4, 12, -18, 6);
    ctx.quadraticCurveTo(-48, 6, -58, -6);
    ctx.closePath();
    ctx.fillStyle = '#4A2306';
    ctx.fill();
    ctx.strokeStyle = '#311603';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 녹아내린 꿀 (틈 안쪽에 얇게)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-58, -6);
    ctx.quadraticCurveTo(-38, -22, -12, -16);
    ctx.quadraticCurveTo(12, -28, 34, -14);
    ctx.quadraticCurveTo(44, -2, 28, 4);
    ctx.quadraticCurveTo(4, 12, -18, 6);
    ctx.quadraticCurveTo(-48, 6, -58, -6);
    ctx.closePath();
    ctx.clip();
    var honey = ctx.createLinearGradient(-40, -20, 30, -6);
    honey.addColorStop(0, '#D98A12');
    honey.addColorStop(0.55, '#A85C05');
    honey.addColorStop(1, '#7C3C02');
    ctx.fillStyle = honey;
    el(ctx, -6, -12, 30, 9, -0.08);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,238,190,.8)';
    el(ctx, -18, -16, 13, 3, -0.12);
    ctx.fill();
    ctx.restore();

    // 꿀 방울 (오른쪽 아래로 흐르는)
    ctx.fillStyle = '#F2AE24';
    ctx.beginPath();
    ctx.moveTo(48, 40);
    ctx.quadraticCurveTo(60, 54, 51, 66);
    ctx.quadraticCurveTo(41, 64, 41, 50);
    ctx.quadraticCurveTo(41, 43, 48, 40);
    ctx.fill();
    ctx.strokeStyle = '#C98A0F';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,250,214,.85)';
    el(ctx, 45, 51, 3.2, 4.8, 0.2);
    ctx.fill();

    speckles(ctx, 59, 14, R * 0.86, '#5C3A18', '#FFF1CE', 2.4, 3.8);
    ctx.restore();

    gloss(ctx, R * 0.78, -2.4, -1.9, 8);
    face(ctx, 0, 26, { scale: 0.98, mouth: 'smile', blush: '#E9855B' });
  }

  /* ---------- 6. 어묵꼬치 ---------- */
  function drawEomuk(ctx) {
    ctx.save();
    ctx.rotate(-0.36);

    // 꼬치
    var wood = ctx.createLinearGradient(0, -6, 0, 6);
    wood.addColorStop(0, '#F4DDB6');
    wood.addColorStop(0.5, '#DDB884');
    wood.addColorStop(1, '#B78B54');
    rr(ctx, -104, -5, 208, 10, 5);
    ctx.fillStyle = wood;
    ctx.fill();
    ctx.strokeStyle = '#A97C44';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    function sheet(cx) {
      ctx.beginPath();
      ctx.moveTo(cx - 22, -46);
      ctx.quadraticCurveTo(cx - 27, -20, cx - 21, 3);
      ctx.quadraticCurveTo(cx - 26, 26, cx - 19, 47);
      ctx.quadraticCurveTo(cx, 52, cx + 19, 47);
      ctx.quadraticCurveTo(cx + 26, 24, cx + 21, 2);
      ctx.quadraticCurveTo(cx + 27, -22, cx + 22, -46);
      ctx.quadraticCurveTo(cx, -51, cx - 22, -46);
      ctx.closePath();
      var g = ctx.createLinearGradient(cx, -46, cx, 47);
      g.addColorStop(0, '#FFF3D3');
      g.addColorStop(0.55, '#F0D49D');
      g.addColorStop(1, '#D8AB63');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 3.4;
      ctx.strokeStyle = '#B4863F';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 접힌 결
      ctx.strokeStyle = 'rgba(158,113,50,.35)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx - 14, -30); ctx.quadraticCurveTo(cx + 2, -14, cx - 6, 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + 13, 10); ctx.quadraticCurveTo(cx + 2, 26, cx + 9, 40); ctx.stroke();

      // 노릇한 테두리
      ctx.strokeStyle = 'rgba(150,98,36,.5)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx - 22, -46);
      ctx.quadraticCurveTo(cx, -51, cx + 22, -46);
      ctx.stroke();
    }
    sheet(-48);
    sheet(2);
    sheet(52);

    // 윤기
    ctx.strokeStyle = 'rgba(255,252,232,.7)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-36, -34); ctx.quadraticCurveTo(-32, -18, -36, -2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(14, 4); ctx.quadraticCurveTo(18, 18, 14, 32); ctx.stroke();

    ctx.restore();

    face(ctx, 2, 10, { scale: 0.62, eyeDX: 15, mouth: 'smile', blush: '#E79A72', eyeRY: 7.4 });
  }

  /* ---------- 7. 떡볶이 ---------- */
  function drawTteok(ctx) {
    var R = 96;
    var sauce = ctx.createRadialGradient(-22, -26, 10, 0, 0, R * 1.06);
    sauce.addColorStop(0, '#E85B3F');
    sauce.addColorStop(0.6, '#C3351F');
    sauce.addColorStop(1, '#8E1F10');
    circ(ctx, 0, 0, R);
    ctx.fillStyle = sauce;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#781609';
    ctx.stroke();

    ctx.save();
    circ(ctx, 0, 0, R - 2);
    ctx.clip();

    // 소스 윤기
    ctx.strokeStyle = 'rgba(255,180,140,.35)';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, R * 0.74, -2.5, -2.0); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, R * 0.74, -1.0, -0.7); ctx.stroke();

    // 어묵 (평평한 삼각)
    ctx.beginPath();
    ctx.moveTo(-64, -18);
    ctx.quadraticCurveTo(-34, -32, -6, -20);
    ctx.quadraticCurveTo(-26, 8, -50, 16);
    ctx.quadraticCurveTo(-62, 2, -64, -18);
    ctx.closePath();
    ctx.fillStyle = '#EFCF95';
    ctx.fill();
    ctx.strokeStyle = '#B98A46';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(160,110,44,.4)';
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-50, -22); ctx.quadraticCurveTo(-42, -6, -50, 8); ctx.stroke();

    function riceCake(cx, cy, len, wid, ang, cutEnd) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      var g = ctx.createLinearGradient(0, -wid / 2, 0, wid / 2);
      g.addColorStop(0, '#FFF3E6');
      g.addColorStop(0.28, '#F7B79A');
      g.addColorStop(0.62, '#DE6E4E');
      g.addColorStop(1, '#B03A22');
      rr(ctx, -len / 2, -wid / 2, len, wid, wid / 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,26,12,.5)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      // 쫀득한 윤기
      ctx.save();
      rr(ctx, -len / 2, -wid / 2, len, wid, wid / 2);
      ctx.clip();
      ctx.fillStyle = 'rgba(255,250,244,.85)';
      rr(ctx, -len / 2 + 5, -wid / 2 + 4, len - 18, wid * 0.24, wid * 0.12);
      ctx.fill();
      ctx.restore();
      // 자른 단면(하얀 떡)
      ctx.beginPath();
      ctx.ellipse(len / 2 - 1, 0, wid * 0.19, wid * 0.42, 0, 0, TAU);
      ctx.fillStyle = '#FFF8F0';
      ctx.fill();
      ctx.strokeStyle = 'rgba(150,80,60,.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.restore();
    }

    // 반쪽 삶은 달걀
    ctx.beginPath();
    ctx.ellipse(-52, 30, 21, 17, -0.25, 0, TAU);
    ctx.fillStyle = '#FFFDF4'; ctx.fill();
    ctx.strokeStyle = '#D9CBB4'; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-52, 30, 9.5, 8, -0.25, 0, TAU);
    ctx.fillStyle = '#F6C93F'; ctx.fill();
    ctx.strokeStyle = '#D3A11E'; ctx.lineWidth = 1.6; ctx.stroke();

    riceCake(-18, -42, 62, 30, -0.42, false);
    riceCake(34, -20, 58, 28, 0.75, true);
    riceCake(4, 42, 80, 40, 0.03, false);

    // 파 & 깨
    var rand = rng(67);
    for (var i = 0; i < 7; i++) {
      var x = -62 + rand() * 124;
      var y = -56 + rand() * 118;
      ctx.beginPath();
      ctx.ellipse(x, y, 5.4, 2.6, rand() * TAU, 0, TAU);
      ctx.fillStyle = i % 2 ? '#7FC24A' : '#5FA834';
      ctx.fill();
    }
    for (var j = 0; j < 10; j++) {
      ctx.beginPath();
      ctx.ellipse(-60 + rand() * 120, -60 + rand() * 120, 2.2, 1.4, rand() * TAU, 0, TAU);
      ctx.fillStyle = '#FFF0D2';
      ctx.fill();
    }
    ctx.restore();

    face(ctx, 2, 40, { scale: 0.72, eyeDX: 15, mouth: 'smile', blush: '#FF9B7D', blushAlpha: 0.5 });
  }

  /* ---------- 8. 핫도그 ---------- */
  function drawHotdog(ctx) {
    ctx.save();
    ctx.rotate(-0.12);

    // 빵
    var bun = ctx.createLinearGradient(0, -66, 0, 66);
    bun.addColorStop(0, '#FAD49A');
    bun.addColorStop(0.5, '#EFC076');
    bun.addColorStop(1, '#CE9443');
    el(ctx, 0, 0, 94, 64);
    ctx.fillStyle = bun;
    ctx.fill();
    ctx.strokeStyle = '#A9712E';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // 참깨
    var rand = rng(83);
    for (var i = 0; i < 14; i++) {
      var a = rand() * TAU;
      var d = 0.55 + rand() * 0.42;
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * 92 * d, Math.sin(a) * 62 * d, 3.4, 1.9, a, 0, TAU);
      ctx.fillStyle = '#FFF6E2';
      ctx.fill();
    }

    // 빵 틈
    rr(ctx, -88, -34, 176, 68, 34);
    ctx.fillStyle = '#E0AC60';
    ctx.fill();

    // 소시지
    var sau = ctx.createLinearGradient(0, -28, 0, 28);
    sau.addColorStop(0, '#C96246');
    sau.addColorStop(0.45, '#B2453A');
    sau.addColorStop(1, '#84291F');
    rr(ctx, -86, -28, 172, 56, 28);
    ctx.fillStyle = sau;
    ctx.fill();
    ctx.strokeStyle = '#661B13';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.save();
    rr(ctx, -86, -28, 172, 56, 28);
    ctx.clip();
    // 굽힌 자국
    ctx.strokeStyle = 'rgba(90,26,18,.35)';
    ctx.lineWidth = 5;
    for (var k = -60; k <= 60; k += 30) {
      ctx.beginPath();
      ctx.moveTo(k - 6, -30);
      ctx.quadraticCurveTo(k + 6, 0, k - 6, 30);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,180,150,.28)';
    rr(ctx, -80, -24, 160, 9, 5);
    ctx.fill();
    ctx.restore();

    // 케첩 지그재그
    ctx.strokeStyle = '#D62A2A';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-74, -6);
    for (var z = 0; z < 6; z++) {
      ctx.lineTo(-74 + (z + 0.5) * 24, (z % 2 === 0) ? 12 : -14);
    }
    ctx.stroke();

    // 머스터드
    ctx.strokeStyle = '#F5C22B';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(-76, 8);
    for (var m = 0; m < 6; m++) {
      ctx.lineTo(-76 + (m + 0.5) * 24, (m % 2 === 0) ? -8 : 14);
    }
    ctx.stroke();

    // 빵 하이라이트
    ctx.strokeStyle = 'rgba(255,244,214,.65)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 74, -2.45, -2.0); ctx.stroke();

    ctx.restore();

    face(ctx, 0, 2, { scale: 0.86, ink: '#3A1A12', mouth: 'smile', blush: '#FF8A6B', blushAlpha: 0.4 });
  }

  /* ---------- 9. 김밥 ---------- */
  function drawGimbap(ctx) {
    var R = 96;
    circ(ctx, 0, 0, R);
    var nori = ctx.createRadialGradient(-28, -32, 10, 0, 0, R * 1.1);
    nori.addColorStop(0, '#3E5233');
    nori.addColorStop(0.65, '#26341F');
    nori.addColorStop(1, '#16200F');
    ctx.fillStyle = nori;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#101A0A';
    ctx.stroke();

    // 김 하이라이트
    ctx.strokeStyle = 'rgba(150,190,130,.35)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, R - 8, -2.45, -1.95); ctx.stroke();

    // 밥
    circ(ctx, 0, 0, R - 11);
    var rice = ctx.createRadialGradient(-20, -24, 8, 0, 0, R);
    rice.addColorStop(0, '#FFFDF6');
    rice.addColorStop(0.75, '#F8F2E2');
    rice.addColorStop(1, '#E6DCC6');
    ctx.fillStyle = rice;
    ctx.fill();

    ctx.save();
    circ(ctx, 0, 0, R - 13);
    ctx.clip();
    speckles(ctx, 97, 26, R - 14, 'rgba(255,255,255,.9)', 'rgba(214,200,174,.7)', 1.8, 3.2);

    // 속재료 (한데 모여 있는 단면)
    ctx.save();
    ctx.translate(0, -16);
    ctx.scale(1.22, 1.22);

    // 시금치
    ctx.beginPath();
    ctx.ellipse(-26, 12, 17, 10, -0.5, 0, TAU);
    ctx.fillStyle = '#4E9A3A'; ctx.fill();
    ctx.strokeStyle = '#2F6B22'; ctx.lineWidth = 2; ctx.stroke();

    // 단무지
    rr(ctx, -34, -30, 30, 13, 6.5);
    ctx.fillStyle = '#F7DE6B'; ctx.fill();
    ctx.strokeStyle = '#C9A72B'; ctx.lineWidth = 2; ctx.stroke();

    // 당근
    ctx.save(); ctx.rotate(0.32);
    rr(ctx, -2, -34, 30, 12, 6);
    ctx.fillStyle = '#F08A33'; ctx.fill();
    ctx.strokeStyle = '#BC5F16'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();

    // 햄
    ctx.beginPath();
    ctx.ellipse(22, -12, 12, 9.5, 0.3, 0, TAU);
    ctx.fillStyle = '#F29AA0'; ctx.fill();
    ctx.strokeStyle = '#C7636C'; ctx.lineWidth = 2; ctx.stroke();

    // 우엉
    rr(ctx, 4, 2, 30, 10, 5);
    ctx.fillStyle = '#9A6234'; ctx.fill();
    ctx.strokeStyle = '#6E4322'; ctx.lineWidth = 2; ctx.stroke();

    // 계란
    rr(ctx, -18, -8, 26, 14, 7);
    ctx.fillStyle = '#FBE07A'; ctx.fill();
    ctx.strokeStyle = '#D9B83C'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    ctx.restore();

    // 단면 테두리 그림자
    ctx.strokeStyle = 'rgba(120,140,100,.28)';
    ctx.lineWidth = 3;
    circ(ctx, 0, 0, R - 13);
    ctx.stroke();

    face(ctx, 0, 46, { scale: 0.66, eyeDX: 17, mouth: 'smile', blush: '#F2A6A6', blushAlpha: 0.55 });
  }

  /* ---------- 10. 후라이드 치킨 ---------- */
  function blobPath(ctx, cx, cy, R, segments, amp, seed, rot) {
    var rand = rng(seed);
    var pts = [];
    for (var i = 0; i < segments; i++) {
      var a = rot + (i / segments) * TAU;
      var rr2 = R * (1 + ( rand() - 0.5) * 2 * amp);
      pts.push([cx + Math.cos(a) * rr2, cy + Math.sin(a) * rr2]);
    }
    function mid(p, q) { return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; }
    ctx.beginPath();
    var m0 = mid(pts[segments - 1], pts[0]);
    ctx.moveTo(m0[0], m0[1]);
    for (var j = 0; j < segments; j++) {
      var p = pts[j];
      var mm = mid(p, pts[(j + 1) % segments]);
      ctx.quadraticCurveTo(p[0], p[1], mm[0], mm[1]);
    }
    ctx.closePath();
  }

  function drawChicken(ctx) {
    // 뼈 (한 개의 도톰한 뼈대)
    ctx.save();
    var bone = ctx.createLinearGradient(-14, 40, 18, 96);
    bone.addColorStop(0, '#FFFCF0');
    bone.addColorStop(0.6, '#F3E8D0');
    bone.addColorStop(1, '#D2BE9A');
    rr(ctx, -9, 40, 18, 50, 9);
    ctx.fillStyle = bone;
    ctx.fill();
    ctx.strokeStyle = '#B9A483';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-7, 88, 9, 7, 0, 0, TAU);
    ctx.fillStyle = bone; ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(7, 88, 9, 7, 0, 0, TAU);
    ctx.fillStyle = bone; ctx.fill(); ctx.stroke();
    ctx.restore();

    // 튀김 살
    var g = ctx.createRadialGradient(-26, -34, 12, 0, -6, 96);
    g.addColorStop(0, '#FFE1A0');
    g.addColorStop(0.45, '#F0B85E');
    g.addColorStop(1, '#B06F1E');
    blobPath(ctx, 0, -14, 80, 16, 0.075, 101, 0.2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#9C6018';
    ctx.stroke();

    ctx.save();
    blobPath(ctx, 0, -14, 80, 16, 0.075, 101, 0.2);
    ctx.clip();

    // 바삭한 요철
    var rand = rng(113);
    for (var i = 0; i < 26; i++) {
      var x = -70 + rand() * 140;
      var y = -92 + rand() * 150;
      var r2 = 4 + rand() * 9;
      var gg = ctx.createRadialGradient(x, y, 1, x, y, r2);
      gg.addColorStop(0, 'rgba(255,226,160,.65)');
      gg.addColorStop(1, 'rgba(255,226,160,0)');
      ctx.fillStyle = gg;
      circ(ctx, x, y, r2);
      ctx.fill();
    }
    for (var j = 0; j < 22; j++) {
      var x2 = -70 + rand() * 140;
      var y2 = -92 + rand() * 150;
      ctx.beginPath();
      ctx.ellipse(x2, y2, 3 + rand() * 4.5, 2 + rand() * 3, rand() * TAU, 0, TAU);
      ctx.fillStyle = 'rgba(150,86,18,.3)';
      ctx.fill();
    }
    // 튀김옷 결
    ctx.strokeStyle = 'rgba(190,120,36,.32)';
    ctx.lineWidth = 3.4;
    for (var k = 0; k < 5; k++) {
      ctx.beginPath();
      ctx.arc(-30 + k * 16, -70 + k * 10, 16, 0.2, 1.5);
      ctx.stroke();
    }
    ctx.restore();

    gloss(ctx, 74, -2.4, -1.95, 8);
    face(ctx, 0, -16, { scale: 0.9, mouth: 'open', blush: '#E98B4B' });
  }

  /* ---------- 11. 황금 왕통닭 ---------- */
  function drawKing(ctx) {
    // 후광
    var halo = ctx.createRadialGradient(0, 4, 26, 0, 4, 96);
    halo.addColorStop(0, 'rgba(255,228,138,.5)');
    halo.addColorStop(0.62, 'rgba(255,206,84,.16)');
    halo.addColorStop(1, 'rgba(255,206,84,0)');
    ctx.fillStyle = halo;
    circ(ctx, 0, 4, 96);
    ctx.fill();

    // 꼬리살/날개
    var wing = ctx.createLinearGradient(0, 40, 0, 96);
    wing.addColorStop(0, '#F7C85C');
    wing.addColorStop(1, '#C08617');
    ctx.fillStyle = wing;
    ctx.strokeStyle = '#8E5E0C';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(-58, 58, 26, 18, -0.6, 0, TAU);
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(58, 58, 26, 18, 0.6, 0, TAU);
    ctx.fill(); ctx.stroke();

    // 몸통
    var g = ctx.createRadialGradient(-30, -36, 14, 0, 6, 96);
    g.addColorStop(0, '#FFF0BC');
    g.addColorStop(0.35, '#FFD465');
    g.addColorStop(0.72, '#E8A81F');
    g.addColorStop(1, '#A86E0E');
    blobPath(ctx, 0, 6, 82, 14, 0.035, 211, 0.5);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#8A5A0A';
    ctx.stroke();

    ctx.save();
    blobPath(ctx, 0, 6, 82, 14, 0.035, 211, 0.5);
    ctx.clip();
    // 윤기
    ctx.fillStyle = 'rgba(255,255,225,.4)';
    el(ctx, -26, -34, 42, 22, -0.4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,240,.75)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(6, 10, 68, -2.55, -2.05);
    ctx.stroke();
    // 금빛 반짝
    var rand = rng(307);
    for (var i = 0; i < 14; i++) {
      var a = rand() * TAU;
      var d = Math.sqrt(rand()) * 70;
      starPath(ctx, Math.cos(a) * d, 6 + Math.sin(a) * d, 4 + rand() * 3, 1.4, 4, rand());
      ctx.fillStyle = 'rgba(255,250,210,.85)';
      ctx.fill();
    }
    ctx.restore();

    // 다리 봉
    ctx.fillStyle = '#FFF8E4';
    ctx.strokeStyle = '#C9A44A';
    ctx.lineWidth = 3;
    rr(ctx, -46, 72, 16, 22, 8); ctx.fill(); ctx.stroke();
    rr(ctx, 30, 72, 16, 22, 8); ctx.fill(); ctx.stroke();

    // 왕관
    var crown = ctx.createLinearGradient(0, -100, 0, -66);
    crown.addColorStop(0, '#FFF4B8');
    crown.addColorStop(0.5, '#FFCF4A');
    crown.addColorStop(1, '#D8990F');
    ctx.beginPath();
    ctx.moveTo(-38, -66);
    ctx.lineTo(-42, -96);
    ctx.lineTo(-18, -78);
    ctx.lineTo(0, -102);
    ctx.lineTo(18, -78);
    ctx.lineTo(42, -96);
    ctx.lineTo(38, -66);
    ctx.quadraticCurveTo(0, -58, -38, -66);
    ctx.closePath();
    ctx.fillStyle = crown;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#9C6A08';
    ctx.stroke();
    // 보석
    ctx.fillStyle = '#E8455D';
    circ(ctx, 0, -76, 6.5); ctx.fill();
    ctx.fillStyle = '#5CC9E8';
    circ(ctx, -24, -74, 4.2); ctx.fill();
    circ(ctx, 24, -74, 4.2); ctx.fill();

    // 반짝이
    function spark(x, y, s) {
      starPath(ctx, x, y, s, s * 0.34, 4, -Math.PI / 2);
      ctx.fillStyle = '#FFF7CE';
      ctx.fill();
      ctx.strokeStyle = 'rgba(240,196,58,.9)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    spark(-76, -46, 13);
    spark(72, -34, 10);
    spark(64, 62, 8);
    spark(-66, 34, 7);

    face(ctx, 0, 8, { scale: 1.0, eyes: 'sparkle', brow: true, mouth: 'smirk', blush: '#F09A4C', blushAlpha: 0.5 });
  }

  var DRAW = [drawCandy, drawGyeongdan, drawBungeo, drawMandu, drawHotteok,
              drawEomuk, drawTteok, drawHotdog, drawGimbap, drawChicken, drawKing];

  /* ---------- 스프라이트 캐시 ---------- */
  var cache = {};

  function sprite(tier) {
    if (cache[tier]) return cache[tier];
    var c = document.createElement('canvas');
    c.width = SPR; c.height = SPR;
    var ctx = c.getContext('2d');
    ctx.translate(SPR / 2, SPR / 2);
    var s = (SPR / 2) / UNIT;
    ctx.scale(s, s);
    ctx.lineJoin = 'round';
    DRAW[tier](ctx);
    cache[tier] = c;
    return c;
  }

  /* v8: 물리 충돌 원(r)과 실제 그림 크기를 맞춘다.
   *  - 100단위 그림 상자에서 실제 그림이 차지하는 크기를 측정한 값(아래 주석)에 맞춰
   *    가로/세로 배율을 따로 준다. 충돌 원보다 그림이 작아 간식 사이가 떠 보이던 문제 보정.
   *  - 원형 간식(경단·호떡·떡볶이·김밥)은 이미 원에 꽉 차 있어 1.0 그대로.
   *  - 납작한 간식(붕어빵·만두·어묵꼬치·핫도그)은 세로로, 홀쭉한 간식(치킨·왕통닭)은 가로로
   *    키워 실루엣이 충돌 원에 닿게 한다. (최대 25% 이내 보정) */
  var VISUAL_FIT = [
    [1.05, 1.08],  // 0 별사탕      191x183
    [1.00, 1.00],  // 1 경단        198x198
    [1.02, 1.25],  // 2 미니붕어빵  195x133
    [1.08, 1.20],  // 3 군만두      185x161
    [1.00, 1.00],  // 4 호떡        199x193
    [1.01, 1.22],  // 5 어묵꼬치    197x141
    [1.00, 1.00],  // 6 떡볶이      197x196
    [1.04, 1.25],  // 7 핫도그      191x134
    [1.00, 1.00],  // 8 김밥        196x196
    [1.12, 1.00],  // 9 후라이드 치킨 162x194
    [1.10, 1.00]   // 10 황금 왕통닭 173x195
  ];

  function drawSprite(ctx, tier, x, y, r, angle) {
    var sp = sprite(tier);
    var f = VISUAL_FIT[tier] || [1, 1];
    ctx.save();
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    ctx.scale(f[0], f[1]);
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
    var sp = sprite(tier);
    var f = VISUAL_FIT[tier] || [1, 1];
    var dw = canvas.width * f[0], dh = canvas.height * f[1];
    ctx.drawImage(sp, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
    return canvas;
  }

  global.SNACKS = SNACKS;
  global.SnackArt = {
    SNACKS: SNACKS,
    sprite: sprite,
    drawSprite: drawSprite,
    paint: paint,
    SIZE: UNIT
  };
})(window);
