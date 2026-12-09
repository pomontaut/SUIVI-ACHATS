import { Router, type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prisma } from "../lib/prisma.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Suivi des contrats fournisseurs par chantier (revue mensuelle, section 2).
// Une ligne = un chantier ; une colonne = une famille d'achat (libre).

function parseValeurs(v: string | null | undefined): Record<string, string> {
  try {
    const o = JSON.parse(v ?? "{}");
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

function serialize<T extends { valeurs: string }>(ligne: T) {
  return { ...ligne, valeurs: parseValeurs(ligne.valeurs) };
}

/** Importe le tableau Excel « Suivi des contrats fournisseurs » (BAT GE) la
 * première fois : ne fait rien si l'entité a déjà des colonnes. */
export async function seedContrats(): Promise<void> {
  const entite = "BAT GE";
  if ((await prisma.contratColonne.count({ where: { entite } })) > 0) return;
  const file = path.join(__dirname, "../data/contratsBatGe.json");
  if (!fs.existsSync(file)) return;
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as {
    colonnes: string[];
    lignes: { chantier: string; valeurs: Record<string, string> }[];
  };
  const idParLabel = new Map<string, string>();
  for (const [i, label] of data.colonnes.entries()) {
    const col = await prisma.contratColonne.create({ data: { entite, label, ordre: i } });
    idParLabel.set(label, col.id);
  }
  for (const [i, l] of data.lignes.entries()) {
    const valeurs: Record<string, string> = {};
    for (const [label, v] of Object.entries(l.valeurs)) {
      const id = idParLabel.get(label);
      if (id) valeurs[id] = v;
    }
    await prisma.contratLigne.create({
      data: { entite, chantier: l.chantier, statutProjet: "En cours", valeurs: JSON.stringify(valeurs), ordre: i },
    });
  }
}

export const contratsRouter = Router();

// Express 4 ne capte pas les erreurs des handlers async : on les renvoie
// en 500 plutôt que de laisser une promesse rejetée arrêter le serveur.
function h(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

contratsRouter.get("/", h(async (req, res) => {
  const entite = String(req.query.entite ?? "BAT GE");
  const [colonnes, lignes] = await Promise.all([
    prisma.contratColonne.findMany({ where: { entite }, orderBy: [{ ordre: "asc" }, { createdAt: "asc" }] }),
    prisma.contratLigne.findMany({ where: { entite }, orderBy: [{ ordre: "asc" }, { createdAt: "asc" }] }),
  ]);
  res.json({ colonnes, lignes: lignes.map(serialize) });
}));

contratsRouter.post("/colonnes", h(async (req, res) => {
  const entite = String(req.body?.entite ?? "BAT GE");
  const label = String(req.body?.label ?? "").trim() || "Nouvelle colonne";
  const last = await prisma.contratColonne.findFirst({ where: { entite }, orderBy: { ordre: "desc" } });
  const col = await prisma.contratColonne.create({ data: { entite, label, ordre: (last?.ordre ?? -1) + 1 } });
  res.status(201).json(col);
}));

contratsRouter.put("/colonnes/:id", h(async (req, res) => {
  const label = String(req.body?.label ?? "").trim();
  if (!label) {
    res.status(400).json({ error: "label requis" });
    return;
  }
  const col = await prisma.contratColonne.update({ where: { id: req.params.id }, data: { label } });
  res.json(col);
}));

contratsRouter.delete("/colonnes/:id", h(async (req, res) => {
  const col = await prisma.contratColonne.delete({ where: { id: req.params.id } });
  // Retire les valeurs de cette colonne des lignes de l'entité.
  const lignes = await prisma.contratLigne.findMany({ where: { entite: col.entite } });
  for (const l of lignes) {
    const v = parseValeurs(l.valeurs);
    if (col.id in v) {
      delete v[col.id];
      await prisma.contratLigne.update({ where: { id: l.id }, data: { valeurs: JSON.stringify(v) } });
    }
  }
  res.status(204).end();
}));

contratsRouter.post("/lignes", h(async (req, res) => {
  const entite = String(req.body?.entite ?? "BAT GE");
  const last = await prisma.contratLigne.findFirst({ where: { entite }, orderBy: { ordre: "desc" } });
  const ligne = await prisma.contratLigne.create({
    data: { entite, chantier: req.body?.chantier ?? null, statutProjet: "En cours", ordre: (last?.ordre ?? -1) + 1 },
  });
  res.status(201).json(serialize(ligne));
}));

contratsRouter.put("/lignes/:id", h(async (req, res) => {
  const body = req.body ?? {};
  const data: Record<string, unknown> = {};
  if ("chantier" in body) data.chantier = body.chantier ?? null;
  if ("statutProjet" in body) {
    data.statutProjet = body.statutProjet ?? null;
    // Le statut d'évaluation n'a de sens que pour un projet clôturé.
    if (body.statutProjet !== "Clôturé") data.statutEvaluation = null;
  }
  if ("statutEvaluation" in body) data.statutEvaluation = body.statutEvaluation ?? null;
  if (body.valeurs && typeof body.valeurs === "object") {
    // Fusion côté serveur : le client n'envoie que les cellules modifiées.
    const current = await prisma.contratLigne.findUnique({ where: { id: req.params.id } });
    const merged = { ...parseValeurs(current?.valeurs), ...body.valeurs };
    for (const [k, v] of Object.entries(merged)) if (v === null || v === "") delete merged[k];
    data.valeurs = JSON.stringify(merged);
  }
  const ligne = await prisma.contratLigne.update({ where: { id: req.params.id }, data });
  res.json(serialize(ligne));
}));

contratsRouter.delete("/lignes/:id", h(async (req, res) => {
  await prisma.contratLigne.delete({ where: { id: req.params.id } });
  res.status(204).end();
}));
