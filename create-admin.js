require('dotenv').config();
const bcrypt = require('bcryptjs'), { Pool } = require('pg');
(async () => {
  const { ADMIN_EMAIL: e, ADMIN_PASSWORD: p } = process.env;
  if (!e || !p || p.length < 8) throw new Error('ตั้ง ADMIN_EMAIL และ ADMIN_PASSWORD (อย่างน้อย 8 ตัว) ใน .env');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const hash = await bcrypt.hash(p, 12);
  await pool.query(`INSERT INTO users(email,name,password_hash,role) VALUES ($1,'Admin',$2,'admin')
    ON CONFLICT (email) DO UPDATE SET role='admin', password_hash=$2`, [e.toLowerCase(), hash]);
  console.log('สร้าง/อัปเดตแอดมินแล้ว:', e); await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
