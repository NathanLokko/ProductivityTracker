import express from "express";
import OpenAI from "openai";

// ── Config ─────────────────────────────────────────────

const PORT = Number(process.env.PORT ?? 3456);
const OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? "";
const OPENAI_MODEL = process.env.OPENAI_MODEL ?? "gpt-5.4-nano";

if (!OPENAI_API_KEY) {
  console.error("⚠  OPENAI_API_KEY env var is required. Set it and restart.");
  process.exit(1);
}

const openai = new OpenAI({ apiKey: OPENAI_API_KEY });

// ── Server ─────────────────────────────────────────────

const app = express();
app.use(express.json());

// CORS — allow extension origin
app.use((_req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  res.header("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (_req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

// ── Classify endpoint ──────────────────────────────────

interface ClassifyBody {
  domain: string;
  title: string;
  channel?: string;
  snippet: string;
  activeSeconds: number;
  tabSwitches5m: number;
  scrolls5m: number;
  clicks5m: number;
}

app.post("/classify", async (req, res) => {
  const body = req.body as ClassifyBody;

  if (!body.domain || !body.title) {
    res.status(400).json({ error: "domain and title are required" });
    return;
  }

  const prompt = `Classify this browser page/tab for productivity.
Return JSON only. No markdown.

Rules:
- Look at the FULL domain including subdomains (e.g. platform.openai.com is the OpenAI API dashboard = productive)
- Look at the page title to understand what the user is actually doing on that page
- YouTube: check the video title — educational/tutorial content is productive, entertainment/music/shorts is distraction
- ChatGPT/AI tools: check the conversation title — coding help or research is productive, casual chatting is unclear
- Streaming sites (netflix, hurawatch, soap2day, fmovies, etc.) are always distraction
- Google searches: check the query in the title — work/learning queries are productive, random browsing is unclear
- Auth/login/callback pages with no real content = unclear
- If you genuinely cannot tell, use unclear. Do NOT default to distraction.

Fields:
- category: productive | distraction | unclear
- educational: true/false
- productivity_score: 0-100
- confidence: 0-1 (be honest — if the title is vague, use low confidence)
- reason: short sentence explaining your reasoning

Context:
domain: ${body.domain}
title: ${body.title}
channel: ${body.channel ?? ""}
snippet: ${(body.snippet ?? "").slice(0, 500)}
activeSeconds: ${body.activeSeconds}
tabSwitches5m: ${body.tabSwitches5m}
scrolls5m: ${body.scrolls5m}
clicks5m: ${body.clicks5m}`;

  try {
    const response = await openai.responses.create({
      model: OPENAI_MODEL,
      input: [
        {
          role: "system",
          content: "You are a productivity classifier. You only return valid JSON. No markdown, no explanation.",
        },
        {
          role: "user",
          content: prompt,
        },
      ],
      max_output_tokens: 256,
    });

    const raw = response.output_text ?? "{}";

    // Strip markdown fences if present
    const cleaned = raw.replace(/```json?\n?/g, "").replace(/```/g, "").trim();

    const parsed = JSON.parse(cleaned);
    res.json(parsed);
  } catch (err: any) {
    console.error("GPT error:", err.message);
    res.status(502).json({ error: "GPT call failed" });
  }
});

// ── Start ──────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`Presence backend listening on http://localhost:${PORT} using ${OPENAI_MODEL}`);
});
