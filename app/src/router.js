(function () {
  'use strict';
  window.App = window.App || {};

  // 极简 hash 路由。形如：
  //   #/              分组列表
  //   #/g/:groupId    章节列表（F002）
  //   #/c/:chapterId  条目列表（F003）
  //   #/play/:id      学习播放（F004）
  // 不用 History API，避免刷新 404 与 iOS 手势冲突。
  const routes = [];
  let current = null;

  function register(pattern, handler) {
    routes.push({
      parts: pattern.split('/').filter(Boolean),
      handler: handler,
      pattern: pattern
    });
  }

  function segments() {
    const raw = (location.hash || '').replace(/^#/, '');
    return raw.split('/').filter(Boolean);
  }

  function match(parts) {
    for (let i = 0; i < routes.length; i++) {
      const r = routes[i];
      if (r.parts.length !== parts.length) continue;
      const params = {};
      let ok = true;
      for (let j = 0; j < r.parts.length; j++) {
        const p = r.parts[j];
        if (p.charAt(0) === ':') params[p.slice(1)] = decodeURIComponent(parts[j]);
        else if (p !== parts[j]) { ok = false; break; }
      }
      if (ok) return { route: r, params: params };
    }
    return null;
  }

  async function handle() {
    const parts = segments();
    let found = match(parts);
    if (!found) {
      // 未知路径回首页，不显示 404 页
      if (location.hash && location.hash !== '#/') { location.hash = '#/'; return; }
      found = match([]);
      if (!found) return;
    }
    current = found;
    try {
      await found.route.handler(found.params);
    } catch (e) {
      console.error('[router]', e);
      App.ui.toast('出错了：' + (e && e.message ? e.message : e));
    }
  }

  function start() {
    window.addEventListener('hashchange', handle);
    return handle();
  }

  function go(path) {
    const target = '#' + (path.charAt(0) === '/' ? path : '/' + path);
    if (location.hash === target) return handle();
    location.hash = target;
  }

  function back(fallback) {
    if (history.length > 1) history.back();
    else go(fallback || '/');
  }

  App.router = { register: register, start: start, go: go, handle: handle, back: back };
})();
