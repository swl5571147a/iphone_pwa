(function () {
  'use strict';
  window.App = window.App || {};
  App.features = App.features || {};

  // ============================================================
  // F002 章节管理
  // 路由：#/g/:groupId
  // 列表 / 新建 / 重命名 / 删除（级联条目与图片）
  // ============================================================

  const el = App.dom.el;
  const db = App.db;

  const TITLE_MAX = 40;

  function goHome() {
    App.router.go('/');
  }

  async function render(params) {
    const group = await db.get('groups', params.groupId);
    if (!group) {
      App.ui.toast('分组不存在');
      goHome();
      return;
    }

    App.ui.shell.setHeader({
      title: group.name,
      back: goHome,
      action: { label: '+', handler: function () { openCreate(group); } }
    });

    const chapters = db.sortByOrder(await db.getAllWhere('chapters', 'by_groupId', group.id));

    if (!chapters.length) {
      App.ui.shell.mount(el('div', { class: 'empty' }, [
        el('div', { class: 'empty-title', text: '这个分组还没有章节' }),
        el('div', { class: 'empty-sub', text: '点右上角 + 新建' })
      ]));
      return;
    }

    // 先把每条章节的条目数和首条缩略图查好，再一次性渲染，避免列表闪动
    const info = [];
    for (let i = 0; i < chapters.length; i++) {
      const c = chapters[i];
      const items = db.sortByOrder(await db.getAllWhere('items', 'by_chapterId', c.id));
      info.push({
        chapter: c,
        count: items.length,
        thumbId: items.length ? items[0].thumbAssetId : null
      });
    }

    const list = el('div', { class: 'list' });
    info.forEach(function (row) {
      list.appendChild(buildRow(row, group));
    });

    App.ui.shell.mount(el('div', { class: 'page' }, [list]));
  }

  function buildRow(row, group) {
    const thumb = el('div', { class: 'row-thumb' });

    if (row.thumbId) {
      db.get('assets', row.thumbId).then(function (asset) {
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
        openActions(row, group);
      }
    });

    return el('div', {
      class: 'row row-tall',
      onclick: function () { openPlay(row); }
    }, [
      thumb,
      el('div', { class: 'row-main' }, [
        el('div', { class: 'row-title', text: row.chapter.title }),
        el('div', { class: 'row-sub', text: row.count + ' 条' })
      ]),
      more
    ]);
  }

  function openPlay(row) {
    if (!row.count) {
      App.ui.toast('该章节还没有数据，先添加几条');
      return;
    }
    // 必须在这次点击里解锁音频：音效要 AudioContext，语音要 speechSynthesis，
    // iOS 下两者都只有在用户手势里第一次调用才算数
    App.sound.unlock();
    App.speech.unlock();
    App.router.go('/play/' + encodeURIComponent(row.chapter.id));
  }

  async function openCreate(group) {
    const title = await App.ui.promptText({
      title: '新建章节',
      placeholder: '如 水果 1',
      maxLength: TITLE_MAX,
      confirmText: '保存'
    });
    if (!title) return;

    const order = await db.nextOrder('chapters', { index: 'by_groupId', value: group.id });
    await db.put('chapters', { groupId: group.id, title: title, order: order });
    App.ui.toast('已创建');
    await render({ groupId: group.id });
  }

  async function openActions(row, group) {
    const action = await App.ui.actionSheet([
      { label: '编辑条目', value: 'edit' },
      { label: '重命名', value: 'rename' },
      { label: '删除', value: 'delete', danger: true }
    ]);
    if (!action) return;

    if (action === 'edit') { App.router.go('/c/' + encodeURIComponent(row.chapter.id)); return; }
    if (action === 'rename') return rename(row.chapter, group);
    if (action === 'delete') return removeChapter(row, group);
  }

  async function rename(chapter, group) {
    const title = await App.ui.promptText({
      title: '重命名章节',
      value: chapter.title,
      maxLength: TITLE_MAX,
      confirmText: '保存'
    });
    if (!title || title === chapter.title) return;
    await db.put('chapters', Object.assign({}, chapter, { title: title }));
    App.ui.toast('已重命名');
    await render({ groupId: group.id });
  }

  async function removeChapter(row, group) {
    const detail = row.count
      ? '其中 ' + row.count + ' 条数据会一起删除，无法恢复。'
      : '删除后无法恢复。';

    const ok = await App.ui.confirm({
      title: '删除章节「' + row.chapter.title + '」？',
      message: detail,
      confirmText: '删除',
      danger: true
    });
    if (!ok) return;

    const items = await db.getAllWhere('items', 'by_chapterId', row.chapter.id);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.thumbAssetId) await db.remove('assets', it.thumbAssetId);
      if (it.imageAssetId) await db.remove('assets', it.imageAssetId);
      await db.remove('items', it.id);
    }
    await db.remove('chapters', row.chapter.id);

    App.ui.toast('已删除');
    await render({ groupId: group.id });
  }

  App.features.chapters = { render: render };
})();
