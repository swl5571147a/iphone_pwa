(function () {
  'use strict';
  window.App = window.App || {};
  App.features = App.features || {};

  // ============================================================
  // F006 批量添加
  // 路由：#/import/:chapterId
  // 粘贴 → 解析预览 → 逐条补图写入。
  // 中文/音标来自本地词典（data/dict.json），图片来自 Pixabay，
  // 取不到就退 emoji，再退灰色占位；三者都不会让导入中断。
  // 一次最多 12 条。
  // ============================================================

  const el = App.dom.el;
  const db = App.db;

  const MAX_ROWS = 12;
  const ICON_PHOTO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.2 3.2 2.6L16 11l4 3.4"/></svg>';

  const CN_RE = /[\u4e00-\u9fa5]/;
  const IPA_RE = /[\/ˈˌəʃɪʊθðŋæɑɔɜːʌʒʤʧ]/;

  let chapter = null;
  let rows = [];
  let step = 'paste';
  let busy = false;

  function goChapter() {
    App.router.go('/c/' + encodeURIComponent(chapter.id));
  }

  function hasCN(s) { return CN_RE.test(s); }

  function looksIpa(s) {
    if (/^\/.*\/$/.test(s.trim())) return true;
    return IPA_RE.test(s) && !/[a-zA-Z]{4,}/.test(s.replace(/[\/ˈˌː]/g, ''));
  }

  function looksEn(s) {
    return /^[a-zA-Z][a-zA-Z'\- .]*$/.test(s) && !looksIpa(s);
  }

  // 一行拆成若干段：制表符 > 中文逗号 > 英文逗号 > 连续空格
  function splitParts(line) {
    const seps = ['\t', '，', ',', '  '];
    for (let i = 0; i < seps.length; i++) {
      if (line.indexOf(seps[i]) >= 0) {
        const parts = line.split(seps[i]).map(function (s) { return s.trim(); }).filter(Boolean);
        if (parts.length >= 2) return parts;
      }
    }
    // 「ice cream 冰淇淋」这类：前段英文、后段中文
    const mixed = line.match(/^([a-zA-Z][a-zA-Z'\- ]*?)\s+([\u4e00-\u9fa5][\s\S]*)$/);
    if (mixed) return [mixed[1].trim(), mixed[2].trim()];
    const mixed2 = line.match(/^([\u4e00-\u9fa5][\s\S]*?)\s+([a-zA-Z][a-zA-Z'\- ]*)$/);
    if (mixed2) return [mixed2[1].trim(), mixed2[2].trim()];
    return [line];
  }

  async function parse(text) {
    await App.dict.ready();

    const lines = String(text || '')
      .split(/\r?\n/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s && s.charAt(0) !== '#'; });

    if (!lines.length) {
      App.ui.toast('先粘贴几个单词');
      return null;
    }
    if (lines.length > MAX_ROWS) {
      App.ui.toast('一次最多 ' + MAX_ROWS + ' 条，当前 ' + lines.length + ' 条');
      return null;
    }

    const out = [];
    const seenZh = new Set();

    lines.forEach(function (line) {
      let en = '';
      let zh = '';
      let ipa = '';

      splitParts(line).forEach(function (part) {
        if (!en && looksEn(part)) { en = part.toLowerCase().replace(/\s+/g, ' '); return; }
        if (!zh && hasCN(part)) { zh = part; return; }
        if (!ipa) { ipa = part; }
      });

      // 只有中文 → 反查英文
      let note = '';
      if (!en && zh) {
        const cands = App.dict.reverse(zh);
        if (cands.length) {
          en = cands[0].en;
          ipa = ipa || cands[0].ipa;
          if (cands[0].zh !== zh) note = '英文是自动选的，请确认';
        }
      }

      // 整行当英文 → 查中文
      if (!en && !zh) {
        const raw = line.toLowerCase().replace(/\s+/g, ' ');
        const hit = App.dict.lookup(raw);
        if (hit) {
          en = hit.en;
          zh = hit.zh;
          ipa = ipa || hit.ipa;
        } else if (looksEn(line)) {
          en = raw;
        }
      }

      if (en && (!zh || !ipa)) {
        const hit = App.dict.lookup(en);
        if (hit) {
          zh = zh || hit.zh;
          ipa = ipa || hit.ipa;
        }
      }

      // 短语词典里没有时，再拿中文反查一次音标
      if (!ipa && zh) {
        const back = App.dict.reverse(zh);
        if (back.length) ipa = back[0].ipa;
      }

      ipa = ipa ? ipa.replace(/^\/+|\/+$/g, '') : '';
      if (ipa) ipa = '/' + ipa + '/';

      if (!en && !zh) return;
      if (zh && seenZh.has(zh)) {
        out.push({ en: en, zh: zh, ipa: ipa, dup: true, note: '和上面重复，不会导入' });
        return;
      }
      if (zh) seenZh.add(zh);

      const emoji = App.dict.emojiFor(en, zh);
      const missing = [];
      if (!en) missing.push('英文');
      if (!zh) missing.push('中文');
      if (!ipa) missing.push('音标');

      out.push({
        en: en,
        zh: zh,
        ipa: ipa,
        emoji: emoji,
        missing: missing,
        block: !en || !zh,
        note: note,
        dup: false,
        plan: 'blank'
      });
    });

    return out;
  }

  async function decidePlans(list) {
    const key = await App.pxkeys.active();
    list.forEach(function (r) {
      if (r.dup) { r.plan = 'dup'; return; }
      if (r.block) { r.plan = 'incomplete'; return; }
      if (!r.emoji) { r.plan = 'blank'; return; }
      r.plan = key ? 'photo' : 'emoji';
    });
    return !!key;
  }

  // ---------- 视图 ----------

  function paint() {
    const hasPreview = step === 'preview' && rows.length > 0;

    App.ui.shell.setHeader({
      title: '批量添加',
      back: function () {
        if (step === 'preview') { step = 'paste'; paint(); return; }
        goChapter();
      },
      actions: [{
        label: hasPreview ? '导入' : '下一步',
        handler: function () {
          if (busy) return;
          if (hasPreview) startImport();
          else doParse();
        }
      }]
    });

    const page = el('div', { class: 'page import-page' });
    page.appendChild(hasPreview ? previewView() : pasteView());
    App.ui.shell.mount(page);
  }

  function pasteView() {
    const box = el('textarea', {
      class: 'import-textarea',
      placeholder: 'wine 葡萄酒\napple\nice cream 冰淇淋\n杯子\n…'
    });
    box.value = lastText;

    return el('div', null, [
      el('div', { class: 'import-block' }, [box]),
      el('div', { class: 'import-tip' }, [
        el('div', { text: '每行一条，最多 ' + MAX_ROWS + ' 条。下面四种写法都行：' }),
        el('div', { text: 'wine 葡萄酒 / 葡萄酒 / wine / wine /waɪn/ 葡萄酒' }),
        el('div', { text: '中文和音标会自动从本地词典补上；图片优先联网抓，抓不到用 emoji。' })
      ])
    ]);
  }

  // 从预览退回粘贴时保留原文
  let lastText = '';

  function previewView() {
    const counts = { photo: 0, emoji: 0, blank: 0, incomplete: 0, dup: 0 };
    rows.forEach(function (r) { counts[r.plan] = (counts[r.plan] || 0) + 1; });

    const list = el('div', { class: 'import-block' });
    const head = el('div', { class: 'import-head' }, [
      el('div', { text: '共 ' + rows.length + ' 条' }),
      el('div', { text: '照片 ' + counts.photo + ' · emoji ' + counts.emoji + ' · 待补 ' + (counts.blank + counts.incomplete + counts.dup) })
    ]);
    list.appendChild(head);

    rows.forEach(function (r, i) {
      const thumb = el('div', { class: 'import-thumb' });
      if (r.emoji) thumb.textContent = r.emoji;
      else thumb.appendChild(App.dom.icon(ICON_PHOTO));

      const sub = [];
      if (r.zh) sub.push(r.zh);
      if (r.ipa) sub.push(r.ipa);
      else if (r.missing.indexOf('音标') >= 0) sub.push('缺音标，导入后补');
      if (r.note) sub.push(r.note);

      const tag = tagFor(r);

      const remove = el('button', {
        class: 'import-remove',
        type: 'button',
        text: '×',
        onclick: function () {
          rows.splice(i, 1);
          if (!rows.length) { step = 'paste'; }
          paint();
        }
      });

      list.appendChild(el('div', { class: 'import-row' }, [
        thumb,
        el('div', { class: 'import-main' }, [
          el('div', { class: 'import-en', text: r.en || r.zh || '(空)' }),
          el('div', { class: 'import-sub', text: sub.join('  ') || '缺字段' })
        ]),
        tag,
        remove
      ]));
    });

    const btn = el('button', {
      class: 'import-btn',
      type: 'button',
      text: '导入 ' + rows.filter(function (r) { return !r.dup && !r.block; }).length + ' 条',
      onclick: startImport
    });

    return el('div', null, [list, el('div', { class: 'import-actions' }, [btn])]);
  }

  function tagFor(r) {
    if (r.plan === 'photo') return el('div', { class: 'import-tag photo', text: '照片' });
    if (r.plan === 'emoji') return el('div', { class: 'import-tag', text: 'emoji' });
    if (r.plan === 'dup') return el('div', { class: 'import-tag warn', text: '重复' });
    if (r.plan === 'incomplete') return el('div', { class: 'import-tag warn', text: '缺' + r.missing.join('/') });
    return el('div', { class: 'import-tag warn', text: '待补图' });
  }

  async function doParse() {
    const ta = document.querySelector('.import-textarea');
    lastText = ta ? ta.value : lastText;

    const parsed = await parse(lastText);
    if (!parsed) return;

    await decidePlans(parsed);
    rows = parsed;
    step = 'preview';
    paint();
  }

  // ---------- 导入 ----------

  async function startImport() {
    if (busy || !rows.length) return;
    busy = true;

    const usable = rows.filter(function (r) { return !r.dup && !r.block; });
    if (!usable.length) {
      busy = false;
      App.ui.toast('没有可导入的条目');
      return;
    }

    const key = await App.pxkeys.active();
    let quotaOut = false;

    // 进度视图
    const label = el('div', { text: '准备中…' });
    const bar = el('i');
    App.ui.shell.mount(el('div', { class: 'page import-page' }, [
      el('div', { class: 'import-progress' }, [label, el('div', { class: 'import-bar' }, [bar])])
    ]));

    let order = await db.nextOrder('items', { index: 'by_chapterId', value: chapter.id });
    const siblings = await db.getAllWhere('items', 'by_chapterId', chapter.id);
    const existingZh = new Set(siblings.map(function (s) { return s.zh; }));

    let done = 0;
    let skipped = 0;

    for (let i = 0; i < usable.length; i++) {
      const r = usable[i];
      if (existingZh.has(r.zh)) { skipped++; continue; }

      label.textContent = '正在处理 ' + (i + 1) + ' / ' + usable.length + ' · ' + (r.en || r.zh);
      bar.style.width = Math.round((i / usable.length) * 100) + '%';

      let imageAssetId = null;
      let thumbAssetId = null;

      if (r.plan === 'photo' && key && !quotaOut) {
        const gate = await App.pxkeys.bump(key.id);
        if (!gate.ok) {
          quotaOut = true;
        } else {
          try {
            const got = await App.photo.grab(r.en, key.key);
            if (got) {
              const big = await db.put('assets', {
                blob: got.prepared.big.blob, mime: 'image/jpeg',
                bytes: got.prepared.big.blob.size,
                width: got.prepared.big.width, height: got.prepared.big.height
              });
              const thumb = await db.put('assets', {
                blob: got.prepared.thumb.blob, mime: 'image/jpeg',
                bytes: got.prepared.thumb.blob.size,
                width: got.prepared.thumb.width, height: got.prepared.thumb.height
              });
              imageAssetId = big.id;
              thumbAssetId = thumb.id;
            }
          } catch (e) {
            // 网络/密钥问题：后面全部退 emoji，不再逐条重试
            if (e && (e.status === 400 || e.status === 401 || e.status === 403)) quotaOut = true;
          }
        }
      }

      await db.put('items', {
        chapterId: chapter.id,
        imageAssetId: imageAssetId,
        thumbAssetId: thumbAssetId,
        emoji: imageAssetId ? '' : (r.emoji || ''),
        zh: r.zh,
        en: r.en,
        phonetic: r.ipa,
        order: order++
      });
      existingZh.add(r.zh);
      done++;
    }

    bar.style.width = '100%';
    busy = false;

    let msg = '已导入 ' + done + ' 条';
    if (skipped) msg += '，跳过 ' + skipped + ' 条重名';
    App.ui.toast(msg);
    if (quotaOut) {
      setTimeout(function () {
        App.ui.confirm({
          title: '今天的图片配额用完了',
          message: '一个 Key 每天 100 次搜索。后面的条目先用 emoji 占位，需要照片就去设置里换一个 Key，再重新导入缺图的条目。',
          confirmText: '去设置',
          cancelText: '知道了'
        }).then(function (ok) {
          if (ok) App.router.go('/settings');
          else goChapter();
        });
      }, 400);
    } else {
      goChapter();
    }
  }

  App.features.import6 = { render: render };

  async function render(params) {
    const found = await db.get('chapters', params.chapterId);
    if (!found) {
      App.ui.toast('章节不存在');
      App.router.go('/');
      return;
    }
    chapter = found;
    rows = [];
    step = 'paste';
    busy = false;
    App.dict.ready();
    paint();
  }
})();
