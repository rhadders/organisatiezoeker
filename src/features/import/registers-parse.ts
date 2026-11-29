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
 * Kerkelijke gemeenten en parochies staan ook in het ANBI-register. Die gaan
 * naar de kerken, niet naar de goede doelen. Een stichting of vereniging rond
 * een kerk ("Stichting Vrienden van de Bavokerk") blijft een goed doel.
 */
const CHURCH =
  /\b(kerk|kerken|kerkgenootschap|parochie|parochies|diaconie|diakonie|kerkvoogdij|kerkrentmeesters?|kerkenraad|kerkeraad|classis|bisdom|jehovah'?s?|moskee|synagoge|gemeente\s+(te|van|in)|(hervormde|gereformeerde|protestantse|evangelische|christelijke|baptisten|doopsgezinde|lutherse|remonstrantse|vrije|oud gereformeerde|pinkster|waalse)\s*gemeenten?|baptistengemeente|pinkstergemeente)\b/i;
const ORGANIZATION_FORM = /^(de\s+)?(stichting|stg\.?|st\.|vereniging|ver\.|fonds|vrienden|coöperatie|cooperatie)\b/i;

const NOT_A_CONGREGATION = /\b(stichting|vereniging|orkest|museum|koor|zangkoor|omroep)\b/i;

export function isChurchLike(name: string): boolean {
  if (ORGANIZATION_FORM.test(name.trim()) || NOT_A_CONGREGATION.test(name)) return false;
  return CHURCH.test(name);
}

/*
 * PKN en CGK komen volledig uit hun eigen lijst (met scriba's); hun ANBI-regels
 * slaan we over. NGK en HHK nemen we wel mee: een ANBI-regel die bij een
 * gemeente uit de eigen lijst hoort, vult die aan in plaats van te dubbelen.
 */
export const SKIPPED_DENOMINATIONS = ["PKN", "CGK"];
export const MERGED_DENOMINATIONS = ["NGK", "HHK"];

/** Kerkverbanden die alleen uit het ANBI-register komen, met hun weergavenaam. */
export const ANBI_CHURCH_LABELS: Record<string, string> = {
  RK: "Rooms-Katholieke Kerk",
  GG: "Gereformeerde Gemeenten",
  GGiN: "Gereformeerde Gemeenten in Nederland",
  OGG: "Oud Gereformeerde Gemeenten",
  Baptisten: "Baptistengemeenten",
  Evangelisch: "Evangelische en pinkstergemeenten",
  Doopsgezind: "Doopsgezinde gemeenten",
  Remonstrants: "Remonstrantse gemeenten",
  OKK: "Oud-Katholieke Kerk",
  Adventisten: "Zevende-dags Adventisten",
  Orthodox: "Orthodoxe kerken",
  Jehova: "Jehova's Getuigen",
  Islamitisch: "Moskeeën",
  Joods: "Joodse gemeenten",
  Overig: "Overige kerkgenootschappen",
};

export type ChurchClass = { kind: "kerk"; denomination: string } | { kind: "onderdeel" };

/*
 * Kerkverband afgeleid uit de naam. Volgorde telt: "Christelijke Gereformeerde
 * Kerk" vóór "Gereformeerde Kerk", "Oud-Katholiek" vóór "Katholiek".
 * Diaconieën, kerkrentmeesters, deputaatschappen en begraafplaatsen zijn
 * onderdelen van een kerk, geen eigen organisatie om te benaderen.
 */
const RULES: [RegExp, string][] = [
  [/hersteld hervormd/, "HHK"],
  [/christelijke gereformeerde|chr\.?\s?geref|chr\.?\s?ger\b/, "CGK"],
  [/nederlandse gereformeerde|vrijgem|cgk-ngk|\bngk\b/, "NGK"],
  [/oud[- ]gereformeerde/, "OGG"],
  [/gereformeerde gemeenten? in nederland/, "GGiN"],
  [/remonstrant/, "Remonstrants"],
  [/gereformeerde gemeente/, "GG"],
  [/oud[- ]katholiek/, "OKK"],
  [/vrij[- ]katholiek/, "Overig"],
  [/parochie|rooms|katholiek|\br\.?\s?k\.?\s|\brk\b|bisdom|abdij|klooster/, "RK"],
  [/protestantse gemeente|protestantse kerk|hervormde gemeente|gereformeerde kerk|geref\.?\s?kerk|luthers|waalse gemeente/, "PKN"],
  [/doopsgezind|mennonie/, "Doopsgezind"],
  [/baptist/, "Baptisten"],
  [/adventist/, "Adventisten"],
  [/orthodox|armeens|koptisch/, "Orthodox"],
  [/jehova/, "Jehova"],
  [/moskee|islamitisch|islamic|moslim/, "Islamitisch"],
  [/synagoge|joodse|israelitisch|israëlitisch/, "Joods"],
  [/pinkster|evangeli|vergadering|volle evan|bijbelgemeente|vrije baptisten/, "Evangelisch"],
];
const PART =
  /diaconie|diakonie|kerkrentmeester|kerkvoogdij|college van|deputaatschap|synode|classis|raad van kerken|beheer|begraafplaats|kerkhof|crematorium|kerkelijk onroerend|missiebureau|zending|kerkmuziek|caritas|\bi?pci\b/;

export function classifyChurch(name: string): ChurchClass {
  const n = name.toLowerCase();
  if (PART.test(n)) return { kind: "onderdeel" };
  for (const [re, denomination] of RULES) if (re.test(n)) return { kind: "kerk", denomination };
  return { kind: "kerk", denomination: "Overig" };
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
