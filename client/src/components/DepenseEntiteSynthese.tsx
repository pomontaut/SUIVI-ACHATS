import { useEffect, useState } from "react";
import { Bar, Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend } from "chart.js";
import { Card, chf } from "./dashboardUi";
import { exportToExcel } from "../lib/excelExport";

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend);

// Synthèse de la dépense HT d'une entité (BAT GE, BAT GE TRANSFO RENO), reprise de l'Analyse de la dépense du
// Dashboard Achat. Volontairement SANS la partie « dépense sous contrat BFA ».

export const DASHBOARD_ACHAT_URL = "https://sla-s-ance-de-lancement-achat-production.up.railway.app/";
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const COULEURS = ["#1e40af", "#3b82f6", "#0d9488", "#16a34a", "#ca8a04", "#ea580c", "#dc2626", "#9333ea", "#db2777", "#64748b"];

interface Tot { total: number; nbFactures: number; montantFactures: number; fournisseurs: number }
interface Bloc {
  dernierMois: number;
  cur: Tot;
  prev: Tot;
  mois: Record<string, number[]>;
  fournisseurs: { nfr: number; nom: string; cur: number; prev: number }[];
  chantiers: { nom: string; cur: number; prev: number }[];
}
interface Data { annee: number; entites: Record<string, Bloc> }

