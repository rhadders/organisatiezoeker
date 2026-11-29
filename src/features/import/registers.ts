import "server-only";
import { unzipSync, strFromU8 } from "fflate";

import { politeFetch } from "@/features/crawl/fetch";
import { cleanPlace, provinceFromPlace } from "@/features/organizations/place";
import { normalizeWebsite } from "@/features/organizations/store";
import { CBF_RECOGNISED } from "@/features/organizations/search-shared";
import { one, query } from "@/lib/db";

import type { ImportReport } from "./denominations";
import { isChurchLike, parseAnbiXml, parseCbfRegister, usableWebsite } from "./registers-parse";

export const REGISTERS: Record<string, { label: string; listUrl: string; description: string }> = {
  ANBI: {
    label: "ANBI-register (Belastingdienst)",
    listUrl: "https://download.belastingdienst.nl/data/anbi/anbi.zip",
    description: "Alle instellingen met een ANBI-status: RSIN, naam, plaats en website. Wekelijks vernieuwd.",
  },
  CBF: {
    label: "CBF-register erkende goede doelen",
    listUrl: "https://cbf.nl/register-erkende-goede-doelen",
    description: "Sector, doelgroep en omvangsklasse A–E, gekoppeld op RSIN aan het ANBI-register.",
  },
};

const BATCH = 2000;

/* ------------------------------------------------------------------ ANBI */
export async function importAnbi(log: (m: string) => void = () => {}): Promise<ImportReport> {
  const started = await one<{ now: string }>("select now() as now");
  const res = await politeFetch(REGISTERS.ANBI.listUrl);
  if (res.status !== 200) throw new Error(`ANBI-bestand gaf ${res.status}`);
  const files = unzipSync(new Uint8Array(res.body));
  const xmlName = Object.keys(files).find((f) => f.toLowerCase().endsWith(".xml"));
  if (!xmlName) throw new Error("Geen XML-bestand in de ANBI-zip");
  const all = parseAnbiXml(strFromU8(files[xmlName]));

  const report: ImportReport = { denomination: "ANBI", seen: 0, created: 0, updated: 0, contacts: 0, notes: [] };
  const records = all.filter((r) => !isChurchLike(r.name));
  const skippedChurches = all.length - records.length;

  for (let i = 0; i < records.length; i += BATCH) {
    const batch = records.slice(i, i + BATCH);
    const cols = {
      key: [] as string[], name: [] as string[], alias: [] as (string | null)[], place: [] as (string | null)[],
      province: [] as (string | null)[], website: [] as (string | null)[], rsin: [] as string[], since: [] as (string | null)[],
    };
    for (const r of batch) {
      cols.key.push(r.dossier);
      cols.name.push(r.name);
      cols.alias.push(r.alias && r.alias.toLowerCase() !== r.name.toLowerCase() ? r.alias : null);
      cols.place.push(cleanPlace(r.place));
      cols.province.push(provinceFromPlace(r.place));
      cols.website.push(normalizeWebsite(usableWebsite(r.website)));
      cols.rsin.push(r.rsin);
      cols.since.push(r.since && /^\d{4}-\d{2}-\d{2}$/.test(r.since) ? r.since : null);
    }
    // Bestaande website blijft staan: die kan handmatig of door de verrijking zijn verbeterd.
    const rows = await query<{ inserted: boolean }>(
      `insert into organizations (type, denomination, external_key, name, alias_name, place, province, website, rsin, anbi_since,
                                  source_list, last_seen_at)
       select 'goed_doel', 'ANBI', x.k, x.n, x.a, x.p, x.pr, x.w, x.r, x.d::date, 'Belastingdienst ANBI-register', now()
       from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
            as x(k, n, a, p, pr, w, r, d)
       on conflict (denomination, external_key) where external_key is not null do update set
         name = excluded.name,
         alias_name = excluded.alias_name,
         place = excluded.place,
         province = coalesce(excluded.province, organizations.province),
         website = coalesce(organizations.website, excluded.website),
         rsin = excluded.rsin,
         anbi_since = excluded.anbi_since,
         last_seen_at = now()
       returning (xmax = 0) as inserted`,
      [cols.key, cols.name, cols.alias, cols.place, cols.province, cols.website, cols.rsin, cols.since],
    );
    report.seen += rows.length;
    report.created += rows.filter((r) => r.inserted).length;
    report.updated += rows.filter((r) => !r.inserted).length;
  }

  const gone = await one<{ n: string }>(
    "select count(*) as n from organizations where denomination = 'ANBI' and (last_seen_at is null or last_seen_at < $1)",
    [started?.now],
  );
  const noProvince = records.filter((r) => !provinceFromPlace(r.place)).length;
  report.notes.push(`${skippedChurches} kerkelijke gemeenten en parochies overgeslagen`);
  report.notes.push(`${noProvince} zonder herkenbare provincie`);
  if (Number(gone?.n ?? 0)) report.notes.push(`${gone?.n} niet meer in het register`);
  log(`ANBI: ${report.seen} instellingen, ${report.created} nieuw`);
  return report;
}

