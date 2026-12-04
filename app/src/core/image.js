(function () {
  'use strict';
  window.App = window.App || {};

  // ============================================================
  // 图片处理：解码 → 等比缩放 → 重新编码成 JPEG
  // 大图长边 ≤1024 / 0.82，缩略图长边 ≤240 / 0.75（见 03-数据模型）
  // 全部在前端完成，不依赖任何服务。
  // ============================================================

  const BIG = { maxSide: 1024, quality: 0.82 };
  const THUMB = { maxSide: 240, quality: 0.75 };

  function decode(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '')) {
        reject(new Error('这不是图片文件'));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('图片无法读取，换一张试试'));
      };
      img.src = url;
    });
  }

  function encode(img, maxSide, quality) {
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    if (!w0 || !h0) return Promise.reject(new Error('图片尺寸异常'));

    const scale = Math.min(1, maxSide / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * scale));
    const h = Math.max(1, Math.round(h0 * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    // JPEG 没有透明通道，先铺白底，避免透明 PNG 变成黑底
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) { reject(new Error('图片编码失败')); return; }
        resolve({ blob: blob, width: w, height: h });
      }, 'image/jpeg', quality);
    });
  }

  // 一次解码，产出大图与缩略图两套
  async function prepare(file) {
    const decoded = await decode(file);
    try {
      const big = await encode(decoded.img, BIG.maxSide, BIG.quality);
      const thumb = await encode(decoded.img, THUMB.maxSide, THUMB.quality);
      return { big: big, thumb: thumb, original: { width: decoded.img.naturalWidth, height: decoded.img.naturalHeight } };
    } finally {
      URL.revokeObjectURL(decoded.url);
    }
  }

  App.image = { prepare: prepare };
})();
