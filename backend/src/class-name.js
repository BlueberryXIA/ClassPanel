// 班级名称规则：只允许中文字符、中文/英文括号和短横线，最多 12 个字符。
// 唯一性使用归一化后的 name_key：中文括号和英文括号视为同一字符。
const CLASS_NAME_RE = /^[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff（）()－\-]+$/u;

function classNameKey(name) {
  return String(name || "")
    .normalize("NFKC")
    .replace(/（/g, "(")
    .replace(/）/g, ")")
    .replace(/－/g, "-")
    .trim();
}

function classNameError(name) {
  const value = String(name || "").trim();
  if (!value) return "请填写班级名称";
  if (Array.from(value).length > 12) return "班级名称最多 12 个字符";
  if (!CLASS_NAME_RE.test(value)) return "班级名称只能包含中文字符、括号和短横线";
  return "";
}

module.exports = { CLASS_NAME_RE, classNameKey, classNameError };
