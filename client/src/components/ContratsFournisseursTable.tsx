import { useEffect, useState } from "react";
import { exportToExcel } from "../lib/excelExport";
import type { NoteFournisseur } from "./EvaluationsFournisseurs";

// Tableau « Suivi des contrats fournisseurs » : une ligne par chantier, une
// colonne par famille d'achat (colonnes libres, ajoutées / renommées /
// supprimées par l'utilisateur). Statut du projet (En cours / Clôturé) et,
// une fois clôturé, statut de l'évaluation fournisseur.

export interface ContratColonne {
  id: string;
  label: string;
  ordre: number;
}

export interface ContratLigne {
  id: string;
  chantier: string | null;
  statutProjet: string | null;
  statutEvaluation: string | null;
  valeurs: Record<string, string>;
}

const STATUTS_PROJET = ["En cours", "Clôturé"];
const STATUTS_EVALUATION = ["À évaluer", "Évaluation en cours", "Évalué"];

async function req<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/contrats${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} /api/contrats${path} -> ${res.status}`);
  return res.status === 204 ? (undefined as T) : res.json();
}

function couleurNote(note: number): string {
  if (note >= 3.5) return "#3B6D11";
  if (note < 2) return "#A32D2D";
  if (note < 2.5) return "#854F0B";
  return "#185FA5";
}

export function NoteBadge({ note, title }: { note: number; title?: string }) {
  const c = couleurNote(note);
  return (
    <span title={title} className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap" style={{ color: c, background: `${c}1A` }}>
      {note.toLocaleString("fr-CH", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
    </span>
  );
}

function Cellule({ value, onSave, placeholder }: { value: string; onSave: (v: string) => void; placeholder?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input
      className="w-full bg-transparent px-1 py-1 text-xs rounded focus:bg-white focus:outline focus:outline-1 focus:outline-indigo-400"
      value={v}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onSave(v.trim())}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

export function ContratsFournisseursTable({
  entite,
  titre,
  noteDe,
}: {
  entite: string;
  titre: string;
  noteDe?: (fournisseur: string) => NoteFournisseur | null;
}) {
  const [colonnes, setColonnes] = useState<ContratColonne[]>([]);
  const [lignes, setLignes] = useState<ContratLigne[]>([]);
  const [chargement, setChargement] = useState(true);
  const [filtre, setFiltre] = useState<"tous" | "En cours" | "Clôturé">("tous");
  const [confirmLigne, setConfirmLigne] = useState<string | null>(null);

  useEffect(() => {
    setChargement(true);
    req<{ colonnes: ContratColonne[]; lignes: ContratLigne[] }>(`?entite=${encodeURIComponent(entite)}`)
      .then((d) => {
        setColonnes(d.colonnes);
        setLignes(d.lignes);
      })
      .finally(() => setChargement(false));
  }, [entite]);

  async function majLigne(id: string, patch: Partial<Omit<ContratLigne, "valeurs">> & { valeurs?: Record<string, string> }) {
    setLignes((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const next = { ...l, ...patch, valeurs: patch.valeurs ? { ...l.valeurs, ...patch.valeurs } : l.valeurs };
        if (patch.statutProjet && patch.statutProjet !== "Clôturé") next.statutEvaluation = null;
        return next;
      }),
    );
    const saved = await req<ContratLigne>(`/lignes/${id}`, "PUT", patch);
    setLignes((prev) => prev.map((l) => (l.id === id ? saved : l)));
  }

  async function ajouterLigne() {
    const l = await req<ContratLigne>("/lignes", "POST", { entite });
    setLignes((prev) => [...prev, l]);
  }

  async function supprimerLigne(id: string) {
    setLignes((prev) => prev.filter((l) => l.id !== id));
    setConfirmLigne(null);
    await req<void>(`/lignes/${id}`, "DELETE");
  }

  async function ajouterColonne() {
    const label = window.prompt("Nom de la nouvelle colonne (famille d'achat) :");
    if (!label?.trim()) return;
    const c = await req<ContratColonne>("/colonnes", "POST", { entite, label: label.trim() });
    setColonnes((prev) => [...prev, c]);
  }

  async function renommerColonne(c: ContratColonne) {
    const label = window.prompt("Nouveau nom de la colonne :", c.label);
    if (!label?.trim() || label.trim() === c.label) return;
    const saved = await req<ContratColonne>(`/colonnes/${c.id}`, "PUT", { label: label.trim() });
    setColonnes((prev) => prev.map((x) => (x.id === c.id ? saved : x)));
  }

  async function supprimerColonne(c: ContratColonne) {
    if (!window.confirm(`Supprimer la colonne « ${c.label} » et toutes ses valeurs ?`)) return;
    setColonnes((prev) => prev.filter((x) => x.id !== c.id));
    await req<void>(`/colonnes/${c.id}`, "DELETE");
  }

  function telechargerExcel() {
    const rows = lignes.map((l) => {
      const r: Record<string, string> = {
        Chantier: l.chantier ?? "",
        "Statut projet": l.statutProjet ?? "",
        "Statut évaluation fournisseur": l.statutProjet === "Clôturé" ? l.statutEvaluation ?? "" : "",
      };
      for (const c of colonnes) r[c.label] = l.valeurs[c.id] ?? "";
      return r;
    });
    const date = new Date().toISOString().slice(0, 10);
    exportToExcel(rows, "Suivi des contrats", `Suivi_des_contrats_fournisseurs_${entite.replace(/\s+/g, "_")}_${date}`);
  }

  const visibles = filtre === "tous" ? lignes : lignes.filter((l) => (l.statutProjet ?? "En cours") === filtre);
  const nbClos = lignes.filter((l) => l.statutProjet === "Clôturé").length;
  const nbAEvaluer = lignes.filter((l) => l.statutProjet === "Clôturé" && l.statutEvaluation !== "Évalué").length;

  if (chargement) return <p className="text-xs text-slate-500 py-4">Chargement…</p>;

  return (
    <div className="rounded-lg border border-slate-300 bg-white shadow-sm p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">{titre}</h3>
          <p className="text-xs text-slate-400">
            {lignes.length} chantier(s) · {nbClos} clôturé(s)
            {nbAEvaluer > 0 && <span className="text-amber-700"> · {nbAEvaluer} évaluation(s) fournisseur à faire</span>}
            {noteDe && " · la pastille donne la dernière note d'évaluation du fournisseur (Dashboard Achat)"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input text-xs" value={filtre} onChange={(e) => setFiltre(e.target.value as typeof filtre)}>
            <option value="tous">Tous les projets</option>
            <option value="En cours">En cours</option>
            <option value="Clôturé">Clôturés</option>
          </select>
          <button className="text-xs px-2.5 py-1.5 rounded-md border border-slate-300 hover:bg-slate-50" onClick={ajouterColonne}>
            + Colonne
          </button>
          <button className="text-xs px-2.5 py-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700" onClick={telechargerExcel}>
            Télécharger en Excel
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="text-xs border-collapse">
          <thead>
            <tr className="bg-slate-100 text-slate-600">
              <th className="sticky left-0 z-10 bg-slate-100 border border-slate-200 px-2 py-1.5 text-left min-w-[160px]">Chantier</th>
              <th className="border border-slate-200 px-2 py-1.5 text-left min-w-[100px]">Statut projet</th>
              <th className="border border-slate-200 px-2 py-1.5 text-left min-w-[150px]">Statut évaluation fournisseur</th>
              {colonnes.map((c) => (
                <th key={c.id} className="border border-slate-200 px-2 py-1.5 text-left min-w-[130px] group">
                  <div className="flex items-center justify-between gap-1">
                    <button className="text-left hover:text-indigo-700" title="Renommer" onClick={() => renommerColonne(c)}>
                      {c.label}
                    </button>
                    <button
                      className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-600"
                      title="Supprimer la colonne"
                      onClick={() => supprimerColonne(c)}
                    >
                      ✕
                    </button>
                  </div>
                </th>
              ))}
              <th className="border border-slate-200 px-1 py-1.5 w-8">
                <button className="text-indigo-700 font-bold text-sm" title="Ajouter une colonne" onClick={ajouterColonne}>
                  +
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((l) => {
              const clos = l.statutProjet === "Clôturé";
              return (
                <tr key={l.id} className={clos ? "bg-slate-50 text-slate-500" : ""}>
                  <td className="sticky left-0 z-10 bg-inherit border border-slate-200 font-medium" style={{ background: clos ? "#f8fafc" : "#fff" }}>
                    <Cellule value={l.chantier ?? ""} placeholder="Nom du chantier" onSave={(v) => majLigne(l.id, { chantier: v || null })} />
                  </td>
                  <td className="border border-slate-200 px-1">
                    <select
                      className={`w-full bg-transparent text-xs py-1 rounded font-medium ${clos ? "text-slate-600" : "text-indigo-700"}`}
                      value={l.statutProjet ?? "En cours"}
                      onChange={(e) => majLigne(l.id, { statutProjet: e.target.value })}
                    >
                      {STATUTS_PROJET.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </td>
                  <td className="border border-slate-200 px-1">
                    {clos ? (
                      <select
                        className={`w-full bg-transparent text-xs py-1 rounded ${l.statutEvaluation === "Évalué" ? "text-emerald-700" : "text-amber-700 font-medium"}`}
                        value={l.statutEvaluation ?? ""}
                        onChange={(e) => majLigne(l.id, { statutEvaluation: e.target.value || null })}
                      >
                        <option value="">— choisir —</option>
                        {STATUTS_EVALUATION.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="px-1 text-slate-300">—</span>
                    )}
                  </td>
                  {colonnes.map((c) => {
                    const val = l.valeurs[c.id] ?? "";
                    const note = val && noteDe ? noteDe(val) : null;
                    return (
                      <td key={c.id} className="border border-slate-200">
                        <div className="flex items-center gap-1 pr-1">
                          <Cellule value={val} onSave={(v) => majLigne(l.id, { valeurs: { [c.id]: v } })} />
                          {note && <NoteBadge note={note.note} title={`${note.nom} — note ${note.annee}`} />}
                        </div>
                      </td>
                    );
                  })}
                  <td className="border border-slate-200 text-center">
                    {confirmLigne === l.id ? (
                      <span className="whitespace-nowrap">
                        <button className="text-red-600 font-medium px-1" onClick={() => supprimerLigne(l.id)}>Oui</button>
                        <button className="text-slate-500 px-1" onClick={() => setConfirmLigne(null)}>Non</button>
                      </span>
                    ) : (
                      <button className="text-slate-300 hover:text-red-600 px-1" title="Supprimer la ligne" onClick={() => setConfirmLigne(l.id)}>
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button className="mt-2 text-sm text-indigo-700 hover:underline font-medium" onClick={ajouterLigne}>
        + Ajouter un chantier
      </button>
    </div>
  );
}
