# AIGate — AI nội bộ Việt Tuấn

Trang hỏi đáp AI nội bộ dùng chung cho mọi bộ phận: mỗi người một tài khoản, gửi file Excel/Word/PDF/ảnh rồi hỏi; AI có thể trả lại file Excel để tải về. Dùng **một** khóa API Claude Console của công ty, có hạn mức theo người/ngày và ngân sách tháng.

## Cài trên máy chủ (root)

```bash
curl -fsSL https://raw.githubusercontent.com/AdamAvaAdam/AIGate/main/install.sh | bash
```

Cuối lệnh in ra **địa chỉ cổng** (dạng `https://<ip>.sslip.io`) và **mã thiết lập**. Mở địa chỉ → nhập mã thiết lập → tạo tài khoản quản trị → Quản trị → dán khóa API → Thử khóa → thêm tài khoản nhân viên.

- Cập nhật bản mới: Quản trị → Hệ thống → **Cập nhật bản mới từ GitHub** (dữ liệu giữ nguyên ở `/var/lib/aigate`). Xem mục **Cập nhật an toàn (0.19.0)**.
- Dùng tên miền riêng: trỏ tên miền về IP máy chủ rồi chạy `curl ... | DOMAIN=ai.tencongty.vn bash`.
- Xem nhật ký: `journalctl -u aigate -f`.

## Dữ liệu
`/var/lib/aigate`: `users.json` (mật khẩu đã băm scrypt), `settings.json` (khóa API mã hóa AES-256-GCM bằng `secret.key`), `convs/` (trò chuyện), `files/` (file tải lên), `out/` (Excel, PDF AI tạo), `usage.jsonl` (chi phí từng lượt), `giaoviec.db` (Giao việc, SQLite, từ 0.46.0).

Sao lưu: xem mục **Sao lưu cuối ngày (0.16.0)** bên dưới; chép tay thì chép cả thư mục `/var/lib/aigate`.

## Chạy thử trên máy
```bash
node server.mjs          # http://127.0.0.1:5200, dữ liệu ở ./data
node test/smoke.mjs      # kiểm thử với AI giả
```
Không cần cài thư viện ngoài (Node.js 20+).

## Tạo ảnh (0.2.0)
Quản trị → Khóa & cài đặt → mục **Tạo ảnh**: dán khóa Gemini (aistudio.google.com) và/hoặc OpenAI, chọn bên vẽ mặc định, số ảnh/người/ngày. Mỗi tài khoản đặt riêng được "Ảnh/ngày" (trống = mặc định, 0 = tắt). Claude tự gọi công cụ vẽ khi người dùng nhờ tạo ảnh, hoặc khi tick "🖼 Tạo ảnh".
Kiểm thử: `node test/images.mjs`.

## Tài sản công ty (0.10.0)
Mục **Tài sản** ở thanh bên: sổ máy tính, laptop, máy in, điện thoại… của công ty.
- **Hai bên xác nhận (0.10.1):** biên bản cấp phát / thu hồi chỉ có hiệu lực khi nhân viên bấm xác nhận trên tài khoản của họ (giao: "đã nhận đủ và chịu trách nhiệm"; thu: "đã trả đủ, tình trạng đúng"). Chưa xác nhận: máy "Chờ xác nhận", không lập biên bản khác được. Nhân viên bấm "Không đúng" kèm lý do → biên bản không hiệu lực, máy về như trước, quản trị được báo. Quản trị hủy được biên bản lập nhầm. Người đã khóa TK thì thu hồi có hiệu lực ngay. Biên bản in ghi giờ xác nhận điện tử của hai bên, vẫn ký giấy.
- Quản trị: thêm từng máy hoặc **Nhập từ Excel** (tải file mẫu, xem trước rồi mới nhập; một dòng lỗi thì không nhập dòng nào), **Cấp phát / Thu hồi** → tự lập biên bản (số BG-/TH-năm-số) để in ký, **In tem QR** (A4, 3×8 tem), **Xuất Excel**.
- Mỗi máy có mã `VT-<loại>-0001` (LT laptop, PC máy tính bàn, MH màn hình, MI máy in, DT điện thoại, MB máy tính bảng, TB thiết bị mạng, SI sim số, KH khác). Quét tem bằng điện thoại → đăng nhập → mở thẳng máy đó.
- Quyền (Quản trị → Tài khoản → cột "Quyền tài sản"): nhân viên xem máy mình giữ; trưởng bộ phận xem máy của bộ phận; kế toán xem tất cả kèm giá mua. Người khác quét tem chỉ thấy tên máy, ai đang giữ.
- Khóa tài khoản người nghỉ việc mà còn giữ máy → báo ngay và hiện dải "Cần thu hồi" ở mục Tài sản.
- AI trả lời "máy em đang giữ còn bảo hành không" bằng công cụ `tra_tai_san` (chỉ đọc, theo đúng quyền, không lộ giá).
- Dữ liệu: `/var/lib/aigate/assets/assets.json`. Kiểm thử: `node test/assets.mjs`; an toàn thông tin giữa các tài khoản: `node test/privacy.mjs`.

## Phân quyền (0.12.0)
Mỗi tài khoản một vai trò (Quản trị → Tài khoản → cột "Vai trò"; bấm "Các vai trò được làm gì" để xem bảng):
- **Quản trị cao nhất** (một người, người tạo cổng): mọi thứ — khóa API, chi phí, gửi email, hệ thống, trò chuyện và ghi nhớ riêng của mọi người, cấp/gỡ quản trị.
- **Quản trị**: tài khoản nhân viên, tài sản, duyệt kiến thức toàn công ty, xem số liệu của nhân viên. Không thấy khóa API, chi phí, hạn mức tiền, trò chuyện; không sửa quản trị khác.
- **Trưởng bộ phận** (phải có Bộ phận): duyệt kiến thức bộ phận mình (nút "Duyệt kiến thức"), xem tài sản và sổ số liệu (không xem ghi nhớ riêng) của nhân viên cùng bộ phận.
- **Kế toán**: toàn bộ tài sản kèm giá, xuất Excel, hạn mức ghi nhớ dòng "Kế toán".
- **Nhân viên**: dữ liệu của mình.
Lên bản này: quản trị tạo sớm nhất tự thành Quản trị cao nhất; "quyền tài sản" cũ tự thành vai trò. Kiểm thử: `node test/roles.mjs`; giao diện tài sản bằng trình duyệt thật: `node test/ui-assets.mjs`.

## Quên mật khẩu (0.12.2)
- Quản trị cao nhất đăng nhập bằng tên đăng nhập hoặc "Email quản trị cao nhất" (Quản trị → Hệ thống). Quên mật khẩu: gõ tên hoặc email → link đặt lại (30 phút, 1 lần) gửi về email đó.
- Mọi tài khoản khác quên mật khẩu: không gửi link cho họ; thư báo (họ tên, tên đăng nhập, bộ phận) gửi về email quản trị cao nhất để gọi hỗ trợ và đặt lại ở Quản trị → Tài khoản.
- Gửi thư bằng Gmail (mật khẩu ứng dụng) hoặc email doanh nghiệp (Google Workspace, Microsoft 365, Mắt Bão, PA…: điền máy chủ SMTP + cổng; hỗ trợ AUTH PLAIN và LOGIN) ở Quản trị → Hệ thống. Kiểm thử: `node test/forgot.mjs`, `node test/mail.mjs`.

## Tên miền riêng (0.13.0)
1. Ở trang quản lý tên miền (Mắt Bão…) thêm bản ghi A trỏ về IP máy chủ (vd tên `ai` → `ai.tenmien.vn`).
2. Quản trị → Hệ thống → "Tên miền riêng" → nhập tên miền → "Kiểm tra và dùng tên miền này". Máy chủ kiểm tra DNS đã trỏ đúng, lưu vào `domain.txt`, chạy lại bộ cài để Caddy lấy chứng chỉ HTTPS. Địa chỉ sslip cũ vẫn dùng được. Kiểm thử: `node test/domain.mjs`.

## Bộ phận, Trưởng phòng, xóa tài khoản (0.14.0)
- Cột **Bộ phận** (phòng ban) là ô chọn, danh sách sửa ở Hệ thống → "Danh sách bộ phận". Bộ phận đang có trên tài khoản luôn hiện dù đã bỏ khỏi danh sách.
- Vai trò `truongbp` hiện là **Trưởng phòng <bộ phận>** (vd Bộ phận Bán hàng + Trưởng phòng = Trưởng phòng Bán hàng). "Kế toán (xem giá tài sản)" là quyền, không phải phòng ban.
- **Xóa tài khoản** (chỉ quản trị cao nhất): không xóa người còn giữ thiết bị; người bị xóa bị đăng xuất; trò chuyện, file, báo cáo, sổ số liệu chuyển vào `archive/<tên>.<mã>/` (không cất mật khẩu băm), xem lại ở "Tài khoản đã xóa"; tên đăng nhập dùng lại được. Kiểm thử: `node test/userdel.mjs`, `node test/ui-users.mjs`.

## Trưởng phòng xem thêm phòng khác (0.15.0)
- Trưởng phòng xem sổ số liệu và tài sản của nhân viên phòng mình (theo cột Bộ phận), cộng các phòng tick ở "Xem thêm phòng khác…" dưới ô vai trò (trường `manages`). Ví dụ kế toán trưởng xem thêm Kho; trưởng phòng Bán hàng xem nhân viên Bán hàng.
- Không xem quản trị, không xem ghi nhớ riêng, không sửa. Duyệt kiến thức vẫn chỉ phòng của mình. Kiểm thử: `node test/heads.mjs`.
- Vai trò **Nhân viên bán hàng** (`banhang`, 0.15.1): quyền như Nhân viên; chọn vai trò này khi chưa có Bộ phận thì Bộ phận tự là Bán hàng.

## Sao lưu cuối ngày về laptop (0.16.0)
- Quản trị → Hệ thống → **Sao lưu cuối ngày về laptop** (chỉ quản trị cao nhất): đặt mật khẩu sao lưu (≥ 12 ký tự), giờ (mặc định 22h, giờ Việt Nam), số bản giữ trên máy chủ (mặc định 3, tối đa 14), tick **Bật**, Lưu. "Sao lưu ngay" để thử.
- Mỗi ngày sau giờ hẹn máy chủ nén cả `/var/lib/aigate` (trừ chính thư mục `backups/`) thành `backups/aigate-YYYY-MM-DD-HHmm.aigbk`, **mã hóa AES-256-GCM bằng khóa suy từ mật khẩu sao lưu** (scrypt). Máy chủ không giữ mật khẩu dạng chữ. Ổ còn ít chỗ thì bỏ bớt bản cũ, vẫn thiếu thì dừng và ghi lỗi, không làm đầy ổ.
- Laptop Windows: bấm **Tải bộ cài cho laptop** → tệp `cai-sao-luu-aigate.ps1` (có mã tải riêng; tạo bộ cài mới thì mã cũ hết hiệu lực) → trên laptop chuột phải → Run with PowerShell. Bộ cài cất mã tải bằng DPAPI vào `Tài liệu\SaoLuuAIGate`, tạo việc "Sao luu AIGate" chạy mỗi ngày lúc giờ hẹn + 45 phút (máy tắt thì chạy khi mở lại), tải bản laptop chưa có, kiểm tra SHA-256, giữ 14 bản, ghi `nhat-ky.txt`, rồi tự xóa tệp cài.
- Laptop tải bằng `GET /api/backup/list` và `/api/backup/file/<tên>` với `Authorization: Bearer <mã tải>`; sai mã 5 lần thì khóa IP 5 phút. Máy chủ chỉ lưu băm SHA-256 của mã tải.
- Khôi phục (trên máy có Node, vd máy chủ mới): `node tools/restore.mjs aigate-....aigbk thu-muc-trong` → nhập mật khẩu sao lưu → `systemctl stop aigate`, chép nội dung vào `/var/lib/aigate`, `chown -R aigate:aigate /var/lib/aigate`, `systemctl start aigate`.
- Kiểm thử: `node test/backup.mjs`.

## Sửa lỗi tạo ảnh khi bật Phân tích kỹ (0.16.0)
Sonnet 5.5 (và Opus 5.5) không cho ép gọi một công cụ (`tool_choice` "tool"), nên bật "Phân tích kỹ" rồi bấm "Tạo ảnh" bị lỗi 400. Nay với các model đó chỉ dặn AI gọi `tao_anh` bằng lời; model lạ mà API vẫn từ chối thì tự gọi lại không ép. Kiểm thử: `node test/images.mjs`.

## Tự chọn mô hình theo độ khó (0.17.0)
- Mọi câu hỏi mặc định dùng **mô hình thường** (Claude Haiku 5.5). Câu khó tự lên **mô hình kỹ** (Claude Sonnet 5.5) cho mọi người, không cần bật "Phân tích kỹ". Câu rất khó lên **mô hình rất kỹ** (vd `claude-opus-5-5`) chỉ khi quản trị điền ô này; để trống thì dùng mô hình kỹ.
- Cách nhận câu khó (`lib/route.mjs`): xã giao, câu ngắn không có dấu hiệu việc khó, tạo ảnh → mô hình thường ngay. Từ 3 tệp, câu trên 2.500 ký tự, hoặc từ 3 dấu hiệu việc khó (phân tích, so sánh, kế hoạch, hợp đồng, thuế, công thức Excel…) → mô hình kỹ ngay. Còn lại mô hình thường chấm nhanh 1/2/3 (khoảng 1đ, ghi sổ là "chấm độ khó"). Hỏi tiếp trong cuộc trò chuyện đang trả lời kỹ thì giữ mô hình đó.
- Giữ chi phí: ngân sách tháng đã dùng trên 90%, hoặc người hỏi đã dùng trên 80% hạn mức chu kỳ, thì không tự lên mô hình kỹ. Tắt hẳn ở Quản trị → Cài đặt → "Tự lên mô hình kỹ khi câu khó". Nút "Phân tích kỹ" vẫn dành cho người được bật.
- Sổ chi phí ghi mô hình, bậc và lý do chọn từng câu; trang Chi phí có dòng "Theo mô hình" và số câu khó mỗi người.
- Kiểm thử: `node test/route.mjs`.

