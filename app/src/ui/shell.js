(function () {
  'use strict';
  window.App = window.App || {};
  App.ui = App.ui || {};

  // 顶部栏与页面容器。所有页面都通过它换标题、换右上角按钮、换内容。
  App.ui.shell = (function () {
    const $ = App.dom.$id;
    const el = App.dom.el;

    // actions: [{label, handler}] 最多两个，靠右依次排列
    // 兼容旧的 action: {label, handler} 写法
    function renderActions(box, opts) {
      App.dom.clear(box);
      const list = opts.actions ? opts.actions.slice(0, 2) : (opts.action ? [opts.action] : []);
      list.forEach(function (a) {
        if (!a) return;
        box.appendChild(el('button', {
          class: 'header-action-btn',
          type: 'button',
          text: a.label,
          onclick: a.handler
        }));
      });
      box.hidden = !list.length;
      const title = $('appTitle');
      title.classList.toggle('has-actions', list.length > 0);
      title.style.maxWidth = list.length > 1 ? '45vw' : (list.length ? '55vw' : '');
    }

    function setHeader(opts) {
      const o = opts || {};
      const title = $('appTitle');
      const back = $('btnBack');
      const gear = $('btnGear');

      title.textContent = o.title || 'WordCards';

      if (o.gear) {
        gear.hidden = false;
        gear.onclick = o.gear;
      } else {
        gear.hidden = true;
        gear.onclick = null;
      }

      if (o.back) {
        back.hidden = false;
        back.onclick = o.back;
      } else {
        back.hidden = true;
        back.onclick = null;
      }

      renderActions($('headerActions'), o);
    }

    function mount(node) {
      const main = $('appMain');
      App.dom.clear(main);
      if (node) main.appendChild(node);
      window.scrollTo(0, 0);
    }

    return { setHeader: setHeader, mount: mount };
  })();
})();
