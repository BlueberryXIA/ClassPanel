const { Resvg } = require("@resvg/resvg-js");
const jpeg = require("jpeg-js");

const WIDTH = 1600;
const MARGIN = 64;
const FONT = "'Noto Sans CJK SC','Source Han Sans SC','HarmonyOS Sans SC','Microsoft YaHei',sans-serif";

const THEMES = {
  warm: { accent: "#f47b4d", soft: "#ffe4d4", bg: "#fff8ef", border: "#eeddd0", paper: "#fffdf8", ink: "#3e2e28", muted: "#8d786d" },
  mint: { accent: "#52b9a4", soft: "#dff4ee", bg: "#f3fbf8", border: "#cfe9df", paper: "#fbfffd", ink: "#2f443d", muted: "#71877e" },
  sky: { accent: "#5b9fe0", soft: "#e2f0ff", bg: "#f4f9ff", border: "#d3e5f4", paper: "#fbfdff", ink: "#2f4052", muted: "#75879a" },
  rose: { accent: "#d97897", soft: "#ffe2eb", bg: "#fff6f9", border: "#f0d4df", paper: "#fffbfc", ink: "#4b3039", muted: "#9d7d87" },
  violet: { accent: "#8971d8", soft: "#ebe4ff", bg: "#f8f5ff", border: "#e0d7f5", paper: "#fdfbff", ink: "#3e3350", muted: "#887c99" }
};

const SUBJECT_COLORS = {
  语文: "#f47b4d", 数学: "#5b9bd5", 英语: "#e4a83e", 历史: "#a98768",
  物理: "#8d7bd8", 化学: "#58b89b", 生物: "#78b85f", 地理: "#5bb7c9",
  政治: "#d58ba4", 其他: "#a99a91"
};

function escapeXml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function shanghaiDateKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(date);
}

function dateLabel(value) {
  const d = new Date(String(value) + "T00:00:00+08:00");
  if (Number.isNaN(d.getTime())) return String(value || "");
  const week = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  const bj = new Date(d.getTime() + 8 * 3600000);
  return bj.getUTCFullYear() + " 年 " + (bj.getUTCMonth() + 1) + " 月 " + bj.getUTCDate() + " 日 · " + week[bj.getUTCDay()];
}

function textWidth(value, fontSize) {
  let width = 0;
  for (const ch of String(value || "")) width += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? fontSize : fontSize * 0.56;
  return width;
}

function truncate(value, maxWidth, fontSize) {
  const text = String(value || "");
  if (textWidth(text, fontSize) <= maxWidth) return text;
  let out = "";
  for (const ch of text) {
    if (textWidth(out + ch + "…", fontSize) > maxWidth) break;
    out += ch;
  }
  return out + "…";
}

function wrapText(value, maxWidth, fontSize, maxLines = 3) {
  const source = String(value || "");
  const lines = [];
  let current = "";
  for (const ch of source) {
    if (textWidth(current + ch, fontSize) > maxWidth) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines) break;
    } else current += ch;
  }
  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length === maxLines && textWidth(lines.join(""), fontSize) < textWidth(source, fontSize)) {
    lines[maxLines - 1] = truncate(lines[maxLines - 1] + source.slice(lines.join("").length), maxWidth, fontSize);
  }
  return lines;
}

function selectedHomeworks(payload, selected) {
  const today = shanghaiDateKey();
  const list = Array.isArray(payload.homeworks) ? payload.homeworks : [];
  if (selected === today) {
    return list.filter((hw) => hw && hw.date && String(hw.date).slice(0, 10) <= today && String(hw.due || hw.date).slice(0, 10) >= today);
  }
  return list.filter((hw) => hw && String(hw.date || "").slice(0, 10) === selected);
}

function groupHomeworks(payload, list) {
  const groups = new Map();
  list.slice().sort((a, b) => (a.created || 0) - (b.created || 0)).forEach((hw) => {
    const subject = String(hw.subject || "其他").trim() || "其他";
    if (!groups.has(subject)) groups.set(subject, []);
    groups.get(subject).push(hw);
  });
  const preferred = payload.settings && Array.isArray(payload.settings.homeSubjects) ? payload.settings.homeSubjects : [];
  const all = [...preferred.filter((s) => groups.has(s)), ...[...groups.keys()].filter((s) => !preferred.includes(s))];
  return all.map((subject) => ({ subject, items: groups.get(subject) }));
}

