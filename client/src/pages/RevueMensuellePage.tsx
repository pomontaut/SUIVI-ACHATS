import { useEffect, useMemo, useState } from "react";
import { makeResource } from "../api";
import { EditableTable, type ColumnDef } from "../components/EditableTable";
import { StatTile } from "../components/StatTile";
import { ContratsFournisseursTable } from "../components/ContratsFournisseursTable";
import { EvaluationsFournisseurs, useEvaluationsFournisseurs } from "../components/EvaluationsFournisseurs";
import { Card, EmptyLine, chf } from "../components/dashboardUi";
import { useResource } from "../hooks/useResource";
import { kpis } from "../lib/dashboard";
import { formatFrDateDisplay, parseFrDate } from "../lib/dates";
import { isClos } from "../lib/etape";
import type { NonConformite, Operation, RevuePoint, Transverse } from "../types";

// Revue mensuelle Achats avec les directeurs d'entité : une vue consolidée
// et une vue par entité. Les chiffres sont calculés à partir de
// l'Opérationnel ; seuls les points saisis à la main (faits marquants,
// contrats cadres / eShop, marché, IA) sont stockés (table RevuePoint).

type PerimetreId = "achats" | "bat-ge" | "gc";

const PERIMETRES: { id: PerimetreId; label: string; entite: string; match: (ent: string | null) => boolean }[] = [
  { id: "achats", label: "Revue Achats", entite: "ACHATS", match: () => true },
  // BAT GE inclut la Transformation Rénovation GE (comme dans le Dashboard Achat).
  { id: "bat-ge", label: "Revue BAT GE + Transfo Réno", entite: "BAT GE", match: (ent) => norm(ent) === "BAT GE" || norm(ent).includes("TRANSFO") },
  { id: "gc", label: "Revue GC", entite: "GC", match: (ent) => norm(ent) === "GC" },
];

// Étapes à partir desquelles le fournisseur est choisi : le sujet n'est
// plus une consultation en cours mais une commande en préparation.
const ETAPES_APRES_ADJUDICATION = ["rédaction commande", "classement", "confirmation de commande", "sujets transverses", "rédaction pv technique", "livraison"];

const STATUTS_FAITS = ["Bonne nouvelle", "Point d'attention", "Décision attendue"];
const STATUTS_CONTRATS = ["Actif", "À renouveler", "En négociation", "Nouveau", "À résilier"];
const STATUTS_MARCHE = ["Hausse", "Stable", "Baisse"];
const STATUTS_IA = ["Idée", "En test", "Déployé"];

function norm(v: string | null | undefined): string {
  return (v ?? "").trim().toUpperCase();
}

function num(v: string | null | undefined): number {
  const n = parseFloat(String(v ?? ""));
  return Number.isNaN(n) ? 0 : n;
}

