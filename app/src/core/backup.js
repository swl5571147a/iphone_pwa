(function () {
  'use strict';
  window.App = window.App || {};

  // ============================================================
  // B-05 备份与恢复
  // 一个 zip 里三部分：
  //   manifest.json   包信息与版本（用来判断能不能导）
  //   data.json       分组 / 章节 / 条目 / 资产元信息 / 设置
  //   assets/<id>.<ext>  图片二进制
  // 导出后由用户自己存到「文件」App；导入就是选这个 zip，整库覆盖。
  // ============================================================

  const db = App.db;
  const SCHEMA_VERSION = 1;

  const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function stamp() {
    const d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
      '-' + pad2(d.getHours()) + pad2(d.getMinutes());
  }

  function safeName(id) {
    return String(id).replace(/[^A-Za-z0-9._-]/g, '_');
  }

  function fileNameFor(asset) {
    const ext = EXT[asset.mime] || 'bin';
    return 'assets/' + safeName(asset.id) + '.' + ext;
  }

  function mimeFromName(name) {
    const m = /\.([A-Za-z0-9]+)$/.exec(name || '');
    const ext = m ? m[1].toLowerCase() : '';
    return MIME[ext] || 'application/octet-stream';
  }

  // ---------- 导出 ----------

  async function buildArchive() {
    const data = await db.dumpAll();
    const files = [];
    const assets = [];

    data.assets.forEach(function (a) {
      let file = null;
      if (a.blob && a.blob.size) {
        file = fileNameFor(a);
        files.push({ name: file, data: a.blob });
      }
      assets.push({
        id: a.id,
        mime: a.mime,
        bytes: a.bytes,
        width: a.width,
        height: a.height,
        file: file,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt
      });
    });

    const payload = {
      groups: data.groups,
      chapters: data.chapters,
      items: data.items,
      assets: assets,
      meta: data.meta
    };

    const manifest = {
      app: 'WordCards',
      schema: SCHEMA_VERSION,
      version: App.VERSION,
      exportedAt: new Date().toISOString(),
      counts: {
        groups: data.groups.length,
        chapters: data.chapters.length,
        items: data.items.length,
        assets: data.assets.length
      }
    };

    files.unshift({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
    files.splice(1, 0, { name: 'data.json', data: JSON.stringify(payload) });

    const blob = await App.zip.create(files);
    return { blob: blob, manifest: manifest };
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  }

  async function exportNow() {
    if (db.isMemory()) {
      App.ui.toast('预览模式下无法导出');
      return;
    }

    let built;
    try {
      built = await buildArchive();
    } catch (e) {
      App.ui.toast('导出失败：' + ((e && e.message) || '未知错误'));
      return;
    }

    const name = 'WordCards-' + stamp() + '.zip';
    const size = App.persist.formatBytes(built.blob.size);
    const c = built.manifest.counts;

    // iOS 的分享必须由点击直接触发，所以先做好文件，再让用户点一次「保存」
    const ok = await App.ui.confirm({
      title: '备份已生成（' + size + '）',
      message: '含 ' + c.groups + ' 个分组、' + c.chapters + ' 个章节、' + c.items +
        ' 条数据。点「保存」后存到「文件」App，别只留在微信或相册里。',
      confirmText: '保存'
    });
    if (!ok) return;

    let file = null;
    try {
      file = new File([built.blob], name, { type: 'application/zip' });
    } catch (e) {
      file = null;
    }

    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'WordCards 备份' });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }

    download(built.blob, name);
  }

  // ---------- 导入 ----------

  function pickZip() {
    return new Promise(function (resolve) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.zip,application/zip,application/x-zip-compressed';
      input.style.display = 'none';
      document.body.appendChild(input);
      input.addEventListener('change', function () {
        const f = input.files && input.files[0];
        input.remove();
        resolve(f || null);
      });
      input.click();
    });
  }

  function findEntry(entries, name) {
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].name === name) return entries[i];
    }
    return null;
  }

  function parseJSON(entry, label) {
    try {
      return JSON.parse(new TextDecoder().decode(entry.bytes));
    } catch (e) {
      throw new Error(label + ' 解析失败，备份可能已损坏');
    }
  }

  async function readArchive(file) {
    let entries;
    try {
      entries = await App.zip.read(await file.arrayBuffer());
    } catch (e) {
      throw new Error((e && e.message) || '读不出这个 zip');
    }

    const manifestEntry = findEntry(entries, 'manifest.json');
    const dataEntry = findEntry(entries, 'data.json');
    if (!manifestEntry || !dataEntry) throw new Error('这不是 WordCards 的备份文件');

    const manifest = parseJSON(manifestEntry, 'manifest.json');
    if (!manifest || manifest.app !== 'WordCards') throw new Error('这不是 WordCards 的备份文件');
    if (typeof manifest.schema !== 'number' || manifest.schema > SCHEMA_VERSION) {
      throw new Error('备份来自更新的版本，请先更新应用');
    }

    const data = parseJSON(dataEntry, 'data.json');
    ['groups', 'chapters', 'items', 'assets'].forEach(function (k) {
      if (!Array.isArray(data[k])) throw new Error('备份内容不完整：缺少 ' + k);
    });

    const files = {};
    entries.forEach(function (en) { files[en.name] = en; });

    return { manifest: manifest, data: data, files: files };
  }

  async function applyArchive(archive) {
    const data = archive.data;

    await db.clearAll();

    for (let i = 0; i < data.groups.length; i++) await db.put('groups', data.groups[i]);
    for (let i = 0; i < data.chapters.length; i++) await db.put('chapters', data.chapters[i]);
    for (let i = 0; i < data.items.length; i++) await db.put('items', data.items[i]);

    for (let i = 0; i < data.assets.length; i++) {
      const a = data.assets[i];
      const entry = a.file ? archive.files[a.file] : null;
      const record = {
        id: a.id,
        mime: a.mime || (entry ? mimeFromName(a.file) : 'application/octet-stream'),
        bytes: a.bytes,
        width: a.width,
        height: a.height
      };
      if (entry) {
        record.blob = new Blob([entry.bytes], { type: record.mime });
        record.bytes = entry.bytes.length;
      }
      await db.put('assets', record);
    }

    if (Array.isArray(data.meta)) {
      for (let i = 0; i < data.meta.length; i++) await db.put('meta', data.meta[i]);
    }
  }

  async function importNow() {
    if (db.isMemory()) {
      App.ui.toast('预览模式下无法导入');
      return;
    }

    const file = await pickZip();
    if (!file) return;

    let archive;
    try {
      archive = await readArchive(file);
    } catch (e) {
      await App.ui.confirm({
        title: '导入失败',
        message: (e && e.message) || '无法读取备份文件',
        confirmText: '知道了',
        cancelText: '关闭'
      });
      return;
    }

    const c = archive.manifest.counts || {};
    const local = {
      groups: await db.count('groups'),
      chapters: await db.count('chapters'),
      items: await db.count('items')
    };

    const ok = await App.ui.confirm({
      title: '用备份覆盖本机数据？',
      message: '备份含 ' + (c.groups || 0) + ' 个分组、' + (c.chapters || 0) + ' 个章节、' +
        (c.items || 0) + ' 条数据。本机现有的 ' + local.groups + ' 个分组、' +
        local.chapters + ' 个章节、' + local.items + ' 条数据会被全部替换，无法恢复。',
      confirmText: '覆盖导入',
      danger: true
    });
    if (!ok) return;

    App.ui.toast('正在导入…');
    try {
      await applyArchive(archive);
    } catch (e) {
      App.ui.toast('导入失败：' + ((e && e.message) || '未知错误'));
      return;
    }

    if (App.theme && App.theme.apply) await App.theme.apply();
    App.ui.toast('已导入');
    await App.router.handle();
  }

  App.backup = {
    exportNow: exportNow,
    importNow: importNow,
    buildArchive: buildArchive
  };
})();
