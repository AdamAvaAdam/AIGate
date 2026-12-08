#!/usr/bin/env bash
# Cài / cập nhật AIGate trên máy chủ Linux (CentOS/Rocky/Alma 9 hoặc Ubuntu/Debian).
# Chạy bằng root:
#   curl -fsSL https://raw.githubusercontent.com/AdamAvaAdam/AIGate/main/install.sh | bash
# Tên miền riêng (không bắt buộc):  ... | DOMAIN=ai.viettuan.vn bash
set -euo pipefail

REPO="${REPO:-https://github.com/AdamAvaAdam/AIGate.git}"
APP=/opt/aigate
DATA=/var/lib/aigate
PORT=5200

say() { echo -e "\n\033[1;32m==> $*\033[0m"; }
trap 'echo -e "\n\033[1;31m!!! LOI o dong $LINENO: $BASH_COMMAND\033[0m\nChup man hinh nay gui Claude."' ERR
[ "$(id -u)" = 0 ] || { echo "Cần chạy bằng root"; exit 1; }

if command -v dnf >/dev/null; then PM=dnf; elif command -v apt-get >/dev/null; then PM=apt; else echo "Hệ điều hành chưa hỗ trợ"; exit 1; fi

if [ ! -f /swapfile ] && [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 2000000 ]; then
  say "Tạo bộ nhớ phụ (swap) 1GB cho máy RAM nhỏ"
  (fallocate -l 1G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=1024) && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile && echo '/swapfile none swap sw 0 0' >>/etc/fstab || true
fi

say "Cài git, Node.js (có thể mất vài phút)"
node_ok() { command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]; }
install_node_tarball() {
  # Tải Node.js 22 bản chính thức từ nodejs.org (không phụ thuộc kho gói của hệ điều hành)
  local base=https://nodejs.org/dist/latest-v22.x
  local f; f="$(curl -fsSL $base/SHASUMS256.txt | awk '/linux-x64.tar.xz$/{print $2; exit}')"
  [ -n "$f" ] || return 1
  curl -fsSL "$base/$f" -o /tmp/node.tar.xz
  tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1
  rm -f /tmp/node.tar.xz
  hash -r
}
if [ "$PM" = dnf ]; then
  dnf install -y git curl tar xz
  if ! node_ok; then
    dnf module reset -y nodejs >/dev/null 2>&1 || true
    dnf module install -y nodejs:22/common || dnf module install -y nodejs:20/common || true
  fi
else
  export DEBIAN_FRONTEND=noninteractive
  if ! command -v git >/dev/null || ! command -v xz >/dev/null; then
    apt-get -o DPkg::Lock::Timeout=600 -o Acquire::ForceIPv4=true -o Acquire::http::Timeout=20 update -y || true
    apt-get -o DPkg::Lock::Timeout=600 install -y git curl ca-certificates xz-utils
  fi
fi
node_ok || install_node_tarball
export PATH=/usr/local/bin:$PATH
node -v
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || { echo "Cần Node.js 20 trở lên"; exit 1; }

say "Tải mã AIGate"
git config --system --get-all safe.directory 2>/dev/null | grep -qx "$APP" || git config --system --add safe.directory "$APP"
if [ -d "$APP/.git" ]; then git -C "$APP" fetch -q origin && git -C "$APP" reset -q --hard origin/HEAD; else rm -rf "$APP"; git clone -q "$REPO" "$APP"; fi

say "Tạo người dùng hệ thống và thư mục dữ liệu"
id aigate >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /sbin/nologin aigate
mkdir -p "$DATA"; chown -R aigate:aigate "$DATA" "$APP"; chmod 700 "$DATA"

say "Tạo dịch vụ chạy nền"
cat >/etc/systemd/system/aigate.service <<EOF
[Unit]
Description=AIGate - Cong AI Viet Tuan
StartLimitIntervalSec=0
After=network-online.target
Wants=network-online.target

[Service]
User=aigate
Group=aigate
Environment=PORT=$PORT
Environment=HOST=127.0.0.1
Environment=DATA_DIR=$DATA
Environment=HOME=$DATA
WorkingDirectory=$APP
ExecStart=$(command -v node) $APP/server.mjs
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA $APP
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable aigate >/dev/null 2>&1
systemctl restart aigate

say "Bộ chạy lệnh quản trị (hàng đợi, danh sách lệnh cố định)"
mkdir -p "$DATA/ops/queue" "$DATA/ops/results" /usr/local/lib/aigate-ops
chown -R aigate:aigate "$DATA/ops"
install -o root -g root -m 0644 "$APP/ops/ops.mjs" /usr/local/lib/aigate-ops/ops.mjs
cat >/etc/systemd/system/aigate-ops.service <<EOF
[Unit]
Description=AIGate - chay lenh quan tri tu hang doi

