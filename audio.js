/*!
 * 야식 대통합! — Web Audio 효과음 (외부 오디오 파일 없이 합성)
 */
(function (global) {
  'use strict';

  var ctx = null;
  var master = null;
  var muted = false;
  var PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];

  function ensure() {
    if (muted) return false;
    if (!ctx) {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return false;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.5;
        master.connect(ctx.destination);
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
    g.connect(o.bus || master);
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
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur);
  }

  function note(semis) {
    return 523.25 * Math.pow(2, semis / 12);
  }

  var API = {
    unlock: function () { ensure(); },
    setMuted: function (m) {
      muted = !!m;
      if (master) master.gain.value = m ? 0 : 0.5;
    },
    isMuted: function () { return muted; },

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