## Bộ phận & vai trò, phân quyền theo nhóm (0.33.0)
- Quản trị → thẻ **Bộ phận & vai trò** (quản trị và quản trị cao nhất). Ba mục: **Bộ phận**, **Vai trò**, **Từng người**. Vừa màn hình điện thoại (cột tên bộ phận đứng yên khi cuộn ngang).
- **Cách gộp quyền:** quyền của một người = quyền của vai trò + quyền của bộ phận (chỉ cộng thêm). Bật riêng / Tắt riêng ở từng người thì **quyền riêng thắng**. Quản trị và quản trị cao nhất luôn có mọi quyền; bảng tích không cấp được quyền quản trị.
- Quyền tích được: **Xem bảng giá** (chỉ quản trị cao nhất đổi, như trước), **Xem giá đối thủ**, **Phân tích kỹ**, **Tạo ảnh** (số ảnh/ngày vẫn theo cài đặt chung hoặc ô Ảnh/ngày), **Tìm hiểu sâu**. Tài sản, sổ số liệu, duyệt kiến thức vẫn theo **quyền nền** của vai trò (Nhân viên / Trưởng phòng / Kế toán) như trước.
- **Bộ phận:** thêm, đổi tên, xóa (chỉ khi không còn ai), tích quyền cho cả phòng, bấm tên để xem ai trong phòng. Đổi tên kéo theo tài khoản, phòng "xem thêm" của trưởng phòng, quyền bộ phận, tài sản, kiến thức của phòng, ghi nhớ chung của phòng, dòng nhóm ghi nhớ và hạn mức ghi nhớ. Danh sách vẫn lưu ở `settings.json` (`departments`), ô sửa danh sách ở Khóa & cài đặt được thay bằng thẻ này.
- **Vai trò:** 4 vai trò có sẵn (Nhân viên, Nhân viên bán hàng, Kế toán, Trưởng phòng) đổi được quyền, không xóa được. Vai trò tự tạo (vd Thủ kho, PG, Kỹ thuật) có tên và quyền nền; tài khoản giữ `role` = quyền nền, `roleId` = vai trò tự tạo nên mọi chỗ cũ chạy như trước. Không xóa vai trò còn người. Ô vai trò ở thẻ Tài khoản có cả vai trò tự tạo.
- **Từng người:** tìm, lọc theo bộ phận, xem quyền cuối cùng và quyền đến từ đâu (vai trò, bộ phận, bật/tắt riêng), đổi bộ phận / vai trò / quyền riêng; tick nhiều người để chuyển bộ phận hoặc vai trò một lần. Cột "Phân tích kỹ" ở thẻ Tài khoản thành ô chọn Theo nhóm / Bật riêng / Tắt riêng.
- **Lên bản này (chuyển dữ liệu tự động, chạy một lần khi máy chủ bật):** vai trò nào đang được xem giá (thẻ Hàng tồn) và xem giá đối thủ (thẻ Giá đối thủ) thì vẫn được; ai đang bật "Phân tích kỹ" thành **bật riêng**; ai đang để 0 ảnh/ngày thành **tắt riêng tạo ảnh**; Tạo ảnh và Tìm hiểu sâu bật cho mọi vai trò như trước. Không ai mất hay tự có thêm quyền. Ô chọn vai trò ở thẻ Hàng tồn / Giá đối thủ nay chỉ hiện và có nút sang thẻ mới (đường dẫn cũ vẫn nhận và ghi vào quyền vai trò).
- Dữ liệu: `/var/lib/aigate/org.json` (`builtin`: quyền vai trò có sẵn, `roles`: vai trò tự tạo, `depts`: quyền bộ phận); quyền riêng ở `users.json` (`perms`). Đường dẫn: `GET|POST /api/admin/org` (`act`: dept-add, dept-rename, dept-del, dept-perms, role-add, role-edit, role-del); gán người dùng `/api/admin/users` và `/api/admin/users/bulk` (`role` nhận id vai trò tự tạo, `perms: {deep: true|false|null}`).
- Về bản cũ: ô `allowDeep` vẫn được ghi theo quyền thật nên Phân tích kỹ giữ đúng; vai trò tự tạo về bản cũ thành quyền nền của nó.
- Kiểm thử: `node test/org.mjs`.

## Bảng tin giá đối thủ (0.32.0)
- Mỗi sáng (mặc định 7 giờ, giờ Việt Nam) máy chủ đọc **một lần** các trang danh mục công khai của siêu thị điện máy, không đăng nhập. Mỗi trang: đọc `robots.txt` trước (không đọc được hoặc trang cấm thì bỏ, không lách), tải từng trang một, nghỉ ít nhất 6 giây giữa hai lượt cùng trang (hoặc theo `Crawl-delay`), tối đa 40 trang mỗi lượt, nhận diện là `AIGate-GiaDoiThu/1.0`.
- Danh sách mặc định (đã thử đọc được giá ngày 19/12/2026): Điện Máy Chợ Lớn, MediaMart, Pico, FPT Shop, Phong Vũ, CellphoneS; Điện Máy Xanh đã tắt từ 0.39.0 vì giá đổi theo tỉnh. HC hiện giá bằng JavaScript nên không đọc được; Nguyễn Kim chưa đọc được `robots.txt`. Sửa danh sách ở Quản trị → **Giá đối thủ**.
- Từ chữ của trang tách tên, model, giá bán, giá gạch, % giảm (bỏ tiền quà tặng, trả góp mỗi tháng, mã ẩn giá). Giữ mã cùng hãng mình bán (danh sách hãng sửa được) hoặc mã khớp model với bảng giá / bảng tồn của mình (ghép cả tên viết lệch như "VH - 3699A3"). So với lần thu trước: mã giảm thêm ghi "Mới giảm thêm".
- **Bảng tin**: có bản thu mới thì tự hiện một lần khi mở app (máy nhớ đã xem), sau đó mở ở thanh phải → **Giá đối thủ** (chấm đỏ khi có mã mới). Ba mục: Giảm sâu (từ ngưỡng %, mặc định 20%), **Rẻ hơn giá mình** (chỉ người được xem bảng giá thấy, kèm số chênh), Mới giảm thêm. Bấm một dòng mở trang siêu thị để kiểm tra lại.
- **Ô giá đối thủ trên gợi ý (0.32.1)**: màn hình bắt đầu cuộc trò chuyện mới có một ô vàng nằm trên các gợi ý trước khi hỏi: giờ thu, số mã giảm sâu / rẻ hơn giá mình / mới giảm thêm, 3 mã đầu (người được xem giá thấy mã rẻ hơn giá mình trước). Bấm vào mở bảng tin. Chấm đỏ khi có bản thu chưa xem. Bảng tin tắt hoặc chưa có mã thì ô không hiện.
- **Địa bàn (0.40.0)**: bỏ Điện Máy Chợ Lớn (miền Nam, không cùng địa bàn) khỏi danh sách mặc định và thêm ô "Bỏ qua các siêu thị" (mặc định dienmaycholon.com). Điện Máy Xanh chỉ đổi tỉnh khi khai địa chỉ nhận hàng đến số nhà trong hộp "Thông tin đặt hàng", nên máy chủ không thu được giá theo từng tỉnh; quản trị có thể bật Điện Máy Xanh với giá mặc định trên web (TP.HCM), bảng tin ghi "Điện Máy Xanh (giá TP.HCM)". Bật thêm 6 trang danh mục + tối đa 12 trang sản phẩm, khoảng 2 phút mỗi sáng.
- **Đối chiếu trang sản phẩm (0.39.0)**: giá ở trang danh sách chỉ dùng để chọn mã. Mỗi mã sắp lên bảng tin (mã khớp mã mình, mã giảm gần ngưỡng) được mở lại đúng trang sản phẩm của nó (lấy link trong trang danh sách: chữ/ảnh của thẻ chứa model, hoặc đường dẫn chứa model), đọc giá ngay dưới tên sản phẩm (JSON-LD khi trang không hiện giá bằng chữ); giá bảng tin là giá trang sản phẩm, link bảng tin mở thẳng trang đó. Mã không đối chiếu được thì ẩn. Mỗi siêu thị tối đa 12 mã, cả lượt tối đa 70, xen kẽ siêu thị, vẫn theo robots.txt và nghỉ giữa các lượt. Siêu thị đối chiếu từ 4 mã mà dưới một nửa ra giá, hoặc quá nửa số mã lệch trang danh sách, thì tạm tắt cả siêu thị trong lượt đó. Màu/phiên bản khác nhau (vd …(MK) và …(KK)) không còn gộp làm một. Điện Máy Xanh / Thế Giới Di Động đổi giá theo tỉnh người xem chọn nên đã tắt hẳn. Bản thu trước 0.39.0 không hiện nữa: cập nhật xong bấm **Thu ngay**. Quản trị → Giá đối thủ có bảng độ tin cậy từng siêu thị và danh sách mã bị ẩn / lệch kèm link.
- **Sửa đọc nhầm giá (0.33.1)**: FPT Shop ghi "Giảm 1.800.000đ" ngay sau giá; bản cũ lấy số tiền giảm đó làm giá bán (ra 1.800.000đ, -73%). Nay bỏ mọi số đứng sau chữ Giảm / Tiết kiệm / Thu cũ / Lên đời, bỏ số bằng đúng giá gạch trừ giá bán, ưu tiên cặp giá khớp % trang ghi, tên không còn lẫn "[ảnh: ". Chốt chặn: mã giảm từ 60%, % tính ra không khớp % trang ghi, hoặc rẻ hơn giá mình quá 40% thì coi là nghi đọc sai: ẩn khỏi bảng tin (kể cả dữ liệu đã thu trước khi cập nhật), không lấy làm mốc so lần sau, bảng kết quả quản trị ghi số mã đã ẩn từng trang.
- Quản trị (quản trị và quản trị cao nhất): bật/tắt, giờ thu, ngưỡng %, tự hiện hay không, chỉ lấy mã khớp, hãng, danh sách trang, **ai được xem** theo vai trò, **Thu ngay**, bảng kết quả từng trang (đọc được bao nhiêu mã, trang nào bị robots.txt chặn, lỗi gì).
- Dữ liệu: `/var/lib/aigate/market/` (`config.json`, `latest.json`, `seen.json` giá lần trước 45 ngày, `history.jsonl`). Đường dẫn: `GET /api/market` (bảng tin theo quyền), `GET|POST /api/admin/market`, `POST /api/admin/market/run`. Lượt tự động đầu tiên chạy khi máy chủ đã bật được 10 phút và đã qua giờ hẹn.
- Kiểm thử: `node test/market.mjs`.

## Chấm công (0.54.0)
Quản trị cao nhất chấm công ngay trên AIGate, mỗi nhân viên trong danh sách xem dòng của mình.
- **Chọn người:** Quản trị → Người dùng → Chấm công → "Người được chấm công và cài đặt": tick người mình chấm, bấm Lưu danh sách. Người không tick không thấy mục Chấm công. Có ô "Nghỉ phép (P) được tính công" (mặc định tắt).
- **Chấm mỗi ngày:** chọn ngày, mỗi người bấm ✓ (đủ), ½ (nửa ngày), P (nghỉ phép) hoặc 0 (nghỉ không phép); bấm lại nút đang chọn để bỏ. Ô Đi muộn, Về sớm ghi số phút (tối đa 600), ô Ghi chú ghi lý do. Bấm hoặc rời ô là lưu ngay. Nút "Cả nhóm đi làm" điền ✓ cho người chưa chấm. Từ 0.54.2 ngày đủ hiện dấu tích ✓ xanh lá, ½ vàng, P xanh dương, 0 đỏ (máy vẫn lưu mã X cho ngày đủ, số đã chấm giữ nguyên).
- **Bảng tháng:** công, đủ, ½, P, 0, suất ăn, số lần và tổng phút đi muộn, về sớm. Suất ăn tính theo công: ngày đủ là 1 suất, nửa ngày và nghỉ không có suất. Đi muộn, về sớm chỉ cộng để xem, không tự trừ công. Bấm một ô để mở ngày đó.
- **Nhân viên:** khung Công cụ → Chấm công: lịch cả tháng (hiện ngay khi quản trị chấm), tổng công, ngày nghỉ, đi muộn, về sớm, ghi chú. Không thấy suất ăn và không thấy người khác. Bấm một ngày → Báo sai, phải ghi lý do ít nhất 10 chữ; mỗi ngày một báo đang chờ.
- **Báo sai:** hiện số trên mục Chấm công của quản trị. "Mở ngày này" để sửa, rồi "Đã sửa" hoặc "Giữ nguyên" kèm lời nhắn; nhân viên thấy kết quả.
- Chỉ quản trị cao nhất vào được (quản trị khác, trưởng phòng không xem). Mỗi lần sửa ghi lịch sử (3.000 lần gần nhất).
- Dữ liệu: `/var/lib/aigate/chamcong/chamcong.json`. Mã: `lib/chamcong.mjs`. Kiểm thử: `node test/chamcong.mjs`.

## Tự chuyển sang mô hình mạnh hơn khi làm không nổi (0.56.0)

- Câu đang làm bằng mô hình kỹ (Sonnet) chuyển sang mô hình mạnh hơn (mặc định `claude-opus-5-6`, Opus mới nhất, cùng giá Opus 5.5: 4/20 USD mỗi triệu token vào/ra) khi: lệnh chạy mã lỗi 3 lần liền; AI tự xin qua công cụ `nho_mo_hinh_manh` (tự kiểm thấy số lệch chưa tìm ra vì sao, thử 2 cách vẫn lỗi, không chắc đúng ý); AI trả lời rỗng; câu trước trong cuộc bị 👎 hoặc người dùng nhắn "sai", "chưa đúng", "nhầm"… (chỉ câu ngay sau).
- Chuyển giữa chừng: máy chạy mã và file trung gian trong `/tmp` giữ nguyên, không làm lại từ đầu. Trần tiền một câu vẫn giữ; không chuyển khi đang giữ ngân sách (trên 80% hạn mức / 90% ngân sách tháng) hay khi Tìm hiểu sâu.
- Quản trị → Cài đặt: bật/tắt, đổi tên mô hình. Nhật ký lỗi ghi dòng `chuyen_opus` kèm lý do; câu trả lời lưu `esc`.

