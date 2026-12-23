(() => {
  const PAGE_SIZE = 12;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const STORAGE_KEY_SETTINGS = "lukit_calc_settings_v1";
  const STORAGE_KEY_HISTORY = "lukit_calc_history_v1";

  const isInLukit = Boolean(window.parent && window.parent !== window && window.LukitSDK);
  const lukit = window.LukitSDK
    ? window.LukitSDK.createClient({ bindEscapeKey: false })
    : null;

  // ========== 1. 安全的递归下降算式求值引擎 ==========
  const MATH_CONSTS = { pi: Math.PI, PI: Math.PI, e: Math.E, E: Math.E };
  const MATH_FUNCS = {
    sqrt: (x) => Math.sqrt(x),
    abs: (x) => Math.abs(x),
    round: (x, d = 0) => {
      const f = Math.pow(10, d);
      return Math.round(x * f) / f;
    },
    floor: (x) => Math.floor(x),
    ceil: (x) => Math.ceil(x),
    pow: (a, b) => Math.pow(a, b),
    min: (...args) => Math.min(...args),
    max: (...args) => Math.max(...args),
    sin: (x) => Math.sin(x),
    cos: (x) => Math.cos(x),
    tan: (x) => Math.tan(x),
    log: (x) => Math.log(x),
    ln: (x) => Math.log(x),
    log10: (x) => Math.log10(x),
    log2: (x) => Math.log2(x),
  };

  function normalizeExpr(raw) {
    return String(raw || "")
      .replace(/[（【]/g, "(")
      .replace(/[）】]/g, ")")
      .replace(/[×·✕]/g, "*")
      .replace(/[÷]/g, "/")
      .replace(/[＋]/g, "+")
      .replace(/[－—–]/g, "-")
      .replace(/[，]/g, ",")
      .trim();
  }

  function tokenize(expr) {
    const tokens = [];
    let i = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if (/[0-9.]/.test(ch)) {
        let numStr = "";
        let dotCount = 0;
        while (i < expr.length && /[0-9._]/.test(expr[i])) {
          if (expr[i] === ".") dotCount += 1;
          if (expr[i] !== "_") numStr += expr[i];
          i += 1;
        }
        if (dotCount > 1 || numStr === ".") throw new Error("数字格式有误");
        tokens.push({ type: "NUM", value: parseFloat(numStr) });
        continue;
      }
      if (/[a-zA-Z_]/.test(ch)) {
        let id = "";
        while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
          id += expr[i];
          i += 1;
        }
        tokens.push({ type: "ID", value: id });
        continue;
      }
      if ("+-*/^%(),".includes(ch)) {
        tokens.push({ type: "OP", value: ch });
        i += 1;
        continue;
      }
      throw new Error(`无法识别 "${ch}"`);
    }
    return tokens;
  }

  function evaluateSingle(rawCode) {
    const code = normalizeExpr(rawCode);
    if (!code) return { empty: true, ok: false };
    try {
      const tokens = tokenize(code);
      if (tokens.length === 0) return { empty: true, ok: false };
      let pos = 0;
      const peek = () => tokens[pos];
      const consume = () => tokens[pos++];

      function parseAddSub() {
        let left = parseMulDiv();
        while (peek() && peek().type === "OP" && (peek().value === "+" || peek().value === "-")) {
          const op = consume().value;
          const right = parseMulDiv();
          left = op === "+" ? left + right : left - right;
        }
        return left;
      }

      function parseMulDiv() {
        let left = parsePower();
        while (peek() && peek().type === "OP" && (peek().value === "*" || peek().value === "/")) {
          const op = consume().value;
          const right = parsePower();
          if (op === "/") {
            if (right === 0) throw new Error("除数不能为 0");
            left = left / right;
          } else {
            left = left * right;
          }
        }
        return left;
      }

      function parsePower() {
        let base = parseUnary();
        if (peek() && peek().type === "OP" && peek().value === "^") {
          consume();
          const exp = parsePower();
          base = Math.pow(base, exp);
        }
        return base;
      }

      function parseUnary() {
        if (peek() && peek().type === "OP" && (peek().value === "+" || peek().value === "-")) {
          const op = consume().value;
          const val = parseUnary();
          return op === "-" ? -val : val;
        }
        return parsePostfix();
      }

      function parsePostfix() {
        let val = parsePrimary();
        while (peek() && peek().type === "OP" && peek().value === "%") {
          consume();
          val = val / 100;
        }
        return val;
      }

      function parsePrimary() {
        const tok = peek();
        if (!tok) throw new Error("算式未完成");
        if (tok.type === "NUM") {
          consume();
          return tok.value;
        }
        if (tok.type === "ID") {
          consume();
          const name = tok.value;
          if (peek() && peek().type === "OP" && peek().value === "(") {
            consume();
            const args = [];
            if (!(peek() && peek().type === "OP" && peek().value === ")")) {
              args.push(parseAddSub());
              while (peek() && peek().type === "OP" && peek().value === ",") {
                consume();
                args.push(parseAddSub());
              }
            }
            if (!peek() || peek().value !== ")") throw new Error("缺少右括号");
            consume();
            const fn = MATH_FUNCS[name.toLowerCase()];
            if (!fn) throw new Error(`未知函数 ${name}()`);
            if (args.length === 0) throw new Error(`${name}() 缺少参数`);
            return fn(...args);
          }
          if (Object.prototype.hasOwnProperty.call(MATH_CONSTS, name)) {
            return MATH_CONSTS[name];
          }
          throw new Error(`无法识别 "${name}"`);
        }
        if (tok.type === "OP" && tok.value === "(") {
          consume();
          const val = parseAddSub();
          if (!peek() || peek().value !== ")") throw new Error("缺少右括号");
          consume();
          return val;
        }
        throw new Error(`语法错误 "${tok.value}"`);
      }

      const rawVal = parseAddSub();
      if (pos < tokens.length) throw new Error(`多余符号 "${tokens[pos].value}"`);
      if (!Number.isFinite(rawVal)) throw new Error("结果超出范围");
      const cleanVal = Math.abs(rawVal) < 1e-14 ? 0 : parseFloat(rawVal.toPrecision(12));
      return { ok: true, value: cleanVal };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  function isMathExpression(input) {
    const code = normalizeExpr(input);
    if (!code || code.length < 2) return false;
    const hasOpOrFunc =
      /[+\-*/^%()]/.test(code) ||
      /\b(sqrt|sin|cos|tan|log|log10|log2|ln|abs|pow|round|floor|ceil|min|max)\s*\(/i.test(code);
    const hasDigitOrConst = /\d/.test(code) || /\b(pi|e)\b/i.test(code);
    if (!hasOpOrFunc || !hasDigitOrConst) return false;
    if (!/^[0-9a-zA-Z_+\-*/^%().,\s]+$/.test(code)) return false;
    return evaluateSingle(code).ok;
  }

  // 解析由换行符、制表符、空格、逗号或分号分隔的数字串（兼容 Excel 千分位数字）
  function extractDelimitedNumbers(raw) {
    if (!raw || typeof raw !== "string") return [];
    const trimmed = raw.trim();
    if (!trimmed) return [];
    const hasLineOrTab = /[\r\n\t]/.test(trimmed);
    const parts = hasLineOrTab
      ? trimmed.split(/[\r\n\t;；、\s]+/).filter(Boolean)
      : trimmed.split(/[,，;；、\s]+/).filter(Boolean);
    const nums = [];
    for (const p of parts) {
      const clean = hasLineOrTab ? p.replace(/,/g, "") : p;
      if (/^[+-]?\d+(?:\.\d+)?$/.test(clean)) {
        const v = parseFloat(clean);
        if (Number.isFinite(v)) nums.push(v);
      } else {
        return [];
      }
    }
    return nums;
  }

  // 将分隔数字串直接转换为真实可编辑的求和 / 求平均值算式
  function buildAggregateExpression(raw, featureCode) {
    const nums = extractDelimitedNumbers(raw);
    if (nums.length < 2) return "";
    const sumExpr = nums
      .map((n, idx) => {
        const s = String(n);
        if (idx === 0) return s;
        return n < 0 ? ` - ${String(Math.abs(n))}` : ` + ${s}`;
      })
      .join("");
    if (featureCode === "avg") {
      return `(${sumExpr}) / ${nums.length}`;
    }
    return sumExpr;
  }

  function formatNumber(num, precision, useGrouping) {
    if (!Number.isFinite(num)) return "NaN";
    if (precision === "full") {
      return useGrouping
        ? num.toLocaleString("en-US", { maximumFractionDigits: 12 })
        : String(num);
    }
    if (precision === "auto") {
      return num.toLocaleString("en-US", {
        useGrouping,
        maximumFractionDigits: 6,
      });
    }
    const digits = parseInt(precision, 10);
    return num.toLocaleString("en-US", {
      useGrouping,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function cleanFloat(v) {
    return Math.abs(v) < 1e-14 ? 0 : parseFloat(v.toPrecision(12));
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, "&#39;");
  }

  // ========== 2. 插件状态 ==========
  let nextRowId = 1;
  const state = {
    mode: "calculator", // "calculator" | "settings"
    activeFeature: "calculator", // "calculator" | "sum" | "avg"
    pendingEntryCommit: false,
    lastEnterSeq: -1,
    lastSubmitSeq: 0,
    suppressedStaleInput: "",
    suppressedStaleUntil: 0,
    liveQuery: "",
    precision: "auto",
    useGrouping: true,
    copyWithGrouping: false,
    maxHistory: 50,
    expireDays: 7,
    loadedCount: PAGE_SIZE,
    activeRowId: null,
    selectedIds: new Set(),
    lastCheckedIdx: null,
    rows: [],
  };

  // ========== 3. DOM 引用 ==========
  const pluginRoot = document.getElementById("pluginRoot");
  const pluginView = document.getElementById("pluginView");
  const livePreviewArea = document.getElementById("livePreviewArea");
  const exprList = document.getElementById("exprList");
  const calcFooter = document.querySelector(".calc-footer");
  const btnOpenSettings = document.getElementById("btnOpenSettings");
  const btnClearAll = document.getElementById("btnClearAll");
  const clearConfirmGroup = document.getElementById("clearConfirmGroup");
  const btnConfirmClear = document.getElementById("btnConfirmClear");
  const btnCancelClear = document.getElementById("btnCancelClear");
  const selectedCountLabel = document.getElementById("selectedCountLabel");
  const btnCopySummary = document.getElementById("btnCopySummary");
  const summaryValueText = document.getElementById("summaryValueText");
  const btnClearSelection = document.getElementById("btnClearSelection");

  const settingsView = document.getElementById("settingsView");
  const btnBackToCalc = document.getElementById("btnBackToCalc");
  const precisionSeg = document.getElementById("precisionSeg");
  const groupingToggleWrap = document.getElementById("groupingToggleWrap");
  const groupingToggleBtn = document.getElementById("groupingToggleBtn");
  const groupingToggleLabel = document.getElementById("groupingToggleLabel");
  const copyGroupingToggleWrap = document.getElementById("copyGroupingToggleWrap");
  const copyGroupingToggleBtn = document.getElementById("copyGroupingToggleBtn");
  const copyGroupingToggleLabel = document.getElementById("copyGroupingToggleLabel");
  const maxHistorySeg = document.getElementById("maxHistorySeg");
  const expireDaysSeg = document.getElementById("expireDaysSeg");

  // ========== 4. 宿主能力封装 ==========
  function notify(message) {
    if (isInLukit && lukit) {
      lukit.ui.notify(message).catch(() => {});
    }
  }

  async function copyText(text, successMsg) {
    if (!text) return;
    if (isInLukit && lukit) {
      try {
        await lukit.clipboard.write(text);
        notify(successMsg || `已复制 ${text}`);
        return;
      } catch {}
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        notify(successMsg || `已复制 ${text}`);
        return;
      } catch {}
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
    } catch {}
    document.body.removeChild(ta);
    notify(successMsg || `已复制 ${text}`);
  }

  let saveHistoryTimer = null;
  function scheduleSaveHistory() {
    if (saveHistoryTimer) clearTimeout(saveHistoryTimer);
    saveHistoryTimer = setTimeout(persistHistory, 220);
  }

  function persistHistory() {
    const payload = {
      rows: state.rows.map((r) => ({ expr: r.expr, updatedAt: r.updatedAt })),
    };
    try {
      localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(payload));
    } catch {}
    if (isInLukit && lukit) {
      lukit.fs.write(payload).catch(() => {});
    }
  }

  function persistSettings() {
    const payload = {
      precision: state.precision,
      useGrouping: state.useGrouping,
      copyWithGrouping: state.copyWithGrouping,
      maxHistory: state.maxHistory,
      expireDays: state.expireDays,
    };
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(payload));
    } catch {}
    if (isInLukit && lukit) {
      lukit.sync.write(payload).catch(() => {});
    }
  }

  function applySettingsObject(obj) {
    if (!obj || typeof obj !== "object") return;
    if (["auto", "2", "4", "full"].includes(obj.precision)) state.precision = obj.precision;
    if (typeof obj.useGrouping === "boolean") state.useGrouping = obj.useGrouping;
    if (typeof obj.copyWithGrouping === "boolean") state.copyWithGrouping = obj.copyWithGrouping;
    if ([20, 50, 100, 200].includes(Number(obj.maxHistory))) state.maxHistory = Number(obj.maxHistory);
    if ([1, 3, 7, 30].includes(Number(obj.expireDays))) state.expireDays = Number(obj.expireDays);
  }

  function applyHistoryObject(obj) {
    if (!obj || !Array.isArray(obj.rows)) return;
    const loaded = [];
    for (const item of obj.rows) {
      if (item && typeof item.expr === "string") {
        loaded.push({
          id: ++nextRowId,
          expr: item.expr,
          updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : Date.now(),
        });
      }
    }
    state.rows = loaded;
    state.loadedCount = Math.min(PAGE_SIZE, state.rows.length);
  }

  async function hydrateFromStorage() {
    try {
      const localS = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (localS) applySettingsObject(JSON.parse(localS));
    } catch {}
    try {
      const localH = localStorage.getItem(STORAGE_KEY_HISTORY);
      if (localH) applyHistoryObject(JSON.parse(localH));
    } catch {}

    if (isInLukit && lukit) {
      try {
        const synced = await lukit.sync.read();
        if (synced && Object.keys(synced).length > 0) applySettingsObject(synced);
      } catch {}
      try {
        const fsData = await lukit.fs.read();
        if (fsData && Array.isArray(fsData.rows)) applyHistoryObject(fsData);
      } catch {}
    }

    pruneHistory(false);
    renderMode();
  }

  // ========== 5. 历史过期清理与上限截断 ==========
  function pruneHistory(notifyIfPruned = false) {
    const beforeCount = state.rows.length;
    const now = Date.now();
    if (state.expireDays > 0) {
      const cutoff = now - state.expireDays * DAY_MS;
      state.rows = state.rows.filter((r) => r.updatedAt >= cutoff);
    }
    if (state.rows.length > state.maxHistory) {
      state.rows = state.rows.slice(0, state.maxHistory);
    }
    const validIdSet = new Set(state.rows.map((r) => r.id));
    state.selectedIds.forEach((id) => {
      if (!validIdSet.has(id)) state.selectedIds.delete(id);
    });
    state.loadedCount = Math.min(Math.max(state.loadedCount, PAGE_SIZE), Math.max(state.rows.length, 0));
    if (state.rows.length !== beforeCount) {
      scheduleSaveHistory();
      if (notifyIfPruned) {
        notify(`已清理 ${beforeCount - state.rows.length} 条旧记录`);
      }
    }
  }

  // 将原始输入解析为有效算式（若来自求和/平均值入口或粘贴分隔数字串则自动转为真实算式）
  function resolveInputExpression(raw, featureOverride = null) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return "";
    const feat = featureOverride || state.activeFeature;
    if (feat === "sum" || feat === "avg") {
      const agg = buildAggregateExpression(trimmed, feat);
      if (agg) return agg;
    }
    // 普通计算器模式下若粘贴了多行/制表符数字串，也自动按求和算式处理
    if (/[\r\n\t]/.test(trimmed)) {
      const agg = buildAggregateExpression(trimmed, "sum");
      if (agg) return agg;
    }
    return trimmed;
  }

  // ========== 6. 渲染各视图 ==========
  function renderLivePreview() {
    const resolved = resolveInputExpression(state.liveQuery);
    if (!resolved) {
      const idleTip =
        state.activeFeature === "sum"
          ? "粘贴数字串自动生成求和算式"
          : state.activeFeature === "avg"
            ? "粘贴数字串自动生成均值算式"
            : "输入算式实时计算";
      livePreviewArea.innerHTML = `<span class="live-placeholder">${idleTip}</span>`;
      return;
    }
    const res = evaluateSingle(resolved);
    if (res.ok) {
      const displayVal = formatNumber(res.value, state.precision, state.useGrouping);
      const copyVal = formatNumber(res.value, state.precision, state.copyWithGrouping);
      livePreviewArea.innerHTML = `
        <button type="button" class="live-result-chip" id="btnCopyLivePreview" data-live-val="${escapeAttr(copyVal)}" title="点击复制 ${escapeAttr(copyVal)}">
          <span class="eq">=</span>
          <span>${displayVal}</span>
        </button>
        <button type="button" class="live-save-btn" id="btnSaveLiveExpr" title="置顶到下方首行 (Enter)">
          <span class="kbd">Enter</span> 置顶
        </button>
      `;
    } else if (!res.empty) {
      livePreviewArea.innerHTML = `<span class="live-error-pill">${escapeHtml(res.error)}</span>`;
    }
  }

  function buildRowHtml(row) {
    const res = evaluateSingle(row.expr);
    const isActive = row.id === state.activeRowId;
    const isChecked = state.selectedIds.has(row.id);
    let pillClass = "expr-result-pill";
    let pillContent = `<span class="eq-sign">=</span> <span>—</span>`;
    let copyVal = "";

    if (res.empty) {
      pillClass += " is-empty";
      pillContent = `<span>—</span>`;
    } else if (res.ok) {
      const displayVal = formatNumber(res.value, state.precision, state.useGrouping);
      copyVal = formatNumber(res.value, state.precision, state.copyWithGrouping);
      pillContent = `<span class="eq-sign">=</span> <span>${displayVal}</span>`;
    } else {
      pillClass += " is-error";
      pillContent = `<span>${escapeHtml(res.error)}</span>`;
    }

    return `
      <div class="expr-row ${isActive ? "is-active" : ""} ${isChecked ? "is-checked" : ""}" data-row-id="${row.id}">
        <input
          type="text"
          class="expr-input"
          data-row-input="${row.id}"
          value="${escapeAttr(row.expr)}"
          placeholder="输入算式"
          autocomplete="off"
          spellcheck="false"
        />
        <div class="expr-result-col">
          <button
            type="button"
            class="${pillClass}"
            data-copy-result="${escapeAttr(copyVal)}"
            title="${copyVal ? "复制 " + copyVal : ""}"
          >${pillContent}</button>
          <button type="button" class="row-del-btn" data-del-row="${row.id}" title="删除" aria-label="删除">
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
      </div>
    `;
  }

  function buildLazySentinelHtml() {
    const total = state.rows.length;
    const loaded = Math.min(state.loadedCount, total);
    if (total === 0 || loaded >= total) return "";
    return `<div class="lazy-sentinel" id="lazySentinel">加载更多</div>`;
  }

  function renderPluginRows(preserveFocusId = null, caretPos = null) {
    const total = state.rows.length;
    pluginView.classList.toggle("is-empty-list", total === 0);
    if (total === 0) {
      exprList.innerHTML = "";
      exprList.classList.add("hidden");
      if (calcFooter) calcFooter.classList.add("hidden");
      clearConfirmGroup.classList.add("hidden");
      btnClearAll.classList.add("hidden");
      updateFooterSummary();
      return;
    }
    exprList.classList.remove("hidden");
    if (calcFooter) calcFooter.classList.remove("hidden");
    if (clearConfirmGroup.classList.contains("hidden")) {
      btnClearAll.classList.remove("hidden");
    }
    const visibleCount = Math.min(state.loadedCount, total);
    const visibleRows = state.rows.slice(0, visibleCount);
    exprList.innerHTML = visibleRows.map(buildRowHtml).join("") + buildLazySentinelHtml();
    updateFooterSummary();

    if (preserveFocusId !== null) {
      const inp = exprList.querySelector(`input[data-row-input="${preserveFocusId}"]`);
      if (inp) {
        inp.focus();
        if (typeof caretPos === "number") inp.setSelectionRange(caretPos, caretPos);
      }
    }
  }

  function loadMoreRows() {
    const total = state.rows.length;
    if (state.loadedCount >= total) return;
    const start = state.loadedCount;
    const end = Math.min(start + PAGE_SIZE, total);
    state.loadedCount = end;

    const oldSentinel = document.getElementById("lazySentinel");
    if (oldSentinel) oldSentinel.remove();

    const fragHtml = state.rows.slice(start, end).map(buildRowHtml).join("") + buildLazySentinelHtml();
    exprList.insertAdjacentHTML("beforeend", fragHtml);
    updateFooterSummary();
  }

  function updateFooterSummary() {
    const selectedRows = state.rows.filter((r) => state.selectedIds.has(r.id));
    const selectedCount = selectedRows.length;
    let sumVal = 0;
    for (const row of selectedRows) {
      const res = evaluateSingle(row.expr);
      if (res.ok) sumVal += res.value;
    }
    const cleanSum = cleanFloat(sumVal);
    const displaySum = formatNumber(cleanSum, state.precision, state.useGrouping);
    const copySum = formatNumber(cleanSum, state.precision, state.copyWithGrouping);

    selectedCountLabel.textContent = `已选 ${selectedCount} 条 · Sum`;
    summaryValueText.textContent = displaySum;
    btnCopySummary.dataset.summaryVal = selectedCount > 0 ? copySum : "";
    btnClearSelection.classList.toggle("hidden", selectedCount === 0);
  }

  function updateSingleRowResultInPlace(rowId) {
    const row = state.rows.find((r) => r.id === rowId);
    const rowEl = exprList.querySelector(`.expr-row[data-row-id="${rowId}"]`);
    if (!row || !rowEl) return;
    const res = evaluateSingle(row.expr);
    const pill = rowEl.querySelector(".expr-result-pill");
    if (res.empty) {
      pill.className = "expr-result-pill is-empty";
      pill.innerHTML = `<span>—</span>`;
      pill.dataset.copyResult = "";
      pill.title = "";
    } else if (res.ok) {
      const displayVal = formatNumber(res.value, state.precision, state.useGrouping);
      const copyVal = formatNumber(res.value, state.precision, state.copyWithGrouping);
      pill.className = "expr-result-pill";
      pill.innerHTML = `<span class="eq-sign">=</span> <span>${displayVal}</span>`;
      pill.dataset.copyResult = copyVal;
      pill.title = `复制 ${copyVal}`;
    } else {
      pill.className = "expr-result-pill is-error";
      pill.innerHTML = `<span>${escapeHtml(res.error)}</span>`;
      pill.dataset.copyResult = "";
      pill.title = "";
    }
    updateFooterSummary();
  }

  function focusRowInput(rowId, atEnd = true) {
    const inp = exprList.querySelector(`input[data-row-input="${rowId}"]`);
    if (inp) {
      inp.focus();
      if (atEnd) {
        const len = inp.value.length;
        inp.setSelectionRange(len, len);
      }
    }
  }

  function prependRow(exprText = "", showNotify = false) {
    const trimmed = String(exprText || "").trim();
    if (trimmed) {
      const existingIdx = state.rows.findIndex((r) => r.expr.trim() === trimmed);
      if (existingIdx !== -1) {
        const [existing] = state.rows.splice(existingIdx, 1);
        existing.updatedAt = Date.now();
        state.rows.unshift(existing);
        state.activeRowId = existing.id;
        pruneHistory(false);
        scheduleSaveHistory();
        if (state.mode !== "calculator") {
          state.mode = "calculator";
          renderMode();
        } else {
          renderLivePreview();
          renderPluginRows();
        }
        exprList.scrollTop = 0;
        if (showNotify) notify("已置顶");
        return;
      }
    }
    const newId = ++nextRowId;
    state.rows.unshift({ id: newId, expr: trimmed, updatedAt: Date.now() });
    state.loadedCount = Math.min(Math.max(state.loadedCount + 1, PAGE_SIZE), state.rows.length);
    pruneHistory(false);
    scheduleSaveHistory();
    state.activeRowId = newId;
    if (state.mode !== "calculator") {
      state.mode = "calculator";
      renderMode();
    } else {
      renderLivePreview();
      renderPluginRows();
    }
    exprList.scrollTop = 0;
    if (showNotify) notify("已置顶");
  }

  function commitLiveQuery(overrideRaw = null, showNotify = false, featureOverride = null) {
    const raw = overrideRaw !== null ? String(overrideRaw) : state.liveQuery;
    const expr = resolveInputExpression(raw, featureOverride);
    if (!expr) return false;
    state.liveQuery = "";
    state.activeFeature = "calculator";
    if (isInLukit && lukit) {
      lukit.input.clear({ silent: true, focus: true });
    }
    prependRow(expr, showNotify);
    syncHostPlaceholder();
    return true;
  }

  function deleteRow(rowId) {
    const idx = state.rows.findIndex((r) => r.id === rowId);
    if (idx === -1) return;
    state.rows.splice(idx, 1);
    state.selectedIds.delete(rowId);
    state.loadedCount = Math.min(state.loadedCount, state.rows.length);
    if (state.rows.length > 0) {
      const nextIdx = Math.max(0, Math.min(idx, state.rows.length - 1));
      state.activeRowId = state.rows[nextIdx].id;
    } else {
      state.activeRowId = null;
    }
    scheduleSaveHistory();
    renderPluginRows();
  }

  function renderSettingsState() {
    precisionSeg.querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.precision === state.precision);
    });
    groupingToggleBtn.classList.toggle("is-on", state.useGrouping);
    groupingToggleWrap.setAttribute("aria-checked", String(state.useGrouping));
    groupingToggleLabel.textContent = state.useGrouping ? "开" : "关";

    copyGroupingToggleBtn.classList.toggle("is-on", state.copyWithGrouping);
    copyGroupingToggleWrap.setAttribute("aria-checked", String(state.copyWithGrouping));
    copyGroupingToggleLabel.textContent = state.copyWithGrouping ? "开" : "关";

    maxHistorySeg.querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", parseInt(b.dataset.max, 10) === state.maxHistory);
    });
    expireDaysSeg.querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", parseInt(b.dataset.days, 10) === state.expireDays);
    });
  }

  function syncHostPlaceholder() {
    if (!isInLukit || !lukit) return;
    if (state.mode === "settings") {
      lukit.input.setPlaceholder("按 Esc 返回计算器");
    } else if (state.activeFeature === "sum") {
      lukit.input.setPlaceholder("粘贴数字串，自动生成求和算式");
    } else if (state.activeFeature === "avg") {
      lukit.input.setPlaceholder("粘贴数字串，自动生成均值算式");
    } else {
      lukit.input.setPlaceholder("输入算式，回车置顶");
    }
  }

  function renderMode() {
    const isCalc = state.mode === "calculator";
    const isSettings = state.mode === "settings";

    pluginView.classList.toggle("hidden", !isCalc);
    settingsView.classList.toggle("hidden", !isSettings);

    syncHostPlaceholder();

    if (isCalc) {
      renderLivePreview();
      renderPluginRows();
    } else if (isSettings) {
      renderSettingsState();
    }
  }

  // ========== 7. 路由与宿主事件接入 ==========
  function handleIncomingPayload(rawPayload, featureCode) {
    const trimmed = String(rawPayload || "").trim();
    if (!trimmed) return false;

    if (featureCode === "sum" || featureCode === "avg") {
      const expr = buildAggregateExpression(trimmed, featureCode);
      if (expr) {
        state.mode = "calculator";
        state.activeFeature = "calculator";
        state.liveQuery = expr;
        state.pendingEntryCommit = false;
        state.suppressedStaleInput = trimmed;
        state.suppressedStaleUntil = Date.now() + 800;
        if (isInLukit && lukit) {
          lukit.input.set(expr, { silent: true, focus: true });
        }
        renderMode();
        return true;
      }
      return false;
    }

    if (isMathExpression(trimmed)) {
      state.mode = "calculator";
      state.liveQuery = "";
      state.pendingEntryCommit = false;
      state.suppressedStaleInput = trimmed;
      state.suppressedStaleUntil = Date.now() + 800;
      if (isInLukit && lukit) lukit.input.clear({ silent: true, focus: true });
      prependRow(trimmed, false);
      return true;
    }
    return false;
  }

  function applyThemeInfo(theme) {
    if (!theme) return;
    const resolved = theme.resolvedTheme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", resolved);
    if (theme.accent && /^#[0-9a-fA-F]{6}$/.test(theme.accent)) {
      document.documentElement.style.setProperty("--accent", theme.accent);
    }
  }

  if (lukit) {
    lukit.onThemeChange(applyThemeInfo);
    if (isInLukit) {
      lukit.theme.get().then(applyThemeInfo).catch(() => {});
      lukit.input.configure({ debounceMs: 0, emitDuringComposition: false, forwardKeys: ["ArrowDown"] });
      if (lukit.window && typeof lukit.window.observeAutoHeight === "function") {
        lukit.window.observeAutoHeight(pluginRoot, { minHeight: 46, maxHeight: 460 });
      }
    }

    lukit.onInput((value) => {
      const nextVal = value || "";
      const trimmedNext = nextVal.trim();
      if (
        trimmedNext &&
        state.suppressedStaleInput &&
        trimmedNext === state.suppressedStaleInput &&
        Date.now() <= state.suppressedStaleUntil
      ) {
        return;
      }
      if (trimmedNext !== state.suppressedStaleInput) {
        state.suppressedStaleInput = "";
        state.suppressedStaleUntil = 0;
      }
      if (state.pendingEntryCommit && trimmedNext) {
        if (handleIncomingPayload(nextVal, state.activeFeature)) {
          return;
        }
        state.pendingEntryCommit = false;
      }
      state.liveQuery = nextVal;
      if (state.mode === "calculator") {
        renderLivePreview();
      }
    });

    if (lukit.input && typeof lukit.input.onSubmit === "function") {
      lukit.input.onSubmit((event) => {
        if (!event) return;
        if (typeof event.seq === "number" && event.seq > 0) {
          if (event.seq === state.lastSubmitSeq) return;
          state.lastSubmitSeq = event.seq;
        }
        const raw = typeof event.value === "string" ? event.value : "";
        const feat =
          event.featureCode === "sum" || event.featureCode === "avg"
            ? event.featureCode
            : state.activeFeature;
        if (!raw.trim() && !state.liveQuery.trim()) return;
        commitLiveQuery(raw.trim() ? raw : null, false, feat);
      });
    }

    if (lukit.input && typeof lukit.input.onKeyDown === "function") {
      lukit.input.onKeyDown((event) => {
        if (!event || state.mode !== "calculator") return;
        if (event.key === "ArrowDown" && state.rows.length > 0) {
          state.activeRowId = state.rows[0].id;
          focusRowInput(state.activeRowId, true);
        }
      });
    }

    lukit.onRouteChange((event) => {
      if (!event) return;
      const target = event.route || event.pageId || "calculator";
      if (target === "settings") {
        state.mode = "settings";
        renderMode();
        return;
      }
      state.mode = "calculator";
      state.activeFeature = target === "sum" || target === "avg" ? target : "calculator";
      if (!handleIncomingPayload(event.params?.input || "", state.activeFeature)) {
        renderMode();
      }
    });
  }

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "lukit:feature") {
      const target = msg.route || msg.featureCode || "calculator";
      if (target === "settings") {
        state.mode = "settings";
        renderMode();
        return;
      }
      state.mode = "calculator";
      state.activeFeature = target === "sum" || target === "avg" ? target : "calculator";
      const isNewEntry = typeof msg.enterSeq === "number" && msg.enterSeq !== state.lastEnterSeq;
      if (isNewEntry) {
        state.lastEnterSeq = msg.enterSeq;
        state.pendingEntryCommit = true;
      }
      const payload = msg.params?.input || msg.input || "";
      if (!handleIncomingPayload(payload, state.activeFeature)) {
        renderMode();
      }
    } else if (msg.type === "lukit:attachment") {
      const att = msg.attachment;
      if (att && att.kind === "text" && typeof att.text === "string" && att.text.trim()) {
        const feat = msg.featureCode === "avg" ? "avg" : msg.featureCode === "sum" ? "sum" : state.activeFeature;
        if (!handleIncomingPayload(att.text, feat)) {
          state.liveQuery = att.text.trim();
          renderLivePreview();
        }
      }

    } else if (msg.type === "lukit:lifecycle") {
      if (msg.phase === "hidden") {
        clearConfirmGroup.classList.add("hidden");
        btnClearAll.classList.remove("hidden");
        state.pendingEntryCommit = false;
      } else if (msg.phase === "shown") {
        pruneHistory(false);
        renderMode();
      }
    }
  });

  // ========== 8. UI 事件绑定 ==========
  livePreviewArea.addEventListener("click", (e) => {
    const chip = e.target.closest("#btnCopyLivePreview");
    if (chip && chip.dataset.liveVal) {
      copyText(chip.dataset.liveVal, `已复制 ${chip.dataset.liveVal}`);
      return;
    }
    const saveBtn = e.target.closest("#btnSaveLiveExpr");
    if (saveBtn) {
      commitLiveQuery(null, true);
    }
  });

  exprList.addEventListener("scroll", () => {
    if (state.loadedCount >= state.rows.length) return;
    if (exprList.scrollTop + exprList.clientHeight >= exprList.scrollHeight - 48) {
      loadMoreRows();
    }
  });

  exprList.addEventListener("input", (e) => {
    const inp = e.target.closest("input[data-row-input]");
    if (!inp) return;
    const rowId = parseInt(inp.dataset.rowInput, 10);
    const row = state.rows.find((r) => r.id === rowId);
    if (row) {
      row.expr = inp.value;
      row.updatedAt = Date.now();
      updateSingleRowResultInPlace(rowId);
      scheduleSaveHistory();
    }
  });

  exprList.addEventListener("focusin", (e) => {
    const rowEl = e.target.closest(".expr-row");
    if (!rowEl) return;
    const rowId = parseInt(rowEl.dataset.rowId, 10);
    if (state.activeRowId !== rowId) {
      state.activeRowId = rowId;
      exprList.querySelectorAll(".expr-row").forEach((el) => {
        el.classList.toggle("is-active", parseInt(el.dataset.rowId, 10) === rowId);
      });
    }
  });

  exprList.addEventListener("keydown", (e) => {
    const inp = e.target.closest("input[data-row-input]");
    if (!inp) return;
    const rowId = parseInt(inp.dataset.rowInput, 10);
    const idx = state.rows.findIndex((r) => r.id === rowId);

    if (e.key === "Enter") {
      e.preventDefault();
      prependRow("", false);
      focusRowInput(state.activeRowId, true);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (idx < Math.min(state.loadedCount, state.rows.length) - 1) {
        state.activeRowId = state.rows[idx + 1].id;
        focusRowInput(state.activeRowId, true);
      } else if (state.loadedCount < state.rows.length) {
        loadMoreRows();
        state.activeRowId = state.rows[idx + 1].id;
        focusRowInput(state.activeRowId, true);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (idx > 0) {
        state.activeRowId = state.rows[idx - 1].id;
        focusRowInput(state.activeRowId, true);
      } else if (isInLukit && lukit) {
        lukit.input.focus();
      }
    } else if (e.key === "Backspace" && inp.value === "") {
      e.preventDefault();
      deleteRow(rowId);
    }
  });

  // 单击选中当前项并清除多选；Ctrl/Cmd 切换；Shift 连选
  exprList.addEventListener("mousedown", (e) => {
    if (
      e.target.closest("[data-copy-result]") ||
      e.target.closest("[data-del-row]") ||
      e.target.closest("#lazySentinel")
    ) {
      return;
    }
    const rowEl = e.target.closest(".expr-row");
    if (!rowEl) return;
    const rowId = parseInt(rowEl.dataset.rowId, 10);
    const idx = state.rows.findIndex((r) => r.id === rowId);
    if (idx === -1) return;

    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      if (state.selectedIds.has(rowId)) state.selectedIds.delete(rowId);
      else state.selectedIds.add(rowId);
      state.lastCheckedIdx = idx;
      renderPluginRows();
    } else if (e.shiftKey) {
      e.preventDefault();
      const anchor = typeof state.lastCheckedIdx === "number" ? state.lastCheckedIdx : idx;
      const start = Math.min(anchor, idx);
      const end = Math.max(anchor, idx);
      state.selectedIds.clear();
      for (let i = start; i <= end; i += 1) {
        state.selectedIds.add(state.rows[i].id);
      }
      renderPluginRows();
    } else {
      state.selectedIds.clear();
      state.selectedIds.add(rowId);
      exprList.querySelectorAll(".expr-row").forEach((el) => {
        el.classList.toggle("is-checked", parseInt(el.dataset.rowId, 10) === rowId);
      });
      updateFooterSummary();
      state.lastCheckedIdx = idx;
    }
  });

  exprList.addEventListener("click", (e) => {
    if (e.target.closest("#lazySentinel")) {
      loadMoreRows();
      return;
    }
    const copyPill = e.target.closest("[data-copy-result]");
    if (copyPill && copyPill.dataset.copyResult) {
      copyText(copyPill.dataset.copyResult, `已复制 ${copyPill.dataset.copyResult}`);
      return;
    }
    const delBtn = e.target.closest("[data-del-row]");
    if (delBtn) {
      deleteRow(parseInt(delBtn.dataset.delRow, 10));
    }
  });

  // 单击算式项和右下角汇总栏以外的其他区域时，立即清除选中效果
  document.addEventListener("mousedown", (e) => {
    if (state.mode !== "calculator" || state.selectedIds.size === 0) return;
    if (e.target.closest(".expr-row") || e.target.closest(".summary-bar")) return;
    state.selectedIds.clear();
    state.lastCheckedIdx = null;
    exprList.querySelectorAll(".expr-row.is-checked").forEach((el) => el.classList.remove("is-checked"));
    updateFooterSummary();
  });

  // 全局键盘事件：Enter 提交顶部预览算式；Esc 返回或退出
  window.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && state.mode === "calculator") {
      if (document.activeElement && document.activeElement.matches("input[data-row-input]")) {
        return;
      }
      if (state.liveQuery.trim()) {
        e.preventDefault();
        commitLiveQuery(null, false);
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      if (state.mode === "settings") {
        state.mode = "calculator";
        renderMode();
      } else if (isInLukit && lukit) {
        lukit.escape();
      }
    }
  });

  // 清空确认
  btnClearAll.addEventListener("click", () => {
    btnClearAll.classList.add("hidden");
    clearConfirmGroup.classList.remove("hidden");
  });

  btnCancelClear.addEventListener("click", () => {
    clearConfirmGroup.classList.add("hidden");
    btnClearAll.classList.remove("hidden");
  });

  btnConfirmClear.addEventListener("click", () => {
    clearConfirmGroup.classList.add("hidden");
    btnClearAll.classList.remove("hidden");
    state.rows = [];
    state.selectedIds.clear();
    state.loadedCount = 0;
    state.activeRowId = null;
    persistHistory();
    renderPluginRows();
    notify("已清空");
  });

  btnOpenSettings.addEventListener("click", () => {
    state.mode = "settings";
    renderMode();
  });

  btnBackToCalc.addEventListener("click", () => {
    state.mode = "calculator";
    renderMode();
  });

  btnCopySummary.addEventListener("click", () => {
    const val = btnCopySummary.dataset.summaryVal;
    if (val) copyText(val, `已复制 ${val}`);
    else notify("请先选择算式");
  });

  btnClearSelection.addEventListener("click", () => {
    state.selectedIds.clear();
    state.lastCheckedIdx = null;
    renderPluginRows();
  });

  // 设置页交互
  precisionSeg.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    state.precision = btn.dataset.precision;
    renderSettingsState();
    persistSettings();
    notify(`小数位数：${btn.textContent}`);
  });

  function toggleGrouping() {
    state.useGrouping = !state.useGrouping;
    renderSettingsState();
    persistSettings();
    notify(state.useGrouping ? "千分位已开启" : "千分位已关闭");
  }

  groupingToggleWrap.addEventListener("click", toggleGrouping);
  groupingToggleWrap.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggleGrouping();
    }
  });

  function toggleCopyGrouping() {
    state.copyWithGrouping = !state.copyWithGrouping;
    renderSettingsState();
    persistSettings();
    notify(state.copyWithGrouping ? "复制保留千分位" : "复制纯数字");
  }

  copyGroupingToggleWrap.addEventListener("click", toggleCopyGrouping);
  copyGroupingToggleWrap.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggleCopyGrouping();
    }
  });

  maxHistorySeg.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    state.maxHistory = parseInt(btn.dataset.max, 10);
    pruneHistory(true);
    renderSettingsState();
    persistSettings();
    notify(`最大保留 ${state.maxHistory} 条`);
  });

  expireDaysSeg.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    state.expireDays = parseInt(btn.dataset.days, 10);
    pruneHistory(true);
    renderSettingsState();
    persistSettings();
    notify(`自动清理周期：${state.expireDays} 天`);
  });

  // ========== 9. 初始化 ==========
  hydrateFromStorage();
})();
