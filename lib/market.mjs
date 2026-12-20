// Giá đối thủ (0.32.0): mỗi ngày máy chủ đọc một lần các trang danh mục CÔNG KHAI của siêu thị điện máy (không đăng nhập),
// tôn trọng robots.txt, đi từng trang một và nghỉ giữa các lượt; tách giá hiện tại, giá gạch, % giảm của từng mã;
// khớp model với mã của Việt Tuấn (bảng tồn + bảng giá) khi khớp được; so với lần thu trước để biết mã nào mới giảm.
// Kết quả hiện thành bảng tin khi nhân viên mở app.
import fs from 'node:fs';
import path from 'node:path';
import { normCode } from './stock.mjs';
import { parseNumber } from './calc.mjs';

export const UA = 'Mozilla/5.0 (compatible; AIGate-GiaDoiThu/1.0; doc gia cong khai mot lan moi ngay)';
export const ROBOT_TOKEN = 'aigate';

export const SITE_NAMES = {
  'dienmaycholon.com': 'Điện Máy Chợ Lớn', 'mediamart.vn': 'MediaMart', 'pico.vn': 'Pico', 'dienmayxanh.com': 'Điện Máy Xanh',
  'thegioididong.com': 'Thế Giới Di Động', 'nguyenkim.com': 'Nguyễn Kim', 'fptshop.com.vn': 'FPT Shop', 'phongvu.vn': 'Phong Vũ',
  'cellphones.com.vn': 'CellphoneS', 'hc.com.vn': 'HC', 'meta.vn': 'Meta.vn', 'hoanghamobile.com': 'Hoàng Hà',
};
export const siteOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
export const siteName = (host) => SITE_NAMES[host] || host;

// Trang mặc định: các trang danh mục đã thử đọc được giá ngày 19–20/12/2026. Điện Máy Xanh / Thế Giới Di Động đổi giá theo
// tỉnh người xem chọn nên không thu (0.39.0). Trang nào chặn hoặc lỗi thì ghi lại rồi bỏ qua.
export const DEFAULT_PAGES = [
  'https://mediamart.vn/tu-lanh', 'https://mediamart.vn/may-giat', 'https://mediamart.vn/tu-dong', 'https://mediamart.vn/dieu-hoa-nhiet-do',
  'https://pico.vn/tu-lanh.c', 'https://pico.vn/may-giat.c', 'https://pico.vn/tu-dong-tu-mat.c', 'https://pico.vn/dieu-hoa.c',
  'https://fptshop.com.vn/may-giat/may-giat-sharp',
  'https://phongvu.vn/c/may-giat-toshiba', 'https://phongvu.vn/c/tu-lanh-toshiba', 'https://phongvu.vn/c/may-giat-electrolux',
  'https://cellphones.com.vn/may-giat/electrolux.html', 'https://cellphones.com.vn/tu-lanh/toshiba.html',
];
// Điện Máy Xanh (0.40.0): web chỉ đổi tỉnh qua hộp "Thông tin đặt hàng" đòi địa chỉ nhận hàng đến số nhà, nên máy chủ
// không chọn tỉnh được; khi quản trị bật, thu giá mặc định trên web (TP.HCM) và ghi rõ trên bảng tin.
export const DMX_PAGES = ['https://www.dienmayxanh.com/may-giat-toshiba', 'https://www.dienmayxanh.com/may-giat-panasonic', 'https://www.dienmayxanh.com/may-giat-electrolux',
  'https://www.dienmayxanh.com/may-giat-sharp', 'https://www.dienmayxanh.com/tu-lanh-toshiba', 'https://www.dienmayxanh.com/tu-dong-sanaky'];
export const DMX_REGION = 'TP.HCM';
export const DEFAULT_BRANDS = ['Toshiba', 'Panasonic', 'Sharp', 'Electrolux', 'Sanaky', 'Pinimax', 'Hitachi', 'Daikin', 'Aufit'];
export const ALL_ROLES = ['owner', 'admin', 'truongbp', 'ketoan', 'banhang', 'user'];
export const DEFAULTS = {
  on: true, hour: 7, deepPct: 20, maxPages: 40, gapSec: 6, pages: DEFAULT_PAGES, brands: DEFAULT_BRANDS,
  viewRoles: ALL_ROLES, popup: true, onlyMine: false, verifyMax: 12, verifyTotal: 70,
  skipSites: ['dienmaycholon.com'], dmx: 'off',
};

