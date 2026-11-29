import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { isChurchLike, parseAnbiXml, parseCbfRegister, usableWebsite } from "@/features/import/registers-parse";
import { cleanPlace, provinceFromPlace } from "@/features/organizations/place";

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");

describe("ANBI-register", () => {
  const recs = parseAnbiXml(fx("anbi-sample.xml"));

  it("slaat de overheidsregels zonder RSIN over", () => {
    expect(recs.some((r) => r.name === "Staat der Nederlanden")).toBe(false);
    expect(recs.some((r) => r.name === "Provincie")).toBe(false);
  });

  it("leest naam, RSIN, plaats en website", () => {
    const r = recs.find((x) => x.name === "Lectorium Rosicrucianum")!;
    expect(r.rsin).toBe("001000652");
    expect(r.place).toBe("Haarlem");
    expect(r.website).toBe("http://www.rozenkruis.nl/");
    expect(r.alias).toBe("ROZENKRUIS");
    expect(r.since).toBe("2008-01-01");
  });

  it("herkent kerkelijke gemeenten, maar laat stichtingen staan", () => {
    expect(isChurchLike("Hervormde Gemeente Te Rhoon")).toBe(true);
    expect(isChurchLike("Christelijke Gemeente Van Jehovah's Getuigen In Nederland")).toBe(true);
    expect(isChurchLike("Protestantse Gemeente Te Hengelo (ov)")).toBe(true);
    expect(isChurchLike("Parochie H. Maria")).toBe(true);
    expect(isChurchLike("Stichting Vrienden van de Bavokerk")).toBe(false);
    expect(isChurchLike("Stichting Voor Vrouwen Door Vrouwen")).toBe(false);
    expect(isChurchLike("Lectorium Rosicrucianum")).toBe(false);
  });

  it("negeert websites die niet van de instelling zelf zijn", () => {
    expect(usableWebsite("http://www.jw-anbi.nl.")).toBeNull();
    expect(usableWebsite("https://www.facebook.com/stichtingx")).toBeNull();
    expect(usableWebsite("http://www.rozenkruis.nl/")).toBe("http://www.rozenkruis.nl/");
  });
});

describe("CBF-register", () => {
  const recs = parseCbfRegister(fx("cbf-register.html"));

  it("leest alle regels met RSIN, sector, klasse en status", () => {
    expect(recs).toHaveLength(8);
    const r = recs.find((x) => x.name === "'Je mag er zijn' Midden Nederland")!;
    expect(r.rsin).toBe("851767655");
    expect(r.kvk).toBe("55568696");
    expect(r.sectors).toEqual(["Welzijn"]);
    expect(r.sizeClass).toBe("A");
    expect(r.status).toBe("Erkend");
    expect(r.url).toBe("https://cbf.nl/organisaties/je-mag-er-zijn-midden-nederland");
  });

  it("haalt [Opgeheven] uit de naam en laat de status staan", () => {
    const r = recs.find((x) => x.name === "Lymefonds")!;
    expect(r.status).toBe("Opgezegd");
    expect(r.url).toBeNull();
  });
});

describe("provincie uit woonplaats", () => {
  it("kent woonplaatsen en gemeenten", () => {
    expect(provinceFromPlace("Haarlem")).toBe("Noord-Holland");
    expect(provinceFromPlace("Den Dolder")).toBe("Utrecht");
    expect(provinceFromPlace("Rhoon")).toBe("Zuid-Holland");
    expect(provinceFromPlace("Emmen")).toBe("Drenthe");
  });

  it("gebruikt het achtervoegsel bij dubbele namen", () => {
    expect(provinceFromPlace("Hengelo Ov")).toBe("Overijssel");
    expect(provinceFromPlace("Scherpenzeel Gld")).toBe("Gelderland");
    expect(provinceFromPlace("Hengelo (Gld)")).toBe("Gelderland");
    expect(provinceFromPlace("Bergen NH")).toBe("Noord-Holland");
  });

  it("laat onbekende plaatsen leeg", () => {
    expect(provinceFromPlace("EU en EER")).toBeNull();
    expect(provinceFromPlace("")).toBeNull();
  });

  it("toont de plaats zonder achtervoegsel", () => {
    expect(cleanPlace("Hengelo Ov")).toBe("Hengelo");
    expect(cleanPlace("Scherpenzeel (gld)")).toBe("Scherpenzeel");
    expect(cleanPlace("Den Haag")).toBe("Den Haag");
  });
});
