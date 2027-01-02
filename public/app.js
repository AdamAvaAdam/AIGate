'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const fmtVnd = (n) => Math.round(n || 0).toLocaleString('vi-VN') + 'đ';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let me = null;
let convId = null;
let pending = []; // file đã tải lên, chờ gửi
let busy = false;

function toast(t) {
  const el = $('#toast');
  el.textContent = t;
  el.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('on'), 3500);
}

async function api(path, opts = {}) {
  const r = await fetch(path, {
    method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
    headers: { 'x-aig': '1', ...(opts.raw ? opts.headers : { 'content-type': 'application/json' }) },
    body: opts.raw ? opts.body : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const j = await r.json().catch(() => ({ error: 'Máy chủ trả lời không hợp lệ (' + r.status + ')' }));
  if (r.status === 401 && !['/api/login', '/api/forgot', '/api/reset'].includes(path)) { showAuth(false); throw new Error(j.error || 'Hết phiên, đăng nhập lại'); }
  if (!r.ok) throw new Error(j.error || 'Lỗi ' + r.status);
  return j;
}

// ---------- Markdown tối giản ----------
function inline(s) {
  return s
    .replace(/\[([^\]]{1,120})\]\((https?:\/\/[^\s)]+)\)/g, (a, t, u) => `<a href="${u.replace(/"/g, '%22')}" target="_blank" rel="noopener noreferrer">${t}</a>`)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<i>$2</i>')
    .replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,])/g, '$1<i>$2</i>');
}
const b64e = (s) => btoa(unescape(encodeURIComponent(s)));
const b64d = (s) => decodeURIComponent(escape(atob(s)));
function md(src) {
  // Khối đề xuất ảnh → thẻ có nút "Tạo ảnh này"
  src = String(src).replace(/```taoanh[^\n]*\n([\s\S]*?)```/g, (a, j) => `\n[[taoanh:${b64e(j.trim())}]]\n`);
  // Khối biểu đồ → vẽ SVG ngay trong câu trả lời
  src = src.replace(/```bieudo[^\n]*\n([\s\S]*?)```/g, (a, j) => `\n[[bieudo:${b64e(j.trim())}]]\n`);
  const lines = esc(src).split('\n');
  let html = '';
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    const dm = /^\[\[doc:([a-z0-9]+):(.+)\]\]$/i.exec(l.trim());
    if (dm) {
      const q = viewOwner ? 'u=' + encodeURIComponent(viewOwner) + '&' : '';
      html += `<div class="doc-card"><div>📄 <b>${dm[2]}</b></div><div class="row"><a class="dl" href="/api/doc/${dm[1]}?${q}" target="_blank">🖨 Mở bản in / Lưu PDF</a><a class="dl" href="/api/doc/${dm[1]}?${q}fmt=docx" download>⬇ Tải Word</a></div></div>`;
      i++; continue;
    }
    const im = /^\[\[taoanh:([A-Za-z0-9+/=]+)\]\]$/.exec(l.trim());
    if (im) {
      let p = {}; try { p = JSON.parse(b64d(im[1])); } catch {}
      html += `<div class="img-offer"><div><b>🖼 Đề xuất ảnh</b><span>${esc(p.tom_tat || p.mo_ta || '')}${p.ti_le ? ` · khổ ${esc(p.ti_le)}` : ''}</span></div><button class="btn primary img-go" data-p="${im[1]}">Tạo ảnh này</button></div>`;
      i++; continue;
    }
    const cm = /^\[\[bieudo:([A-Za-z0-9+/=]+)\]\]$/.exec(l.trim());
    if (cm) {
      let spec = null; try { spec = JSON.parse(b64d(cm[1])); } catch {}
      const ch = spec && window.AigChart ? window.AigChart.svg(spec) : null;
      html += ch ? `<div class="chart-card"><div class="chart-box">${ch.svg}</div><button type="button" class="link chart-png" data-name="${esc(ch.title || 'bieu-do')}">⬇ Tải ảnh PNG</button></div>` : '<p class="muted">(Không vẽ được biểu đồ từ số liệu này)</p>';
      i++; continue;
    }
    const fm = /^\[\[file:([a-z0-9]+):(.+)\]\]$/i.exec(l.trim());
    if (fm) { html += `<a class="dl" href="/api/out/${fm[1]}${viewOwner ? '?u=' + encodeURIComponent(viewOwner) : ''}" download>⬇ Tải ${fm[2]}</a>`; i++; continue; }
    if (/^```/.test(l)) {
      let code = ''; i++;
      while (i < lines.length && !/^```/.test(lines[i])) code += lines[i++] + '\n';
      i++; html += `<pre><code>${code}</code></pre>`; continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const cells = (x) => x.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      let t = '<div class="tblwrap"><table><thead><tr>' + cells(l).map((c) => `<th>${c}</th>`).join('') + '</tr></thead><tbody>';
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) t += '<tr>' + cells(lines[i++]).map((c) => `<td>${c}</td>`).join('') + '</tr>';
      html += t + '</tbody></table></div>'; continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    if (h) { html += `<h${h[1].length > 2 ? 4 : 3}>${inline(h[2])}</h${h[1].length > 2 ? 4 : 3}>`; i++; continue; }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d+[.)]\s+/.test(l);
      let t = ordered ? '<ol>' : '<ul>';
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) t += '<li>' + inline(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, '')) + '</li>';
      html += t + (ordered ? '</ol>' : '</ul>'); continue;
    }
    if (!l.trim()) { i++; continue; }
    let para = l; i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*([-*•]|\d+[.)])\s|\s*\|)/.test(lines[i]) && !/^\[\[file:/.test(lines[i].trim())) para += '<br>' + lines[i++];
    html += `<p>${inline(para)}</p>`;
  }
  return html;
}

// ---------- Màn hình ----------
// 0.34.0: các trang phụ ghi một bước vào lịch sử, nên nút quay lại của điện thoại/trình duyệt đưa về khung trò chuyện thay vì thoát app
const SUB_VIEWS = ['#v-admin', '#v-ledger', '#v-assets', '#v-cust', '#v-coach', '#v-calls', '#v-cc'];
let viewPopping = false;
if (history.state?.aigSub) history.replaceState(null, '', location.href); // tải lại trang khi đang ở trang phụ
function show(id) {
  for (const v of ['#v-auth', '#v-main', ...SUB_VIEWS]) $(v).classList.toggle('hidden', v !== id);
  try {
    if (SUB_VIEWS.includes(id)) { if (history.state?.aigSub) history.replaceState({ aigSub: id }, '', location.href); else history.pushState({ aigSub: id }, '', location.href); }
    else if (history.state?.aigSub && !viewPopping) history.back();
  } catch {}
}
window.addEventListener('popstate', () => {
  if (!SUB_VIEWS.some((v) => !$(v).classList.contains('hidden'))) return;
  viewPopping = true; show('#v-main'); viewPopping = false;
  loadUsage();
});
let setupMode = false;
function authView(which) { for (const id of ['#f-auth', '#f-forgot', '#f-reset']) $(id).classList.toggle('hidden', id !== which); }
function showAuth(setup) {
  setupMode = setup;
  show('#v-auth'); authView('#f-auth');
  $('#btn-forgot').hidden = setup;
  $('#setup-fields').classList.toggle('hidden', !setup);
  $('#auth-sub').textContent = setup ? 'Thiết lập lần đầu: tạo tài khoản quản trị' : 'Đăng nhập để dùng';
  $('#auth-btn').textContent = setup ? 'Tạo tài khoản quản trị' : 'Đăng nhập';
  $('[name=code]').required = setup;
}

let maxUploadMB = 15; // 0.55.0: máy chủ báo (bật chạy mã thì file Excel/CSV được tới 200 MB)
async function boot() {
  const rm = /^#reset=([A-Za-z0-9_-]{20,})$/.exec(location.hash);
  if (rm) { resetToken = rm[1]; history.replaceState(null, '', location.pathname); show('#v-auth'); authView('#f-reset'); return; }
  try {
    const s = await api('/api/state');
    if (s.owner) { $('#owner-note').textContent = `Dữ liệu trên hệ thống thuộc về ${s.owner}.`; $('#owner-side').textContent = `Dữ liệu thuộc về ${s.owner}`; }
    if (s.needSetup) return showAuth(true);
    if (!s.user) return showAuth(false);
    me = s.user;
    if (s.maxUploadMB) maxUploadMB = +s.maxUploadMB;
    enterMain();
  } catch (e) { $('#auth-err').textContent = e.message; showAuth(false); }
}

// Quên mật khẩu → link qua email → đặt mật khẩu mới
let resetToken = '';
$('#btn-forgot').onclick = () => { authView('#f-forgot'); $('#f-forgot').u.value = $('#f-auth').u.value; $('#forgot-out').textContent = ''; $('#f-forgot').u.focus(); };
for (const b of document.querySelectorAll('#v-auth [data-back]')) b.onclick = () => showAuth(false);
$('#f-forgot').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#forgot-btn'); btn.disabled = true;
  try { const r = await api('/api/forgot', { body: { u: e.target.u.value } }); $('#forgot-out').textContent = r.message; }
  catch (err) { $('#forgot-out').textContent = err.message; }
  btn.disabled = false;
});
$('#f-reset').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target; $('#reset-err').textContent = '';
  if (f.pw.value !== f.pw2.value) { $('#reset-err').textContent = 'Hai lần gõ không khớp'; return; }
  $('#reset-btn').disabled = true;
  try {
    const r = await api('/api/reset', { body: { token: resetToken, pw: f.pw.value } });
    f.reset(); resetToken = '';
    showAuth(false); $('#f-auth').u.value = r.u; $('#auth-err').textContent = '';
    toast('Đã đặt mật khẩu mới. Đăng nhập bằng mật khẩu mới.');
  } catch (err) { $('#reset-err').textContent = err.message; }
  $('#reset-btn').disabled = false;
});

$('#f-auth').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const btn = $('#auth-btn'); btn.disabled = true; $('#auth-err').textContent = '';
  try {
    if (setupMode) {
      await api('/api/setup', { body: { code: f.get('code'), name: f.get('name'), u: f.get('u'), pw: f.get('pw') } });
      toast('Đã tạo tài khoản quản trị');
    }
    const r = await api('/api/login', { body: { u: f.get('u'), pw: f.get('pw') } });
    me = r.user;
    e.target.reset();
    enterMain();
  } catch (err) { $('#auth-err').textContent = err.message; }
  btn.disabled = false;
});

function enterMain() {
  show('#v-main');
  $('#me-name').textContent = me.name;
  $('#me-avatar').textContent = $('#sb-avatar').textContent = initials(me.name);
  $('#sb-name').textContent = me.name;
  $('#me-role').textContent = me.roleId ? me.roleName : me.role === 'truongbp' ? `Trưởng phòng ${me.dept || ''}`.trim() : ROLE_VI[me.role] || '';
  $('#btn-admin').hidden = $('#rp-admin').hidden = !TABS_FOR[me.role];
  $('#btn-cc').hidden = !me.cc;
  $('#btn-admin-t').textContent = me.role === 'truongbp' ? 'Duyệt kiến thức' : 'Quản trị';
  panelInit();
  newChat();
  loadConvs();
  loadUsage();
  loadMarket(true);
  loadPromo();
  loadWeather();
  loadSeason();
  loadGvBrief();
  const ts = takeDeepLink(); // quét tem QR trên máy → mở thẳng máy đó
  if (ts) openAssets(ts);
  else if (new URLSearchParams(location.search).has('taisan')) { history.replaceState(null, '', '/'); openAssets(); } // bấm thông báo kiểm kê / biên bản
}

function renderUsage(u) {
  if (!u) return;
  const el = $('#me-usage');
  const ring = $('#sb-ring');
  if (!u.limited) { el.innerHTML = 'Lượt dùng AI: không giới hạn'; ring.style.setProperty('--p', 0); ring.className = 'sb-ring'; $('#sb-use').textContent = 'Dùng AI không giới hạn'; return; }
  { const p = Math.min(100, u.usedPct ?? 0); ring.style.setProperty('--p', p); ring.className = 'sb-ring' + (p >= 90 ? ' high' : p >= 70 ? ' mid' : ''); $('#sb-use').textContent = `Đã dùng ${p}% lượt AI`; }
  const pct = u.usedPct ?? 0;
  const lvl = pct >= 90 ? 'high' : pct >= 70 ? 'mid' : 'low';
  const h = u.hours || 24;
  el.innerHTML = `<div class="usage-row"><span title="Tính trên ${h} giờ gần nhất; phần dùng cũ hơn tự trả lại">Lượt dùng AI (${h} giờ gần nhất)</span><b>${pct}%</b></div><div class="meter ${lvl}"><i style="width:${pct}%"></i></div>` +
    (pct >= 100 ? `<div class="usage-note">Đã hết lượt.${u.resetAt ? ` Dùng tiếp được từ ${esc(u.resetAt)}.` : ''}</div>` : pct >= 90 ? `<div class="usage-note">Sắp hết lượt${u.resetAt ? `, hồi lại dần từ ${esc(u.resetAt)}` : ''}.</div>` : '');
}
async function loadUsage() {
  try {
    const u = await api('/api/me/usage');
    $('#img-wrap').hidden = true; // tạo ảnh bằng lời, không cần tích ô
    $('#img-left').textContent = u.canImage ? `(còn ${u.imagesLeft}/${u.imageCap} ảnh hôm nay)` : '';
    // Một ô "Phân tích kỹ" gộp cả Tìm hiểu sâu (0.25)
    $('#ky-wrap').hidden = !u.canKy;
    $('#ky-left').textContent = u.canResearch ? (u.allowDeep ? `(tra nhiều nguồn còn ${u.researchLeft}/${u.researchCap} lần hôm nay)` : `(còn ${u.researchLeft}/${u.researchCap} lần hôm nay)`) : '';
    if (!u.canKy) $('#ky').checked = false;
    $('#btn-remind').hidden = !u.remind;
    try { Mic.setMode(u.voice, u.voiceMaxSec); } catch {}
    remindOnSrv = !!u.remind;
    renderRemindBadge(u.remindUnseen || 0);
    if (u.remindUnseen) checkDue(); else $('#rm-due').hidden = true;
    renderUsage(u);
    renderAssetTodo(u.assetTodo);
  } catch {}
}
function renderAssetTodo(t) {
  if (!t) return;
  const n = (t.mine || 0) + (t.admin || 0);
  $('#as-badge').hidden = !n; $('#as-badge').textContent = n; updateDot();
  $('#as-pend').hidden = !t.mine;
  const ho = (t.mine || 0) - (t.kk || 0);
  $('#as-pend').innerHTML = t.mine ? `📋 Anh/chị ${[t.kk ? `cần <b>kê khai kiểm kê tài sản</b>` : '', ho > 0 ? `có <b>${ho} biên bản tài sản</b> chờ xác nhận` : ''].filter(Boolean).join(' và ')} — <u>bấm để xem</u>` : '';
}

async function loadConvs() {
  const list = await api('/api/convs').catch(() => []);
  $('#conv-list').innerHTML = list.length ? convGroups(list) + '<p class="muted conv-none" hidden>Không thấy cuộc trò chuyện nào khớp.</p>'
    : '<p class="muted">Chưa có cuộc trò chuyện nào.</p>';
  filterConvs();
}
// Thanh trái (0.30): chia nhóm theo thời gian, nhóm gập/mở nhớ trong máy; chữ cái đầu dùng khi thu thành cột biểu tượng
const SB_GROUPS = [['today', 'Hôm nay'], ['week', '7 ngày qua'], ['month', '30 ngày qua'], ['old', 'Cũ hơn']];
const sbShut = () => new Set((localStorage.getItem('aig-sbg') || '').split(',').filter(Boolean));
function convGroups(list) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const t0 = d0.getTime(), DAY = 864e5;
  const by = { today: [], week: [], month: [], old: [] };
  for (const c of list) { const t = +c.updated || 0; by[t >= t0 ? 'today' : t >= t0 - 6 * DAY ? 'week' : t >= t0 - 29 * DAY ? 'month' : 'old'].push(c); }
  const shut = sbShut();
  const row = (c) => `<div class="conv${c.id === convId ? ' on' : ''}" data-id="${c.id}"><a href="#" title="${esc(c.title)}"><span class="sb-ci" aria-hidden="true">${esc(initials(c.title).slice(0, 2))}</span><span class="sb-ct">${esc(c.title)}</span></a><button class="del" title="Xóa" aria-label="Xóa">✕</button></div>`;
  return SB_GROUPS.filter(([k]) => by[k].length).map(([k, name]) =>
    `<div class="sb-grp${shut.has(k) && !by[k].some((c) => c.id === convId) ? ' shut' : ''}" data-g="${k}"><button class="sb-grp-h" type="button" aria-expanded="${!shut.has(k)}"><span>${name}</span><span class="sb-n">${by[k].length}</span><svg class="ic sb-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6"/></svg></button>` +
    `<div class="sb-grp-b"><div class="sb-grp-in">${by[k].map(row).join('')}</div></div></div>`).join('');
}
function sbGroupToggle(g, open) {
  g.classList.toggle('shut', !open);
  g.querySelector('.sb-grp-h')?.setAttribute('aria-expanded', String(open));
  const s = sbShut(); if (open) s.delete(g.dataset.g); else s.add(g.dataset.g);
  localStorage.setItem('aig-sbg', [...s].join(','));
}
function markConv(id) {
  $$('.conv').forEach((x) => x.classList.toggle('on', !!id && x.dataset.id === id));
  const on = id && $(`.conv[data-id="${id}"]`);
  if (on) { const g = on.closest('.sb-grp'); if (g?.classList.contains('shut')) g.classList.remove('shut'); }
}
// Thu gọn thanh trái thành cột biểu tượng (màn rộng), nhớ trong máy
function sbMini(on) {
  $('#v-main').classList.toggle('s-mini', on);
  localStorage.setItem('aig-sb', on ? 'mini' : '');
  const b = $('#btn-fold'); const t = on ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên';
  b.setAttribute('aria-label', t); b.title = t; b.setAttribute('aria-expanded', String(!on));
}
sbMini(localStorage.getItem('aig-sb') === 'mini');
$('#btn-fold').onclick = () => sbMini(!$('#v-main').classList.contains('s-mini'));
$('.side .conv-search').addEventListener('click', () => { if ($('#v-main').classList.contains('s-mini') && !matchMedia('(max-width:820px)').matches) { sbMini(false); setTimeout(() => $('#conv-q').focus(), 200); } });
$('#sb-me').onclick = () => { $('#v-main').classList.remove('open'); panelToggle(!panelOpen()); };
// Tìm cuộc trò chuyện theo tên (lọc ngay trên danh sách đã tải, không gọi máy chủ)
const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
function filterConvs() {
  const k = fold($('#conv-q').value.trim());
  let n = 0;
  $$('#conv-list .conv').forEach((r) => { const ok = !k || fold(r.querySelector('.sb-ct')?.textContent || r.textContent).includes(k); r.hidden = !ok; if (ok) n++; });
  $$('#conv-list .sb-grp').forEach((g) => { const any = [...g.querySelectorAll('.conv')].some((r) => !r.hidden); g.hidden = !any; if (k && any) g.classList.remove('shut'); else if (!k) g.classList.toggle('shut', sbShut().has(g.dataset.g) && !g.querySelector('.conv.on')); });
  const none = $('#conv-list .conv-none'); if (none) none.hidden = !k || n > 0;
}
$('#conv-q').addEventListener('input', filterConvs);
// ---------- Thanh phải: công cụ, quản trị, tài khoản ----------
const initials = (n) => String(n || '').trim().split(/\s+/).slice(-2).map((w) => w[0] || '').join('').toUpperCase() || '?';
const floatPanel = () => matchMedia('(max-width:1180px)').matches; // màn nhỏ: thanh phải nổi lên, mặc định đóng
function panelOpen() { return floatPanel() ? $('#v-main').classList.contains('open-r') : !$('#v-main').classList.contains('r-closed'); }
function panelSync() { $('#btn-panel').setAttribute('aria-expanded', String(panelOpen())); updateDot(); }
function panelInit() { $('#v-main').classList.toggle('r-closed', localStorage.getItem('aig-rp') === '0'); $('#v-main').classList.remove('open-r'); panelSync(); }
function panelToggle(open) {
  const m = $('#v-main');
  if (open === undefined) open = !panelOpen();
  if (floatPanel()) { m.classList.toggle('open-r', open); if (open) m.classList.remove('open'); }
  else { m.classList.toggle('r-closed', !open); localStorage.setItem('aig-rp', open ? '1' : '0'); }
  panelSync();
}
function updateDot() { const n = !$('#rm-badge').hidden || !$('#as-badge').hidden || !$('#mk-badge').hidden || !$('#km-badge').hidden; $('#panel-dot').hidden = !n || panelOpen(); }
$('#btn-panel').onclick = () => panelToggle();
$('#btn-panel-close').onclick = () => panelToggle(false);
$('#rp-shade').onclick = () => panelToggle(false);
// bấm một mục ở thanh phải trên màn nhỏ thì đóng thanh lại
$('#rpanel').addEventListener('click', (e) => { if (e.target.closest('.rp-item') && floatPanel()) { $('#v-main').classList.remove('open-r'); panelSync(); } });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#v-main').classList.contains('open-r')) panelToggle(false); });
matchMedia('(max-width:1180px)').addEventListener?.('change', () => { $('#v-main').classList.remove('open-r'); panelSync(); });
$('#conv-list').addEventListener('click', async (e) => {
  const gh = e.target.closest('.sb-grp-h');
  if (gh) { const g = gh.closest('.sb-grp'); return sbGroupToggle(g, g.classList.contains('shut')); }
  const row = e.target.closest('.conv');
  if (!row) return;
  e.preventDefault();
  if (e.target.classList.contains('del')) {
    if (!confirm('Xóa cuộc trò chuyện này?')) return;
    await api('/api/convs/' + row.dataset.id, { method: 'DELETE' });
    if (row.dataset.id === convId) newChat();
    return loadConvs();
  }
  openConv(row.dataset.id);
  $('#v-main').classList.remove('open');
});

let viewOwner = null; // admin xem hội thoại người khác
function newChat() {
  convId = null; viewOwner = null;
  $('#chat-title').textContent = 'Cuộc trò chuyện mới';
  $('#msgs').innerHTML = welcomeHtml();
  bindChips();
  markConv(null);
  $('#q').value = ''; restoreDraft();
  $('#q').focus();
}
// Màn hình chào theo bộ phận: gợi ý đúng việc người đó hay làm
const SUGGEST = {
  ban: [['Báo cáo bán hàng ngày', 'Em gửi số hôm nay, điền giúp em vào mẫu báo cáo'], ['Lũy kế tháng', 'Tháng này em bán được bao nhiêu, mỗi ngày cần bán thêm bao nhiêu?'], ['Tin nhắn cho khách', 'Soạn tin nhắn nhắc khách thanh toán công nợ, lịch sự mà dứt khoát'], ['Đọc file sếp gửi', 'Sếp đang yêu cầu gì trong file này, em cần chuẩn bị gì?']],
  kho: [['Báo cáo thủ kho', 'Điền giúp em báo cáo thủ kho hôm nay vào mẫu'], ['Đối chiếu tồn', 'So sánh 2 file tồn kho này, chỉ ra mã nào lệch'], ['Biên bản', 'Soạn biên bản nhận hàng trả lại, có chỗ ký các bên'], ['Đọc file sếp gửi', 'Sếp đang yêu cầu gì trong file này, em cần chuẩn bị gì?']],
  ke: [['Tổng hợp công nợ', 'Tổng còn nợ theo khách và theo nhân viên, khách nào quá 30 ngày'], ['Đối chiếu số liệu', 'So sánh 2 file này, chỉ ra chỗ lệch và số tiền lệch'], ['Báo cáo gửi sếp', 'Làm báo cáo từ file này gửi ban giám đốc, xuất Word'], ['Kiểm tra công thức', 'File Excel này có ô nào công thức sai hoặc lỗi không?']],
  '': [['Báo cáo gửi sếp', 'Đọc file này và làm báo cáo gửi sếp, xuất Excel'], ['Đọc file sếp gửi', 'Sếp đang yêu cầu gì trong file này, tôi cần chuẩn bị gì?'], ['So sánh file', 'So sánh 2 file này, chỉ ra chỗ lệch'], ['Soạn tin nhắn', 'Soạn giúp email/tin nhắn gửi khách hàng']],
};
function welcomeHtml() {
  const d = (me?.dept || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
  const key = /kho/.test(d) ? 'kho' : /ban hang|kinh doanh/.test(d) ? 'ban' : /ke toan/.test(d) ? 'ke' : '';
  const first = (me?.name || '').trim().split(/\s+/).pop();
  const h = new Date().getHours();
  const hello = h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  return `<div class="welcome" id="welcome"><h2>${hello}${first ? ', ' + esc(first) : ''}.</h2><p>Gửi file Excel, Word, PDF, ảnh chụp phiếu — hoặc cứ hỏi thẳng. Em tính số bằng máy, nhớ số liệu từng ngày và điền thẳng vào mẫu của sếp.</p>
    <div id="gv-hint"></div>
    <div id="wx-hint"></div>
    <div id="mv-hint"></div>
    <div id="mk-hint"></div>
    <div id="km-hint"></div>
    <div class="chips">${SUGGEST[key].map(([t, q]) => `<button class="chip" data-q="${esc(q)}"><b>${esc(t)}</b><span>${esc(q)}</span></button>`).join('')}</div></div>`;
}
function bindChips() { $$('.chip').forEach((c) => (c.onclick = () => { $('#q').value = c.dataset.q || c.textContent; autoSize(); $('#q').focus(); })); renderMkHint(); renderKmHint(); renderGvHint(); renderWxHint(); renderMvHint(); }

async function openConv(id, owner, archKey) {
  const c = await api(archKey ? `/api/admin/archived/${encodeURIComponent(archKey)}/convs/${id}` : owner ? `/api/admin/convs/${encodeURIComponent(owner)}/${id}` : '/api/convs/' + id);
  convId = owner ? null : c.id; viewOwner = owner || null;
  $('#chat-title').textContent = (owner ? `[${owner}] ` : '') + c.title;
  $('#msgs').innerHTML = '';
  c.msgs.forEach(renderMsg);
  markConv(owner || archKey ? null : id);
  if (!owner) { $('#q').value = ''; restoreDraft(); }
  scrollEnd();
}

function renderMsg(m, idx) {
  if (idx === undefined || typeof idx !== 'number') idx = m.idx;
  const el = document.createElement('div');
  el.className = 'msg ' + (m.role === 'user' ? 'user' : 'ai');
  if (m.role === 'user') {
    const files = (m.files || []).map((f) => `<span class="pill">📄 ${esc(f.name)}</span>`).join('');
    el.innerHTML = (files ? `<div class="files">${files}</div>` : '') + (m.text ? `<div class="bubble">${esc(m.text)}</div>` : '') +
      (m.adds || []).map((a) => `<div class="bubble add"><span class="add-tag">Bổ sung</span>${esc(a)}</div>`).join('');
  } else {
    const q = viewOwner ? '?u=' + encodeURIComponent(viewOwner) : '';
    const imgs = (m.images || []).map((im) => `<img class="gen-img" src="/api/img/${im.id}${q}" alt="Ảnh AI tạo" loading="lazy" onclick="window.open(this.src)">` +
      `<div class="img-actions"><a href="/api/img/${im.id}${q ? q + '&' : '?'}dl=1">⬇ Tải ảnh</a><a href="/api/img/${im.id}${q}" target="_blank">Mở cỡ lớn</a></div>`).join('');
    el.innerHTML = `<div class="ai-mark" aria-hidden="true"></div>` + imgs + `<div class="bubble">${md(m.text || '')}</div>` + `<div class="msg-tools"><button class="link copy-btn" title="Sao chép câu trả lời">⧉ Sao chép</button>${!viewOwner && typeof idx === 'number' ? `<button class="fb-btn${m.fb?.vote === 1 ? ' on' : ''}" data-v="1" title="Trả lời tốt">👍</button><button class="fb-btn${m.fb?.vote === -1 ? ' on' : ''}" data-v="-1" title="Chưa đúng — chỉ cho AI chỗ sai">👎</button>` : ''}${m.fb?.vote === -1 && m.fb.note ? '<span class="fb-done">Đã ghi nhận đính chính</span>' : ''}</div>` +
      `<div class="meta">${m.cut ? '⚠ Câu trả lời vẫn quá dài nên bị cắt — bảo AI "viết tiếp". · ' : ''}${m.route?.tier >= 2 ? (m.route.auto ? 'Câu khó: đã dùng mô hình kỹ' : 'Phân tích kỹ') : ''}</div>`;
  }
  el.querySelectorAll('.fb-btn').forEach((fbBtn) => (fbBtn.onclick = () => giveFeedback(el, m, idx, +fbBtn.dataset.v)));
  const cb = el.querySelector('.copy-btn');
  if (cb) cb.onclick = async () => {
    const plain = (m.text || '').replace(/\[\[(file|doc):[a-z0-9]+:([^\]]+)\]\]/gi, '[$2]');
    try { await navigator.clipboard.writeText(plain); cb.textContent = '✓ Đã chép'; setTimeout(() => (cb.textContent = '⧉ Sao chép'), 1500); } catch { toast('Trình duyệt chặn sao chép'); }
  };
  $('#msgs').append(el);
  return el;
}
const scrollEnd = () => { const m = $('#msgs'); m.scrollTop = m.scrollHeight; };

// ---------- Gửi file ----------
function renderAtt() {
  $('#att').innerHTML = pending.map((f, i) =>
    `<span class="pill">${f.uploading ? '⏳' : '📄'} ${esc(f.name)}${f.note ? ' · ' + esc(f.note) : ''}${f.truncated ? ' · <b>dài, chỉ đọc phần đầu</b>' : ''}<button data-i="${i}" title="Bỏ">✕</button></span>`).join('');
}
$('#att').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-i]');
  if (b) { pending.splice(+b.dataset.i, 1); renderAtt(); }
});
async function uploadFiles(list) {
  for (const file of list) {
    const mb = file.size / 1048576;
    if (mb > maxUploadMB) { toast(`${file.name}: quá ${maxUploadMB} MB. Lưu thành CSV hoặc lọc bớt cột/dòng rồi gửi lại.`); continue; }
    if (mb > 15 && !/\.(xlsx|xlsm|xls|csv|tsv)$/i.test(file.name)) { toast(`${file.name}: quá 15 MB (chỉ file Excel/CSV được lớn hơn)`); continue; }
    const item = { name: file.name, uploading: true, note: mb > 15 ? `đang tải lên ${Math.round(mb)} MB, có thể mất vài phút` : '' };
    pending.push(item); renderAtt();
    try {
      const meta = await api('/api/upload', { raw: true, body: file, headers: { 'x-file-name': encodeURIComponent(file.name), 'content-type': 'application/octet-stream' } });
      Object.assign(item, meta, { uploading: false });
    } catch (e) {
      pending.splice(pending.indexOf(item), 1);
      toast(`${file.name}: ${e.message}`);
    }
    renderAtt();
  }
}
$('#file').addEventListener('change', (e) => { uploadFiles([...e.target.files]); e.target.value = ''; });
const drop = $('#drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('drag'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('drag'); }));
drop.addEventListener('drop', (e) => uploadFiles([...e.dataTransfer.files]));
document.addEventListener('paste', (e) => {
  if ($('#v-main').classList.contains('hidden')) return;
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); uploadFiles(files.map((f, i) => f.name === 'image.png' ? new File([f], `anh-dan-${Date.now()}-${i}.png`, { type: f.type }) : f)); }
});

// ---------- 👍 / 👎: AI học từ phản hồi ----------
async function giveFeedback(el, m, idx, vote) {
  const cid = convId;
  if (!cid) return;
  el.querySelectorAll('.fb-btn').forEach((b) => b.classList.toggle('on', +b.dataset.v === vote));
  if (vote === 1) { m.fb = { vote: 1 }; api('/api/feedback', { body: { convId: cid, idx, vote: 1 } }).then(() => toast('Cảm ơn! Em ghi nhận câu trả lời này tốt.')).catch((e) => toast(e.message)); return; }
  if (el.querySelector('.fb-form')) return;
  const f = document.createElement('div');
  f.className = 'fb-form';
  f.innerHTML = '<b>Chỗ nào chưa đúng? Đúng phải là gì?</b><textarea placeholder="vd: Tủ đông Sanaky bảo hành 24 tháng chứ không phải 12 tháng"></textarea><div class="row"><button class="btn primary" type="button">Gửi đính chính</button><button class="btn" type="button">Bỏ qua</button><span class="muted">Em sẽ nhớ cho lần sau, và gửi quản trị duyệt để mọi người cùng dùng đúng.</span></div>';
  el.append(f); f.querySelector('textarea').focus();
  const [send, skip] = f.querySelectorAll('button');
  skip.onclick = () => { f.remove(); api('/api/feedback', { body: { convId: cid, idx, vote: -1 } }).catch(() => {}); };
  send.onclick = async () => {
    const note = f.querySelector('textarea').value.trim();
    if (!note) return f.querySelector('textarea').focus();
    send.disabled = true; send.textContent = 'Đang gửi…';
    try {
      const r = await api('/api/feedback', { body: { convId: cid, idx, vote: -1, note } });
      m.fb = { vote: -1, note };
      f.innerHTML = `<span class="fb-done">✓ Em đã ghi nhớ đính chính${r.queued ? ' và gửi quản trị duyệt để dùng chung' : ''}. Cảm ơn ${me?.pronoun || 'anh/chị'}!</span>`;
    } catch (e) { send.disabled = false; send.textContent = 'Gửi đính chính'; toast(e.message); }
  };
}

// ---------- Gửi câu hỏi ----------
const q = $('#q');
function autoSize() { q.style.height = 'auto'; q.style.height = Math.min(200, q.scrollHeight) + 'px'; }
q.addEventListener('input', autoSize);
q.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  if (e.altKey || e.ctrlKey || e.metaKey) {
    // Alt+Enter / Ctrl+Enter: xuống dòng như Excel/Zalo
    e.preventDefault();
    const s = q.selectionStart, en = q.selectionEnd;
    q.value = q.value.slice(0, s) + '\n' + q.value.slice(en);
    q.selectionStart = q.selectionEnd = s + 1; autoSize(); return;
  }
  if (!e.shiftKey) { e.preventDefault(); $('#f-chat').requestSubmit(); }
});
// Giữ bản nháp đang gõ (mất mạng / lỡ tải lại trang không mất chữ)
const DRAFT_KEY = () => 'aig-draft-' + (me?.u || '') + '-' + (convId || 'new');
q.addEventListener('input', () => { try { localStorage.setItem(DRAFT_KEY(), q.value); } catch {} });
function restoreDraft() { try { const v = localStorage.getItem(DRAFT_KEY()); if (v && !q.value) { q.value = v; autoSize(); } } catch {} }
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY()); } catch {} }
// ---------- Trả lời dạng stream: chữ hiện dần, trạng thái từng bước ----------
const hideBlocks = (t) => t.replace(/`{1,3}[a-z]*$/, '').replace(/```(excel|baocao|dienfile|taoanh|bieudo|pdf)(?![\w-])[\s\S]*?(```|$)/g, (all, kind, end) => (kind === 'taoanh' || kind === 'bieudo') && end ? all : `\n\n⏳ **${kind === 'baocao' ? 'Đang soạn file Word…' : kind === 'pdf' ? 'Đang tạo file PDF…' : kind === 'dienfile' ? 'Đang điền vào file mẫu…' : kind === 'taoanh' ? 'Đang chuẩn bị đề xuất ảnh…' : kind === 'bieudo' ? 'Đang vẽ biểu đồ…' : 'Đang tạo file Excel…'}**\n\n`);
function streamUi(wait) {
  const bubble = $('.bubble', wait), st = $('.live-status', wait), tm = $('.live-time', wait);
  let text = '', raf = 0;
  const t0 = Date.now();
  const tick = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); tm.textContent = s >= 4 ? ` · ${s} giây` : ''; }, 1000);
  const nearBottom = () => { const m = $('#msgs'); return m.scrollHeight - m.scrollTop - m.clientHeight < 140; };
  const paint = () => { raf = 0; const stick = nearBottom(); bubble.hidden = !text; bubble.innerHTML = md(hideBlocks(text)); if (stick) scrollEnd(); };
  return {
    delta(t) { text += t; st.textContent = 'Đang viết…'; if (!raf) raf = requestAnimationFrame(paint); },
    status(t) { st.textContent = t; },
    reset() { text = ''; if (!raf) raf = requestAnimationFrame(paint); },
    stop() { clearInterval(tick); if (raf) cancelAnimationFrame(raf); },
  };
}
async function chatStream(body, ui) {
  const r = await fetch('/api/chat', { method: 'POST', headers: { 'x-aig': '1', 'content-type': 'application/json' }, body: JSON.stringify({ ...body, stream: true }) });
  if (!(r.headers.get('content-type') || '').includes('event-stream')) {
    const j = await r.json().catch(() => ({ error: 'Máy chủ trả lời không hợp lệ (' + r.status + ')' }));
    if (r.status === 401) { showAuth(false); throw new Error(j.error || 'Hết phiên, đăng nhập lại'); }
    if (!r.ok) throw new Error(j.error || 'Lỗi ' + r.status);
    return j;
  }
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = '', result = null;
  for (;;) {
    let chunk;
    try { chunk = await reader.read(); } catch { break; }
    if (chunk.done) break;
    buf += dec.decode(chunk.value, { stream: true });
    let k;
    while ((k = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, k); buf = buf.slice(k + 2);
      let ev = 'message', data = '';
      for (const l of block.split('\n')) { if (l.startsWith('event:')) ev = l.slice(6).trim(); else if (l.startsWith('data:')) data += l.slice(5).trim(); }
      if (!data) continue;
      const d = JSON.parse(data);
      if (ev === 'delta') ui.delta(d.text);
      else if (ev === 'status') ui.status(d.text);
      else if (ev === 'reset') ui.reset();
      else if (ev === 'done') result = d;
      else if (ev === 'error') throw new Error(d.error);
    }
  }
  if (!result) throw new Error('Mất kết nối giữa chừng. Câu trả lời vẫn được lưu — mở lại cuộc trò chuyện trong danh sách Gần đây để xem.');
  return result;
}

let runId = null;
function setBusy(on) {
  busy = on;
  $('#f-chat').classList.toggle('busy', on);
  $('#btn-stop').hidden = !on;
  $('.send-label').textContent = on ? 'Bổ sung' : '';
  $('#btn-send').title = on ? 'Gửi bổ sung cho yêu cầu đang chạy' : 'Gửi (Enter)';
  q.placeholder = on ? 'Quên gì? Gõ thêm ở đây, em sẽ làm lại với thông tin mới…' : 'Hỏi gì cũng được…';
}
async function sendAddition(text, wait) {
  if (pending.length) return toast('Phần bổ sung chỉ nhận chữ. File thì gửi ở câu hỏi tiếp theo.');
  const el = document.createElement('div');
  el.className = 'msg user';
  el.innerHTML = `<div class="bubble add"><span class="add-tag">Bổ sung</span>${esc(text)}</div>`;
  wait.before(el); scrollEnd();
  q.value = ''; autoSize(); clearDraft();
  try { await api('/api/chat/add', { body: { runId, text } }); }
  catch (err) { el.remove(); q.value = text; autoSize(); toast(err.message === 'AI đã trả lời xong' ? 'AI vừa trả lời xong — bấm Gửi để hỏi tiếp.' : err.message); }
}
$('#btn-stop').onclick = async () => {
  if (!busy || !runId) return;
  $('.live-status') && ($('.live-status').textContent = 'Đang dừng…');
  await api('/api/chat/stop', { body: { runId } }).catch(() => {});
};
let currentWait = null;
let forceImage = false;
// Bấm "Tạo ảnh này" ở thẻ đề xuất → gửi luôn, bắt buộc dùng công cụ tạo ảnh
$('#msgs').addEventListener('click', (e) => {
  const b = e.target.closest('.img-go'); if (!b) return;
  if (busy) return toast('Chờ AI trả lời xong câu đang chạy đã');
  let p = {}; try { p = JSON.parse(b64d(b.dataset.p)); } catch {}
  b.disabled = true; b.textContent = 'Đã gửi';
  forceImage = true;
  q.value = `Tạo ảnh này: ${p.tom_tat || ''}\nMô tả: ${p.mo_ta || ''}${p.ti_le ? `\nKhổ: ${p.ti_le}` : ''}`;
  $('#f-chat').requestSubmit();
});

$('#f-chat').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) { const t = q.value.trim(); if (t && currentWait) sendAddition(t, currentWait); return; }
  if (pending.some((f) => f.uploading)) return toast('Chờ file tải lên xong đã');
  const text = q.value.trim();
  if (!text && !pending.length) return;
  if (viewOwner) newChat();
  runId = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  setBusy(true);
  $('#welcome')?.remove();
  const files = pending.map((f) => ({ id: f.id, name: f.name }));
  renderMsg({ role: 'user', text, files });
  const wait = document.createElement('div');
  wait.className = 'msg ai';
  wait.innerHTML = '<div class="ai-mark" aria-hidden="true"></div><div class="bubble streaming" hidden></div><div class="live"><div class="typing"><i></i><i></i><i></i></div><span class="live-status">Đang suy nghĩ…</span><span class="live-time muted"></span></div>';
  $('#msgs').append(wait); scrollEnd();
  currentWait = wait;
  const ui = streamUi(wait);
  q.value = ''; autoSize(); clearDraft();
  const sentPending = pending; pending = []; renderAtt();
  try {
    const wantImg = forceImage; forceImage = false;
    if (wantImg) ui.status('Đang vẽ ảnh… thường mất 10–40 giây');
    const wantKy = $('#ky').checked && !$('#ky-wrap').hidden;
    if (wantKy) ui.status('Phân tích kỹ: em đang suy nghĩ, cần thì tra thêm nhiều nguồn…');
    const r = await chatStream({ runId, convId, text, fileIds: files.map((f) => f.id), ky: wantKy, image: wantImg }, ui);
    if (wantKy) $('#ky').checked = false;
    ui.stop();
    // gộp các bong bóng "Bổ sung" vào lượt hỏi (đã lưu trên máy chủ)
    const isNew = !convId;
    wait.remove();
    convId = r.convId;
    $('#chat-title').textContent = r.title;
    renderMsg(r.message); scrollEnd();
    if (isNew) loadConvs();
    if (r.usage) renderUsage(r.usage); loadUsage();
  } catch (err) {
    ui.stop();
    wait.innerHTML = `<div class="bubble"><p class="err">⚠ ${esc(err.message)}</p></div>`;
    loadConvs();
    if (!q.value) q.value = text; autoSize();
    pending = sentPending; renderAtt();
  }
  currentWait = null; runId = null; setBusy(false);
});

$('#btn-new').onclick = () => { newChat(); $('#v-main').classList.remove('open'); };
$('#btn-menu').onclick = () => { $('#v-main').classList.toggle('open'); $('#v-main').classList.remove('open-r'); panelSync(); };
$('#side-shade').onclick = () => $('#v-main').classList.remove('open');
$('#btn-logout').onclick = async () => { await pushOff(true).catch(() => {}); await api('/api/logout', { body: {} }).catch(() => {}); me = null; showAuth(false); };
// Tải biểu đồ thành ảnh PNG (dán vào báo cáo, slide, Zalo)
document.addEventListener('click', (e) => {
  const b = e.target.closest('.chart-png'); if (!b) return;
  const sv = b.closest('.chart-card')?.querySelector('svg'); if (sv && window.AigChart) window.AigChart.png(sv, b.dataset.name);
});
// ---------- Cài lên màn hình điện thoại (PWA) ----------
let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMobile = () => isIos() || /android|mobile/i.test(navigator.userAgent);
function refreshInstallBtn() { const b = $('#btn-install'); if (b) b.hidden = isStandalone() || !(installEvt || isMobile()); }
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; refreshInstallBtn(); });
addEventListener('appinstalled', () => { installEvt = null; refreshInstallBtn(); toast('Đã cài AI nội bộ lên màn hình chính'); });
refreshInstallBtn();
$('#btn-install').onclick = async () => {
  if (installEvt) { const ev = installEvt; installEvt = null; ev.prompt(); try { await ev.userChoice; } catch {} refreshInstallBtn(); return; }
  $('#inst-ios').hidden = !isIos(); $('#inst-other').hidden = isIos();
  $('#dlg-install').showModal();
};
// ---------- Nhắc việc + thông báo đẩy (0.22.0) ----------
let remindOnSrv = false;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && location.protocol === 'https:';
const b64uToBytes = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
async function mySub() { if (!pushSupported()) return null; const reg = await navigator.serviceWorker.getRegistration('/'); return reg ? reg.pushManager.getSubscription() : null; }
function renderRemindBadge(n) { $('#rm-badge').hidden = !n; $('#rm-badge').textContent = n; updateDot(); }
const fmtWhen = (ms) => { const d = new Date(ms); const p = (x) => String(x).padStart(2, '0'); return `${p(d.getHours())}:${p(d.getMinutes())} ${p(d.getDate())}/${p(d.getMonth() + 1)}`; };
async function checkDue() {
  if (!me || !remindOnSrv || document.hidden) return;
  try {
    const r = await api('/api/reminders');
    renderRemindBadge(r.unseen.length);
    const box = $('#rm-due');
    box.hidden = !r.unseen.length;
    box.innerHTML = r.unseen.length ? `<b>⏰ Nhắc việc</b><ul>${r.unseen.map((x) => `<li>${esc(x.text)} <span class="muted">(${esc(x.firedWhen)})</span></li>`).join('')}</ul><button class="btn" type="button" id="rm-due-ok">Đã xem</button>` : '';
  } catch {}
}
$('#rm-due').addEventListener('click', async (e) => {
  if (!e.target.closest('#rm-due-ok')) return;
  await api('/api/reminders/seen', { body: {} }).catch(() => {});
  $('#rm-due').hidden = true; renderRemindBadge(0);
});
setInterval(checkDue, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDue(); });
navigator.serviceWorker?.addEventListener?.('message', (e) => { if (e.data?.type === 'nhac') openRemind(); });
async function pushState(devices) {
  const el = $('#rm-push-state');
  const sub = await mySub().catch(() => null);
  const on = !!sub && Notification.permission === 'granted';
  $('#rm-push-on').hidden = on; $('#rm-push-off').hidden = !on; $('#rm-push-test').hidden = !devices;
  $('#rm-ios').hidden = !(isIos() && !isStandalone());
  if (!pushSupported()) { el.textContent = isIos() && !isStandalone() ? 'Máy này chưa nhận được thông báo: cần cài AIGate lên màn hình chính trước.' : 'Trình duyệt này chưa hỗ trợ thông báo. Nhắc việc vẫn hiện khi anh/chị mở AIGate.'; $('#rm-push-on').hidden = true; return; }
  if (Notification.permission === 'denied') { el.textContent = 'Máy này đang CHẶN thông báo của AIGate. Mở cài đặt trang (biểu tượng ổ khóa cạnh địa chỉ, hoặc Cài đặt → Thông báo trên điện thoại) cho phép thông báo rồi bấm lại.'; return; }
  el.textContent = on ? `Máy này đã bật thông báo. Tổng ${devices} máy của anh/chị đang nhận nhắc việc.` : devices ? `Máy này chưa bật. ${devices} máy khác của anh/chị đang nhận nhắc việc.` : 'Chưa bật thông báo trên máy nào: đến giờ chỉ thấy nhắc khi đang mở AIGate.';
}
async function pushOn() {
  if (!pushSupported()) return toast('Trình duyệt này chưa hỗ trợ thông báo');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Chưa được cho phép thông báo'); return loadRemind(); }
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const { key } = await api('/api/reminders');
  let sub = await reg.pushManager.getSubscription();
  if (sub) { const cur = sub.options?.applicationServerKey; if (cur && btoa(String.fromCharCode(...new Uint8Array(cur))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== key) { await sub.unsubscribe(); sub = null; } }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(key) });
  await api('/api/push/subscribe', { body: sub.toJSON() });
  toast('Đã bật thông báo trên máy này');
  loadRemind();
}
async function pushOff(quiet) {
  const sub = await mySub().catch(() => null);
  if (!sub) return;
  await api('/api/push/unsubscribe', { body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
  if (!quiet) { toast('Đã tắt thông báo trên máy này'); loadRemind(); }
}
function remindLi(x, fired) {
  return `<li><div class="t">${esc(x.text)}${x.repeat ? ` <span class="muted">· ${esc(x.repeatName)}</span>` : ''}${x.src === 'ai' ? ' <span class="muted">· AI đặt</span>' : ''}</div><span class="w">${esc(fired ? x.firedWhen : x.when)}</span><button class="icon-btn" type="button" data-rm-del="${esc(x.id)}" title="Xóa" aria-label="Xóa">✕</button></li>`;
}
async function loadRemind() {
  const r = await api('/api/reminders');
  $('#rm-active').innerHTML = r.active.length ? r.active.map((x) => remindLi(x)).join('') : '<li class="empty">Chưa có nhắc nào.</li>';
  $('#rm-fired').innerHTML = r.fired.length ? r.fired.map((x) => remindLi(x, true)).join('') : '<li class="empty">Không có.</li>';
  await pushState(r.devices);
  if (r.unseen.length) { await api('/api/reminders/seen', { body: {} }).catch(() => {}); $('#rm-due').hidden = true; renderRemindBadge(0); }
}
async function openRemind() {
  if (!$('#dlg-remind').open) $('#dlg-remind').showModal();
  const f = $('#f-remind');
  if (!f.at.value) { const d = new Date(Date.now() + 3600000); d.setMinutes(0, 0, 0); f.at.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
  try { await loadRemind(); } catch (e) { toast(e.message); }
}
$('#btn-remind').onclick = () => { $('#v-main').classList.remove('open'); openRemind(); };
$('#rm-close').onclick = () => $('#dlg-remind').close();
$('#rm-push-on').onclick = () => pushOn().catch((e) => toast('Không bật được thông báo: ' + e.message));
$('#rm-push-off').onclick = () => pushOff().catch((e) => toast(e.message));
$('#rm-push-test').onclick = async () => {
  try { const r = await api('/api/push/test', { body: {} }); toast(r.sent ? `Đã gửi thử tới ${r.sent} máy. Không thấy thông báo thì kiểm tra cài đặt thông báo của máy.` : 'Chưa gửi được tới máy nào, bấm Bật thông báo lại.'); loadRemind(); }
  catch (e) { toast(e.message); }
};
$('#f-remind').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const at = new Date(f.at.value).getTime();
  try { await api('/api/reminders', { body: { text: f.text.value, at, repeat: f.repeat.value } }); f.text.value = ''; toast(`Đã đặt nhắc lúc ${fmtWhen(at)}`); loadRemind(); }
  catch (err) { toast(err.message); }
});
$('#dlg-remind').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-rm-del]'); if (!b) return;
  try { await api('/api/reminders/delete', { body: { id: b.dataset.rmDel } }); loadRemind(); } catch (err) { toast(err.message); }
});
if (new URLSearchParams(location.search).has('nhac')) { history.replaceState(null, '', '/'); setTimeout(() => { if (me && remindOnSrv) openRemind(); }, 1500); }

$('#btn-pw').onclick = () => { $('#pw-err').textContent = ''; $('#dlg-pw').showModal(); };
$('#f-pw').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'ok') return;
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api('/api/password', { body: { old: f.get('old'), pw: f.get('pw') } });
    $('#dlg-pw').close(); e.target.reset(); toast('Đã đổi mật khẩu');
  } catch (err) { $('#pw-err').textContent = err.message; }
});

// ---------- Bảng tin giá đối thủ (0.32.0) ----------
// Máy chủ thu giá một lần mỗi sáng; mở app có bản thu mới thì bảng tin tự hiện một lần (nhớ trong máy), sau đó mở ở nút "Giá đối thủ".
let MK = null, mkTab = 'deep';
const mkMoney = (n) => (n == null ? '' : Math.round(n).toLocaleString('vi-VN') + 'đ');
const mkShort = (n) => (n >= 1e6 ? (Math.round(n / 1e5) / 10).toLocaleString('vi-VN') + ' tr' : Math.round(n / 1000).toLocaleString('vi-VN') + 'k');
const MK_SEEN = () => 'aig-mk-' + (me?.u || '');
function mkWhen(t) {
  const d = new Date(t), now = new Date();
  const day = (x) => x.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const hm = d.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
  const y = new Date(now.getTime() - 86400000);
  return day(d) === day(now) ? `hôm nay ${hm}` : day(d) === day(y) ? `hôm qua ${hm}` : `${hm} ngày ${day(d)}`;
}
async function loadMarket(auto) {
  let r;
  try { r = await api('/api/market'); } catch { return; }
  MK = r.on ? r : null;
  $('#btn-market').hidden = !MK;
  const b = MK?.bulletin;
  const unseen = !!b && localStorage.getItem(MK_SEEN()) !== b.id;
  $('#mk-badge').hidden = !(unseen && b.newCount); $('#mk-badge').textContent = b?.newCount || '';
  updateDot();
  renderMkHint();
  if (auto && unseen && MK.popup && b && (b.deep.length || b.cheaper.length || b.fresh.length)) setTimeout(() => { if (!document.querySelector('dialog[open]')) openMarket(); }, 700);
}
// Ô giá đối thủ ngay trên các gợi ý trước khi hỏi (0.32.1): nhân viên không cần biết nút ở thanh phải
function renderMkHint() {
  const el = $('#mk-hint'); if (!el) return;
  const b = MK?.bulletin;
  const top = b ? (b.cheaper.length ? b.cheaper : b.deep).slice(0, 3) : [];
  if (!b || !top.length) { el.innerHTML = ''; return; }
  const unseen = localStorage.getItem(MK_SEEN()) !== b.id;
  const line = [`${b.deep.length} mã giảm từ ${b.deepPct}%`, b.showOurPrice && b.cheaper.length ? `${b.cheaper.length} mã rẻ hơn giá mình` : '', b.fresh.length ? `${b.fresh.length} mã mới giảm thêm` : ''].filter(Boolean).join(' · ');
  el.innerHTML = `<button type="button" class="mk-hint${unseen ? ' unseen' : ''}" id="mk-hint-btn" aria-label="Mở bảng tin giá đối thủ">
    <div class="mk-hint-h"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h3l6 4V6L7 10z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/></svg><b>Giá đối thủ ${esc(mkWhen(b.at))}</b><span class="mk-hint-more">Xem tất cả ›</span></div>
    <div class="mk-hint-s">${esc(line)}</div>
    <ul>${top.map((x) => `<li><span class="n">${esc(x.name)}</span><span class="s">${esc(x.site)}</span><span class="p">${esc(mkMoney(x.price))}</span>${x.gap != null ? `<span class="g">rẻ hơn ${esc(mkShort(x.gap))}</span>` : x.pct ? `<span class="d">-${x.pct}%</span>` : ''}</li>`).join('')}</ul>
  </button>`;
  $('#mk-hint-btn').onclick = () => { openMarket(); renderMkHint(); };
}
function mkRow(x) {
  const mine = x.mine ? `<span class="mk-mine" title="Khớp mã của mình">mã mình ${esc(x.mine.code)}</span>` : '';
  const gap = x.gap != null ? `<div class="mk-gap">Rẻ hơn giá mình <b>${esc(mkShort(x.gap))}</b> (giá mình ${esc(mkMoney(x.mine.price))})</div>` : '';
  const drop = x.drop ? `<div class="mk-drop">Lần trước ${esc(mkMoney(x.drop))}, nay giảm thêm ${esc(mkShort(x.drop - x.price))}</div>` : '';
  return `<a class="mk-row" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">
    <div class="mk-l"><div class="mk-name">${x.isNew ? '<span class="mk-new">Mới</span>' : ''}${esc(x.name)}</div>
      <div class="mk-meta"><span class="mk-site">${esc(x.site)}</span><span class="mk-model">${esc(x.model)}</span>${mine}</div>${gap}${drop}</div>
    <div class="mk-r"><div class="mk-price">${esc(mkMoney(x.price))}</div>${x.old ? `<div class="mk-old">${esc(mkMoney(x.old))}</div>` : ''}${x.pct ? `<div class="mk-pct${x.pct >= 30 ? ' hot' : ''}">-${x.pct}%</div>` : ''}</div>
  </a>`;
}
function renderMarket() {
  const b = MK?.bulletin;
  if (!b) { $('#mk-when').textContent = ''; $('#mk-sum').innerHTML = ''; $('#mk-tabs').innerHTML = ''; $('#mk-list').innerHTML = `<p class="mk-empty">${MK?.running ? 'Đang thu giá lần đầu, mở lại sau ít phút.' : 'Chưa có bản thu giá nào. Máy chủ thu mỗi sáng.'}</p>`; return; }
  $('#mk-when').textContent = `Thu ${mkWhen(b.at)}${b.sites.length ? ' · ' + b.sites.join(', ') : ''}`;
  const tabs = [['deep', `Giảm sâu từ ${b.deepPct}%`, b.deep.length], ...(b.showOurPrice ? [['cheaper', 'Rẻ hơn giá mình', b.cheaper.length]] : []), ['fresh', 'Mới giảm thêm', b.fresh.length]];
  if (!tabs.some((t) => t[0] === mkTab)) mkTab = 'deep';
  if (!tabs.find((t) => t[0] === mkTab)[2]) { const f = tabs.find((t) => t[2]); if (f) mkTab = f[0]; }
  $('#mk-sum').innerHTML = `<div><b>${b.total}</b><span>mã đã thu</span></div><div><b>${b.deep.length}</b><span>giảm từ ${b.deepPct}%</span></div>` +
    (b.showOurPrice ? `<div class="${b.cheaper.length ? 'warn' : ''}"><b>${b.cheaper.length}</b><span>rẻ hơn mình</span></div>` : `<div><b>${b.mineCount}</b><span>khớp mã mình</span></div>`);
  $('#mk-tabs').innerHTML = tabs.map(([k, t, n]) => `<button type="button" role="tab" data-k="${k}" aria-selected="${k === mkTab}" class="${k === mkTab ? 'on' : ''}">${esc(t)} <i>${n}</i></button>`).join('');
  $$('#mk-tabs button').forEach((x) => (x.onclick = () => { mkTab = x.dataset.k; renderMarket(); }));
  const list = b[mkTab] || [];
  const empty = { deep: `Lần thu này chưa thấy mã nào giảm từ ${b.deepPct}% ở các trang đã thu.`, cheaper: 'Không có mã nào đối thủ đang bán rẻ hơn bảng giá của mình.', fresh: 'Chưa có mã nào giảm thêm so với lần thu trước.' }[mkTab];
  $('#mk-list').innerHTML = list.length ? list.map(mkRow).join('') : `<p class="mk-empty">${esc(empty)}</p>`;
}
function openMarket() {
  renderMarket();
  if (!$('#dlg-market').open) $('#dlg-market').showModal();
  const b = MK?.bulletin; if (b) { localStorage.setItem(MK_SEEN(), b.id); $('#mk-badge').hidden = true; updateDot(); }
}
$('#btn-market').onclick = async () => { if (floatPanel()) panelToggle(false); await loadMarket(false); openMarket(); };
$('#mk-close').onclick = () => $('#dlg-market').close();
$('#dlg-market').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// Quản trị: bật/tắt, giờ thu, ai được xem, danh sách trang, thu ngay
let mkPoll = null;
async function loadMarketAdmin() {
  let r;
  try { r = await api('/api/admin/market'); } catch (e) { return toast(e.message); }
  const c = r.config, f = $('#f-mk');
  f.on.value = c.on ? '1' : '0'; f.hour.value = c.hour; f.deepPct.value = c.deepPct; f.popup.value = c.popup ? '1' : '0'; f.onlyMine.value = c.onlyMine ? '1' : '0';
  f.brands.value = (c.brands || []).join(', '); f.dmx.value = c.dmx || 'off'; f.skipSites.value = (c.skipSites || []).join(', '); f.pages.value = (c.pages || []).join('\n');
  const pick = new Set(c.viewRoles || []);
  $('#mk-roles').innerHTML = `<span>Vai trò được xem bảng tin: <b>${esc(r.roles.filter((x) => !['owner', 'admin'].includes(x.k) && pick.has(x.k)).map((x) => x.name).join(', ') || 'chưa có')}</b>, cộng bộ phận và người được tích riêng. Mục "Rẻ hơn giá mình" chỉ hiện cho người được xem bảng giá.</span> <button type="button" class="link" data-org-open>Đổi ở Bộ phận &amp; vai trò ›</button>`;
  const L = r.last;
  $('#mk-state').innerHTML = (r.running ? '<b>Đang thu giá…</b> ' : '') + (L ? `Lần thu gần nhất: <b>${esc(stTime(L.at))}</b> (${esc(L.by)}), đọc được ${L.okPages}/${L.pages.length} trang, ${L.items} mã, ${L.mine} mã khớp với mã mình, ${L.verifyMode ? `${L.verified} mã đã đối chiếu trang sản phẩm (chỉ các mã này lên bảng tin),` : '<b>bản thu này chưa đối chiếu trang sản phẩm nên bảng tin đang ẩn, bấm Thu ngay</b>,'} mất ${Math.round(L.ms / 1000)} giây.` : 'Chưa thu lần nào.') +
    ` Mã của mình để ghép: ${r.ours.prices.toLocaleString('vi-VN')} mã trong bảng giá, ${r.ours.stock.toLocaleString('vi-VN')} mã trong bảng tồn.`;
  $('#mk-pages').innerHTML = L ? '<tr><th>Trang</th><th>Kết quả</th></tr>' + L.pages.map((x) => `<tr><td><b>${esc(x.name)}</b><br><span class="muted">${esc(x.url)}</span></td><td>${x.ok ? `✓ ${x.n} mã lấy${x.cards != null ? ` / ${x.cards} mã trên trang` : ''}${x.doubt ? ` · ${x.doubt} mã nghi đọc sai giá, đã ẩn` : ''}${x.note ? `<br><span class="muted">${esc(x.note)}</span>` : ''}` : `<span class="w-bad">✗</span> ${esc(x.error || '')}`}</td></tr>`).join('') : '';
  // Độ tin cậy theo siêu thị (0.39.0): giá chỉ lên bảng tin khi đọc lại được ở chính trang sản phẩm
  const T = Object.values(L?.trust || {});
  if (L && T.length) $('#mk-pages').innerHTML += '<tr><th>Siêu thị</th><th>Đối chiếu trang sản phẩm</th></tr>' + T.map((t) => `<tr><td><b>${esc(t.name)}</b></td><td>${t.unstable ? '<span class="w-bad">Tạm tắt, chưa đáng tin:</span> ' : '✓ '}${t.ok}/${t.checked} mã ra đúng giá ở trang sản phẩm${t.moved ? `, ${t.moved} mã trang danh sách ghi khác (đã lấy giá trang sản phẩm)` : ''}${t.fail ? `, ${t.fail} mã không đối chiếu được (ẩn)` : ''}</td></tr>`).join('');
  if (L?.fails?.length) $('#mk-pages').innerHTML += '<tr><th>Mã</th><th>Ghi chú đối chiếu</th></tr>' + L.fails.map((f) => `<tr><td>${esc(f.site)} · ${esc(f.model)}</td><td>${f.vfail ? 'Ẩn: ' + esc(f.vfail) : `Trang danh sách ${esc(mkMoney(f.listPrice))}, trang sản phẩm ${esc(mkMoney(f.price))}`}${f.link ? ` · <a href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">mở</a>` : ''}</td></tr>`).join('');
  clearTimeout(mkPoll);
  if (r.running) mkPoll = setTimeout(() => { if (!$('#t-market').classList.contains('hidden')) loadMarketAdmin(); }, 5000);
}
$('#f-mk').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await api('/api/admin/market', { body: { on: f.on.value === '1', hour: f.hour.value, deepPct: f.deepPct.value, popup: f.popup.value === '1', onlyMine: f.onlyMine.value === '1', brands: f.brands.value, pages: f.pages.value, dmx: f.dmx.value, skipSites: f.skipSites.value } });
    $('#mk-out').textContent = 'Đã lưu'; setTimeout(() => ($('#mk-out').textContent = ''), 2500);
    loadMarketAdmin(); loadMarket(false);
  } catch (err) { $('#mk-out').textContent = err.message; }
});
$('#mk-run').onclick = async () => {
  try { const r = await api('/api/admin/market/run', { body: {} }); toast(r.started ? 'Đã bắt đầu thu giá, mất vài phút' : 'Đang thu giá rồi'); loadMarketAdmin(); }
  catch (e) { toast(e.message); }
};
$('#mk-open').onclick = async () => { await loadMarket(false); if (!MK) return toast('Bảng tin đang tắt'); openMarket(); };

// ---------- Khuyến mãi hãng (0.41.0): chương trình đang chạy trên web chính hãng của các hãng mình bán ----------
let KM = null, kmTab = '';
const KM_SEEN = () => 'aig-km-' + (me?.u || '');
const kmDay = (d) => (d ? d.split('-').reverse().join('/') : '');
const kmShortDay = (d) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '');
const KM_IC = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12v8H4v-8M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z"/></svg>';
function kmSeen() { return +localStorage.getItem(KM_SEEN()) || 0; }
function kmUnseen(b) { const s = kmSeen(); return (b?.list || []).filter((x) => (x.isNew || x.changed) && x.t > s); }
async function loadPromo() {
  let r;
  try { r = await api('/api/promo'); } catch { return; }
  KM = r.on ? r : null;
  $('#btn-promo').hidden = !KM;
  const n = kmUnseen(KM?.bulletin).length;
  $('#km-badge').hidden = !n; $('#km-badge').textContent = n || ''; updateDot();
  renderKmHint();
}
function kmWhenTxt(x) {
  if (x.upcoming) return `Từ ${kmDay(x.tu)}`;
  if (x.den) return `${x.tu ? kmShortDay(x.tu) + ' – ' : 'Đến '}${kmDay(x.den)}`;
  return 'Hãng chưa ghi hạn';
}
function kmTags(x) {
  return [x.isNew ? '<span class="km-tag new">Mới</span>' : '', x.changed ? '<span class="km-tag chg">Vừa đổi</span>' : '', x.ending ? '<span class="km-tag end">Sắp hết hạn</span>' : '', x.upcoming ? '<span class="km-tag up">Sắp bắt đầu</span>' : ''].join('');
}
// Ô ngay trên các gợi ý trước khi hỏi, cạnh ô giá đối thủ
function renderKmHint() {
  const el = $('#km-hint'); if (!el) return;
  const b = KM?.bulletin;
  if (!b || !b.total) { el.innerHTML = ''; return; }
  const unseen = kmUnseen(b).length;
  const top = b.list.slice(0, 3);
  const line = [`${b.total} chương trình đang chạy`, b.mineCount ? `${b.mineCount} có mã mình bán` : '', b.endingCount ? `${b.endingCount} sắp hết hạn` : ''].filter(Boolean).join(' · ');
  el.innerHTML = `<button type="button" class="mk-hint km-hint${unseen ? ' unseen' : ''}" id="km-hint-btn" aria-label="Mở khuyến mãi hãng">
    <div class="mk-hint-h">${KM_IC}<b>Khuyến mãi hãng</b>${b.at ? `<span class="wx-at">${esc(mkWhen(b.at))}</span>` : ''}<span class="mk-hint-more">Xem tất cả ›</span></div>
    <div class="mk-hint-s">${esc(line)}</div>
    <ul>${top.map((x) => `<li><span class="km-b">${esc(x.brand)}</span><span class="n">${x.isNew || x.changed ? `<i class="km-dot" title="${x.isNew ? 'Mới' : 'Vừa đổi'}"></i>` : ''}${esc(x.ten)}</span>${x.mine.length ? '<span class="km-mine">mình bán</span>' : ''}<span class="s">${esc(x.ending ? 'còn đến ' + kmShortDay(x.den) : x.den ? 'đến ' + kmShortDay(x.den) : '')}</span></li>`).join('')}</ul>
  </button>`;
  $('#km-hint-btn').onclick = () => openPromo();
}
function kmRow(x) {
  const mine = x.mine.length ? `<div class="km-mines"><b>Mình đang bán ${x.mine.length} mã:</b> ${x.mine.slice(0, 6).map((m) => `<span title="${esc(m.name)}">${esc(m.code)}</span>`).join('')}${x.mine.length > 6 ? `<span class="more">+${x.mine.length - 6}</span>` : ''}</div>` : '';
  const facts = [x.apDung ? `<div><span>Áp dụng</span>${esc(x.apDung)}</div>` : '', x.khuVuc ? `<div><span>Khu vực</span>${esc(x.khuVuc)}</div>` : '', x.kenh ? `<div><span>Nơi áp dụng</span>${esc(x.kenh)}</div>` : ''].join('');
  return `<div class="km-row${x.mine.length ? ' mine' : ''}">
    <div class="km-top"><span class="km-b">${esc(x.brand)}</span>${kmTags(x)}<span class="km-when${x.ending ? ' end' : ''}">${esc(kmWhenTxt(x))}</span></div>
    <a class="km-name" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.ten)}</a>
    ${x.uuDai ? `<div class="km-uu">${esc(x.uuDai)}</div>` : x.tom ? `<div class="km-uu">${esc(x.tom)}</div>` : ''}
    ${facts ? `<div class="km-facts">${facts}</div>` : ''}${mine}
  </div>`;
}
function renderPromo() {
  const b = KM?.bulletin;
  if (!b || !b.total) { $('#km-when').textContent = b?.at ? `Thu ${mkWhen(b.at)}` : ''; $('#km-sum').innerHTML = ''; $('#km-tabs').innerHTML = ''; $('#km-list').innerHTML = `<p class="mk-empty">${KM?.running ? 'Đang thu khuyến mãi, mở lại sau ít phút.' : b?.at ? 'Các hãng đang theo dõi chưa có chương trình nào còn hạn.' : 'Chưa thu lần nào. Máy chủ thu mỗi sáng.'}</p>`; return; }
  $('#km-when').textContent = `Thu ${mkWhen(b.at)} · ${b.brands.join(', ')}`;
  $('#km-sum').innerHTML = `<div><b>${b.total}</b><span>đang chạy</span></div><div class="${b.mineCount ? 'good' : ''}"><b>${b.mineCount}</b><span>có mã mình bán</span></div><div class="${b.endingCount ? 'warn' : ''}"><b>${b.endingCount}</b><span>sắp hết hạn</span></div>`;
  const tabs = [['', 'Tất cả', b.total], ['mine', 'Mình đang bán', b.mineCount], ...b.brands.map((k) => [k, k, b.list.filter((x) => x.brand === k).length])];
  if (!tabs.some((t) => t[0] === kmTab)) kmTab = '';
  $('#km-tabs').innerHTML = tabs.map(([k, t, n]) => `<button type="button" role="tab" data-k="${esc(k)}" aria-selected="${k === kmTab}" class="${k === kmTab ? 'on' : ''}">${esc(t)} <i>${n}</i></button>`).join('');
  $$('#km-tabs button').forEach((x) => (x.onclick = () => { kmTab = x.dataset.k; renderPromo(); }));
  const list = b.list.filter((x) => !kmTab || (kmTab === 'mine' ? x.mine.length : x.brand === kmTab));
  $('#km-list').innerHTML = list.length ? list.map(kmRow).join('') : '<p class="mk-empty">Không có chương trình nào trong mục này.</p>';
}
function openPromo() {
  renderPromo();
  if (!$('#dlg-promo').open) $('#dlg-promo').showModal();
  const b = KM?.bulletin;
  if (b) { localStorage.setItem(KM_SEEN(), String(Math.max(kmSeen(), ...b.list.map((x) => x.t || 0)))); $('#km-badge').hidden = true; renderKmHint(); }
}
$('#btn-promo').onclick = async () => { if (floatPanel()) panelToggle(false); await loadPromo(); openPromo(); };
$('#km-close').onclick = () => $('#dlg-promo').close();
$('#dlg-promo').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// Quản trị: bật/tắt, giờ thu, trang của hãng, ẩn chương trình, thu ngay
let kmPoll = null;
const KM_ST = { km: 'Khuyến mãi', tin: 'Tin thường, không hiện', loi: 'Chưa đọc được' };
async function loadPromoAdmin() {
  let r;
  try { r = await api('/api/admin/promo'); } catch (e) { return toast(e.message); }
  const c = r.config, f = $('#f-km');
  f.on.value = c.on ? '1' : '0'; f.hour.value = c.hour; f.soonDays.value = c.soonDays;
  f.sources.value = c.sources.map((s) => [s.brand, s.url, s.prefix, s.all ? 'tất cả' : ''].filter(Boolean).join(' | ')).join('\n');
  const pick = new Set(c.viewRoles || []);
  $('#km-roles').innerHTML = `<span>Vai trò được xem: <b>${esc(r.roles.filter((x) => pick.has(x.k)).map((x) => x.name).join(', ') || 'chưa có')}</b>, cộng bộ phận và người được tích riêng (quyền "Xem khuyến mãi hãng"). Quản trị luôn xem được.</span> <button type="button" class="link" data-org-open>Đổi ở Bộ phận &amp; vai trò ›</button>`;
  const L = r.last;
  $('#km-state').innerHTML = (r.running ? '<b>Đang thu khuyến mãi…</b> ' : '') + (L ? `Lần thu gần nhất: <b>${esc(stTime(L.at))}</b> (${esc(L.by)}), AI tóm ${L.ai} bài, hết ${fmtVnd(L.vnd || 0)}, mất ${Math.round(L.ms / 1000)} giây.${L.aiStop ? ` <span class="w-bad">Dừng tóm: ${esc(L.aiStop)}.</span>` : ''} Nhân viên đang thấy <b>${r.shown}</b> chương trình.` : 'Chưa thu lần nào.');
  $('#km-srcs').innerHTML = L ? '<tr><th>Hãng</th><th>Kết quả</th></tr>' + L.sources.map((x) => `<tr><td><b>${esc(x.brand)}</b><br><span class="muted">${esc(x.url)}</span></td><td>${x.error ? `<span class="w-bad">✗</span> ${esc(x.error)}` : `✓ ${x.links} bài trên trang · ${x.fresh} chương trình mới · ${x.changed} chương trình đổi · AI tóm ${x.ai} bài`}</td></tr>`).join('') : '';
  $('#km-progs').innerHTML = r.programs.length ? '<tr><th>Bài</th><th>Thời gian</th><th>Trạng thái</th><th></th></tr>' + r.programs.map((x) => `<tr class="${x.hidden || x.expired || x.status !== 'km' ? 'muted' : ''}"><td><b>${esc(x.brand)}</b> · <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title || x.url)}</a>${x.mine ? ` <span class="km-mine">${x.mine} mã mình bán</span>` : ''}</td><td>${x.den ? (x.tu ? esc(kmDay(x.tu)) + ' – ' : 'đến ') + esc(kmDay(x.den)) : x.status === 'km' ? 'chưa ghi hạn' : ''}</td><td>${esc(x.hidden ? 'Đã ẩn' : x.expired ? 'Đã hết hạn' : KM_ST[x.status] || x.status)}${x.err ? `<br><span class="muted">${esc(x.err)}</span>` : ''}</td><td>${x.status === 'km' ? `<button type="button" class="link" data-km-hide="${esc(x.id)}" data-h="${x.hidden ? '0' : '1'}">${x.hidden ? 'Hiện lại' : 'Ẩn'}</button>` : ''}</td></tr>`).join('') : '<tr><td class="muted">Chưa đọc bài nào.</td></tr>';
  $$('[data-km-hide]').forEach((b) => (b.onclick = async () => { try { await api('/api/admin/promo/hide', { body: { id: b.dataset.kmHide, hidden: b.dataset.h === '1' } }); loadPromoAdmin(); loadPromo(); } catch (e) { toast(e.message); } }));
  clearTimeout(kmPoll);
  if (r.running) kmPoll = setTimeout(() => { if (!$('#t-promo').classList.contains('hidden')) loadPromoAdmin(); }, 5000);
}
$('#f-km').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await api('/api/admin/promo', { body: { on: f.on.value === '1', hour: f.hour.value, soonDays: f.soonDays.value, sources: f.sources.value } });
    $('#km-out').textContent = 'Đã lưu'; setTimeout(() => ($('#km-out').textContent = ''), 2500);
    loadPromoAdmin(); loadPromo();
  } catch (err) { $('#km-out').textContent = err.message; }
});
$('#km-run').onclick = async () => {
  try { const r = await api('/api/admin/promo/run', { body: {} }); toast(r.started ? 'Đã bắt đầu thu khuyến mãi, mất vài phút' : 'Đang thu rồi'); loadPromoAdmin(); }
  catch (e) { toast(e.message); }
};
$('#km-open').onclick = async () => { await loadPromo(); if (!KM) return toast('Khuyến mãi hãng đang tắt'); openPromo(); };

// ---------- Vùng phụ trách + thời tiết theo tỉnh (0.35.0) ----------
let WX = null; // {list, hints, at, today, credit}
const WX_NAME = { nang: 'Nắng', may: 'Nhiều mây', suong: 'Sương mù', mua: 'Mưa', muato: 'Mưa to', dong: 'Dông' };
function wxIcon(k) {
  const sun = '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>';
  const cloud = '<path d="M7 18h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.3 3.3 0 0 0 7 18z"/>';
  const drops = (n) => ['<path d="M9 20.5l-1 2"/>', '<path d="M13 20.5l-1 2"/>', '<path d="M17 20.5l-1 2"/>'].slice(0, n).join('');
  const body = {
    nang: sun,
    may: '<path d="M8.5 6.2a4 4 0 0 1 6.9 1.7"/><path d="M7 19h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.3 3.3 0 0 0 7 19z"/>',
    suong: '<path d="M4 9h16M3 13h18M5 17h14"/>',
    mua: `<g transform="translate(0,-2.5)">${cloud}</g>${drops(2)}`,
    muato: `<g transform="translate(0,-2.5)">${cloud}</g>${drops(3)}`,
    dong: `<g transform="translate(0,-3)">${cloud}</g><path d="M12.5 15.5l-2 3.2h3l-2 3.3"/>`,
  }[k] || cloud;
  return `<svg class="wx-ic wx-${esc(k || 'may')}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}
const WX_TIP_IC = { nong: 'nang', ret: 'suong', mua: 'mua' };
const wxDeg = (x) => (x == null ? '–' : Math.round(x) + '°');
function wxDayName(d, today) {
  if (d === today) return 'Hôm nay';
  const t = new Date(d + 'T00:00:00Z'), n = new Date(today + 'T00:00:00Z');
  if ((t - n) / 86400000 === 1) return 'Mai';
  return ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][t.getUTCDay()] + ' ' + d.slice(8, 10) + '/' + d.slice(5, 7);
}
const wxRain = (d) => (d.rain >= 0.5 ? `${d.rain >= 10 ? Math.round(d.rain) : d.rain} mm` : d.pop != null && d.pop >= 30 ? `${d.pop}% mưa` : '');
// 0.47.0: dải Việc hôm nay, nằm trên ô thời tiết ở khung chat chính
let GVB = null;
// 0.47.1: nút Việc hôm nay ở đầu khung chat (anh chọn kiểu 2 ngày 30/12): luôn thấy khi đang trò chuyện, chấm đỏ là số khách hẹn lấy hôm nay
function renderGvHead(m, t) {
  const b = $('#gv-head'); if (!b) return;
  const n = (x) => x.toLocaleString('vi-VN');
  if (m && m.total) {
    b.hidden = false; b.dataset.go = 'me';
    $('#gv-head-t').textContent = 'Việc hôm nay';
    $('#gv-head-n').textContent = `${n(m.called)}/${n(m.total)}`;
    const left = m.total - m.done;
    b.title = left ? `Việc hôm nay: đã gọi ${n(m.called)} trên ${n(m.total)} khách${m.follow ? `, ${n(m.follow)} khách hẹn lấy hôm nay` : ''}` : `Đã gọi xong ${n(m.total)} khách hôm nay`;
    b.classList.toggle('done', !left);
    const d = $('#gv-head-dot'); d.hidden = !m.follow; d.textContent = m.follow || '';
  } else if (t) {
    b.hidden = false; b.dataset.go = t.admin ? 'admin' : 'me';
    $('#gv-head-t').textContent = 'Giao việc';
    $('#gv-head-n').textContent = `${n(t.called)}/${n(t.total)}`;
    b.title = `Hôm nay ${n(t.people)} người: đã gọi ${n(t.called)} trên ${n(t.total)} khách${t.notOpened ? `, ${n(t.notOpened)} người chưa mở` : ''}`;
    b.classList.remove('done');
    const d = $('#gv-head-dot'); d.hidden = !t.notOpened; d.textContent = t.notOpened || '';
  } else { b.hidden = true; return; }
  b.setAttribute('aria-label', b.title);
}
$('#gv-head').onclick = () => {
  if ($('#gv-head').dataset.go !== 'admin') return $('#btn-calls').click();
  $('#btn-admin').click(); const t = $('.tabs button[data-tab="t-calls"]'); if (t && !t.hidden) t.click();
};
setInterval(() => { if (!document.hidden && me && !$('#v-main').classList.contains('hidden')) loadGvBrief(); }, 5 * 60000);
async function loadGvBrief() {
  try { GVB = await api('/api/calls/brief'); } catch { GVB = null; }
  renderGvHint();
}
function renderGvHint() {
  const m = GVB?.mine, t = GVB?.team;
  renderGvHead(m, t);
  const el = $('#gv-hint'); if (!el) return;
  if (!m && !t) { el.innerHTML = ''; return; }
  const n = (x) => x.toLocaleString('vi-VN');
  let html = '';
  if (m && m.total) {
    const left = m.total - m.done;
    const line = left ? `${n(m.total)} khách cần gọi, đã gọi ${n(m.called)}${m.follow ? `, có ${n(m.follow)} khách hẹn lấy hôm nay` : ''}.` : `Đã gọi xong ${n(m.total)} khách hôm nay.`;
    html += `<button type="button" class="wx-hint gv-hint" id="gv-hint-me"><div class="mk-hint-h"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg><b>Việc hôm nay</b><span class="mk-hint-more">Mở việc hôm nay</span></div><div class="mk-hint-s">${line}</div></button>`;
  }
  if (t) {
    const line = `Hôm nay ${n(t.people)} người: đã gọi ${n(t.called)} trên ${n(t.total)} khách${t.notOpened ? `, ${n(t.notOpened)} người chưa mở` : ''}.`;
    html += `<button type="button" class="wx-hint gv-hint" id="gv-hint-team"><div class="mk-hint-h"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg><b>Giao việc</b><span class="mk-hint-more">${t.admin ? 'Mở Giao việc' : 'Xem từng người'}</span></div><div class="mk-hint-s">${line}</div></button>`;
  }
  el.innerHTML = html;
  const me = $('#gv-hint-me'); if (me) me.onclick = () => $('#btn-calls').click();
  const tm = $('#gv-hint-team'); if (tm) tm.onclick = () => {
    if (!t.admin) return $('#btn-calls').click();
    $('#btn-admin').click(); const b = $('.tabs button[data-tab="t-calls"]'); if (b && !b.hidden) b.click();
  };
}
async function loadWeather() {
  let r;
  try { r = await api('/api/weather'); } catch { return; }
  WX = r.on && r.list?.length ? r : null;
  renderWxHint();
}
// Ô thời tiết trên phần gợi ý trước khi hỏi: thấy ngay khi mở app, cạnh ô giá đối thủ
function renderWxHint() {
  const el = $('#wx-hint'); if (!el) return;
  if (!WX) { el.innerHTML = ''; return; }
  const have = WX.list.filter((x) => x.days.length);
  const order = [...have].sort((a, b) => (WX.hints.some((h) => h.codes.includes(b.code)) ? 1 : 0) - (WX.hints.some((h) => h.codes.includes(a.code)) ? 1 : 0));
  const top = order.slice(0, 4), more = WX.list.length - top.length;
  const tips = WX.hints.map((h) => `<div class="wx-tip ${esc(h.type)}">${wxIcon(WX_TIP_IC[h.type])}<span><b>${esc(h.text)}.</b> ${esc(h.tip)}</span></div>`).join('');
  const rows = top.map((x) => {
    const d0 = x.days[0];
    const next = x.days.slice(1, 4).map((d) => `<span class="wx-nx" title="${esc(wxDayName(d.d, WX.today))}: ${esc(WX_NAME[d.kind] || '')} ${wxDeg(d.tmin)}–${wxDeg(d.tmax)}"><small>${esc(wxDayName(d.d, WX.today))}</small>${wxIcon(d.kind)}<i>${wxDeg(d.tmax)}</i></span>`).join('');
    return `<div class="wx-row"><span class="wx-pn">${esc(x.name)}</span><span class="wx-today">${wxIcon(d0.kind)}<b>${wxDeg(d0.tmin)}–${wxDeg(d0.tmax)}</b><small>${esc(wxRain(d0) || WX_NAME[d0.kind] || '')}</small></span><span class="wx-next">${next}</span></div>`;
  }).join('');
  const none = !have.length ? `<div class="mk-hint-s">Máy chủ chưa thu thời tiết cho ${WX.list.length} tỉnh của bạn, mở lại sau ít phút.</div>` : '';
  el.innerHTML = `<button type="button" class="wx-hint" id="wx-hint-btn" aria-label="Mở thời tiết 7 ngày các tỉnh phụ trách">
    <div class="mk-hint-h">${wxIcon('nang')}<b>Thời tiết vùng phụ trách</b>${WX.at ? `<span class="wx-at">${esc(mkWhen(WX.at))}</span>` : ''}<span class="mk-hint-more">${more > 0 ? `Cả ${WX.list.length} tỉnh` : '7 ngày'} ›</span></div>
    ${tips}${none}<div class="wx-rows">${rows}</div>
  </button>`;
  $('#wx-hint-btn').onclick = openWeather;
}
function openWeather() {
  if (!WX) return;
  $('#wx-when').textContent = (WX.at ? `Cập nhật ${mkWhen(WX.at)} · ` : '') + `${WX.list.length} tỉnh`;
  $('#wx-tips').innerHTML = WX.hints.map((h) => `<div class="wx-tip ${esc(h.type)}">${wxIcon(WX_TIP_IC[h.type])}<span><b>${esc(h.text)}.</b> ${esc(h.tip)}</span></div>`).join('');
  $('#wx-full').innerHTML = WX.list.map((x) => `<div class="wx-card"><div class="wx-card-h"><b>${esc(x.name)}</b><small>dự báo tại ${esc(x.seat)}${x.now && x.now.t != null ? ` · bây giờ ${wxDeg(x.now.t)}` : ''}${x.stale && x.days.length ? ' · dữ liệu cũ' : ''}</small></div>` +
    (x.days.length ? `<div class="wx-days">${x.days.map((d) => `<div class="wx-d${d.d === WX.today ? ' on' : ''}"><small>${esc(wxDayName(d.d, WX.today))}</small>${wxIcon(d.kind)}<b>${wxDeg(d.tmax)}</b><i>${wxDeg(d.tmin)}</i><em>${esc(wxRain(d))}</em></div>`).join('')}</div>` : '<p class="muted">Chưa có dữ liệu, máy chủ đang thu.</p>') + '</div>').join('');
  $('#wx-foot').innerHTML = `Dự báo lấy theo tọa độ tỉnh lỵ cũ, trong tỉnh có thể khác. ${esc(WX.credit || '')}${WX.creditLink ? ` (<a href="${esc(WX.creditLink)}" target="_blank" rel="noopener noreferrer">nguồn</a>)` : ''}.`;
  if (!$('#dlg-wx').open) $('#dlg-wx').showModal();
}
$('#wx-close').onclick = () => $('#dlg-wx').close();
$('#dlg-wx').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// Quản trị: gán tỉnh cho từng người, cho bộ phận; cài đặt nguồn, số lần thu, câu gợi ý
let WXA = null, wgPane = 'wg-people', wxPoll = null;
const wxPName = (c) => WXA?.provinces.find((p) => p.code === c)?.name || c;
const wxChips = (codes, cls = '') => codes.map((c) => `<i class="wx-chip${cls}">${esc(wxPName(c))}</i>`).join('');
async function loadWxAdmin() {
  try { WXA = await api('/api/admin/weather'); } catch (e) { return toast(e.message); }
  renderWxAdmin();
}
function renderWxAdmin() {
  const A = WXA, c = A.config;
  $$('.wx-seg button').forEach((b) => b.classList.toggle('on', b.dataset.wg === wgPane));
  $$('.wg-pane').forEach((x) => (x.hidden = x.id !== wgPane));
  const withA = A.users.filter((x) => x.own.length || x.dept_.length).length;
  $('#wg-n-people').textContent = `${withA}/${A.users.length}`; $('#wg-n-dept').textContent = A.depts.filter((d) => d.codes.length).length || '';
  const last = A.history[0];
  $('#wx-state').innerHTML = (c.on ? '' : '<b class="w-bad">Thời tiết đang tắt.</b> ') + (A.running ? '<b>Đang thu thời tiết…</b> ' : '') +
    (A.inUse ? `Đang dùng <b>${A.inUse}</b> tỉnh, đã có dữ liệu ${A.have}.` : 'Chưa gán tỉnh cho ai.') +
    (last ? ` Lần thu gần nhất: <b>${esc(stTime(last.at))}</b> (${esc(last.by)}), ${last.ok}/${last.n} tỉnh được.` : '') +
    (A.failed.length ? `<br><span class="w-bad">Lỗi:</span> ${A.failed.slice(0, 4).map((x) => `${esc(x.name)} (${esc(x.error || '')})`).join('; ')}` : '');
  // Từng người
  const fd = $('#wx-fdept'), keep = fd.value;
  fd.innerHTML = `<option value="">Mọi bộ phận</option>${A.depts.map((d) => `<option>${esc(d.name)}</option>`).join('')}<option value="__none">Chưa có bộ phận</option><option value="__noarea">Chưa có tỉnh nào</option>`; fd.value = keep;
  renderWxPeople();
  $('#wx-depts').innerHTML = A.depts.map((d) => `<li class="wx-item"><div class="wx-who"><b>${esc(d.name)}</b><small>${d.n} người</small></div><div class="wx-chips">${d.codes.length ? wxChips(d.codes) : '<span class="muted">chưa gán tỉnh</span>'}</div><button type="button" class="btn" data-wx-pick="dept" data-key="${esc(d.name)}">Chọn tỉnh</button></li>`).join('') || '<li class="muted">Chưa có bộ phận nào. Thêm ở thẻ Bộ phận &amp; vai trò.</li>';
  // Cài đặt
  const f = $('#f-wx').elements;
  f.source.innerHTML = A.sources.map((s) => `<option value="${esc(s.k)}">${esc(s.name)}</option>`).join('');
  f.on.value = c.on ? '1' : '0'; f.source.value = c.source; f.timesPerDay.value = String(c.timesPerDay); if (!f.timesPerDay.value) f.timesPerDay.value = '4';
  f.contact.value = c.contact || ''; f.hints.value = c.hints ? '1' : '0';
  f.hotC.value = c.hotC; f.coldC.value = c.coldC; f.rainMm.value = c.rainMm; f.rainDays.value = c.rainDays;
  f.tip_nong.value = c.tips.nong || ''; f.tip_ret.value = c.tips.ret || ''; f.tip_mua.value = c.tips.mua || '';
  wxSrcNote();
  $('#wx-hist').innerHTML = A.history.length ? '<tr><th>Lúc</th><th>Ai</th><th>Nguồn</th><th>Kết quả</th></tr>' + A.history.map((h) => `<tr><td>${esc(stTime(h.at))}</td><td>${esc(h.by)}</td><td>${esc(h.src === 'openmeteo' ? 'Open-Meteo' : 'MET Norway')}</td><td>${h.ok}/${h.n} tỉnh${h.errors?.length ? `<br><span class="muted">${esc(h.errors.slice(0, 2).join('; '))}</span>` : ''}</td></tr>`).join('') : '<tr><td class="muted">Chưa thu lần nào.</td></tr>';
  clearTimeout(wxPoll);
  if (A.running) wxPoll = setTimeout(() => { if (!$('#t-wx').classList.contains('hidden')) loadWxAdmin(); }, 4000);
}
function wxSrcNote() {
  const v = $('#f-wx').elements.source.value;
  $('#wx-src-note').textContent = v === 'openmeteo'
    ? 'Open-Meteo: một lần gọi cho mọi tỉnh, có xác suất mưa. Gói miễn phí theo điều khoản của họ chỉ dành cho việc phi thương mại; công ty dùng lâu dài nên hỏi họ hoặc mua gói.'
    : 'MET Norway (Viện Khí tượng Na Uy, nguồn của yr.no): miễn phí, dùng được cho doanh nghiệp, chỉ cần ghi nguồn. Máy chủ hỏi từng tỉnh một và không hỏi lại một tỉnh dày hơn 3 giờ một lần.';
}
function renderWxPeople() {
  const A = WXA, q = looseJs($('#wx-q').value.trim()), fd = $('#wx-fdept').value;
  const list = A.users.filter((x) => (!q || looseJs(`${x.name} ${x.u} ${[...x.own, ...x.dept_].map(wxPName).join(' ')}`).includes(q)) &&
    (!fd || (fd === '__none' ? !x.dept : fd === '__noarea' ? !x.own.length && !x.dept_.length : looseJs(x.dept) === looseJs(fd))));
  $('#wx-people').innerHTML = list.map((x) => `<li class="wx-item${x.active ? '' : ' off'}"><div class="wx-who"><b>${esc(x.name)}</b><small>${esc(x.u)} · ${esc(x.dept || 'chưa có bộ phận')}${x.active ? '' : ' · đã khóa'}</small></div>` +
    `<div class="wx-chips">${x.own.length ? wxChips(x.own) : ''}${x.dept_.filter((c) => !x.own.includes(c)).length ? wxChips(x.dept_.filter((c) => !x.own.includes(c)), ' from') : ''}${!x.own.length && !x.dept_.length ? '<span class="muted">chưa có tỉnh</span>' : ''}</div>` +
    `<button type="button" class="btn" data-wx-pick="user" data-key="${esc(x.u)}">Chọn tỉnh</button></li>`).join('') || '<li class="muted">Không thấy ai khớp.</li>';
}
$$('.wx-seg button').forEach((b) => (b.onclick = () => { wgPane = b.dataset.wg; renderWxAdmin(); if (wgPane === 'wg-season') loadMvAdmin(); }));
$('#wx-q').oninput = () => renderWxPeople();
$('#wx-fdept').onchange = () => renderWxPeople();
$('#f-wx').elements.source.onchange = wxSrcNote;
$('#t-wx').addEventListener('click', (e) => { const b = e.target.closest('[data-wx-pick]'); if (b) openAreaPicker(b.dataset.wxPick, b.dataset.key); });
$('#f-wx').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    const r = await api('/api/admin/weather', { body: { on: f.on.value === '1', source: f.source.value, timesPerDay: f.timesPerDay.value, contact: f.contact.value, hints: f.hints.value === '1', hotC: f.hotC.value, coldC: f.coldC.value, rainMm: f.rainMm.value, rainDays: f.rainDays.value, tips: { nong: f.tip_nong.value, ret: f.tip_ret.value, mua: f.tip_mua.value } } });
    $('#wx-out').textContent = 'Đã lưu'; setTimeout(() => ($('#wx-out').textContent = ''), 2500);
    WXA = r.view; renderWxAdmin(); loadWeather();
  } catch (err) { $('#wx-out').textContent = err.message; }
});
$('#wx-run').onclick = async () => {
  try { const r = await api('/api/admin/weather/run', { body: {} }); toast(r.started ? `Đang thu thời tiết ${r.n} tỉnh` : r.fresh ? 'Các tỉnh vừa thu chưa đầy 3 giờ, chưa cần thu lại' : 'Đang thu rồi'); loadWxAdmin(); }
  catch (e) { toast(e.message); }
};
$('#wx-open').onclick = async () => { await loadWeather(); if (!WX) return toast('Tài khoản của anh chưa được gán tỉnh nào, hoặc thời tiết đang tắt'); openWeather(); };

// ---------- Mùa vụ theo tỉnh (0.37.0) ----------
// Người dùng: dòng nhắc cạnh ô thời tiết khi tỉnh mình phụ trách sắp vào mùa thu hoạch hoặc đang mùa
let MV = null; // {lines, more, all, calendar, today, leadDays}
async function loadSeason() {
  let r;
  try { r = await api('/api/season'); } catch { return; }
  MV = r.on && r.calendar?.length ? r : null;
  renderMvHint();
}
const MV_IC = '<svg class="wx-ic mv-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 13c-4 0-6-2.5-6-6 3.5 0 6 2 6 6zM12 10c0-3.5 2.5-6 6-6 0 3.5-2 6-6 6z" fill="currentColor" opacity=".85"/></svg>';
const mvLine = (x) => `<div class="wx-tip mv-tip ${x.state === 'soon' ? 'soon' : 'in'}">${MV_IC}<span><b>${esc(x.text)}.</b> ${esc(x.tip || '')}</span></div>`;
function renderMvHint() {
  const el = $('#mv-hint'); if (!el) return;
  if (!MV || !MV.lines.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<button type="button" class="wx-hint mv-hint" id="mv-hint-btn" aria-label="Mở lịch mùa vụ các tỉnh phụ trách">
    <div class="mk-hint-h">${MV_IC}<b>Mùa vụ vùng phụ trách</b><span class="mk-hint-more">${MV.more ? `Thêm ${MV.more} mùa` : 'Cả năm'} ›</span></div>
    ${MV.lines.map(mvLine).join('')}</button>`;
  $('#mv-hint-btn').onclick = openSeason;
}
// Vạch 12 tháng: tô các tháng thu hoạch, đánh dấu tháng hiện tại
function mvBar(from, to, nowM) {
  let h = '';
  for (let m = 1; m <= 12; m++) {
    const on = from <= to ? m >= from && m <= to : m >= from || m <= to;
    h += `<i class="${on ? 'on' : ''}${m === nowM ? ' now' : ''}" title="Tháng ${m}">${m}</i>`;
  }
  return `<span class="mv-bar" aria-hidden="true">${h}</span>`;
}
const mvState = (s) => (!s ? '' : s.state === 'in' ? '<em class="mv-st in">đang mùa</em>' : `<em class="mv-st soon">còn ${s.days} ngày</em>`);
function openSeason() {
  if (!MV) return;
  const nowM = +MV.today.slice(5, 7);
  $('#mv-when').textContent = `${MV.calendar.length} tỉnh · nhắc trước ${MV.leadDays} ngày`;
  $('#mv-tips').innerHTML = MV.all.map(mvLine).join('');
  $('#mv-full').innerHTML = MV.calendar.map((p) => `<div class="wx-card"><div class="wx-card-h"><b>${esc(p.name)}</b></div>` +
    (p.rows.length ? `<ul class="mv-rows">${p.rows.map((r) => `<li><span class="mv-c"><b>${esc(r.crop)}</b><small>${esc(r.months)}${r.note ? ' · ' + esc(r.note) : ''}</small></span>${mvBar(r.from, r.to, nowM)}${mvState(r.status)}</li>`).join('')}</ul>` : '<p class="muted">Chưa có dòng mùa vụ nào cho tỉnh này.</p>') + '</div>').join('');
  if (!$('#dlg-mv').open) $('#dlg-mv').showModal();
}
$('#mv-close').onclick = () => $('#dlg-mv').close();
$('#dlg-mv').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// Quản trị: bảng mùa vụ 63 tỉnh, thêm, sửa, xóa dòng, cài đặt nhắc
let MVA = null;
async function loadMvAdmin() {
  try { MVA = await api('/api/admin/season'); } catch (e) { return toast(e.message); }
  renderMvAdmin();
}
function renderMvAdmin() {
  const A = MVA; if (!A) return;
  const c = A.config, rows = A.rows;
  const unsure = rows.filter((r) => !r.sure).length, now = rows.filter((r) => r.status).length;
  const provs = new Set(rows.map((r) => r.prov)).size;
  $('#wg-n-season').textContent = rows.length;
  $('#mv-state').innerHTML = (c.on ? '' : '<b class="w-bad">Nhắc mùa vụ đang tắt.</b> ') +
    `Bảng có <b>${rows.length}</b> dòng cho ${provs}/63 tỉnh, <b>${unsure}</b> dòng chưa chắc. Hôm nay ${now} dòng đang mùa hoặc sắp vào mùa (báo trước ${c.leadDays} ngày).` +
    (A.inUse ? '' : ' Chưa gán tỉnh cho ai nên chưa ai thấy dòng nhắc.');
  const f = $('#f-mv').elements;
  f.on.value = c.on ? '1' : '0'; f.leadDays.value = c.leadDays; f.maxLines.value = c.maxLines; f.unsure.value = c.unsure ? '1' : '0';
  f.tipIn.value = c.tipIn || ''; f.tipSoon.value = c.tipSoon || '';
  const fr = $('#mv-freg'), keep = fr.value;
  fr.innerHTML = `<option value="">Mọi vùng</option>${A.regions.map((r) => `<option value="${esc(r.k)}">${esc(r.name)}</option>`).join('')}`; fr.value = keep;
  renderMvRows();
}
function renderMvRows() {
  const A = MVA, q = looseJs($('#mv-q').value.trim()), reg = $('#mv-freg').value, st = $('#mv-fst').value;
  const pv = Object.fromEntries(A.provinces.map((p) => [p.code, p]));
  const order = Object.fromEntries(A.provinces.map((p, i) => [p.code, i]));
  const nowM = +A.today.slice(5, 7);
  const list = A.rows.filter((r) => (!reg || pv[r.prov]?.region === reg) && (!q || looseJs(`${pv[r.prov]?.name} ${r.crop} ${r.note} ${r.src}`).includes(q)) &&
    (!st || (st === 'now' ? r.status : st === 'used' ? r.used : !r.sure))).sort((a, b) => order[a.prov] - order[b.prov]);
  let last = '';
  $('#mv-tbl').innerHTML = '<tr><th>Tỉnh</th><th>Cây trồng, vật nuôi</th><th>Mùa thu hoạch</th><th>Nguồn</th><th></th></tr>' + (list.map((r) => {
    const name = pv[r.prov]?.name || r.prov, first = name !== last; last = name;
    const src = r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.src || 'link')}</a>` : esc(r.src || '');
    return `<tr class="${first ? 'mv-first' : ''}${r.sure ? '' : ' mv-unsure'}"><td>${first ? `<b>${esc(name)}</b>${r.used ? '<small class="mv-used">có người phụ trách</small>' : ''}` : ''}</td>` +
      `<td><b>${esc(r.crop)}</b>${r.sure ? '' : ' <i class="mv-flag">chưa chắc</i>'}${r.note ? `<br><small class="muted">${esc(r.note)}</small>` : ''}</td>` +
      `<td>${mvBar(r.from, r.to, nowM)}<small>${esc(r.months)}</small> ${mvState(r.status)}</td><td><small>${src}</small></td>` +
      `<td><button type="button" class="btn" data-mv-edit="${esc(r.id)}">Sửa</button></td></tr>`;
  }).join('') || '<tr><td colspan="5" class="muted">Không có dòng nào khớp.</td></tr>');
  $('#mv-count').textContent = list.length === A.rows.length ? `${A.rows.length} dòng.` : `Đang xem ${list.length}/${A.rows.length} dòng.`;
}
$('#mv-q').oninput = () => renderMvRows();
$('#mv-freg').onchange = () => renderMvRows();
$('#mv-fst').onchange = () => renderMvRows();
$('#f-mv').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    const r = await api('/api/admin/season', { body: { on: f.on.value === '1', leadDays: f.leadDays.value, maxLines: f.maxLines.value, unsure: f.unsure.value === '1', tipIn: f.tipIn.value, tipSoon: f.tipSoon.value } });
    $('#mv-out').textContent = 'Đã lưu'; setTimeout(() => ($('#mv-out').textContent = ''), 2500);
    MVA = r.view; renderMvAdmin(); loadSeason();
  } catch (err) { $('#mv-out').textContent = err.message; }
});
$('#mv-open').onclick = async () => { await loadSeason(); if (!MV) return toast('Tài khoản của anh chưa được gán tỉnh nào, hoặc nhắc mùa vụ đang tắt'); openSeason(); };
$('#mv-reset').onclick = async () => {
  if (!confirm('Đưa bảng mùa vụ về bảng mặc định? Mọi dòng đã thêm hoặc sửa sẽ mất, cài đặt nhắc giữ nguyên.')) return;
  try { const r = await api('/api/admin/season/reset', { body: { confirm: 'mac-dinh' } }); MVA = r.view; renderMvAdmin(); loadSeason(); toast('Đã đưa về bảng mặc định'); } catch (e) { toast(e.message); }
};
// Hộp thêm, sửa một dòng
let MVR = null; // id đang sửa, hoặc null khi thêm
function openMvRow(id) {
  const A = MVA; if (!A) return;
  const r = id ? A.rows.find((x) => x.id === id) : null;
  MVR = r ? r.id : null;
  const f = $('#f-mvrow').elements;
  f.prov.innerHTML = A.regions.map((g) => `<optgroup label="${esc(g.name)}">${A.provinces.filter((p) => p.region === g.k).map((p) => `<option value="${esc(p.code)}">${esc(p.name)}</option>`).join('')}</optgroup>`).join('');
  const mo = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">Tháng ${i + 1}</option>`).join('');
  f.from.innerHTML = mo; f.to.innerHTML = mo;
  const reg = $('#mv-freg').value;
  f.prov.value = r?.prov || (reg ? A.provinces.find((p) => p.region === reg)?.code : '') || A.provinces[0].code;
  f.crop.value = r?.crop || ''; f.from.value = String(r?.from || 1); f.to.value = String(r?.to || 1);
  f.note.value = r?.note || ''; f.src.value = r?.src || ''; f.url.value = r?.url || ''; f.sure.checked = r ? !!r.sure : true;
  $('#mvr-title').textContent = r ? 'Sửa dòng mùa vụ' : 'Thêm dòng mùa vụ';
  $('#mvr-del').hidden = !r;
  $('#mvr-prev').textContent = r?.by ? `Sửa lần cuối: ${r.by}${r.at ? ', ' + stTime(r.at) : ''}` : r ? 'Dòng của bảng mặc định' : '';
  $('#dlg-mvrow').showModal();
  setTimeout(() => (r ? f.from : f.crop).focus(), 50);
}
$('#mv-add').onclick = () => openMvRow(null);
$('#mv-tbl').addEventListener('click', (e) => { const b = e.target.closest('[data-mv-edit]'); if (b) openMvRow(b.dataset.mvEdit); });
$('#mvr-close').onclick = $('#mvr-cancel').onclick = () => $('#dlg-mvrow').close();
$('#f-mvrow').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    const r = await api('/api/admin/season/row', { body: { id: MVR || undefined, prov: f.prov.value, crop: f.crop.value, from: f.from.value, to: f.to.value, note: f.note.value, src: f.src.value, url: f.url.value, sure: f.sure.checked } });
    MVA = r.view; $('#dlg-mvrow').close(); renderMvAdmin(); loadSeason(); toast(MVR ? 'Đã sửa dòng' : 'Đã thêm dòng');
  } catch (err) { toast(err.message); }
});
$('#mvr-del').onclick = async () => {
  if (!MVR || !confirm('Xóa dòng mùa vụ này?')) return;
  try { const r = await api('/api/admin/season/delete', { body: { id: MVR } }); MVA = r.view; $('#dlg-mvrow').close(); renderMvAdmin(); loadSeason(); toast('Đã xóa dòng'); } catch (e) { toast(e.message); }
};

// Hộp chọn tỉnh: theo vùng, gõ để lọc, chọn cả vùng một lần
let AR = null; // {kind, key, sel:Set}
function openAreaPicker(kind, key) {
  const A = WXA; if (!A) return;
  const cur = kind === 'dept' ? A.depts.find((d) => d.name === key)?.codes || [] : A.users.find((x) => x.u === key)?.own || [];
  AR = { kind, key, sel: new Set(cur) };
  const who = kind === 'dept' ? `bộ phận ${key}` : A.users.find((x) => x.u === key)?.name || key;
  $('#ar-title').textContent = `Chọn tỉnh cho ${who}`;
  const fromDept = kind === 'user' ? A.users.find((x) => x.u === key)?.dept_ || [] : [];
  $('#ar-sub').textContent = kind === 'dept' ? 'Ai ở bộ phận này cũng thấy các tỉnh chọn ở đây' : fromDept.length ? `Đã có từ bộ phận: ${fromDept.map(wxPName).join(', ')}` : 'Theo 63 tỉnh, thành cũ (trước sáp nhập 2025)';
  $('#ar-q').value = '';
  renderAreaPicker();
  $('#dlg-area').showModal();
  setTimeout(() => $('#ar-q').focus(), 50);
}
function renderAreaPicker() {
  const A = WXA, q = looseJs($('#ar-q').value.trim());
  const hit = (p) => !q || looseJs(`${p.name} ${p.seat}`).includes(q);
  $('#ar-body').innerHTML = A.regions.map((r) => {
    const ps = A.provinces.filter((p) => p.region === r.k && hit(p)); if (!ps.length) return '';
    const all = A.provinces.filter((p) => p.region === r.k), on = all.filter((p) => AR.sel.has(p.code)).length;
    return `<fieldset class="ar-reg"><legend><b>${esc(r.name)}</b><small>miền ${esc(r.mien)} · ${on}/${all.length}</small>${q ? '' : `<button type="button" class="link" data-ar-reg="${esc(r.k)}">${on === all.length ? 'Bỏ cả vùng' : 'Chọn cả vùng'}</button>`}</legend>` +
      `<div class="ar-grid">${ps.map((p) => `<label class="ar-p${AR.sel.has(p.code) ? ' on' : ''}" title="Dự báo tại ${esc(p.seat)}"><input type="checkbox" value="${esc(p.code)}"${AR.sel.has(p.code) ? ' checked' : ''}><span>${esc(p.name)}</span></label>`).join('')}</div></fieldset>`;
  }).join('') || '<p class="muted">Không có tỉnh nào khớp.</p>';
  $('#ar-n').textContent = AR.sel.size ? `Đã chọn ${AR.sel.size} tỉnh` : 'Chưa chọn tỉnh nào';
}
$('#ar-q').oninput = renderAreaPicker;
$('#ar-body').addEventListener('change', (e) => { const i = e.target.closest('input[type=checkbox]'); if (!i) return; if (i.checked) AR.sel.add(i.value); else AR.sel.delete(i.value); i.closest('.ar-p').classList.toggle('on', i.checked); $('#ar-n').textContent = AR.sel.size ? `Đã chọn ${AR.sel.size} tỉnh` : 'Chưa chọn tỉnh nào'; });
$('#ar-body').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ar-reg]'); if (!b) return;
  const all = WXA.provinces.filter((p) => p.region === b.dataset.arReg), full = all.every((p) => AR.sel.has(p.code));
  for (const p of all) if (full) AR.sel.delete(p.code); else AR.sel.add(p.code);
  renderAreaPicker();
});
$('#ar-clear').onclick = () => { AR.sel.clear(); renderAreaPicker(); };
$('#ar-close').onclick = $('#ar-cancel').onclick = () => $('#dlg-area').close();
$('#ar-save').onclick = async () => {
  const b = $('#ar-save'); b.disabled = true;
  try {
    const r = await api('/api/admin/weather/assign', { body: { kind: AR.kind, key: AR.key, codes: [...AR.sel] } });
    WXA = r.view; $('#dlg-area').close(); renderWxAdmin(); toast('Đã lưu tỉnh'); loadWeather();
  } catch (e) { toast(e.message); }
  b.disabled = false;
};

// ---------- Quản trị ----------
// Tab quản trị theo vai trò (máy chủ cũng chặn theo đúng vai trò này)
const TABS_FOR = { owner: ['t-dash', 't-team', 't-key', 't-users', 't-org', 't-usage', 't-sys', 't-kb', 't-stock', 't-market', 't-promo', 't-wx', 't-zalo', 't-calls', 't-cc'], admin: ['t-dash', 't-team', 't-users', 't-org', 't-kb', 't-stock', 't-market', 't-promo', 't-wx', 't-calls'], truongbp: ['t-kb'] };
const isOwnerMe = () => me?.role === 'owner';
$('#btn-admin').onclick = () => {
  show('#v-admin');
  const ok = TABS_FOR[me.role] || [];
  $$('.tabs button').forEach((b) => (b.hidden = !ok.includes(b.dataset.tab)));
  $$('.owner-only').forEach((el) => (el.hidden = !isOwnerMe()));
  admGroups(); ADM.classList.remove('adm-compact'); admPad();
  // 0.42.0: mở lại đúng mục lần trước (nếu tài khoản này còn được xem mục đó)
  const saved = admLoad().tab;
  const cur = $$('.tabs button').find((b) => !b.hidden && b.dataset.tab === saved) || $$('.tabs button').find((b) => !b.hidden && b.classList.contains('on')) || $$('.tabs button').find((b) => !b.hidden);
  cur.click();
  if (isOwnerMe()) { loadAdmin(); ccAdminBadge(); } else loadKb().catch(() => {});
};
// ---------- Sổ số liệu ----------
const KIND_VI = { trong_ngay: 'phát sinh trong ngày · cộng dồn', thoi_diem: 'số dư tại thời điểm', co_dinh: 'cố định · tự điền lại', chu: 'ghi chú' };
const fmtNum = (v) => (typeof v === 'number' ? v.toLocaleString('vi-VN') : esc(v ?? ''));
const viDay = (d) => d.split('-').reverse().join('/');
let lgUser = '';
let lgNotes = [];
const TAG_VI = { khach_hang: 'Khách hàng', ma_hang: 'Mã hàng', xe_giao_hang: 'Xe – giao hàng', gio_giac: 'Giờ giấc', quy_trinh: 'Quy trình', nguoi_lien_he: 'Người liên hệ', ca_nhan: 'Cá nhân', khac: 'Khác' };
const looseJs = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
function renderNotes() {
  const q = looseJs($('#lg-q').value.trim()), tg = $('#lg-tagf').value;
  const list = [...lgNotes].sort((a, b) => Math.max(b.used || 0, b.at || 0) - Math.max(a.used || 0, a.at || 0)).filter((n) => (!tg || (TAG_VI[n.tag] || n.tag || 'Khác') === tg) && (!q || looseJs(n.text).includes(q)));
  const shown = list.slice(0, 200);
  $('#lg-notes').innerHTML = (shown.length ? shown.map((n) => `<li><span><span class="tag">${esc(TAG_VI[n.tag] || n.tag || 'Khác')}</span> ${esc(n.text)}${n.suggest ? ` <span class="muted">(AI đề xuất nhóm mới: ${esc(n.suggest)})</span>` : ''}</span><button class="link" data-del="${esc(n.id)}" title="Xóa">✕</button></li>`).join('') : `<li class="muted"><span>${lgNotes.length ? 'Không thấy điều nào khớp.' : 'Chưa ghi nhớ gì.'}</span></li>`) + (list.length > shown.length ? `<li class="muted"><span>Còn ${list.length - shown.length} điều nữa — gõ chữ để tìm.</span></li>` : '');
  $$('#lg-notes [data-del]').forEach((b) => (b.onclick = async () => { await api('/api/ledger/note', { body: { u: lgUser, del: b.dataset.del } }); loadLedger(); }));
}
$('#lg-q').oninput = renderNotes;
$('#lg-tagf').onchange = renderNotes;
async function loadLedger() {
  const month = $('#lg-month').value;
  let r;
  try { r = await api('/api/ledger?' + new URLSearchParams({ ...(lgUser ? { u: lgUser } : {}), ...(month ? { month } : {}) })); } catch (e) { return toast(e.message); }
  lgUser = r.u; $('#lg-month').value = r.month;
  const sel = $('#lg-user');
  sel.hidden = !r.users;
  const opt = (v, t) => `<option value="${esc(v)}"${v === r.u ? ' selected' : ''}>${esc(t)}</option>`;
  if (r.users) sel.innerHTML = `<optgroup label="Từng người">${r.users.map((x) => opt(x.u, (x.name || x.u) + (x.dept ? ' · ' + x.dept : ''))).join('')}</optgroup>` + (r.depts?.length ? `<optgroup label="Ghi nhớ chung theo bộ phận">${r.depts.map((d) => opt(d.key, 'Chung · ' + d.name)).join('')}</optgroup>` : '');
  const tagOpts = r.tags.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
  const keepTag = $('#lg-tagf').value;
  $('#lg-tagf').innerHTML = '<option value="">Mọi nhóm</option>' + tagOpts; $('#lg-tagf').value = keepTag;
  { const keep = $('#f-note').tag.value; $('#f-note').tag.innerHTML = tagOpts; $('#f-note').tag.value = r.tags.includes(keep) ? keep : 'Khác'; }
  $('#lg-notes-h').textContent = r.dept ? `Ghi nhớ chung · ${r.dept}` : 'AI đang ghi nhớ';
  $('#lg-notes-p').textContent = (r.dept ? 'Mọi người trong bộ phận này đều dùng chung. Chỉ quản trị sửa được.' : 'Những điều AI nhớ về tài khoản này để không phải hỏi lại. Bấm ✕ để xóa điều sai.') + ` Đang có ${r.notes.length.toLocaleString('vi-VN')}/${r.limit.toLocaleString('vi-VN')} điều; quá hạn mức thì điều lâu không dùng tự bỏ.`;
  lgNotes = r.notes; renderNotes();
  $('#lg-notes-card').hidden = !!r.notesHidden; // ghi nhớ riêng chỉ chính người đó và quản trị cao nhất xem
  $('#f-note').hidden = !!r.readOnly;
  if (r.dept) { $('#lg-books').innerHTML = ''; return; }
  const host = $('#lg-books');
  if (!r.books.length) { host.innerHTML = '<div class="tab card lg-book"><p class="muted">Sổ chưa có số liệu. Khi gửi số báo cáo ngày cho AI (vd ảnh/file Báo cáo bán hàng ngày), AI tự ghi vào đây và tự cộng lũy kế từ đầu tháng.</p></div>'; return; }
  host.innerHTML = r.books.map((b, bi) => {
    const ms = Object.keys(b.metrics);
    const flows = ms.filter((m) => b.metrics[m] === 'trong_ngay' && b.summary[m]?.tong !== undefined).slice(0, 6);
    const sumCell = (m) => { const s = b.summary[m] || {}; return b.metrics[m] === 'trong_ngay' ? fmtNum(s.tong) : fmtNum(s.moi_nhat); };
    return `<div class="tab card lg-book"><h2>${esc(b.name)} <span class="muted">· ${b.days.length} ngày trong tháng ${esc(r.month.split('-').reverse().join('/'))}</span></h2>
      ${flows.length ? `<div class="lg-sum">${flows.map((m) => `<div><small>${esc(m)} · lũy kế tháng</small><b>${fmtNum(b.summary[m].tong)}</b></div>`).join('')}</div>` : ''}
      ${b.days.length ? `<div class="lg-wrap"><table class="lg-tbl"><thead><tr><th>Chỉ tiêu</th><th>Lũy kế / mới nhất</th>${b.days.map((d) => `<th>${viDay(d.day)}${r.readOnly ? '' : `<button class="x" data-b="${bi}" data-day="${d.day}" title="Xóa số ngày này">✕</button>`}</th>`).join('')}</tr></thead>
      <tbody>${ms.map((m) => `<tr><td>${esc(m)}<span class="kind">${KIND_VI[b.metrics[m]] || ''}</span></td><td class="sum">${sumCell(m)}</td>${b.days.map((d) => `<td>${fmtNum(d.values[m])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="muted">Tháng này chưa có số.</p>'}
    </div>`;
  }).join('');
  $$('#lg-books [data-day]').forEach((x) => (x.onclick = async () => {
    const b = r.books[+x.dataset.b];
    if (!confirm(`Xóa số ngày ${viDay(x.dataset.day)} khỏi sổ "${b.name}"?`)) return;
    try { await api('/api/ledger/day', { body: { u: lgUser, book: b.name, day: x.dataset.day } }); loadLedger(); } catch (e) { toast(e.message); }
  }));
}
$('#btn-ledger').onclick = () => { lgUser = ''; $('#lg-month').value = ''; show('#v-ledger'); $('#v-main').classList.remove('open'); loadLedger(); };
$('#btn-ledger-back').onclick = () => show('#v-main');
$('#lg-user').onchange = (e) => { lgUser = e.target.value; loadLedger(); };
$('#lg-month').onchange = () => loadLedger();
$('#f-note').addEventListener('submit', async (e) => {
  e.preventDefault(); const t = e.target.t.value.trim(); if (!t) return;
  try { await api('/api/ledger/note', { body: { u: lgUser, add: t, tag: e.target.tag.value } }); e.target.t.value = ''; loadLedger(); } catch (err) { toast(err.message); }
});
$('#btn-back').onclick = () => { show('#v-main'); loadUsage(); };
// 0.42.0: 12 mục gom thành 5 nhóm. Bấm nhóm thì hàng dưới chỉ hiện các mục con của nhóm đó.
// Mục nào tài khoản không được xem (thuộc tính hidden) thì không hiện; nhóm không còn mục nào thì ẩn luôn.
// Máy nhớ mục mở lần trước và mục mở gần nhất của từng nhóm (localStorage aig-adm-nav).
const ADM_NAV = 'aig-adm-nav';
function admLoad() { try { const v = JSON.parse(localStorage.getItem(ADM_NAV) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
function admSave(tab, grp) { try { const v = admLoad(); v.tab = tab; v.last = { ...(v.last || {}), [grp]: tab }; localStorage.setItem(ADM_NAV, JSON.stringify(v)); } catch {} }
const admSubs = (g) => $$('#ad-tabs button').filter((b) => b.dataset.grp === g && !b.hidden);
function admGroups() {
  const cur = $('#ad-tabs button.on');
  const g = cur && !cur.hidden ? cur.dataset.grp : '';
  $$('#ad-groups button[data-grp]').forEach((gb) => {
    const n = admSubs(gb.dataset.grp).length;
    gb.hidden = !n;
    const on = gb.dataset.grp === g;
    gb.classList.toggle('on', on); gb.setAttribute('aria-current', on ? 'true' : 'false');
  });
  $$('#ad-tabs button').forEach((b) => b.classList.toggle('off-grp', b.dataset.grp !== g));
  $('#ad-tabs').classList.toggle('single', admSubs(g).length < 2); // nhóm chỉ có một mục thì khỏi hiện hàng mục con
  admGroupBadges();
}
// Số chờ duyệt của Kiến thức / Hàng tồn hiện cả trên nút nhóm, để nhóm đang đóng vẫn thấy có việc
function admGroupBadges() {
  $$('#ad-groups button[data-grp]').forEach((gb) => {
    const sum = admSubs(gb.dataset.grp).reduce((a, b) => { const x = $('.badge', b); return a + (x && !x.hidden ? parseInt(x.textContent, 10) || 0 : 0); }, 0);
    const n = $('.g-n', gb); n.hidden = !sum; n.textContent = sum ? String(sum) : '';
  });
}
// 0.42.1: khung đầu cố định; phần dưới chừa đúng chiều cao khung. Cuộn xuống thì ẩn dải trạng thái, logo, dòng phụ cho khung gọn
// (chiều cao chừa giữ theo khung đầy đủ, nên nội dung không nhảy).
const ADM = $('#v-admin'), ADM_HEAD = $('#v-admin .admin-head');
function admPad() { if (!ADM.classList.contains('adm-compact') && ADM_HEAD.offsetHeight) ADM.style.setProperty('--adm-hh', ADM_HEAD.offsetHeight + 'px'); }
if (window.ResizeObserver) new ResizeObserver(admPad).observe(ADM_HEAD);
window.addEventListener('resize', admPad);
window.addEventListener('scroll', () => {
  if (ADM.classList.contains('hidden')) return;
  const y = window.scrollY;
  if (y > 80) ADM.classList.add('adm-compact'); else if (y < 20) { ADM.classList.remove('adm-compact'); admPad(); }
}, { passive: true });
new MutationObserver(admGroupBadges).observe($('#ad-tabs'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
$$('#ad-groups button[data-grp]').forEach((gb) => (gb.onclick = () => {
  const subs = admSubs(gb.dataset.grp); if (!subs.length) return;
  const last = (admLoad().last || {})[gb.dataset.grp];
  (subs.find((b) => b.dataset.tab === last) || subs[0]).click();
  if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'smooth' });
}));
$$('.tabs button').forEach((b) => (b.onclick = () => {
  $$('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  admGroups(); admSave(b.dataset.tab, b.dataset.grp);
  $$('#v-admin .tab[id^="t-"]').forEach((t) => t.classList.toggle('hidden', t.id !== b.dataset.tab));
  if (b.dataset.tab === 't-dash') loadDash();
  if (b.dataset.tab === 't-users') loadUsers();
  if (b.dataset.tab === 't-org') loadOrg();
  if (b.dataset.tab === 't-usage') loadUsageAdmin();
  if (b.dataset.tab === 't-sys') { loadDiag(); loadDomain(); loadBackup(); loadUpd(); }
  if (b.dataset.tab === 't-kb') loadKb();
  if (b.dataset.tab === 't-stock') loadStock();
  if (b.dataset.tab === 't-calls') loadCallsAdmin();
  if (b.dataset.tab === 't-cc') loadCcAdmin();
  if (b.dataset.tab === 't-team') loadTeam();
  if (b.dataset.tab === 't-market') loadMarketAdmin();
  if (b.dataset.tab === 't-promo') loadPromoAdmin();
  if (b.dataset.tab === 't-wx') { loadWxAdmin(); loadMvAdmin(); }
}));

// ---------- Tổng quan quản trị (0.31.0): bảng điều khiển nền tối ----------
const ADM_ACC = 'aig-adm-acc';
function admAccent(v) {
  v = v === 'hong' ? 'hong' : 'brand';
  $('#v-admin').dataset.acc = v;
  $$('.ad-acc button[data-acc]').forEach((b) => { const on = b.dataset.acc === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  try { localStorage.setItem(ADM_ACC, v); } catch {}
}
try { admAccent(localStorage.getItem(ADM_ACC)); } catch { admAccent('brand'); }
$$('.ad-acc button[data-acc]').forEach((b) => (b.onclick = () => admAccent(b.dataset.acc)));
// 0.34.0: mặc định nền sáng; nền tối chỉ khi quản trị tự bật
const ADM_THEME = 'aig-adm-theme';
function admTheme(dark) {
  if (dark) $('#v-admin').dataset.theme = 'dark'; else delete $('#v-admin').dataset.theme;
  $('#ad-theme').setAttribute('aria-pressed', String(!!dark));
  try { localStorage.setItem(ADM_THEME, dark ? 'dark' : 'light'); } catch {}
}
try { admTheme(localStorage.getItem(ADM_THEME) === 'dark'); } catch { admTheme(false); }
$('#ad-theme').onclick = () => admTheme($('#v-admin').dataset.theme !== 'dark');

const dNum = (n) => Math.round(n || 0).toLocaleString('vi-VN');
const dVn = (t) => new Date(+new Date(t) + 7 * 3600000), d2 = (n) => String(n).padStart(2, '0'); // giờ Việt Nam, không phụ thuộc máy
const dTime = (t) => { const d = dVn(t); return `${d2(d.getUTCHours())}:${d2(d.getUTCMinutes())}`; };
const dDay = (t) => { const d = dVn(t); return `${d2(d.getUTCDate())}/${d2(d.getUTCMonth() + 1)}`; };
const dLvl = (p) => (p >= 90 ? ' high' : p >= 70 ? ' mid' : '');
// thanh tiến độ chia vạch như mẫu
const segBar = (pct, n = 24) => {
  const p = Math.max(0, Math.min(100, pct || 0)), on = Math.round((p / 100) * n);
  return `<div class="seg${dLvl(p)}" role="img" aria-label="${Math.round(p)}%">${'<i class="on"></i>'.repeat(on)}${'<i></i>'.repeat(n - on)}</div>`;
};
const dTile = (cls, title, aside, body, go) => `<section class="dt ${cls}"><header><h3>${title}</h3>${aside ? `<span class="dt-aside">${aside}</span>` : ''}${go ? `<button type="button" class="link dt-go" data-go="${go}">Mở ›</button>` : ''}</header>${body}</section>`;
const dKpi = (label, val, sub) => `<div class="kpi"><span>${label}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
const shortModel = (m) => String(m || '').replace(/^claude-/, '').replace(/-\d{8}$/, '');

let dashBusy = false;
async function loadDash() {
  if (dashBusy) return;
  dashBusy = true;
  const own = isOwnerMe(), get = (u) => api(u).catch(() => null);
  const [users, kb, stock, usage, set, diag, bk] = await Promise.all([
    get('/api/admin/users'), get('/api/admin/kb'), get('/api/admin/stock'),
    own ? get('/api/admin/usage') : null, own ? get('/api/admin/settings') : null, own ? get('/api/admin/diag') : null, own ? get('/api/admin/backup') : null,
  ]);
  dashBusy = false;
  const names = Object.fromEntries((users || []).map((u) => [u.u, u.name || u.u]));
  const tiles = [], chips = ['<span class="ad-chip live">Trực tuyến</span>'];
  if (diag) chips.push(`<span class="ad-chip">Bản <b>${esc(diag.version)}</b></span>`);

  // Ngân sách tháng + câu hỏi tháng
  if (usage) {
    const now = new Date(Date.now() + 7 * 3600000), day = now.getUTCDate(), dim = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
    const cap = +(set?.monthlyVnd || 0), used = usage.monthTotal || 0, pct = cap > 0 ? (used / cap) * 100 : null;
    const proj = day ? (used / day) * dim : used;
    tiles.push(dTile('w4 hero', 'Ngân sách tháng', `tháng ${now.getUTCMonth() + 1}`,
      `<div class="big${pct != null ? dLvl(pct) : ''}">${pct != null ? Math.round(pct) + '<em>%</em>' : fmtVnd(used)}</div>` +
      (pct != null ? segBar(pct) : '') +
      `<p class="dt-note">Đã dùng <b>${fmtVnd(used)}</b>${cap > 0 ? ` / ${fmtVnd(cap)}` : ' · chưa đặt ngân sách'}. Theo đà này cả tháng khoảng <b>${fmtVnd(proj)}</b>${cap > 0 && proj > cap ? ', vượt ngân sách' : ''}.</p>`, own ? 't-usage' : ''));
    const by = usage.byUser || [];
    const asks = by.reduce((a, x) => a + (x.monthAsks || 0), 0), deep = by.reduce((a, x) => a + (x.monthDeep || 0), 0), imgs = by.reduce((a, x) => a + (x.monthImages || 0), 0), today = by.reduce((a, x) => a + (x.today || 0), 0);
    chips.push(`<span class="ad-chip">Câu hỏi tháng <b>${dNum(asks)}</b></span>`);
    tiles.push(dTile('w4', 'Lượt AI tháng này', 'mọi người',
      `<div class="kpis">${dKpi('Câu hỏi', dNum(asks))}${dKpi('Câu khó', dNum(deep), asks ? Math.round((deep / asks) * 100) + '%' : '')}${dKpi('Ảnh', dNum(imgs))}${dKpi('Tiền hôm nay', fmtVnd(today))}</div>`, 't-usage'));
    const days = [];
    for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() + 7 * 3600000 - i * 86400000).toISOString().slice(0, 10); days.push([d, usage.days?.[d] || 0]); }
    const max = Math.max(1, ...days.map((d) => d[1]));
    tiles.push(dTile('w4', 'Chi phí 30 ngày', `cao nhất ${fmtVnd(max)}`,
      `<div class="bars dash-bars">${days.map(([d, v]) => `<div style="height:${Math.max(2, (v / max) * 100)}%" data-t="${d.slice(8)}/${d.slice(5, 7)}: ${fmtVnd(v)}"></div>`).join('')}</div><div class="dt-axis"><span>${days[0][0].slice(8)}/${days[0][0].slice(5, 7)}</span><span>hôm nay</span></div>`, 't-usage'));
    const top = [...by].sort((a, b) => b.month - a.month).slice(0, 6);
    tiles.push(dTile('w6', 'Dùng nhiều nhất tháng', 'thanh = % hạn mức chu kỳ hiện tại',
      top.length ? `<ol class="dt-rank">${top.map((x, i) => `<li><span class="rk">${String(i + 1).padStart(2, '0')}</span><span class="nm">${esc(names[x.u] || x.u)}</span><b>${fmtVnd(x.month)}</b>${x.todayPct == null ? '<small class="muted">không giới hạn</small>' : `<span class="mini${dLvl(x.todayPct)}"><i style="width:${Math.min(100, x.todayPct)}%"></i></span><small>${x.todayPct}%</small>`}</li>`).join('')}</ol>` : '<p class="muted">Chưa có ai dùng tháng này.</p>', 't-usage'));
  }

  // Người dùng
  if (users) {
    const act = users.filter((u) => u.active), byDept = {};
    for (const u of act) { const d = u.dept || 'Chưa ghi bộ phận'; byDept[d] = (byDept[d] || 0) + 1; }
    const depts = Object.entries(byDept).sort((a, b) => b[1] - a[1]).slice(0, 6), dmax = Math.max(1, ...depts.map((d) => d[1]));
    chips.push(`<span class="ad-chip">Người dùng <b>${act.length}</b></span>`);
    tiles.push(dTile(usage ? 'w6' : 'w4', 'Tài khoản', `${users.length - act.length} đang khóa`,
      `<div class="big">${act.length}<em>/${users.length}</em></div><ul class="dt-depts">${depts.map(([d, n]) => `<li><span>${esc(d)}</span><span class="mini"><i style="width:${(n / dmax) * 100}%"></i></span><b>${n}</b></li>`).join('')}</ul>`, 't-users'));
  }

  // Kiến thức
  if (kb) {
    const pend = kb.items.filter((x) => x.status === 'cho_duyet').length, ok = kb.items.filter((x) => x.status === 'da_duyet').length;
    if (pend) chips.push(`<span class="ad-chip hot">Chờ duyệt <b>${pend}</b></span>`);
    tiles.push(dTile('w4', kb.deptOnly ? `Kiến thức ${esc(kb.scopes[0])}` : 'Kho kiến thức', '30 ngày qua',
      `<div class="big${pend ? ' hot' : ''}">${pend}<em> chờ duyệt</em></div><div class="kpis">${dKpi('Đã duyệt', dNum(ok))}${kb.docs ? dKpi('Tài liệu', dNum(kb.docs.length)) : ''}${dKpi('👍 / 👎', `${kb.feedback?.up || 0} / ${kb.feedback?.down || 0}`)}</div>`, 't-kb'));
  }

  // Hàng tồn
  if (stock) {
    const c = stock.current, pc = stock.prices;
    const staleH = +(stock.config?.staleHours || 0), age = c ? (Date.now() - (c.checkedAt || c.changedAt)) / 3600000 : 0, stale = c && staleH && age > staleH;
    if (c) chips.push(`<span class="ad-chip${stale ? ' hot' : ''}">Tồn kho <b>${dNum(c.count)}</b> mã</span>`);
    tiles.push(dTile('w4', 'Hàng tồn & bảng giá', c ? (stale ? 'số đã cũ' : 'đang cập nhật') : '',
      c ? `<div class="big${stale ? ' hot' : ''}">${dNum(c.count)}<em> mã</em></div><p class="dt-note">Nhận lần cuối <b>${esc(dTime(c.checkedAt || c.changedAt))} ${esc(dDay(c.checkedAt || c.changedAt))}</b>, số đổi lần cuối ${esc(dTime(c.changedAt))} ${esc(dDay(c.changedAt))}.${pc ? ` Bảng giá ${dNum(pc.count)} mã.` : ' Chưa có bảng giá.'}</p>`
        : '<p class="dt-note">Chưa có bảng tồn. Tải tệp hoặc cài bảng tính tự gửi.</p>', 't-stock'));
  }

  // Các bước cài đặt: vòng tròn nối nhau
  if (set) {
    const steps = [
      ['Khóa Claude', !!set.keyTail, 't-key'], ['Gửi thư', !!(set.smtpUser && set.smtpPassSet), 't-key'], ['Khóa ảnh', !!(set.geminiTail || set.openaiTail), 't-key'],
      ['Sao lưu', !!(bk?.on && bk.last?.ok), 't-sys'], ['Bảng tồn', !!stock?.current, 't-stock'], ['Bảng giá', !!stock?.prices, 't-stock'],
    ];
    const done = steps.filter((s) => s[1]).length;
    tiles.push(dTile('w8', 'Các bước cài đặt', `${done}/${steps.length} xong`,
      `<ol class="dt-steps">${steps.map(([t, ok, go], i) => `<li class="${ok ? 'ok' : ''}"><button type="button" data-go="${go}" aria-label="${esc(t)}: ${ok ? 'xong' : 'chưa xong'}"><span>${ok ? '✓' : String(i + 1).padStart(2, '0')}</span></button><b>${esc(t)}</b><small>${ok ? 'xong' : 'chưa'}</small></li>`).join('')}</ol>`, ''));
  }

  // Máy chủ
  if (diag) {
    const up = diag.uptimeSec || 0, upTxt = up >= 86400 ? `${Math.floor(up / 86400)} ngày ${Math.floor((up % 86400) / 3600)} giờ` : `${Math.floor(up / 3600)} giờ ${Math.floor((up % 3600) / 60)} phút`;
    const bkTxt = !bk ? '' : bk.last ? (bk.last.ok ? `sao lưu ${dTime(bk.last.at)} ${dDay(bk.last.at)}` : 'sao lưu gần nhất lỗi') : bk.on ? 'chưa sao lưu lần nào' : 'sao lưu đang tắt';
    tiles.push(dTile('w4', 'Máy chủ', esc(diag.node || ''),
      `<div class="big mono">${esc(diag.version)}</div><div class="kpis">${dKpi('Chạy liên tục', upTxt)}${dKpi('RAM cổng AI', diag.rssMB + ' MB')}${bk?.freeMB != null ? dKpi('Ổ còn trống', (bk.freeMB / 1024).toFixed(1) + ' GB') : ''}</div>${bkTxt ? `<p class="dt-note${bk?.last && !bk.last.ok ? ' bad' : ''}">${esc(bkTxt)}</p>` : ''}`, 't-sys'));
  }

  // Nhật ký hoạt động (chữ đơn cách)
  if (usage?.recent) {
    const tag = (x) => (x.test ? 'thử khóa' : x.kind === 'image' ? 'ảnh' : x.kind === 'route' ? 'chấm độ khó' : x.kind === 'spec' ? 'thông số' : x.kind === 'promo' ? 'khuyến mãi hãng' : x.kind === 'coach' ? 'luyện tập' : x.order ? 'đơn khách' : (x.tier || 1) >= 2 ? 'câu khó' : 'hỏi');
    const rows = usage.recent.slice(0, 14);
    tiles.push(dTile('w12 term', 'Nhật ký hoạt động', 'mới nhất trên cùng',
      rows.length ? `<ol class="dt-log">${rows.map((x) => `<li><span class="t">${esc(dTime(x.at))}</span><span class="w">${esc(names[x.u] || x.u)}</span><span class="m">${esc(shortModel(x.model))}</span><span class="k">${esc(tag(x))}</span><span class="v">${fmtVnd(x.vnd)}</span></li>`).join('')}</ol>` : '<p class="muted">Chưa có lượt nào.</p>', 't-usage'));
  }
  if (diag) {
    const errs = String(diag.log || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(-6).reverse();
    tiles.push(dTile('w4 term', 'Lỗi gần đây', errs.length ? `${errs.length} dòng cuối` : '',
      errs.length ? `<ol class="dt-log err">${errs.map((l) => `<li>${esc(l.slice(0, 160))}</li>`).join('')}</ol>` : '<p class="dt-note">Không có lỗi nào được ghi.</p>', 't-sys'));
  }

  $('#ad-strip').innerHTML = chips.join('');
  $('#dash-grid').innerHTML = tiles.length ? tiles.join('') : '<p class="muted">Chưa lấy được số liệu. Bấm Làm mới để thử lại.</p>';
  $('#dash-at').textContent = 'Số liệu lúc ' + dTime(Date.now());
}
$('#dash-grid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]'); if (!b) return;
  const t = $(`.tabs button[data-tab="${b.dataset.go}"]`);
  if (t && !t.hidden) { t.click(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
});
$('#dash-refresh').onclick = loadDash;

// ---------- Hàng tồn + thông số mã mới (quản trị) ----------
const ST_STATUS = { cho_duyet: 'Chờ anh duyệt', cho_tim: 'Chờ tìm', dang_tim: 'Đang tìm', tam_dung: 'Tạm dừng', khong_thay: 'Không tìm thấy', loi: 'Lỗi', da_duyet: 'Đã duyệt', bo: 'Đã bỏ' };
const CONF_VI = { cao: 'cao', trung_binh: 'trung bình', thap: 'thấp' };
const stTime = (t) => (t ? new Date(t).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
async function loadStock() {
  let r;
  try { r = await api('/api/admin/stock'); } catch (e) { return toast(e.message); }
  const c = r.current;
  $('#st-state').innerHTML = c
    ? `Đang có <b>${c.count.toLocaleString('vi-VN')}</b> mã. Số tồn đổi lần cuối: <b>${esc(stTime(c.changedAt))}</b> · kiểm tra lần cuối: ${esc(stTime(c.checkedAt))} · nguồn: ${esc(c.lastSource || c.source)}${c.warnings?.length ? `<br>⚠ ${esc(c.warnings.join('; '))}` : ''}`
    : 'Chưa có bảng tồn. Tải tệp tồn kho hoặc cài cho bảng tính tự gửi.';
  const cfg = r.config;
  if (r.isOwner) {
    $('#st-push-state').textContent = cfg.hasPush ? `Mã gửi tạo lúc ${stTime(cfg.pushAt)}.${cfg.lastPush ? ` Bảng tính gửi lần cuối ${stTime(cfg.lastPush.at)} (${cfg.lastPush.count} mã${cfg.lastPush.unchanged ? ', không đổi' : ''}).` : ' Bảng tính chưa gửi lần nào.'}` : 'Chưa cài. Bấm nút dưới để lấy đoạn mã dán vào bảng tính.';
    const f = $('#f-st-cfg'); f.autoSpec.value = cfg.autoSpec; f.specPerDay.value = cfg.specPerDay; f.staleHours.value = cfg.staleHours;
  }
  const pc = r.prices;
  $('#pr-state').innerHTML = pc
    ? `Đang có <b>${pc.count.toLocaleString('vi-VN')}</b> mã (${pc.lines.toLocaleString('vi-VN')} dòng giá). Giá đổi lần cuối: <b>${esc(stTime(pc.changedAt))}</b> · nhận lần cuối: ${esc(stTime(pc.checkedAt))} · nguồn: ${esc(pc.source)}${pc.warnings?.length ? `<br>⚠ ${esc(pc.warnings.join('; '))}` : ''}`
    : 'Chưa có bảng giá. Bảng tính gửi tab Bảng giá khi dùng đoạn mã từ bản 0.20.0 trở đi (tạo mã gửi mới rồi dán lại).';
  if (r.isOwner) {
    const pick = new Set(cfg.priceRoles || []);
    $('#pr-roles').innerHTML = `<span>Vai trò được hỏi giá: <b>${esc([...pick].map((k) => ROLE_VI[k] || k).join(', ') || 'chưa có')}</b>, cộng bộ phận và người được tích riêng.</span> <button type="button" class="link" data-org-open>Đổi ở Bộ phận &amp; vai trò ›</button>`;
    $('#f-pr-cfg').priceSite.value = cfg.priceSite || '';
  }
  prSearch();
  const n = r.specCounts;
  $('#st-badge').hidden = !n.cho_duyet; $('#st-badge').textContent = n.cho_duyet || '';
  $('#st-spec-state').textContent = `Mã có trong bảng tồn mà kho kiến thức chưa có thì AI tự tìm thông số trên trang hãng (không lấy giá), ghi nguồn, rồi chờ anh duyệt mới đưa vào kiến thức chung. Trước khi duyệt, AI vẫn nói được nhưng luôn kèm câu "chưa xác nhận". `
    + `Chờ duyệt ${n.cho_duyet} · chờ tìm ${n.cho_tim} · tạm dừng ${n.tam_dung} · không tìm thấy ${n.khong_thay}${n.loi ? ` · lỗi ${n.loi}` : ''}. Hôm nay đã tìm ${r.specToday}/${cfg.specPerDay} mã${r.isOwner ? `, tháng này hết ${r.specMonthVnd.toLocaleString('vi-VN')}đ` : ''}.${cfg.autoSpec === 'off' ? ' Đang tắt tự tìm.' : ''}${r.hasKey ? '' : ' Chưa có khóa API nên chưa tìm được.'}`;
  $('#st-resume-row').hidden = !n.tam_dung;
  if (n.tam_dung) $('#st-resume').textContent = `Tìm thông số cho ${n.tam_dung} mã đang tạm dừng`;
  const order = ['cho_duyet', 'dang_tim', 'cho_tim', 'loi', 'khong_thay', 'tam_dung', 'da_duyet', 'bo'];
  const list = [...r.specs].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)).slice(0, 150);
  $('#st-specs').innerHTML = list.length ? list.map((x, i) => `<div class="kb-item" data-i="${i}">
      <div class="meta-line"><span class="tag">${esc(ST_STATUS[x.status] || x.status)}</span> <b>${esc(x.code)}</b> · ${esc(x.name)}${x.group ? ' · ' + esc(x.group) : ''}${x.conf ? ` · độ tin cậy ${esc(CONF_VI[x.conf] || x.conf)}` : ''}</div>
      ${x.status === 'cho_duyet' ? `<textarea rows="4">${esc(x.text)}</textarea>` : x.text ? `<div>${esc(x.text)}</div>` : ''}
      ${x.sources?.length ? `<div class="meta-line">Nguồn: ${x.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a>`).join(' · ')}</div>` : ''}
      ${x.note || x.error ? `<div class="meta-line">${esc(x.note || x.error)}</div>` : ''}
      <div class="acts">${x.status === 'cho_duyet' ? '<button class="btn primary" data-a="duyet">Duyệt vào kiến thức</button>' : ''}${['cho_duyet', 'khong_thay', 'loi', 'cho_tim', 'tam_dung'].includes(x.status) ? '<button class="btn" data-a="bo">Bỏ</button>' : ''}${['khong_thay', 'loi', 'bo', 'cho_duyet'].includes(x.status) ? '<button class="btn" data-a="tim_lai">Tìm lại</button>' : ''}</div>
    </div>`).join('') : '<p class="muted">Chưa có mã mới nào.</p>';
  $$('#st-specs [data-a]').forEach((b) => (b.onclick = async () => {
    const box = b.closest('[data-i]'); const x = list[+box.dataset.i];
    try { await api('/api/admin/stock/spec', { body: { code: x.code, action: b.dataset.a, ...(b.dataset.a === 'duyet' ? { text: box.querySelector('textarea').value } : {}) } }); toast(b.dataset.a === 'duyet' ? 'Đã đưa vào kho kiến thức' : 'Đã lưu'); loadStock(); }
    catch (e) { toast(e.message); }
  }));
  stSearch();
}
async function stSearch() {
  const q = $('#st-q').value.trim();
  const host = $('#st-items');
  if (!q) { host.innerHTML = '<tr><td class="muted">Gõ mã hoặc tên hàng để xem số tồn.</td></tr>'; return; }
  try {
    const r = await api('/api/admin/stock/search?q=' + encodeURIComponent(q));
    host.innerHTML = '<tr><th>Mã</th><th>Tên</th><th>ĐVT</th><th>Tồn</th><th>Nhóm</th></tr>' + (r.items.length ? r.items.map((x) => `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td>${esc(x.unit)}</td><td>${x.qty !== null && x.qty !== undefined ? x.qty.toLocaleString('vi-VN') : esc(x.note || 'chưa rõ')}${x.kho ? `<br><small class="muted">${x.kho.map((k) => esc(k.kho + ': ' + (k.ton ?? k.ghi_chu ?? '?'))).join('; ')}</small>` : ''}</td><td>${esc(x.group)}</td></tr>`).join('') : '<tr><td colspan="5" class="muted">Không thấy.</td></tr>') + (r.total > r.items.length ? `<tr><td colspan="5" class="muted">Còn ${r.total - r.items.length} dòng nữa, gõ cụ thể hơn.</td></tr>` : '');
  } catch (e) { host.innerHTML = `<tr><td>${esc(e.message)}</td></tr>`; }
}
async function prSearch() {
  const q = $('#pr-q').value.trim();
  const host = $('#pr-items');
  if (!q) { host.innerHTML = '<tr><td class="muted">Gõ mã hoặc tên hàng để xem giá đang có trên AIGate.</td></tr>'; return; }
  try {
    const r = await api('/api/admin/stock/prices?q=' + encodeURIComponent(q));
    const rows = r.items.flatMap((x) => x.lines.map((l, i) => `<tr><td>${i ? '' : esc(x.code)}</td><td>${i ? '' : esc(x.name)}</td><td>${esc(l.gia || '')}</td><td>${esc(l.giam || '')}</td><td>${esc(l.gia_sau_giam || '')}</td><td>${esc(l.ap_dung_tu || '')}</td><td>${esc(l.chinh_sach || '')}</td></tr>`));
    host.innerHTML = '<tr><th>Mã</th><th>Tên</th><th>Giá</th><th>Giảm</th><th>Sau giảm</th><th>Áp dụng từ</th><th>Chính sách</th></tr>' + (rows.length ? rows.join('') : '<tr><td colspan="7" class="muted">Không thấy.</td></tr>') + (r.total > r.items.length ? `<tr><td colspan="7" class="muted">Còn ${r.total - r.items.length} mã nữa, gõ cụ thể hơn.</td></tr>` : '');
  } catch (e) { host.innerHTML = `<tr><td>${esc(e.message)}</td></tr>`; }
}
let prTimer;
$('#pr-q').oninput = () => { clearTimeout(prTimer); prTimer = setTimeout(prSearch, 250); };
$('#f-pr-cfg').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('/api/admin/stock/config', { body: { priceSite: e.target.priceSite.value } }); toast('Đã lưu'); loadStock(); } catch (err) { toast(err.message); }
});
let stTimer;
$('#st-q').oninput = () => { clearTimeout(stTimer); stTimer = setTimeout(stSearch, 250); };
$('#st-file').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const out = $('#st-file-out'); out.textContent = `Đang đọc ${f.name}…`;
  try {
    const r = await api('/api/admin/stock/upload', { raw: true, headers: { 'x-file-name': encodeURIComponent(f.name), 'content-type': 'application/octet-stream' }, body: f });
    out.textContent = r.unchanged ? `✓ ${r.count} mã, số tồn không đổi so với bản đang có.` : `✓ Đã cập nhật ${r.count} mã${r.added ? `, ${r.added} mã mới` : ''}.${r.specQueued ? ` AI sẽ tìm thông số cho ${r.specQueued} mã chưa có trong danh mục.` : ''}${r.specPaused ? ` ${r.specPaused} mã chưa có trong danh mục: tạm chưa tìm (nạp danh mục sản phẩm vào Kiến thức trước).` : ''}${r.warnings?.length ? ' ⚠ ' + r.warnings.join('; ') : ''}`;
  } catch (err) { out.textContent = '✗ ' + err.message; }
  e.target.value = ''; loadStock();
};
$('#st-push').onclick = async () => {
  if (!confirm('Tạo mã gửi mới? Đoạn mã cũ trong bảng tính (nếu có) sẽ ngừng gửi được, phải dán đoạn mới.')) return;
  try { const r = await api('/api/admin/stock/push-code', { body: {} }); $('#st-script').value = r.script; $('#st-script-box').hidden = false; loadStock(); }
  catch (e) { toast(e.message); }
};
$('#st-copy').onclick = async () => { try { await navigator.clipboard.writeText($('#st-script').value); toast('Đã chép đoạn mã'); } catch { $('#st-script').select(); toast('Bấm Ctrl+C để chép'); } };
$('#st-resume').onclick = async () => { try { const r = await api('/api/admin/stock/resume', { body: {} }); toast(`Sẽ tìm ${r.n} mã, mỗi 2 phút một mã, trong hạn mức mỗi ngày`); loadStock(); } catch (e) { toast(e.message); } };
$('#f-st-cfg').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target;
  try { await api('/api/admin/stock/config', { body: { autoSpec: f.autoSpec.value, specPerDay: f.specPerDay.value, staleHours: f.staleHours.value } }); toast('Đã lưu'); loadStock(); } catch (err) { toast(err.message); }
});

// ---------- Kho kiến thức (quản trị) ----------
let kbData = null;
async function loadKb() {
  kbData = await api('/api/admin/kb');
  $('#kb-docs-sec').hidden = !!kbData.deptOnly; // trưởng bộ phận: chỉ duyệt kiến thức của bộ phận mình
  $('#kb-title').textContent = kbData.deptOnly ? `Kiến thức bộ phận ${kbData.scopes[0]}` : 'Kho kiến thức công ty';
  const opts = (sel) => kbData.scopes.map((s) => `<option${s === sel ? ' selected' : ''}>${esc(s)}</option>`).join('');
  $('#f-kb').scope.innerHTML = opts(kbData.scopes[0]);
  $('#kb-doc-scope').innerHTML = opts(kbData.scopes[0]);
  $('#kb-fb').textContent = `30 ngày qua: ${kbData.feedback.up} lượt 👍, ${kbData.feedback.down} lượt 👎.`;
  const pend = kbData.items.filter((x) => x.status === 'cho_duyet');
  $('#kb-badge').hidden = !pend.length; $('#kb-badge').textContent = pend.length;
  const src = (x) => x.src?.kind === 'feedback' ? `👎 ${esc(x.srcName)} đính chính${x.src.note ? `: “${esc(x.src.note.slice(0, 160))}”` : ''}${x.src.question ? ` — câu hỏi: “${esc(x.src.question.slice(0, 100))}”` : ''}` : x.src?.kind === 'ai' ? `AI đề xuất khi trò chuyện với ${esc(x.srcName)}` : `Quản trị thêm`;
  $('#kb-pending').innerHTML = pend.length ? pend.map((x) => `<div class="kb-item${x.pii?.length ? ' has-pii' : ''}" data-id="${x.id}">${piiWarn(x)}<textarea>${esc(x.text)}</textarea><div class="meta-line">${src(x)} · ${new Date(x.at).toLocaleString('vi-VN')}</div><div class="acts"><select>${opts(x.scope)}</select><button class="btn primary" data-a="ok">✓ Duyệt</button><button class="btn" data-a="no">✕ Bỏ</button></div></div>`).join('') : '<p class="muted">Không có gì chờ duyệt.</p>';
  renderKbApproved();
  loadGaps();
  const ci = kbData.catalog;
  $('#kb-cat').textContent = !ci ? '' : ci.mode === 'off' ? 'Đang tắt đọc cả tài liệu (Khóa & cài đặt): AI chỉ tra đoạn liên quan.'
    : ci.chars ? `AI đang đọc cả ${ci.docs} tài liệu dùng chung toàn công ty (khoảng ${ci.chars.toLocaleString('vi-VN')} ký tự, ước ${ci.estTok.toLocaleString('vi-VN')} token) khi trả lời bằng ${ci.mode === 'all' ? 'mọi mô hình' : 'mô hình thường'}. Câu có file đính kèm hoặc cuộc trò chuyện quá dài thì tự quay về tra đoạn liên quan.`
    : ci.tooLong ? `Tài liệu dài hơn ${ci.maxChars.toLocaleString('vi-VN')} ký tự nên AI chỉ tra đoạn liên quan. Nâng mức ở Khóa & cài đặt nếu muốn AI đọc cả.` : '';
  $('#kb-docs').innerHTML = kbData.docs.length ? '<tr><th>Tài liệu</th><th>Phạm vi</th><th>Số đoạn</th><th>Ngày</th><th></th></tr>' + kbData.docs.map((d) => `<tr><td>${esc(d.name)}</td><td>${esc(d.scope)}</td><td>${d.chunks}</td><td>${new Date(d.at).toLocaleDateString('vi-VN')}</td><td><button class="link" data-doc="${d.id}">Xóa</button></td></tr>`).join('') : '<tr><td class="muted">Chưa có tài liệu nào.</td></tr>';
}
// 0.28.0: câu AI chưa trả lời được (chỉ quản trị cao nhất)
async function loadGaps() {
  const sec = $('#kb-gaps-sec'); if (!isOwnerMe()) { sec.hidden = true; return; }
  sec.hidden = false;
  let r; try { r = await api('/api/admin/gaps'); } catch { sec.hidden = true; return; }
  const list = r.items || [];
  $('#kb-gaps-n').textContent = list.length ? `(${list.length})` : '';
  $('#kb-gaps').innerHTML = list.length ? list.map((x) => `<div class="kb-item" data-gap="${esc(x.ids.join(','))}"><div><b>${esc(x.q || '(không có chữ)')}</b>${x.n > 1 ? ` <span class="muted">· hỏi ${x.n} lần</span>` : ''}</div><div class="meta-line">${x.kind === 'down' ? `👎 ${esc(x.name)}${x.note ? `: “${esc(x.note)}”` : ''}` : `AI trả lời: “${esc(x.a)}”`} · ${esc(x.name)}${x.dept ? ' (' + esc(x.dept) + ')' : ''} · ${new Date(x.at).toLocaleString('vi-VN')}</div><textarea rows="2" placeholder="Viết câu kiến thức đúng để AI dùng lần sau (vd: Tủ đông Sanaky bảo hành 24 tháng)…"></textarea><div class="acts"><select>${kbData.scopes.map((s) => `<option>${esc(s)}</option>`).join('')}</select><button class="btn primary" data-g="add">Thêm kiến thức</button><button class="btn" data-g="skip">Bỏ qua</button></div></div>`).join('') : '<p class="muted">Không có câu nào. AI đang trả lời được hết.</p>';
}
$('#kb-gaps').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-g]'); if (!b) return;
  const box = b.closest('.kb-item'), ids = box.dataset.gap.split(',');
  try {
    if (b.dataset.g === 'add') {
      const text = $('textarea', box).value.trim(); if (!text) return toast('Viết câu kiến thức trước đã');
      await api('/api/admin/kb/item', { body: { text, scope: $('select', box).value } });
      toast('Đã thêm vào kho kiến thức');
    }
    await api('/api/admin/gaps', { body: { ids } });
    loadKb();
  } catch (err) { toast(err.message); }
});
const piiWarn = (x) => (x.pii?.length ? `<div class="pii">⚠ Có thể chứa thông tin cá nhân: ${x.pii.map(esc).join(', ')} — kiểm tra trước khi duyệt cho mọi người thấy.</div>` : '');
function renderKbApproved() {
  const q = looseJs($('#kb-q').value.trim());
  const list = kbData.items.filter((x) => x.status === 'da_duyet' && (!q || looseJs(x.text).includes(q)));
  $('#kb-approved').innerHTML = list.length ? list.slice(0, 200).map((x) => `<div class="kb-item${x.pii?.length ? ' has-pii' : ''}" data-id="${x.id}">${piiWarn(x)}<textarea>${esc(x.text)}</textarea><div class="acts"><select>${kbData.scopes.map((s) => `<option${s === x.scope ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select><button class="btn" data-a="save">Lưu sửa</button><button class="btn" data-a="del">Xóa</button><span class="meta-line">${x.src?.kind === 'feedback' ? 'từ 👎 của ' + esc(x.srcName) : x.src?.kind === 'ai' ? 'AI đề xuất' : 'quản trị thêm'}</span></div></div>`).join('') : '<p class="muted">Chưa có kiến thức nào được duyệt.</p>';
}
$('#kb-q').oninput = () => kbData && renderKbApproved();
$('#t-kb').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-a],button[data-doc]'); if (!b) return;
  try {
    if (b.dataset.doc) { if (!confirm('Xóa tài liệu này khỏi kho kiến thức?')) return; await api('/api/admin/kb/doc', { body: { del: b.dataset.doc } }); return loadKb(); }
    const box = b.closest('.kb-item'), id = box.dataset.id, text = $('textarea', box).value.trim(), scope = $('select', box).value;
    if (b.dataset.a === 'ok' && box.classList.contains('has-pii') && !confirm('Câu này có thể chứa thông tin cá nhân. Duyệt thì mọi người trong phạm vi đã chọn đều thấy. Vẫn duyệt?')) return;
    if (b.dataset.a === 'ok') await api('/api/admin/kb/item', { body: { id, text, scope, status: 'da_duyet' } });
    if (b.dataset.a === 'no') await api('/api/admin/kb/item', { body: { id, status: 'tu_choi' } });
    if (b.dataset.a === 'save') { await api('/api/admin/kb/item', { body: { id, text, scope } }); toast('Đã lưu'); }
    if (b.dataset.a === 'del') { if (!confirm('Xóa điều này khỏi kho kiến thức?')) return; await api('/api/admin/kb/item', { body: { del: id } }); }
    loadKb();
  } catch (err) { toast(err.message); }
});
$('#f-kb').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('/api/admin/kb/item', { body: { text: e.target.text.value, scope: e.target.scope.value } }); e.target.text.value = ''; toast('Đã thêm vào kho kiến thức'); loadKb(); } catch (err) { toast(err.message); }
});
$('#kb-doc').onchange = async (e) => {
  const out = $('#kb-doc-out');
  for (const f of e.target.files) {
    out.textContent = `Đang đọc ${f.name}…`;
    try { const r = await api('/api/admin/kb/doc', { raw: true, headers: { 'x-file-name': encodeURIComponent(f.name), 'x-scope': encodeURIComponent($('#kb-doc-scope').value), 'content-type': 'application/octet-stream' }, body: f }); out.textContent = `Đã thêm ${r.name} (${r.chunks} đoạn)`; }
    catch (err) { out.textContent = `${f.name}: ${err.message}`; }
  }
  e.target.value = ''; loadKb();
};

$('#f-mail').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    await api('/api/admin/settings', { body: { adminEmail: f.adminEmail.value, smtpUser: f.smtpUser.value, smtpPass: f.smtpPass.value, smtpHost: f.smtpHost.value, smtpPort: +f.smtpPort.value } });
    $('#mail-out').textContent = 'Đã lưu. Bấm "Gửi thư thử" để kiểm tra.'; loadAdmin();
  } catch (err) { $('#mail-out').textContent = err.message; }
});
$('#btn-test-mail').onclick = async () => {
  $('#mail-out').textContent = 'Đang gửi…';
  try { const r = await api('/api/admin/test-mail', { body: {} }); $('#mail-out').textContent = `Đã gửi thư thử tới ${r.to}. Kiểm tra hộp thư (cả mục Spam).`; }
  catch (err) { $('#mail-out').textContent = err.message; }
};
async function loadAdmin() {
  loadKb().catch(() => {});
  const s = await api('/api/admin/settings');
  $('#key-state').innerHTML = s.keyTail ? `Đã có khóa, kết thúc bằng <b>…${esc(s.keyTail)}</b>. Nhập khóa mới để thay.` : '<b style="color:var(--warn)">Chưa có khóa.</b> Tạo ở platform.claude.com → Settings → API Keys (nên dùng workspace riêng có đặt hạn mức tiền).';
  const f = $('#f-set');
  $('#mem-suggest').innerHTML = s.memSuggest?.length ? 'AI đề xuất nhóm mới (thêm vào ô trên nếu thấy hợp): ' + s.memSuggest.map((x) => `<b>${esc(x.name)}</b> (${x.count} điều, vd: ${esc(x.vd.slice(0, 60))})`).join(' · ') : '';
  for (const k of ['remind', 'research', 'researchModel', 'researchSearches', 'researchLinks', 'researchPerDay', 'researchSearchNew', 'catalogFull', 'catalogWhen', 'catalogMaxChars', 'voiceInput', 'sttModel', 'sttMaxSec', 'webSearch', 'webSearchMax', 'codeExec', 'escalate', 'escalateModel', 'maxUploadMB', 'toolStepsFiles', 'toolSteps', 'toolMinutes', 'questionMaxVnd', 'linkRead', 'linkMax', 'memoryGroups', 'limitHours', 'memoryLimits', 'modelFast', 'modelDeep', 'modelMax', 'autoRoute', 'defaultDailyVnd', 'monthlyVnd', 'usdVnd', 'orgName', 'legalName', 'extraPrompt', 'imageProvider', 'imagesPerDay', 'geminiImageModel', 'openaiImageModel', 'imageVndGemini', 'imageVndOpenai']) f.elements[k].value = s[k] ?? '';
  const fm = $('#f-mail');
  for (const k of ['adminEmail', 'smtpUser', 'smtpHost', 'smtpPort']) fm.elements[k].value = s[k] ?? '';
  fm.smtpPass.value = '';
  $('#mail-state').innerHTML = s.smtpUser && s.smtpPassSet ? `Đang gửi thư bằng <b>${esc(s.smtpUser)}</b>. Nhập mật khẩu ứng dụng mới để thay.` : '<b style="color:var(--warn)">Chưa bật gửi thư</b> — "Quên mật khẩu" chưa gửi được link. Cần Gmail đã bật xác minh 2 bước và một mật khẩu ứng dụng.';
  $('#img-state').innerHTML = `Gemini: ${s.geminiTail ? `<b>đã có khóa …${esc(s.geminiTail)}</b>` : 'chưa có khóa'} · OpenAI: ${s.openaiTail ? `<b>đã có khóa …${esc(s.openaiTail)}</b>` : 'chưa có khóa'} · Mặc định vẽ bằng <b>${s.imageProvider === 'openai' ? 'OpenAI' : 'Gemini'}</b>, ${s.imagesPerDay} ảnh/người/ngày.`;
}
$('#f-key').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/admin/settings', { body: { apiKey: e.target.apiKey.value } });
    e.target.reset(); toast('Đã lưu khóa'); loadAdmin();
  } catch (err) { toast(err.message); }
});
$('#btn-test').onclick = async () => {
  $('#test-out').textContent = 'Đang thử…';
  try {
    const r = await api('/api/admin/test-key', { body: {} });
    $('#test-out').textContent = `✓ Khóa chạy tốt. AI trả lời "${r.reply.trim()}" sau ${(r.ms / 1000).toFixed(1)} giây (mô hình ${r.model}).`;
  } catch (err) { $('#test-out').textContent = '✗ ' + err.message; }
};
$('#f-set').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    await api('/api/admin/settings', { body: {
      remind: f.remind.value, research: f.research.value, researchModel: f.researchModel.value, researchSearches: f.researchSearches.value, researchLinks: f.researchLinks.value, researchPerDay: f.researchPerDay.value, researchSearchNew: f.researchSearchNew.value, catalogFull: f.catalogFull.value, catalogWhen: f.catalogWhen.value, catalogMaxChars: f.catalogMaxChars.value, voiceInput: f.voiceInput.value, sttModel: f.sttModel.value, sttMaxSec: f.sttMaxSec.value,
      webSearch: f.webSearch.value, webSearchMax: f.webSearchMax.value, codeExec: f.codeExec.value, escalate: f.escalate.value, escalateModel: f.escalateModel.value, maxUploadMB: f.maxUploadMB.value, toolStepsFiles: f.toolStepsFiles.value, toolSteps: f.toolSteps.value, toolMinutes: f.toolMinutes.value, questionMaxVnd: f.questionMaxVnd.value, linkRead: f.linkRead.value, linkMax: f.linkMax.value, memoryGroups: f.memoryGroups.value, limitHours: f.limitHours.value, memoryLimits: f.memoryLimits.value, modelFast: f.modelFast.value, modelDeep: f.modelDeep.value, modelMax: f.modelMax.value, autoRoute: f.autoRoute.value, defaultDailyVnd: f.defaultDailyVnd.value,
      monthlyVnd: f.monthlyVnd.value, usdVnd: f.usdVnd.value, orgName: f.orgName.value, legalName: f.legalName.value, extraPrompt: f.extraPrompt.value,
      imageProvider: f.imageProvider.value, imagesPerDay: f.imagesPerDay.value, geminiImageModel: f.geminiImageModel.value,
      openaiImageModel: f.openaiImageModel.value, imageVndGemini: f.imageVndGemini.value, imageVndOpenai: f.imageVndOpenai.value,
    } });
    loadAdmin();
    $('#set-out').textContent = 'Đã lưu';
    setTimeout(() => ($('#set-out').textContent = ''), 2500);
  } catch (err) { $('#set-out').textContent = err.message; }
});

let usersCache = [];
const uDraft = {}; // u → {trường: giá trị mới}
const U_FIELDS = ['name', 'dept', 'dailyVnd', 'limitHours', 'imagesPerDay', 'pdeep', 'role', 'manages'];
const ROLE_VI = { owner: 'Quản trị cao nhất', admin: 'Quản trị', truongbp: 'Trưởng phòng', ketoan: 'Kế toán (xem giá tài sản)', banhang: 'Nhân viên bán hàng', user: 'Nhân viên' };
let deptsCache = [];
// Ô chọn bộ phận: danh sách công ty + giá trị đang có (nếu lạ)
const deptOptions = (cur, empty = '— chưa có —') => { const list = cur && !deptsCache.includes(cur) ? [...deptsCache, cur] : deptsCache; return `<option value="">${empty}</option>` + list.map((d) => `<option${d === cur ? ' selected' : ''}>${esc(d)}</option>`).join(''); };
let customRoles = []; // vai trò tự tạo (0.33.0): [{id, name, base}]
const roleShow = (u, dept) => (u.roleId ? u.roleName : u.role === 'truongbp' ? `Trưởng phòng ${dept || ''}`.trim() : ROLE_VI[u.role] || u.role);
const ROLE_TAG = { owner: 'ok', admin: 'ok', truongbp: 'mid', ketoan: 'mid', banhang: '', user: '' };
// Người đang đăng nhập có sửa được dòng này không (quản trị phụ không sửa quản trị khác)
const canEditUser = (u) => isOwnerMe() || u.u === me.u || !['owner', 'admin'].includes(u.role);
const roleChoices = () => [...Object.entries(ROLE_VI).filter(([k]) => k !== 'owner' && (isOwnerMe() || k !== 'admin')), ...customRoles.map((r) => [r.id, r.name])];
const baseOfChoice = (v) => customRoles.find((r) => r.id === v)?.base || v;
// Phân tích kỹ riêng: '' = theo vai trò và bộ phận, '1' bật riêng, '0' tắt riêng
const pdeepOf = (x) => (x?.perms?.deep === true ? '1' : x?.perms?.deep === false ? '0' : '');
const uOrig = (u, k) => { const x = usersCache.find((y) => y.u === u); if (k === 'pdeep') return pdeepOf(x); if (k === 'role') return x?.roleId || x?.role || ''; const v = k === 'manages' ? (x?.manages || []).join(',') : x?.[k]; return v === null || v === undefined ? '' : String(v); };
async function loadUsers() {
  let og;
  [usersCache, deptsCache, og] = await Promise.all([api('/api/admin/users'), api('/api/admin/depts').catch(() => []), api('/api/admin/org').catch(() => null)]);
  customRoles = og ? og.roles.filter((r) => !r.builtin) : [];
  $('#bk-dept').innerHTML = deptOptions('', 'Bộ phận: giữ nguyên');
  { const f = $('#f-user'); const cur = f.dept.value; f.dept.innerHTML = deptOptions(cur); }
  loadArchived();
  $('#f-user').role.innerHTML = roleChoices().map(([k, t]) => `<option value="${k}">${t}</option>`).join('');
  $('#f-user').role.value = 'user';
  $('#f-user').role.onchange = (e) => { const f = $('#f-user'); if (e.target.value === 'banhang' && !f.dept.value && [...f.dept.options].some((o) => o.value === 'Bán hàng')) f.dept.value = 'Bán hàng'; };
  $('#bk-vnd').hidden = !isOwnerMe();
  for (const k of Object.keys(uDraft)) delete uDraft[k];
  renderUsers();
}
function renderUsers() {
  const val = (u, k) => (uDraft[u.u] && k in uDraft[u.u] ? uDraft[u.u][k] : uOrig(u.u, k));
  const chg = (u, k) => (uDraft[u.u] && k in uDraft[u.u] ? ' class="chg"' : '');
  const own = isOwnerMe();
  const roleCell = (u, dis) => (dis || u.role === 'owner' || u.u === me.u ? `<span class="st ${ROLE_TAG[u.role] || ''}">${esc(roleShow(u, val(u, 'dept')))}</span>` : `<select data-k="role">${roleChoices().map(([k, t]) => `<option value="${k}"${val(u, 'role') === k ? ' selected' : ''}>${k === 'truongbp' ? esc(`Trưởng phòng ${val(u, 'dept') || '(chọn Bộ phận)'}`) : t}</option>`).join('')}</select>`);
  const mgCell = (u, dis) => {
    if (baseOfChoice(val(u, 'role')) !== 'truongbp') return '';
    const cur = val(u, 'manages') ? String(val(u, 'manages')).split(',').filter(Boolean) : [];
    const txt = cur.length ? 'Xem thêm: ' + cur.join(', ') : 'Xem thêm phòng khác…';
    return dis ? (cur.length ? `<small class="muted">${esc(txt)}</small>` : '') : `<button type="button" class="link mg" data-act="manages" data-u="${esc(u.u)}">${esc(txt)}</button>`;
  };
  $('#tbl-users').innerHTML = `<tr><th><input type="checkbox" id="u-all" title="Chọn tất cả"></th><th>Tên đăng nhập</th><th>Họ tên</th><th>Bộ phận</th><th title="Bấm 'Các vai trò được làm gì' ở trên để xem chi tiết">Vai trò (quyền)</th>${own ? '<th>Hạn mức đ/chu kỳ</th>' : ''}<th>Chu kỳ (giờ)</th><th>Ảnh/ngày</th><th title="Theo nhóm: theo vai trò và bộ phận (Bộ phận & vai trò). Bật hay tắt riêng thì thắng. Có quyền: Phân tích kỹ luôn dùng mô hình mạnh.">Phân tích kỹ</th><th>Trạng thái</th><th></th></tr>` +
    usersCache.map((u) => {
      const dis = canEditUser(u) ? '' : ' disabled';
      return `<tr data-u="${esc(u.u)}"><td><input type="checkbox" class="u-sel"${dis}></td><td>${esc(u.u)}</td>` +
      `<td${chg(u, 'name')}><input data-k="name" value="${esc(val(u, 'name'))}"${dis}></td>` +
      `<td${chg(u, 'dept')}><select data-k="dept"${dis}>${deptOptions(val(u, 'dept'))}</select></td>` +
      `<td${chg(u, 'role')}>${roleCell(u, dis)}<div class="mg-wrap${uDraft[u.u] && 'manages' in uDraft[u.u] ? ' chg' : ''}">${mgCell(u, dis)}</div></td>` +
      (own ? `<td${chg(u, 'dailyVnd')}><input data-k="dailyVnd" inputmode="numeric" value="${esc(val(u, 'dailyVnd'))}" placeholder="mặc định"></td>` : '') +
      `<td${chg(u, 'limitHours')}><input data-k="limitHours" inputmode="numeric" value="${esc(val(u, 'limitHours'))}" placeholder="mặc định"${dis}></td>` +
      `<td${chg(u, 'imagesPerDay')}><input data-k="imagesPerDay" inputmode="numeric" value="${esc(val(u, 'imagesPerDay'))}" placeholder="mặc định"${dis}></td>` +
      `<td${chg(u, 'pdeep')}>${['owner', 'admin'].includes(u.role) ? '<span class="muted">Có (quản trị)</span>' : `<select data-k="pdeep"${dis}>${[['', `Theo nhóm (${u.eff?.deep?.base ? 'có' : 'không'})`], ['1', 'Bật riêng'], ['0', 'Tắt riêng']].map(([v, t]) => `<option value="${v}"${val(u, 'pdeep') === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`}</td>` +
      `<td>${u.active ? 'Đang dùng' : '<span class="tag off">Đã khóa</span>'}</td>` +
      `<td>${dis ? '' : `<button class="link" data-act="edit" data-u="${esc(u.u)}">Sửa / đổi mật khẩu</button>`}${own && u.u !== me.u ? `<button class="link" data-act="convs" data-u="${esc(u.u)}">Xem trò chuyện</button>` : ''}` +
      `${!dis && u.role !== 'owner' && u.u !== me.u ? `<button class="link" data-act="toggle" data-u="${esc(u.u)}">${u.active ? 'Khóa' : 'Mở khóa'}</button>` : ''}${own && u.role !== 'owner' && u.u !== me.u ? `<button class="link danger" data-act="delete" data-u="${esc(u.u)}">Xóa</button>` : ''}</td></tr>`;
    }).join('');
  updateUsersBar();
}
function setDraft(u, k, v) {
  const norm = String(v ?? '').trim();
  uDraft[u] ||= {};
  if (norm === uOrig(u, k)) delete uDraft[u][k]; else uDraft[u][k] = norm;
  if (!Object.keys(uDraft[u]).length) delete uDraft[u];
}
function updateUsersBar() {
  const n = Object.values(uDraft).reduce((a, d) => a + Object.keys(d).length, 0);
  const people = Object.keys(uDraft).length;
  $('#btn-users-save').disabled = !n;
  $('#btn-users-save').textContent = n ? `Lưu thay đổi (${people} người)` : 'Lưu thay đổi';
  const sel = $$('#tbl-users .u-sel:checked').length;
  $('#bulk-count').textContent = sel ? `Đã chọn ${sel} dòng` : 'Chưa chọn dòng nào';
  $$('#tbl-users tr[data-u]').forEach((tr) => tr.classList.toggle('sel', $('.u-sel', tr).checked));
}
$('#tbl-users').addEventListener('input', (e) => {
  const inp = e.target.closest('[data-k]'); if (!inp) return;
  const u = inp.closest('tr').dataset.u;
  setDraft(u, inp.dataset.k, inp.type === 'checkbox' ? inp.checked : inp.value);
  inp.closest('td').classList.toggle('chg', !!(uDraft[u] && inp.dataset.k in uDraft[u]));
  // đổi bộ phận → cập nhật chữ "Trưởng phòng …" trong ô vai trò của dòng đó
  if (inp.dataset.k === 'dept') { const o = inp.closest('tr').querySelector('select[data-k="role"] option[value="truongbp"]'); if (o) o.textContent = `Trưởng phòng ${inp.value || '(chọn Bộ phận)'}`; }
  // chọn Nhân viên bán hàng khi chưa có bộ phận → tự chọn Bán hàng
  if (inp.dataset.k === 'role' && inp.value === 'banhang') { const ds = inp.closest('tr').querySelector('select[data-k="dept"]'); if (ds && !ds.value && [...ds.options].some((o) => o.value === 'Bán hàng')) { ds.value = 'Bán hàng'; ds.dispatchEvent(new Event('input', { bubbles: true })); } }
  if (inp.dataset.k === 'role') { const w = inp.closest('td').querySelector('.mg-wrap'); const x = usersCache.find((y) => y.u === u); if (w && x) w.innerHTML = baseOfChoice(inp.value) === 'truongbp' ? `<button type="button" class="link mg" data-act="manages" data-u="${esc(u)}">${esc((uDraft[u]?.manages ?? (x.manages || []).join(',')) ? 'Xem thêm: ' + (uDraft[u]?.manages ?? (x.manages || []).join(',')).split(',').join(', ') : 'Xem thêm phòng khác…')}</button>` : ''; }
  updateUsersBar();
});
$('#tbl-users').addEventListener('change', (e) => {
  if (e.target.id === 'u-all') $$('#tbl-users .u-sel').forEach((c) => (c.checked = e.target.checked));
  if (e.target.id === 'u-all' || e.target.classList.contains('u-sel')) updateUsersBar();
});
$('#bk-apply').onclick = () => {
  const rows = $$('#tbl-users tr[data-u]').filter((tr) => $('.u-sel', tr).checked).map((tr) => tr.dataset.u);
  if (!rows.length) return toast('Tick chọn các dòng cần áp trước');
  const num = (v) => { v = v.trim(); if (!v) return undefined; if (/^(md|mặc định|mac dinh)$/i.test(v)) return ''; const n = +v.replace(/[.\s,đ]/g, ''); return isFinite(n) && n >= 0 ? String(n) : NaN; };
  const dept = $('#bk-dept').value.trim(), vnd = num($('#bk-vnd').value), hrs = num($('#bk-hours').value), img = num($('#bk-img').value), deep = $('#bk-deep').value;
  if (Number.isNaN(vnd) || Number.isNaN(img) || Number.isNaN(hrs) || (hrs !== undefined && hrs !== '' && (+hrs < 1 || +hrs > 168))) return toast('Hạn mức / ảnh phải là số, hoặc gõ md = mặc định');
  if (!dept && vnd === undefined && hrs === undefined && img === undefined && !deep) return toast('Điền ít nhất một ô ở thanh áp hàng loạt');
  for (const u of rows) {
    if (dept) setDraft(u, 'dept', dept);
    if (vnd !== undefined) setDraft(u, 'dailyVnd', vnd);
    if (hrs !== undefined) setDraft(u, 'limitHours', hrs);
    if (img !== undefined) setDraft(u, 'imagesPerDay', img);
    if (deep) setDraft(u, 'pdeep', deep === 'g' ? '' : deep);
  }
  const checked = new Set(rows);
  renderUsers();
  $$('#tbl-users tr[data-u]').forEach((tr) => { if (checked.has(tr.dataset.u)) $('.u-sel', tr).checked = true; });
  updateUsersBar();
  toast(`Đã áp cho ${rows.length} dòng — nhớ bấm Lưu thay đổi`);
};
$('#btn-users-undo').onclick = () => { for (const k of Object.keys(uDraft)) delete uDraft[k]; renderUsers(); };
$('#btn-users-save').onclick = async () => {
  const items = Object.entries(uDraft).map(([u, d]) => {
    const it = { u };
    for (const [k, v] of Object.entries(d)) { if (k === 'pdeep') it.perms = { deep: v === '' ? null : v === '1' }; else it[k] = (k === 'dailyVnd' || k === 'imagesPerDay' || k === 'limitHours') ? (v === '' ? null : +v) : v; }
    return it;
  });
  const bad = items.find((it) => ['dailyVnd', 'imagesPerDay', 'limitHours'].some((k) => it[k] !== undefined && it[k] !== null && !(it[k] >= 0)));
  if (bad) return toast(`${bad.u}: hạn mức / ảnh phải là số (để trống = mặc định)`);
  $('#btn-users-save').disabled = true;
  try {
    const r = await api('/api/admin/users/bulk', { body: { items } });
    $('#users-save-out').textContent = `Đã lưu ${r.saved} tài khoản`;
    if (r.heldAssets?.length) toast(r.heldAssets.map((h) => `${h.name} còn giữ ${h.n} thiết bị`).join('; ') + ' — vào Tài sản để thu hồi');
    setTimeout(() => ($('#users-save-out').textContent = ''), 3000);
    await loadUsers();
  } catch (err) { toast(err.message); updateUsersBar(); }
};
$('#btn-bulk-new').onclick = async () => {
  const lines = $('#bulk-new').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return toast('Dán danh sách vào ô trước');
  const items = lines.map((l) => { const c = (l.includes('\t') ? l.split('\t') : l.split(/[;,]/)).map((x) => x.trim()); return { u: c[0], name: c[1] || '', dept: c[2] || '', ...(c[3] ? { pw: c[3] } : {}), createIfMissing: true }; });
  const exist = items.filter((it) => usersCache.some((x) => x.u === it.u.toLowerCase()));
  if (exist.length && !confirm(`${exist.map((x) => x.u).join(', ')} đã có — sẽ cập nhật họ tên/bộ phận${exist.some((x) => x.pw) ? ' và mật khẩu' : ''} của những người này. Tiếp tục?`)) return;
  try {
    const r = await api('/api/admin/users/bulk', { body: { items } });
    $('#bulk-new-out').textContent = `Đã tạo ${r.created.length}, cập nhật ${r.saved - r.created.length}`;
    const out = $('#bulk-new-pw');
    if (r.created.length) { out.hidden = false; out.textContent = 'Gửi riêng cho từng người (chỉ hiện một lần):\n' + r.created.map((c) => `${c.name}: tên đăng nhập ${c.u} · mật khẩu ${c.pw}`).join('\n'); }
    $('#bulk-new').value = '';
    loadUsers();
  } catch (err) { $('#bulk-new-out').textContent = err.message; }
};
$('#tbl-users').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const u = usersCache.find((x) => x.u === b.dataset.u);
  if (b.dataset.act === 'edit') {
    const f = $('#f-user').elements;
    f.u.value = u.u; f.name.value = u.name; f.dept.innerHTML = deptOptions(u.dept || ''); f.dept.value = u.dept || ''; f.pw.value = ''; f.dailyVnd.value = u.dailyVnd ?? ''; f.limitHours.value = u.limitHours ?? ''; f.imagesPerDay.value = u.imagesPerDay ?? ''; f.pdeep.value = pdeepOf(u); f.email.value = u.email || '';
    const lockRole = u.role === 'owner' || u.u === me.u || (!isOwnerMe() && u.role === 'admin');
    if (lockRole && ![...f.role.options].some((o) => o.value === u.role)) f.role.insertAdjacentHTML('beforeend', `<option value="${u.role}">${ROLE_VI[u.role]}</option>`);
    f.role.value = u.roleId || u.role; f.role.disabled = lockRole;
    f.pw.scrollIntoView({ behavior: 'smooth', block: 'center' }); f.pw.focus();
  } else if (b.dataset.act === 'toggle') {
    const r = await api('/api/admin/users', { body: { u: u.u, active: !u.active } }).catch((err) => toast(err.message));
    if (r?.heldAssets?.length) toast(`${u.name} còn giữ ${r.heldAssets.length} thiết bị (${r.heldAssets.join(', ')}) — vào Tài sản để thu hồi`);
    loadUsers();
  } else if (b.dataset.act === 'manages') {
    openManages(u, b);
  } else if (b.dataset.act === 'delete') {
    if (Object.keys(uDraft).length && !confirm('Đang có thay đổi chưa lưu trong bảng, xóa tài khoản sẽ bỏ các thay đổi đó. Tiếp tục?')) return;
    if (!confirm(`Xóa tài khoản ${u.name} (${u.u})?\n\n• Người này bị đăng xuất, không đăng nhập được nữa.\n• Trò chuyện, file, sổ số liệu và ghi nhớ AI được cất vào mục "Tài khoản đã xóa", anh vẫn xem lại được.\n• Tên đăng nhập ${u.u} dùng lại được cho người khác.`)) return;
    const r = await api('/api/admin/users/delete', { body: { u: u.u } }).catch((err) => { toast(err.message); return null; });
    if (r) toast(`Đã xóa ${u.name}, dữ liệu đã cất vào lưu trữ`);
    loadUsers();
  } else if (b.dataset.act === 'convs') {
    const list = await api('/api/admin/convs/' + encodeURIComponent(u.u));
    if (!list.length) return toast(`${u.name} chưa có cuộc trò chuyện nào được lưu (trò chuyện xóa trước bản 0.13.1 thì không còn)`);
    const when = (t) => new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
    const pick = prompt(`Các cuộc trò chuyện của ${u.name} (nhập số để xem):\n` + list.slice(0, 30).map((c, i) => `${i + 1}. ${c.title} · ${when(c.updated)}${c.deleted ? ' · ĐÃ XÓA' : ''}`).join('\n'));
    const c = list[(+pick || 0) - 1];
    if (c) { show('#v-main'); await openConv(c.id, u.u); }
  }
});
$('#f-user').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const body = { u: f.u.value, name: f.name.value, dept: f.dept.value, perms: { deep: f.pdeep.value === '' ? null : f.pdeep.value === '1' }, limitHours: f.limitHours.value === '' ? null : +f.limitHours.value, imagesPerDay: f.imagesPerDay.value === '' ? null : +f.imagesPerDay.value, email: f.email.value };
  if (isOwnerMe()) body.dailyVnd = f.dailyVnd.value === '' ? null : +f.dailyVnd.value;
  if (!f.role.disabled) body.role = f.role.value;
  if (f.pw.value) body.pw = f.pw.value;
  try {
    await api('/api/admin/users', { body });
    $('#user-out').textContent = 'Đã lưu ' + body.u;
    e.target.reset(); f.role.disabled = false; loadUsers();
    setTimeout(() => ($('#user-out').textContent = ''), 3000);
  } catch (err) { $('#user-out').textContent = err.message; }
});

// Chọn các phòng trưởng phòng được xem thêm (sổ số liệu, tài sản của nhân viên các phòng đó)
function openManages(u, btn) {
  const dlg = $('#dlg-manages');
  const own = (uDraft[u.u]?.dept ?? u.dept) || '';
  const cur = new Set(String(uDraft[u.u]?.manages ?? (u.manages || []).join(',')).split(',').filter(Boolean));
  $('#mg-title').textContent = `${u.name}: Trưởng phòng ${own}`;
  $('#mg-list').innerHTML = deptsCache.filter((d) => d !== own).map((d) => `<label class="chk"><input type="checkbox" value="${esc(d)}"${cur.has(d) ? ' checked' : ''}> ${esc(d)}</label>`).join('') || '<p class="muted">Chưa có phòng nào khác trong danh sách bộ phận.</p>';
  dlg.dataset.u = u.u;
  dlg.showModal();
}
$('#mg-ok').onclick = () => {
  const dlg = $('#dlg-manages'), u = dlg.dataset.u;
  const v = $$('#mg-list input:checked').map((c) => c.value).join(',');
  setDraft(u, 'manages', v);
  dlg.close(); renderUsers();
};
$('#mg-cancel').onclick = () => $('#dlg-manages').close();

async function loadArchived() {
  const box = $('#archived-box'); if (!box) return;
  if (!isOwnerMe()) { box.hidden = true; return; }
  const list = await api('/api/admin/archived').catch(() => []);
  box.hidden = !list.length;
  const when = (t) => new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
  $('#archived-sum').textContent = `Tài khoản đã xóa (${list.length})`;
  $('#tbl-archived').innerHTML = '<tr><th>Tên đăng nhập</th><th>Họ tên</th><th>Bộ phận</th><th>Xóa lúc</th><th>Trò chuyện</th><th></th></tr>' + list.map((a) => `<tr><td>${esc(a.u)}</td><td>${esc(a.name || '')}</td><td>${esc(a.dept || '')}</td><td>${when(a.deletedAt)}</td><td>${a.convs}</td><td>${a.convs ? `<button class="link" data-arch="${esc(a.key)}" data-name="${esc(a.name || a.u)}">Xem trò chuyện</button>` : ''}</td></tr>`).join('');
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-arch]'); if (!b) return;
  const list = await api(`/api/admin/archived/${encodeURIComponent(b.dataset.arch)}/convs`).catch((err) => { toast(err.message); return []; });
  if (!list.length) return toast('Không có trò chuyện');
  const when = (t) => new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
  const pick = prompt(`Trò chuyện của ${b.dataset.name} (tài khoản đã xóa), nhập số để xem:\n` + list.slice(0, 30).map((c, i) => `${i + 1}. ${c.title} · ${when(c.updated)}${c.deleted ? ' · ĐÃ XÓA' : ''}`).join('\n'));
  const c = list[(+pick || 0) - 1];
  if (c) { show('#v-main'); await openConv(c.id, b.dataset.name, b.dataset.arch); }
});

async function loadUsageAdmin() {
  const r = await api('/api/admin/usage');
  const names = Object.fromEntries((usersCache.length ? usersCache : await api('/api/admin/users')).map((u) => [u.u, u.name]));
  $('#usage-sum').innerHTML = `Tháng này cả cổng: <b>${fmtVnd(r.monthTotal)}</b> <span class="muted">(ước tính theo bảng giá trong cài đặt; số chính xác xem trên Claude Console)</span>` +
    (r.byModel?.length ? '<br>Theo mô hình: ' + r.byModel.map((x) => `${esc(x.model)} <b>${x.n.toLocaleString('vi-VN')}</b> lượt, ${fmtVnd(x.vnd)}`).join(' · ') : '') +
    (r.orders?.n ? `<br>Trong đó đọc đơn khách ra mã: <b>${r.orders.n.toLocaleString('vi-VN')}</b> lượt (${r.orders.lines.toLocaleString('vi-VN')} dòng hàng), ${fmtVnd(r.orders.vnd)}` : '');
  $('#tbl-usage').innerHTML = '<tr><th>Người dùng</th><th>Hôm nay</th><th>% hạn mức (chu kỳ hiện tại)</th><th>Tháng này</th><th>Số câu hỏi tháng (câu khó)</th><th>Số ảnh tháng</th><th>Từ trước tới nay</th></tr>' +
    r.byUser.sort((a, b) => b.month - a.month).map((x) => `<tr><td>${esc(names[x.u] || x.u)}</td><td>${fmtVnd(x.today)}</td><td>${x.todayPct === null ? '<span class="muted">không giới hạn</span>' : x.todayPct + '% · ' + fmtVnd(x.winUsed) + ' / ' + fmtVnd(x.dailyCap) + ' trong ' + x.hours + ' giờ'}</td><td>${fmtVnd(x.month)}</td><td>${x.monthAsks}${x.monthDeep ? ` (${x.monthDeep})` : ''}</td><td>${x.monthImages || 0}</td><td>${fmtVnd(x.all)}</td></tr>`).join('');
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() + 7 * 3600000 - i * 86400000).toISOString().slice(0, 10);
    days.push([d, r.days[d] || 0]);
  }
  const max = Math.max(1, ...days.map((d) => d[1]));
  $('#usage-days').innerHTML = days.map(([d, v]) => `<div style="height:${(v / max) * 100}%" data-t="${d.slice(8)}/${d.slice(5, 7)}: ${fmtVnd(v)}"></div>`).join('');
  $('#tbl-recent').innerHTML = '<tr><th>Lúc</th><th>Người</th><th>Mô hình</th><th>Token vào/ra</th><th>Chi phí</th></tr>' +
    r.recent.map((x) => `<tr><td>${new Date(x.at).toLocaleString('vi-VN')}</td><td>${esc(names[x.u] || x.u)}${x.test ? ' <span class="tag">thử khóa</span>' : ''}${x.kind === 'image' ? ' <span class="tag">ảnh</span>' : ''}${x.kind === 'route' ? ' <span class="tag">chấm độ khó</span>' : x.kind === 'spec' ? ' <span class="tag">tìm thông số mã mới</span>' : x.kind === 'promo' ? ' <span class="tag">tóm khuyến mãi hãng</span>' : x.kind === 'coach' ? ' <span class="tag">luyện tập</span>' : ''}${x.order ? ' <span class="tag">đọc đơn khách</span>' : ''}</td><td>${esc(x.model || '')}${x.why ? `<small class="muted"> · ${esc(x.why)}</small>` : ''}</td><td>${(x.input_tokens || 0).toLocaleString('vi-VN')} / ${(x.output_tokens || 0).toLocaleString('vi-VN')}</td><td>${fmtVnd(x.vnd)}</td></tr>`).join('');
}

$('#f-imgkey').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    await api('/api/admin/settings', { body: { geminiKey: f.geminiKey.value, openaiKey: f.openaiKey.value } });
    e.target.reset(); toast('Đã lưu khóa ảnh'); loadAdmin();
  } catch (err) { toast(err.message); }
});
async function testImage(provider) {
  $('#img-test-out').textContent = `Đang thử vẽ 1 ảnh bằng ${provider === 'openai' ? 'OpenAI' : 'Gemini'}… (10–40 giây, tính 1 ảnh)`;
  $('#img-test-pic').innerHTML = '';
  try {
    const r = await api('/api/admin/test-image', { body: { provider } });
    $('#img-test-out').textContent = `✓ Vẽ được sau ${(r.ms / 1000).toFixed(1)} giây.`;
    $('#img-test-pic').innerHTML = `<img class="gen-img" src="/api/img/${r.image.id}" alt="Ảnh thử">`;
  } catch (err) { $('#img-test-out').textContent = '✗ ' + err.message; }
}
$('#btn-test-gemini').onclick = () => testImage('gemini');
$('#btn-test-openai').onclick = () => testImage('openai');

// ---------- Zalo trực: lệnh máy chủ ----------
async function runOp(action, confirmText) {
  if (confirmText && !confirm(confirmText)) return;
  const st = $('#op-state'), out = $('#op-out');
  st.textContent = `Đang gửi lệnh "${action}"…`; out.textContent = '';
  $$('[data-op]').forEach((b) => (b.disabled = true));
  try {
    const { id } = await api('/api/admin/ops', { body: { action, confirm: !!confirmText } });
    const t0 = Date.now();
    for (;;) {
      await new Promise((r) => setTimeout(r, 2000));
      const r = await api('/api/admin/ops/' + id);
      const sec = Math.round((Date.now() - t0) / 1000);
      if (r.state === 'done') {
        st.innerHTML = (r.ok ? '✓ Xong' : '✗ Lỗi: ' + esc(r.error)) + ` · "${esc(action)}" · ${(r.ms / 1000).toFixed(1)} giây`;
        out.textContent = r.out || '(không có nội dung)'; out.scrollTop = 1e9; break;
      }
      st.textContent = r.state === 'running' ? `Đang chạy "${action}"… ${sec} giây` : r.state === 'queued' ? `Đang chờ máy chủ nhận lệnh… ${sec} giây` : `Chưa thấy kết quả… ${sec} giây`;
      if (r.state === 'queued' && sec > 60) { st.textContent = 'Máy chủ chưa nhận lệnh sau 60 giây. Có thể chưa cài bộ chạy lệnh (cần chạy lại bộ cài một lần).'; break; }
      if (sec > 1800) { st.textContent = 'Quá 30 phút chưa xong, bấm Xem trạng thái để kiểm tra.'; break; }
    }
  } catch (err) { st.textContent = '✗ ' + err.message; }
  $$('[data-op]').forEach((b) => (b.disabled = false));
}
$$('[data-op]').forEach((b) => (b.onclick = () => runOp(b.dataset.op, b.dataset.confirm)));
$('#duty-pkg').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  $('#duty-pkg-out').textContent = `Đang tải ${f.name} (${(f.size / 1048576).toFixed(1)} MB)…`;
  try {
    const r = await api('/api/admin/ops-upload', { raw: true, body: f, headers: { 'content-type': 'application/octet-stream' } });
    $('#duty-pkg-out').textContent = `✓ Đã tải gói ${f.name} · ${(r.size / 1048576).toFixed(1)} MB · sha256 ${r.sha256.slice(0, 16)}… Bấm "3. Cài gói đã tải".`;
  } catch (err) { $('#duty-pkg-out').textContent = '✗ ' + err.message; }
});

async function loadDiag() {
  try {
    const d = await api('/api/admin/diag');
    $('#sys-state').textContent = `Phiên bản ${d.version} · Node ${d.node} · chạy liên tục ${Math.round(d.uptimeSec / 60)} phút · dùng ${d.rssMB} MB RAM · ${d.mem}`;
    $('#sys-log').textContent = d.log || '(trống)';
    $('#sys-log').scrollTop = 1e9;
  } catch (err) { $('#sys-state').textContent = err.message; }
}
$('#btn-diag').onclick = loadDiag;
let DOM = null;
async function loadDomain() {
  try { DOM = await api('/api/admin/domain'); } catch { return; }
  $('#dom-state').innerHTML = `Đang vào bằng <b>${esc(DOM.host)}</b>${DOM.domain ? ` · tên miền riêng đã lưu: <b>${esc(DOM.domain)}</b>` : ''}. Muốn dùng tên miền riêng: ở trang quản lý tên miền (Mắt Bão) thêm <b>bản ghi A</b> trỏ về <b>${esc(DOM.ip || '?')}</b> (tên "ai" → ai.tenmien.vn, hoặc "@" → tenmien.vn), chờ 5–30 phút rồi nhập tên miền dưới đây. Địa chỉ cũ vẫn dùng được.`;
  if (DOM.domain && !$('#f-dom').domain.value) $('#f-dom').domain.value = DOM.domain;
}
$('#f-dom').addEventListener('submit', async (e) => {
  e.preventDefault();
  const out = $('#dom-out'), d = e.target.domain.value.trim();
  if (!d) return;
  out.textContent = 'Đang kiểm tra tên miền…';
  let r;
  try { r = await api('/api/admin/domain', { body: { domain: d, ip: DOM?.ip } }); } catch (err) { out.textContent = '✗ ' + err.message; return; }
  out.textContent = `✓ ${r.domain} đã trỏ đúng. Đang cài lại máy chủ để bật HTTPS cho tên miền mới (3–10 phút, cổng có thể gián đoạn ít phút)…`;
  const t0 = Date.now();
  for (;;) {
    await new Promise((x) => setTimeout(x, 5000));
    const sec = Math.round((Date.now() - t0) / 1000);
    let st = null; try { st = await api('/api/admin/ops/' + r.id); } catch {}
    if (st?.state === 'done') {
      out.innerHTML = st.ok ? `✓ Xong. Mở <a href="https://${esc(r.domain)}">https://${esc(r.domain)}</a> và đăng nhập lại (link trong email cũng đã đổi sang tên miền mới).` : '✗ Cài lại lỗi: ' + esc(st.error || '') + ' — xem nhật ký bên dưới.';
      break;
    }
    out.textContent = `Đang cài lại máy chủ… ${sec} giây (tải lại trang này cũng được, việc vẫn chạy).`;
    if (sec > 1500) { out.textContent = 'Quá lâu chưa xong. Thử mở https://' + r.domain + ' xem đã vào được chưa.'; break; }
  }
});
// ---- Sao lưu cuối ngày ----
const vnTime = (t) => new Date(t).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
async function loadBackup() {
  let b; try { b = await api('/api/admin/backup'); } catch (err) { $('#bk-state').textContent = err.message; return; }
  const f = $('#f-bk');
  f.hour.value = b.hour; f.keep.value = b.keep; f.on.checked = b.on;
  f.pass.placeholder = b.hasPass ? 'Đã có mật khẩu (gõ để đổi)' : 'Mật khẩu sao lưu (≥ 12 ký tự)';
  const last = b.last ? (b.last.ok ? `✓ bản gần nhất ${vnTime(b.last.at)} (${mb(b.last.size)})` : `✗ lần sao lưu ${vnTime(b.last.at)} lỗi: ${esc(b.last.error)}`) : 'chưa sao lưu lần nào';
  const pull = b.lastPull ? `laptop tải lần cuối ${vnTime(b.lastPull.at)}` : (b.hasToken ? 'laptop chưa tải lần nào' : 'chưa cài laptop');
  $('#bk-state').innerHTML = `${b.on ? `<b>Đang bật</b>, tự sao lưu sau ${b.hour}:00 mỗi ngày` : '<b>Đang tắt</b>'} · ${last} · ${pull}${b.freeMB != null ? ` · ổ máy chủ còn trống ${(b.freeMB / 1024).toFixed(1)} GB` : ''}${b.running ? ' · đang sao lưu…' : ''}`;
  $('#bk-files').innerHTML = b.files.length ? 'Trên máy chủ: ' + b.files.map((x) => `${esc(x.name)} (${mb(x.size)})`).join(' · ') : '';
}
$('#f-bk').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, out = $('#bk-out'), body = { on: f.on.checked, hour: +f.hour.value, keep: +f.keep.value };
  if (f.pass.value || f.pass2.value) {
    if (f.pass.value !== f.pass2.value) { out.textContent = '✗ Hai lần gõ mật khẩu không giống nhau'; return; }
    if (!confirm('Lưu mật khẩu sao lưu này? Anh chép nó ra nơi an toàn: quên mật khẩu thì không mở được các bản sao lưu làm bằng nó.')) return;
    body.pass = f.pass.value;
  }
  try { await api('/api/admin/backup', { body }); f.pass.value = f.pass2.value = ''; out.textContent = '✓ Đã lưu'; loadBackup(); } catch (err) { out.textContent = '✗ ' + err.message; }
});
$('#btn-bk-run').onclick = async () => {
  const out = $('#bk-out'); out.textContent = 'Đang sao lưu… (vài giây đến vài phút)';
  try { const r = await api('/api/admin/backup/run', { body: {} }); out.textContent = `✓ Đã tạo ${r.name} (${mb(r.size)})`; } catch (err) { out.textContent = '✗ ' + err.message; }
  loadBackup();
};
$('#btn-bk-laptop').onclick = async () => {
  if (!confirm('Tạo bộ cài mới cho laptop? Mã tải cũ (nếu đã cài trước đây) sẽ hết hiệu lực, laptop cũ phải cài lại bằng tệp mới.')) return;
  const out = $('#bk-out');
  try {
    const r = await api('/api/admin/backup/laptop', { body: {} });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([r.script], { type: 'application/octet-stream' }));
    a.download = r.fileName; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    out.textContent = `✓ Đã tải ${r.fileName}. Trên laptop: bấm chuột phải vào tệp → "Run with PowerShell". Tệp có mã tải riêng, đừng gửi cho ai; cài xong tệp tự xóa.`;
  } catch (err) { out.textContent = '✗ ' + err.message; }
  loadBackup();
};
// Chờ kết quả một lệnh máy chủ; cổng có thể khởi động lại giữa chừng nên lỗi mạng tạm thời thì chờ tiếp.
async function waitOp(id, out, label, maxSec = 1800) {
  const t0 = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 3000));
    const sec = Math.round((Date.now() - t0) / 1000);
    let r = null; try { r = await api('/api/admin/ops/' + id); } catch {}
    if (r?.state === 'done') return r;
    out.textContent = !r ? `${label}… ${sec} giây (cổng đang khởi động lại)` : r.state === 'queued' ? `Đang chờ máy chủ nhận lệnh… ${sec} giây` : `${label}… ${sec} giây`;
    if (r?.state === 'queued' && sec > 60) { out.textContent = 'Máy chủ chưa nhận lệnh sau 60 giây.'; return null; }
    if (sec > maxSec) { out.textContent = 'Quá lâu chưa xong, tải lại trang để xem.'; return null; }
  }
}
$('#btn-update').onclick = async () => {
  if (!confirm('Tải bản mới và khởi động lại cổng? Người đang hỏi dở có thể bị gián đoạn vài giây.')) return;
  const out = $('#update-out');
  out.textContent = 'Đang cập nhật…';
  try {
    const r = await api('/api/admin/update', { body: {} });
    if (!r.queued) { out.textContent = 'Đã cập nhật: ' + r.head + '. Đang khởi động lại…'; setTimeout(() => location.reload(), 4000); return; }
    const st = await waitOp(r.id, out, 'Đang cập nhật', 600);
    if (!st) return;
    if (!st.ok) { out.textContent = '✗ ' + (st.error || 'Lỗi') ; return; }
    out.textContent = '✓ ' + ((st.out || '').match(/Đã lên bản: (.*)/)?.[1] || 'Đã cập nhật') + '. Đang tải lại trang…';
    setTimeout(() => location.reload(), 3000);
  } catch (err) { out.textContent = '✗ ' + err.message; }
};
async function loadUpd() {
  let d; try { d = await api('/api/admin/update-info'); } catch (err) { $('#upd-state').textContent = err.message; return; }
  $('#upd-mode').value = d.mode;
  $('#btn-upd-secure').hidden = d.secure && d.codeLocked;
  const key = d.keyState ? (d.keyState.ok ? `<b>GitHub đã nhận khóa</b> (kiểm tra ${vnTime(d.keyState.at)}), chuyển kho sang riêng tư được` : `GitHub <b>chưa nhận khóa</b> (kiểm tra ${vnTime(d.keyState.at)}): kho còn công khai thì vẫn cập nhật bình thường`) : (d.pubKey ? 'chưa kiểm tra khóa với GitHub' : 'chưa có khóa');
  $('#upd-state').innerHTML = d.secure && d.codeLocked
    ? `✓ Đã bật khóa an toàn: máy chủ tự kéo mã bằng khóa chỉ đọc, cổng AI không sửa được mã của chính nó. Khóa: ${key}.`
    : `<b>Chưa bật khóa an toàn</b>${d.codeLocked ? '' : ' (thư mục mã còn ghi được)'}. Bấm "Bật khóa an toàn" một lần lúc ít người dùng: cổng ngừng khoảng 1 phút.`;
  $('#upd-key').hidden = !d.pubKey;
  $('#upd-key').textContent = d.pubKey ? 'Khóa công khai của máy chủ (dán vào GitHub → kho AIGate → Settings → Deploy keys → Add deploy key, KHÔNG tick "Allow write access"):\n\n' + d.pubKey : '';
}
$('#upd-mode').onchange = async (e) => {
  const mode = e.target.value;
  if (mode === 'tag' && !confirm('Chỉ cập nhật lên bản đã đánh số (thẻ v…) trên GitHub? Bản mới chưa đánh số sẽ không được lấy về.')) { e.target.value = 'main'; return; }
  try { await api('/api/admin/update-mode', { body: { mode } }); $('#upd-out').textContent = '✓ Đã lưu cách cập nhật'; } catch (err) { $('#upd-out').textContent = '✗ ' + err.message; }
  loadUpd();
};
$('#btn-upd-key').onclick = async () => {
  const out = $('#upd-out');
  try {
    const { id } = await api('/api/admin/ops', { body: { action: 'deploy-key' } });
    const st = await waitOp(id, out, 'Đang kiểm tra khóa', 120);
    if (st) out.textContent = st.ok ? ((st.out || '').match(/[✓✗][^\n]*$/)?.[0] || '✓ Xong') : '✗ ' + (st.error || 'Lỗi') + ' (cần bấm "Bật khóa an toàn" trước)';
  } catch (err) { out.textContent = '✗ ' + err.message; }
  loadUpd();
};
$('#btn-upd-secure').onclick = async () => {
  if (!confirm('Cài lại hạ tầng cổng AI để bật khóa an toàn? Cổng tạm ngừng khoảng 1 phút.')) return;
  const out = $('#upd-out');
  try {
    const { id } = await api('/api/admin/ops', { body: { action: 'reinstall-aigate', confirm: true } });
    const st = await waitOp(id, out, 'Đang cài lại hạ tầng');
    if (!st) return;
    if (!st.ok) { out.textContent = '✗ ' + (st.error || 'Lỗi') + ' (xem Nhật ký cổng AI ở tab Zalo trực)'; return; }
    // Bộ chạy cũ báo "xong" cả khi không tải được bộ cài (vd kho đã riêng tư): kiểm tra lại trạng thái thật.
    let d = null; try { d = await api('/api/admin/update-info'); } catch {}
    if (!d?.secure || !d?.codeLocked) { out.textContent = '✗ Cài lại xong nhưng khóa an toàn CHƯA bật (kho đã chuyển riêng tư trước bước này?). Cổng vẫn chạy như cũ. Để kho công khai rồi bấm lại.'; loadUpd(); return; }
    out.textContent = '✓ Đã bật khóa an toàn. Đang tải lại trang…';
    setTimeout(() => location.reload(), 3000);
  } catch (err) { out.textContent = '✗ ' + err.message; }
  loadUpd();
};

// ---------- Tài sản công ty ----------
let AS = null; // {caps, items, handovers, types, statuses, users, orphans, today}
const asSel = new Set();
const AS_ICON = { LT: '💻', PC: '🖥️', MH: '🖵', MI: '🖨️', DT: '📱', MB: '📱', TB: '📡', SI: '📶', KH: '📦' };
const showPhone = (p) => (/^0\d{9}$/.test(p || '') ? `${p.slice(0, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : p || '');
// Dòng phụ dưới tên tài sản: hãng/model, serial; sim thì nhà mạng + số thuê bao
const asSub = (x) => x.type === 'SI' || x.phoneNo ? [x.carrier, showPhone(x.phoneNo), x.plan ? 'gói ' + x.plan : ''].filter(Boolean).join(' · ') || [x.brand, x.model].filter(Boolean).join(' ')
  : [[x.brand, x.model].filter(Boolean).join(' '), x.serial ? 'SN ' + x.serial : ''].filter(Boolean).join(' · ');
const AS_TONE = { cho_xac_nhan: 'mid', dang_dung: 'ok', trong_kho: '', dang_sua: 'mid', hong: 'bad', mat: 'bad', thanh_ly: 'off' };
const daysTo = (d) => (d ? Math.round((Date.parse(d) - Date.parse(AS.today)) / 86400000) : null);
const asStatusTag = (s) => `<span class="st ${AS_TONE[s] || ''}">${esc(AS.statuses[s] || s)}</span>`;
function asWarranty(x) {
  if (!x.warrantyUntil) return '<span class="muted">—</span>';
  const n = daysTo(x.warrantyUntil);
  const cls = n < 0 ? 'w-bad' : n <= 30 ? 'w-mid' : '';
  return `<span class="${cls}" title="${n < 0 ? 'Đã hết bảo hành' : n <= 30 ? `Còn ${n} ngày` : ''}">${viDay(x.warrantyUntil)}</span>`;
}
function takeDeepLink() {
  const m = /^#ts=([A-Za-z0-9-]{3,24})$/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, '', location.pathname);
  return decodeURIComponent(m[1]).toUpperCase();
}
async function openAssets(focusId) {
  show('#v-assets'); $('#v-main').classList.remove('open');
  await loadAssets();
  if (focusId) openAsset(focusId);
}
$('#btn-assets').onclick = () => { asSel.clear(); openAssets(); };
$('#btn-assets-back').onclick = () => show('#v-main');
async function loadAssets() {
  try { AS = await api('/api/assets'); } catch (e) { toast(e.message); return; }
  const c = AS.caps;
  for (const id of [...asSel]) if (!AS.items.some((x) => x.id === id)) asSel.delete(id);
  $('#as-acts').hidden = !c.edit;
  $('#as-acts-user').hidden = c.edit || !AS.items.some((x) => x.holder === AS.me && !x.pending && x.status !== 'thanh_ly');
  $('#as-export').hidden = !c.all;
  $('#as-title').textContent = c.all ? 'Tài sản công ty' : c.dept ? `Tài sản · ${c.dept}` : 'Thiết bị đang giữ';
  const keep = (sel, html) => { const v = sel.value; sel.innerHTML = html; sel.value = [...sel.options].some((o) => o.value === v) ? v : ''; };
  keep($('#as-ftype'), '<option value="">Mọi loại</option>' + Object.entries(AS.types).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(''));
  keep($('#as-fstatus'), '<option value="">Mọi tình trạng</option><option value="!thanh_ly">Trừ đã thanh lý</option><option value="bh30">Sắp/đã hết bảo hành</option><option value="pending">Chờ nhân viên xác nhận</option>' + Object.entries(AS.statuses).filter(([k]) => k !== 'cho_xac_nhan').map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(''));
  const depts = [...new Set(AS.items.map((x) => x.dept).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  keep($('#as-fdept'), '<option value="">Mọi bộ phận</option>' + depts.map((d) => `<option>${esc(d)}</option>`).join(''));
  $('#as-filters').hidden = !(c.all || c.dept);
  renderMine();
  renderKk();
  $('#as-alerts').hidden = !AS.alerts.length;
  $('#as-alerts').innerHTML = AS.alerts.map((h) => `<div class="as-al"><span><b>${esc(h.id)}</b> bị <b>${esc(h.user.name)}</b> báo không đúng: “${esc(h.reject.reason)}”. Máy đã trở về như trước; sửa lại rồi lập biên bản mới.</span><button class="btn" data-seen="${esc(h.id)}">Đã xem</button></div>`).join('');
  renderRequests();
  const kkTodo = AS.kk.mine.filter((c) => ['chua_khai', 'nhap', 'tra_lai', 'cho_xac_nhan'].includes(c.state)).length;
  renderAssetTodo({ kk: kkTodo, mine: AS.mine.length + kkTodo, admin: (AS.caps.edit ? (AS.kk.list || []).concat(AS.kk.review || []).filter((c) => c.state === 'cho_duyet').length + (AS.kk.missing || []).length : 0) + (AS.caps.edit ? AS.alerts.length + AS.orphans.length + AS.requests.filter((r) => r.state === 'cho_duyet').length : 0) });
  $('#as-orphans').hidden = !AS.orphans.length;
  if (AS.orphans.length) {
    const by = {}; for (const o of AS.orphans) (by[o.holderName] ||= []).push(o.id);
    $('#as-orphans').innerHTML = `<b>Cần thu hồi:</b> tài khoản đã khóa (nghỉ việc) mà còn giữ máy — ` + Object.entries(by).map(([n, ids]) => `${esc(n)}: ${ids.map((id) => `<a href="#" data-open="${esc(id)}">${esc(id)}</a>`).join(', ')}`).join(' · ');
  }
  const live = AS.items.filter((x) => x.status !== 'thanh_ly');
  const cnt = (f) => live.filter(f).length;
  const st = [['', 'Tổng thiết bị', live.length], ['dang_dung', 'Đang dùng', cnt((x) => x.status === 'dang_dung')], ['trong_kho', 'Chưa giao', cnt((x) => x.status === 'trong_kho')], ['pending', 'Chờ xác nhận', cnt((x) => !!x.pending)], ['hongsua', 'Hỏng / đang sửa', cnt((x) => ['hong', 'dang_sua', 'mat'].includes(x.status))], ['bh30', 'Hết BH trong 30 ngày', cnt((x) => x.warrantyUntil && daysTo(x.warrantyUntil) <= 30)]];
  $('#as-stats').innerHTML = (c.all || c.dept) && AS.items.length ? st.map(([k, t, n]) => `<button class="as-stat${n && k === 'bh30' ? ' warn' : ''}" data-f="${k}"><small>${t}</small><b>${n}</b></button>`).join('') : '';
  $('#as-ho-card').hidden = !AS.handovers.length;
  $('#as-ho').innerHTML = '<tr><th>Số</th><th>Ngày</th><th>Loại</th><th>Người nhận / trả</th><th>Số máy</th><th>Xác nhận của nhân viên</th><th></th></tr>' + AS.handovers.slice(0, 50).map((h) => `<tr><td>${esc(h.id)}</td><td>${viDay(h.day)}</td><td>${h.transfer ? (h.kind === 'giao' ? 'Chuyển máy: nhận' : 'Chuyển máy: trả') : h.kind === 'giao' ? 'Bàn giao' : 'Thu hồi'}</td><td>${esc(h.user.name)}${h.user.dept ? ` <span class="muted">· ${esc(h.user.dept)}</span>` : ''}</td><td>${h.n}</td><td>${hoStateHtml(h)}</td><td class="nowrap"><a href="/api/assets/bb?id=${encodeURIComponent(h.id)}" target="_blank">🖨 Biên bản</a>${AS.caps.edit && ['cho_xac_nhan', 'cho_ben_kia'].includes(h.state) ? ` · <button class="link" data-cancel="${esc(h.id)}"${h.link ? ` data-pair="${esc(h.link)}"` : ''}>Hủy</button>` : ''}</td></tr>`).join('');
  renderAssets();
}
$('#as-stats').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]'); if (!b) return;
  const f = b.dataset.f;
  $('#as-fstatus').value = f === 'hongsua' ? 'hong' : f; renderAssets();
});
function hoStateHtml(h) {
  const t = (ms) => new Date(ms).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
  if (h.state === 'cho_xac_nhan') return '<span class="st mid">Chờ xác nhận</span>';
  if (h.state === 'tu_choi') return `<span class="st bad" title="${esc(h.reject?.reason || '')}">Báo không đúng</span>`;
  if (h.state === 'cho_ben_kia') return `<span class="st mid" title="${esc(h.user.name)} đã xác nhận, chờ biên bản ${esc(h.link || '')}">Đã xác nhận, chờ người kia</span>`;
  if (h.state === 'huy') return `<span class="st off"${h.cancelReason ? ` title="${esc(h.cancelReason)}"` : ''}>Đã hủy</span>`;
  return `<span class="st ok">Đã xác nhận</span>${h.confirmAt ? `<small>${t(h.confirmAt)}</small>` : ''}`;
}
// Biên bản chờ chính người đang đăng nhập xác nhận
function renderMine() {
  $('#as-mine').innerHTML = AS.mine.map((h) => {
    const giao = h.kind === 'giao', tr = h.transfer;
    const head = tr ? (giao ? `📥 Nhận máy chuyển từ ${esc(tr.from.name)}: chờ anh/chị xác nhận đã nhận` : `📤 Chuyển máy sang ${esc(tr.to.name)}: chờ anh/chị xác nhận đã bàn giao`) : giao ? '📥 Biên bản bàn giao chờ anh/chị xác nhận đã nhận' : '📤 Biên bản thu hồi chờ anh/chị xác nhận đã trả';
    const pl = AS.pledge;
    return `<div class="as-mine card" data-id="${esc(h.id)}">
      <h2>${head}</h2>
      <p class="muted">Số ${esc(h.id)} · ngày ${viDay(h.day)} · người lập: <b>${esc(h.by.name)}</b> · <a href="/api/assets/bb?id=${encodeURIComponent(h.id)}" target="_blank">xem bản in</a></p>
      <div class="tblwrap"><table class="tbl"><tr><th>Mã</th><th>Thiết bị</th><th>Serial / IMEI / số thuê bao</th></tr>${h.items.map((x) => `<tr><td class="code">${esc(x.id)}</td><td>${esc(x.name)}${x.brand || x.model ? `<small>${esc([x.brand, x.model].filter(Boolean).join(' '))}</small>` : ''}${x.kem ? `<small>Kèm theo: ${esc(x.kem)}</small>` : ''}</td><td>${esc(x.serial || '')}${x.imei ? ' ' + esc(x.imei) : ''}${x.phoneNo ? ' ' + esc(showPhone(x.phoneNo)) + (x.carrier ? ' · ' + esc(x.carrier) : '') : ''}</td></tr>`).join('')}</table></div>
      <p>Tình trạng ghi trên biên bản: <b>${esc(h.condition || (giao ? 'Hoạt động bình thường' : '(không ghi)'))}</b>${!giao && !tr ? ` · sau khi trả máy là <b>${esc(AS.statuses[h.after] || '')}</b>` : ''}${h.note ? `<br>Ghi chú: ${esc(h.note)}` : ''}</p>
      ${tr ? `<p class="muted">${giao ? `${esc(tr.from.name)} cũng xác nhận đã bàn giao thì máy mới chuyển sang anh/chị.` : `${esc(tr.to.name)} cũng xác nhận đã nhận thì máy mới chuyển. Tới lúc đó máy vẫn tính ở chỗ anh/chị.`}</p>` : ''}
      ${giao ? `<div class="as-pledge"><div class="as-pledge-text">${esc(pl.text).replace(/\n/g, '<br>')}</div><label class="as-agree"><input type="checkbox" data-agree> Tôi đã đọc và đồng ý lời cam kết trên</label></div>` : `<p class="as-promise">Bấm xác nhận nghĩa là anh/chị đã ${tr ? 'bàn giao' : 'trả'} đủ các máy trên và đồng ý với tình trạng ghi trong biên bản.</p>`}
      <div class="row"><button class="btn primary" data-ans="ok"${giao ? ' disabled' : ''}>${giao ? '✓ Tôi đã nhận đủ và chịu trách nhiệm' : tr ? '✓ Tôi xác nhận đã bàn giao, tình trạng đúng' : '✓ Tôi xác nhận đã trả đủ, tình trạng đúng'}</button><button class="btn" data-ans="no">Không đúng…</button></div>
      <div class="as-no" hidden><textarea rows="2" maxlength="500" placeholder="Ghi rõ chỗ không đúng: thiếu sạc, sai serial, máy vỡ màn hình…"></textarea><div class="row"><button class="btn" data-ans="send">Gửi báo không đúng</button><span class="muted">Biên bản sẽ không có hiệu lực, người quản lý tài sản nhận được báo để sửa.</span></div></div>
    </div>`;
  }).join('');
}
$('#as-mine').addEventListener('change', (e) => {
  if (!e.target.matches('[data-agree]')) return;
  $('[data-ans="ok"]', e.target.closest('.as-mine')).disabled = !e.target.checked;
});
$('#as-mine').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-ans]'); if (!b) return;
  const box = b.closest('.as-mine'), id = box.dataset.id, h = AS.mine.find((x) => x.id === id);
  if (b.dataset.ans === 'no') { $('.as-no', box).hidden = false; return $('textarea', box).focus(); }
  let body;
  if (b.dataset.ans === 'ok') {
    if (!confirm(h.kind === 'giao' ? `Xác nhận đã nhận đủ ${h.n} máy trong biên bản ${id} và đồng ý lời cam kết?\nTừ lúc ${h.transfer ? 'máy chuyển xong' : 'này'} anh/chị chịu trách nhiệm bảo quản các máy này.` : `Xác nhận đã ${h.transfer ? 'bàn giao' : 'trả'} đủ ${h.n} máy trong biên bản ${id}, tình trạng đúng như ghi?`)) return;
    body = { id, ok: true, ...(h.kind === 'giao' ? { pledge: AS.pledge.v } : {}) };
  } else body = { id, ok: false, reason: $('textarea', box).value.trim() };
  b.disabled = true;
  try {
    await api('/api/assets/answer', { body });
    toast(body.ok ? (h.transfer ? 'Đã xác nhận. Máy chuyển xong khi người kia cũng xác nhận.' : h.kind === 'giao' ? 'Đã xác nhận nhận máy. Cảm ơn anh/chị!' : 'Đã xác nhận trả máy.') : 'Đã gửi báo không đúng cho người quản lý tài sản.');
    await loadAssets(); loadUsage();
  } catch (err) { toast(err.message); b.disabled = false; }
});
$('#as-pend').onclick = () => openAssets();
$('#as-alerts').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-seen]'); if (!b) return;
  try { await api('/api/assets/seen', { body: { id: b.dataset.seen } }); loadAssets(); } catch (err) { toast(err.message); }
});
$('#as-ho').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cancel]'); if (!b) return;
  if (!confirm(b.dataset.pair ? `Hủy chuyển máy (biên bản ${b.dataset.cancel} và ${b.dataset.pair})? Máy ở nguyên chỗ người đang giữ.` : `Hủy biên bản ${b.dataset.cancel}? Các máy trong biên bản trở về như trước khi lập.`)) return;
  try { await api('/api/assets/cancel', { body: { id: b.dataset.cancel } }); toast('Đã hủy biên bản'); loadAssets(); } catch (err) { toast(err.message); }
});
$('#as-orphans').addEventListener('click', (e) => { const a = e.target.closest('[data-open]'); if (a) { e.preventDefault(); openAsset(a.dataset.open); } });
for (const id of ['#as-q', '#as-ftype', '#as-fstatus', '#as-fdept']) $(id).addEventListener('input', () => renderAssets());
function asFiltered() {
  const q = looseJs($('#as-q').value.trim()), t = $('#as-ftype').value, s = $('#as-fstatus').value, d = $('#as-fdept').value;
  return AS.items.filter((x) => (!t || x.type === t)
    && (!s || (s === 'pending' ? !!x.pending : s === '!thanh_ly' ? x.status !== 'thanh_ly' : s === 'bh30' ? x.status !== 'thanh_ly' && x.warrantyUntil && daysTo(x.warrantyUntil) <= 30 : s === 'hong' ? ['hong', 'dang_sua', 'mat'].includes(x.status) : x.status === s))
    && (!d || x.dept === d)
    && (!q || q.split(/\s+/).every((w) => looseJs([x.id, x.name, x.brand, x.model, x.serial, x.imei, x.phoneNo, (x.phoneNo || '').replace(/^0/, ''), x.carrier, x.holderName, x.holder, x.dept, x.location, AS.types[x.type]].join(' ')).includes(w))));
}
function renderAssets() {
  const c = AS.caps, list = asFiltered();
  const sel = c.edit;
  $('#as-tbl').innerHTML = !list.length ? '' : `<tr>${sel ? '<th><input type="checkbox" id="as-all" title="Chọn tất cả đang hiện"></th>' : ''}<th>Mã</th><th>Thiết bị</th><th>Người giữ</th><th class="mh">Bộ phận · vị trí</th><th>Tình trạng</th><th class="mh">Bảo hành đến</th>${c.money ? '<th class="n mh">Giá mua</th>' : ''}</tr>` +
    list.map((x) => `<tr data-id="${esc(x.id)}"${asSel.has(x.id) ? ' class="sel"' : ''}>${sel ? `<td><input type="checkbox" class="as-sel"${asSel.has(x.id) ? ' checked' : ''}></td>` : ''}<td class="code">${esc(x.id)}</td>` +
      `<td><span class="ic">${AS_ICON[x.type] || ''}</span>${esc(x.name)}${asSub(x) ? `<small>${esc(asSub(x))}</small>` : ''}</td>` +
      `<td>${x.holder ? esc(x.holderName) + (x.holderLocked ? ' <span class="tag off">TK đã khóa</span>' : '') + (x.noBb ? '<span class="as-nobb" title="Máy ghi người này giữ nhưng chưa có biên bản bàn giao. Bấm Bàn giao… để lập biên bản và cam kết.">chưa có biên bản</span>' : '') : '<span class="muted">—</span>'}</td>` +
      `<td class="mh">${esc(x.dept || '')}${x.location ? `<small>${esc(x.location)}</small>` : ''}</td><td>${asStatusTag(x.status)}${x.pendingTo ? `<small>đang chuyển sang ${esc(x.pendingTo.name)}</small>` : x.pending && x.status !== 'cho_xac_nhan' ? '<small>chờ xác nhận trả</small>' : ''}</td><td class="mh">${asWarranty(x)}</td>${c.money ? `<td class="n mh">${x.price ? (+x.price).toLocaleString('vi-VN') : ''}</td>` : ''}</tr>`).join('');
  const em = $('#as-empty');
  em.hidden = !!list.length;
  em.innerHTML = AS.items.length ? 'Không có thiết bị nào khớp bộ lọc.' : c.edit ? 'Sổ chưa có thiết bị nào. Bấm <b>＋ Thêm thiết bị</b> để nhập từng máy, hoặc <b>Nhập từ Excel</b> để nhập cả danh sách (có file mẫu).' : c.all || c.dept ? 'Chưa có thiết bị nào trong phạm vi anh/chị được xem.' : 'Anh/chị chưa giữ thiết bị nào của công ty. Nếu đang dùng máy công ty mà chưa thấy ở đây, báo người quản lý tài sản.';
  updateAsSel();
}
function updateAsSel() {
  const n = asSel.size;
  $('#as-selbar').hidden = !AS.caps.edit || !n;
  $('#as-selcount').textContent = `Đã chọn ${n} máy`;
}
$('#as-tbl').addEventListener('change', (e) => {
  if (e.target.id === 'as-all') { for (const tr of $$('#as-tbl tr[data-id]')) { $('.as-sel', tr).checked = e.target.checked; tr.classList.toggle('sel', e.target.checked); e.target.checked ? asSel.add(tr.dataset.id) : asSel.delete(tr.dataset.id); } return updateAsSel(); }
  if (e.target.classList.contains('as-sel')) { const tr = e.target.closest('tr'); e.target.checked ? asSel.add(tr.dataset.id) : asSel.delete(tr.dataset.id); tr.classList.toggle('sel', e.target.checked); updateAsSel(); }
});
$('#as-tbl').addEventListener('click', (e) => {
  if (e.target.closest('input')) return;
  const tr = e.target.closest('tr[data-id]'); if (tr) openAsset(tr.dataset.id);
});
$('#as-selbar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-bulk]'); if (!b) return;
  const ids = [...asSel];
  if (b.dataset.bulk === 'bo') { asSel.clear(); return renderAssets(); }
  if (b.dataset.bulk === 'tem') return window.open('/api/assets/labels?ids=' + encodeURIComponent(ids.join(',')), '_blank');
  if (b.dataset.bulk === 'giao') return openBg(ids);
  openHo(b.dataset.bulk, ids);
});
$('#as-labels').onclick = () => window.open('/api/assets/labels' + (asSel.size ? '?ids=' + encodeURIComponent([...asSel].join(',')) : ''), '_blank');

// Chi tiết / thêm / sửa một máy
let faItem = null;
const FA_KEYS = ['type', 'name', 'brand', 'model', 'serial', 'spec', 'buyDate', 'warrantyUntil', 'price', 'supplier', 'invoiceNo', 'location', 'dept', 'status', 'imei', 'sim', 'phoneNo', 'carrier', 'plan', 'simOwner', 'note'];
const CARRIER_RE = [['Viettel', /viettel/i], ['Vinaphone', /vina|vnpt/i], ['MobiFone', /mobi/i], ['Vietnamobile', /vietnamobile/i], ['Gmobile', /gmobile|beeline/i], ['iTel', /\bitel\b/i], ['Wintel', /wintel/i], ['Local', /\blocal\b/i]];
const guessCarrier = (t) => (CARRIER_RE.find(([, r]) => r.test(t || '')) || [''])[0];
const guessPhone = (t) => { const m = /(?:\+?84|0)[\s.]?\d{2,3}[\s.]?\d{3}[\s.]?\d{3,4}/.exec(t || ''); return m ? m[0].replace(/[\s.]/g, '').replace(/^\+?84/, '0') : ''; };
function faPhone() {
  const t = $('#f-asset').elements.type.value;
  $$('.fa-phone').forEach((l) => (l.hidden = !['DT', 'MB'].includes(t) && !l.querySelector('input').value));
  $$('.fa-sim').forEach((l) => (l.hidden = t !== 'SI' && !l.querySelector('input').value));
}
// Đổi sang loại Sim số (vd sim nhập trước đây ở loại Khác): lấy sẵn nhà mạng, số thuê bao từ hãng/model/tên nếu ô còn trống
$('#f-asset').elements.type.onchange = () => {
  const el = $('#f-asset').elements;
  if (el.type.value === 'SI') {
    const src = [el.brand.value, el.model.value, el.name.value, el.sim.value].join(' ');
    if (!el.carrier.value) el.carrier.value = guessCarrier(src);
    if (!el.phoneNo.value) el.phoneNo.value = guessPhone(src);
  }
  faPhone();
};
$('#f-asset').elements.holder.onchange = (e) => { const s = $('#f-asset').elements.status; if (e.target.value && ['trong_kho', 'thanh_ly'].includes(s.value)) s.value = 'dang_dung'; };
async function openAsset(id) {
  if (!AS) await loadAssets();
  const f = $('#f-asset'), el = f.elements, c = AS.caps;
  $('#fa-err').textContent = ''; $('#fa-more').innerHTML = '';
  el.type.innerHTML = Object.entries(AS.types).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  let r = null;
  if (id) {
    try { r = await api('/api/assets/item?id=' + encodeURIComponent(id)); } catch (e) { return toast(e.message); }
  }
  el.status.innerHTML = Object.entries(AS.statuses).filter(([k]) => k !== 'cho_xac_nhan' || r?.item?.status === k).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  faItem = r?.item || null;
  const isNew = !id, limited = !!r?.limited;
  $('#fa-grid').hidden = limited;
  $('#fa-acts').hidden = limited || (!c.edit);
  if (limited) {
    const x = r.item;
    $('#fa-title').textContent = `${x.id} · ${x.name}`;
    $('#fa-holder').innerHTML = `<p>${AS_ICON[x.type] || ''} ${esc(AS.types[x.type] || '')}${x.brand || x.model ? ' · ' + esc([x.brand, x.model].filter(Boolean).join(' ')) : ''}</p><p>Tình trạng: ${asStatusTag(x.status)}</p><p>${x.holderName ? `Đang do <b>${esc(x.holderName)}</b> giữ` : 'Chưa giao cho ai'}${x.dept ? ` · bộ phận ${esc(x.dept)}` : ''}${x.location ? ` · ${esc(x.location)}` : ''}</p><p class="muted">Máy này không thuộc phạm vi anh/chị quản lý nên chỉ hiện thông tin cơ bản. Máy hỏng hoặc thất lạc thì báo người quản lý tài sản.</p>`;
    return $('#dlg-asset').showModal();
  }
  const x = faItem || { type: 'LT', status: 'trong_kho' };
  $('#fa-title').textContent = isNew ? 'Thêm thiết bị' : `${x.id} · ${x.name}`;
  for (const k of FA_KEYS) el[k].value = x[k] ?? '';
  for (const k of FA_KEYS) el[k].disabled = !c.edit;
  $$('.fa-money').forEach((l) => (l.hidden = !c.money));
  $('#fa-newholder').hidden = !isNew; $('#fa-newid').hidden = !isNew;
  if (isNew) { el.id.value = ''; el.holder.innerHTML = '<option value="">— chưa giao ai (cất kho) —</option>' + (AS.users || []).map((u) => `<option value="${esc(u.u)}">${esc(u.name)}${u.dept ? ' · ' + esc(u.dept) : ''}</option>`).join(''); el.holder.value = ''; }
  $('#fa-grid').hidden = !c.edit; // người chỉ xem: hiện bảng tóm tắt gọn thay cho ô nhập
  $('#fa-holder').innerHTML = isNew ? '' : `<p>${x.holder ? `Đang ở chỗ <b>${esc(x.holderName)}</b>${x.holderLocked ? ' <span class="tag off">TK đã khóa — cần thu hồi</span>' : ''}${x.holderSince ? ` từ ${new Date(x.holderSince).toLocaleDateString('vi-VN')}` : ''}` : 'Chưa giao cho ai'} · ${asStatusTag(x.status)}</p>`;
  if (!c.edit) {
    const rows = [['Loại', AS.types[x.type]], ['Hãng · model', [x.brand, x.model].filter(Boolean).join(' ')], ['Số serial', x.serial], ['IMEI', x.imei], ['Số SIM', x.sim], ['Số thuê bao', showPhone(x.phoneNo)], ['Nhà mạng', x.carrier], ['Gói cước', x.plan], ['Đứng tên thuê bao', x.simOwner], ['Cấu hình', x.spec], ['Ngày mua', viDay(x.buyDate || '')], ['Bảo hành đến', x.warrantyUntil ? viDay(x.warrantyUntil) + (daysTo(x.warrantyUntil) < 0 ? ' (đã hết)' : '') : ''], ['Giá mua', x.price ? (+x.price).toLocaleString('vi-VN') + 'đ' : ''], ['Nhà cung cấp', x.supplier], ['Bộ phận', x.dept], ['Vị trí', x.location], ['Ghi chú', x.note]].filter(([, v]) => v);
    $('#fa-holder').innerHTML += `<dl class="as-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl><p class="muted">Máy hỏng, thất lạc hoặc cần đổi thì báo người quản lý tài sản.</p>`;
  }
  $('#fa-save').hidden = !c.edit;
  $('#fa-give').hidden = isNew || !c.edit || (!!x.holder && !x.noBb) || x.status === 'thanh_ly' || !!x.pending;
  $('#fa-take').hidden = isNew || !c.edit || !x.holder || !!x.pending;
  $('#fa-move').hidden = $('#fa-take').hidden;
  $('#fa-req-row').hidden = isNew || c.edit || x.holder !== AS.me || !!x.pending || x.status === 'thanh_ly';
  if (c.edit) el.status.disabled = !!x.pending;
  if (x.pendingTo) $('#fa-holder').innerHTML += `<p class="as-wait">⏳ Đang chuyển sang <b>${esc(x.pendingTo.name)}</b>: chờ ${esc(x.holderName || '')} xác nhận đã bàn giao (<a href="/api/assets/bb?id=${encodeURIComponent(x.pending)}" target="_blank">${esc(x.pending)}</a>) và ${esc(x.pendingTo.name)} xác nhận đã nhận (<a href="/api/assets/bb?id=${encodeURIComponent(x.pendingTo.bb)}" target="_blank">${esc(x.pendingTo.bb)}</a>). Tới lúc đó máy vẫn tính ở chỗ ${esc(x.holderName || '')}.</p>`;
  else if (x.pending) $('#fa-holder').innerHTML += `<p class="as-wait">⏳ Đang chờ ${esc(x.holderName || '')} xác nhận biên bản <a href="/api/assets/bb?id=${encodeURIComponent(x.pending)}" target="_blank">${esc(x.pending)}</a>. Lập nhầm thì hủy ở bảng "Biên bản gần đây".</p>`;
  $('#fa-label').hidden = isNew || !c.edit;
  faPhone();
  if (!isNew) {
    const hos = r.handovers || [];
    $('#fa-more').innerHTML = (hos.length ? `<h3>Biên bản</h3><ul class="as-hist">${hos.map((h) => `<li><a href="/api/assets/bb?id=${encodeURIComponent(h.id)}" target="_blank">${esc(h.id)}</a> · ${viDay(h.day)} · ${h.kind === 'giao' ? 'giao cho' : 'thu hồi từ'} ${esc(h.user.name)}</li>`).join('')}</ul>` : '') +
      (x.photo ? `<p><a href="/api/assets/count/photo?f=${encodeURIComponent(x.photo)}" target="_blank"><img class="kk-ph" src="/api/assets/count/photo?f=${encodeURIComponent(x.photo)}" alt="Ảnh tài sản"></a></p>` : '') +
      (x.countMissing ? `<p class="as-wait">⚠ Kiểm kê ${esc(x.countMissing.kk)}: người giữ báo không còn giữ máy này (“${esc(x.countMissing.note)}”).</p>` : '') +
      (x.lastCount ? `<p class="muted">Kiểm kê gần nhất: <a href="/api/assets/kk?id=${encodeURIComponent(x.lastCount.kk)}" target="_blank">${esc(x.lastCount.kk)}</a>, ${new Date(x.lastCount.at).toLocaleDateString('vi-VN')}</p>` : '') +
      (x.history?.length ? `<h3>Lịch sử</h3><ul class="as-hist">${[...x.history].reverse().map((h) => `<li><span class="muted">${new Date(h.at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</span> ${esc(h.text)} <span class="muted">— ${esc(h.byName || '')}</span></li>`).join('')}</ul>` : '');
  }
  $('#dlg-asset').showModal();
}
$('#as-new').onclick = () => openAsset(null);
$('#f-asset').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'save') return;
  e.preventDefault();
  const el = e.target.elements, body = {};
  for (const k of FA_KEYS) if (!el[k].closest('label').hidden || ['type', 'name', 'status'].includes(k)) body[k] = el[k].value;
  if (body.price !== undefined) body.price = body.price.replace(/[.\s,đ]/g, '');
  if (!faItem) { body.isNew = true; body.holder = el.holder.value; body.id = el.id.value.trim(); } else body.id = faItem.id;
  $('#fa-save').disabled = true;
  try {
    const r = await api('/api/assets/save', { body });
    toast(faItem ? 'Đã lưu ' + r.item.id : `Đã thêm ${r.item.id} — bấm "In tem" để dán mã lên máy`);
    $('#dlg-asset').close();
    await loadAssets();
    if (!faItem) openAsset(r.item.id);
  } catch (err) { $('#fa-err').textContent = err.message; }
  $('#fa-save').disabled = false;
});
$('#fa-give').onclick = () => { $('#dlg-asset').close(); openBg([faItem.id]); };
$('#fa-take').onclick = () => { $('#dlg-asset').close(); openHo('thu', [faItem.id]); };
$('#fa-move').onclick = () => { $('#dlg-asset').close(); openHo('chuyen', [faItem.id]); };
$('#fa-req').onclick = () => { $('#dlg-asset').close(); openReq([faItem.id]); };
$('#fa-label').onclick = () => window.open('/api/assets/labels?ids=' + encodeURIComponent(faItem.id), '_blank');

// Cấp phát / thu hồi / chuyển máy / duyệt đề nghị chuyển → biên bản
let hoKind = 'giao', hoIds = [], hoReq = null;
function openHo(kind, ids, rq = null) {
  const items = ids.map((id) => AS.items.find((x) => x.id === id)).filter(Boolean);
  if (!items.length) return toast('Chưa chọn máy nào');
  const pend = items.filter((x) => x.pending);
  if (pend.length) return toast(`${pend.map((x) => x.id).join(', ')} đang chờ xác nhận biên bản — chờ xác nhận xong hoặc hủy biên bản đó`);
  if (kind === 'giao') {
    const busy = items.filter((x) => x.holder || x.status === 'thanh_ly');
    if (busy.length) return toast(`${busy.map((x) => x.id).join(', ')} đang ở chỗ người khác hoặc đã thanh lý — bỏ chọn hoặc thu hồi trước`);
  } else {
    const hs = [...new Set(items.map((x) => x.holder))];
    if (hs.includes(null) || hs.includes(undefined) || hs.includes('')) return toast(kind === 'thu' ? 'Có máy chưa giao cho ai — bỏ chọn máy đó' : 'Có máy chưa giao cho ai — máy đó dùng Cấp phát');
    if (hs.length > 1) return toast(`Các máy đã chọn ở chỗ nhiều người — ${kind === 'thu' ? 'thu hồi' : 'chuyển'} từng người một`);
  }
  hoKind = kind; hoIds = items.map((x) => x.id); hoReq = rq;
  const pick = kind === 'giao' || kind === 'chuyen';
  const f = $('#f-ho'), el = f.elements;
  f.reset(); $('#ho-err').textContent = ''; $('#ho-ok').hidden = false; $('#ho-ok').disabled = false;
  $('#ho-title').textContent = kind === 'giao' ? `Cấp phát ${items.length} máy` : kind === 'thu' ? `Thu hồi ${items.length} máy` : kind === 'chuyen' ? `Chuyển ${items.length} máy sang người khác` : `Duyệt đề nghị ${rq.id}`;
  $('#ho-items').innerHTML = items.map((x) => `<div>${AS_ICON[x.type] || ''} <b>${esc(x.id)}</b> ${esc(x.name)}${x.serial ? ` <span class="muted">SN ${esc(x.serial)}</span>` : ''}</div>`).join('');
  $('#ho-user-wrap').hidden = !pick;
  el.userq.required = pick;
  $('#ho-from').hidden = kind === 'giao';
  $('#ho-from').innerHTML = kind === 'thu' ? `Thu hồi từ <b>${esc(items[0].holderName)}</b>`
    : kind === 'chuyen' ? `Đang ở chỗ <b>${esc(items[0].holderName)}</b>. AIGate ghi hai biên bản đi cặp: ${esc(items[0].holderName)} trả về kho và người mới nhận. Hai người cùng bấm xác nhận thì máy mới chuyển, chưa đủ thì máy vẫn tính ở chỗ ${esc(items[0].holderName)}.`
    : kind === 'duyet' ? `<b>${esc(rq.from.name)}</b> đề nghị chuyển sang <b>${esc(rq.to.name)}</b>${rq.to.dept ? ' · ' + esc(rq.to.dept) : ''}. Lý do: “${esc(rq.note)}”. Duyệt xong, hai người cùng bấm xác nhận thì máy mới chuyển.` : '';
  $('#ho-after-wrap').hidden = kind !== 'thu';
  $('#ho-cond-label').textContent = kind === 'thu' ? 'Tình trạng máy lúc nhận lại' : kind === 'giao' ? 'Tình trạng máy lúc giao' : 'Tình trạng máy lúc chuyển';
  el.condition.placeholder = kind === 'thu' ? 'vd: Bình thường / vỡ màn hình / thiếu sạc' : 'vd: Hoạt động bình thường, có sạc';
  $('#ho-ok').textContent = kind === 'chuyen' ? 'Lập chuyển máy' : kind === 'duyet' ? 'Duyệt và lập chuyển máy' : 'Lập biên bản';
  $('#ho-hint').textContent = kind === 'thu' || kind === 'giao' ? 'Lập xong, nhân viên bấm xác nhận trên tài khoản của họ thì mới có hiệu lực.' : 'Người trả và người nhận đều bấm xác nhận trên tài khoản của họ. Người nhận phải đồng ý lời cam kết.';
  $('#ho-users').innerHTML = (AS.users || []).filter((u) => kind !== 'chuyen' || u.u !== items[0].holder).map((u) => `<option value="${esc(u.name)}${u.dept ? ' · ' + esc(u.dept) : ''} (${esc(u.u)})"></option>`).join('');
  el.day.value = AS.today;
  $('#dlg-ho').showModal();
  if (pick) el.userq.focus();
}
$('#f-ho').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'ok') return;
  e.preventDefault();
  const el = e.target.elements;
  let user = '';
  if (hoKind === 'giao' || hoKind === 'chuyen') {
    const v = el.userq.value.trim();
    const m = /\(([a-z0-9._-]+)\)\s*$/i.exec(v);
    const cand = (AS.users || []).filter((u) => (m && u.u === m[1].toLowerCase()) || u.u === v.toLowerCase() || looseJs(u.name) === looseJs(v));
    if (cand.length !== 1) { $('#ho-err').textContent = cand.length ? 'Có nhiều người trùng tên — chọn trong danh sách gợi ý' : 'Chọn người nhận trong danh sách gợi ý'; return; }
    user = cand[0].u;
  }
  $('#ho-ok').disabled = true; $('#ho-err').textContent = '';
  try {
    if (hoKind === 'chuyen' || hoKind === 'duyet') {
      const body = { day: el.day.value, condition: el.condition.value, note: el.note.value };
      const r = hoKind === 'chuyen' ? await api('/api/assets/transfer', { body: { ...body, ids: hoIds, user } }) : await api('/api/assets/request/decide', { body: { ...body, id: hoReq.id, ok: true } });
      const th = r.th?.id || r.request.decided.th, bg = r.bg?.id || r.request.decided.bg;
      const from = r.th?.user.name || hoReq.from.name, to = r.bg?.user.name || hoReq.to.name;
      $('#ho-ok').hidden = true;
      $('#ho-err').innerHTML = `<span class="ok-line">✓ Đã lập chuyển máy: <a class="dl" href="/api/assets/bb?id=${encodeURIComponent(th)}" target="_blank">${esc(th)}</a> (${esc(from)} trả) và <a class="dl" href="/api/assets/bb?id=${encodeURIComponent(bg)}" target="_blank">${esc(bg)}</a> (${esc(to)} nhận). Chờ hai người bấm xác nhận trên AI nội bộ.</span>`;
      asSel.clear();
      return loadAssets();
    }
    const r = await api('/api/assets/handover', { body: { kind: hoKind, ids: hoIds, user, day: el.day.value, condition: el.condition.value, after: el.after.value, note: el.note.value } });
    $('#ho-ok').hidden = true;
    const waitTxt = r.record.state === 'cho_xac_nhan' ? ` Chờ <b>${esc(r.record.user.name)}</b> đăng nhập AI nội bộ bấm xác nhận thì mới có hiệu lực.` : ' Người trả đã nghỉ việc nên biên bản có hiệu lực ngay.';
    $('#ho-err').innerHTML = `<span class="ok-line">✓ Đã lập biên bản <b>${esc(r.record.id)}</b> (${r.record.n} máy).${waitTxt} <a class="dl" href="/api/assets/bb?id=${encodeURIComponent(r.record.id)}" target="_blank">🖨 Mở biên bản để in, ký</a></span>`;
    asSel.clear();
    loadAssets();
  } catch (err) { $('#ho-err').textContent = err.message; $('#ho-ok').disabled = false; }
});

// ---------- Bàn giao nhiều tài sản cho một người: một biên bản chung (0.38.0) ----------
// Chọn người nhận, tích tài sản chưa giao, máy người đó đang giữ mà chưa có biên bản, và/hoặc thêm tài sản mới ngay tại đây.
let bgUser = null, bgSel = new Set(), bgKem = {}, bgNewSeq = 0;
const bgFree = () => AS.items.filter((x) => !x.holder && !x.pending && x.status !== 'thanh_ly');
const bgHeld = () => (bgUser ? AS.items.filter((x) => x.holder === bgUser.u && x.noBb) : []);
function bgFindUser(v) {
  v = String(v || '').trim(); if (!v) return null;
  const m = /\(([a-z0-9._-]+)\)\s*$/i.exec(v);
  const cand = (AS.users || []).filter((u) => (m && u.u === m[1].toLowerCase()) || u.u === v.toLowerCase() || looseJs(u.name) === looseJs(v));
  return cand.length === 1 ? cand[0] : null;
}
const bgUserLabel = (u) => `${u.name}${u.dept ? ' · ' + u.dept : ''} (${u.u})`;
function openBg(ids = []) {
  if (!AS?.caps?.edit) return;
  const items = ids.map((id) => AS.items.find((x) => x.id === id)).filter(Boolean);
  const pend = items.filter((x) => x.pending);
  if (pend.length) return toast(`${pend.map((x) => x.id).join(', ')} đang chờ xác nhận biên bản — chờ xác nhận xong hoặc hủy biên bản đó`);
  const gone = items.filter((x) => x.status === 'thanh_ly');
  if (gone.length) return toast(`${gone.map((x) => x.id).join(', ')} đã thanh lý — bỏ chọn`);
  const held = items.filter((x) => x.holder);
  const holders = [...new Set(held.map((x) => x.holder))];
  if (holders.length > 1 || held.some((x) => !x.noBb)) return toast(`${held.filter((x) => holders.length > 1 || !x.noBb).map((x) => x.id).join(', ')} đang ở chỗ người khác — bỏ chọn, hoặc dùng Thu hồi / Chuyển máy`);
  const f = $('#f-bg'), el = f.elements;
  f.reset(); $('#bg-err').textContent = ''; $('#bg-ok').hidden = false; $('#bg-ok').disabled = false;
  bgSel = new Set(items.map((x) => x.id)); bgKem = {}; $('#bg-new').innerHTML = ''; bgNewSeq = 0;
  bgUser = holders.length ? (AS.users || []).find((u) => u.u === holders[0]) || null : null;
  $('#bg-users').innerHTML = (AS.users || []).map((u) => `<option value="${esc(bgUserLabel(u))}"></option>`).join('');
  el.userq.value = bgUser ? bgUserLabel(bgUser) : '';
  el.day.value = AS.today;
  $('#bg-free').dataset.empty = 'Không có tài sản nào đang chưa giao. Thêm tài sản mới ở ô bên dưới.';
  bgRender();
  $('#dlg-bg').showModal();
  if (!bgUser) el.userq.focus();
}
function bgItem(x) {
  const on = bgSel.has(x.id);
  return `<label class="bg-it${on ? ' on' : ''}"><input type="checkbox" value="${esc(x.id)}"${on ? ' checked' : ''}><span class="ic">${AS_ICON[x.type] || ''}</span><span class="code">${esc(x.id)}</span><span class="nm">${esc(x.name)}${asSub(x) ? `<small>${esc(asSub(x))}</small>` : ''}</span>${x.status !== 'trong_kho' && x.status !== 'dang_dung' ? asStatusTag(x.status) : ''}</label>`;
}
function bgRender() {
  const q = looseJs($('#bg-q').value.trim());
  const match = (x) => !q || q.split(/\s+/).every((w) => looseJs([x.id, x.name, x.brand, x.model, x.serial, x.imei, x.phoneNo, (x.phoneNo || '').replace(/^0/, ''), x.carrier, AS.types[x.type]].join(' ')).includes(w));
  // Bỏ chọn máy không còn hợp lệ (đổi người nhận thì máy người cũ đang giữ rơi khỏi danh sách)
  const ok = new Set([...bgFree(), ...bgHeld()].map((x) => x.id));
  for (const id of [...bgSel]) if (!ok.has(id)) bgSel.delete(id);
  const free = bgFree();
  // Máy đã tích luôn hiện, kể cả khi ô tìm không khớp
  $('#bg-free').innerHTML = free.filter((x) => bgSel.has(x.id) || match(x)).map(bgItem).join('');
  if (q && !free.some(match)) $('#bg-free').innerHTML += `<p class="muted" style="margin:6px 10px">Không thấy “${esc($('#bg-q').value.trim())}” trong tài sản chưa giao.</p>`;
  const held = bgHeld();
  $('#bg-held-wrap').hidden = !held.length;
  $('#bg-held-title').textContent = bgUser ? `${bgUser.name} đang giữ nhưng chưa có biên bản` : '';
  $('#bg-held').innerHTML = held.map(bgItem).join('');
  bgSum();
}
function bgNewRows() {
  return $$('#bg-new .bg-new-row').map((r) => {
    const g = (n) => r.querySelector(`[name=${n}]`).value.trim();
    const type = g('ntype'), a = g('na'), b = g('nb');
    const o = { type, name: g('nname'), kem: g('nkem') };
    if (type === 'SI') { o.carrier = a; o.phoneNo = b; if (!o.name) o.name = ['Sim', a, showPhone(b)].filter(Boolean).join(' '); }
    else { o.brand = a; if (['DT', 'MB'].includes(type)) o.imei = b; else o.serial = b; }
    o.empty = !g('nname') && !a && !b;
    return o;
  });
}
function bgSum() {
  const sel = [...bgSel].map((id) => AS.items.find((x) => x.id === id)).filter(Boolean);
  const nw = bgNewRows().filter((r) => !r.empty);
  const n = sel.length + nw.length;
  $('#bg-count').textContent = n ? `Sẽ giao ${n} tài sản${bgUser ? ' cho ' + bgUser.name : ''} trong một biên bản` : 'Chưa chọn tài sản nào';
  $('#bg-sum').innerHTML = sel.map((x) => `<div class="bg-sum-row" data-id="${esc(x.id)}"><span>${AS_ICON[x.type] || ''}</span><span><b>${esc(x.id)}</b> ${esc(x.name)}${asSub(x) ? `<small>${esc(asSub(x))}</small>` : ''}</span><input data-kem maxlength="200" placeholder="Kèm theo / ghi riêng (vd có sạc, ốp lưng)" value="${esc(bgKem[x.id] || '')}"><button class="icon-btn" type="button" data-unsel title="Bỏ khỏi biên bản" aria-label="Bỏ khỏi biên bản">✕</button></div>`).join('')
    + nw.map((r) => `<div class="bg-sum-row"><span>${AS_ICON[r.type] || ''}</span><span><b>Mới</b> ${esc(r.name || '(chưa có tên)')}<small>${esc(AS.types[r.type] || '')} · cấp mã khi lập biên bản</small></span><span class="muted">${esc(r.kem || '')}</span><span></span></div>`).join('');
  $('#bg-ok').textContent = n ? `Lập 1 biên bản cho ${n} tài sản` : 'Lập biên bản';
}
function bgAddRow(type = 'DT') {
  const i = ++bgNewSeq;
  const opts = Object.entries(AS.types).map(([k, v]) => `<option value="${k}"${k === type ? ' selected' : ''}>${esc(v)}</option>`).join('');
  $('#bg-new').insertAdjacentHTML('beforeend', `<div class="bg-new-row" data-n="${i}"><select name="ntype" aria-label="Loại">${opts}</select><input name="nname" maxlength="120" aria-label="Tên tài sản"><input name="na" maxlength="80"><input name="nb" maxlength="80"><input name="nkem" maxlength="200" aria-label="Kèm theo" placeholder="Kèm theo"><button class="icon-btn" type="button" data-delnew title="Xóa dòng" aria-label="Xóa dòng">✕</button></div>`);
  bgRowLabels($('#bg-new').lastElementChild);
  $('#bg-new').lastElementChild.querySelector('[name=nname]').focus();
  bgSum();
}
function bgRowLabels(r) {
  const t = r.querySelector('[name=ntype]').value, a = r.querySelector('[name=na]'), b = r.querySelector('[name=nb]'), nm = r.querySelector('[name=nname]');
  nm.placeholder = t === 'SI' ? 'Tên (để trống = Sim + nhà mạng + số)' : t === 'DT' ? 'vd Điện thoại Samsung A15' : t === 'LT' ? 'vd Laptop Dell Latitude 5420' : 'Tên tài sản';
  a.placeholder = t === 'SI' ? 'Nhà mạng' : 'Hãng';
  a.setAttribute('aria-label', a.placeholder);
  if (t === 'SI') a.setAttribute('list', 'carriers'); else a.removeAttribute('list');
  b.placeholder = t === 'SI' ? 'Số thuê bao' : ['DT', 'MB'].includes(t) ? 'IMEI' : 'Số serial';
  b.setAttribute('aria-label', b.placeholder);
  b.inputMode = t === 'SI' ? 'tel' : 'text';
}
// Nút trên đầu trang: mang theo các máy đã tích ở bảng mà còn giao được (chưa giao ai, hoặc đang giữ mà chưa có biên bản)
$('#as-bg-btn').onclick = () => {
  const pick = [...asSel].map((id) => AS.items.find((x) => x.id === id)).filter((x) => x && !x.pending && x.status !== 'thanh_ly' && (!x.holder || x.noBb));
  const hs = new Set(pick.filter((x) => x.holder).map((x) => x.holder));
  openBg(pick.filter((x) => !x.holder || hs.size === 1).map((x) => x.id));
};
// Enter trong ô tìm / ô nhập không tự lập biên bản
$('#f-bg').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); });
$('#bg-addnew').onclick = () => bgAddRow();
$('#bg-q').addEventListener('input', bgRender);
$('#f-bg').elements.userq.addEventListener('input', (e) => {
  const u = bgFindUser(e.target.value);
  if ((u?.u || null) === (bgUser?.u || null)) return;
  bgUser = u; bgRender();
});
for (const id of ['#bg-free', '#bg-held']) $(id).addEventListener('change', (e) => {
  const cb = e.target.closest('input[type=checkbox]'); if (!cb) return;
  cb.checked ? bgSel.add(cb.value) : bgSel.delete(cb.value);
  cb.closest('.bg-it').classList.toggle('on', cb.checked);
  bgSum();
});
$('#bg-sum').addEventListener('input', (e) => { const r = e.target.closest('[data-id]'); if (r && e.target.matches('[data-kem]')) bgKem[r.dataset.id] = e.target.value; });
$('#bg-sum').addEventListener('click', (e) => {
  const b = e.target.closest('[data-unsel]'); if (!b) return;
  bgSel.delete(b.closest('[data-id]').dataset.id); bgRender();
});
$('#bg-new').addEventListener('change', (e) => { if (e.target.name === 'ntype') bgRowLabels(e.target.closest('.bg-new-row')); bgSum(); });
$('#bg-new').addEventListener('input', () => bgSum());
$('#bg-new').addEventListener('click', (e) => { const b = e.target.closest('[data-delnew]'); if (b) { b.closest('.bg-new-row').remove(); bgSum(); } });
$('#f-bg').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'ok') return;
  e.preventDefault();
  const el = e.target.elements;
  const err = (t) => { $('#bg-err').textContent = t; };
  const user = bgFindUser(el.userq.value);
  if (!user) return err(el.userq.value.trim() ? 'Có nhiều người trùng tên hoặc không thấy người này — chọn trong danh sách gợi ý' : 'Chọn người nhận');
  const nw = bgNewRows().filter((r) => !r.empty).map(({ empty, ...r }) => r);
  const noName = nw.findIndex((r) => !r.name);
  if (noName >= 0) return err(`Tài sản mới dòng ${noName + 1} chưa có tên`);
  if (!bgSel.size && !nw.length) return err('Chọn ít nhất một tài sản, hoặc thêm tài sản mới');
  const ids = [...bgSel];
  const notes = {}; for (const id of ids) if ((bgKem[id] || '').trim()) notes[id] = bgKem[id].trim();
  $('#bg-ok').disabled = true; err('');
  try {
    const r = await api('/api/assets/handover', { body: { kind: 'giao', ids, newItems: nw, notes, user: user.u, day: el.day.value, condition: el.condition.value, note: el.note.value } });
    $('#bg-ok').hidden = true;
    $('#bg-err').innerHTML = `<span class="ok-line">✓ Đã lập biên bản <b>${esc(r.record.id)}</b> gồm ${r.record.n} tài sản cho ${esc(r.record.user.name)}. Chờ ${esc(r.record.user.name)} đăng nhập AI nội bộ, đọc lời cam kết và bấm xác nhận một lần thì mới có hiệu lực. <a class="dl" href="/api/assets/bb?id=${encodeURIComponent(r.record.id)}" target="_blank">🖨 Mở biên bản để in, ký</a></span>`;
    asSel.clear();
    loadAssets();
  } catch (x) { err(x.message); $('#bg-ok').disabled = false; }
});

// Đề nghị chuyển máy: quản trị thấy đề nghị chờ duyệt; nhân viên thấy đề nghị của mình
const RQ_STATE = { cho_duyet: ['mid', 'Chờ duyệt'], da_duyet: ['ok', 'Đã duyệt'], tu_choi: ['bad', 'Không duyệt'], huy: ['off', 'Đã rút'] };
function renderRequests() {
  const open = AS.requests.filter((r) => r.state === 'cho_duyet');
  const ids = (r) => r.ids.map((id) => `<a href="#" data-open="${esc(id)}">${esc(id)}</a>`).join(', ');
  $('#as-reqs').hidden = !AS.caps.edit || !open.length;
  $('#as-reqs').innerHTML = AS.caps.edit ? open.map((r) => `<div class="as-al" data-rq="${esc(r.id)}"><span><b>${esc(r.from.name)}</b> đề nghị chuyển ${ids(r)} sang <b>${esc(r.to.name)}</b>${r.to.dept ? ' · ' + esc(r.to.dept) : ''}: “${esc(r.note)}” <span class="muted">(${esc(r.id)})</span></span><span class="row"><button class="btn primary" data-rqa="ok">Duyệt…</button><button class="btn" data-rqa="no">Không duyệt</button></span></div>`).join('') : '';
  const mine = AS.caps.edit ? [] : AS.requests.slice(0, 10);
  $('#as-myreqs').hidden = !mine.length;
  $('#as-myreqs').innerHTML = mine.length ? '<h2>Đề nghị chuyển máy của anh/chị</h2><ul class="as-hist">' + mine.map((r) => { const [t, l] = RQ_STATE[r.state] || ['', r.state]; return `<li><span class="st ${t}">${l}</span> ${esc(r.id)} · ${ids(r)} sang <b>${esc(r.to.name)}</b> · ${new Date(r.at).toLocaleDateString('vi-VN')}${r.state === 'tu_choi' && r.decided?.reason ? ` · lý do: “${esc(r.decided.reason)}”` : ''}${r.state === 'da_duyet' ? ' · vào ô bên trên bấm xác nhận đã bàn giao' : ''}${r.state === 'cho_duyet' ? ` · <button class="link" data-rqc="${esc(r.id)}">Rút đề nghị</button>` : ''}</li>`; }).join('') + '</ul>' : '';
}
$('#as-reqs').addEventListener('click', async (e) => {
  const a = e.target.closest('[data-open]'); if (a) { e.preventDefault(); return openAsset(a.dataset.open); }
  const b = e.target.closest('[data-rqa]'); if (!b) return;
  const rq = AS.requests.find((r) => r.id === b.closest('[data-rq]').dataset.rq);
  if (b.dataset.rqa === 'ok') return openHo('duyet', rq.ids, rq);
  const reason = prompt(`Không duyệt đề nghị ${rq.id} của ${rq.from.name}. Lý do (nhân viên sẽ thấy):`);
  if (reason === null) return;
  try { await api('/api/assets/request/decide', { body: { id: rq.id, ok: false, reason } }); toast('Đã từ chối đề nghị'); loadAssets(); } catch (err) { toast(err.message); }
});
$('#as-myreqs').addEventListener('click', async (e) => {
  const a = e.target.closest('[data-open]'); if (a) { e.preventDefault(); return openAsset(a.dataset.open); }
  const b = e.target.closest('[data-rqc]'); if (!b) return;
  if (!confirm(`Rút đề nghị ${b.dataset.rqc}?`)) return;
  try { await api('/api/assets/request/cancel', { body: { id: b.dataset.rqc } }); toast('Đã rút đề nghị'); loadAssets(); } catch (err) { toast(err.message); }
});
function openReq(ids) {
  const mine = AS.items.filter((x) => x.holder === AS.me && !x.pending && x.status !== 'thanh_ly');
  if (!mine.length) return toast('Anh/chị không có máy nào chuyển được lúc này');
  const f = $('#f-req'); f.reset(); $('#rq-err').textContent = ''; $('#rq-ok').disabled = false; $('#rq-ok').hidden = false;
  $('#rq-items').innerHTML = mine.map((x) => `<label class="as-agree"><input type="checkbox" value="${esc(x.id)}"${!ids || ids.includes(x.id) ? ' checked' : ''}> ${AS_ICON[x.type] || ''} <b>${esc(x.id)}</b> ${esc(x.name)}</label>`).join('');
  $('#rq-users').innerHTML = (AS.people || []).map((u) => `<option value="${esc(u.name)}${u.dept ? ' · ' + esc(u.dept) : ''} (${esc(u.u)})"></option>`).join('');
  $('#dlg-req').showModal();
}
$('#as-req-new').onclick = () => openReq(null);
$('#f-req').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'ok') return;
  e.preventDefault();
  const el = e.target.elements;
  const ids = $$('#rq-items input:checked').map((i) => i.value);
  if (!ids.length) { $('#rq-err').textContent = 'Chọn ít nhất một máy'; return; }
  const v = el.userq.value.trim(), m = /\(([a-z0-9._-]+)\)\s*$/i.exec(v);
  const cand = (AS.people || []).filter((u) => (m && u.u === m[1].toLowerCase()) || u.u === v.toLowerCase() || looseJs(u.name) === looseJs(v));
  if (cand.length !== 1) { $('#rq-err').textContent = cand.length ? 'Có nhiều người trùng tên — chọn trong danh sách gợi ý' : 'Chọn người nhận trong danh sách gợi ý'; return; }
  $('#rq-ok').disabled = true; $('#rq-err').textContent = '';
  try {
    const r = await api('/api/assets/request', { body: { ids, user: cand[0].u, note: el.note.value } });
    $('#rq-ok').hidden = true;
    $('#rq-err').innerHTML = `<span class="ok-line">✓ Đã gửi đề nghị ${esc(r.request.id)}. Quản trị duyệt xong, anh/chị bấm xác nhận đã bàn giao ở mục Tài sản.</span>`;
    loadAssets();
  } catch (err) { $('#rq-err').textContent = err.message; $('#rq-ok').disabled = false; }
});
// Lời cam kết (quản trị sửa)
$('#as-pledge').onclick = () => {
  const f = $('#f-pledge'); $('#pl-err').textContent = ''; $('#pl-ok').disabled = false;
  f.elements.text.value = AS.pledge.text;
  $('#pl-info').textContent = `Đang dùng bản số ${AS.pledge.v}${AS.pledge.at ? ', sửa lúc ' + new Date(AS.pledge.at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : ' (bản mặc định)'}. Người nhận máy phải tích đồng ý lời này mới bấm xác nhận được; lưu bản mới thì ai đang mở trang phải tải lại để đọc bản mới.`;
  $('#dlg-pledge').showModal();
};
$('#f-pledge').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'ok') return;
  e.preventDefault();
  $('#pl-ok').disabled = true;
  try {
    const r = await api('/api/assets/pledge', { body: { text: e.target.elements.text.value } });
    toast(r.pledge.v === AS.pledge.v ? 'Lời cam kết không đổi' : `Đã lưu lời cam kết bản số ${r.pledge.v}`);
    $('#dlg-pledge').close(); loadAssets();
  } catch (err) { $('#pl-err').textContent = err.message; $('#pl-ok').disabled = false; }
});

// ---------- Kiểm kê tài sản: nhân viên tự khai, quản trị duyệt ----------
const KK_TONE = { chua_khai: '', nhap: 'mid', cho_duyet: 'mid', tra_lai: 'bad', cho_xac_nhan: 'mid', da_duyet: 'ok', khong_nop: 'bad', huy: 'off' };
const kkTag = (s) => `<span class="st ${KK_TONE[s] || ''}">${esc(AS.kk.states[s] || s)}</span>`;
const kkTime = (ms) => new Date(ms).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const kkPrint = (id, t = '🖨 Bản in') => `<a href="/api/assets/kk?id=${encodeURIComponent(id)}" target="_blank">${t}</a>`;
const kkCondOpts = (v) => Object.entries(AS.kk.conds).map(([k, t]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('');
let kkFilter = '';
function renderKk() {
  const k = AS.kk, r = k.open;
  const dl = r?.deadline ? ` · hạn nộp <b>${viDay(r.deadline)}</b>` : '';
  $('#as-kk').innerHTML = k.mine.map((c) => {
    const open = ['chua_khai', 'nhap', 'tra_lai'].includes(c.state);
    if (open) return `<div class="as-mine card kk-mine" data-kk="${esc(c.id)}">
      <h2>📝 Kiểm kê tài sản${r ? ': ' + esc(r.name) : ''}</h2>
      <p>Công ty đang kiểm kê để biết ai đang giữ tài sản gì. Anh/chị kê khai <b>mọi tài sản của công ty đang giữ</b>: laptop, điện thoại, máy tính bảng, sim, máy in, dụng cụ, đồ nghề… rồi bấm nộp${dl}.</p>
      ${r?.note ? `<p class="as-wait">Lời nhắn: ${esc(r.note)}</p>` : ''}
      ${c.state === 'tra_lai' ? `<p class="as-wait">↩ Quản trị trả lại để sửa: “${esc(c.returned?.reason || '')}”</p>` : ''}
      ${c.held.length ? `<p class="muted">Sổ đang ghi anh/chị giữ ${c.held.length} máy — anh/chị kiểm tra lại từng máy trong biên bản.</p>` : ''}
      <div class="row"><button class="btn primary" type="button" data-kko="${esc(c.id)}">${c.state === 'chua_khai' ? 'Khai ngay' : c.state === 'nhap' ? 'Tiếp tục khai' : 'Sửa và nộp lại'}</button><span class="muted">Số ${esc(c.id)}</span></div>
    </div>`;
    if (c.state === 'cho_duyet') return `<div class="tab card kk-done"><p>✓ Anh/chị đã nộp biên bản kiểm kê <b>${esc(c.id)}</b> lúc ${kkTime(c.submitAt)} — chờ quản trị duyệt. ${kkPrint(c.id, 'Xem bản in')} · <button class="link" type="button" data-kko="${esc(c.id)}">Sửa lại</button></p></div>`;
    if (c.state === 'cho_xac_nhan') return `<div class="as-mine card kk-mine" data-kk="${esc(c.id)}">
      <h2>📝 Quản trị đã sửa biên bản kiểm kê ${esc(c.id)}, anh/chị xem và xác nhận lại</h2>
      <ul class="as-hist">${(c.review?.changes || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="muted">${kkPrint(c.id, 'Xem toàn bộ bản in')} · Không đúng thì bấm "Sửa lại" để sửa và nộp lại.</p>
      <div class="as-pledge"><div class="as-pledge-text">${esc(AS.pledge.text).replace(/\n/g, '<br>')}</div><label class="as-agree"><input type="checkbox" data-kkagree> Tôi đã đọc và đồng ý lời cam kết trên cho các tài sản trong biên bản</label></div>
      <div class="row"><button class="btn primary" type="button" data-kkc="${esc(c.id)}" disabled>✓ Tôi đồng ý bản đã sửa</button><button class="btn" type="button" data-kko="${esc(c.id)}">Sửa lại…</button></div>
    </div>`;
    if (c.state === 'da_duyet') return `<div class="tab card kk-done"><p>✓ Biên bản kiểm kê <b>${esc(c.id)}</b> đã được duyệt và ghi sổ. ${kkPrint(c.id, 'Xem bản in')}</p></div>`;
    return '';
  }).join('') + (k.last ? `<p class="muted kk-last">✓ Lần kiểm kê gần nhất: ${kkPrint(k.last.id, esc(k.last.id))}, duyệt lúc ${kkTime(k.last.approveAt)}.</p>` : '');
  renderKkAdmin();
}
function renderKkAdmin() {
  const k = AS.kk, box = $('#as-kk-admin');
  box.hidden = !AS.caps.edit || (!k.round && !k.missing?.length && !k.review?.length);
  if (box.hidden) return;
  const r = k.round, L = k.list || [];
  const cnt = (f) => L.filter(f).length;
  const live = L.filter((c) => c.state !== 'huy');
  const nNop = cnt((c) => ['cho_duyet', 'cho_xac_nhan', 'da_duyet'].includes(c.state)), nDuyet = cnt((c) => c.state === 'da_duyet'), nCho = cnt((c) => c.state === 'cho_duyet');
  const nChua = cnt((c) => ['chua_khai', 'nhap', 'tra_lai', 'khong_nop'].includes(c.state));
  const F = { '': 'Tất cả', chua: `Chưa nộp (${nChua})`, duyet: `Chờ duyệt (${nCho})`, xong: `Đã duyệt (${nDuyet})` };
  const pass = (c) => !kkFilter || (kkFilter === 'chua' ? ['chua_khai', 'nhap', 'tra_lai', 'khong_nop'].includes(c.state) : kkFilter === 'duyet' ? ['cho_duyet', 'cho_xac_nhan'].includes(c.state) : c.state === 'da_duyet');
  const pct = live.length ? Math.round((nNop / live.length) * 100) : 0;
  const rows = live.filter(pass).sort((a, b) => (a.state === 'cho_duyet' ? 0 : 1) - (b.state === 'cho_duyet' ? 0 : 1) || a.user.name.localeCompare(b.user.name, 'vi')).map((c) => `<div class="kk-row">
      <div class="kk-who"><b>${esc(c.user.name)}</b>${c.user.dept ? ` <span class="muted">· ${esc(c.user.dept)}</span>` : ''}${c.locked ? ' <span class="st off">TK đã khóa</span>' : ''}<br>${kkTag(c.state)} <small class="muted">${c.submitAt ? `nộp ${kkTime(c.submitAt)} · ` : c.state === 'nhap' ? `lưu nháp ${kkTime(c.updated)} · ` : ''}${c.submitAt ? `${c.held} máy trong sổ, ${c.lines} khai thêm${c.missing ? `, <b class="w-bad">${c.missing} báo không còn giữ</b>` : ''}${c.none ? ', không giữ gì' : ''}` : esc(c.id)}</small></div>
      <div class="row kk-act">${c.state === 'cho_duyet' ? `<button class="btn primary" type="button" data-kkr="${esc(c.id)}">Xem & duyệt</button>` : c.submitAt ? `<button class="btn" type="button" data-kkr="${esc(c.id)}">Xem</button>` : ''}${kkPrint(c.id, '🖨')}${r?.state === 'mo' && ['chua_khai', 'nhap', 'tra_lai'].includes(c.state) ? `<button class="link" type="button" data-kkx="${esc(c.id)}">Bỏ khỏi đợt</button>` : ''}</div>
    </div>`).join('');
  box.innerHTML = (r ? `<div class="kk-head"><h2>📝 ${esc(r.name)}</h2>${r.state === 'mo' ? '<span class="st ok">Đang mở</span>' : '<span class="st off">Đã đóng</span>'}</div>
    <p class="muted">Mở ${kkTime(r.at)}${r.deadline ? ` · hạn nộp ${viDay(r.deadline)}` : ''}${r.closed ? ` · đóng ${kkTime(r.closed.at)}` : ''} · ${esc(r.id)}</p>
    <div class="kk-prog"><i style="width:${pct}%"></i></div>
    <p><b>Đã nộp ${nNop}/${live.length}</b> · đã duyệt ${nDuyet} · chờ duyệt ${nCho} · chưa nộp ${nChua}</p>
    <div class="row kk-chips">${Object.entries(F).map(([v, t]) => `<button class="chipf${kkFilter === v ? ' on' : ''}" type="button" data-kkf="${v}">${t}</button>`).join('')}</div>
    <div class="kk-list">${rows || '<p class="muted">Không có ai trong mục này.</p>'}</div>
    <div class="row kk-tools">${r.state === 'mo' ? `<button class="btn" type="button" id="kk-remind">🔔 Nhắc người chưa nộp</button><button class="btn" type="button" id="kk-add">＋ Thêm người</button>` : ''}<a class="btn" href="/api/assets/count/export?round=${encodeURIComponent(r.id)}" download>Xuất Excel</a>${r.state === 'mo' ? `<button class="btn" type="button" id="kk-close">Đóng đợt</button>` : `<button class="btn" type="button" id="kk-new">Mở đợt mới</button>`}</div>` : '')
    + (k.review?.length ? `<h3>Biên bản đợt trước còn chờ duyệt</h3>${k.review.map((c) => `<div class="kk-row"><div class="kk-who"><b>${esc(c.user.name)}</b> · ${esc(c.id)}</div><div class="row kk-act"><button class="btn primary" type="button" data-kkr="${esc(c.id)}">Xem & duyệt</button></div></div>`).join('')}` : '')
    + (k.missing?.length ? `<h3>Máy bị báo "không còn giữ" khi kiểm kê</h3><p class="muted">Sổ vẫn ghi người đó giữ. Anh thu hồi, chuyển máy hoặc sửa tình trạng (vd Thất lạc) rồi bấm "Đã xử lý".</p>${k.missing.map((x) => `<div class="kk-row"><div class="kk-who"><a href="#" data-open="${esc(x.id)}"><b>${esc(x.id)}</b></a> ${esc(x.name)} · sổ ghi <b>${esc(x.holderName)}</b><br><small class="muted">“${esc(x.note)}” (${esc(x.kk)})</small></div><div class="row kk-act"><button class="btn" type="button" data-kkm="${esc(x.id)}">Đã xử lý</button></div></div>`).join('')}` : '');
}
$('#as-kk').addEventListener('change', (e) => {
  if (!e.target.matches('[data-kkagree]')) return;
  $('[data-kkc]', e.target.closest('.kk-mine')).disabled = !e.target.checked;
});
$('#as-kk').addEventListener('click', async (e) => {
  const o = e.target.closest('[data-kko]'); if (o) return openKk(o.dataset.kko, false);
  const c = e.target.closest('[data-kkc]'); if (!c) return;
  if (!confirm('Đồng ý bản quản trị đã sửa? Các tài sản trong biên bản sẽ được ghi sổ là anh/chị đang giữ và chịu trách nhiệm.')) return;
  c.disabled = true;
  try { await api('/api/assets/count/confirm', { body: { id: c.dataset.kkc, pledge: AS.pledge.v } }); toast('Đã xác nhận. Biên bản kiểm kê đã ghi sổ.'); await loadAssets(); loadUsage(); } catch (err) { toast(err.message); c.disabled = false; }
});
$('#as-kk-admin').addEventListener('click', async (e) => {
  const t = e.target;
  const a = t.closest('[data-open]'); if (a) { e.preventDefault(); return openAsset(a.dataset.open); }
  const f = t.closest('[data-kkf]'); if (f) { kkFilter = f.dataset.kkf; return renderKkAdmin(); }
  const r = t.closest('[data-kkr]'); if (r) return openKk(r.dataset.kkr, true);
  const x = t.closest('[data-kkx]');
  if (x) { if (!confirm('Bỏ người này khỏi đợt kiểm kê? (dùng khi chọn nhầm hoặc người không giữ gì)')) return; try { await api('/api/assets/count/remove', { body: { id: x.dataset.kkx } }); loadAssets(); } catch (err) { toast(err.message); } return; }
  const m = t.closest('[data-kkm]');
  if (m) { try { await api('/api/assets/count/missing-done', { body: { id: m.dataset.kkm } }); loadAssets(); } catch (err) { toast(err.message); } return; }
  if (t.id === 'kk-remind') { t.disabled = true; try { const q = await api('/api/assets/count/remind', { body: {} }); toast(q.people ? `Đã nhắc ${q.people} người chưa nộp${q.withPhone < q.people ? ` (${q.withPhone} người đã bật thông báo trên máy, số còn lại sẽ thấy khi mở AI nội bộ)` : ''}` : 'Ai cũng đã nộp rồi'); } catch (err) { toast(err.message); } t.disabled = false; return; }
  if (t.id === 'kk-add') return openKkStart(true);
  if (t.id === 'kk-new') return openKkStart(false);
  if (t.id === 'kk-close') {
    const n = (AS.kk.list || []).filter((c) => ['chua_khai', 'nhap', 'tra_lai'].includes(c.state)).length;
    if (!confirm(`Đóng đợt "${AS.kk.round.name}"?${n ? `\n${n} người chưa nộp sẽ ghi là "Không nộp".` : ''}\nBiên bản đã nộp vẫn duyệt được sau khi đóng.`)) return;
    try { await api('/api/assets/count/close', { body: {} }); toast('Đã đóng đợt kiểm kê'); loadAssets(); } catch (err) { toast(err.message); }
  }
});
$('#as-kk-btn').onclick = () => {
  if (AS.kk.open) { $('#as-kk-admin').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  openKkStart(false);
};

$('#f-kk').addEventListener('submit', (e) => e.preventDefault()); // Enter trong ô nhập không đóng hộp
// Mở đợt / thêm người
let kksAdd = false;
function openKkStart(add) {
  kksAdd = add;
  const f = $('#f-kks'), el = f.elements;
  f.reset(); $('#kks-err').textContent = ''; $('#kks-ok').disabled = false;
  const now = new Date(Date.now() + 7 * 3600000);
  el.name.value = `Kiểm kê tài sản tháng ${now.getUTCMonth() + 1}/${now.getUTCFullYear()}`;
  el.deadline.value = new Date(Date.now() + 7 * 3600000 + 7 * 86400000).toISOString().slice(0, 10);
  $('#kks-title').textContent = add ? 'Thêm người vào đợt kiểm kê' : 'Mở đợt kiểm kê';
  $('#kks-fields').hidden = add; $('#kks-info').hidden = add; $('#kks-who').hidden = add;
  for (const i of $$('#kks-fields input')) i.disabled = add;
  $('#kks-ok').textContent = add ? 'Thêm vào đợt' : 'Mở đợt kiểm kê';
  const inRound = new Set((AS.kk.list || []).filter((c) => c.state !== 'huy').map((c) => c.user.u));
  const people = (AS.users || []).filter((x) => !add || !inRound.has(x.u)).sort((a, b) => (a.dept || '').localeCompare(b.dept || '', 'vi') || a.name.localeCompare(b.name, 'vi'));
  if (add && !people.length) return toast('Mọi tài khoản đang dùng đều đã có trong đợt');
  $('#kks-users').innerHTML = people.map((x) => `<label class="as-agree" data-q="${esc(looseJs(x.name + ' ' + x.dept + ' ' + x.u))}"><input type="checkbox" value="${esc(x.u)}"> ${esc(x.name)} <span class="muted">${esc(x.dept || '')}</span></label>`).join('');
  $('#kks-pick').hidden = !add; $('#kks-q').value = ''; kksCount();
  $('#dlg-kks').showModal();
}
const kksCount = () => { $('#kks-count').textContent = `Đã chọn ${$$('#kks-users input:checked').length}`; };
$('#kks-users').addEventListener('change', kksCount);
$('#kks-who').addEventListener('change', () => { $('#kks-pick').hidden = $('#f-kks').elements.who.value !== 'pick'; });
$('#kks-q').oninput = (e) => { const q = looseJs(e.target.value.trim()); for (const l of $$('#kks-users label')) l.hidden = q && !l.dataset.q.includes(q); };
$('#kks-all').onclick = () => { for (const l of $$('#kks-users label')) if (!l.hidden) $('input', l).checked = true; kksCount(); };
$('#kks-none').onclick = () => { for (const i of $$('#kks-users input')) i.checked = false; kksCount(); };
$('#f-kks').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'ok') return;
  e.preventDefault();
  const el = e.target.elements;
  const all = !kksAdd && el.who.value === 'all';
  const users = $$('#kks-users input:checked').map((i) => i.value);
  if (!all && !users.length) { $('#kks-err').textContent = 'Chọn ít nhất một người'; return; }
  $('#kks-ok').disabled = true; $('#kks-err').textContent = '';
  try {
    if (kksAdd) { const r = await api('/api/assets/count/add', { body: { users } }); toast(`Đã thêm ${r.added} người vào đợt`); }
    else { const r = await api('/api/assets/count/start', { body: { name: el.name.value, deadline: el.deadline.value, note: el.note.value, all, users } }); toast(`Đã mở đợt kiểm kê cho ${r.n} người`); }
    $('#dlg-kks').close(); kkFilter = ''; await loadAssets(); loadUsage();
  } catch (err) { $('#kks-err').textContent = err.message; $('#kks-ok').disabled = false; }
});

// Soạn / duyệt biên bản kiểm kê (một hộp cho cả nhân viên và quản trị)
let KKE = null; // {rec, admin, edit}
async function openKk(id, admin) {
  let rec;
  try { rec = (await api('/api/assets/count/get?id=' + encodeURIComponent(id))).record; } catch (e) { return toast(e.message); }
  const edit = admin ? rec.state === 'cho_duyet' : ['chua_khai', 'nhap', 'tra_lai', 'cho_duyet', 'cho_xac_nhan'].includes(rec.state);
  KKE = { rec, admin, edit, lines: rec.lines.map((l) => ({ ...l })), held: rec.held.map((h) => ({ ...h })) };
  if (!admin && edit && !KKE.lines.length && !KKE.held.length) KKE.lines.push({ type: 'LT', cond: 'tot' });
  $('#kk-title').textContent = admin ? `Biên bản kiểm kê ${rec.id} · ${rec.user.name}` : `Biên bản kiểm kê ${rec.id}`;
  $('#kk-err').textContent = ''; $('#kk-body').innerHTML = '';
  renderKkEditor();
  $('#dlg-kk').showModal();
}
const kkTypeOpts = (v) => Object.entries(AS.types).map(([k, t]) => `<option value="${k}"${k === v ? ' selected' : ''}>${AS_ICON[k] || ''} ${esc(t)}</option>`).join('');
function kkLineHtml(l, i) {
  const ro = KKE.edit ? '' : ' disabled';
  const ph = l.photo ? `<a href="/api/assets/count/photo?f=${encodeURIComponent(l.photo)}" target="_blank"><img class="kk-ph" src="/api/assets/count/photo?f=${encodeURIComponent(l.photo)}" alt="Ảnh tài sản"></a>` : '';
  const adm = KKE.admin ? `<div class="kk-adm">
      ${l.match && l.match.id !== l.link ? `<p class="as-wait">Trùng serial với <a href="#" data-open="${esc(l.match.id)}"><b>${esc(l.match.id)}</b></a> ${esc(l.match.name)} — ${l.match.holder ? (l.match.holder === KKE.rec.user.u ? 'đã ghi người này giữ' : 'đang ghi <b>' + esc(l.match.holderName) + '</b> giữ') : 'đang ở kho'}${!l.match.pending && (!l.match.holder || l.match.holder === KKE.rec.user.u) && KKE.edit ? ` · <button class="link" type="button" data-kklink="${esc(l.match.id)}">Gộp vào mã này</button>` : ''}</p>` : ''}
      <label>Gộp với mã có sẵn trong sổ (không bắt buộc)<input name="link" value="${esc(l.link || '')}" placeholder="vd VT-LT-0003 — để trống thì cấp mã mới"${ro}></label>
      <label class="as-agree"><input type="checkbox" name="dropOn"${l.drop ? ' checked' : ''}${ro}> Loại khỏi biên bản (không phải tài sản công ty, khai trùng…)</label>
      <input name="drop" value="${esc(l.drop || '')}" placeholder="Lý do loại"${l.drop ? '' : ' hidden'}${ro}>
    </div>` : '';
  return `<div class="kk-card kk-line${l.drop ? ' kk-dropped' : ''}" data-n="${l.n ?? ''}" data-photo="${esc(l.photo || '')}">
    <div class="kk-card-head"><b>${l.assetId ? esc(l.assetId) : 'Tài sản ' + (i + 1)}</b>${KKE.edit && !KKE.admin ? '<button class="link" type="button" data-kkdel>Xóa dòng</button>' : ''}</div>
    <div class="grid kk-grid">
      <label>Loại<select name="type"${ro}>${kkTypeOpts(l.type || 'KH')}</select></label>
      <label>Tên tài sản<input name="name" value="${esc(l.name || '')}" maxlength="120" placeholder="vd Laptop Dell, Máy khoan Bosch"${ro}></label>
      <label>Hãng<input name="brand" value="${esc(l.brand || '')}" maxlength="80"${ro}></label>
      <label>Model<input name="model" value="${esc(l.model || '')}" maxlength="80"${ro}></label>
      <label>Serial / IMEI / mã in trên máy<input name="serial" value="${esc(l.serial || '')}" maxlength="80" placeholder="nếu có"${ro}></label>
      <label>Tình trạng<select name="cond"${ro}>${kkCondOpts(l.cond || 'tot')}</select></label>
      <label>Phụ kiện kèm theo<input name="acc" value="${esc(l.acc || '')}" maxlength="200" placeholder="vd sạc, chuột, ốp, túi"${ro}></label>
      <label>Ghi chú<input name="note" value="${esc(l.note || '')}" maxlength="300"${ro}></label>
    </div>
    <div class="row kk-photo">${ph}${KKE.edit && !KKE.admin ? `<label class="btn kk-phbtn">📷 ${l.photo ? 'Đổi ảnh' : 'Chụp / chọn ảnh'}<input type="file" accept="image/*" capture="environment" hidden data-kkph></label>${l.photo ? '<button class="link" type="button" data-kkphdel>Bỏ ảnh</button>' : '<span class="muted">không bắt buộc</span>'}` : ''}</div>
    ${adm}
  </div>`;
}
function kkHeldHtml(h) {
  const ro = KKE.edit && !KKE.admin ? '' : ' disabled';
  const nm = `kkh-${h.id}`;
  return `<div class="kk-card kk-held${h.ok === false ? ' kk-miss' : ''}" data-id="${esc(h.id)}">
    <div class="kk-card-head"><b>${AS_ICON[h.type] || ''} ${esc(h.id)}</b> <span>${esc(h.name)}</span></div>
    ${[h.brand, h.model].filter(Boolean).length || h.serial || h.imei ? `<p class="muted">${esc([h.brand, h.model].filter(Boolean).join(' '))}${h.serial ? ' · serial ' + esc(h.serial) : ''}${h.imei ? ' · IMEI ' + esc(h.imei) : ''}</p>` : ''}
    <div class="row kk-seg"><label class="as-agree"><input type="radio" name="${nm}" value="1"${h.ok === true ? ' checked' : ''}${ro}> Còn giữ</label><label class="as-agree"><input type="radio" name="${nm}" value="0"${h.ok === false ? ' checked' : ''}${ro}> Không còn giữ</label></div>
    <div class="grid kk-grid">
      <label${h.ok === false ? ' hidden' : ''} data-show="1">Tình trạng<select name="cond"${ro}>${kkCondOpts(h.cond || 'tot')}</select></label>
      <label data-note>${h.ok === false ? 'Lý do không còn giữ' : 'Ghi chú'}<input name="note" value="${esc(h.note || '')}" maxlength="300" placeholder="${h.ok === false ? 'đã trả ai, khi nào / bị mất / hỏng bỏ…' : 'không bắt buộc'}"${ro}></label>
    </div>
  </div>`;
}
function renderKkEditor() {
  const { rec, admin, edit } = KKE;
  const agreed = !!$('#kk-agree')?.checked;
  const staffEdit = edit && !admin;
  let h = '';
  if (admin) h += `<p class="muted">${esc(rec.user.name)}${rec.user.dept ? ' · ' + esc(rec.user.dept) : ''} · ${kkTag(rec.state)} ${rec.submitAt ? '· nộp ' + kkTime(rec.submitAt) : ''} · ${kkPrint(rec.id)}</p>`;
  else if (rec.state === 'tra_lai') h += `<p class="as-wait">↩ Quản trị trả lại để sửa: “${esc(rec.returned?.reason || '')}”</p>`;
  else if (rec.state === 'cho_duyet') h += `<p class="as-wait">Biên bản đã nộp. Sửa ở đây rồi bấm "Nộp biên bản" lại; bấm "Lưu nháp" thì biên bản rút về, chưa gửi quản trị.</p>`;
  else if (rec.state === 'cho_xac_nhan') h += `<p class="as-wait">Đây là bản quản trị đã sửa. Sửa lại rồi nộp thì quản trị duyệt lại từ đầu.</p>`;
  if (admin && rec.held.some((x) => x.ok === false)) h += `<p class="as-wait">⚠ Có máy bị báo không còn giữ. Duyệt xong, máy đó hiện ở mục "Máy bị báo không còn giữ" để anh xử lý.</p>`;
  h += KKE.held.length ? `<h3>I. Máy công ty ${admin ? 'sổ ghi người này' : 'ghi anh/chị'} đang giữ (${KKE.held.length})</h3>${staffEdit ? '<p class="muted">Kiểm tra từng máy: còn giữ thì chọn tình trạng; không còn giữ thì ghi lý do.</p>' : ''}<div id="kk-held">${KKE.held.map(kkHeldHtml).join('')}</div>` : '';
  h += `<h3>${KKE.held.length ? 'II. ' : ''}Tài sản ${KKE.held.length ? 'khác ' : ''}của công ty ${admin ? 'người này khai' : 'anh/chị đang giữ'}${KKE.held.length ? ' (chưa có trong sổ)' : ''}</h3>`;
  if (staffEdit) h += `<p class="muted">Mỗi tài sản một ô: laptop, điện thoại, máy tính bảng, sim, máy in, dụng cụ, đồ nghề… Có serial/IMEI thì ghi, chụp ảnh nếu tiện.</p>`;
  h += `<div id="kk-lines">${KKE.lines.map(kkLineHtml).join('') || '<p class="muted">Không có.</p>'}</div>`;
  if (staffEdit) h += `<button class="btn kk-addline" type="button" id="kk-addline">＋ Thêm tài sản</button>`;
  if (staffEdit && !KKE.held.length) h += `<label class="as-agree kk-none"${KKE.lines.length ? ' hidden' : ''}><input type="checkbox" id="kk-none"${rec.none ? ' checked' : ''}> Tôi không giữ tài sản nào của công ty</label>`;
  if (admin && rec.none) h += `<p><b>Người khai xác nhận không giữ tài sản nào của công ty.</b></p>`;
  if (staffEdit) h += `<div class="as-pledge"><div class="as-pledge-text">${esc(AS.pledge.text).replace(/\n/g, '<br>')}</div><label class="as-agree"><input type="checkbox" id="kk-agree"> Tôi đã kê khai đủ, đúng và đồng ý lời cam kết trên cho các tài sản trong biên bản</label></div>`;
  if (admin && rec.log?.length) h += `<details class="kk-log"><summary>Nhật ký biên bản</summary><ul class="as-hist">${rec.log.map((x) => `<li>${kkTime(x.at)} · ${esc(x.text)}</li>`).join('')}</ul></details>`;
  $('#kk-body').innerHTML = h;
  $('#kk-foot').innerHTML = staffEdit ? `<button class="btn primary" type="button" id="kk-submit" disabled>Nộp biên bản</button><button class="btn" type="button" id="kk-save">Lưu nháp</button>`
    : admin && edit ? `<button class="btn primary" type="button" id="kk-approve">✓ Duyệt và ghi sổ</button><button class="btn" type="button" id="kk-return">Trả lại để sửa…</button><span class="muted">Anh sửa chữ hoặc loại dòng thì nhân viên phải xác nhận lại trước khi ghi sổ; chỉ gộp mã thì ghi sổ luôn.</span>`
    : `${kkPrint(rec.id, '🖨 Mở bản in')}`;
  if (agreed && $('#kk-agree')) { $('#kk-agree').checked = true; kkAgreeSync(); }
}
// Đọc lại những gì đang gõ trong hộp (để thêm/xóa dòng không mất chữ, và để gửi đi)
function kkCollect() {
  const val = (c, n) => $(`[name="${n}"]`, c)?.value ?? '';
  KKE.held = $$('#kk-held .kk-held').map((c) => {
    const h = KKE.held.find((x) => x.id === c.dataset.id);
    const r = $('input[type=radio]:checked', c);
    return { ...h, ok: r ? r.value === '1' : null, cond: val(c, 'cond'), note: val(c, 'note') };
  });
  KKE.lines = $$('#kk-lines .kk-line').map((c, i) => {
    const old = KKE.lines[i] || {};
    const l = { ...old, type: val(c, 'type'), name: val(c, 'name'), brand: val(c, 'brand'), model: val(c, 'model'), serial: val(c, 'serial'), cond: val(c, 'cond'), acc: val(c, 'acc'), note: val(c, 'note'), photo: c.dataset.photo || '' };
    if (c.dataset.n) l.n = +c.dataset.n;
    if (KKE.admin) { l.link = val(c, 'link').trim().toUpperCase(); l.drop = $('[name=dropOn]', c).checked ? val(c, 'drop').trim() || ' ' : ''; }
    return l;
  });
}
const kkAgreeSync = () => { const b = $('#kk-submit'); if (b) b.disabled = !$('#kk-agree')?.checked; };
$('#kk-body').addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'kk-agree') return kkAgreeSync();
  if (t.type === 'radio' && t.closest('.kk-held')) {
    const c = t.closest('.kk-held'), no = t.value === '0';
    c.classList.toggle('kk-miss', no);
    $('[data-show]', c).hidden = no;
    $('[data-note]', c).firstChild.textContent = no ? 'Lý do không còn giữ' : 'Ghi chú';
    $('[name=note]', c).placeholder = no ? 'đã trả ai, khi nào / bị mất / hỏng bỏ…' : 'không bắt buộc';
    if (no) $('[name=note]', c).focus();
    return;
  }
  if (t.name === 'dropOn') { const c = t.closest('.kk-line'); $('[name=drop]', c).hidden = !t.checked; c.classList.toggle('kk-dropped', t.checked); if (t.checked) $('[name=drop]', c).focus(); return; }
  if (t.matches('[data-kkph]')) {
    const file = t.files[0]; t.value = ''; if (!file) return;
    const c = t.closest('.kk-line');
    try {
      const data = await kkShrink(file);
      const r = await api('/api/assets/count/photo', { body: { id: KKE.rec.id, data } });
      kkCollect(); const i = $$('#kk-lines .kk-line').indexOf(c);
      KKE.lines[i].photo = r.photo; renderKkEditor(); kkAgreeSync();
    } catch (err) { toast(err.message || 'Không tải được ảnh'); }
  }
});
$('#kk-body').addEventListener('click', (e) => {
  const t = e.target;
  const a = t.closest('[data-open]'); if (a) { e.preventDefault(); $('#dlg-kk').close(); return openAsset(a.dataset.open); }
  if (t.id === 'kk-addline') { kkCollect(); KKE.lines.push({ type: KKE.lines.at(-1)?.type || 'LT', cond: 'tot' }); renderKkEditor(); const last = $$('#kk-lines .kk-line').at(-1); last?.scrollIntoView({ block: 'center' }); $('[name=name]', last)?.focus(); return; }
  if (t.matches('[data-kkdel]')) { kkCollect(); const i = $$('#kk-lines .kk-line').indexOf(t.closest('.kk-line')); KKE.lines.splice(i, 1); renderKkEditor(); return; }
  if (t.matches('[data-kkphdel]')) { kkCollect(); const i = $$('#kk-lines .kk-line').indexOf(t.closest('.kk-line')); KKE.lines[i].photo = ''; renderKkEditor(); return; }
  if (t.matches('[data-kklink]')) { $('[name=link]', t.closest('.kk-line')).value = t.dataset.kklink; toast('Đã điền mã gộp — bấm Duyệt để ghi sổ'); }
});
// Thu nhỏ ảnh chụp trên điện thoại (≤1280px, JPEG) trước khi gửi
async function kkShrink(file) {
  if (!/^image\//.test(file.type)) throw new Error('Chọn file ảnh');
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Không đọc được ảnh (thử chụp lại)')); i.src = URL.createObjectURL(file); });
  const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
  const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  URL.revokeObjectURL(img.src);
  let q = 0.78, d = cv.toDataURL('image/jpeg', q);
  while (d.length > 1.3e6 * 1.37 && q > 0.35) { q -= 0.12; d = cv.toDataURL('image/jpeg', q); }
  return d;
}
$('#kk-foot').addEventListener('click', async (e) => {
  const t = e.target.closest('button'); if (!t) return;
  kkCollect();
  const { rec } = KKE;
  const lines = KKE.lines.filter((l) => !KKE.admin ? (l.name || l.serial || l.brand || l.model || l.photo) : true);
  try {
    if (t.id === 'kk-save' || t.id === 'kk-submit') {
      const submit = t.id === 'kk-submit';
      if (submit) {
        const miss = KKE.held.filter((h) => h.ok === null);
        if (miss.length) throw new Error(`Chọn "Còn giữ" hoặc "Không còn giữ" cho ${miss.map((h) => h.id).join(', ')}`);
        if (lines.some((l) => !l.name.trim())) throw new Error('Mỗi tài sản cần có tên');
        if (!confirm(`Nộp biên bản kiểm kê ${rec.id}?\n${KKE.held.length ? KKE.held.filter((h) => h.ok).length + ' máy còn giữ, ' : ''}${lines.length} tài sản khai thêm.\nQuản trị duyệt xong, các tài sản này ghi sổ là anh/chị đang giữ.`)) return;
      }
      t.disabled = true;
      await api('/api/assets/count/save', { body: { id: rec.id, held: KKE.held.map(({ id, ok, cond, note }) => ({ id, ok, cond, note })), lines, none: !!$('#kk-none')?.checked, submit, pledge: submit ? AS.pledge.v : undefined } });
      toast(submit ? 'Đã nộp biên bản kiểm kê. Cảm ơn anh/chị!' : 'Đã lưu nháp');
      $('#dlg-kk').close(); await loadAssets(); loadUsage();
    } else if (t.id === 'kk-approve') {
      if (lines.some((l) => l.drop === ' ')) throw new Error('Ghi lý do loại dòng khỏi biên bản');
      if (!confirm(`Duyệt biên bản ${rec.id} của ${rec.user.name}?`)) return;
      t.disabled = true;
      const r = await api('/api/assets/count/review', { body: { id: rec.id, ok: true, lines: lines.map(({ match, assetId, ...l }) => l) } });
      toast(r.record.state === 'da_duyet' ? 'Đã duyệt và ghi sổ' : 'Đã lưu bản sửa — chờ nhân viên xác nhận lại rồi mới ghi sổ');
      $('#dlg-kk').close(); await loadAssets(); loadUsage();
    } else if (t.id === 'kk-return') {
      const reason = prompt(`Trả lại biên bản ${rec.id} cho ${rec.user.name}. Cần sửa gì (nhân viên sẽ thấy)?`);
      if (reason === null) return;
      t.disabled = true;
      await api('/api/assets/count/review', { body: { id: rec.id, ok: false, reason } });
      toast('Đã trả lại biên bản'); $('#dlg-kk').close(); await loadAssets(); loadUsage();
    }
  } catch (err) { $('#kk-err').textContent = err.message; t.disabled = false; kkAgreeSync(); }
});

// Nhập từ Excel
let imFile = null;
$('#as-import').onclick = () => { imFile = null; $('#im-fname').textContent = ''; $('#im-text').value = ''; $('#im-result').innerHTML = ''; $('#im-out').textContent = ''; $('#im-go').disabled = true; $('#dlg-import').showModal(); };
$('#im-file').onchange = (e) => { imFile = e.target.files[0] || null; e.target.value = ''; $('#im-fname').textContent = imFile ? imFile.name : ''; $('#im-text').value = ''; $('#im-go').disabled = true; $('#im-result').innerHTML = ''; };
$('#im-text').oninput = () => { imFile = null; $('#im-fname').textContent = ''; $('#im-go').disabled = true; };
async function runImport(dry) {
  const q = '/api/assets/import' + (dry ? '?dry=1' : '');
  if (imFile) return api(q, { raw: true, body: imFile, headers: { 'x-file-name': encodeURIComponent(imFile.name), 'content-type': 'application/octet-stream' } });
  const text = $('#im-text').value.trim();
  if (!text) throw Error('Chọn file hoặc dán dữ liệu trước');
  return api(q, { body: { text } });
}
$('#im-preview').onclick = async () => {
  $('#im-out').textContent = 'Đang đọc…'; $('#im-result').innerHTML = ''; $('#im-go').disabled = true;
  try {
    const r = await runImport(true);
    $('#im-out').textContent = r.ok ? `Đọc được ${r.rows.length} máy, không có lỗi.` : `${r.errors.length} dòng lỗi — sửa trong file rồi xem trước lại (chưa nhập gì).`;
    $('#im-result').innerHTML = (r.errors.length ? `<ul class="im-err">${r.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '') +
      (r.rows.length ? `<div class="tblwrap"><table class="tbl"><tr><th>Dòng</th><th>Mã sẽ cấp</th><th>Loại</th><th>Tên</th><th>Serial</th><th>Người giữ</th><th>Tình trạng</th></tr>${r.rows.slice(0, 300).map((x) => `<tr><td>${x.row}</td><td>${esc(x.id)}</td><td>${esc(AS.types[x.type])}</td><td>${esc(x.name)}</td><td>${esc(x.serial)}</td><td>${esc(x.holder)}</td><td>${esc(AS.statuses[x.status])}</td></tr>`).join('')}</table></div>` : '');
    $('#im-go').disabled = !r.ok;
  } catch (err) { $('#im-out').textContent = err.message; }
};
$('#im-go').onclick = async () => {
  $('#im-go').disabled = true;
  try { const r = await runImport(false); $('#dlg-import').close(); toast(`Đã nhập ${r.added} máy. Chọn các máy rồi bấm "In tem" để in mã QR.`); loadAssets(); }
  catch (err) { $('#im-out').textContent = err.message; }
};

// ---------- Nói thay gõ (Web Speech API của trình duyệt, không tốn phí) ----------
// Chạy trên Chrome/Edge (Android, Windows, Mac) và Safari (iPhone/iPad iOS 14.5+). Firefox không có nên nút tự ẩn.
// 0.28.0: quản trị bật "Gemini" thì ghi âm cả câu rồi gửi máy chủ nhờ Gemini chép lại (đúng dấu, đúng mã hàng hơn);
// lỗi hoặc chưa bật thì dùng cách nghe của trình duyệt như trước.
const Mic = (() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('#btn-mic');
  const CAN_REC = !!(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));
  if ((!SR && !CAN_REC) || !btn) return { stop() {}, abort() {}, setMode() {} };
  let mode = 'browser', maxSec = 90;
  btn.hidden = !SR;
  const ANDROID = /Android/i.test(navigator.userAgent);
  let rec = null, on = false, hold = false, base = '', done = '', live = '', downAt = 0, ignore = false, restarts = 0;
  const join = (...a) => a.map((x) => x.trim()).filter(Boolean).join(' ');
  const paint = () => { if (ignore) return; q.value = join(base, done, live); autoSize(); q.dispatchEvent(new Event('input')); };
  const ui = () => { btn.classList.toggle('on', on); q.placeholder = on ? (hold ? 'Đang nghe… thả tay để dừng' : 'Đang nghe… bấm micro lần nữa để dừng') : 'Hỏi gì cũng được…'; };
  function session() {
    rec = new SR();
    rec.lang = 'vi-VN'; rec.interimResults = true; rec.continuous = !ANDROID; rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const parts = [];
      for (let i = 0; i < e.results.length; i++) parts.push(e.results[i][0].transcript);
      live = join(...parts); paint(); // cả phiên nghe (đã chốt + đang nghe); khi phiên kết thúc mới chốt vào phần đã nói
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      on = false; ui();
      toast(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Trình duyệt chưa cho dùng micro. Bấm biểu tượng ổ khóa cạnh địa chỉ trang → Micro → Cho phép, rồi thử lại.'
        : e.error === 'network' ? 'Nói thay gõ cần có mạng. Kiểm tra mạng rồi thử lại.'
        : e.error === 'language-not-supported' ? 'Trình duyệt này chưa nhận tiếng Việt. Dùng nút micro trên bàn phím điện thoại.'
        : e.error === 'audio-capture' ? 'Không thấy micro trên máy này.' : 'Không nghe được (' + e.error + '). Thử lại.');
    };
    rec.onend = () => {
      done = join(done, live); live = ''; paint();
      // Nghe từng đoạn ngắn rồi mở lại khi còn đang giữ nút (tránh lỗi lặp chữ của chế độ nghe liên tục trên Android)
      if (on && restarts++ < 60) { try { session(); return; } catch {} }
      on = false; rec = null; ui();
    };
    rec.start();
  }
  // ---- Ghi âm + Gemini chép lời ----
  let ac = null, stream = null, node = null, src = null, bufs = [], rate = 48000, timer = null, busy = false;
  const gemUi = (txt) => { btn.classList.toggle('on', on); btn.classList.toggle('busy', busy); q.placeholder = txt; };
  function wav16k(chunks, inRate) {
    const n = chunks.reduce((a, c) => a + c.length, 0), all = new Float32Array(n); let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    const ratio = inRate / 16000, len = Math.floor(n / ratio), pcm = new Int16Array(len);
    for (let i = 0; i < len; i++) { // trung bình các mẫu trong khoảng để giảm méo khi hạ tần số
      const a = Math.floor(i * ratio), b = Math.min(n, Math.floor((i + 1) * ratio)); let sum = 0;
      for (let k = a; k < b; k++) sum += all[k];
      const v = Math.max(-1, Math.min(1, sum / Math.max(1, b - a))); pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const buf = new ArrayBuffer(44 + pcm.length * 2), dv = new DataView(buf);
    const w = (off, str) => { for (let i = 0; i < str.length; i++) dv.setUint8(off + i, str.charCodeAt(i)); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, 16000, true); dv.setUint32(28, 32000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
    new Int16Array(buf, 44).set(pcm);
    return new Blob([buf], { type: 'audio/wav' });
  }
  function gemCleanup() {
    clearTimeout(timer); timer = null;
    try { node?.disconnect(); src?.disconnect(); } catch {}
    try { stream?.getTracks().forEach((t) => t.stop()); } catch {}
    try { ac?.close(); } catch {}
    ac = stream = node = src = null;
  }
  async function gemStart(h) {
    if (on || busy) return;
    ignore = false; hold = h; on = true; bufs = []; base = q.value;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)(); // tạo ngay trong lúc bấm để iPhone cho phép
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (!on) { gemCleanup(); return; } // đã thả tay trước khi micro kịp mở
      rate = ac.sampleRate; src = ac.createMediaStreamSource(stream);
      node = ac.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (e) => { if (on) bufs.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
      src.connect(node); node.connect(ac.destination);
      if (ac.state === 'suspended') await ac.resume();
      timer = setTimeout(() => { toast(`Đã ghi đủ ${maxSec} giây, em chép lại phần đã nói.`); gemStop(); }, maxSec * 1000);
      gemUi(hold ? 'Đang ghi âm… thả tay để em chép lại' : 'Đang ghi âm… bấm micro lần nữa để em chép lại');
      try { navigator.vibrate?.(20); } catch {}
    } catch (e) {
      on = false; gemCleanup(); gemUi('Hỏi gì cũng được…');
      toast(/denied|NotAllowed|Permission/i.test(e.name + e.message) ? 'Trình duyệt chưa cho dùng micro. Bấm biểu tượng ổ khóa cạnh địa chỉ trang → Micro → Cho phép, rồi thử lại.' : 'Không mở được micro: ' + e.message);
    }
  }
  async function gemStop() {
    if (!on) return;
    on = false;
    const chunks = bufs, r0 = rate; bufs = [];
    gemCleanup();
    const secs = chunks.reduce((a, c) => a + c.length, 0) / r0;
    if (ignore || secs < 0.6) { gemUi('Hỏi gì cũng được…'); if (!ignore && secs < 0.6) toast('Giữ nút micro lâu hơn một chút khi nói.'); return; }
    busy = true; gemUi('Đang chép lời…');
    try {
      const r = await api('/api/stt', { raw: true, headers: { 'content-type': 'audio/wav' }, body: wav16k(chunks, r0) });
      if (!ignore) {
        if (r.text) { q.value = [base, r.text].map((x) => x.trim()).filter(Boolean).join(' '); autoSize(); q.dispatchEvent(new Event('input')); q.focus(); }
        else toast('Em không nghe rõ, anh/chị nói lại giúp em.');
      }
    } catch (e) {
      toast(e.message);
      if (/Chưa bật nói thay gõ/.test(e.message)) setMode('browser');
    } finally { busy = false; gemUi('Hỏi gì cũng được…'); }
  }
  function setMode(m, sec) {
    mode = m === 'gemini' && CAN_REC ? 'gemini' : 'browser';
    if (sec) maxSec = Math.max(10, Math.min(300, +sec || 90));
    btn.hidden = mode === 'browser' && !SR;
    btn.title = mode === 'gemini' ? 'Bấm giữ để nói, thả tay để em chép lại (bấm nhanh một lần: nói đến khi bấm lại)' : 'Bấm giữ để nói (bấm nhanh một lần: nói đến khi bấm lại)';
  }

  function start(h) {
    if (mode === 'gemini') return gemStart(h);
    if (on) return;
    ignore = false; hold = h; on = true; restarts = 0;
    base = q.value; done = ''; live = '';
    try { session(); } catch (e) { on = false; toast('Không mở được micro: ' + e.message); }
    ui(); try { navigator.vibrate?.(20); } catch {}
  }
  function stop() { if (mode === 'gemini') return gemStop(); if (!on) return; on = false; ui(); try { rec?.stop(); } catch {} }
  function abort() { if (mode === 'gemini') { ignore = true; if (on) gemStop(); return; } ignore = true; on = false; ui(); try { rec?.abort(); } catch {} rec = null; }
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (busy) return;
    if (on && !hold) { stop(); return; } // đang nghe kiểu bấm nhanh → bấm lần nữa để dừng
    downAt = Date.now(); start(true);
    try { btn.setPointerCapture(e.pointerId); } catch {}
  });
  const up = () => {
    if (!on || !hold) return;
    if (Date.now() - downAt < 350) { hold = false; ui(); return; } // bấm nhanh: nghe tiếp đến khi bấm lại
    stop();
  };
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('click', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  return { stop, abort, setMode };
})();
$('#f-chat').addEventListener('submit', () => Mic.abort(), true);

// ---------- Sổ tay khách hàng ----------
let CU = { u: '', list: [], fields: [], readOnly: false };
const cuDay = (ms) => new Date(ms).toLocaleDateString('vi-VN');
// Tìm khách (0.27.0): mỗi chữ gõ vào đều phải có trong tên, các mục hoặc nhật ký (không cần liền nhau, không cần dấu);
// số điện thoại so theo chữ số, nên "0912345678", "0912 345 678" và "0912.345.678" tìm được nhau.
function custMatch(c, qRaw) {
  const hay = looseJs([c.name, ...CU.fields.map(([k]) => c[k] || ''), ...(c.log || []).map((l) => l.text)].join(' '));
  const digits = hay.replace(/\D+/g, '');
  const tel = (d) => d.replace(/^84(?=\d{9}$)/, '0');
  if (/^[\d\s.+\-()]+$/.test(qRaw) && qRaw.replace(/\D+/g, '').length >= 6) return digits.includes(tel(qRaw.replace(/\D+/g, '')));
  return looseJs(qRaw).split(/\s+/).filter(Boolean).every((w) => {
    if (/^\+?[\d.\-()]+$/.test(w) && w.replace(/\D+/g, '').length >= 3) return digits.includes(tel(w.replace(/\D+/g, '')));
    return hay.includes(w);
  });
}
function renderCust() {
  const qRaw = $('#cu-q').value.trim(), qv = looseJs(qRaw);
  const all = CU.list;
  const list = qv ? all.filter((c) => custMatch(c, qRaw)) : all;
  $('#cu-count').textContent = all.length ? (qv ? `${list.length}/${all.length} khách` : `${all.length} khách`) : '';
  const host = $('#cu-list');
  if (!all.length) { host.innerHTML = `<div class="tab card"><p class="muted">${CU.readOnly ? 'Sổ này chưa có khách nào.' : 'Chưa có khách nào. Bấm "＋ Thêm khách", hoặc kể với AI, vd "Khách Điện máy Bình Minh ở Diễn Châu hay lấy tủ đông 2 cánh, trả tiền cuối tháng", AI tự ghi vào đây.'}</p></div>`; return; }
  host.innerHTML = list.slice(0, 300).map((c) => `<div class="tab card cu-card" data-id="${esc(c.id)}">
    <div class="cu-top"><b>${esc(c.name)}</b>${c.from ? `<span class="tag">từ sổ ${esc(c.from)}</span>` : ''}<span class="muted">cập nhật ${cuDay(c.upd || c.at)}${c.by === 'ai' ? ' · AI ghi' : ''}</span></div>
    <dl class="cu-dl">${CU.fields.filter(([k]) => c[k]).map(([k, lab]) => `<dt>${esc(lab)}</dt><dd>${esc(c[k])}</dd>`).join('')}</dl>
    ${(c.log || []).length ? `<ul class="notes cu-log">${[...c.log].reverse().slice(0, 6).map((l) => `<li><span><span class="muted">${cuDay(l.at)}</span> ${esc(l.text)}</span>${CU.readOnly ? '' : `<button class="link" data-dellog="${l.at}" title="Xóa dòng này">✕</button>`}</li>`).join('')}</ul>${c.log.length > 6 ? `<p class="muted">Còn ${c.log.length - 6} dòng cũ hơn.</p>` : ''}` : ''}
    ${CU.readOnly ? '' : `<div class="row"><button class="btn" data-ask>Hỏi AI về khách này</button><button class="btn" data-edit>Sửa</button><button class="link" data-del>Xóa khách</button></div>`}
  </div>`).join('') + (list.length > 300 ? `<p class="muted">Còn ${list.length - 300} khách nữa, gõ tên để tìm.</p>` : '') + (qv && !list.length ? '<div class="tab card"><p class="muted">Không thấy khách nào khớp.</p></div>' : '');
  const byId = (el) => CU.list.find((c) => c.id === el.closest('[data-id]').dataset.id);
  $$('#cu-list [data-edit]').forEach((b) => (b.onclick = () => openCustForm(byId(b))));
  $$('#cu-list [data-ask]').forEach((b) => (b.onclick = () => { const c = byId(b); show('#v-main'); newChat(); q.value = `Khách ${c.name}: `; autoSize(); q.focus(); }));
  $$('#cu-list [data-del]').forEach((b) => (b.onclick = async () => { const c = byId(b); if (!confirm(`Xóa khách "${c.name}" khỏi sổ? Mọi ghi chú về khách này sẽ mất.`)) return; try { await api('/api/customers', { body: { del: c.id } }); loadCust(); } catch (e) { toast(e.message); } }));
  $$('#cu-list [data-dellog]').forEach((b) => (b.onclick = async () => { const c = byId(b); try { await api('/api/customers', { body: { id: c.id, delLog: +b.dataset.dellog } }); loadCust(); } catch (e) { toast(e.message); } }));
}
function openCustForm(c) {
  const f = $('#f-cust');
  $('#cu-fields').innerHTML = CU.fields.map(([k, lab]) => `<label>${esc(lab)}<textarea name="${k}" rows="2" maxlength="600"></textarea></label>`).join('');
  const E = (n) => f.elements.namedItem(n);
  E('cid').value = c?.id || ''; E('cname').value = c?.name || ''; E('log').value = '';
  for (const [k] of CU.fields) E(k).value = c?.[k] || '';
  $('#cu-form-h').textContent = c ? 'Sửa khách' : 'Thêm khách';
  f.hidden = false; f.scrollIntoView({ block: 'start', behavior: 'smooth' }); E('cname').focus();
}
$('#f-cust').addEventListener('submit', async (e) => {
  e.preventDefault(); const E = (n) => e.target.elements.namedItem(n);
  const body = { name: E('cname').value, log: E('log').value };
  if (E('cid').value) body.id = E('cid').value;
  for (const [k] of CU.fields) body[k] = E(k).value;
  try { const r = await api('/api/customers', { body }); e.target.hidden = true; toast(r.created ? 'Đã thêm khách vào sổ.' : 'Đã lưu.'); loadCust(); } catch (err) { toast(err.message); }
});
$('#cu-cancel').onclick = () => { $('#f-cust').hidden = true; };
$('#cu-new').onclick = () => openCustForm(null);
$('#cu-q').oninput = renderCust;
async function loadCust() {
  let r;
  try { r = await api('/api/customers' + (CU.u && CU.u !== me?.u ? '?u=' + encodeURIComponent(CU.u) : '')); } catch (e) { return toast(e.message); }
  CU = { ...r, u: r.u };
  $('#cu-title').textContent = r.readOnly ? `Sổ tay khách hàng · ${r.name}` : 'Sổ tay khách hàng';
  $('#cu-new').hidden = r.readOnly;
  if (r.readOnly) $('#f-cust').hidden = true;
  $('#cu-help').closest('.card').hidden = r.readOnly;
  const sel = $('#cu-user');
  sel.hidden = !r.people;
  if (r.people) sel.innerHTML = r.people.map((x) => `<option value="${esc(x.u)}"${x.u === r.u ? ' selected' : ''}>${esc((x.name || x.u) + (x.dept ? ' · ' + x.dept : '') + ` (${x.count} khách)` + (x.active ? '' : ' · đã khóa'))}</option>`).join('');
  $('#cu-transfer').hidden = !r.people;
  if (r.people) {
    const from = r.people.filter((x) => x.count).map((x) => `<option value="${esc(x.u)}">${esc((x.name || x.u) + ` (${x.count} khách)` + (x.active ? '' : ' · đã khóa'))}</option>`).join('')
      + (r.archived?.length ? `<optgroup label="Tài khoản đã xóa">${r.archived.map((a) => `<option value="archive:${esc(a.key)}">${esc((a.name || a.u) + ` (${a.count} khách)`)}</option>`).join('')}</optgroup>` : '');
    $('#cu-from').innerHTML = from || '<option value="">Chưa sổ nào có khách</option>';
    $('#cu-to').innerHTML = r.people.filter((x) => x.active).map((x) => `<option value="${esc(x.u)}">${esc((x.name || x.u) + (x.dept ? ' · ' + x.dept : ''))}</option>`).join('');
  }
  renderCust();
}
$('#cu-user').onchange = (e) => { CU.u = e.target.value; $('#cu-q').value = ''; loadCust(); };
$('#cu-move').onclick = async () => {
  const from = $('#cu-from').value, to = $('#cu-to').value;
  if (!from || !to) return toast('Chọn sổ cần chuyển và người nhận');
  const fl = $('#cu-from').selectedOptions[0]?.textContent, tl = $('#cu-to').selectedOptions[0]?.textContent;
  if (!confirm(`Chuyển toàn bộ sổ tay khách hàng của ${fl} sang ${tl}?`)) return;
  try { const r = await api('/api/customers/transfer', { body: { from, to } }); toast(`Đã chuyển sang ${r.to}: ${r.moved} khách mới, ${r.merged} khách trùng tên đã gộp.`); CU.u = to; loadCust(); } catch (e) { toast(e.message); }
};
$('#btn-cust').onclick = () => { CU.u = ''; $('#cu-q').value = ''; $('#f-cust').hidden = true; show('#v-cust'); $('#v-main').classList.remove('open'); loadCust(); };
$('#btn-cust-back').onclick = () => show('#v-main');

// ---------- Luyện tập: kèm nhân viên mới (0.24.0) ----------
const CO = { info: null, quiz: null, qi: 0, score: 0, role: null, busy: false };
const coDate = (ms) => (ms ? new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '—');
function coTab(id) {
  $$('#co-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.co === id));
  for (const t of ['co-quiz', 'co-role', 'co-me', 'co-team']) $('#' + t).classList.toggle('hidden', t !== id);
  if (id === 'co-me') coLoadMe();
  if (id === 'co-team') coLoadTeam();
}
$$('#co-tabs button').forEach((b) => (b.onclick = () => coTab(b.dataset.co)));
$('#btn-coach').onclick = async () => {
  show('#v-coach'); $('#v-main').classList.remove('open');
  try { CO.info = await api('/api/coach'); } catch (e) { return toast(e.message); }
  $('#co-tabs [data-co="co-team"]').hidden = !CO.info.team;
  $('#co-maxturns').textContent = CO.info.maxTurns;
  $('#co-topics').innerHTML = CO.info.topics.map((t) => `<button type="button" class="btn co-topic" data-topic="${esc(t.id)}">${esc(t.name)}${t.id !== 'mix' ? ` <span class="muted">${t.count}</span>` : ''}</button>`).join('');
  $$('#co-topics [data-topic]').forEach((b) => (b.onclick = () => coQuiz(b.dataset.topic)));
  $('#co-scens').innerHTML = CO.info.scenarios.map((s) => `<button type="button" class="btn co-topic" data-sc="${esc(s.id)}">${esc(s.name)}</button>`).join('') + '<button type="button" class="btn co-topic" data-sc="">Ngẫu nhiên</button>';
  $$('#co-scens [data-sc]').forEach((b) => (b.onclick = () => coRoleStart(b.dataset.sc)));
  if (!CO.quiz) $('#co-q').innerHTML = `<p class="muted">${CO.info.me.total ? `Anh/chị đã làm ${CO.info.me.total} câu, đúng ${CO.info.me.pct}%.` : 'Chọn một phần ở trên để bắt đầu.'}</p>`;
};
$('#btn-coach-back').onclick = () => { show('#v-main'); loadUsage(); };

// --- Thi thử ---
async function coQuiz(topic) {
  if (CO.busy) return;
  CO.busy = true;
  $('#co-q').innerHTML = '<p class="muted">⏳ Đang soạn đề từ kho kiến thức…</p>';
  try { CO.quiz = await api('/api/coach/quiz', { body: { topic } }); CO.qi = 0; CO.score = 0; coShowQ(); }
  catch (e) { $('#co-q').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  CO.busy = false;
}
function coShowQ() {
  const z = CO.quiz, it = z.items[CO.qi];
  $('#co-q').innerHTML = `<div class="co-qbox"><div class="muted">${esc(z.topicName)} · câu ${CO.qi + 1}/${z.items.length}${it.nguon ? ` · ${esc(it.nguon)}` : ''}</div>
    <p class="co-question">${esc(it.q)}</p>
    <div class="co-opts">${it.options.map((o, i) => `<button type="button" class="co-opt" data-i="${i}"><b>${'ABCD'[i]}.</b> ${esc(o)}</button>`).join('')}</div>
    <div id="co-fb"></div></div>`;
  $$('#co-q .co-opt').forEach((b) => (b.onclick = () => coPick(+b.dataset.i)));
}
async function coPick(i) {
  if (CO.busy) return;
  const z = CO.quiz, it = z.items[CO.qi];
  CO.busy = true; $$('#co-q .co-opt').forEach((b) => (b.disabled = true));
  let r;
  try { r = await api('/api/coach/answer', { body: { quizId: z.quizId, id: it.id, pick: i } }); }
  catch (e) { CO.busy = false; $$('#co-q .co-opt').forEach((b) => (b.disabled = false)); return toast(e.message); }
  CO.busy = false;
  $$('#co-q .co-opt').forEach((b) => { const k = +b.dataset.i; b.classList.toggle('right', k === r.a); b.classList.toggle('wrong', k === i && !r.ok); });
  const last = CO.qi + 1 >= z.items.length;
  $('#co-fb').innerHTML = `<div class="co-fb ${r.ok ? 'ok' : 'no'}"><b>${r.ok ? '✓ Đúng' : '✗ Chưa đúng'}</b>${r.why ? ` · ${esc(r.why)}` : ''}${r.quote ? `<blockquote>“${esc(r.quote)}”</blockquote>` : ''}${r.nguon ? `<div class="muted">Nguồn: ${esc(r.nguon)}</div>` : ''}</div>
    ${last ? `<div class="co-done"><b>Kết quả lượt này: ${r.score}/${r.of} câu đúng.</b>${r.score < r.of ? ' Câu sai sẽ được hỏi lại ở lượt sau.' : ''}</div><button type="button" class="btn primary" id="co-again">Làm lượt mới</button>` : '<button type="button" class="btn primary" id="co-next">Câu tiếp →</button>'}`;
  if (last) $('#co-again').onclick = () => coQuiz(z.topic); else $('#co-next').onclick = () => { CO.qi++; coShowQ(); };
}

// --- Tình huống ---
async function coRoleStart(sc) {
  if (CO.busy) return;
  CO.busy = true;
  $('#co-rp').innerHTML = '<p class="muted">⏳ Đang dựng tình huống…</p>';
  try { CO.role = await api('/api/coach/role/start', { body: { scenario: sc } }); coShowRole(); }
  catch (e) { $('#co-rp').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  CO.busy = false;
}
const coTurnHtml = (t) => `<div class="co-turn ${t.who === 'staff' ? 'me' : 'cust'}"><small>${t.who === 'staff' ? 'Anh/chị' : 'Khách'}</small><div>${esc(t.text)}</div></div>`;
function coResultHtml(g, refs) {
  if (!g) return '';
  const ul = (a) => (a?.length ? `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  return `<div class="co-result"><div class="co-score"><b>${g.score}</b>/10</div>${g.summary ? `<p>${esc(g.summary)}</p>` : ''}
    ${g.good?.length ? `<h4>Làm tốt</h4>${ul(g.good)}` : ''}${g.fix?.length ? `<h4>Cần sửa</h4>${ul(g.fix)}` : ''}
    ${g.wrong?.length ? `<h4>Nói chưa đúng tài liệu</h4><ul>${g.wrong.map((w) => `<li>${esc(w.noi)} → <b>${esc(w.dung)}</b><blockquote>“${esc(w.trich)}”</blockquote></li>`).join('')}</ul>` : ''}
    ${g.check?.length ? `<h4>Cần kiểm tra lại (tài liệu chưa có)</h4>${ul(g.check)}` : ''}
    ${g.sample ? `<h4>Câu trả lời mẫu</h4><p class="co-sample">${esc(g.sample)}</p>` : ''}
    ${refs?.length ? `<p class="muted">Chấm theo: ${refs.map(esc).join(' · ')}</p>` : ''}</div>`;
}
function coShowRole() {
  const r = CO.role, staffN = r.turns.filter((t) => t.who === 'staff').length;
  $('#co-rp').innerHTML = `<div class="co-rpbox"><div class="co-rphead"><b>${esc(r.scenario.name)}</b>${r.product ? ` <span class="muted">· sản phẩm: ${esc(r.product)}</span>` : ''}</div>
    <div class="co-log" id="co-log">${r.staffFirst && !r.turns.length ? '<p class="muted">Anh/chị gọi trước: mở lời chào hàng như đang gọi điện cho chủ cửa hàng.</p>' : ''}${r.turns.map(coTurnHtml).join('')}</div>
    ${r.result ? coResultHtml(r.result, r.refs) : `${r.done ? '<p class="muted">Cuộc nói chuyện đã kết thúc.</p>' : `<form id="co-say" class="co-say"><textarea name="t" rows="2" placeholder="Anh/chị trả lời khách…" maxlength="1500"></textarea><button class="btn primary">Gửi</button></form><p class="muted">Còn ${Math.max(0, r.maxTurns - staffN)} lượt trả lời.</p>`}
    <div class="row"><button type="button" class="btn${r.done ? ' primary' : ''}" id="co-end"${staffN ? '' : ' disabled'}>Kết thúc và chấm bài</button></div>`}
    ${r.result ? '<div class="row"><button type="button" class="btn primary" id="co-rp-again">Tập tình huống khác</button></div>' : ''}</div>`;
  const log = $('#co-log'); log.scrollTop = log.scrollHeight;
  const f = $('#co-say');
  if (f) {
    f.t.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } };
    f.onsubmit = async (e) => {
      e.preventDefault(); const t = f.t.value.trim(); if (!t || CO.busy) return;
      CO.busy = true; f.querySelector('button').disabled = true;
      $('#co-log').insertAdjacentHTML('beforeend', coTurnHtml({ who: 'staff', text: t }) + '<p class="muted" id="co-wait">⏳ Khách đang trả lời…</p>');
      try {
        const x = await api('/api/coach/role/say', { body: { roleId: r.id, text: t } });
        r.turns.push({ who: 'staff', text: t }); if (x.reply) r.turns.push({ who: 'cust', text: x.reply }); r.done = x.done;
      } catch (err) { toast(err.message); }
      CO.busy = false; coShowRole();
      if (!r.done) $('#co-say')?.t.focus();
    };
    f.t.focus();
  }
  const end = $('#co-end');
  if (end) end.onclick = async () => {
    if (CO.busy) return;
    CO.busy = true; end.disabled = true; end.textContent = '⏳ Đang chấm…';
    try { CO.role = await api('/api/coach/role/end', { body: { roleId: r.id } }); } catch (err) { toast(err.message); }
    CO.busy = false; coShowRole();
  };
  const again = $('#co-rp-again'); if (again) again.onclick = () => { CO.role = null; $('#co-rp').innerHTML = ''; $('#co-scens').scrollIntoView({ behavior: 'smooth' }); };
}

// --- Kết quả ---
function coStatsHtml(p, self) {
  const s = p.stats, names = CO.info?.topicNames || {};
  const topics = Object.entries(s.byTopic || {});
  return `<div class="lg-sum co-sum"><div><small>Câu đã làm</small><b>${s.total}</b></div><div><small>Trả lời đúng</small><b>${s.pct ?? '—'}${s.pct !== null ? '%' : ''}</b></div><div><small>Tình huống đã chấm</small><b>${s.roles}${s.roleAvg !== null ? ` <span class="muted">· TB ${s.roleAvg}/10</span>` : ''}</b></div><div><small>Luyện 7 ngày qua</small><b>${s.week}</b></div></div>
    ${topics.length ? `<h4>Theo phần</h4><ul class="co-bars">${topics.map(([k, v]) => `<li><span>${esc(names[k] || k)}</span><i><em style="width:${v.pct}%"></em></i><b>${v.pct}%</b><small class="muted">${v.ok}/${v.n}</small></li>`).join('')}</ul>` : ''}
    ${s.weak?.length ? `<h4>Phần ${self ? 'anh/chị' : 'còn'} cần ôn thêm</h4><ul>${s.weak.map((w) => `<li>${esc(w.section)} <span class="muted">· sai ${w.wrong}/${w.n} đoạn</span></li>`).join('')}</ul>` : s.total ? '<p class="muted">Chưa thấy phần nào yếu rõ.</p>' : ''}
    ${p.wrong?.length ? `<h4>Câu trả lời sai gần đây</h4><ul class="co-wrong">${p.wrong.map((w) => `<li><div>${esc(w.q)}</div><div class="muted">Chọn: ${esc(w.pick)} · Đúng: <b>${esc(w.right)}</b> · ${esc(w.section || w.topic)} · ${coDate(w.at)}</div></li>`).join('')}</ul>` : ''}
    ${p.roles?.length ? `<h4>Tình huống đã tập</h4>${p.roles.map((r) => `<details class="co-rdet"><summary>${esc(r.scenario.name)} · ${coDate(r.at)} · ${r.result ? `<b>${r.result.score}/10</b>` : 'chưa chấm'}</summary><div class="co-log">${r.turns.map(coTurnHtml).join('')}</div>${coResultHtml(r.result, r.refs)}</details>`).join('')}` : ''}`;
}
async function coLoadMe() {
  $('#co-me').innerHTML = '<p class="muted">Đang tải…</p>';
  try { const p = await api('/api/coach/person'); $('#co-me').innerHTML = `<h2>Kết quả của tôi</h2>${p.stats.total || p.roles.length ? coStatsHtml(p, true) : '<p class="muted">Chưa luyện lần nào. Làm thử một lượt Thi thử nhé.</p>'}`; }
  catch (e) { $('#co-me').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
async function coLoadTeam() {
  $('#co-person').innerHTML = '';
  let r; try { r = await api('/api/coach/people'); } catch (e) { return toast(e.message); }
  const list = r.people.sort((a, b) => (b.stats.lastAt || 0) - (a.stats.lastAt || 0));
  $('#co-people').innerHTML = '<tr><th>Nhân viên</th><th>Câu đã làm</th><th>% đúng</th><th>Tình huống</th><th>Phần còn yếu</th><th>7 ngày qua</th><th>Lần cuối</th></tr>' +
    list.map((x) => `<tr class="co-prow" data-u="${esc(x.u)}"><td><b>${esc(x.name || x.u)}</b>${x.dept ? ` <span class="muted">· ${esc(x.dept)}</span>` : ''}${x.active ? '' : ' <span class="tag">đã khóa</span>'}</td><td>${x.stats.total}</td><td>${x.stats.pct ?? '—'}${x.stats.pct !== null ? '%' : ''}</td><td>${x.stats.roles}${x.stats.roleAvg !== null ? ` · TB ${x.stats.roleAvg}/10` : ''}</td><td>${x.stats.weak.slice(0, 2).map((w) => esc(w.section)).join('; ') || '—'}</td><td>${x.stats.week}</td><td>${coDate(x.stats.lastAt)}</td></tr>`).join('');
  $$('#co-people .co-prow').forEach((tr) => (tr.onclick = async () => {
    $$('#co-people .co-prow').forEach((y) => y.classList.toggle('on', y === tr));
    try { const p = await api('/api/coach/person?u=' + encodeURIComponent(tr.dataset.u)); $('#co-person').innerHTML = `<h3>${esc(p.name)}${p.dept ? ` <span class="muted">· ${esc(p.dept)}</span>` : ''}</h3>${coStatsHtml(p, false)}`; $('#co-person').scrollIntoView({ behavior: 'smooth' }); }
    catch (e) { toast(e.message); }
  }));
}

$$('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));

bindChips();
boot();

// ---------- Bộ phận & vai trò (0.33.0) ----------
// Quyền = vai trò + bộ phận; bật/tắt riêng ở từng người thì thắng; quản trị luôn có mọi quyền.
let OG = null, ogPane = 'og-dept', ogOpen = '', ogDeptOpen = '';
const ogSel = new Set();
const OG_SHORT = { price: 'Xem giá', market: 'Giá đối thủ', promo: 'KM hãng', deep: 'Phân tích kỹ', image: 'Tạo ảnh', research: 'Tìm hiểu sâu' };
async function loadOrg() {
  try { OG = await api('/api/admin/org'); } catch (e) { return toast(e.message); }
  renderOrg();
}
async function ogDo(body, ok = 'Đã lưu') {
  try { const r = await api('/api/admin/org', { body }); OG = r.org; renderOrg(); if (ok) toast(ok); return r; }
  catch (e) { toast(e.message); renderOrg(); return null; }
}
const ogPermHead = () => OG.perms.map((p) => `<th class="og-p" title="${esc(p.hint)}${p.ownerOnly ? ' · chỉ quản trị cao nhất đổi' : ''}">${esc(OG_SHORT[p.k] || p.name)}</th>`).join('');
const ogCells = (perms, kind, id, lockAll) => OG.perms.map((p) => {
  const lock = lockAll || (p.ownerOnly && !OG.canPrice);
  return `<td class="og-p"><label class="og-tick" title="${esc(p.name)}${lock && !lockAll ? ' · chỉ quản trị cao nhất đổi' : ''}"><input type="checkbox" data-kind="${kind}" data-id="${esc(id)}" data-p="${p.k}"${perms[p.k] ? ' checked' : ''}${lock ? ' disabled' : ''}><span></span></label></td>`;
}).join('');
function renderOrg() {
  if (!OG) return;
  $$('.org-seg button').forEach((b) => b.classList.toggle('on', b.dataset.og === ogPane));
  $$('.og-pane').forEach((s) => (s.hidden = s.id !== ogPane));
  $('#og-n-dept').textContent = OG.depts.length; $('#og-n-role').textContent = OG.roles.length; $('#og-n-people').textContent = OG.users.length;
  // Bộ phận
  const people = (d) => OG.users.filter((x) => looseJs(x.dept).trim() === looseJs(d).trim());
  $('#og-dept-tbl').innerHTML = `<thead><tr><th class="og-name">Bộ phận</th>${ogPermHead()}<th class="og-act"></th></tr></thead><tbody>` +
    OG.depts.map((d) => `<tr><td class="og-name"><button type="button" class="link og-open" data-dept="${esc(d.name)}"><b>${esc(d.name)}</b></button><small>${d.n} người${d.heads.length ? ' · Trưởng phòng: ' + esc(d.heads.join(', ')) : ''}</small></td>${ogCells(d.perms, 'dept', d.name)}` +
      `<td class="og-act"><button type="button" class="link" data-og-act="dept-rename" data-id="${esc(d.name)}" title="Đổi tên">Đổi tên</button><button type="button" class="link danger" data-og-act="dept-del" data-id="${esc(d.name)}" title="Xóa">Xóa</button></td></tr>` +
      (ogDeptOpen === d.name ? `<tr class="og-sub"><td colspan="${OG.perms.length + 2}">${people(d.name).length ? people(d.name).map((x) => `<span class="og-who">${esc(x.name)} <small>${esc(x.roleName)}</small></span>`).join('') : '<span class="muted">Chưa có ai. Chuyển người vào ở mục Từng người.</span>'}</td></tr>` : '')).join('') +
    (OG.noDept ? `<tr class="og-dim"><td class="og-name" colspan="${OG.perms.length + 2}"><small>${OG.noDept} người chưa có bộ phận (chỉ có quyền theo vai trò)</small></td></tr>` : '') + '</tbody>';
  // Vai trò
  const baseName = (k) => OG.bases.find((b) => b.k === k)?.name.split(':')[0] || 'Nhân viên';
  $('#og-role-base').innerHTML = OG.bases.map((b) => `<option value="${b.k}">Quyền nền: ${esc(b.name.split(':')[0])}</option>`).join('');
  $('#og-role-tbl').innerHTML = `<thead><tr><th class="og-name">Vai trò</th>${ogPermHead()}<th class="og-act"></th></tr></thead><tbody>` +
    `<tr class="og-dim"><td class="og-name"><b>Quản trị, Quản trị cao nhất</b><small>Luôn có mọi quyền</small></td>${ogCells(Object.fromEntries(OG.perms.map((p) => [p.k, true])), 'none', '', true)}<td></td></tr>` +
    OG.roles.map((r) => `<tr><td class="og-name"><b>${esc(r.name)}</b><small>${r.builtin ? 'có sẵn' : `quyền nền <select class="og-base" data-id="${esc(r.id)}">${OG.bases.map((b) => `<option value="${b.k}"${b.k === r.base ? ' selected' : ''}>${esc(b.name.split(':')[0])}</option>`).join('')}</select>`} · ${r.n} người</small></td>${ogCells(r.perms, 'role', r.id)}` +
      `<td class="og-act">${r.builtin ? '' : `<button type="button" class="link" data-og-act="role-rename" data-id="${esc(r.id)}">Đổi tên</button><button type="button" class="link danger" data-og-act="role-del" data-id="${esc(r.id)}">Xóa</button>`}</td></tr>`).join('') + '</tbody>';
  // Từng người
  const fd = $('#og-fdept'), keepD = fd.value;
  fd.innerHTML = `<option value="">Mọi bộ phận</option>${OG.depts.map((d) => `<option>${esc(d.name)}</option>`).join('')}<option value="__none">Chưa có bộ phận</option>`; fd.value = keepD;
  $('#og-bk-dept').innerHTML = `<option value="">Bộ phận: giữ nguyên</option>${OG.depts.map((d) => `<option>${esc(d.name)}</option>`).join('')}`;
  $('#og-bk-role').innerHTML = `<option value="">Vai trò: giữ nguyên</option>${OG.roles.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}`;
  renderOrgPeople();
}
function renderOrgPeople() {
  const q = looseJs($('#og-q').value.trim()), fd = $('#og-fdept').value;
  const list = OG.users.filter((x) => (!q || looseJs(x.name + ' ' + x.u).includes(q)) && (!fd || (fd === '__none' ? !x.dept : looseJs(x.dept) === looseJs(fd))));
  const chips = (x) => OG.perms.map((p) => { const e = x.eff[p.k]; return `<i class="og-chip${e.on ? ' on' : ''}${e.own !== undefined ? ' own' : ''}" title="${esc(p.name)}: ${e.on ? 'có' : 'không'} · ${esc(e.from.join(', ') || 'vai trò và bộ phận không có')}">${esc(OG_SHORT[p.k])}</i>`; }).join('');
  $('#og-list').innerHTML = list.map((x) => {
    const lock = x.admin || x.u === OG.me;
    const row = `<li class="og-person${ogOpen === x.u ? ' open' : ''}${x.active ? '' : ' off'}"><div class="og-top"><input type="checkbox" class="og-pick" data-u="${esc(x.u)}"${ogSel.has(x.u) ? ' checked' : ''}${lock ? ' disabled' : ''} aria-label="Chọn ${esc(x.name)}">` +
      `<button type="button" class="og-who-btn" data-u="${esc(x.u)}"><b>${esc(x.name)}</b><small>${esc(x.u)} · ${esc(x.dept || 'chưa có bộ phận')} · ${esc(x.roleName)}${x.active ? '' : ' · đã khóa'}</small></button><span class="og-chips">${chips(x)}</span></div>`;
    if (ogOpen !== x.u) return row + '</li>';
    if (lock) return row + `<div class="og-detail"><p class="muted">${x.admin ? 'Quản trị luôn có mọi quyền. Đổi vai trò quản trị ở thẻ Tài khoản.' : 'Không tự đổi quyền của chính mình.'}</p></div></li>`;
    const permRows = OG.perms.map((p) => {
      const e = x.eff[p.k], ownV = e.own === true ? '1' : e.own === false ? '0' : '';
      const baseTxt = e.own === undefined ? (e.on ? 'có, từ ' + e.from.join(' và ') : 'không, vai trò và bộ phận chưa có') : e.on ? 'có, bật riêng' : 'không, tắt riêng';
      const lockP = p.ownerOnly && !OG.canPrice;
      return `<div class="og-prow"><div><b>${esc(p.name)}</b><small class="${e.on ? 'og-yes' : ''}">${esc(baseTxt)}</small></div><select data-op="${p.k}"${lockP ? ' disabled title="Chỉ quản trị cao nhất đổi"' : ''}>${[['', 'Theo nhóm'], ['1', 'Bật riêng'], ['0', 'Tắt riêng']].map(([v, t]) => `<option value="${v}"${ownV === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div>`;
    }).join('');
    return row + `<div class="og-detail" data-u="${esc(x.u)}"><div class="og-two"><label>Bộ phận<select data-of="dept"><option value="">— chưa có —</option>${OG.depts.map((d) => `<option${d.name === x.dept ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>` +
      `<label>Vai trò<select data-of="role">${OG.roles.map((r) => `<option value="${esc(r.id)}"${(x.roleId || x.role) === r.id ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label></div>` +
      `<p class="og-h">Quyền của ${esc(x.name)}</p>${permRows}<div class="row"><button type="button" class="btn primary" data-og-save="${esc(x.u)}">Lưu</button><button type="button" class="btn" data-og-close>Đóng</button></div></div></li>`;
  }).join('') || '<li class="muted og-empty">Không thấy ai khớp.</li>';
  $('#og-sel').textContent = ogSel.size ? `Đã chọn ${ogSel.size} người` : 'Tick người để chuyển nhiều người một lần';
}
$$('.org-seg button').forEach((b) => (b.onclick = () => { ogPane = b.dataset.og; renderOrg(); }));
$('#og-q').oninput = () => renderOrgPeople();
$('#og-fdept').onchange = () => renderOrgPeople();
$('#t-org').addEventListener('change', async (e) => {
  const t = e.target;
  if (t.matches('input[data-kind="dept"], input[data-kind="role"]')) {
    const row = $$(`input[data-kind="${t.dataset.kind}"][data-id="${CSS.escape(t.dataset.id)}"]`, $('#t-org'));
    const perms = Object.fromEntries(row.map((c) => [c.dataset.p, c.checked]));
    await ogDo(t.dataset.kind === 'dept' ? { act: 'dept-perms', name: t.dataset.id, perms } : { act: 'role-edit', id: t.dataset.id, perms });
  } else if (t.matches('select.og-base')) {
    await ogDo({ act: 'role-edit', id: t.dataset.id, base: t.value }, 'Đã đổi quyền nền');
  } else if (t.matches('.og-pick')) {
    if (t.checked) ogSel.add(t.dataset.u); else ogSel.delete(t.dataset.u);
    $('#og-sel').textContent = ogSel.size ? `Đã chọn ${ogSel.size} người` : 'Tick người để chuyển nhiều người một lần';
  }
});
$('#t-org').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.classList.contains('og-open')) { ogDeptOpen = ogDeptOpen === b.dataset.dept ? '' : b.dataset.dept; return renderOrg(); }
  if (b.classList.contains('og-who-btn')) { ogOpen = ogOpen === b.dataset.u ? '' : b.dataset.u; return renderOrgPeople(); }
  if (b.hasAttribute('data-og-close')) { ogOpen = ''; return renderOrgPeople(); }
  const a = b.dataset.ogAct, id = b.dataset.id;
  if (a === 'dept-rename') {
    const to = prompt(`Tên mới cho bộ phận "${id}" (người, phòng xem thêm, tài sản, kiến thức và ghi nhớ chung của bộ phận đi theo tên mới):`, id);
    if (to && to.trim() && to.trim() !== id) await ogDo({ act: 'dept-rename', from: id, to: to.trim() }, 'Đã đổi tên bộ phận');
  } else if (a === 'dept-del') {
    if (confirm(`Xóa bộ phận "${id}"? Chỉ xóa được khi không còn ai trong bộ phận.`)) await ogDo({ act: 'dept-del', name: id }, 'Đã xóa bộ phận');
  } else if (a === 'role-rename') {
    const r = OG.roles.find((x) => x.id === id); const to = prompt('Tên mới cho vai trò:', r?.name || '');
    if (to && to.trim() && to.trim() !== r?.name) await ogDo({ act: 'role-edit', id, name: to.trim() }, 'Đã đổi tên vai trò');
  } else if (a === 'role-del') {
    const r = OG.roles.find((x) => x.id === id);
    if (confirm(`Xóa vai trò "${r?.name}"? Chỉ xóa được khi không còn ai giữ vai trò này.`)) await ogDo({ act: 'role-del', id }, 'Đã xóa vai trò');
  } else if (b.dataset.ogSave) {
    const box = b.closest('.og-detail'), u = b.dataset.ogSave, x = OG.users.find((y) => y.u === u);
    const perms = Object.fromEntries($$('select[data-op]', box).filter((s) => !s.disabled).map((s) => [s.dataset.op, s.value === '' ? null : s.value === '1']));
    const body = { u, perms };
    const d = $('select[data-of="dept"]', box).value, r = $('select[data-of="role"]', box).value;
    if (d !== x.dept) body.dept = d;
    if (r !== (x.roleId || x.role)) body.role = r;
    try { await api('/api/admin/users', { body }); toast('Đã lưu ' + x.name); ogOpen = ''; loadOrg(); } catch (err) { toast(err.message); }
  }
});
$('#og-bk-go').onclick = async () => {
  const dept = $('#og-bk-dept').value, role = $('#og-bk-role').value;
  if (!ogSel.size) return toast('Tick chọn người trước');
  if (!dept && !role) return toast('Chọn bộ phận hoặc vai trò cần chuyển sang');
  const items = [...ogSel].map((u) => ({ u, ...(dept ? { dept } : {}), ...(role ? { role } : {}) }));
  try { const r = await api('/api/admin/users/bulk', { body: { items } }); toast(`Đã chuyển ${r.saved} người`); ogSel.clear(); loadOrg(); } catch (err) { toast(err.message); }
};
$('#f-og-dept').addEventListener('submit', async (e) => { e.preventDefault(); const n = e.target.name.value.trim(); if (n && await ogDo({ act: 'dept-add', name: n }, 'Đã thêm bộ phận')) e.target.reset(); });
$('#f-og-role').addEventListener('submit', async (e) => { e.preventDefault(); const n = e.target.name.value.trim(); if (n && await ogDo({ act: 'role-add', name: n, base: e.target.base.value }, 'Đã thêm vai trò')) e.target.reset(); });
// Nút "Đổi ở Bộ phận & vai trò" ở thẻ Hàng tồn và Giá đối thủ
document.addEventListener('click', (e) => { if (!e.target.closest('[data-org-open]')) return; const t = $('.tabs button[data-tab="t-org"]'); if (t && !t.hidden) { t.click(); window.scrollTo({ top: 0, behavior: 'smooth' }); } });

// ---------- Việc gọi hàng hôm nay (0.45.0) ----------
let CA = { u: '', day: '', data: null, filter: 'todo', form: '', card: {} };
const caDate = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '');
const caTime = (ms) => new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
const caStatus = { todo: 'Chưa làm', retry: 'Gọi lại', later: 'Hẹn lại', done: 'Hoàn thành', unreachable: 'Không liên hệ được' };
async function loadCalls() {
  let r;
  try { r = await api('/api/calls?' + new URLSearchParams({ ...(CA.u ? { u: CA.u } : {}), ...(CA.day ? { day: CA.day } : {}) })); } catch (e) { return toast(e.message); }
  CA.data = r;
  $('#ca-title').textContent = r.self ? 'Việc hôm nay' : `Việc của ${r.name}`;
  const sel = $('#ca-user'); sel.hidden = !r.people;
  if (r.people) sel.innerHTML = r.people.map((x) => `<option value="${esc(x.u)}"${x.u === r.u ? ' selected' : ''}>${esc((x.name || x.u) + (x.dept ? ' · ' + x.dept : '') + (x.owned ? ` (${x.owned} khách)` : ''))}</option>`).join('');
  const days = [...new Set([...(r.days || []), r.today])].sort().reverse();
  $('#ca-day').innerHTML = days.map((d) => `<option value="${d}"${d === r.day ? ' selected' : ''}>${d === r.today ? 'Hôm nay' : caDate(d)}</option>`).join('');
  const s = r.summary || {};
  $('#ca-count').textContent = r.items.length ? `${s.done}/${s.total} việc xong · ${s.co_don || 0} có đơn · ${s.hen_lay || 0} hẹn lấy` : '';
  $('#ca-bar').style.width = r.items.length ? Math.round((s.done / s.total) * 100) + '%' : '0';
  $('#ca-data').textContent = r.span ? `Số bán hàng đến ngày ${caDate(r.span.to)}${r.dataAt ? `, anh dán lúc ${caTime(r.dataAt)}` : ''}.` : 'Chưa có số bán hàng.';
  renderCalls();
}
function caResultForm(x) {
  const R = CA.data.results, W = CA.data.reasons;
  return `<form class="ca-form" data-id="${esc(x.id)}">
    <div class="ca-res">${Object.entries(R).map(([k, v]) => `<label><input type="radio" name="result" value="${k}" required> ${esc(v)}</label>`).join('')}</div>
    <div class="ca-more" data-for="chua_can" hidden><label>Lý do <select name="why"><option value="">— chọn —</option>${Object.entries(W).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label><label data-for="gia_cao" hidden>Giá nơi khác <input name="price" inputmode="numeric" placeholder="vd 4.200.000"></label></div>
    <div class="ca-more" data-for="hen_lay" hidden><label>Ngày hẹn <input type="date" name="follow" min="${CA.data.today}"></label><label>Mã hẹn lấy <input name="product" maxlength="120" placeholder="vd GR-RT234, 2 cái"></label></div>
    <label>Khách nói gì <textarea name="note" rows="2" maxlength="600" required placeholder="vd Khách còn 3 tủ, hẹn đầu tuần sau gọi lại báo giá tủ 2 cánh"></textarea></label>
    <div class="row"><button class="btn primary">Lưu kết quả</button><button class="btn" type="button" data-cancel>Thôi</button></div>
  </form>`;
}
// Số điện thoại bấm gọi được (danh sách khách theo nhân viên, 0.50.0)
const telA = (n) => `<a href="tel:${esc(n.replace(/[^\d+]/g, ''))}">${esc(n)}</a>`;
function caContact(c) {
  if (!c || !(c.phone || c.cphone || c.contact)) return '';
  const nums = [...new Set([...(c.phone || '').split(' / '), ...(c.cphone || '').split(' / ')].filter(Boolean))];
  return `<p class="ca-contact">${c.contact ? `${esc(c.contact)} · ` : ''}${nums.map(telA).join(' · ')}${c.cls ? ` <span class="tag">${esc(c.cls)}</span>` : ''}</p>`;
}
function caCardHtml(c) {
  if (!c) return '<p class="muted">Đang mở thẻ khách…</p>';
  if (c.error) return `<p class="muted">${esc(c.error)}</p>`;
  const invite = c.items.filter((i) => i.since > 14).slice(0, 2).map((i) => i.name);
  const zalo = `NPP Hương Anh kính chào Quý Đối Tác ${c.name}. ${invite.length ? `Hiện bên em có ${invite.join(' và ')} giá tốt, ` : ''}Quý Đối Tác cần lấy hàng em báo giá và giao ngay ạ.`;
  return `<div class="ca-card">
    ${c.contact?.addr ? `<p class="muted">${esc(c.contact.addr)}</p>` : ''}
    ${!c.times ? '<p>6 tháng nay chưa lấy hàng.</p>' : ''}
    <p${c.times ? '' : ' hidden'}><b>${c.times} lần lấy</b> trong 6 tháng${c.cadence ? `, thường ${c.cadence} ngày một lần` : ''}, lần gần nhất ${caDate(c.last)}.</p>
    ${c.months.length ? `<div class="tblwrap"><table class="tbl"><tr><th>Tháng</th><th>Đơn</th><th>Số máy</th><th>Tiền</th></tr>${c.months.map((m) => `<tr><td>${m.month.slice(5)}/${m.month.slice(0, 4)}</td><td>${m.orders}</td><td>${m.qty}</td><td>${mkMoney(m.net)}</td></tr>`).join('')}</table></div>` : ''}
    <p class="muted">Hay lấy</p><ul class="notes">${c.items.slice(0, 8).map((i) => `<li><span>${esc(i.name)} · ${i.times} lần, ${i.qty} máy · lần cuối ${caDate(i.last)}</span></li>`).join('')}</ul>
    ${c.missing?.length ? `<p class="muted">Các nhà cùng danh sách đang lấy mà nhà này chưa lấy</p><ul class="notes">${c.missing.map((i) => `<li><span>${esc(i.name)} · ${i.shops} nhà</span></li>`).join('')}</ul>` : ''}
    ${c.calls?.length ? `<p class="muted">Các lần gọi trước</p><ul class="notes">${c.calls.map((h) => `<li><span><span class="muted">${caDate(h.day)}</span> ${esc(CA.data.results[h.result] || h.result)}: ${esc(h.note)}</span></li>`).join('')}</ul>` : ''}
    ${c.book?.log?.length ? `<p class="muted">Sổ tay khách</p><ul class="notes">${c.book.log.map((l) => `<li><span><span class="muted">${new Date(l.at).toLocaleDateString('vi-VN')}</span> ${esc(l.text)}</span></li>`).join('')}</ul>` : ''}
    <p class="muted">Tin Zalo soạn sẵn</p><div class="ca-zalo">${esc(zalo)}</div><div class="row"><button class="btn" type="button" data-copy="${esc(zalo)}">Chép tin</button></div>
  </div>`;
}
function renderCalls() {
  const r = CA.data; if (!r) return;
  const host = $('#ca-list');
  if (!r.items.length) { host.innerHTML = `<div class="tab card"><p class="muted">${r.owned ? 'Hôm nay chưa có việc gọi hàng. Khách vừa lấy hàng trong 2 ngày thì chưa cần gọi.' : r.self ? 'Anh/chị chưa được giao khách nào. Quản trị giao khách ở Quản trị → Giao việc.' : 'Người này chưa được giao khách nào.'}</p></div>`; return; }
  const list = r.items.filter((x) => CA.filter === 'all' || (CA.filter === 'done' ? x.done : !x.done));
  const live = r.self && r.day === r.today;
  host.innerHTML = list.map((x, i) => {
    const last = (x.history || []).at(-1);
    return `<div class="tab card ca-item${x.done ? ' ca-done' : ''}" data-id="${esc(x.id)}">
      <div class="ca-top"><span class="ca-box" aria-hidden="true">${x.done ? '☑' : '☐'}</span><span class="ca-n">${r.items.indexOf(x) + 1}.</span><b class="ca-name">${esc(x.name)}</b><span class="tag">Gọi hàng</span>${x.status !== 'todo' ? `<span class="tag">${esc(x.auto || caStatus[x.status] || x.status)}</span>` : ''}</div>
      ${caContact(x.contact)}
      ${x.carry ? `<p class="ca-carry">${esc(x.carry)}</p>` : ''}
      <p class="ca-why">${esc(x.reason)}</p>${x.invite ? `<p class="ca-invite"><b>${esc(x.invite)}</b></p>` : ''}
      ${last ? `<p class="ca-note"><span class="muted">${caTime(last.at)} · ${esc(r.results[last.result] || last.result)}${last.follow ? ' ngày ' + caDate(last.follow) : ''}:</span> ${esc(last.note)}</p>` : ''}
      <div class="row">${live && !x.done ? `<button class="btn primary" data-res>${x.status === 'retry' ? 'Gọi lại, ghi kết quả' : 'Đã gọi, ghi kết quả'}</button>` : ''}<button class="btn" data-card>${CA.card[x.id] !== undefined ? 'Ẩn thẻ khách' : 'Thẻ khách'}</button></div>
      ${CA.form === x.id ? caResultForm(x) : ''}
      ${CA.card[x.id] !== undefined ? caCardHtml(CA.card[x.id]) : ''}
    </div>`;
  }).join('') || '<div class="tab card"><p class="muted">Không còn việc nào ở mục này.</p></div>';
  const idOf = (el) => el.closest('[data-id]').dataset.id;
  $$('#ca-list [data-res]').forEach((b) => (b.onclick = () => { CA.form = idOf(b); renderCalls(); $(`#ca-list .ca-form textarea`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }));
  $$('#ca-list [data-card]').forEach((b) => (b.onclick = async () => {
    const id = idOf(b);
    if (CA.card[id] !== undefined) { delete CA.card[id]; return renderCalls(); }
    CA.card[id] = null; renderCalls();
    try { CA.card[id] = await api('/api/calls/customer?' + new URLSearchParams({ key: id, ...(CA.u ? { u: CA.u } : {}) })); } catch (e) { CA.card[id] = { error: e.message }; }
    renderCalls();
  }));
  $$('#ca-list [data-copy]').forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Đã chép tin.'); } catch { toast('Không chép được, bôi đen để chép.'); } }));
  $$('#ca-list .ca-form').forEach((f) => {
    const sync = () => {
      const v = f.elements.result.value, why = f.elements.why.value;
      $$('[data-for]', f).forEach((el) => { el.hidden = !(el.dataset.for === v || (el.dataset.for === 'gia_cao' && v === 'chua_can' && why === 'gia_cao')); });
    };
    f.onchange = sync; sync();
    $('[data-cancel]', f).onclick = () => { CA.form = ''; renderCalls(); };
    f.onsubmit = async (e) => {
      e.preventDefault(); const E = f.elements;
      try {
        await api('/api/calls/result', { body: { id: f.dataset.id, result: E.result.value, why: E.why.value, price: E.price.value, follow: E.follow.value, product: E.product.value, note: E.note.value } });
        CA.form = ''; toast('Đã ghi.'); loadCalls();
      } catch (err) { toast(err.message); }
    };
  });
}
$$('[data-caf]').forEach((b) => (b.onclick = () => { CA.filter = b.dataset.caf; $$('[data-caf]').forEach((x) => x.classList.toggle('on', x === b)); renderCalls(); }));
$('#ca-user').onchange = (e) => { CA.u = e.target.value; CA.card = {}; loadCalls(); };
$('#ca-day').onchange = (e) => { CA.day = e.target.value; CA.card = {}; loadCalls(); };
$('#ca-find-btn').onclick = () => { const f = $('#ca-find'); f.hidden = !f.hidden; if (!f.hidden) f.elements.q.focus(); };
$('#ca-find').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const r = await api('/api/calls/filter?' + new URLSearchParams({ q: e.target.elements.q.value, ...(CA.u ? { u: CA.u } : {}) }));
    $('#ca-find-out').innerHTML = r.list.length ? `<div class="tblwrap"><table class="tbl"><tr><th>Nhà</th><th>Số lần</th><th>Số máy</th><th>Lần cuối</th><th>Nhịp</th></tr>${r.list.map((x) => `<tr><td>${esc(x.name)}${x.overdue ? ' <span class="tag off">quá nhịp</span>' : ''}</td><td>${x.times}</td><td>${x.qty}</td><td>${caDate(x.last)} (${x.since} ngày)</td><td>${x.cadence ? x.cadence + ' ngày' : '—'}</td></tr>`).join('')}</table></div>` : '<p class="muted">Chưa nhà nào trong danh sách lấy mã này trong 6 tháng.</p>';
  } catch (err) { toast(err.message); }
};
$('#btn-calls').onclick = () => { CA = { ...CA, u: '', day: '', form: '', card: {} }; show('#v-calls'); $('#v-main').classList.remove('open'); loadCalls(); };
$('#btn-calls-back').onclick = () => { show('#v-main'); loadGvBrief(); };

// ---------- Quản trị → Giao việc (0.45.0) ----------
let SL = null, SLsel = new Set(), SLprev = '';
async function loadCallsAdmin() {
  try { SL = await api('/api/admin/sales'); } catch (e) { return toast(e.message); }
  const last = SL.pastes?.[0];
  $('#sl-state').textContent = SL.span ? `Số bán hàng từ ${caDate(SL.span.from)} đến ${caDate(SL.span.to)}.${last ? ` Lần dán gần nhất ${caTime(last.at)}: ${last.orders} đơn, ngày ${caDate(last.from)}${last.to !== last.from ? '–' + caDate(last.to) : ''}.` : ''}` : 'Chưa có số bán hàng. Lần đầu anh dán từ 01/10/2026, dài thì dán từng tháng.';
  if (SL.storage) $('#sl-state').textContent += SL.storage.kind === 'sqlite' ? ` Lưu trong cơ sở dữ liệu SQLite trên máy chủ (giaoviec.db).` : ` ${SL.storage.note || 'Đang lưu bằng file JSON trên máy chủ'}.`;
  const opts = (cur) => `<option value="">— chưa nối —</option>` + SL.users.map((x) => `<option value="${esc(x.u)}"${x.u === cur ? ' selected' : ''}>${esc((x.name || x.u) + (x.dept ? ' · ' + x.dept : ''))}</option>`).join('');
  $('#sl-staff').innerHTML = SL.staff.length ? `<tr><th>Tên trong báo cáo</th><th>Tài khoản AIGate</th></tr>` + SL.staff.map((s) => `<tr><td>${esc(s.name)}</td><td><select data-staff="${esc(s.key)}">${opts(s.u)}</select></td></tr>`).join('') : '<tr><td class="muted">Dán số trước, tên nhân viên sẽ hiện ở đây.</td></tr>';
  $$('#sl-staff [data-staff]').forEach((el) => (el.onchange = async () => { try { await api('/api/admin/sales/staff', { body: { key: el.dataset.staff, u: el.value } }); toast('Đã nối.'); loadCallsAdmin(); } catch (e) { toast(e.message); } }));
  $('#sl-to').innerHTML = `<option value="">— chọn người nhận —</option>` + SL.users.map((x) => `<option value="${esc(x.u)}">${esc(x.name || x.u)}</option>`).join('') + '<option value="-">Bỏ giữ (chưa ai giữ)</option>';
  renderSlMeta(); renderSlCust(); renderSlNv();
  const nm = (u) => SL.users.find((x) => x.u === u)?.name || u;
  $('#sl-board').innerHTML = SL.board.length ? `<tr><th>Người</th><th>Khách</th><th>Việc</th><th>Đã gọi</th><th>Xong</th><th>Có đơn</th><th>Hẹn lấy</th><th>Không nghe</th><th>Chưa cần</th><th>Chỉ tiêu</th><th></th></tr>` + SL.board.map((b) => `<tr><td>${esc(b.name)}</td><td>${b.owned}</td><td>${b.built ? b.total : '<span class="muted">chưa mở</span>'}</td><td>${b.called}</td><td>${b.done}</td><td>${b.co_don}</td><td>${b.hen_lay}</td><td>${b.khong_nghe}</td><td>${b.chua_can}</td><td><input type="number" min="5" max="150" value="${b.quota}" data-quota="${esc(b.u)}" style="width:70px"></td><td><button class="link" data-see="${esc(b.u)}">Xem từng dòng</button></td></tr>`).join('') : '<tr><td class="muted">Chưa giao khách cho ai.</td></tr>';
  $$('#sl-board [data-see]').forEach((b) => (b.onclick = () => { CA = { ...CA, u: b.dataset.see, day: '', form: '', card: {} }; show('#v-calls'); loadCalls(); }));
  $$('#sl-board [data-quota]').forEach((el) => (el.onchange = async () => { try { await api('/api/admin/sales/quota', { body: { u: el.dataset.quota, n: +el.value } }); toast(`Chỉ tiêu ${nm(el.dataset.quota)}: ${el.value} việc/ngày, áp dụng từ lần dựng việc sau.`); } catch (e) { toast(e.message); } }));
}
function renderSlCust() {
  if (!SL) return;
  const q = looseJs($('#sl-q').value.trim()), f = $('#sl-f').value, area = $('#sl-area').value, own = $('#sl-own').value;
  const nm = (u) => SL.users.find((x) => x.u === u)?.name || u;
  const all = SL.customers;
  const list = all.filter((c) => (!q || looseJs(c.name).includes(q) || c.code.includes(q))
    && (!area || (c.area || '') === area) && (!own || (own === '-' ? !c.owner : c.owner === own))
    && (f === 'all' || (f === 'orders' ? c.orders > 0 : f === 'noorder' ? !c.orders : f === 'new' ? !c.code : c.otherStaff)));
  const owned = {}; for (const c of all) if (c.owner) owned[c.owner] = (owned[c.owner] || 0) + 1;
  $('#sl-count').textContent = `${list.length.toLocaleString('vi-VN')} khách${SLsel.size ? `, đã tick ${SLsel.size}` : ''}`;
  $('#sl-people').innerHTML = SL.users.map((x) => `<span class="sl-chip" data-drop="${esc(x.u)}">${esc(x.name || x.u)} <b>${owned[x.u] || 0}</b></span>`).join('') + `<span class="sl-chip" data-drop="-">Bỏ giữ</span>`;
  const map = (c) => (c.lat != null ? ` <a class="link" href="https://www.google.com/maps?q=${+c.lat},${+c.lng}" target="_blank" rel="noopener">bản đồ</a>` : '');
  $('#sl-cust').innerHTML = list.length ? `<tr><th><input type="checkbox" id="sl-all" aria-label="Tick cả trang"></th><th>Mã</th><th>Khách</th><th>Tỉnh</th><th>Đơn 6 tháng</th><th>Tiền</th><th>Lần cuối</th><th>Người lên đơn gần nhất</th><th>Đang giữ</th></tr>` + list.slice(0, 500).map((c) => `<tr draggable="true" data-key="${esc(c.key)}"><td><input type="checkbox" data-pick${SLsel.has(c.key) ? ' checked' : ''}></td><td>${c.code ? esc(c.code) : `<span class="tag off">chưa có mã</span> <button class="link" data-alias>Gắn mã</button>`}</td><td>${esc(c.name)}${map(c)}</td><td>${esc(c.area || '')}</td><td>${c.orders || ''}</td><td>${c.net ? mkShort(c.net) : ''}</td><td>${caDate(c.last)}</td><td>${esc(c.lastStaff)}</td><td>${c.owner ? `${esc(nm(c.owner))} <span class="tag">${c.manual ? 'anh giao' : 'theo đơn'}</span>` : '<span class="muted">chưa ai</span>'}</td></tr>`).join('') + (list.length > 500 ? `<tr><td colspan="9" class="muted">Còn ${(list.length - 500).toLocaleString('vi-VN')} khách, lọc hoặc gõ tên để thu hẹp.</td></tr>` : '') : `<tr><td class="muted">${all.length ? 'Không có khách nào khớp bộ lọc.' : 'Dán danh sách khách hoặc số bán hàng trước, khách sẽ hiện ở đây.'}</td></tr>`;
  $$('#sl-cust [data-pick]').forEach((el) => (el.onchange = () => { const k = el.closest('[data-key]').dataset.key; if (el.checked) SLsel.add(k); else SLsel.delete(k); $('#sl-count').textContent = `${list.length.toLocaleString('vi-VN')} khách, đã tick ${SLsel.size}`; }));
  const allBox = $('#sl-all'); if (allBox) allBox.onchange = () => { for (const c of list.slice(0, 500)) { if (allBox.checked) SLsel.add(c.key); else SLsel.delete(c.key); } renderSlCust(); };
  $$('#sl-cust [data-alias]').forEach((b) => (b.onclick = () => {
    const td = b.closest('td'), key = b.closest('[data-key]').dataset.key;
    td.innerHTML = `<form class="row sl-alias"><input name="code" placeholder="Mã điểm" style="width:110px" list="sl-codes"><button class="btn">Gắn</button></form>`;
    const fm = $('form', td); fm.elements.code.focus();
    fm.onsubmit = async (e) => { e.preventDefault(); try { await api('/api/admin/sales/alias', { body: { key, code: fm.elements.code.value } }); toast('Đã gắn vào mã ' + fm.elements.code.value + '.'); loadCallsAdmin(); } catch (err) { toast(err.message); } };
  }));
  $$('#sl-cust [draggable]').forEach((tr) => (tr.ondragstart = (e) => { const k = tr.dataset.key; const keys = SLsel.has(k) ? [...SLsel] : [k]; e.dataTransfer.setData('text/plain', JSON.stringify(keys)); }));
  $$('#sl-people [data-drop]').forEach((ch) => {
    ch.ondragover = (e) => { e.preventDefault(); ch.classList.add('on'); };
    ch.ondragleave = () => ch.classList.remove('on');
    ch.ondrop = (e) => { e.preventDefault(); ch.classList.remove('on'); let keys = []; try { keys = JSON.parse(e.dataTransfer.getData('text/plain')); } catch {} slGive(keys, ch.dataset.drop); };
  });
}
function renderSlMeta() {
  const nm = (u) => (u ? SL.users.find((x) => x.u === u)?.name || u : 'chưa ai');
  const areas = {}; for (const c of SL.customers) if (c.area) areas[c.area] = (areas[c.area] || 0) + 1;
  const keep = (id, html) => { const el = $(id), v = el.value; el.innerHTML = html; if ([...el.options].some((o) => o.value === v)) el.value = v; };
  keep('#sl-area', '<option value="">Mọi tỉnh</option>' + Object.entries(areas).sort((a, b) => b[1] - a[1]).map(([a, n]) => `<option value="${esc(a)}">${esc(a)} (${n})</option>`).join(''));
  keep('#sl-own', '<option value="">Mọi người giữ</option><option value="-">Chưa ai giữ</option>' + SL.users.map((x) => `<option value="${esc(x.u)}">${esc(x.name || x.u)}</option>`).join(''));
  const ci = SL.custImports?.[0], total = SL.customers.filter((c) => c.code).length, fresh = SL.customers.filter((c) => !c.code).length;
  $('#sl-cl-state').textContent = total ? `Đang có ${total.toLocaleString('vi-VN')} khách có mã${fresh ? `, ${fresh} khách mới từ đơn hàng chưa có mã` : ''}.${ci ? ` Lần dán gần nhất ${caTime(ci.at)}: ${ci.n.toLocaleString('vi-VN')} khách.` : ''}` : 'Chưa có danh sách khách.';
  let dl = $('#sl-codes'); if (!dl) { dl = document.createElement('datalist'); dl.id = 'sl-codes'; document.body.append(dl); }
  dl.innerHTML = SL.customers.filter((c) => c.code).slice(0, 4000).map((c) => `<option value="${esc(c.code)}">${esc(c.name)}</option>`).join('');
  $('#sl-log').innerHTML = SL.ownerLog?.length ? `<tr><th>Lúc</th><th>Khách</th><th>Từ</th><th>Sang</th><th>Lý do</th></tr>` + SL.ownerLog.slice(0, 300).map((x) => `<tr><td>${caTime(x.at)}</td><td>${esc(x.name)}</td><td>${esc(nm(x.from))}</td><td>${esc(nm(x.to))}</td><td>${esc(x.why)}</td></tr>`).join('') : '<tr><td class="muted">Chưa có lần đổi nào.</td></tr>';
}
async function slGive(keys, to) {
  if (!keys.length) return toast('Tick khách trước.');
  if (!to) return toast('Chọn người nhận.');
  const btn = $('#sl-give'); btn.disabled = true;
  try { const r = await api('/api/admin/sales/owner', { body: { keys, u: to === '-' ? '' : to } }); SLsel.clear(); toast(to === '-' ? `Đã bỏ giữ ${r.n} khách.` : `Đã giao ${r.n} khách cho ${SL.users.find((x) => x.u === to)?.name || to}.`); await loadCallsAdmin(); } catch (e) { toast(e.message); } finally { btn.disabled = false; }
}
$('#sl-give').onclick = () => slGive([...SLsel], $('#sl-to').value);
$('#sl-q').oninput = renderSlCust;
$('#sl-f').onchange = renderSlCust;
$('#sl-area').onchange = renderSlCust;
$('#sl-own').onchange = renderSlCust;
const looseVi = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// 0.51.0: Tổng quan > Giao việc: cả đội một ngày, bấm vào một người để xem từng việc
let TM = { day: '' };
const hhmm = (ms) => (ms ? new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '');
async function loadTeam() {
  let r; try { r = await api('/api/admin/sales/team' + (TM.day ? '?day=' + TM.day : '')); } catch (e) { $('#tm-note').textContent = e.message; return; }
  TM.day = r.day;
  const dl = (d) => (d === r.today ? 'Hôm nay ' : '') + d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
  $('#tm-day').innerHTML = r.days.map((d) => `<option value="${d}"${d === r.day ? ' selected' : ''}>${dl(d)}</option>`).join('');
  $('#tm-at').textContent = 'Lấy lúc ' + hhmm(Date.now());
  const t = r.team;
  const card = (n, v, sub = '') => `<div class="tm-card"><b>${v}</b><span>${n}</span>${sub ? `<small class="muted">${sub}</small>` : ''}</div>`;
  $('#tm-cards').innerHTML = card('Đã gọi', `${t.called}/${t.total}`, `${t.pct}% việc giao`) + card('Có đơn', t.co_don) + card('Hẹn lấy', t.hen_lay) + card('Không nghe', t.khong_nghe) + card('Chưa cần', t.chua_can) + card('Đã mở việc', `${t.opened}/${t.people}`, 'người');
  $('#tm-note').textContent = (r.late ? 'Người gọi chưa tới một nửa việc tô đỏ. ' : 'Đến 17h người gọi chưa tới một nửa việc sẽ tô đỏ. ') + (r.dataTo ? `Số bán hàng đã dán đến ${r.dataTo.slice(8, 10)}/${r.dataTo.slice(5, 7)}.` : '');
  $('#tm-rows').innerHTML = r.rows.length ? `<tr><th>Người</th><th>Tiến độ</th><th>Có đơn</th><th>Hẹn lấy</th><th>Không nghe</th><th>Chưa cần</th><th>Cuộc đầu</th><th>Cuộc cuối</th><th>Khách giữ</th></tr>` + r.rows.map((x) => {
    const low = r.late && x.total && x.pct < 50;
    return `<tr class="tm-row${low ? ' tm-low' : ''}" data-tm="${esc(x.u)}" tabindex="0"><td><b>${esc(x.name)}</b></td><td>${x.built ? `<div class="tm-prog"><div class="ca-bar"><i style="width:${x.pct}%"></i></div><span>${x.called}/${x.total} (${x.pct}%)</span></div>` : '<span class="muted">chưa mở việc</span>'}</td><td>${x.co_don}</td><td>${x.hen_lay}</td><td>${x.khong_nghe}</td><td>${x.chua_can}</td><td>${hhmm(x.first)}</td><td>${hhmm(x.last)}</td><td>${x.owned}</td></tr>`;
  }).join('') : '<tr><td class="muted">Chưa có ai được giao khách.</td></tr>';
  $$('#tm-rows [data-tm]').forEach((tr) => (tr.onclick = tr.onkeydown = (e) => { if (e.type === 'keydown' && e.key !== 'Enter') return; CA = { ...CA, u: tr.dataset.tm, day: r.day === r.today ? '' : r.day, form: '', card: {} }; show('#v-calls'); loadCalls(); }));
}
$('#tm-day').onchange = (e) => { TM.day = e.target.value; loadTeam(); };
$('#tm-refresh').onclick = () => loadTeam();
// 0.50.0: dán danh sách khách theo từng nhân viên
let SLnv = '';
function renderSlNv() {
  const cur = $('#sl-nv-u').value;
  $('#sl-nv-u').innerHTML = `<option value="">— chọn nhân viên —</option>` + SL.users.map((x) => `<option value="${esc(x.u)}"${x.u === cur ? ' selected' : ''}>${esc((x.name || x.u) + (x.dept ? ' · ' + x.dept : ''))}${SL.listAt?.[x.u] ? ` (đã dán ${caDate(SL.listAt[x.u])})` : ''}</option>`).join('');
  const nmU = (u) => SL.users.find((x) => x.u === u)?.name || u;
  const seen = new Set();
  const recent = (SL.staffLists || []).filter((l) => !seen.has(l.u) && seen.add(l.u));
  $('#sl-nv-state').innerHTML = recent.length ? `Đã dán: ${recent.map((l) => `${esc(nmU(l.u))} ${l.n} khách (${caTime(l.at)})${l.undone ? ' <span class="tag off">đã hoàn tác</span>' : ` <button class="link" data-undo="${esc(l.u)}">Hoàn tác</button>`}`).join(' · ')}` : 'Chưa dán danh sách theo nhân viên.';
  $$('#sl-nv-state [data-undo]').forEach((b) => (b.onclick = async () => {
    const u = b.dataset.undo;
    if (!confirm(`Đưa danh sách khách của ${nmU(u)} về như trước lần dán gần nhất? Người giữ khách, thông tin khách và tên nhân viên lần dán đó ghi vào sẽ trở lại như cũ.`)) return;
    try { const r = await api('/api/admin/sales/stafflist/undo', { body: { u } }); toast(`Đã hoàn tác lần dán của ${nmU(u)}: ${r.cat} khách, ${r.owners} người giữ, bỏ ${r.staff} tên nhân viên ghi nhầm.`); loadCallsAdmin(); } catch (e) { toast(e.message); }
  }));
}
$('#sl-nv-open').onclick = () => { $('#sl-nv').classList.remove('hidden'); $('#sl-nv-u').focus(); };
$('#sl-nv-close').onclick = () => { $('#sl-nv').classList.add('hidden'); };
const slNvReset = () => { $('#sl-nv-save').disabled = true; SLnv = ''; };
$('#sl-nv-text').oninput = slNvReset; $('#sl-nv-u').onchange = slNvReset;
$('#sl-nv-preview').onclick = async () => {
  const u = $('#sl-nv-u').value, text = $('#sl-nv-text').value;
  if (!u) return toast('Chọn nhân viên trước.');
  if (!text.trim()) return toast('Dán bảng khách hàng vào ô trước.');
  $('#sl-nv-out').textContent = 'Đang đọc…';
  try {
    const r = await api('/api/admin/sales/stafflist/preview?u=' + encodeURIComponent(u), { raw: true, body: text, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    SLnv = text; $('#sl-nv-save').disabled = false; $('#sl-nv-out').textContent = '';
    const differ = r.staffNames.length && !r.staffNames.some((n) => looseVi(n) === looseVi(r.name));
    $('#sl-nv-prev').innerHTML = `<div class="sl-prev">
      <p><b>${r.n} khách</b> giao cho <b>${esc(r.name)}</b>${r.staffNames.length ? ` (cột NVKD: ${esc(r.staffNames.join(', '))})` : ''}. ${r.isNew ? `${r.isNew} khách mới chưa có trong AIGate.` : ''}</p>
      ${differ ? `<p>⚠ Tên trong cột NVKD khác tên tài khoản bạn chọn. Kiểm tra lại đã chọn đúng người chưa.</p>` : ''}
      ${r.sample?.length ? `<div class="tblwrap"><table class="tbl"><tr><th>Mã</th><th>Tên</th><th>Nhóm</th><th>Phân hàng</th><th>NVKD</th><th>Điện thoại</th></tr>${r.sample.map((x) => `<tr><td>${esc(x.code)}</td><td>${esc(x.name)}</td><td>${esc(x.group)}</td><td>${esc(x.cls)}</td><td>${esc(x.staff || '')}</td><td>${esc(x.phone)}</td></tr>`).join('')}</table></div><p class="muted">Anh xem 5 dòng đầu đã đúng cột chưa rồi hãy lưu.</p>` : ''}
      <p class="muted">Phân hàng: ${r.classes.map(([k, v]) => `${esc(k)} ${v}`).join(' · ')}. ${r.noPhone ? `${r.noPhone} khách không có số điện thoại.` : 'Khách nào cũng có số điện thoại.'}</p>
      ${r.removed ? `<p>Thay danh sách cũ: ${r.removed} khách ${esc(r.name)} đang giữ mà không có trong lần dán này sẽ bỏ giữ${r.removedSample.length ? ` (vd ${r.removedSample.slice(0, 5).map((x) => esc(x.name)).join(', ')})` : ''}.</p>` : ''}
      ${r.fromOthers ? `<p>${r.fromOthers} khách đang do người khác giữ sẽ chuyển sang ${esc(r.name)}${r.fromOthersSample.length ? ` (vd ${r.fromOthersSample.slice(0, 5).map((x) => `${esc(x.name)} từ ${esc(x.fromName)}`).join(', ')})` : ''}.</p>` : ''}
      ${r.warnings.length ? `<ul class="notes">${r.warnings.map((w) => `<li><span>${esc(w)}</span></li>`).join('')}</ul>` : ''}
    </div>`;
  } catch (e) { $('#sl-nv-out').textContent = ''; $('#sl-nv-prev').innerHTML = ''; toast(e.message); }
};
$('#sl-nv-save').onclick = async () => {
  const u = $('#sl-nv-u').value;
  if (!SLnv || !u) return;
  $('#sl-nv-save').disabled = true; $('#sl-nv-out').textContent = 'Đang lưu…';
  try {
    const r = await api('/api/admin/sales/stafflist/import?u=' + encodeURIComponent(u), { raw: true, body: SLnv, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    toast(`Đã lưu ${r.saved.n} khách cho ${r.name}${r.saved.removed ? `, bỏ ${r.saved.removed} khách cũ` : ''}${r.saved.moved ? `, chuyển ${r.saved.moved} khách từ người khác` : ''}.`);
    $('#sl-nv-text').value = ''; $('#sl-nv-prev').innerHTML = ''; $('#sl-nv-out').textContent = ''; SLnv = '';
    loadCallsAdmin();
  } catch (e) { $('#sl-nv-out').textContent = ''; $('#sl-nv-save').disabled = false; toast(e.message); }
};
$('#sl-cl').oninput = () => { $('#sl-cl-save').disabled = true; };
let SLcl = '';
$('#sl-cl-preview').onclick = async () => {
  const text = $('#sl-cl').value; if (!text.trim()) return toast('Dán danh sách khách vào ô trước.');
  try {
    const r = await api('/api/admin/sales/custlist/preview', { raw: true, body: text, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    SLcl = text; $('#sl-cl-save').disabled = false;
    $('#sl-cl-prev').innerHTML = `<div class="sl-prev"><p><b>${r.n.toLocaleString('vi-VN')} khách</b>, ${r.isNew.toLocaleString('vi-VN')} khách mới, ${r.geo.toLocaleString('vi-VN')} có tọa độ.</p><p class="muted">Nhiều nhất: ${r.areas.map(([a, n]) => `${esc(a)} ${n}`).join(', ')}.</p>${r.warnings.length ? `<ul class="notes">${r.warnings.map((w) => `<li><span>${esc(w)}</span></li>`).join('')}</ul>` : ''}</div>`;
  } catch (e) { $('#sl-cl-prev').innerHTML = ''; toast(e.message); }
};
$('#sl-cl-save').onclick = async () => {
  if (!SLcl) return; $('#sl-cl-save').disabled = true;
  try { const r = await api('/api/admin/sales/custlist/import', { raw: true, body: SLcl, headers: { 'content-type': 'text/plain; charset=utf-8' } }); toast(`Đã lưu: thêm ${r.saved.added}, cập nhật ${r.saved.updated}${r.saved.merged ? `, gộp ${r.saved.merged} khách từ đơn hàng vào mã` : ''}.`); $('#sl-cl').value = ''; $('#sl-cl-prev').innerHTML = ''; SLcl = ''; loadCallsAdmin(); } catch (e) { $('#sl-cl-save').disabled = false; toast(e.message); }
};
$('#sl-paste').oninput = () => { $('#sl-save').disabled = true; SLprev = ''; };
$('#sl-preview').onclick = async () => {
  const text = $('#sl-paste').value;
  if (!text.trim()) return toast('Dán báo cáo vào ô trước.');
  $('#sl-out').textContent = 'Đang đọc…';
  try {
    const r = await api('/api/admin/sales/preview', { raw: true, body: text, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    SLprev = text; $('#sl-save').disabled = false; $('#sl-out').textContent = '';
    const unmatched = r.staff.filter((s) => !s.u).map((s) => s.name);
    $('#sl-prev').innerHTML = `<div class="sl-prev">
      <p><b>${r.orders} đơn</b>, ${r.qty} máy, ${mkMoney(r.net)}, ngày ${caDate(r.dates[0])}${r.dates.length > 1 ? ' đến ' + caDate(r.dates.at(-1)) : ''}, ${r.customers} khách.</p>
      <p>${r.check.ok ? `✓ Khớp dòng ${esc(r.check.against)} của báo cáo.` : r.check.against ? `⚠ Lệch dòng ${esc(r.check.against)}: ${r.check.diffs.map((d) => `${d.k === 'qty' ? 'số máy' : 'tiền'} báo cáo ${d.report.toLocaleString('vi-VN')}, đọc được ${d.parsed.toLocaleString('vi-VN')}`).join('; ')}. Anh kiểm tra lại đã chép đủ bảng chưa.` : ''}</p>
      ${r.transfers.orders ? `<p class="muted">Bỏ ${r.transfers.orders} đơn chuyển kho nội bộ (${r.transfers.qty} máy).</p>` : ''}
      <p>${r.impact.replaced ? `${r.impact.replaced} đơn đã có sẽ được cập nhật theo bản này (không cộng dồn), ` : ''}${r.impact.added} đơn mới.</p>
      ${r.impact.missingCount ? `<p>⚠ ${r.impact.missingCount} đơn đã lưu của các ngày này không có trong lần dán: có thể đã hủy, hoặc anh chép thiếu.</p><ul class="notes">${r.impact.missing.slice(0, 10).map((x) => `<li><span>${esc(x.so)} · ${caDate(x.date)} · ${esc(x.cust)} · ${mkMoney(x.net)}</span></li>`).join('')}</ul>${r.impact.missingCount > 10 ? `<p class="muted">Còn ${r.impact.missingCount - 10} đơn nữa.</p>` : ''}<label class="row"><input type="checkbox" id="sl-drop"> Xóa ${r.impact.missingCount} đơn này khi lưu (chỉ tick khi chắc đã hủy)</label>` : ''}
      ${unmatched.length ? `<p>Tên chưa nối tài khoản: ${unmatched.map(esc).join(', ')}.</p>` : ''}
      ${r.warnings.length ? `<ul class="notes">${r.warnings.map((w) => `<li><span>${esc(w)}</span></li>`).join('')}</ul>` : ''}
    </div>`;
  } catch (e) { $('#sl-out').textContent = ''; $('#sl-prev').innerHTML = ''; toast(e.message); }
};
$('#sl-save').onclick = async () => {
  if (!SLprev) return;
  $('#sl-save').disabled = true; $('#sl-out').textContent = 'Đang lưu…';
  try {
    const r = await api('/api/admin/sales/import' + ($('#sl-drop')?.checked ? '?drop=1' : ''), { raw: true, body: SLprev, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    toast(`Đã lưu: ${r.saved.added} đơn mới, cập nhật ${r.saved.replaced} đơn${r.saved.dropped ? `, xóa ${r.saved.dropped} đơn hủy` : r.saved.kept ? `, giữ ${r.saved.kept} đơn không có trong lần dán` : ''}.`);
    $('#sl-paste').value = ''; SLprev = ''; $('#sl-prev').innerHTML = ''; $('#sl-out').textContent = '';
    loadCallsAdmin();
  } catch (e) { $('#sl-out').textContent = ''; $('#sl-save').disabled = false; toast(e.message); }
};


// ---------- Chấm công (0.54.0) ----------
// Nhân viên: xem dòng của mình cả tháng, bấm một ngày để xem chi tiết và báo sai (phải ghi lý do).
// Quản trị cao nhất: chấm từng ngày (bấm là lưu), bảng tháng có suất ăn, xem lại báo sai, chọn người được chấm.
// 0.54.2: ngày đủ hiện dấu tích ✓ xanh lá (V nghe như "vắng"), ½ vàng, P xanh dương, 0 đỏ. Dữ liệu vẫn lưu mã X nên số đã chấm hiện và tính như cũ
const CC_SHORT = { X: '✓', H: '½', P: 'P', 0: '0' };
const ccCls = (v) => (v === '0' ? 'O' : v);
const ccGlyph = (v) => `<span class="g${ccCls(v)}">${CC_SHORT[v]}</span>`;
const CC_WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const ccWd = (k) => CC_WD[new Date(k + 'T00:00:00Z').getUTCDay()];
const ccDmy = (k) => k.split('-').reverse().join('/');
const ccNum = (n) => (n || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const ccDaysOf = (month) => { const [y, m] = month.split('-').map(Number); const n = new Date(Date.UTC(y, m, 0)).getUTCDate(); return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`); };
const ccShift = (k, d) => new Date(Date.parse(k + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);
const ccLateTxt = (e) => [e.late ? `đi muộn ${e.late} phút` : '', e.early ? `về sớm ${e.early} phút` : ''].filter(Boolean).join(', ');
const CC_STATUS = { open: 'Đang chờ xem lại', fixed: 'Đã sửa', kept: 'Giữ nguyên' };
const CC = { month: '', data: null, day: '' };

async function loadCc() {
  let r;
  try { r = await api('/api/cc/me' + (CC.month ? '?month=' + CC.month : '')); } catch (e) { return toast(e.message); }
  if (!r.on) { toast('Tài khoản này chưa có trong danh sách chấm công'); show('#v-main'); return; }
  CC.data = r; CC.month = r.month; $('#cc-month').value = r.month;
  const t = r.totals;
  const card = (lab, val, sub = '') => `<div><small>${esc(lab)}</small><b>${val}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  $('#cc-sum').innerHTML = card('Tổng công', ccNum(t.cong)) + card('Đi làm đủ', t.full) + card('Nửa ngày', t.half) + card('Nghỉ phép', t.leave) + card('Nghỉ không phép', t.off)
    + card('Đi muộn', t.late + ' lần', t.lateMin ? t.lateMin + ' phút' : '') + card('Về sớm', t.early + ' lần', t.earlyMin ? t.earlyMin + ' phút' : '');
  $('#cc-legend').textContent = `✓ đi làm đủ · ½ nửa ngày · P nghỉ phép${r.pPaid ? ' (có tính công)' : ' (không tính công)'} · 0 nghỉ không phép. Chấm cam là có đi muộn hoặc về sớm.`;
  const open = new Set(r.reports.filter((x) => x.status === 'open').map((x) => x.day));
  const days = ccDaysOf(r.month);
  const lead = (new Date(days[0] + 'T00:00:00Z').getUTCDay() + 6) % 7; // tuần bắt đầu thứ Hai
  $('#cc-cal').innerHTML = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((w) => `<div class="cc-wd">${w}</div>`).join('') + '<div></div>'.repeat(lead)
    + days.map((k) => { const e = r.days[k]; const fut = k > r.today;
      return `<button type="button" class="cc-cell${e?.v ? ' m' + (e.v === '0' ? 'O' : e.v) : ''}${fut ? ' fut' : ''}${k === r.today ? ' today' : ''}" data-day="${k}" title="${esc(ccDmy(k))}"><span class="cc-dn">${+k.slice(8)}</span><b>${e?.v ? ccGlyph(e.v) : ''}</b>${e && (e.late || e.early) ? '<i class="cc-dot"></i>' : ''}${open.has(k) ? '<i class="cc-flag" title="Đang chờ xem lại">!</i>' : ''}</button>`; }).join('');
  $$('#cc-cal [data-day]').forEach((b) => (b.onclick = () => ccOpenDay(b.dataset.day)));
  $('#cc-reps-card').hidden = !r.reports.length;
  $('#cc-reps').innerHTML = r.reports.map((x) => `<li><div><b>${esc(ccDmy(x.day))}</b> · <span class="cc-st ${x.status}">${CC_STATUS[x.status]}</span></div><div>${esc(x.reason)}</div>${x.reply ? `<div class="muted">Trả lời: ${esc(x.reply)}</div>` : ''}</li>`).join('');
}
function ccOpenDay(k) {
  const r = CC.data; if (!r) return;
  CC.day = k;
  const e = r.days[k];
  const rep = r.reports.find((x) => x.day === k && x.status === 'open');
  $('#cc-d-h').textContent = `${ccWd(k)}, ${ccDmy(k)}`;
  $('#cc-d-body').innerHTML = `<p><b>${e?.v ? esc(r.marks[e.v]) : 'Chưa chấm'}</b>${e && (e.late || e.early) ? ` · ${esc(ccLateTxt(e))}` : ''}</p>${e?.note ? `<p class="muted">Ghi chú: ${esc(e.note)}</p>` : ''}${rep ? `<p class="muted">Đã báo sai ngày này, đang chờ xem lại: ${esc(rep.reason)}</p>` : ''}`;
  const can = k <= r.today && !rep;
  $('#cc-d-lab').hidden = $('#cc-d-send').hidden = !can;
  $('#f-cc-rep').reason.value = ''; $('#cc-d-err').textContent = '';
  $('#dlg-cc').showModal();
}
$('#cc-d-close').onclick = () => $('#dlg-cc').close();
$('#f-cc-rep').addEventListener('submit', async (e) => {
  e.preventDefault();
  const why = e.target.reason.value.trim(), min = CC.data?.min || 10;
  if (why.length < min) { $('#cc-d-err').textContent = `Ghi rõ sai chỗ nào và đúng phải là gì (ít nhất ${min} chữ).`; return; }
  $('#cc-d-send').disabled = true;
  try { await api('/api/cc/report', { body: { day: CC.day, reason: why } }); $('#dlg-cc').close(); toast('Đã gửi báo sai, quản lý sẽ xem lại'); loadCc(); }
  catch (err) { $('#cc-d-err').textContent = err.message; }
  $('#cc-d-send').disabled = false;
});
$('#btn-cc').onclick = () => { CC.month = ''; show('#v-cc'); $('#v-main').classList.remove('open'); loadCc(); };
$('#btn-cc-back').onclick = () => show('#v-main');
$('#cc-month').onchange = (e) => { CC.month = e.target.value; loadCc(); };

// Quản trị
const CCA = { day: '', month: '', data: null };
async function ccAdminBadge() {
  try { const r = await api('/api/admin/cc/count'); const b = $('#ccad-badge'); b.hidden = !r.open; b.textContent = r.open || ''; } catch {}
}
async function loadCcAdmin() {
  let r;
  try { r = await api('/api/admin/cc?' + new URLSearchParams({ ...(CCA.day ? { day: CCA.day } : {}), ...(CCA.month ? { month: CCA.month } : {}) })); } catch (e) { return toast(e.message); }
  CCA.data = r; CCA.day = r.day; CCA.month = r.month;
  $('#ccad-day').value = r.day; $('#ccad-month').value = r.month;
  const b = $('#ccad-badge'); b.hidden = !r.open; b.textContent = r.open || '';
  renderCcDay(); renderCcReps(); renderCcMonth(); renderCcPick();
}
function renderCcDay() {
  const r = CCA.data, people = r.cfg.people.filter((x) => x.active);
  const rows = r.dayRows;
  const done = people.filter((x) => rows[x.u]?.v).length;
  $('#ccad-daynote').textContent = people.length ? `${ccWd(r.day)} · đã chấm ${done}/${people.length} người${r.day > r.today ? ' · ngày chưa tới' : ''}` : '';
  $('#ccad-all').hidden = !people.length;
  if (!people.length) { $('#ccad-rows').innerHTML = '<tr><td class="muted">Chưa chọn ai. Mở mục "Người được chấm công và cài đặt" bên dưới, tick người anh chấm rồi bấm Lưu danh sách.</td></tr>'; return; }
  $('#ccad-rows').innerHTML = `<thead><tr><th>Họ tên</th><th>Chấm</th><th>Đi muộn (phút)</th><th>Về sớm (phút)</th><th>Ghi chú, lý do</th></tr></thead><tbody>${people.map((x) => { const e = rows[x.u] || {};
    return `<tr data-u="${esc(x.u)}"><td>${esc(x.name)}</td><td><span class="cc-seg">${['X', 'H', 'P', '0'].map((v) => `<button type="button" data-v="${v}" class="g${ccCls(v)}${e.v === v ? ' on m' + ccCls(v) : ''}" title="${esc(r.marks[v])}">${CC_SHORT[v]}</button>`).join('')}</span></td>
      <td><input type="number" min="0" max="600" inputmode="numeric" class="cc-min" data-k="late" value="${e.late || ''}"></td><td><input type="number" min="0" max="600" inputmode="numeric" class="cc-min" data-k="early" value="${e.early || ''}"></td>
      <td><input class="cc-note" data-k="note" maxlength="200" value="${esc(e.note || '')}" placeholder="vd: đi muộn do hỏng xe"></td></tr>`; }).join('')}</tbody>`;
  $$('#ccad-rows tr[data-u]').forEach((tr) => {
    const u = tr.dataset.u;
    $$('.cc-seg button', tr).forEach((btn) => (btn.onclick = () => { const cur = CCA.data.dayRows[u]?.v || ''; ccSave([{ ...ccRow(tr), v: cur === btn.dataset.v ? '' : btn.dataset.v }]); }));
    $$('input', tr).forEach((inp) => (inp.onchange = () => ccSave([ccRow(tr)], false)));
  });
}
const ccRow = (tr) => ({ u: tr.dataset.u, v: CCA.data.dayRows[tr.dataset.u]?.v || '', late: +$('[data-k=late]', tr).value || 0, early: +$('[data-k=early]', tr).value || 0, note: $('[data-k=note]', tr).value });
async function ccSave(rows, redraw = true) {
  const day = CCA.day;
  try {
    const r = await api('/api/admin/cc/day', { body: { day, rows } });
    if (day !== CCA.day) return;
    for (const x of r.rows) { if (x.v || x.late || x.early || x.note) CCA.data.dayRows[x.u] = x; else delete CCA.data.dayRows[x.u]; }
    if (redraw) renderCcDay(); else { const p = CCA.data.cfg.people.filter((x) => x.active); $('#ccad-daynote').textContent = `${ccWd(CCA.day)} · đã chấm ${p.filter((x) => CCA.data.dayRows[x.u]?.v).length}/${p.length} người${CCA.day > CCA.data.today ? ' · ngày chưa tới' : ''}`; }
    toast('Đã lưu');
    ccRefreshMonth();
  } catch (e) { toast(e.message); renderCcDay(); }
}
async function ccRefreshMonth() {
  try { const r = await api('/api/admin/cc?' + new URLSearchParams({ day: CCA.day, month: CCA.month })); CCA.data.rows = r.rows; renderCcMonth(); } catch {}
}
function renderCcReps() {
  const list = CCA.data.reports.filter((x) => x.status === 'open');
  $('#ccad-reps-wrap').hidden = !list.length;
  $('#ccad-reps').innerHTML = list.map((x) => `<li data-id="${esc(x.id)}"><div><b>${esc(x.name)}</b> · ${esc(ccWd(x.day))} ${esc(ccDmy(x.day))}${x.was ? ` · lúc báo đang là ${esc(CC_SHORT[x.was.v] || 'trống')}${x.was.late || x.was.early ? ', ' + esc(ccLateTxt(x.was)) : ''}` : ' · lúc báo chưa chấm'}</div><div>${esc(x.reason)}</div>
    <div class="row"><input class="cc-reply" maxlength="300" placeholder="Nhắn lại cho nhân viên (không bắt buộc)"><button class="btn" type="button" data-go="${esc(x.day)}">Mở ngày này</button><button class="btn primary" type="button" data-act="fixed">Đã sửa</button><button class="btn" type="button" data-act="kept">Giữ nguyên</button></div></li>`).join('');
  $$('#ccad-reps [data-go]').forEach((b) => (b.onclick = () => { CCA.day = b.dataset.go; CCA.month = b.dataset.go.slice(0, 7); loadCcAdmin(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  $$('#ccad-reps [data-act]').forEach((b) => (b.onclick = async () => {
    const li = b.closest('li');
    try { await api('/api/admin/cc/report', { body: { id: li.dataset.id, action: b.dataset.act, reply: $('.cc-reply', li).value } }); toast(b.dataset.act === 'fixed' ? 'Đã báo nhân viên là đã sửa' : 'Đã báo nhân viên là giữ nguyên'); loadCcAdmin(); }
    catch (e) { toast(e.message); }
  }));
}
function renderCcMonth() {
  const r = CCA.data, days = ccDaysOf(r.month);
  if (!r.rows.length) { $('#ccad-month-t').innerHTML = '<tr><td class="muted">Tháng này chưa có ai trong danh sách.</td></tr>'; return; }
  $('#ccad-month-t').innerHTML = `<thead><tr><th>Họ tên</th>${days.map((k) => `<th class="cc-d${ccWd(k) === 'CN' ? ' cn' : ''}">${+k.slice(8)}<small>${ccWd(k)}</small></th>`).join('')}<th>Công</th><th>Đủ</th><th>½</th><th>P</th><th>0</th><th>Suất ăn</th><th>Muộn</th><th>Sớm</th></tr></thead>
    <tbody>${r.rows.map((x) => `<tr><td>${esc(x.name)}</td>${days.map((k) => { const e = x.days[k]; return `<td class="cc-d${e?.v ? ' m' + (e.v === '0' ? 'O' : e.v) : ''}" data-day="${k}" title="${esc(ccDmy(k))}${e ? ': ' + esc(r.marks[e.v] || 'chưa chấm') + (ccLateTxt(e) ? ', ' + esc(ccLateTxt(e)) : '') + (e.note ? ' · ' + esc(e.note) : '') : ''}">${e?.v ? ccGlyph(e.v) : ''}${e && (e.late || e.early) ? '<i class="cc-dot"></i>' : ''}</td>`; }).join('')}
      <td><b>${ccNum(x.totals.cong)}</b></td><td>${x.totals.full}</td><td>${x.totals.half}</td><td>${x.totals.leave}</td><td>${x.totals.off}</td><td>${x.totals.meals}</td><td>${x.totals.late ? `${x.totals.late} lần · ${x.totals.lateMin}′` : ''}</td><td>${x.totals.early ? `${x.totals.early} lần · ${x.totals.earlyMin}′` : ''}</td></tr>`).join('')}</tbody>`;
  $$('#ccad-month-t td[data-day]').forEach((td) => (td.onclick = () => { CCA.day = td.dataset.day; loadCcAdmin(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
}
function renderCcPick() {
  const r = CCA.data;
  $('#ccad-pick').innerHTML = r.all.map((x) => `<label class="row" style="gap:8px"><input type="checkbox" value="${esc(x.u)}"${x.on ? ' checked' : ''} style="width:auto"> ${esc(x.name)}${x.dept ? ` <span class="muted">· ${esc(x.dept)}</span>` : ''}</label>`).join('');
  $('#ccad-ppaid').checked = !!r.cfg.pPaid;
}
$('#ccad-save').onclick = async () => {
  const staff = $$('#ccad-pick input:checked').map((x) => x.value);
  try { await api('/api/admin/cc/staff', { body: { staff, pPaid: $('#ccad-ppaid').checked } }); toast(`Đã lưu: ${staff.length} người được chấm công`); loadCcAdmin(); } catch (e) { toast(e.message); }
};
$('#ccad-day').onchange = (e) => { if (!e.target.value) return; CCA.day = e.target.value; CCA.month = CCA.day.slice(0, 7); loadCcAdmin(); };
$('#ccad-prev').onclick = () => { CCA.day = ccShift(CCA.day, -1); CCA.month = CCA.day.slice(0, 7); loadCcAdmin(); };
$('#ccad-next').onclick = () => { CCA.day = ccShift(CCA.day, 1); CCA.month = CCA.day.slice(0, 7); loadCcAdmin(); };
$('#ccad-month').onchange = (e) => { if (!e.target.value) return; CCA.month = e.target.value; loadCcAdmin(); };
$('#ccad-all').onclick = () => {
  const people = CCA.data.cfg.people.filter((x) => x.active && !CCA.data.dayRows[x.u]?.v);
  if (!people.length) return toast('Ngày này đã chấm đủ mọi người');
  const trs = Object.fromEntries($$('#ccad-rows tr[data-u]').map((tr) => [tr.dataset.u, tr]));
  ccSave(people.map((x) => ({ ...(trs[x.u] ? ccRow(trs[x.u]) : { u: x.u }), v: 'X' })));
};
