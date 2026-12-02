import React, { useEffect, useMemo, useState } from "react";
import { Box, Button, CircularProgress, Paper, Typography } from "@mui/material";
import { useParams } from "react-router-dom";
import { apiRequest } from "../api.js";
import SchoolTag from "../components/SchoolTag.jsx";

function dayLabel(date) {
  const d = new Date(String(date) + "T00:00:00");
  if (Number.isNaN(d.getTime())) return date;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = Math.round((today - target) / 86400000);
  if (diff === 0) return "今天";
  if (diff === 1) return "昨天";
  if (diff === 2) return "前天";
  return (d.getMonth() + 1) + " 月 " + d.getDate() + " 日";
}

function groupByDate(homeworks) {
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

export default function HomeworkSharePage({ token: tokenProp }) {
  const params = useParams();
  const token = String(tokenProp || params.token || "").trim();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    setData(null);
    apiRequest("/public/homework-share/" + encodeURIComponent(token), { public: true })
      .then((result) => {
        if (!alive) return;
        setData(result);
        document.title = (result.class && result.class.name ? result.class.name + " · " : "") + "近三日作业 · 班级小窝";
      })
      .catch((err) => {
        if (!alive) return;
        setError(err.message || "作业链接无效或已失效");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [token]);

  const groups = useMemo(() => groupByDate(data && data.homeworks), [data]);
  const rangeText = data && data.range ? data.range.from + " 至 " + data.range.to : "";

  return (
    <Box className="hw-share-page">
      <Box className="hw-share-brand">
        <img src="/icon.png" alt="班级小窝" />
        <Box>
          <b>班级小窝</b>
          <span>作业直连 · 只读</span>
        </Box>
      </Box>

      <Paper className="hw-share-card" elevation={0}>
        {loading ? (
          <Box className="hw-share-state">
            <CircularProgress size={28} sx={{ color: "#e98957" }} />
            <Typography>正在打开作业…</Typography>
          </Box>
        ) : error ? (
          <Box className="hw-share-state">
            <Box className="hw-share-state-icon">🔗</Box>
            <Typography component="h1">链接无效或已失效</Typography>
            <Typography className="hw-share-state-desc">{error}</Typography>
            <Button className="btn ghost tiny" onClick={() => window.location.reload()}>重新加载</Button>
          </Box>
        ) : (
          <>
            <Box className="hw-share-head">
              <Box className="hw-share-kicker">近三日作业 · Last 3 days</Box>
              <Typography component="h1">{data.class.name}<SchoolTag schoolName={data.class.schoolName} /></Typography>
              <Typography className="hw-share-range">{rangeText}</Typography>
            </Box>

            <Box className="hw-share-list">
              {groups.length ? groups.map((group) => (
                <Box className="hw-share-day" key={group.date}>
                  <Box className="hw-share-day-hd">
                    <b>{dayLabel(group.date)}</b>
                    <span>{group.date}</span>
                  </Box>
                  {group.items.map((item, index) => (
                    <Box className="hw-share-item" key={item.id || group.date + "-" + index}>
                      <Box className="hw-share-subject">{item.subject || "其他"}</Box>
                      <Box className="hw-share-main">
                        <b>{item.title}</b>
                        <span>
                          {item.minutes ? item.minutes + " 分钟" : "未填写时长"}
                          {item.due && item.due !== group.date ? " · 截止 " + item.due : ""}
                        </span>
                      </Box>
                    </Box>
                  ))}
                </Box>
              )) : (
                <Box className="hw-share-empty">
                  <span>🌿</span>
                  <b>近三日暂无作业</b>
                  <small>过一会儿再来看看吧</small>
                </Box>
              )}
            </Box>

            <Box className="hw-share-foot">
              <span>仅展示作业内容，不包含班级其他信息</span>
              <span>由班级管理员分享 · 班级小窝</span>
            </Box>
          </>
        )}
      </Paper>
    </Box>
  );
}
