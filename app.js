import {
  parseSequence, sequenceProperties, composition, analyzeStructure, residuesToCSV, confidenceLabel,
  MIN_LEN, MAX_LEN, STANDARD_AA, AA_TO_GROUP, GROUP_COLORS, CONF_COLORS, SSE_COLORS,
} from "./analysis.js";

const EXAMPLES = {
  "Human insulin precursor":
    "MALWMRLLPLLALLALWGPDPAAAFVNQHLCGSHLVEALYLVCGERGFFYTPKTRREAEDLQASALSLSSSTSTWPEGLDATARAPPALVVTANIGQAGGSSSRQFRQRALGTSDSPVLFIHCPGAAGTAQGLEYRGRRVTTELVWEEVDSSPQPQGSESLPAQPPAQPAPQPEPQQAREPSPEVSCCGLWPRRPQRSQN",
  "GFP (avGFP)":
    "MSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTFSYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITHGMDELYK",
  Ubiquitin: "MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG",
  "Trp-cage (mini protein)": "NLYIQWLKDGGPSSGRPPPS",
};
const ACC_RE = /^([OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9]([A-Z][A-Z0-9]{2}[0-9]){1,2})$/;

const $ = (s) => document.querySelector(s);
const state = { source: "esm", results: [], active: null, viewer: null, charts: [], busy: false };

// ---------------------------------------------------------------- helpers
function setStatus(kind, html) {
  $("#status").innerHTML = html ? `<div class="msg ${kind}">${html}</div>` : "";
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uniqueName = (name) => {
  let n = name, k = 2;
  while (state.results.some((r) => r.name === n)) n = `${name} (${k++})`;
  return n;
};
const safeFile = (s) => s.replace(/[^\w\-]+/g, "_");

async function api(url, options) {
  let r;
  try { r = await fetch(url, options); } catch { throw new Error("Could not reach the server. Check your connection."); }
  let data = null;
  try { data = await r.json(); } catch { /* non-JSON error page */ }
  if (!r.ok) throw new Error(data?.error || `Server error (HTTP ${r.status}).`);
  return data;
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------------------------------------------------------------- input forms
function initForms() {
  for (const name of Object.keys(EXAMPLES)) $("#example").add(new Option(name, name));
  $("#seq").value = EXAMPLES["Human insulin precursor"];
  $("#pname").value = "Human insulin precursor";

  $("#example").addEventListener("change", (e) => {
    const n = e.target.value;
    if (EXAMPLES[n]) { $("#seq").value = EXAMPLES[n]; $("#pname").value = n; validateSeq(); }
  });
  $("#seq").addEventListener("input", validateSeq);
  $("#acc").addEventListener("input", validateAcc);
  $("#btn-predict").addEventListener("click", predict);
  $("#btn-afdb").addEventListener("click", fetchAfdb);
  for (const b of document.querySelectorAll(".seg button")) b.addEventListener("click", () => {
    state.source = b.dataset.src;
    for (const x of document.querySelectorAll(".seg button")) x.classList.toggle("active", x === b);
    $("#form-esm").hidden = state.source !== "esm";
    $("#form-afdb").hidden = state.source !== "afdb";
    setStatus("", "");
  });
  validateSeq(); validateAcc();
}

function validateSeq() {
  const { seq, problems } = parseSequence($("#seq").value);
  $("#seq-len").innerHTML = `Cleaned sequence length: <strong>${seq.length}</strong> aa`;
  $("#seq-problems").innerHTML = problems.map((p) => `<div class="msg err">${esc(p)}</div>`).join("");
  $("#btn-predict").disabled = problems.length > 0 || state.busy;
  return { seq, problems };
}
function validateAcc() {
  const acc = $("#acc").value.trim().toUpperCase();
  const ok = ACC_RE.test(acc);
  $("#acc-problems").innerHTML = acc && !ok ? `<div class="msg err">That doesn't look like a UniProt accession (example: P01308).</div>` : "";
  $("#btn-afdb").disabled = !ok || state.busy;
  return { acc, ok };
}
function setBusy(on, text) {
  state.busy = on;
  $("#btn-predict").disabled = on || validateSeq().problems.length > 0;
  $("#btn-afdb").disabled = on || !validateAcc().ok;
  if (on) setStatus("info", `<span class="spinner"></span>${esc(text)}`);
}

async function predict() {
  const { seq, problems } = validateSeq();
  if (problems.length || state.busy) return;
  const header = parseSequence($("#seq").value).header;
  setBusy(true, "Predicting structure with ESMFold2… this can take up to a minute.");
  try {
    const { pdb } = await api("/api/fold", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sequence: seq }),
    });
    const a = analyzeStructure(pdb);
    const name = uniqueName($("#pname").value.trim() || header || "Protein");
    addResult({ name, seq, pdb, ...a, props: sequenceProperties(seq) });
    setStatus("ok", "Prediction complete!");
  } catch (e) {
    setStatus("err", `Prediction failed: ${esc(e.message)}`);
  } finally { setBusy(false); }
}

