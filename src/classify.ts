import { saveClassification, getClassification, setAiStatus, type Classification } from "./storage";

// ── Configuration ──────────────────────────────────────

// Set this to your backend URL. If empty, GPT calls are skipped.
const BACKEND_URL = "http://localhost:3456/classify";

// Minimum seconds on page before requesting classification (live tab tracking)
const MIN_DWELL_SECONDS = 5;

// ── Hash helper ────────────────────────────────────────

function simpleHash(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  }
  return h.toString(36);
}

// ── Public API ─────────────────────────────────────────

export interface ClassifyInput {
  url: string;
  domain: string;
  title: string;
  channel?: string;
  snippet: string;
  activeSeconds: number;
  tabSwitches5m: number;
  scrolls5m: number;
  clicks5m: number;
}

export async function maybeClassify(input: ClassifyInput): Promise<Classification | null> {
  // Only classify normal web pages. Skip internal browser pages and extension URLs.
  if (!input.url.startsWith("http://") && !input.url.startsWith("https://")) {
    await setAiStatus({
      state: "idle",
      message: "AI skipped for non-web pages.",
      lastUpdated: Date.now(),
    });
    return null;
  }

  // Wait for user to dwell
  if (input.activeSeconds < MIN_DWELL_SECONDS) {
    await setAiStatus({
      state: "idle",
      message: `Waiting for ${MIN_DWELL_SECONDS}s dwell time before GPT analysis.`,
      lastUpdated: Date.now(),
    });
    return null;
  }

  // Check cache
  const titleHash = simpleHash(input.title + input.snippet.slice(0, 200));
  const cached = await getClassification(input.url, titleHash);
  if (cached) {
    await setAiStatus({
      state: "cached",
      message: `Using cached AI result for ${input.domain}.`,
      lastUpdated: Date.now(),
    });
    return cached;
  }

  // Skip if no backend configured
  if (!BACKEND_URL) {
    await setAiStatus({
      state: "disabled",
      message: "AI backend URL is not configured.",
      lastUpdated: Date.now(),
    });
    return null;
  }

  try {
    await setAiStatus({
      state: "ready",
      message: `Classifying ${input.domain}…`,
      lastUpdated: Date.now(),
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
        clicks5m: input.clicks5m,
      }),
    });

    if (!resp.ok) {
      await setAiStatus({
        state: "error",
        message: `AI backend returned HTTP ${resp.status}.`,
        lastUpdated: Date.now(),
      });
      return null;
    }

    const data = await resp.json();

    const classification: Classification = {
      url: input.url,
      titleHash,
      category: data.category ?? "unclear",
      educational: data.educational ?? false,
      productivity_score: data.productivity_score ?? 50,
      confidence: data.confidence ?? 0,
      reason: data.reason ?? "",
      ts: Date.now(),
    };

    await saveClassification(classification);
    await setAiStatus({
      state: "ready",
      message: `AI analyzed ${input.domain}.`,
      lastUpdated: Date.now(),
    });
    return classification;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown network error";
    await setAiStatus({
      state: "offline",
      message: `AI backend offline: ${message}`,
      lastUpdated: Date.now(),
    });
    return null;
  }
}

// ── Batch-friendly classifier ──────────────────────────
// Classifies a URL by domain + title + snippet, no dwell gate.
// Used by the background batch job to backfill unclassified pages.

export async function classifyUrl(url: string, domain: string, title: string, snippet: string): Promise<Classification | null> {
  if (!url.startsWith("http://") && !url.startsWith("https://")) return null;
  if (!BACKEND_URL) return null;
  if (!title && !snippet) return null; // nothing useful to classify

  const titleHash = simpleHash(title + snippet.slice(0, 200));
  const cached = await getClassification(url, titleHash);
  if (cached) return cached;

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
        clicks5m: 0,
      }),
    });

    if (!resp.ok) return null;

    const data = await resp.json();

    const classification: Classification = {
      url,
      titleHash,
      category: data.category ?? "unclear",
      educational: data.educational ?? false,
      productivity_score: data.productivity_score ?? 50,
      confidence: data.confidence ?? 0,
      reason: data.reason ?? "",
      ts: Date.now(),
    };

    await saveClassification(classification);
    return classification;
  } catch {
    return null;
  }
}
