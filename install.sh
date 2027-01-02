#!/usr/bin/env bash
# Cài / cập nhật AIGate trên máy chủ Linux (CentOS/Rocky/Alma 9 hoặc Ubuntu/Debian).
# Chạy bằng root:
#   curl -fsSL https://raw.githubusercontent.com/AdamAvaAdam/AIGate/main/install.sh | bash
# Tên miền riêng (không bắt buộc):  ... | DOMAIN=ai.viettuan.vn bash
# Kho riêng tư: máy chủ kéo mã bằng khóa chỉ đọc /etc/aigate/deploy_key (thêm khóa .pub vào Deploy keys của kho).
set -euo pipefail

REPO="${REPO:-https://github.com/AdamAvaAdam/AIGate.git}"
APP=/opt/aigate
DATA=/var/lib/aigate
PORT=5200
KEYDIR=/etc/aigate
KEY=$KEYDIR/deploy_key
SSH_URLS="${AIGATE_SSH_URLS:-git@github.com:AdamAvaAdam/AIGate.git ssh://git@ssh.github.com:443/AdamAvaAdam/AIGate.git}"
GH_HOSTKEY="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl"
# AIGATE_SSH_URLS / AIGATE_KNOWN_HOSTS chỉ dùng khi kiểm thử với máy git giả.
KNOWN_LINES="${AIGATE_KNOWN_HOSTS:-$(printf 'github.com %s\n[ssh.github.com]:443 %s\n' "$GH_HOSTKEY" "$GH_HOSTKEY")}"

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
  dnf install -y git curl tar xz openssh-clients
  if ! node_ok; then
    dnf module reset -y nodejs >/dev/null 2>&1 || true
    dnf module install -y nodejs:22/common || dnf module install -y nodejs:20/common || true
  fi
else
  export DEBIAN_FRONTEND=noninteractive
  if ! command -v git >/dev/null || ! command -v xz >/dev/null || ! command -v ssh-keygen >/dev/null; then
    apt-get -o DPkg::Lock::Timeout=600 -o Acquire::ForceIPv4=true -o Acquire::http::Timeout=20 update -y || true
    apt-get -o DPkg::Lock::Timeout=600 install -y git curl ca-certificates xz-utils openssh-client
  fi
fi
node_ok || install_node_tarball
export PATH=/usr/local/bin:$PATH
node -v
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || { echo "Cần Node.js 20 trở lên"; exit 1; }

say "Khóa chỉ đọc để kéo mã từ GitHub (dùng khi kho riêng tư)"
mkdir -p "$KEYDIR"; chmod 755 "$KEYDIR"
printf '%s\n' "$KNOWN_LINES" > "$KEYDIR/github_known_hosts"; chmod 644 "$KEYDIR/github_known_hosts"
[ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N '' -C "aigate-chi-doc@$(hostname)" -f "$KEY"
chmod 600 "$KEY"; chmod 644 "$KEY.pub"
SSHCMD="ssh -i $KEY -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$KEYDIR/github_known_hosts -o HostKeyAlgorithms=ssh-ed25519 -o ConnectTimeout=15"

say "Tải mã AIGate"
git config --system --get-all safe.directory 2>/dev/null | grep -qx "$APP" || git config --system --add safe.directory "$APP"
fetch_code() {
  local u
  for u in $SSH_URLS; do git -C "$APP" -c core.sshCommand="$SSHCMD" fetch -q --prune "$u" '+refs/heads/main:refs/remotes/origin/main' '+refs/tags/*:refs/tags/*' 2>/dev/null && return 0; done
  GIT_TERMINAL_PROMPT=0 git -C "$APP" -c credential.helper= fetch -q --prune "$REPO" '+refs/heads/main:refs/remotes/origin/main' '+refs/tags/*:refs/tags/*'
}
no_access() {
  echo; echo "Không kéo được mã từ GitHub. Nếu kho đã riêng tư: thêm khóa dưới đây vào kho AIGate → Settings → Deploy keys (KHÔNG tick quyền ghi), rồi chạy lại."
  cat "$KEY.pub"; exit 1
}
if [ "${AIGATE_SKIP_FETCH:-}" = 1 ] && [ -d "$APP/.git" ]; then
  echo "Mã đã được bộ chạy lệnh kéo về, bỏ qua bước tải."
elif [ -d "$APP/.git" ]; then
  fetch_code || no_access
  git -C "$APP" reset -q --hard origin/main
else
  rm -rf "$APP"
  ok=0
  for u in $SSH_URLS; do GIT_SSH_COMMAND="$SSHCMD" git clone -q "$u" "$APP" 2>/dev/null && { ok=1; break; }; rm -rf "$APP"; done
  [ $ok = 1 ] || GIT_TERMINAL_PROMPT=0 git clone -q "$REPO" "$APP" || no_access
  git -C "$APP" remote set-url origin "$REPO"
fi

say "Tạo người dùng hệ thống và thư mục dữ liệu"
id aigate >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /sbin/nologin aigate
mkdir -p "$DATA"; chown -R aigate:aigate "$DATA"; chmod 700 "$DATA"
# Thư mục mã thuộc root, cổng AI chỉ đọc được: lỗi trong app không sửa được mã của chính nó.
chown -R root:root "$APP"; chmod -R u+rwX,go+rX,go-w "$APP"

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
ReadWritePaths=$DATA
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
	# 0.55.1: không nén luồng trả lời dạng stream (text/event-stream), để dòng trạng thái tới điện thoại ngay
	encode {
		gzip
		match {
			header Content-Type text/html*
			header Content-Type text/css*
			header Content-Type text/plain*
			header Content-Type text/csv*
			header Content-Type application/javascript*
			header Content-Type application/json*
			header Content-Type image/svg+xml*
		}
	}
	# file Excel/CSV lớn tới 200 MB (Quản trị → Cài đặt, tối đa 500 MB)
	request_body {
		max_size 520MB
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
			flush_interval -1
			transport http {
				read_timeout 30m
				write_timeout 30m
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
echo " Lần sau cập nhật: Quản trị → Hệ thống → Cập nhật bản mới từ GitHub."
echo " Khóa chỉ đọc của máy chủ (thêm vào Deploy keys của kho nếu kho riêng tư):"
echo " $(cat "$KEY.pub")"
echo "============================================================"
