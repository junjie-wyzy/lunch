import hmac
import os
import re
import sqlite3
import uuid
from datetime import timedelta
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory, session
from werkzeug.exceptions import RequestEntityTooLarge

import db

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = BASE_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def load_dotenv_file() -> None:
    env_file = BASE_DIR / ".env"
    if not env_file.exists():
        return
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


load_dotenv_file()

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config["SECRET_KEY"] = os.environ.get(
    "LUNCH_SECRET_KEY", "dev-fixed-secret-key-change-in-production"
)
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(days=90)
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = False
app.config["MAX_CONTENT_LENGTH"] = 2 * 1024 * 1024  # 2MB

PASSCODE = os.environ.get("LUNCH_PASSCODE", "chifan888")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
ALLOWED_EXTS = {".jpg", ".jpeg", ".png", ".webp"}

db.init_db()
if os.environ.get("LUNCH_SEED_DEMO") == "1":
    db.seed_demo_data()


def detect_image_ext(header: bytes) -> str | None:
    if header.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return ".webp"
    return None


@app.errorhandler(RequestEntityTooLarge)
def handle_file_too_large(_err):
    return jsonify({"error": "图片不能超过 2MB"}), 413


@app.before_request
def require_auth():
    if not request.path.startswith("/api/"):
        return None
    if request.path in ("/api/login", "/api/auth", "/api/logout"):
        return None
    if not session.get("authed"):
        return jsonify({"error": "请先输入口令登录"}), 401
    return None


# ---------- Pages & Uploads ----------

