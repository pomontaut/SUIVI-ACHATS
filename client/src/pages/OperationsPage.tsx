import { parseNum } from "../lib/num";
import { useState } from "react";
import { EditableTable, type ColumnDef, type QuickFilter } from "../components/EditableTable";
import { PrioBadge } from "../components/PrioBadge";
import { VuCheckbox } from "../components/VuCheckbox";
import { ChantierPicker } from "../components/ChantierPicker";
import { FournisseurPicker } from "../components/FournisseurPicker";
import { ConsultationPicker } from "../components/ConsultationPicker";
import { useResource } from "../hooks/useResource";
import { useOptions } from "../hooks/useOptions";
import { isAtt, isClos } from "../lib/etape";
import { isAutoPrioType, operationNeedsWarning, operationPrio, prioRank } from "../lib/priority";
import { ALERTE_ROW_CLASS, ETAPE_CLOTURE, alerteOperation, champsManquants, circuitDe, etapeCourante, etapePrecedente, etapeSuivante, type Circuit } from "../lib/workflow";
import type { Operation } from "../types";

const BESOIN_ANNULE = "Besoin annulé";

const PRIO_ROW_BORDER: Record<string, string> = {
  P0: "border-l-4 !border-l-red-400",
  P1: "border-l-4 !border-l-amber-400",
};

// Étapes à repérer visuellement d'un coup d'œil dans la liste déroulante.
const ETAPE_COLOR: Record<string, string> = {
  "Confirmation de commande": "!bg-red-100 !text-red-800 hover:!bg-red-100",
  "Classement commande Lisa": "!bg-green-100 !text-green-800 hover:!bg-green-100",
};

/** Gain/perte = Montant - Budget (négatif = économie, positif = dépassement,
 * cohérent avec le signe attendu par gainPct ci-dessous). Calculé
 * automatiquement dès que le budget et le montant sont tous les deux
 * renseignés ; retourne null sinon (saisie manuelle conservée dans ce cas). */
function autoGain(budget: string | null, montant: string | null): string | null {
  const b = parseNum(budget ?? "");
  const m = parseNum(montant ?? "");
  if (Number.isNaN(b) || Number.isNaN(m)) return null;
  return String(Math.round((m - b) * 100) / 100);
}

/** Reprend le calcul de gainPct de l'outil d'origine : pourcentage
 * d'économie (positif) ou de dépassement (négatif) par rapport au budget.
 * Priorité au gain calculé en direct depuis budget/montant (cohérent avec
 * la colonne Gain/perte et avec dashboard.ts), à défaut la valeur stockée. */
function gainPct(o: Operation): number | null {
  const budget = parseNum(o.budget ?? "");
  if (Number.isNaN(budget) || budget === 0) return null;
  const auto = autoGain(o.budget, o.montant);
  const gain = parseNum(auto ?? o.gain ?? "");
  if (Number.isNaN(gain)) return null;
  return Math.round(((-gain / budget) * 100) * 10) / 10;
}

