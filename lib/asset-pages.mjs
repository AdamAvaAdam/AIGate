// Trang in cho mục Tài sản: biên bản bàn giao / thu hồi và tem QR dán máy.
import { qrSvg } from './qr.mjs';
import { TYPES, STATUS, COND, showPhone } from './assets.mjs';
// Cột số serial / IMEI / số thuê bao trên biên bản
const idCell = (x) => [x.serial ? esc(x.serial) : '', x.imei ? 'IMEI ' + esc(x.imei) : '', x.phoneNo ? `Số TB ${esc(showPhone(x.phoneNo))}${x.carrier ? ' · ' + esc(x.carrier) : ''}${x.plan ? `<br><small>Gói ${esc(x.plan)}</small>` : ''}` : ''].filter(Boolean).join('<br>');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BAR = `<div class="bar"><button onclick="window.print()">🖨 In / Lưu PDF</button><span>Trong hộp thoại in, chọn máy in hoặc <b>"Lưu dưới dạng PDF"</b>.</span></div>`;
const BAR_CSS = `.bar{position:sticky;top:0;z-index:2;background:#0f6e56;color:#fff;padding:10px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-family:system-ui,Segoe UI,Arial,sans-serif;font-size:14px}
.bar button{font:inherit;background:#fff;color:#0f6e56;border:none;border-radius:6px;padding:7px 14px;font-weight:600;cursor:pointer}
@media print{.bar{display:none}}`;
export const PRINT_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:";

// Lời cam kết trên biên bản giao: bản người nhận đã đồng ý (lưu trong biên bản), hoặc bản đang dùng nếu họ chưa xác nhận
function pledgeBlock(rec, pledge, when) {
  const p = rec.pledge || (rec.state === 'cho_xac_nhan' || !rec.state ? pledge : null);
  if (!p) return '<p>Bên nhận có trách nhiệm bảo quản, sử dụng tài sản đúng mục đích công việc; báo ngay khi hỏng hoặc mất; hoàn trả khi nghỉ việc, chuyển công tác hoặc khi công ty yêu cầu.</p>';
  const lines = String(p.text).split('\n').filter((l) => l.trim());
  const [head, ...rest] = /^CAM K/i.test(lines[0] || '') ? lines : ['CAM KẾT TRÁCH NHIỆM CỦA BÊN NHẬN', ...lines];
  const ag = rec.pledge ? `<p class="ag">✓ ${esc(rec.user.name || rec.user.u)} đã đọc và đồng ý lời cam kết này (bản số ${rec.pledge.v}) trên AI nội bộ lúc ${when(rec.pledge.at)}</p>` : `<p class="ag no">Bên nhận chưa xác nhận đồng ý lời cam kết trên AI nội bộ</p>`;
  return `<div class="pl"><p><b>${esc(head)}</b></p>${rest.map((l) => `<p>${esc(l)}</p>`).join('')}${ag}</div>`;
}

