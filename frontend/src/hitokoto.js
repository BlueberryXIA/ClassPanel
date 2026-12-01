import { useEffect, useState } from "react";

const CACHE_KEY = "classnest_hitokoto_v1";
const HOUR_MS = 60 * 60 * 1000;
const API_URL = "https://v1.hitokoto.cn/?c=d&c=h&c=k&c=i&encode=json";

const CATEGORY_LABELS = {
  d: "文学",
  h: "影视",
  k: "哲学",
  i: "诗词"
};

let inflight = null;

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.text || !parsed.expiresAt) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function writeCache(quote) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(quote));
  } catch (_) {
    /* ignore */
  }
}

function normalize(payload) {
  const text = String((payload && payload.hitokoto) || "").trim();
  if (!text) throw new Error("一言返回内容为空");
  return {
    text,
    from: String((payload && payload.from) || "").trim(),
    fromWho: String((payload && payload.from_who) || "").trim(),
    category: CATEGORY_LABELS[payload && payload.type] || "一言",
    fetchedAt: Date.now(),
    expiresAt: Date.now() + HOUR_MS
  };
}

async function requestHitokoto() {
  if (inflight) return inflight;
  inflight = fetch(API_URL, { headers: { Accept: "application/json" } })
    .then((response) => {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    })
    .then(normalize)
    .then((quote) => {
      writeCache(quote);
      return quote;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/**
 * 每小时最多请求一次随机一言；文学、影视、哲学、诗词四类混合。
 * 有缓存时即使请求失败也会优先显示缓存内容。
 */
export function useHitokoto(enabled = true) {
  const [quote, setQuote] = useState(() => readCache());

  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;

    const refresh = async () => {
      const cached = readCache();
      if (cached && cached.expiresAt > Date.now()) {
        if (!stopped) setQuote(cached);
        return;
      }
      try {
        const next = await requestHitokoto();
        if (!stopped) setQuote(next);
      } catch (_) {
        if (cached && !stopped) setQuote(cached);
      }
    };

    refresh();
    const timer = setInterval(refresh, 60000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [enabled]);

  return quote;
}

export function hitokotoAttribution(quote) {
  if (!quote) return "";
  return quote.fromWho || quote.from || "一言";
}
