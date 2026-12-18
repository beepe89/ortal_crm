import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extract } from "@/lib/llm";
import { RadarQuery, PROMPT_VERSION, askPrompt, fakeAskDefault, EXAMPLE_QUESTIONS } from "@/lib/llm/prompts/radar-ask";
import { decodeQuery, encodeQuery, queryChips } from "@/lib/radar/ask";
import { fitLogistic, weightsFromCoefficients } from "@/lib/radar/refit";
import { gdeltDate, mapGdelt } from "@/lib/radar/sources/gdelt";
import { mapPressItem, urlHash } from "@/lib/radar/sources/press";
import { parseFeed } from "@/lib/radar/rss";

const fx = JSON.parse(readFileSync("tests/fixtures/radar/ask/questions.json", "utf8")) as { examples: { question: string; expected: RadarQuery }[]; refusal: string };
const ask = async (q: string) => (await extract(RadarQuery, q, { prompt: askPrompt("2026-12-18", []), promptVersion: PROMPT_VERSION, fakeDefault: fakeAskDefault })).data;

describe("ask the radar (fake provider)", () => {
  it("the suggestions are the ten tested questions", () => expect(EXAMPLE_QUESTIONS).toEqual(fx.examples.map((e) => e.question)));
  it.each(fx.examples.map((e) => [e.question, e.expected] as const))("%s", async (q, expected) => {
    expect(await ask(q)).toEqual(expected);
  });
  it("refuses a question outside the radar, with no filter", async () => {
    const r = await ask(fx.refusal);
    expect(r.refused).toBe(true);
    expect(r.refusal).toMatch(/radar/);
    expect(queryChips(r)).toEqual([]);
  });
  it("filters travel in the URL; a chip removes one filter", () => {
    const f = fx.examples[0].expected;
    expect(decodeQuery(encodeQuery(f))).toEqual(f);
    expect(decodeQuery("not-base64-json")).toBeNull();
    const chips = queryChips(f);
    expect(chips.map((c) => c.label)).toEqual(["Région : Bretagne", "Secteur : agroalimentaire", "Produit : ECC", "Offre d'emploi SAP sur 90 jours"]);
    expect(chips[0].without.regions).toEqual([]);
    expect(chips[0].without.products).toEqual(["ECC"]);
  });
});

describe("weight refit", () => {
  // synthetic history: conversion driven by need and timing, not by momentum
  const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const X = Array.from({ length: 120 }, () => [rnd(), rnd(), rnd(), rnd(), rnd()]);
  const y = X.map((x) => (2.5 * x[0] + 2 * x[1] + 0.3 * x[2] - 2.5 + (rnd() - 0.5) * 0.6 > 0 ? 1 : 0));
  it("learns which components predict conversion", () => {
    const f = fitLogistic(X, y);
    expect(f.w[0]).toBeGreaterThan(f.w[4]);
    expect(f.w[1]).toBeGreaterThan(f.w[4]);
    expect(f.accuracy).toBeGreaterThan(0.8);
  });
  it("turns coefficients into weights summing to 100 with a floor of 5", () => {
    const w = weightsFromCoefficients(fitLogistic(X, y).w);
    expect(Object.values(w).reduce((t, v) => t + v, 0)).toBe(100);
    expect(Math.min(...Object.values(w))).toBeGreaterThanOrEqual(5);
    expect(w.need).toBeGreaterThan(w.momentum);
    expect(weightsFromCoefficients([-1, -1, -1, -1, -1])).toEqual({ need: 20, timing: 20, fit: 20, access: 20, momentum: 20 });
  });
});

describe("GDELT", () => {
  it("maps ArtList articles about SAP, dated from seendate", () => {
    expect(gdeltDate("20261216T091500Z").toISOString()).toBe("2026-12-16T09:15:00.000Z");
    const e = mapGdelt({ url: "https://journal-eco.example/a", title: "La Métropole migre son ERP SAP ECC vers S/4HANA", seendate: "20261217T070000Z", domain: "journal-eco.example" });
    expect(e).toMatchObject({ source: "PRESS", externalId: urlHash("https://journal-eco.example/a") });
    expect(mapGdelt({ url: "https://x.example/foot", title: "Le club remporte le derby", seendate: "20261217T070000Z" })).toBeNull();
  });
  it("an article already read through an RSS feed has the same key (deduplicated by URL)", () => {
    const rss = parseFeed(readFileSync("tests/fixtures/radar/press/presse-it-demo.xml", "utf8")).find((i) => i.link.includes("vernay"))!;
    const fromRss = mapPressItem(rss, "Presse IT (démo)")!;
    const fromGdelt = mapGdelt({ url: "https://presse-it.example/2026/12/vernay-s4hana", title: "Groupe Vernay lance sa migration vers SAP S/4HANA", seendate: "20261216T091500Z" })!;
    expect(fromGdelt.source).toBe(fromRss.source);
    expect(fromGdelt.externalId).toBe(fromRss.externalId);
  });
});
