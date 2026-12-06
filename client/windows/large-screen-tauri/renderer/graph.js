/* 雪屋 · 白板函数绘图模块（Desmos 风格）
 * 不依赖任何外部库，纯 Canvas 渲染，叠加在无限白板之上。
 */
(function () {
  "use strict";

  const FUNCTIONS = {
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    sqrt: Math.sqrt,
    abs: Math.abs,
    ln: Math.log,
    log: Math.log10,
    exp: Math.exp,
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
    csc: (x) => 1 / Math.sin(x),
    sec: (x) => 1 / Math.cos(x),
    cot: (x) => 1 / Math.tan(x)
  };

  const CURVE_COLORS = ["#ff5a5f", "#3b82f6", "#d946ef", "#0ea5a0", "#f59e0b", "#8b5cf6", "#22c55e", "#e11d48"];

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function formatNum(value) {
    if (typeof value !== "number" || !isFinite(value)) return String(value);
    const rounded = Math.round(value * 1000) / 1000;
    return String(rounded);
  }

  /* ---------- 词法 / 语法 / 求值 ---------- */

  function tokenize(source) {
    const tokens = [];
    const s = source;
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i += 1; continue; }
      if (/[0-9.]/.test(ch)) {
        let j = i;
        while (j < s.length && /[0-9.]/.test(s[j])) j += 1;
        const num = s.slice(i, j);
        if ((num.match(/\./g) || []).length > 1) throw new Error("数字格式错误：" + num);
        tokens.push({ type: "num", value: parseFloat(num) });
        i = j;
        continue;
      }
      if (/[a-zA-Z]/.test(ch)) {
        let j = i;
        while (j < s.length && /[a-zA-Z]/.test(s[j])) j += 1;
        const word = s.slice(i, j);
        const lower = word.toLowerCase();
        if (lower === "pi" || lower === "e" || Object.prototype.hasOwnProperty.call(FUNCTIONS, lower)) {
          tokens.push({ type: "ident", name: lower });
        } else {
          for (let k = 0; k < word.length; k += 1) tokens.push({ type: "ident", name: word[k] });
        }
        i = j;
        continue;
      }
      if ("+-*/^()".includes(ch)) {
        tokens.push({ type: "op", value: ch });
        i += 1;
        continue;
      }
      throw new Error("无法识别的字符：" + ch);
    }
    tokens.push({ type: "end" });
    return tokens;
  }

  class MathParser {
    constructor(tokens) {
      this.tokens = tokens;
      this.i = 0;
      this.params = new Set();
    }

    peek() { return this.tokens[this.i]; }
    next() { return this.tokens[this.i++]; }

    parseExpr() {
      let left = this.parseTerm();
      while (this.peek().type === "op" && (this.peek().value === "+" || this.peek().value === "-")) {
        const op = this.next().value;
        const right = this.parseTerm();
        const l = left;
        const r = right;
        left = (x, y, p) => (op === "+" ? l(x, y, p) + r(x, y, p) : l(x, y, p) - r(x, y, p));
      }
      return left;
    }

    startsFactor(token) {
      return token.type === "num" || token.type === "ident" || (token.type === "op" && token.value === "(");
    }

    parseTerm() {
      let left = this.parseUnary();
      for (;;) {
        const token = this.peek();
        if (token.type === "op" && (token.value === "*" || token.value === "/")) {
          const op = this.next().value;
          const right = this.parseUnary();
          const l = left;
          const r = right;
          left = (x, y, p) => (op === "*" ? l(x, y, p) * r(x, y, p) : l(x, y, p) / r(x, y, p));
        } else if (this.startsFactor(token)) {
          const right = this.parseUnary();
          const l = left;
          const r = right;
          left = (x, y, p) => l(x, y, p) * r(x, y, p);
        } else {
          break;
        }
      }
      return left;
    }

    parseUnary() {
      const token = this.peek();
      if (token.type === "op" && (token.value === "+" || token.value === "-")) {
        const op = this.next().value;
        const inner = this.parseUnary();
        return (x, y, p) => (op === "-" ? -inner(x, y, p) : inner(x, y, p));
      }
      return this.parsePower();
    }

    parsePower() {
      const base = this.parsePrimary();
      const token = this.peek();
      if (token.type === "op" && token.value === "^") {
        this.next();
        const exponent = this.parseUnary();
        return (x, y, p) => Math.pow(base(x, y, p), exponent(x, y, p));
      }
      return base;
    }

    parsePrimary() {
      const token = this.next();
      if (token.type === "num") {
        const value = token.value;
        return () => value;
      }
      if (token.type === "op" && token.value === "(") {
        const inner = this.parseExpr();
        const close = this.next();
        if (close.type !== "op" || close.value !== ")") throw new Error("缺少右括号");
        return inner;
      }
      if (token.type === "ident") {
        if (Object.prototype.hasOwnProperty.call(FUNCTIONS, token.name)) {
          const open = this.next();
          if (open.type !== "op" || open.value !== "(") throw new Error("函数 " + token.name + " 后面需要括号，例如 sin(x)");
          const arg = this.parseExpr();
          const close = this.next();
          if (close.type !== "op" || close.value !== ")") throw new Error("缺少右括号");
          const fn = FUNCTIONS[token.name];
          return (x, y, p) => fn(arg(x, y, p));
        }
        if (token.name === "pi") return () => Math.PI;
        if (token.name === "e") return () => Math.E;
        if (token.name === "x") return (x) => x;
        if (token.name === "y") return (x, y) => y;
        this.params.add(token.name);
        const name = token.name;
        return (x, y, p) => (typeof p[name] === "number" ? p[name] : 1);
      }
      throw new Error("表达式不完整");
    }
  }

  function findTopLevelEquals(s) {
    let depth = 0;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (ch === "(") depth += 1;
      else if (ch === ")") depth -= 1;
      else if (ch === "=" && depth === 0) return i;
    }
    return -1;
  }

  function compileToFn(source) {
    const s = String(source || "").trim();
    if (!s) throw new Error("请输入表达式");
    const tokens = tokenize(s);
    const parser = new MathParser(tokens);
    const fn = parser.parseExpr();
    if (parser.peek().type !== "end") throw new Error("表达式有误，请检查括号和运算符");
    return { eval: fn, params: [...parser.params] };
  }

  function compileExpression(source) {
    let s = String(source || "").trim();
    s = s.replace(/^f\s*\(\s*x\s*\)\s*=\s*/i, "");
    s = s.replace(/^y\s*=\s*/i, "");
    const eq = findTopLevelEquals(s);
    if (eq >= 0) {
      const lhs = s.slice(0, eq).trim();
      const rhs = s.slice(eq + 1).trim();
      if (!lhs || !rhs) throw new Error("等号两边都需要表达式");
      const compiled = compileToFn("(" + lhs + ") - (" + rhs + ")");
      return { eval: compiled.eval, params: compiled.params, implicit: true };
    }
    const compiled = compileToFn(s);
    return { eval: compiled.eval, params: compiled.params, implicit: false };
  }

  /* ---------- 绘图状态 ---------- */

  let idCounter = 1;

  const state = {
    enabled: true,
    graphs: [],
    activeId: null
  };

  let graphDefaults = { axisColor: "#000000", axisWidth: 2, showDots: false, showGrid: false, showNumbers: false };

  function newId(prefix) { return prefix + (idCounter++); }

  function activeGraph() {
    if (state.activeId) {
      const found = state.graphs.find((item) => item.id === state.activeId);
      if (found) return found;
    }
    state.activeId = state.graphs.length ? state.graphs[0].id : null;
    return state.graphs.length ? state.graphs[0] : null;
  }

  function paramValues(g) {
    const values = {};
    Object.keys(g.params).forEach((name) => { values[name] = g.params[name].value; });
    return values;
  }

  function renderGraph(ctx, g, dark) {
    const values = paramValues(g);
    drawGrid(ctx, g.originX, g.originY, g.scale, g.range, dark, g.axisColor, g.axisWidth, g.showDots, g.showGrid, g.showNumbers);
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.range.minX, g.range.minY, g.range.maxX - g.range.minX, g.range.maxY - g.range.minY);
    ctx.clip();
    g.functions.forEach((fn) => {
      if (fn.implicit) drawImplicit(ctx, fn, g.originX, g.originY, g.scale, g.range, values);
      else drawFunction(ctx, fn, g.originX, g.originY, g.scale, g.range, values);
    });
    ctx.restore();
  }

  const graph = {
    get enabled() { return state.enabled; },
    set enabled(v) { state.enabled = v; },
    get graphs() { return state.graphs; },
    get activeId() { return state.activeId; },
    get showDots() { const g = activeGraph(); return g ? g.showDots : true; },
    set showDots(v) { const g = activeGraph(); if (g) g.showDots = v; },
    get showGrid() { const g = activeGraph(); return g ? g.showGrid : false; },
    set showGrid(v) { const g = activeGraph(); if (g) g.showGrid = v; },
    get showNumbers() { const g = activeGraph(); return g ? g.showNumbers : false; },
    set showNumbers(v) { const g = activeGraph(); if (g) g.showNumbers = v; },
    get scale() { const g = activeGraph(); return g ? g.scale : 80; },
    set scale(v) { const g = activeGraph(); if (g) g.scale = v; },
    get axisColor() { const g = activeGraph(); return g ? g.axisColor : "#000000"; },
    set axisColor(v) { const g = activeGraph(); if (g) g.axisColor = v; },
    get axisWidth() { const g = activeGraph(); return g ? g.axisWidth : 2; },
    set axisWidth(v) { const g = activeGraph(); if (g) g.axisWidth = v; },

    compile: compileExpression,
    formatNumber: formatNum,
    latexToFormula: latexToFormula,

    active: activeGraph,
    graphCount() { return state.graphs.length; },

    createGraph(originX, originY, range) {
      const g = {
        id: newId("c"),
        label: "坐标系 " + (state.graphs.length + 1),
        originX,
        originY,
        scale: 80,
        range: { minX: range.minX, minY: range.minY, maxX: range.maxX, maxY: range.maxY },
        axisColor: graphDefaults.axisColor,
        axisWidth: graphDefaults.axisWidth,
        showDots: graphDefaults.showDots,
        showGrid: graphDefaults.showGrid,
        showNumbers: graphDefaults.showNumbers,
        functions: [],
        params: {}
      };
      state.graphs.push(g);
      state.activeId = g.id;
      state.enabled = true;
      return g.id;
    },

    configure(defaults) {
      if (defaults && typeof defaults === "object") {
        graphDefaults = Object.assign({}, graphDefaults, defaults);
      }
      return Object.assign({}, graphDefaults);
    },

    deleteGraph(id) {
      state.graphs = state.graphs.filter((item) => item.id !== id);
      if (state.activeId === id) state.activeId = state.graphs.length ? state.graphs[0].id : null;
    },

    setActive(id) { if (state.graphs.some((g) => g.id === id)) state.activeId = id; },

    getGraph(id) { return state.graphs.find((item) => item.id === id) || null; },

    setRange(id, range) {
      const g = state.graphs.find((item) => item.id === id);
      if (!g) return;
      const minX = Math.min(range.minX, range.maxX);
      const maxX = Math.max(range.minX, range.maxX);
      const minY = Math.min(range.minY, range.maxY);
      const maxY = Math.max(range.minY, range.maxY);
      if (maxX - minX < 10 || maxY - minY < 10) return;
      g.range = { minX, minY, maxX, maxY };
      g.originX = Math.min(maxX, Math.max(minX, g.originX));
      g.originY = Math.min(maxY, Math.max(minY, g.originY));
    },

    moveGraph(id, dx, dy) {
      const g = state.graphs.find((item) => item.id === id);
      if (!g) return;
      g.originX += dx;
      g.originY += dy;
      g.range.minX += dx;
      g.range.minY += dy;
      g.range.maxX += dx;
      g.range.maxY += dy;
    },

    setOrigin(id, ox, oy) {
      const g = state.graphs.find((item) => item.id === id);
      if (!g) return;
      g.originX = Math.min(g.range.maxX, Math.max(g.range.minX, ox));
      g.originY = Math.min(g.range.maxY, Math.max(g.range.minY, oy));
    },

    clearAll() { state.graphs = []; state.activeId = null; },

    addFunction(source) {
      const g = activeGraph();
      if (!g) throw new Error("请先点击「新建坐标系」建立一个坐标系");
      const compiled = compileExpression(source);
      compiled.params.forEach((name) => { if (!(name in g.params)) g.params[name] = { min: -10, max: 10, value: 1 }; });
      const fn = {
        id: newId("g"),
        label: source,
        color: CURVE_COLORS[(g.functions.length) % CURVE_COLORS.length],
        width: 2.5,
        eval: compiled.eval,
        params: compiled.params,
        implicit: !!compiled.implicit
      };
      g.functions.push(fn);
      state.enabled = true;
      return fn.id;
    },

    updateFunction(id, source) {
      const g = activeGraph();
      if (!g) return;
      const fn = g.functions.find((item) => item.id === id);
      if (!fn) return;
      const compiled = compileExpression(source);
      compiled.params.forEach((name) => { if (!(name in g.params)) g.params[name] = { min: -10, max: 10, value: 1 }; });
      fn.label = source;
      fn.eval = compiled.eval;
      fn.params = compiled.params;
      fn.implicit = !!compiled.implicit;
      const used = new Set();
      g.functions.forEach((item) => item.params.forEach((name) => used.add(name)));
      Object.keys(g.params).forEach((name) => { if (!used.has(name)) delete g.params[name]; });
    },

    removeFunction(id) {
      const g = activeGraph();
      if (!g) return;
      g.functions = g.functions.filter((fn) => fn.id !== id);
      const used = new Set();
      g.functions.forEach((fn) => fn.params.forEach((name) => used.add(name)));
      Object.keys(g.params).forEach((name) => { if (!used.has(name)) delete g.params[name]; });
    },

    setFunctionColor(id, color) {
      const g = activeGraph();
      if (!g) return;
      const fn = g.functions.find((item) => item.id === id);
      if (fn && color) fn.color = color;
    },

    setFunctionWidth(id, width) {
      const g = activeGraph();
      if (!g) return;
      const fn = g.functions.find((item) => item.id === id);
      if (fn) fn.width = width;
    },

    setParam(name, value) {
      const g = activeGraph();
      if (!g) return;
      const p = g.params[name];
      if (p) {
        p.value = value;
        if (value < p.min) p.min = value;
        if (value > p.max) p.max = value;
      }
    },

    setParamBounds(name, min, max) {
      const g = activeGraph();
      if (!g) return;
      const p = g.params[name];
      if (p) {
        p.min = min;
        p.max = max;
        p.value = Math.max(min, Math.min(max, p.value));
      }
    },

    paramValue(name) {
      const g = activeGraph();
      if (!g) return 1;
      const p = g.params[name];
      return p ? p.value : 1;
    },

    paramBounds(name) {
      const g = activeGraph();
      if (!g) return { min: -10, max: 10 };
      const p = g.params[name];
      return p ? { min: p.min, max: p.max } : { min: -10, max: 10 };
    },

    allParams() {
      const g = activeGraph();
      if (!g) return [];
      const set = new Set();
      g.functions.forEach((fn) => fn.params.forEach((name) => set.add(name)));
      return [...set];
    },

    contentBounds() {
      if (!state.enabled || !state.graphs.length) return null;
      let b = null;
      state.graphs.forEach((g) => {
        const r = g.range;
        if (!b) b = { minX: r.minX, maxX: r.maxX, minY: r.minY, maxY: r.maxY };
        else {
          b.minX = Math.min(b.minX, r.minX);
          b.minY = Math.min(b.minY, r.minY);
          b.maxX = Math.max(b.maxX, r.maxX);
          b.maxY = Math.max(b.maxY, r.maxY);
        }
      });
      return b;
    },

    renderWorld(ctx, range, dark) {
      if (!state.enabled) return;
      state.graphs.forEach((g) => renderGraph(ctx, g, dark));
    },

    render(ctx, opts) {
      if (!state.enabled) return;
      const dark = !!opts.dark;
      state.graphs.forEach((g) => renderGraph(ctx, g, dark));
    },

    panelHtml() {
      const g = activeGraph();
      let html = "<h3>坐标系</h3>";

      if (state.graphs.length) {
        html += '<div class="wb-graph-functions">' + state.graphs.map((item) =>
          '<div class="wb-graph-fn' + (item.id === state.activeId ? " wb-graph-active" : "") + '">' +
          '<button class="wb-graph-sel" data-wb-graph-select="' + item.id + '">' + escapeHtml(item.label) + '</button>' +
          '<button data-wb-graph-del="' + item.id + '" aria-label="删除">×</button></div>'
        ).join("") + "</div>";
      } else {
        html += '<p class="wb-note">还没有坐标系。点击「新建坐标系」，先框选显示范围，再单击原点。</p>';
      }

      html += '<button class="wb-pop-main" data-wb-graph="new">＋ 新建坐标系</button>';

      if (g) {
        html += '<div class="wb-graph-toggles">' +
          '<button class="wb-graph-toggle' + (state.enabled ? " on" : "") + '" data-wb-graph="toggle-grid">显示坐标系</button>' +
          '<button class="wb-graph-toggle' + (g.showDots ? " on" : "") + '" data-wb-graph="toggle-dots">单位打点</button>' +
          '<button class="wb-graph-toggle' + (g.showGrid ? " on" : "") + '" data-wb-graph="toggle-squares">方格</button>' +
          '<button class="wb-graph-toggle' + (g.showNumbers ? " on" : "") + '" data-wb-graph="toggle-numbers">数字</button>' +
          "</div>";
        html += '<div class="wb-graph-zoom"><button data-wb-graph="zoom-out" aria-label="缩小">−</button><span>单位 ' + formatNum(g.scale) + 'px</span><button data-wb-graph="zoom-in" aria-label="放大">＋</button><button data-wb-graph="reset">复位</button></div>';
        html += '<div class="wb-popover-row"><button class="wb-pop-main" data-wb-graph="edit-bounds">✥ 调整边界范围</button><button class="wb-pop-main" data-wb-graph="move-origin">⌖ 移动原点</button></div>';
        html += '<div class="wb-graph-axis">' +
          '<label><span>轴颜色</span><input type="color" value="' + (g.axisColor || "#000000") + '" data-wb-axis-color title="坐标轴颜色"></label>' +
          '<label><span>轴粗细</span><input class="wb-slider" type="range" min="1" max="8" step="0.5" value="' + g.axisWidth + '" data-wb-axis-width><b data-wb-axis-width-val>' + formatNum(g.axisWidth) + 'px</b></label>' +
          "</div>";
        html += '<div class="wb-popover-row"><button data-wb-graph="add">＋ 添加函数</button><button data-wb-graph="handwrite">✍ 手写识别公式</button></div>';

        if (g.functions.length) {
          html += '<div class="wb-graph-functions">' + g.functions.map((fn) =>
            '<div class="wb-graph-fn"><input type="color" value="' + fn.color + '" data-wb-graph-fn-color="' + fn.id + '" title="颜色"><span title="' + escapeHtml(fn.label) + '">' + escapeHtml(fn.label) + '</span>' +
            '<input class="wb-graph-fn-width" type="range" min="1" max="8" step="0.5" value="' + (fn.width || 2.5) + '" data-wb-graph-fn-width="' + fn.id + '" title="粗细">' +
            '<button data-wb-graph-fn-edit="' + fn.id + '" aria-label="编辑">改</button>' +
            '<button data-wb-graph-fn-del="' + fn.id + '" aria-label="删除">×</button></div>'
          ).join("") + "</div>";
        } else {
          html += '<p class="wb-note">还没有函数，点击「添加函数」。</p>';
        }

        const params = graph.allParams();
        if (params.length) {
          html += '<div class="wb-graph-params">';
          params.forEach((name) => {
            const b = graph.paramBounds(name);
            const val = graph.paramValue(name);
            const step = Math.max(0.001, (b.max - b.min) / 200);
            html += '<div class="wb-graph-param">' +
              '<div class="wb-graph-param-line"><span>' + escapeHtml(name) + ' = ' + formatNum(val) + '</span>' +
              '<input class="wb-slider" type="range" min="' + b.min + '" max="' + b.max + '" step="' + step + '" value="' + val + '" data-wb-graph-param="' + escapeHtml(name) + '"></div>' +
              '<div class="wb-graph-param-sub"><label>值域 <input type="number" step="any" value="' + b.min + '" data-wb-graph-param-min="' + escapeHtml(name) + '"> ~ <input type="number" step="any" value="' + b.max + '" data-wb-graph-param-max="' + escapeHtml(name) + '"></label>' +
              '<label>指定值 <input type="number" step="any" value="' + val + '" data-wb-graph-param-value="' + escapeHtml(name) + '"></label></div>' +
              "</div>";
          });
          html += "</div>";
        }
      }

      return html;
    }
  };

  function drawGrid(ctx, ox, oy, unit, range, dark, axisColor, axisWidth, showDots, showGrid, showNumbers) {
    const gridColor = dark ? "rgba(255,255,255,0.16)" : "rgba(80,70,60,0.18)";
    const axisColorResolved = axisColor || "#000000";
    const labelColor = dark ? "rgba(255,255,255,0.8)" : "rgba(60,52,46,0.8)";
    const dotColor = dark ? "rgba(255,255,255,0.55)" : "rgba(60,52,46,0.55)";

    const x0 = Math.ceil((range.minX - ox) / unit);
    const x1 = Math.floor((range.maxX - ox) / unit);
    const y0 = Math.ceil((oy - range.maxY) / unit);
    const y1 = Math.floor((oy - range.minY) / unit);

    if (showGrid) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = gridColor;
      ctx.beginPath();
      for (let i = x0; i <= x1; i += 1) {
        const px = ox + i * unit;
        ctx.moveTo(px, range.minY);
        ctx.lineTo(px, range.maxY);
      }
      for (let j = y0; j <= y1; j += 1) {
        const py = oy - j * unit;
        ctx.moveTo(range.minX, py);
        ctx.lineTo(range.maxX, py);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = axisColorResolved;
    ctx.lineWidth = axisWidth || 2;
    ctx.beginPath();
    ctx.moveTo(range.minX, oy);
    ctx.lineTo(range.maxX, oy);
    ctx.moveTo(ox, range.minY);
    ctx.lineTo(ox, range.maxY);
    ctx.stroke();

    if (showNumbers) {
      ctx.fillStyle = labelColor;
      ctx.font = "12px -apple-system, system-ui, 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      for (let i = x0; i <= x1; i += 1) {
        if (i === 0) continue;
        const px = ox + i * unit;
        if (px < range.minX || px > range.maxX) continue;
        ctx.fillText(String(i), px, oy + 6);
      }
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      for (let j = y0; j <= y1; j += 1) {
        if (j === 0) continue;
        const py = oy - j * unit;
        if (py < range.minY || py > range.maxY) continue;
        ctx.fillText(String(j), ox - 6, py);
      }
    }
    ctx.textBaseline = "alphabetic";

    if (showDots) {
      ctx.fillStyle = dotColor;
      for (let i = x0; i <= x1; i += 1) {
        if (i === 0) continue;
        const px = ox + i * unit;
        if (px < range.minX || px > range.maxX) continue;
        ctx.beginPath();
        ctx.arc(px, oy, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let j = y0; j <= y1; j += 1) {
        if (j === 0) continue;
        const py = oy - j * unit;
        if (py < range.minY || py > range.maxY) continue;
        ctx.beginPath();
        ctx.arc(ox, py, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawFunction(ctx, fn, ox, oy, unit, range, values) {
    const mXmin = (range.minX - ox) / unit;
    const mXmax = (range.maxX - ox) / unit;
    const span = Math.max(1, range.maxX - range.minX);
    const steps = Math.max(240, Math.min(2000, Math.round(span / unit * 4)));
    const jumpLimit = Math.max(span, Math.abs(range.maxY - range.minY));

    ctx.strokeStyle = fn.color;
    ctx.lineWidth = fn.width || 2.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    let started = false;
    let prevPy = 0;
    for (let k = 0; k <= steps; k += 1) {
      const mx = mXmin + (mXmax - mXmin) * (k / steps);
      let my;
      try {
        my = fn.eval(mx, 0, values);
      } catch (error) {
        started = false;
        continue;
      }
      if (typeof my !== "number" || !isFinite(my)) {
        started = false;
        continue;
      }
      const px = ox + mx * unit;
      const py = oy - my * unit;
      if (started && Math.abs(py - prevPy) > jumpLimit) {
        ctx.stroke();
        ctx.beginPath();
        started = false;
      }
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
      prevPy = py;
    }
    ctx.stroke();
  }

  function drawImplicit(ctx, fn, ox, oy, unit, range, params) {
    const mXmin = (range.minX - ox) / unit;
    const mXmax = (range.maxX - ox) / unit;
    const mYmin = (oy - range.maxY) / unit;
    const mYmax = (oy - range.minY) / unit;

    const nx = 160;
    const ny = 160;
    const W = nx + 1;
    const values = new Float32Array((nx + 1) * (ny + 1));
    for (let j = 0; j <= ny; j += 1) {
      const my = mYmin + (mYmax - mYmin) * (j / ny);
      for (let i = 0; i <= nx; i += 1) {
        const mx = mXmin + (mXmax - mXmin) * (i / nx);
        let v;
        try { v = fn.eval(mx, my, params); } catch (error) { v = NaN; }
        values[j * W + i] = (typeof v === "number" && isFinite(v)) ? v : NaN;
      }
    }

    ctx.strokeStyle = fn.color;
    ctx.lineWidth = fn.width || 2.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();

    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const tl = values[j * W + i];
        const tr = values[j * W + i + 1];
        const br = values[(j + 1) * W + i + 1];
        const bl = values[(j + 1) * W + i];
        if (![tl, tr, br, bl].every((v) => Number.isFinite(v))) continue;

        const x0 = mXmin + (mXmax - mXmin) * (i / nx);
        const x1 = mXmin + (mXmax - mXmin) * ((i + 1) / nx);
        const y0 = mYmin + (mYmax - mYmin) * (j / ny);
        const y1 = mYmin + (mYmax - mYmin) * ((j + 1) / ny);

        const pts = [];
        const cross = (v0, v1, ax, ay, bx, by) => {
          if ((v0 < 0 && v1 >= 0) || (v0 >= 0 && v1 < 0)) {
            const t = v0 / (v0 - v1);
            pts.push({ mx: ax + (bx - ax) * t, my: ay + (by - ay) * t });
          }
        };
        cross(tl, tr, x0, y0, x1, y0);
        cross(tr, br, x1, y0, x1, y1);
        cross(br, bl, x1, y1, x0, y1);
        cross(bl, tl, x0, y1, x0, y0);

        if (pts.length >= 2) {
          ctx.moveTo(ox + pts[0].mx * unit, oy - pts[0].my * unit);
          ctx.lineTo(ox + pts[1].mx * unit, oy - pts[1].my * unit);
        }
        if (pts.length === 4) {
          ctx.moveTo(ox + pts[2].mx * unit, oy - pts[2].my * unit);
          ctx.lineTo(ox + pts[3].mx * unit, oy - pts[3].my * unit);
        }
      }
    }
    ctx.stroke();
  }

  /* ---------- LaTeX（MyScript 输出）→ 本模块公式语法 ---------- */

  const GREEK_LATEX = {
    pi: "pi",
    alpha: "a", beta: "b", gamma: "g", delta: "d",
    theta: "t", lambda: "l", mu: "m", phi: "p",
    omega: "w", sigma: "s", rho: "r", tau: "u",
    xi: "q", eta: "h", zeta: "z", varepsilon: "e", varphi: "p"
  };

  const FN_LATEX = {
    sin: "sin", cos: "cos", tan: "tan", cot: "cot", sec: "sec", csc: "csc",
    sinh: "sinh", cosh: "cosh", tanh: "tanh",
    arcsin: "asin", arccos: "acos", arctan: "atan",
    ln: "ln", log: "log", exp: "exp", abs: "abs"
  };

  const DROP_LATEX = new Set(["left", "right", "middle", "displaystyle", "textstyle", "scriptstyle", "operatorname", "mathrm", "mathbf", "mathit", "mathsf", "mathbb", "Bigl", "Bigr", "bigl", "bigr", "big", "Big", "quad", "qquad"]);

  function readDelimited(source, start, open, close) {
    let i = start;
    while (i < source.length && /\s/.test(source[i])) i += 1;
    if (source[i] !== open) return null;
    let depth = 0;
    for (let j = i; j < source.length; j += 1) {
      if (source[j] === open) depth += 1;
      else if (source[j] === close) {
        depth -= 1;
        if (depth === 0) return { content: source.slice(i + 1, j), next: j + 1 };
      }
    }
    return null;
  }

  function convertLatexCommands(source) {
    let out = "";
    let i = 0;
    while (i < source.length) {
      const ch = source[i];
      if (ch !== "\\") {
        out += ch;
        i += 1;
        continue;
      }
      let j = i + 1;
      while (j < source.length && /[a-zA-Z]/.test(source[j])) j += 1;
      const cmd = source.slice(i + 1, j);
      if (cmd === "frac") {
        const num = readDelimited(source, j, "{", "}");
        if (!num) { out += "/"; i = j; continue; }
        const den = readDelimited(source, num.next, "{", "}");
        if (!den) { out += "/" + convertLatexCommands(num.content); i = num.next; continue; }
        out += "(" + convertLatexCommands(num.content) + ")/(" + convertLatexCommands(den.content) + ")";
        i = den.next;
        continue;
      }
      if (cmd === "sqrt") {
        let k = j;
        while (k < source.length && /\s/.test(source[k])) k += 1;
        if (source[k] === "[") {
          const idx = readDelimited(source, k, "[", "]");
          const arg = idx ? readDelimited(source, idx.next, "{", "}") : null;
          if (idx && arg) {
            out += "(" + convertLatexCommands(arg.content) + ")^(1/(" + convertLatexCommands(idx.content) + "))";
            i = arg.next;
            continue;
          }
        }
        const arg = readDelimited(source, k, "{", "}");
        if (arg) {
          out += "sqrt(" + convertLatexCommands(arg.content) + ")";
          i = arg.next;
          continue;
        }
        out += "sqrt";
        i = j;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(FN_LATEX, cmd)) {
        out += FN_LATEX[cmd];
        i = j;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(GREEK_LATEX, cmd)) {
        out += GREEK_LATEX[cmd];
        i = j;
        continue;
      }
      if (cmd === "cdot" || cmd === "times") { out += "*"; i = j; continue; }
      if (cmd === "div") { out += "/"; i = j; continue; }
      if (cmd === "ne" || cmd === "neq") { out += "="; i = j; continue; }
      if (DROP_LATEX.has(cmd) || cmd === "," || cmd === ";" || cmd === "!" || cmd === ":" || cmd === " ") {
        i = j;
        continue;
      }
      out += cmd;
      i = j;
    }
    return out;
  }

  function convertScripts(source) {
    let out = "";
    let i = 0;
    while (i < source.length) {
      const ch = source[i];
      if (ch === "^") {
        let j = i + 1;
        while (j < source.length && /\s/.test(source[j])) j += 1;
        if (source[j] === "{") {
          const group = readDelimited(source, j, "{", "}");
          if (group) {
            out += "^(" + group.content + ")";
            i = group.next;
            continue;
          }
        } else if (j < source.length && /[0-9a-zA-Z(]/.test(source[j])) {
          out += "^(" + source[j] + ")";
          i = j + 1;
          continue;
        }
        out += ch;
        i += 1;
        continue;
      }
      if (ch === "_") {
        let j = i + 1;
        while (j < source.length && /\s/.test(source[j])) j += 1;
        if (source[j] === "{") {
          const group = readDelimited(source, j, "{", "}");
          if (group) { i = group.next; continue; }
        } else if (j < source.length && /[0-9a-zA-Z]/.test(source[j])) {
          i = j + 1;
          continue;
        }
        out += ch;
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
    }
    return out;
  }

  function latexToFormula(latex) {
    let s = String(latex || "").replace(/\s+/g, " ").trim();
    s = convertLatexCommands(s);
    s = convertScripts(s);
    s = s.replace(/\{([^{}]*)\}/g, "($1)");
    s = s.replace(/\\[a-zA-Z]+/g, "");
    s = s.replace(/\s+/g, " ").trim();
    return s;
  }

  window.ClassNestGraph = graph;
})();