function moisCourant(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function moisPrecedent(mois: string): string {
  const [y, m] = mois.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function libelleMois(mois: string): string {
  const [y, m] = mois.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("fr-CH", { month: "long", year: "numeric" });
}

function dansLeMois(date: string | null | undefined, mois: string): boolean {
  const d = parseFrDate(date);
  if (!d) return false;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` === mois;
}

function isAdjuge(o: Operation): boolean {
  const e = (o.etape ?? "").toLowerCase();
  return Boolean(o.dateCmd?.trim()) || e === "commande" || ETAPES_APRES_ADJUDICATION.some((x) => e.includes(x));
}

function isContratCadre(o: Operation): boolean {
  return o.comment === "Accord cadre utilisé" || o.typeBudget === "Budget contrat cadre";
}

function isTransverseClos(t: Transverse): boolean {
  const s = `${t.statut ?? ""} ${t.prec ?? ""} ${t.action ?? ""}`.toLowerCase();
  return s.includes("clôturé") || s.includes("cloturé");
}

function fmtChf(v: string | null | undefined): string {
  const n = parseFloat(String(v ?? ""));
  return Number.isNaN(n) ? "—" : chf(n);
}

export function RevueMensuellePage() {
  const [perimetreId, setPerimetreId] = useState<PerimetreId>("achats");
  const [mois, setMois] = useState(moisCourant);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [ncs, setNcs] = useState<NonConformite[]>([]);
  const [transverses, setTransverses] = useState<Transverse[]>([]);
  const [chargement, setChargement] = useState(true);
  const points = useResource<RevuePoint>("revue-points", {});

  useEffect(() => {
    Promise.all([
      makeResource<Operation>("operations").list(),
      makeResource<NonConformite>("non-conformites").list(),
      makeResource<Transverse>("transverses").list(),
    ])
      .then(([ops, nc, tr]) => {
        setOperations(ops);
        setNcs(nc);
        setTransverses(tr);
      })
      .finally(() => setChargement(false));
  }, []);

  const perimetre = PERIMETRES.find((p) => p.id === perimetreId)!;

  const data = useMemo(() => {
    const ops = operations.filter((o) => perimetre.match(o.ent));
    const commandesMois = ops.filter((o) => dansLeMois(o.dateCmd, mois));
    const k = kpis(commandesMois);
    const cadreMois = commandesMois.filter(isContratCadre);
    const montantCadre = cadreMois.reduce((s, o) => s + num(o.montant), 0);
    return {
      nouveauxBesoins: ops.filter((o) => dansLeMois(o.date, mois)).length,
      commandesMois,
      montantMois: k.montant,
      gainMois: k.gain,
      enCours: ops.filter((o) => !isClos(o.etape)).length,
      ncMois: ncs.filter((n) => perimetre.match(n.ent) && dansLeMois(n.date, mois)).length,
      consultations: ops.filter((o) => !isClos(o.etape) && !isAdjuge(o)),
      cadreMois,
      montantCadre,
      partCadre: k.montant > 0 ? Math.round((montantCadre / k.montant) * 100) : null,
      projetsIt: transverses.filter((t) => t.type === "Projet IT" && !isTransverseClos(t) && (perimetre.id === "achats" || perimetre.match(t.ent))),
    };
  }, [operations, ncs, transverses, perimetre, mois]);

  function pointsDe(section: string): RevuePoint[] {
    return points.rows.filter((p) => p.mois === mois && p.entite === perimetre.entite && p.section === section);
  }

  async function reprendreMoisPrecedent(section: string) {
    const prec = moisPrecedent(mois);
    const aCopier = points.rows.filter((p) => p.mois === prec && p.entite === perimetre.entite && p.section === section);
    for (const p of aCopier) {
      await points.add({
        mois,
        entite: perimetre.entite,
        section,
        sujet: p.sujet,
        detail: p.detail,
        statut: p.statut,
        responsable: p.responsable,
        echeance: p.echeance,
        montant: p.montant,
      });
    }
  }

  function tablePoints(section: string, columns: ColumnDef<RevuePoint>[], addLabel: string, avecReprise = false) {
    const rows = pointsDe(section);
    const nbPrec = points.rows.filter((p) => p.mois === moisPrecedent(mois) && p.entite === perimetre.entite && p.section === section).length;
    return (
      <div>
        {avecReprise && rows.length === 0 && nbPrec > 0 && (
          <button className="mb-2 text-xs text-indigo-700 hover:underline" onClick={() => reprendreMoisPrecedent(section)}>
            Reprendre les {nbPrec} point(s) de {libelleMois(moisPrecedent(mois))}
          </button>
        )}
        <EditableTable
          columns={columns}
          rows={rows}
          onUpdate={points.update}
          onDelete={points.remove}
          onAdd={() => points.add({ mois, entite: perimetre.entite, section })}
          addLabel={addLabel}
        />
      </div>
    );
  }

  if (chargement || points.loading) return <p className="p-4 text-slate-500">Chargement…</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
          {PERIMETRES.map((p) => (
            <button
              key={p.id}
              onClick={() => setPerimetreId(p.id)}
              className={`px-3 py-1.5 text-sm font-medium rounded-md ${
                p.id === perimetreId ? "bg-white shadow-sm text-indigo-700" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Mois de la revue
          <input type="month" className="input w-40" value={mois} onChange={(e) => e.target.value && setMois(e.target.value)} />
        </label>
      </div>

      <h2 className="text-lg font-semibold">
        {perimetre.label} — {libelleMois(mois)}
        {perimetre.id === "achats" && <span className="ml-2 text-sm font-normal text-slate-500">(toutes entités)</span>}
      </h2>

      {/* 1. Synthèse du mois */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-indigo-700">1. Synthèse du mois</h3>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <StatTile label="Nouveaux besoins" value={String(data.nouveauxBesoins)} sub="reçus dans le mois" />
          <StatTile label="Commandes passées" value={String(data.commandesMois.length)} sub="date de commande dans le mois" />
          <StatTile label="Montant commandé" value={`CHF ${chf(data.montantMois)}`} />
          <StatTile label="Gains / Pertes" value={`${data.gainMois >= 0 ? "+" : ""}CHF ${chf(data.gainMois)}`} sub="sur les commandes du mois" />
          <StatTile label="Sujets en cours" value={String(data.enCours)} sub="non clôturés, à date" />
          <StatTile label="Non-conformités" value={String(data.ncMois)} sub="ouvertes dans le mois" />
        </div>
        <Card title="Faits marquants" subtitle="Bonnes nouvelles, points d'attention et décisions attendues du directeur">
          {tablePoints(
            "synthese",
            [
              { key: "statut", label: "Type", type: "select", options: STATUTS_FAITS, width: "150px" },
              { key: "sujet", label: "Fait marquant", width: "280px" },
              { key: "detail", label: "Détail", width: "320px" },
              { key: "montant", label: "Impact (CHF)", type: "num", width: "110px" },
              { key: "responsable", label: "Responsable", width: "130px", singleLine: true },
            ],
            "+ Ajouter un fait marquant",
          )}
        </Card>
        <Card title="Autres" subtitle="Autres points à signaler ne relevant pas des faits marquants">
          {tablePoints(
            "autres",
            [
              { key: "sujet", label: "Sujet", width: "280px" },
              { key: "detail", label: "Détail", width: "430px" },
              { key: "responsable", label: "Responsable", width: "130px", singleLine: true },
            ],
            "+ Ajouter un point",
          )}
        </Card>
      </section>

      {/* 2. Consultations et adjudications */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-indigo-700">2. Consultations et adjudications en cours</h3>
        {perimetre.id === "bat-ge" && <ContratsEtEvaluationsBatGe />}
        <Card title={`Consultations en cours (${data.consultations.length})`} subtitle="Sujets non clôturés, pas encore adjugés (à date)">
          <OperationsTable rows={data.consultations} mode="consultation" />
        </Card>
        <Card title={`Adjudications du mois (${data.commandesMois.length})`} subtitle="Commandes passées dans le mois">
          <OperationsTable rows={data.commandesMois} mode="commande" />
        </Card>
      </section>

      {/* 3. Contrats cadres et eShop */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-indigo-700">3. Contrats cadres et eShop</h3>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <StatTile label="Commandes sur contrat cadre" value={String(data.cadreMois.length)} sub="dans le mois" />
          <StatTile label="Montant sur contrat cadre" value={`CHF ${chf(data.montantCadre)}`} />
          <StatTile label="Part du montant commandé" value={data.partCadre === null ? "—" : `${data.partCadre} %`} />
        </div>
        <Card title="Contrats cadres et catalogues eShop" subtitle="Renouvellements, négociations, nouveaux catalogues">
          {tablePoints(
            "contrats",
            [
              { key: "sujet", label: "Contrat / catalogue", width: "220px" },
              { key: "statut", label: "Statut", type: "select", options: STATUTS_CONTRATS, width: "130px" },
              { key: "detail", label: "Fournisseur / remarque", width: "280px" },
              { key: "echeance", label: "Échéance", type: "date", width: "100px" },
              { key: "montant", label: "Volume annuel (CHF)", type: "num", width: "130px" },
              { key: "responsable", label: "Responsable", width: "130px", singleLine: true },
            ],
            "+ Ajouter un contrat ou catalogue",
            true,
          )}
        </Card>
      </section>

      {/* 4. Marché */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-indigo-700">4. Marché</h3>
        <Card title="Tendances prix et disponibilité" subtitle="Par famille d'achat : évolution, délais, impact sur les chantiers et les offres">
          {tablePoints(
            "marche",
            [
              { key: "sujet", label: "Famille / matière", width: "200px" },
              { key: "statut", label: "Tendance prix", type: "select", options: STATUTS_MARCHE, width: "110px" },
              { key: "montant", label: "Variation (%)", type: "num", width: "100px" },
              { key: "detail", label: "Impact et action", width: "380px" },
            ],
            "+ Ajouter une famille",
            true,
          )}
        </Card>
      </section>

      {/* 5. Autres - IA */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-indigo-700">5. Autres – IA</h3>
        {data.projetsIt.length > 0 && (
          <Card title={`Projets IT en cours (${data.projetsIt.length})`} subtitle="Repris de l'onglet Transverse">
            <ul className="text-sm text-slate-700 space-y-1">
              {data.projetsIt.map((t) => (
                <li key={t.id}>
                  <b>{t.nom || "Sans titre"}</b>
                  {t.action && <span className="text-slate-500"> — {t.action}</span>}
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title="Sujets IA et autres points" subtitle="Cas d'usage, tests, déploiements">
          {tablePoints(
            "ia",
            [
              { key: "sujet", label: "Sujet", width: "220px" },
              { key: "detail", label: "Description", width: "320px" },
              { key: "statut", label: "Avancement", type: "select", options: STATUTS_IA, width: "110px" },
              { key: "responsable", label: "Responsable", width: "130px", singleLine: true },
              { key: "echeance", label: "Échéance", type: "date", width: "100px" },
            ],
            "+ Ajouter un sujet",
            true,
          )}
        </Card>
      </section>
    </div>
  );
}

function OperationsTable({ rows, mode }: { rows: Operation[]; mode: "consultation" | "commande" }) {
  if (rows.length === 0) {
    return <EmptyLine text={mode === "consultation" ? "Aucune consultation en cours" : "Aucune commande ce mois-ci"} />;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-200">
            <th className="py-1.5 pr-2">Entité</th>
            <th className="py-1.5 pr-2">Chantier</th>
            <th className="py-1.5 pr-2">Fourniture</th>
            <th className="py-1.5 pr-2">Précision</th>
            {mode === "consultation" ? <th className="py-1.5 pr-2">Étape</th> : <th className="py-1.5 pr-2">Fournisseur</th>}
            <th className="py-1.5 pr-2 text-right">Budget (CHF)</th>
            <th className="py-1.5 pr-2 text-right">{mode === "consultation" ? "Meilleure offre (CHF)" : "Montant (CHF)"}</th>
            <th className="py-1.5 pr-2">{mode === "consultation" ? "Retour max." : "Date commande"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id} className="border-b border-slate-100 align-top">
              <td className="py-1.5 pr-2 whitespace-nowrap">{o.ent}</td>
              <td className="py-1.5 pr-2">{[o.chant, o.nom].filter(Boolean).join(" – ")}</td>
              <td className="py-1.5 pr-2">{o.fourn}</td>
              <td className="py-1.5 pr-2">{o.prec}</td>
              <td className="py-1.5 pr-2">{mode === "consultation" ? o.etape : o.fournisseur}</td>
              <td className="py-1.5 pr-2 text-right whitespace-nowrap">{fmtChf(o.budget)}</td>
              <td className="py-1.5 pr-2 text-right whitespace-nowrap">{fmtChf(o.montant)}</td>
              <td className="py-1.5 pr-2 whitespace-nowrap">{formatFrDateDisplay(mode === "consultation" ? o.retourMax : o.dateCmd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ContratsEtEvaluationsBatGe() {
  const evaluations = useEvaluationsFournisseurs();
  return (
    <>
      <ContratsFournisseursTable
        entite="BAT GE"
        titre="Suivi des contrats fournisseurs — BAT GE et Transformation Rénovation GE"
        noteDe={evaluations.chargement ? undefined : evaluations.noteDe}
      />
      <EvaluationsFournisseurs data={evaluations} />
    </>
  );
}
