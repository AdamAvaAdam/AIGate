// Service worker tối giản để cài AIGate lên màn hình điện thoại.
// Không lưu đệm dữ liệu: mọi thứ đi thẳng lên máy chủ; chỉ khi mất mạng mới hiện trang báo.
const OFFLINE = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mất kết nối</title>
<style>body{font-family:system-ui,sans-serif;background:#0f2a22;color:#e8f3ee;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px}
.l{display:inline-grid;place-items:center;width:64px;height:64px;border-radius:16px;background:#0d6b53;color:#fff;font-weight:700;font-size:22px;margin-bottom:16px}
button{margin-top:18px;padding:10px 20px;border:0;border-radius:10px;background:#7cd6b2;color:#0f2a22;font-weight:600;font-size:15px}</style></head>
<body><div><div class="l">VT</div><h2>Chưa kết nối được</h2><p>Điện thoại đang mất mạng hoặc máy chủ chưa trả lời.<br>Kiểm tra Wi‑Fi / 4G rồi thử lại.</p><button onclick="location.reload()">Thử lại</button></div></body></html>`;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || r.mode !== 'navigate') return; // API, file, ảnh: để trình duyệt tự xử lý
  e.respondWith(fetch(r).catch(() => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});

// Nhắc việc (0.22.0): máy chủ gửi thông báo đã mã hóa, chỉ máy này đọc được
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || '⏰ Nhắc việc', {
    body: d.body || 'Anh/chị có một nhắc việc.', tag: d.tag || 'nhac', renotify: true, requireInteraction: true,
    icon: '/icon-192.png', badge: '/icon-192.png', data: { url: d.url || '/?nhac=1' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) { if (new URL(c.url).origin === url.origin) { c.postMessage({ type: 'nhac' }); return c.focus(); } }
    return self.clients.openWindow(url.href);
  })());
});
