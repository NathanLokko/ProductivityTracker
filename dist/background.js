"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res) => function __init() {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  };
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // src/storage.ts
  var storage_exports = {};
  __export(storage_exports, {
    getAiStatus: () => getAiStatus,
    getAllActivity: () => getAllActivity,
    getAllClassifications: () => getAllClassifications,
    getAllTabEvents: () => getAllTabEvents,
    getClassification: () => getClassification,
    getLatestPageContext: () => getLatestPageContext,
    getPresence: () => getPresence,
    getRecentActivity: () => getRecentActivity,
    getRecentTabEvents: () => getRecentTabEvents,
    hasClassificationForUrl: () => hasClassificationForUrl,
    saveActivitySample: () => saveActivitySample,
    saveClassification: () => saveClassification,
    savePageContext: () => savePageContext,
    saveTabSwitch: () => saveTabSwitch,
    setAiStatus: () => setAiStatus,
    setPresence: () => setPresence
  });
  function domainFromUrl(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  }
  async function getArray(key) {
    const result = await chrome.storage.local.get(key);
    return result[key] ?? [];
  }
  async function pushItem(key, item, maxItems = 2e3) {
    const arr = await getArray(key);
    arr.push(item);
    const trimmed = arr.length > maxItems ? arr.slice(arr.length - maxItems) : arr;
    await chrome.storage.local.set({ [key]: trimmed });
  }
  async function saveTabSwitch(tabId, url, title) {
    const event = {
      ts: Date.now(),
      type: "tab_active",
      tabId,
      url,
      domain: domainFromUrl(url),
      title: title ?? ""
    };
    await pushItem(KEYS.TAB_EVENTS, event);
  }
  async function saveActivitySample(tabId, msg) {
    const sample = { tabId, ...msg };
    await pushItem(KEYS.ACTIVITY, sample);
  }
  async function savePageContext(tabId, msg) {
    const ctx = { tabId, ts: Date.now(), ...msg };
    await pushItem(KEYS.PAGE_CTX, ctx);
  }
  async function saveClassification(c) {
    await pushItem(KEYS.CLASSIFICATIONS, c, 500);
  }
  async function getClassification(url, titleHash) {
    const all = await getArray(KEYS.CLASSIFICATIONS);
    const oneHour = 60 * 60 * 1e3;
    return all.find(
      (c) => c.url === url && c.titleHash === titleHash && Date.now() - c.ts < oneHour
    );
  }
  async function hasClassificationForUrl(url) {
    const all = await getArray(KEYS.CLASSIFICATIONS);
    return all.some((c) => c.url === url);
  }
  async function setPresence(state) {
    await chrome.storage.local.set({ [KEYS.PRESENCE]: state });
  }
  async function getPresence() {
    const result = await chrome.storage.local.get(KEYS.PRESENCE);
    return result[KEYS.PRESENCE] ?? null;
  }
  async function setAiStatus(status) {
    await chrome.storage.local.set({ [KEYS.AI_STATUS]: status });
  }
  async function getAiStatus() {
    const result = await chrome.storage.local.get(KEYS.AI_STATUS);
    return result[KEYS.AI_STATUS] ?? null;
  }
  async function getRecentTabEvents(windowMs = 5 * 60 * 1e3) {
    const all = await getArray(KEYS.TAB_EVENTS);
    const cutoff = Date.now() - windowMs;
    return all.filter((e) => e.ts >= cutoff);
  }
  async function getRecentActivity(windowMs = 5 * 60 * 1e3) {
    const all = await getArray(KEYS.ACTIVITY);
    const cutoff = Date.now() - windowMs;
    return all.filter((s) => s.ts >= cutoff);
  }
  async function getLatestPageContext(tabId) {
    const all = await getArray(KEYS.PAGE_CTX);
    return [...all].reverse().find((p) => p.tabId === tabId);
  }
  async function getAllTabEvents() {
    return getArray(KEYS.TAB_EVENTS);
  }
  async function getAllActivity() {
    return getArray(KEYS.ACTIVITY);
  }
  async function getAllClassifications() {
    return getArray(KEYS.CLASSIFICATIONS);
  }
  var KEYS;
  var init_storage = __esm({
    "src/storage.ts"() {
      "use strict";
      KEYS = {
        TAB_EVENTS: "tab_events",
        ACTIVITY: "activity_samples",
        PAGE_CTX: "page_contexts",
        CLASSIFICATIONS: "classifications",
        PRESENCE: "presence_state",
        AI_STATUS: "ai_status"
      };
    }
  });

  // src/background.ts
  init_storage();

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
  function computeScore(input) {
    const cat = categorizeDomain(input.domain);
    let score = 50;
    if (cat === "productive")
      score += 20;
    else if (cat === "distraction")
      score -= 20;
    if (input.classification && input.classification.confidence >= 0.4) {
      const aiScore = input.classification.productivity_score;
      score = score * 0.4 + aiScore * 0.6;
    }
    const uninterruptedMin = input.uninterruptedSeconds / 60;
    score += Math.min(uninterruptedMin * 1.2, 12);
    const excessSwitches = Math.max(0, input.tabSwitchesLast5Min - 3);
    score -= Math.min(excessSwitches * 2, 10);
    score -= Math.min(input.idleSecondsLast5Min / 40, 8);
    score += Math.min(input.typingBurstsLast5Min * 1.5, 6);
    score = Math.max(0, Math.min(100, Math.round(score)));
    let state;
    let reason;
    if (input.idleSecondsLast5Min > 180) {
      state = "Idle";
      reason = "Looks like you stepped away.";
    } else if (score >= 75) {
      state = "Productive";
      reason = `Locked in on ${input.domain}.`;
    } else if (score >= 50) {
      state = "Unclear";
      reason = `Mixed signals on ${input.domain}.`;
    } else {
      state = "Distracted";
      reason = `Attention drifting on ${input.domain}.`;
    }
    if (input.classification && input.classification.confidence >= 0.5) {
      reason = input.classification.reason;
      const aiCat = input.classification.category;
      if (aiCat === "productive" && score >= 45)
        state = "Productive";
      if (aiCat === "distraction" && score < 60)
        state = "Distracted";
    }
    return { score, state, reason };
  }
  function countTabSwitches(events, windowMs = 5 * 60 * 1e3) {
    const cutoff = Date.now() - windowMs;
    return events.filter((e) => e.ts >= cutoff && !isInternalPage(e.domain)).length;
  }
  function computeUninterruptedSeconds(events, currentTabId2) {
    const sorted = [...events].sort((a, b) => b.ts - a.ts);
    for (const e of sorted) {
      if (e.tabId === currentTabId2) {
        return (Date.now() - e.ts) / 1e3;
      }
    }
    return 0;
  }
  function countTypingBursts(samples, windowMs = 5 * 60 * 1e3) {
    const cutoff = Date.now() - windowMs;
    const recent = samples.filter((s) => s.ts >= cutoff);
    return recent.filter((s) => s.keydowns >= 10).length;
  }

  // src/classify.ts
  init_storage();
  var BACKEND_URL = "http://localhost:3456/classify";
  var MIN_DWELL_SECONDS = 5;
  function simpleHash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) {
      h = (h << 5) - h + s.charCodeAt(i) | 0;
    }
    return h.toString(36);
  }
  async function maybeClassify(input) {
    if (!input.url.startsWith("http://") && !input.url.startsWith("https://")) {
      await setAiStatus({
        state: "idle",
        message: "AI skipped for non-web pages.",
        lastUpdated: Date.now()
      });
      return null;
    }
    if (input.activeSeconds < MIN_DWELL_SECONDS) {
      await setAiStatus({
        state: "idle",
        message: `Waiting for ${MIN_DWELL_SECONDS}s dwell time before GPT analysis.`,
        lastUpdated: Date.now()
      });
      return null;
    }
    const titleHash = simpleHash(input.title + input.snippet.slice(0, 200));
    const cached = await getClassification(input.url, titleHash);
    if (cached) {
      await setAiStatus({
        state: "cached",
        message: `Using cached AI result for ${input.domain}.`,
        lastUpdated: Date.now()
      });
      return cached;
    }
    if (!BACKEND_URL) {
      await setAiStatus({
        state: "disabled",
        message: "AI backend URL is not configured.",
        lastUpdated: Date.now()
      });
      return null;
    }
    try {
      await setAiStatus({
        state: "ready",
        message: `Classifying ${input.domain}\u2026`,
        lastUpdated: Date.now()
      });
      const resp = await fetch(BACKEND_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: input.domain,
          title: input.title,
          channel: input.channel ?? "",
          snippet: input.snippet.slice(0, 500),
          activeSeconds: input.activeSeconds,
          tabSwitches5m: input.tabSwitches5m,
          scrolls5m: input.scrolls5m,
          clicks5m: input.clicks5m
        })
      });
      if (!resp.ok) {
        await setAiStatus({
          state: "error",
          message: `AI backend returned HTTP ${resp.status}.`,
          lastUpdated: Date.now()
        });
        return null;
      }
      const data = await resp.json();
      const classification = {
        url: input.url,
        titleHash,
        category: data.category ?? "unclear",
        educational: data.educational ?? false,
        productivity_score: data.productivity_score ?? 50,
        confidence: data.confidence ?? 0,
        reason: data.reason ?? "",
        ts: Date.now()
      };
      await saveClassification(classification);
      await setAiStatus({
        state: "ready",
        message: `AI analyzed ${input.domain}.`,
        lastUpdated: Date.now()
      });
      return classification;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown network error";
      await setAiStatus({
        state: "offline",
        message: `AI backend offline: ${message}`,
        lastUpdated: Date.now()
      });
      return null;
    }
  }
  async function classifyUrl(url, domain, title, snippet) {
    if (!url.startsWith("http://") && !url.startsWith("https://"))
      return null;
    if (!BACKEND_URL)
      return null;
    if (!title && !snippet)
      return null;
    const titleHash = simpleHash(title + snippet.slice(0, 200));
    const cached = await getClassification(url, titleHash);
    if (cached)
      return cached;
    try {
      const resp = await fetch(BACKEND_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain,
          title,
          channel: "",
          snippet: snippet.slice(0, 500),
          activeSeconds: 0,
          tabSwitches5m: 0,
          scrolls5m: 0,
          clicks5m: 0
        })
      });
      if (!resp.ok)
        return null;
      const data = await resp.json();
      const classification = {
        url,
        titleHash,
        category: data.category ?? "unclear",
        educational: data.educational ?? false,
        productivity_score: data.productivity_score ?? 50,
        confidence: data.confidence ?? 0,
        reason: data.reason ?? "",
        ts: Date.now()
      };
      await saveClassification(classification);
      return classification;
    } catch {
      return null;
    }
  }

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
  async function saveScoreSample(sample) {
    const today = dateKeyFromTs(sample.ts);
    const key = SAMPLES_PREFIX + today;
    const result = await chrome.storage.local.get(key);
    const samples = result[key] ?? [];
    samples.push(sample);
    if (samples.length > 3e3)
      samples.splice(0, samples.length - 3e3);
    await chrome.storage.local.set({ [key]: samples });
    const allSamples = await getAllSamples();
    const index = buildHistoryIndex(allSamples);
    const cutoff = /* @__PURE__ */ new Date();
    cutoff.setDate(cutoff.getDate() - 30);
    const cutoffStr = dateKeyFromDate(cutoff);
    const fresh = index.filter((d) => d.date >= cutoffStr);
    await chrome.storage.local.set({ [INDEX_KEY]: fresh });
    const sampleKeys = await getSampleStorageKeys();
    for (const storageKey of sampleKeys) {
      const storedSamples = (await chrome.storage.local.get(storageKey))[storageKey];
      if (!storedSamples?.length)
        continue;
      const retained = storedSamples.filter((storedSample) => dateKeyFromTs(storedSample.ts) >= cutoffStr);
      if (retained.length === 0) {
        await chrome.storage.local.remove(storageKey);
      } else if (retained.length !== storedSamples.length) {
        await chrome.storage.local.set({ [storageKey]: retained });
      }
    }
  }

  // src/background.ts
  var currentTabId = null;
  var currentIdleState = "active";
  var lastSampleTs = 0;
  chrome.tabs.onActivated.addListener(async ({ tabId }) => {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!tab.url)
        return;
      const domain = domainFromUrl2(tab.url);
      if (isInternalPage(domain))
        return;
      currentTabId = tabId;
      await saveTabSwitch(tabId, tab.url, tab.title ?? "");
      await updatePresence(tabId, tab.url, tab.title ?? "");
    } catch {
    }
  });
  chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.url && tabId === currentTabId && tab.url) {
      const domain = domainFromUrl2(tab.url);
      if (isInternalPage(domain))
        return;
      await saveTabSwitch(tabId, tab.url, tab.title ?? "");
      await updatePresence(tabId, tab.url, tab.title ?? "");
    }
  });
  chrome.idle.setDetectionInterval(60);
  chrome.idle.onStateChanged.addListener((newState) => {
    currentIdleState = newState;
    if (currentTabId !== null) {
      refreshPresence();
    }
  });
  chrome.runtime.onMessage.addListener((msg, sender, _sendResponse) => {
    const tabId = sender.tab?.id;
    if (msg.type === "close_current_tab" && tabId) {
      chrome.tabs.remove(tabId);
      return;
    }
    if (!tabId)
      return;
    if (msg.type === "activity_sample") {
      saveActivitySample(tabId, {
        ts: msg.ts,
        mouseMoves: msg.mouseMoves,
        clicks: msg.clicks,
        scrolls: msg.scrolls,
        keydowns: msg.keydowns
      });
    }
    if (msg.type === "page_context") {
      savePageContext(tabId, {
        url: msg.url,
        title: msg.title,
        h1: msg.h1,
        snippet: msg.snippet
      });
    }
    if (msg.type === "get_presence") {
      Promise.resolve().then(() => (init_storage(), storage_exports)).then(
        (s) => s.getPresence().then((p) => _sendResponse(p))
      );
      return true;
    }
  });
  async function updatePresence(tabId, url, title) {
    const domain = domainFromUrl2(url);
    const [recentTabs, recentActivity, pageCtx] = await Promise.all([
      getRecentTabEvents(),
      getRecentActivity(),
      getLatestPageContext(tabId)
    ]);
    const tabSwitches = countTabSwitches(recentTabs);
    const uninterruptedSec = computeUninterruptedSeconds(recentTabs, tabId);
    const typingBursts = countTypingBursts(recentActivity);
    const idleSec = currentIdleState !== "active" ? 300 : 0;
    const recentScrolls = recentActivity.reduce((s, a) => s + a.scrolls, 0);
    const recentClicks = recentActivity.reduce((s, a) => s + a.clicks, 0);
    const classification = await maybeClassify({
      url,
      domain,
      title,
      snippet: pageCtx?.snippet ?? "",
      activeSeconds: uninterruptedSec,
      tabSwitches5m: tabSwitches,
      scrolls5m: recentScrolls,
      clicks5m: recentClicks
    });
    const result = computeScore({
      domain,
      uninterruptedSeconds: uninterruptedSec,
      tabSwitchesLast5Min: tabSwitches,
      idleSecondsLast5Min: idleSec,
      typingBurstsLast5Min: typingBursts,
      classification
    });
    const presence = {
      currentUrl: url,
      currentDomain: domain,
      currentTitle: title,
      state: result.state,
      score: result.score,
      reason: result.reason,
      idleState: currentIdleState,
      lastUpdated: Date.now()
    };
    await setPresence(presence);
    if (Date.now() - lastSampleTs >= 25e3) {
      lastSampleTs = Date.now();
      saveScoreSample({
        ts: Date.now(),
        score: result.score,
        state: result.state,
        domain,
        title
      }).catch(() => {
      });
    }
    if (result.state === "Distracted" && tabId) {
      try {
        chrome.tabs.sendMessage(tabId, { type: "distraction_warning" });
      } catch {
      }
    }
  }
  async function refreshPresence() {
    if (currentTabId === null)
      return;
    try {
      const tab = await chrome.tabs.get(currentTabId);
      if (tab.url) {
        await updatePresence(currentTabId, tab.url, tab.title ?? "");
      }
    } catch {
    }
  }
  function domainFromUrl2(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  }
  setInterval(() => refreshPresence(), 3e4);
  var batchRunning = false;
  async function batchClassifyUnclassified() {
    if (batchRunning)
      return;
    batchRunning = true;
    try {
      const events = await getAllTabEvents();
      const urlMap = /* @__PURE__ */ new Map();
      for (const e of events) {
        if (!e.url.startsWith("http"))
          continue;
        urlMap.set(e.url, { domain: e.domain, title: e.title, snippet: "" });
      }
      let classified = 0;
      const MAX_PER_RUN = 5;
      for (const [url, info] of urlMap) {
        if (classified >= MAX_PER_RUN)
          break;
        const alreadyDone = await hasClassificationForUrl(url);
        if (alreadyDone)
          continue;
        await setAiStatus({
          state: "ready",
          message: `Batch classifying ${info.domain}\u2026`,
          lastUpdated: Date.now()
        });
        await classifyUrl(url, info.domain, info.title, info.snippet);
        classified++;
      }
      if (classified > 0) {
        await setAiStatus({
          state: "ready",
          message: `Batch classified ${classified} page(s).`,
          lastUpdated: Date.now()
        });
      }
    } catch {
    } finally {
      batchRunning = false;
    }
  }
  setTimeout(() => batchClassifyUnclassified(), 5e3);
  setInterval(() => batchClassifyUnclassified(), 45e3);
})();
