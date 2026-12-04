(function () {
  'use strict';
  window.App = window.App || {};
  App.features = App.features || {};

  // ============================================================
  // F003 条目管理
  // 路由：#/c/:chapterId
  // 列表（缩略图 + 中文 + 英文 + 音标）/ 新增 / 编辑 / 删除
  // 图片进 assets（大图 + 缩略图），items 只存 id
  // ============================================================

  const el = App.dom.el;
  const db = App.db;

  const ZH_MAX = 30;
  const EN_MAX = 40;
  const PH_MAX = 40;

  let chapter = null;

  function goGroup() {
    App.router.go('/g/' + encodeURIComponent(chapter.groupId));
  }

  async function render(params) {
    const found = await db.get('chapters', params.chapterId);
    if (!found) {
      App.ui.toast('章节不存在');
      App.router.go('/');
      return;
    }
    chapter = found;

    App.ui.shell.setHeader({
      title: chapter.title,
      back: goGroup,
      action: { label: '+', handler: function () { openEditor(null); } }
    });

    await paint();
  }

  async function loadItems() {
    return db.sortByOrder(await db.getAllWhere('items', 'by_chapterId', chapter.id));
  }

  async function paint() {
    const items = await loadItems();

    if (!items.length) {
      App.ui.shell.mount(el('div', { class: 'empty' }, [
        el('div', { class: 'empty-title', text: '还没有数据' }),
        el('div', { class: 'empty-sub', text: '点右上角 + 添加第一条' })
      ]));
      return;
    }

    const list = el('div', { class: 'list list-top' });
    items.forEach(function (item) {
      list.appendChild(buildRow(item));
    });

    App.ui.shell.mount(el('div', { class: 'page' }, [
      list,
      el('div', { class: 'page-foot', text: '共 ' + items.length + ' 条' })
    ]));
  }

  function buildRow(item) {
    const thumb = el('div', { class: 'row-thumb row-thumb-lg' });
    if (item.thumbAssetId) {
      db.get('assets', item.thumbAssetId).then(function (asset) {
        if (!asset || !asset.blob) return;
        const url = URL.createObjectURL(asset.blob);
        const img = el('img', { class: 'row-thumb-img', alt: '', src: url });
        img.addEventListener('load', function () { URL.revokeObjectURL(url); });
        App.dom.clear(thumb);
        thumb.appendChild(img);
      }).catch(function () {});
    }

    const more = el('button', {
      class: 'row-more',
      type: 'button',
      'aria-label': '更多',
      text: '⋯',
      onclick: function (e) {
        e.stopPropagation();
        openActions(item);
      }
    });

    return el('div', {
      class: 'row row-tall',
      onclick: function () { openEditor(item); }
    }, [
      thumb,
      el('div', { class: 'row-main' }, [
        el('div', { class: 'row-title', text: item.zh }),
        el('div', { class: 'row-sub', text: item.en + '  ' + item.phonetic })
      ]),
      more
    ]);
  }

  async function openActions(item) {
    const action = await App.ui.actionSheet([
      { label: '编辑', value: 'edit' },
      { label: '删除', value: 'delete', danger: true }
    ]);
    if (!action) return;
    if (action === 'edit') return openEditor(item);
    if (action === 'delete') return removeItem(item);
  }

  async function removeItem(item) {
    const ok = await App.ui.confirm({
      title: '删除「' + item.zh + '」？',
      message: '这条数据和它的图片会一起删除，无法恢复。',
      confirmText: '删除',
      danger: true
    });
    if (!ok) return;

    if (item.thumbAssetId) await db.remove('assets', item.thumbAssetId);
    if (item.imageAssetId) await db.remove('assets', item.imageAssetId);
    await db.remove('items', item.id);
    App.ui.toast('已删除');
    await paint();
  }

  // ---------- 编辑页（全屏浮层） ----------

  function normalizePhonetic(v) {
    const s = String(v || '').trim().replace(/^\/+|\/+$/g, '').trim();
    return s ? '/' + s + '/' : '';
  }

  function openEditor(item) {
    const editing = !!item;
    let pendingFile = null;
    let saving = false;
    const objectUrls = [];

    const saveBtn = el('button', {
      class: 'full-btn full-btn-primary',
      type: 'button',
      text: '保存'
    });
    saveBtn.disabled = true;

    const pickerImg = el('img', { class: 'picker-img', alt: '' });
    pickerImg.hidden = true;

    const pickerHint = el('div', { class: 'picker-hint' }, [
      el('div', { class: 'picker-plus', text: '+' }),
      el('div', { text: '选择图片' })
    ]);

    const fileInput = el('input', { type: 'file', accept: 'image/*', hidden: 'hidden' });

    const picker = el('div', { class: 'picker', onclick: function () { fileInput.click(); } }, [
      pickerImg, pickerHint, fileInput
    ]);

    const zhInput = el('input', {
      class: 'form-input', type: 'text', placeholder: '如 葡萄酒',
      maxlength: String(ZH_MAX), value: item ? item.zh : '',
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false'
    });
    const enInput = el('input', {
      class: 'form-input', type: 'text', placeholder: '如 wine',
      maxlength: String(EN_MAX), value: item ? item.en : '',
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false'
    });
    const phInput = el('input', {
      class: 'form-input', type: 'text', placeholder: '如 /waɪn/',
      maxlength: String(PH_MAX), value: item ? item.phonetic : '',
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false'
    });

    function showPreview(blob) {
      const url = URL.createObjectURL(blob);
      objectUrls.push(url);
      pickerImg.src = url;
      pickerImg.hidden = false;
      pickerHint.hidden = true;
      picker.classList.add('has-image');
    }

    function hasImage() {
      return !!pendingFile || !!(item && item.imageAssetId);
    }

    function refreshSaveState() {
      const ok = hasImage() &&
        zhInput.value.trim() && enInput.value.trim() && phInput.value.trim();
      saveBtn.disabled = !ok || saving;
    }

    [zhInput, enInput, phInput].forEach(function (input) {
      input.addEventListener('input', refreshSaveState);
    });

    // 编辑已有条目时先显示原图
    if (item && item.thumbAssetId) {
      db.get('assets', item.thumbAssetId).then(function (asset) {
        if (asset && asset.blob) showPreview(asset.blob);
      }).catch(function () {});
    }

    fileInput.addEventListener('change', async function () {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!file) return;
      try {
        const prepared = await App.image.prepare(file);
        pendingFile = prepared;
        showPreview(prepared.big.blob);
        refreshSaveState();
      } catch (e) {
        App.ui.toast(e.message || '图片处理失败');
      }
    });

    saveBtn.addEventListener('click', async function () {
      if (saving) return;
      const zh = zhInput.value.trim();
      const en = enInput.value.trim();
      const phonetic = normalizePhonetic(phInput.value);
      if (!hasImage() || !zh || !en || !phonetic) return;

      // 同章节中文名不可重复（编辑时排除自己）
      const siblings = await db.getAllWhere('items', 'by_chapterId', chapter.id);
      const dup = siblings.some(function (s) {
        return s.zh === zh && (!item || s.id !== item.id);
      });
      if (dup) {
        App.ui.toast('这个章节里已经有「' + zh + '」了');
        zhInput.focus();
        return;
      }

      saving = true;
      saveBtn.disabled = true;
      saveBtn.textContent = '保存中…';

      try {
        let imageAssetId = item ? item.imageAssetId : null;
        let thumbAssetId = item ? item.thumbAssetId : null;

        if (pendingFile) {
          const big = await db.put('assets', {
            blob: pendingFile.big.blob, mime: 'image/jpeg',
            bytes: pendingFile.big.blob.size,
            width: pendingFile.big.width, height: pendingFile.big.height
          });
          const thumb = await db.put('assets', {
            blob: pendingFile.thumb.blob, mime: 'image/jpeg',
            bytes: pendingFile.thumb.blob.size,
            width: pendingFile.thumb.width, height: pendingFile.thumb.height
          });
          // 换图后旧图要清掉，否则会一直占空间
          if (item && item.imageAssetId) await db.remove('assets', item.imageAssetId);
          if (item && item.thumbAssetId) await db.remove('assets', item.thumbAssetId);
          imageAssetId = big.id;
          thumbAssetId = thumb.id;
        }

        const record = {
          chapterId: chapter.id,
          imageAssetId: imageAssetId,
          thumbAssetId: thumbAssetId,
          zh: zh,
          en: en,
          phonetic: phonetic
        };
        if (item) record.id = item.id;
        else record.order = await db.nextOrder('items', { index: 'by_chapterId', value: chapter.id });

        await db.put('items', record);
        close();
        App.ui.toast(editing ? '已保存' : '已添加');
        await paint();
      } catch (e) {
        saving = false;
        saveBtn.disabled = false;
        saveBtn.textContent = '保存';
        App.ui.toast(e.message || '保存失败');
      }
    });

    const layer = el('div', { class: 'fullscreen' }, [
      el('header', { class: 'full-header' }, [
        el('button', {
          class: 'full-btn', type: 'button', text: '取消',
          onclick: function () { close(); }
        }),
        el('div', { class: 'full-title', text: editing ? '编辑数据' : '添加数据' }),
        saveBtn
      ]),
      el('div', { class: 'full-body' }, [
        picker,
        el('div', { class: 'form-card' }, [
          el('div', { class: 'form-row' }, [
            el('div', { class: 'form-label', text: '中文名' }), zhInput
          ]),
          el('div', { class: 'form-row' }, [
            el('div', { class: 'form-label', text: '英文名' }), enInput
          ]),
          el('div', { class: 'form-row' }, [
            el('div', { class: 'form-label', text: '音标' }), phInput
          ])
        ]),
        el('div', { class: 'form-tip', text: '四个字段都必填。音标不带斜杠也行，保存时会自动补成 /…/。' })
      ])
    ]);

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      layer.classList.remove('show');
      objectUrls.forEach(function (u) { URL.revokeObjectURL(u); });
      setTimeout(function () { layer.remove(); }, 200);
    }

    document.getElementById('layerRoot').appendChild(layer);
    requestAnimationFrame(function () { layer.classList.add('show'); });
    refreshSaveState();
  }

  App.features.items = { render: render };
})();