export function OperationsPage() {
  const opts = useOptions();
  const [hideClosed, setHideClosed] = useState(false);
  const { rows, add, update, remove, loading } = useResource<Operation>("operations", {
    prio: "P2",
    ent: opts.ENTITES[0] ?? "",
    type: opts.TYPES_OP[0] ?? "",
    fourn: opts.FOURNITURES[0] ?? "",
    etape: opts.ETAPES[0] ?? "",
  });

  const columns: ColumnDef<Operation>[] = [
    {
      key: "vuDate",
      label: "✓ Vu",
      width: "40px",
      noFilter: true,
      render: (o) => <VuCheckbox vuDate={o.vuDate} onChange={(v) => update(o.id, { vuDate: v })} />,
    },
    {
      key: "etape",
      id: "etapeStatut",
      label: "Statut",
      width: "80px",
      render: (o) => (
        <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${isClos(o.etape) ? "bg-green-100 text-green-800" : "bg-blue-100 text-blue-800"}`}>
          {isClos(o.etape) ? "Clôturé" : "En cours"}
        </span>
      ),
      filterValue: (o) => (isClos(o.etape) ? "Clôturé" : "En cours"),
    },
    {
      key: "prio",
      label: "Priorité",
      width: "90px",
      // Calculée automatiquement (échéance retourMax pour l'exploitation,
      // retour pour la soumission / Suivi SLA) : lecture seule pour ces
      // types, éditable manuellement pour les autres (ex. Devis PV).
      render: (o) =>
        isAutoPrioType(o.type) ? (
          <PrioBadge prio={operationPrio(o)} warning={operationNeedsWarning(o)} />
        ) : (
          <select className="input" value={o.prio ?? ""} onChange={(e) => update(o.id, { prio: e.target.value })}>
            <option value=""></option>
            {opts.PRIOS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        ),
      filterValue: (o) => operationPrio(o),
    },
    { key: "date", label: "Date", type: "date", width: "80px" },
    { key: "dem", label: "Demandeur", width: "110px", singleLine: true },
    { key: "ent", label: "Entité", type: "select", options: opts.ENTITES, width: "80px" },
    {
      key: "chant",
      label: "N° Chantier",
      width: "140px",
      render: (o) => (
        <ChantierPicker
          numero={o.chant}
          onSelect={(numero, nom) => update(o.id, nom !== null ? { chant: numero, nom } : { chant: numero })}
        />
      ),
    },
    { key: "nom", label: "Nom du chantier", width: "160px" },
    { key: "type", label: "Type", type: "select", options: opts.TYPES_OP, width: "120px" },
    { key: "impl", label: "Impl.", type: "select", options: opts.IMPL, width: "70px" },
    { key: "fourn", label: "Fournitures", type: "select", options: opts.FOURNITURES, width: "130px" },
    { key: "prec", label: "Précisions", width: "140px" },
    {
      key: "etape",
      id: "etapeSelect",
      label: "Étape",
      type: "select",
      options: opts.ETAPES,
      width: "170px",
      render: (o) => {
        const circuit = circuitDe(o);
        if (circuit && !isClos(o.etape)) return <EtapeCircuit o={o} circuit={circuit} onChange={(etape) => update(o.id, { etape })} />;
        return (
        <select
          className={`input ${ETAPE_COLOR[o.etape ?? ""] ?? ""}`}
          value={o.etape ?? ""}
          onChange={(e) => update(o.id, { etape: e.target.value })}
        >
          <option value=""></option>
          {opts.ETAPES.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
        );
      },
      filterValue: (o) => {
        const circuit = circuitDe(o);
        return circuit && !isClos(o.etape) ? etapeCourante(o, circuit).nom : (o.etape ?? "");
      },
    },
    {
      key: "consult",
      label: "Consultation",
      width: "170px",
      render: (o) => <ConsultationPicker value={o.consult} onChange={(v) => update(o.id, { consult: v })} />,
      filterValue: (o) => o.consult ?? "",
    },
    { key: "rem", label: "Remarques", width: "150px" },
    { key: "launch", label: "Lancement", type: "date", width: "80px" },
    { key: "retour", label: "Retour", type: "date", width: "80px" },
    { key: "retourMax", label: "Retour max", type: "date", width: "80px" },
    {
      key: "dateCmd",
      label: "Date cmd",
      type: "date",
      width: "80px",
      // Une date de commande n'a de sens que pour les sujets exploitation
      // (les autres types - soumission, Suivi SLA, Transverse... - ne
      // passent pas de commande à proprement parler) : affiché en lecture
      // seule "N/A" pour ne pas laisser croire qu'une saisie est attendue.
      render: (o) =>
        isAutoPrioType(o.type) !== "exploitation" ? (
          <span className="text-slate-400 italic" title="Non applicable (uniquement pour les sujets exploitation)">N/A</span>
        ) : (
          <input
            className="input"
            defaultValue={o.dateCmd ?? ""}
            placeholder="jj/mm/aa"
            onBlur={(e) => { if (e.target.value !== (o.dateCmd ?? "")) update(o.id, { dateCmd: e.target.value }); }}
          />
        ),
      filterValue: (o) => (isAutoPrioType(o.type) !== "exploitation" ? "N/A" : (o.dateCmd ?? "")),
    },
    { key: "dateLivraison", label: "Date livraison", type: "date", width: "90px" },
    { key: "numCmd", label: "N° cmd", width: "80px" },
    {
      key: "budget",
      label: "Budget",
      type: "num",
      width: "80px",
      render: (o) => (
        <input
          className="input"
          defaultValue={o.budget ?? ""}
          onBlur={(e) => {
            if (e.target.value === (o.budget ?? "")) return;
            const patch: Partial<Operation> = { budget: e.target.value };
            const g = autoGain(e.target.value, o.montant);
            if (g !== null) patch.gain = g;
            update(o.id, patch);
          }}
        />
      ),
    },
    { key: "typeBudget", label: "Type budget", type: "select", options: opts.BUDGET_TYPE_OPTS, width: "150px" },
    {
      key: "montant",
      label: "Montant",
      type: "num",
      width: "90px",
      render: (o) => (
        <input
          className="input"
          defaultValue={o.montant ?? ""}
          onBlur={(e) => {
            if (e.target.value === (o.montant ?? "")) return;
            const patch: Partial<Operation> = { montant: e.target.value };
            const g = autoGain(o.budget, e.target.value);
            if (g !== null) patch.gain = g;
            update(o.id, patch);
          }}
        />
      ),
    },
    {
      key: "gain",
      label: "Gain/perte",
      width: "80px",
      filterValue: (o) => autoGain(o.budget, o.montant) ?? (o.gain ?? ""),
      render: (o) => {
        const auto = autoGain(o.budget, o.montant);
        if (auto !== null) {
          return <span className="text-slate-600" title="Calculé automatiquement (Montant − Budget)">{auto}</span>;
        }
        return (
          <input
            className="input"
            defaultValue={o.gain ?? ""}
            onBlur={(e) => { if (e.target.value !== (o.gain ?? "")) update(o.id, { gain: e.target.value }); }}
          />
        );
      },
    },
    {
      key: "gain",
      id: "gainPct",
      label: "Gain/perte %",
      width: "80px",
      render: (o) => {
        const pct = gainPct(o);
        return <span className={pct !== null && pct < 0 ? "text-red-700" : pct !== null && pct > 0 ? "text-green-700" : "text-slate-400"}>{pct !== null ? `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%` : "—"}</span>;
      },
      noFilter: true,
    },
    { key: "tco", label: "TCO", type: "select", options: opts.TCO_OPTS, width: "60px" },
    {
      key: "fournisseur",
      label: "Fournisseur",
      width: "150px",
      render: (o) => <FournisseurPicker value={o.fournisseur} onChange={(v) => update(o.id, { fournisseur: v })} />,
      filterValue: (o) => o.fournisseur ?? "",
    },
    { key: "typeActionAchat", label: "Type action achat", type: "select", options: opts.COMMENT_OPTS, width: "180px" },
    { key: "comment", label: "Commentaire", type: "select", options: opts.COMMENT_OPTS, width: "180px" },
  ];

  // Reprend les filtres rapides de l'outil d'origine (opFilter) : chaque
  // prédicat respecte en plus l'interrupteur "Masquer clôturés" (opHideClos),
  // qui peut se combiner à n'importe quel filtre rapide.
  const withHide = (pred: (o: Operation) => boolean) => (o: Operation) => (!hideClosed || !isClos(o.etape)) && pred(o);
  const quickFilters: QuickFilter<Operation>[] = [
    { label: "Alertes", predicate: withHide((o) => alerteOperation(o) !== null) },
    { label: "Urgent (P0/P1)", predicate: withHide((o) => prioRank(operationPrio(o)) <= 1 && !isClos(o.etape)) },
    { label: "Actif", predicate: withHide((o) => !isClos(o.etape)) },
    { label: "Clôturé", predicate: withHide((o) => isClos(o.etape)) },
    { label: "En attente", predicate: withHide((o) => isAtt(o.etape)) },
    { label: "BAT GE", predicate: withHide((o) => (o.ent ?? "").toUpperCase().includes("GE")) },
    { label: "BAT VD", predicate: withHide((o) => (o.ent ?? "").toUpperCase().includes("VD")) },
    { label: "GC", predicate: withHide((o) => (o.ent ?? "").toUpperCase() === "GC") },
    { label: "EG", predicate: withHide((o) => (o.ent ?? "").toUpperCase() === "EG") },
  ];

  // « Besoin annulé » (Commentaire ou Type action achat) clôture le sujet.
  const updateOp = (id: string, patch: Partial<Operation>) => {
    if (patch.comment === BESOIN_ANNULE || patch.typeActionAchat === BESOIN_ANNULE) patch = { ...patch, etape: ETAPE_CLOTURE };
    return update(id, patch);
  };

  if (loading) return <p className="p-4 text-slate-500">Chargement…</p>;

  return (
    <div>
      <h2 className="text-lg font-semibold mb-3">Suivi opérationnel des achats ({rows.length})</h2>
      <AlertesPanel rows={rows} />
      <EditableTable
        columns={columns}
        rows={rows}
        onUpdate={updateOp}
        onDelete={remove}
        onAdd={add}
        searchFields={["nom", "dem", "chant", "fourn", "fournisseur", "prec"]}
        quickFilters={quickFilters}
        defaultQuickFilter="Actif"
        extraToggle={{ label: "Masquer clôturés", active: hideClosed, onToggle: () => setHideClosed((h) => !h) }}
        rowClassName={(o) => {
          if (isClos(o.etape)) return "";
          const alerte = alerteOperation(o);
          return `${PRIO_ROW_BORDER[operationPrio(o)] ?? ""} ${alerte ? ALERTE_ROW_CLASS[alerte.niveau] : ""}`;
        }}
      />
    </div>
  );
}

/** Étape d'un sujet suivi par un circuit : l'étape n'est plus choisie dans
 * une liste, elle avance avec le bouton « Valider » (bloqué tant que les
 * champs obligatoires de l'étape ne sont pas remplis). */
function EtapeCircuit({ o, circuit, onChange }: { o: Operation; circuit: Circuit; onChange: (etape: string) => void }) {
  const { index, nom } = etapeCourante(o, circuit);
  const manque = champsManquants(o, circuit);
  const suivante = etapeSuivante(o, circuit);
  const precedente = etapePrecedente(o, circuit);
  const bloque = manque.length > 0;
  return (
    <div className="flex flex-col gap-1 min-w-[160px]">
      <span className="text-[11px] font-medium text-slate-700" title={circuit.label}>
        <span className="text-slate-400">{index + 1}/{circuit.etapes.length}</span> {nom}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={bloque}
          onClick={() => onChange(suivante)}
          title={bloque ? `À compléter avant de valider : ${manque.join(", ")}` : `Passer à : ${suivante}`}
          className={`text-[11px] px-2 py-0.5 rounded font-medium ${
            bloque ? "bg-slate-100 text-slate-400 cursor-not-allowed" : "bg-emerald-600 text-white hover:bg-emerald-700"
          }`}
        >
          Valider ✓
        </button>
        {precedente && (
          <button
            type="button"
            className="text-[11px] text-slate-400 hover:text-slate-700"
            title={`Revenir à : ${precedente}`}
            onClick={() => window.confirm(`Revenir à l'étape « ${precedente} » ?`) && onChange(precedente)}
          >
            ↩
          </button>
        )}
      </div>
      {bloque && <span className="text-[10px] text-red-700 leading-tight">Manque : {manque.join(", ")}</span>}
    </div>
  );
}

