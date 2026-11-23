// Deposit synchronization is intentionally unavailable until the backoffice URL,
// authentication and bill schema have been supplied and validated with dry-run.
export const DEPOSIT_PENDING_MESSAGE = 'ยังไม่ได้รับข้อมูลเว็บหลังบ้านสำหรับรายการเติมเงิน จึงยังไม่ดึงและไม่เขียนยอดฝากในคอลัมน์ AD';

export async function runDepositSync() {
  return {
    status: 'pending',
    message: DEPOSIT_PENDING_MESSAGE,
  };
}
