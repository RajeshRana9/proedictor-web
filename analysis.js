// PRo-EDICTOR - pure analysis helpers (no DOM). Runs in the browser and in Node.

export const MIN_LEN = 10;
export const MAX_LEN = 768;
export const STANDARD_AA = "ACDEFGHIKLMNPQRSTVWY";

export const AA3 = {
  ALA: "A", ARG: "R", ASN: "N", ASP: "D", CYS: "C", GLN: "Q", GLU: "E", GLY: "G", HIS: "H", ILE: "I",
  LEU: "L", LYS: "K", MET: "M", PHE: "F", PRO: "P", SER: "S", THR: "T", TRP: "W", TYR: "Y", VAL: "V",
};

export const GROUPS = {
  Hydrophobic: "AILMFWYV",
  Polar: "STNQ",
  Positive: "KRH",
  Negative: "DE",
  "Special (C/G/P)": "CGP",
};
export const AA_TO_GROUP = {};
for (const [g, aas] of Object.entries(GROUPS)) for (const a of aas) AA_TO_GROUP[a] = g;

export const GROUP_COLORS = {
  Hydrophobic: "#F28E2B", Polar: "#59A14F", Positive: "#4E79A7", Negative: "#E15759", "Special (C/G/P)": "#B07AA1",
};
export const CONF_COLORS = {
  "Very high (>90)": "#0053D6", "High (70-90)": "#65CBF3", "Low (50-70)": "#FFDB13", "Very low (<50)": "#FF7D45",
};
export const SSE_COLORS = { Helix: "#E15759", Sheet: "#EDC948", Coil: "#BAB0AC" };

// ---------------------------------------------------------------- sequence
/** Accepts plain text or FASTA. Returns { seq, header, problems }. */
export function parseSequence(raw) {
  let header = null;
  const lines = [];
  for (let line of String(raw || "").split(/\r?\n/)) {
    line = line.trim();
    if (line.startsWith(">")) {
      if (header === null) header = line.slice(1).trim();
      continue;
    }
    lines.push(line);
  }
  const seq = lines.join("").replace(/[\s\d*\-]/g, "").toUpperCase();
  const problems = [];
  if (!seq) {
    problems.push("Please enter an amino-acid sequence.");
    return { seq, header, problems };
  }
  const bad = [...new Set(seq)].filter((c) => !STANDARD_AA.includes(c)).sort();
  if (bad.length) problems.push(`Unsupported characters: ${bad.join(", ")} (only the 20 standard amino acids are allowed).`);
  if (seq.length < MIN_LEN) problems.push(`Sequence too short (${seq.length} aa). Minimum is ${MIN_LEN}.`);
  if (seq.length > MAX_LEN) problems.push(`Sequence too long (${seq.length} aa). The limit is ${MAX_LEN}.`);
  return { seq, header, problems };
}

const MASS = {
  A: 71.0788, R: 156.1875, N: 114.1038, D: 115.0886, C: 103.1388, E: 129.1155, Q: 128.1307, G: 57.0519,
  H: 137.1411, I: 113.1594, L: 113.1594, K: 128.1741, M: 131.1926, F: 147.1766, P: 97.1167, S: 87.0782,
  T: 101.1051, W: 186.2132, Y: 163.176, V: 99.1326,
};
const KD = {
  A: 1.8, R: -4.5, N: -3.5, D: -3.5, C: 2.5, Q: -3.5, E: -3.5, G: -0.4, H: -3.2, I: 4.5,
  L: 3.8, K: -3.9, M: 1.9, F: 2.8, P: -1.6, S: -0.8, T: -0.7, W: -0.9, Y: -1.3, V: 4.2,
};
// pK values (same set Biopython's IsoelectricPoint uses)
const POS_PK = { K: 10.0, R: 12.0, H: 5.98 };
const NEG_PK = { D: 4.05, E: 4.45, C: 9.0, Y: 10.0 };
const NTERM_PK = { A: 7.59, M: 7.0, S: 6.93, P: 8.36, T: 6.82, V: 7.44, E: 7.7 };
const CTERM_PK = { D: 4.55, E: 4.75 };

