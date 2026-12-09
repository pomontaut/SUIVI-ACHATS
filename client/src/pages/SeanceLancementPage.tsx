import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { EditableTable, type ColumnDef } from "../components/EditableTable";
import { useResource } from "../hooks/useResource";
import { exportSheetsToExcel } from "../lib/excelExport";
import type { SeanceLancement, SeanceLot } from "../types";

// Séance de lancement achat : fiche du chantier (reprise des lignes 1 à 26
// de l'onglet « suivi HA » du modèle Excel) + détail des lots à suivre
// (modèle « Lancement achats »). Chaque séance démarre vierge en V0 ; une
// SLA réimportée (fichier Excel) pour être modifiée passe à la version
// suivante (V1, V2…).

type Champs = Record<string, string>;

type Champ = {
  key: string;
  label: string;
  type?: "date" | "url" | "textarea" | "select";
  liste?: string[];
  placeholder?: string;
  /** Champ affiché seulement si la condition est vraie. */
  visible?: (c: Champs) => boolean;
  /** Champ calculé, en lecture seule. */
  calcule?: (c: Champs) => string;
};

const ACHETEURS = ["Anaëlle Morland", "Imane Kandy", "Pierre-Olivier Montaut", "Stephen Ralph"];
const CENTRES_TRAVAUX = ["BAT GE", "TRANSFO RENO GE", "GC"];
const TYPES_CONTRAT = ["Publique", "Privé", "Consortium privé", "Consortium publique", "Autres"];

/** N° SLA : TS + n° de chantier (sans la décimale) + date de la séance + version. */
export function numeroSla(c: Champs): string {
  const num = (c.numChantier ?? "").split(".")[0].replace(/\D/g, "");
  const d = c.date ? c.date.split("-").reverse().join("") : "";
  return `TS${num || "…"}_${d || "jjmmaaaa"}_V${c.version || "0"}`;
}

const BLOCS: { titre: string; champs: Champ[]; visible?: (c: Champs) => boolean }[] = [
  {
    titre: "Séance",
    champs: [
      { key: "acheteur", label: "Acheteur projet", liste: ACHETEURS },
      { key: "date", label: "Date de la séance", type: "date" },
      { key: "numChantier", label: "N° chantier" },
      { key: "nomChantier", label: "Nom du chantier" },
      { key: "numSla", label: "N° SLA", calcule: numeroSla },
    ],
  },
  {
    titre: "Adresse de livraison du chantier",
    champs: [
      { key: "rue", label: "Rue" },
      { key: "cp", label: "CP" },
      { key: "ville", label: "Ville" },
    ],
  },
  {
    titre: "Chantier",
    champs: [
      { key: "centreTravaux", label: "Centre travaux", type: "select", liste: CENTRES_TRAVAUX },
      { key: "typeOuvrage", label: "Type d'ouvrage" },
      { key: "typeContrat", label: "Type de contrat", liste: TYPES_CONTRAT },
      { key: "dateDemarrage", label: "Date de démarrage", type: "date" },
      { key: "dateLivraisonOuvrage", label: "Date de livraison de l'ouvrage", type: "date" },
      { key: "montantCommande", label: "Montant prise de commande (k CHF)" },
      { key: "garantie", label: "Garantie demandée (ans)" },
      { key: "penalite", label: "Pénalité de retard" },
    ],
  },
  {
    titre: "Planning (projet BAT GE)",
    visible: (c) => c.centreTravaux === "BAT GE",
    champs: [
      { key: "montageGrue", label: "Montage de la grue" },
      { key: "montageCentrale", label: "Montage de la centrale" },
      { key: "dureeGo", label: "Durée des travaux de GO" },
    ],
  },
  {
    titre: "Liens utiles",
    champs: [
      { key: "lienPlans", label: "Plans", type: "url" },
      { key: "lienSoumission", label: "Lien soumission", type: "url" },
    ],
  },
  {
    titre: "Interlocuteurs (nom et e-mail)",
    champs: [
      { key: "conducteurTravaux", label: "Conducteur de travaux" },
      { key: "contremaitre", label: "Contremaître" },
      { key: "responsableCalculation", label: "Responsable calculation" },
      { key: "client", label: "Client" },
      { key: "bureauIngenieur", label: "Bureau d'ingénieur" },
      { key: "autres", label: "Autres" },
    ],
  },
  {
    titre: "Particularités du projet",
    champs: [
      {
        key: "particularites",
        label: "",
        type: "textarea",
        placeholder:
          "Documents à faire suivre, demandes spécifiques du client, type de chiffrage (forfait ou métré), validation du choix des fournisseurs par l'ingénieur, plans pas encore finalisés…",
      },
    ],
  },
  {
    titre: "Environnement et moyens du chantier",
    champs: [
      {
        key: "environnement",
        label: "",
        type: "textarea",
        placeholder: "Accès, stockage, moyens de déchargement, heures d'ouverture…",
      },
    ],
  },
];

