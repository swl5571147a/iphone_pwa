(function () {
  'use strict';
  window.App = window.App || {};
  App.ui = App.ui || {};

  const el = App.dom.el;

  function mountPanel(build) {
    const root = App.dom.$id('layerRoot');
    const layer = el('div', { class: 'overlay overlay-bottom' });
    const panel = el('div', { class: 'sheet' });
    build(panel, layer);
    layer.appendChild(panel);
    layer.addEventListener('click', function (e) {
      if (e.target === layer) close();
    });

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      layer.classList.remove('show');
      setTimeout(function () { layer.remove(); }, 200);
    }

    root.appendChild(layer);
    requestAnimationFrame(function () { layer.classList.add('show'); });
    return { close: close, layer: layer };
  }

  // 单行文本输入，返回 Promise<string|null>
  App.ui.promptText = function (opts) {
    return new Promise(function (resolve) {
      let settled = false;
      const holder = {};

      function finish(value) {
        if (settled) return;
        settled = true;
        holder.close();
        resolve(value);
      }

      const input = el('input', {
        class: 'field-input',
        type: 'text',
        value: opts.value || '',
        placeholder: opts.placeholder || '',
        maxlength: String(opts.maxLength || 40),
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false'
      });

      const saveBtn = el('button', {
        class: 'btn btn-primary',
        type: 'button',
        text: opts.confirmText || '保存'
      });
      saveBtn.disabled = !String(opts.value || '').trim();
      saveBtn.addEventListener('click', function () {
        const v = input.value.trim();
        if (!v) return;
        finish(v);
      });

      input.addEventListener('input', function () {
        saveBtn.disabled = !input.value.trim();
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          const v = input.value.trim();
          if (v) finish(v);
        }
      });

      const built = mountPanel(function (panel) {
        panel.appendChild(el('div', { class: 'sheet-title', text: opts.title || '' }));
        panel.appendChild(el('div', { class: 'sheet-body' }, [input]));
        panel.appendChild(el('div', { class: 'btn-row' }, [
          el('button', {
            class: 'btn btn-ghost',
            type: 'button',
            text: '取消',
            onclick: function () { finish(null); }
          }),
          saveBtn
        ]));
      });

      holder.close = function () {
        built.close();
        // 面板关闭动画结束后再 resolve，避免上层立即重绘时闪烁
        setTimeout(function () {
          if (!settled) { settled = true; resolve(null); }
        }, 190);
      };

      // 面板被点遮罩关闭时，保证 promise 能结束
      const observer = new MutationObserver(function () {
        if (!document.body.contains(built.layer)) {
          observer.disconnect();
          if (!settled) { settled = true; resolve(null); }
        }
      });
      observer.observe(App.dom.$id('layerRoot'), { childList: true });

      setTimeout(function () { input.focus(); }, 260);
    });
  };

  // 操作菜单，items: [{label, danger, value}]，返回 Promise<value|null>
  App.ui.actionSheet = function (items) {
    return new Promise(function (resolve) {
      let settled = false;
      function finish(v) {
        if (settled) return;
        settled = true;
        built.close();
        resolve(v);
      }

      const group = el('div', { class: 'action-group' });
      items.forEach(function (it) {
        group.appendChild(el('button', {
          class: 'action-item' + (it.danger ? ' danger' : ''),
          type: 'button',
          text: it.label,
          onclick: function () { finish(it.value); }
        }));
      });

      const built = mountPanel(function (panel) {
        panel.appendChild(group);
        panel.appendChild(el('button', {
          class: 'action-item action-cancel',
          type: 'button',
          text: '取消',
          onclick: function () { finish(null); }
        }));
      });
    });
  };
})();
