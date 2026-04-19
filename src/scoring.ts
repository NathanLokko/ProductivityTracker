import type { TabEvent, ActivitySample, Classification } from "./storage";

// ── Domain rules ───────────────────────────────────────
// Uses endsWith matching so subdomains like platform.openai.com match openai.com

const PRODUCTIVE_DOMAINS = [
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
  "openai.com",       // includes platform.openai.com, chatgpt uses its own domain
  "chatgpt.com",
  "claude.ai",
  "google.com",       // includes docs, search, etc.
  "microsoft.com",    // includes teams, office, etc.
  "trello.com",
  "asana.com",
  "confluence.atlassian.net",
  "leetcode.com",
  "hackerrank.com",
  "coursera.org",
  "udemy.com",
  "edx.org",
  "khanacademy.org",
];

const DISTRACTION_DOMAINS = [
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
  "snapchat.com",
];

export type DomainCategory = "productive" | "distraction" | "unclear";

function matchesDomainList(domain: string, list: string[]): boolean {
  return list.some((d) => domain === d || domain.endsWith("." + d));
}

export function categorizeDomain(domain: string): DomainCategory {
  // Filter out internal chrome pages
  if (isInternalPage(domain)) return "unclear";
  if (matchesDomainList(domain, PRODUCTIVE_DOMAINS)) return "productive";
  if (matchesDomainList(domain, DISTRACTION_DOMAINS)) return "distraction";
  return "unclear";
}

export function isInternalPage(domain: string): boolean {
  if (!domain) return true;
  if (domain === "newtab" || domain === "extensions") return true;
  // Chrome extension IDs are 32-char lowercase alpha strings
  if (/^[a-z]{32}$/.test(domain)) return true;
  if (domain.startsWith("chrome") || domain.startsWith("about")) return true;
  return false;
}

// ── Score computation ──────────────────────────────────

export interface ScoreInput {
  domain: string;
  uninterruptedSeconds: number;
  tabSwitchesLast5Min: number;
  idleSecondsLast5Min: number;
  typingBurstsLast5Min: number;
  classification?: Classification | null;
}

export interface ScoreResult {
  score: number;
  state: "Productive" | "Distracted" | "Idle" | "Unclear";
  reason: string;
}

export function computeScore(input: ScoreInput): ScoreResult {
  const cat = categorizeDomain(input.domain);

  // Start at a neutral baseline
  let score = 50;

  // ── Domain is the strongest signal ───────────────────
  if (cat === "productive") score += 20;
  else if (cat === "distraction") score -= 20;

  // ── AI classification blends in when confident ───────
  if (input.classification && input.classification.confidence >= 0.4) {
    const aiScore = input.classification.productivity_score;
    // Weight: 40% rules, 60% AI when available
    score = score * 0.4 + aiScore * 0.6;
  }

  // ── Time on task bonus (sustained focus = good, max +12) ──
  const uninterruptedMin = input.uninterruptedSeconds / 60;
  score += Math.min(uninterruptedMin * 1.2, 12);

  // ── Tab switching penalty (capped at -10) ────────────
  // Only penalize beyond 3 switches — some switching is normal
  const excessSwitches = Math.max(0, input.tabSwitchesLast5Min - 3);
  score -= Math.min(excessSwitches * 2, 10);

  // ── Idle penalty (gentle, max -8) ────────────────────
  score -= Math.min(input.idleSecondsLast5Min / 40, 8);

  // ── Typing bonus (active work signal, max +6) ────────
  score += Math.min(input.typingBurstsLast5Min * 1.5, 6);

  // Clamp to 0–100
  score = Math.max(0, Math.min(100, Math.round(score)));

  // ── Derive state from score ──────────────────────────
  let state: ScoreResult["state"];
  let reason: string;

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

  // Override with AI reason if confident
  if (input.classification && input.classification.confidence >= 0.5) {
    reason = input.classification.reason;
    const aiCat = input.classification.category;
    if (aiCat === "productive" && score >= 45) state = "Productive";
    if (aiCat === "distraction" && score < 60) state = "Distracted";
  }

  return { score, state, reason };
}

// ── Helpers for computing inputs from raw data ─────────

export function countTabSwitches(events: TabEvent[], windowMs = 5 * 60 * 1000): number {
  const cutoff = Date.now() - windowMs;
  return events.filter((e) => e.ts >= cutoff && !isInternalPage(e.domain)).length;
}

export function computeUninterruptedSeconds(events: TabEvent[], currentTabId: number): number {
  const sorted = [...events].sort((a, b) => b.ts - a.ts);
  for (const e of sorted) {
    if (e.tabId === currentTabId) {
      return (Date.now() - e.ts) / 1000;
    }
  }
  return 0;
}

export function countTypingBursts(samples: ActivitySample[], windowMs = 5 * 60 * 1000): number {
  const cutoff = Date.now() - windowMs;
  const recent = samples.filter((s) => s.ts >= cutoff);
  return recent.filter((s) => s.keydowns >= 10).length;
}
