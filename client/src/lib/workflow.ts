import { parseConsult } from "./consult";
import { parseFrDate, workingDaysBetween } from "./dates";
import { isClos } from "./etape";
import type { Operation } from "../types";

// Circuits de validation des sujets de l'Opérationnel : chaque étape se
// termine par un bouton « Valider » qui fait passer le sujet à l'étape
// suivante. Certaines étapes exigent des champs remplis, d'autres font
// surligner la ligne quand une échéance est dépassée.

export const ETAPE_CLOTURE = "Sujet clôturé";

export const E = {
  besoin: "Envoi du besoin et contrôle",
  miseEnLigne: "Mise en ligne des contacts soumissionnaires",
  lancementAo: "Lancement AO",
  tco: "TCO",
  preAdjudication: "Séance de pré-adjudication",
  validation: "Validation choix fournisseur",
  pvTechnique: "Rédaction PV technique",
  commande: "Commande",
  majSuiviEg: "Mise à jour du suivi des sujets EG",
  classement: "Classement de la commande M-Files",
  confirmation: "Confirmation de commande",
  livraison: "Livraison",
  demandePrix: "Lancement de la demande de prix",
  grilleAchat: "Grille de suivi achat",
  grilleChantier: "Grille de suivi chantier",
  relance: "Relance",
  verification: "Vérification réception des offres",
} as const;

export interface Circuit {
  id: "exploitation" | "exploitation-eg" | "soumission";
  label: string;
  etapes: string[];
  /** Correspondance des anciennes étapes (avant les circuits) vers une étape du circuit. */
  anciennes: Record<string, string>;
}

const ANCIENNES_EXPLOITATION: Record<string, string> = {
  "Envoi du besoin – soumission": E.besoin,
  "Lancement achats": E.besoin,
  "Lancement ao ou soumission": E.lancementAo,
  "Attente retour fournisseur": E.lancementAo,
  "Attente retour demandeur interne": E.lancementAo,
  "TCO en cours": E.tco,
  "Validation choix et classement offre et TCO": E.validation,
  "Rédaction commande": E.commande,
  "Classement commande Lisa": E.classement,
  "Confirmation de commande": E.confirmation,
};

export const CIRCUITS: Circuit[] = [
  {
    id: "exploitation",
    label: "Exploitation BAT GE / BAT VD / GC",
    etapes: [E.besoin, E.lancementAo, E.tco, E.validation, E.commande, E.classement, E.confirmation, E.livraison],
    anciennes: ANCIENNES_EXPLOITATION,
  },
  {
    id: "exploitation-eg",
    label: "Exploitation EG",
    etapes: [E.besoin, E.miseEnLigne, E.lancementAo, E.tco, E.preAdjudication, E.validation, E.pvTechnique, E.commande, E.majSuiviEg, E.classement, E.confirmation, E.livraison],
    anciennes: ANCIENNES_EXPLOITATION,
  },
  {
    id: "soumission",
    label: "Soumission GC / BAT GE / BAT VD",
    etapes: [E.demandePrix, E.grilleAchat, E.grilleChantier, E.relance, E.verification],
    anciennes: {
      "Envoi du besoin – soumission": E.demandePrix,
      "Lancement ao ou soumission": E.demandePrix,
      "Lancement achats": E.demandePrix,
      "Attente retour fournisseur": E.relance,
      "Attente retour demandeur interne": E.relance,
    },
  },
];

/** Toutes les étapes des circuits, pour les listes déroulantes et filtres. */
export const ETAPES_CIRCUITS = [...new Set(CIRCUITS.flatMap((c) => c.etapes))];

// La règle « Lancement AO complet » s'applique aux sujets à partir de cette date.
const DEBUT_REGLE_AO = new Date(2026, 11, 10);

function ent(o: Operation): string {
  return (o.ent ?? "").trim().toUpperCase();
}

export function circuitDe(o: Operation): Circuit | null {
  const type = (o.type ?? "").trim().toLowerCase();
  const e = ent(o);
  if (type.startsWith("exploitation")) {
    if (e === "BAT GE" || e === "BAT VD" || e === "GC") return CIRCUITS[0];
    if (e === "EG") return CIRCUITS[1];
    return null;
  }
  if (type === "soumission" && (e === "GC" || e === "BAT GE" || e === "BAT VD")) return CIRCUITS[2];
  return null;
}

