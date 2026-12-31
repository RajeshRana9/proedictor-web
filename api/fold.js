// Vercel serverless function: folds a sequence with ESMFold2 using a SECRET token that
// never reaches the browser. Set BIOHUB_API_TOKEN in Vercel > Settings > Environment Variables.

const UPSTREAM = "https://biohub.ai/api/v1/fold";
const MODEL = "esmfold2.1-fast";
const SEQ_RE = /^[ACDEFGHIKLMNPQRSTVWY]{10,768}$/;

// Best-effort per-IP limiter (memory of one serverless instance) to protect your credits.
const LIMIT = Number(process.env.RATE_LIMIT_PER_HOUR || 30);
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > LIMIT;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });

  const token = process.env.BIOHUB_API_TOKEN;
  if (!token) return res.status(503).json({ error: "ESMFold2 is not configured on this site (missing BIOHUB_API_TOKEN)." });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const seq = String(body?.sequence || "").toUpperCase().replace(/\s+/g, "");
  if (!SEQ_RE.test(seq)) {
    return res.status(400).json({ error: "Sequence must be 10-768 residues using only the 20 standard amino acids." });
  }

  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  if (limited(ip)) return res.status(429).json({ error: "Too many predictions from your network. Please try again later." });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 55_000);
  try {
    const r = await fetch(UPSTREAM, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, sequence: seq, include_pdb: true }),
      signal: ctrl.signal,
    });
    if (r.status === 401 || r.status === 403) return res.status(502).json({ error: "The site's API token was rejected. The site owner needs to renew it." });
    if (r.status === 429) return res.status(429).json({ error: "The prediction service is busy. Please retry in a minute." });
    if (!r.ok) return res.status(502).json({ error: `Prediction service error (HTTP ${r.status}).` });
    const data = await r.json();
    if (!data.pdb || !data.pdb.includes("ATOM")) return res.status(502).json({ error: "The prediction service returned no structure." });
    return res.status(200).json({ pdb: data.pdb, model: MODEL });
  } catch (e) {
    const msg = e.name === "AbortError" ? "The prediction timed out. Try a shorter sequence." : "Could not reach the prediction service.";
    return res.status(504).json({ error: msg });
  } finally {
    clearTimeout(timer);
  }
}
