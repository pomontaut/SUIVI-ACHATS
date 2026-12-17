#!/usr/bin/env python3
"""Génère server/src/data/depenseEntites.json (dépense HT BAT GE / BAT GE TRANSFO RENO)
à partir de public/data/depensesFournisseurs.json du Dashboard Achat (GESTION-ACHATS-INDUNI).
Usage : python3 script/generer_depense_entites.py <depensesFournisseurs.json>
À relancer après chaque import de journaux. Aucune dépense sous contrat BFA ici."""
import json, sys, collections
src = sys.argv[1]
ENTITES = ["BAT GE", "BAT GE TRANSFO RENO"]
data = json.load(open(src, encoding="utf-8"))
def annee(d):
    if d.get("dateCofi"): return d["dateCofi"][:4]
    if d.get("anneeAttribution"): return str(d["anneeAttribution"])
    return (d.get("dateDoc") or "")[:4] or None
rows = []
for f in data:
    for d in f["documents"]:
        a = annee(d); date = d.get("dateCofi") or d.get("dateDoc")
        if d.get("entite") not in ENTITES or not a or not date or not a.isdigit(): continue
        m = int(date[5:7]) - 1
        rows.append(dict(e=d["entite"], nfr=f["nfr"], nom=f["nom"], ch=d.get("chantier"), chn=d.get("chantierNom"),
                         a=int(a), m=m if 0 <= m < 12 else 0, v=d.get("montant") or 0,
                         fac=d.get("genre") == "Facture" and d.get("montant") is not None))
ANNEE = max(r["a"] for r in rows)
out = {"annee": ANNEE, "source": "Dashboard Achat (journaux COFI, dépense HT)", "entites": {}}
for e in ENTITES:
    R = [r for r in rows if r["e"] == e]
    dm = max([r["m"] for r in R if r["a"] == ANNEE and r["v"] != 0] or [11])
    per = lambda a: [r for r in R if r["a"] == a and r["m"] <= dm]
    def tot(L):
        fac = [r for r in L if r["fac"]]
        return dict(total=round(sum(r["v"] for r in L), 2), nbFactures=len(fac),
                    montantFactures=round(sum(r["v"] for r in fac), 2),
                    fournisseurs=len({r["nfr"] for r in L if r["v"] > 0}))
    mois = {str(a): [round(sum(r["v"] for r in R if r["a"] == a and r["m"] == m), 2) for m in range(12)]
            for a in (ANNEE - 1, ANNEE)}
    def agg(L, key):
        c = collections.defaultdict(float)
        for r in L: c[key(r)] += r["v"]
        return c
    cur, prev = per(ANNEE), per(ANNEE - 1)
    fc, fp = agg(cur, lambda r: (r["nfr"], r["nom"])), agg(prev, lambda r: (r["nfr"], r["nom"]))
    fourn = [dict(nfr=k[0], nom=k[1], cur=round(v, 2), prev=round(fp.get(k, 0), 2)) for k, v in sorted(fc.items(), key=lambda x: -x[1]) if v > 0][:50]
    lab = lambda r: (f'{r["ch"]} - {r["chn"]}' if r["ch"] and r["chn"] else (r["ch"] or r["chn"] or "Sans chantier"))
    cc, cp = agg(cur, lab), agg(prev, lab)
    chant = [dict(nom=k, cur=round(v, 2), prev=round(cp.get(k, 0), 2)) for k, v in sorted(cc.items(), key=lambda x: -x[1]) if v != 0]
    out["entites"][e] = dict(dernierMois=dm, cur=tot(cur), prev=tot(prev), mois=mois, fournisseurs=fourn, chantiers=chant)
json.dump(out, open("server/src/data/depenseEntites.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
for e, v in out["entites"].items(): print(e, v["dernierMois"], v["cur"], v["prev"], len(v["chantiers"]))
