import {
  getPresence,
  getAllTabEvents,
  getRecentTabEvents,
  getAllClassifications,
} from "./storage";
import { categorizeDomain } from "./scoring";

type InsightBucket = "beneficial" | "distraction" | "unclear";

interface DomainAggregate {
  domain: string;
  visits: number;
  totalMs: number;
  category: string;
  bucketMs: Record<InsightBucket, number>;
}

interface TimeInsights {
  totalMs: number;
  beneficialMs: number;
  distractionMs: number;
  unclearMs: number;
  domains: DomainAggregate[];
}

// ── Summary cards ──────────────────────────────────────

function scoreTier(score: number): string {
  if (score >= 90) return "Founder Mode";
  if (score >= 75) return "Deep Work";
  if (score >= 60) return "Cruising";
  if (score >= 40) return "Drifting";
  return "Distracted";
}

async function renderCards(): Promise<void> {
  const presence = await getPresence();
  const recentTabs = await getRecentTabEvents();
  const classifications = await getAllClassifications();

  document.getElementById("dash-state")!.textContent = presence?.state ?? "—";
  document.getElementById("dash-score")!.textContent = presence ? String(presence.score) : "—";
  document.getElementById("dash-score-tier")!.textContent = presence ? scoreTier(presence.score) : "—";
  document.getElementById("dash-switches")!.textContent = String(recentTabs.length);
  document.getElementById("dash-classifications")!.textContent = String(classifications.length);
}

async function renderInsights(): Promise<void> {
  const [events, classifications] = await Promise.all([
    getAllTabEvents(),
    getAllClassifications(),
  ]);
  const insights = computeInsights(events, classifications);

  document.getElementById("insight-beneficial")!.textContent = formatDuration(insights.beneficialMs);
  document.getElementById("insight-distracting")!.textContent = formatDuration(insights.distractionMs);

  const beneficialShare = insights.totalMs > 0 ? Math.round((insights.beneficialMs / insights.totalMs) * 100) : 0;
  const distractionShare = insights.totalMs > 0 ? Math.round((insights.distractionMs / insights.totalMs) * 100) : 0;

  document.getElementById("insight-beneficial-note")!.textContent = `${beneficialShare}% of tracked time`;
  document.getElementById("insight-distracting-note")!.textContent = `${distractionShare}% of tracked time`;

  setBarWidth("bar-beneficial", insights.beneficialMs, insights.totalMs);
  setBarWidth("bar-distraction", insights.distractionMs, insights.totalMs);
  setBarWidth("bar-unclear", insights.unclearMs, insights.totalMs);

  document.getElementById("legend-beneficial")!.textContent = formatDuration(insights.beneficialMs);
  document.getElementById("legend-distraction")!.textContent = formatDuration(insights.distractionMs);
  document.getElementById("legend-unclear")!.textContent = formatDuration(insights.unclearMs);
}

// ── Top domains table ──────────────────────────────────

async function renderDomains(): Promise<void> {
  const [events, classifications] = await Promise.all([
    getAllTabEvents(),
    getAllClassifications(),
  ]);
  const insights = computeInsights(events, classifications);
  const sorted = insights.domains.slice(0, 15);

  const tbody = document.querySelector("#domain-table tbody")!;
  tbody.innerHTML = "";

  for (const item of sorted) {
    const row = document.createElement("tr");
    row.innerHTML = `<td>${escapeHtml(item.domain)}</td><td>${item.visits}</td><td>${formatDuration(item.totalMs)}</td><td>${item.category}</td>`;
    tbody.appendChild(row);
  }
}

// ── Timeline ───────────────────────────────────────────

