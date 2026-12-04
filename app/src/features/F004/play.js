(function () {
  'use strict';
  window.App = window.App || {};
  App.features = App.features || {};

  // ============================================================
  // F004 学习播放
  // 路由：#/play/:chapterId
  //
  // 流程（朗读开着时）：
  //   提问态 → 朗读 "What is this?" → 倒计时 3s（每秒 tick）
  //        → 叮 → 揭晓态 → 朗读英文 → 静默停留 3s → 下一条 → 结束弹窗
  // 朗读关掉后就是固定 3s + 3s，和以前一样。
  //
  // 点屏幕任意处暂停/继续；切后台自动暂停，回前台保持暂停。
  // 暂停时直接 cancel 掉语音，继续时把当前那句从头读一遍——
  // iOS 的 pause() 停不住，也没有可靠的断点。
  // ============================================================

  const el = App.dom.el;
  const db = App.db;

  const COUNT_MS = 3000;
  const HOLD_DEFAULT_MS = 3000;
  const DING_GAP = 260;      // 叮声 220ms，留一点余量再揭晓
  const QUESTION = 'What is this?';

  const PH_ICON_FOR_PLAY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.2 3.2 2.6L16 11l4 3.4"/></svg>';

  let chapter = null;
  let items = [];
  let nextChapterId = null;

  let idx = 0;
  let phase = 'ask';         // ask | count | reveal | hold
  let remain = 0;
  let paused = false;
  let finished = false;
  let running = false;
  let raf = 0;
  let last = 0;
  let shownNum = 3;
  let epoch = 0;             // 每次切条目/暂停/离开都 +1，异步回调靠它作废

  let speechOn = true;
  let rate = 1.0;
  let holdMs = HOLD_DEFAULT_MS;
  let voiceURI = '';

  let root = null;
  let imgEl = null;
  let phEl = null;
  let fallbackEl = null;
  let zhEl = null;
  let countEl = null;
  let countNum = null;
  let footEl = null;
  let backBtn = null;
  let askBox = null;
  let ansBox = null;
  let ansEn = null;
  let ansPh = null;
  let ansZh = null;
  let currentUrl = null;
  let overlay = null;

  function stopLoop() {
    running = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }

  function cleanup() {
    epoch++;
    stopLoop();
    paused = false;
    finished = false;
    App.speech.cancel();
    document.body.classList.remove('playing');
    if (currentUrl) { URL.revokeObjectURL(currentUrl); currentUrl = null; }
    if (overlay) { overlay.remove(); overlay = null; }
  }

  window.addEventListener('hashchange', function () {
    if (location.hash.indexOf('#/play/') !== 0) cleanup();
  });

  document.addEventListener('visibilitychange', function () {
    // 朗读阶段没有 rAF 在跑，也要停
    if (document.hidden && root && !paused && !finished) pause();
  });

  function speaking() {
    return speechOn && App.speech.available();
  }

  // ---------- 渲染 ----------

  async function render(params) {
    cleanup();

    chapter = await db.get('chapters', params.chapterId);
    if (!chapter) {
      App.ui.toast('章节不存在');
      App.router.go('/');
      return;
    }

    items = db.sortByOrder(await db.getAllWhere('items', 'by_chapterId', chapter.id));
    if (!items.length) {
      App.ui.toast('该章节还没有数据');
      App.router.go('/g/' + encodeURIComponent(chapter.groupId));
      return;
    }

    const chapters = db.sortByOrder(await db.getAllWhere('chapters', 'by_groupId', chapter.groupId));
    const pos = chapters.findIndex(function (c) { return c.id === chapter.id; });
    nextChapterId = (pos >= 0 && pos + 1 < chapters.length) ? chapters[pos + 1].id : null;

    await loadSpeechPrefs();

    document.body.classList.add('playing');
    build();
    App.ui.shell.mount(root);

    showItem(0);
  }

  async function loadSpeechPrefs() {
    speechOn = true;
    rate = 1.0;
    holdMs = HOLD_DEFAULT_MS;
    voiceURI = '';
    try {
      const on = await db.get('meta', 'speech');
      if (on && on.value === false) speechOn = false;
      const r = await db.get('meta', 'speechRate');
      if (r && typeof r.value === 'number') rate = App.speech.clampRate(r.value);
      const h = await db.get('meta', 'holdSec');
      if (h && typeof h.value === 'number') {
        holdMs = Math.round(Math.min(8, Math.max(1, h.value)) * 1000);
      }
      const v = await db.get('meta', 'voiceURI');
      if (v && typeof v.value === 'string') voiceURI = v.value;
    } catch (e) {}
  }

  function build() {
    imgEl = el('img', { class: 'play-img', alt: '' });
    fallbackEl = el('div', { class: 'play-img-fallback', text: '图片加载失败', hidden: 'hidden' });
    imgEl.addEventListener('error', function () {
      imgEl.hidden = true;
      fallbackEl.hidden = false;
    });
    // 没有照片时的占位：有 emoji 就显示大号 emoji，否则显示灰图标
    phEl = el('div', { class: 'play-img-ph', hidden: 'hidden' });

    zhEl = el('div', { class: 'play-zh' });

    const card = el('div', { class: 'play-card' }, [
      el('div', { class: 'play-img-wrap' }, [imgEl, phEl, fallbackEl]),
      zhEl
    ]);

    countNum = el('span', { class: 'play-count-num', text: '3' });
    countEl = el('div', { class: 'play-count', hidden: 'hidden' }, [
      countNum,
      el('div', { class: 'play-count-bars' }, [el('i'), el('i')])
    ]);
    askBox = el('div', { class: 'play-ask' }, [
      el('div', { class: 'play-q', text: QUESTION }),
      el('div', { class: 'play-q-zh', text: '这是什么？' }),
      countEl
    ]);

    ansEn = el('div', { class: 'play-answer-en' });
    ansPh = el('div', { class: 'play-answer-ph' });
    ansZh = el('div', { class: 'play-answer-zh' });
    ansBox = el('div', { class: 'play-answer', hidden: 'hidden' }, [
      el('div', { class: 'play-answer-label', text: 'The item is' }),
      ansEn,
      ansPh,
      ansZh
    ]);

    footEl = el('div', { class: 'play-foot' });

    backBtn = el('button', {
      class: 'play-back',
      type: 'button',
      'aria-label': '返回',
      text: '‹',
      hidden: 'hidden'
    });
    backBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      goGroup();
    });

    root = el('div', { class: 'play' }, [
      el('div', { class: 'play-bar' }, [backBtn]),
      card,
      el('div', { class: 'play-lower' }, [askBox, ansBox]),
      footEl
    ]);

    root.addEventListener('click', togglePause);
  }

  function goGroup() {
    const id = chapter ? chapter.groupId : null;
    cleanup();
    App.router.go(id ? '/g/' + encodeURIComponent(id) : '/');
  }

  // ---------- 单条展示 ----------

  async function imageUrlFor(item) {
    try {
      const asset = await db.get('assets', item.imageAssetId);
      if (!asset || !asset.blob) return null;
      return URL.createObjectURL(asset.blob);
    } catch (e) {
      return null;
    }
  }

  async function showItem(i) {
    if (!items[i]) return;

    const my = ++epoch;
    idx = i;
    phase = 'ask';
    remain = COUNT_MS;
    shownNum = 3;
    paused = false;
    finished = false;

    const it = items[i];
    zhEl.textContent = it.zh;
    ansEn.textContent = it.en;
    ansPh.textContent = it.phonetic;
    ansZh.textContent = it.zh;

    showAsk();
    countEl.hidden = true;
    countNum.textContent = '3';
    countEl.classList.remove('pulse');
    footEl.textContent = (i + 1) + ' / ' + items.length;
    root.classList.remove('is-paused');
    backBtn.hidden = true;

    imgEl.hidden = true;
    phEl.hidden = true;
    fallbackEl.hidden = true;
    imgEl.removeAttribute('src');

    const url = await imageUrlFor(it);
    if (my !== epoch) {
      if (url) URL.revokeObjectURL(url);
      return;
    }

    if (url) {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      currentUrl = url;
      imgEl.src = url;
      imgEl.hidden = false;
    } else if (it.emoji) {
      phEl.textContent = it.emoji;
      phEl.classList.add('is-emoji');
      phEl.hidden = false;
    } else {
      App.dom.clear(phEl);
      phEl.classList.remove('is-emoji');
      phEl.appendChild(App.dom.icon(PH_ICON_FOR_PLAY));
      phEl.hidden = false;
    }

    preloadNext(i);
    ask(my);
  }

  function preloadNext(i) {
    const next = items[i + 1];
    if (!next) return;
    db.get('assets', next.imageAssetId).then(function (asset) {
      if (!asset || !asset.blob) return;
      const url = URL.createObjectURL(asset.blob);
      const im = new Image();
      im.onload = function () { URL.revokeObjectURL(url); };
      im.onerror = function () { URL.revokeObjectURL(url); };
      im.src = url;
    }).catch(function () {});
  }

  // ---------- 状态推进 ----------

  function showAsk() {
    askBox.hidden = false;
    ansBox.hidden = true;
    ansBox.classList.remove('in');
  }

  function showAnswer() {
    askBox.hidden = true;
    ansBox.hidden = false;
    ansBox.classList.remove('in');
    void ansBox.offsetWidth;
    ansBox.classList.add('in');
  }

  async function ask(my) {
    if (my !== epoch) return;
    if (speaking()) {
      await App.speech.speak(QUESTION, { rate: rate, voiceURI: voiceURI });
      if (my !== epoch || paused) return;
    }
    beginCountdown(my);
  }

  function beginCountdown(my) {
    if (my !== epoch || paused) return;
    phase = 'count';
    remain = COUNT_MS;
    shownNum = 3;
    countNum.textContent = '3';
    countEl.hidden = false;
    countEl.classList.remove('pulse');
    void countEl.offsetWidth;
    countEl.classList.add('pulse');
    App.sound.tick();
    startLoop();
  }

  function countdownDone(my) {
    if (my !== epoch) return;
    phase = 'reveal';
    stopLoop();
    App.sound.ding();
    // 让叮声响完再上答案，别和语音抢通道
    setTimeout(function () {
      if (my !== epoch) return;
      reveal(my);
    }, DING_GAP);
  }

  async function reveal(my) {
    if (my !== epoch) return;
    showAnswer();
    if (speaking()) {
      await App.speech.speak(items[idx].en, { rate: rate, voiceURI: voiceURI });
      if (my !== epoch || paused) return;
    }
    beginHold(my);
  }

  function beginHold(my) {
    if (my !== epoch || paused) return;
    phase = 'hold';
    remain = holdMs;
    startLoop();
  }

  function advance() {
    if (idx + 1 < items.length) showItem(idx + 1);
    else finish();
  }

  // ---------- 计时（只服务 count / hold） ----------

  function startLoop() {
    stopLoop();
    running = true;
    last = 0;
    raf = requestAnimationFrame(loop);
  }

  function loop(ts) {
    if (!running) return;

    // 第一帧只作为时间基准
    if (!last) {
      last = ts;
      raf = requestAnimationFrame(loop);
      return;
    }

    const dt = Math.min(200, Math.max(0, ts - last));
    last = ts;
    remain -= dt;

    if (phase === 'count') {
      const n = Math.max(1, Math.ceil(remain / 1000));
      if (n !== shownNum) {
        shownNum = n;
        countNum.textContent = String(n);
        countEl.classList.remove('pulse');
        void countEl.offsetWidth;
        countEl.classList.add('pulse');
        App.sound.tick();
      }
      if (remain <= 0) {
        countdownDone(epoch);
        return;
      }
    } else if (phase === 'hold' && remain <= 0) {
      advance();
      return;
    }

    raf = requestAnimationFrame(loop);
  }

  // ---------- 暂停 ----------

  function pause() {
    if (paused || finished) return;
    paused = true;
    epoch++;
    stopLoop();
    App.speech.cancel();
    root.classList.add('is-paused');
    backBtn.hidden = false;
    footEl.textContent = '已暂停 · 轻点继续';
  }

  function resume() {
    if (!paused || finished) return;
    paused = false;
    root.classList.remove('is-paused');
    backBtn.hidden = true;
    footEl.textContent = (idx + 1) + ' / ' + items.length;

    const my = ++epoch;
    if (phase === 'ask') ask(my);
    else if (phase === 'reveal') reveal(my);
    else startLoop();     // count / hold 从剩余时间接着走
  }

  function togglePause() {
    if (finished) return;
    if (paused) resume(); else pause();
  }

  // ---------- 结束弹窗 ----------

  function finish() {
    stopLoop();
    finished = true;
    footEl.textContent = '';

    const again = el('button', { class: 'btn btn-primary', type: 'button', text: '再来一遍' });
    const next = el('button', { class: 'btn btn-ghost', type: 'button', text: '下一个' });
    const back = el('button', { class: 'btn btn-ghost', type: 'button', text: '返回' });

    if (!nextChapterId) next.disabled = true;

    again.addEventListener('click', function () {
      closeOverlay();
      finished = false;
      showItem(0);
    });

    next.addEventListener('click', function () {
      if (!nextChapterId) return;
      closeOverlay();
      cleanup();
      App.router.go('/play/' + encodeURIComponent(nextChapterId));
    });

    back.addEventListener('click', function () {
      closeOverlay();
      goGroup();
    });

    overlay = el('div', { class: 'overlay show' }, [
      el('div', { class: 'dialog finish-dialog' }, [
        el('div', { class: 'dialog-body' }, [
          el('div', { class: 'dialog-title', text: '这一节学完了' }),
          el('div', { class: 'dialog-msg', text: '本节共 ' + items.length + ' 条' })
        ]),
        el('div', { class: 'finish-actions' }, [again, next, back])
      ])
    ]);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) return; // 结束弹窗必须选一个，点空白不关
    });

    document.getElementById('layerRoot').appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add('show'); });
  }

  function closeOverlay() {
    if (!overlay) return;
    const node = overlay;
    overlay = null;
    node.classList.remove('show');
    setTimeout(function () { node.remove(); }, 180);
  }

  App.features.play = { render: render };
})();
