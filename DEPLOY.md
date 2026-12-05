# 店内点餐小工具 · 部署与验收手册

## 0. 动手前的保险做法（务必先做！）

1. **在 VPS 控制台打一个整机快照**，出任何问题都能一键回滚。
2. **记录当前监听端口与防火墙规则**，存到本地备份：
   ```bash
   ss -tlnp > ~/before_ports.txt
   # 看你机器用的是 ufw 还是 firewalld / iptables，记下当前规则
   sudo ufw status verbose 2>/dev/null || sudo iptables -S
   ```
3. 确认 `8080` 端口没有被现有服务占用（如果已占用，把下面和 `uwsgi.ini` 中的 `8080` 换成其他空闲端口）。

---

## 1. 本地试用（在你自己的 Mac 上）

```bash
cd ~/Projects/lunch
# 首次本地演示可以加 LUNCH_SEED_DEMO=1 自动灌入示例成员和菜品
LUNCH_SEED_DEMO=1 .venv/bin/python app.py
```

- 电脑浏览器打开：`http://127.0.0.1:8080`
- 同一 Wi-Fi 下手机微信打开：`http://<你电脑的局域网IP>:8080`
- 默认体验口令：`chifan888`

---

## 2. 上传并部署到 VPS（零干扰现有服务）

### 2.1 创建独立非 root 用户与目录

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin lunch || true
sudo mkdir -p /opt/lunch /var/backups/lunch
sudo chown -R lunch:lunch /opt/lunch /var/backups/lunch
```

### 2.2 上传代码（在你本机 Mac 执行）

```bash
rsync -avz --exclude '.venv' --exclude 'data/*.db*' --exclude '__pycache__' \
  ~/Projects/lunch/ root@你的VPS_IP:/opt/lunch/
```

上传后在 VPS 上修正目录归属与脚本权限：

```bash
sudo chown -R lunch:lunch /opt/lunch
sudo chmod +x /opt/lunch/backup.sh
```

### 2.3 安装独立 Python 虚拟环境

```bash
# Ubuntu / Debian 如未装 venv 或编译工具（uWSGI 需要）：
sudo apt-get update && sudo apt-get install -y python3-venv python3-dev gcc sqlite3

sudo -u lunch python3 -m venv /opt/lunch/.venv
sudo -u lunch /opt/lunch/.venv/bin/pip install --upgrade pip
sudo -u lunch /opt/lunch/.venv/bin/pip install -r /opt/lunch/requirements.txt
```

### 2.4 配置口令与固定密钥（`.env`）

```bash
sudo -u lunch cp /opt/lunch/.env.example /opt/lunch/.env
# 生成一个随机 SECRET_KEY 填进去，并修改 LUNCH_PASSCODE 为无关紧要的短口令
python3 -c "import secrets; print(secrets.token_hex(32))"
sudo -u lunch nano /opt/lunch/.env
sudo chmod 600 /opt/lunch/.env
```

### 2.5 配置 systemd 开机自启

```bash
sudo cp /opt/lunch/lunch.service /etc/systemd/system/lunch.service
sudo systemctl daemon-reload
sudo systemctl enable --now lunch
sudo systemctl status lunch
```

### 2.6 防火墙仅“追加”放行 8080 端口

- **VPS 控制台安全组**：新增一条入站规则放行 TCP `8080`。
- **系统防火墙**（只加这一条，不要重置）：
  ```bash
  # 如果用 ufw：
  sudo ufw allow 8080/tcp
  # 如果用 firewalld：
  # sudo firewall-cmd --permanent --add-port=8080/tcp && sudo firewall-cmd --reload
  ```

### 2.7 立即验证现有 VPN 未受影响

部署并放行端口后，**立刻用手机连一次 VPN**，确认一切正常。

---

## 3. 配置每日自动备份（cron）

```bash
sudo crontab -u lunch -e
```

加入一行（每天凌晨 03:30 备份，保留最近 30 份）：

```cron
30 3 * * * /opt/lunch/backup.sh >> /var/backups/lunch/backup.log 2>&1
```

手动试跑一次并验证备份文件可用：

```bash
sudo -u lunch /opt/lunch/backup.sh
sqlite3 /var/backups/lunch/lunch_*.db "SELECT count(*) FROM orders;"
```

---

## 4. 上线验收清单

- [ ] 手机微信内置浏览器能打开 `http://VPS_IP:8080`
- [ ] 输口令后刷新页面仍保持登录
- [ ] 周一能一次性排完整周
- [ ] 同一个格子再点一次是覆盖，不会重复
- [ ] 复制清单在微信里能成功（两种格式均核对）
- [ ] 转盘结果和指针位置一致
- [ ] 停用菜品后，历史记录仍显示菜名
- [ ] `sudo systemctl restart lunch` 或重启 VPS 后服务自动恢复
- [ ] 备份文件能真正恢复
- [ ] 手机连一次 VPN 确认不受影响
