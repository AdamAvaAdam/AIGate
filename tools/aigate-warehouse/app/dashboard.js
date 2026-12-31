// Bảng điều khiển AIGate Warehouse (chạy trên máy anh, chỉ nói chuyện với 127.0.0.1)
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const n = (x) => (+x || 0).toLocaleString('vi-VN');
const when = (ms) => (ms ? new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '—');
// mã phiên: biểu tượng chữ A mở trang với #mã; giữ trong phiên trình duyệt rồi xóa khỏi thanh địa chỉ
if (location.hash.length > 30) { sessionStorage.setItem('phien', location.hash.slice(1)); history.replaceState(null, '', '/'); }
const TOKEN = sessionStorage.getItem('phien') || '';
async function api(p, body) {
  const r = await fetch(p, { method: body === undefined ? 'GET' : 'POST', headers: { 'x-phien': TOKEN, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { $('#s-err').hidden = false; throw Error(j.error || 'Chưa mở đúng cách'); }
  if (!r.ok) throw Error(j.error || 'Lỗi ' + r.status);
  return j;
}
let S = null, view = { t: '', q: '', p: 0 };
const LABEL = { orders: 'Đơn hàng và dòng hàng', customers: 'Khách hàng', debts: 'Công nợ' };
async function load() {
  try { S = await api('/api/status'); } catch (e) { $('#run-state').innerHTML = (e?.name === 'TypeError' || /fetch|network/i.test(e?.message || '')) ? '<span class="warn">Chương trình đang khởi động lại, trang tự kết nối lại sau vài giây…</span>' : `<span class="bad">${esc(e.message)}</span>`; return; }
  const st = S.state;
  $('#run-state').innerHTML = st.running ? `<span class="warn">Đang chạy: ${esc(st.step)}${st.table ? ' · ' + esc(st.table) : ''} · đã đọc ${n(st.rows)} dòng</span>` : st.lastError ? `<span class="bad">Lần trước: ${esc(st.lastError)}</span>` : `<span class="ok">Sẵn sàng</span>${st.lastOk ? ' · lấy số xong lúc ' + when(st.lastOk) : ''}`;
  $('#b-sync').disabled = st.running; $('#b-push').disabled = st.running || !S.hasPush;
  if (S.whKey !== 'ok' && !keyShown) showKey();
  $('#key-note').innerHTML = keyNote();
  $('#where').innerHTML = (S.warn ? `<b class="bad">${esc(S.warn)}</b><br>` : '') + (S.carried ? `<span class="ok">Đã chép dữ liệu cũ từ ${esc(S.carried)} sang.</span><br>` : '') + `Lưu tại <b>${esc(S.db)}</b> (${(S.dbBytes / 1048576).toFixed(1)} MB). Thư mục ${esc(S.lock)}. Số CCCD không lưu.${S.hasWh ? '' : ' <span class="bad">Khóa Warehouse chưa dùng được, xem ô Khóa.</span>'}`;
  $('#t-local').innerHTML = S.tables.map((t) => `<tr><td>${esc(t.label)}${t.full ? '' : ' <span class="pill">chưa chép xong</span>'}</td><td class="num">${n(t.rows)}</td><td>${when(t.lastRun)}</td><td class="num">${t.added || t.changed ? `+${n(t.added)}${t.changed ? ` · đổi ${n(t.changed)}` : ''}` : '—'}</td><td><button class="link" data-view="${esc(t.name)}" data-label="${esc(t.label)}">Xem</button></td></tr>`).join('');
  document.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => { view = { t: b.dataset.view, label: b.dataset.label, q: '', p: 0 }; $('#rows-q').value = ''; loadRows(); }));
  const push = new Map(S.pushes.map((p) => [p.kind, p]));
  $('#push-opts').innerHTML = Object.keys(LABEL).map((k) => { const p = push.get(k); return `<label class="tick"><input type="checkbox" data-push="${k}"${S.cfg.push[k] ? ' checked' : ''}> <span><b>${LABEL[k]}</b><small>Gửi: ${esc(S.sends[k])}</small><small>${p ? `<span class="${p.ok ? 'ok' : 'bad'}">${when(p.at)} · ${esc(p.text)}</span>` : 'Chưa đẩy lần nào'}</small></span></label>`; }).join('');
  document.querySelectorAll('[data-push]').forEach((c) => (c.onchange = async () => { try { await api('/api/config', { push: { [c.dataset.push]: c.checked } }); load(); } catch (e) { alert(e.message); } }));
  renderStaff();
  $('#b-force').hidden = !S.pushes.some((p) => !p.ok && /GIỮ/.test(p.text || ''));
  $('#c-auto').checked = S.cfg.auto; $('#hours').textContent = 'Lịch lấy số: ' + S.hours + (S.hasPush ? '' : '. Chưa có khóa gửi AIGate nên chưa đẩy được.');
  $('#log').innerHTML = S.log.map((l) => `<div><span class="muted">${when(l.at)}</span> ${esc(l.text)}</div>`).join('') || '<span class="muted">Chưa có gì.</span>';
}
// chọn nhân viên: tick rồi bấm Lưu (đổi người thì lần đẩy sau gửi lại 6 tháng của người được chọn)
let staffDirty = false;
function renderStaff() {
  if (staffDirty) return;
  const all = S.cfg.staff === null || S.cfg.staff === undefined;
  const pick = new Set(S.cfg.staff || []);
  $('#staff').innerHTML = `<label class="tick"><input type="checkbox" id="st-all"${all ? ' checked' : ''}> <span><b>Mọi nhân viên</b><small>Bỏ tick ô này để chọn từng người</small></span></label>
    <div id="st-list"${all ? ' hidden' : ''}>${S.staff.map((x) => `<label class="tick"><input type="checkbox" data-st="${esc(x.code)}"${all || pick.has(x.code) ? ' checked' : ''}> <span><b>${esc(x.code)}</b><small>${n(x.customers)} khách phụ trách · ${n(x.orders)} đơn 6 tháng</small></span></label>`).join('') || '<p class="muted">Chép số về máy trước, danh sách nhân viên sẽ hiện ở đây.</p>'}</div>
    <div class="row"><button id="st-save" hidden>Lưu chọn nhân viên</button><span class="muted" id="st-note">${all ? 'Đang đẩy dữ liệu của mọi nhân viên.' : `Đang đẩy dữ liệu của ${pick.size} người: ${esc([...pick].join(', ') || 'không ai')}.`}</span></div>`;
  const dirty = () => { staffDirty = true; $('#st-save').hidden = false; $('#st-list').hidden = $('#st-all').checked; };
  $('#st-all').onchange = dirty;
  document.querySelectorAll('[data-st]').forEach((c) => (c.onchange = dirty));
  $('#st-save').onclick = async () => {
    const all2 = $('#st-all').checked;
    const list = [...document.querySelectorAll('[data-st]:checked')].map((c) => c.dataset.st);
    if (!all2 && !list.length && !confirm('Không chọn ai thì không đẩy đơn, khách, công nợ nào lên. Lưu?')) return;
    if (!confirm('Lần đẩy sau sẽ gửi lại 6 tháng chỉ của người được chọn; đơn và công nợ của người bị bỏ tick sẽ mất trên AIGate. Lưu?')) return;
    try { await api('/api/config', { staff: all2 ? null : list }); staffDirty = false; load(); } catch (e) { alert(e.message); }
  };
}
$('#c-auto').onchange = async (e) => { try { await api('/api/config', { auto: e.target.checked }); load(); } catch (err) { alert(err.message); } };
$('#b-sync').onclick = async () => {
  $('#run-state').innerHTML = '<span class="warn">Đang đăng nhập Warehouse…</span>';
  try { await api('/api/sync', {}); setTimeout(load, 600); } catch (e) { $('#run-state').innerHTML = `<span class="bad">${esc(e.message)}</span>`; if (/khóa/i.test(e.message)) showKey(); }
};
let keyShown = false;
function keyNote() {
  if (!S) return '';
  const w = S.whKey === 'ok' ? '<span class="ok">Khóa Warehouse: đã lưu, đọc được.</span>' : S.whKey === 'bad' ? `<span class="bad">${esc(S.keyErr || 'Khóa Warehouse đã lưu nhưng không đọc được.')}</span>` : '<span class="bad">Chưa có khóa Warehouse.</span>';
  const p = S.pushKey === 'ok' ? 'Khóa gửi AIGate: đã lưu.' : 'Khóa gửi AIGate: chưa có (tạo ở AIGate, Quản trị > Giao việc; chưa có vẫn chép về máy được).';
  return `${w} ${p} Khóa được Windows mã hóa, chỉ tài khoản Windows của anh đọc được; để trống ô nào thì giữ khóa cũ ô đó.`;
}
function showKey() { keyShown = true; $('#s-key').hidden = false; $('#k-url').value = $('#k-url').value || S?.aigate || 'https://ai.workshub.cloud'; $('#key-note').innerHTML = keyNote(); $('#s-key').scrollIntoView({ block: 'nearest' }); $('#k-wh').focus(); }
$('#b-key').onclick = showKey;
$('#k-close').onclick = () => { $('#s-key').hidden = true; };
$('#k-save').onclick = async () => {
  $('#k-res').textContent = 'Đang lưu…';
  try {
    await api('/api/key', { wh: $('#k-wh').value, push: $('#k-push').value, url: $('#k-url').value });
    $('#k-wh').value = ''; $('#k-push').value = ''; $('#k-res').innerHTML = '<span class="ok">Đã lưu. Bấm Lấy số ngay.</span>'; load();
  } catch (e) { $('#k-res').innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
};
async function doPush(force) { $('#push-res').textContent = 'Đang đẩy…'; try { const r = await api('/api/push', force ? { force: true } : {}); $('#push-res').textContent = r.out.join(' · '); load(); } catch (e) { $('#push-res').textContent = e.message; } }
$('#b-push').onclick = () => doPush(false);
$('#b-force').onclick = () => { if (confirm('Cho AIGate bỏ các đơn và công nợ không còn trong lần đẩy này? Chỉ làm khi anh chắc Warehouse đã chạy bình thường (không đang bảo trì) hoặc anh vừa đổi nhân viên.')) doPush(true); };
$('#b-folder').onclick = () => api('/api/open-folder', {}).catch((e) => alert(e.message));
$('#b-move').onclick = async () => {
  const dir = prompt('Thư mục lưu mới (chép đường dẫn từ thanh địa chỉ của File Explorer):', S?.data || '');
  if (!dir || dir === S?.data) return;
  if (!confirm(`Chép toàn bộ dữ liệu sang ${dir} và lưu ở đó từ nay? Thư mục cũ giữ nguyên, anh tự xóa nếu không cần.`)) return;
  try { await api('/api/folder', { dir }); alert('Đã chuyển. Chương trình khởi động lại, khoảng 30 giây sau bấm tải lại trang.'); } catch (e) { alert(e.message); }
};
async function loadRows() {
  try {
    const r = await api('/api/rows?' + new URLSearchParams({ t: view.t, q: view.q, p: view.p }));
    $('#s-rows').hidden = false; $('#rows-title').textContent = view.label;
    $('#rows-count').textContent = `${n(r.total)} dòng · trang ${r.page + 1}/${Math.max(1, Math.ceil(r.total / 50))}`;
    $('#rows-prev').disabled = r.page <= 0; $('#rows-next').disabled = (r.page + 1) * 50 >= r.total;
    $('#rows').innerHTML = `<tr>${r.cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>` + r.rows.map((x) => `<tr>${r.cols.map((c) => `<td title="${esc(x[c])}">${esc(x[c])}</td>`).join('')}</tr>`).join('');
    $('#s-rows').scrollIntoView({ behavior: 'smooth' });
  } catch (e) { alert(e.message); }
}
let qT; $('#rows-q').oninput = (e) => { clearTimeout(qT); qT = setTimeout(() => { view.q = e.target.value; view.p = 0; loadRows(); }, 300); };
$('#rows-prev').onclick = () => { view.p--; loadRows(); }; $('#rows-next').onclick = () => { view.p++; loadRows(); }; $('#rows-close').onclick = () => { $('#s-rows').hidden = true; };
async function loadServer() {
  $('#srv').innerHTML = '<p class="muted">Đang hỏi máy chủ…</p>';
  try {
    const r = await api('/api/server');
    $('#srv-note').textContent = `· AIGate ${r.version}, hỏi lúc ${when(Date.now())}`;
    const months = r.months.filter((m) => m.wh || m.paste).reverse();
    $('#srv').innerHTML = `<table><thead><tr><th>Tháng</th><th class="num">Đơn Warehouse gửi</th><th class="num">Tiền</th><th class="num">Đơn dán tay</th><th></th></tr></thead><tbody>${months.map((m) => `<tr><td>${m.ym.slice(5)}/${m.ym.slice(0, 4)}</td><td class="num">${n(m.wh)}</td><td class="num">${n(m.net)}</td><td class="num">${n(m.paste)}</td><td>${m.wh ? `<button class="danger" data-del="orders" data-m="${m.ym}">Xóa đơn Warehouse tháng này</button>` : ''}</td></tr>`).join('') || '<tr><td class="muted" colspan="5">Chưa có đơn nào.</td></tr>'}</tbody></table>
      <div class="row"><span>Khách do Warehouse gửi: <b>${n(r.customers.wh)}</b>, khách có thông tin Warehouse: <b>${n(r.customers.withWh)}</b> / ${n(r.customers.all)}</span>${r.customers.withWh ? '<button class="danger" data-del="customers">Xóa khách Warehouse gửi</button>' : ''}</div>
      <div class="row"><span>Công nợ: ${r.debts ? `<b>${n(r.debts.customers)}</b> khách, ${n(r.debts.rows)} chứng từ, gửi lúc ${when(r.debts.at)}` : 'chưa có'}</span>${r.debts ? '<button class="danger" data-del="debts">Xóa công nợ</button>' : ''}${months.some((m) => m.wh) ? '<button class="danger" data-del="orders">Xóa mọi đơn Warehouse gửi</button>' : ''}</div>
      <p class="muted">Trạng thái đơn hủy đang chọn trên AIGate: ${r.cancel.length ? esc(r.cancel.join(', ')) : 'chưa chọn'}. Lần gửi gần nhất: ${r.last ? when(r.last.at) + ' (' + esc(r.last.part || '') + ')' : 'chưa có'}.</p>`;
    document.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
      const what = b.dataset.del, m = b.dataset.m;
      const text = what === 'orders' ? (m ? `mọi đơn Warehouse gửi của tháng ${m.slice(5)}/${m.slice(0, 4)}` : 'MỌI đơn Warehouse gửi lên') : what === 'debts' ? 'bản công nợ trên AIGate (việc Thu nợ sẽ không còn)' : 'khách do Warehouse gửi và người giữ của các khách đó';
      if (!confirm(`Xóa ${text} trên AIGate? Số dán tay không bị xóa. Không hoàn tác được.`)) return;
      if (!m && prompt('Gõ XOA để xác nhận') !== 'XOA') return;
      try { const r2 = await api('/api/server/delete', { what, months: m ? [m] : [] }); alert('Đã xóa: ' + JSON.stringify(r2)); loadServer(); load(); } catch (e) { alert(e.message); }
    }));
  } catch (e) { $('#srv').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
}
$('#b-srv').onclick = loadServer;
load(); setInterval(load, 4000);
