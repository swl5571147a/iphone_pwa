(function () {
  'use strict';
  window.App = window.App || {};

  // ============================================================
  // 朗读：系统 TTS（Web Speech API）
  // 为什么不用音频文件：单词是用户自己录的，不可能预生成。
  //
  // iOS 上有两个必须处理的地方：
  //  1. 第一次 speak 必须发生在用户手势里，否则不出声 → unlock()
  //  2. onend 会丢（锁屏、来电、卡顿）→ 看门狗按字数封顶强制结束
  // ============================================================

  const synth = window.speechSynthesis;
  const Utterance = window.SpeechSynthesisUtterance;
  const RATE_MIN = 0.6;
  const RATE_MAX = 1.4;

  let voice = null;
  let picked = false;

  function available() {
    return !!(synth && Utterance);
  }

  function pickVoice() {
    if (!available()) return null;
    let list = [];
    try { list = synth.getVoices() || []; } catch (e) { return null; }
    if (!list.length) return null;

    const en = list.filter(function (v) {
      return (v.lang || '').toLowerCase().indexOf('en') === 0;
    });
    if (!en.length) return null;

    for (let i = 0; i < en.length; i++) {
      if (/^en[-_]US$/i.test(en[i].lang)) return en[i];
    }
    for (let i = 0; i < en.length; i++) {
      if (/^en[-_]GB$/i.test(en[i].lang)) return en[i];
    }
    return en[0];
  }

  function byURI(uri) {
    if (!uri || !available()) return null;
    let list = [];
    try { list = synth.getVoices() || []; } catch (e) { return null; }
    for (let i = 0; i < list.length; i++) {
      if (list[i].voiceURI === uri) return list[i];
    }
    return null;
  }

  // 设置页用：只列英文语音，去重后按名字排
  function listVoices() {
    if (!available()) return [];
    let list = [];
    try { list = synth.getVoices() || []; } catch (e) { return []; }
    const seen = {};
    const out = [];
    list.forEach(function (v) {
      if ((v.lang || '').toLowerCase().indexOf('en') !== 0) return;
      if (!v.voiceURI || seen[v.voiceURI]) return;
      seen[v.voiceURI] = true;
      out.push({ name: v.name, lang: v.lang, voiceURI: v.voiceURI, local: v.localService !== false });
    });
    out.sort(function (a, b) {
      const al = (a.lang || '').toLowerCase() === 'en-us' ? 0 : 1;
      const bl = (b.lang || '').toLowerCase() === 'en-us' ? 0 : 1;
      if (al !== bl) return al - bl;
      return a.name.localeCompare(b.name);
    });
    return out;
  }

  function refreshVoice() {
    voice = pickVoice();
    picked = !!voice;
  }

  if (available()) {
    refreshVoice();
    // 语音列表是异步的，首次往往是空数组
    try {
      synth.addEventListener('voiceschanged', refreshVoice);
    } catch (e) {
      synth.onvoiceschanged = refreshVoice;
    }
  }

  function clampRate(r) {
    const n = Number(r);
    if (!isFinite(n) || n <= 0) return 1;
    return Math.min(RATE_MAX, Math.max(RATE_MIN, n));
  }

  function cancel() {
    if (!available()) return;
    try { synth.cancel(); } catch (e) {}
  }

  // 在用户手势里调一次，把语音通道打开（读一个空串，听不见）
  function unlock() {
    if (!available()) return;
    try {
      const u = new Utterance(' ');
      u.volume = 0;
      u.rate = 2;
      synth.speak(u);
    } catch (e) {}
  }

  // speak(text) → Promise，朗读结束 / 出错 / 超时都会 resolve，不 reject
  function speak(text, opts) {
    return new Promise(function (resolve) {
      if (!available() || !text) { resolve(); return; }
      const o = opts || {};

      let done = false;
      let tries = 0;
      let started = false;
      let timer = null;
      let watchdog = null;

      function finish() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearTimeout(watchdog);
        resolve();
      }

      const targetRate = clampRate(o.rate);

      // 看门狗：字符数估算上限，onend 丢了也能往下走。
      // 语速越慢给的时间越长，否则 0.6 倍速时会把单词拦腰打断。
      const cap = Math.max(1500, (String(text).length * 90 + 600) / targetRate);

      let chosen = null;
      if (o.voiceURI) chosen = byURI(o.voiceURI);
      if (!chosen) {
        if (!picked) refreshVoice();
        chosen = voice;
      }

      function emit() {
        tries += 1;
        const u = new Utterance(String(text));
        u.lang = 'en-US';
        u.rate = targetRate;
        u.pitch = 1;
        u.volume = 1;
        if (chosen) u.voice = chosen;
        u.onstart = function () { started = true; };
        u.onend = finish;
        u.onerror = finish;
        try { synth.speak(u); } catch (e) { finish(); }
      }

      try {
        // iOS 上 cancel() 紧接 speak() 会把这个新句子一起丢掉，
        // 所以只有确实有东西在排队/播放时才 cancel。
        if (synth.speaking || synth.pending) cancel();

        timer = setTimeout(function () {
          cancel();
          finish();
        }, cap);

        // 兜底：iOS 偶尔会把「手势里的第一句」静默吞掉（synth 既不 speaking 也不 pending）。
        // 这时补发一次，第二句基本都能出声。
        watchdog = setTimeout(function () {
          if (done || started) return;
          let busy = false;
          try { busy = synth.speaking || synth.pending; } catch (e) {}
          if (!busy && tries < 2) emit();
        }, 450);

        emit();
      } catch (e) {
        finish();
      }
    });
  }

  App.speech = {
    available: available,
    unlock: unlock,
    speak: speak,
    cancel: cancel,
    clampRate: clampRate,
    listVoices: listVoices,
    RATE_MIN: RATE_MIN,
    RATE_MAX: RATE_MAX
  };
})();
