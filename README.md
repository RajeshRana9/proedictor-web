# PRo-EDICTOR redesign

A redesigned dark, teal/cyan PRo-EDICTOR interface with a landing page, feature-selection page, and a retained protein workspace.

## Project structure

- `index.html` — landing page, feature cards, responsive styling, particle/parallax effects, and workspace layout.
- `app.js` — existing ESMFold2 and AlphaFold DB workflows, 3D viewer, analysis charts, and added local PDB upload workflow.
- `analysis.js` — existing sequence/structure analysis helpers, updated to show unavailable pLDDT for PDB files that do not contain confidence values.
- `api/fold.js` — Vercel serverless ESMFold2 endpoint.
- `api/afdb.js` — Vercel serverless AlphaFold DB retrieval endpoint.
- `assets/logo-mark.webp` — supplied PRo-EDICTOR protein mark.
- `assets/logo.webp` — supplied PRo-EDICTOR wordmark.
- `vercel.json`, `package.json` — Vercel configuration.

## Deploy to Vercel

1. Upload the contents of this folder to the existing GitHub repository, preserving the `api/` and `assets/` folders.
2. In Vercel, add the `BIOHUB_API_TOKEN` environment variable for Production (and Preview if desired).
3. Redeploy the project so the environment variable is applied.
4. Test ESMFold2 with a short non-confidential protein sequence, AlphaFold DB with a known UniProt accession, and the PDB upload using a local PDB file.

The Biohub token must remain in Vercel environment variables and must never be placed in browser-side JavaScript.

## Notes

- ESMFold2 sequence limits remain 10–768 standard amino-acid residues, matching the existing API handler.
- AlphaFold DB retrieval requires a valid UniProt accession with an available model.
- PDB uploads are read locally by the browser and are not sent to Biohub.
- Some PDB files do not contain pLDDT/confidence values. In that case the interface reports confidence as unavailable rather than inventing a value.
- Particle motion respects `prefers-reduced-motion` and is designed to remain lightweight.
