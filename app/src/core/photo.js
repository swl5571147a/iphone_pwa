(function () {
  'use strict';
  window.App = window.App || {};

  // ============================================================
  // 联网取图（F006 批量导入用）
  // 走 Pixabay 官方 API（CORS 已开放，密钥由用户自己填）。
  // 取到的图转成 File 交给 App.image.prepare，后续流程与手工选图完全一致，
  // 最终落库的是本地 JPEG，播放时不需要网络。
  // ============================================================

  const API = 'https://pixabay.com/api/';

  function searchUrl(key, word) {
    const params = [
      'key=' + encodeURIComponent(key),
      'q=' + encodeURIComponent(word),
      'image_type=photo',
      'per_page=3',
      'safesearch=true',
      'lang=en'
    ];
    return API + '?' + params.join('&');
  }

  async function fetchWithTimeout(url, ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, ms || 15000);
    try {
      return await fetch(url, { mode: 'cors', signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  // 返回 { prepared, credit } 或 null（搜不到）；抛错表示网络/密钥问题
  async function grab(word, key) {
    if (!key || !word) return null;

    const res = await fetchWithTimeout(searchUrl(key, word));
    if (!res.ok) {
      const err = new Error('Pixabay 返回 ' + res.status);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    const hits = (data && data.hits) || [];
    if (!hits.length) return null;

    // 优先横图（卡片是方形裁切，横图主体更居中）
    hits.sort(function (a, b) {
      const ar = (b.imageWidth || 1) / (b.imageHeight || 1);
      const br = (a.imageWidth || 1) / (a.imageHeight || 1);
      return Math.abs(ar - 1.2) - Math.abs(br - 1.2);
    });

    const hit = hits[0];
    const url = hit.webformatURL || hit.previewURL;
    if (!url) return null;

    const imgRes = await fetchWithTimeout(url);
    if (!imgRes.ok) throw new Error('图片下载失败 ' + imgRes.status);
    const blob = await imgRes.blob();
    if (!blob || blob.size < 2048) return null;

    const file = new File([blob], 'photo.jpg', { type: blob.type || 'image/jpeg' });
    const prepared = await App.image.prepare(file);
    return { prepared: prepared, credit: { id: hit.id, tags: hit.tags || '' } };
  }

  App.photo = { grab: grab };
})();
