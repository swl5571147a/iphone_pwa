(function () {
  'use strict';
  window.App = window.App || {};
  App.features = App.features || {};

  // ============================================================
  // F004 学习播放
  // 路由：#/play/:chapterId
  // 提问 3s（每秒 tick）→ 归零 ding → 揭晓 3s → 下一条 → 结束弹窗
  // 点屏幕任意处暂停/继续；切后台自动暂停，回前台保持暂停
  // ============================================================

  const el = App.dom.el;
  const db = App.db;

  const ASK_MS = 3000;
  const REVEAL_MS = 3000;

  let chapter = null;
  let items = [];
  let nextChapterId = null;

  let idx = 0;
  let phase = 'ask';
  let remain = 0;
  let paused = false;
  let finished = false;
  let running = false;
  let raf = 0;
  let last = 0;
  let shownNum = 0;

  let root = null;
  let imgEl = null;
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

  function cleanup() {
    running = false;
    paused = false;
    finished = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    document.body.classList.remove('playing');
    if (currentUrl) { URL.revokeObjectURL(currentUrl); currentUrl = null; }
    if (overlay) { overlay.remove(); overlay = null; }
  }

  window.addEventListener('hashchange', function () {
    if (location.hash.indexOf('#/play/') !== 0) cleanup();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && running) pause();
  });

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

    document.body.classList.add('playing');
    build();
    App.ui.shell.mount(root);

    await showItem(0);
  }

  function build() {
    imgEl = el('img', { class: 'play-img', alt: '' });
    fallbackEl = el('div', { class: 'play-img-fallback', text: '图片加载失败', hidden: 'hidden' });
    imgEl.addEventListener('error', function () {
      imgEl.hidden = true;
      fallbackEl.hidden = false;
    });

    zhEl = el('div', { class: 'play-zh' });

    const card = el('div', { class: 'play-card' }, [
      el('div', { class: 'play-img-wrap' }, [imgEl, fallbackEl]),
      zhEl
    ]);

    countNum = el('span', { class: 'play-count-num', text: '3' });
    countEl = el('div', { class: 'play-count' }, [
      countNum,
      el('div', { class: 'play-count-bars' }, [el('i'), el('i')])
    ]);
    askBox = el('div', { class: 'play-ask' }, [
      el('div', { class: 'play-q', text: 'What is this?' }),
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

    idx = i;
    phase = 'ask';
    remain = ASK_MS;
    shownNum = 3;
    paused = false;
    finished = false;

    const it = items[i];
    zhEl.textContent = it.zh;
    ansEn.textContent = it.en;
    ansPh.textContent = it.phonetic;
    ansZh.textContent = it.zh;

    askBox.hidden = false;
    ansBox.hidden = true;
    ansBox.classList.remove('in');

    countNum.textContent = '3';
    countEl.classList.remove('pulse');
    footEl.textContent = (i + 1) + ' / ' + items.length;
    root.classList.remove('is-paused');
    backBtn.hidden = true;

    imgEl.hidden = true;
    fallbackEl.hidden = true;
    imgEl.removeAttribute('src');

    const want = i;
    const url = await imageUrlFor(it);
    if (idx !== want) {
      if (url) URL.revokeObjectURL(url);
      return;
    }

    if (url) {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      currentUrl = url;
      imgEl.src = url;
      imgEl.hidden = false;
    } else {
      fallbackEl.hidden = false;
    }

    preloadNext(i);

    App.sound.tick();
    run();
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

  // ---------- 计时 ----------

  function run() {
    if (raf) cancelAnimationFrame(raf);
    running = true;
    last = 0;
    raf = requestAnimationFrame(loop);
  }

  function loop(ts) {
    if (!running) return;

    // 第一帧只作为时间基准，避免把暂停/切后台的那段时间算进去
    if (!last) {
      last = ts;
      raf = requestAnimationFrame(loop);
      return;
    }

    // 上限 200ms：后台回来或掉帧时不至于一下跳过好几秒
    const dt = Math.min(200, Math.max(0, ts - last));
    last = ts;
    remain -= dt;

    if (phase === 'ask') {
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
        App.sound.ding();
        toReveal();
        return;
      }
    } else if (remain <= 0) {
      advance();
      return;
    }

    raf = requestAnimationFrame(loop);
  }

  function toReveal() {
    phase = 'reveal';
    remain = REVEAL_MS;
    askBox.hidden = true;
    ansBox.hidden = false;
    ansBox.classList.remove('in');
    void ansBox.offsetWidth;
    ansBox.classList.add('in');
    raf = requestAnimationFrame(loop);
  }

  function advance() {
    if (idx + 1 < items.length) {
      showItem(idx + 1);
    } else {
      finish();
    }
  }

  // ---------- 暂停 ----------

  function pause() {
    if (paused || finished) return;
    paused = true;
    running = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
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
    run();
  }

  function togglePause() {
    if (finished) return;
    if (paused) resume(); else pause();
  }

  // ---------- 结束弹窗 ----------

  function finish() {
    running = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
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