/* ------------------------------------------------------------------- CBF */
export async function importCbf(log: (m: string) => void = () => {}): Promise<ImportReport> {
  // Loopt de ANBI-import nog, dan later opnieuw: de worker probeert het na twee minuten weer.
  const busy = await one(
    "select 1 from jobs where step = 'import_denomination' and payload->>'denomination' = 'ANBI' and status = 'bezig'",
  );
  if (busy) throw new Error("De ANBI-import loopt nog; de CBF-import wacht daarop");
  const anbi = await one<{ n: string }>("select count(*) as n from organizations where denomination = 'ANBI'");
  if (!Number(anbi?.n ?? 0)) throw new Error("Importeer eerst het ANBI-register; CBF koppelt daaraan op RSIN");

  const res = await politeFetch(REGISTERS.CBF.listUrl);
  if (res.status !== 200) throw new Error(`CBF-register gaf ${res.status}`);
  const records = parseCbfRegister(res.body.toString("utf8"));
  if (records.length < 100) throw new Error(`CBF-register gaf maar ${records.length} regels; is de pagina veranderd?`);

  const report: ImportReport = { denomination: "CBF", seen: records.length, created: 0, updated: 0, contacts: 0, notes: [] };
  const seenRsin: string[] = [];
  let matched = 0;

  for (const r of records) {
    seenRsin.push(r.rsin);
    const sectors = r.sectors.length ? r.sectors : null;
    const updated = await query<{ id: string }>(
      `update organizations set sectors = $2, target_groups = $3, size_class = $4, cbf_status = $5, cbf_url = $6,
              kvk_number = coalesce(kvk_number, $7)
       where type = 'goed_doel' and rsin = $1 returning id`,
      [r.rsin, sectors, r.targetGroups, r.sizeClass, r.status, r.url, r.kvk],
    );
    if (updated.length) {
      matched++;
      report.updated += updated.length;
      continue;
    }
    // Erkend maar (nog) niet in het ANBI-register: toch opnemen, zonder plaats.
    if (!CBF_RECOGNISED.includes(r.status)) continue;
    const row = await one<{ inserted: boolean }>(
      `insert into organizations (type, denomination, external_key, name, rsin, kvk_number, sectors, target_groups, size_class,
                                  cbf_status, cbf_url, source_list, source_url, last_seen_at)
       values ('goed_doel', 'CBF', $1, $2, $1, $3, $4, $5, $6, $7, $8, 'CBF-register erkende goede doelen', $8, now())
       on conflict (denomination, external_key) where external_key is not null do update set
         name = excluded.name, kvk_number = excluded.kvk_number, sectors = excluded.sectors, target_groups = excluded.target_groups,
         size_class = excluded.size_class, cbf_status = excluded.cbf_status, cbf_url = excluded.cbf_url, last_seen_at = now()
       returning (xmax = 0) as inserted`,
      [r.rsin, r.statutoryName ?? r.name, r.kvk, sectors, r.targetGroups, r.sizeClass, r.status, r.url],
    );
    if (row?.inserted) report.created++;
    else report.updated++;
  }

  // Wie niet meer in het CBF-register staat, verliest de CBF-gegevens.
  const dropped = await query<{ id: string }>(
    `update organizations set cbf_status = null, cbf_url = null
     where cbf_status is not null and not (rsin = any($1::text[])) returning id`,
    [seenRsin],
  );
  const recognised = records.filter((r) => CBF_RECOGNISED.includes(r.status)).length;
  report.notes.push(`${recognised} erkend, ${matched} gekoppeld aan het ANBI-register`);
  if (dropped.length) report.notes.push(`${dropped.length} niet meer in het CBF-register`);
  log(`CBF: ${records.length} regels, ${matched} gekoppeld`);
  return report;
}
