(function () {
  'use strict';
  window.App = window.App || {};
  App.ui = App.ui || {};

  let timer = null;
  let currentNode = null;

  App.ui.toast = function (message, duration) {
    const root = App.dom.$id('layerRoot');
    if (currentNode) {
      currentNode.remove();
      currentNode = null;
      if (timer) { clearTimeout(timer); timer = null; }
    }
    const node = App.dom.el('div', { class: 'toast', text: message });
    root.appendChild(node);
    currentNode = node;
    requestAnimationFrame(function () { node.classList.add('show'); });
    timer = setTimeout(function () {
      node.classList.remove('show');
      setTimeout(function () {
        node.remove();
        if (currentNode === node) currentNode = null;
      }, 200);
      timer = null;
    }, duration || 1800);
  };
})();
