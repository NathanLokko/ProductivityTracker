"use strict";
(() => {
  // src/history.ts
  var SAMPLES_PREFIX = "day_samples_";
  var INDEX_KEY = "history_index";
  function dateKeyFromDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  function dateKeyFromTs(ts) {
    return dateKeyFromDate(new Date(ts));
  }
  function utcDateKeyFromTs(ts) {
    return new Date(ts).toISOString().slice(0, 10);
  }
  async function getSampleStorageKeys() {
    const all = await chrome.storage.local.get(null);
    return Object.keys(all).filter((key) => key.startsWith(SAMPLES_PREFIX));
  }
  async function getAllSamples() {
    const keys = await getSampleStorageKeys();
    if (keys.length === 0)
      return [];
    const result = await chrome.storage.local.get(keys);
    const seen = /* @__PURE__ */ new Set();
    const samples = [];
    for (const key of keys) {
      const items = result[key] ?? [];
      for (const sample of items) {
        const id = `${sample.ts}|${sample.domain}|${sample.title}|${sample.score}|${sample.state}`;
        if (seen.has(id))
          continue;
        seen.add(id);
        samples.push(sample);
      }
    }
    return samples.sort((a, b) => a.ts - b.ts);
  }
  function buildHistoryIndex(samples) {
    const byDate = /* @__PURE__ */ new Map();
    for (const sample of samples) {
      const key = dateKeyFromTs(sample.ts);
      const scores = byDate.get(key) ?? [];
      scores.push(sample.score);
      byDate.set(key, scores);
    }
    return [...byDate.entries()].map(([date, scores]) => ({
      date,
      sampleCount: scores.length,
      avgScore: Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length)
    })).sort((a, b) => a.date.localeCompare(b.date));
  }
  async function getSamplesForDay(date) {
    const directKey = SAMPLES_PREFIX + date;
    const directResult = await chrome.storage.local.get(directKey);
    const directSamples = directResult[directKey] ?? [];
    const matchedDirect = directSamples.filter((sample) => dateKeyFromTs(sample.ts) === date);
    const utcMismatched = directSamples.some((sample) => utcDateKeyFromTs(sample.ts) !== dateKeyFromTs(sample.ts));
    if (matchedDirect.length === directSamples.length && !utcMismatched) {
      return matchedDirect.sort((a, b) => a.ts - b.ts);
    }
    const allSamples = await getAllSamples();
    return allSamples.filter((sample) => dateKeyFromTs(sample.ts) === date);
  }
  async function getHistoryIndex() {
    const samples = await getAllSamples();
    const index = buildHistoryIndex(samples);
    await chrome.storage.local.set({ [INDEX_KEY]: index });
    return index;
  }

  // src/storage.ts
  var KEYS = {
    TAB_EVENTS: "tab_events",
    ACTIVITY: "activity_samples",
    PAGE_CTX: "page_contexts",
    CLASSIFICATIONS: "classifications",
    PRESENCE: "presence_state",
    AI_STATUS: "ai_status"
  };
  async function getArray(key) {
    const result = await chrome.storage.local.get(key);
    return result[key] ?? [];
  }
  async function getAllTabEvents() {
    return getArray(KEYS.TAB_EVENTS);
  }
  async function getAllClassifications() {
    return getArray(KEYS.CLASSIFICATIONS);
  }

  // src/scoring.ts
  var PRODUCTIVE_DOMAINS = [
    "docs.google.com",
    "notion.so",
    "github.com",
    "gitlab.com",
    "jira.atlassian.com",
    "linear.app",
    "figma.com",
    "stackoverflow.com",
    "developer.mozilla.org",
    "codesandbox.io",
    "codepen.io",
    "vercel.com",
    "replit.com",
    "bitbucket.org",
    "openai.com",
    // includes platform.openai.com, chatgpt uses its own domain
    "chatgpt.com",
    "claude.ai",
    "google.com",
    // includes docs, search, etc.
    "microsoft.com",
    // includes teams, office, etc.
    "trello.com",
    "asana.com",
    "confluence.atlassian.net",
    "leetcode.com",
    "hackerrank.com",
    "coursera.org",
    "udemy.com",
    "edx.org",
    "khanacademy.org"
  ];
  var DISTRACTION_DOMAINS = [
    "netflix.com",
    "tiktok.com",
    "instagram.com",
    "facebook.com",
    "twitch.tv",
    "9gag.com",
    "buzzfeed.com",
    "amazon.com",
    "ebay.com",
    "etsy.com",
    "hurawatch.cc",
    "fmovies.to",
    "123movies.to",
    "soap2day.to",
    "reddit.com",
    "twitter.com",
    "x.com",
    "pinterest.com",
    "tumblr.com",
    "snapchat.com"
  ];
  function matchesDomainList(domain, list) {
    return list.some((d) => domain === d || domain.endsWith("." + d));
  }
  function categorizeDomain(domain) {
    if (isInternalPage(domain))
      return "unclear";
    if (matchesDomainList(domain, PRODUCTIVE_DOMAINS))
      return "productive";
    if (matchesDomainList(domain, DISTRACTION_DOMAINS))
      return "distraction";
    return "unclear";
  }
  function isInternalPage(domain) {
    if (!domain)
      return true;
    if (domain === "newtab" || domain === "extensions")
      return true;
    if (/^[a-z]{32}$/.test(domain))
      return true;
    if (domain.startsWith("chrome") || domain.startsWith("about"))
      return true;
    return false;
  }

  // src/analytics.ts
  var selectedDate = todayStr();
  var historyIndex = [];
  var dayStripOffset = 0;
  var STRIP_SIZE = 7;
  var refreshTimer = null;
  function dateKeyFromDate2(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  function todayStr() {
    return dateKeyFromDate2(/* @__PURE__ */ new Date());
  }
  function scoreTier(score) {
    if (score >= 90)
      return "Founder Mode";
    if (score >= 75)
      return "Deep Work";
    if (score >= 60)
      return "Cruising";
    if (score >= 40)
      return "Drifting";
    return "Distracted";
  }
  function scoreColor(score, alpha = 1) {
    if (score >= 75)
      return `rgba(21, 122, 110, ${alpha})`;
    if (score >= 60)
      return `rgba(45, 138, 110, ${alpha})`;
    if (score >= 40)
      return `rgba(215, 168, 75, ${alpha})`;
    return `rgba(220, 109, 75, ${alpha})`;
  }
  function formatMs(ms) {
    const m = Math.round(ms / 6e4);
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return h > 0 ? `${h}h ${rm}m` : `${rm}m`;
  }
  function escapeHtml(s) {
    const d = document.createElement("div");
    d.appendChild(document.createTextNode(s));
    return d.innerHTML;
  }
  function fmtTime(ts) {
    return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  var INTERVAL = 3e4;
  async function synthesizeSamplesForDay(date) {
    const [events, classifications] = await Promise.all([
      getAllTabEvents(),
      getAllClassifications()
    ]);
    const classMap = /* @__PURE__ */ new Map();
    for (const c of classifications) {
      const prev = classMap.get(c.url);
      if (!prev || c.ts > prev.ts)
        classMap.set(c.url, c);
    }
    const dayEvents = events.filter((e) => dateKeyFromDate2(new Date(e.ts)) === date).sort((a, b) => a.ts - b.ts);
    if (dayEvents.length === 0)
      return [];
    const samples = [];
    for (let i = 0; i < dayEvents.length; i++) {
      const ev = dayEvents[i];
      const domain = ev.domain;
      const cat = categorizeDomain(domain);
      const cls = classMap.get(ev.url);
      let score = 50;
      if (cat === "productive")
        score += 20;
      else if (cat === "distraction")
        score -= 20;
      if (cls && cls.confidence >= 0.4) {
        score = score * 0.4 + cls.productivity_score * 0.6;
      }
      score = Math.max(0, Math.min(100, Math.round(score)));
      let state;
      if (score >= 75)
        state = "Productive";
      else if (score >= 50)
        state = "Unclear";
      else
        state = "Distracted";
      if (cls && cls.confidence >= 0.5) {
        if (cls.category === "productive" && score >= 45)
          state = "Productive";
        if (cls.category === "distraction" && score < 60)
          state = "Distracted";
      }
      samples.push({
        ts: ev.ts,
        score,
        state,
        domain,
        title: ev.title || domain
      });
    }
    return samples;
  }
  async function getOrSynthesizeSamples(date) {
    const saved = await getSamplesForDay(date);
    if (saved.length > 0)
      return saved;
    return synthesizeSamplesForDay(date);
  }
  async function buildFullHistoryIndex() {
    const saved = await getHistoryIndex();
    const savedDates = new Set(saved.filter((d) => d.sampleCount > 0).map((d) => d.date));
    const events = await getAllTabEvents();
    const eventsByDate = /* @__PURE__ */ new Map();
    for (const ev of events) {
      const d = dateKeyFromDate2(new Date(ev.ts));
      if (savedDates.has(d))
        continue;
      const scores = eventsByDate.get(d) ?? [];
      scores.push(50);
      eventsByDate.set(d, scores);
    }
    const merged = [...saved];
    for (const [date, scores] of eventsByDate) {
      merged.push({ date, sampleCount: scores.length, avgScore: 0 });
    }
    merged.sort((a, b) => a.date.localeCompare(b.date));
    return merged;
  }
  function computeDayStats(date, samples) {
    const empty = {
      date,
      samples,
      avgScore: 0,
      peakScore: 0,
      lowScore: 0,
      totalMs: 0,
      productiveMs: 0,
      distractionMs: 0,
      unclearMs: 0,
      hourlyAvg: Array(24).fill(null),
      domains: [],
      sessions: []
    };
    if (samples.length === 0)
      return empty;
    const scores = samples.map((s) => s.score);
    const avgScore = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
    const peakScore = Math.max(...scores);
    const lowScore = Math.min(...scores);
    const totalMs = samples.length * INTERVAL;
    let productiveMs = 0, distractionMs = 0, unclearMs = 0;
    for (const s of samples) {
      if (s.state === "Productive")
        productiveMs += INTERVAL;
      else if (s.state === "Distracted")
        distractionMs += INTERVAL;
      else
        unclearMs += INTERVAL;
    }
    const hBuckets = Array.from({ length: 24 }, () => []);
    for (const s of samples)
      hBuckets[new Date(s.ts).getHours()].push(s.score);
    const hourlyAvg = hBuckets.map(
      (a) => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null
    );
    const dMap = /* @__PURE__ */ new Map();
    let prev = "";
    for (const s of samples) {
      const dom = s.domain || "unknown";
      if (!dMap.has(dom))
        dMap.set(dom, { scores: [], sessionStarts: [], sessionScores: [] });
      const e = dMap.get(dom);
      e.scores.push(s.score);
      if (dom !== prev) {
        e.sessionStarts.push(s.ts);
        e.sessionScores.push([s.score]);
      } else {
        e.sessionScores[e.sessionScores.length - 1]?.push(s.score);
      }
      prev = dom;
    }
    const domains = [...dMap.entries()].map(([domain, d]) => ({
      domain,
      timeMs: d.scores.length * INTERVAL,
      avgScore: Math.round(d.scores.reduce((a, b) => a + b, 0) / d.scores.length),
      peakScore: Math.max(...d.scores),
      category: categorizeDomain(domain),
      visits: d.sessionStarts.length,
      sessionDetails: d.sessionStarts.map((ts, i) => {
        const sc = d.sessionScores[i];
        return {
          startTs: ts,
          endTs: ts + sc.length * INTERVAL,
          avgScore: Math.round(sc.reduce((a, b) => a + b, 0) / sc.length)
        };
      })
    })).sort((a, b) => b.timeMs - a.timeMs);
    const sessions = [];
    let sStart = samples[0];
    let sDom = samples[0].domain;
    let sScores = [samples[0].score];
    let sStates = [samples[0].state];
    for (let i = 1; i < samples.length; i++) {
      const s = samples[i];
      if (s.domain === sDom) {
        sScores.push(s.score);
        sStates.push(s.state);
      } else {
        sessions.push({
          startTs: sStart.ts,
          endTs: samples[i - 1].ts + INTERVAL,
          domain: sDom,
          title: sStart.title || sDom,
          avgScore: Math.round(sScores.reduce((a, b) => a + b, 0) / sScores.length),
          state: mode(sStates),
          count: sScores.length
        });
        sStart = s;
        sDom = s.domain;
        sScores = [s.score];
        sStates = [s.state];
      }
    }
    sessions.push({
      startTs: sStart.ts,
      endTs: samples[samples.length - 1].ts + INTERVAL,
      domain: sDom,
      title: sStart.title || sDom,
      avgScore: Math.round(sScores.reduce((a, b) => a + b, 0) / sScores.length),
      state: mode(sStates),
      count: sScores.length
    });
    return {
      date,
      samples,
      avgScore,
      peakScore,
      lowScore,
      totalMs,
      productiveMs,
      distractionMs,
      unclearMs,
      hourlyAvg,
      domains,
      sessions: sessions.reverse()
    };
  }
  function mode(arr) {
    const c = /* @__PURE__ */ new Map();
    for (const s of arr)
      c.set(s, (c.get(s) ?? 0) + 1);
    let mx = 0, r = arr[0];
    for (const [k, v] of c)
      if (v > mx) {
        mx = v;
        r = k;
      }
    return r;
  }
  function computeStreak(index) {
    const set = new Map(index.map((d) => [d.date, d.sampleCount]));
    const today = /* @__PURE__ */ new Date();
    let streak = 0;
    for (let i = 0; i < 365; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const ds = dateKeyFromDate2(d);
      const n = set.get(ds) ?? 0;
      if (n >= 10)
        streak++;
      else if (i === 0 && n > 0)
        streak++;
      else
        break;
    }
    return streak;
  }
  function setupCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, rect.height);
    return { ctx, W: rect.width, H: rect.height };
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  function emptyChart(ctx, W, H, msg) {
    ctx.fillStyle = "#756f67";
    ctx.font = "14px Bahnschrift, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(msg, W / 2, H / 2);
  }
  function drawTimeline(canvas, samples) {
    const { ctx, W, H } = setupCanvas(canvas);
    if (samples.length < 2) {
      emptyChart(ctx, W, H, "Not enough data for timeline");
      return;
    }
    const pad = { top: 24, right: 20, bottom: 34, left: 46 };
    const pW = W - pad.left - pad.right;
    const pH = H - pad.top - pad.bottom;
    const t0 = samples[0].ts;
    const t1 = samples[samples.length - 1].ts;
    const range = t1 - t0 || 1;
    const pts = samples.map((s) => ({
      x: pad.left + (s.ts - t0) / range * pW,
      y: pad.top + (1 - s.score / 100) * pH
    }));
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const v of [0, 25, 50, 75, 100]) {
      const y = pad.top + (1 - v / 100) * pH;
      ctx.strokeStyle = "rgba(117,111,103,0.08)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(W - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = "#756f67";
      ctx.font = "11px Bahnschrift,sans-serif";
      ctx.fillText(String(v), pad.left - 8, y);
    }
    for (const { score, color } of [
      { score: 75, color: "rgba(21,122,110,0.30)" },
      { score: 50, color: "rgba(215,168,75,0.30)" }
    ]) {
      const y = pad.top + (1 - score / 100) * pH;
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(W - pad.right, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + pH);
    grad.addColorStop(0, "rgba(21,122,110,0.20)");
    grad.addColorStop(1, "rgba(21,122,110,0.01)");
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++)
      ctx.lineTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[pts.length - 1].x, pad.top + pH);
    ctx.lineTo(pts[0].x, pad.top + pH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++)
      ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = "#157a6e";
    ctx.lineWidth = 2;
    ctx.stroke();
    const hrs = /* @__PURE__ */ new Set();
    for (const s of samples)
      hrs.add(new Date(s.ts).getHours());
    const hArr = [...hrs].sort((a, b) => a - b);
    const step = Math.max(1, Math.floor(hArr.length / 8));
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#756f67";
    ctx.font = "11px Bahnschrift,sans-serif";
    for (let i = 0; i < hArr.length; i += step) {
      const h = hArr[i];
      const s = samples.find((s2) => new Date(s2.ts).getHours() === h);
      if (s) {
        const x = pad.left + (s.ts - t0) / range * pW;
        ctx.fillText(`${h % 12 || 12}${h >= 12 ? "p" : "a"}`, x, H - 16);
      }
    }
  }
  function drawHeatmap(canvas, hourlyAvg) {
    const { ctx, W, H } = setupCanvas(canvas);
    const cols = 12, rows = 2;
    const padL = 8, padT = 8, padR = 8, padB = 4;
    const gap = 4;
    const cellW = (W - padL - padR - (cols - 1) * gap) / cols;
    const rowGap = 22;
    const cellH = (H - padT - padB - rowGap) / rows - 10;
    for (let h = 0; h < 24; h++) {
      const col = h % 12;
      const row = Math.floor(h / 12);
      const x = padL + col * (cellW + gap);
      const y = padT + row * (cellH + rowGap);
      const avg = hourlyAvg[h];
      roundRect(ctx, x, y, cellW, cellH, 6);
      ctx.fillStyle = avg !== null ? scoreColor(avg, 0.72) : "rgba(117,111,103,0.05)";
      ctx.fill();
      if (avg !== null) {
        ctx.fillStyle = "#fff";
        ctx.font = `bold ${Math.min(14, cellW * 0.38)}px Bahnschrift,sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(avg), x + cellW / 2, y + cellH / 2);
      }
      ctx.fillStyle = "#756f67";
      ctx.font = `${Math.min(10, cellW * 0.28)}px Bahnschrift,sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(`${h % 12 || 12}${h >= 12 ? "p" : "a"}`, x + cellW / 2, y + cellH + 3);
    }
  }
  function drawDonut(canvas, prod, dist, unclear) {
    const { ctx, W, H } = setupCanvas(canvas);
    const total = prod + dist + unclear;
    if (total === 0) {
      emptyChart(ctx, W, H, "No data");
      return;
    }
    const cx = W / 2, cy = H / 2;
    const oR = Math.min(W, H) / 2 - 6;
    const iR = oR * 0.56;
    const segs = [
      { v: prod, c: "#157a6e" },
      { v: dist, c: "#dc6d4b" },
      { v: unclear, c: "#c8b7a0" }
    ];
    let angle = -Math.PI / 2;
    for (const seg of segs) {
      if (seg.v === 0)
        continue;
      const a = seg.v / total * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, oR, angle, angle + a);
      ctx.arc(cx, cy, iR, angle + a, angle, true);
      ctx.closePath();
      ctx.fillStyle = seg.c;
      ctx.fill();
      angle += a;
    }
    const pct = Math.round(prod / total * 100);
    ctx.fillStyle = "#1f2937";
    ctx.font = "bold 24px Georgia,serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${pct}%`, cx, cy - 8);
    ctx.fillStyle = "#756f67";
    ctx.font = "10px Bahnschrift,sans-serif";
    ctx.fillText("focused", cx, cy + 14);
  }
  function drawWeekly(canvas, days) {
    const { ctx, W, H } = setupCanvas(canvas);
    if (days.length === 0) {
      emptyChart(ctx, W, H, "No weekly data");
      return;
    }
    const padL = 56, padR = 48, padT = 14, padB = 14;
    const barH = 28, gap = 8;
    const maxW = W - padL - padR;
    for (let i = 0; i < days.length; i++) {
      const d = days[i];
      const y = padT + i * (barH + gap);
      const dt = /* @__PURE__ */ new Date(d.date + "T12:00:00");
      const label = dt.toLocaleDateString("en", { weekday: "short" });
      const isToday = d.date === todayStr();
      ctx.fillStyle = isToday ? "#1f2937" : "#756f67";
      ctx.font = `${isToday ? "bold " : ""}12px Bahnschrift,sans-serif`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(label, padL - 14, y + barH / 2);
      roundRect(ctx, padL, y, maxW, barH, 8);
      ctx.fillStyle = "rgba(117,111,103,0.05)";
      ctx.fill();
      if (d.hasSamples && d.avg > 0) {
        const w = Math.max(6, d.avg / 100 * maxW);
        roundRect(ctx, padL, y, w, barH, 8);
        ctx.fillStyle = scoreColor(d.avg, 0.78);
        ctx.fill();
      }
      ctx.fillStyle = d.hasSamples ? "#1f2937" : "#c0b8af";
      ctx.font = "bold 13px Bahnschrift,sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(d.hasSamples ? String(d.avg) : "\u2014", padL + maxW + 12, y + barH / 2);
    }
  }
  function renderCards(stats, streak) {
    const has = stats.samples.length > 0;
    document.getElementById("avg-score").textContent = has ? String(stats.avgScore) : "\u2014";
    document.getElementById("avg-tier").textContent = has ? scoreTier(stats.avgScore) : "\u2014";
    document.getElementById("tracked-time").textContent = has ? formatMs(stats.totalMs) : "\u2014";
    const pct = stats.totalMs > 0 ? Math.round(stats.productiveMs / stats.totalMs * 100) : 0;
    document.getElementById("focus-rate").textContent = has ? `${pct}%` : "\u2014";
    document.getElementById("streak-count").textContent = String(streak);
    document.getElementById("meta-peak").textContent = has ? `Peak ${stats.peakScore}` : "Peak \u2014";
    document.getElementById("meta-low").textContent = has ? `Low ${stats.lowScore}` : "Low \u2014";
  }
  function renderDonutLegend(stats) {
    const el = document.getElementById("donut-legend");
    const total = stats.totalMs || 1;
    const items = [
      { label: "Productive", ms: stats.productiveMs, color: "#157a6e" },
      { label: "Distraction", ms: stats.distractionMs, color: "#dc6d4b" },
      { label: "Unclear", ms: stats.unclearMs, color: "#c8b7a0" }
    ];
    el.innerHTML = items.map(
      (it) => `
    <div class="donut-legend-item">
      <span class="donut-dot" style="background:${it.color}"></span>
      <span class="donut-legend-label">${it.label}</span>
      <span class="donut-legend-value">${formatMs(it.ms)}</span>
      <span class="donut-legend-pct">${Math.round(it.ms / total * 100)}%</span>
    </div>`
    ).join("");
  }
  function renderDomains(stats) {
    const el = document.getElementById("domain-list");
    if (stats.domains.length === 0) {
      el.innerHTML = '<div class="empty-state"><div class="empty-glyph">&#x2300;</div><h3>No domain data</h3><p>Browse some sites and data will appear here.</p></div>';
      return;
    }
    const maxMs = stats.domains[0]?.timeMs ?? 1;
    el.innerHTML = stats.domains.slice(0, 20).map((d) => {
      const barPct = Math.round(d.timeMs / maxMs * 100);
      const sessions = d.sessionDetails.map(
        (s) => `
        <div class="er-session">
          <span class="er-session-time">${fmtTime(s.startTs)} \u2014 ${fmtTime(s.endTs)}</span>
          <span class="er-session-dur">${formatMs(s.endTs - s.startTs)}</span>
          <span class="er-session-score">${s.avgScore}</span>
        </div>`
      ).join("");
      return `
      <div class="expand-row">
        <div class="expand-head">
          <span class="expand-icon">&#9656;</span>
          <span class="er-domain">${escapeHtml(d.domain)}</span>
          <span class="er-time">${formatMs(d.timeMs)}</span>
          <div class="er-bar-wrap"><div class="er-bar" style="width:${barPct}%;background:${scoreColor(d.avgScore, 0.7)}"></div></div>
          <span class="er-cat ${d.category}">${d.category}</span>
          <span class="er-score">${d.avgScore}</span>
        </div>
        <div class="expand-body"><div class="expand-inner">
          <div class="er-stats">
            <div class="er-stat"><span class="er-stat-label">Visits</span><span class="er-stat-value">${d.visits}</span></div>
            <div class="er-stat"><span class="er-stat-label">Avg Score</span><span class="er-stat-value">${d.avgScore}</span></div>
            <div class="er-stat"><span class="er-stat-label">Peak</span><span class="er-stat-value">${d.peakScore}</span></div>
            <div class="er-stat"><span class="er-stat-label">Avg Session</span><span class="er-stat-value">${d.visits > 0 ? formatMs(d.timeMs / d.visits) : "\u2014"}</span></div>
          </div>
          ${sessions ? `<div class="er-sessions">${sessions}</div>` : ""}
        </div></div>
      </div>`;
    }).join("");
  }
  function renderSessions(stats) {
    const el = document.getElementById("session-log");
    if (stats.sessions.length === 0) {
      el.innerHTML = '<div class="empty-state"><div class="empty-glyph">&#x2300;</div><h3>No sessions</h3><p>Session data appears as you browse.</p></div>';
      return;
    }
    el.innerHTML = stats.sessions.slice(0, 50).map((s) => {
      const dur = s.endTs - s.startTs;
      return `
      <div class="expand-row">
        <div class="expand-head">
          <span class="expand-icon">&#9656;</span>
          <span class="sl-time">${fmtTime(s.startTs)}</span>
          <span class="sl-domain">${escapeHtml(s.domain)}</span>
          <span class="sl-badge ${s.state.toLowerCase()}">${s.state}</span>
          <span class="sl-score">${s.avgScore}</span>
          <span class="sl-dur">${formatMs(dur)}</span>
        </div>
        <div class="expand-body"><div class="expand-inner">
          <div class="sl-detail">
            <p><strong>Page:</strong> ${escapeHtml(s.title)}</p>
            <p><strong>Duration:</strong> ${formatMs(dur)} (${s.count} samples)</p>
            <p><strong>Category:</strong> ${categorizeDomain(s.domain)}</p>
          </div>
        </div></div>
      </div>`;
    }).join("");
  }
  function getVisibleDays() {
    const all = [];
    const today = /* @__PURE__ */ new Date();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      all.push(dateKeyFromDate2(d));
    }
    return all;
  }
  function renderDayStrip() {
    const all = getVisibleDays();
    const indexSet = new Set(historyIndex.map((d) => d.date));
    const el = document.getElementById("day-list");
    const maxOffset = Math.max(0, all.length - STRIP_SIZE);
    dayStripOffset = Math.min(dayStripOffset, maxOffset);
    const visible = all.slice(dayStripOffset, dayStripOffset + STRIP_SIZE);
    el.innerHTML = visible.map((dateStr) => {
      const d = /* @__PURE__ */ new Date(dateStr + "T12:00:00");
      const label = d.toLocaleDateString("en", { weekday: "short" });
      const num = d.getDate();
      const active = dateStr === selectedDate;
      const hasData = indexSet.has(dateStr);
      return `<button class="day-pill${active ? " active" : ""}${!hasData ? " empty" : ""}" data-date="${dateStr}">${label} ${num}</button>`;
    }).join("");
  }
  async function renderDay() {
    const samples = await getOrSynthesizeSamples(selectedDate);
    const stats = computeDayStats(selectedDate, samples);
    const streak = computeStreak(historyIndex);
    renderCards(stats, streak);
    drawTimeline(document.getElementById("chart-timeline"), stats.samples);
    drawHeatmap(document.getElementById("chart-heatmap"), stats.hourlyAvg);
    drawDonut(
      document.getElementById("chart-donut"),
      stats.productiveMs,
      stats.distractionMs,
      stats.unclearMs
    );
    const allDays = getVisibleDays().slice(-7);
    const idxMap = new Map(historyIndex.map((d) => [d.date, d]));
    const weekData = allDays.map((date) => {
      const entry = idxMap.get(date);
      return { date, avg: entry?.avgScore ?? 0, hasSamples: (entry?.sampleCount ?? 0) > 0 };
    });
    drawWeekly(document.getElementById("chart-weekly"), weekData);
    renderDonutLegend(stats);
    renderDomains(stats);
    renderSessions(stats);
  }
  document.addEventListener("click", (e) => {
    const target = e.target;
    const pill = target.closest(".day-pill");
    if (pill && pill.dataset.date) {
      selectedDate = pill.dataset.date;
      renderDayStrip();
      renderDay();
      startAutoRefresh();
      return;
    }
    if (target.closest("#day-prev")) {
      dayStripOffset = Math.max(0, dayStripOffset - STRIP_SIZE);
      renderDayStrip();
      return;
    }
    if (target.closest("#day-next")) {
      const all = getVisibleDays();
      dayStripOffset = Math.min(all.length - STRIP_SIZE, dayStripOffset + STRIP_SIZE);
      renderDayStrip();
      return;
    }
    const head = target.closest(".expand-head");
    if (head) {
      const row = head.closest(".expand-row");
      row.classList.toggle("open");
    }
  });
  function startAutoRefresh() {
    if (refreshTimer !== null)
      clearInterval(refreshTimer);
    refreshTimer = null;
    if (selectedDate === todayStr()) {
      refreshTimer = window.setInterval(async () => {
        historyIndex = await buildFullHistoryIndex();
        await renderDay();
      }, 3e4);
    }
  }
  async function init() {
    historyIndex = await buildFullHistoryIndex();
    const all = getVisibleDays();
    const todayIdx = all.indexOf(todayStr());
    dayStripOffset = Math.max(0, todayIdx - STRIP_SIZE + 1);
    renderDayStrip();
    await renderDay();
    startAutoRefresh();
  }
  init();
})();
