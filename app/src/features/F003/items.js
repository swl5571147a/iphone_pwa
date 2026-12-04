(function () {
  'use strict';
  window.App = window.App || {};
  App.features = App.features || {};

  // ============================================================
  // F003 条目管理 —— 目前只是占位页
  // 路由：#/c/:chapterId
  // 从章节「⋯ → 编辑条目」进来，先确认导航与标题可用，功能等 F003 实现。
  // ============================================================

  const el = App.dom.el;
  const db = App.db;

  async function render(params) {
    const chapter = await db.get('chapters', params.chapterId);
    if (!chapter) {
      App.ui.toast('章节不存在');
      App.router.go('/');
      return;
    }

    App.ui.shell.setHeader({
      title: chapter.title,
      back: function () { App.router.go('/g/' + encodeURIComponent(chapter.groupId)); }
    });

    const count = await db.countWhere('items', 'by_chapterId', chapter.id);

    App.ui.shell.mount(el('div', { class: 'empty' }, [
      el('div', { class: 'empty-title', text: count ? '共 ' + count + ' 条数据' : '还没有数据' }),
      el('div', { class: 'empty-sub', text: '条目管理（F003）开发中' })
    ]));
  }

  App.features.items = { render: render };
})();
