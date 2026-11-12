import { accountEditInput } from "./account-input";
import { renameAccountSafely } from "./account-mutations.server";
import { importAccountLimits } from "./account-limits.server";

export async function editAccount(input: unknown) {
  const data = accountEditInput.parse(input);
  const number = data.number.replace(/\D/g, "");
  const name = [data.person.trim(), data.bank, number].filter(Boolean).join(" ");
  const renamed = name !== data.oldName;
  // Limit-only edits must not rewrite daily account names or balance cells.
  await renameAccountSafely(data.oldName, data);
  if (data.dailyLimit !== undefined) {
    try {
      await importAccountLimits([
        {
          bank: data.bank,
          number,
          units: data.dailyLimit / 10_000,
          displayName: data.person.trim(),
        },
      ]);
    } catch (error) {
      if (renamed)
        throw new Error(
          `แก้ข้อมูลบัญชีแล้ว แต่บันทึกวงเงินไม่สำเร็จ: ${error instanceof Error ? error.message : "กรุณาลองใหม่"}`,
        );
      throw error;
    }
  }
  return { name };
}