const TOUS_CHAMPS = BLOCS.flatMap((b) => b.champs);

const COLONNES_LOTS: { key: keyof SeanceLot & string; label: string }[] = [
  { key: "chantier", label: "Chantier" },
  { key: "interlocuteur", label: "Interlocuteur travaux" },
  { key: "lot", label: "Lots à suivre" },
  { key: "acheteur", label: "Acheteur" },
  { key: "dateLivraison", label: "Date livraison (estimative)" },
  { key: "quantite", label: "Quantité" },
  { key: "budget", label: "Budget (CHF)" },
  { key: "remarques", label: "Remarques" },
  { key: "suivi", label: "Suivi" },
];

function lireChamps(s: SeanceLancement | undefined): Champs {
  try {
    return JSON.parse(s?.champs || "{}");
  } catch {
    return {};
  }
}

function titreSeance(s: SeanceLancement): string {
  const c = lireChamps(s);
  const t = [c.numChantier, c.nomChantier].filter(Boolean).join(" – ");
  const v = `V${c.version || "0"}`;
  if (t) return `${t} (${v})`;
  const d = s.createdAt ? new Date(s.createdAt).toLocaleDateString("fr-CH") : "";
  return `Nouvelle séance ${d} (${v})`.trim();
}

function texte(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return v == null ? "" : String(v).trim();
}

/** Date Excel (objet Date, n° de série ou texte jj.mm.aaaa) → aaaa-mm-jj. */
function dateIso(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  }
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v);
    if (d) return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
  }
  const s = texte(v);
  const m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

function versionDe(numSla: string): number {
  const m = numSla.match(/_V(\d+)\s*$/i);
  return m ? Number(m[1]) : 0;
}

/** Lit une SLA : soit un fichier exporté par cette page (feuilles « Fiche
 * chantier » et « Lancement achats »), soit le modèle Excel d'origine
 * (onglet « suivi HA », lignes 1 à 26). */