## Việc nặng chạy nhiều bước, file lớn tới 200 MB (0.55.0)

- **Không còn cắt cứng 10 phút:** trước đây một lượt gọi AI quá 10 phút là báo "AI trả lời quá lâu" và mất hết phần đã làm. Nay chỉ dừng khi máy chủ AI im lặng quá 3 phút (đổi bằng biến `CLAUDE_IDLE_MS`), trần 20 phút một lượt (`CLAUDE_HARD_MS`). Bị dừng thì tự chạy lại một lần; lại dừng thì AI viết câu trả lời từ phần đã làm và hẹn người dùng nhắn "làm tiếp", không hiện lỗi đỏ.
- **Chia nhiều bước ngắn như ChatGPT:** lời dặn bảo AI chạy từng lệnh khoảng 1 phút, giữ kết quả trung gian trong `/tmp`. Câu có chạy mã được làm tới 45 phút; chặn chính là tiền của câu (Quản trị → Cài đặt → trần một câu).
- **Giữ máy chạy mã theo cuộc trò chuyện:** câu sau hoặc "làm tiếp" dùng lại đúng máy cũ (máy chủ AI giữ tới 30 ngày), file trung gian còn nguyên. Máy cũ hết hạn thì tự dùng máy mới.
- **File Excel/CSV lớn:** khi bật "Chạy mã trên file", file Excel/CSV được gửi tới 200 MB (Quản trị → Cài đặt, 15–500 MB). File trên 15 MB không đọc trên máy chủ AIGate (tránh hết bộ nhớ VPS), chỉ gửi cho máy chạy mã; AI tự chuyển sang CSV một lần rồi tính bằng pandas. File lớn không vào bản sao lưu và tự xóa sau 7 ngày (`BIG_KEEP_DAYS`). Tắt chạy mã thì giới hạn vẫn 15 MB.
- **Sửa nút tải file kết quả:** 0.53 dặn AI lưu file ở `/tmp/outputs` nên có lúc file không về. Nay AI lưu vào `$OUTPUT_DIR` ngay trong cùng lệnh.
- Tải file lớn trên mạng chậm: máy chủ chờ nhận tới 20 phút (`REQUEST_TIMEOUT_MS`).
- **0.55.1:** luồng trả lời mở đầu bằng một dòng đệm 2 KB để các dòng trạng thái ngắn tới điện thoại ngay, không bị giữ lại. Bộ cài mới: Caddy không nén luồng trả lời, nhận file tới 520 MB (trước là 64 MB), chờ máy chủ tới 30 phút. Phần Caddy cần bấm "Cài lại hạ tầng cổng AI" ở Quản trị → Hệ thống một lần. Đoạn "# …" AI chép nhầm vào đầu câu trả lời được bỏ.

## Làm việc với file như Claude/ChatGPT (0.53.0)
- Câu trong cuộc trò chuyện có file Excel/CSV (và bật chạy mã) tự dùng mô hình kỹ, trừ khi ngân sách tháng trên 90% hoặc người hỏi đã dùng trên 80% hạn mức.
- Lời dặn AI: làm xong hẳn trong một lượt và tự kiểm lại (số dòng, tổng khớp file gốc); gửi file kết quả cũ kèm dữ liệu mới và nói "làm giống…" thì file cũ là MẪU (đúng sheet, cột, cách tính), không đem hai file ra so; câu hai nghĩa thì hỏi lại một câu ngắn.
- File do mã tạo ra trong hộp chạy mã (Excel nhiều sheet, CSV, PDF, ảnh…) được tải về (tối đa 6 file, 25 MB/file) và gắn nút tải dưới câu trả lời, nên AI không phải gõ lại bảng dài.
Kiểm thử: `node test/v053.mjs`.

## Đối chiếu hai bảng, chạy mã trên file, báo rõ khi thiếu dữ liệu (0.52.0)
Trước đây bảng trên 200 dòng chỉ đưa AI 120 dòng đầu và 10 dòng cuối, công cụ tinh_bang chỉ tính từng sheet, nên AI không kiểm được giá từng dòng giữa sheet bán hàng và sheet chương trình.
- **doi_chieu:** máy chủ ghép hai bảng (hai sheet một file, hoặc hai file) theo cột khóa (mã vật tư, có thể thêm mức giá) trên toàn bộ dòng; trả số dòng khớp, lệch (kèm chênh lệch), chỉ có ở một bên, khóa lặp; danh sách theo trang 100 dòng, có số dòng Excel.
- **xem_dong:** đọc dòng thật ở bất kỳ đâu trong bảng (có lọc, chọn cột), theo trang 100 dòng.
- **Chạy mã trên file** (Quản trị → Khóa & cài đặt → "Chạy mã trên file Excel/CSV", mặc định Bật): file Excel/CSV của cuộc trò chuyện được gửi lên kho file của máy chủ AI (tự xóa sau 7 ngày) và gắn vào hộp chạy mã, AI viết Python (pandas) đọc trọn file như khi gửi file cho Claude/ChatGPT. Mô hình không hỗ trợ thì tự bỏ, vẫn trả lời bằng các công cụ khác. Chạy thử với AI giả (ANTHROPIC_URL) thì phải khai thêm ANTHROPIC_FILES_URL, không thì chạy mã tắt.
- **Báo rõ khi thiếu:** kết quả công cụ quá dài được rút gọn có CANH_BAO thay vì cắt ngầm; tinh_bang báo khi chỉ hiện 200 nhóm; hỏi sheet không có thì báo tên các sheet; lời dặn AI nói rõ đã xem bao nhiêu dòng khi chưa đọc đủ.
Kiểm thử: `node test/v052.mjs`.

## Tổng quan > Giao việc (0.51.0)

- Thẻ mới **Giao việc** cạnh Tổng quan trong Quản trị: chọn ngày (hôm nay hoặc ngày trước), xem cả đội: đã gọi trên số việc giao và phần trăm, có đơn, hẹn lấy, không nghe, chưa cần, số người đã mở việc.
- Mỗi người một dòng: thanh tiến độ, từng kết quả, giờ cuộc đầu và cuộc cuối, số khách đang giữ; người chưa mở việc ghi rõ. Từ 17h (và các ngày đã qua) ai gọi chưa tới một nửa việc thì tô đỏ. Bấm vào một người để mở danh sách việc của người đó trong ngày đã chọn.
- Sửa cách đếm: việc chuyển từ hôm trước mang theo kết quả cũ, giờ chỉ đếm kết quả ghi trong chính ngày đó (cả ở bảng Hôm nay từng người).

## Tự nhận cột khi bảng xếp khác thứ tự (0.50.2)

- Bravo có máy xếp cột bảng khách hàng khác thứ tự và không chép dòng tiêu đề. Khi bảng không theo mẫu 26 cột, máy tự nhận cột theo nội dung: cột Phân hàng (Loại 1/2/3, Ko mua, Tổng hợp, Bán buôn…), cột NVKD (tên nhân viên đã có trong AIGate, hoặc một tên người lặp lại ở hầu hết các dòng), cột Email làm mốc cho Điện thoại, Đối tác, ĐT đối tác ngay sau nó, cột Địa chỉ là cột chữ dài đầu tiên, Tỉnh và Huyện ngay sau Phân hàng.
- Xem trước ghi rõ đã lấy cột nào và hiện 5 dòng đầu để anh soát. Không nhận ra đủ ba cột Phân hàng, NVKD, Email thì báo lỗi và không lưu.

## Dán danh sách an toàn hơn và Hoàn tác (0.50.1)

- Bảng dán không có dòng tiêu đề thì đọc theo mẫu 26 cột của bảng khách hàng Warehouse. Nếu cột NVKD hoặc Phân hàng không đúng chỗ (bảng thiếu hay thừa cột) thì báo lỗi và không lưu; anh chép cả dòng tiêu đề của bảng thì máy đọc theo tên cột.
- Cột NVKD chỉ nhận tên người (không số, không @, không dấu phẩy); giá trị khác bỏ qua và có cảnh báo. Mỗi lần dán nối tối đa 3 tên NVKD với tài khoản.
- Xem trước hiện 5 dòng đầu (Mã, Tên, Nhóm, Phân hàng, NVKD, Điện thoại) để anh nhìn đã đúng cột chưa.
- Mỗi lần dán lưu ảnh chụp trước đó (`undo` trong cấu hình bán hàng, mỗi người một lần gần nhất). Nút **Hoàn tác** cạnh tên người vừa dán đưa danh mục khách, người giữ khách và tên NVKD về như trước lần dán, có ghi lịch sử. Lần dán làm bằng 0.50.0 (chưa có ảnh chụp) thì dựng lại từ dấu vết: bỏ các cột đã đọc vào của lần dán đó, bỏ tên NVKD không phải tên người, người giữ khách về như trước lần dán, đơn hàng nhận lại khách theo tên.

## Danh sách khách theo từng nhân viên (0.50.0)

- Quản trị → Giao việc → **Copy danh sách khách**: chọn nhân viên, dán bảng khách hàng của người đó chép từ Warehouse (Tên, Mã, Nhóm mẹ, Phân hàng, Tỉnh, Huyện, Địa chỉ, … NVKD, Điện thoại, Đối tác, Điện thoại đối tác; có hoặc không dòng tiêu đề), xem trước rồi lưu.
- Danh sách là gốc: khách trong danh sách về người đó. Dán lại cho một người thì thay cả danh sách cũ (khách không còn trong lần dán thì bỏ giữ). Sau ngày dán, đơn hàng của ai thì khách về người đó (có lịch sử); đơn cũ không kéo khách về.
- Chỉ lưu tên, mã, nhóm, phân hàng, tỉnh, huyện, địa chỉ, người liên hệ và số điện thoại. Không lưu mã số thuế, CCCD, ngày cấp, nơi cấp, email, tên pháp nhân, nợ cố định. Bỏ các dòng Khách lẻ.
- Khách trong danh sách mà 6 tháng nay chưa lấy hàng (kể cả phân hàng "Ko mua") vẫn được giao gọi, xếp sau khách đến nhịp, mỗi nhà cách ít nhất 14 ngày.
- Việc hôm nay và thẻ khách hiện người liên hệ và số điện thoại bấm gọi được.

## Câu có file: tới 140 bước, đọc thêm nhiều loại file (0.49.0)
- Anh yêu cầu ngày 31/12/2026: "file gì cũng cân tất", nâng hẳn số bước. Câu có file đính kèm (bất kỳ loại nào) được tới **140 bước** công cụ (tính, tra, đọc); câu không file 12 bước. Đổi ở Quản trị → Cài đặt (8–140).
- AI tự dừng sớm khi xong việc. Ba chốt chặn, chạm cái nào trước thì AI dừng tính và tổng hợp câu trả lời từ phần đã làm (nói rõ phần chưa kịp làm, nhân viên bảo "làm tiếp" là chạy tiếp): **thời gian** (mặc định 10 phút), **tiền của câu** chạm 85% phần hạn mức còn lại của người hỏi trong chu kỳ, hoặc **trần một câu** (mặc định 50.000đ, áp cả người không giới hạn), hoặc ngân sách tháng còn lại.
- Chuỗi công cụ dài đọc lại kết quả các bước trước từ bộ nhớ đệm (rẻ khoảng 10 lần) thay vì tính tiền đầy đủ mỗi bước.
- Ước tính với mô hình kỹ và 3 file cỡ vừa: khoảng 5.000đ cho bước đầu (đọc file), sau đó 400–900đ mỗi bước; mỗi bước 5–15 giây. 14 bước khoảng 11.000đ, 40 bước khoảng 27.000đ. Với hạn mức 20.000đ/5 giờ, một câu của nhân viên dừng ở khoảng bước 20–30.
- File đọc thêm: **Excel đời cũ .xls** (Bravo hay xuất; có cả tinh_bang tính trên toàn bộ bảng), **Word đời cũ .doc**, **PowerPoint .pptx**, **RTF**, **trang web .html**, **.xml**, **.log**. File có mật khẩu, .ppt đời cũ hoặc file hỏng thì báo rõ cách làm (lưu lại thành .xlsx/.docx/.pptx hoặc PDF). Bộ đọc viết bằng Node thuần (`lib/cfb.mjs`, `lib/xls.mjs`, `lib/olddocs.mjs`), không cài gì thêm lên máy chủ.
- Sổ chi phí ghi thêm số bước (`steps`) và lý do dừng (`wrap`: buoc / tien / gio) để theo dõi.
- Kiểm thử: `node test/v049.mjs`.

## Không còn câu trả lời rỗng "(AI không trả lời)" (0.47.2)
- Nguyên nhân chính: câu khó kèm nhiều file (vd so bảng giá với file kiểm tra CT28) làm AI gọi công cụ tính (tinh_bang, tinh_toan) liên tục. Bản cũ cho tối đa 8 bước; tới bước cuối AI vẫn đang gọi công cụ thì dừng luôn và chưa có chữ nào, nên hiện "(AI không trả lời)". Nhật ký lỗi cũng không ghi gì.
- Nay: tới bước cuối thì AIGate chạy nốt các phép tính rồi bảo AI không gọi thêm công cụ và viết câu trả lời từ kết quả đã có, nói rõ phần đã kiểm và phần chưa kịp kiểm. Câu có file Excel/CSV được 14 bước thay vì 8.
- AI trả về rỗng vì lý do khác thì tự nhắc viết lại một lần. Vẫn rỗng thì hiện lý do và cách làm (chia nhỏ yêu cầu, gửi lại, bộ lọc an toàn từ chối, kết nối bị ngắt), không còn dòng trống. Luồng trả lời bị ngắt giữa chừng thì tự thử lại một lần.
- Mỗi lần như vậy ghi một dòng `tra_loi_rong` (mô hình, lý do, số bước, công cụ cuối, số file; không chép nội dung câu hỏi) vào nhật ký lỗi, xem ở Quản trị → Hệ thống.
- Kiểm thử: `node test/v0472.mjs`.

