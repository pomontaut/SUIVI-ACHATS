-- CreateTable
CREATE TABLE "RevuePoint" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "mois" TEXT,
    "entite" TEXT,
    "section" TEXT,
    "sujet" TEXT,
    "detail" TEXT,
    "statut" TEXT,
    "responsable" TEXT,
    "echeance" TEXT,
    "montant" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
