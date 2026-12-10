require('dotenv').config();
const fs = require('fs'), path = require('path'), { Pool } = require('pg');
(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query(fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8'));
  console.log('สร้างตารางเรียบร้อย'); await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
