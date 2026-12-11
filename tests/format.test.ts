import { describe, expect, it } from "vitest";
import { currency, datetime, fallback, field, number, truncate, yesno } from "../src/format.js";
import { fill } from "../src/template.js";

const fmt = { locale: "en-US", timezone: "UTC" };

describe("typed placeholder helpers", () => {
  it("build the same strings as hand-written placeholders", () => {
    expect(currency("grand", "EUR", 2)).toBe("{{grand | currency:EUR:2}}");
    expect(currency("grand", "USD", undefined, "code")).toBe("{{grand | currency:USD::code}}");
    expect(number("items[0].total", 2)).toBe("{{items[0].total | number:2}}");
    expect(datetime("date", undefined, "short")).toBe("{{date | datetime:medium:short}}");
    expect(field("this")).toBe("{{this}}");
    expect(fallback("note", "n/a: none")).toBe("{{note | default:'n/a: none'}}");
    expect(yesno("paid", undefined, "Unpaid")).toBe("{{paid | yesno:Yes:Unpaid}}");
  });

  it("render through the formatters", () => {
    const data = [{ grand: 11.43, total: 1234.5, note: "", long: "abcdefgh", paid: false }];
    expect(fill(currency("grand", "EUR", 2), data, fmt)).toBe("€11.43");
    expect(fill(currency("grand", "USD", 2, "code"), data, fmt)).toMatch(/^USD\s11\.43$/);
    expect(fill(number("total", 1), data, fmt)).toBe("1,234.5");
    expect(fill(fallback("note", "n/a: none"), data, fmt)).toBe("n/a: none");
    expect(fill(truncate("long", 3, "..."), data, fmt)).toBe("abc...");
    expect(fill(yesno("paid", "Paid", "Due"), data, fmt)).toBe("Due");
  });

  it("reject bad paths and arguments", () => {
    expect(() => number("a b")).toThrow(/Invalid data path/);
    expect(() => fallback("x", "}}")).toThrow(/{ or }/);
  });

  it("catch mistakes at compile time", () => {
    // These lines are checked by `tsc`: each must be a type error.
    // @ts-expect-error not an ISO currency code
    currency("grand", "EURO", 2);
    // @ts-expect-error decimals must be a number
    number("total", "2");
    // @ts-expect-error not a date style
    datetime("date", "tiny");
  });
});