// ---------- robots.txt (RFC 9309: gộp các nhóm cùng tên, luật dài nhất thắng, bằng nhau thì cho phép) ----------
export function parseRobots(text) {
  const groups = []; let cur = null, lastWasUa = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim(); if (!line) continue;
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { if (!lastWasUa || !cur) { cur = { agents: [], rules: [], delay: null }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasUa = true; continue; }
    lastWasUa = false; if (!cur) continue;
    if (k === 'allow' || k === 'disallow') cur.rules.push({ allow: k === 'allow', path: v });
    else if (k === 'crawl-delay') { const n = parseFloat(v); if (n >= 0) cur.delay = n; }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a && a !== '*' && ROBOT_TOKEN.includes(a)));
  const pick = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  return { rules: pick.flatMap((g) => g.rules).filter((r) => r.path || r.allow === false), delay: pick.map((g) => g.delay).filter((d) => d !== null)[0] ?? null };
}
function ruleRe(p) {
  const end = p.endsWith('$'); if (end) p = p.slice(0, -1);
  return new RegExp('^' + p.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (end ? '$' : ''));
}
export function robotsAllows(rb, url) {
  if (!rb) return true;
  let u; try { u = new URL(url); } catch { return false; }
  const target = u.pathname + u.search;
  let best = null;
  for (const r of rb.rules) {
    if (!r.path) continue; // "Disallow:" trống = cho phép tất cả
    if (!ruleRe(r.path).test(target)) continue;
    const len = r.path.replace(/[*$]/g, '').length + (r.path.includes('*') ? 0 : 0.5);
    if (!best || len > best.len || (len === best.len && r.allow)) best = { len, allow: r.allow };
  }
  return best ? best.allow : true;
}