## Nút Việc hôm nay ở đầu khung chat (0.47.1)
- Anh chọn kiểu 2 ngày 30/12/2026: nút xanh ở góc trên khung chat, cạnh nút Công cụ, luôn thấy khi đang trò chuyện. Nhân viên thấy "Việc hôm nay 12/50" (đã gọi trên tổng), chấm đỏ là số khách hẹn lấy hôm nay; gọi xong hết thì nút chuyển màu xanh lá. Quản trị không giữ khách thì thấy "Giao việc" (cả nhóm), chấm đỏ là số người chưa mở, bấm mở Quản trị → Giao việc. Trên điện thoại nút gọn lại còn biểu tượng và số. Số tự cập nhật 5 phút một lần và khi quay về từ Việc hôm nay. Nút trong khung Công cụ vẫn giữ.

## Gợi ý gọi hàng theo nhịp, thời tiết, mùa vụ (0.47.0)
Quy tắc anh chốt ngày 30/12/2026 (`lib/calltasks.mjs`):
- **Đầu danh sách:** khách hẹn lấy đã đến ngày, khách hôm trước chưa gọi xong.
- **Chính là nhịp lấy hàng.** Một *lần lấy* gộp các đơn cách ngày bắt đầu lần đó dưới 3 ngày (đại lý lên nhiều đơn sát nhau). Nhịp = số ngày ở giữa trong các khoảng cách giữa hai lần lấy, cần ít nhất 3 lần lấy và 30 ngày số liệu, không dưới 3 ngày. Khách qua 80% nhịp mới vào danh sách; điểm 80 đến 400 theo số lần quá nhịp.
- **Cộng thêm:** thời tiết 5 ngày tới ở tỉnh của khách hợp mặt hàng khách hay lấy (+30; nắng nóng, rét, mưa theo câu gợi ý mặt hàng ở Quản trị → Vùng & thời tiết), tỉnh của khách đang hoặc sắp vào mùa thu hoạch theo lịch mùa vụ (+20), đang giảm mua (+15).
- **Không vào điểm:** số lần lấy và tiền mua, chỉ dùng xếp khi bằng điểm. Chương trình khuyến mãi chưa dùng.
- **Khách chưa đủ 3 lần lấy:** chỉ gọi khi đã 30 ngày chưa lấy, điểm luôn dưới 80 nên đứng sau mọi khách đến nhịp. Vừa có đơn 2 ngày, báo ngừng bán thì bỏ; vừa báo chưa cần thì 3 ngày chưa gọi lại.
- **Tỉnh của khách:** theo chữ cuối tên (HY, TH, NA, QN…, đã đối chiếu với tọa độ danh sách khách thật); không có thì lấy tỉnh có tỉnh lỵ gần tọa độ nhất. AIGate tự thu thời tiết thêm cho tỉnh của các khách đang có người giữ.
- **Câu gợi ý:** số ngày chưa nhập, nhịp, 2 mặt hàng hay lấy, câu giảm mua, câu thời tiết (khi hợp hàng khách lấy), câu mùa vụ. Dòng riêng in đậm: **Mời lấy:** tối đa 2 mặt hàng hay lấy mà 14 ngày nay chưa lấy, hàng hợp thời tiết lên trước.
- **Dải trên khung chat chính** (trên ô thời tiết): nhân viên thấy "Việc hôm nay: 50 khách cần gọi, đã gọi 12, có 3 khách hẹn lấy hôm nay"; quản trị, trưởng bộ phận thấy "Hôm nay 3 người: đã gọi 40 trên 150 khách, 1 người chưa mở". API `GET /api/calls/brief`. Kiểm thử: `node test/v047.mjs`.

## Sửa nút Giao khách (0.46.1)
- Quản trị → Giao việc → Khách hàng: nút **Giao khách đã tick**, kéo thả khách vào tên người, ô tìm tên/mã và ô lọc loại khách bị sót hàm từ bản 0.45.0 nên bấm không có tác dụng; nay chạy lại. Thêm `test/wiring.mjs` kiểm tra mọi nút ở mục Giao việc đều có hàm bấm.

## Giao việc lưu bằng SQLite (0.46.0)
- Dữ liệu Giao việc (đơn hàng dán tay, danh sách khách, nối tên nhân viên, người giữ khách và lịch sử, việc gọi và kết quả) nằm trong **một file SQLite** `/var/lib/aigate/giaoviec.db` trên chính máy chủ. Không cài thêm máy chủ cơ sở dữ liệu hay gói npm nào: AIGate gắn kèm thư viện SQLite dựng bằng WebAssembly (`lib/vendor/node-sqlite3-wasm`, MIT, SQLite 3.55.0), chạy với mọi bản Node.js từ 20, nút Cập nhật kéo về là chạy. Mỗi lần ghi là một giao dịch (nhật ký rollback, `synchronous=FULL`); Node chạy một tiến trình nên nhiều người ghi kết quả gọi cùng lúc được xếp lần lượt, không đè nhau.
- **Lần đầu chạy 0.46.0** AIGate tự chép dữ liệu file JSON của 0.45.0 (`sales/`, `calls/`) sang SQLite trong một giao dịch, ghi vào nhật ký số đơn, khách, ngày việc đã chép. File cũ giữ nguyên làm bản dự phòng (có tệp `DA_CHUYEN_SANG_SQLITE.txt`), AIGate không đọc nữa.
- Nếu đã chuyển sang SQLite mà về sau không mở được `giaoviec.db`, mục Giao việc tạm khóa và báo lỗi, không quay về file JSON cũ (số đã cũ). Chỉ khi chưa từng có `giaoviec.db` mà không mở được SQLite thì mới lưu bằng file JSON như 0.45.0. Quản trị → Giao việc ghi rõ đang lưu kiểu nào.
- **Sao lưu:** trước khi đóng gói, AIGate chụp SQLite đang chạy ra `giaoviec-saoluu.db` (cách chụp an toàn khi đang ghi) và chỉ đóng gói bản chụp. **Khôi phục:** giải nén bản sao lưu vào `/var/lib/aigate`; khi khởi động thấy chỉ có `giaoviec-saoluu.db` thì tự chép thành `giaoviec.db`.
- Mã: `lib/gvstore.mjs` (hai cách lưu cùng một bộ hàm, chép dữ liệu cũ sang), `lib/sqlite.mjs` (mở thư viện gắn kèm). Kiểm thử: `node test/v046.mjs` (chép dữ liệu, 30 người ghi cùng lúc, sao lưu, khôi phục); `GV_STORE=sqlite node test/sales.mjs`, `GV_STORE=sqlite node test/calltasks.mjs`.

## Giao việc gọi hàng hằng ngày (0.45.0)
Mỗi nhân viên mở **Việc hôm nay** (thanh trái) thấy khoảng 50 đại lý cần gọi, xếp từ nhà dễ lấy hàng nhất xuống, tính từ số bán hàng quản trị dán vào. Thu nợ chưa làm (chưa lấy được số công nợ).
- **Dán số (Quản trị → Giao việc):** Izi chặn API Warehouse từ 30/12/2026, nên quản trị chép bảng *Báo cáo bán hàng* trên Warehouse (từ dòng Ngày đến dòng Tổng cộng) rồi dán vào. Bấm Xem trước: số đơn, số máy, tiền, có khớp dòng Tổng cộng không, sẽ thay bao nhiêu đơn cũ; bấm Lưu mới ghi. Dán chồng ngày không nhân đôi: mỗi mã đơn lấy bản dán mới nhất thay bản cũ (đơn sửa số lượng tự cập nhật). Đơn đã lưu của các ngày vừa dán mà lần này không có thì xem trước liệt kê ra, anh tick *Xóa các đơn này* mới xóa (đơn hủy hoặc chép thiếu). Không lưu ghi chú đầu đơn (có CCCD, số điện thoại), bỏ đơn chuyển kho nội bộ; hàng tặng, dàn nóng tính số máy, không tính tiền.
- **Danh sách khách:** dán một lần cả danh sách khách từ Warehouse (Mã điểm, Tên điểm, Địa chỉ, Kinh độ, Vĩ độ); dán lại thì cập nhật theo mã. Tỉnh lấy theo chữ viết tắt cuối tên (HN, HY, TN…). Báo cáo bán hàng chỉ có tên khách nên AIGate khớp tên với danh sách (bỏ chữ chung chung như Điện máy, Điện lạnh, TH); tên không khớp thành *khách mới từ đơn hàng, chưa có mã*, quản trị bấm *Gắn mã* để nối vào mã có sẵn.
- **Nối tên nhân viên:** báo cáo chỉ có tên người lên đơn, quản trị nối một lần với tài khoản AIGate.
- **Người giữ khách đi theo đơn:** người lên đơn mới nhất là người giữ; đảo tuyến (đơn mới của khách do người khác lên) thì tự đổi. Khách chưa có đơn thì quản trị lọc (tên, mã, tỉnh, người giữ, có đơn hay chưa, mới từ đơn hàng), tick rồi chọn người, hoặc kéo thả vào tên người; giao tay thì giữ đến khi có đơn ngày sau đó của người khác. Mọi lần đổi người giữ ghi vào *Lịch sử đổi người giữ khách* (lúc nào, từ ai sang ai, vì sao).
- **Xếp việc:** quá nhịp lấy hàng của chính nhà đó (nhịp = khoảng cách giữa các lần lấy, lấy số ở giữa; ít lịch sử thì ghi chưa đủ dữ liệu), lấy đều, doanh số 6 tháng, đang giảm mua. Bỏ nhà vừa có đơn 2 ngày, nhà báo ngừng bán; nhà vừa báo Chưa cần thì xuống dưới 3 ngày. Mỗi dòng có câu gợi ý kiểu Zalo AI: đã bao nhiêu ngày không nhập, thường bao lâu lấy một lần, hay lấy mã gì, mời lấy mã gì (không mời mã vừa lấy 14 ngày).
- **Ghi kết quả:** chọn kết quả (Có đơn, Hẹn lấy kèm ngày và mã, Đã báo giá, Chưa cần kèm lý do, Không nghe, Ngừng bán, Chuyển người) và ghi khách nói gì (ít nhất một câu, "ok" không được). Có note thì dòng gạch đi. Không nghe lần đầu thì gọi lại một lần. Hẹn lấy quay lại đầu danh sách đúng ngày hẹn; việc chưa xong sang hôm sau trên cùng thẻ. Note ghi luôn vào Sổ tay khách. Khách có đơn trong số dán thêm trong ngày thì tự ghi Đã có đơn và gạch.
- **Thẻ khách:** 6 tháng theo tháng, mã hay lấy, mã các nhà cùng danh sách đang lấy mà nhà này chưa lấy, các lần gọi trước, Sổ tay khách, tin Zalo soạn sẵn (xưng NPP Hương Anh, gọi Quý Đối Tác) có nút Chép. **Lọc theo sản phẩm:** gõ mã, nhóm hoặc hãng ra các nhà hay lấy, nhà quá nhịp được đánh dấu.
- **Quản trị xem:** bảng từng người hôm nay (giao, đã gọi, xong, có đơn, hẹn lấy, không nghe, chưa cần), chỉ tiêu riêng từng người (5–150), bấm xem từng dòng và note. Trưởng phòng xem việc người trong phòng mình.
- Mã: `lib/sales.mjs` (đọc báo cáo dán, lưu `sales/orders-YYYY-MM.json`, `sales/config.json`), `lib/calltasks.mjs` (chấm điểm, dựng việc, kết quả; lưu `calls/<người>/<ngày>.json`, `calls/<người>/log.json`). Kiểm thử: `node test/sales.mjs`, `node test/calltasks.mjs`, `node test/v045.mjs`.

