# CCPay withdrawal sync + WingClub deposit verification

สคริปต์ Node.js + Playwright สำหรับนำยอด `ออก: บอทโอน` (`botOut.amount`) จากรายงานสรุปปิดรอบ CCPay ไปลง Google Sheets และตรวจยอดฝาก WingClub เทียบคอลัมน์ AD แบบ read-only

## การทำงาน

- รอบปกติเลือกวันก่อนหน้าตามเวลา `Asia/Bangkok` เช่น รัน 24/11 เวลา 00:01 จะอ่านยอด 23/11
- เลือกแท็บรูปแบบ `DD/MM/YY` โดยปีเป็น พ.ศ. สองหลัก เช่น `23/11/69`
- อ่านชื่อและเลขบัญชีจากคอลัมน์ `U` แล้วจับคู่กับ CCPay ทั้งชื่อและเลขบัญชี
- เขียนเฉพาะคอลัมน์ `AE` (`รายการถอน`) เป็นค่าติดลบตามรูปแบบเดิมของชีต
- อ่าน `GET /ajax/amb_creditamb_json` จาก WingClub ด้วย session ที่ล็อกอินเองและ 2FA แล้ว กรองซ้ำด้วย `เวลาเติม` (`datetime`) ตรงวัน, `statusID = 1` และตัดโบนัสทุกชนิด
- รวมยอดฝากตาม `toaccount`, เทียบกับ `AD` (`รายการฝาก`) และรายงานบัญชี/ชื่อ/ยอดที่ไม่ตรง แต่ **ยังไม่เขียน AD** ในช่วงตรวจสอบนี้
- หน้า WingClub `/amb/summary/withdraw` ไม่ถูกใช้เป็นแหล่งถอน; ยอดถอนยังยึด CCPay `daily-close → botOut.amount` และเขียน AE ตามเดิม
- หากชื่อไม่ตรง เลขบัญชีซ้ำ บัญชี CCPay หายจากชีต หรือแท็บไม่มี ระบบจะหยุด
- ข้ามเซลล์ที่ตรงอยู่แล้ว และอ่านค่ากลับมายืนยันทุกเซลล์หลังเขียน
- รายงานล่าสุดอยู่ที่ `.logs/latest.json`

## คำสั่ง

```powershell
npm.cmd install
npm.cmd test
npm.cmd run dry-run
npm.cmd run sync
```

ระบุวันเองสำหรับทดสอบ:

```powershell
npm.cmd run dry-run -- --day=2026-11-23
npm.cmd run sync -- --day=2026-11-23
```

หากเซสชัน CCPay หมดอายุ ให้รันคำสั่งต่อไปนี้แล้วเข้าสู่ระบบในหน้า Chrome ที่เปิดขึ้น:

```powershell
npm.cmd run login
```

หากเซสชัน WingClub หรือ Cloudflare หมดอายุ ให้รันคำสั่งต่อไปนี้ แล้วล็อกอินและทำ 2FA ด้วยตนเอง:

```powershell
npm.cmd run login:wingclub
```

ไฟล์ `.auth/browser-state.json` และ `.auth/wingclub-state.json` มีข้อมูลเซสชัน ห้ามส่งหรือเปิดเผยไฟล์เหล่านี้ สคริปต์ไม่เก็บ username, password หรือ OTP ใน source/config การตั้งค่า URL และคอลัมน์อยู่ใน `config.json`

## ปุ่มซิงค์บนเว็บไซต์ (runner bridge)

หน้าแรกคงปุ่ม **ดึงยอดรายการฝาก - ถอน** สำหรับขั้นตอนเดิม และไม่แสดงปุ่ม **ซิงค์ฝาก-ถอน** ที่เรียก runner อัตโนมัติ ส่วนปุ่ม **นำเข้ายอดถอน CCPay** ให้เลือกไฟล์ CSV (UTF-8 ไม่เกิน 128 KiB) ที่ส่งออกจากหน้าสรุปปิดรอบ CCPay ของแท็บที่เลือก แล้วตรวจวันที่ก่อนยืนยัน ตัว runner ตรวจว่ามีบัญชีถอนครบ 28 บัญชี จับคู่ชื่อและเลขบัญชี และเขียนเฉพาะยอด `บอทโอน` ลง AE ของบัญชีในไฟล์ ไม่เรียก CCPay หรือ WingClub และไม่แก้ AD หรือบัญชีอื่น

1. คัดลอก `.env.runner.example` เป็น `.env.runner` และตั้ง `WITHDRAWAL_RUNNER_SECRET` เป็นค่าสุ่มอย่างน้อย 32 ตัวอักษร (ห้ามใช้รหัสเข้าเว็บซ้ำ)
2. รัน `npm.cmd run runner` ในโฟลเดอร์นี้ บริการฟังเฉพาะ `127.0.0.1:4319`
3. ตั้ง HTTPS tunnel/reverse proxy ของผู้ดูแลให้ชี้มายังพอร์ตนี้ ไม่เปิดพอร์ตตรงสู่อินเทอร์เน็ต และไม่บันทึก Authorization header
4. ตั้ง `WITHDRAWAL_RUNNER_URL` เป็น HTTPS origin ของ tunnel และ `WITHDRAWAL_RUNNER_SECRET` ค่าเดียวกันใน server environment ของเว็บ แล้ว deploy ตาม workflow ของเว็บ
5. เครื่องนี้, runner และ tunnel ต้องเปิดอยู่ การกดปุ่มใช้ **วันที่ที่เลือกบนเว็บ** ส่วน scheduled CLI เดิมยังใช้วันก่อนหน้าตาม Bangkok

