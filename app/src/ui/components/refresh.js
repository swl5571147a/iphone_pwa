(function () {
  'use strict';
  window.App = window.App || {};
  App.ui = App.ui || {};

  // ============================================================
  // 下拉刷新
  // 加到主屏的 PWA 没有浏览器刷新按钮，只能靠这个手势拿新版本。
  // 刷新时会先用 cache:'reload' 把脚本和样式重新拉一遍，
  // 再带 cache-bust 参数重载文档，避免 iOS / Pages 缓存住旧文件。
  // ============================================================

  const el = App.dom.el;
  const THRESHOLD = 52;

  function init() {
    const appEl = document.querySelector('.app');
    if (!appEl) return;

    const icon = el('div', { class: 'ptr-icon', text: '↓' });
    const text = el('div', { class: 'ptr-text', text: '下拉刷新' });
    const ptr = el('div', { class: 'ptr' }, [icon, text]);
    document.body.appendChild(ptr);

    let startX = 0;
    let startY = 0;
    let dragging = false;
    let dist = 0;
    let loading = false;

    function paint(d) {
      appEl.style.transform = 'translateY(' + d + 'px)';
      ptr.style.opacity = String(Math.min(1, d / 44));
      ptr.style.transform = 'translateY(' + (d * 0.45) + 'px)';
      const ready = d >= THRESHOLD;
      text.textContent = ready ? '松手刷新' : '下拉刷新';
      icon.style.transform = ready ? 'rotate(180deg)' : 'rotate(0deg)';
    }

    function reset() {
      if (loading) return;
      dist = 0;
      dragging = false;
      appEl.classList.remove('pulling');
      appEl.style.transform = '';
      ptr.style.opacity = '0';
      ptr.style.transform = '';
      icon.style.transform = '';
      text.textContent = '下拉刷新';
    }

    window.addEventListener('touchstart', function (e) {
      if (loading || e.touches.length !== 1) return;
      if (window.scrollY > 0) return;
      // 播放页往下拉是「暂停/继续」，不能触发刷新
      if (document.body.classList.contains('playing')) return;
      // 弹层（编辑页、面板、对话框）打开时不抢手势
      if (document.querySelector('.fullscreen, .overlay')) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      dragging = true;
      dist = 0;
      appEl.classList.add('pulling');
    }, { passive: true });

    window.addEventListener('touchmove', function (e) {
      if (!dragging || loading) return;
      const t = e.touches[0];
      const dy = t.clientY - startY;
      const dx = Math.abs(t.clientX - startX);

      if (dy <= 0 || dx > dy) {
        dragging = false;
        reset();
        return;
      }

      // 到底部再往上滑不该触发：scrollY > 0 时放弃
      if (window.scrollY > 0) { dragging = false; reset(); return; }

      e.preventDefault();
      dist = Math.min(80, dy * 0.55);
      paint(dist);
    }, { passive: false });

    function end() {
      if (!dragging) return;
      dragging = false;
      if (dist >= THRESHOLD) start();
      else reset();
    }

    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);

    async function start() {
      loading = true;
      ptr.style.opacity = '1';
      ptr.style.transform = 'translateY(' + (THRESHOLD * 0.9) + 'px)';
      appEl.style.transform = 'translateY(' + THRESHOLD + 'px)';
      ptr.classList.add('loading');
      icon.textContent = '↻';
      text.textContent = '正在获取最新版本…';

      await warmCache();
      reload();
    }

    async function warmCache() {
      const urls = [];
      document.querySelectorAll('script[src]').forEach(function (s) { urls.push(s.src); });
      document.querySelectorAll('link[rel="stylesheet"]').forEach(function (l) { urls.push(l.href); });
      if (!urls.length) return;
      const task = Promise.all(urls.map(function (u) {
        return fetch(u, { cache: 'reload' }).catch(function () { return null; });
      }));
      await Promise.race([task, new Promise(function (r) { setTimeout(r, 4000); })]);
    }

    function reload() {
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        // 换个查询串，绕开文档缓存；hash 保留，回来还在同一页
        location.replace(location.pathname + '?t=' + Date.now() + (location.hash || ''));
      } else {
        location.reload();
      }
    }
  }

  App.ui.refresh = { init: init };
})();
