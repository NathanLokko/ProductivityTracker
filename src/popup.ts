import { getAiStatus, getPresence, type PresenceState, type AiStatus } from "./storage";

const CIRCUMFERENCE = 2 * Math.PI * 34; // matches r=34 in SVG

function scoreTier(score: number): { label: string; color: string } {
  if (score >= 90) return { label: "Founder Mode", color: "#157a6e" };
  if (score >= 75) return { label: "Deep Work", color: "#2d8a6e" };
  if (score >= 60) return { label: "Cruising", color: "#d7a84b" };
  if (score >= 40) return { label: "Drifting", color: "#c97a3a" };
  return { label: "Distracted", color: "#dc6d4b" };
}

function render(p: PresenceState | null, aiStatus: AiStatus | null): void {
  const badge = document.getElementById("state-badge")!;
  const ring = document.getElementById("ring-fill")! as unknown as SVGCircleElement;
  const scoreEl = document.getElementById("score-value")!;
  const tierEl = document.getElementById("score-tier")!;
  const domainEl = document.getElementById("detail-domain")!;
  const titleEl = document.getElementById("detail-title")!;
  const idleEl = document.getElementById("detail-idle")!;
  const aiEl = document.getElementById("detail-ai")!;
  const reasonEl = document.getElementById("detail-reason")!;

  if (!p) {
    badge.textContent = "No Data";
    badge.className = "badge unclear";
    scoreEl.textContent = "--";
    tierEl.textContent = "—";
    return;
  }

  // Badge
  badge.textContent = p.state;
  badge.className = `badge ${p.state.toLowerCase()}`;

  // Score ring
  const offset = CIRCUMFERENCE - (p.score / 100) * CIRCUMFERENCE;
  ring.style.strokeDashoffset = String(offset);

  const tier = scoreTier(p.score);
  ring.style.stroke = tier.color;
  tierEl.textContent = tier.label;
  tierEl.style.color = tier.color;

  scoreEl.textContent = String(p.score);

  // Details
  domainEl.textContent = p.currentDomain || "—";
  titleEl.textContent = p.currentTitle || "—";
  titleEl.title = p.currentTitle || "";
  idleEl.textContent = p.idleState;
  aiEl.textContent = aiStatus ? `${aiStatus.state} — ${aiStatus.message}` : "unknown";
  aiEl.title = aiStatus?.message ?? "";
  reasonEl.textContent = p.reason || "—";
}

async function load(): Promise<void> {
  const [presence, aiStatus] = await Promise.all([getPresence(), getAiStatus()]);
  render(presence, aiStatus);
}

load();

// Refresh every 5 seconds while popup is open
setInterval(load, 5000);
