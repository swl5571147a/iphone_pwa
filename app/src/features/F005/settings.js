(function () {
  'use strict';
  window.App = window.App || {};
  App.features = App.features || {};

  // ============================================================
  // F005 设置与外观
  // 路由：#/settings
  // 外观（浅色 / 深色，手动切换，不跟系统）、存储、备份、关于
  // ============================================================

  const el = App.dom.el;
  const db = App.db;

  // 换音色时念这一句供试听
  const PREVIEW_TEXT = 'WordCards';

  function goHome() {
    App.router.go('/');
  }

  async function currentTheme() {
    try {
      const rec = await db.get('meta', 'theme');
      if (rec && (rec.value === 'dark' || rec.value === 'light')) return rec.value;
    } catch (e) {}
    return 'light';
  }

  async function render() {
    App.ui.shell.setHeader({ title: '设置', back: goHome });

    const theme = await currentTheme();
    const voice = await speechPrefs();
    const pref = { rate: voice.rate };
    const counts = {
      groups: await db.count('groups'),
      chapters: await db.count('chapters'),
      items: await db.count('items')
    };
    const est = await App.persist.estimate();
    const px = await pixabayState();

    const wrap = el('div', { class: 'page settings' }, [
      section('外观', [
        el('div', { class: 'settings-row settings-row-plain' }, [
          el('div', { class: 'settings-row-main' }, [
            el('div', { class: 'settings-row-title', text: '主题' })
          ]),
          segmented(theme)
        ])
      ], '默认浅色。这里选什么就用什么，不跟随系统。'),

      section('朗读与节奏', [
        el('div', { class: 'settings-row settings-row-plain' }, [
          el('div', { class: 'settings-row-main' }, [
            el('div', { class: 'settings-row-title', text: '朗读' }),
            el('div', { class: 'settings-row-sub', text: '先读提问，揭晓时读单词' })
          ]),
          voiceSwitch(voice.on)
        ]),
        voiceRow(voice.voiceURI, pref),
        sliderBlock({
          title: '语速',
          min: App.speech.RATE_MIN,
          max: App.speech.RATE_MAX,
          step: 0.05,
          value: voice.rate,
          format: function (v) { return v.toFixed(2) + '×'; },
          save: function (v) {
            pref.rate = v;
            db.put('meta', { key: 'speechRate', value: v }).catch(function () {});
          }
        }),
        sliderBlock({
          title: '读完单词后停顿',
          min: 1,
          max: 8,
          step: 0.5,
          value: voice.hold,
          format: function (v) { return v.toFixed(1) + ' 秒'; },
          save: function (v) { db.put('meta', { key: 'holdSec', value: v }).catch(function () {}); }
        })
      ], App.speech.available()
        ? '用系统语音读英文，不联网。关掉朗读后就是纯计时模式。'
        : '这台设备没有可用的语音，朗读会一直不生效。'),

      section('图片源', pixabayRows(px), '批量添加时用 Pixabay 搜图。一个 Key 每天 100 次搜索；用完可以再添加一个，随时切换。'),

      section('存储', [        el('div', { class: 'settings-row settings-row-plain' }, [
          el('div', { class: 'settings-row-main' }, [
            el('div', { class: 'settings-row-title', text: '本机占用' }),
            el('div', {
              class: 'settings-row-sub',
              text: counts.groups + ' 个分组 · ' + counts.chapters + ' 个章节 · ' + counts.items + ' 条数据'
            })
          ]),
          el('div', {
            class: 'settings-row-value',
            text: est ? App.persist.formatBytes(est.usage) : '—'
          })
        ])
      ], '数据只存在这台设备上，不会上传。换手机或清理浏览器数据前，请先导出备份。'),

      section('备份', [
        row({
          title: '导出备份',
          sub: '打包成一个 zip，存到「文件」App',
          onClick: function () { App.backup.exportNow(); }
        }),
        row({
          title: '导入备份',
          sub: '选一个备份 zip，整库覆盖',
          onClick: function () { App.backup.importNow(); }
        })
      ]),

      section('关于', [
        el('div', { class: 'settings-row settings-row-plain' }, [
          el('div', { class: 'settings-row-main' }, [
            el('div', { class: 'settings-row-title', text: 'WordCards' }),
            el('div', { class: 'settings-row-sub', text: '版本 ' + App.VERSION })
          ])
        ])
      ], '看图记单词：分组 → 章节 → 条目。每条含图片、中文名、英文名、音标。')
    ]);

    App.ui.shell.mount(wrap);
  }

  // ---------- 图片源（Pixabay Key，可存多个） ----------

  async function pixabayState() {
    const keys = await App.pxkeys.list();
    const active = await App.pxkeys.active();
    const list = [];
    for (let i = 0; i < keys.length; i++) {
      list.push({ rec: keys[i], used: await App.pxkeys.usedBy(keys[i].id) });
    }
    return {
      list: list,
      activeId: active ? active.id : '',
      total: await App.pxkeys.usedTotal()
    };
  }

  function maskKey(k) {
    const s = String(k || '');
    return s.slice(0, 9) + '…' + s.slice(-4);
  }

  function pixabayRows(state) {
    const rows = [];

    if (!state.list.length) {
      rows.push(el('div', { class: 'settings-row settings-row-plain' }, [
        el('div', { class: 'settings-row-main' }, [
          el('div', { class: 'settings-row-title', text: '还没有 Key' }),
          el('div', { class: 'settings-row-sub', text: '不配也能用，图片全部用 emoji' })
        ])
      ]));
    }

    state.list.forEach(function (item) {
      const isActive = item.rec.id === state.activeId;
      const rec = item.rec;
      const used = item.used;

      const left = el('div', { class: 'key-main' }, [
        el('div', { class: 'key-name', text: rec.label || maskKey(rec.key) }),
        el('div', { class: 'key-sub', text: '今日 ' + used + ' / ' + App.pxkeys.LIMIT + ' · ' + maskKey(rec.key) })
      ]);

      const del = el('button', {
        class: 'key-del',
        type: 'button',
        text: '删除',
        onclick: async function (e) {
          e.stopPropagation();
          const ok = await App.ui.confirm({
            title: '删除这个 Key？',
            message: '删除后不影响已导入的数据。',
            confirmText: '删除',
            danger: true
          });
          if (!ok) return;
          await App.pxkeys.remove(rec.id);
          await render();
        }
      });

      const wrap = el('div', {
        class: 'key-row',
        role: 'button',
        onclick: async function () {
          if (isActive) return;
          await App.pxkeys.setActive(rec.id);
          App.ui.toast('已切换到 ' + (rec.label || maskKey(rec.key)));
          await render();
        }
      }, [
        left,
        isActive ? el('div', { class: 'key-badge', text: '当前' }) : el('div', { class: 'import-tag', text: '点此切换' }),
        del
      ]);

      rows.push(wrap);
    });

    rows.push(el('div', {
      class: 'settings-row',
      role: 'button',
      tabindex: '0',
      onclick: async function () {
        const value = await App.ui.promptText({
          title: '添加 Pixabay Key',
          placeholder: '形如 58989992-cc8a23216b2e831b63caa2b93',
          confirmText: '添加',
          maxLength: 64
        });
        if (!value) return;
        try {
          await App.pxkeys.add(value.trim(), '');
          App.ui.toast('已添加');
          await render();
        } catch (e) {
          App.ui.toast(e.message || '添加失败');
        }
      }
    }, [
      el('div', { class: 'settings-row-main' }, [
        el('div', { class: 'settings-row-title', text: '添加 Key' }),
        el('div', { class: 'settings-row-sub', text: 'pixabay.com 免费注册后可在个人页看到' })
      ]),
      el('span', { class: 'chevron' })
    ]));

    rows.push(el('div', { class: 'settings-row settings-row-plain' }, [
      el('div', { class: 'settings-row-main' }, [
        el('div', { class: 'settings-row-title', text: '今日共用' }),
        el('div', { class: 'settings-row-sub', text: state.list.length ? '所有 Key 合计 ' + state.total + ' 次搜索' : '—' })
      ])
    ]));

    return rows;
  }

  function section(title, rows, tip) {
    const card = el('div', { class: 'settings-card' }, rows);
    const box = el('div', { class: 'settings-section' }, [
      el('div', { class: 'settings-label', text: title }),
      card
    ]);
    if (tip) box.appendChild(el('div', { class: 'settings-tip', text: tip }));
    return box;
  }

  function row(opts) {
    return el('div', { class: 'settings-row', role: 'button', tabindex: '0', onclick: opts.onClick }, [
      el('div', { class: 'settings-row-main' }, [
        el('div', { class: 'settings-row-title', text: opts.title }),
        opts.sub ? el('div', { class: 'settings-row-sub', text: opts.sub }) : null
      ]),
      el('span', { class: 'chevron' })
    ]);
  }

  async function speechPrefs() {
    let on = true;
    let rate = 1.0;
    let hold = 3.0;
    let voiceURI = '';
    try {
      const rec = await db.get('meta', 'speech');
      if (rec && rec.value === false) on = false;
      const r = await db.get('meta', 'speechRate');
      if (r && typeof r.value === 'number') rate = App.speech.clampRate(r.value);
      const h = await db.get('meta', 'holdSec');
      if (h && typeof h.value === 'number') hold = Math.min(8, Math.max(1, h.value));
      const v = await db.get('meta', 'voiceURI');
      if (v && typeof v.value === 'string') voiceURI = v.value;
    } catch (e) {}
    return { on: on, rate: rate, hold: hold, voiceURI: voiceURI };
  }

  function voiceSwitch(initial) {
    let on = initial;

    const knob = el('span', { class: 'switch-knob' });
    const sw = el('button', {
      class: 'switch' + (on ? ' is-on' : ''),
      type: 'button',
      role: 'switch',
      'aria-checked': on ? 'true' : 'false',
      'aria-label': '朗读',
      onclick: async function (e) {
        e.stopPropagation();
        on = !on;
        sw.classList.toggle('is-on', on);
        sw.setAttribute('aria-checked', on ? 'true' : 'false');
        try {
          await db.put('meta', { key: 'speech', value: on });
        } catch (err) {}
        if (!on) App.speech.cancel();
      }
    }, [knob]);

    return sw;
  }

  // 音色：列系统里可用的英文语音，选完立即能听出来
  function voiceRow(current, pref) {
    const list = App.speech.listVoices();

    const select = el('select', { class: 'voice-select', 'aria-label': '音色' });
    select.appendChild(el('option', { value: '', text: '自动（系统默认）' }));
    list.forEach(function (v) {
      const label = v.name + (v.lang ? ' · ' + v.lang : '');
      select.appendChild(el('option', { value: v.voiceURI, text: label }));
    });
    select.value = current || '';

    // 关键：这里到 speak 之间不能有任何 await。
    // iOS 只认「手势处理函数里同步调起的第一次 speak」，
    // 中间插一个 await（比如去读语速）手势就没了，于是静默失败。
    function preview() {
      App.speech.speak(PREVIEW_TEXT, { rate: pref.rate, voiceURI: select.value });
    }

    select.addEventListener('change', function () {
      db.put('meta', { key: 'voiceURI', value: select.value }).catch(function () {});
      preview();
    });

    const tryBtn = el('button', {
      class: 'voice-try',
      type: 'button',
      text: '试听',
      onclick: function (e) {
        e.stopPropagation();
        preview();
      }
    });

    return el('div', { class: 'settings-row settings-row-plain settings-row-pick' }, [
      el('div', { class: 'settings-row-main' }, [
        el('div', { class: 'settings-row-title', text: '音色' }),
        el('div', {
          class: 'settings-row-sub',
          text: list.length ? list.length + ' 个可选' : '系统里还没有英文语音'
        })
      ]),
      tryBtn,
      select
    ]);
  }

  function sliderBlock(opts) {
    let value = opts.value;

    const label = el('span', { class: 'rate-value', text: opts.format(value) });

    const slider = el('input', {
      class: 'rate-slider',
      type: 'range',
      min: String(opts.min),
      max: String(opts.max),
      step: String(opts.step),
      value: String(value),
      'aria-label': opts.title
    });

    slider.addEventListener('input', function () {
      label.textContent = opts.format(Number(slider.value));
    });

    let saveTimer = 0;
    slider.addEventListener('change', function () {
      value = Number(slider.value);
      label.textContent = opts.format(value);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () { opts.save(value); }, 200);
    });

    return el('div', { class: 'settings-row settings-row-plain settings-row-block' }, [
      el('div', { class: 'rate-head' }, [
        el('div', { class: 'settings-row-main' }, [
          el('div', { class: 'settings-row-title', text: opts.title })
        ]),
        label
      ]),
      slider
    ]);
  }

  function segmented(current) {
    let theme = current;

    const light = el('button', {
      class: 'seg-btn' + (theme === 'light' ? ' is-on' : ''),
      type: 'button',
      text: '浅色',
      onclick: function () { setTheme('light'); }
    });
    const dark = el('button', {
      class: 'seg-btn' + (theme === 'dark' ? ' is-on' : ''),
      type: 'button',
      text: '深色',
      onclick: function () { setTheme('dark'); }
    });

    async function setTheme(next) {
      if (next === theme) return;
      theme = next;
      light.classList.toggle('is-on', next === 'light');
      dark.classList.toggle('is-on', next === 'dark');
      try {
        await db.put('meta', { key: 'theme', value: next });
      } catch (e) {}
      if (App.theme && App.theme.apply) await App.theme.apply();
    }

    return el('div', { class: 'seg' }, [light, dark]);
  }

  App.features.settings = { render: render };
})();