[Service]
Type=oneshot
ExecStart=$(command -v node) /usr/local/lib/aigate-ops/ops.mjs
TimeoutStartSec=40min
EOF
cat >/etc/systemd/system/aigate-ops.path <<EOF
[Unit]
Description=AIGate - theo doi hang doi lenh

[Path]
DirectoryNotEmpty=$DATA/ops/queue

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now aigate-ops.path >/dev/null 2>&1

say "Cài Caddy (HTTPS tự động)"
if ! command -v caddy >/dev/null; then
  # Tải thẳng bản chính thức (không qua kho gói, tránh treo apt/dnf)
  curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=amd64" -o /usr/local/bin/caddy
  chmod +x /usr/local/bin/caddy
  /usr/local/bin/caddy version
fi
CADDY_BIN="$(command -v caddy)"
id caddy >/dev/null 2>&1 || useradd --system --home-dir /var/lib/caddy --create-home --shell /usr/sbin/nologin caddy 2>/dev/null || useradd --system --home-dir /var/lib/caddy --create-home --shell /sbin/nologin caddy
mkdir -p /etc/caddy
if [ ! -f /etc/systemd/system/caddy.service ] && [ ! -f /lib/systemd/system/caddy.service ] && [ ! -f /usr/lib/systemd/system/caddy.service ]; then
cat >/etc/systemd/system/caddy.service <<UNIT
[Unit]
Description=Caddy
After=network-online.target
Wants=network-online.target

[Service]
User=caddy
Group=caddy
ExecStart=$CADDY_BIN run --environ --config /etc/caddy/Caddyfile
ExecReload=$CADDY_BIN reload --config /etc/caddy/Caddyfile --force
TimeoutStopSec=5s
LimitNOFILE=1048576
AmbientCapabilities=CAP_NET_BIND_SERVICE
Restart=on-failure

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
fi

for svc in lsws lshttpd openlitespeed nginx httpd apache2; do
  if systemctl is-active --quiet "$svc" 2>/dev/null; then echo "Tắt $svc để nhường cổng 80/443 cho cổng AI"; systemctl stop "$svc"; systemctl disable "$svc" >/dev/null 2>&1 || true; fi
done
pkill -f lshttpd 2>/dev/null || true

IP="$(curl -4fsS https://api.ipify.org || hostname -I | awk '{print $1}')"
# Tên miền riêng: lệnh cài có DOMAIN=..., hoặc tên miền anh lưu ở Quản trị → Hệ thống (ghi vào $DATA/domain.txt)
if [ -z "${DOMAIN:-}" ] && [ -f "$DATA/domain.txt" ]; then DOMAIN="$(tr -cd 'a-z0-9.-' < "$DATA/domain.txt")"; fi
SSLIP="${IP//./-}.sslip.io"
if [ -n "${DOMAIN:-}" ]; then SITE="$DOMAIN, $SSLIP"; MAIN="$DOMAIN"; else SITE="$SSLIP"; MAIN="$SSLIP"; fi
cat >/etc/caddy/Caddyfile <<EOF
$SITE {
	encode gzip
	request_body {
		max_size 64MB
	}
	# Bản trực Zalo AI (dịch vụ riêng, cổng 5300)
	handle_path /zalo/* {
		reverse_proxy 127.0.0.1:5300 {
			transport http {
				read_timeout 5m
				write_timeout 5m
			}
		}
	}
	handle {
		reverse_proxy 127.0.0.1:$PORT {
			transport http {
				read_timeout 5m
				write_timeout 5m
			}
		}
	}
	header {
		Strict-Transport-Security "max-age=31536000"
	}
}
EOF
if command -v getenforce >/dev/null && [ "$(getenforce)" = Enforcing ]; then setsebool -P httpd_can_network_connect 1 || true; fi
systemctl enable caddy >/dev/null 2>&1
systemctl restart caddy

say "Mở cổng tường lửa 80/443"
if command -v firewall-cmd >/dev/null && systemctl is-active --quiet firewalld; then
  firewall-cmd -q --permanent --add-service=http --add-service=https && firewall-cmd -q --reload
elif command -v ufw >/dev/null && ufw status | grep -q active; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
fi

sleep 3
systemctl is-active --quiet aigate || { journalctl -u aigate -n 30 --no-pager; echo "AIGate chưa chạy được"; exit 1; }
curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null && echo "AIGate đang chạy."

echo
echo "============================================================"
echo " Địa chỉ cổng:  https://$MAIN"
if [ -f "$DATA/setup-code.txt" ]; then
echo " MÃ THIẾT LẬP:  $(cat "$DATA/setup-code.txt")   (dùng 1 lần khi tạo tài khoản quản trị)"
fi
echo " Lần sau cập nhật: chạy lại đúng lệnh cài này."
echo "============================================================"
