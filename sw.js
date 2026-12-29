// 정적 자산 캐시. 자산을 바꿔 올릴 때는 VERSION을 올린다.
const PREFIX = "hansol-recite-academy-";
const VERSION = "v2.0.0";
const CACHE = PREFIX + VERSION;
const CORE = [
  "./index.html",
  "./manifest.webmanifest",
  "./css/academy.css",
  "./js/academy.js",
  "./js/dom.js",
  "./js/data/curriculum.js",
  "./js/core/codes.js",
  "./js/core/csv.js",
  "./js/core/feedback.js",
  "./js/core/format.js",
  "./js/core/progress.js",
  "./js/core/sms.js",
  "./js/core/storage.js",
  "./js/core/submission.js",
  "./js/core/textcode.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];
const STATIC_RE = /\.(?:css|js|png|webmanifest|html)$/;

const OFFLINE_HTML = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>오프라인 안내</title><link rel="stylesheet" href="./css/academy.css"></head>
<body><main class="wrap section"><div class="card"><h1>인터넷 연결이 끊겼어요</h1>
<p>와이파이나 데이터 연결을 확인한 뒤 다시 열어 주세요. 이 브라우저에 저장된 기록은 그대로 남아 있습니다.</p>
<a class="btn btn-main" href="./index.html">다시 열기</a></div></main></body></html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  // 같은 주소의 형제 앱 캐시는 건드리지 않고 이 앱의 예전 캐시만 지운다
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 연결되면 항상 최신 파일을, 끊기면 캐시를 쓴다.
// HTML과 모듈을 같은 방식으로 다뤄 새 화면과 옛 스크립트가 섞이지 않게 한다.
async function networkFirst(request, isPage) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && !response.redirected && !new URL(request.url).search) await cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (!isPage) return Response.error();
    const isRoot = new URL(request.url).pathname === new URL("./", self.registration.scope).pathname;
    const home = isRoot ? await cache.match("./index.html") : null;
    return home || new Response(OFFLINE_HTML, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (!url.href.startsWith(self.registration.scope)) return;
  const isPage = request.mode === "navigate";
  if (!isPage && !STATIC_RE.test(url.pathname)) return;
  event.respondWith(networkFirst(request, isPage));
});
