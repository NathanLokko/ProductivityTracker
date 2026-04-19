// ── Content Script: runs inside every web page ─────────

// ── Distraction warning overlay ────────────────────────

const DISMISSED_KEY = "presence_dismissed_urls";
let overlayVisible = false;
let extensionContextActive = true;
let activityIntervalId: number | null = null;
let titleObserver: MutationObserver | null = null;

function invalidateExtensionContext(): void {
  extensionContextActive = false;
  removeOverlay();
  if (activityIntervalId !== null) {
    window.clearInterval(activityIntervalId);
    activityIntervalId = null;
  }
  titleObserver?.disconnect();
}

function safeSendMessage(message: unknown): boolean {
  if (!extensionContextActive) return false;

  try {
    chrome.runtime.sendMessage(message, () => {
      const error = chrome.runtime.lastError;
      if (error && /context invalidated/i.test(error.message)) {
        invalidateExtensionContext();
      }
    });
    return true;
  } catch (error) {
    if (error instanceof Error && /context invalidated/i.test(error.message)) {
      invalidateExtensionContext();
      return false;
    }

    throw error;
  }
}

function registerRuntimeListener(): void {
  if (!extensionContextActive) return;

  try {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.type === "distraction_warning") {
        showDistractionWarning();
      }
    });
  } catch (error) {
    if (error instanceof Error && /context invalidated/i.test(error.message)) {
      invalidateExtensionContext();
      return;
    }

    throw error;
  }
}

function getDismissedUrls(): Set<string> {
  const raw = sessionStorage.getItem(DISMISSED_KEY);
  return raw ? new Set(JSON.parse(raw)) : new Set();
}

function dismissUrl(url: string): void {
  const dismissed = getDismissedUrls();
  dismissed.add(url);
  sessionStorage.setItem(DISMISSED_KEY, JSON.stringify([...dismissed]));
}

function removeOverlay(): void {
  const el = document.getElementById("presence-distraction-overlay");
  if (el) el.remove();
  overlayVisible = false;
}

function showDistractionWarning(): void {
  if (overlayVisible) return;
  if (getDismissedUrls().has(location.href)) return;
  overlayVisible = true;

  const overlay = document.createElement("div");
  overlay.id = "presence-distraction-overlay";
  overlay.style.cssText = `
    position: fixed; inset: 0; z-index: 2147483647;
    display: flex; align-items: center; justify-content: center;
    background: rgba(0,0,0,0.5); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  `;

  const card = document.createElement("div");
  card.style.cssText = `
    background: #fff; border-radius: 16px; padding: 32px; max-width: 380px;
    text-align: center; box-shadow: 0 20px 60px rgba(0,0,0,0.3);
  `;

  card.innerHTML = `
    <div style="font-size:36px;margin-bottom:12px;">⚠️</div>
    <h2 style="font-size:18px;font-weight:700;color:#1a1a2e;margin-bottom:8px;">Distraction Detected</h2>
    <p style="font-size:14px;color:#6b7280;margin-bottom:20px;line-height:1.5;">
      This site has been classified as a distraction.<br>Want to stay focused?
    </p>
    <div style="display:flex;gap:12px;justify-content:center;">
      <button id="presence-close-tab" style="
        padding:10px 24px;border:none;border-radius:8px;font-size:14px;font-weight:600;
        background:#dc2626;color:#fff;cursor:pointer;
      ">Close Tab</button>
      <button id="presence-keep-tab" style="
        padding:10px 24px;border:none;border-radius:8px;font-size:14px;font-weight:600;
        background:#16a34a;color:#fff;cursor:pointer;
      ">Keep Browsing</button>
    </div>
  `;

  overlay.appendChild(card);
  document.body.appendChild(overlay);

  document.getElementById("presence-close-tab")!.addEventListener("click", () => {
    safeSendMessage({ type: "close_current_tab" });
  });

  document.getElementById("presence-keep-tab")!.addEventListener("click", () => {
    // Show "are you sure?" confirmation
    card.innerHTML = `
      <div style="font-size:36px;margin-bottom:12px;">🤔</div>
      <h2 style="font-size:18px;font-weight:700;color:#1a1a2e;margin-bottom:8px;">Are you sure?</h2>
      <p style="font-size:14px;color:#6b7280;margin-bottom:20px;line-height:1.5;">
        Continuing here will lower your productivity score.
      </p>
      <div style="display:flex;gap:12px;justify-content:center;">
        <button id="presence-confirm-close" style="
          padding:10px 24px;border:none;border-radius:8px;font-size:14px;font-weight:600;
          background:#dc2626;color:#fff;cursor:pointer;
        ">Close Tab</button>
        <button id="presence-confirm-stay" style="
          padding:10px 24px;border:none;border-radius:8px;font-size:14px;font-weight:600;
          background:#6b7280;color:#fff;cursor:pointer;
        ">Stay Anyway</button>
      </div>
    `;

    document.getElementById("presence-confirm-close")!.addEventListener("click", () => {
      safeSendMessage({ type: "close_current_tab" });
    });

    document.getElementById("presence-confirm-stay")!.addEventListener("click", () => {
      dismissUrl(location.href);
      removeOverlay();
    });
  });

  // Auto-dismiss after 10 seconds
  setTimeout(() => {
    if (overlayVisible) {
      dismissUrl(location.href);
      removeOverlay();
    }
  }, 10000);
}

// Listen for distraction warning from background
registerRuntimeListener();

// ── Page context sampling ──────────────────────────────
function samplePageContext(): void {
  if (!extensionContextActive) return;

  const title = document.title || "";
  const h1 = document.querySelector("h1")?.textContent?.trim() || "";
  const snippet = document.body?.innerText?.slice(0, 1000) || "";

  safeSendMessage({
    type: "page_context",
    url: location.href,
    title,
    h1,
    snippet,
  });
}

// ── Activity counters ──────────────────────────────────

let mouseMoves = 0;
let clicks = 0;
let scrolls = 0;
let keydowns = 0;

window.addEventListener("mousemove", () => mouseMoves++);
window.addEventListener("click", () => clicks++);
window.addEventListener("scroll", () => scrolls++);
window.addEventListener("keydown", () => keydowns++);

// Send aggregated counts every 5 seconds
activityIntervalId = window.setInterval(() => {
  const delivered = safeSendMessage({
    type: "activity_sample",
    ts: Date.now(),
    mouseMoves,
    clicks,
    scrolls,
    keydowns,
  });

  if (!delivered) return;

  mouseMoves = 0;
  clicks = 0;
  scrolls = 0;
  keydowns = 0;
}, 5000);

// ── Initial page context ──────────────────────────────

samplePageContext();

// Re-sample when the page title changes (SPA navigation)
let lastTitle = document.title;
titleObserver = new MutationObserver(() => {
  if (!extensionContextActive) return;

  if (document.title !== lastTitle) {
    lastTitle = document.title;
    samplePageContext();
  }
});

const titleEl = document.querySelector("title");
if (titleEl && titleObserver) {
  titleObserver.observe(titleEl, { childList: true, characterData: true, subtree: true });
}
