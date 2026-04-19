// ── Types ──────────────────────────────────────────────

export interface TabEvent {
  ts: number;
  type: "tab_active";
  tabId: number;
  url: string;
  domain: string;
  title: string;
}

export interface ActivitySample {
  ts: number;
  tabId: number;
  mouseMoves: number;
  clicks: number;
  scrolls: number;
  keydowns: number;
}

export interface PageContext {
  tabId: number;
  url: string;
  title: string;
  h1: string;
  snippet: string;
  ts: number;
}

export interface Classification {
  url: string;
  titleHash: string;
  category: "productive" | "distraction" | "unclear";
  educational: boolean;
  productivity_score: number;
  confidence: number;
  reason: string;
  ts: number;
}

export interface PresenceState {
  currentUrl: string;
  currentDomain: string;
  currentTitle: string;
  state: "Productive" | "Distracted" | "Idle" | "Unclear";
  score: number;
  reason: string;
  idleState: chrome.idle.IdleState;
  lastUpdated: number;
}

export interface AiStatus {
  state: "idle" | "cached" | "ready" | "offline" | "error" | "disabled";
  message: string;
  lastUpdated: number;
}

// ── Helpers ────────────────────────────────────────────

function domainFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// ── Storage wrapper ────────────────────────────────────

const KEYS = {
  TAB_EVENTS: "tab_events",
  ACTIVITY: "activity_samples",
  PAGE_CTX: "page_contexts",
  CLASSIFICATIONS: "classifications",
  PRESENCE: "presence_state",
  AI_STATUS: "ai_status",
} as const;

async function getArray<T>(key: string): Promise<T[]> {
  const result = await chrome.storage.local.get(key);
  return (result[key] ?? []) as T[];
}

async function pushItem<T>(key: string, item: T, maxItems = 2000): Promise<void> {
  const arr = await getArray<T>(key);
  arr.push(item);
  // Trim oldest to stay under limit
  const trimmed = arr.length > maxItems ? arr.slice(arr.length - maxItems) : arr;
  await chrome.storage.local.set({ [key]: trimmed });
}

// ── Public API ─────────────────────────────────────────

export async function saveTabSwitch(tabId: number, url: string, title: string): Promise<void> {
  const event: TabEvent = {
    ts: Date.now(),
    type: "tab_active",
    tabId,
    url,
    domain: domainFromUrl(url),
    title: title ?? "",
  };
  await pushItem(KEYS.TAB_EVENTS, event);
}

export async function saveActivitySample(tabId: number, msg: {
  ts: number;
  mouseMoves: number;
  clicks: number;
  scrolls: number;
  keydowns: number;
}): Promise<void> {
  const sample: ActivitySample = { tabId, ...msg };
  await pushItem(KEYS.ACTIVITY, sample);
}

export async function savePageContext(tabId: number, msg: {
  url: string;
  title: string;
  h1: string;
  snippet: string;
}): Promise<void> {
  const ctx: PageContext = { tabId, ts: Date.now(), ...msg };
  await pushItem(KEYS.PAGE_CTX, ctx);
}

export async function saveClassification(c: Classification): Promise<void> {
  await pushItem(KEYS.CLASSIFICATIONS, c, 500);
}

export async function getClassification(url: string, titleHash: string): Promise<Classification | undefined> {
  const all = await getArray<Classification>(KEYS.CLASSIFICATIONS);
  // Find a recent classification for same URL+title (within 1 hour)
  const oneHour = 60 * 60 * 1000;
  return all.find(
    (c) => c.url === url && c.titleHash === titleHash && Date.now() - c.ts < oneHour
  );
}

export async function hasClassificationForUrl(url: string): Promise<boolean> {
  const all = await getArray<Classification>(KEYS.CLASSIFICATIONS);
  return all.some((c) => c.url === url);
}

export async function setPresence(state: PresenceState): Promise<void> {
  await chrome.storage.local.set({ [KEYS.PRESENCE]: state });
}

export async function getPresence(): Promise<PresenceState | null> {
  const result = await chrome.storage.local.get(KEYS.PRESENCE);
  return (result[KEYS.PRESENCE] as PresenceState) ?? null;
}

export async function setAiStatus(status: AiStatus): Promise<void> {
  await chrome.storage.local.set({ [KEYS.AI_STATUS]: status });
}

export async function getAiStatus(): Promise<AiStatus | null> {
  const result = await chrome.storage.local.get(KEYS.AI_STATUS);
  return (result[KEYS.AI_STATUS] as AiStatus) ?? null;
}

export async function getRecentTabEvents(windowMs = 5 * 60 * 1000): Promise<TabEvent[]> {
  const all = await getArray<TabEvent>(KEYS.TAB_EVENTS);
  const cutoff = Date.now() - windowMs;
  return all.filter((e) => e.ts >= cutoff);
}

export async function getRecentActivity(windowMs = 5 * 60 * 1000): Promise<ActivitySample[]> {
  const all = await getArray<ActivitySample>(KEYS.ACTIVITY);
  const cutoff = Date.now() - windowMs;
  return all.filter((s) => s.ts >= cutoff);
}

export async function getLatestPageContext(tabId: number): Promise<PageContext | undefined> {
  const all = await getArray<PageContext>(KEYS.PAGE_CTX);
  return [...all].reverse().find((p) => p.tabId === tabId);
}

export async function getAllTabEvents(): Promise<TabEvent[]> {
  return getArray<TabEvent>(KEYS.TAB_EVENTS);
}

export async function getAllActivity(): Promise<ActivitySample[]> {
  return getArray<ActivitySample>(KEYS.ACTIVITY);
}

export async function getAllClassifications(): Promise<Classification[]> {
  return getArray<Classification>(KEYS.CLASSIFICATIONS);
}