export function chargeAtPH(seq, pH) {
  const counts = {};
  for (const c of seq) counts[c] = (counts[c] || 0) + 1;
  let charge = 0;
  const nPk = NTERM_PK[seq[0]] ?? 7.5;
  const cPk = CTERM_PK[seq[seq.length - 1]] ?? 3.55;
  charge += 1 / (1 + 10 ** (pH - nPk));
  charge -= 1 / (1 + 10 ** (cPk - pH));
  for (const [aa, pk] of Object.entries(POS_PK)) charge += (counts[aa] || 0) / (1 + 10 ** (pH - pk));
  for (const [aa, pk] of Object.entries(NEG_PK)) charge -= (counts[aa] || 0) / (1 + 10 ** (pk - pH));
  return charge;
}

export function isoelectricPoint(seq) {
  let lo = 0, hi = 14;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (chargeAtPH(seq, mid) > 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export function sequenceProperties(seq) {
  const n = seq.length;
  let mw = 18.01524, gravy = 0, arom = 0;
  for (const c of seq) {
    mw += MASS[c];
    gravy += KD[c];
    if ("FWY".includes(c)) arom++;
  }
  return {
    "Length (aa)": n,
    "Mol. weight (kDa)": +(mw / 1000).toFixed(2),
    "Isoelectric point": +isoelectricPoint(seq).toFixed(2),
    "Net charge (pH 7.4)": +chargeAtPH(seq, 7.4).toFixed(2),
    GRAVY: +(gravy / n).toFixed(3),
    Aromaticity: +(arom / n).toFixed(3),
  };
}

export function composition(seq) {
  const counts = {};
  for (const c of seq) counts[c] = (counts[c] || 0) + 1;
  const rows = Object.entries(counts)
    .map(([aa, k]) => ({ aa, percent: +((100 * k) / seq.length).toFixed(2), group: AA_TO_GROUP[aa] }))
    .sort((a, b) => b.percent - a.percent);
  const groups = {};
  for (const r of rows) groups[r.group] = +((groups[r.group] || 0) + r.percent).toFixed(2);
  return { rows, groups };
}

// ---------------------------------------------------------------- structure
export function confidenceLabel(v) {
  if (!Number.isFinite(v)) return "Not available";
  if (v > 90) return "Very high (>90)";
  if (v > 70) return "High (70-90)";
  if (v > 50) return "Low (50-70)";
  return "Very low (<50)";
}

/** Parse ATOM records of the first model into residues with backbone coordinates. */
export function parsePDB(text) {
  const residues = [];
  const index = new Map();
  const chains = new Set();
  let nAtoms = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("ENDMDL")) break;
    if (!line.startsWith("ATOM")) continue;
    const altLoc = line[16];
    if (altLoc !== " " && altLoc !== "A" && altLoc !== undefined) continue;
    const name = line.slice(12, 16).trim();
    const resn = line.slice(17, 20).trim();
    const chain = line[21] || "A";
    const resi = parseInt(line.slice(22, 26), 10);
    const icode = line[26] || " ";
    const x = parseFloat(line.slice(30, 38)), y = parseFloat(line.slice(38, 46)), z = parseFloat(line.slice(46, 54));
    const b = parseFloat(line.slice(60, 66));
    if (!(resn in AA3) || [x, y, z].some(Number.isNaN)) continue;
    nAtoms++;
    chains.add(chain);
    const key = `${chain}:${resi}${icode}`;
    let r = index.get(key);
    if (!r) {
      r = { chain, resi, resn, aa: AA3[resn], atoms: {}, b: NaN };
      index.set(key, r);
      residues.push(r);
    }
    r.atoms[name] = [x, y, z];
    if (name === "CA") r.b = b;
  }
  return { residues: residues.filter((r) => r.atoms.CA), nAtoms, nChains: chains.size };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.sqrt(dot(a, a));
const dist3 = (a, b) => norm(sub(a, b));

/** Dihedral angle in degrees for points p0-p1-p2-p3 (IUPAC sign convention). */
export function dihedral(p0, p1, p2, p3) {
  const b0 = sub(p0, p1);
  let b1 = sub(p2, p1);
  const b2 = sub(p3, p2);
  const n1 = norm(b1);
  b1 = [b1[0] / n1, b1[1] / n1, b1[2] / n1];
  const k0 = dot(b0, b1), k2 = dot(b2, b1);
  const v = [b0[0] - k0 * b1[0], b0[1] - k0 * b1[1], b0[2] - k0 * b1[2]];
  const w = [b2[0] - k2 * b1[0], b2[1] - k2 * b1[1], b2[2] - k2 * b1[2]];
  return (Math.atan2(dot(cross(b1, v), w), dot(v, w)) * 180) / Math.PI;
}

function assignSSE(phi, psi) {
  const n = phi.length;
  let sse = new Array(n).fill("Coil");
  for (let i = 0; i < n; i++) {
    if (phi[i] == null || psi[i] == null) continue;
    if (phi[i] >= -110 && phi[i] <= -30 && psi[i] >= -85 && psi[i] <= 0) sse[i] = "Helix";
    else if (phi[i] <= -40 && (psi[i] >= 90 || psi[i] <= -170)) sse[i] = "Sheet";
  }
  // drop runs that are too short to be real elements
  const minRun = { Helix: 4, Sheet: 3 };
  let i = 0;
  while (i < n) {
    let j = i;
    while (j < n && sse[j] === sse[i]) j++;
    if (sse[i] !== "Coil" && j - i < minRun[sse[i]]) for (let k = i; k < j; k++) sse[k] = "Coil";
    i = j;
  }
  return sse;
}

export function analyzeStructure(pdbText) {
  const { residues: res, nAtoms, nChains } = parsePDB(pdbText);
  if (!res.length) throw new Error("No protein atoms found in the structure.");

  let plddt = res.map((r) => Number.isFinite(r.b) ? r.b : null);
  let finitePlddt = plddt.filter(Number.isFinite);
  if (finitePlddt.length && Math.max(...finitePlddt) <= 1 + 1e-6) plddt = plddt.map((v) => v == null ? null : v * 100); // some models use 0-1
  finitePlddt = plddt.filter(Number.isFinite);

  const n = res.length;
  const phi = new Array(n).fill(null), psi = new Array(n).fill(null);
  const linked = (a, b) => a.chain === b.chain && a.atoms.C && b.atoms.N && dist3(a.atoms.C, b.atoms.N) < 2.0;
  for (let i = 0; i < n; i++) {
    const r = res[i];
    if (i > 0 && linked(res[i - 1], r) && res[i - 1].atoms.C && r.atoms.N && r.atoms.CA && r.atoms.C)
      phi[i] = dihedral(res[i - 1].atoms.C, r.atoms.N, r.atoms.CA, r.atoms.C);
    if (i < n - 1 && linked(r, res[i + 1]) && r.atoms.N && r.atoms.CA && r.atoms.C && res[i + 1].atoms.N)
      psi[i] = dihedral(r.atoms.N, r.atoms.CA, r.atoms.C, res[i + 1].atoms.N);
  }
  const sse = assignSSE(phi, psi);

  const residues = res.map((r, i) => ({
    resi: r.resi, chain: r.chain, aa: r.aa,
    plddt: plddt[i] == null ? null : +plddt[i].toFixed(2), conf: confidenceLabel(plddt[i]), sse: sse[i],
    phi: phi[i] == null ? null : +phi[i].toFixed(1), psi: psi[i] == null ? null : +psi[i].toFixed(1),
  }));

  // C-alpha distance matrix and radius of gyration
  const ca = res.map((r) => r.atoms.CA);
  const dist = new Float32Array(n * n);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const d = dist3(ca[i], ca[j]);
    dist[i * n + j] = d; dist[j * n + i] = d;
  }
  const c = [0, 1, 2].map((k) => ca.reduce((s, p) => s + p[k], 0) / n);
  const rg = Math.sqrt(ca.reduce((s, p) => s + dot(sub(p, c), sub(p, c)), 0) / n);

  // contiguous low-confidence stretches (pLDDT < 50, >= 5 residues)
  const lowRegions = [];
  let start = null;
  for (let i = 0; i <= n; i++) {
    const v = i < n ? plddt[i] : 100;
    if (v != null && v < 50 && start === null) start = i;
    else if ((v == null || v >= 50) && start !== null) {
      if (i - start >= 5) lowRegions.push([res[start].resi, res[i - 1].resi]);
      start = null;
    }
  }

  return {
    residues, dist, n, rg, nAtoms, nChains, lowRegions,
    meanPlddt: finitePlddt.length ? finitePlddt.reduce((a, b) => a + b, 0) / finitePlddt.length : null,
    sseFraction: Object.fromEntries(["Helix", "Sheet", "Coil"].map((k) => [k, (100 * sse.filter((s) => s === k).length) / n])),
  };
}

export function residuesToCSV(residues) {
  const head = "Residue,Chain,AA,pLDDT,Confidence,SSE,Phi,Psi";
  return [head, ...residues.map((r) => [r.resi, r.chain, r.aa, r.plddt, `"${r.conf}"`, r.sse, r.phi ?? "", r.psi ?? ""].join(","))].join("\n");
}
