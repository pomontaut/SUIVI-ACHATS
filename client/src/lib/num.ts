/** Lit un nombre saisi à la main, comme on l'écrit en Suisse : « 56'429 »,
 * « 56’429.50 », « 56 429 », « 1533,31 », « CHF 1'200 ». Un simple
 * parseFloat s'arrêtait à l'apostrophe (« 56'429 » donnait 56), ce qui
 * faussait gains/pertes et totaux. Retourne NaN si aucun nombre. */
export function parseNum(v: unknown): number {
  let s = String(v ?? "")
    .replace(/[\s'’ʼ`´  ]/g, "")
    .replace(/^[^\d+\-.,]+/, "");
  // Virgule décimale (« 1533,31 ») ; « 1,234.50 » : virgules = milliers.
  if (s.includes(",")) s = s.includes(".") ? s.replace(/,/g, "") : s.replace(",", ".");
  return parseFloat(s);
}
