(function () {
  'use strict';
  window.App = window.App || {};
  App.ui = App.ui || {};

  // 顶部栏与页面容器。所有页面都通过它换标题、换右上角按钮、换内容。
  App.ui.shell = (function () {
    const $ = App.dom.$id;

    function setHeader(opts) {
      const o = opts || {};
      const title = $('appTitle');
      const back = $('btnBack');
      const action = $('btnAction');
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

      if (o.action) {
        action.hidden = false;
        action.textContent = o.action.label;
        action.onclick = o.action.handler;
      } else {
        action.hidden = true;
        action.onclick = null;
      }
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