async function fetchAfdb() {
  const { acc, ok } = validateAcc();
  if (!ok || state.busy) return;
  setBusy(true, "Downloading from AlphaFold DB…");
  try {
    const { pdb, meta } = await api(`/api/afdb?acc=${encodeURIComponent(acc)}`);
    const a = analyzeStructure(pdb);
    const seq = a.residues.map((r) => r.aa).join("");
    const label = meta.gene || meta.description || acc;
    const name = uniqueName(`${label} (${acc}) - AlphaFold DB`);
    addResult({ name, seq, pdb, ...a, props: sequenceProperties(seq) });
    setStatus("ok", `Loaded ${esc(meta.entryId || acc)} (model v${esc(meta.version)}).`);
  } catch (e) {
    setStatus("err", `Could not load AlphaFold model: ${esc(e.message)}`);
  } finally { setBusy(false); }
}

// ---------------------------------------------------------------- results / history
function addResult(r) {
  state.results.push(r);
  state.active = r;
  refreshHistory();
  showActive();
  switchTab("viewer");
}
function refreshHistory() {
  const sel = $("#active");
  sel.innerHTML = "";
  for (const r of state.results) sel.add(new Option(r.name, r.name, false, r === state.active));
  $("#history").hidden = state.results.length === 0;
}
$("#active").addEventListener("change", (e) => {
  state.active = state.results.find((r) => r.name === e.target.value) || null;
  showActive();
});
$("#btn-clear").addEventListener("click", () => {
  state.results = []; state.active = null; refreshHistory(); showActive();
});

