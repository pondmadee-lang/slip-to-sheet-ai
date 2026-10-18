import { describe, expect, it } from "vitest";
import { bankClass } from "./bankStyle";

const EXPECTED: Record<string, string> = {
  KBANK: "bank-kbank",
  SCB: "bank-scb",
  KTB: "bank-ktb",
  BBL: "bank-bbl",
  TTB: "bank-ttb",
  BAY: "bank-bay",
  GSB: "bank-gsb",
  BAAC: "bank-baac",
  KKP: "bank-kkp",
  CIMBT: "bank-cimbt",
  TISCO: "bank-tisco",
  UOB: "bank-uob",
  LHBANK: "bank-lhb",
  GHB: "bank-ghb",
  PROMPTPAY: "bank-promptpay",
  TRUE: "bank-true",
};

describe("bankClass", () => {
  it("gives every bank in the picker its own colour", () => {
    const got = Object.keys(EXPECTED).map(bankClass);
    expect(got).toEqual(Object.values(EXPECTED));
    expect(new Set(got).size).toBe(Object.keys(EXPECTED).length);
    expect(got).not.toContain("bank-other");
  });

  it("is case insensitive", () => {
    expect(bankClass("kbank")).toBe("bank-kbank");
    expect(bankClass("promptpay")).toBe("bank-promptpay");
  });

  it("accepts Thai bank names", () => {
    expect(bankClass("กสิกร")).toBe("bank-kbank");
    expect(bankClass("ออมสิน")).toBe("bank-gsb");
    expect(bankClass("อาคารสงเคราะห")).toBe("bank-ghb");
  });

  it("falls back to a neutral colour for unknown banks", () => {
    expect(bankClass("")).toBe("bank-other");
    expect(bankClass("SOMEBANK")).toBe("bank-other");
  });
});
