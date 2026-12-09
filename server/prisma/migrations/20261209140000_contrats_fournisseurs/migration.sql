-- CreateTable
CREATE TABLE "ContratColonne" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entite" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ContratLigne" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entite" TEXT NOT NULL,
    "chantier" TEXT,
    "statutProjet" TEXT DEFAULT 'En cours',
    "statutEvaluation" TEXT,
    "valeurs" TEXT NOT NULL DEFAULT '{}',
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
