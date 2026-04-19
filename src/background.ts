import {
  saveTabSwitch,
  saveActivitySample,
  savePageContext,
  setPresence,
  getRecentTabEvents,
  getRecentActivity,
  getLatestPageContext,
  getClassification,
  getAllTabEvents,
  hasClassificationForUrl,
  setAiStatus,
  type PresenceState,
} from "./storage";
import {
  computeScore,
  countTabSwitches,
  computeUninterruptedSeconds,
  countTypingBursts,
  isInternalPage,
  categorizeDomain,
} from "./scoring";
import { maybeClassify, classifyUrl } from "./classify";
import { saveScoreSample } from "./history";

// ── State ──────────────────────────────────────────────

let currentTabId: number | null = null;
let currentIdleState: chrome.idle.IdleState = "active";
let lastSampleTs = 0;

// ── Tab tracking ───────────────────────────────────────

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url) return;
    const domain = domainFromUrl(tab.url);
    if (isInternalPage(domain)) return;
    currentTabId = tabId;
    await saveTabSwitch(tabId, tab.url, tab.title ?? "");
    await updatePresence(tabId, tab.url, tab.title ?? "");
  } catch {
    // Tab may have been closed
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.url && tabId === currentTabId && tab.url) {
    const domain = domainFromUrl(tab.url);
    if (isInternalPage(domain)) return;
    await saveTabSwitch(tabId, tab.url, tab.title ?? "");
    await updatePresence(tabId, tab.url, tab.title ?? "");
  }
});

// ── Idle detection ─────────────────────────────────────

chrome.idle.setDetectionInterval(60); // 60 seconds

chrome.idle.onStateChanged.addListener((newState) => {
  currentIdleState = newState;
  if (currentTabId !== null) {
    refreshPresence();
  }
});

// ── Message handling (from content script) ─────────────

chrome.runtime.onMessage.addListener((msg, sender, _sendResponse) => {
  const tabId = sender.tab?.id;

  if (msg.type === "close_current_tab" && tabId) {
    chrome.tabs.remove(tabId);
    return;
  }

  if (!tabId) return;

  if (msg.type === "activity_sample") {
    saveActivitySample(tabId, {
      ts: msg.ts,
      mouseMoves: msg.mouseMoves,
      clicks: msg.clicks,
      scrolls: msg.scrolls,
      keydowns: msg.keydowns,
    });
  }

  if (msg.type === "page_context") {
    savePageContext(tabId, {
      url: msg.url,
      title: msg.title,
      h1: msg.h1,
      snippet: msg.snippet,
    });
  }

  // Respond to popup requests
  if (msg.type === "get_presence") {
    import("./storage").then((s) =>
      s.getPresence().then((p) => _sendResponse(p))
    );
    return true; // async response
  }
});

// ── Presence update logic ──────────────────────────────

async function updatePresence(tabId: number, url: string, title: string): Promise<void> {
  const domain = domainFromUrl(url);

  const [recentTabs, recentActivity, pageCtx] = await Promise.all([
    getRecentTabEvents(),
    getRecentActivity(),
    getLatestPageContext(tabId),
  ]);

  const tabSwitches = countTabSwitches(recentTabs);
  const uninterruptedSec = computeUninterruptedSeconds(recentTabs, tabId);
  const typingBursts = countTypingBursts(recentActivity);
  const idleSec = currentIdleState !== "active" ? 300 : 0;

  // Sum recent scroll/click counts for classification
  const recentScrolls = recentActivity.reduce((s, a) => s + a.scrolls, 0);
  const recentClicks = recentActivity.reduce((s, a) => s + a.clicks, 0);

  // Attempt AI classification for ambiguous domains
  const classification = await maybeClassify({
    url,
    domain,
    title,
    snippet: pageCtx?.snippet ?? "",
    activeSeconds: uninterruptedSec,
    tabSwitches5m: tabSwitches,
    scrolls5m: recentScrolls,
    clicks5m: recentClicks,
  });

  const result = computeScore({
    domain,
    uninterruptedSeconds: uninterruptedSec,
    tabSwitchesLast5Min: tabSwitches,
    idleSecondsLast5Min: idleSec,
    typingBurstsLast5Min: typingBursts,
    classification,
  });

  const presence: PresenceState = {
    currentUrl: url,
    currentDomain: domain,
    currentTitle: title,
    state: result.state,
    score: result.score,
    reason: result.reason,
    idleState: currentIdleState,
    lastUpdated: Date.now(),
  };

  await setPresence(presence);

  // Save score snapshot for analytics (throttled to once per 25s)
  if (Date.now() - lastSampleTs >= 25_000) {
    lastSampleTs = Date.now();
    saveScoreSample({
      ts: Date.now(),
      score: result.score,
      state: result.state,
      domain,
      title,
    }).catch(() => {});
  }

  // Send distraction warning to the content script if applicable
  if (result.state === "Distracted" && tabId) {
    try {
      chrome.tabs.sendMessage(tabId, { type: "distraction_warning" });
    } catch {
      // Tab might not have content script
    }
  }
}

async function refreshPresence(): Promise<void> {
  if (currentTabId === null) return;
  try {
    const tab = await chrome.tabs.get(currentTabId);
    if (tab.url) {
      await updatePresence(currentTabId, tab.url, tab.title ?? "");
    }
  } catch {
    // Tab gone
  }
}

function domainFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// ── Periodic refresh ───────────────────────────────────

// Refresh presence every 30 seconds so the popup shows up-to-date data
setInterval(() => refreshPresence(), 30_000);

// ── Batch classifier ──────────────────────────────────
// Every 45 seconds, scan tab history for unclassified URLs
// and send them to GPT one by one. This fills in pages the
// user visited before the backend was running, or tabs that
// were open for less than the dwell threshold.

let batchRunning = false;

async function batchClassifyUnclassified(): Promise<void> {
  if (batchRunning) return;
  batchRunning = true;

  try {
    const events = await getAllTabEvents();

    // Deduplicate by URL, keeping the title from the most recent event
    const urlMap = new Map<string, { domain: string; title: string; snippet: string }>();
    for (const e of events) {
      if (!e.url.startsWith("http")) continue;
      // Always overwrite with the latest title
      urlMap.set(e.url, { domain: e.domain, title: e.title, snippet: "" });
    }

    let classified = 0;
    const MAX_PER_RUN = 5; // limit to avoid hammering GPT

    for (const [url, info] of urlMap) {
      if (classified >= MAX_PER_RUN) break;

      const alreadyDone = await hasClassificationForUrl(url);
      if (alreadyDone) continue;

      await setAiStatus({
        state: "ready",
        message: `Batch classifying ${info.domain}…`,
        lastUpdated: Date.now(),
      });

      await classifyUrl(url, info.domain, info.title, info.snippet);
      classified++;
    }

    if (classified > 0) {
      await setAiStatus({
        state: "ready",
        message: `Batch classified ${classified} page(s).`,
        lastUpdated: Date.now(),
      });
    }
  } catch {
    // Silently skip batch errors
  } finally {
    batchRunning = false;
  }
}

// Run immediately on startup, then every 45 seconds
setTimeout(() => batchClassifyUnclassified(), 5_000);
setInterval(() => batchClassifyUnclassified(), 45_000);
