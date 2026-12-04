(function () {
  'use strict';
  window.App = window.App || {};

  // ============================================================
  // 多个 Pixabay Key 管理（F006 用）
  // 免费额度：每小时 100 次请求 / 每个 key。
  // 存在 meta 里：
  //   pxKeys   [{id, key, label, addedAt}]
  //   pxActive 当前选中的 key id
  //   pxDaily  {date: 'YYYY-MM-DD', counts: {keyId: n}}
  // 备份会整份带上，换手机不用重新填。
  // ============================================================

  const LIMIT = 100;
  const KEY_RE = /^[0-9]{5,10}-[0-9a-z]{16,40}$/i;

  function today() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  async function getMeta(key, fallback) {
    try {
      const rec = await App.db.get('meta', key);
      return rec ? rec.value : fallback;
    } catch (e) {
      return fallback;
    }
  }

  async function setMeta(key, value) {
    await App.db.put('meta', { key: key, value: value });
  }

  function valid(key) {
    return KEY_RE.test(String(key || '').trim());
  }

  async function list() {
    const keys = await getMeta('pxKeys', []);
    return Array.isArray(keys) ? keys : [];
  }

  async function add(key, label) {
    const k = String(key || '').trim();
    if (!valid(k)) throw new Error('Key 格式不对，应该形如 12345678-abcdef…');
    const keys = await list();
    if (keys.some(function (x) { return x.key === k; })) throw new Error('这个 Key 已经加过了');
    const rec = {
      id: App.db.uuid(),
      key: k,
      label: String(label || '').trim().slice(0, 12),
      addedAt: App.db.nowISO()
    };
    keys.push(rec);
    await setMeta('pxKeys', keys);
    if (!(await getMeta('pxActive', ''))) await setMeta('pxActive', rec.id);
    return rec;
  }

  async function remove(id) {
    const keys = (await list()).filter(function (x) { return x.id !== id; });
    await setMeta('pxKeys', keys);
    const activeId = await getMeta('pxActive', '');
    if (activeId === id) await setMeta('pxActive', keys.length ? keys[0].id : '');
  }

  async function setActive(id) {
    await setMeta('pxActive', id || '');
  }

  async function active() {
    const keys = await list();
    if (!keys.length) return null;
    const id = await getMeta('pxActive', '');
    return keys.find(function (x) { return x.id === id; }) || keys[0];
  }

  // 当天计数（跨天自动清零）
  async function daily() {
    const rec = await getMeta('pxDaily', null);
    const d = today();
    if (rec && rec.date === d && rec.counts) return rec;
    const fresh = { date: d, counts: {} };
    await setMeta('pxDaily', fresh);
    return fresh;
  }

  async function usedBy(keyId) {
    const d = await daily();
    return d.counts[keyId] || 0;
  }

  async function usedTotal() {
    const d = await daily();
    return Object.keys(d.counts).reduce(function (sum, k) { return sum + d.counts[k]; }, 0);
  }

  // 计一次请求。返回 {ok, used, limit}
  async function bump(keyId) {
    const d = await daily();
    const used = d.counts[keyId] || 0;
    if (used >= LIMIT) return { ok: false, used: used, limit: LIMIT };
    d.counts[keyId] = used + 1;
    await setMeta('pxDaily', d);
    return { ok: true, used: used + 1, limit: LIMIT };
  }

  async function remaining(keyId) {
    return Math.max(0, LIMIT - (await usedBy(keyId)));
  }

  App.pxkeys = {
    LIMIT: LIMIT,
    valid: valid,
    list: list,
    add: add,
    remove: remove,
    setActive: setActive,
    active: active,
    usedBy: usedBy,
    usedTotal: usedTotal,
    bump: bump,
    remaining: remaining,
    today: today
  };
})();
