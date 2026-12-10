# FB Boost Panel

แพลตฟอร์ม SMM Panel (เน้น Facebook): สมาชิก, Dashboard, บริการ, สั่งซื้อ, เครดิต, Admin Panel
Backend: Node.js + Express + PostgreSQL | Frontend: HTML + JS + Tailwind (CDN) + Lucide

## ติดตั้ง
1. ติดตั้ง Node.js 18+ และ PostgreSQL แล้วสร้างฐานข้อมูล: `createdb fbboost`
2. `cp .env.example .env` แล้วแก้ DATABASE_URL, SESSION_SECRET (สุ่มยาว ๆ), ADMIN_EMAIL, ADMIN_PASSWORD
3. `npm install`
4. `npm run init-db` (สร้างตาราง + 4 หมวดหมู่)
5. `npm run create-admin` (สร้างแอดมินคนแรก)
6. `npm start` แล้วเปิด http://localhost:3000
7. Production: ตั้ง `NODE_ENV=production` และรันหลัง HTTPS (cookie เป็น secure)

## การเปิดใช้งานจริง (ระบบไม่แสดงสถานะปลอม)
- **สั่งซื้อ**: ค่าเริ่มต้น `FULFILLMENT_ENABLED=false` → หน้าสั่งซื้อแสดง "ยังไม่พร้อมใช้งาน" ตั้งเป็น `true` เมื่อคุณมีกระบวนการให้บริการที่ได้รับอนุญาตจริง
  คำสั่งซื้อจะเข้าสถานะ "รอดำเนินการ" แล้วแอดมินอัปเดตสถานะเองใน Admin → ตรวจคำสั่งซื้อ (ยกเลิกแล้วคืนเครดิตอัตโนมัติ)
- **เติมเครดิต**: ตั้ง `PAYMENT_CHECKOUT_URL` และ `PAYMENT_WEBHOOK_SECRET` ให้ Gateway เรียก `POST /api/webhooks/payment`
  body JSON `{"reference":"TOP-...","status":"paid","amount":100}` พร้อม header `x-signature` = HMAC-SHA256 (hex) ของ raw body ด้วย secret
  เครดิตเพิ่มเมื่อลายเซ็นถูกต้องและยอดตรงเท่านั้น (idempotent) ปรับ payload ให้ตรงกับ Gateway ที่ใช้จริงใน `server.js`
- **Meta Graph API**: ยังไม่ได้เชื่อมต่อในโค้ดนี้ (ต้องมี Meta App + OAuth + App Review และ Graph API ทำได้เฉพาะงานของเพจที่เจ้าของอนุญาต เช่น จัดการคอมเมนต์/ข้อมูลเพจ ไม่สามารถ "เพิ่มยอด" ให้เนื้อหาของผู้อื่นได้) จุดเชื่อมต่อคือตอนเปลี่ยนสถานะคำสั่งซื้อ

## ความปลอดภัยที่ใส่ไว้
bcrypt (cost 12), session เก็บใน PostgreSQL (httpOnly, SameSite, regenerate ตอน login), query แบบ parameterized ทั้งหมด,
escape ผลลัพธ์ฝั่ง UI + CSP (helmet), rate limit (ทั้งระบบ และเข้มสำหรับ login/register), บังคับ JSON กัน CSRF,
transaction + `FOR UPDATE` กันเครดิตซ้ำ/ติดลบ, ไม่เก็บรหัสผ่านหรือ cookie ของ Facebook, secrets อยู่ใน .env

## ตรวจก่อนใช้งาน (เช็กลิสต์)
สมัคร → login → admin เพิ่มบริการ → ปรับเครดิตผู้ใช้ → ตั้ง FULFILLMENT_ENABLED=true → สั่งซื้อ → ตรวจยอดหัก/ธุรกรรม/ประวัติ → admin ยกเลิก (คืนเครดิต) → ยิง webhook ทดสอบ → ย่อหน้าจอเช็ก responsive
