import { describe, expect, it, vi } from "vitest";
import { checkedTransactionRow } from "./transaction-write";
import { writeRow } from "./sheets.server";
vi.mock("./google-auth.server", () => ({ googleSheetsHeaders: async () => ({ Authorization: "Bearer test-token", "Content-Type": "application/json" }) }));
const transfer = ["kim", "17:32", "", "อภัสรา", "ย้ายเงิน", "", -20000, "สราวุธ GSB 020492724503", "", "", -35, "สำเร็จ"];
describe("incoming write guard", () => {
  it("sends รับเงิน in I214 through the write boundary and never writes J", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await writeRow("17/10/69", 214, transfer, new Set([String(transfer[3]), String(transfer[7])]));
      const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body ?? "{}");
      expect(fetchMock.mock.calls[0]?.[0]).toContain("https://sheets.googleapis.com/v4/spreadsheets/");
      expect(body.data[0].range).toBe("'17/10/69'!A214:I214");
      expect(body.data[0].values[0][8]).toBe("รับเงิน");
      expect(body.data[1].range).toBe("'17/10/69'!K214:L214");
      expect(body.data).toHaveLength(2);
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });
  it("fills missing I with รับเงิน before writing", () => {
    const r = checkedTransactionRow(transfer);
    expect(r[8]).toBe("รับเงิน");
    expect(r[9]).toBe("");
    expect(transfer[8]).toBe("");
  });
  it("keeps unknown account names pending in every case", () => {
    const r = checkedTransactionRow(transfer, new Set([String(transfer[3])]));
    expect(r[11]).toBe("รอตรวจ");
    expect(r[7]).toBe("");
  });
  it("keeps a missing destination pending", () => {
    const r = [...transfer]; r[7] = "";
    expect(checkedTransactionRow(r, new Set([String(r[3])]))[11]).toBe("รอตรวจ");
  });
  it("permits success for both names in the dropdown and fills the receipt type", () => {
    const r = checkedTransactionRow(transfer, new Set([String(transfer[3]), String(transfer[7])]));
    expect(r[11]).toBe("สำเร็จ");
    expect(r[8]).toBe("รับเงิน");
  });
  it("rejects a conflicting incoming type", () => {
    const r = [...transfer]; r[8] = "กดเงิน";
    expect(() => checkedTransactionRow(r)).toThrow("รายการโอนเข้าต้องระบุ รับเงิน ในช่อง I");
  });
  it("keeps cash withdrawals without an incoming leg", () => {
    const r = [...transfer]; r[4] = "กดเงิน"; r[7] = "";
    expect(checkedTransactionRow(r)[8]).toBe("");
  });
});
