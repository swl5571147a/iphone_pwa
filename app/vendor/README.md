# vendor 第三方库

**第三方库一律放这里，不从 CDN 引入。** 断网可用是硬要求（`01-需求规格` N-08）。

| 库 | 文件名 | 版本 | 用途 |
|---|---|---|---|
| JSZip | `jszip.min.js` | 待放 | 备份打包与解包 |

放置方式：从 JSZip 官方发行包下载 `dist/jszip.min.js`，直接放进本目录。
版本号写进本文件，升级时一并更新 `docs/08-变更日志.md`。

引入方式（写在 `app/index.html`，放在所有自有脚本之前）：

```html
<script src="./vendor/jszip.min.js"></script>
```

JSZip 挂到全局 `JSZip`，代码里直接用 `JSZip` 这个名字，不要写 `import`（它本身不是 ESM 包，本项目也不用模块）。