function renderOverviewJpeg(payload, meta = {}) {
  const data = payload && typeof payload === "object" ? payload : {};
  const today = shanghaiDateKey();
  const selected = /^\d{4}-\d{2}-\d{2}$/.test(String(meta.date || "")) ? String(meta.date) : today;
  const theme = THEMES[meta.theme] || THEMES.warm;
  const className = String(meta.className || (data.settings && data.settings.className) || "班级");
  const schoolName = String(meta.schoolName || "").trim();
  const groups = groupHomeworks(data, selectedHomeworks(data, selected));
  const allItems = groups.flatMap((group) => group.items);
  const leaves = (Array.isArray(data.leaves) ? data.leaves : []).filter((item) => item && String(item.date || "").slice(0, 10) === selected);
  const total = Array.isArray(data.birthdays) ? data.birthdays.length : 0;
  const out = leaves.length;
  const present = Math.max(0, total - out);
  const reminders = (Array.isArray(data.reminders) ? data.reminders : []).filter((item) => item && (String(item.date || "").slice(0, 10) === selected || (selected === today && String(item.date || "") <= today && String(item.due || item.date || "") >= today))).slice(0, 3);
  const quotes = Array.isArray(data.quotes) ? data.quotes.filter((q) => q && q.t) : [];
  const quoteIndex = Math.max(0, Math.min(quotes.length - 1, Number(data.quoteState && data.quoteState.index) || 0));
  const quote = quotes[quoteIndex] || null;
  const images = [];
  const seenImages = new Set();
  allItems.forEach((hw) => {
    (Array.isArray(hw.images) ? hw.images : []).forEach((src) => {
      if (src && !seenImages.has(src) && images.length < 4) { seenImages.add(src); images.push(src); }
    });
  });

  const rowHeight = 62;
  const groupHeight = 38;
  const homeHeight = Math.max(190, 86 + groups.reduce((sum, group) => sum + groupHeight + group.items.length * rowHeight, 0) + (groups.length ? 0 : 70));
  const imageHeight = images.length ? 236 : 0;
  const homeworkHeight = homeHeight + imageHeight;
  const leaveHeight = 166;
  const remindHeight = 132 + Math.max(1, reminders.length) * 38;
  const quoteHeight = 176;
  const sideHeight = leaveHeight + 16 + remindHeight + 16 + quoteHeight;
  const contentTop = 182;
  const height = Math.max(760, contentTop + Math.max(homeworkHeight, sideHeight) + 86);
  const homeworkWidth = 980;
  const sideX = MARGIN + homeworkWidth + 34;
  const sideWidth = WIDTH - sideX - MARGIN;

  const subjectRows = groups.map((group, gi) => {
    let y = contentTop + 86;
    for (let i = 0; i < gi; i += 1) y += groupHeight + groups[i].items.length * rowHeight;
    const color = SUBJECT_COLORS[group.subject] || SUBJECT_COLORS.其他;
    const rows = group.items.map((hw, i) => {
      const itemY = y + groupHeight + i * rowHeight;
      const due = String(hw.due || hw.date || "").slice(0, 10);
      const dueText = due && due !== selected ? " · 截止 " + due : "";
      return `<g>
        <line x1="${MARGIN + 24}" y1="${itemY}" x2="${MARGIN + homeworkWidth - 24}" y2="${itemY}" stroke="${theme.border}" stroke-width="1" stroke-dasharray="3 5"/>
        <text x="${MARGIN + 34}" y="${itemY + 25}" font-size="18" font-weight="700" fill="${theme.ink}">${escapeXml(truncate(hw.title || "未命名作业", 640, 18))}</text>
        <text x="${MARGIN + 34}" y="${itemY + 46}" font-size="12" fill="${theme.muted}">${escapeXml((hw.minutes ? hw.minutes + " 分钟" : "未填写时长") + dueText)}</text>
      </g>`;
    }).join("");
    return `<g>
      <rect x="${MARGIN + 22}" y="${y + 5}" width="58" height="28" rx="8" fill="${color}"/>
      <text x="${MARGIN + 51}" y="${y + 24}" text-anchor="middle" font-size="13" font-weight="800" fill="#fff">${escapeXml(truncate(group.subject, 48, 13))}</text>
      <text x="${MARGIN + 92}" y="${y + 24}" font-size="12" fill="${theme.muted}">${group.items.length} 项</text>
      ${rows}
    </g>`;
  }).join("");

  const imageBlock = images.length ? `<g>
    <text x="${MARGIN + 24}" y="${contentTop + homeHeight + 16}" font-size="12" font-weight="800" fill="${theme.muted}">作业图片</text>
    ${images.map((src, i) => {
      const gap = 12;
      const width = (homeworkWidth - 48 - gap * (images.length - 1)) / images.length;
      const x = MARGIN + 24 + i * (width + gap);
      const y = contentTop + homeHeight + 28;
      return `<g>
        <rect x="${x}" y="${y}" width="${width}" height="176" rx="14" fill="${theme.soft}"/>
        <clipPath id="overview-image-${i}"><rect x="${x}" y="${y}" width="${width}" height="176" rx="14"/></clipPath>
        <image href="${escapeXml(src)}" x="${x}" y="${y}" width="${width}" height="176" preserveAspectRatio="xMidYMid slice" clip-path="url(#overview-image-${i})"/>
      </g>`;
    }).join("")}
  </g>` : "";

  const reminderY = contentTop + leaveHeight + 16;
  const reminderLines = reminders.length ? reminders.map((item, i) => {
    const y = reminderY + 58 + i * 38;
    return `<g>
      <circle cx="${sideX + 26}" cy="${y - 4}" r="4" fill="${theme.accent}"/>
      <text x="${sideX + 40}" y="${y}" font-size="14" font-weight="700" fill="${theme.ink}">${escapeXml(truncate(item.text || "提醒", sideWidth - 70, 14))}</text>
    </g>`;
  }).join("") : `<text x="${sideX + 24}" y="${reminderY + 70}" font-size="14" fill="${theme.muted}">今天没有提醒</text>`;

  const quoteY = reminderY + remindHeight + 16;
  const quoteLines = quote ? wrapText(quote.t, sideWidth - 48, 18, 3) : [];
  const quoteContent = quote ? `<text x="${sideX + 24}" y="${quoteY + 62}" font-size="18" font-weight="700" fill="${theme.ink}">${quoteLines.map((line, i) => `<tspan x="${sideX + 24}" dy="${i === 0 ? 0 : 27}">${escapeXml(line)}</tspan>`).join("")}</text>
    <text x="${sideX + 24}" y="${quoteY + 62 + quoteLines.length * 27 + 24}" font-size="12" fill="${theme.muted}">—— ${escapeXml(quote.by || "班级小窝")}</text>` : `<text x="${sideX + 24}" y="${quoteY + 70}" font-size="14" fill="${theme.muted}">回声洞还没有句子</text>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" font-family="${FONT}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${theme.bg}"/><stop offset=".62" stop-color="${theme.paper}"/><stop offset="1" stop-color="${theme.soft}"/>
      </linearGradient>
      <radialGradient id="glow" cx=".92" cy=".04" r=".55"><stop offset="0" stop-color="${theme.soft}" stop-opacity=".95"/><stop offset="1" stop-color="${theme.soft}" stop-opacity="0"/></radialGradient>
      <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="8" stdDeviation="14" flood-color="#8a5c47" flood-opacity=".10"/></filter>
    </defs>
    <rect width="${WIDTH}" height="${height}" fill="url(#bg)"/>
    <rect width="${WIDTH}" height="${height}" fill="url(#glow)"/>
    <circle cx="1450" cy="10" r="180" fill="none" stroke="${theme.soft}" stroke-width="1.5" opacity=".8"/>
    <circle cx="1450" cy="10" r="220" fill="none" stroke="${theme.soft}" stroke-width="1" opacity=".55"/>
    <g>
      <rect x="${MARGIN}" y="50" width="66" height="66" rx="20" fill="${theme.accent}"/>
      <text x="${MARGIN + 33}" y="91" text-anchor="middle" font-size="28" font-weight="900" fill="#fff">班</text>
      <text x="${MARGIN + 84}" y="68" font-size="13" font-weight="800" fill="${theme.muted}" letter-spacing="2">班级小窝 · CLASS PANEL</text>
      <text x="${MARGIN + 84}" y="105" font-size="36" font-weight="900" fill="${theme.ink}">${escapeXml(className)}</text>
      ${schoolName ? `<text x="${MARGIN + 84 + Math.min(660, textWidth(className, 36)) + 16}" y="101" font-size="16" font-weight="700" fill="${theme.muted}">${escapeXml(schoolName)}</text>` : ""}
      <text x="${MARGIN + 84}" y="137" font-size="13" font-weight="700" fill="${theme.muted}">${escapeXml(dateLabel(selected))} · ${selected === today ? "作业 / 请假 / 提醒一屏看全" : "历史回看"}</text>
      <rect x="${WIDTH - MARGIN - 150}" y="64" width="150" height="36" rx="18" fill="${theme.paper}" stroke="${theme.border}"/>
      <text x="${WIDTH - MARGIN - 75}" y="87" text-anchor="middle" font-size="13" font-weight="800" fill="${theme.accent}">${selected === today ? "今日总览" : "历史回看"}</text>
    </g>
    <g filter="url(#shadow)">
      <rect x="${MARGIN}" y="${contentTop - 18}" width="${homeworkWidth}" height="${homeworkHeight}" rx="26" fill="${theme.paper}" stroke="${theme.border}"/>
      <rect x="${sideX}" y="${contentTop - 18}" width="${sideWidth}" height="${leaveHeight}" rx="22" fill="${theme.paper}" stroke="${theme.border}"/>
      <rect x="${sideX}" y="${reminderY - 18}" width="${sideWidth}" height="${remindHeight}" rx="22" fill="${theme.paper}" stroke="${theme.border}"/>
      <rect x="${sideX}" y="${quoteY - 18}" width="${sideWidth}" height="${quoteHeight}" rx="22" fill="${theme.paper}" stroke="${theme.border}"/>
    </g>
    <text x="${MARGIN + 24}" y="${contentTop + 28}" font-size="22" font-weight="900" fill="${theme.ink}">每日作业</text>
    <text x="${MARGIN + homeworkWidth - 24}" y="${contentTop + 26}" text-anchor="end" font-size="12" font-weight="700" fill="${theme.muted}">${allItems.length ? allItems.length + " 项" : "今天没有作业"}</text>
    ${subjectRows}
    ${imageBlock}
    <text x="${sideX + 24}" y="${contentTop + 28}" font-size="18" font-weight="900" fill="${theme.ink}">请假</text>
    <text x="${sideX + sideWidth - 24}" y="${contentTop + 28}" text-anchor="end" font-size="11" font-weight="700" fill="${theme.muted}">今日</text>
    ${[["应到", total], ["实到", present], ["请假", out]].map((item, i) => {
      const bw = (sideWidth - 48 - 16) / 3;
      const x = sideX + 24 + i * (bw + 8);
      return `<g><rect x="${x}" y="${contentTop + 46}" width="${bw}" height="92" rx="14" fill="${i === 2 && out ? "#fff5ed" : theme.bg}"/><text x="${x + bw / 2}" y="${contentTop + 84}" text-anchor="middle" font-size="28" font-weight="900" fill="${i === 2 && out ? theme.accent : theme.ink}">${item[1]}</text><text x="${x + bw / 2}" y="${contentTop + 108}" text-anchor="middle" font-size="11" font-weight="700" fill="${theme.muted}">${item[0]}</text></g>`;
    }).join("")}
    <text x="${sideX + 24}" y="${reminderY + 28}" font-size="18" font-weight="900" fill="${theme.ink}">每日提醒</text>
    <text x="${sideX + sideWidth - 24}" y="${reminderY + 28}" text-anchor="end" font-size="11" font-weight="700" fill="${theme.muted}">${reminders.length} 条</text>
    ${reminderLines}
    <text x="${sideX + 24}" y="${quoteY + 28}" font-size="18" font-weight="900" fill="${theme.ink}">回声洞</text>
    <text x="${sideX + sideWidth - 24}" y="${quoteY + 28}" text-anchor="end" font-size="11" font-weight="700" fill="${theme.muted}">一句话</text>
    ${quoteContent}
    <text x="${MARGIN}" y="${height - 42}" font-size="11" font-weight="700" fill="${theme.muted}">班级小窝 · 班级日常，一屏安放</text>
    <text x="${WIDTH - MARGIN}" y="${height - 42}" text-anchor="end" font-size="11" font-weight="700" fill="${theme.muted}">后台渲染 · ${selected === today ? "总览" : selected}</text>
  </svg>`;

  const renderer = new Resvg(svg, {
    fitTo: { mode: "width", value: WIDTH },
    background: theme.bg,
    font: { loadSystemFonts: true, defaultFontFamily: "Noto Sans CJK SC" },
    languages: ["zh-CN"]
  });
  const image = renderer.render();
  const encoded = jpeg.encode({ data: image.pixels, width: image.width, height: image.height }, 88);
  return encoded.data;
}

module.exports = { renderOverviewJpeg, shanghaiDateKey };
