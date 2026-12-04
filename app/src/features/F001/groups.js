(function () {
  'use strict';
  window.App = window.App || {};
  App.features = App.features || {};

  // ============================================================
  // F001 分组管理
  // 列表 / 新建 / 重命名 / 删除（级联章节与条目）
  // ============================================================

  const el = App.dom.el;
  const db = App.db;

  const NAME_MAX = 30;

  async function render() {
    App.ui.shell.setHeader({
      title: '分组',
      action: { label: '+', handler: openCreate }
    });

    const groups = db.sortByOrder(await db.getAll('groups'));
    const chapters = await db.getAll('chapters');

    const counts = {};
    chapters.forEach(function (c) {
      counts[c.groupId] = (counts[c.groupId] || 0) + 1;
    });

    if (!groups.length) {
      App.ui.shell.mount(el('div', { class: 'page' }, [
        emptyState(),
        settingsEntry()
      ]));
      return;
    }

    const list = el('div', { class: 'list' });
    groups.forEach(function (g) {
      list.appendChild(row(g, counts[g.id] || 0));
    });

    const wrap = el('div', { class: 'page' }, [list, settingsEntry()]);
    App.ui.shell.mount(wrap);
  }

  function settingsEntry() {
    return el('div', { class: 'list list-settings' }, [
      el('div', {
        class: 'row',
        onclick: function () { App.router.go('/settings'); }
      }, [
        el('div', { class: 'row-main' }, [
          el('div', { class: 'row-title', text: '设置' }),
          el('div', { class: 'row-sub', text: '外观 · 备份 · 关于' })
        ]),
        el('span', { class: 'chevron' })
      ])
    ]);
  }

  function row(group, chapterCount) {
    const more = el('button', {
      class: 'row-more',
      type: 'button',
      'aria-label': '更多',
      text: '⋯',
      onclick: function (e) {
        e.stopPropagation();
        openActions(group);
      }
    });

    return el('div', {
      class: 'row',
      onclick: function () {
        App.router.go('/g/' + encodeURIComponent(group.id));
      }
    }, [
      el('div', { class: 'row-main' }, [
        el('div', { class: 'row-title', text: group.name }),
        el('div', { class: 'row-sub', text: chapterCount + ' 节' })
      ]),
      more,
      el('span', { class: 'chevron' })
    ]);
  }

  function emptyState() {
    return el('div', { class: 'empty' }, [
      el('div', { class: 'empty-title', text: '还没有分组' }),
      el('div', { class: 'empty-sub', text: '点右上角 + 新建' })
    ]);
  }

  async function openCreate() {
    const name = await App.ui.promptText({
      title: '新建分组',
      placeholder: '如 厨房用品',
      maxLength: NAME_MAX,
      confirmText: '保存'
    });
    if (!name) return;

    const order = await db.nextOrder('groups');
    await db.put('groups', { name: name, order: order });
    App.ui.toast('已创建');
    await render();
  }

  async function openActions(group) {
    const action = await App.ui.actionSheet([
      { label: '重命名', value: 'rename' },
      { label: '删除', value: 'delete', danger: true }
    ]);
    if (!action) return;

    if (action === 'rename') return rename(group);
    if (action === 'delete') return removeGroup(group);
  }

  async function rename(group) {
    const name = await App.ui.promptText({
      title: '重命名分组',
      value: group.name,
      maxLength: NAME_MAX,
      confirmText: '保存'
    });
    if (!name || name === group.name) return;
    await db.put('groups', Object.assign({}, group, { name: name }));
    App.ui.toast('已重命名');
    await render();
  }

  async function removeGroup(group) {
    const chapters = await db.getAllWhere('chapters', 'by_groupId', group.id);
    const chapterIds = chapters.map(function (c) { return c.id; });

    let itemCount = 0;
    for (let i = 0; i < chapterIds.length; i++) {
      itemCount += await db.countWhere('items', 'by_chapterId', chapterIds[i]);
    }

    const parts = [];
    if (chapters.length) parts.push(chapters.length + ' 个章节');
    if (itemCount) parts.push(itemCount + ' 条数据');
    const detail = parts.length ? '该分组下的 ' + parts.join('和') + '会一起删除，无法恢复。' : '删除后无法恢复。';

    const ok = await App.ui.confirm({
      title: '删除分组「' + group.name + '」？',
      message: detail,
      confirmText: '删除',
      danger: true
    });
    if (!ok) return;

    // 业务层显式级联：先删条目，再删章节，最后删分组
    for (let i = 0; i < chapterIds.length; i++) {
      const items = await db.getAllWhere('items', 'by_chapterId', chapterIds[i]);
      for (let j = 0; j < items.length; j++) {
        await db.remove('items', items[j].id);
      }
      await db.remove('chapters', chapterIds[i]);
    }
    await db.remove('groups', group.id);

    App.ui.toast('已删除');
    await render();
  }

  App.features.groups = { render: render };
})();
