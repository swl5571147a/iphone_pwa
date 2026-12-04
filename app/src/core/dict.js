(function () {
  'use strict';
  window.App = window.App || {};

  // ============================================================
  // 本地词典 + emoji 索引（F006 批量导入用）
  //  - dict.json：17607 条 [英文, 音标, 中文]，按词频排序，第 0 条最常用
  //  - emoji.json：词 → 单个 emoji，英文与中文都能命中
  // 两份数据随包发布，首次用到时拉取，之后由 Service Worker 缓存。
  // 拿不到（file:// 预览、离线首装）时一律返回 null，导入流程自行降级。
  // ============================================================

  const DICT_URL = './data/dict.json';
  const EMOJI_URL = './data/emoji.json';

  let dictPromise = null;
  let emojiPromise = null;
  let words = null;      // [[en, ipa, zh], ...] 词频序
  let byWord = null;     // Map: en → entry
  let emojiMap = null;   // {token: emoji}

  function fetchJson(url) {
    return fetch(url, { cache: 'force-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }

  function loadDict() {
    if (dictPromise) return dictPromise;
    dictPromise = fetchJson(DICT_URL).then(function (data) {
      words = Array.isArray(data.words) ? data.words : [];
      byWord = new Map();
      words.forEach(function (w) {
        byWord.set(w[0], { en: w[0], ipa: w[1] || '', zh: w[2] || '' });
      });
      return words.length;
    }).catch(function () {
      words = [];
      byWord = new Map();
      return 0;
    });
    return dictPromise;
  }

  function loadEmoji() {
    if (emojiPromise) return emojiPromise;
    emojiPromise = fetchJson(EMOJI_URL).then(function (data) {
      emojiMap = (data && data.m) || {};
      return Object.keys(emojiMap).length;
    }).catch(function () {
      emojiMap = {};
      return 0;
    });
    return emojiPromise;
  }

  async function ready() {
    await Promise.all([loadDict(), loadEmoji()]);
    return { words: words ? words.length : 0, emoji: emojiMap ? Object.keys(emojiMap).length : 0 };
  }

  function isLoaded() {
    return !!words;
  }

  // 英文 → 词条
  function lookup(en) {
    if (!byWord) return null;
    const w = String(en || '').trim().toLowerCase();
    if (!w) return null;
    return byWord.get(w) || null;
  }

  // 中文 → 候选英文（按词频排序）
  // score: 0 完全相等 / 1 开头相同 / 2 包含
  function reverse(zh) {
    if (!words || !words.length) return [];
    const q = String(zh || '').trim();
    if (!q) return [];
    const out = [];
    for (let i = 0; i < words.length; i++) {
      const z = words[i][2];
      if (!z) continue;
      let score = -1;
      if (z === q) score = 0;
      else if (z.indexOf(q) === 0) score = 1;
      else if (z.indexOf(q) > 0) score = 2;
      if (score < 0) continue;
      out.push({ en: words[i][0], ipa: words[i][1] || '', zh: z, score: score, rank: i });
      if (out.length > 60) break;
    }
    out.sort(function (a, b) {
      if (a.score !== b.score) return a.score - b.score;
      return a.rank - b.rank;
    });
    return out.slice(0, 8);
  }

  // 词 → emoji：先中文（更准），再英文；中文去掉「子/儿/头」再试一次
  function emojiFor(en, zh) {
    if (!emojiMap) return '';
    const tries = [];
    if (zh) {
      tries.push(zh);
      const trimmed = String(zh).replace(/[子儿头]$/, '');
      if (trimmed !== zh && trimmed.length >= 1) tries.push(trimmed);
    }
    if (en) tries.push(String(en).toLowerCase());
    for (let i = 0; i < tries.length; i++) {
      const hit = emojiMap[tries[i]];
      if (hit) return hit;
    }
    return '';
  }

  App.dict = {
    ready: ready,
    isLoaded: isLoaded,
    lookup: lookup,
    reverse: reverse,
    emojiFor: emojiFor
  };
})();
