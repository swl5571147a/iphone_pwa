(function () {
  'use strict';
  window.App = window.App || {};

  App.VERSION = '0.4.0';
  App.APP_NAME = 'WordCards';

  const THEME_COLOR = { light: '#F7F7F8', dark: '#000000' };

  async function applyTheme() {
    let theme = 'light';
    try {
      const rec = await App.db.get('meta', 'theme');
      if (rec && (rec.value === 'dark' || rec.value === 'light')) theme = rec.value;
    } catch (e) {}
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLOR[theme] || THEME_COLOR.light);
    return theme;
  }

  function showPreviewBar() {
    const bar = App.dom.$id('previewBar');
    if (bar) bar.hidden = false;
    document.body.classList.add('preview-mode');
  }

  // Service Worker 只在 https / localhost 下注册；file:// 与预览模式直接跳过
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' &&
      location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('./sw.js').catch(function (e) {
      console.warn('[sw]', e);
    });
  }

  // 预览模式下灌一点样例数据，方便双击 index.html 时看效果（刷新即丢）
  async function seedPreview() {
    if (!App.db.isMemory()) return;
    const groups = await App.db.getAll('groups');
    if (groups.length) return;

    const samples = [
      { name: '厨房用品', chapters: ['厨房用品 1', '厨房用品 2'] },
      { name: '水果', chapters: ['水果 1'] },
      { name: '家具', chapters: [] }
    ];

    let order = 0;
    for (let i = 0; i < samples.length; i++) {
      const g = await App.db.put('groups', { name: samples[i].name, order: ++order });
      let cOrder = 0;
      for (let j = 0; j < samples[i].chapters.length; j++) {
        await App.db.put('chapters', {
          groupId: g.id,
          title: samples[i].chapters[j],
          order: ++cOrder
        });
      }
    }
  }

  async function boot() {
    await App.caps.detect();

    const opened = await App.db.open();
    if (opened.mode === 'preview') showPreviewBar();

    await applyTheme();
    await App.persist.request();
    await seedPreview();

    App.router.register('/', App.features.groups.render);
    App.router.register('/g/:groupId', App.features.chapters.render);
    App.router.register('/c/:chapterId', App.features.items.render);
    App.router.register('/import/:chapterId', App.features.import6.render);
    App.router.register('/play/:chapterId', App.features.play.render);
    App.router.register('/settings', App.features.settings.render);
    await App.router.start();

    App.ui.refresh.init();
    registerServiceWorker();

    // 第一次触摸就把音频解锁，避免个别入口忘了调用
    document.addEventListener('touchstart', function () {
      App.sound.unlock();
    }, { once: true });

    App.theme = { apply: applyTheme };
  }

  boot().catch(function (e) {
    console.error('[boot]', e);
    const main = App.dom.$id('appMain');
    if (main) {
      App.dom.clear(main);
      main.appendChild(App.dom.el('div', { class: 'empty' }, [
        App.dom.el('div', { class: 'empty-title', text: '启动失败' }),
        App.dom.el('div', { class: 'empty-sub', text: (e && e.message) || String(e) })
      ]));
    }
  });
})();
