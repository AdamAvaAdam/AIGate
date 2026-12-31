// Warehouse giả để thử chương trình trên máy anh (tools/aigate-warehouse): cùng dạng API thật đã đọc ngày 31/12/2026
// (đăng nhập bằng khóa, /paginate với _page, _limit, _orderBy, trả { data, _totalData, _hasNextPage, ... }).
import http from 'node:http';

export function whData(today) {
  const iso = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
  const utc = (n, h = 12) => `${iso(n)}T${String(h).padStart(2, '0')}:00:00.250Z`;
  const products = [
    { id: 1, ProductSku: 'TSRAS10', ModelCode: 'RAS-H10C4KCVG-V', ProductName: 'Điều hòa Toshiba RAS-H10C4KCVG-V', insertLatestAt: utc(-300), updateLatestAt: utc(-300) },
    { id: 2, ProductSku: 'TSGR234', ModelCode: 'GR-RT234WE', ProductName: 'Tủ lạnh Toshiba GR-RT234WE-PMV(52)', insertLatestAt: utc(-300), updateLatestAt: utc(-300) },
    { id: 3, ProductSku: 'TSQUAT', ModelCode: 'F-LSA10', ProductName: 'Quạt Toshiba F-LSA10', insertLatestAt: utc(-300), updateLatestAt: utc(-300) },
  ];
  const customers = [
    { id: 11, CustomerCode: '0321.001', CustomerName: 'Điện Máy Hòa An HY', SalesStaffCode: 'LUONG', RegionCode: 'HY', TierCode: 'A', Status: 1, Phone: '0912345678', AddressFull: 'Văn Lâm, Hưng Yên', TaxCode: '0101', IdCardMember: '001234567890', UpdatedAt: utc(-100), updateLatestAt: utc(-100) },
    { id: 12, CustomerCode: '0321.002', CustomerName: 'Điện Máy Minh Châu HN', SalesStaffCode: 'HUYEN1', Status: 1, Phone: '0987654321', updateLatestAt: utc(-90) },
  ];
  const orders = [], details = [];
  let n = 1000, d = 5000;
  const add = (days, cust, items, st = 4, ins = null, staff = cust === '0321.002' ? 'HUYEN1' : 'LUONG') => {
    const id = n++;
    const total = items.reduce((a, x) => a + x[1] * x[2], 0);
    const at = ins || utc(-days, 13);
    orders.push({ id, DocNoApp: 'APP' + id, AppOrderId: String(800000 + id), OrderRefNo: `SO12/26-${id}`, DocDate: utc(-days), CustomerCode: cust, SalesStaffCode: staff, DeliveryAddress: 'số 1 đường A', ReceiverPhone: '0900000000', Note: 'CCCD 001234567890', TotalGoodsAmount: total, TotalDiscount: 0, TotalAmount: total, temp: JSON.stringify({ DocStatus: st, OrderStatus: 2, ReceiverPhone: '0900000000' }), insertLatestAt: at, updateLatestAt: at, CreatedAt: at });
    items.forEach(([sku, qty, price], i) => details.push({ id: d++, AppOrderId: String(800000 + id), LineOrder: i + 1, ProductCode: sku, WarehouseCode: 'PL', Quantity: qty, UnitPrice: price, IsGift: false, GiftProductCode: i === 0 && sku === 'TSRAS10' ? 'TSQUAT' : null, GiftQuantity: i === 0 && sku === 'TSRAS10' ? 1 : null, insertLatestAt: at, updateLatestAt: at }));
  };
  for (const k of [70, 60, 50, 40, 30, 20, 10]) add(k, '0321.001', [['TSRAS10', 2, 9000000]]);
  for (const k of [60, 45, 30, 15]) add(k, '0321.002', [['TSGR234', 1, 4350000]]);
  add(3, '0321.002', [['TSGR234', 5, 4350000]], 9);
  // công nợ: lượt đầy đủ hôm qua (b1) và lượt nhỏ sáng nay (b2) — KPT-002 đã trả hết ở b2
  const debts = [];
  let q = 1;
  const b1 = utc(-1, 1), b2 = utc(0, 2);
  for (let i = 0; i < 320; i++) debts.push({ id: q++, CustomerCode: `9${String(i).padStart(3, '0')}.000`, DocNo: `KPT-X${i}`, DocDate: utc(-30), DueDate: utc(-5), CloseBal: 1000000, batchTime: b1, insertLatestAt: b1 });
  debts.push({ id: q++, CustomerCode: '0321.001', DocNo: 'KPT-001', DocDate: utc(-40), DueDate: utc(-11), CloseBal: 12500000, batchTime: b1, insertLatestAt: b1 });
  debts.push({ id: q++, CustomerCode: '0321.002', DocNo: 'KPT-002', DocDate: utc(-20), DueDate: utc(-2), CloseBal: 4350000, batchTime: b1, insertLatestAt: b1 });
  debts.push({ id: q++, CustomerCode: '0321.002', DocNo: 'KPT-002', DocDate: utc(-20), DueDate: utc(-2), CloseBal: 0, batchTime: b2, insertLatestAt: b2 });
  // lượt cũ hơn (không được dùng)
  debts.push({ id: q++, CustomerCode: '0321.001', DocNo: 'KPT-OLD', DocDate: utc(-90), DueDate: utc(-60), CloseBal: 99000000, batchTime: utc(-8, 1), insertLatestAt: utc(-8, 1) });
  return { wh_products: products, wh_customers: customers, wh_sales_orders: orders, wh_sales_order_details: details, wh_customer_debt_reports: debts };
}

export function startMock(data, { port = 0, key = 'khoa-warehouse-thu-0123456789' } = {}) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && u.pathname === '/v1/auth/api_key_login') {
      let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch {} if (j.secretKey !== key) return json(401, { message: 'Unauthorized' }); json(201, { token: 'jwt.' + 'x'.repeat(40) }); });
      return;
    }
    if (req.headers.authorization !== 'Bearer jwt.' + 'x'.repeat(40)) return json(401, { message: 'Unauthorized' });
    const m = /^\/v1\/([a-z_]+)\/paginate$/.exec(u.pathname);
    if (req.method !== 'GET' || !m || !data[m[1]]) return json(404, { message: 'Not found' });
    seen.push(m[1] + '?' + u.searchParams.toString());
    const page = +u.searchParams.get('_page') || 1, limit = Math.min(+u.searchParams.get('_limit') || 10, 500);
    const [field, dir] = String(u.searchParams.get('_orderBy') || 'id:desc').split(':');
    const rows = [...data[m[1]]];
    if (field === 'CreatedAt' && m[1] === 'wh_sales_order_details') return json(400, { message: 'Bad Request' });
    rows.sort((a, b) => { const x = a[field] ?? '', y = b[field] ?? ''; return (x < y ? -1 : x > y ? 1 : 0) * (dir === 'desc' ? -1 : 1); });
    const slice = rows.slice((page - 1) * limit, page * limit);
    json(200, { data: slice, _totalData: rows.length, _page: page, _limit: limit, _totalPages: Math.ceil(rows.length / limit), _hasNextPage: page * limit < rows.length, _hasPrevPage: page > 1 });
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r({ srv, port: srv.address().port, seen })));
}
