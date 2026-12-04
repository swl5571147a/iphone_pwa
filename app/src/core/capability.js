(function () {
  'use strict';
  window.App = window.App || {};

  // 能力探测：决定走正式模式还是预览模式。
  // 不靠 URL 硬编码判断，而是真的试着开一次数据库——file://、无痕模式下都会失败。
  const caps = {
    indexedDB: false,
    serviceWorker: false,
    audio: false,
    mode: 'preview'
  };

  function probeIndexedDB() {
    return new Promise(function (resolve) {
      let settled = false;
      function done(ok) {
        if (settled) return;
        settled = true;
        resolve(ok);
      }
      try {
        if (!window.indexedDB) return done(false);
        const req = indexedDB.open('__caps_probe__', 1);
        req.onupgradeneeded = function () {};
        req.onsuccess = function () {
          try {
            req.result.close();
            indexedDB.deleteDatabase('__caps_probe__');
          } catch (e) {}
          done(true);
        };
        req.onerror = function () { done(false); };
        req.onblocked = function () { done(false); };
        setTimeout(function () { done(false); }, 3000);
      } catch (e) {
        done(false);
      }
    });
  }

  caps.detect = async function () {
    caps.indexedDB = await probeIndexedDB();
    caps.serviceWorker = 'serviceWorker' in navigator && location.protocol === 'https:';
    caps.audio = !!(window.AudioContext || window.webkitAudioContext);
    caps.mode = caps.indexedDB ? 'normal' : 'preview';
    return caps;
  };

  App.caps = caps;
})();
