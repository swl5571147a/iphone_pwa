(function () {
  'use strict';
  window.App = window.App || {};

  // 持久化请求与容量探测。
  // persist() 只是"请求"，系统可以不批；不批也不报错，属于正常情况。
  App.persist = {
    async request() {
      try {
        if (!navigator.storage || !navigator.storage.persist) return { supported: false };
        if (navigator.storage.persisted) {
          const already = await navigator.storage.persisted();
          if (already) return { supported: true, persisted: true };
        }
        const granted = await navigator.storage.persist();
        return { supported: true, persisted: !!granted };
      } catch (e) {
        return { supported: false, error: e };
      }
    },

    async estimate() {
      try {
        if (!navigator.storage || !navigator.storage.estimate) return null;
        const e = await navigator.storage.estimate();
        return {
          usage: e.usage || 0,
          quota: e.quota || 0,
          percent: e.quota ? e.usage / e.quota : 0
        };
      } catch (e) {
        return null;
      }
    },

    formatBytes(n) {
      if (!n || n < 1) return '0 B';
      const units = ['B', 'KB', 'MB', 'GB'];
      let i = 0;
      let v = n;
      while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
      return (i === 0 ? v.toFixed(0) : v.toFixed(1)) + ' ' + units[i];
    }
  };
})();
