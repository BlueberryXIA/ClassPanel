export const CLASS_NAME_RE = /^[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff（）()－\-]+$/u;

export function classNameLength(name) {
  return Array.from(String(name || "")).length;
}

export function classNameError(name) {
  const value = String(name || "").trim();
  if (!value) return "请填写班级名称";
  if (classNameLength(value) > 12) return "班级名称最多 12 个字符";
  if (!CLASS_NAME_RE.test(value)) return "班级名称只能包含中文字符、括号和短横线";
  return "";
}
