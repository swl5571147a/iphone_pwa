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
    const counts = {
      groups: await db.count('groups'),
      chapters: await db.count('chapters'),
      items: await db.count('items')
    };
    const est = await App.persist.estimate();

    const wrap = el('div', { class: 'page settings' }, [
      section('外观', [
        el('div', { class: 'settings-row settings-row-plain' }, [
          el('div', { class: 'settings-row-main' }, [
            el('div', { class: 'settings-row-title', text: '主题' })
          ]),
          segmented(theme)
        ])
      ], '默认浅色。这里选什么就用什么，不跟随系统。'),

      section('朗读', [
        el('div', { class: 'settings-row settings-row-plain' }, [
          el('div', { class: 'settings-row-main' }, [
            el('div', { class: 'settings-row-title', text: '朗读' }),
            el('div', { class: 'settings-row-sub', text: '先读提问，揭晓时读单词' })
          ]),
          voiceSwitch(voice.on)
        ]),
        rateBlock(voice.rate)
      ], App.speech.available()
        ? '用系统语音读英文，不联网。关掉后就是纯计时模式。'
        : '这台设备没有可用的语音，朗读会一直不生效。'),

      section('存储', [
        el('div', { class: 'settings-row settings-row-plain' }, [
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
    try {
      const rec = await db.get('meta', 'speech');
      if (rec && rec.value === false) on = false;
      const r = await db.get('meta', 'speechRate');
      if (r && typeof r.value === 'number') rate = App.speech.clampRate(r.value);
    } catch (e) {}
    return { on: on, rate: rate };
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

  function rateBlock(initial) {
    let value = initial;

    const label = el('span', { class: 'rate-value', text: value.toFixed(2) + '×' });

    const slider = el('input', {
      class: 'rate-slider',
      type: 'range',
      min: String(App.speech.RATE_MIN),
      max: String(App.speech.RATE_MAX),
      step: '0.05',
      value: String(value),
      'aria-label': '语速'
    });

    slider.addEventListener('input', function () {
      label.textContent = Number(slider.value).toFixed(2) + '×';
    });

    let saveTimer = 0;
    slider.addEventListener('change', function () {
      value = App.speech.clampRate(slider.value);
      label.textContent = value.toFixed(2) + '×';
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        db.put('meta', { key: 'speechRate', value: value }).catch(function () {});
      }, 200);
    });

    return el('div', { class: 'settings-row settings-row-plain settings-row-block' }, [
      el('div', { class: 'rate-head' }, [
        el('div', { class: 'settings-row-main' }, [
          el('div', { class: 'settings-row-title', text: '语速' })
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
