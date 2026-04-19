"use strict";
(() => {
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
  async function getPresence() {
    const result = await chrome.storage.local.get(KEYS.PRESENCE);
    return result[KEYS.PRESENCE] ?? null;
  }
  async function getRecentTabEvents(windowMs = 5 * 60 * 1e3) {
    const all = await getArray(KEYS.TAB_EVENTS);
    const cutoff = Date.now() - windowMs;
    return all.filter((e) => e.ts >= cutoff);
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

  // src/dashboard.ts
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
  async function renderCards() {
    const presence = await getPresence();
    const recentTabs = await getRecentTabEvents();
    const classifications = await getAllClassifications();
    document.getElementById("dash-state").textContent = presence?.state ?? "\u2014";
    document.getElementById("dash-score").textContent = presence ? String(presence.score) : "\u2014";
    document.getElementById("dash-score-tier").textContent = presence ? scoreTier(presence.score) : "\u2014";
    document.getElementById("dash-switches").textContent = String(recentTabs.length);
    document.getElementById("dash-classifications").textContent = String(classifications.length);
  }
  async function renderInsights() {
    const [events, classifications] = await Promise.all([
      getAllTabEvents(),
      getAllClassifications()
    ]);
    const insights = computeInsights(events, classifications);
    document.getElementById("insight-beneficial").textContent = formatDuration(insights.beneficialMs);
    document.getElementById("insight-distracting").textContent = formatDuration(insights.distractionMs);
    const beneficialShare = insights.totalMs > 0 ? Math.round(insights.beneficialMs / insights.totalMs * 100) : 0;
    const distractionShare = insights.totalMs > 0 ? Math.round(insights.distractionMs / insights.totalMs * 100) : 0;
    document.getElementById("insight-beneficial-note").textContent = `${beneficialShare}% of tracked time`;
    document.getElementById("insight-distracting-note").textContent = `${distractionShare}% of tracked time`;
    setBarWidth("bar-beneficial", insights.beneficialMs, insights.totalMs);
    setBarWidth("bar-distraction", insights.distractionMs, insights.totalMs);
    setBarWidth("bar-unclear", insights.unclearMs, insights.totalMs);
    document.getElementById("legend-beneficial").textContent = formatDuration(insights.beneficialMs);
    document.getElementById("legend-distraction").textContent = formatDuration(insights.distractionMs);
    document.getElementById("legend-unclear").textContent = formatDuration(insights.unclearMs);
  }
  async function renderDomains() {
    const [events, classifications] = await Promise.all([
      getAllTabEvents(),
      getAllClassifications()
    ]);
    const insights = computeInsights(events, classifications);
    const sorted = insights.domains.slice(0, 15);
    const tbody = document.querySelector("#domain-table tbody");
    tbody.innerHTML = "";
    for (const item of sorted) {
      const row = document.createElement("tr");
      row.innerHTML = `<td>${escapeHtml(item.domain)}</td><td>${item.visits}</td><td>${formatDuration(item.totalMs)}</td><td>${item.category}</td>`;
      tbody.appendChild(row);
    }
  }
  async function renderTimeline() {
    const events = await getAllTabEvents();
    const recent = events.slice(-50).reverse();
    const container = document.getElementById("timeline");
    container.innerHTML = "";
    for (const e of recent) {
      const time = new Date(e.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const div = document.createElement("div");
      div.className = "tl-item";
      div.innerHTML = `
      <span class="tl-time">${time}</span>
      <span class="tl-domain">${escapeHtml(e.domain)}</span>
      <span class="tl-title">${escapeHtml(e.title)}</span>
    `;
      container.appendChild(div);
    }
  }
  async function renderClassifications() {
    const all = await getAllClassifications();
    const recent = all.slice(-20).reverse();
    const container = document.getElementById("classifications-list");
    container.innerHTML = "";
    for (const c of recent) {
      const div = document.createElement("div");
      div.className = "class-item";
      div.innerHTML = `
      <span class="ci-domain">${escapeHtml(c.url)}</span>
      <span class="ci-cat ${c.category}">${c.category}</span>
      <span> \xB7 score ${c.productivity_score} \xB7 confidence ${c.confidence}</span>
      <div class="ci-reason">${escapeHtml(c.reason)}</div>
    `;
      container.appendChild(div);
    }
    if (recent.length === 0) {
      container.innerHTML = '<div style="color:#6b7280;font-size:12px;">No AI classifications yet. Stay on any normal website for 30+ seconds to trigger classification.</div>';
    }
  }
  function escapeHtml(s) {
    const div = document.createElement("div");
    div.appendChild(document.createTextNode(s));
    return div.innerHTML;
  }
  function formatDuration(ms) {
    const totalMinutes = Math.round(ms / 6e4);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours === 0) {
      return `${minutes}m`;
    }
    return `${hours}h ${minutes}m`;
  }
  function setBarWidth(elementId, value, total) {
    const el = document.getElementById(elementId);
    const percent = total > 0 ? value / total * 100 : 0;
    el.style.width = `${percent}%`;
  }
  function computeInsights(events, classifications) {
    const sortedEvents = [...events].sort((a, b) => a.ts - b.ts);
    const latestClassificationByUrl = /* @__PURE__ */ new Map();
    for (const classification of classifications) {
      const existing = latestClassificationByUrl.get(classification.url);
      if (!existing || classification.ts > existing.ts) {
        latestClassificationByUrl.set(classification.url, classification);
      }
    }
    const domainMap = /* @__PURE__ */ new Map();
    const totals = {
      beneficial: 0,
      distraction: 0,
      unclear: 0
    };
    for (let index = 0; index < sortedEvents.length; index++) {
      const event = sortedEvents[index];
      const nextTs = sortedEvents[index + 1]?.ts ?? Date.now();
      const durationMs = Math.max(0, nextTs - event.ts);
      if (durationMs === 0) {
        continue;
      }
      const bucket = classifyInsightBucket(event.domain, event.url, latestClassificationByUrl);
      totals[bucket] += durationMs;
      const existing = domainMap.get(event.domain);
      if (existing) {
        existing.visits += 1;
        existing.totalMs += durationMs;
        existing.bucketMs[bucket] += durationMs;
      } else {
        const bucketMs = { beneficial: 0, distraction: 0, unclear: 0 };
        bucketMs[bucket] = durationMs;
        domainMap.set(event.domain, {
          domain: event.domain,
          visits: 1,
          totalMs: durationMs,
          category: bucket,
          bucketMs
        });
      }
    }
    for (const agg of domainMap.values()) {
      let maxMs = 0;
      let dominant = "unclear";
      for (const [b, ms] of Object.entries(agg.bucketMs)) {
        if (ms > maxMs) {
          maxMs = ms;
          dominant = b;
        }
      }
      agg.category = dominant;
    }
    const domains = [...domainMap.values()].sort((a, b) => b.totalMs - a.totalMs);
    const totalMs = totals.beneficial + totals.distraction + totals.unclear;
    return {
      totalMs,
      beneficialMs: totals.beneficial,
      distractionMs: totals.distraction,
      unclearMs: totals.unclear,
      domains
    };
  }
  function classifyInsightBucket(domain, url, classifications) {
    const classification = classifications.get(url);
    if (classification && classification.confidence >= 0.4) {
      if (classification.category === "productive")
        return "beneficial";
      if (classification.category === "distraction")
        return "distraction";
      return "unclear";
    }
    const category = categorizeDomain(domain);
    if (category === "productive")
      return "beneficial";
    if (category === "distraction")
      return "distraction";
    return "unclear";
  }
  var helpInitialized = false;
  function initHelp() {
    if (helpInitialized)
      return;
    const btn = document.getElementById("help-toggle");
    const content = document.getElementById("help-content");
    const backdrop = document.getElementById("help-backdrop");
    if (!btn || !content || !backdrop)
      return;
    const setOpen = (open) => {
      document.body.classList.toggle("help-open", open);
      btn.setAttribute("aria-expanded", String(open));
      content.setAttribute("aria-hidden", String(!open));
    };
    btn.addEventListener("click", () => {
      const open = btn.getAttribute("aria-expanded") !== "true";
      setOpen(open);
    });
    backdrop.addEventListener("click", () => setOpen(false));
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    });
    helpInitialized = true;
  }
  async function init() {
    initHelp();
    await Promise.all([
      renderCards(),
      renderInsights(),
      renderDomains(),
      renderTimeline(),
      renderClassifications()
    ]);
  }
  init();
  setInterval(init, 1e4);
})();
