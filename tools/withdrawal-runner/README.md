# CCPay withdrawal sync

สคริปต์ Node.js + Playwright สำหรับนำยอด `ออก: บอทโอน` (`botOut.amount`) จากรายงานสรุปปิดรอบ CCPay ไปลง Google Sheets

## การทำงาน

- รอบปกติเลือกวันก่อนหน้าตามเวลา `Asia/Bangkok` เช่น รัน 24/11 เวลา 00:01 จะอ่านยอด 23/11
- เลือกแท็บรูปแบบ `DD/MM/YY` โดยปีเป็น พ.ศ. สองหลัก เช่น `23/11/69`
- อ่านชื่อและเลขบัญชีจากคอลัมน์ `U` แล้วจับคู่กับ CCPay ทั้งชื่อและเลขบัญชี
- เขียนเฉพาะคอลัมน์ `AE` (`รายการถอน`) เป็นค่าติดลบตามรูปแบบเดิมของชีต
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

ไฟล์ `.auth/browser-state.json` มีข้อมูลเซสชัน ห้ามส่งหรือเปิดเผยไฟล์นี้ การตั้งค่าอยู่ใน `config.json`

## ปุ่มซิงค์บนเว็บไซต์ (runner bridge)

เว็บส่งวันที่และ `kind: "both"` ผ่าน backend ที่ตรวจ session แล้ว ตัว runner ในเครื่องใช้เซสชัน CCPay เดิมและเขียนชีตด้วยขั้นตอนเดิม ไม่ส่ง cookies หรือเลขบัญชีกลับเว็บไซต์ ปุ่ม **ซิงค์ฝาก-ถอน** ยังซิงค์ได้เฉพาะยอดถอนใน AE: ยังไม่ได้รับข้อมูลเว็บหลังบ้านสำหรับรายการเติมเงิน จึงยังไม่ดึงและไม่เขียนยอดฝากในคอลัมน์ AD งานจึงจบด้วย `partial` พร้อมยอดถอนที่สำเร็จและสถานะฝาก `pending` ไม่ใช่ `success`

1. คัดลอก `.env.runner.example` เป็น `.env.runner` และตั้ง `WITHDRAWAL_RUNNER_SECRET` เป็นค่าสุ่มอย่างน้อย 32 ตัวอักษร (ห้ามใช้รหัสเข้าเว็บซ้ำ)
2. รัน `npm.cmd run runner` ในโฟลเดอร์นี้ บริการฟังเฉพาะ `127.0.0.1:4319`
3. ตั้ง HTTPS tunnel/reverse proxy ของผู้ดูแลให้ชี้มายังพอร์ตนี้ ไม่เปิดพอร์ตตรงสู่อินเทอร์เน็ต และไม่บันทึก Authorization header
4. ตั้ง `WITHDRAWAL_RUNNER_URL` เป็น HTTPS origin ของ tunnel และ `WITHDRAWAL_RUNNER_SECRET` ค่าเดียวกันใน server environment ของเว็บ แล้ว deploy ตาม workflow ของเว็บ
5. เครื่องนี้, runner และ tunnel ต้องเปิดอยู่ การกดปุ่มใช้ **วันที่ที่เลือกบนเว็บ** ส่วน scheduled CLI เดิมยังใช้วันก่อนหน้าตาม Bangkok

API: `POST /jobs` พร้อม JSON `{ "day": "2026-11-22", "kind": "both" }` และ `GET /jobs/{id}` ต้องมี `Authorization: Bearer <secret>` ทุกครั้ง ไม่เปิด CORS และไม่รับ URL, คำสั่ง shell หรือยอดเงินจากผู้เรียก คำตอบเริ่มงาน/ระหว่างรันมี `id`, `day`, `kind: "both"`, `status: "running"`; เมื่อถอนสำเร็จแต่ฝากยังไม่พร้อม คำตอบเป็น `status: "partial"` และ `result: { kind: "both", tabName, withdrawal: { matchedAccounts, changedAccounts, totalAmount, otherSheetAccountsNotInCcpay, tabName }, deposit: { status: "pending", message: "ยังไม่ได้รับข้อมูลเว็บหลังบ้านสำหรับรายการเติมเงิน จึงยังไม่ดึงและไม่เขียนยอดฝากในคอลัมน์ AD" } }` โครงสร้างเดียวกันรองรับ `deposit.status: "success"` และ `status: "success"` เมื่อมีการพัฒนาฝากในอนาคตเท่านั้น

รองรับคำขอเดิม `{ "day": "2026-11-22" }` เพื่อความเข้ากันได้ โดยกำหนด `kind: "withdraw"` ให้และคืนผลสำเร็จแบบเดิม แต่ frontend ใหม่ส่ง `kind: "both"` เท่านั้น เมื่อได้ `partial` เว็บจะรีเฟรชและปลดล็อกปุ่มเพราะทราบว่างานถอนเสร็จแล้ว แต่ต้องอ่านคำเตือนและตรวจ AE, AD และ runner ก่อนกดซ้ำ อย่ากดซ้ำโดยไม่ตรวจสอบ

CLI ทั้ง dry-run/write และ runner ใช้ `.auth/sync.lock` เดียวกัน ป้องกันงานมือ/งานตั้งเวลาบนเครื่องนี้ซ้อนกัน ไม่รับประกันการล็อกข้ามเครื่องหรือการแก้ชีตโดยตรง หาก process ถูก kill จะทิ้ง lock ไว้เพื่อความปลอดภัย: ตรวจว่าไม่มี sync/Chrome งานเดิมทำงาน ตรวจ `.logs/latest.json` และตรวจยอดในชีตก่อนลบ lock ด้วยตนเอง ห้ามลบ lock ของงานที่ยังทำงานอยู่

สถานะงานเก็บใน memory สูงสุด 100 งาน เมื่อ restart runner สถานะเดิมจะหาย แต่ lock ยังป้องกันการเขียนซ้อน ถ้าหน้าเว็บหมดเวลาหรือหา job ไม่เจอ **อย่ากดซ้ำทันที** ตรวจ log/ชีตก่อน งานอาจเขียนเสร็จหรือเขียนไปบางส่วนแล้ว ไม่มีการ retry งานเขียนอัตโนมัติ

การติดตั้งโค้ดอย่างเดียวไม่ได้สร้าง tunnel, ตั้ง secrets, เปิด runner ถาวร หรือ deploy เว็บ ต้องตั้งค่าทั้งหมดนี้ก่อนใช้งานจริง และใช้ runner เพียงเครื่องเดียวสำหรับ workbook นี้

สำเนาโค้ดใน repository เว็บอยู่ที่ `tools/withdrawal-runner` เพื่อ version control เท่านั้น สำหรับเครื่องปัจจุบันให้รันจาก `C:\Users\pondm\OneDrive\Desktop\ดึงรายการ` ที่ scheduled task ใช้อยู่ ไม่เปิด runner จากสำเนาใน repository พร้อมกัน เพราะแต่ละโฟลเดอร์มี lock คนละไฟล์ หากย้ายติดตั้งต้องย้ายทั้ง CLI/scheduled task และ runner ไป root เดียวกัน การต่ออายุ login ก็ใช้ lock เดียวกันเพื่อไม่เขียนทับ session ระหว่าง sync
