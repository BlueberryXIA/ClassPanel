/* 班级小窝 · 白板函数绘图模块（Desmos 风格）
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
        left = (x, p) => (op === "+" ? l(x, p) + r(x, p) : l(x, p) - r(x, p));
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
          left = (x, p) => (op === "*" ? l(x, p) * r(x, p) : l(x, p) / r(x, p));
        } else if (this.startsFactor(token)) {
          const right = this.parseUnary();
          const l = left;
          const r = right;
          left = (x, p) => l(x, p) * r(x, p);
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
        return (x, p) => (op === "-" ? -inner(x, p) : inner(x, p));
      }
      return this.parsePower();
    }

    parsePower() {
      const base = this.parsePrimary();
      const token = this.peek();
      if (token.type === "op" && token.value === "^") {
        this.next();
        const exponent = this.parseUnary();
        return (x, p) => Math.pow(base(x, p), exponent(x, p));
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
          return (x, p) => fn(arg(x, p));
        }
        if (token.name === "pi") return () => Math.PI;
        if (token.name === "e") return () => Math.E;
        if (token.name === "x") return (x) => x;
        this.params.add(token.name);
        const name = token.name;
        return (x, p) => (typeof p[name] === "number" ? p[name] : 1);
      }
      throw new Error("表达式不完整");
    }
  }

  function compileExpression(source) {
    let s = String(source || "").trim();
    s = s.replace(/^y\s*=\s*/i, "").replace(/^f\s*\(\s*x\s*\)\s*=\s*/i, "");
    if (!s) throw new Error("请输入表达式");
    const tokens = tokenize(s);
    const parser = new MathParser(tokens);
    const fn = parser.parseExpr();
    if (parser.peek().type !== "end") throw new Error("表达式有误，请检查括号和运算符");
    return { eval: fn, params: [...parser.params] };
  }

  /* ---------- 绘图状态 ---------- */

  let idCounter = 1;

  const graph = {
    enabled: false,
    showDots: true,
    followView: true,
    scale: 80,
    axisColor: null,
    axisWidth: 2,
    originX: 0,
    originY: 0,
    originSet: false,
    functions: [],
    params: {},

    compile: compileExpression,
    formatNumber: formatNum,
    latexToFormula: latexToFormula,

    addFunction(source) {
      const compiled = compileExpression(source);
      compiled.params.forEach((name) => { if (!(name in graph.params)) graph.params[name] = 1; });
      const id = "g" + (idCounter++);
      graph.functions.push({
        id,
        label: source,
        color: CURVE_COLORS[(graph.functions.length) % CURVE_COLORS.length],
        eval: compiled.eval,
        params: compiled.params
      });
      graph.enabled = true;
      return id;
    },

    removeFunction(id) {
      graph.functions = graph.functions.filter((fn) => fn.id !== id);
      const used = new Set();
      graph.functions.forEach((fn) => fn.params.forEach((name) => used.add(name)));
      Object.keys(graph.params).forEach((name) => { if (!used.has(name)) delete graph.params[name]; });
    },

    setParam(name, value) { graph.params[name] = value; },

    allParams() {
      const set = new Set();
      graph.functions.forEach((fn) => fn.params.forEach((name) => set.add(name)));
      return [...set];
    },

    recenter() { graph.originSet = false; },

    render(ctx, opts) {
      if (!graph.enabled) return;
      const cssW = opts.cssW;
      const cssH = opts.cssH;
      const dpr = opts.dpr;
      const view = opts.view;
      const dark = !!opts.dark;
      const unit = graph.scale;

      let ox;
      let oy;
      let range;
      let inWorld;

      if (graph.followView) {
        inWorld = true;
        if (!graph.originSet) {
          graph.originX = (-view.x + cssW / 2) / view.scale;
          graph.originY = (-view.y + cssH / 2) / view.scale;
          graph.originSet = true;
        }
        ox = graph.originX;
        oy = graph.originY;
        range = {
          minX: -view.x / view.scale,
          maxX: (cssW - view.x) / view.scale,
          minY: -view.y / view.scale,
          maxY: (cssH - view.y) / view.scale
        };
      } else {
        inWorld = false;
        if (!graph.originSet) {
          graph.originX = cssW / 2;
          graph.originY = cssH / 2;
          graph.originSet = true;
        }
        ox = graph.originX;
        oy = graph.originY;
        range = { minX: 0, maxX: cssW, minY: 0, maxY: cssH };
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      drawGrid(ctx, ox, oy, unit, range, dark);
      graph.functions.forEach((fn) => drawFunction(ctx, fn, ox, oy, unit, range));

      if (!inWorld) ctx.restore();
    },

    panelHtml() {
      const g = graph;
      let html = "<h3>函数</h3>";
      html += '<div class="wb-graph-toggles">' +
        '<button class="wb-graph-toggle' + (g.enabled ? " on" : "") + '" data-wb-graph="toggle-grid">坐标系</button>' +
        '<button class="wb-graph-toggle' + (g.showDots ? " on" : "") + '" data-wb-graph="toggle-dots">单位打点</button>' +
        '<button class="wb-graph-toggle' + (g.followView ? " on" : "") + '" data-wb-graph="toggle-follow">随画面移动</button>' +
        "</div>";
      html += '<div class="wb-graph-zoom"><button data-wb-graph="zoom-out" aria-label="缩小">−</button><span>单位 ' + formatNum(g.scale) + 'px</span><button data-wb-graph="zoom-in" aria-label="放大">＋</button><button data-wb-graph="reset">复位</button></div>';
      html += '<div class="wb-graph-axis">' +
        '<label><span>轴颜色</span><input type="color" value="' + (g.axisColor || "#2d2824") + '" data-wb-axis-color title="坐标轴颜色"></label>' +
        '<label><span>轴粗细</span><input class="wb-slider" type="range" min="1" max="8" step="0.5" value="' + g.axisWidth + '" data-wb-axis-width><b data-wb-axis-width-val>' + formatNum(g.axisWidth) + 'px</b></label>' +
        "</div>";
      html += '<button class="wb-pop-main" data-wb-graph="add">＋ 添加函数</button>';
      html += '<button class="wb-pop-main" data-wb-graph="handwrite">✍ 手写识别公式</button>';
      if (g.functions.length) {
        html += '<div class="wb-graph-functions">' + g.functions.map((fn) =>
          '<div class="wb-graph-fn"><i style="background:' + fn.color + '"></i><span title="' + escapeHtml(fn.label) + '">' + escapeHtml(fn.label) + '</span><button data-wb-graph-fn-del="' + fn.id + '" aria-label="删除">×</button></div>'
        ).join("") + "</div>";
      } else {
        html += '<p class="wb-note">还没有函数，点击「添加函数」。</p>';
      }
      const params = g.allParams();
      if (params.length) {
        html += '<div class="wb-graph-params">';
        params.forEach((name) => {
          const val = typeof g.params[name] === "number" ? g.params[name] : 1;
          html += '<div class="wb-graph-param"><span>' + escapeHtml(name) + ' = ' + formatNum(val) + '</span>' +
            '<input class="wb-slider" type="range" min="-10" max="10" step="0.1" value="' + val + '" data-wb-graph-param="' + escapeHtml(name) + '"></div>';
        });
        html += "</div>";
      }
      html += '<p class="wb-note">自变量用 x，常量 pi、e；支持 sin/cos/tan/sqrt/ln/log/abs 等，^ 表示乘方。其它单个字母会变成滑块。例：a*sin(b*x)。</p>';
      return html;
    }
  };

  function drawGrid(ctx, ox, oy, unit, range, dark) {
    const gridColor = dark ? "rgba(255,255,255,0.16)" : "rgba(80,70,60,0.18)";
    const axisColor = graph.axisColor || (dark ? "rgba(255,255,255,0.72)" : "rgba(45,40,36,0.72)");
    const labelColor = dark ? "rgba(255,255,255,0.8)" : "rgba(60,52,46,0.8)";
    const dotColor = dark ? "rgba(255,255,255,0.55)" : "rgba(60,52,46,0.55)";

    const x0 = Math.ceil((range.minX - ox) / unit);
    const x1 = Math.floor((range.maxX - ox) / unit);
    const y0 = Math.ceil((oy - range.maxY) / unit);
    const y1 = Math.floor((oy - range.minY) / unit);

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

    ctx.strokeStyle = axisColor;
    ctx.lineWidth = graph.axisWidth || 2;
    ctx.beginPath();
    ctx.moveTo(range.minX, oy);
    ctx.lineTo(range.maxX, oy);
    ctx.moveTo(ox, range.minY);
    ctx.lineTo(ox, range.maxY);
    ctx.stroke();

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
    ctx.textBaseline = "alphabetic";

    if (graph.showDots) {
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

  function drawFunction(ctx, fn, ox, oy, unit, range) {
    const mXmin = (range.minX - ox) / unit;
    const mXmax = (range.maxX - ox) / unit;
    const span = Math.max(1, range.maxX - range.minX);
    const steps = Math.max(240, Math.min(2000, Math.round(span / unit * 4)));
    const jumpLimit = Math.max(span, Math.abs(range.maxY - range.minY));

    ctx.strokeStyle = fn.color;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    let started = false;
    let prevPy = 0;
    for (let k = 0; k <= steps; k += 1) {
      const mx = mXmin + (mXmax - mXmin) * (k / steps);
      let my;
      try {
        my = fn.eval(mx, graph.params);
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