// Biên bản giao / thu hồi — số đo, danh sách máy, chỗ ký; lời lẽ ngắn
export function handoverHtml(rec, { legalName = 'Công ty TNHH Thương mại Việt Tuấn', pledge = null } = {}) {
  const [y, m, d] = rec.day.split('-');
  const giao = rec.kind === 'giao';
  const title = giao ? 'BIÊN BẢN BÀN GIAO TÀI SẢN' : 'BIÊN BẢN THU HỒI TÀI SẢN';
  const sideA = giao ? { label: 'Bên giao', p: rec.by, org: true } : { label: 'Bên trả', p: rec.user };
  const sideB = giao ? { label: 'Bên nhận', p: rec.user } : { label: 'Bên nhận lại', p: rec.by, org: true };
  const state = rec.state || 'da_xac_nhan';
  const when = (t) => { const d = new Date(t + 7 * 3600000).toISOString(); return `${d.slice(11, 16)} ngày ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`; };
  // Dòng xác nhận điện tử dưới chỗ ký: bên công ty = lúc lập biên bản; bên nhân viên = lúc họ bấm xác nhận trên tài khoản của mình
  const eSign = (side) => {
    if (side.org) return `<small class="es ok">✓ Lập và xác nhận trên AI nội bộ lúc ${when(rec.at)}<br>(tài khoản ${esc(side.p.u)})</small>`;
    if (state === 'cho_ben_kia' && rec.confirm?.forced) return `<small class="es">Không xác nhận được: ${esc(rec.confirm.forced)}</small>`;
    if (state === 'cho_ben_kia' && rec.confirm) return `<small class="es ok">✓ Đã xác nhận trên AI nội bộ lúc ${when(rec.confirm.at)}<br>(tài khoản ${esc(side.p.u)})</small>`;
    if (state === 'da_xac_nhan' && rec.confirm?.forced) return `<small class="es">Không xác nhận được: ${esc(rec.confirm.forced)}</small>`;
    if (state === 'da_xac_nhan' && rec.confirm) return `<small class="es ok">✓ Đã xác nhận trên AI nội bộ lúc ${when(rec.confirm.at)}<br>(tài khoản ${esc(side.p.u)})</small>`;
    if (state === 'tu_choi') return `<small class="es bad">✗ Báo không đúng lúc ${when(rec.reject.at)}</small>`;
    return `<small class="es">Chưa xác nhận trên AI nội bộ</small>`;
  };
  const stamp = state === 'tu_choi' ? `<div class="void">BIÊN BẢN KHÔNG CÓ HIỆU LỰC — ${esc(rec.user.name)} báo không đúng: “${esc(rec.reject.reason)}”</div>`
    : state === 'huy' ? `<div class="void">BIÊN BẢN ĐÃ HỦY${rec.cancel?.reason ? ` — ${esc(rec.cancel.reason)}` : ''}</div>`
    : state === 'cho_ben_kia' ? `<div class="wait">${esc(rec.user.name)} đã xác nhận. Đang chờ biên bản đi kèm ${esc(rec.link)} được xác nhận — chưa có hiệu lực</div>`
    : state === 'cho_xac_nhan' ? `<div class="wait">Đang chờ ${esc(rec.user.name)} xác nhận trên AI nội bộ — chưa có hiệu lực</div>` : '';
  const who = (s) => `<p><b>${s.label}:</b> ${s.org ? esc(legalName) + ' — đại diện: ' : ''}Ông/Bà <b>${esc(s.p.name || s.p.u)}</b>${s.p.dept ? `, bộ phận ${esc(s.p.dept)}` : ''}.</p>`;
  const rows = rec.items.map((x, i) => `<tr><td class="c">${i + 1}</td><td>${esc(x.id)}</td><td>${esc(x.name)}${(() => { const bm = [x.brand, x.model].filter(Boolean).join(' '); const k = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, ''); return bm && !k(x.name).includes(k(x.model || x.brand)) ? `<br><small>${esc(bm)}</small>` : ''; })()}${x.spec ? `<br><small>${esc(x.spec)}</small>` : ''}</td><td>${idCell(x)}</td><td>${esc(rec.condition || (giao ? 'Hoạt động bình thường' : ''))}${x.kem ? `<br><small>${esc(x.kem)}</small>` : ''}</td></tr>`).join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(rec.id)} ${title}</title>
