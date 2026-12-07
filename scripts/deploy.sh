#!/bin/bash
# ============================================================
# 简记部署脚本（本地运行）
# 流程：停止服务 → 备份数据库（停机后复制，保证一致性）→
#       上传新包 → 启动 → 健康检查
# 用法：
#   scripts/deploy.sh [jar路径]
#   默认 jar：server/target/jianji-ledger.jar
# 依赖：
#   - 本地 askpass 脚本（SSH 密码认证），默认 /tmp/askpass.sh，
#     可用 DEPLOY_ASKPASS 覆盖。密码不入仓库。
#   - 目标机 systemd 服务名 plainbook，数据目录 /opt/plainbook
# ============================================================
set -euo pipefail

SERVER="${DEPLOY_HOST:-101.201.33.254}"
REMOTE_USER="${DEPLOY_USER:-root}"
REMOTE_DIR="${DEPLOY_DIR:-/opt/plainbook}"
JAR="${1:-server/target/jianji-ledger.jar}"
ASKPASS="${DEPLOY_ASKPASS:-/tmp/askpass.sh}"
SERVICE="${DEPLOY_SERVICE:-plainbook}"
# 服务器上 systemd ExecStart 指向的实际运行包（与仓库内构建产物名解耦）
REMOTE_JAR="${DEPLOY_REMOTE_JAR:-$REMOTE_DIR/plainbook.jar}"

[ -f "$JAR" ] || { echo "✗ jar 不存在：$JAR（先 mvn -DskipTests package）"; exit 1; }
[ -x "$ASKPASS" ] || { echo "✗ askpass 脚本不存在：$ASKPASS"; exit 1; }
TS=$(date +%Y%m%d-%H%M%S)

export SSH_ASKPASS="$ASKPASS" SSH_ASKPASS_REQUIRE=force DISPLAY=:0
SSH_OPTS=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null)

run() { ssh "${SSH_OPTS[@]}" "$REMOTE_USER@$SERVER" "$@"; }
push() { scp "${SSH_OPTS[@]}" "$1" "$REMOTE_USER@$SERVER:$2"; }

echo "== 1/6 停止服务（H2 独占锁，停机后备份才一致）"
run "systemctl stop $SERVICE"

echo "== 2/6 备份数据库"
run "set -e; cd $REMOTE_DIR/data; for f in jianji.mv.db; do [ -f \$f ] && cp -v \$f \$f.bak-$TS; done; ls -lh $REMOTE_DIR/data"

echo "== 3/6 上传新包"
push "$JAR" "$REMOTE_JAR.new"
run "mv $REMOTE_JAR.new $REMOTE_JAR && ls -lh $REMOTE_JAR"

echo "== 4/6 启动服务"
run "systemctl start $SERVICE"

echo "== 5/6 健康检查"
OK=""
for i in $(seq 1 30); do
  if run "curl -sf http://127.0.0.1:8080/api/v1/health" >/dev/null 2>&1; then OK=1; break; fi
  sleep 2
done
[ -n "$OK" ] || { echo "✗ 服务未恢复，查看：journalctl -u $SERVICE -n 50"; exit 1; }
echo "✓ 服务健康"

echo "== 6/6 最近迁移日志（确认 Flyway 版本符合预期）"
run "journalctl -u $SERVICE --no-pager -n 60 | grep -E 'Migrating schema|validated|up to date' | tail -4 || true"
echo "部署完成。回滚方式："
echo "  run: systemctl stop $SERVICE"
echo "  cp $REMOTE_DIR/data/jianji.mv.db.bak-$TS $REMOTE_DIR/data/jianji.mv.db"
echo "  systemctl start $SERVICE"
