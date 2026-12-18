import { describe, expect, it } from "vitest";
import { lookupCompany } from "@/lib/companies";

describe("company lookup (fake directory)", () => {
  it("finds a company by SIREN and maps name, legal form, address and head-office SIRET", async () => {
    const [c] = await lookupCompany({ siren: "912 345 674" });
    expect(c).toMatchObject({ name: "AM CONSEIL", legalForm: "SASU", siret: "91234567400017", city: "LYON" });
  });
  it("searches by name and returns nothing for an unknown SIREN", async () => {
    expect((await lookupCompany({ query: "bd sap" }))[0]?.siren).toBe("923456781");
    expect(await lookupCompany({ siren: "000000000" })).toEqual([]);
  });
});
