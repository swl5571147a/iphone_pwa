(function () {
  'use strict';
  window.App = window.App || {};

  // ============================================================
  // 数据层
  //  - 正式模式：IndexedDB
  //  - 预览模式：内存 Map（file:// 下用，刷新即丢）
  //  两种模式对外 API 完全一致，上层不用知道自己在哪个模式。
  //  所有持久化都必须经过这里，否则备份会漏数据。
  // ============================================================

  const DB_NAME = 'iphoneapp';
  const DB_VERSION = 1;

  const SCHEMA = {
    meta: { keyPath: 'key', indexes: [] },
    groups: {
      keyPath: 'id',
      indexes: [{ name: 'by_order', keyPath: 'order' }]
    },
    chapters: {
      keyPath: 'id',
      indexes: [
        { name: 'by_groupId', keyPath: 'groupId' },
        { name: 'by_order', keyPath: 'order' }
      ]
    },
    items: {
      keyPath: 'id',
      indexes: [
        { name: 'by_chapterId', keyPath: 'chapterId' },
        { name: 'by_order', keyPath: 'order' }
      ]
    },
    assets: { keyPath: 'id', indexes: [] }
  };

  let idb = null;
  let memory = null;
  let ready = false;

  function uuid() {
    if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function req(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
    });
  }

  function openReal() {
    return new Promise(function (resolve, reject) {
      const r = indexedDB.open(DB_NAME, DB_VERSION);
      r.onupgradeneeded = function () {
        const db = r.result;
        Object.keys(SCHEMA).forEach(function (name) {
          let store;
          if (!db.objectStoreNames.contains(name)) {
            store = db.createObjectStore(name, { keyPath: SCHEMA[name].keyPath });
          } else {
            store = r.transaction.objectStore(name);
          }
          SCHEMA[name].indexes.forEach(function (idx) {
            if (!store.indexNames.contains(idx.name)) {
              store.createIndex(idx.name, idx.keyPath);
            }
          });
        });
      };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error || new Error('打开数据库失败')); };
      r.onblocked = function () { reject(new Error('数据库被其他页面占用')); };
    });
  }

  function memInit() {
    memory = {};
    Object.keys(SCHEMA).forEach(function (n) { memory[n] = new Map(); });
  }

  function mem() {
    if (!memory) memInit();
    return memory;
  }

  async function open() {
    if (ready) return { mode: idb ? 'normal' : 'preview' };
    if (App.caps && !App.caps.indexedDB) {
      memInit();
      ready = true;
      return { mode: 'preview' };
    }
    try {
      idb = await openReal();
      ready = true;
      return { mode: 'normal' };
    } catch (e) {
      memInit();
      ready = true;
      return { mode: 'preview', error: e };
    }
  }

  function store(name, mode) {
    return idb.transaction(name, mode).objectStore(name);
  }

  async function getAll(name) {
    if (!idb) return Array.from(mem()[name].values()).map(clone);
    return (await req(store(name, 'readonly').getAll())) || [];
  }

  async function get(name, key) {
    if (!idb) {
      const v = mem()[name].get(key);
      return v ? clone(v) : undefined;
    }
    return await req(store(name, 'readonly').get(key));
  }

  async function put(name, record) {
    if (!SCHEMA[name]) throw new Error('未知的仓库: ' + name);
    const rec = Object.assign({}, record);
    const keyPath = SCHEMA[name].keyPath;
    if (!rec[keyPath]) rec[keyPath] = uuid();
    const ts = nowISO();
    if (!rec.createdAt) rec.createdAt = ts;
    rec.updatedAt = ts;

    if (!idb) {
      mem()[name].set(rec[keyPath], clone(rec));
      return rec;
    }
    await req(store(name, 'readwrite').put(rec));
    return rec;
  }

  async function remove(name, key) {
    if (!idb) { mem()[name].delete(key); return; }
    await req(store(name, 'readwrite').delete(key));
  }

  async function count(name) {
    if (!idb) return mem()[name].size;
    return await req(store(name, 'readonly').count());
  }

  // 按索引取，内存模式下手动过滤（数据量小，够用）
  async function getAllWhere(name, indexName, value) {
    if (!idb) {
      const keyPath = indexInfo(name, indexName).keyPath;
      return Array.from(mem()[name].values())
        .filter(function (r) { return r[keyPath] === value; })
        .map(clone);
    }
    const idx = store(name, 'readonly').index(indexName);
    return (await req(idx.getAll(value))) || [];
  }

  async function countWhere(name, indexName, value) {
    if (!idb) return (await getAllWhere(name, indexName, value)).length;
    const idx = store(name, 'readonly').index(indexName);
    return await req(idx.count(value));
  }

  function indexInfo(name, indexName) {
    const found = (SCHEMA[name].indexes || []).find(function (i) { return i.name === indexName; });
    if (!found) throw new Error('未知索引: ' + name + '.' + indexName);
    return found;
  }

  // 取下一个 order，保证追加在末尾
  async function nextOrder(name, where) {
    let list;
    if (where) list = await getAllWhere(name, where.index, where.value);
    else list = await getAll(name);
    let max = 0;
    list.forEach(function (r) { if (typeof r.order === 'number' && r.order > max) max = r.order; });
    return max + 1;
  }

  function sortByOrder(list) {
    return list.slice().sort(function (a, b) {
      const ao = typeof a.order === 'number' ? a.order : 0;
      const bo = typeof b.order === 'number' ? b.order : 0;
      return ao - bo;
    });
  }

  function clone(v) {
    // Blob 不能过 structuredClone 之外的深拷贝，这里只需要浅拷贝记录
    return Object.assign({}, v);
  }

  // 清空某个仓库（导入备份前用）
  async function clear(name) {
    if (!SCHEMA[name]) throw new Error('未知的仓库: ' + name);
    if (!idb) { mem()[name].clear(); return; }
    await req(store(name, 'readwrite').clear());
  }

  async function clearAll() {
    const names = Object.keys(SCHEMA);
    for (let i = 0; i < names.length; i++) await clear(names[i]);
  }

  // 全量快照，备份专用。新增仓库时必须同步加进来。
  async function dumpAll() {
    const out = {};
    const names = Object.keys(SCHEMA);
    for (let i = 0; i < names.length; i++) {
      out[names[i]] = await getAll(names[i]);
    }
    return out;
  }

  App.db = {
    SCHEMA: SCHEMA,
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    open: open,
    getAll: getAll,
    get: get,
    put: put,
    remove: remove,
    count: count,
    getAllWhere: getAllWhere,
    countWhere: countWhere,
    nextOrder: nextOrder,
    sortByOrder: sortByOrder,
    dumpAll: dumpAll,
    clearAll: clearAll,
    uuid: uuid,
    nowISO: nowISO,
    isMemory: function () { return !idb; }
  };
})();
