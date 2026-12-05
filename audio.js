/*!
 * 야식 대통합! — Web Audio 효과음 + 신디사이저 BGM (외부 오디오 파일 없이 합성)
 * v9: 첫 터치 이후 무한 루프 배경음 — 따뜻한 마림바/칼림바 톤 + 통통 튀는 베이스 + 가벼운 퍼커션
 * v11: 위험선에 가까워지면 긴장 모드 — 템포 112→145 BPM 가속, 두근두근 심박 + 팽팽한 스타카토
 */
(function (global) {
  'use strict';

  var ctx = null;
  var master = null;
  var comp = null;
  var sfxBus = null;
  var bgmBus = null;
  var bgmTone = null;
  var analyser = null;
  var noiseBuf = null;
  var muted = false;

  var MASTER_VOL = 0.5;      // 전체 볼륨
  var BGM_BASE = 0.36;       // BGM 버스 기본 게인(효과음보다 한 톤 낮게)
  var BGM_PLAY = 1.0;        // 게임 플레이 중
  var BGM_IDLE = 0.42;       // 시작·결과 화면(은은하게)
  var PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];

  function ensure() {
    if (muted) return false;
    if (!ctx) {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return false;
      try {
        ctx = new AC();

        // 마스터 → 리미터(컴프레서) → 스피커 : 겹치는 소리로 찢어지지 않게
        comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 10;
        comp.ratio.value = 3.5;
        comp.attack.value = 0.004;
        comp.release.value = 0.22;

        master = ctx.createGain();
        master.gain.value = MASTER_VOL;
        master.connect(comp);

        // 마지막 단 출력 레벨 측정용(소리에는 영향 없는 통과 노드)
        analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        comp.connect(analyser);
        analyser.connect(ctx.destination);

        // 효과음 버스
        sfxBus = ctx.createGain();
        sfxBus.gain.value = 1;
        sfxBus.connect(master);

        // BGM 버스: 고역만 살짝 눌러 따뜻하게 → 마스터
        bgmTone = ctx.createBiquadFilter();
        bgmTone.type = 'lowpass';
        bgmTone.frequency.value = 6200;
        bgmTone.Q.value = 0.4;
        bgmTone.connect(master);

        bgmBus = ctx.createGain();
        bgmBus.gain.value = 0;
        bgmBus.connect(bgmTone);
      } catch (e) {
        ctx = null;
        return false;
      }
    }
    if (ctx.state === 'suspended') {
      try { ctx.resume(); } catch (e) {}
    }
    return ctx.state !== 'closed';
  }

  function tone(freq, o) {
    if (!ensure()) return;
    o = o || {};
    var t0 = ctx.currentTime + (o.delay || 0);
    var dur = o.dur || 0.2;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.to) {
      try { osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + dur); } catch (e) {}
    }
    var peak = (o.gain == null ? 0.22 : o.gain);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (o.attack || 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(o.bus || sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.06);
  }

  function noise(o) {
    if (!ensure()) return;
    o = o || {};
    var dur = o.dur || 0.25;
    var t0 = ctx.currentTime + (o.delay || 0);
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var filter = ctx.createBiquadFilter();
    filter.type = o.filter || 'lowpass';
    filter.frequency.setValueAtTime(o.freq || 1400, t0);
    if (o.freqTo) {
      try { filter.frequency.exponentialRampToValueAtTime(o.freqTo, t0 + dur); } catch (e) {}
    }
    var g = ctx.createGain();
    g.gain.setValueAtTime(o.gain == null ? 0.2 : o.gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(o.bus || sfxBus);
    src.start(t0);
    src.stop(t0 + dur);
  }

  function note(semis) {
    return 523.25 * Math.pow(2, semis / 12);
  }

  /* =======================================================================
   *  BGM — 16마디(C–G–Am–F) 무한 루프 스케줄러
   *  · 마림바/칼림바 멜로디 + 통통 튀는 베이스 + 가벼운 셰이커/킥/클랩
   *  · lookahead 방식(25ms 타이머, 0.28s 미리 예약)으로 모바일에서도 끊김 없음
   * ===================================================================== */
  var BGM = (function () {
    var BPM = 112;
    var DANGER_BPM = 33;            // v11: 위험 모드에서 더해지는 BPM(최대 145)
    var LOOKAHEAD = 0.28;
    var TICK = 25;
    var TOTAL = 128;                // 16마디 × 8스텝
    var VOL_MEL = 0.20;
    var VOL_BASS = 0.30;

    // 마디별 화음 근음(MIDI) — C G Am F 진행
    var CH = [48, 43, 45, 41, 48, 43, 41, 43, 41, 43, 40, 45, 41, 43, 48, 43];

    // 멜로디: 마디당 8스텝(8분음표), null = 쉼
    var MEL = [
      [76, null, 79, null, 81, 79, 76, null],
      [74, null, 76, 79, 74, null, 71, null],
      [72, null, 76, 81, 79, 76, null, null],
      [69, null, 72, 76, 74, 72, null, null],
      [76, null, 79, 81, 79, 76, 72, null],
      [74, 76, 74, 71, 67, null, null, null],
      [69, 72, 76, 74, 72, 69, null, null],
      [67, 69, 71, 74, 79, null, null, null],
      [81, null, 79, 76, 72, null, 69, null],
      [71, null, 74, 79, 77, 76, 74, null],
      [76, null, 79, 83, 81, 79, null, null],
      [72, 76, 81, null, 79, 76, null, null],
      [81, 84, 81, 79, 76, null, 72, null],
      [74, 76, 77, 79, 83, null, 79, null],
      [76, 79, 84, null, 83, 79, 76, null],
      [74, null, 67, null, 71, 74, 79, null]
    ];

    var active = false;    // 스케줄러 구동 여부
    var wanted = false;    // 틀고 싶은 상태(음소거·백그라운드와 별개)
    var timer = null;
    var step = 0;
    var nextTime = 0;
    var level = BGM_IDLE;
    var notes = 0;
    var loops = 0;
    var danger = 0;         // v11: 위험 강도 0~1 (게임이 setDanger 로 조절)
    var bpm = BPM;          // 현재(부드럽게 보간되는) 템포
    var heartbeats = 0;     // 검증용 심박 펄스 횟수

    function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }
    function jit() { return (Math.random() - 0.5) * 0.012; }

    function noiseSrc() {
      if (!noiseBuf) {
        var len = Math.floor(ctx.sampleRate * 0.5);
        noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      var s = ctx.createBufferSource();
      s.buffer = noiseBuf;
      return s;
    }

    // 마림바/칼림바: 삼각파 본음 + 2배 사인 배음, 짧고 둥근 감쇠
    function mallet(f, t, dur, gain) {
      if (!ctx || !bgmBus) return;
      var o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, t);
      var h = ctx.createOscillator();
      h.type = 'sine';
      h.frequency.setValueAtTime(f * 2, t);
      var hg = ctx.createGain();
      hg.gain.setValueAtTime(0.16, t);
      hg.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(dur * 0.7, 0.16));
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.007);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      h.connect(hg);
      hg.connect(g);
      g.connect(bgmBus);
      o.start(t); o.stop(t + dur + 0.05);
      h.start(t); h.stop(t + dur + 0.05);
      notes++;
    }

    // 통통 튀는 베이스: 살짝 위에서 시작해 내려앉는 사인 + 삼각 배음
    function bass(f, t, dur, gain) {
      if (!ctx || !bgmBus) return;
      var o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f * 1.035, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
      var b = ctx.createOscillator();
      b.type = 'triangle';
      b.frequency.setValueAtTime(f * 2, t);
      var bg = ctx.createGain();
      bg.gain.setValueAtTime(0.16, t);
      bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      var lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(820, t);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(lp);
      b.connect(bg);
      bg.connect(lp);
      lp.connect(g);
      g.connect(bgmBus);
      o.start(t); o.stop(t + dur + 0.05);
      b.start(t); b.stop(t + 0.14);
      notes++;
    }

    function kick(t, gain) {
      if (!ctx || !bgmBus) return;
      var o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(118, t);
      o.frequency.exponentialRampToValueAtTime(46, t + 0.11);
      var g = ctx.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
      o.connect(g);
      g.connect(bgmBus);
      o.start(t); o.stop(t + 0.2);
    }

    function shaker(t, gain) {
      if (!ctx || !bgmBus) return;
      var s = noiseSrc();
      var hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(5400, t);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
      s.connect(hp);
      hp.connect(g);
      g.connect(bgmBus);
      s.start(t); s.stop(t + 0.07);
    }

    function clap(t, gain) {
      if (!ctx || !bgmBus) return;
      var s = noiseSrc();
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1700, t);
      bp.Q.value = 1.1;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      s.connect(bp);
      bp.connect(g);
      g.connect(bgmBus);
      s.start(t); s.stop(t + 0.12);
    }

    /* v11 — 긴장 장치: 낮게 울리는 심박(두근), 짧은 고음 틱톡, 반음 마찰 스탭 */
    function heartbeat(t, gain) {
      if (!ctx || !bgmBus) return;
      var o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(76, t);
      o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
      o.connect(g);
      g.connect(bgmBus);
      o.start(t); o.stop(t + 0.23);
      notes++;
      heartbeats++;
    }

    function tick(t, gain, f) {
      if (!ctx || !bgmBus) return;
      var o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(f, t);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      o.connect(g);
      g.connect(bgmBus);
      o.start(t); o.stop(t + 0.07);
    }

    function stab(f1, f2, t, gain) {
      if (!ctx || !bgmBus) return;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
      g.connect(bgmBus);
      [f1, f2].forEach(function (f) {
        var o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(f, t);
        o.connect(g);
        o.start(t); o.stop(t + 0.2);
      });
    }

    function scheduleStep(s, t0) {
      var bar = Math.floor(s / 8);
      var slot = s % 8;
      var dg = danger;                 // v11: 0(평소) ~ 1(위험선 바로 위)
      if (s === 0) loops++;

      // 멜로디(살짝 흔들리는 사람 손맛) — 위험할수록 짧고 팽팽한 스타카토
      var m = MEL[bar][slot];
      if (m != null) {
        var mdur = (slot === 0 ? 0.34 : 0.28) * (1 - 0.45 * dg);
        mallet(midi(m), t0 + jit(), mdur,
          VOL_MEL * (0.9 + Math.random() * 0.2) * (1 + 0.12 * dg));
      }

      // 베이스: 1·3박 근음, 사이사이 옥타브·5도로 통통 튀게
      var r = CH[bar];
      if (slot === 0) bass(midi(r), t0, 0.5, VOL_BASS);
      else if (slot === 3) bass(midi(r + 12), t0, 0.2, VOL_BASS * 0.55);
      else if (slot === 4) bass(midi(r), t0, 0.26, VOL_BASS * 0.75);
      else if (slot === 6) bass(midi(r + 7), t0, 0.2, VOL_BASS * 0.5);

      // 퍼커션
      if (slot === 0 || slot === 4) kick(t0, 0.19);
      if (slot === 2 || slot === 6) clap(t0, 0.045);
      shaker(t0, slot % 2 === 0 ? 0.030 : 0.017);

      // 4마디 끝에 작은 벨 장식
      if (slot === 7 && bar % 4 === 3) {
        mallet(midi(m != null ? m + 12 : 84), t0 + 0.05, 0.5, 0.06);
      }

      // v11 — 긴장 고조: 1·3박 두근두근 심박, 2·6스텝 틱톡, 마디 첫 박 반음 마찰 스탭
      if (dg > 0.02) {
        if (slot === 0 || slot === 4) {
          heartbeat(t0, 0.070 * dg + 0.018);
          heartbeat(t0 + (60 / bpm) * 0.62, 0.045 * dg + 0.010);
        }
        if (slot === 2 || slot === 6) {
          tick(t0, 0.016 * dg + 0.003, slot === 2 ? 1568 : 1760);
        }
        if (slot === 0) stab(midi(r + 6), midi(r + 7), t0, 0.024 * dg + 0.003);
      }
    }

    function pump() {
      if (!active || !ctx) return;
      try {
        var now = ctx.currentTime;
        // v11: 위험도에 따라 112 → 145 BPM 으로 부드럽게 빨라진다
        var bpmTarget = BPM + DANGER_BPM * danger;
        bpm += (bpmTarget - bpm) * 0.08;
        if (nextTime < now) nextTime = now + 0.06;
        while (nextTime < now + LOOKAHEAD) {
          scheduleStep(step, nextTime);
          step = (step + 1) % TOTAL;
          nextTime += 60 / bpm / 2;      // 8분음표 길이(초) — 템포 따라 변함
        }
      } catch (e) {}
    }

    function stopTimer() {
      active = false;
      if (timer) { clearInterval(timer); timer = null; }
    }

    function run() {
      if (timer) { clearInterval(timer); timer = null; }
      if (!ctx || ctx.state === 'closed') return;
      active = true;
      if (!nextTime || nextTime < ctx.currentTime) nextTime = ctx.currentTime + 0.08;
      timer = setInterval(pump, TICK);
      pump();
    }

    function targetGain() { return BGM_BASE * level; }

    function fade(sec) {
      if (!ctx || !bgmBus) return;
      var g = bgmBus.gain;
      var now = ctx.currentTime;
      var cur = g.value;
      try {
        g.cancelScheduledValues(now);
        g.setValueAtTime(cur, now);
        g.linearRampToValueAtTime(targetGain(), now + (sec || 0.8));
      } catch (e) {
        try { g.value = targetGain(); } catch (e2) {}
      }
    }

    return {
      start: function () {
        wanted = true;
        level = BGM_PLAY;
        if (!ensure() || !ctx) return;   // 음소거 중이면 보류 → 해제 때 재개
        if (!active) {
          step = 0;
          nextTime = ctx.currentTime + 0.1;
          run();
        }
        fade(1.1);
      },
      setLevel: function (lv) {
        level = Math.max(0, Math.min(1, lv));
        if (active) fade(0.9);
      },
      /* v11 — 위험 강도(0~1 또는 true/false). 게임의 위험선 판정이 호출한다. */
      setDanger: function (v) {
        danger = (typeof v === 'number') ? Math.max(0, Math.min(1, v)) : (v ? 1 : 0);
        if (!danger && !active) { bpm = BPM; }
        return danger;
      },
      duck: function () { this.setLevel(BGM_IDLE); },
      stop: function () {
        wanted = false;
        level = BGM_IDLE;
        if (ctx && bgmBus) {
          var now = ctx.currentTime;
          try {
            bgmBus.gain.cancelScheduledValues(now);
            bgmBus.gain.setValueAtTime(bgmBus.gain.value, now);
            bgmBus.gain.linearRampToValueAtTime(0, now + 0.5);
          } catch (e) {}
        }
        stopTimer();
      },
      pause: function () { stopTimer(); },
      resume: function () {
        if (!wanted || muted) return;
        if (global.document && global.document.hidden) return;
        if (!ensure() || !ctx) return;
        if (!active) {
          nextTime = ctx.currentTime + 0.06;
          run();
        }
        fade(0.7);
      },
      state: function () {
        return {
          playing: !!(active && !muted && !(global.document && global.document.hidden)),
          active: active,
          wanted: wanted,
          muted: muted,
          level: level,
          step: step,
          notes: notes,
          loops: loops,
          ctx: ctx ? ctx.state : null,
          bpm: Math.round(bpm),
          danger: +danger.toFixed(2),
          heartbeats: heartbeats,
          gain: bgmBus ? +bgmBus.gain.value.toFixed(4) : 0
        };
      }
    };
  })();

  /* 백그라운드로 내려가면 BGM 정지, 돌아오면 재개 (배터리·데이터 배려) */
  if (global.document && global.document.addEventListener) {
    global.document.addEventListener('visibilitychange', function () {
      if (global.document.hidden) BGM.pause();
      else BGM.resume();
    });
  }

  var API = {
    unlock: function () { ensure(); },
    setMuted: function (m) {
      muted = !!m;
      if (muted) {
        if (master) { try { master.gain.value = 0; } catch (e) {} }
        BGM.pause();
      } else {
        if (master) { try { master.gain.value = MASTER_VOL; } catch (e) {} }
        BGM.resume();
      }
    },
    isMuted: function () { return muted; },

    /* BGM 제어 (게임에서 호출) */
    bgm: BGM,
    bgmState: function () { return BGM.state(); },
    meter: function () {
      if (!analyser) return null;
      var buf = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(buf);
      var peak = 0, sum = 0;
      for (var i = 0; i < buf.length; i++) {
        var v = buf[i];
        if (v < 0) v = -v;
        if (v > peak) peak = v;
        sum += v * v;
      }
      return { peak: +peak.toFixed(4), rms: +Math.sqrt(sum / buf.length).toFixed(4) };
    },
    isBgmPlaying: function () { return BGM.state().playing; },

    drop: function () {
      tone(180, { type: 'sine', to: 96, dur: 0.14, gain: 0.16 });
      noise({ dur: 0.08, freq: 900, gain: 0.05 });
    },

    merge: function (combo, tier) {
      var idx = Math.min(PENTA.length - 1, Math.max(0, (combo || 1) - 1) + Math.min(3, Math.floor((tier || 0) / 4)));
      var f = note(PENTA[idx]);
      tone(f, { type: 'triangle', dur: 0.26, gain: 0.26 });
      tone(f * 2, { type: 'sine', dur: 0.14, gain: 0.1, delay: 0.01 });
      tone(f * 1.5, { type: 'sine', dur: 0.18, gain: 0.07, delay: 0.04 });
      noise({ dur: 0.06, freq: 2600, gain: 0.04 });
    },

    bigMerge: function () {
      var f = note(19);
      tone(f, { type: 'triangle', dur: 0.5, gain: 0.22 });
      tone(f * 1.25, { type: 'sine', dur: 0.6, gain: 0.12, delay: 0.06 });
      tone(f * 1.5, { type: 'sine', dur: 0.7, gain: 0.1, delay: 0.12 });
    },

    bomb: function () {
      noise({ dur: 0.5, freq: 1800, freqTo: 120, gain: 0.3 });
      tone(120, { type: 'sine', to: 40, dur: 0.45, gain: 0.3 });
      tone(70, { type: 'square', to: 30, dur: 0.3, gain: 0.08 });
    },

    shake: function () {
      noise({ dur: 0.3, freq: 2400, gain: 0.12, filter: 'bandpass' });
      for (var i = 0; i < 5; i++) {
        noise({ dur: 0.05, freq: 3000, gain: 0.06, delay: 0.04 * i });
      }
      tone(220, { type: 'sine', to: 320, dur: 0.22, gain: 0.08 });
    },

    over: function () {
      var seq = [12, 7, 4, 0];
      for (var i = 0; i < seq.length; i++) {
        tone(note(seq[i]), { type: 'triangle', dur: 0.3, gain: 0.2, delay: i * 0.13 });
      }
    },

    record: function () {
      var seq = [0, 4, 7, 12, 16];
      for (var i = 0; i < seq.length; i++) {
        tone(note(seq[i]), { type: 'triangle', dur: 0.24, gain: 0.2, delay: i * 0.09 });
      }
    },

    click: function () {
      tone(660, { type: 'triangle', dur: 0.08, gain: 0.12 });
    },

    start: function () {
      var seq = [0, 7, 12];
      for (var i = 0; i < seq.length; i++) {
        tone(note(seq[i]), { type: 'triangle', dur: 0.2, gain: 0.18, delay: i * 0.07 });
      }
    }
  };

  global.SFX = API;
})(window);