## Tạo file PDF có nút tải (0.44.0)
Cứ khi nào kết quả cần là file PDF, AI làm ra file và tin trả lời có nút **⬇ Tải tên-file.pdf** (như file Excel).
- **Tạo PDF mới:** công văn, báo giá, báo cáo; hoặc dịch / sửa / tóm tắt một PDF đã gửi rồi xuất lại PDF. AI viết khối ` ```pdf Tên file ` (Markdown), máy chủ dựng file A4: tiếng Việt đủ dấu, tiêu đề, mục, gạch đầu dòng, chữ đậm/nghiêng, bảng kẻ khung (dòng tiêu đề lặp lại khi sang trang), số trang ở chân. Sửa nội dung thì AI làm lại thành file mới, trình bày gọn nhưng không giống hệt bản gốc.
- **Xử lý PDF đã gửi, giữ nguyên trang gốc** (công cụ `xu_ly_pdf`): gộp nhiều file, tách / lấy vài trang, bỏ trang, xoay, đổi thứ tự, gom ảnh JPG/PNG (ảnh chụp điện thoại tự xoay đúng chiều) thành PDF. Ghép được cả file PDF AI vừa tạo trong cùng cuộc trò chuyện.
- Chưa làm được: sửa chữ ngay trên trang gốc mà giữ y hệt trình bày, ký tên / đóng dấu, mở PDF có mật khẩu (AI sẽ nói rõ).
- Không cần thư viện ngoài, không cài thêm gì lên máy chủ, không tốn thêm tiền AI (file dựng trên máy chủ). Phông nhúng: Liberation Serif (kiểu Times New Roman, giấy phép SIL OFL, thư mục `fonts/`), chỉ giữ các chữ đã dùng nên file nhẹ (báo cáo 2 trang ~50 KB).
- Mã: `lib/pdf.mjs` (dựng PDF, ảnh → trang), `lib/ttf.mjs` (đọc và cắt bớt phông), `lib/pdfedit.mjs` (đọc PDF có sẵn: xref thường, xref dạng luồng, object stream, tự dò lại khi xref hỏng). File lưu ở `out/<người dùng>/<id>.pdf`.
- Kiểm thử: `node test/v044.mjs` (máy có `pdftotext` thì kiểm cả chữ tiếng Việt và thứ tự trang).

## Giao diện kính kiểu liquid glass (0.43.0)

- Toàn bộ app chuyển sang kiểu kính trong như kính và nước: nền là lớp màu loang xanh Hương Anh, xanh ngọc, chút vàng và vài đốm sáng; thanh trái, thanh phải, đầu khung chat, ô gõ, câu trả lời của AI, thẻ gợi ý, các ô giá đối thủ/thời tiết/khuyến mãi, trang Quản trị và hộp thoại thành tấm kính mỏng bo tròn, viền sáng hai phía như mép kính. Thanh trái giữ kính xanh đậm của logo; cuộc trò chuyện đang mở là viên kính sáng (thay kiểu tab khoét nối liền của 0.30.0). Nút gửi tròn như giọt nước.
- Toàn bộ nằm trong `public/glass.css`, chỉ có tác dụng khi `<html>` có class `glass` (đặt sẵn trong `index.html`). Bỏ class đó là về đúng giao diện 0.42.1, không đổi chức năng, nút, id hay API nào.
- Chữ trên kính có quầng mờ (nền sáng quầng trắng, nền tối quầng đen) để đọc rõ. Nền sáng/tối vẫn theo cài đặt máy; trang Quản trị vẫn có nút **Nền tối** riêng, mỗi chế độ có lớp màu loang riêng.
- Nhẹ máy: chỉ các mảng lớn (thanh trái, thanh phải, đầu khung chat, ô gõ, đầu trang Quản trị, hộp thoại) làm mờ nền phía sau; thẻ nhỏ chỉ trong mờ. Nền loang là một lớp cố định, không vẽ lại khi cuộn. Điện thoại (≤820px) làm mờ nhẹ hơn (8px), hai ngăn kéo là tấm kính cách mép 10px.
- Dự phòng: trình duyệt không hỗ trợ `backdrop-filter` thì kính đặc lại gần như trắng (nền tối: gần như đen) để chữ luôn rõ; máy bật "giảm độ trong suốt" cũng vậy và tắt làm mờ. Ô/cột dính khi cuộn (bảng Sổ số liệu, chân biên bản kiểm kê, thanh chọn tài sản) dùng nền đặc.
- Kiểm thử: `node test/v043.mjs` (kiểm tĩnh tệp CSS/HTML/máy chủ).

## Quản trị gom 5 nhóm, nút quay lại cố định (0.42.0, sửa 0.42.1)

- 0.42.1: ở 0.42.0 nút quay lại đứng đè lên nút nhóm Tổng quan khi cuộn. Giờ cả khung đầu trang (nút quay lại, 5 nhóm, mục con) cố định ở trên cùng màn hình; nút quay lại có chỗ riêng ở đầu hàng trên cùng; phần dưới chừa đúng chiều cao khung (`--adm-hh`, app.js đo) nên không gì bị che. Cuộn xuống thì dải trạng thái, logo, dòng phụ ẩn cho khung gọn.

- Nút **← Trang trò chuyện** đứng cố định góc trên bên trái mọi trang Quản trị (điện thoại ghi **← Quay lại**), cuộn thế nào cũng thấy. Lỗi cũ (0.34.0–0.41.0): luật CSS chung `#v-admin .btn{background:transparent}` viết sau, cùng độ ưu tiên, xóa nền nút nên chữ trắng nằm trên nền sáng, nhìn như không có nút. Giờ luật nút là `#v-admin .btn.ad-back` và nút nằm ngoài khung đầu trang. `test/v042.mjs` kiểm không luật `.btn` chung nào đè được nền nút.
- 12 mục gom thành 5 nút nhóm có biểu tượng; bấm nhóm thì các mục con hiện ở hàng dưới (nhóm chỉ một mục thì không có hàng dưới):
  - **Tổng quan**
  - **Người dùng:** Tài khoản, Bộ phận & vai trò, Zalo trực
  - **Dữ liệu cho AI:** Kiến thức, Hàng tồn, Vùng & thời tiết
  - **Theo dõi thị trường:** Giá đối thủ, Khuyến mãi hãng
  - **Chi phí & hệ thống:** Chi phí, Khóa & cài đặt, Hệ thống
- Quyền giữ nguyên: mục nào vai trò không được xem thì không hiện; nhóm không còn mục nào thì ẩn. Số chờ duyệt (Kiến thức, Hàng tồn) hiện cả trên nút nhóm.
- Máy nhớ mục mở lần trước và mục mở gần nhất của từng nhóm (localStorage `aig-adm-nav`); vào lại Quản trị là mở đúng chỗ đó.

## Khuyến mãi hãng (0.41.0)
- Mỗi sáng (mặc định 7 giờ, giờ Việt Nam; không chạy cùng lúc với lượt thu giá đối thủ) máy chủ đọc trang khuyến mãi / tin tức **công khai** trên web chính hãng tại Việt Nam của các hãng mình bán. Không đăng nhập, làm theo `robots.txt`, đọc từng trang một, nghỉ vài giây giữa các lượt.
- Mặc định 5 hãng có trang công khai (mở thử ngày 20/12/2026): Toshiba (`toshiba-lifestyle.com/vn/news`), Panasonic (`panasonic.com/vn/events-and-promotions.promotions.html`), Electrolux (`electrolux.vn/khuyen-mai/`), Hitachi (`hitachi-homeappliances.com/vn-vn/press/`), Sharp (`vn.sharp/news`). Daikin, Sanaky, Aufit, Pinimax không có trang khuyến mãi công khai nên bỏ qua (anh Dũng chốt 20/12/2026).
- Quản trị → **Khuyến mãi hãng**: mỗi dòng `Hãng | địa chỉ trang | phần đầu đường dẫn bài | tất cả`. Chỉ lấy link cùng tên miền bắt đầu bằng phần đầu đường dẫn. Trang tin chung (không có `tất cả`) thì chỉ đọc bài có tên giống khuyến mãi (khuyến mãi, ưu đãi, tặng, quà, trúng, giảm, bảo hành, đổi mới, hoàn tiền, lì xì, lộc…), tin ra mắt / thông báo bỏ qua, không tốn AI. Lần đầu thu một hãng chỉ đọc 8 bài mới nhất, sau đó mỗi lượt tối đa 10 bài mới mỗi hãng.
- **AI tóm**: bài mới, hoặc bài đang chạy mà chữ trên trang đổi (đọc lại mỗi ngày tối đa 25 bài), thì mô hình nhanh (`modelFast`) tóm thành JSON: tên, ưu đãi, áp dụng, mã, từ ngày, đến ngày, khu vực, nơi áp dụng. Trang không đổi thì không gọi AI. Tối đa 30 lượt AI mỗi lần thu; ngân sách tháng đã dùng 90% thì dừng tóm. Chi phí ghi sổ `(tu-dong)`, loại "Tóm khuyến mãi hãng", tính vào ngân sách chung, **không trừ hạn mức của nhân viên**. AI được dặn không làm theo chữ trong trang.
- **Mình đang bán**: mã AI chép được và các model trong chữ của trang, khớp với danh mục sản phẩm đã nạp (dòng `## Tên (mã SKU)`), bảng giá và bảng tồn.
- **Ô Khuyến mãi hãng** (màu xanh lá, dưới ô giá đối thủ, trên các gợi ý): số chương trình đang chạy, số có mã mình bán, số sắp hết hạn, 3 chương trình đầu. Bấm mở bảng tin: lọc Tất cả / Mình đang bán / từng hãng; nhãn **Mới**, **Vừa đổi** (3 ngày), **Sắp hết hạn** (mặc định 7 ngày), **Sắp bắt đầu**. Thanh phải có nút **Khuyến mãi hãng** (chấm đỏ khi có chương trình mới chưa xem).
- Chương trình hết hạn không hiện. Chương trình hãng không ghi hạn thì hiện "Hãng chưa ghi hạn" trong 120 ngày kể từ ngày bắt đầu / ngày thấy. Quản trị **Ẩn** được bài sai.
- **Ai xem**: quyền mới **Xem khuyến mãi hãng** ở Bộ phận & vai trò (cột "KM hãng"). Lên bản này: quyền lấy theo quyền "Xem giá đối thủ" đang có (vai trò, bộ phận, bật/tắt riêng), chạy một lần.
- Chính sách hãng gửi riêng cho đại lý qua Zalo / email không có ở đây.
- Dữ liệu: `/var/lib/aigate/promo/` (`config.json`, `programs.json`, `last.json`, `history.jsonl`). Đường dẫn: `GET /api/promo`, `GET|POST /api/admin/promo`, `POST /api/admin/promo/run`, `POST /api/admin/promo/hide`.
- Kiểm thử: `node test/promo.mjs`.

## Bàn giao nhiều tài sản một lần, loại Sim số (0.38.0)

- **Bàn giao…** (nút trên đầu mục Tài sản, nút trên thanh chọn nhiều máy, nút trong từng máy): chọn người nhận, tích các tài sản chưa giao, và tài sản người đó đang giữ mà chưa có biên bản (vd nhập Excel kèm cột Người giữ). Tài sản chưa có trong sổ thì thêm ngay trong hộp (loại, tên, hãng/nhà mạng, serial/IMEI/số thuê bao), lập xong tự cấp mã. Mỗi tài sản ghi riêng được phần kèm theo (sạc, ốp lưng…). Tất cả vào **một biên bản BG** chung; người nhận đọc lời cam kết và bấm xác nhận một lần. Báo không đúng hoặc quản trị hủy: máy kho về kho, máy vốn ở chỗ người nhận vẫn ở chỗ họ, tài sản mới nằm lại trong sổ (Chưa giao).
- Bảng tài sản ghi "chưa có biên bản" dưới tên người giữ để quản trị lập bù.
- **Loại Sim số** (mã `VT-SI-0001`): số thuê bao (tự đưa về dạng 0xxxxxxxxx, không trùng giữa các tài sản), nhà mạng, gói cước, đứng tên thuê bao. Sim đã nhập ở loại Khác: mở ra, đổi Loại thành Sim số, AIGate lấy sẵn nhà mạng và số từ ô Hãng/Model (mã cũ giữ nguyên). Biên bản, tem QR, kiểm kê, Excel và AI tra tài sản đều có số thuê bao.
- Kiểm thử: `node test/v038.mjs`; giao diện: `node test/ui-assets.mjs` (cần trình duyệt).

## Lịch mùa vụ theo tỉnh (0.37.0)
Người được gán tỉnh (Quản trị → **Vùng & thời tiết**) thấy ô **Mùa vụ vùng phụ trách** ngay dưới ô thời tiết khi tỉnh sắp vào mùa thu hoạch (mặc định báo trước 21 ngày) hoặc đang trong mùa, kiểu "Sơn La đang mùa cà phê, đến hết tháng 1. Bà con đang có tiền, hợp để gọi đại lý." Bấm vào ô để xem lịch cả năm các tỉnh của mình. Chỉ so ngày với tháng, không gọi AI, không tốn tiền.
- Bảng mặc định: 197 dòng cho 63 tỉnh cũ (2 đến 4 cây trồng, vật nuôi chính mỗi tỉnh, tháng thu hoạch, ghi chú, nguồn). 90 dòng có trang nguồn ghi rõ tháng; các dòng còn lại đánh dấu **chưa chắc** để người bán vùng đó sửa cho đúng thực tế. Dữ liệu gốc ở `lib/season-data.mjs`.
- Lần đầu chạy, máy chủ chép bảng ra `/var/lib/aigate/season/season.json`. Từ đó quản trị sửa ở Quản trị → Vùng & thời tiết → **Mùa vụ**: tìm, lọc theo vùng, đang mùa, chưa chắc; **Thêm dòng**, **Sửa**, **Xóa**; cài báo trước bao nhiêu ngày, hiện tối đa mấy dòng, có nhắc dòng chưa chắc không, câu kèm khi đang mùa / sắp mùa. Cập nhật bản mới không ghi đè bảng đã sửa; muốn lấy lại bảng gốc thì bấm **Đưa về bảng mặc định**.
- Dòng quanh năm (tôm, dừa, cá tra…) chỉ để tra, không sinh nhắc.
- Kiểm thử: `node test/season.mjs`.

## Chỉ câu hỏi về hàng hóa mới kèm cả danh mục (0.36.0)

- Từ 0.28.0 mọi câu hỏi (mô hình thường) đều kèm cả tài liệu gốc (~170 nghìn ký tự), nên câu đầu mỗi giờ của mỗi người, dù chỉ hỏi "ai là giám đốc", cũng tốn khoảng 15% hạn mức 20 nghìn/5 giờ. Nay chỉ câu **về hàng hóa** mới kèm cả danh mục.
- Phân loại bằng luật chữ, không gọi AI, không tốn tiền (`lib/topic.mjs`): câu có mã hàng / model (kể cả một phần mã như "t21b120"), số + đơn vị hàng (300 lít, 9kg, 1.5HP, 12000BTU), tên loại hàng (điều hòa, tủ đông, máy giặt…, lấy cả từ tiêu đề "…: danh mục" của danh mục), chữ như thông số, dung tích, công suất, model, mã hàng, hoặc tên hãng (danh sách sẵn + hãng đọc được trong tên hàng) thì là câu hàng hóa.
- Câu hành chính, quy trình, hỏi vu vơ: không kèm danh mục, chỉ kèm vài đoạn kiến thức liên quan như trước 0.28.0 (vẫn tìm cả trong tài liệu gốc), kèm lời dặn AI cần mã hay thông số thì `tra_kien_thuc` trước, không đoán. Phân vân thì nghiêng về không kèm.
- Cuộc trò chuyện vừa kèm danh mục trong 55 phút qua thì câu sau cùng cuộc vẫn kèm: đọc lại từ bộ nhớ đệm chỉ khoảng 1/10 giá, và câu nối tiếp kiểu "còn loại nào rẻ hơn" vẫn có danh mục.
- Quản trị → Cài đặt → "Câu nào được kèm cả tài liệu gốc": **Chỉ câu hỏi về hàng hóa** (mặc định) hoặc **Mọi câu** (như 0.28.0). Sổ chi phí `usage.jsonl` ghi thêm `catWhy` (lý do phân loại: `ma:…`, `model:…`, `don_vi`, `chu:…`, `hang:…`, `noi_tiep`, `khac`).
- Kiểm thử: `node test/v036.mjs`.

