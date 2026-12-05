# 店内点餐小工具（lunch）

面向店内小伙伴日常点外卖 / 买饭的轻量级 Web 应用，手机端与微信内置浏览器开箱即用，无重型前端框架、零外部数据库依赖。

## 核心功能

- **菜单库**：支持带配图或纯文字菜品卡片、分类管理与备注；前端使用 Canvas 自动压缩图片后上传；菜品采用软停用（`active=0`）机制，不破坏历史点餐记录。
- **周 / 日排餐**：支持按天或一次性排完整周午餐；同一成员同一天同一餐自动覆盖（避免重复点单），支持个人口味备注与一键复制点餐清单（兼容 HTTP 环境下微信内降级复制）。
- **幸运大转盘（「随便」）**：内置 Canvas 绘制转盘，不知道吃什么时随机抽选菜品。
- **点餐记录与统计**：统计近 3 个月内已发生的点餐记录与偏好排行（严格只统计今天及之前，不把未来排餐混入统计）。
- **轻量口令保护**：通过 `.env` 配置全店共享口令，登录后下发 90 天签名 Cookie，刷新页面保持登录态。

## 技术栈

- **后端**：Python 3 + Flask (`>=3.0,<4.0`) + uWSGI (`>=2.0.24`)
- **数据库**：SQLite（开启 WAL 并发模式、外键约束、`Asia/Shanghai` 时区），核心 3 张表：`members`、`dishes`、`orders`
- **前端**：原生 HTML / CSS / JavaScript（移动端适配、底部 4 标签页：菜单 / 点餐 / 转盘 / 统计）
- **部署与备份**：`systemd` 托管 `uWSGI` + `cron` 每日热备脚本

## 目录结构

| 文件 / 目录 | 说明 |
| :--- | :--- |
| `app.py` | Flask 后端 API、口令登录（90 天签名 Cookie）、图片格式与大小校验 |
| `db.py` | SQLite 连接（WAL 模式、外键、`Asia/Shanghai` 时区）与读写查询逻辑 |
| `schema.sql` | 数据库表结构定义（`members`、`dishes`、`orders`） |
| `static/index.html` | 页面结构与弹窗（菜单 / 点餐 / 转盘 / 统计） |
| `static/style.css` | 界面配色、移动端适配与卡片样式 |
| `static/app.js` | 前端交互（Canvas 压图上传、周/日排餐、清单复制、Canvas 转盘、统计图表） |
| `requirements.txt` | Python 依赖清单 |
| `.env.example` | 环境变量配置示例（口令、签名密钥等） |
| `uwsgi.ini` | uWSGI 启动配置与静态文件/上传图片映射 |
| `lunch.service` | `systemd` 服务配置模板 |
| `backup.sh` | 每日定时热备脚本（`sqlite3 .backup` + `uploads/` 打包，默认保留 30 份） |
| `test_api.py` | 后端接口自动化测试脚本（使用临时库，不污染真实数据） |
| `DEPLOY.md` | 从零部署到 Linux VPS 的完整步骤与验收清单 |

## 本地快速运行

### 1. 创建虚拟环境并安装依赖

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

### 2. 配置环境变量（可选）

```bash
cp .env.example .env
# 按需修改 .env 中的 LUNCH_PASSCODE（登录口令）与 LUNCH_SECRET_KEY（签名密钥）
```

### 3. 启动本地预览

```bash
# 首次体验可加 LUNCH_SEED_DEMO=1 自动写入示例成员与菜品
LUNCH_SEED_DEMO=1 .venv/bin/python app.py
```

启动后在浏览器访问 `http://127.0.0.1:8080`（同一局域网下手机可访问 `http://<本机局域网IP>:8080`）。

### 4. 运行后端接口自测

```bash
.venv/bin/python test_api.py
```

## 生产部署与维护

完整的 Linux VPS 部署流程（独立非 root 用户、`systemd` 开机自启、防火墙放行、`cron` 自动备份与验收清单）请见 [`DEPLOY.md`](./DEPLOY.md)。

### 常用代码更新命令示例

> **微信缓存提醒**：如果修改了 `static/style.css` 或 `static/app.js`，记得把 `static/index.html` 中引用的版本号（如 `?v=1`）递增，避免微信内置浏览器读取旧缓存。

```bash
# 1. 同步代码到服务器（排除虚拟环境、数据库、上传图片与敏感配置）
rsync -avz \
  --exclude '.venv' \
  --exclude '.git' \
  --exclude 'data/*.db*' \
  --exclude 'uploads/*' \
  --exclude '.env' \
  --exclude '__pycache__' \
  --exclude 'vps_before_deploy.txt' \
  --exclude '.DS_Store' \
  ./ root@<YOUR_VPS_IP>:/opt/lunch/

# 2. 修正权限并重启服务
ssh root@<YOUR_VPS_IP> "chown -R lunch:lunch /opt/lunch && systemctl restart lunch && systemctl is-active lunch"
```

### 常用运维命令

```bash
# 查看服务状态与近期日志
ssh root@<YOUR_VPS_IP> "systemctl status lunch --no-pager"
ssh root@<YOUR_VPS_IP> "journalctl -u lunch -n 50 --no-pager"

# 手动触发一次数据库与图片热备
ssh root@<YOUR_VPS_IP> "sudo -u lunch /opt/lunch/backup.sh && ls -lh /var/backups/lunch/"
```

## 设计约定与扩展方向

- **已预留餐次字段**：`orders.meal` 默认值为 `lunch`，后续扩展晚饭/加餐无需改动表结构。
- **防重复点单**：数据库层通过 `UNIQUE(member_id, date, meal)` 保证每人每天每餐仅保留一条记录，再次点餐自动覆盖。
- **可扩展方向**：接入域名与 Caddy 自动 HTTPS（提升剪贴板复制与 PWA 体验）、开放晚饭切换、价格记账、每日点餐截止提醒。