// ---------- Tách sản phẩm và giá từ chữ của trang ----------
const PRICE_RE = /(\d{1,3}(?:[.,]\d{3}){1,3})\s*(?:₫|đ|vnđ|vnd)(?![a-zà-ỹ])/gi;
const NOT_PRICE = /(qu[àa]|t[ặa]ng|gi[ảa]m(\s+(ngay|th[êe]m|t[ớo]i|đ[ếe]n|gi[áa]|s[ốo]c))?|thu c[ũu]|l[êe]n đ[ờo]i|tr[ợo] gi[áa]|\s-|^-|tr[ảa] tr[ướơ]+c|tr[ảa] g[óo]p|g[óo]p|\/\s*th[áa]ng|ti[ếe]t ki[ệe]m|ho[àa]n ti[ềe]n|ho[àa]n|t[ốo]i đa|cashback|smember|voucher|phí|ph[íi] l[ắa]p|đến)\s*[:\-]?\s*$/i;
const MODEL_RE = /[A-Za-z0-9][A-Za-z0-9.()\-/]{3,40}/g;
const UNIT_RE = /^\d+(?:[.,]\d+)?(KG|L|LIT|LITS|LIT|BTU|HP|W|KW|INCH|IN|CM|MM|K|M|TR|GB|TB|MAH|V|HZ|PCS|NGAN|CANH|CUA)$/;
export const baseKey = (s) => normCode(String(s || '').replace(/\(.*$/, ''));
export function isModel(tok) {
  const n = normCode(tok);
  if (n.length < 5 || n.length > 30) return false;
  if (!/\d/.test(n) || (n.match(/[A-Z]/g) || []).length < 2) return false;
  if (UNIT_RE.test(n)) return false;
  if (/^(20\d\d)/.test(n) && n.length <= 6) return false;
  return true;
}
const clean = (s) => String(s || '').replace(/\s+/g, ' ').replace(/^[#\-*\s]+/, '').replace(/\[ảnh:\s*/g, '').replace(/\]/g, '').replace(/^(icon\s+)+/i, '').replace(/Trả Chậm 0%\s*\|?\s*Trả trước 0Đ\s*/gi, '').replace(/[\s|•\-–]+$/, '').trim();
const NAME_START = /(Tủ|Máy|Điều hòa|Điều hoà|Dàn|Lò|Bếp|Nồi|Bình|Quạt|Tivi|Smart|Google|TV|Bàn là|Bàn ủi|Robot|Ấm|Nồi chiên)/;

// text: chữ của trang (đã bỏ thẻ). Trả [{model, key, name, price, old, pct}]
export function extractCards(text, { all = false } = {}) {
  const t = String(text || '');
  const ev = [];
  for (const m of t.matchAll(MODEL_RE)) {
    let tok = m[0].replace(/[.\-/]+$/, '');
    // "GR-RF677WI-PGV(22)-XK": giữ cả phần trong ngoặc; bỏ ngoặc thừa ở đầu/cuối
    tok = tok.replace(/^\(+/, '');
    if ((tok.match(/\(/g) || []).length < (tok.match(/\)/g) || []).length) tok = tok.replace(/\)+$/, '');
    if (!isModel(tok)) continue;
    if (/^\d{1,3}([.,]\d{3})+$/.test(tok)) continue;
    ev.push({ type: 'm', at: m.index, tok, key: baseKey(tok), full: normCode(tok) });
  }
  for (const m of t.matchAll(/(?:^|[\s(₫đ])-\s?(\d{1,2})(?:[.,]\d+)?\s?%/g)) ev.push({ type: 'd', at: m.index, n: +m[1] });
  for (const m of t.matchAll(PRICE_RE)) {
    const before = t.slice(Math.max(0, m.index - 28), m.index);
    if (NOT_PRICE.test(before) || /(ch[ỉi]|g[óo]p|tr[ảa] ch[ậa]m)[^\d₫đ]{0,16}$/i.test(before)) continue;
    if (/^\s*\/\s*(th[áa]ng|th\b|tháng)/i.test(t.slice(m.index + m[0].length, m.index + m[0].length + 12))) continue; // tiền góp mỗi tháng
    const n = parseNumber(m[1].replace(/,/g, '.'));
    if (!n || n < 300000 || n > 300000000) continue;
    ev.push({ type: 'p', at: m.index, n });
  }
  ev.sort((a, b) => a.at - b.at);
  const cards = []; let card = null;
  const close = () => {
    if (!card) return;
    let ps = card.prices.slice(0, 4);
    // số tiền giảm ("Giảm 1.800.000đ") = giá gạch − giá bán: không phải giá, bỏ
    ps = ps.filter((x) => !ps.some((a) => a > x && ps.some((b) => b > a && Math.abs(b - a - x) <= 1000)));
    if (ps.length) {
      let price = Math.min(...ps), hi = Math.max(...ps);
      let old = hi > price && hi <= price * 4 ? hi : null;
      let pct = old ? Math.round((1 - price / old) * 100) : null;
      let doubt = false;
      if (card.pcts.length && pct !== null && !card.pcts.some((d) => Math.abs(d - pct) <= 2)) {
        // trang ghi % khác % tính ra: tìm cặp giá khớp đúng % trang ghi
        let best = null;
        for (const a of ps) for (const b of ps) if (b > a) { const q = Math.round((1 - a / b) * 100); const d = card.pcts.find((x) => Math.abs(x - q) <= 1); if (d !== undefined && (!best || b > best.b)) best = { a, b, d }; }
        if (best) { price = best.a; old = best.b; pct = best.d; } else doubt = true;
      } else if (pct !== null) { const d = card.pcts.find((x) => Math.abs(x - pct) <= 2); if (d !== undefined) pct = d; } // ưu tiên % trang ghi
      if (pct !== null && pct >= 60) doubt = true; // giảm quá sâu: thường là đọc nhầm số
      cards.push({ model: card.tok, key: card.full, base: card.key, at: card.at, name: card.name, price, old, pct, ...(doubt ? { doubt: true } : {}) });
    }
    card = null;
  };
  for (const e of ev) {
    if (e.type === 'm') {
      if (card && card.key === e.key) continue; // cùng model nhắc lại trong một thẻ
      close();
      const ls = t.lastIndexOf('\n', e.at) + 1, le = t.indexOf('\n', e.at);
      let line = t.slice(ls, le < 0 ? undefined : le);
      const rel = e.at - ls; let head = line.slice(0, rel + e.tok.length);
      const st = head.search(NAME_START); if (st > 0) head = head.slice(st);
      // tên ngắn quá (chỉ có model) thì lấy dòng trước
      if (clean(head).length < e.tok.length + 6 && ls > 1) { const pls = t.lastIndexOf('\n', ls - 2) + 1; const prev = t.slice(pls, ls - 1); if (prev.length < 140 && NAME_START.test(prev)) head = prev.slice(Math.max(0, prev.search(NAME_START))) + ' ' + head; }
      card = { tok: e.tok, key: e.key, full: e.full, at: e.at, name: clean(head).slice(0, 140), prices: [], pcts: [] };
    } else if (card) {
      if (e.at - card.at > 900) { close(); continue; }
      if (e.type === 'd') card.pcts.push(e.n); else card.prices.push(e.n);
    }
  }
  close();
  if (all) return cards;
  // Một trang có thể nhắc một mã nhiều lần (thẻ + bảng giá cuối trang): giữ giá thấp nhất, ưu tiên dòng có giá gạch
  // (giá đem lên bảng tin vẫn lấy từ trang sản phẩm khi đối chiếu, số này chỉ để chọn mã cần đối chiếu)
  const by = new Map();
  for (const c of cards) {
    const p = by.get(c.key);
    if (!p || c.price < p.price || (c.price === p.price && c.old && !p.old)) by.set(c.key, c);
  }
  return [...by.values()];
}

// ---------- Đối chiếu trang sản phẩm (0.39.0) ----------
// Giá ở trang danh sách chỉ dùng để chọn mã; giá đưa lên bảng tin phải đọc lại ở chính trang sản phẩm của mã đó.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unent = (s) => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (a, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) || 32 : +e.slice(1) || 32) : ENT[e.toLowerCase()] ?? a));
const attrOf = (tag, name) => { const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? unent(m[1] ?? m[2] ?? m[3] ?? '') : ''; };
const tokKeys = (text) => {
  const out = [];
  for (const m of String(text || '').matchAll(MODEL_RE)) { const tok = m[0].replace(/[.\-/]+$/, '').replace(/^\(+/, ''); if (isModel(tok)) out.push(normCode(tok), baseKey(tok)); }
  return out;
};
// Liên kết trang sản phẩm trên trang danh sách: model → địa chỉ (cùng tên miền)
export function productLinks(html, pageUrl) {
  const out = new Map(); let base;
  try { base = new URL(pageUrl); } catch { return out; }
  const hrefs = [];
  for (const m of String(html || '').matchAll(/<a\b([^>]*)>([\s\S]{0,4000}?)<\/a\s*>/gi)) {
    const href = attrOf(m[1], 'href');
    if (!href || /^(#|javascript:|mailto:|tel:)/i.test(href)) continue;
    let u; try { u = new URL(href, base); } catch { continue; }
    if (u.host !== base.host || !/^https?:$/.test(u.protocol) || u.pathname === base.pathname || u.pathname.length < 6) continue;
    u.hash = '';
    const text = m[2].replace(/<img\b[^>]*>/gi, (t) => ' ' + attrOf(t, 'alt') + ' ').replace(/<[^>]+>/g, ' ') + ' ' + attrOf(m[1], 'title');
    const keys = tokKeys(unent(text));
    for (const k of keys) if (!out.has(k)) out.set(k, u.href);
    hrefs.push({ href: u.href, path: normCode(decodeURIComponent(u.pathname)) });
  }
  out.byPath = (key) => { if (!key || key.length < 6) return null; const h = hrefs.find((x) => x.path.includes(key)); return h ? h.href : null; };
  return out;
}
export const linkFor = (links, model) => links.get(normCode(model)) || links.get(baseKey(model)) || links.byPath?.(normCode(model)) || links.byPath?.(baseKey(model)) || null;

// Giá trong JSON-LD (schema.org Product) của trang sản phẩm, nếu có
export function jsonLdPrice(html, model) {
  const want = [normCode(model), baseKey(model)];
  for (const m of String(html || '').matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const stack = [j];
    while (stack.length) {
      const o = stack.pop();
      if (Array.isArray(o)) { stack.push(...o); continue; }
      if (!o || typeof o !== 'object') continue;
      if (o['@graph']) stack.push(o['@graph']);
      const type = [].concat(o['@type'] || []).join(' ');
      if (/Product/i.test(type) && o.offers) {
        const ids = normCode([o.name, o.sku, o.mpn, o.model?.name || o.model].filter(Boolean).join(' '));
        if (!want.some((k) => k && ids.includes(k))) continue;
        const off = [].concat(o.offers)[0] || {};
        const n = parseNumber(String(off.price ?? off.lowPrice ?? '').replace(/,/g, '.'));
        if (n && n >= 300000) return n;
      }
    }
  }
  return null;
}
// Giá ở trang sản phẩm: chữ hiện trên trang trước (thẻ đầu tiên đúng model), JSON-LD khi trang không hiện giá bằng chữ
export function detailPrice(text, html, model) {
  const full = normCode(model), base = baseKey(model);
  const cards = extractCards(text, { all: true }).filter((c) => !c.doubt && (c.key === full || c.base === base));
  const c = cards.find((x) => x.key === full) || cards[0];
  if (c) return { price: c.price, old: c.old, pct: c.pct, from: 'trang' };
  const j = jsonLdPrice(html, model);
  return j ? { price: j, old: null, pct: null, from: 'json-ld' } : null;
}
// Siêu thị đổi giá theo tỉnh người xem chọn: máy chủ không biết anh/chị đang xem tỉnh nào nên không thu
export const REGION_PRICED = ['dienmayxanh.com', 'thegioididong.com', 'bachhoaxanh.com'];

// ---------- Mã của mình ----------
// stockItems: [{code,name}], priceItems: [{code,name,model,lines:[{gia,gia_sau_giam}]}]
export function ourIndex(stockItems = [], priceItems = []) {
  const idx = new Map();
  const put = (k, rec) => { if (k && k.length >= 5 && !idx.has(k)) idx.set(k, rec); };
  const add = (x, price) => {
    const rec = { code: x.code, name: x.name || '', price: price ?? null };
    // tên trong bảng hay viết lệch: "VH - 3699A3", "AW-M1000FV ( MK )", "PNM 119AF" → ghép 1–3 chữ liền nhau
    const words = String(x.name || '').split(/\s+/).filter(Boolean), wins = [];
    for (let i = 0; i < words.length; i++) for (let k = 1; k <= 3 && i + k <= words.length; k++) wins.push(words.slice(i, i + k).join(''));
    const toks = [x.model, x.code, ...(String(x.model || '').split(/\s+/).length > 1 ? [String(x.model).replace(/\s+/g, '')] : []), ...wins].filter(Boolean).filter(isModel);
    for (const t of toks) { put(normCode(t), rec); put(baseKey(t), rec); }
  };
  const priceOf = (x) => { const ns = (x.lines || []).map((l) => parseNumber(l.gia_sau_giam || l.gia)).filter((n) => n && n > 1000); return ns.length ? Math.min(...ns) : null; };
  for (const x of priceItems) add(x, priceOf(x));
  for (const x of stockItems) add(x, null);
  return idx;
}
export function matchOurs(idx, model) {
  if (!idx || !idx.size) return null;
  return idx.get(normCode(model)) || idx.get(baseKey(model)) || null;
}

// ---------- Kho lưu và lượt thu ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export class Market {
  constructor(dir) {
    this.dir = dir; fs.mkdirSync(dir, { recursive: true });
    this.cfgFile = path.join(dir, 'config.json'); this.latestFile = path.join(dir, 'latest.json');
    this.seenFile = path.join(dir, 'seen.json'); this.histFile = path.join(dir, 'history.jsonl');
    this.running = null;
  }
  read(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
  write(f, o) { fs.writeFileSync(f + '.tmp', JSON.stringify(o), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); }
  config() { return { ...DEFAULTS, ...this.read(this.cfgFile, {}) }; }
  saveConfig(patch) {
    const c = { ...this.read(this.cfgFile, {}) };
    if ('on' in patch) c.on = !!patch.on;
    if ('popup' in patch) c.popup = !!patch.popup;
    if ('onlyMine' in patch) c.onlyMine = !!patch.onlyMine;
    if ('dmx' in patch) c.dmx = patch.dmx === 'hcm' ? 'hcm' : 'off';
    if ('skipSites' in patch) c.skipSites = String(Array.isArray(patch.skipSites) ? patch.skipSites.join(',') : patch.skipSites || '').split(/[\s,]+/).map((x) => x.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter((x) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(x)).slice(0, 20);
    if ('hour' in patch) c.hour = Math.max(0, Math.min(23, parseInt(patch.hour, 10) || 0));
    if ('deepPct' in patch) c.deepPct = Math.max(1, Math.min(90, parseInt(patch.deepPct, 10) || 20));
    if ('viewRoles' in patch) c.viewRoles = (Array.isArray(patch.viewRoles) ? patch.viewRoles : []).filter((r) => ALL_ROLES.includes(r));
    if ('brands' in patch) c.brands = String(Array.isArray(patch.brands) ? patch.brands.join(',') : patch.brands || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 40);
    if ('pages' in patch) {
      const list = String(Array.isArray(patch.pages) ? patch.pages.join('\n') : patch.pages || '').split(/\s+/).map((x) => x.trim()).filter(Boolean);
      const ok = [], bad = [];
      for (const x of list) { try { const u = new URL(x); if (u.protocol === 'https:' || u.protocol === 'http:') ok.push(u.href); else bad.push(x); } catch { bad.push(x); } }
      if (bad.length) throw Object.assign(new Error('Địa chỉ không hợp lệ: ' + bad.slice(0, 3).join(', ')), { code: 400 });
      c.pages = [...new Set(ok)].slice(0, 80);
    }
    this.write(this.cfgFile, c); return this.config();
  }
  latest() { return this.read(this.latestFile, null); }
  history(n = 10) { try { return fs.readFileSync(this.histFile, 'utf8').split('\n').filter(Boolean).slice(-n).map((l) => JSON.parse(l)).reverse(); } catch { return []; } }

  // fetchPage(url, {userAgent}) → {ok, text, finalUrl, status, error}; ours: Map từ ourIndex
  async run({ fetchPage, ours, by = 'tự động', now = () => Date.now(), wait = sleep, log = () => {} }) {
    if (this.running) return this.running;
    this.running = this._run({ fetchPage, ours, by, now, wait, log }).finally(() => { this.running = null; });
    return this.running;
  }
  async _run({ fetchPage, ours, by, now, wait, log }) {
    const cfg = this.config(), t0 = now();
    const pages = [...cfg.pages.filter((u) => !REGION_PRICED.includes(siteOf(u)) || cfg.dmx !== 'hcm'), ...(cfg.dmx === 'hcm' ? DMX_PAGES.filter((u) => !cfg.pages.includes(u)) : [])].slice(0, cfg.maxPages);
    const robots = new Map(), lastHit = new Map(), report = [], found = [];
    const brands = cfg.brands.map((b) => b.toLowerCase());
    let lastAny = 0;
    const pace = async (host, delay) => {
      const gap = Math.max(cfg.gapSec, Math.min(30, delay || 0)) * 1000;
      const w = Math.max(0, (lastHit.get(host) || 0) + gap - now(), lastAny + 1500 - now());
      if (w) await wait(w);
      lastHit.set(host, now()); lastAny = now();
    };
    for (const url of pages) {
      const host = (() => { try { return new URL(url).host; } catch { return ''; } })();
      const site = siteOf(url), rep = { url, site, name: siteName(site) };
      report.push(rep);
      if (!host) { rep.error = 'Địa chỉ không hợp lệ'; continue; }
      if ((cfg.skipSites || []).some((d) => site === d || site.endsWith('.' + d))) { rep.error = 'Đã bỏ: siêu thị không cùng địa bàn (quản trị chọn bỏ qua)'; rep.skip = 'site'; continue; }
      const dmxOk = cfg.dmx === 'hcm' && site === 'dienmayxanh.com';
      if (!dmxOk && REGION_PRICED.some((d) => site === d || site.endsWith('.' + d))) { rep.error = 'Đã tắt: trang này đổi giá theo tỉnh người xem chọn, máy chủ không biết anh/chị xem tỉnh nào nên giá dễ lệch'; rep.skip = 'region'; continue; }
      if (!robots.has(host)) {
        await pace(host, 0);
        const r = await fetchPage(`${new URL(url).origin}/robots.txt`, { userAgent: UA, maxChars: 300000 });
        if (r.ok) robots.set(host, parseRobots(r.text));
        else if (r.status === 404 || r.status === 410) robots.set(host, { rules: [], delay: null });
        else robots.set(host, { blocked: true, why: r.error || 'không đọc được robots.txt' });
      }
      const rb = robots.get(host);
      if (rb.blocked) { rep.error = `Bỏ qua: không đọc được robots.txt của trang (${String(rb.why).replace(/\.$/, '')}), chưa rõ luật thì không thu`; rep.skip = 'robots'; continue; }
      if (!robotsAllows(rb, url)) { rep.error = 'Bỏ qua: robots.txt của trang không cho đọc tự động địa chỉ này'; rep.skip = 'robots'; continue; }
      await pace(host, rb.delay);
      const r = await fetchPage(url, { userAgent: UA, maxChars: 600000, maxBytes: 6 * 1024 * 1024, raw: true });
      if (!r.ok) { rep.error = r.error || 'Không đọc được'; if (r.status) rep.status = r.status; continue; }
      if (r.finalUrl && !robotsAllows(rb, r.finalUrl)) { rep.error = 'Bỏ qua: trang chuyển sang địa chỉ robots.txt không cho đọc'; rep.skip = 'robots'; continue; }
      if (r.finalUrl && siteOf(r.finalUrl) !== site) { rep.error = 'Bỏ qua: trang chuyển sang tên miền khác'; continue; }
      const cards = extractCards(r.text);
      const links = productLinks(r.html || '', r.finalUrl || url);
      let n = 0;
      for (const c of cards) {
        const mine = matchOurs(ours, c.model);
        const brandHit = brands.some((b) => c.name.toLowerCase().includes(b));
        if (!mine && !brandHit) continue;
        if (cfg.onlyMine && !mine) continue;
        found.push({ site, siteName: siteName(site) + (dmxOk ? ` (giá ${DMX_REGION})` : ''), ...(dmxOk ? { region: DMX_REGION } : {}), host, listUrl: r.finalUrl || url, link: linkFor(links, c.model), url: r.finalUrl || url, model: c.model, key: c.key, name: c.name, price: c.price, old: c.old, pct: c.pct, ...(c.doubt ? { doubt: true } : {}), ours: mine ? { code: mine.code, name: mine.name, price: mine.price } : null });
        n++;
      }
      rep.ok = true; rep.n = n; rep.cards = cards.length; rep.doubt = cards.filter((c) => c.doubt).length;
      if (!cards.length) rep.note = r.note || 'Đọc được trang nhưng không thấy giá (có thể trang hiện giá bằng JavaScript)';
    }
    // gộp trùng: một trang khác cùng site nhắc lại cùng mã → giữ giá thấp
    const by2 = new Map();
    for (const x of found) { const k = x.site + '|' + x.key; const p = by2.get(k); if (!p || x.price < p.price) by2.set(k, x); }
    const items = [...by2.values()];
    // Đối chiếu: đọc lại giá ở trang sản phẩm của từng mã sẽ lên bảng tin (mã khớp mã mình, mã giảm sâu), xen kẽ các siêu thị
    const want = items.filter((x) => !x.doubt && (x.ours || (x.pct || 0) >= Math.max(5, cfg.deepPct - 5)))
      .sort((a, b) => (!!b.ours - !!a.ours) || ((b.pct || 0) - (a.pct || 0)));
    const perSite = new Map(), queue = [];
    for (const x of want) { const n = perSite.get(x.site) || 0; if (n >= cfg.verifyMax) continue; perSite.set(x.site, n + 1); queue.push(x); }
    const rr = []; const bySite = new Map(); for (const x of queue) { if (!bySite.has(x.site)) bySite.set(x.site, []); bySite.get(x.site).push(x); }
    for (let i = 0; rr.length < queue.length; i++) for (const l of bySite.values()) if (l[i]) rr.push(l[i]);
    const trust = {};
    for (const x of rr.slice(0, cfg.verifyTotal)) {
      const t = (trust[x.site] ||= { name: x.siteName, checked: 0, ok: 0, moved: 0, fail: 0 });
      t.checked++;
      if (!x.link) { x.vfail = 'không thấy link trang sản phẩm'; t.fail++; continue; }
      const rb = robots.get(x.host);
      if (!rb || rb.blocked || !robotsAllows(rb, x.link)) { x.vfail = 'robots.txt không cho đọc trang sản phẩm'; t.fail++; continue; }
      await pace(x.host, rb.delay);
      const r = await fetchPage(x.link, { userAgent: UA, maxChars: 400000, maxBytes: 6 * 1024 * 1024, raw: true });
      if (!r.ok || (r.finalUrl && siteOf(r.finalUrl) !== x.site)) { x.vfail = r.error || 'không mở được trang sản phẩm'; t.fail++; continue; }
      const d = detailPrice(r.text, r.html || '', x.model);
      if (!d) { x.vfail = 'trang sản phẩm không có giá đọc được'; t.fail++; continue; }
      if (Math.abs(d.price - x.price) > x.price * 0.02) { x.listPrice = x.price; t.moved++; }
      x.price = d.price;
      const old = d.old && d.old > d.price ? d.old : x.old && x.old > d.price && x.old <= d.price * 4 ? x.old : null;
      x.old = old; x.pct = old ? (d.old === old && d.pct != null ? d.pct : Math.round((1 - d.price / old) * 100)) : null;
      x.url = r.finalUrl || x.link; x.verified = true; x.vfrom = d.from; t.ok++;
    }
    // Siêu thị không ổn định: đối chiếu từ 4 mã mà dưới một nửa ra giá, hoặc quá nửa số mã lệch giá danh sách → ẩn cả siêu thị
    for (const t of Object.values(trust)) t.unstable = t.checked >= 4 && (t.ok < t.checked / 2 || t.moved > t.ok / 2);
    for (const x of items) if (trust[x.site]?.unstable) x.siteOff = true;
    // so lần trước
    const seen = this.read(this.seenFile, {}), at = now(), firstRun = !Object.keys(seen).length;
    for (const x of items) {
      if (x.doubt || !x.verified || x.siteOff) continue; // chỉ giá đã đối chiếu trang sản phẩm mới làm mốc so lần sau
      const k = x.site + '|' + x.key, s = seen[k];
      if (s) { if (s.price && x.price < s.price * 0.995) x.drop = s.price; if (s.price && x.price > s.price * 1.005) x.rise = s.price; x.firstAt = s.firstAt; }
      else x.firstAt = at;
      x.isNew = !firstRun && (!s || !!x.drop);
      seen[k] = { price: x.price, old: x.old, at, firstAt: x.firstAt, low: Math.min(s?.low ?? x.price, x.price) };
      if (seen[k].low < x.price) x.low30 = seen[k].low;
    }
    for (const [k, s] of Object.entries(seen)) if (at - s.at > 45 * 86400000) delete seen[k];
    const okPages = report.filter((r) => r.ok).length;
    const doc = { id: String(at), at, ms: now() - t0, by, pages: report, items, deepPct: cfg.deepPct, okPages, verifyMode: true, trust, sites: [...new Set(items.filter((x) => x.verified && !x.siteOff).map((x) => x.siteName))] };
    if (okPages || !this.latest()) { this.write(this.seenFile, seen); this.write(this.latestFile, doc); }
    fs.appendFileSync(this.histFile, JSON.stringify({ at, by, ms: doc.ms, pages: report.length, okPages, items: items.length, mine: items.filter((x) => x.ours).length }) + '\n');
    log(`${by}: ${report.length} trang, đọc được ${okPages}, ${items.length} mã (${items.filter((x) => x.ours).length} khớp mã mình), đối chiếu được ${items.filter((x) => x.verified).length} mã trong ${Math.round(doc.ms / 1000)} giây`);
    return doc;
  }
}

// Bảng tin cho một người xem: giảm sâu, mã đối thủ rẻ hơn giá mình (chỉ người được xem giá), mã mới giảm
export function bulletin(doc, { showOurPrice = false, deepPct = 20, limit = 30 } = {}) {
  if (!doc) return null;
  const strip = (x) => {
    const o = { site: x.siteName, url: x.url, model: x.model, name: x.name, price: x.price, old: x.old, pct: x.pct, isNew: !!x.isNew, drop: x.drop || null, mine: x.ours ? { code: x.ours.code } : null };
    if (showOurPrice && x.ours?.price) { o.mine.price = x.ours.price; o.gap = x.ours.price - x.price; }
    return o;
  };
  const all = doc.items || [];
  // mã nghi đọc nhầm (giảm từ 60%, % không khớp trang ghi, rẻ hơn giá mình quá 40%) thì ẩn khỏi bảng tin
  if (!doc.verifyMode) return null; // bản thu trước 0.39.0 chưa đối chiếu trang sản phẩm: không hiện, chờ lần thu mới
  const items = all.filter((x) => x.verified && !x.siteOff && !x.doubt && (x.pct || 0) < 60 && !(x.ours?.price && x.price < x.ours.price * 0.6));
  const deep = items.filter((x) => (x.pct || 0) >= deepPct).sort((a, b) => (b.pct - a.pct) || (!!b.ours - !!a.ours)).slice(0, limit).map(strip);
  const cheaper = showOurPrice ? items.filter((x) => x.ours?.price && x.price < x.ours.price).sort((a, b) => (b.ours.price - b.price) / b.ours.price - (a.ours.price - a.price) / a.ours.price).slice(0, limit).map(strip) : [];
  const fresh = items.filter((x) => x.drop).sort((a, b) => (b.drop - b.price) / b.drop - (a.drop - a.price) / a.drop).slice(0, 15).map(strip);
  return {
    id: doc.id, at: doc.at, deepPct, sites: doc.sites || [], total: items.length, hidden: all.length - items.length, mineCount: items.filter((x) => x.ours).length,
    newCount: items.filter((x) => x.isNew && (x.drop || (x.pct || 0) >= deepPct)).length, deep, cheaper, fresh, showOurPrice,
  };
}