function lireSla(wb: XLSX.WorkBook): { champs: Champs; lots: Partial<SeanceLot>[]; version: number } {
  const champs: Champs = {};
  let lots: Partial<SeanceLot>[] = [];
  let version = 0;

  const fiche = wb.Sheets["Fiche chantier"];
  if (fiche) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(fiche);
    const parLabel = new Map(TOUS_CHAMPS.map((c) => [c.label || c.key, c]));
    const parBloc = new Map(BLOCS.filter((b) => b.champs.length === 1 && !b.champs[0].label).map((b) => [b.titre, b.champs[0]]));
    for (const r of rows) {
      const label = texte(r.Champ);
      const c = (label && parLabel.get(label)) || parBloc.get(texte(r.Rubrique));
      if (!c) continue;
      if (c.key === "numSla") {
        version = versionDe(texte(r.Valeur));
        continue;
      }
      const v = c.type === "date" ? dateIso(r.Valeur) : texte(r.Valeur);
      if (v) champs[c.key] = v;
    }
    const detail = wb.Sheets["Lancement achats"];
    if (detail) {
      lots = XLSX.utils
        .sheet_to_json<Record<string, unknown>>(detail)
        .map((r) => {
          const lot: Partial<SeanceLot> = {};
          for (const col of COLONNES_LOTS) {
            const v = texte(r[col.label]);
            if (v) (lot as Record<string, string>)[col.key] = v;
          }
          return lot;
        })
        .filter((l) => Object.keys(l).length > 0);
    }
    return { champs, lots, version };
  }

  const ws = wb.Sheets["suivi HA"] ?? wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error("Feuille introuvable");
  const cell = (addr: string) => ws[addr]?.v;
  const set = (key: string, v: unknown, date = false) => {
    const s = date ? dateIso(v) : texte(v);
    if (s) champs[key] = s;
  };
  set("acheteur", cell("C1"));
  set("date", cell("K1"), true);
  set("numChantier", cell("D5"));
  set("nomChantier", cell("E5"));
  set("rue", cell("K5"));
  set("cp", cell("K6"));
  set("ville", cell("K7"));
  set("typeOuvrage", cell("F12"));
  set("typeContrat", cell("F13"));
  set("dateDemarrage", cell("F14"), true);
  set("dateLivraisonOuvrage", cell("F15"), true);
  set("montantCommande", cell("F16"));
  set("garantie", cell("F17"));
  set("penalite", cell("F18"));
  set("conducteurTravaux", cell("F21"));
  set("contremaitre", cell("F22"));
  set("responsableCalculation", cell("F23"));
  set("client", cell("F24"));
  set("bureauIngenieur", cell("F25"));
  set("autres", cell("F26"));
  version = versionDe(texte(cell("C8")));
  return { champs, lots, version };
}

