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
  async function getPresence() {
    const result = await chrome.storage.local.get(KEYS.PRESENCE);
    return result[KEYS.PRESENCE] ?? null;
  }
  async function getAiStatus() {
    const result = await chrome.storage.local.get(KEYS.AI_STATUS);
    return result[KEYS.AI_STATUS] ?? null;
  }

  // src/popup.ts
  var CIRCUMFERENCE = 2 * Math.PI * 34;
  function scoreTier(score) {
    if (score >= 90)
      return { label: "Founder Mode", color: "#157a6e" };
    if (score >= 75)
      return { label: "Deep Work", color: "#2d8a6e" };
    if (score >= 60)
      return { label: "Cruising", color: "#d7a84b" };
    if (score >= 40)
      return { label: "Drifting", color: "#c97a3a" };
    return { label: "Distracted", color: "#dc6d4b" };
  }
  function render(p, aiStatus) {
    const badge = document.getElementById("state-badge");
    const ring = document.getElementById("ring-fill");
    const scoreEl = document.getElementById("score-value");
    const tierEl = document.getElementById("score-tier");
    const domainEl = document.getElementById("detail-domain");
    const titleEl = document.getElementById("detail-title");
    const idleEl = document.getElementById("detail-idle");
    const aiEl = document.getElementById("detail-ai");
    const reasonEl = document.getElementById("detail-reason");
    if (!p) {
      badge.textContent = "No Data";
      badge.className = "badge unclear";
      scoreEl.textContent = "--";
      tierEl.textContent = "\u2014";
      return;
    }
    badge.textContent = p.state;
    badge.className = `badge ${p.state.toLowerCase()}`;
    const offset = CIRCUMFERENCE - p.score / 100 * CIRCUMFERENCE;
    ring.style.strokeDashoffset = String(offset);
    const tier = scoreTier(p.score);
    ring.style.stroke = tier.color;
    tierEl.textContent = tier.label;
    tierEl.style.color = tier.color;
    scoreEl.textContent = String(p.score);
    domainEl.textContent = p.currentDomain || "\u2014";
    titleEl.textContent = p.currentTitle || "\u2014";
    titleEl.title = p.currentTitle || "";
    idleEl.textContent = p.idleState;
    aiEl.textContent = aiStatus ? `${aiStatus.state} \u2014 ${aiStatus.message}` : "unknown";
    aiEl.title = aiStatus?.message ?? "";
    reasonEl.textContent = p.reason || "\u2014";
  }
  async function load() {
    const [presence, aiStatus] = await Promise.all([getPresence(), getAiStatus()]);
    render(presence, aiStatus);
  }
  load();
  setInterval(load, 5e3);
})();
