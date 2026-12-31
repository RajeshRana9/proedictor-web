# PRo-EDICTOR (website version)

Protein 3D-structure prediction and analysis. Plain HTML + JavaScript front end, plus two small
server functions that keep your BioHub API token secret.

## Files

| File | What it does |
|---|---|
| `index.html` | The page (layout and styling) |
| `app.js` | Interface logic: forms, 3D viewer, charts |
| `analysis.js` | Sequence properties, backbone angles, secondary structure |
| `api/fold.js` | Calls ESMFold2 with your secret token |
| `api/afdb.js` | Downloads AlphaFold DB models by UniProt ID |
| `vercel.json`, `package.json` | Hosting settings |

## Deploy (GitHub + Vercel, no local setup)

1. Put every file in a GitHub repository, keeping the `api` folder (see "Uploading" below).
2. Go to https://vercel.com, sign in with GitHub, click **Add New → Project**, and import the repo.
3. Leave **Framework Preset = Other**. Leave build and output settings empty. Click **Deploy**.
4. Open the project, then **Settings → Environment Variables**. Add:
   - Name: `BIOHUB_API_TOKEN`
   - Value: your key from https://biohub.ai/developer-console/api-keys
   - Environments: Production (and Preview if you want)
5. Go to **Deployments**, open the latest one, choose **⋮ → Redeploy**. Variables only apply to new deployments.
6. Open your site's URL (for example `https://pro-edictor.vercel.app`) and test both sources.

The AlphaFold DB source works even before you add the token.

## Uploading on github.com

- **Add file → Upload files** works for the top-level files.
- For the two functions, use **Add file → Create new file**, type `api/fold.js` as the name
  (typing the slash creates the folder), paste the code, and commit. Repeat for `api/afdb.js`.

## Notes

- GitHub Pages alone will not work: it cannot run the `api` functions or hide the token.
- Optional variable `RATE_LIMIT_PER_HOUR` (default 30) limits predictions per visitor IP.
  It is best-effort and resets when the server instance restarts.
- Every ESMFold2 prediction uses your BioHub credits. Check your Credits and Rate Limits pages.
- Sequence limit is 768 residues. AlphaFold DB models only exist for known UniProt proteins.
- Secondary structure is estimated from backbone angles, so treat it as approximate.

## Local preview (optional)

```bash
npm i -g vercel
vercel dev
```
Create a `.env.local` file containing `BIOHUB_API_TOKEN=your-key` first. Do not commit it.