## Vùng phụ trách và thời tiết theo tỉnh (0.35.0)

- **Gán vùng**: Quản trị → **Vùng & thời tiết** (quản trị và quản trị cao nhất). Gán cho từng người, hoặc cả bộ phận, một hay nhiều tỉnh theo **63 tỉnh, thành cũ** (trước sáp nhập 2025), chọn theo 8 vùng hoặc gõ tên để lọc. Tỉnh của một người = tỉnh gán riêng + tỉnh của bộ phận. Đổi tên bộ phận thì tỉnh đi theo; xóa bộ phận thì bỏ luôn.
- **Ô thời tiết trên gợi ý**: ai có tỉnh thì màn hình bắt đầu cuộc trò chuyện mới có ô xanh ngay trên ô giá đối thủ: mỗi tỉnh một dòng (hôm nay thấp–cao, mưa, 3 ngày tới), tối đa 4 tỉnh, tỉnh có gợi ý lên trước. Bấm vào mở bảng 7 ngày của mọi tỉnh. Chưa gán tỉnh thì ô không hiện.
- **Câu gợi ý bán hàng** (bật/tắt được): chỉ dựa vào dự báo 5 ngày tới, không dựa vào tồn hay số bán. Nắng nóng khi cao nhất từ 35°C ít nhất 2 ngày → gợi ý chào điều hòa, quạt; rét đậm khi nhiệt độ trung bình ngày từ 15°C trở xuống ít nhất 2 ngày → máy sưởi, bình nóng lạnh; mưa từ 5 mm ít nhất 3 trong 5 ngày → máy sấy quần áo, máy hút ẩm. Ngưỡng và tên hàng sửa ở thẻ Cài đặt.
- **Nguồn**: mặc định MET Norway (Viện Khí tượng Na Uy, nguồn của yr.no; dữ liệu mở CC BY 4.0, dùng được cho doanh nghiệp). Máy chủ hỏi từng tỉnh một theo tọa độ tỉnh lỵ cũ, nhận diện `AIGate/<bản> https://<tên miền> <email liên hệ nếu điền>`, không hỏi lại một tỉnh dày hơn 3 giờ một lần. Chọn được Open-Meteo (một lần gọi cho mọi tỉnh) nhưng gói miễn phí của họ chỉ cho việc phi thương mại.
- Lịch: mặc định 4 lần mỗi ngày (2/4/6/8), chỉ thu các tỉnh đang được gán; gán tỉnh mới thì thu ngay tỉnh đó; tỉnh lỗi thử lại sau 30 phút, giữ bản cũ. Không tốn tiền AI. **Thu ngay** bỏ qua tỉnh vừa thu chưa đầy 3 giờ.
- Dữ liệu: `/var/lib/aigate/weather/` (`config.json`, `latest.json`, `history.jsonl`); tỉnh gán riêng ở `users.json` (`areas`), tỉnh của bộ phận ở `org.json` (`deptAreas`). Đường dẫn: `GET /api/weather`, `GET|POST /api/admin/weather`, `POST /api/admin/weather/assign`, `POST /api/admin/weather/run`.
- Kiểm thử: `node test/weather.mjs`.

## Trang Quản trị nền sáng, nút quay lại rõ ràng (0.34.0)

- Trang Quản trị mặc định nền sáng (giữ bố cục ô số liệu của 0.31.0). Nền tối chỉ khi bấm nút **Nền tối** góc phải; máy nhớ lựa chọn (localStorage `aig-adm-theme`). Hai chấm màu nhấn vẫn đổi xanh Hương Anh / hồng đỏ.
- Nút **← Trang trò chuyện** to, cùng màu nhấn, nằm trên thanh đầu trang luôn dính trên cùng khi cuộn (máy tính và điện thoại).
- Nút quay lại của điện thoại/trình duyệt: ở Quản trị, Sổ số liệu, Tài sản, Sổ tay khách, Luyện tập thì bấm quay lại là về khung trò chuyện, không thoát app.
- Điện thoại: ẩn dải trạng thái, logo và dòng phụ ở đầu trang để thanh đầu gọn.

## Trang Quản trị kiểu bảng điều khiển nền tối (0.31.0)

- Trang Quản trị (chỉ trang này; khung chat của nhân viên giữ nguyên) đổi sang nền tối, ô viền mảnh, tiêu đề nhỏ chữ hoa đơn cách, một màu nhấn phát sáng.
- Thẻ mới **Tổng quan** mở đầu tiên: ngân sách tháng (số % lớn, thanh chia vạch, ước cả tháng theo đà dùng), lượt AI tháng (câu hỏi, câu khó, ảnh, tiền hôm nay), chi phí 30 ngày, người dùng nhiều nhất kèm % hạn mức, tài khoản theo bộ phận, kho kiến thức (chờ duyệt, 👍/👎), hàng tồn và bảng giá (báo khi số đã cũ), các bước cài đặt dạng vòng tròn nối nhau (khóa Claude, gửi thư, khóa ảnh, sao lưu, bảng tồn, bảng giá), máy chủ (bản, thời gian chạy, RAM, ổ trống, sao lưu gần nhất), nhật ký hoạt động và lỗi gần đây dạng chữ đơn cách. Mỗi ô có nút "Mở ›" sang thẻ chi tiết.
- Dải trạng thái trên cùng: Trực tuyến, số bản, người dùng, câu hỏi tháng, số chờ duyệt, số mã tồn kho.
- Quản trị (không phải quản trị cao nhất) chỉ thấy ô tài khoản, kiến thức, hàng tồn; trưởng phòng vẫn chỉ có thẻ Kiến thức như cũ.
- Góc phải có nút chọn **Màu nhấn**: xanh Hương Anh (mặc định) hoặc hồng đỏ; máy nhớ lựa chọn (localStorage `aig-adm-acc`).
- Không thêm đường dẫn máy chủ mới: Tổng quan đọc các đường dẫn quản trị sẵn có, đường nào lỗi thì bỏ ô đó.

## Thanh trái kiểu "tab nối liền", thu gọn thành cột biểu tượng (0.30.0)
- Thanh trái nền xanh đậm theo logo, các mục bo tròn dạng viên thuốc. Cuộc trò chuyện đang mở hiện thành một tab sáng nối liền vào khung chat (hai góc khoét lõm), có chấm vàng.
- Cuộc trò chuyện chia nhóm Hôm nay, 7 ngày qua, 30 ngày qua, Cũ hơn; bấm tên nhóm để gập/mở (trượt mượt, nhớ trong máy, nhóm có cuộc đang mở luôn mở). Tìm kiếm tự mở nhóm có kết quả.
- Nút « cạnh logo thu thanh trái thành cột biểu tượng 80px (chữ cái đầu của từng cuộc trò chuyện), bấm lại để mở; nhớ trong máy (`localStorage aig-sb`). Đang thu gọn mà bấm ô tìm thì tự mở ra.
- Thẻ tên ở đáy: vòng tròn quanh chữ cái tên cho biết phần lượt AI đã dùng (xanh, vàng từ 70%, cam từ 90%); bấm để mở/đóng thanh công cụ bên phải.
- Điện thoại (dưới 820px): thanh trái vẫn là ngăn kéo, luôn ở dạng đầy đủ, tab đang mở không khoét góc.
- Không đổi máy chủ hay dữ liệu.

## Kiểm kê tài sản: nhân viên tự khai (0.29.0)
- **Mở đợt**: Tài sản → 📝 Kiểm kê… → đặt tên đợt, hạn nộp, lời nhắn, chọn tất cả tài khoản đang dùng hoặc chọn từng người. Mỗi lúc chỉ mở một đợt; thêm người, bỏ người chọn nhầm, nhắc người chưa nộp (gửi thông báo lên điện thoại ai đã bật), xuất Excel cả đợt, đóng đợt (người chưa nộp ghi "Không nộp").
- **Nhân viên khai** (dùng được trên điện thoại): phần I là máy sổ đang ghi họ giữ — chọn Còn giữ (kèm tình trạng) hoặc Không còn giữ (bắt buộc ghi lý do); phần II là tài sản khác họ đang giữ mà sổ chưa có: loại, tên, hãng, model, serial/IMEI, tình trạng, phụ kiện, ghi chú, một ảnh mỗi dòng (ảnh thu nhỏ trên máy, ≤1,5 MB, lưu `assets/kk-photos/`). Ai không giữ gì thì tích "Tôi không giữ tài sản nào". Lưu nháp được; nộp phải tích đồng ý lời cam kết tài sản hiện hành (ghi số bản, giờ, IP, trình duyệt). Đã nộp vẫn rút về sửa được tới khi duyệt.
- **Quản trị duyệt**: mỗi dòng tự khai có gợi ý trùng serial/IMEI với máy có sẵn; gộp vào mã có sẵn hoặc để cấp mã mới (VT-<loại>-nnnn); sửa chữ hoặc loại dòng (cần lý do) thì nhân viên phải xác nhận lại bản sửa rồi mới ghi sổ, chỉ gộp mã thì ghi sổ luôn; trả lại để sửa kèm lý do. Duyệt xong: máy mới ghi người đó đang giữ (tình trạng Hỏng nếu khai hỏng), máy có sẵn ghi "kiểm kê gần nhất"; máy bị báo không còn giữ không tự đổi sổ mà hiện ở mục "Máy bị báo không còn giữ" để quản trị thu hồi / chuyển / sửa tình trạng rồi bấm Đã xử lý.
- **Biên bản in** `/api/assets/kk?id=KK-…`: từng người, phần I/II, phần quản trị sửa, lời cam kết đã đồng ý, giờ nộp và giờ duyệt. AI tra tài sản (`kiem_ke_can_lam`) biết ai còn phải khai.
- Kiểm thử: `node test/kiemke.mjs`.

## Sửa hộp "Xem thêm phòng khác" của trưởng phòng (0.28.2)
- Quản trị → Người dùng → "Xem thêm phòng khác…": hộp chọn phòng trước đây không có nền, chữ và ô tick đè lên bảng, ô tick nằm lệch trên tên phòng. Nay hộp có nền như các hộp khác, mỗi phòng một dòng với ô tick ngay cạnh tên, bấm cả dòng để tick, dài thì cuộn trong hộp, vừa màn hình điện thoại.

## Logo Hương Anh mới (0.28.1)
- Thay toàn bộ ảnh trong `public/brand/` bằng logo mới (bản vẽ vector "VIET TUAN CO., LTD / HUONG ANH / CÔNG TY TNHH THƯƠNG MẠI VIỆT TUẤN"), xuất nền trong suốt: logo 128/256, favicon 64, biểu tượng 192/512; maskable 512 và apple-touch 180 nền trắng.
- Đường dẫn ảnh trong trang, CSS và manifest thêm `?v=2` để trình duyệt lấy ảnh mới ngay, không chờ hết hạn lưu đệm 1 ngày. App đã cài lên màn hình điện thoại có thể vẫn giữ biểu tượng cũ cho tới khi gỡ ra cài lại.

## AI đọc cả danh mục, nói thay gõ bằng Gemini, câu AI chưa trả lời được, tra mạng bản mới (0.28.0)

- **AI đọc cả tài liệu gốc**: câu trả lời bằng mô hình thường nhận cả tài liệu gốc trong phạm vi người hỏi (danh mục sản phẩm, quy trình…) ở đầu lời dặn, thay vì vài đoạn tìm theo từ khóa. Khối này giữ trong bộ nhớ đệm 1 giờ của máy chủ AI (`cache_control` `ttl: 1h`, lần ghi tính 2 lần giá đọc vào, các lần đọc sau 10%). Dòng "Nguồn: Đã rà soát và duyệt ngày…" lặp lại được bỏ cho đỡ tốn. Không đưa cả khi: câu dùng mô hình kỹ (trừ khi chọn "Cả mô hình kỹ"), Tìm hiểu sâu / Phân tích kỹ, cuộc trò chuyện có file, tài liệu dài hơn `catalogMaxChars` (mặc định 170.000 ký tự), hoặc ước tính cả lời nhắn vượt 90% ngưỡng 100k token của Haiku (quá ngưỡng giá gấp 5). Số ký tự / token tự học theo số token máy chủ AI báo về (`catalog-ratio.json`). Quản trị → Kiến thức → Tài liệu gốc ghi AI đang đọc cả bao nhiêu tài liệu. Sổ chi phí ghi `cat: 1`.
- **Lời dặn chung giữ nguyên giữa các câu**: thẻ khách, kiến thức tìm được và số ảnh còn lại không nằm trong lời dặn nữa mà đi kèm câu hỏi (khối `[AIGate gửi kèm câu hỏi]`, đặt sau điểm đánh dấu bộ nhớ đệm, không lưu vào lịch sử). Trước đây lời dặn đổi theo từng câu nên câu sau không dùng được bộ nhớ đệm của câu trước. Chi phí tính đúng cả loại ghi 5 phút (1,25 lần) và 1 giờ (2 lần).
  Chưa dùng "lời dặn theo từng câu" (turn-scoped system message, bản thử nghiệm): Haiku/Sonnet 5.5 có thể bỏ qua lời dặn này sau kết quả công cụ, và nó bị xóa sau mỗi lượt công cụ, nên với AIGate (nhiều lượt công cụ mỗi câu) đi kèm câu hỏi an toàn hơn mà tiết kiệm như nhau.
