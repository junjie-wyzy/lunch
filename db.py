import os
import sqlite3
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Shanghai")
BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "lunch.db"


def get_db_path() -> Path:
    env_path = os.environ.get("LUNCH_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_DB_PATH


def today_str() -> str:
    return datetime.now(TZ).strftime("%Y-%m-%d")


def now_iso() -> str:
    return datetime.now(TZ).isoformat(timespec="seconds")


def get_conn() -> sqlite3.Connection:
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db() -> None:
    schema_path = BASE_DIR / "schema.sql"
    schema_sql = schema_path.read_text(encoding="utf-8")
    conn = get_conn()
    try:
        conn.executescript(schema_sql)
        conn.commit()
    finally:
        conn.close()


# ---------- Members ----------

def list_members(include_inactive: bool = False) -> list[dict]:
    conn = get_conn()
    try:
        if include_inactive:
            rows = conn.execute(
                "SELECT id, name, color, active FROM members ORDER BY active DESC, id ASC"
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, name, color, active FROM members WHERE active = 1 ORDER BY id ASC"
            ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def create_member(name: str, color: str = "#FF6B35") -> dict:
    conn = get_conn()
    try:
        cur = conn.execute(
            "INSERT INTO members (name, color, active) VALUES (?, ?, 1)",
            (name.strip(), color.strip() or "#FF6B35"),
        )
        conn.commit()
        row = conn.execute(
            "SELECT id, name, color, active FROM members WHERE id = ?",
            (cur.lastrowid,),
        ).fetchone()
        return dict(row)
    finally:
        conn.close()


def update_member(
    member_id: int,
    name: str | None = None,
    color: str | None = None,
    active: int | None = None,
) -> dict | None:
    conn = get_conn()
    try:
        existing = conn.execute(
            "SELECT id, name, color, active FROM members WHERE id = ?",
            (member_id,),
        ).fetchone()
        if not existing:
            return None

        new_name = existing["name"] if name is None else name.strip()
        new_color = existing["color"] if color is None else (color.strip() or existing["color"])
        new_active = existing["active"] if active is None else (1 if active else 0)

        conn.execute(
            "UPDATE members SET name = ?, color = ?, active = ? WHERE id = ?",
            (new_name, new_color, new_active, member_id),
        )
        conn.commit()
        row = conn.execute(
            "SELECT id, name, color, active FROM members WHERE id = ?",
            (member_id,),
        ).fetchone()
        return dict(row)
    finally:
        conn.close()


# ---------- Dishes ----------

def list_dishes(include_inactive: bool = False) -> list[dict]:
    conn = get_conn()
    try:
        if include_inactive:
            rows = conn.execute(
                "SELECT id, name, category, image, note, active FROM dishes ORDER BY active DESC, category ASC, id ASC"
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, name, category, image, note, active FROM dishes WHERE active = 1 ORDER BY category ASC, id ASC"
            ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def create_dish(
    name: str,
    category: str = "其他",
    image: str = "",
    note: str = "",
) -> dict:
    conn = get_conn()
    try:
        cur = conn.execute(
            "INSERT INTO dishes (name, category, image, note, active) VALUES (?, ?, ?, ?, 1)",
            (
                name.strip(),
                (category or "其他").strip(),
                (image or "").strip(),
                (note or "").strip(),
            ),
        )
        conn.commit()
        row = conn.execute(
            "SELECT id, name, category, image, note, active FROM dishes WHERE id = ?",
            (cur.lastrowid,),
        ).fetchone()
        return dict(row)
    finally:
        conn.close()


def update_dish(
    dish_id: int,
    name: str | None = None,
    category: str | None = None,
    image: str | None = None,
    note: str | None = None,
    active: int | None = None,
) -> dict | None:
    conn = get_conn()
    try:
        existing = conn.execute(
            "SELECT id, name, category, image, note, active FROM dishes WHERE id = ?",
            (dish_id,),
        ).fetchone()
        if not existing:
            return None

        new_name = existing["name"] if name is None else name.strip()
        new_category = existing["category"] if category is None else ((category or "其他").strip())
        new_image = existing["image"] if image is None else (image or "").strip()
        new_note = existing["note"] if note is None else (note or "").strip()
        new_active = existing["active"] if active is None else (1 if active else 0)

        conn.execute(
            "UPDATE dishes SET name = ?, category = ?, image = ?, note = ?, active = ? WHERE id = ?",
            (new_name, new_category, new_image, new_note, new_active, dish_id),
        )
        conn.commit()
        row = conn.execute(
            "SELECT id, name, category, image, note, active FROM dishes WHERE id = ?",
            (dish_id,),
        ).fetchone()
        return dict(row)
    finally:
        conn.close()


# ---------- Orders ----------

def list_orders(
    date_from: str | None = None,
    date_to: str | None = None,
    member_id: int | None = None,
    meal: str = "lunch",
) -> list[dict]:
    conn = get_conn()
    try:
        clauses = ["o.meal = ?"]
        params: list = [meal]
        if date_from:
            clauses.append("o.date >= ?")
            params.append(date_from)
        if date_to:
            clauses.append("o.date <= ?")
            params.append(date_to)
        if member_id is not None:
            clauses.append("o.member_id = ?")
            params.append(member_id)

        where_sql = " AND ".join(clauses)
        rows = conn.execute(
            f"""
            SELECT
                o.id, o.member_id, o.dish_id, o.date, o.meal, o.remark, o.created_at,
                m.name AS member_name, m.color AS member_color, m.active AS member_active,
                d.name AS dish_name, d.category AS dish_category, d.image AS dish_image, d.active AS dish_active
            FROM orders o
            JOIN members m ON m.id = o.member_id
            JOIN dishes d ON d.id = o.dish_id
            WHERE {where_sql}
            ORDER BY o.date ASC, o.member_id ASC
            """,
            params,
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def upsert_order(
    member_id: int,
    dish_id: int,
    date: str,
    meal: str = "lunch",
    remark: str = "",
) -> dict:
    conn = get_conn()
    try:
        ts = now_iso()
        conn.execute(
            """
            INSERT INTO orders (member_id, dish_id, date, meal, remark, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(member_id, date, meal) DO UPDATE SET
                dish_id = excluded.dish_id,
                remark = excluded.remark,
                created_at = excluded.created_at
            """,
            (member_id, dish_id, date, meal, (remark or "").strip(), ts),
        )
        conn.commit()
        row = conn.execute(
            """
            SELECT
                o.id, o.member_id, o.dish_id, o.date, o.meal, o.remark, o.created_at,
                m.name AS member_name, m.color AS member_color,
                d.name AS dish_name, d.category AS dish_category, d.image AS dish_image, d.active AS dish_active
            FROM orders o
            JOIN members m ON m.id = o.member_id
            JOIN dishes d ON d.id = o.dish_id
            WHERE o.member_id = ? AND o.date = ? AND o.meal = ?
            """,
            (member_id, date, meal),
        ).fetchone()
        return dict(row)
    finally:
        conn.close()


def delete_order(order_id: int) -> bool:
    conn = get_conn()
    try:
        cur = conn.execute("DELETE FROM orders WHERE id = ?", (order_id,))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


# ---------- Summary & Stats ----------

def get_summary(date: str, meal: str = "lunch") -> dict:
    orders = list_orders(date_from=date, date_to=date, meal=meal)

    dish_groups: dict[int, dict] = {}
    for o in orders:
        did = o["dish_id"]
        if did not in dish_groups:
            dish_groups[did] = {
                "dish_id": did,
                "dish_name": o["dish_name"],
                "count": 0,
                "remarks": defaultdict(int),
                "members": [],
            }
        g = dish_groups[did]
        g["count"] += 1
        g["members"].append(
            {
                "member_id": o["member_id"],
                "member_name": o["member_name"],
                "remark": o["remark"],
            }
        )
        if o["remark"]:
            g["remarks"][o["remark"]] += 1

    by_dish = []
    for g in sorted(dish_groups.values(), key=lambda x: (-x["count"], x["dish_id"])):
        by_dish.append(
            {
                "dish_id": g["dish_id"],
                "dish_name": g["dish_name"],
                "count": g["count"],
                "remarks": [
                    {"text": text, "count": cnt}
                    for text, cnt in g["remarks"].items()
                ],
                "members": g["members"],
            }
        )

    by_member = [
        {
            "order_id": o["id"],
            "member_id": o["member_id"],
            "member_name": o["member_name"],
            "member_color": o["member_color"],
            "dish_id": o["dish_id"],
            "dish_name": o["dish_name"],
            "remark": o["remark"],
        }
        for o in orders
    ]

    return {
        "date": date,
        "meal": meal,
        "total": len(orders),
        "by_dish": by_dish,
        "by_member": by_member,
    }


def get_stats(
    date_from: str | None = None,
    date_to: str | None = None,
    member_id: int | None = None,
    meal: str = "lunch",
) -> dict:
    today = today_str()
    if not date_from:
        dt_from = datetime.now(TZ).date() - timedelta(days=90)
        date_from = dt_from.strftime("%Y-%m-%d")
    if not date_to or date_to > today:
        effective_to = today
    else:
        effective_to = date_to

    if date_from > effective_to:
        return {
            "from": date_from,
            "to": effective_to,
            "member_id": member_id,
            "total_meals": 0,
            "daily_by_member": [],
            "by_member": [],
            "by_dish": [],
            "orders": [],
        }

    orders = list_orders(
        date_from=date_from,
        date_to=effective_to,
        member_id=member_id,
        meal=meal,
    )

    # 1. 每天每人几餐
    daily_map: dict[tuple[str, int], dict] = {}
    member_totals: dict[int, dict] = {}
    dish_map: dict[int, dict] = {}

    for o in orders:
        key = (o["date"], o["member_id"])
        if key not in daily_map:
            daily_map[key] = {
                "date": o["date"],
                "member_id": o["member_id"],
                "member_name": o["member_name"],
                "count": 0,
            }
        daily_map[key]["count"] += 1

        mid = o["member_id"]
        if mid not in member_totals:
            member_totals[mid] = {
                "member_id": mid,
                "member_name": o["member_name"],
                "member_color": o["member_color"],
                "count": 0,
            }
        member_totals[mid]["count"] += 1

        did = o["dish_id"]
        if did not in dish_map:
            dish_map[did] = {
                "dish_id": did,
                "dish_name": o["dish_name"],
                "category": o["dish_category"],
                "dish_active": o["dish_active"],
                "count": 0,
                "dates": [],
            }
        dish_map[did]["count"] += 1
        dish_map[did]["dates"].append(o["date"])

    daily_by_member = sorted(
        daily_map.values(),
        key=lambda x: (x["date"], x["member_id"]),
        reverse=True,
    )
    by_member = sorted(
        member_totals.values(),
        key=lambda x: (-x["count"], x["member_id"]),
    )
    by_dish = []
    for item in sorted(dish_map.values(), key=lambda x: (-x["count"], x["dish_id"])):
        item["dates"] = sorted(item["dates"], reverse=True)
        by_dish.append(item)

    return {
        "from": date_from,
        "to": effective_to,
        "member_id": member_id,
        "total_meals": len(orders),
        "daily_by_member": daily_by_member,
        "by_member": by_member,
        "by_dish": by_dish,
        "orders": list(reversed(orders)),
    }


def seed_demo_data() -> None:
    """仅当数据库完全为空时插入少量示例成员与菜品，方便本地演示。"""
    if list_members(include_inactive=True) or list_dishes(include_inactive=True):
        return

    demo_members = [
        ("小王", "#FF6B35"),
        ("小李", "#2EC4B6"),
        ("阿杰", "#5E60CE"),
        ("小红", "#E63946"),
    ]
    for name, color in demo_members:
        create_member(name, color)

    demo_dishes = [
        ("热干面", "粉面", "", "巷口老张家，加酸豆角"),
        ("刀削面", "粉面", "", "牛肉刀削，可加卤蛋"),
        ("过桥米线", "粉面", "", "微辣，配豆皮青菜"),
        ("螺蛳粉", "粉面", "", "味道重，外卖提前说分装"),
        ("黄焖鸡米饭", "米饭", "", "小份微辣，配金针菇"),
        ("番茄炒蛋盖饭", "米饭", "", "清淡不踩雷"),
        ("卤肉饭", "米饭", "", "配卤蛋和青菜"),
        ("沙县拌面+扁肉", "快餐", "", "出餐快，性价比高"),
    ]
    for name, category, image, note in demo_dishes:
        create_dish(name, category, image, note)