/** Notifications : sujets surlignés en rouge (non conformes, confirmation
 * de commande en retard, soumission échue) ou en jaune (livraison à
 * valider, fournisseurs à relancer). */
function AlertesPanel({ rows }: { rows: Operation[] }) {
  const [ouvert, setOuvert] = useState(false);
  const alertes = rows
    .map((o) => ({ o, a: alerteOperation(o) }))
    .filter((x): x is { o: Operation; a: NonNullable<ReturnType<typeof alerteOperation>> } => x.a !== null)
    .sort((x, y) => (x.a.niveau === y.a.niveau ? 0 : x.a.niveau === "rouge" ? -1 : 1));
  if (alertes.length === 0) return null;
  const rouges = alertes.filter((x) => x.a.niveau === "rouge").length;
  const jaunes = alertes.length - rouges;
  return (
    <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3">
      <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOuvert((v) => !v)}>
        <span className="text-sm font-semibold text-slate-800">
          🔔 {alertes.length} notification(s) :{" "}
          {rouges > 0 && <span className="text-red-700">{rouges} en rouge</span>}
          {rouges > 0 && jaunes > 0 && " · "}
          {jaunes > 0 && <span className="text-yellow-700">{jaunes} en jaune</span>}
        </span>
        <span className="text-xs text-slate-500">{ouvert ? "Masquer" : "Voir le détail"} (filtre rapide « Alertes »)</span>
      </button>
      {ouvert && (
        <ul className="mt-2 space-y-1 text-xs">
          {alertes.map(({ o, a }) => (
            <li key={o.id} className="flex gap-2">
              <span className={`mt-1 inline-block h-2 w-2 shrink-0 rounded-full ${a.niveau === "rouge" ? "bg-red-500" : "bg-yellow-400"}`} />
              <span>
                <b>{[o.ent, o.chant, o.nom].filter(Boolean).join(" · ") || "Sans chantier"}</b>
                {o.prec && <span className="text-slate-500"> — {o.prec}</span>} : {a.message}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
