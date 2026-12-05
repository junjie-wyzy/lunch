#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/lunch}"
DB_PATH="${APP_DIR}/data/lunch.db"
UPLOADS_DIR="${APP_DIR}/uploads"
# 备份目录放在数据目录之外
BACKUP_DIR="${BACKUP_DIR:-/var/backups/lunch}"
KEEP_DAYS=30

mkdir -p "${BACKUP_DIR}"

STAMP="$(date +%Y%m%d_%H%M%S)"
DB_BACKUP="${BACKUP_DIR}/lunch_${STAMP}.db"
IMG_BACKUP="${BACKUP_DIR}/uploads_${STAMP}.tar.gz"

# 1. SQLite 在线热备份（不会锁死或损坏数据库）
if [ -f "${DB_PATH}" ]; then
  sqlite3 "${DB_PATH}" ".backup '${DB_BACKUP}'"
fi

# 2. 同步打包菜品图片目录
if [ -d "${UPLOADS_DIR}" ]; then
  tar -czf "${IMG_BACKUP}" -C "${APP_DIR}" uploads
fi

# 3. 保留最近 30 份备份，清理旧文件
ls -1t "${BACKUP_DIR}"/lunch_*.db 2>/dev/null | tail -n +$((KEEP_DAYS + 1)) | xargs -r rm -f
ls -1t "${BACKUP_DIR}"/uploads_*.tar.gz 2>/dev/null | tail -n +$((KEEP_DAYS + 1)) | xargs -r rm -f

echo "[$(date '+%F %T')] Backup done: ${DB_BACKUP}"