API: `POST /jobs` ยังรองรับงานรวมแบบเดิม `{ "day": "2026-11-22", "kind": "both" }` ส่วนปุ่ม CSV ส่ง `{ "day": "2026-11-22", "kind": "withdraw", "csv": "<เนื้อหาไฟล์>" }` และคืนสรุปยอดถอนเมื่อสำเร็จ `GET /jobs/{id}` ใช้ติดตามทั้งสองแบบ ทุกคำขอต้องมี `Authorization: Bearer <secret>` ไม่เปิด CORS และไม่รับ URL, คำสั่ง shell หรือช่วงเซลล์จากผู้เรียก ถ้า CSV ไม่ผ่านการตรวจ จะตอบ `422` ก่อนเริ่มงาน อัปเดตและรีสตาร์ต standalone runner ให้รองรับ `csv` ก่อน deploy เว็บเวอร์ชันนี้ ผล `partial` ของงานเดิมมี withdrawal summary และ deposit แบบใดแบบหนึ่ง:

- `{ status: "pending", message }` เมื่อ session/API WingClub ใช้ไม่ได้ โดย AD ไม่ถูกเขียน
- `{ status: "verified", message, matchedAccounts, changedAccounts, totalAmount, matchedAmount, normalTransactionCount, unmatchedSourceAccounts, otherSheetAccountsWithoutDeposits, nameMismatchAccounts, unmappedBankDirectoryAccounts, floatingCount, floatingAmount, anomalousRows, excludedBonusRows, excludedOutsideDayRows }` เมื่ออ่านและเทียบสำเร็จ โดยไม่ส่งรายการดิบ/เลขบัญชีและยังไม่เขียน AD

`deposit.status: "success"` และ job `success` สงวนไว้สำหรับ phase ที่เปิดเขียนและ verify AD หลังการ review เท่านั้น

คำขอเดิมที่ไม่ส่ง `csv` ยังดึงจาก CCPay เหมือนเดิม งานนำเข้า CSV ไม่แตะเซสชัน CCPay/WingClub ใช้เฉพาะสิทธิ์แก้ไข Google Sheets ที่ตั้งไว้กับ runner

ผล dry-run จริงของวันที่ **22 พฤศจิกายน 2026**: ถอน 28 บัญชีรวม 561,578.00 บาทและ AE ไม่เปลี่ยน; ฝากปกติ 7,261 รายการ, 44 บัญชี, รวม 2,032,927.08 บาท, จับคู่ชีตครบและ AD ไม่เปลี่ยนทั้ง 44 บัญชี; ตัดโบนัส 3,793 รายการ, ตัดข้อมูลข้ามวัน 6 รายการ, แยกฝากลอย 2 รายการรวม 200.01 บาท, พบชื่อไม่ตรง 2 บัญชีสำหรับ review และไม่มีการเขียน AD

CLI ทั้ง dry-run/write และ runner ใช้ `.auth/sync.lock` เดียวกัน ป้องกันงานมือ/งานตั้งเวลาบนเครื่องนี้ซ้อนกัน ไม่รับประกันการล็อกข้ามเครื่องหรือการแก้ชีตโดยตรง หาก process ถูก kill จะทิ้ง lock ไว้เพื่อความปลอดภัย: ตรวจว่าไม่มี sync/Chrome งานเดิมทำงาน ตรวจ `.logs/latest.json` และตรวจยอดในชีตก่อนลบ lock ด้วยตนเอง ห้ามลบ lock ของงานที่ยังทำงานอยู่

สถานะงานเก็บใน memory สูงสุด 100 งาน เมื่อ restart runner สถานะเดิมจะหาย แต่ lock ยังป้องกันการเขียนซ้อน ถ้าหน้าเว็บหมดเวลาหรือหา job ไม่เจอ **อย่ากดซ้ำทันที** ตรวจ log/ชีตก่อน งานอาจเขียนเสร็จหรือเขียนไปบางส่วนแล้ว ไม่มีการ retry งานเขียนอัตโนมัติ

การติดตั้งโค้ดอย่างเดียวไม่ได้สร้าง tunnel, ตั้ง secrets, เปิด runner ถาวร หรือ deploy เว็บ ต้องตั้งค่าทั้งหมดนี้ก่อนใช้งานจริง และใช้ runner เพียงเครื่องเดียวสำหรับ workbook นี้

สำเนาโค้ดใน repository เว็บอยู่ที่ `tools/withdrawal-runner` เพื่อ version control เท่านั้น สำหรับเครื่องปัจจุบันให้รันจาก `C:\Users\pondm\OneDrive\Desktop\ดึงรายการ` ที่ scheduled task ใช้อยู่ ไม่เปิด runner จากสำเนาใน repository พร้อมกัน เพราะแต่ละโฟลเดอร์มี lock คนละไฟล์ หากย้ายติดตั้งต้องย้ายทั้ง CLI/scheduled task และ runner ไป root เดียวกัน การต่ออายุ login ก็ใช้ lock เดียวกันเพื่อไม่เขียนทับ session ระหว่าง sync
