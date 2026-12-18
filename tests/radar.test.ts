import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mentionsSapSoftware, relevantText, sirenOf } from "@/lib/radar/terms";
import { robotsAllows } from "@/lib/radar/http";
import { parseFeed, stripHtml } from "@/lib/radar/rss";
import { readRadarFixtures } from "@/lib/radar/fixtures";
import { mapBoamp, type BoampRecord } from "@/lib/radar/sources/boamp";
import { mapTed, type TedNotice } from "@/lib/radar/sources/ted";
import { mapDecp, type DecpRecord } from "@/lib/radar/sources/decp";
import { bodacc, bodaccQueriedSirens } from "@/lib/radar/sources/bodacc";
import { mapPressItem } from "@/lib/radar/sources/press";
import { checkFacts, quoteFound } from "@/lib/radar/facts";
import { fakeRadarDefault, type RawFact } from "@/lib/llm/prompts/radar-facts";
import { matchAccount } from "@/lib/radar/resolve";
import { productsIn } from "@/lib/radar/products";

const NOW = new Date("2026-12-18T10:00:00Z");

describe("SAP as software", () => {
  it.each([
    ["Tierce maintenance applicative SAP ECC 6", true],
    ["MAINTENANCE SAP BUSINESS OBJECT", true],
    ["Migration vers S/4HANA", true],
    ["Prestations de services à la personne (SAP)", false],
    ["Formation des sapeurs-pompiers", false],
    ["Fourniture de sapins de Noël", false],
    ["SAP — services à la personne pour les agents", false],
  ])("%s → %s", (t, v) => expect(mentionsSapSoftware(t)).toBe(v));
  it("extra terms of a source (ERP) count without SAP", () => expect(relevantText("Choix d'un nouvel ERP pour la direction financière", ["SAP", "ERP"])).toBe(true));
  it("SIREN from a SIRET with spaces", () => {
    expect(sirenOf("552 049 447 92805")).toBe("552049447");
    expect(sirenOf("50024")).toBeNull();
    expect(sirenOf(24690099900017)).toBe("246900999");
  });
  it("names SAP products", () => expect(productsIn("Bascule de SAP ECC vers S/4HANA et BW/4HANA")).toEqual(["S/4HANA", "ECC", "BW/4HANA"]));
});

describe("robots.txt", () => {
  const r = "User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\nAllow: /private/press\n";
  it("applies the rules for any agent, longest match first", () => {
    expect(robotsAllows(r, "/2026/article")).toBe(true);
    expect(robotsAllows(r, "/private/x")).toBe(false);
    expect(robotsAllows(r, "/private/press/a")).toBe(true);
    expect(robotsAllows("User-agent: *\nDisallow: /", "/a")).toBe(false);
    expect(robotsAllows("", "/a")).toBe(true);
  });
});

