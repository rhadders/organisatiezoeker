import PLACES from "@/data/woonplaatsen.json";

/*
 * Provincie uit een woonplaats of gemeentenaam, volgens de CBS-tabel
 * "Woonplaatsen in Nederland 2025" (86097NED). Woonplaatsnamen die in twee
 * provincies voorkomen staan er alleen in als één ervan ook de gemeentenaam
 * is; anders blijft de provincie leeg, tenzij een achtervoegsel als "Gld"
 * of "(ov)" haar noemt.
 */
const MAP = PLACES as Record<string, string>;

const SUFFIX: Record<string, string> = {
  gn: "Groningen", gr: "Groningen", fr: "Friesland", fl: "Flevoland", dr: "Drenthe",
  ov: "Overijssel", gld: "Gelderland", gl: "Gelderland", ge: "Gelderland", ut: "Utrecht",
  u: "Utrecht", nh: "Noord-Holland", zh: "Zuid-Holland", z: "Zeeland", zl: "Zeeland",
  ze: "Zeeland", nb: "Noord-Brabant", nbr: "Noord-Brabant", lb: "Limburg", l: "Limburg", li: "Limburg",
};

export function normalizePlace(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .replace(/[-()/.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function provinceFromPlace(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const n = normalizePlace(raw);
  if (!n) return null;
  if (MAP[n]) return MAP[n];

  // "Hengelo Ov", "Scherpenzeel (gld)", "Bergen NH"
  const m = n.match(/^(.*\S)\s+([a-z]{1,3})$/);
  if (m && SUFFIX[m[2]]) return SUFFIX[m[2]];

  // "Nieuwerkerk ad IJssel", "Alphen a d Rijn"
  const expanded = n.replace(/\ba ?d\b/g, "aan den").replace(/\ba ?d ?r\b/g, "aan de");
  if (MAP[expanded]) return MAP[expanded];
  const alt = expanded.replace("aan den", "aan de");
  if (MAP[alt]) return MAP[alt];

  // "Beek gem Berg en Dal": de gemeente na "gem".
  const gem = n.match(/\bgem\s+(.+)$/);
  if (gem && MAP[gem[1]]) return MAP[gem[1]];

  return null;
}

/** Nette weergave van een plaatsnaam zonder provincieachtervoegsel. */
export function cleanPlace(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const t = raw.trim().replace(/\s+/g, " ");
  const m = t.match(/^(.*\S)\s+\(?([A-Za-z]{1,3})\)?$/);
  if (m && SUFFIX[m[2].toLowerCase()] && m[1].length > 1) return m[1];
  return t || null;
}
