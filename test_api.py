import io
import os
import tempfile
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

# 使用临时数据库，不污染正式数据
tmp_dir = tempfile.TemporaryDirectory()
os.environ["LUNCH_DB_PATH"] = str(Path(tmp_dir.name) / "test.db")
os.environ["LUNCH_PASSCODE"] = "test123"
os.environ["LUNCH_SECRET_KEY"] = "test-secret"
os.environ["LUNCH_SEED_DEMO"] = "0"

import app as lunch_app  # noqa: E402

TZ = ZoneInfo("Asia/Shanghai")


def run_tests():
    client = lunch_app.app.test_client()

    # 1. 未登录访问 /api/* 应返回 401
    r = client.get("/api/dishes")
    assert r.status_code == 401, f"Expected 401, got {r.status_code}"

    # 2. 错口令返回 401，正确口令登录成功
    r = client.post("/api/login", json={"passcode": "wrong"})
    assert r.status_code == 401
    r = client.post("/api/login", json={"passcode": "test123"})
    assert r.status_code == 200 and r.get_json()["ok"] is True

    # 3. 登录后可操作成员
    r = client.post("/api/members", json={"name": "小王", "color": "#FF6B35"})
    assert r.status_code == 201
    m1 = r.get_json()["member"]
    r = client.post("/api/members", json={"name": "小李", "color": "#2EC4B6"})
    assert r.status_code == 201
    m2 = r.get_json()["member"]

    # 4. 菜品新增、修改、软停用
    r = client.post("/api/dishes", json={"name": "热干面", "category": "粉面", "note": "加酸豆角"})
    assert r.status_code == 201
    d1 = r.get_json()["dish"]
    r = client.post("/api/dishes", json={"name": "刀削面", "category": "粉面"})
    assert r.status_code == 201
    d2 = r.get_json()["dish"]

    # 5. 图片上传校验（合法 PNG vs 非法后缀）
    valid_png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
    r = client.post(
        "/api/upload",
        data={"file": (io.BytesIO(valid_png), "demo.png")},
        content_type="multipart/form-data",
    )
    assert r.status_code == 201
    uploaded = r.get_json()["filename"]
    assert uploaded.endswith(".png") and uploaded != "demo.png"
    # 清理测试上传文件
    (lunch_app.UPLOAD_DIR / uploaded).unlink(missing_ok=True)

    r = client.post(
        "/api/upload",
        data={"file": (io.BytesIO(b"not an image"), "bad.txt")},
        content_type="multipart/form-data",
    )
    assert r.status_code == 400

    # 6. 点餐写入 & 同人同天同餐覆盖
    today = datetime.now(TZ).date()
    today_s = today.strftime("%Y-%m-%d")
    yesterday_s = (today - timedelta(days=1)).strftime("%Y-%m-%d")
    tomorrow_s = (today + timedelta(days=1)).strftime("%Y-%m-%d")

    r = client.put("/api/orders", json={"member_id": m1["id"], "dish_id": d1["id"], "date": today_s, "remark": "不要葱"})
    assert r.status_code == 200
    # 覆盖同一格子
    r = client.put("/api/orders", json={"member_id": m1["id"], "dish_id": d2["id"], "date": today_s, "remark": "加蛋"})
    assert r.status_code == 200
    orders = client.get(f"/api/orders?from={today_s}&to={today_s}").get_json()["orders"]
    assert len(orders) == 1 and orders[0]["dish_name"] == "刀削面" and orders[0]["remark"] == "加蛋"

    # 昨日和明日也下单（验证统计不含明天）
    client.put("/api/orders", json={"member_id": m1["id"], "dish_id": d1["id"], "date": yesterday_s})
    client.put("/api/orders", json={"member_id": m2["id"], "dish_id": d1["id"], "date": today_s, "remark": "不要葱"})
    client.put("/api/orders", json={"member_id": m1["id"], "dish_id": d1["id"], "date": tomorrow_s})

    # 7. 停用热干面后，历史记录和汇总仍显示菜名
    r = client.put(f"/api/dishes/{d1['id']}", json={"active": 0})
    assert r.status_code == 200 and r.get_json()["dish"]["active"] == 0
    active_dishes = client.get("/api/dishes").get_json()["dishes"]
    assert all(d["id"] != d1["id"] for d in active_dishes)

    summary = client.get(f"/api/summary?date={today_s}").get_json()
    assert summary["total"] == 2
    assert any(x["dish_name"] == "热干面" for x in summary["by_dish"])

    # 8. 统计验证：只算今天及之前（不含明天），含三种口径
    stats = client.get(f"/api/stats?from={yesterday_s}&to={tomorrow_s}").get_json()
    assert stats["to"] == today_s
    assert stats["total_meals"] == 3  # 昨天 m1 + 今天 m1 + 今天 m2（不含明天）
    assert len(stats["daily_by_member"]) == 3
    by_dish = {x["dish_name"]: x for x in stats["by_dish"]}
    assert by_dish["热干面"]["count"] == 2
    assert set(by_dish["热干面"]["dates"]) == {yesterday_s, today_s}

    # 9. 取消点餐
    order_id = orders[0]["id"]
    r = client.delete(f"/api/orders/{order_id}")
    assert r.status_code == 200

    print("ALL API TESTS PASSED!")


if __name__ == "__main__":
    run_tests()
