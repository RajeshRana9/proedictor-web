// Vercel serverless function: downloads a pre-computed AlphaFold DB model by UniProt accession.
// Free, needs no key. Done server-side so the browser never hits cross-origin (CORS) limits.

const ACC_RE = /^([OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9]([A-Z][A-Z0-9]{2}[0-9]){1,2})$/;

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  const acc = String(req.query?.acc || "").trim().toUpperCase();
  if (!ACC_RE.test(acc)) return res.status(400).json({ error: "That doesn't look like a UniProt accession (example: P01308)." });

  try {
    const r = await fetch(`https://alphafold.ebi.ac.uk/api/prediction/${acc}`, { headers: { Accept: "application/json" } });
    if (r.status === 404) return res.status(404).json({ error: `No AlphaFold DB model exists for UniProt ID ${acc}.` });
    if (r.status === 429) return res.status(429).json({ error: "AlphaFold DB is busy. Please retry in a minute." });
    if (!r.ok) return res.status(502).json({ error: `AlphaFold DB error (HTTP ${r.status}).` });
    const entries = await r.json();
    const entry = Array.isArray(entries) ? entries[0] : null;
    if (!entry?.pdbUrl) return res.status(404).json({ error: `No AlphaFold DB model exists for UniProt ID ${acc}.` });

    const url = new URL(entry.pdbUrl);                       // only ever fetch from EBI
    if (url.protocol !== "https:" || url.hostname !== "alphafold.ebi.ac.uk") {
      return res.status(502).json({ error: "Unexpected model location returned by AlphaFold DB." });
    }
    const p = await fetch(url);
    const pdb = await p.text();
    if (!p.ok || !pdb.includes("ATOM")) return res.status(502).json({ error: `Could not download the model file (HTTP ${p.status}).` });

    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    return res.status(200).json({
      pdb,
      meta: {
        entryId: entry.entryId, gene: entry.gene, description: entry.uniprotDescription,
        organism: entry.organismScientificName, version: entry.latestVersion,
      },
    });
  } catch {
    return res.status(504).json({ error: "Could not reach AlphaFold DB." });
  }
}