/** Étape courante du sujet dans son circuit (les anciennes étapes sont
 * rattachées à l'étape correspondante ; une étape inconnue = 1re étape). */
export function etapeCourante(o: Operation, c: Circuit): { index: number; nom: string } {
  const brute = (o.etape ?? "").trim();
  let i = c.etapes.indexOf(brute);
  if (i < 0 && c.anciennes[brute]) i = c.etapes.indexOf(c.anciennes[brute]);
  if (i < 0) i = 0;
  return { index: i, nom: c.etapes[i] };
}

export function etapeSuivante(o: Operation, c: Circuit): string {
  const { index } = etapeCourante(o, c);
  return index + 1 < c.etapes.length ? c.etapes[index + 1] : ETAPE_CLOTURE;
}

export function etapePrecedente(o: Operation, c: Circuit): string | null {
  const { index } = etapeCourante(o, c);
  return index > 0 ? c.etapes[index - 1] : null;
}

function vide(v: string | null | undefined): boolean {
  return !v || !v.trim();
}

function regleAoApplicable(o: Operation): boolean {
  const ref = parseFrDate(o.date) ?? (o.createdAt ? new Date(o.createdAt) : null);
  return !!ref && ref >= DEBUT_REGLE_AO;
}

/** Champs manquants pour pouvoir valider l'étape courante. */
export function champsManquants(o: Operation, c: Circuit): string[] {
  const { nom } = etapeCourante(o, c);
  const manque: string[] = [];
  if (nom === E.lancementAo && regleAoApplicable(o)) {
    if (parseConsult(o.consult).length === 0) manque.push("au moins 1 fournisseur consulté");
    if (vide(o.launch)) manque.push("date de lancement");
    if (vide(o.retourMax)) manque.push("date de retour max");
    if (vide(o.typeBudget)) manque.push("type de budget");
    if (vide(o.tco)) manque.push("TCO");
    if (vide(o.typeActionAchat)) manque.push("type d'action achat");
  }
  if (nom === E.commande) {
    if (vide(o.dateCmd)) manque.push("date de commande");
    if (vide(o.dateLivraison)) manque.push("date de livraison");
    if (vide(o.numCmd)) manque.push("n° de commande");
    if (vide(o.montant)) manque.push("montant");
    if (vide(o.fournisseur)) manque.push("fournisseur");
  }
  return manque;
}

function aujourdhui(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export type Alerte = { niveau: "rouge" | "jaune"; message: string };

/** Alerte d'une ligne (surlignage + liste des notifications), ou null. */
export function alerteOperation(o: Operation): Alerte | null {
  if (isClos(o.etape)) return null;
  const c = circuitDe(o);
  if (!c) return null;
  const { nom, index } = etapeCourante(o, c);
  const today = aujourdhui();

  if (c.id === "soumission") {
    const max = parseFrDate(o.retourMax);
    if (max && today > max) return { niveau: "rouge", message: "Date de retour max échue : sujet à clôturer" };
    const retour = parseFrDate(o.retour);
    if (retour && today >= retour && index <= c.etapes.indexOf(E.relance)) {
      return { niveau: "jaune", message: "Date de retour atteinte : relancer les fournisseurs" };
    }
    return null;
  }

  if (nom === E.lancementAo && regleAoApplicable(o)) {
    const manque = champsManquants(o, c);
    if (manque.length) return { niveau: "rouge", message: `Lancement AO non conforme : ${manque.join(", ")}` };
  }
  if (nom === E.confirmation) {
    const cmd = parseFrDate(o.dateCmd);
    const jours = workingDaysBetween(cmd, today);
    if (jours !== null && jours > 2) return { niveau: "rouge", message: `Confirmation de commande non validée (${jours} jours ouvrés après la commande)` };
  }
  if (nom === E.livraison) {
    const liv = parseFrDate(o.dateLivraison);
    if (liv && today > liv) return { niveau: "jaune", message: "Livraison à valider (date de livraison passée)" };
  }
  return null;
}

export const ALERTE_ROW_CLASS: Record<Alerte["niveau"], string> = {
  rouge: "!bg-red-100 hover:!bg-red-200",
  jaune: "!bg-yellow-100 hover:!bg-yellow-200",
};
