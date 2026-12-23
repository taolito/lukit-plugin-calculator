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
      throw new Error(`无法识别字符 "${ch}"`);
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
            if (!peek() || peek().value !== ")") throw new Error("缺少右括号 )");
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
          if (!peek() || peek().value !== ")") throw new Error("缺少右括号 )");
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

  function parseBatchEditorNumbers(raw) {
    if (!raw || !raw.trim()) return { numbers: [], sepLabel: "等待输入" };
    const trimmed = raw.trim();
    const hasLineOrTab = /[\r\n\t]/.test(trimmed);
    let sepLabel = "空白分隔";
    if (/[\r\n]/.test(trimmed) && /\t/.test(trimmed)) sepLabel = "换行 / 制表符分隔";
    else if (/[\r\n]/.test(trimmed)) sepLabel = "换行符分隔";
    else if (/\t/.test(trimmed)) sepLabel = "制表符分隔";
    else if (/[,，]/.test(trimmed)) sepLabel = "逗号分隔";
    else if (/[;；、]/.test(trimmed)) sepLabel = "分号分隔";

    const parts = hasLineOrTab
      ? trimmed.split(/[\r\n\t;；、\s]+/).filter(Boolean)
      : trimmed.split(/[,，;；、\s]+/).filter(Boolean);
    const nums = [];
    for (const p of parts) {
      const clean = hasLineOrTab ? p.replace(/,/g, "") : p;
      if (/^[+-]?\d+(?:\.\d+)?$/.test(clean)) {
        const v = parseFloat(clean);
        if (Number.isFinite(v)) nums.push(v);
      }
    }
    return { numbers: nums, sepLabel };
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
    mode: "calculator", // "calculator" | "sum" | "avg" | "settings"
    prevModeBeforeSettings: "calculator",
    liveQuery: "",
    batchRawText: "",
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
  const pluginView = document.getElementById("pluginView");
  const livePreviewArea = document.getElementById("livePreviewArea");
  const exprList = document.getElementById("exprList");
  const btnOpenSettings = document.getElementById("btnOpenSettings");
  const btnClearAll = document.getElementById("btnClearAll");
  const clearConfirmGroup = document.getElementById("clearConfirmGroup");
  const btnConfirmClear = document.getElementById("btnConfirmClear");
  const btnCancelClear = document.getElementById("btnCancelClear");
  const selectedCountLabel = document.getElementById("selectedCountLabel");
  const btnCopySummary = document.getElementById("btnCopySummary");
  const summaryValueText = document.getElementById("summaryValueText");
  const btnClearSelection = document.getElementById("btnClearSelection");

  const batchStatView = document.getElementById("batchStatView");
  const batchMetaText = document.getElementById("batchMetaText");
  const btnSwitchBatchMode = document.getElementById("btnSwitchBatchMode");
  const btnClearBatch = document.getElementById("btnClearBatch");
  const btnBatchSettings = document.getElementById("btnBatchSettings");
  const batchPrimaryTitle = document.getElementById("batchPrimaryTitle");
  const btnCopyBatchPrimary = document.getElementById("btnCopyBatchPrimary");
  const batchSecondaryLabel = document.getElementById("batchSecondaryLabel");
  const batchSecondaryVal = document.getElementById("batchSecondaryVal");
  const batchMinVal = document.getElementById("batchMinVal");
  const batchMaxVal = document.getElementById("batchMaxVal");
  const batchTextarea = document.getElementById("batchTextarea");
  const batchCountBadge = document.getElementById("batchCountBadge");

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

  // ========== 4. 宿主能力封装（通知 / 剪贴板 / 持久化） ==========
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
        notify(`已自动清理 ${beforeCount - state.rows.length} 条过期或超限历史`);
      }
    }
  }

  // ========== 6. 渲染各视图 ==========
  function renderLivePreview() {
    const raw = state.liveQuery.trim();
    if (!raw) {
      livePreviewArea.innerHTML = `<span class="live-placeholder">在上方输入算式即时显示结果，按 Enter 放入下方列表最上方</span>`;
      return;
    }
    const res = evaluateSingle(raw);
    if (res.ok) {
      const displayVal = formatNumber(res.value, state.precision, state.useGrouping);
      const copyVal = formatNumber(res.value, state.precision, state.copyWithGrouping);
      livePreviewArea.innerHTML = `
        <button type="button" class="live-result-chip" id="btnCopyLivePreview" data-live-val="${escapeAttr(copyVal)}" title="点击复制 ${escapeAttr(copyVal)}">
          <span class="eq">=</span>
          <span>${displayVal}</span>
        </button>
        <button type="button" class="live-save-btn" id="btnSaveLiveExpr" title="置顶保存到下方算式列表">
          <span class="kbd">Enter</span> 置顶保存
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
      pillContent = `<span>等待输入</span>`;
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
          placeholder="输入算式，例如 (128 + 32) * 1.5"
          autocomplete="off"
          spellcheck="false"
        />
        <div class="expr-result-col">
          <button
            type="button"
            class="${pillClass}"
            data-copy-result="${escapeAttr(copyVal)}"
            title="${copyVal ? "点击复制结果 " + copyVal : ""}"
          >${pillContent}</button>
          <button type="button" class="row-del-btn" data-del-row="${row.id}" title="删除此行" aria-label="删除此行">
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
    return `<div class="lazy-sentinel" id="lazySentinel">下滑或点击加载更多历史算式</div>`;
  }

  function renderPluginRows(preserveFocusId = null, caretPos = null) {
    const total = state.rows.length;
    if (total === 0) {
      exprList.innerHTML = `<div class="empty-state">暂无历史算式，在上方输入框键入算式并按 Enter，或点击下方新建</div>`;
      updateFooterSummary();
      return;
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
      pill.innerHTML = `<span>等待输入</span>`;
      pill.dataset.copyResult = "";
      pill.title = "";
    } else if (res.ok) {
      const displayVal = formatNumber(res.value, state.precision, state.useGrouping);
      const copyVal = formatNumber(res.value, state.precision, state.copyWithGrouping);
      pill.className = "expr-result-pill";
      pill.innerHTML = `<span class="eq-sign">=</span> <span>${displayVal}</span>`;
      pill.dataset.copyResult = copyVal;
      pill.title = `点击复制结果 ${copyVal}`;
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
        if (showNotify) notify("已将算式置顶");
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
    if (showNotify) notify("已放入算式列表最上方");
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

  function renderBatchStatView() {
    const isSum = state.mode === "sum";
    if (batchTextarea.value !== state.batchRawText) {
      batchTextarea.value = state.batchRawText;
    }
    const { numbers, sepLabel } = parseBatchEditorNumbers(state.batchRawText);
    const count = numbers.length;
    const sum = numbers.reduce((a, b) => a + b, 0);
    const avg = count ? sum / count : 0;
    const min = count ? Math.min(...numbers) : 0;
    const max = count ? Math.max(...numbers) : 0;

    const primaryNum = cleanFloat(isSum ? sum : avg);
    const secondaryNum = cleanFloat(isSum ? avg : sum);

    batchMetaText.textContent =
      count > 0 ? `已识别 ${count} 个数字 · ${sepLabel}` : "粘贴或输入分隔数字串，实时计算";
    btnSwitchBatchMode.textContent = isSum ? "切换至求平均值" : "切换至求和";
    batchPrimaryTitle.textContent = isSum ? "总和（Sum）" : "平均值（Avg）";
    btnCopyBatchPrimary.textContent = formatNumber(primaryNum, state.precision, state.useGrouping);
    btnCopyBatchPrimary.dataset.copyVal = formatNumber(primaryNum, state.precision, state.copyWithGrouping);
    batchSecondaryLabel.textContent = isSum ? "平均值" : "总和";
    batchSecondaryVal.textContent = formatNumber(secondaryNum, state.precision, state.useGrouping);
    batchMinVal.textContent = formatNumber(cleanFloat(min), state.precision, state.useGrouping);
    batchMaxVal.textContent = formatNumber(cleanFloat(max), state.precision, state.useGrouping);
    batchCountBadge.textContent = `有效数字 ${count} 个`;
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
    if (state.mode === "calculator") {
      lukit.input.setPlaceholder("输入算式即时计算，按 Enter 放入下方列表最上方...");
    } else if (state.mode === "sum" || state.mode === "avg") {
      lukit.input.setPlaceholder("在此粘贴或输入分隔数字串，或在下方编辑区修改...");
    } else {
      lukit.input.setPlaceholder("输入算式即时预览，按 Esc 返回上一页...");
    }
  }

  function renderMode() {
    const isCalc = state.mode === "calculator";
    const isBatch = state.mode === "sum" || state.mode === "avg";
    const isSettings = state.mode === "settings";

    pluginView.classList.toggle("hidden", !isCalc);
    batchStatView.classList.toggle("hidden", !isBatch);
    settingsView.classList.toggle("hidden", !isSettings);

    syncHostPlaceholder();

    if (isCalc) {
      renderLivePreview();
      renderPluginRows();
    } else if (isBatch) {
      renderBatchStatView();
    } else if (isSettings) {
      const backLabel =
        state.prevModeBeforeSettings === "sum"
          ? "返回求和"
          : state.prevModeBeforeSettings === "avg"
            ? "返回求平均值"
            : "返回计算器";
      btnBackToCalc.innerHTML = `<svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M8.5 3L4.5 7L8.5 11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg> ${backLabel}`;
      renderSettingsState();
    }
  }

  // ========== 7. 路由与宿主事件接入 ==========
  function navigateTo(target, initialPayload = "") {
    const normalized =
      target === "sum" || target === "avg" || target === "settings" ? target : "calculator";

    if (normalized === "settings") {
      if (state.mode !== "settings") state.prevModeBeforeSettings = state.mode;
      state.mode = "settings";
      renderMode();
      return;
    }

    if (normalized === "sum" || normalized === "avg") {
      const text = String(initialPayload || "").trim();
      if (text) state.batchRawText = text;
      state.mode = normalized;
      renderMode();
      return;
    }

    const expr = String(initialPayload || "").trim();
    state.mode = "calculator";
    if (expr && isMathExpression(expr)) {
      state.liveQuery = "";
      if (isInLukit && lukit) lukit.input.clear({ silent: true, focus: true });
      prependRow(expr, false);
    } else {
      renderMode();
    }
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
      lukit.input.configure({ debounceMs: 0, emitDuringComposition: false });
      lukit.window.setHeight(460, { mode: "content" });
    }

    lukit.onInput((value) => {
      state.liveQuery = value || "";
      if (state.mode === "calculator") {
        renderLivePreview();
      } else if (state.mode === "sum" || state.mode === "avg") {
        if (value && value.trim()) {
          state.batchRawText = value;
          renderBatchStatView();
        }
      }
    });

    lukit.onRouteChange((event) => {
      if (!event) return;
      const target = event.route || event.pageId || "calculator";
      navigateTo(target, event.params?.input || "");
    });
  }

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "lukit:feature") {
      const target = msg.route || msg.featureCode || "calculator";
      const payload = msg.params?.input || msg.input || "";
      navigateTo(target, payload);
    } else if (msg.type === "lukit:attachment") {
      const att = msg.attachment;
      if (att && att.kind === "text" && typeof att.text === "string" && att.text.trim()) {
        if (state.mode === "sum" || state.mode === "avg") {
          state.batchRawText = att.text;
          renderBatchStatView();
        } else if (state.mode === "calculator" && isMathExpression(att.text)) {
          state.liveQuery = att.text.trim();
          renderLivePreview();
        }
      }
    } else if (msg.type === "lukit:lifecycle") {
      if (msg.phase === "hidden") {
        clearConfirmGroup.classList.add("hidden");
        btnClearAll.classList.remove("hidden");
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
      copyText(chip.dataset.liveVal, `已复制结果 ${chip.dataset.liveVal}`);
      return;
    }
    const saveBtn = e.target.closest("#btnSaveLiveExpr");
    if (saveBtn && state.liveQuery.trim()) {
      const expr = state.liveQuery.trim();
      state.liveQuery = "";
      if (isInLukit && lukit) lukit.input.clear({ silent: true, focus: true });
      prependRow(expr, true);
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
      copyText(copyPill.dataset.copyResult, `已复制结果 ${copyPill.dataset.copyResult}`);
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

  // 全局 Esc 键处理：设置页返回上一页，其余页面退出插件
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (state.mode === "settings") {
        state.mode = state.prevModeBeforeSettings || "calculator";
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
    notify("已清空全部历史算式");
  });

  btnOpenSettings.addEventListener("click", () => {
    state.prevModeBeforeSettings = "calculator";
    state.mode = "settings";
    renderMode();
  });

  btnBatchSettings.addEventListener("click", () => {
    state.prevModeBeforeSettings = state.mode;
    state.mode = "settings";
    renderMode();
  });

  btnBackToCalc.addEventListener("click", () => {
    state.mode = state.prevModeBeforeSettings || "calculator";
    renderMode();
  });

  btnCopySummary.addEventListener("click", () => {
    const val = btnCopySummary.dataset.summaryVal;
    if (val) copyText(val, `已复制选中项 Sum 值 ${val}`);
    else notify("请先按住 Ctrl 或 Shift 单击选择算式");
  });

  btnClearSelection.addEventListener("click", () => {
    state.selectedIds.clear();
    state.lastCheckedIdx = null;
    renderPluginRows();
  });

  // 求和 / 求平均值子页面交互
  btnSwitchBatchMode.addEventListener("click", () => {
    state.mode = state.mode === "sum" ? "avg" : "sum";
    renderMode();
  });

  btnClearBatch.addEventListener("click", () => {
    state.batchRawText = "";
    batchTextarea.value = "";
    renderBatchStatView();
    batchTextarea.focus();
  });

  btnCopyBatchPrimary.addEventListener("click", () => {
    const val = btnCopyBatchPrimary.dataset.copyVal;
    if (val) copyText(val, `已复制${state.mode === "sum" ? "总和" : "平均值"} ${val}`);
  });

  batchTextarea.addEventListener("input", () => {
    state.batchRawText = batchTextarea.value;
    renderBatchStatView();
  });

  // 设置页交互
  precisionSeg.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    state.precision = btn.dataset.precision;
    renderSettingsState();
    persistSettings();
    notify(`小数位数已设为「${btn.textContent}」`);
  });

  function toggleGrouping() {
    state.useGrouping = !state.useGrouping;
    renderSettingsState();
    persistSettings();
    notify(state.useGrouping ? "已开启千分位分隔符" : "已关闭千分位分隔符");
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
    notify(state.copyWithGrouping ? "复制结果将保留千分位逗号" : "复制结果将输出纯数字");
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
    notify(`最大历史算式数已设为 ${state.maxHistory} 条`);
  });

  expireDaysSeg.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    state.expireDays = parseInt(btn.dataset.days, 10);
    pruneHistory(true);
    renderSettingsState();
    persistSettings();
    notify(`历史过期时间已设为 ${state.expireDays} 天`);
  });

  // ========== 9. 初始化（含 URL 预览参数支持） ==========
  function initFromQueryParams() {
    const params = new URLSearchParams(window.location.search);
    const theme = params.get("theme");
    if (theme === "light" || theme === "dark") {
      document.documentElement.setAttribute("data-theme", theme);
    }
    const page = params.get("page");
    if (page === "sum" || page === "avg" || page === "settings" || page === "calculator") {
      state.mode = page;
    }
    if (params.get("demo") === "1") {
      const now = Date.now();
      const demoExprs = [
        "(1299 * 2) * 85% + 24",
        "sqrt(144) + 2^8",
        "(500 / 8) * 60",
        "1999 - 299.5",
        "365 * 24 * 60",
        "(4800 + 1250) * 12%",
        "round(3.1415926 * 25, 2)",
      ];
      state.rows = demoExprs.map((expr, i) => ({
        id: ++nextRowId,
        expr,
        updatedAt: now - i * 3600 * 1000,
      }));
      state.loadedCount = state.rows.length;
      state.liveQuery = "(128 + 32) * 1.5";
      state.selectedIds = new Set([state.rows[0].id, state.rows[1].id, state.rows[2].id]);
      state.lastCheckedIdx = 2;
      state.batchRawText = "1,299.50\n2,340.00\n860.50\n1,500.00\n920.00";
      renderMode();
      return true;
    }
    return false;
  }

  if (!initFromQueryParams()) {
    hydrateFromStorage();
  }
})();
