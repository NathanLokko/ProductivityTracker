// ── Types ──────────────────────────────────────────────

export interface ScoreSample {
  ts: number;
  score: number;
  state: string;
  domain: string;
  title: string;
}

export interface HistoryDay {
  date: string;
  sampleCount: number;
  avgScore: number;
}

// ── Keys ───────────────────────────────────────────────

const SAMPLES_PREFIX = "day_samples_";
const INDEX_KEY = "history_index";

function dateKeyFromDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateKeyFromTs(ts: number): string {
  return dateKeyFromDate(new Date(ts));
}

function utcDateKeyFromTs(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

async function getSampleStorageKeys(): Promise<string[]> {
  const all = await chrome.storage.local.get(null);
  return Object.keys(all).filter((key) => key.startsWith(SAMPLES_PREFIX));
}

async function getAllSamples(): Promise<ScoreSample[]> {
  const keys = await getSampleStorageKeys();
  if (keys.length === 0) return [];

  const result = await chrome.storage.local.get(keys);
  const seen = new Set<string>();
  const samples: ScoreSample[] = [];

  for (const key of keys) {
    const items = (result[key] ?? []) as ScoreSample[];
    for (const sample of items) {
      const id = `${sample.ts}|${sample.domain}|${sample.title}|${sample.score}|${sample.state}`;
      if (seen.has(id)) continue;
      seen.add(id);
      samples.push(sample);
    }
  }

  return samples.sort((a, b) => a.ts - b.ts);
}

function buildHistoryIndex(samples: ScoreSample[]): HistoryDay[] {
  const byDate = new Map<string, number[]>();

  for (const sample of samples) {
    const key = dateKeyFromTs(sample.ts);
    const scores = byDate.get(key) ?? [];
    scores.push(sample.score);
    byDate.set(key, scores);
  }

  return [...byDate.entries()]
    .map(([date, scores]) => ({
      date,
      sampleCount: scores.length,
      avgScore: Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// ── Public API ─────────────────────────────────────────

export async function saveScoreSample(sample: ScoreSample): Promise<void> {
  const today = dateKeyFromTs(sample.ts);
  const key = SAMPLES_PREFIX + today;
  const result = await chrome.storage.local.get(key);
  const samples: ScoreSample[] = result[key] ?? [];
  samples.push(sample);
  if (samples.length > 3000) samples.splice(0, samples.length - 3000);
  await chrome.storage.local.set({ [key]: samples });

  const allSamples = await getAllSamples();
  const index = buildHistoryIndex(allSamples);

  // Prune entries older than 30 local days
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  const cutoffStr = dateKeyFromDate(cutoff);
  const fresh = index.filter((d) => d.date >= cutoffStr);
  await chrome.storage.local.set({ [INDEX_KEY]: fresh });

  const sampleKeys = await getSampleStorageKeys();
  for (const storageKey of sampleKeys) {
    const storedSamples = (await chrome.storage.local.get(storageKey))[storageKey] as ScoreSample[] | undefined;
    if (!storedSamples?.length) continue;

    const retained = storedSamples.filter((storedSample) => dateKeyFromTs(storedSample.ts) >= cutoffStr);
    if (retained.length === 0) {
      await chrome.storage.local.remove(storageKey);
    } else if (retained.length !== storedSamples.length) {
      await chrome.storage.local.set({ [storageKey]: retained });
    }
  }
}

export async function getSamplesForDay(date: string): Promise<ScoreSample[]> {
  const directKey = SAMPLES_PREFIX + date;
  const directResult = await chrome.storage.local.get(directKey);
  const directSamples = (directResult[directKey] ?? []) as ScoreSample[];

  const matchedDirect = directSamples.filter((sample) => dateKeyFromTs(sample.ts) === date);
  const utcMismatched = directSamples.some((sample) => utcDateKeyFromTs(sample.ts) !== dateKeyFromTs(sample.ts));

  if (matchedDirect.length === directSamples.length && !utcMismatched) {
    return matchedDirect.sort((a, b) => a.ts - b.ts);
  }

  const allSamples = await getAllSamples();
  return allSamples.filter((sample) => dateKeyFromTs(sample.ts) === date);
}

export async function getHistoryIndex(): Promise<HistoryDay[]> {
  const samples = await getAllSamples();
  const index = buildHistoryIndex(samples);
  await chrome.storage.local.set({ [INDEX_KEY]: index });
  return index;
}
