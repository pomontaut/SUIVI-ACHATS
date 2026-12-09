import nodemailer from "nodemailer";
import { prisma } from "./prisma.js";
import { parseConsult } from "./consult.js";

// E-mail de relance des soumissions (circuit « Soumission » GC / BAT GE /
// BAT VD, cf. client/src/lib/workflow.ts) : quand la date de retour est
// atteinte et que le sujet n'a pas dépassé l'étape « Relance », un e-mail
// récapitulatif part une fois par jour (à partir de 7h, heure de Zurich)
// vers NOTIF_EMAIL pour relancer les fournisseurs.
//
// Variables d'environnement : SMTP_HOST, SMTP_PORT (587 par défaut),
// SMTP_USER, SMTP_PASS, MAIL_FROM (SMTP_USER par défaut), NOTIF_EMAIL
// (pomontaut@induni.ch par défaut), APP_URL (lien dans l'e-mail).
// Sans SMTP_HOST, rien n'est envoyé (les alertes restent visibles dans l'app).

const ETAPES = ["Lancement de la demande de prix", "Grille de suivi achat", "Grille de suivi chantier", "Relance", "Vérification réception des offres"];
const ANCIENNES: Record<string, string> = {
  "Envoi du besoin – soumission": "Lancement de la demande de prix",
  "Lancement ao ou soumission": "Lancement de la demande de prix",
  "Lancement achats": "Lancement de la demande de prix",
  "Attente retour fournisseur": "Relance",
  "Attente retour demandeur interne": "Relance",
};
const ENTITES = ["GC", "BAT GE", "BAT VD"];

function parseFrDate(s: string | null | undefined): Date | null {
  const m = (s ?? "").trim().match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})$/);
  if (!m) return null;
  const yy = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(yy, Number(m[2]) - 1, Number(m[1]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function maintenantZurich(): { jour: Date; iso: string; heure: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  const jour = new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  return { jour, iso: `${parts.year}-${parts.month}-${parts.day}`, heure: Number(parts.hour) };
}

function escape(s: string | null | undefined): string {
  return (s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}

async function verifier(transport: nodemailer.Transporter): Promise<void> {
  const { jour, iso, heure } = maintenantZurich();
  if (heure < 7) return;
  const ops = await prisma.operation.findMany({ where: { type: "soumission" } });
  const aRelancer = ops.filter((o) => {
    const etape = (o.etape ?? "").trim();
    if (/cl[ôo]tur[ée]/i.test(etape)) return false;
    if (!ENTITES.includes((o.ent ?? "").trim().toUpperCase())) return false;
    if (o.relanceNotifLe === iso) return false;
    let i = ETAPES.indexOf(etape);
    if (i < 0 && ANCIENNES[etape]) i = ETAPES.indexOf(ANCIENNES[etape]);
    if (i < 0) i = 0;
    if (i > ETAPES.indexOf("Relance")) return false;
    const retour = parseFrDate(o.retour);
    return !!retour && jour >= retour;
  });
  if (aRelancer.length === 0) return;

  const appUrl = process.env.APP_URL ?? "https://suivi-achats-production.up.railway.app/";
  const lignes = aRelancer
    .map(
      (o) => `<tr>
        <td style="padding:4px 8px;border:1px solid #ddd">${escape(o.ent)}</td>
        <td style="padding:4px 8px;border:1px solid #ddd">${escape([o.chant, o.nom].filter(Boolean).join(" – "))}</td>
        <td style="padding:4px 8px;border:1px solid #ddd">${escape(o.prec)}</td>
        <td style="padding:4px 8px;border:1px solid #ddd">${escape(o.retour)}</td>
        <td style="padding:4px 8px;border:1px solid #ddd">${escape(o.retourMax)}</td>
        <td style="padding:4px 8px;border:1px solid #ddd">${escape(parseConsult(o.consult).join(", "))}</td>
      </tr>`,
    )
    .join("");
  const html = `<p>Bonjour,</p>
    <p>La date de retour est atteinte pour ${aRelancer.length} soumission(s) : pensez à relancer les fournisseurs.</p>
    <table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px">
      <tr style="background:#f3f3f3"><th style="padding:4px 8px;border:1px solid #ddd">Entité</th><th style="padding:4px 8px;border:1px solid #ddd">Chantier</th><th style="padding:4px 8px;border:1px solid #ddd">Précisions</th><th style="padding:4px 8px;border:1px solid #ddd">Date de retour</th><th style="padding:4px 8px;border:1px solid #ddd">Retour max</th><th style="padding:4px 8px;border:1px solid #ddd">Fournisseurs consultés</th></tr>
      ${lignes}
    </table>
    <p><a href="${escape(appUrl)}">Ouvrir Suivi Achats &amp; KPI</a></p>`;

  await transport.sendMail({
    from: process.env.MAIL_FROM ?? process.env.SMTP_USER,
    to: process.env.NOTIF_EMAIL ?? "pomontaut@induni.ch",
    subject: `Relance fournisseurs : ${aRelancer.length} soumission(s) à la date de retour`,
    html,
  });
  await prisma.operation.updateMany({ where: { id: { in: aRelancer.map((o) => o.id) } }, data: { relanceNotifLe: iso } });
  console.log(`E-mail de relance envoyé (${aRelancer.length} soumission(s)).`);
}

export function demarrerNotificationsRelance(): void {
  if (!process.env.SMTP_HOST) {
    console.log("SMTP_HOST non défini : e-mails de relance désactivés.");
    return;
  }
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  const run = () => verifier(transport).catch((e) => console.error("Relance e-mail :", e));
  run();
  setInterval(run, 30 * 60 * 1000);
}
