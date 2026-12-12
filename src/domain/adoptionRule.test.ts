import { describe, expect, it } from "vitest";
import { canBeAdopted, requiredApprovals } from "./adoptionRule";

describe("requiredApprovals", () => {
  it.each([
    { reviewers: 0, required: 0 },
    { reviewers: 1, required: 1 },
    { reviewers: 2, required: 2 },
    { reviewers: 3, required: 2 },
    { reviewers: 4, required: 3 },
    { reviewers: 9, required: 5 },
  ])("提案者以外が$reviewers人なら$required人の賛成が必要", ({
    reviewers,
    required,
  }) => {
    expect(requiredApprovals(reviewers)).toBe(required);
  });

  it.each([-1, 1.5, Number.NaN])("不正なメンバー数 %s を拒否する", (value) => {
    expect(() => requiredApprovals(value)).toThrow(RangeError);
  });
});

describe("canBeAdopted", () => {
  it("ちょうど半数では採用できない", () => {
    expect(canBeAdopted(2, 4)).toBe(false);
  });

  it("過半数に達すれば採用できる", () => {
    expect(canBeAdopted(3, 4)).toBe(true);
  });

  it("1人だけのアルバムでは賛成なしで採用できる", () => {
    expect(canBeAdopted(0, 0)).toBe(true);
  });
});
