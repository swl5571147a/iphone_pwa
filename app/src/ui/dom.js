(function () {
  'use strict';
  window.App = window.App || {};

  // 极小的 DOM 构造器。不用模板字符串拼 HTML，避免转义问题。
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        const v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'dataset') Object.assign(node.dataset, v);
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else {
          node.setAttribute(k, v === true ? '' : v);
        }
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function $id(id) {
    return document.getElementById(id);
  }

  // 只接受硬编码的 SVG 字符串，用来放占位图标这类固定图形
  function icon(svg, cls) {
    const box = document.createElement('span');
    box.className = cls || 'icon';
    box.innerHTML = svg;
    return box;
  }

  App.dom = { el: el, clear: clear, $id: $id, icon: icon };
})();
