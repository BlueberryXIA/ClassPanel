import React, { useEffect, useState } from "react";
import { Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from "@mui/material";
import LockOpenRoundedIcon from "@mui/icons-material/LockOpenRounded";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";
import AddHomeRoundedIcon from "@mui/icons-material/AddHomeRounded";
import { apiRequest } from "../api.js";
import { useApp } from "../state/AppContext.jsx";
import { AgreementGate, UserAgreementDialog } from "../components/UserAgreement.jsx";
import SchoolTag from "../components/SchoolTag.jsx";

const tabs = [
  { key: "homework", label: "作业查看", icon: <MenuBookRoundedIcon fontSize="small" /> },
  { key: "account", label: "班级账号", icon: <LockOpenRoundedIcon fontSize="small" /> },
  { key: "register", label: "注册班级", icon: <AddHomeRoundedIcon fontSize="small" /> }
];

const HOMEWORK_CLASS_COOKIE = "classnest_homework_class";

function readCookieValue(name) {
  try {
    const prefix = name + "=";
    const item = document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
    return item ? decodeURIComponent(item.slice(prefix.length)) : "";
  } catch (_) {
    return "";
  }
}

function writeCookieValue(name, value) {
  try {
    document.cookie = name + "=" + encodeURIComponent(value) + "; Max-Age=31536000; Path=/; SameSite=Lax";
  } catch (_) { /* ignore */ }
}

function clearCookieValue(name) {
  try {
    document.cookie = name + "=; Max-Age=0; Path=/; SameSite=Lax";
  } catch (_) { /* ignore */ }
}

function readHomeworkClassCookie() {
  return readCookieValue(HOMEWORK_CLASS_COOKIE);
}

function publicDateLabel(date) {
  const d = new Date(String(date) + "T00:00:00");
  if (isNaN(d.getTime())) return date;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = Math.round((today - day) / 86400000);
  if (diff === 0) return "今天";
  if (diff === 1) return "昨天";
  if (diff === 2) return "前天";
  return (d.getMonth() + 1) + "月" + d.getDate() + "日";
}

function groupPublicHomeworks(homeworks) {
  const groups = [];
  (Array.isArray(homeworks) ? homeworks : []).forEach((item) => {
    let group = groups.find((g) => g.date === item.date);
    if (!group) {
      group = { date: item.date, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  });
  return groups;
}

export default function LoginPage() {
  const { loginClass, registerClass, appConfig, configureStorage, refreshConfig } = useApp();
  const isLocal = appConfig.mode === "local";
  const needsStorage = isLocal && !appConfig.storageConfigured;
  const storageError = isLocal && appConfig.storageConfigured ? (appConfig.storageError || "") : "";
  const firstSetup = isLocal && appConfig.storageConfigured && !appConfig.classExists;
  const visibleTabs = isLocal ? tabs.filter((t) => t.key !== "register") : tabs;
  const [tab, setTab] = useState("homework");
  const [publicClasses, setPublicClasses] = useState([]);
  const [publicClassId, setPublicClassId] = useState(() => readHomeworkClassCookie());
  const [publicClassesLoading, setPublicClassesLoading] = useState(false);
  const [publicBusy, setPublicBusy] = useState(false);
  const [publicError, setPublicError] = useState("");
  const [publicData, setPublicData] = useState(null);
  const [busy, setBusy] = useState("");
  const [codeSchool, setCodeSchool] = useState(null);
  const [codeSchoolBusy, setCodeSchoolBusy] = useState(false);
  const [codeSchoolError, setCodeSchoolError] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [showAgreement, setShowAgreement] = useState(false);
  const [err, setErr] = useState({ account: "", register: "" });
  const [account, setAccount] = useState({ username: "", password: "" });
  const [reg, setReg] = useState({
    className: "", adminUsername: "", adminDisplayName: "", adminPassword: "", adminPassword2: "", registrationCode: ""
  });
  const [storageChoice, setStorageChoice] = useState("sqlite");
  const [db, setDb] = useState({ host: "", port: "5432", database: "postgres", user: "postgres", password: "", ssl: true });
  const [storageErr, setStorageErr] = useState("");

  const setError = (key, message) => setErr((prev) => ({ ...prev, [key]: message }));

  useEffect(() => {
    if (tab !== "homework") return undefined;
    let alive = true;
    setPublicClassesLoading(true);
    setPublicError("");
    apiRequest("/public/classes", { public: true })
      .then((data) => {
        if (!alive) return;
        const list = Array.isArray(data && data.classes) ? data.classes : [];
        setPublicClasses(list);
        const saved = readHomeworkClassCookie();
        if (saved && list.some((item) => String(item.id) === String(saved))) {
          setPublicClassId(saved);
        } else if (saved) {
          clearCookieValue(HOMEWORK_CLASS_COOKIE);
          setPublicClassId("");
        }
      })
      .catch((e2) => {
        if (alive) setPublicError(e2.message || "班级列表加载失败");
      })
      .finally(() => {
        if (alive) setPublicClassesLoading(false);
      });
    return () => { alive = false; };
  }, [tab]);

  function choosePublicClass(value) {
    setPublicClassId(value);
    setPublicData(null);
    setPublicError("");
    if (value) writeCookieValue(HOMEWORK_CLASS_COOKIE, value);
    else clearCookieValue(HOMEWORK_CLASS_COOKIE);
  }

  async function submitPublicHomework(e) {
    e.preventDefault();
    setPublicError("");
    if (!publicClassId) {
      setPublicError("请先选择班级");
      return;
    }
    setPublicBusy(true);
    try {
      const data = await apiRequest("/public/classes/" + encodeURIComponent(publicClassId) + "/homeworks", { public: true });
      setPublicData(data);
      writeCookieValue(HOMEWORK_CLASS_COOKIE, publicClassId);
    } catch (e2) {
      setPublicError(e2.message || "作业加载失败");
    } finally {
      setPublicBusy(false);
    }
  }

  useEffect(() => {
    if (isLocal || tab !== "register") {
      setCodeSchool(null);
      setCodeSchoolBusy(false);
      setCodeSchoolError("");
      return undefined;
    }
    const code = reg.registrationCode.trim();
    if (code.length < 4) {
      setCodeSchool(null);
      setCodeSchoolBusy(false);
      setCodeSchoolError("");
      return undefined;
    }
    let alive = true;
    setCodeSchoolBusy(true);
    setCodeSchoolError("");
    const timer = setTimeout(() => {
      apiRequest("/public/registration-codes/" + encodeURIComponent(code), { public: true })
        .then((data) => {
          if (!alive) return;
          if (!data.valid) {
            setCodeSchool(null);
            setCodeSchoolError(data.message || "注册码无效");
            return;
          }
          setCodeSchool(data.school || null);
          setCodeSchoolError(data.school ? "" : "该注册码未绑定学校（旧注册码）");
        })
        .catch((e2) => {
          if (alive) setCodeSchoolError(e2.message || "学校识别失败");
        })
        .finally(() => {
          if (alive) setCodeSchoolBusy(false);
        });
    }, 350);
    return () => { alive = false; clearTimeout(timer); };
  }, [reg.registrationCode, tab, isLocal]);

  async function submitAccount(e) {
    e.preventDefault();
    setError("account", "");
    if (!agreed) {
      setError("account", "请先阅读并同意用户协议");
      setShowAgreement(true);
      return;
    }
    if (!account.username || !account.password) {
      setError("account", "请输入班级账号和密码");
      return;
    }
    setBusy("account");
    try {
      await loginClass(account.username.trim(), account.password);
    } catch (e2) {
      setError("account", e2.message || "登录失败");
    } finally {
      setBusy("");
    }
  }

  async function submitStorage(e) {
    e.preventDefault();
    setStorageErr("");
    if (storageChoice === "supabase") {
      if (!db.host.trim() || !db.database.trim() || !db.user.trim() || !db.password) {
        setStorageErr("请填写完整的数据库地址、库名、用户名和密码");
        return;
      }
      const port = Number(db.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        setStorageErr("数据库端口不正确");
        return;
      }
    }
    if (!window.confirm("存储方式选定后不可更改，确定使用" + (storageChoice === "supabase" ? " Supabase " : "本地 SQLite ") + "吗？")) return;
    setBusy("storage");
    try {
      await configureStorage(storageChoice === "supabase" ? {
        mode: "supabase",
        supabase: {
          host: db.host.trim(), port: Number(db.port), database: db.database.trim(),
          user: db.user.trim(), password: db.password, ssl: !!db.ssl
        }
      } : { mode: "sqlite" });
    } catch (e2) {
      setStorageErr(e2.message || "连接失败");
    } finally {
      setBusy("");
    }
  }

  async function submitRegister(e) {
    e.preventDefault();
    setError("register", "");
    if (!agreed) {
      setError("register", "请先阅读并同意用户协议");
      setShowAgreement(true);
      return;
    }
    if (!isLocal && !reg.registrationCode.trim()) { setError("register", "请填写总管理员提供的注册码"); return; }
    if (!reg.className.trim()) { setError("register", "请填写班级名称"); return; }
    if (Array.from(reg.className.trim()).length > 10) { setError("register", "班级名称最多 10 个字符"); return; }
    if (reg.adminPassword !== reg.adminPassword2) { setError("register", "两次输入的密码不一致"); return; }
    setBusy("register");
    try {
      const payload = {
        className: reg.className.trim(),
        adminUsername: reg.adminUsername.trim(),
        adminDisplayName: reg.adminDisplayName.trim(),
        adminPassword: reg.adminPassword
      };
      if (!isLocal) payload.registrationCode = reg.registrationCode.trim().toUpperCase();
      await registerClass(payload);
    } catch (e2) {
      setError("register", e2.message || "注册失败");
    } finally {
      setBusy("");
    }
  }

  return (
    <Box className="login-gate">
      <Box className="login-card">
        <Box className="login-logo"><img src="/icon-256.png" alt="班级小窝" /></Box>
        <Typography component="h1">班级小窝</Typography>
        <Typography className="login-sub">
          {needsStorage ? "本机单机模式 · 选择数据存储方式" : storageError ? "本机单机模式 · 数据库连接异常" : firstSetup ? "本机单机模式 · 首次设置" : isLocal ? "本机单机模式 · " + (appConfig.storageMode === "supabase" ? "Supabase 数据库" : "本地 SQLite") : "班级数据由 MySQL 服务器统一保存"}
        </Typography>

        {needsStorage ? (
          <Box className="login-panel on" component="form" id="localStorageForm" onSubmit={submitStorage}>
            <Typography className="login-hint">请选择数据存储方式。选定后会写入本机配置并锁定，不能再次更改。</Typography>
            <Box className="storage-options">
              <Box
                className={"storage-option" + (storageChoice === "sqlite" ? " on" : "")}
                role="button" tabIndex={0}
                onClick={() => setStorageChoice("sqlite")}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setStorageChoice("sqlite"); }}
              >
                <span className="storage-ico">💾</span>
                <span><b>本地 SQLite</b><i>数据保存在这台电脑，不需要数据库账号</i></span>
              </Box>
              <Box
                className={"storage-option" + (storageChoice === "supabase" ? " on" : "")}
                role="button" tabIndex={0}
                onClick={() => setStorageChoice("supabase")}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setStorageChoice("supabase"); }}
              >
                <span className="storage-ico" style={{ fontWeight: 900, color: "#3fa383" }}>S</span>
                <span><b>Supabase</b><i>连接 Supabase PostgreSQL，数据存到远端数据库</i></span>
              </Box>
            </Box>
            {storageChoice === "supabase" ? (
              <>
                <Typography className="login-hint" sx={{ mt: 1.5 }}>Supabase 数据库连接信息（在 Dashboard → Connect 中查看）</Typography>
                <Box className="login-grid">
                  <Box>
                    <Typography className="fl" component="label">数据库地址</Typography>
                    <TextField fullWidth size="small" value={db.host} onChange={(e) => setDb({ ...db, host: e.target.value })} placeholder="db.xxxx.supabase.co" />
                  </Box>
                  <Box>
                    <Typography className="fl" component="label">端口</Typography>
                    <TextField fullWidth size="small" type="number" value={db.port} onChange={(e) => setDb({ ...db, port: e.target.value })} placeholder="5432" />
                  </Box>
                </Box>
                <Box className="login-grid">
                  <Box>
                    <Typography className="fl" component="label">数据库名</Typography>
                    <TextField fullWidth size="small" value={db.database} onChange={(e) => setDb({ ...db, database: e.target.value })} placeholder="postgres" />
                  </Box>
                  <Box>
                    <Typography className="fl" component="label">数据库用户名</Typography>
                    <TextField fullWidth size="small" value={db.user} onChange={(e) => setDb({ ...db, user: e.target.value })} placeholder="postgres" />
                  </Box>
                </Box>
                <Typography className="fl" component="label">数据库密码</Typography>
                <TextField fullWidth size="small" type="password" value={db.password} onChange={(e) => setDb({ ...db, password: e.target.value })} placeholder="数据库连接密码（不是 Supabase 登录密码）" />
                <FormControlLabel
                  sx={{ mt: 0.5 }}
                  control={<Checkbox size="small" checked={db.ssl} onChange={(e) => setDb({ ...db, ssl: e.target.checked })} />}
                  label={<Typography sx={{ fontSize: 12, fontWeight: 700 }}>使用 SSL（Supabase 默认需要）</Typography>}
                />
                <Typography className="login-hint">连接成功后会在数据库中创建班级数据表；数据库密码只保存在本机配置文件中。</Typography>
              </>
            ) : null}
            <Typography className="login-err">{storageErr}</Typography>
            <Button className="btn login-submit" type="submit" disabled={busy === "storage"}>
              {busy === "storage" ? "正在测试连接…" : "测试连接并锁定存储方式"}
            </Button>
          </Box>
        ) : storageError ? (
          <Box className="login-panel on" id="localStorageError">
            <Typography className="login-hint">存储方式已经锁定，但数据库连接失败：</Typography>
            <Typography sx={{ fontSize: 12, color: "#b23f3f", fontWeight: 700, lineHeight: 1.7, wordBreak: "break-word" }}>{storageError}</Typography>
            <Button className="btn login-submit" sx={{ mt: 1.5 }} onClick={refreshConfig}>重试连接</Button>
            <Typography className="login-hint">如连接地址或密码填错，需要停止服务后删除 backend/data/local-storage.json 重新选择存储方式。</Typography>
          </Box>
        ) : firstSetup ? (
          <Box className="login-panel on" component="form" id="localSetupForm" onSubmit={submitRegister}>
            <Typography className="login-hint">本机只能创建一个班级。创建后，本机将不再显示注册入口。</Typography>
            <Typography className="fl" component="label">班级名称（最多 10 个字符）</Typography>
            <TextField
              fullWidth size="small" inputProps={{ maxLength: 10 }} value={reg.className}
              onChange={(e) => setReg({ ...reg, className: e.target.value })}
              placeholder="例如：高三(4)班"
            />
            <Box className="login-grid">
              <Box>
                <Typography className="fl" component="label">主账号（管理员）</Typography>
                <TextField
                  fullWidth size="small" value={reg.adminUsername} autoComplete="username"
                  onChange={(e) => setReg({ ...reg, adminUsername: e.target.value })}
                  placeholder="3-32 位字母/数字/下划线"
                />
              </Box>
              <Box>
                <Typography className="fl" component="label">显示名称（选填）</Typography>
                <TextField
                  fullWidth size="small" value={reg.adminDisplayName}
                  onChange={(e) => setReg({ ...reg, adminDisplayName: e.target.value })}
                  placeholder="例如：张老师"
                />
              </Box>
            </Box>
            <Box className="login-grid">
              <Box>
                <Typography className="fl" component="label">密码</Typography>
                <TextField
                  fullWidth size="small" type="password" value={reg.adminPassword} autoComplete="new-password"
                  onChange={(e) => setReg({ ...reg, adminPassword: e.target.value })}
                  placeholder="至少 6 位"
                />
              </Box>
              <Box>
                <Typography className="fl" component="label">确认密码</Typography>
                <TextField
                  fullWidth size="small" type="password" value={reg.adminPassword2} autoComplete="new-password"
                  onChange={(e) => setReg({ ...reg, adminPassword2: e.target.value })}
                  placeholder="再次输入密码"
                />
              </Box>
            </Box>
            <Typography className="login-err">{err.register}</Typography>
            <Button className="btn login-submit" type="submit" disabled={busy === "register"}>
              {busy === "register" ? "创建中…" : "创建本机班级并进入"}
            </Button>
          </Box>
        ) : (
          <>
            <Stack direction="row" className="login-tabs" role="tablist" style={{ gridTemplateColumns: `repeat(${visibleTabs.length}, 1fr)` }}>
              {visibleTabs.map((t) => (
                <Button
                  key={t.key}
                  className={"login-tab" + (tab === t.key ? " on" : "")}
                  onClick={() => setTab(t.key)}
                  startIcon={t.icon}
                  disableRipple
                >
                  {t.label}
                </Button>
              ))}
            </Stack>

            {tab === "homework" && (
              <Box className="login-panel on" component="form" id="publicHomeworkForm" onSubmit={submitPublicHomework}>
                <Typography className="login-hint">无需账号或令牌。选择班级后可查看近三日作业；上次选择会保存在本机浏览器 Cookie 中。</Typography>
                <Box className="public-hw-toolbar">
                  <TextField
                    select size="small" label="选择班级" value={publicClassId}
                    onChange={(e) => choosePublicClass(e.target.value)}
                    disabled={publicClassesLoading}
                    helperText={publicClassesLoading ? "正在加载班级…" : publicClasses.length ? "最近选择会作为下次默认值" : "暂无可用班级"}
                  >
                    <MenuItem value="">请选择班级</MenuItem>
                    {publicClasses.map((item) => (
                      <MenuItem key={item.id} value={String(item.id)}>{item.name}{item.schoolName ? "（" + item.schoolName + "）" : ""}</MenuItem>
                    ))}
                  </TextField>
                  <Button className="btn" type="submit" disabled={publicBusy || !publicClassId} sx={{ whiteSpace: "nowrap" }}>
                    {publicBusy ? "加载中…" : "查看近三日作业"}
                  </Button>
                </Box>
                <Typography className="login-err">{publicError}</Typography>
                {publicData ? (
                  <Box className="public-hw-result">
                    <Box className="public-hw-result-hd">
                      <Box>
                        <b>{publicData.class ? publicData.class.name : "班级作业"}{publicData.class ? <SchoolTag schoolName={publicData.class.schoolName} /> : null}</b>
                        <span>{publicData.range ? publicData.range.from + " 至 " + publicData.range.to : ""}</span>
                      </Box>
                      <em>{publicData.homeworks && publicData.homeworks.length ? publicData.homeworks.length + " 项" : "暂无作业"}</em>
                    </Box>
                    {publicData.homeworks && publicData.homeworks.length ? (
                      groupPublicHomeworks(publicData.homeworks).map((group) => (
                        <Box className="public-hw-day" key={group.date}>
                          <Box className="public-hw-dayhd"><b>{publicDateLabel(group.date)}</b><span>{group.date}</span></Box>
                          {group.items.map((item) => (
                            <Box className="public-hw-item" key={item.id || group.date + "-" + item.title}>
                              <span className="public-hw-subject">{item.subject}</span>
                              <span className="public-hw-title">{item.title}</span>
                              {item.minutes ? <span className="public-hw-minutes">{item.minutes} 分钟</span> : null}
                            </Box>
                          ))}
                        </Box>
                      ))
                    ) : (
                      <Box className="mini-empty">近三日暂无作业</Box>
                    )}
                  </Box>
                ) : (
                  <Box className="public-hw-placeholder">选择班级后，这里会显示近三日的作业内容。</Box>
                )}
              </Box>
            )}

            {tab === "account" && (
              <Box className="login-panel on" component="form" id="classLoginForm" onSubmit={submitAccount}>
                <Typography className="fl" component="label">班级账号</Typography>
                <TextField
                  fullWidth size="small" value={account.username} autoComplete="username"
                  onChange={(e) => setAccount({ ...account, username: e.target.value })}
                  placeholder="请输入班级管理员或普通账号"
                />
                <Typography className="fl" component="label">密码</Typography>
                <TextField
                  fullWidth size="small" type="password" value={account.password} autoComplete="current-password"
                  onChange={(e) => setAccount({ ...account, password: e.target.value })}
                  placeholder="请输入密码"
                />
                <Typography className="login-hint">管理员和普通账号使用同一登录入口，登录后按账号原有权限显示功能。</Typography>
                <Typography className="login-err">{err.account}</Typography>
                <Button className="btn login-submit" type="submit" disabled={busy === "account"}>
                  {busy === "account" ? "登录中…" : "登录班级"}
                </Button>
              </Box>
            )}

            {!isLocal && tab === "register" && (
              <Box className="login-panel on" component="form" id="registerForm" onSubmit={submitRegister}>
                <Typography className="fl" component="label">注册码（由总管理员提供）</Typography>
                <TextField
                  fullWidth size="small" value={reg.registrationCode} autoComplete="off"
                  inputProps={{ maxLength: 32, style: { textTransform: "uppercase", letterSpacing: 1.2 } }}
                  onChange={(e) => setReg({ ...reg, registrationCode: e.target.value.toUpperCase() })}
                  placeholder="请输入注册码"
                />
                {codeSchoolBusy ? <Typography className="school-recognized pending">正在识别学校…</Typography> : null}
                {!codeSchoolBusy && codeSchool ? <Box className="school-recognized">自动识别学校：<b>{codeSchool.name}</b><em>由注册码绑定，不可修改</em></Box> : null}
                {!codeSchoolBusy && !codeSchool && codeSchoolError ? <Typography className="school-recognized pending">{codeSchoolError}</Typography> : null}
                <Typography className="fl" component="label">班级名称（最多 10 个字符）</Typography>
                <TextField
                  fullWidth size="small" inputProps={{ maxLength: 10 }} value={reg.className}
                  onChange={(e) => setReg({ ...reg, className: e.target.value })}
                  placeholder="例如：高三(4)班"
                />
                <Box className="login-grid">
                  <Box>
                    <Typography className="fl" component="label">管理员账号</Typography>
                    <TextField
                      fullWidth size="small" value={reg.adminUsername} autoComplete="username"
                      onChange={(e) => setReg({ ...reg, adminUsername: e.target.value })}
                      placeholder="3-32 位字母/数字/下划线"
                    />
                  </Box>
                  <Box>
                    <Typography className="fl" component="label">显示名称（选填）</Typography>
                    <TextField
                      fullWidth size="small" value={reg.adminDisplayName}
                      onChange={(e) => setReg({ ...reg, adminDisplayName: e.target.value })}
                      placeholder="例如：张老师"
                    />
                  </Box>
                </Box>
                <Box className="login-grid">
                  <Box>
                    <Typography className="fl" component="label">管理员密码</Typography>
                    <TextField
                      fullWidth size="small" type="password" value={reg.adminPassword} autoComplete="new-password"
                      onChange={(e) => setReg({ ...reg, adminPassword: e.target.value })}
                      placeholder="至少 6 位"
                    />
                  </Box>
                  <Box>
                    <Typography className="fl" component="label">确认密码</Typography>
                    <TextField
                      fullWidth size="small" type="password" value={reg.adminPassword2} autoComplete="new-password"
                      onChange={(e) => setReg({ ...reg, adminPassword2: e.target.value })}
                      placeholder="再次输入密码"
                    />
                  </Box>
                </Box>
                <Typography className="login-err">{err.register}</Typography>
                <Button className="btn login-submit" type="submit" disabled={busy === "register"}>
                  {busy === "register" ? "注册中…" : "注册班级并进入"}
                </Button>
              </Box>
            )}
          </>
        )}

        {!needsStorage && !storageError && (firstSetup || tab !== "homework") ? (
          <AgreementGate checked={agreed} onChange={setAgreed} onOpen={() => setShowAgreement(true)} />
        ) : null}

        <Typography className="login-foot">
          {isLocal ? (
            <>本机单机模式 · {needsStorage ? "请选择存储方式" : storageError ? "数据库异常" : appConfig.storageMode === "supabase" ? "Supabase 数据库" : "本地 SQLite"}</>
          ) : (
            <><a href="#/super">总管理员控制台 →</a><br />总管理员账号只能通过后端控制台创建 · 数据保存到 MySQL</>
          )}
        </Typography>
      </Box>
      <UserAgreementDialog open={showAgreement} onClose={() => setShowAgreement(false)} />
    </Box>
  );
}