- **Nói thay gõ bằng Gemini** (`voiceInput: gemini`, mặc định khi có khóa Gemini): nút micro ghi âm cả câu (WAV 16 kHz một kênh, tối đa `sttMaxSec` = 90 giây), gửi `POST /api/stt`, Gemini (`sttModel`, mặc định `gemini-3.5-flash-lite`; mô hình ngừng thì tự thử `gemini-3.1-flash-lite`) chép lại nguyên văn, giữ đúng mã hàng, số, tên hãng. Chữ chép vào ô hỏi để người dùng xem lại rồi mới gửi. Tính vào hạn mức người dùng (sổ chi phí `kind: stt`, giá ước tính rộng tay 1 USD/4 USD mỗi triệu token vào/ra, khoảng 25–50đ mỗi phút nói). Chưa có khóa Gemini, chọn "Trình duyệt tự nghe", hoặc trình duyệt không ghi âm được thì dùng cách nghe của trình duyệt như trước. Mã: `lib/stt.mjs`.
- **Câu AI chưa trả lời được** (Quản trị → Kiến thức, chỉ quản trị cao nhất thấy vì có nội dung câu hỏi của nhân viên): câu mà AI trả lời là chưa có / không tìm thấy thông tin (bỏ qua câu về tồn kho, giá, công nợ, link, file) và câu bị bấm 👎, trong 7 ngày qua, câu trùng gộp lại kèm số lần hỏi. Mỗi câu có ô viết kiến thức đúng → "Thêm kiến thức" (vào kho đã duyệt) hoặc "Bỏ qua". Nhân viên xóa cuộc trò chuyện thì câu đó không hiện nữa. Lưu ở `gaps.jsonl`, đã xử lý ở `gaps-done.json`. API: `GET/POST /api/admin/gaps`.
- **Tra mạng bản mới cho Tìm hiểu sâu / Phân tích kỹ** (`researchSearchNew: on`): dùng `web_search_20260318` (máy chủ AI tự viết đoạn mã lọc kết quả trước khi đọc, không tính thêm tiền chạy mã; `response_inclusion: excluded` để kết quả tìm kiếm thô không gửi đi gửi lại). Khi máy chủ AI tạm dừng giữa chừng thì gửi lại mã hộp chạy mã (`container`). Mô hình nào từ chối bản mới thì tự dùng bản cũ và nhớ đến khi khởi động lại. Hỏi thường và tra thông số mã hàng vẫn dùng `web_search_20250305`.
- Kiểm thử: `node test/v028.mjs`.

## Chụp đơn khách ra mã, tìm khách nhanh, xưng hô thống nhất (0.27.0)

- **Chụp đơn khách ra mã**: nhân viên gửi ảnh đơn của khách (viết tay, đơn in, ảnh chụp tin nhắn Zalo) hoặc dán danh sách hàng, nhờ "ra mã". AI đọc từng dòng rồi gọi công cụ `khop_ma_hang` (lib/order.mjs) để dò trong danh mục mã hàng (tài liệu gốc + kiến thức đã duyệt trong phạm vi bộ phận người hỏi, cộng bảng tồn). Chỉ ghi mã khi đơn ghi đúng mã/model; dòng chỉ có tên hàng (hãng, BTU/HP, dung tích, số cánh…) thì đưa mã gợi ý để nhân viên chọn; không có thì ghi "không thấy trong danh mục". Ảnh kèm chữ "đơn / ra mã / mã hàng / lấy hàng" đi mô hình thường để đọc chữ viết tay kỹ hơn (hạn mức vẫn ưu tiên). Sổ chi phí ghi `order` (số dòng); Quản trị → Chi phí có dòng "Trong đó đọc đơn khách ra mã" và nhãn "đọc đơn khách" ở bảng lượt gần đây.
- **Sổ tay khách hàng**: ô tìm riêng, bám đầu trang trên điện thoại, tìm không dấu theo tên, khu vực, ghi chú, nhật ký và số điện thoại (gõ kiểu 0912 345 678, +84 912…, 0912.345.678 hay vài số cuối đều được). Công cụ `tra_khach` của AI cũng tìm theo số điện thoại.
- **Xưng hô**: AI luôn xưng "em", gọi người hỏi là anh/chị (theo cách gọi trong hồ sơ, tên có chữ "Thị" thì gọi chị, chưa rõ thì "anh/chị"), không gọi "bạn".
- **Chưa có bảng giá / bảng tồn**: AI nói thẳng "AIGate chưa có dữ liệu giá" / "chưa có số tồn kho", không nhắc "bảng giá hiện hành" hay "theo bảng tồn".
- Trang Quản trị → Hàng tồn bớt tràn ngang trên điện thoại (link nguồn và mã dài tự xuống dòng, ô nhập co theo màn hình).

## Chuyển máy, đề nghị chuyển, cam kết trách nhiệm (0.26.0)
- Quản trị bấm "Chuyển máy" ở máy đang có người giữ (hoặc chọn nhiều máy cùng một người): một lần bấm tạo biên bản thu hồi từ người cũ (TH) và biên bản giao cho người mới (BG), hai biên bản nối với nhau.
- Cả hai người đều xác nhận, ai trước cũng được. Máy chỉ đổi người giữ khi cả hai đã xác nhận; trong lúc chờ, máy vẫn tính cho người cũ. Một bên báo "không đúng" hoặc quản trị hủy thì cả cặp hủy, máy ở lại người cũ. Người cũ đã bị khóa tài khoản thì phía thu hồi được xác nhận thay, chỉ người mới xác nhận.
- Nhân viên không tự chuyển được: ở máy mình đang giữ có nút "Đề nghị chuyển máy", chọn người nhận và ghi lý do. Quản trị duyệt (thành cặp biên bản như trên) hoặc không duyệt (phải ghi lý do). Nhân viên rút được đề nghị khi chưa duyệt.
- Lời cam kết: người nhận phải tích "đã đọc và đồng ý" trước khi xác nhận nhận máy. Biên bản lưu bản số và giờ đồng ý, và in lời cam kết ngay trên biên bản. Quản trị sửa ở nút "Lời cam kết"; sửa xong thành bản mới, biên bản cũ giữ bản đã đồng ý. Biên bản giao đang chờ xác nhận từ trước cũng cần tích cam kết.
- Kiểm thử: `node test/transfer.mjs`.

## Sửa nhỏ sau khi soát trải nghiệm (0.25.1)
- Ô Nhắc việc rộng ra (trước bị ép 360px nên ô gõ việc cần nhắc gần như mất).
- Ô tích (Được hỏi giá, Bật sao lưu…) hiện đúng dạng ô vuông, không còn thành thanh xám dài.
- Biểu đồ: dòng "Đơn vị" không còn đè lên số trên cùng của trục.
- Lời AI và thông báo chỉ đúng chỗ mới: Nhắc việc, Tài sản ở thanh công cụ bên phải; danh sách "Gần đây".
- Luyện tập: không hiện tên tệp kiểu "upload-8a70….md" trong nguồn câu hỏi, chỉ hiện tên mục.
- Quản trị trên điện thoại: các thẻ (Khóa & cài đặt, Tài khoản…) giữ một dòng và vuốt ngang được.

## Giao diện mới, logo Hương Anh, một ô Phân tích kỹ (0.25.0)
- **Bố cục**: thanh trái sáng, chỉ có nút Cuộc trò chuyện mới, ô tìm cuộc trò chuyện (gõ không dấu cũng được) và danh sách. Thanh phải (nút ở góc trên phải, nhớ trạng thái đóng/mở) gồm thẻ người dùng, mức dùng AI, Công cụ (Nhắc việc, Sổ tay khách, Sổ số liệu, Tài sản, Luyện tập), Quản lý (chỉ quản trị/duyệt), Tài khoản. Màn hình dưới 1180px thì thanh phải trượt ra đè lên; dưới 820px thì cả hai thanh thành ngăn kéo. Có chấm báo trên nút thanh phải khi có nhắc việc hoặc tài sản cần xử lý. Esc đóng thanh phải.
- **Logo**: ảnh trong `public/brand/` (cắt tròn, nền trong suốt): `/logo.png` (128), `/logo-256.png`, favicon, biểu tượng 192/512, maskable 512 và apple-touch 180 (nền trắng). Thiếu tệp thì máy chủ vẽ biểu tượng chữ như cũ (`lib/icon.mjs`). Tông màu chính đổi sang xanh dương của logo (`--accent:#0a6aa8`, tối `#4db5e6`), vàng (`--gold`) đánh dấu cuộc trò chuyện đang mở.
- **🔎 Phân tích kỹ** (gộp "Phân tích kỹ" và "Tìm hiểu sâu"): một ô dưới khung chat, gửi `ky: true`. AI suy nghĩ kỹ, kiểm lại số; câu chỉ về file/số liệu/sổ thì không tra mạng, câu cần thông tin bên ngoài thì tự tra nhiều nguồn và viết báo cáo có nguồn.
  - Người được tích "Mô hình mạnh khi Phân tích kỹ" (cột Phân tích kỹ, trước là "Được dùng Phân tích kỹ") và quản trị: luôn dùng mô hình kỹ; chỉ tính lượt khi AI thực sự tra mạng; hết lượt trong ngày, hạn mức còn ít hoặc tắt Tìm hiểu sâu thì vẫn phân tích kỹ bằng mô hình mạnh, không tra nhiều nguồn.
  - Nhân viên khác: thấy ô khi Tìm hiểu sâu đang bật; mỗi lần tính một lượt trong ngày như Tìm hiểu sâu cũ; hết lượt thì báo trước khi tốn tiền.
  - Ô tự bỏ tích sau mỗi lần gửi. API cũ `deep`, `research` và câu bắt đầu "Tìm hiểu sâu…" vẫn chạy.
- Kiểm thử: `node test/research.mjs`, `node test/link.mjs`. Kiểm thử giao diện (`test/ui-*.mjs`) cần Chromium của Playwright.

## Kèm nhân viên mới: Luyện tập (0.24.0)
- Nút **Luyện tập** ở thanh trên. Ba phần: **Thi thử**, **Tình huống**, **Kết quả của tôi**; quản trị và trưởng phòng có thêm **Nhân viên**.
- **Thi thử**: 5 câu trắc nghiệm theo phần (Sản phẩm và thông số, Chính sách và quy trình, Kỹ năng bán buôn, Về công ty, Trộn tất cả). Đề soạn từ kho kiến thức người đó được xem (đúng phạm vi phòng ban), bỏ dòng có số điện thoại và dòng thông số còn ⚠ chưa chắc. Mỗi câu phải kèm câu trích nguyên văn có trong tài liệu và đáp án phải bám chữ trong tài liệu, không đạt thì loại (AI không bịa được đề). Chọn xong thấy ngay đúng/sai, giải thích và câu trích. Câu sai được hỏi lại ở lượt sau.
- **Bảng giá**: người được xem giá có thêm phần thi giá, soạn thẳng từ bảng giá đã đẩy lên, không gọi AI.
- **Tình huống**: AI đóng vai khách (hỏi thông số, ép giá, so đối thủ, xin nợ thêm, nhân viên gọi chào hàng, khiếu nại), tối đa 6 lượt; xong thì chấm điểm 0–10 theo tài liệu: làm tốt, cần sửa, chỗ nói sai (kèm trích tài liệu, chỗ trích không có thật bị bỏ), điều cần kiểm tra lại, câu mẫu.
- **Chi phí**: dùng mô hình nhanh, sổ chi phí ghi "luyện tập". Câu hỏi đã soạn được lưu theo đoạn tài liệu và dùng lại cho người sau, nên đề lặp lại gần như không tốn tiền. Theo hạn mức chu kỳ và ngân sách tháng như hỏi đáp.
- **Ai xem kết quả**: giống Sổ số liệu: quản trị xem mọi người, trưởng phòng xem phòng mình và phòng được giao, nhân viên chỉ xem của mình. Xóa tài khoản thì kết quả luyện tập dời vào archive.
- Kiểm thử: `node test/coach.mjs`.

## Sổ tay khách hàng, nói thay gõ (0.23.0)
- **Sổ tay khách hàng** (nút *Sổ tay khách* ở thanh bên): mỗi người một sổ ghi về khách quen: khu vực, người liên hệ, hay lấy hàng gì, giá đã báo, thanh toán/công nợ quen, lưu ý, kèm nhật ký có ngày. Kể với AI về khách thì AI tự ghi (`ghi_khach`); hỏi về khách thì AI đọc sổ (`tra_khach`), khách được nhắc tên trong câu hỏi thì thẻ khách đưa sẵn vào lời dặn. Giá trong sổ AI luôn nói là giá đã báo trước đây, kèm ngày. "Bình Minh" khớp với "Điện máy Bình Minh".
- Quyền: nhân viên chỉ xem, sửa sổ của mình. Quản trị và quản trị cao nhất xem sổ của mọi người (chỉ đọc) và **chuyển sổ** người nghỉ sang người thay (cả sổ của tài khoản đã xóa, nằm trong lưu trữ). Khách trùng tên thì gộp: mục còn trống lấy từ sổ cũ, mục khác nhau giữ cả hai, nhật ký gộp theo ngày. Sổ cũ trống sau khi chuyển.
- Dữ liệu: `DATA_DIR/customers/<tên đăng nhập>.json`, chỉ nằm trên máy chủ (có trong bản sao lưu cuối ngày), chỉ gửi cho mô hình AI khi trả lời chính người đó. Tối đa 2.000 khách/sổ, 60 dòng nhật ký/khách.
- **Nói thay gõ**: nút micro cạnh ô chat. Bấm giữ để nói, thả tay thì dừng; bấm nhanh một lần thì nghe đến khi bấm lại. Chữ tiếng Việt hiện vào ô chat để sửa trước khi gửi. Dùng nhận giọng nói có sẵn của trình duyệt (không tốn phí AIGate; tiếng được trình duyệt gửi tới dịch vụ nhận giọng nói của Google hoặc Apple): Chrome và Edge trên Android, Windows, Mac; Safari trên iPhone/iPad (iOS 14.5 trở lên). Firefox không có nên nút tự ẩn; khi đó dùng micro trên bàn phím điện thoại. Lần đầu trình duyệt hỏi quyền micro, bấm Cho phép.
- Kiểm thử: `node test/customers.mjs`.

