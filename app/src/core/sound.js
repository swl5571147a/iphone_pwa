(function () {
  'use strict';
  window.App = window.App || {};

  // ============================================================
  // 音效：tick（每秒嗒）与 ding（归零叮）
  // 用 Web Audio 播放 assets/sounds 下两个自制 wav，延迟低、可叠加。
  // iOS 必须在用户手势里创建/恢复 AudioContext，所以 unlock() 要在
  // 点击事件里同步调用（章节行点击、播放页第一次轻点）。
  // ============================================================

  const FILES = { tick: 'assets/sounds/tick.wav', ding: 'assets/sounds/ding.wav' };
  const GAIN = { tick: 1.6, ding: 1.4 };

  let ctx = null;
  let buffers = {};
  let loading = false;
  let unlocked = false;

  function loadBuffers() {
    if (loading || !ctx) return;
    loading = true;
    Object.keys(FILES).forEach(function (name) {
      fetch(FILES[name])
        .then(function (r) { return r.arrayBuffer(); })
        .then(function (data) { return ctx.decodeAudioData(data); })
        .then(function (buf) { buffers[name] = buf; })
        .catch(function () { /* 拿不到就用合成音兜底 */ });
    });
  }

  function unlock() {
    try {
      if (!ctx) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return;
        ctx = new Ctor();
      }
      if (ctx.state === 'suspended') ctx.resume();
      unlocked = true;
      loadBuffers();
    } catch (e) { /* 无音频能力就静音跑 */ }
  }

  // 兜底：文件还没解码好时用振荡器发一个近似的短音
  function fallback(name) {
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    if (name === 'tick') {
      osc.frequency.setValueAtTime(1200, t0);
      gain.gain.setValueAtTime(0.16, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.04);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.05);
    } else {
      osc.frequency.setValueAtTime(1568, t0);
      gain.gain.setValueAtTime(0.26, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.23);
    }
  }

  function play(name) {
    if (!ctx || !unlocked) return;
    if (ctx.state === 'suspended') ctx.resume();
    const buf = buffers[name];
    if (!buf) { fallback(name); return; }
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = GAIN[name] || 1;
      src.connect(gain).connect(ctx.destination);
      src.start();
    } catch (e) { /* 忽略 */ }
  }

  App.sound = {
    unlock: unlock,
    tick: function () { play('tick'); },
    ding: function () { play('ding'); }
  };
})();
