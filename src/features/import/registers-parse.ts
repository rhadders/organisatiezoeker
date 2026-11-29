import * as cheerio from "cheerio";

/*
 * Pure parsers voor de registers van goede doelen. Geen netwerk, geen
 * database: zo blijven ze testbaar tegen echte bestanden in tests/fixtures.
 */

export type AnbiRecord = {
  dossier: string;
  rsin: string;
  name: string;
  alias: string | null;
  place: string | null;
  website: string | null;
  since: string | null;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function field(block: string, tag: string): string | null {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  if (!m) return null;
  const v = decodeXml(m[1]).replace(/\s+/g, " ").trim();
  return v || null;
}

/**
 * Leest anbi.xml van de Belastingdienst. Het bestand is plat (één
 * <beschikking> per instelling, zeven velden), dus een regex is sneller en
 * zuiniger dan een DOM over 18 MB.
 */
export function parseAnbiXml(xml: string): AnbiRecord[] {
  const out: AnbiRecord[] = [];
  const re = /<beschikking>([\s\S]*?)<\/beschikking>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const b = m[1];
    const dossier = field(b, "dossierNummer");
    const rsin = field(b, "fiscaalNummer");
    const name = field(b, "naam");
    // De eerste regels (staat, provincies, gemeenten, waterschappen) hebben geen RSIN.
    if (!dossier || !rsin || !name) continue;
    out.push({
      dossier,
      rsin: rsin.replace(/\D/g, "").padStart(9, "0"),
      name,
      alias: field(b, "aliasNaam"),
      place: field(b, "vestigingsPlaats"),
      website: field(b, "webSite"),
      since: field(b, "ingangsDatum"),
    });
  }
  return out;
}

/*
 * Kerkelijke gemeenten en parochies staan ook in het ANBI-register. Die horen
 * bij de kerkverbanden, niet bij de goede doelen. Een stichting of vereniging
 * rond een kerk ("Stichting Vrienden van de Bavokerk") blijft wél.
 */
const CHURCH =
  /\b(kerk|kerken|parochie|parochies|diaconie|diakonie|kerkvoogdij|kerkrentmeesters?|kerkenraad|classis|jehovah'?s?|moskee|synagoge|gemeente\s+(te|van|in)\b|(hervormde|gereformeerde|protestantse|evangelische|christelijke|baptisten|doopsgezinde|lutherse|remonstrantse|vrije|oud gereformeerde|pinkster)\s*gemeente|baptistengemeente|pinkstergemeente)/i;
const ORGANIZATION_FORM = /^(stichting|stg\.?|st\.|vereniging|ver\.|fonds|vrienden|coöperatie|cooperatie)\b/i;

export function isChurchLike(name: string): boolean {
  if (ORGANIZATION_FORM.test(name.trim())) return false;
  return CHURCH.test(name);
}

/** Websites die geen eigen site van de instelling zijn. */
export function usableWebsite(raw: string | null): string | null {
  if (!raw) return null;
  const w = raw.trim().replace(/\.$/, "");
  if (!/^https?:\/\/[^/]+\.[a-z]{2,}/i.test(w) && !/^[^/\s]+\.[a-z]{2,}/i.test(w)) return null;
  if (/facebook\.|instagram\.|linkedin\.|twitter\.|x\.com\/|youtube\.|jw-anbi\.nl|geen\b/i.test(w)) return null;
  return w;
}

export type CbfRecord = {
  rsin: string;
  kvk: string | null;
  name: string;
  statutoryName: string | null;
  sectors: string[];
  targetGroups: string | null;
  country: string | null;
  sizeClass: string | null;
  status: string;
  url: string | null;
};

/** Leest het CBF-register: één tabelrij per organisatie, alles in data-attributen. */
export function parseCbfRegister(html: string): CbfRecord[] {
  const $ = cheerio.load(html);
  const out: CbfRecord[] = [];
  $("tr[data-rsi]").each((_, el) => {
    const tr = $(el);
    const rsin = (tr.attr("data-rsi") ?? "").replace(/\D/g, "");
    const name = (tr.attr("data-name") ?? "").trim();
    if (!rsin || !name) return;
    const href = tr.find("a[href^='/organisaties/']").first().attr("href");
    const size = (tr.attr("data-category") ?? "").trim().toUpperCase();
    out.push({
      rsin: rsin.padStart(9, "0"),
      kvk: (tr.attr("data-kvk") ?? "").replace(/\D/g, "") || null,
      name: name.replace(/^\[Opgeheven\]\s*/i, ""),
      statutoryName: (tr.attr("data-statutory-name") ?? "").trim() || null,
      sectors: (tr.attr("data-sector") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      targetGroups: (tr.attr("data-targetgroup") ?? "").trim() || null,
      country: (tr.attr("data-country") ?? "").trim() || null,
      sizeClass: /^[A-E]$/.test(size) ? size : null,
      status: (tr.attr("data-status") ?? "").trim(),
      url: href ? `https://cbf.nl${href}` : null,
    });
  });
  return out;
}