<style>
@page{size:A4;margin:16mm 15mm 16mm 20mm}
*{box-sizing:border-box}
body{font-family:"Times New Roman",Times,serif;font-size:13pt;line-height:1.45;color:#111;margin:0;background:#e9ecea}
.page{background:#fff;max-width:210mm;margin:16px auto;padding:16mm 15mm 16mm 20mm;box-shadow:0 2px 12px rgba(0,0,0,.12)}
.hd{display:grid;grid-template-columns:1fr 1fr;gap:10px;text-align:center;font-size:12pt}
.hd b{display:block}
.hd u{text-decoration:none;border-bottom:1px solid #111;padding-bottom:1px}
h1{font-size:15pt;text-align:center;margin:18px 0 2px}
.no{text-align:center;margin:0 0 14px;font-style:italic}
p{margin:0 0 6px}
table{border-collapse:collapse;width:100%;margin:8px 0 12px;font-size:12pt}
th,td{border:1px solid #555;padding:5px 6px;vertical-align:top;text-align:left}
th{background:#eef2f0}
td.c{text-align:center;width:34px}
small{color:#444}
.sign{display:grid;grid-template-columns:1fr 1fr;text-align:center;margin-top:18px}
.sign i{display:block;font-size:11.5pt}
.sign .sp{height:26mm}
.es{display:block;font-size:9.5pt;color:#555;margin-top:4px;line-height:1.3}
.es.ok{color:#0f6e56}.es.bad{color:#a2421f}
.pl{border:1px solid #555;padding:8px 12px;margin:6px 0 12px;font-size:12pt}
.pl p{margin:0 0 3px}.pl .ag{margin-top:6px;font-family:Arial,sans-serif;font-size:10pt;color:#0f6e56}.pl .ag.no{color:#8a6200}
.void,.wait{border:2px solid #a2421f;color:#a2421f;text-align:center;font-weight:bold;padding:6px 10px;margin:12px 0 0;font-family:Arial,sans-serif;font-size:11pt}
.wait{border-color:#b07d00;color:#8a6200;border-style:dashed}
${BAR_CSS}
@media print{body{background:#fff}.page{box-shadow:none;margin:0;padding:0;max-width:none}}
</style></head><body>${BAR}
<div class="page">
<div class="hd"><div><b>${esc(legalName.toUpperCase())}</b></div><div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><u>Độc lập – Tự do – Hạnh phúc</u></div></div>
${stamp}<h1>${title}</h1>
<p class="no">Số: ${esc(rec.id)}</p>
<p>Hôm nay, ngày ${+d} tháng ${+m} năm ${y}, chúng tôi gồm:</p>
${who(sideA)}${who(sideB)}
<p>Hai bên thống nhất ${giao ? 'bàn giao' : 'thu hồi'} các tài sản sau:</p>
<table><thead><tr><th>STT</th><th>Mã tài sản</th><th>Tên thiết bị</th><th>Số serial / IMEI / số thuê bao</th><th>Tình trạng, kèm theo</th></tr></thead><tbody>${rows}</tbody></table>
${rec.note ? `<p><b>Ghi chú:</b> ${esc(rec.note)}</p>` : ''}
${rec.transfer ? `<p><b>Chuyển máy:</b> từ Ông/Bà ${esc(rec.transfer.from.name || rec.transfer.from.u)} sang Ông/Bà ${esc(rec.transfer.to.name || rec.transfer.to.u)}${rec.transfer.req ? ` theo đề nghị ${esc(rec.transfer.req)}` : ''}. Đi cặp với biên bản ${giao ? 'thu hồi' : 'bàn giao'} số ${esc(rec.link)}; hai biên bản chỉ có hiệu lực khi cả hai bên đã xác nhận.</p>` : ''}
${giao ? pledgeBlock(rec, pledge, when) : rec.transfer ? `<p>Sau thu hồi, tài sản về kho và giao tiếp cho Ông/Bà <b>${esc(rec.transfer.to.name || rec.transfer.to.u)}</b> theo biên bản ${esc(rec.link)}.</p>` : `<p>Sau thu hồi, tài sản chuyển sang trạng thái: <b>${esc(STATUS[rec.after] || '')}</b>.</p>`}
<p>Biên bản lập thành 02 bản, mỗi bên giữ 01 bản.</p>
<div class="sign"><div><b>${sideA.label.toUpperCase()}</b><i>(Ký, ghi rõ họ tên)</i><div class="sp"></div>${esc(sideA.p.name || '')}${eSign(sideA)}</div><div><b>${sideB.label.toUpperCase()}</b><i>(Ký, ghi rõ họ tên)</i><div class="sp"></div>${esc(sideB.p.name || '')}${eSign(sideB)}</div></div>
</div></body></html>`;
}

// Biên bản kiểm kê từng người: máy sổ đang ghi họ giữ (còn / không còn) + tài sản tự khai thêm, cam kết, giờ xác nhận hai bên
export function countHtml(rec, { legalName = 'Công ty TNHH Thương mại Việt Tuấn', round = null, pledge = null } = {}) {
  const when = (t) => { const d = new Date(t + 7 * 3600000).toISOString(); return `${d.slice(11, 16)} ngày ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`; };
  const dayOf = (t) => new Date(t + 7 * 3600000).toISOString().slice(0, 10).split('-');
  const [y, m, d] = dayOf(rec.submit?.at || rec.at);
  const st = rec.state;
  const stamp = st === 'da_duyet' ? ''
    : st === 'cho_duyet' ? `<div class="wait">Nhân viên đã nộp, đang chờ quản trị duyệt — chưa ghi sổ</div>`
    : st === 'cho_xac_nhan' ? `<div class="wait">Quản trị đã sửa, đang chờ ${esc(rec.user.name)} xác nhận lại — chưa ghi sổ</div>`
    : st === 'tra_lai' ? `<div class="void">Quản trị trả lại để sửa: “${esc(rec.returned?.reason || '')}”</div>`
    : st === 'khong_nop' ? `<div class="void">KHÔNG NỘP — đợt kiểm kê đã đóng khi chưa nộp biên bản</div>`
    : st === 'huy' ? `<div class="void">ĐÃ BỎ KHỎI ĐỢT KIỂM KÊ</div>`
    : `<div class="wait">Bản nháp — nhân viên chưa nộp</div>`;
  const dev = (x) => `${esc(x.name)}${[x.brand, x.model].filter(Boolean).length ? `<br><small>${esc([x.brand, x.model].filter(Boolean).join(' '))}</small>` : ''}`;
  const held = rec.held.map((h, i) => `<tr><td class="c">${i + 1}</td><td>${esc(h.id)}</td><td>${dev(h)}</td><td>${idCell(h)}</td><td>${h.ok === true ? 'Còn giữ — ' + esc(COND[h.cond] || '') : h.ok === false ? '<b>Không còn giữ</b>' : '<i>chưa trả lời</i>'}${h.note ? `<br><small>${esc(h.note)}</small>` : ''}</td></tr>`).join('');
  const lines = rec.lines.map((l, i) => `<tr${l.drop ? ' class="dr"' : ''}><td class="c">${i + 1}</td><td>${l.assetId ? esc(l.assetId) : l.link ? esc(l.link) + '<br><small>(gộp mã có sẵn)</small>' : '<small>cấp khi duyệt</small>'}</td><td>${dev(l)}<br><small>${esc(TYPES[l.type] || '')}</small></td><td>${esc(l.serial || '')}</td><td>${esc(COND[l.cond] || '')}${l.acc ? `<br><small>Phụ kiện: ${esc(l.acc)}</small>` : ''}${l.note ? `<br><small>${esc(l.note)}</small>` : ''}${l.drop ? `<br><b>Loại khỏi biên bản:</b> ${esc(l.drop)}` : ''}</td></tr>`).join('');
  const p = rec.submit?.pledge || (['chua_khai', 'nhap', 'tra_lai'].includes(st) ? pledge : null);
  let pl = '';
  if (p) {
    const ls = String(p.text).split('\n').filter((l) => l.trim());
    const [head, ...rest] = /^CAM K/i.test(ls[0] || '') ? ls : ['CAM KẾT TRÁCH NHIỆM', ...ls];
    pl = `<div class="pl"><p><b>${esc(head)}</b></p>${rest.map((l) => `<p>${esc(l)}</p>`).join('')}<p class="ag${rec.submit ? '' : ' no'}">${rec.submit ? `✓ ${esc(rec.user.name || rec.user.u)} đã đọc và đồng ý lời cam kết này (bản số ${rec.submit.pledge.v}) cho toàn bộ tài sản trong biên bản, trên AI nội bộ lúc ${when(rec.submit.pledge.at)}` : 'Người khai chưa nộp nên chưa đồng ý lời cam kết'}</p></div>`;
  }
  const esA = rec.submit ? `<small class="es ok">✓ Nộp${rec.submit.again ? ' (xác nhận lại bản đã sửa)' : ''} trên AI nội bộ lúc ${when(rec.submit.at)}<br>(tài khoản ${esc(rec.user.u)})</small>` : `<small class="es">Chưa nộp trên AI nội bộ</small>`;
  const esB = st === 'da_duyet' ? `<small class="es ok">✓ Duyệt và ghi sổ trên AI nội bộ lúc ${when(rec.approve.at)}${rec.approve.u ? `<br>(tài khoản ${esc(rec.approve.u)})` : ''}</small>` : `<small class="es">Chưa duyệt</small>`;
  const changes = rec.review?.changes?.length ? `<p><b>Quản trị đã sửa so với bản khai:</b></p><ul>${rec.review.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '';
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(rec.id)} BIÊN BẢN KIỂM KÊ TÀI SẢN</title>
<style>
@page{size:A4;margin:16mm 15mm 16mm 20mm}
*{box-sizing:border-box}
body{font-family:"Times New Roman",Times,serif;font-size:13pt;line-height:1.45;color:#111;margin:0;background:#e9ecea}
.page{background:#fff;max-width:210mm;margin:16px auto;padding:16mm 15mm 16mm 20mm;box-shadow:0 2px 12px rgba(0,0,0,.12)}
.hd{display:grid;grid-template-columns:1fr 1fr;gap:10px;text-align:center;font-size:12pt}
.hd b{display:block}
.hd u{text-decoration:none;border-bottom:1px solid #111;padding-bottom:1px}
h1{font-size:15pt;text-align:center;margin:18px 0 2px}
h2{font-size:13pt;margin:14px 0 4px}
.no{text-align:center;margin:0 0 14px;font-style:italic}
p{margin:0 0 6px}
ul{margin:0 0 8px;padding-left:22px}
table{border-collapse:collapse;width:100%;margin:6px 0 10px;font-size:12pt}
th,td{border:1px solid #555;padding:5px 6px;vertical-align:top;text-align:left}
th{background:#eef2f0}
td.c{text-align:center;width:34px}
tr.dr td{color:#777;text-decoration:line-through}tr.dr td b{text-decoration:none}
small{color:#444}
.sign{display:grid;grid-template-columns:1fr 1fr;text-align:center;margin-top:18px}
.sign i{display:block;font-size:11.5pt}
.sign .sp{height:26mm}
.es{display:block;font-size:9.5pt;color:#555;margin-top:4px;line-height:1.3}
.es.ok{color:#0f6e56}
.pl{border:1px solid #555;padding:8px 12px;margin:6px 0 12px;font-size:12pt}
.pl p{margin:0 0 3px}.pl .ag{margin-top:6px;font-family:Arial,sans-serif;font-size:10pt;color:#0f6e56}.pl .ag.no{color:#8a6200}
.void,.wait{border:2px solid #a2421f;color:#a2421f;text-align:center;font-weight:bold;padding:6px 10px;margin:12px 0 0;font-family:Arial,sans-serif;font-size:11pt}
.wait{border-color:#b07d00;color:#8a6200;border-style:dashed}
.muted{color:#555;font-style:italic}
${BAR_CSS}
@media print{body{background:#fff}.page{box-shadow:none;margin:0;padding:0;max-width:none}}
</style></head><body>${BAR}
<div class="page">
<div class="hd"><div><b>${esc(legalName.toUpperCase())}</b></div><div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><u>Độc lập – Tự do – Hạnh phúc</u></div></div>
${stamp}<h1>BIÊN BẢN KIỂM KÊ TÀI SẢN</h1>
<p class="no">Số: ${esc(rec.id)}${round ? ` · ${esc(round.name)}` : ''}</p>
<p>Hôm nay, ngày ${+d} tháng ${+m} năm ${y}, Ông/Bà <b>${esc(rec.user.name || rec.user.u)}</b>${rec.user.dept ? `, bộ phận ${esc(rec.user.dept)}` : ''}, kê khai các tài sản của ${esc(legalName)} hiện đang giữ và sử dụng như sau:</p>
<h2>I. Tài sản đã có trong sổ, đang ghi Ông/Bà ${esc(rec.user.name || rec.user.u)} giữ</h2>
${held ? `<table><thead><tr><th>STT</th><th>Mã tài sản</th><th>Tên thiết bị</th><th>Số serial / IMEI</th><th>Kết quả kiểm kê</th></tr></thead><tbody>${held}</tbody></table>` : '<p class="muted">Không có.</p>'}
<h2>II. Tài sản tự kê khai thêm (chưa có trong sổ)</h2>
${lines ? `<table><thead><tr><th>STT</th><th>Mã tài sản</th><th>Tên / loại</th><th>Serial / IMEI / mã</th><th>Tình trạng</th></tr></thead><tbody>${lines}</tbody></table>` : `<p class="muted">${rec.none ? 'Người khai xác nhận không giữ tài sản nào của công ty.' : 'Không có.'}</p>`}
${changes}
${pl}
<p>Người khai cam đoan đã kê khai đầy đủ, đúng các tài sản của công ty mình đang giữ. Biên bản lập thành 02 bản, mỗi bên giữ 01 bản.</p>
<div class="sign"><div><b>NGƯỜI KÊ KHAI</b><i>(Ký, ghi rõ họ tên)</i><div class="sp"></div>${esc(rec.user.name || '')}${esA}</div><div><b>NGƯỜI KIỂM TRA</b><i>(Ký, ghi rõ họ tên)</i><div class="sp"></div>${esc(rec.approve?.name || '')}${esB}</div></div>
</div></body></html>`;
}

// Tem QR: lưới 3 cột trên giấy A4 (decal 3×8, ~64×34 mm). Quét → mở đúng máy trên AI nội bộ.
export function labelsHtml(items, { base, orgName = 'Việt Tuấn' }) {
  const cells = items.map((x) => {
    const url = `${base}/#ts=${encodeURIComponent(x.id)}`;
    return `<div class="lb"><div class="q">${qrSvg(url, { margin: 2 })}</div><div class="t"><b>${esc(x.id)}</b><span>${esc(x.name)}</span><small>${esc(TYPES[x.type] || '')}${x.phoneNo ? ' · ' + esc(showPhone(x.phoneNo)) : x.serial ? ' · SN ' + esc(x.serial) : ''}</small><em>Tài sản ${esc(orgName)} · quét để xem</em></div></div>`;
  }).join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tem tài sản (${items.length})</title>
<style>
@page{size:A4;margin:12mm 8mm}
*{box-sizing:border-box}
body{margin:0;background:#e9ecea;font-family:Arial,Helvetica,sans-serif}
.sheet{background:#fff;width:194mm;margin:16px auto;padding:0;display:grid;grid-template-columns:repeat(3,64mm);grid-auto-rows:34mm;gap:0 1mm;box-shadow:0 2px 12px rgba(0,0,0,.12)}
.lb{display:flex;align-items:center;gap:2mm;padding:2mm 2.5mm;border:1px dashed #bbb;overflow:hidden;break-inside:avoid}
.q{width:27mm;height:27mm;flex-shrink:0}
.q svg{width:100%;height:100%;display:block}
.t{display:flex;flex-direction:column;min-width:0;line-height:1.2}
.t b{font-size:11pt;letter-spacing:.02em}
.t span{font-size:8.5pt;margin-top:1mm;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.t small{font-size:7pt;color:#444;margin-top:.8mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.t em{font-size:6.5pt;color:#555;margin-top:1mm;font-style:normal}
${BAR_CSS}
@media print{body{background:#fff}.sheet{box-shadow:none;margin:0}.lb{border-color:#eee}}
</style></head><body>${BAR.replace('</span>', ' Khổ giấy A4, tỉ lệ 100% (không "Vừa trang").</span>')}
<div class="sheet">${cells}</div></body></html>`;
}