@app.route("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


@app.route("/uploads/<path:filename>")
def serve_upload(filename: str):
    return send_from_directory(UPLOAD_DIR, filename)


# ---------- Auth ----------

@app.route("/api/auth", methods=["GET"])
def api_auth_status():
    return jsonify({"authed": bool(session.get("authed")), "today": db.today_str()})


@app.route("/api/login", methods=["POST"])
def api_login():
    data = request.get_json(silent=True) or {}
    code = str(data.get("passcode", "")).strip()
    if not code or not hmac.compare_digest(code, PASSCODE):
        return jsonify({"error": "口令不正确"}), 401
    session.permanent = True
    session["authed"] = True
    return jsonify({"ok": True, "today": db.today_str()})


@app.route("/api/logout", methods=["POST"])
def api_logout():
    session.clear()
    return jsonify({"ok": True})


# ---------- Members ----------

@app.route("/api/members", methods=["GET"])
def api_list_members():
    include_inactive = request.args.get("all") == "1"
    return jsonify({"members": db.list_members(include_inactive=include_inactive)})


@app.route("/api/members", methods=["POST"])
def api_create_member():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    color = str(data.get("color", "#FF6B35")).strip() or "#FF6B35"
    if not name:
        return jsonify({"error": "成员名字不能为空"}), 400
    try:
        member = db.create_member(name=name, color=color)
        return jsonify({"member": member}), 201
    except sqlite3.IntegrityError:
        return jsonify({"error": f"成员「{name}」已存在"}), 409


@app.route("/api/members", methods=["PUT"])
@app.route("/api/members/<int:member_id>", methods=["PUT"])
def api_update_member(member_id: int | None = None):
    data = request.get_json(silent=True) or {}
    target_id = member_id if member_id is not None else data.get("id")
    if not target_id:
        return jsonify({"error": "缺少成员 id"}), 400
    name = data.get("name")
    if name is not None and not str(name).strip():
        return jsonify({"error": "成员名字不能为空"}), 400
    try:
        member = db.update_member(
            member_id=int(target_id),
            name=str(name) if name is not None else None,
            color=str(data["color"]) if "color" in data else None,
            active=int(bool(data["active"])) if "active" in data else None,
        )
    except sqlite3.IntegrityError:
        return jsonify({"error": "该成员名字已存在"}), 409
    if not member:
        return jsonify({"error": "成员不存在"}), 404
    return jsonify({"member": member})


# ---------- Dishes ----------

@app.route("/api/dishes", methods=["GET"])
def api_list_dishes():
    include_inactive = request.args.get("all") == "1"
    return jsonify({"dishes": db.list_dishes(include_inactive=include_inactive)})


@app.route("/api/dishes", methods=["POST"])
def api_create_dish():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    if not name:
        return jsonify({"error": "菜品名称不能为空"}), 400
    category = str(data.get("category", "其他")).strip() or "其他"
    image = str(data.get("image", "")).strip()
    note = str(data.get("note", "")).strip()
    dish = db.create_dish(name=name, category=category, image=image, note=note)
    return jsonify({"dish": dish}), 201


@app.route("/api/dishes", methods=["PUT"])
@app.route("/api/dishes/<int:dish_id>", methods=["PUT"])
def api_update_dish(dish_id: int | None = None):
    data = request.get_json(silent=True) or {}
    target_id = dish_id if dish_id is not None else data.get("id")
    if not target_id:
        return jsonify({"error": "缺少菜品 id"}), 400
    name = data.get("name")
    if name is not None and not str(name).strip():
        return jsonify({"error": "菜品名称不能为空"}), 400
    dish = db.update_dish(
        dish_id=int(target_id),
        name=str(name) if name is not None else None,
        category=str(data["category"]) if "category" in data else None,
        image=str(data["image"]) if "image" in data else None,
        note=str(data["note"]) if "note" in data else None,
        active=int(bool(data["active"])) if "active" in data else None,
    )
    if not dish:
        return jsonify({"error": "菜品不存在"}), 404
    return jsonify({"dish": dish})


# ---------- Upload ----------

@app.route("/api/upload", methods=["POST"])
def api_upload():
    file = request.files.get("file")
    if not file or not file.filename:
        return jsonify({"error": "未选择图片文件"}), 400

    orig_ext = Path(file.filename).suffix.lower()
    if orig_ext not in ALLOWED_EXTS:
        return jsonify({"error": "只支持 jpg、png、webp 格式图片"}), 400

    content = file.read()
    if len(content) == 0:
        return jsonify({"error": "上传文件为空"}), 400
    if len(content) > 2 * 1024 * 1024:
        return jsonify({"error": "图片不能超过 2MB"}), 413

    real_ext = detect_image_ext(content[:16])
    if not real_ext:
        return jsonify({"error": "文件内容不是有效的 jpg/png/webp 图片"}), 400

    filename = f"{uuid.uuid4().hex}{real_ext}"
    (UPLOAD_DIR / filename).write_bytes(content)
    return jsonify({"filename": filename, "url": f"/uploads/{filename}"}), 201


# ---------- Orders ----------

@app.route("/api/orders", methods=["GET"])
def api_list_orders():
    date_from = request.args.get("from") or None
    date_to = request.args.get("to") or None
    member_raw = request.args.get("member") or None
    meal = request.args.get("meal") or "lunch"

    if date_from and not DATE_RE.match(date_from):
        return jsonify({"error": "from 日期格式需为 YYYY-MM-DD"}), 400
    if date_to and not DATE_RE.match(date_to):
        return jsonify({"error": "to 日期格式需为 YYYY-MM-DD"}), 400

    member_id = None
    if member_raw:
        try:
            member_id = int(member_raw)
        except ValueError:
            return jsonify({"error": "member 参数无效"}), 400

    orders = db.list_orders(
        date_from=date_from, date_to=date_to, member_id=member_id, meal=meal
    )
    return jsonify({"orders": orders})


@app.route("/api/orders", methods=["PUT"])
def api_upsert_order():
    data = request.get_json(silent=True) or {}
    member_id = data.get("member_id")
    dish_id = data.get("dish_id")
    date = str(data.get("date", "")).strip()
    meal = str(data.get("meal", "lunch")).strip() or "lunch"
    remark = str(data.get("remark", "")).strip()

    if not member_id or not dish_id:
        return jsonify({"error": "请选择成员和菜品"}), 400
    if not DATE_RE.match(date):
        return jsonify({"error": "日期格式需为 YYYY-MM-DD"}), 400
    if len(remark) > 100:
        return jsonify({"error": "备注不能超过 100 字"}), 400

    try:
        order = db.upsert_order(
            member_id=int(member_id),
            dish_id=int(dish_id),
            date=date,
            meal=meal,
            remark=remark,
        )
        return jsonify({"order": order})
    except sqlite3.IntegrityError:
        return jsonify({"error": "成员或菜品不存在"}), 400


@app.route("/api/orders/<int:order_id>", methods=["DELETE"])
def api_delete_order(order_id: int):
    deleted = db.delete_order(order_id)
    if not deleted:
        return jsonify({"error": "点餐记录不存在"}), 404
    return jsonify({"ok": True})


# ---------- Summary & Stats ----------

@app.route("/api/summary", methods=["GET"])
def api_summary():
    date = request.args.get("date") or db.today_str()
    meal = request.args.get("meal") or "lunch"
    if not DATE_RE.match(date):
        return jsonify({"error": "date 格式需为 YYYY-MM-DD"}), 400
    return jsonify(db.get_summary(date=date, meal=meal))


@app.route("/api/stats", methods=["GET"])
def api_stats():
    date_from = request.args.get("from") or None
    date_to = request.args.get("to") or None
    member_raw = request.args.get("member") or None
    meal = request.args.get("meal") or "lunch"

    if date_from and not DATE_RE.match(date_from):
        return jsonify({"error": "from 日期格式需为 YYYY-MM-DD"}), 400
    if date_to and not DATE_RE.match(date_to):
        return jsonify({"error": "to 日期格式需为 YYYY-MM-DD"}), 400

    member_id = None
    if member_raw:
        try:
            member_id = int(member_raw)
        except ValueError:
            return jsonify({"error": "member 参数无效"}), 400

    return jsonify(
        db.get_stats(
            date_from=date_from,
            date_to=date_to,
            member_id=member_id,
            meal=meal,
        )
    )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), debug=True)
