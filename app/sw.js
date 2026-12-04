/* WordCards Service Worker
   目标：装到主屏后断网也能打开。
   策略：网络优先、缓存兜底。带 ?t= 或 cache:'reload' 的请求视为「强制要新的」，
        直接走网络并顺手更新缓存（首页下拉刷新就是靠这个拿到新版本）。 */

const CACHE = 'wordcards-v7';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/css/theme.css',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-512-maskable.png',
  './assets/icons/apple-touch-icon.png',
  './assets/sounds/tick.wav',
  './assets/sounds/ding.wav',
  './src/ui/dom.js',
  './src/core/capability.js',
  './src/core/db.js',
  './src/core/persist.js',
  './src/core/image.js',
  './src/core/dict.js',
  './src/core/keys.js',
  './src/core/photo.js',
  './src/core/sound.js',
  './src/core/speech.js',
  './src/core/zip.js',
  './src/core/backup.js',
  './src/ui/components/toast.js',
  './src/ui/components/dialog.js',
  './src/ui/components/sheet.js',
  './src/ui/components/refresh.js',
  './src/ui/shell.js',
  './src/router.js',
  './src/features/F001/groups.js',
  './src/features/F002/chapters.js',
  './src/features/F003/items.js',
  './src/features/F004/play.js',
  './src/features/F005/settings.js',
  './src/features/F006/import.js',
  './data/dict.json',
  './data/emoji.json',
  './src/main.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // 单个文件失败不该让整次安装失败，所以逐个加
      return Promise.all(SHELL.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE) return caches.delete(k);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function cacheKey(url) {
  // 丢掉查询串，避免 ?t= 每次刷新都堆一份新缓存
  return url.origin + url.pathname;
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const key = cacheKey(url);

  event.respondWith(
    fetch(request).then(function (response) {
      if (response && response.status === 200 && response.type === 'basic') {
        const copy = response.clone();
        caches.open(CACHE).then(function (cache) {
          cache.put(key, copy).catch(function () {});
        });
      }
      return response;
    }).catch(function () {
      // 断网：走缓存；导航请求兜底回 index.html
      return caches.match(key).then(function (hit) {
        if (hit) return hit;
        if (request.mode === 'navigate') {
          return caches.match(cacheKey(new URL('./index.html', self.location.href))).then(function (page) {
            return page || Response.error();
          });
        }
        return Response.error();
      });
    })
  );
});