async function renderTimeline(): Promise<void> {
  const events = await getAllTabEvents();
  const recent = events.slice(-50).reverse();

  const container = document.getElementById("timeline")!;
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

// ── AI classifications ─────────────────────────────────

async function renderClassifications(): Promise<void> {
  const all = await getAllClassifications();
  const recent = all.slice(-20).reverse();

  const container = document.getElementById("classifications-list")!;
  container.innerHTML = "";

  for (const c of recent) {
    const div = document.createElement("div");
    div.className = "class-item";
    div.innerHTML = `
      <span class="ci-domain">${escapeHtml(c.url)}</span>
      <span class="ci-cat ${c.category}">${c.category}</span>
      <span> · score ${c.productivity_score} · confidence ${c.confidence}</span>
      <div class="ci-reason">${escapeHtml(c.reason)}</div>
    `;
    container.appendChild(div);
  }

  if (recent.length === 0) {
    container.innerHTML = '<div style="color:#6b7280;font-size:12px;">No AI classifications yet. Stay on any normal website for 30+ seconds to trigger classification.</div>';
  }
}

// ── Helpers ────────────────────────────────────────────

function escapeHtml(s: string): string {
  const div = document.createElement("div");
  div.appendChild(document.createTextNode(s));
  return div.innerHTML;
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) {
    return `${minutes}m`;
  }

  return `${hours}h ${minutes}m`;
}

function setBarWidth(elementId: string, value: number, total: number): void {
  const el = document.getElementById(elementId)!;
  const percent = total > 0 ? (value / total) * 100 : 0;
  el.style.width = `${percent}%`;
}

function computeInsights(
  events: Array<{ ts: number; domain: string; url: string; title: string }>,
  classifications: Array<{ url: string; category: string; confidence: number; ts: number }>,
): TimeInsights {
  const sortedEvents = [...events].sort((a, b) => a.ts - b.ts);
  const latestClassificationByUrl = new Map<string, { category: string; confidence: number; ts: number }>();

  for (const classification of classifications) {
    const existing = latestClassificationByUrl.get(classification.url);
    if (!existing || classification.ts > existing.ts) {
      latestClassificationByUrl.set(classification.url, classification);
    }
  }

  const domainMap = new Map<string, DomainAggregate>();
  const totals: Record<InsightBucket, number> = {
    beneficial: 0,
    distraction: 0,
    unclear: 0,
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
      const bucketMs: Record<InsightBucket, number> = { beneficial: 0, distraction: 0, unclear: 0 };
      bucketMs[bucket] = durationMs;
      domainMap.set(event.domain, {
        domain: event.domain,
        visits: 1,
        totalMs: durationMs,
        category: bucket,
        bucketMs,
      });
    }
  }

  // Compute dominant category per domain
  for (const agg of domainMap.values()) {
    let maxMs = 0;
    let dominant: InsightBucket = "unclear";
    for (const [b, ms] of Object.entries(agg.bucketMs) as [InsightBucket, number][]) {
      if (ms > maxMs) { maxMs = ms; dominant = b; }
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
    domains,
  };
}

function classifyInsightBucket(
  domain: string,
  url: string,
  classifications: Map<string, { category: string; confidence: number }>,
): InsightBucket {
  // Always prefer per-URL GPT classification first
  const classification = classifications.get(url);
  if (classification && classification.confidence >= 0.4) {
    if (classification.category === "productive") return "beneficial";
    if (classification.category === "distraction") return "distraction";
    return "unclear";
  }

  // Fall back to hardcoded domain rules
  const category = categorizeDomain(domain);
  if (category === "productive") return "beneficial";
  if (category === "distraction") return "distraction";
  return "unclear";
}

// ── Init ───────────────────────────────────────────────

let helpInitialized = false;

function initHelp(): void {
  if (helpInitialized) return;

  const btn = document.getElementById("help-toggle") as HTMLButtonElement | null;
  const content = document.getElementById("help-content");
  const backdrop = document.getElementById("help-backdrop");
  if (!btn || !content || !backdrop) return;

  const setOpen = (open: boolean): void => {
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

async function init(): Promise<void> {
  initHelp();
  await Promise.all([
    renderCards(),
    renderInsights(),
    renderDomains(),
    renderTimeline(),
    renderClassifications(),
  ]);
}

init();

// Auto-refresh
setInterval(init, 10_000);
