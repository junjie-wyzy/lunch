(() => {
  "use strict";

  const STORAGE_ME_KEY = "lunch_me_member_id";
  const WHEEL_COLORS = [
    "#FF6B35", "#2EC4B6", "#FFB703", "#5E60CE",
    "#E63946", "#3A86FF", "#FB8500", "#06D6A0",
    "#8338EC", "#FF006E", "#118AB2", "#EF476F",
  ];
  const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

  const state = {
    today: "",
    members: [],
    dishes: [],
    allDishes: [],
    meId: null,
    activeTab: "menu",
    selectedCategory: "全部",
    orderView: "week", // 'week' | 'day'
    weekStart: "",
    dayDate: "",
    weekOrders: [],
    daySummary: null,
    copyMode: "dish", // 'dish' | 'member'
    copySummaryData: null,
    // Wheel
    wheelPool: [],
    wheelRotation: 0,
    wheelSpinning: false,
    wheelWinner: null,
    // Order modal context
    orderCtx: null,
    selectedDishIdInModal: null,
  };

  // ---------- Helpers ----------

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), 2200);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function parseDate(str) {
    const [y, m, d] = str.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function formatDate(dt) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function addDays(dateStr, delta) {
    const dt = parseDate(dateStr);
    dt.setDate(dt.getDate() + delta);
    return formatDate(dt);
  }

  function getMonday(dateStr) {
    const dt = parseDate(dateStr);
    const day = dt.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    dt.setDate(dt.getDate() + diff);
    return formatDate(dt);
  }

  function formatMD(dateStr) {
    const [, m, d] = dateStr.split("-").map(Number);
    return `${m}月${d}日`;
  }

  async function api(url, opts = {}) {
    const fetchOpts = {
      credentials: "same-origin",
      ...opts,
    };
    if (opts.json !== undefined) {
      fetchOpts.headers = {
        "Content-Type": "application/json",
        ...(opts.headers || {}),
      };
      fetchOpts.body = JSON.stringify(opts.json);
      delete fetchOpts.json;
    }
    const res = await fetch(url, fetchOpts);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && url !== "/api/login") {
      showLogin();
      throw new Error("请先登录");
    }
    if (!res.ok) {
      throw new Error(data.error || `请求失败 (${res.status})`);
    }
    return data;
  }

  function openModal(id) {
    $(id).classList.remove("hidden");
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
  }

  // ---------- Auth & Boot ----------

  function showLogin() {
    $("login-overlay").classList.remove("hidden");
    $("app").classList.add("hidden");
    setTimeout(() => $("passcode-input").focus(), 50);
  }

  function showApp() {
    $("login-overlay").classList.add("hidden");
    $("app").classList.remove("hidden");
  }

  async function boot() {
    bindGlobalEvents();
    try {
      const auth = await api("/api/auth");
      state.today = auth.today;
      if (!auth.authed) {
        showLogin();
        return;
      }
      await enterApp();
    } catch (e) {
      showLogin();
    }
  }

  async function enterApp() {
    showApp();
    state.weekStart = getMonday(state.today);
    state.dayDate = state.today;
    $("day-picker").value = state.today;
    $("stats-from").value = addDays(state.today, -90);
    $("stats-to").value = state.today;

    await Promise.all([loadMembers(), loadDishes()]);
    initMeIdentity();
    renderAllCurrentTab();
  }

  // ---------- Members & "Me" ----------

  async function loadMembers() {
    const data = await api("/api/members");
    state.members = data.members || [];
    renderMemberSelects();
  }

  function initMeIdentity() {
    const saved = Number(localStorage.getItem(STORAGE_ME_KEY));
    const found = state.members.find((m) => m.id === saved);
    if (found) {
      state.meId = found.id;
    } else if (state.members.length > 0) {
      state.meId = state.members[0].id;
      localStorage.setItem(STORAGE_ME_KEY, String(state.meId));
    } else {
      state.meId = null;
    }
    renderMePill();
  }

  function getMe() {
    return state.members.find((m) => m.id === state.meId) || null;
  }

  function renderMePill() {
    const me = getMe();
    if (me) {
      $("me-name").textContent = me.name;
      $("me-dot").style.background = me.color || "#FF6B35";
    } else {
      $("me-name").textContent = "选择我是谁";
      $("me-dot").style.background = "#bdbdbd";
    }
  }

  function renderMemberSelects() {
    const sel = $("stats-member");
    const cur = sel.value;
    sel.innerHTML = `<option value="">全部成员</option>` +
      state.members.map((m) => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join("");
    sel.value = cur;
  }

  function openMemberModal() {
    const list = $("member-picker-list");
    if (state.members.length === 0) {
      list.innerHTML = `<p class="muted small-text">还没有成员，在下面添加一个吧</p>`;
    } else {
      list.innerHTML = state.members.map((m) => `
        <button type="button" class="member-pick-btn ${m.id === state.meId ? "selected" : ""}" data-mid="${m.id}">
          <span class="color-dot" style="background:${escapeHtml(m.color)}"></span>
          <span>${escapeHtml(m.name)}</span>
        </button>
      `).join("");
    }
    openModal("member-modal");
  }

  // ---------- Dishes & Menu Tab ----------

  async function loadDishes() {
    const showAll = $("show-inactive-dishes").checked;
    const [activeRes, allRes] = await Promise.all([
      api("/api/dishes"),
      showAll ? api("/api/dishes?all=1") : Promise.resolve(null),
    ]);
    state.dishes = activeRes.dishes || [];
    state.allDishes = showAll ? (allRes.dishes || []) : state.dishes;
    updateCategoryOptions();
    renderMenu();
  }

  function getCategories(list) {
    const set = new Set();
    list.forEach((d) => set.add(d.category || "其他"));
    return ["全部", ...Array.from(set)];
  }

  function updateCategoryOptions() {
    const cats = getCategories(state.dishes).filter((c) => c !== "全部");
    const sel = $("wheel-category");
    const prev = sel.value;
    sel.innerHTML = `<option value="">全部分类</option>` +
      cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    sel.value = cats.includes(prev) ? prev : "";
  }

  function renderMenu() {
    const list = state.allDishes;
    const cats = getCategories(list);
    if (!cats.includes(state.selectedCategory)) {
      state.selectedCategory = "全部";
    }

    $("category-sidebar").innerHTML = cats.map((c) => `
      <button type="button" class="cat-item ${c === state.selectedCategory ? "active" : ""}" data-cat="${escapeHtml(c)}">
        ${escapeHtml(c)}
      </button>
    `).join("");

    const kw = $("menu-search").value.trim().toLowerCase();
    const filtered = list.filter((d) => {
      if (state.selectedCategory !== "全部" && d.category !== state.selectedCategory) {
        return false;
      }
      if (kw) {
        return (
          d.name.toLowerCase().includes(kw) ||
          (d.note || "").toLowerCase().includes(kw) ||
          (d.category || "").toLowerCase().includes(kw)
        );
      }
      return true;
    });

    const container = $("dish-list");
    if (filtered.length === 0) {
      container.innerHTML = `<div class="card empty-tip">还没有菜品，点右上角「+ 加菜」添加吧</div>`;
      return;
    }

    container.innerHTML = filtered.map((d) => {
      const hasImg = Boolean(d.image);
      const inactiveClass = d.active ? "" : "inactive";
      const textOnlyClass = hasImg ? "" : "text-only";
      return `
        <div class="dish-card ${inactiveClass} ${textOnlyClass}">
          ${hasImg ? `<img class="dish-thumb" src="/uploads/${encodeURIComponent(d.image)}" alt="${escapeHtml(d.name)}" loading="lazy" />` : ""}
          <div class="dish-body">
            <div class="dish-head">
              <span class="dish-name">${escapeHtml(d.name)}</span>
              <span class="badge badge-cat">${escapeHtml(d.category)}</span>
              ${d.active ? "" : `<span class="badge">已停用</span>`}
            </div>
            ${d.note ? `<div class="dish-note">${escapeHtml(d.note)}</div>` : `<div class="dish-note"></div>`}
            <div class="dish-actions">
              ${d.active ? `<button type="button" class="btn btn-primary btn-sm" data-quick-eat="${d.id}">今天吃它</button>` : ""}
              <button type="button" class="btn btn-ghost btn-sm" data-edit-dish="${d.id}">编辑</button>
            </div>
          </div>
        </div>
      `;
    }).join("");
  }

  function openDishModal(dish = null) {
    $("dish-modal-title").textContent = dish ? "编辑菜品" : "新增菜品";
    $("dish-id").value = dish ? dish.id : "";
    $("dish-name").value = dish ? dish.name : "";
    $("dish-category").value = dish ? dish.category : (state.selectedCategory !== "全部" ? state.selectedCategory : "粉面");
    $("dish-note").value = dish ? (dish.note || "") : "";
    $("dish-image-filename").value = dish ? (dish.image || "") : "";
    $("dish-image-file").value = "";

    if (dish && dish.image) {
      $("dish-img-preview").src = `/uploads/${encodeURIComponent(dish.image)}`;
      $("dish-img-preview-wrap").classList.remove("hidden");
      $("dish-clear-img-btn").classList.remove("hidden");
    } else {
      $("dish-img-preview-wrap").classList.add("hidden");
      $("dish-clear-img-btn").classList.add("hidden");
    }

    const toggleBtn = $("dish-toggle-active-btn");
    if (dish) {
      toggleBtn.classList.remove("hidden");
      toggleBtn.textContent = dish.active ? "停用菜品" : "恢复启用";
      toggleBtn.dataset.nextActive = dish.active ? "0" : "1";
    } else {
      toggleBtn.classList.add("hidden");
    }
    openModal("dish-modal");
  }

  function compressImageToJpeg(file, maxSide = 800, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          if (width >= height) {
            height = Math.round((height * maxSide) / width);
            width = maxSide;
          } else {
            width = Math.round((width * maxSide) / height);
            height = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) reject(new Error("图片压缩失败"));
            else resolve(blob);
          },
          "image/jpeg",
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("无法读取该图片"));
      };
      img.src = url;
    });
  }

  // ---------- Order Tab (Week & Day) ----------

  async function loadOrderTab() {
    if (state.orderView === "week") {
      await loadWeekOrders();
    } else {
      await loadDayView();
    }
  }

  async function loadWeekOrders() {
    const start = state.weekStart;
    const end = addDays(start, 6);
    $("week-range-label").textContent = `${formatMD(start)} - ${formatMD(end)}`;
    const data = await api(`/api/orders?from=${start}&to=${end}`);
    state.weekOrders = data.orders || [];
    renderWeekTable();
  }

  function renderWeekTable() {
    const wrap = $("week-table-wrap");
    if (state.members.length === 0) {
      wrap.innerHTML = `<div class="empty-tip">请先点右上角「选择我是谁」添加店里的小伙伴</div>`;
      return;
    }

    const dates = Array.from({ length: 7 }, (_, i) => addDays(state.weekStart, i));
    const orderMap = new Map();
    state.weekOrders.forEach((o) => {
      orderMap.set(`${o.member_id}_${o.date}`, o);
    });

    // 把“我”排到最上面方便操作
    const sortedMembers = [...state.members].sort((a, b) => {
      if (a.id === state.meId) return -1;
      if (b.id === state.meId) return 1;
      return a.id - b.id;
    });

    const headHtml = dates.map((d, idx) => {
      const isToday = d === state.today;
      return `<th class="${isToday ? "is-today" : ""}">${WEEKDAYS[idx]}<br/>${d.slice(5)}</th>`;
    }).join("");

    const rowsHtml = sortedMembers.map((m) => {
      const cells = dates.map((d) => {
        const order = orderMap.get(`${m.id}_${d}`);
        if (order) {
          return `
            <td>
              <button type="button" class="cell-btn filled" data-cell-mid="${m.id}" data-cell-date="${d}">
                <span class="cell-dish">${escapeHtml(order.dish_name)}</span>
                ${order.remark ? `<span class="cell-remark">${escapeHtml(order.remark)}</span>` : ""}
              </button>
            </td>
          `;
        }
        return `
          <td>
            <button type="button" class="cell-btn empty" data-cell-mid="${m.id}" data-cell-date="${d}">+</button>
          </td>
        `;
      }).join("");

      return `
        <tr>
          <td class="sticky-col">
            <span class="member-tag">
              <span class="color-dot" style="background:${escapeHtml(m.color)}"></span>
              <span>${escapeHtml(m.name)}</span>
            </span>
          </td>
          ${cells}
        </tr>
      `;
    }).join("");

    wrap.innerHTML = `
      <table class="week-table">
        <thead>
          <tr>
            <th class="sticky-col">成员</th>
            ${headHtml}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  }

  async function loadDayView() {
    const date = state.dayDate;
    $("day-picker").value = date;
    const summary = await api(`/api/summary?date=${date}`);
    state.daySummary = summary;
    renderDayView();
  }

  function renderDayView() {
    const s = state.daySummary;
    if (!s) return;

    const sumBox = $("day-summary-box");
    if (s.by_dish.length === 0) {
      sumBox.innerHTML = `
        <div class="card-title"><span>${formatMD(s.date)} 菜品汇总</span><span class="muted small-text">0 份</span></div>
        <p class="muted small-text">这一天还没有人点餐</p>
      `;
    } else {
      sumBox.innerHTML = `
        <div class="card-title"><span>${formatMD(s.date)} 菜品汇总</span><span class="badge badge-cat">共 ${s.total} 份</span></div>
        ${s.by_dish.map((d) => {
          const remText = d.remarks.length
            ? `（${d.remarks.map((r) => `${r.count}份${r.text}`).join("，")}）`
            : "";
          return `
            <div class="summary-line">
              <span><strong>${escapeHtml(d.dish_name)}</strong> <span class="muted small-text">${escapeHtml(remText)}</span></span>
              <span class="badge badge-cat">×${d.count}</span>
            </div>
          `;
        }).join("")}
      `;
    }

    const orderByMember = new Map(s.by_member.map((o) => [o.member_id, o]));
    const memBox = $("day-members-box");
    memBox.innerHTML = `
      <div class="card-title"><span>按人明细</span></div>
      ${state.members.map((m) => {
        const o = orderByMember.get(m.id);
        return `
          <div class="member-order-row">
            <span class="member-tag">
              <span class="color-dot" style="background:${escapeHtml(m.color)}"></span>
              <span>${escapeHtml(m.name)}</span>
            </span>
            <div style="flex:1;text-align:right;">
              ${o
                ? `<strong>${escapeHtml(o.dish_name)}</strong>${o.remark ? `<span class="muted small-text">（${escapeHtml(o.remark)}）</span>` : ""}`
                : `<span class="muted small-text">未点</span>`}
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-cell-mid="${m.id}" data-cell-date="${s.date}">
              ${o ? "修改" : "点餐"}
            </button>
          </div>
        `;
      }).join("")}
    `;
  }

  function openOrderModal(memberId, date) {
    const member = state.members.find((m) => m.id === memberId);
    if (!member) return;

    let existing = null;
    if (state.orderView === "week") {
      existing = state.weekOrders.find((o) => o.member_id === memberId && o.date === date) || null;
    } else if (state.daySummary && state.daySummary.date === date) {
      const found = state.daySummary.by_member.find((o) => o.member_id === memberId);
      if (found) {
        existing = { id: found.order_id, dish_id: found.dish_id, remark: found.remark };
      }
    }

    state.orderCtx = { memberId, date, existing };
    state.selectedDishIdInModal = existing ? existing.dish_id : null;
    $("order-modal-title").textContent = `${member.name} · ${formatMD(date)} 午饭`;
    $("order-dish-search").value = "";
    $("order-remark-input").value = existing ? (existing.remark || "") : "";
    $("order-cancel-btn").classList.toggle("hidden", !existing);

    renderOrderDishOptions();
    openModal("order-modal");
  }

  function renderOrderDishOptions() {
    const kw = $("order-dish-search").value.trim().toLowerCase();
    const list = state.dishes.filter((d) => {
      if (!kw) return true;
      return d.name.toLowerCase().includes(kw) || d.category.toLowerCase().includes(kw);
    });
    const container = $("order-dish-options");
    if (list.length === 0) {
      container.innerHTML = `<p class="muted small-text" style="grid-column:1/-1;">没有匹配的启用菜品</p>`;
      return;
    }
    container.innerHTML = list.map((d) => `
      <button type="button" class="dish-opt-btn ${d.id === state.selectedDishIdInModal ? "selected" : ""}" data-opt-dish="${d.id}">
        <div class="dish-opt-name">${escapeHtml(d.name)}</div>
        <div class="dish-opt-cat">${escapeHtml(d.category)}</div>
      </button>
    `).join("");
  }

  // ---------- Copy Summary (with HTTP fallback) ----------

  async function openCopySummaryModal() {
    const targetDate = state.orderView === "day" ? state.dayDate : state.today;
    const summary = await api(`/api/summary?date=${targetDate}`);
    state.copySummaryData = summary;
    $("copy-modal-title").textContent = `${formatMD(targetDate)} 午饭清单`;
    updateCopyTextarea();
    openModal("copy-modal");
  }

  function buildCopyText(summary, mode) {
    if (!summary || summary.total === 0) {
      return `${formatMD(summary.date)} 午饭\n（还没有人点餐）`;
    }
    if (mode === "dish") {
      const lines = [`${formatMD(summary.date)} 午饭`];
      summary.by_dish.forEach((d) => {
        const rem = d.remarks.length
          ? `（${d.remarks.map((r) => `${r.count}份${r.text}`).join("，")}）`
          : "";
        lines.push(`${d.dish_name} ×${d.count}${rem}`);
      });
      return lines.join("\n");
    }
    const lines = summary.by_member.map((m) => {
      const rem = m.remark ? `（${m.remark}）` : "";
      return `${m.member_name}：${m.dish_name}${rem}`;
    });
    return lines.join("\n");
  }

  function updateCopyTextarea() {
    $("copy-mode-dish").classList.toggle("active", state.copyMode === "dish");
    $("copy-mode-member").classList.toggle("active", state.copyMode === "member");
    $("copy-textarea").value = buildCopyText(state.copySummaryData, state.copyMode);
  }

  async function copyTextWithFallback(text) {
    // 1. 优先尝试现代 API（仅 HTTPS / localhost 可用）
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        showToast("已复制到剪贴板");
        return;
      } catch (_e) {
        // 降级继续
      }
    }
    // 2. HTTP 降级：选中文本框 + execCommand('copy')
    const ta = $("copy-textarea");
    ta.removeAttribute("readonly");
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_e) {
      ok = false;
    }
    ta.setAttribute("readonly", "readonly");
    if (ok) {
      showToast("已复制到剪贴板");
    } else {
      showToast("已选中文本，请长按复制");
    }
  }

  // ---------- Wheel Tab ----------

  async function refreshWheelPool() {
    const cat = $("wheel-category").value;
    const excludeRecent = $("wheel-exclude-recent").checked;

    let candidates = state.dishes.filter((d) => !cat || d.category === cat);

    if (excludeRecent) {
      if (!state.meId) {
        showToast("请先点右上角选择「我是谁」");
        $("wheel-exclude-recent").checked = false;
      } else {
        const from = addDays(state.today, -3);
        const recentRes = await api(`/api/orders?from=${from}&to=${state.today}&member=${state.meId}`);
        const recentDishIds = new Set((recentRes.orders || []).map((o) => o.dish_id));
        candidates = candidates.filter((d) => !recentDishIds.has(d.id));
      }
    }

    const totalCandidates = candidates.length;
    if (candidates.length > 12) {
      // Fisher-Yates 洗牌后取前 12 个
      candidates = [...candidates];
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
      candidates = candidates.slice(0, 12);
    }

    state.wheelPool = candidates;
    $("wheel-pool-info").textContent = totalCandidates > 12
      ? `符合条件共 ${totalCandidates} 道，已随机抽取 12 道上盘`
      : `当前转盘共 ${totalCandidates} 道菜`;

    const emptyTip = $("wheel-empty-tip");
    const spinBtn = $("wheel-spin-btn");
    if (candidates.length === 0) {
      emptyTip.textContent = excludeRecent
        ? "最近 3 天把这类都吃遍啦，取消「排除最近 3 天」试试！"
        : "当前分类下还没有启用菜品，去「菜单」页加几个吧。";
      emptyTip.classList.remove("hidden");
      spinBtn.disabled = true;
    } else {
      emptyTip.classList.add("hidden");
      spinBtn.disabled = false;
    }

    drawWheel();
  }

  function drawWheel() {
    const canvas = $("wheel-canvas");
    const size = 320;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== size * dpr) {
      canvas.width = size * dpr;
      canvas.height = size * dpr;
    }
    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 4;
    const pool = state.wheelPool;

    if (pool.length === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = "#eceef2";
      ctx.fill();
      ctx.restore();
      return;
    }

    const arc = (Math.PI * 2) / pool.length;
    pool.forEach((dish, i) => {
      const start = state.wheelRotation + i * arc;
      const end = start + arc;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = WHEEL_COLORS[i % WHEEL_COLORS.length];
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();

      // 菜名文字
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(start + arc / 2);
      ctx.textAlign = "right";
      ctx.fillStyle = "#ffffff";
      ctx.font = pool.length > 8 ? "bold 12px sans-serif" : "bold 14px sans-serif";
      const label = dish.name.length > 6 ? dish.name.slice(0, 6) + "…" : dish.name;
      ctx.fillText(label, radius - 16, 5);
      ctx.restore();
    });

    ctx.restore();
  }

  function spinWheel() {
    if (state.wheelSpinning || state.wheelPool.length === 0) return;

    const pool = state.wheelPool;
    // 先用随机数决定结果，再计算精确旋转角度
    const winnerIndex = Math.floor(Math.random() * pool.length);
    const winner = pool[winnerIndex];
    const arc = (Math.PI * 2) / pool.length;
    const twoPi = Math.PI * 2;

    // 指针位于顶部 (-Math.PI / 2)，在扇区内加一点不压线的随机偏移
    const jitter = (Math.random() - 0.5) * arc * 0.5;
    const targetAngle = -Math.PI / 2 - (winnerIndex + 0.5) * arc + jitter;

    const startRotation = state.wheelRotation;
    const curMod = ((startRotation % twoPi) + twoPi) % twoPi;
    const targetMod = ((targetAngle % twoPi) + twoPi) % twoPi;
    let delta = targetMod - curMod;
    if (delta <= 0) delta += twoPi;

    const extraTurns = (5 + Math.floor(Math.random() * 2)) * twoPi;
    const totalDelta = extraTurns + delta;
    const duration = 3800;
    const startTime = performance.now();

    state.wheelSpinning = true;
    $("wheel-spin-btn").disabled = true;

    function frame(now) {
      const t = Math.min(1, (now - startTime) / duration);
      // easeOutCubic
      const eased = 1 - Math.pow(1 - t, 3);
      state.wheelRotation = startRotation + totalDelta * eased;
      drawWheel();

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        state.wheelSpinning = false;
        $("wheel-spin-btn").disabled = false;
        state.wheelWinner = winner;
        $("wheel-result-name").textContent = winner.name;
        $("wheel-result-note").textContent = winner.note || `分类：${winner.category}`;
        $("wheel-result-remark").value = "";
        openModal("wheel-result-modal");
      }
    }
    requestAnimationFrame(frame);
  }

  // ---------- Stats Tab ----------

  async function loadStats() {
    const from = $("stats-from").value;
    const to = $("stats-to").value;
    const member = $("stats-member").value;
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    if (member) qs.set("member", member);

    const data = await api(`/api/stats?${qs.toString()}`);
    renderStats(data);
  }

  function renderStats(data) {
    const topDish = data.by_dish[0] ? data.by_dish[0].dish_name : "-";
    const daysCount = new Set(data.daily_by_member.map((x) => x.date)).size;

    $("stats-overview").innerHTML = `
      <div class="stat-box">
        <div class="stat-num">${data.total_meals}</div>
        <div class="stat-label">区间总餐数</div>
      </div>
      <div class="stat-box">
        <div class="stat-num">${daysCount}</div>
        <div class="stat-label">点餐天数</div>
      </div>
      <div class="stat-box">
        <div class="stat-num" style="font-size:15px;padding-top:4px;">${escapeHtml(topDish)}</div>
        <div class="stat-label">最常吃</div>
      </div>
    `;

    // 口径 3：每道菜吃了几次 + 对应日期
    const dishCard = $("stats-dishes");
    if (data.by_dish.length === 0) {
      dishCard.innerHTML = `<div class="card-title"><span>按菜品统计</span></div><p class="muted small-text">所选区间内暂无记录</p>`;
    } else {
      dishCard.innerHTML = `
        <div class="card-title"><span>按菜品统计</span><span class="muted small-text">${data.from} ~ ${data.to}</span></div>
        ${data.by_dish.map((d) => `
          <div class="dish-stat-row">
            <div class="dish-stat-top">
              <span><strong>${escapeHtml(d.dish_name)}</strong> ${d.dish_active ? "" : `<span class="badge">已停用</span>`}</span>
              <span class="badge badge-cat">共 ${d.count} 次</span>
            </div>
            <div class="date-chips">
              ${d.dates.map((dt) => `<span class="date-chip">${dt}</span>`).join("")}
            </div>
          </div>
        `).join("")}
      `;
    }

    // 口径 1 & 2：每人总餐数 + 每天每人几餐
    const dailyCard = $("stats-daily");
    if (data.daily_by_member.length === 0) {
      dailyCard.innerHTML = `<div class="card-title"><span>按人 & 每日餐数</span></div><p class="muted small-text">暂无记录</p>`;
    } else {
      const byDate = new Map();
      data.daily_by_member.forEach((row) => {
        if (!byDate.has(row.date)) byDate.set(row.date, []);
        byDate.get(row.date).push(row);
      });
      dailyCard.innerHTML = `
        <div class="card-title"><span>每人总餐数 & 每日餐数</span></div>
        <div class="date-chips" style="margin-bottom:10px;">
          ${data.by_member.map((m) => `
            <span class="badge badge-cat">${escapeHtml(m.member_name)}：${m.count} 餐</span>
          `).join("")}
        </div>
        ${Array.from(byDate.entries()).map(([dt, rows]) => `
          <div class="summary-line">
            <span class="small-text"><strong>${dt}</strong></span>
            <span class="small-text muted">${rows.map((r) => `${escapeHtml(r.member_name)} ${r.count}餐`).join(" · ")}</span>
          </div>
        `).join("")}
      `;
    }

    // 流水明细
    const ordersCard = $("stats-orders");
    if (data.orders.length === 0) {
      ordersCard.innerHTML = `<div class="card-title"><span>点餐明细</span></div><p class="muted small-text">暂无记录</p>`;
    } else {
      ordersCard.innerHTML = `
        <div class="card-title"><span>点餐明细（最近 ${data.orders.length} 条）</span></div>
        ${data.orders.map((o) => `
          <div class="summary-line">
            <span class="small-text">
              <span class="muted">${o.date}</span>
              <strong>${escapeHtml(o.member_name)}</strong>
            </span>
            <span class="small-text">
              ${escapeHtml(o.dish_name)}${o.remark ? `<span class="muted">（${escapeHtml(o.remark)}）</span>` : ""}
            </span>
          </div>
        `).join("")}
      `;
    }
  }

  // ---------- Tab Switching ----------

  function switchTab(tab) {
    state.activeTab = tab;
    const titles = { menu: "菜单", order: "点餐计划", wheel: "今天随便吃", stats: "记录与统计" };
    $("page-title").textContent = titles[tab] || "点餐";
    document.querySelectorAll(".tab-panel").forEach((el) => el.classList.remove("active"));
    $(`tab-${tab}`).classList.add("active");
    document.querySelectorAll(".tabbar-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.tab === tab);
    });
    renderAllCurrentTab();
  }

  function renderAllCurrentTab() {
    if (state.activeTab === "menu") {
      renderMenu();
    } else if (state.activeTab === "order") {
      loadOrderTab();
    } else if (state.activeTab === "wheel") {
      refreshWheelPool();
    } else if (state.activeTab === "stats") {
      loadStats();
    }
  }

  // ---------- Global Events ----------

  function bindGlobalEvents() {
    // Login
    $("login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      $("login-error").textContent = "";
      try {
        const res = await api("/api/login", {
          method: "POST",
          json: { passcode: $("passcode-input").value },
        });
        state.today = res.today;
        $("passcode-input").value = "";
        await enterApp();
      } catch (err) {
        $("login-error").textContent = err.message;
      }
    });

    // Bottom tabs
    document.querySelectorAll(".tabbar-item").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Close modals
    document.addEventListener("click", (e) => {
      const target = e.target.closest("[data-close]");
      if (target) closeModal(target.dataset.close);
    });

    // Me & Member modal
    $("me-btn").addEventListener("click", openMemberModal);
    $("member-picker-list").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-mid]");
      if (!btn) return;
      state.meId = Number(btn.dataset.mid);
      localStorage.setItem(STORAGE_ME_KEY, String(state.meId));
      renderMePill();
      closeModal("member-modal");
      showToast(`已切换为「${getMe()?.name || ""}」`);
      if (state.activeTab === "order" && state.orderView === "week") renderWeekTable();
      if (state.activeTab === "wheel") refreshWheelPool();
    });

    $("add-member-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = $("new-member-name").value.trim();
      const color = $("new-member-color").value;
      if (!name) return;
      try {
        const res = await api("/api/members", { method: "POST", json: { name, color } });
        $("new-member-name").value = "";
        await loadMembers();
        state.meId = res.member.id;
        localStorage.setItem(STORAGE_ME_KEY, String(state.meId));
        renderMePill();
        openMemberModal();
        showToast(`已添加「${res.member.name}」`);
      } catch (err) {
        showToast(err.message);
      }
    });

    // Menu tab events
    $("menu-search").addEventListener("input", renderMenu);
    $("show-inactive-dishes").addEventListener("change", loadDishes);
    $("add-dish-btn").addEventListener("click", () => openDishModal(null));

    $("category-sidebar").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cat]");
      if (!btn) return;
      state.selectedCategory = btn.dataset.cat;
      renderMenu();
    });

    $("dish-list").addEventListener("click", async (e) => {
      const editBtn = e.target.closest("[data-edit-dish]");
      if (editBtn) {
        const id = Number(editBtn.dataset.editDish);
        const dish = state.allDishes.find((d) => d.id === id);
        if (dish) openDishModal(dish);
        return;
      }
      const eatBtn = e.target.closest("[data-quick-eat]");
      if (eatBtn) {
        if (!state.meId) {
          openMemberModal();
          showToast("请先选择「我是谁」");
          return;
        }
        const dishId = Number(eatBtn.dataset.quickEat);
        try {
          const res = await api("/api/orders", {
            method: "PUT",
            json: { member_id: state.meId, dish_id: dishId, date: state.today, meal: "lunch" },
          });
          showToast(`已为${getMe().name}点好今天午饭：${res.order.dish_name}`);
        } catch (err) {
          showToast(err.message);
        }
      }
    });

    // Dish modal image upload (Canvas compress)
    $("dish-image-file").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        showToast("正在压缩上传图片...");
        const blob = await compressImageToJpeg(file, 800, 0.8);
        const fd = new FormData();
        fd.append("file", blob, "dish.jpg");
        const res = await api("/api/upload", { method: "POST", body: fd });
        $("dish-image-filename").value = res.filename;
        $("dish-img-preview").src = res.url;
        $("dish-img-preview-wrap").classList.remove("hidden");
        $("dish-clear-img-btn").classList.remove("hidden");
        showToast("图片上传成功");
      } catch (err) {
        showToast(err.message);
      }
    });

    $("dish-clear-img-btn").addEventListener("click", () => {
      $("dish-image-filename").value = "";
      $("dish-image-file").value = "";
      $("dish-img-preview-wrap").classList.add("hidden");
      $("dish-clear-img-btn").classList.add("hidden");
    });

    $("dish-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = $("dish-id").value;
      const payload = {
        name: $("dish-name").value.trim(),
        category: $("dish-category").value.trim() || "其他",
        note: $("dish-note").value.trim(),
        image: $("dish-image-filename").value.trim(),
      };
      try {
        if (id) {
          await api(`/api/dishes/${id}`, { method: "PUT", json: payload });
          showToast("菜品已更新");
        } else {
          await api("/api/dishes", { method: "POST", json: payload });
          showToast("菜品已添加");
        }
        closeModal("dish-modal");
        await loadDishes();
      } catch (err) {
        showToast(err.message);
      }
    });

    $("dish-toggle-active-btn").addEventListener("click", async () => {
      const id = $("dish-id").value;
      const nextActive = Number($("dish-toggle-active-btn").dataset.nextActive);
      if (!id) return;
      try {
        await api(`/api/dishes/${id}`, { method: "PUT", json: { active: nextActive } });
        closeModal("dish-modal");
        await loadDishes();
        showToast(nextActive ? "已恢复启用" : "已停用（历史记录不受影响）");
      } catch (err) {
        showToast(err.message);
      }
    });

    // Order tab controls
    $("view-week-btn").addEventListener("click", () => {
      state.orderView = "week";
      $("view-week-btn").classList.add("active");
      $("view-day-btn").classList.remove("active");
      $("week-view").classList.remove("hidden");
      $("day-view").classList.add("hidden");
      loadOrderTab();
    });
    $("view-day-btn").addEventListener("click", () => {
      state.orderView = "day";
      $("view-day-btn").classList.add("active");
      $("view-week-btn").classList.remove("active");
      $("day-view").classList.remove("hidden");
      $("week-view").classList.add("hidden");
      loadOrderTab();
    });

    $("prev-week-btn").addEventListener("click", () => {
      state.weekStart = addDays(state.weekStart, -7);
      loadWeekOrders();
    });
    $("this-week-btn").addEventListener("click", () => {
      state.weekStart = getMonday(state.today);
      loadWeekOrders();
    });
    $("next-week-btn").addEventListener("click", () => {
      state.weekStart = addDays(state.weekStart, 7);
      loadWeekOrders();
    });

    $("prev-day-btn").addEventListener("click", () => {
      state.dayDate = addDays(state.dayDate, -1);
      loadDayView();
    });
    $("today-day-btn").addEventListener("click", () => {
      state.dayDate = state.today;
      loadDayView();
    });
    $("next-day-btn").addEventListener("click", () => {
      state.dayDate = addDays(state.dayDate, 1);
      loadDayView();
    });
    $("day-picker").addEventListener("change", (e) => {
      if (e.target.value) {
        state.dayDate = e.target.value;
        loadDayView();
      }
    });

    // Click week cell or day member row
    $("tab-order").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cell-mid]");
      if (!btn) return;
      openOrderModal(Number(btn.dataset.cellMid), btn.dataset.cellDate);
    });

    // Order modal
    $("order-dish-search").addEventListener("input", renderOrderDishOptions);
    $("order-dish-options").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-opt-dish]");
      if (!btn) return;
      state.selectedDishIdInModal = Number(btn.dataset.optDish);
      renderOrderDishOptions();
    });

    $("order-save-btn").addEventListener("click", async () => {
      if (!state.orderCtx) return;
      if (!state.selectedDishIdInModal) {
        showToast("请先选择一道菜");
        return;
      }
      try {
        await api("/api/orders", {
          method: "PUT",
          json: {
            member_id: state.orderCtx.memberId,
            dish_id: state.selectedDishIdInModal,
            date: state.orderCtx.date,
            meal: "lunch",
            remark: $("order-remark-input").value.trim(),
          },
        });
        closeModal("order-modal");
        showToast("已保存点餐");
        await loadOrderTab();
      } catch (err) {
        showToast(err.message);
      }
    });

    $("order-cancel-btn").addEventListener("click", async () => {
      if (!state.orderCtx || !state.orderCtx.existing) return;
      try {
        await api(`/api/orders/${state.orderCtx.existing.id}`, { method: "DELETE" });
        closeModal("order-modal");
        showToast("已取消本餐");
        await loadOrderTab();
      } catch (err) {
        showToast(err.message);
      }
    });

    // Copy summary
    $("copy-summary-btn").addEventListener("click", openCopySummaryModal);
    $("copy-mode-dish").addEventListener("click", () => {
      state.copyMode = "dish";
      updateCopyTextarea();
    });
    $("copy-mode-member").addEventListener("click", () => {
      state.copyMode = "member";
      updateCopyTextarea();
    });
    $("copy-select-btn").addEventListener("click", () => {
      const ta = $("copy-textarea");
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      showToast("已全选，可长按复制");
    });
    $("copy-exec-btn").addEventListener("click", () => {
      copyTextWithFallback($("copy-textarea").value);
    });

    // Wheel controls
    $("wheel-category").addEventListener("change", refreshWheelPool);
    $("wheel-exclude-recent").addEventListener("change", refreshWheelPool);
    $("wheel-shuffle-btn").addEventListener("click", refreshWheelPool);
    $("wheel-spin-btn").addEventListener("click", spinWheel);

    $("wheel-confirm-eat-btn").addEventListener("click", async () => {
      if (!state.wheelWinner) return;
      if (!state.meId) {
        closeModal("wheel-result-modal");
        openMemberModal();
        showToast("请先选择「我是谁」");
        return;
      }
      try {
        await api("/api/orders", {
          method: "PUT",
          json: {
            member_id: state.meId,
            dish_id: state.wheelWinner.id,
            date: state.today,
            meal: "lunch",
            remark: $("wheel-result-remark").value.trim(),
          },
        });
        closeModal("wheel-result-modal");
        showToast(`已记录今天午饭：${state.wheelWinner.name}`);
      } catch (err) {
        showToast(err.message);
      }
    });

    // Stats controls
    $("stats-3m-btn").addEventListener("click", () => {
      $("stats-from").value = addDays(state.today, -90);
      $("stats-to").value = state.today;
      loadStats();
    });
    $("stats-1m-btn").addEventListener("click", () => {
      $("stats-from").value = addDays(state.today, -30);
      $("stats-to").value = state.today;
      loadStats();
    });
    $("stats-query-btn").addEventListener("click", loadStats);
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