function showActive() {
  const r = state.active;
  $("#viewer-empty").hidden = !!r; $("#viewer-content").hidden = !r;
  $("#analysis-empty").hidden = !!r; $("#analysis-content").hidden = !r;
  for (const c of state.charts) c.destroy();
  state.charts = [];
  if (!r) { if (state.viewer) { state.viewer.clear(); state.viewer.render(); } return; }

  $("#v-title").textContent = `🧬 ${r.name}`;
  $("#v-metrics").innerHTML = [
    ["Residues", r.n], ["Mean pLDDT", r.meanPlddt == null ? "N/A" : r.meanPlddt.toFixed(1)], ["Atoms", r.nAtoms.toLocaleString()], ["Rg Cα (Å)", r.rg.toFixed(1)],
  ].map(([k, v]) => `<div class="metric"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("");

  const lo = r.residues[0].resi, hi = r.residues[r.n - 1].resi;
  for (const id of ["#hl-lo", "#hl-hi"]) { $(id).min = lo; $(id).max = hi; }
  $("#hl-lo").value = lo; $("#hl-hi").value = Math.min(lo + 9, hi);
  updateHlText();
  renderViewer();
  renderAnalysis();
}

// ---------------------------------------------------------------- 3D viewer
function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return (f(0) << 16) | (f(8) << 8) | f(4);
}
const hexInt = (c) => parseInt(c.slice(1), 16);

function colorSpec(r, mode) {
  if (mode === "By amino acid") return { colorscheme: "amino" };
  if (mode === "By chain") return { colorscheme: "chain" };
  const byKey = new Map(r.residues.map((x, i) => [`${x.chain}:${x.resi}`, { ...x, i }]));
  const pick = {
    "pLDDT confidence": (x) => hexInt(CONF_COLORS[x.conf]),
    "Secondary structure": (x) => hexInt(SSE_COLORS[x.sse]),
    "Residue property": (x) => hexInt(GROUP_COLORS[AA_TO_GROUP[x.aa] || "Special (C/G/P)"]),
    "Rainbow (N→C)": (x) => hslHex(270 * (1 - x.i / Math.max(1, r.n - 1)), 85, 52),
  }[mode];
  return { colorfunc: (atom) => { const x = byKey.get(`${atom.chain}:${atom.resi}`); return x ? pick(x) : 0xcccccc; } };
}

function renderViewer() {
  const r = state.active;
  if (!r || typeof $3Dmol === "undefined" || $("#tab-viewer").hidden) return;
  const el = $("#viewer");
  el.style.height = `${$("#o-height").value}px`;
  $("#o-height-v").textContent = `${$("#o-height").value}px`;
  const bg = $("#o-bg").value;
  if (!state.viewer) state.viewer = $3Dmol.createViewer(el, { backgroundColor: bg });
  const v = state.viewer;
  v.resize();
  v.clear();
  v.setBackgroundColor(bg);
  v.addModel(r.pdb, "pdb");

  const style = $("#o-style").value, mode = $("#o-color").value;
  const spec = colorSpec(r, mode);
  if (style === "surface") {
    v.setStyle({}, { cartoon: { color: "white", opacity: 0.4 } });
    v.addSurface($3Dmol.SurfaceType.VDW, { opacity: 0.85, ...spec });
  } else {
    const extra = { cartoon: {}, stick: { radius: 0.15 }, sphere: { scale: 0.3 }, line: {} }[style];
    v.setStyle({}, { [style]: { ...extra, ...spec } });
  }

  let hl = null;
  if ($("#o-hl").checked) {
    const a = +$("#hl-lo").value, b = +$("#hl-hi").value;
    hl = `${Math.min(a, b)}-${Math.max(a, b)}`;
    v.addStyle({ resi: hl }, { stick: { color: "magenta", radius: 0.25 } });
  }
  if ($("#o-labels").checked) {
    v.addResLabels({ atom: "CA" }, { fontSize: 10, showBackground: false, fontColor: bg === "#000000" ? "white" : "black" });
  }
  hl ? v.zoomTo({ resi: hl }) : v.zoomTo();
  v.spin($("#o-spin").checked);
  v.render();
  renderLegend(mode);
}

function renderLegend(mode) {
  const map = { "pLDDT confidence": CONF_COLORS, "Secondary structure": SSE_COLORS, "Residue property": GROUP_COLORS }[mode];
  $("#legend").innerHTML = map
    ? Object.entries(map).map(([k, c]) => `<div><span class="sw" style="background:${c}"></span>${esc(k)}</div>`).join("")
    : `<div class="small">Colour scheme is applied automatically.</div>`;
}
function updateHlText() {
  const a = +$("#hl-lo").value, b = +$("#hl-hi").value;
  $("#hl-text").textContent = `${Math.min(a, b)} – ${Math.max(a, b)}`;
}

function initViewerControls() {
  for (const id of ["#o-style", "#o-color", "#o-bg", "#o-labels", "#o-spin", "#o-height"]) {
    $(id).addEventListener("input", renderViewer);
  }
  $("#o-hl").addEventListener("change", () => { $("#hl-box").hidden = !$("#o-hl").checked; renderViewer(); });
  for (const id of ["#hl-lo", "#hl-hi"]) $(id).addEventListener("input", () => { updateHlText(); renderViewer(); });
  $("#dl-pdb").addEventListener("click", () => download(`${safeFile(state.active.name)}.pdb`, state.active.pdb, "chemical/x-pdb"));
  $("#dl-csv").addEventListener("click", () => download(`${safeFile(state.active.name)}_residues.csv`, residuesToCSV(state.active.residues), "text/csv"));
  $("#dl-png").addEventListener("click", () => {
    if (!state.viewer) return;
    const a = Object.assign(document.createElement("a"), { href: state.viewer.pngURI(), download: `${safeFile(state.active.name)}.png` });
    document.body.appendChild(a); a.click(); a.remove();
  });
}

// ---------------------------------------------------------------- analysis tab
function chart(canvasId, cfg) {
  const c = new Chart($(canvasId), cfg);
  state.charts.push(c);
  return c;
}

function renderAnalysis() {
  const r = state.active;
  const metrics = { ...r.props, "Mean pLDDT": r.meanPlddt == null ? "Not available" : +r.meanPlddt.toFixed(1), "Rg Cα (Å)": +r.rg.toFixed(1) };
  for (const k of ["Helix", "Sheet", "Coil"]) metrics[`${k} (%)`] = +r.sseFraction[k].toFixed(1);
  const comp = composition(r.seq);

  $("#analysis-content").innerHTML = `
    <h2>Sequence &amp; structure summary</h2>
    <div class="metrics">${Object.entries(metrics).map(([k, v]) => `<div class="metric"><div class="k">${esc(k)}</div><div class="v">${v}</div></div>`).join("")}</div>
    ${r.lowRegions.length ? `<div class="msg warn">Low-confidence regions (pLDDT &lt; 50, likely disordered): ${r.lowRegions.map(([a, b]) => `${a}-${b}`).join(", ")}</div>` : ""}
    <h3>Per-residue confidence (pLDDT)</h3>
    <div class="chart-box"><canvas id="c-plddt"></canvas></div>
    <div class="grid2">
      <div><h3>Amino-acid composition</h3><div class="chart-box"><canvas id="c-comp"></canvas></div></div>
      <div><h3>Residue property distribution</h3><div class="chart-box"><canvas id="c-group"></canvas></div></div>
      <div><h3>Ramachandran plot</h3><div class="chart-box tall"><canvas id="c-rama"></canvas></div></div>
      <div><h3>Cα distance map</h3><canvas id="dmap"></canvas>
        <div class="small">Bright = residues close in space (0–30 Å). Both axes are residue index.</div></div>
    </div>
    <h3>Per-residue table</h3>
    <div class="table-wrap"><table><thead><tr><th>Residue</th><th>Chain</th><th>AA</th><th>pLDDT</th><th>Confidence</th><th>SSE</th><th>Phi</th><th>Psi</th></tr></thead>
    <tbody>${r.residues.map((x) => `<tr><td>${x.resi}</td><td>${esc(x.chain)}</td><td>${x.aa}</td><td>${x.plddt}</td><td>${esc(x.conf)}</td><td>${x.sse}</td><td>${x.phi ?? ""}</td><td>${x.psi ?? ""}</td></tr>`).join("")}</tbody></table></div>`;

  const labels = r.residues.map((x) => x.resi);
  chart("#c-plddt", {
    type: "bar",
    data: { labels, datasets: [{ data: r.residues.map((x) => x.plddt), backgroundColor: r.residues.map((x) => CONF_COLORS[x.conf]), barPercentage: 1, categoryPercentage: 1 }] },
    options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } },
      scales: { y: { min: 0, max: 100, title: { display: true, text: "pLDDT" } }, x: { title: { display: true, text: "Residue" }, ticks: { maxTicksLimit: 12 } } } },
  });
  chart("#c-comp", {
    type: "bar",
    data: { labels: comp.rows.map((x) => x.aa), datasets: [{ data: comp.rows.map((x) => x.percent), backgroundColor: comp.rows.map((x) => GROUP_COLORS[x.group]) }] },
    options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } }, scales: { y: { title: { display: true, text: "%" } } } },
  });
  const gEntries = Object.entries(comp.groups).sort((a, b) => b[1] - a[1]);
  chart("#c-group", {
    type: "bar",
    data: { labels: gEntries.map((g) => g[0]), datasets: [{ data: gEntries.map((g) => g[1]), backgroundColor: gEntries.map((g) => GROUP_COLORS[g[0]]) }] },
    options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } }, scales: { y: { title: { display: true, text: "%" } } } },
  });
  chart("#c-rama", {
    type: "scatter",
    data: { datasets: Object.keys(SSE_COLORS).map((k) => ({
      label: k, backgroundColor: SSE_COLORS[k] + "cc", pointRadius: 3,
      data: r.residues.filter((x) => x.sse === k && x.phi != null && x.psi != null).map((x) => ({ x: x.phi, y: x.psi })),
    })) },
    options: { maintainAspectRatio: false, animation: false,
      scales: { x: { min: -180, max: 180, title: { display: true, text: "Phi (°)" } }, y: { min: -180, max: 180, title: { display: true, text: "Psi (°)" } } } },
  });
  drawDistanceMap(r);
}

function drawDistanceMap(r) {
  const n = r.n, cv = $("#dmap");
  cv.width = n; cv.height = n;
  const ctx = cv.getContext("2d");
  const img = ctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const t = 1 - Math.min(r.dist[i], 30) / 30;          // 1 = close
    img.data[i * 4] = 255 * Math.min(1, t * 1.6);
    img.data[i * 4 + 1] = 255 * Math.max(0, t * 1.3 - 0.2);
    img.data[i * 4 + 2] = 90 + 90 * (1 - t);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

// ---------------------------------------------------------------- tabs
function switchTab(name) {
  for (const b of document.querySelectorAll(".tabs button")) b.classList.toggle("active", b.dataset.tab === name);
  for (const t of ["viewer", "analysis", "about"]) $(`#tab-${t}`).hidden = t !== name;
  if (name === "viewer" && state.active) requestAnimationFrame(renderViewer);   // viewer needs a visible container
  if (name === "analysis") for (const c of state.charts) c.resize();
}
for (const b of document.querySelectorAll(".tabs button")) b.addEventListener("click", () => switchTab(b.dataset.tab));

initForms();
initViewerControls();
window.__app = { state, MIN_LEN, MAX_LEN, STANDARD_AA, confidenceLabel };   // handy for debugging in the console

// PDB upload workflow: parse locally and load into the same viewer/analysis workspace.
const pdbInput = document.querySelector("#pdb-file");
const pdbButton = document.querySelector("#btn-pdb");
if (pdbInput && pdbButton) {
  pdbButton.addEventListener("click", async () => {
    const file = pdbInput.files?.[0];
    if (!file) { setStatus("warn", "Choose a PDB file first."); return; }
    if (file.size > 50 * 1024 * 1024) { setStatus("err", "Please choose a PDB file smaller than 50 MB."); return; }
    setBusy(true, "Reading PDB structure locally…");
    try {
      const pdb = await file.text();
      if (!/^ATOM  |^HETATM/m.test(pdb)) throw new Error("This file does not appear to contain PDB atom records.");
      const a = analyzeStructure(pdb);
      const seq = a.residues.map((r) => r.aa).join("");
      const name = uniqueName(document.querySelector("#pdb-name").value.trim() || file.name.replace(/\.(pdb|ent|txt)$/i, "") || "Uploaded PDB");
      addResult({ name, seq, pdb, ...a, props: sequenceProperties(seq) });
      setStatus("ok", "PDB structure loaded locally.");
    } catch (e) { setStatus("err", `Could not load PDB: ${esc(e.message)}`); }
    finally { setBusy(false); }
  });
}
