import { describe, expect, it } from "vitest";
import {
  formatCount,
  formatINR,
  formatRating,
  pluralize,
  priceRangeLabel,
} from "../utils/format";

describe("formatINR (Indian Rupee formatting)", () => {
  it("formats whole rupees with the rupee symbol and Indian digit grouping", () => {
    expect(formatINR(0)).toBe("₹0");
    expect(formatINR(295)).toBe("₹295");
    expect(formatINR(1234)).toBe("₹1,234");
    expect(formatINR(123456)).toBe("₹1,23,456");
    expect(formatINR(12345678)).toBe("₹1,23,45,678");
  });

  it("rounds decimals to the nearest rupee", () => {
    expect(formatINR(299.4)).toBe("₹299");
    expect(formatINR(299.5)).toBe("₹300");
  });

  it("handles negatives and invalid input", () => {
    expect(formatINR(-450)).toBe("-₹450");
    expect(formatINR("not a number")).toBe("₹0");
    expect(formatINR(undefined)).toBe("₹0");
    expect(formatINR(null)).toBe("₹0");
    expect(formatINR(Infinity)).toBe("₹0");
    expect(formatINR("1200")).toBe("₹1,200");
  });
});

describe("other formatters", () => {
  it("formats ratings with one decimal and falls back for invalid values", () => {
    expect(formatRating(4.6)).toBe("4.6");
    expect(formatRating(4)).toBe("4.0");
    expect(formatRating("abc")).toBe("—");
  });

  it("abbreviates large counts", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(999)).toBe("999");
    expect(formatCount(1000)).toBe("1k");
    expect(formatCount(2140)).toBe("2.1k");
    expect(formatCount("nope")).toBe("0");
  });

  it("pluralizes correctly", () => {
    expect(pluralize(1, "item")).toBe("1 item");
    expect(pluralize(2, "item")).toBe("2 items");
    expect(pluralize(2, "dish", "dishes")).toBe("2 dishes");
  });

  it("renders price range tiers with 1–3 rupee symbols", () => {
    expect(priceRangeLabel(1)).toBe("₹");
    expect(priceRangeLabel(2)).toBe("₹₹");
    expect(priceRangeLabel(3)).toBe("₹₹₹");
    expect(priceRangeLabel(99)).toBe("₹₹₹");
    expect(priceRangeLabel(0)).toBe("₹");
    expect(priceRangeLabel(undefined)).toBe("₹");
  });
});
