# Slip To Sheet Ai

สร้างเว็บแอปพลิเคชันสแกนสลิปโอนเงิน (Thai Bank Slip OCR) และบันทึกข้อมูลลง Google Sheet "ตารางเทพ" (Spreadsheet ID: 1ZmPRwVJA_G_XgIYHXZkO86mWIrjcsTNc0v2nX60qAKI) อัตโนมัติ

ฟังก์ชันและโครงสร้างของระบบ:
1. การสแกนอ่านสลิปธนาคารไทย (AI Slip Scanner):
   - รองรับการอัปโหลดรูปภาพ ลากวาง (Drag & Drop) หรือถ่ายรูปสลิปจากมือถือ
   - ใช้ AI Vision ตรวจสอบและดึงข้อมูลจากสลิปโอนเงินทุกธนาคารไทย (KBANK, SCB, KTB, BBL, GSB, TTB, กรุงศรี และพร้อมเพย์)
   - ข้อมูลที่ดึง: ธนาคารต้นทาง, ชื่อ/เลขบัญชีผู้โอน, ธนาคารปลายทาง, ชื่อ/เลขบัญชีผู้รับ, จำนวนเงิน, วันที่และเวลา, เลขที่อ้างอิงธุรกรรม
   - ระบบป้องกันสลิปซ้ำ (Deduplication) ตรวจสอบจากเลขอ้างอิงและประวัติรายการ

2. ระบบจับคู่บัญชีอัตโนมัติ (Account Mapping):
   - จับคู่บัญชีต้นทาง-ปลายทางเข้ากับรายชื่อ Master Account จาก Google Sheet ในคอลัมน์ U (เช่น "สุกัญญา KBANK 2211233640", "ธเนศ SCB 1852306624")
   - รองรับการอ้างอิงรหัส 4 ตัวจากแท็บ "Slip Account Mapping"

3. ช่องคำสั่งด่วน / ธุรกรรมเงินสด (Quick Command Bar):
   - ช่องกรอกคำสั่งย่อ เช่น `U34 02.54 1000` (U34 = บัญชีแถว 34 ในคอลัมน์ U, เวลา 02:54, ยอด 1,000 บาท รายการกดเงิน) หรือคำสั่งโอนเงิน `3955 10000 0992`

4. บันทึกข้อมูลลง Google Sheets ประจำวัน:
   - บันทึกลงแท็บประจำวันรูปแบบ ววดดปป (เช่น วันนี้คือ `151069`) หรือสร้างแท็บใหม่จากแท็บ `ต้นฉบับ` หากยังไม่มี
   - เขียนลงคอลัมน์ A ถึง L ให้ตรงตามโครงสร้างเดิม:
     - คอลัมน์ A: ผู้ทำรายการ (เช่น "บอท" หรือชื่อผู้ใช้งาน)
     - คอลัมน์ B: เวลา (HH:MM)
     - คอลัมน์ D: บัญชีต้นทาง
     - คอลัมน์ E: รายการ ("ย้ายเงิน" หรือ "กดเงิน")
     - คอลัมน์ G: เงินออก (ยอดลบ เช่น -10,000.00)
     - คอลัมน์ H: บัญชีปลายทาง (กรณีโอนย้าย)
     - คอลัมน์ I: รายการ ("รับเงิน")
     - คอลัมน์ J: เงินเข้า (ยอดบวก เช่น 10,000.00)
     - คอลัมน์ K: ค่าธรรมเนียม
     - คอลัมน์ L: สถานะ ("สำเร็จ")

5. แดชบอร์ดสรุปยอดและจัดการ:
   - แสดงสถานะยอดคงเหลือสุทธิและรายการของแต่ละบัญชี Master Accounts (ดึงค่าคำนวณจากคอลัมน์ U ถึง AH ในชีต) แยกหมวดหมู่ตามธนาคาร
   - แสดงประวัติรายการของวันนี้ (Today's Transactions) พร้อมปุ่มกดย้อนดูหรือตรวจสอบสถานะ
   - UI สวยงาม ทันสมัย เรียบหรู รองรับภาษาไทย ใช้งานได้สะดวกรวดเร็วทั้งบนมือถือและคอมพิวเตอร์
   - เชื่อมต่อกับ Google Sheets ผ่าน Google Sheets Connector หรือ Edge Function ที่ซิงค์ชีตโดยตรง

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://slip-to-sheet-ai.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/410bbb6a-ad2c-459b-b6c2-d9dd99b938c3).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
