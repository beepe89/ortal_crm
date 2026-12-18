import { afterEach, describe, expect, it } from "vitest";
import { activeSources, selectedSources } from "@/lib/market/sources";

const saved = { ...process.env };
afterEach(() => {
  for (const k of ["MARKET_SOURCES", "MARKET_DEMO"]) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("market sources", () => {
  it("queries Adzuna only by default", () => {
    delete process.env.MARKET_SOURCES;
    expect(selectedSources().map((s) => s.name)).toEqual(["adzuna"]);
  });
  it("reads the list from MARKET_SOURCES", () => {
    process.env.MARKET_SOURCES = "france_travail, adzuna";
    expect(selectedSources().map((s) => s.name)).toEqual(["france_travail", "adzuna"]);
  });
  it("skips a source without keys unless demo mode is on (no fixtures in production)", () => {
    delete process.env.MARKET_SOURCES;
    delete process.env.MARKET_DEMO;
    expect(activeSources()).toEqual([]);
    process.env.MARKET_DEMO = "true";
    expect(activeSources().map((s) => s.name)).toEqual(["adzuna"]);
  });
});
