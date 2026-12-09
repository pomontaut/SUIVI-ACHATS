import { Router } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Notes d'évaluation fournisseurs reprises du Dashboard Achat
// (https://sla-s-ance-de-lancement-achat-production.up.railway.app/) :
// - l'historique (secteur BAT GE, qui inclut BAT GE TRANSFO RENO) est copié
//   dans data/evaluationsBatGe.json ;
// - les évaluations saisies dans son formulaire (table Supabase
//   evaluations_formulaire, entités « BAT GE » et « BAT GE TRANSFO RENO »)
//   sont lues en direct si SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont
//   définies, puis combinées comme le fait le Dashboard (moyenne pondérée
//   par le nombre d'évaluateurs, par fournisseur et par année).

interface EvalRecord {
  nom: string;
  annee: number;
  note: number;
  nbEvaluateurs: number;
  type: string;
  famille: string;
}

interface FormulaireRow {
  fournisseur_nom?: string;
  entite?: string;
  moyenne?: number | string | null;
  evaluateur?: string;
  famille?: string;
  created_at?: string;
  annee_evaluation?: number | null;
}

function normNom(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[\s\-'.,&()]/g, "").toUpperCase();
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function chargerHistorique(): EvalRecord[] {
  const file = path.join(__dirname, "../data/evaluationsBatGe.json");
  if (!fs.existsSync(file)) return [];
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as {
    nom: string; annee: number; note: number | null; nbEvaluateurs: number | null; type: string; categorie: string; famille: string;
  }[];
  return raw
    .filter((r) => r.note != null)
    .map((r) => ({
      nom: r.nom,
      annee: r.annee,
      note: r.note as number,
      nbEvaluateurs: r.nbEvaluateurs ?? 1,
      type: r.type,
      famille: r.famille || r.categorie || "",
    }));
}

async function chargerFormulaire(): Promise<{ rows: FormulaireRow[]; statut: string }> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { rows: [], statut: "non configuré" };
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/evaluations_formulaire?select=*&entite=like.BAT%20GE*`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return { rows: [], statut: `erreur ${res.status}` };
    return { rows: (await res.json()) as FormulaireRow[], statut: "ok" };
  } catch (e) {
    return { rows: [], statut: `erreur ${(e as Error).message}` };
  }
}

function fusionner(base: EvalRecord[], formulaire: FormulaireRow[]): EvalRecord[] {
  const out = base.map((r) => ({ ...r }));
  const index = new Map<string, number>();
  out.forEach((r, i) => index.set(`${normNom(r.nom)}|${r.annee}`, i));
  const nomParNorm = new Map<string, string>();
  for (const r of base) if (!nomParNorm.has(normNom(r.nom))) nomParNorm.set(normNom(r.nom), r.nom);

  const groupes = new Map<string, { nom: string; annee: number; famille: string; notes: number[]; evaluateurs: Set<string> }>();
  for (const e of formulaire) {
    const note = e.moyenne == null ? NaN : Number(e.moyenne);
    if (Number.isNaN(note) || !e.fournisseur_nom) continue;
    const annee = e.annee_evaluation ?? new Date(e.created_at ?? "").getFullYear();
    if (!annee || Number.isNaN(annee)) continue;
    const nom = nomParNorm.get(normNom(e.fournisseur_nom)) ?? e.fournisseur_nom;
    const k = `${normNom(nom)}|${annee}`;
    const g = groupes.get(k) ?? { nom, annee, famille: e.famille ?? "", notes: [], evaluateurs: new Set<string>() };
    g.notes.push(note);
    if (e.evaluateur?.trim()) g.evaluateurs.add(e.evaluateur.trim().toLowerCase());
    groupes.set(k, g);
  }
  for (const [k, g] of groupes) {
    const moy = g.notes.reduce((a, b) => a + b, 0) / g.notes.length;
    const n = g.evaluateurs.size || 1;
    const i = index.get(k);
    if (i == null) {
      out.push({ nom: g.nom, annee: g.annee, note: r2(moy), nbEvaluateurs: n, type: "Fournisseur", famille: g.famille });
    } else {
      const h = out[i];
      h.note = r2((h.note * h.nbEvaluateurs + moy * n) / (h.nbEvaluateurs + n));
      h.nbEvaluateurs += n;
    }
  }
  return out;
}

export const evaluationsRouter = Router();

evaluationsRouter.get("/", async (_req, res) => {
  const historique = chargerHistorique();
  const { rows, statut } = await chargerFormulaire();
  res.json({ records: fusionner(historique, rows), formulaire: statut, nbFormulaire: rows.length });
});