describe("collectors (recorded responses)", () => {
  it("BOAMP: keeps the SAP tender, gets the buyer's SIREN, never contact details", () => {
    const rows = readRadarFixtures<BoampRecord>("boamp", "results").map((r) => mapBoamp(r, ["SAP", "S/4HANA"])).filter(Boolean);
    expect(rows).toHaveLength(1);
    const e = rows[0]!;
    expect(e).toMatchObject({ source: "BOAMP", siren: "246900999", companyName: "Métropole de Valrhône" });
    expect(e.rawText).toContain("migration vers SAP S/4HANA");
    expect(e.rawText).not.toMatch(/DUPONT|jeanne|04 00 00/i);
    expect(e.licence).toMatch(/Licence Ouverte/);
  });
  it("TED: French buyer's SIREN from its SIRET, noise filtered", () => {
    const rows = readRadarFixtures<TedNotice>("ted", "notices").map((n) => mapTed(n)).filter(Boolean);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: "TED", siren: "538214790", companyName: "Énergies du Sud" });
    expect(rows[0]!.licence).toMatch(/TED/);
  });
  it("DECP: contract fact with end date from notification + duration", () => {
    const rows = readRadarFixtures<DecpRecord>("decp", "results").map((r) => mapDecp(r)).filter(Boolean);
    expect(rows).toHaveLength(2);
    const c = rows[0]!.facts!.find((f) => f.type === "CONTRACT")!;
    expect(c.data).toMatchObject({ amount: 480000, start: "2024-09-01", end: "2027-09-01", durationMonths: 36, holderSiren: "811223346" });
    expect(rows[0]!.facts!.some((f) => f.type === "SAP_PRODUCT" && f.data.product === "ECC")).toBe(true);
  });
  it("BODACC: queried only for radar SIRENs; a plain change of officers is not a trigger", async () => {
    bodaccQueriedSirens.length = 0;
    const rows = await bodacc.collect({ label: "BODACC", config: {} }, new Date("2026-01-01"), { now: NOW, demo: true, radarSirens: async () => ["538214790"] });
    expect(bodaccQueriedSirens).toEqual(["538214790"]);
    expect(rows.map((r) => r.externalId)).toEqual(["B900301"]);
    expect(rows[0].rawText).toContain("Fusion-absorption");
    const none = await bodacc.collect({ label: "BODACC", config: {} }, new Date("2026-01-01"), { now: NOW, demo: true, radarSirens: async () => [] });
    expect(none).toEqual([]);
  });
  it("press: RSS items about SAP only, with the feed as licence", () => {
    const items = parseFeed(readFileSync("tests/fixtures/radar/press/presse-it-demo.xml", "utf8"));
    expect(items).toHaveLength(3);
    expect(items[0].summary).toContain("accompagné par Kéranis Conseil");
    const ev = items.map((i) => mapPressItem(i, "Presse IT (démo)")).filter(Boolean);
    expect(ev).toHaveLength(2);
    expect(ev[0]!.licence).toContain("Presse IT (démo)");
  });
  it("strips HTML and entities", () => expect(stripHtml("<p>L&#8217;ERP&nbsp;<b>SAP</b></p>")).toBe("L’ERP SAP"));
});

describe("facts", () => {
  const text = "Le groupe bascule de SAP ECC vers S/4HANA en 2027, accompagné par Delaware.";
  const f = (o: Partial<RawFact>): RawFact => ({ type: "SAP_PRODUCT", quote: "", confidence: 0.9, product: null, version: null, projectType: null, phase: null, startDate: null, endDate: null, partner: null, partnerRole: null, amount: null, durationMonths: null, holder: null, trigger: null, role: null, module: null, contractType: null, ...o });
  it("drops a fact whose quote is not in the text", () => {
    const r = checkFacts([f({ product: "S/4HANA", quote: "bascule de SAP ECC vers S/4HANA" }), f({ product: "Ariba", quote: "déploie SAP Ariba" })], text);
    expect(r.kept.map((k) => k.data.product)).toEqual(["S/4HANA"]);
    expect(r.dropped).toBe(1);
  });
  it("drops a fact missing what its type needs", () => expect(checkFacts([f({ type: "PARTNER", quote: "accompagné par Delaware" })], text).dropped).toBe(1));
  it("ignores spacing, case and typographic quotes when checking a quote", () => expect(quoteFound("Le  groupe BASCULE de SAP ECC", text)).toBe(true));
  it("the fake reader finds product, project, partner and company", () => {
    const r = fakeRadarDefault("Titre : Groupe Vernay lance sa migration vers SAP S/4HANA\nSource : PRESS\n\nLe groupe industriel lyonnais bascule de SAP ECC vers S/4HANA en 2027, accompagné par Delaware.");
    expect(r.company).toBe("Groupe Vernay");
    expect(r.facts.map((x) => x.type).sort()).toEqual(["PARTNER", "PROJECT", "SAP_PRODUCT", "SAP_PRODUCT"]);
    expect(checkFacts(r.facts, "Groupe Vernay lance sa migration vers SAP S/4HANA\nLe groupe industriel lyonnais bascule de SAP ECC vers S/4HANA en 2027, accompagné par Delaware.").dropped).toBe(0);
  });
});

describe("resolution", () => {
  const accounts = [{ id: "a1", name: "Énergies du Sud", siren: "538214790" }, { id: "a2", name: "RetailCo", siren: null }];
  it("SIREN first, then normalised name", () => {
    expect(matchAccount({ siren: "538214790", companyName: "ENERGIES DU SUD SA" }, accounts)?.id).toBe("a1");
    expect(matchAccount({ siren: null, companyName: "RETAILCO" }, accounts)?.id).toBe("a2");
    expect(matchAccount({ siren: "999999999", companyName: "Inconnue" }, accounts)).toBeNull();
  });
});
