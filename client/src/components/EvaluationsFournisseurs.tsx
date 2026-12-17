import { useEffect, useMemo, useState } from "react";
import { exportToExcel } from "../lib/excelExport";
import { NoteBadge } from "./ContratsFournisseursTable";

// Notes d'évaluation fournisseurs BAT GE (y c. Transformation Rénovation GE)
// reprises du Dashboard Achat via /api/evaluations-fournisseurs.

export interface EvalRecord {
  nom: string;
  annee: number;
  note: number;
  nbEvaluateurs: number;
  type: string;
  famille: string;
}

export interface NoteFournisseur {
  nom: string;
  annee: number;
  note: number;
}

export const ANNEE_EN_COURS = 2026;

const MOTS_IGNORES = new Set(["AFAIRE", "ENCONSULTATION", "BATOUHRS"]);

export function normNom(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[\s\-'.,&()?]/g, "").toUpperCase();
}

export function useEvaluationsFournisseurs() {
  const [records, setRecords] = useState<EvalRecord[]>([]);
  const [formulaire, setFormulaire] = useState<string>("");
  const [chargement, setChargement] = useState(true);

  useEffect(() => {
    fetch("/api/evaluations-fournisseurs")
      .then((r) => (r.ok ? r.json() : { records: [], formulaire: `erreur ${r.status}` }))
      .then((d: { records: EvalRecord[]; formulaire: string }) => {
        setRecords(d.records);
        setFormulaire(d.formulaire);
      })
      .catch(() => setFormulaire("erreur"))
      .finally(() => setChargement(false));
  }, []);

  // Dernière note connue par fournisseur (nom normalisé).
  const derniere = useMemo(() => {
    const m = new Map<string, EvalRecord>();
    for (const r of records) {
      const k = normNom(r.nom);
      const cur = m.get(k);
      if (!cur || r.annee > cur.annee) m.set(k, r);
    }
    return m;
  }, [records]);

  /** Retrouve la note d'un fournisseur saisi librement (ex : « VIGIER » pour
   * « VIGIER CIMENT SA ») : nom identique, sinon nom évalué qui commence par
   * le texte saisi ; la plus récente l'emporte. */
  const noteDe = useMemo(() => {
    const cache = new Map<string, NoteFournisseur | null>();
    return (saisie: string): NoteFournisseur | null => {
      const k = normNom(saisie.replace(/\(.*?\)/g, ""));
      if (cache.has(k)) return cache.get(k)!;
      let res: EvalRecord | null = null;
      if (k.length >= 3 && !MOTS_IGNORES.has(k)) {
        res = derniere.get(k) ?? null;
        if (!res) {
          for (const [nk, r] of derniere) {
            if (nk.startsWith(k) && (!res || r.annee > res.annee)) res = r;
          }
        }
      }
      const out = res ? { nom: res.nom, annee: res.annee, note: res.note } : null;
      cache.set(k, out);
      return out;
    };
  }, [derniere]);

  return { records, derniere, noteDe, formulaire, chargement };
}

export function EvaluationsFournisseurs({ data }: { data: ReturnType<typeof useEvaluationsFournisseurs> }) {
  // L'année en cours (2026) est toujours proposée, même sans évaluation reçue pour l'instant.
  const annees = useMemo(
    () => [...new Set([...data.records.map((r) => r.annee), ANNEE_EN_COURS])].sort((a, b) => b - a),
    [data.records],
  );
  const [annee, setAnnee] = useState<number | null>(null);
  const [recherche, setRecherche] = useState("");
  // Par défaut : 2026 s'il y a des évaluations, sinon la dernière année avec des évaluations.
  const anneeChoisie =
    annee ?? (data.records.some((r) => r.annee === ANNEE_EN_COURS) ? ANNEE_EN_COURS : Math.max(...data.records.map((r) => r.annee), ANNEE_EN_COURS));

  const lignes = useMemo(() => {
    if (anneeChoisie == null) return [];
    const precedente = new Map<string, number>();
    for (const r of data.records) if (r.annee === anneeChoisie - 1) precedente.set(normNom(r.nom), r.note);
    return data.records
      .filter((r) => r.annee === anneeChoisie)
      .map((r) => ({ ...r, noteN1: precedente.get(normNom(r.nom)) ?? null }))
      .sort((a, b) => a.note - b.note);
  }, [data.records, anneeChoisie]);

  const filtrees = recherche.trim()
    ? lignes.filter((l) => `${l.nom} ${l.famille}`.toLowerCase().includes(recherche.trim().toLowerCase()))
    : lignes;
  const moyenne = lignes.length ? lignes.reduce((s, l) => s + l.note, 0) / lignes.length : null;
  const fmt = (n: number) => n.toLocaleString("fr-CH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function telecharger() {
    exportToExcel(
      filtrees.map((l) => ({
        Fournisseur: l.nom,
        Type: l.type,
        Famille: l.famille,
        Année: l.annee,
        Note: l.note,
        "Note année précédente": l.noteN1 ?? "",
        "Nb évaluateurs": l.nbEvaluateurs,
      })),
      `Notes ${anneeChoisie}`,
      `Evaluations_fournisseurs_BAT_GE_${anneeChoisie}`,
    );
  }

  if (data.chargement) return <p className="text-xs text-slate-500 py-4">Chargement des évaluations…</p>;

  return (
    <div className="rounded-lg border border-slate-300 bg-white shadow-sm p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">Notes d'évaluation fournisseurs — BAT GE et Transformation Rénovation GE</h3>
          <p className="text-xs text-slate-400">
            Source : Dashboard Achat (note sur 4, des plus faibles aux meilleures).
            {data.formulaire === "ok"
              ? " Historique + évaluations saisies dans le formulaire."
              : " Historique uniquement : les évaluations saisies dans le formulaire du Dashboard ne sont pas encore reliées."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input text-xs" value={anneeChoisie ?? ""} onChange={(e) => setAnnee(Number(e.target.value))}>
            {annees.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
          <input className="input text-xs w-44" placeholder="Rechercher…" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
          <button className="text-xs px-2.5 py-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700" onClick={telecharger}>
            Télécharger en Excel
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
        <Mini label={`Fournisseurs évalués ${anneeChoisie ?? ""}`} value={String(lignes.length)} />
        <Mini label="Note moyenne" value={moyenne == null ? "—" : fmt(moyenne)} />
        <Mini label="Notes < 2 (à risque)" value={String(lignes.filter((l) => l.note < 2).length)} color="#A32D2D" />
        <Mini label="Notes ≥ 3,5" value={String(lignes.filter((l) => l.note >= 3.5).length)} color="#3B6D11" />
      </div>

      <div className="overflow-x-auto max-h-96 overflow-y-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-white">
            <tr className="text-left text-slate-500 border-b border-slate-200">
              <th className="py-1.5 pr-2">Fournisseur</th>
              <th className="py-1.5 pr-2">Type</th>
              <th className="py-1.5 pr-2">Famille</th>
              <th className="py-1.5 pr-2 text-center">Note</th>
              <th className="py-1.5 pr-2 text-center">Note {anneeChoisie != null ? anneeChoisie - 1 : ""}</th>
              <th className="py-1.5 pr-2 text-center">Évolution</th>
              <th className="py-1.5 pr-2 text-center">Évaluateurs</th>
            </tr>
          </thead>
          <tbody>
            {filtrees.map((l) => {
              const evo = l.noteN1 == null ? null : l.note - l.noteN1;
              return (
                <tr key={`${l.nom}-${l.annee}`} className="border-b border-slate-100">
                  <td className="py-1.5 pr-2 font-medium text-slate-700">{l.nom}</td>
                  <td className="py-1.5 pr-2">{l.type}</td>
                  <td className="py-1.5 pr-2">{l.famille}</td>
                  <td className="py-1.5 pr-2 text-center"><NoteBadge note={l.note} /></td>
                  <td className="py-1.5 pr-2 text-center">{l.noteN1 == null ? "—" : fmt(l.noteN1)}</td>
                  <td className="py-1.5 pr-2 text-center font-medium" style={{ color: evo == null || evo === 0 ? "#94a3b8" : evo > 0 ? "#3B6D11" : "#A32D2D" }}>
                    {evo == null ? "—" : `${evo > 0 ? "+" : ""}${fmt(evo)}`}
                  </td>
                  <td className="py-1.5 pr-2 text-center">{l.nbEvaluateurs}</td>
                </tr>
              );
            })}
            {filtrees.length === 0 && (
              <tr>
                <td colSpan={7} className="py-4 text-center text-slate-400">
                  {anneeChoisie === ANNEE_EN_COURS ? "Aucune évaluation 2026 reçue pour l'instant" : "Aucune évaluation"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Mini({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 text-center">
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className="text-lg font-medium" style={{ color: color ?? "#1e293b" }}>{value}</div>
    </div>
  );
}
