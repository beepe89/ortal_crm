import { describe, expect, it } from "vitest";
import { canCreateCatalogSkill, canEditSupplier, canImportCv, canSeeImport, canSeeSupplier, canUploadCompliance, canVerifyCompliance } from "@/lib/profile-access";

const admin = { id: "a", role: "ADMIN" as const };
const commercial = { id: "c", role: "COMMERCIAL" as const };
const manager = { id: "m", role: "MANAGER" as const };
const alice = { id: "alice", role: "CONSULTANT" as const };
const aliceProfile = { userId: "alice" };
const bobProfile = { userId: "bob" };

describe("WO-002 rights", () => {
  it("CV import: admin and commercial on any profile, a consultant on their own, never a manager", () => {
    expect(canImportCv(admin, bobProfile)).toBe(true);
    expect(canImportCv(commercial, null)).toBe(true);
    expect(canImportCv(alice, aliceProfile)).toBe(true);
    expect(canImportCv(alice, bobProfile)).toBe(false);
    expect(canImportCv(manager, aliceProfile)).toBe(false);
  });
  it("a consultant cannot open another consultant's import", () => {
    expect(canSeeImport(alice, { createdById: "x", consultant: bobProfile })).toBe(false);
    expect(canSeeImport(alice, { createdById: "alice", consultant: null })).toBe(false);
    expect(canSeeImport(alice, { createdById: "x", consultant: aliceProfile })).toBe(true);
    expect(canSeeImport(manager, { createdById: "x", consultant: aliceProfile })).toBe(false);
  });
  it("supplier record: admin edits, the consultant reads their own only", () => {
    expect(canSeeSupplier(alice, bobProfile)).toBe(false);
    expect(canSeeSupplier(alice, aliceProfile)).toBe(true);
    expect(canSeeSupplier(commercial, aliceProfile)).toBe(false);
    expect(canEditSupplier(alice)).toBe(false);
    expect(canEditSupplier(admin)).toBe(true);
  });
  it("compliance: upload by admin or the consultant, verification by admin only", () => {
    expect(canUploadCompliance(alice, aliceProfile)).toBe(true);
    expect(canUploadCompliance(alice, bobProfile)).toBe(false);
    expect(canUploadCompliance(manager, aliceProfile)).toBe(false);
    expect(canVerifyCompliance(alice)).toBe(false);
    expect(canVerifyCompliance(admin)).toBe(true);
  });
  it("only an admin creates catalogue skills", () => {
    expect(canCreateCatalogSkill(admin)).toBe(true);
    expect(canCreateCatalogSkill(commercial)).toBe(false);
  });
});
