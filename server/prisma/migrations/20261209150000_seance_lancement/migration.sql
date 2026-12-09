-- CreateTable
CREATE TABLE "SeanceLancement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "champs" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SeanceLot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "seanceId" TEXT,
    "chantier" TEXT,
    "interlocuteur" TEXT,
    "lot" TEXT,
    "acheteur" TEXT,
    "dateLivraison" TEXT,
    "quantite" TEXT,
    "remarques" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