## Nhắc việc và Tìm hiểu sâu (0.22.0)
- **Nhắc việc**: nhân viên nói với AI "nhắc em gọi khách A lúc 3 giờ chiều mai" → AI gọi `dat_nhac` (giờ Việt Nam; mỗi tin nhắn gửi kèm giờ gửi nên AI tính đúng "chiều mai", "thứ Hai tới"); lặp hằng ngày/tuần/tháng; AI xem và xóa nhắc bằng `xem_nhac`, `xoa_nhac`. Mỗi người chỉ thấy và xóa nhắc của mình, tối đa 50 nhắc đang chờ, xa nhất 1 năm. Mục **⏰ Nhắc việc** ở cột trái: bật thông báo trên máy này, gửi thử, thêm tay, xem nhắc sắp tới và đã báo.
- **Thông báo đẩy**: Web Push chuẩn (`lib/push.mjs`: khóa VAPID tự tạo lần đầu ở `DATA/push/vapid.json`, mã hóa aes128gcm theo RFC 8291, chỉ gửi tới máy chủ thông báo của Google, Apple, Mozilla, Microsoft). Máy chủ xét nhắc đến giờ mỗi 30 giây (`lib/remind.mjs`, dữ liệu `DATA/reminders.json`). Một máy dùng chung chỉ nhận nhắc của người bật thông báo sau cùng; đăng xuất thì tắt thông báo trên máy đó; tài khoản bị khóa không nhận. Khi mở app mà có nhắc chưa xem thì hiện dải báo ở đầu trang.
- **iPhone**: phải cài lên màn hình chính trước (Safari → Chia sẻ → Thêm vào MH chính, iOS 16.4 trở lên), mở từ biểu tượng đó rồi mới bật thông báo được. Android/máy tính bật ngay trong Chrome/Edge.
- **Tìm hiểu sâu**: tích ô **🔎 Tìm hiểu sâu** dưới ô chat, hoặc gõ câu bắt đầu "Tìm hiểu sâu…". AI dùng mô hình kỹ, tra tối đa 8 lượt, đọc kỹ tối đa 6 trang, viết báo cáo có Tóm tắt, các mục, "Chưa rõ" và "Nguồn" đánh số. Chỉ tìm hiểu doanh nghiệp, đại lý, đối thủ, hãng, sản phẩm, thị trường; không dò đời tư một người cụ thể.
- **Chi phí**: khoảng 9.000đ một lần với mô hình kỹ (khoảng 3.000đ nếu chọn mô hình thường), tính vào hạn mức của người hỏi, sổ chi phí ghi `research`. Mặc định 5 lần/người/ngày; chặn khi hạn mức chu kỳ còn không đủ hoặc ngân sách tháng đã dùng trên 90%.
- Quản trị → Cài đặt: bật/tắt Nhắc việc, bật/tắt Tìm hiểu sâu, mô hình (kỹ/thường), số lượt tìm (3–20), số trang đọc (1–10), số lần/người/ngày (0–50, 0 = tắt). Tắt tra mạng thì Tìm hiểu sâu cũng tắt.
- Kiểm thử: `node test/remind.mjs`, `node test/research.mjs`.

## Đọc link, biểu đồ, cài lên điện thoại (0.21.0)
- **Đọc link**: nhân viên dán link (bài báo, trang hãng, Google Docs/Sheets chia sẻ công khai, PDF, Excel/Word, ảnh) → AI tự đọc rồi trả lời. Máy chủ tự tải trang (`lib/link.mjs`): chỉ http/https cổng 80/443, chặn localhost, IP riêng, địa chỉ metadata, tên miền trỏ vào IP nội bộ (kiểm tra lại mỗi lần chuyển hướng), chặn tên miền của chính cổng; tối đa 8 MB, 15 giây, 30.000 chữ. Nội dung trang được đánh dấu là dữ liệu, AI không làm theo chỉ dẫn trong trang. Không tốn phí tra mạng, chỉ tốn token đọc chữ. Quản trị → Cài đặt: bật/tắt và số link tối đa mỗi câu (mặc định 3).
- **Biểu đồ**: AI trả khối ```` ```bieudo {json} ```` (cột, đường, tròn, cột ngang, cột chồng); trang vẽ SVG ngay trong câu trả lời (`public/chart.js`) và có nút **Tải ảnh PNG** để dán vào báo cáo/slide. Chưa làm file PowerPoint.
- **Cài lên điện thoại (PWA)**: `/manifest.webmanifest`, `/sw.js` (không lưu đệm dữ liệu, chỉ hiện trang "mất kết nối"), biểu tượng VT tự vẽ (`lib/icon.mjs`). Nút **📲 Cài lên điện thoại** ở góc trái dưới; iPhone: Safari → Chia sẻ → Thêm vào MH chính.
- Kiểm thử: `node test/link.mjs`.

## Bảng giá cho nhân viên bán hàng (0.20.0)

- Đoạn Apps Script (Quản trị → Hàng tồn → "Tạo mã gửi…") nay gửi luôn tab `Bảng giá` của bảng tính bán hàng cùng lượt với tab `Hàng tồn`, 15 phút một lần, cùng một mã gửi. Bảng giá lỗi thì vẫn nhận bảng tồn. Đã cài đoạn mã 0.18.0 thì tạo mã gửi mới rồi dán đè vào đúng tệp đó (hàm vẫn là `dayTonKho`, `caiLich`).
- Bố cục tab Bảng giá: dòng chỉ có tên hàng bị bỏ qua; dòng giá: A mã, B tên, C model, D giá, E giảm, F giá sau giảm, G ngày áp dụng, H chính sách. Một mã nhiều dòng = nhiều chính sách. Số giữ nguyên như bảng ghi (không tự quy đổi). Bảng có dòng tiêu đề ("Mã hàng", "Đơn giá", "Giá sau giảm"…) cũng đọc được.
- Công cụ `tra_gia` chỉ có ở tài khoản vai trò được chọn (mặc định **Nhân viên bán hàng**) và quản trị. Người khác hỏi giá thì AI nói tài khoản chưa được xem giá. Câu trả lời có giá luôn kèm giờ cập nhật bảng giá, ngày áp dụng và câu "Giá chốt xem ở banhang.workshub.cloud". Quản trị cao nhất đổi vai trò và địa chỉ xem giá chốt ở Quản trị → Hàng tồn → Bảng giá.
- Kiểm thử: `node test/stock.mjs`.

## Hàng tồn và thông số mã mới (0.18.0)

AI trả lời "còn hàng không, tồn bao nhiêu" theo bảng tồn mới nhất (công cụ `tra_ton_kho`), luôn kèm giờ cập nhật; bảng để quá lâu (mặc định 24 giờ) thì AI nói rõ số có thể đã cũ. Bảng tồn không có giá.

Máy chủ công ty có tường lửa nên AIGate không gọi thẳng Warehouse/Bravo. Có hai đường, dùng song song được:

- **Bảng tính tự gửi:** Quản trị → Hàng tồn → "Tạo mã gửi và đoạn mã cho bảng tính" (chỉ quản trị cao nhất). Dán đoạn Apps Script vào bảng tính có tab `Hàng tồn` (Tiện ích mở rộng → Apps Script), chạy hàm `caiLich` một lần và cấp quyền. Bảng tự gửi 15 phút một lần tới `/api/stock/push` bằng mã gửi riêng (máy chủ chỉ giữ mã đã băm, sai nhiều lần bị khóa như mã sao lưu). Không phải chia sẻ công khai bảng tính, AIGate không giữ khóa Google nào. Gửi trùng nội dung thì chỉ ghi giờ kiểm tra.
- **Tải tệp:** Quản trị → Hàng tồn → "Tải tệp tồn kho" (Excel/CSV xuất từ Bravo/Warehouse). Nhận bố cục có dòng tiêu đề ("Mã hàng", "Tên hàng", "ĐVT", "Kho", "Tồn cuối"/"Số lượng tồn"…; nhiều kho thì cộng theo mã) hoặc bố cục tab Hàng tồn (A mã, B tên, C ĐVT, D tồn, dòng nhóm có A trống). Ô tồn ghi "Có" nghĩa là còn nhiều hàng.

Mã có trong bảng tồn mà kho kiến thức (tài liệu gốc như danh mục sản phẩm + điều đã duyệt) chưa có thì AI tự tìm thông số trên mạng bằng mô hình thường + tìm kiếm web: ưu tiên trang hãng, bỏ mọi chữ giá/khuyến mãi, chỉ giữ link nguồn thật sự có trong kết quả tìm kiếm. Kết quả **chờ duyệt**: trong lúc đó AI vẫn dùng được nhưng luôn kèm nhãn "chưa duyệt"; quản trị sửa câu chữ rồi bấm Duyệt thì vào kho kiến thức chung (chặn nếu còn chữ giống giá). Mỗi 2 phút tìm một mã, tối đa 15 mã/ngày (đổi được), dừng khi ngân sách tháng đã dùng 90%. Chi phí ghi trong sổ chi phí là "Tự tìm thông số mã mới" (khoảng 1.000đ/mã). Một lần gửi mà ra hơn 30 mã mới (thường do chưa nạp danh mục) thì tạm dừng, nạp danh mục xong các mã đã có tự bỏ, hoặc bấm "Tìm thông số cho các mã đang tạm dừng".

Dữ liệu ở `DATA_DIR/stock/` (`current.json`, `history.jsonl`, `specs.json`, `config.json`).
Kiểm thử: `node test/stock.mjs`.

## Cập nhật an toàn, kho riêng tư (0.19.0)
- **Khóa chỉ đọc (deploy key):** bộ cài tạo `/etc/aigate/deploy_key` (chỉ root đọc được) và `/etc/aigate/deploy_key.pub`. Máy chủ kéo mã bằng khóa này qua SSH (cổng 22, không được thì 443 `ssh.github.com`, khóa máy chủ GitHub ghim cứng); khóa chưa được GitHub nhận thì kéo HTTPS không cần đăng nhập (chỉ chạy khi kho còn công khai).
- **Thư mục mã chỉ đọc:** `/opt/aigate` thuộc root; dịch vụ `aigate` chỉ ghi được `/var/lib/aigate` (`ReadWritePaths=/var/lib/aigate`). Lỗi trong cổng không sửa được mã của chính nó.
- **Nút Cập nhật:** cổng chỉ xếp lệnh `update-aigate` vào hàng đợi; bộ chạy lệnh root kéo mã, khóa lại thư mục mã, chép `ops.mjs` mới, khởi động lại. Máy chủ chưa chạy bộ cài 0.19.0 thì nút vẫn cập nhật kiểu cũ.
- **Bật lần đầu:** Cập nhật lên 0.19.0 → Hệ thống → mục *Cập nhật an toàn* → **Bật khóa an toàn** (cài lại hạ tầng, ngừng ~1 phút). Sau đó mục này hiện khóa công khai.
- **Chuyển kho sang riêng tư:** GitHub → kho → Settings → Deploy keys → Add deploy key, dán khóa công khai, **không** tick *Allow write access* → bấm **Kiểm tra khóa với GitHub** (phải ra "GitHub đã nhận khóa") → Settings → General → Danger Zone → Change visibility → Private → bấm Cập nhật thử.
- **Cập nhật theo:** "Bản mới nhất trên GitHub" (nhánh main, như trước) hoặc "Chỉ bản đã đánh số" (thẻ `v…` số lớn nhất). Đánh số một bản: `git tag v0.19.1 && git push origin v0.19.1`.
- **Cài lại hạ tầng** (nút ở tab Zalo trực, đổi tên miền) dùng mã đã kéo về máy chủ, không tải `install.sh` qua mạng, nên kho riêng tư vẫn chạy.
- Máy chủ **mới tinh** khi kho đã riêng tư: lệnh `curl …install.sh` không tải được; chép `install.sh` lên máy chủ, chạy `bash install.sh` một lần (sẽ dừng và in khóa), thêm khóa vào Deploy keys, chạy lại.
- Kiểm thử: `node test/update.mjs`.
- **Thứ tự bắt buộc:** Bật khóa an toàn **trước** khi chuyển kho sang riêng tư. Máy chủ còn bộ chạy lệnh cũ thì nút Bật khóa tải `install.sh` từ GitHub; kho đã riêng tư thì không tải được, giao diện báo "khóa an toàn CHƯA bật". Chỉ chuyển riêng tư khi **Kiểm tra khóa với GitHub** báo ✓.
- **Nếu lỗi, quay lại:**
  - Cập nhật báo không kéo được mã (kho riêng tư): GitHub → Settings → General → Change visibility → **Public**. Nút Cập nhật lại chạy qua HTTPS, không cần khóa. Máy chủ vẫn chạy bản đang có, không dừng.
  - Gỡ khóa thư mục mã (về như trước 0.19), chạy bằng root trên máy chủ:
    ```
    chown -R aigate:aigate /opt/aigate
    sed -i 's#^ReadWritePaths=.*#ReadWritePaths=/var/lib/aigate /opt/aigate#' /etc/systemd/system/aigate.service
    systemctl daemon-reload && systemctl restart aigate
    ```
    Khóa lại: bấm **Bật khóa an toàn** lần nữa.
  - Bản mới chạy lỗi, về bản trước: `git -C /opt/aigate log --oneline -5`, rồi `git -C /opt/aigate reset --hard <mã bản trước> && systemctl restart aigate`.
  - Dữ liệu ở `/var/lib/aigate`, không bước nào ở trên đụng tới.
