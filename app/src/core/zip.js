(function () {
  'use strict';
  window.App = window.App || {};

  // ============================================================
  // 极简 ZIP：只做「存储」写入（图片本身已是压缩过的 JPEG），
  // 读取时支持 store 与 deflate（有 DecompressionStream 才解 deflate）。
  // 不引第三方库，避免再维护一份 vendor。
  // ============================================================

  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function dosTime(d) {
    const time = ((d.getHours() & 0x1F) << 11) | ((d.getMinutes() & 0x3F) << 5) | ((d.getSeconds() / 2) & 0x1F);
    const date = (((d.getFullYear() - 1980) & 0x7F) << 9) | (((d.getMonth() + 1) & 0x0F) << 5) | (d.getDate() & 0x1F);
    return { time: time, date: date };
  }

  const encoder = new TextEncoder();

  async function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (data && typeof data.arrayBuffer === 'function') return new Uint8Array(await data.arrayBuffer());
    if (typeof data === 'string') return encoder.encode(data);
    throw new Error('不支持的数据类型');
  }

  // files: [{ name, data: Blob|Uint8Array|string }]
  async function create(files) {
    const chunks = [];
    const central = [];
    let offset = 0;
    const now = new Date();
    const stamp = dosTime(now);

    for (let i = 0; i < files.length; i++) {
      const nameBytes = encoder.encode(files[i].name);
      const bytes = await toBytes(files[i].data);
      const crc = crc32(bytes);

      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);           // version needed
      lv.setUint16(6, 0x0800, true);       // UTF-8 文件名
      lv.setUint16(8, 0, true);            // store
      lv.setUint16(10, stamp.time, true);
      lv.setUint16(12, stamp.date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, bytes.length, true);
      lv.setUint32(22, bytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);

      chunks.push(local, bytes);

      const cen = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cen.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);           // made by
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, stamp.time, true);
      cv.setUint16(14, stamp.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, bytes.length, true);
      cv.setUint32(24, bytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cen.set(nameBytes, 46);
      central.push(cen);

      offset += local.length + bytes.length;
    }

    let centralSize = 0;
    central.forEach(function (c) { centralSize += c.length; });

    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob(chunks.concat(central).concat([end]), { type: 'application/zip' });
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('这个系统不支持解压，暂时只能导入本应用导出的备份');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  function findEOCD(view) {
    // 从尾部向前找 EOCD 签名
    const max = Math.max(0, view.byteLength - 65557);
    for (let i = view.byteLength - 22; i >= max; i--) {
      if (view.getUint32(i, true) === 0x06054b50) return i;
    }
    return -1;
  }

  async function read(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const eocd = findEOCD(view);
    if (eocd < 0) throw new Error('不是有效的 zip 文件');

    const count = view.getUint16(eocd + 10, true);
    let ptr = view.getUint32(eocd + 16, true);
    const decoder = new TextDecoder();
    const out = [];

    for (let i = 0; i < count; i++) {
      if (view.getUint32(ptr, true) !== 0x02014b50) throw new Error('zip 目录损坏');
      const method = view.getUint16(ptr + 10, true);
      const crcExpected = view.getUint32(ptr + 16, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localOffset = view.getUint32(ptr + 42, true);
      const name = decoder.decode(new Uint8Array(arrayBuffer, ptr + 46, nameLen));

      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const raw = new Uint8Array(arrayBuffer, dataStart, compSize);

      out.push({
        name: name,
        method: method,
        crc: crcExpected,
        raw: raw,
        getBytes: function () {
          return method === 0 ? Promise.resolve(raw) : inflateRaw(raw);
        }
      });

      ptr += 46 + nameLen + extraLen + commentLen;
    }

    // 解出来顺手校验 CRC，坏包早发现
    for (let i = 0; i < out.length; i++) {
      const bytes = await out[i].getBytes();
      out[i].bytes = bytes;
      if (out[i].crc && crc32(bytes) !== out[i].crc) {
        throw new Error('备份文件损坏：' + out[i].name);
      }
    }
    return out;
  }

  App.zip = { create: create, read: read, crc32: crc32 };
})();
