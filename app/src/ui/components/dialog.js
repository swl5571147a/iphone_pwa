(function () {
  'use strict';
  window.App = window.App || {};
  App.ui = App.ui || {};

  const el = App.dom.el;

  // 确认弹窗，返回 Promise<boolean>
  App.ui.confirm = function (opts) {
    return new Promise(function (resolve) {
      const root = App.dom.$id('layerRoot');
      const layer = el('div', { class: 'overlay' });

      let settled = false;
      function close(result) {
        if (settled) return;
        settled = true;
        layer.classList.remove('show');
        setTimeout(function () {
          layer.remove();
          resolve(result);
        }, 180);
      }

      const card = el('div', { class: 'dialog' }, [
        el('div', { class: 'dialog-body' }, [
          opts.title ? el('div', { class: 'dialog-title', text: opts.title }) : null,
          opts.message ? el('div', { class: 'dialog-msg', text: opts.message }) : null
        ]),
        el('div', { class: 'dialog-actions' }, [
          el('button', {
            class: 'btn btn-ghost',
            type: 'button',
            text: opts.cancelText || '取消',
            onclick: function () { close(false); }
          }),
          el('button', {
            class: 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary'),
            type: 'button',
            text: opts.confirmText || '确定',
            onclick: function () { close(true); }
          })
        ])
      ]);

      layer.appendChild(card);
      layer.addEventListener('click', function (e) {
        if (e.target === layer) close(false);
      });
      root.appendChild(layer);
      requestAnimationFrame(function () { layer.classList.add('show'); });
    });
  };
})();