const evo = (c: number, p: number) => (p > 0 ? ((c - p) / p) * 100 : null);
const pct = (v: number | null) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1).replace(".", ",")} %`);
const coul = (v: number | null) => (v == null || v === 0 ? "#94a3b8" : v > 0 ? "#3B6D11" : "#A32D2D");

function Tuile({ label, cur, prev, annee, fmt = chf }: { label: string; cur: number; prev: number; annee: number; fmt?: (n: number) => string }) {
  const e = evo(cur, prev);
  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="flex items-baseline gap-2">
        <span className="text-lg font-medium text-slate-800">{fmt(cur)}</span>
        <span className="text-xs font-medium" style={{ color: coul(e) }}>{pct(e)}</span>
      </div>
      <div className="text-[10px] text-slate-400">{annee - 1} (période égale) : {fmt(prev)}</div>
    </div>
  );
}

export function DepenseEntiteSynthese({ entite, titre }: { entite: string; titre: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    fetch("/api/depense-entites").then((r) => (r.ok ? r.json() : Promise.reject())).then(setData).catch(() => setErreur(true));
  }, []);
  const b = data?.entites[entite];
  if (erreur || (data && !b)) return <p className="text-xs text-slate-400">Synthèse de la dépense indisponible.</p>;
  if (!data || !b) return <p className="text-xs text-slate-500 py-2">Chargement de la dépense…</p>;

  const A = data.annee;
  const jusqua = MOIS[b.dernierMois];
  const cumul = (a: number) => b.mois[String(a)].slice(0, b.dernierMois + 1).reduce((s, v) => s + v, 0);
  const moyenne = (t: Tot) => (t.nbFactures ? t.montantFactures / t.nbFactures : 0);
  const top5 = b.fournisseurs.slice(0, 5);
  const top20 = b.chantiers.slice(0, 20);
  const totChantiers = b.chantiers.reduce((s, c) => s + c.cur, 0) || 1;
  // Pareto : chantiers jusqu'à 80 % de la dépense, le reste en « Autres ».
  let acc = 0;
  const pareto: { nom: string; v: number }[] = [];
  for (const c of b.chantiers) {
    if (c.cur <= 0) continue;
    if (acc / totChantiers >= 0.8) break;
    pareto.push({ nom: c.nom, v: c.cur });
    acc += c.cur;
  }
  const reste = b.chantiers.filter((c) => !pareto.some((p) => p.nom === c.nom)).reduce((s, c) => s + c.cur, 0);
  if (reste > 0) pareto.push({ nom: `Autres (${b.chantiers.length - pareto.length})`, v: reste });

  function excel() {
    exportToExcel(
      b!.chantiers.map((c) => ({ Chantier: c.nom, [`${A} (CHF HT)`]: c.cur, "% de l'année": Number(((c.cur / totChantiers) * 100).toFixed(1)), [`${A - 1} période égale (CHF HT)`]: c.prev })),
      `Dépense ${A}`,
      `Depense_${entite.replace(/\s+/g, "_")}_${A}`,
    );
  }

  return (
    <Card
      title={`${titre} — synthèse de la dépense ${A} (CHF HT)`}
      subtitle={`Source : Analyse de la dépense du Dashboard Achat · janv.–${jusqua} ${A} comparé à la même période ${A - 1}`}
      right={
        <a href={DASHBOARD_ACHAT_URL} target="_blank" rel="noreferrer" className="text-xs px-2.5 py-1.5 rounded-md bg-indigo-600 text-white hover:bg-indigo-700 whitespace-nowrap">
          Ouvrir l'Analyse dépense ↗
        </a>
      }
    >
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
        <Tuile label="Dépense totale HT" cur={b.cur.total} prev={b.prev.total} annee={A} />
        <Tuile label="Nombre de factures" cur={b.cur.nbFactures} prev={b.prev.nbFactures} annee={A} />
        <Tuile label="Panier moyen HT" cur={moyenne(b.cur)} prev={moyenne(b.prev)} annee={A} />
        <Tuile label="Fournisseurs actifs" cur={b.cur.fournisseurs} prev={b.prev.fournisseurs} annee={A} />
      </div>

      <h4 className="text-xs font-semibold text-slate-700 mb-1">Top 5 fournisseurs</h4>
      <table className="w-full text-xs mb-4">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-200">
            <th className="py-1 pr-2">Fournisseur</th><th className="py-1 pr-2 text-right">{A}</th>
            <th className="py-1 pr-2 text-right">{A - 1} (période égale)</th><th className="py-1 text-right">Évolution</th>
          </tr>
        </thead>
        <tbody>
          {top5.map((f) => (
            <tr key={f.nfr} className="border-b border-slate-100">
              <td className="py-1 pr-2 font-medium text-slate-700">{f.nom}</td>
              <td className="py-1 pr-2 text-right">{chf(f.cur)}</td>
              <td className="py-1 pr-2 text-right text-slate-500">{chf(f.prev)}</td>
              <td className="py-1 text-right font-medium" style={{ color: coul(evo(f.cur, f.prev)) }}>{pct(evo(f.cur, f.prev))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h4 className="text-xs font-semibold text-slate-700 mb-1">Par mois et par année (CHF HT)</h4>
      <div className="h-56 mb-2">
        <Bar
          data={{
            labels: MOIS,
            datasets: [A - 1, A].map((a, i) => ({ label: String(a), data: b.mois[String(a)], backgroundColor: i ? "#1e40af" : "#cbd5e1" })),
          }}
          options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } }, scales: { y: { ticks: { callback: (v) => chf(Number(v)) } } } }}
        />
      </div>
      <div className="overflow-x-auto mb-4">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-slate-500 border-b border-slate-200">
              <th className="py-1 pr-2 text-left">Année</th>
              {MOIS.map((m) => <th key={m} className="py-1 px-1 text-right">{m}</th>)}
              <th className="py-1 pl-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {[A, A - 1].map((a) => (
              <tr key={a} className="border-b border-slate-100">
                <td className="py-1 pr-2 font-medium">{a}</td>
                {b.mois[String(a)].map((v, i) => <td key={i} className="py-1 px-1 text-right">{v ? chf(v) : "—"}</td>)}
                <td className="py-1 pl-2 text-right font-medium">{chf(b.mois[String(a)].reduce((s, v) => s + v, 0))}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={14} className="pt-1 text-slate-400">
                Cumul janv.–{jusqua} : {A} {chf(cumul(A))} · {A - 1} {chf(cumul(A - 1))} ({pct(evo(cumul(A), cumul(A - 1)))})
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h4 className="text-xs font-semibold text-slate-700 mb-1">Par chantier — {A} (Top 20)</h4>
      <div className="mb-4 space-y-1">
        {top20.map((c) => (
          <div key={c.nom} className="flex items-center gap-2 text-[11px]">
            <div className="w-64 truncate text-slate-700" title={c.nom}>{c.nom}</div>
            <div className="flex-1 bg-slate-100 rounded h-3">
              <div className="h-3 rounded bg-indigo-600" style={{ width: `${Math.max(0, (c.cur / (top20[0]?.cur || 1)) * 100)}%` }} />
            </div>
            <div className="w-28 text-right">{chf(c.cur)}</div>
            <div className="w-12 text-right text-slate-500">{((c.cur / totChantiers) * 100).toFixed(1).replace(".", ",")} %</div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between mb-1">
        <h4 className="text-xs font-semibold text-slate-700">Dépense par chantier (Pareto 80 %)</h4>
        <button className="text-xs px-2.5 py-1 rounded-md bg-emerald-600 text-white hover:bg-emerald-700" onClick={excel}>⬇ Excel</button>
      </div>
      <div className="grid md:grid-cols-2 gap-3 items-center">
        <div className="h-64">
          <Doughnut
            data={{ labels: pareto.map((p) => p.nom), datasets: [{ data: pareto.map((p) => p.v), backgroundColor: pareto.map((_, i) => COULEURS[i % COULEURS.length]), borderWidth: 0 }] }}
            options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }}
          />
        </div>
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-[11px]">
            <tbody>
              {pareto.map((p, i) => (
                <tr key={p.nom} className="border-b border-slate-100">
                  <td className="py-1 pr-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: COULEURS[i % COULEURS.length] }} /></td>
                  <td className="py-1 pr-2 text-slate-700">{p.nom}</td>
                  <td className="py-1 pr-2 text-right">{chf(p.v)}</td>
                  <td className="py-1 text-right text-slate-500">{((p.v / totChantiers) * 100).toFixed(1).replace(".", ",")} %</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}
