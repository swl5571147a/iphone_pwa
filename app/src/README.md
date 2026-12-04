# src 分层约定

三条硬规则，写代码前先看一眼：

1. **`core/` 不碰 DOM。** 禁止出现 `document`、`window.alert`、DOM 操作。唯一例外是 `persist.js` 读 `navigator.storage`。
2. **`features/` 不直接开 IndexedDB。** 一律走 `core/db.js` 暴露的方法；否则导出备份必然漏表。
3. **`ui/` 不做业务判断。** 只呈现、只转发事件；`ui/` 里出现"保存到数据库"就算越界。

## 脚本加载方式

用传统 `<script defer>`，**不用 ES Module**——`file://` 下 module 会被 CORS 拒绝，双击 `index.html` 就白屏。

所有代码挂在一个全局命名空间 `App` 下：

```js
window.App = window.App || {};
window.App.db = { /* ... */ };
```

加载顺序写死在 `app/index.html` 底部，**顺序即依赖**。新增文件时同步把 `<script>` 加进那一列。

| 目录 | 命名空间 | 放什么 |
|---|---|---|
| `core/` | `App.capability` `App.db` `App.persist` `App.backup` `App.restore` | 能力探测、存储、备份导入 |
| `ui/` | `App.ui.shell` `App.ui.components` | 页面骨架、导航、统一提示、复用组件 |
| `features/` | `App.features.Fxxx` | 按编号一目录，放该功能的视图与流程 |
| `main.js` | — | 启动顺序、装配，必须最后加载 |

启动顺序见 `docs/02-架构与技术方案.md` 第 4 节；双模式设计见第 1.1 节。