function ChampInput({ champ, value, onSave }: { champ: Champ; value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const listId = champ.liste && champ.type !== "select" ? `liste-${champ.key}` : undefined;
  const sauver = () => v !== value && onSave(v.trim());

  if (champ.type === "textarea") {
    return (
      <textarea
        className="input w-full min-h-[140px] resize-y"
        value={v}
        placeholder={champ.placeholder}
        onChange={(e) => setV(e.target.value)}
        onBlur={sauver}
      />
    );
  }

  return (
    <label className="block">
      <span className="text-xs text-slate-500">{champ.label}</span>
      <div className="flex items-center gap-1">
        {champ.type === "select" ? (
          <select className="input w-full" value={v} onChange={(e) => { setV(e.target.value); onSave(e.target.value); }}>
            <option value=""></option>
            {champ.liste?.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        ) : (
          <input
            className="input w-full"
            type={champ.type === "date" ? "date" : champ.type === "url" ? "url" : "text"}
            list={listId}
            value={v}
            placeholder={champ.type === "url" ? "https://…" : champ.placeholder}
            onChange={(e) => {
              setV(e.target.value);
              if (champ.type === "date") onSave(e.target.value);
            }}
            onBlur={() => champ.type !== "date" && sauver()}
          />
        )}
        {champ.type === "url" && value && (
          <a href={value} target="_blank" rel="noreferrer" className="text-xs text-indigo-700 hover:underline whitespace-nowrap">
            Ouvrir
          </a>
        )}
      </div>
      {listId && (
        <datalist id={listId}>
          {champ.liste!.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
    </label>
  );
}

export function SeanceLancementPage() {
  const seances = useResource<SeanceLancement>("seances-lancement", { champs: "{}" });
  const lots = useResource<SeanceLot>("seance-lots", {});
  const [selection, setSelection] = useState<string | null>(null);
  const [confirmSuppr, setConfirmSuppr] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const fichierRef = useRef<HTMLInputElement>(null);

  const triees = useMemo(
    () => [...seances.rows].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")),
    [seances.rows],
  );
  const seance = triees.find((s) => s.id === selection) ?? triees[0];
  const champs = lireChamps(seance);
  const lotsSeance = seance ? lots.rows.filter((l) => l.seanceId === seance.id) : [];

  async function nouvelleSeance() {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    await seances.add({ champs: JSON.stringify({ version: "0", date }) });
    setSelection(null); // la plus récente (la nouvelle) s'affiche
    setConfirmSuppr(false);
    setMessage(null);
  }

  function majChamp(key: string, value: string) {
    if (!seance) return;
    const next = { ...lireChamps(seance), [key]: value };
    if (!value) delete next[key];
    seances.update(seance.id, { champs: JSON.stringify(next) });
  }

  async function importerSla(file: File) {
    setMessage(null);
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const { champs: lus, lots: lotsLus, version } = lireSla(wb);
      const nouvelle: Champs = { ...lus, version: String(version + 1) };
      if (!nouvelle.date) nouvelle.date = new Date().toISOString().slice(0, 10);
      const avant = new Set(seances.rows.map((s) => s.id));
      await seances.add({ champs: JSON.stringify(nouvelle) });
      // L'id de la séance créée : celle qui n'existait pas avant l'import.
      const res = await fetch("/api/seances-lancement");
      const toutes: SeanceLancement[] = await res.json();
      const creee = toutes.find((s) => !avant.has(s.id));
      if (creee) {
        for (const l of lotsLus) await lots.add({ ...l, seanceId: creee.id });
        setSelection(creee.id);
      }
      setMessage(`SLA importée : ${numeroSla(nouvelle)} (${lotsLus.length} lot(s)).`);
    } catch (e) {
      setMessage(`Import impossible : ${(e as Error).message}`);
    } finally {
      if (fichierRef.current) fichierRef.current.value = "";
    }
  }

  async function supprimerSeance() {
    if (!seance) return;
    for (const l of lotsSeance) await lots.remove(l.id);
    await seances.remove(seance.id);
    setSelection(null);
    setConfirmSuppr(false);
  }

  function telechargerExcel() {
    if (!seance) return;
    const fiche = BLOCS.filter((b) => !b.visible || b.visible(champs)).flatMap((b) =>
      b.champs.map((c) => ({ Rubrique: b.titre, Champ: c.label, Valeur: c.calcule ? c.calcule(champs) : (champs[c.key] ?? "") })),
    );
    const vide = Object.fromEntries(COLONNES_LOTS.map((c) => [c.label, ""]));
    const detail = lotsSeance.map((l) => Object.fromEntries(COLONNES_LOTS.map((c) => [c.label, (l[c.key] as string | null) ?? ""])));
    exportSheetsToExcel(
      [
        { name: "Fiche chantier", rows: fiche },
        { name: "Lancement achats", rows: detail.length ? detail : [vide] },
      ],
      `SLA_${numeroSla(champs).replace(/[^\p{L}\p{N}_-]+/gu, "_")}`,
    );
  }

  const columns: ColumnDef<SeanceLot>[] = [
    { key: "chantier", label: "Chantier", width: "160px" },
    { key: "interlocuteur", label: "Interlocuteur travaux", width: "150px", singleLine: true },
    { key: "lot", label: "Lots à suivre", width: "180px" },
    { key: "acheteur", label: "Acheteur", width: "90px", singleLine: true },
    { key: "dateLivraison", label: "Date livraison (estimative)", width: "160px" },
    { key: "quantite", label: "Quantité", width: "110px", singleLine: true },
    { key: "budget", label: "Budget (CHF)", type: "num", width: "110px" },
    { key: "remarques", label: "Remarques", width: "260px", noFilter: true },
    { key: "suivi", label: "Suivi", width: "260px", noFilter: true },
  ];

  if (seances.loading || lots.loading) return <p className="p-4 text-slate-500">Chargement…</p>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Séance de lancement achat</h2>
        <div className="flex flex-wrap items-center gap-2">
          {triees.length > 0 && (
            <select className="input" value={seance?.id ?? ""} onChange={(e) => { setSelection(e.target.value); setConfirmSuppr(false); }}>
              {triees.map((s) => (
                <option key={s.id} value={s.id}>{titreSeance(s)}</option>
              ))}
            </select>
          )}
          <button className="text-sm px-3 py-1.5 rounded-md bg-indigo-600 text-white hover:bg-indigo-700" onClick={nouvelleSeance}>
            + Nouvelle séance
          </button>
          <button
            className="text-sm px-3 py-1.5 rounded-md border border-indigo-300 text-indigo-700 bg-white hover:bg-indigo-50"
            title="Réimporter une SLA (Excel) pour la modifier : elle passe à la version suivante"
            onClick={() => fichierRef.current?.click()}
          >
            Importer une SLA
          </button>
          <input
            ref={fichierRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && importerSla(e.target.files[0])}
          />
          {seance && (
            <button className="text-sm px-3 py-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700" onClick={telechargerExcel}>
              Télécharger en Excel
            </button>
          )}
        </div>
      </div>

      {message && <p className="text-sm rounded-md bg-indigo-50 border border-indigo-200 px-3 py-2 text-indigo-800">{message}</p>}

      {!seance ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
          Aucune séance pour l'instant. Cliquez sur « + Nouvelle séance » pour ouvrir une fiche vierge, ou importez une SLA existante.
        </div>
      ) : (
        <>
          <div className="rounded-lg border border-slate-300 bg-white shadow-sm p-4 space-y-5">
            <h3 className="text-base font-semibold text-indigo-700">Fiche chantier</h3>
            {BLOCS.filter((b) => !b.visible || b.visible(champs)).map((b) => (
              <div key={b.titre}>
                <h4 className="text-sm font-semibold text-slate-700 mb-2">{b.titre}</h4>
                <div className={b.champs.length === 1 && b.champs[0].type === "textarea" ? "" : "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3"}>
                  {b.champs.map((c) =>
                    c.calcule ? (
                      <div key={c.key}>
                        <span className="text-xs text-slate-500">{c.label}</span>
                        <div className="input w-full bg-slate-50 font-medium text-slate-700" title="Généré automatiquement (n° de chantier, date de la séance, version)">
                          {c.calcule(champs)}
                        </div>
                      </div>
                    ) : (
                      <ChampInput key={`${seance.id}-${c.key}`} champ={c} value={champs[c.key] ?? ""} onSave={(v) => majChamp(c.key, v)} />
                    ),
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-lg border border-slate-300 bg-white shadow-sm p-4">
            <h3 className="text-base font-semibold text-indigo-700 mb-3">Lancement achats — lots à suivre</h3>
            <EditableTable
              columns={columns}
              rows={lotsSeance}
              onUpdate={lots.update}
              onDelete={lots.remove}
              onAdd={() =>
                lots.add({
                  seanceId: seance.id,
                  chantier: [champs.numChantier, champs.nomChantier].filter(Boolean).join(" – ") || null,
                  interlocuteur: champs.conducteurTravaux || null,
                })
              }
              addLabel="+ Ajouter un lot"
            />
          </div>

          <div className="text-right">
            {confirmSuppr ? (
              <span className="text-sm">
                Supprimer cette séance et ses lots ?{" "}
                <button className="text-red-600 font-medium mx-1" onClick={supprimerSeance}>Oui</button>
                <button className="text-slate-500" onClick={() => setConfirmSuppr(false)}>Non</button>
              </span>
            ) : (
              <button className="text-xs text-slate-400 hover:text-red-600" onClick={() => setConfirmSuppr(true)}>
                Supprimer la séance
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
