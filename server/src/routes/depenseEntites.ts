import { Router } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Dépense HT BAT GE / BAT GE TRANSFO RENO, agrégée depuis le Dashboard Achat
// (script/generer_depense_entites.py → data/depenseEntites.json).
export const depenseEntitesRouter = Router();
depenseEntitesRouter.get("/", (_req, res) => {
  try {
    res.json(JSON.parse(fs.readFileSync(path.join(__dirname, "../data/depenseEntites.json"), "utf8")));
  } catch {
    res.status(404).json({ error: "depenseEntites.json absent" });
  }
});
