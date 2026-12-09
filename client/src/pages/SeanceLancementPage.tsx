import { useEffect, useMemo, useState } from "react";
import { EditableTable, type ColumnDef } from "../components/EditableTable";
import { useResource } from "../hooks/useResource";
import { exportSheetsToExcel } from "../lib/excelExport";
import type { SeanceLancement, SeanceLot } from "../types";

// Séance de lancement achat : fiche du chantier (reprise des lignes 1 à 26
// de l'onglet « suivi HA » du modèle Excel) + détail des lots à suivre
// (modèle « Lancement achats »). Chaque séance démarre vierge.

type Champ = { key: string; label: string; type?: "date" | "url"; liste?: string[] };

const ACHETEURS = ["Anaëlle Morland", "Imane Kandy", "Pierre-Olivier Montaut", "Stephen Ralph"];
const CENTRES_TRAVAUX = ["PIASIO HTP", "ERTEC", "COLAS JURA NEUCHATEL", "COLAS LEMAN", "COLAS GENEVE", "AMIANTE EXIT"];
const TYPES_OUVRAGE = ["CAD", "Terrassement", "No Dig", "Ferroviaire-Tram", "Aménagement extérieur", "Voirie-réseau", "Désamiantage", "Autoroutier", "Démolition", "Autres"];
const TYPES_CONTRAT = ["Publique", "Privé", "Consortium privé", "Consortium publique", "Autres"];

const BLOCS: { titre: string; champs: Champ[] }[] = [
  {
    titre: "Séance",
    champs: [
      { key: "acheteur", label: "Acheteur projet", liste: ACHETEURS },
      { key: "date", label: "Date de la séance", type: "date" },
      { key: "numChantier", label: "N° chantier" },
      { key: "nomChantier", label: "Nom du chantier" },
      { key: "numSla", label: "N° SLA" },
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
      { key: "centreTravaux", label: "Centre travaux", liste: CENTRES_TRAVAUX },
      { key: "typeOuvrage", label: "Type d'ouvrage", liste: TYPES_OUVRAGE },
      { key: "typeContrat", label: "Type de contrat", liste: TYPES_CONTRAT },
      { key: "dateDemarrage", label: "Date de démarrage", type: "date" },
      { key: "dateLivraisonOuvrage", label: "Date de livraison de l'ouvrage", type: "date" },
      { key: "montantCommande", label: "Montant prise de commande (k CHF)" },
      { key: "garantie", label: "Garantie demandée (ans)" },
      { key: "penalite", label: "Pénalité de retard" },
    ],
  },
  {
    titre: "Liens utiles",
    champs: [
      { key: "lienContratheque", label: "Contrathèque", type: "url" },
      { key: "lienOutilCommande", label: "Outil passation bon de commande", type: "url" },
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
];

function lireChamps(s: SeanceLancement | undefined): Record<string, string> {
  try {
    return JSON.parse(s?.champs || "{}");
  } catch {
    return {};
  }
}

function titreSeance(s: SeanceLancement): string {
  const c = lireChamps(s);
  const t = [c.numChantier, c.nomChantier].filter(Boolean).join(" – ");
  if (t) return t;
  const d = s.createdAt ? new Date(s.createdAt).toLocaleDateString("fr-CH") : "";
  return `Nouvelle séance ${d}`.trim();
}

function ChampInput({ champ, value, onSave }: { champ: Champ; value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const listId = champ.liste ? `liste-${champ.key}` : undefined;
  return (
    <label className="block">
      <span className="text-xs text-slate-500">{champ.label}</span>
      <div className="flex items-center gap-1">
        <input
          className="input w-full"
          type={champ.type === "date" ? "date" : champ.type === "url" ? "url" : "text"}
          list={listId}
          value={v}
          placeholder={champ.type === "url" ? "https://…" : undefined}
          onChange={(e) => {
            setV(e.target.value);
            if (champ.type === "date") onSave(e.target.value);
          }}
          onBlur={() => champ.type !== "date" && v !== value && onSave(v.trim())}
        />
        {champ.type === "url" && value && (
          <a href={value} target="_blank" rel="noreferrer" className="text-xs text-indigo-700 hover:underline whitespace-nowrap">
            Ouvrir
          </a>
        )}
      </div>
      {champ.liste && (
        <datalist id={listId}>
          {champ.liste.map((o) => (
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

  const triees = useMemo(
    () => [...seances.rows].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")),
    [seances.rows],
  );
  const seance = triees.find((s) => s.id === selection) ?? triees[0];
  const champs = lireChamps(seance);
  const lotsSeance = seance ? lots.rows.filter((l) => l.seanceId === seance.id) : [];

  async function nouvelleSeance() {
    await seances.add({ champs: "{}" });
    setSelection(null); // la plus récente (la nouvelle) s'affiche
    setConfirmSuppr(false);
  }

  function majChamp(key: string, value: string) {
    if (!seance) return;
    const next = { ...lireChamps(seance), [key]: value };
    if (!value) delete next[key];
    seances.update(seance.id, { champs: JSON.stringify(next) });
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
    const fiche = BLOCS.flatMap((b) => b.champs.map((c) => ({ Rubrique: b.titre, Champ: c.label, Valeur: champs[c.key] ?? "" })));
    const detail = lotsSeance.map((l) => ({
      Chantier: l.chantier ?? "",
      "Interlocuteur travaux": l.interlocuteur ?? "",
      "Lots à suivre": l.lot ?? "",
      Acheteur: l.acheteur ?? "",
      "Date livraison (estimative)": l.dateLivraison ?? "",
      Quantité: l.quantite ?? "",
      "Budget (CHF)": l.budget ?? "",
      Remarques: l.remarques ?? "",
      Suivi: l.suivi ?? "",
    }));
    const nom = [champs.numChantier, champs.nomChantier].filter(Boolean).join("_") || "vierge";
    exportSheetsToExcel(
      [
        { name: "Fiche chantier", rows: fiche },
        { name: "Lancement achats", rows: detail.length ? detail : [{ Chantier: "", "Interlocuteur travaux": "", "Lots à suivre": "", Acheteur: "", "Date livraison (estimative)": "", Quantité: "", "Budget (CHF)": "", Remarques: "", Suivi: "" }] },
      ],
      `Seance_lancement_achat_${nom.replace(/[^\p{L}\p{N}_-]+/gu, "_")}`,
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
          {seance && (
            <button className="text-sm px-3 py-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700" onClick={telechargerExcel}>
              Télécharger en Excel
            </button>
          )}
        </div>
      </div>

      {!seance ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
          Aucune séance pour l'instant. Cliquez sur « + Nouvelle séance » pour ouvrir une fiche vierge.
        </div>
      ) : (
        <>
          <div className="rounded-lg border border-slate-300 bg-white shadow-sm p-4 space-y-5">
            <h3 className="text-base font-semibold text-indigo-700">Fiche chantier</h3>
            {BLOCS.map((b) => (
              <div key={b.titre}>
                <h4 className="text-sm font-semibold text-slate-700 mb-2">{b.titre}</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                  {b.champs.map((c) => (
                    <ChampInput key={`${seance.id}-${c.key}`} champ={c} value={champs[c.key] ?? ""} onSave={(v) => majChamp(c.key, v)} />
                  ))}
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
