import { jsPDF } from "jspdf";

// Procès-verbal de la revue mensuelle : PDF généré côté navigateur
// (polices standard, texte uniquement).

export interface PvSection {
  titre: string;
  /** Blocs de lignes (titre de bloc + lignes), affichés avant les commentaires. */
  blocs: { titre: string; lignes: string[] }[];
  commentaire: string;
}

export interface PvData {
  titre: string;
  mois: string;
  valideLe: string;
  sections: PvSection[];
}

export function telechargerPvPdf(pv: PvData, nomFichier: string): void {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const L = 15;
  const W = 210 - 2 * L;
  let y = 20;

  const saut = (h: number) => {
    if (y + h > 285) {
      doc.addPage();
      y = 20;
    }
  };
  const texte = (t: string, taille: number, style: "normal" | "bold", indent = 0, couleur: [number, number, number] = [30, 30, 30]) => {
    doc.setFont("helvetica", style);
    doc.setFontSize(taille);
    doc.setTextColor(...couleur);
    const lignes = doc.splitTextToSize(t, W - indent) as string[];
    const h = taille * 0.42;
    for (const l of lignes) {
      saut(h + 1);
      doc.text(l, L + indent, y);
      y += h + 1;
    }
  };

  texte("Procès-verbal de revue mensuelle", 16, "bold", 0, [67, 56, 202]);
  texte(pv.titre, 12, "bold");
  texte(`Mois : ${pv.mois}`, 10, "normal");
  texte(`PV validé le ${pv.valideLe}`, 10, "normal");
  y += 4;

  for (const s of pv.sections) {
    saut(14);
    y += 3;
    texte(s.titre, 12, "bold", 0, [67, 56, 202]);
    doc.setDrawColor(200);
    doc.line(L, y - 2, L + W, y - 2);
    for (const b of s.blocs) {
      texte(b.titre, 10, "bold");
      if (b.lignes.length === 0) texte("—", 9, "normal", 3, [120, 120, 120]);
      for (const l of b.lignes) texte(`• ${l}`, 9, "normal", 3);
    }
    texte("Commentaires de séance", 10, "bold");
    texte(s.commentaire.trim() || "Aucun commentaire.", 9, "normal", 3, s.commentaire.trim() ? [30, 30, 30] : [120, 120, 120]);
  }

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(140);
    doc.text(`${pv.titre} – ${pv.mois} – page ${i}/${n}`, L, 291);
  }
  doc.save(nomFichier.endsWith(".pdf") ? nomFichier : `${nomFichier}.pdf`);
}
