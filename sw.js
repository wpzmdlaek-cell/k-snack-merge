/* 야식 대통합! K-간식 합치기 — 서비스 워커 (오프라인 플레이)
 *
 * 캐시 전략
 *  - HTML(navigate): 네트워크 우선 → 실패 시 캐시 (새 배포가 바로 반영된다)
 *  - 정적 자산: 캐시 우선. 자산 URL 에는 ?v=N 버전이 붙어 있어(예: game.js?v=10)
 *    버전을 올리면 이전 캐시와 키가 달라져 자동으로 새 파일을 받아온다.
 *    ⚠️ ignoreSearch 로 검색하면 ?v=4 같은 예전 캐시가 다시 잡히므로 쓰지 않는다.
 */
const VERSION = '10';
const CACHE = 'ksnack-v10';
const ASSETS = [
  './',
  './index.html',
  './style.css?v=10',
  './art.js?v=10',
  './audio.js?v=10',
  './rank.js?v=10',
  './battle.js?v=10',
  './game.js?v=10',
  './matter.min.js?v=10',
  './manifest.json?v=10',
  './v_1.mp3',
  './v_2.mp3',
  './v_3.mp3',
  './v_4.mp3',
  './v_5.mp3',
  './v_6.mp3',
  './v_7.mp3',
  './v_8.mp3',
  './v_9.mp3',
  './v_10.mp3',
  './jua-korean.woff2',
  './jua-latin.woff2',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS))
      .catch(() => {})            // 일부 자산 실패해도 설치는 계속
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
