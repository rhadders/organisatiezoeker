import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { startImport } from "@/features/enrichment/actions";
import { DENOMINATIONS } from "@/features/import/denominations";
import { ANBI_CHURCH_LABELS } from "@/features/import/registers-parse";
import { REGISTERS } from "@/features/import/registers";
import { requireUser } from "@/lib/auth";
import { one, query } from "@/lib/db";
import { formatDateTime, formatNumber, percent } from "@/lib/format";

export const metadata: Metadata = { title: "Bronnen" };

export default async function SourcesPage() {
  await requireUser();
  const [counts, imports, running, charity] = await Promise.all([
    query<{ denomination: string; n: string; with_site: string; enriched: string; with_role: string }>(
      `select o.denomination, count(*) as n, count(*) filter (where website is not null) as with_site,
              count(*) filter (where enrichment_status in ('compleet','controleren','niets_gevonden')) as enriched,
              count(*) filter (where exists (select 1 from contacts c where c.organization_id = o.id and c.is_current and c.status = 'zeker' and c.email is not null and c.role in ('scriba','kerkelijk_bureau'))) as with_role
       from organizations o where type = 'kerk' group by 1 order by 1`,
    ),
    query<{ subject: string; created_at: string; details: Record<string, unknown> }>(
      "select subject, created_at, details from audit_log where action = 'import' order by created_at desc limit 8",
    ),
    query<{ denomination: string; status: string }>(
      "select payload->>'denomination' as denomination, status from jobs where step = 'import_denomination' and status in ('wachtrij','bezig')",
    ),
    one<{ n: string; with_site: string; cbf: string; cde: string; enriched: string; with_role: string; last_seen: string | null }>(
      `select count(*) as n, count(*) filter (where website is not null) as with_site,
              count(*) filter (where cbf_status in ('Erkend','Verscherpt toezicht')) as cbf,
              count(*) filter (where cbf_status in ('Erkend','Verscherpt toezicht') and size_class in ('C','D','E')) as cde,
              count(*) filter (where enrichment_status in ('compleet','controleren','niets_gevonden')) as enriched,
              count(*) filter (where exists (select 1 from contacts c where c.organization_id = o.id and c.is_current and c.status = 'zeker' and c.email is not null and c.role in ('fondsenwerving','communicatie','marketing'))) as with_role,
              max(last_seen_at) as last_seen
       from organizations o where type = 'goed_doel'`,
    ),
  ]);
  const charityN = Number(charity?.n ?? 0);
  const byCode = new Map(counts.map((c) => [c.denomination, c]));
  const anbiChurches = counts.filter((c) => c.denomination in ANBI_CHURCH_LABELS).sort((a, b) => Number(b.n) - Number(a.n));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-serif text-2xl font-medium tracking-tight">Bronnen</h1>
        <p className="text-muted-foreground">
          De gemeentelijsten van de kerkverbanden en de registers van goede doelen zijn de basis. Opnieuw importeren voegt nieuwe organisaties toe en
          werkt gewijzigde gegevens bij; niets wordt weggegooid.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Kerkverbanden</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={startImport} className="flex flex-col gap-4">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-2xs uppercase tracking-[0.14em] text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 text-left font-medium"> </th>
                    <th className="py-2 pr-3 text-left font-medium">Kerkverband</th>
                    <th className="py-2 pr-3 text-left font-medium">Bron</th>
                    <th className="py-2 pr-3 text-left font-medium">Gemeenten</th>
                    <th className="py-2 pr-3 text-left font-medium">Verrijkt</th>
                    <th className="py-2 pr-3 text-left font-medium">Scriba/bureau met e-mail</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(DENOMINATIONS).map(([code, d]) => {
                    const c = byCode.get(code);
                    const n = Number(c?.n ?? 0);
                    const busy = running.find((r) => r.denomination === code);
                    return (
                      <tr key={code} className="border-t border-border">
                        <td className="py-3 pr-3">
                          <Checkbox id={`imp-${code}`} name="denomination" value={code} defaultChecked={!n} />
                        </td>
                        <td className="py-3 pr-3">
                          <Label htmlFor={`imp-${code}`} className="font-medium">
                            {code}
                          </Label>
                          <div className="text-xs text-muted-foreground">{d.label}</div>
                        </td>
                        <td className="py-3 pr-3 text-xs text-muted-foreground">{d.listUrl.replace(/^https?:\/\/(www\.)?/, "")}</td>
                        <td className="py-3 pr-3">
                          {formatNumber(n)}
                          {n ? <span className="text-xs text-muted-foreground"> · {percent(Number(c?.with_site ?? 0), n)} met website</span> : null}
                          {busy ? <Badge variant="accent" className="ml-2">{busy.status === "bezig" ? "Bezig" : "In wachtrij"}</Badge> : null}
                        </td>
                        <td className="py-3 pr-3">{n ? `${formatNumber(Number(c?.enriched ?? 0))} (${percent(Number(c?.enriched ?? 0), n)})` : "—"}</td>
                        <td className="py-3 pr-3">{n ? `${formatNumber(Number(c?.with_role ?? 0))} (${percent(Number(c?.with_role ?? 0), n)})` : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {anbiChurches.length ? (
              <div className="flex flex-col gap-2">
                <div className="text-2xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Uit het ANBI-register</div>
                <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  {anbiChurches.map((c) => (
                    <li key={c.denomination} className="flex justify-between gap-3 border-t border-border py-1.5">
                      <span>{ANBI_CHURCH_LABELS[c.denomination]}</span>
                      <span className="text-muted-foreground">
                        {formatNumber(Number(c.n))} · {percent(Number(c.with_site), Number(c.n))} met website
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  Deze kerkverbanden hebben geen openbare gemeentelijst; ze komen mee met de import van het ANBI-register hieronder. NGK- en
                  HHK-gemeenten uit dat register vullen de lijst van hun kerkverband aan.
                </p>
              </div>
            ) : null}
            <div>
              <Button type="submit">Importeer geselecteerde kerkverbanden</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Goede doelen en stichtingen</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            Het ANBI-register is de basislijst; het CBF-register voegt sector en omvangsklasse toe aan de grotere goede doelen. Importeer ze samen:
            de CBF-import start drie minuten na de ANBI-import, zodat de koppeling op RSIN lukt. Kerkelijke gemeenten en parochies uit het
            ANBI-register gaan naar de kerken, met het kerkverband uit hun naam. Alleen PKN en CGK slaan we over (die komen uit hun eigen lijst),
            net als diaconieën en kerkrentmeesters.
          </p>
          <form action={startImport} className="flex flex-col gap-4">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <tbody>
                  {Object.entries(REGISTERS).map(([code, r]) => {
                    const busy = running.find((x) => x.denomination === code);
                    return (
                      <tr key={code} className="border-t border-border first:border-t-0">
                        <td className="w-8 py-3 pr-3">
                          <Checkbox id={`imp-${code}`} name="denomination" value={code} defaultChecked={!charityN} />
                        </td>
                        <td className="py-3 pr-3">
                          <Label htmlFor={`imp-${code}`} className="font-medium">
                            {r.label}
                          </Label>
                          <div className="text-xs text-muted-foreground">{r.description}</div>
                        </td>
                        <td className="py-3 pr-3 text-xs text-muted-foreground">
                          {busy ? <Badge variant="accent">{busy.status === "bezig" ? "Bezig" : "In wachtrij"}</Badge> : r.listUrl.replace(/^https?:\/\/(www\.)?/, "")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div>
              <Button type="submit">Importeer geselecteerde registers</Button>
            </div>
          </form>
          {charityN ? (
            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
              <div>
                <span className="text-muted-foreground">Instellingen</span> {formatNumber(charityN)}
              </div>
              <div>
                <span className="text-muted-foreground">Met website</span> {formatNumber(Number(charity?.with_site ?? 0))} ({percent(Number(charity?.with_site ?? 0), charityN)})
              </div>
              <div>
                <span className="text-muted-foreground">CBF-erkend</span> {formatNumber(Number(charity?.cbf ?? 0))}, waarvan {formatNumber(Number(charity?.cde ?? 0))} in klasse C–E
              </div>
              <div>
                <span className="text-muted-foreground">Verrijkt</span> {formatNumber(Number(charity?.enriched ?? 0))} ({percent(Number(charity?.enriched ?? 0), charityN)})
              </div>
              <div>
                <span className="text-muted-foreground">Fondsenwerving, communicatie of marketing</span> {formatNumber(Number(charity?.with_role ?? 0))}
              </div>
              <div>
                <span className="text-muted-foreground">Laatst bijgewerkt</span> {formatDateTime(charity?.last_seen)}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Laatste imports</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-1.5 text-sm">
          {imports.map((i, k) => (
            <div key={k}>
              <span className="text-muted-foreground">{formatDateTime(i.created_at)}</span> · {i.subject}: {String(i.details?.seen ?? 0)} gezien,{" "}
              {String(i.details?.created ?? 0)} nieuw, {String(i.details?.updated ?? 0)} bijgewerkt
              {Number(i.details?.contacts ?? 0) ? `, ${String(i.details?.contacts)} contacten` : ""}
              {Array.isArray(i.details?.notes) && i.details.notes.length ? (
                <span className="text-muted-foreground"> · {(i.details.notes as string[]).join(" · ")}</span>
              ) : null}
            </div>
          ))}
          {!imports.length ? <p className="text-muted-foreground">Nog geen imports gedaan.</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Hoe de tool verrijkt</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
          <p>1. De detailpagina van het kerkverband wordt structureel gelezen (NGK: e-mail scriba; HHK: naam en telefoon scriba; CGK: staat al op de lijst).</p>
          <p>2. Van de eigen website worden de homepage en hooguit acht pagina&apos;s opgehaald die lijken op contact, ANBI, organisatie of kerkenraad; ook pdf&apos;s.</p>
          <p>3. E-mailadressen die letterlijk op die pagina&apos;s staan krijgen een rol uit het adres zelf (scriba@, kerkelijkbureau@, info@).</p>
          <p>4. Een taalmodel koppelt namen aan rollen en geeft een score; onder 80 komt een vondst in de wachtrij &ldquo;Even meekijken&rdquo;.</p>
          <p>Eén verzoek per seconde per website, robots.txt wordt gerespecteerd, User-Agent met contactadres. Niets wordt afgeleid of geraden.</p>
        </CardContent>
      </Card>
    </div>
  );
}
