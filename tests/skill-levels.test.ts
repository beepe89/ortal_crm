import { describe, expect, it } from "vitest";
import { parseSkillLevel, skillLevelLabel } from "@/lib/skill-levels";

describe("skill levels", () => {
  it("names the four levels", () => {
    expect([1, 2, 3, 4].map(skillLevelLabel)).toEqual(["Junior", "Confirmé", "Senior", "Expert"]);
  });
  it.each([["3", 3], ["9", 4], ["0", 2], ["", 2], [null, 2], ["abc", 2], ["1", 1]])("form value %s → %i", (v, l) => {
    expect(parseSkillLevel(v)).toBe(l);
  });
});
