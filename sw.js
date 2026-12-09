// 오프라인에서도 앱이 열리도록 파일을 캐시해요.
// 파일을 고치면 VERSION 숫자를 올려야 아이폰에 새 버전이 반영돼요.
const VERSION = 'scrollog-v10';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'ai.js', 'chat.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// 네트워크 우선, 안 되면 캐시
self.addEventListener('fetch', e => {
  // 우리 사이트 파일만 캐시해요 (Claude API, SDK 다운로드는 건드리지 않음)
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(VERSION).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request))
  );
});
