require('dotenv').config();
const express = require('express'), { Pool } = require('pg'), bcrypt = require('bcryptjs'),
  session = require('express-session'), PgStore = require('connect-pg-simple')(session),
  helmet = require('helmet'), rateLimit = require('express-rate-limit'),
  crypto = require('crypto'), path = require('path');

if (!process.env.DATABASE_URL || !process.env.SESSION_SECRET) { console.error('ต้องตั้ง DATABASE_URL และ SESSION_SECRET ใน .env'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const FULFIL = process.env.FULFILLMENT_ENABLED === 'true';
const PAY = !!(process.env.PAYMENT_WEBHOOK_SECRET && process.env.PAYMENT_CHECKOUT_URL);
const PROD = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'", 'https://cdn.tailwindcss.com', 'https://unpkg.com'],
  styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
app.use(express.json({ limit: '20kb', verify: (req, _r, buf) => { req.raw = buf; } }));
// กัน CSRF: การเขียนข้อมูลต้องเป็น JSON (ฟอร์มข้ามเว็บส่ง JSON ไม่ได้) + cookie SameSite
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD'].includes(req.method) || req.path === '/webhooks/payment') return next();
  if (!req.is('application/json')) return res.status(415).json({ error: 'ต้องส่งเป็น JSON' });
  next();
});
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false }));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, message: { error: 'ลองใหม่อีกครั้งภายหลัง' } });
app.use(session({
  store: new PgStore({ pool, createTableIfMissing: true }), secret: process.env.SESSION_SECRET,
  name: 'sid', resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: 7 * 24 * 3600 * 1000 }
}));

const h = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: 'เกิดข้อผิดพลาดภายในระบบ' }); });
const auth = (req, res, next) => req.session.uid ? next() : res.status(401).json({ error: 'กรุณาเข้าสู่ระบบ' });
const admin = (req, res, next) => req.session.role === 'admin' ? next() : res.status(403).json({ error: 'ไม่มีสิทธิ์' });
const int = v => Number.isInteger(Number(v)) ? Number(v) : NaN;
const log = (uid, action, detail, req, c = pool) => c.query('INSERT INTO activity_logs(user_id,action,detail,ip) VALUES ($1,$2,$3,$4)', [uid, action, detail, req.ip]);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

// ---------- Auth ----------
app.post('/api/auth/register', authLimiter, h(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(), name = String(req.body.name || '').trim(), pw = String(req.body.password || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 120) return bad(res, 'อีเมลไม่ถูกต้อง');
  if (!name || name.length > 60) return bad(res, 'กรุณากรอกชื่อ (ไม่เกิน 60 ตัวอักษร)');
  if (pw.length < 8 || pw.length > 100) return bad(res, 'รหัสผ่านต้องมี 8-100 ตัวอักษร');
  const hash = await bcrypt.hash(pw, 12);
  const r = await pool.query('INSERT INTO users(email,name,password_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id,role', [email, name, hash]);
  if (!r.rows[0]) return bad(res, 'อีเมลนี้ถูกใช้แล้ว', 409);
  await new Promise(ok => req.session.regenerate(ok));
  req.session.uid = r.rows[0].id; req.session.role = r.rows[0].role;
  await log(r.rows[0].id, 'register', email, req); res.json({ ok: true });
}));
app.post('/api/auth/login', authLimiter, h(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(), pw = String(req.body.password || '');
  const u = (await pool.query('SELECT * FROM users WHERE email=$1', [email])).rows[0];
  if (!u || !(await bcrypt.compare(pw, u.password_hash))) return bad(res, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', 401);
  await new Promise(ok => req.session.regenerate(ok));
  req.session.uid = u.id; req.session.role = u.role;
  await log(u.id, 'login', '', req); res.json({ ok: true });
}));
app.post('/api/auth/logout', auth, h(async (req, res) => { await log(req.session.uid, 'logout', '', req); req.session.destroy(() => res.json({ ok: true })); }));
app.get('/api/me', h(async (req, res) => {
  const sys = { fulfillment: FULFIL, payment: PAY };
  if (!req.session.uid) return res.json({ user: null, sys });
  const u = (await pool.query('SELECT id,email,name,role,balance,created_at FROM users WHERE id=$1', [req.session.uid])).rows[0];
  res.json({ user: u || null, sys });
}));
app.post('/api/auth/password', auth, h(async (req, res) => {
  const { current, next } = req.body; if (String(next || '').length < 8 || next.length > 100) return bad(res, 'รหัสผ่านใหม่ต้องมี 8-100 ตัวอักษร');
  const u = (await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.session.uid])).rows[0];
  if (!(await bcrypt.compare(String(current || ''), u.password_hash))) return bad(res, 'รหัสผ่านปัจจุบันไม่ถูกต้อง', 401);
  await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(next, 12), req.session.uid]);
  await log(req.session.uid, 'change_password', '', req); res.json({ ok: true });
}));
app.post('/api/profile', auth, h(async (req, res) => {
  const name = String(req.body.name || '').trim(); if (!name || name.length > 60) return bad(res, 'ชื่อไม่ถูกต้อง');
  await pool.query('UPDATE users SET name=$1 WHERE id=$2', [name, req.session.uid]); res.json({ ok: true });
}));

// ---------- Services ----------
app.get('/api/services', auth, h(async (req, res) => {
  const r = await pool.query(`SELECT s.*, c.name AS category FROM services s JOIN categories c ON c.id=s.category_id WHERE s.active ORDER BY c.id, s.id`);
  res.json({ services: r.rows });
}));

// ---------- Orders ----------
const refund = async (c, o, req, uid) => {
  await c.query('UPDATE users SET balance=balance+$1 WHERE id=$2', [o.charge, o.user_id]);
  await c.query(`INSERT INTO transactions(user_id,type,amount,status,reference,note) VALUES ($1,'refund',$2,'success',$3,$4)`, [o.user_id, o.charge, 'REF-' + o.id, 'คืนเครดิตคำสั่งซื้อ #' + o.id]);
  await log(uid, 'order_refund', '#' + o.id, req, c);
};
app.post('/api/orders', auth, h(async (req, res) => {
  if (!FULFIL) return bad(res, 'ระบบให้บริการยังไม่พร้อมใช้งาน', 503);
  const sid = int(req.body.service_id), qty = int(req.body.quantity), link = String(req.body.link || '').trim();
  let url; try { url = new URL(link); } catch { return bad(res, 'URL ไม่ถูกต้อง'); }
  if (url.protocol !== 'https:' || !/(^|\.)(facebook\.com|fb\.com|fb\.watch)$/.test(url.hostname) || link.length > 500) return bad(res, 'ต้องเป็นลิงก์ https ของ Facebook');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const s = (await c.query('SELECT * FROM services WHERE id=$1 AND active', [sid])).rows[0];
    if (!s) { await c.query('ROLLBACK'); return bad(res, 'ไม่พบบริการ', 404); }
    if (!(qty >= s.min_qty && qty <= s.max_qty)) { await c.query('ROLLBACK'); return bad(res, `จำนวนต้องอยู่ระหว่าง ${s.min_qty}-${s.max_qty}`); }
    const charge = Math.round(qty * Number(s.price_per_1000)) / 1000;
    const u = (await c.query('SELECT balance FROM users WHERE id=$1 FOR UPDATE', [req.session.uid])).rows[0];
    if (Number(u.balance) < charge) { await c.query('ROLLBACK'); return bad(res, 'เครดิตไม่เพียงพอ', 402); }
    await c.query('UPDATE users SET balance=balance-$1 WHERE id=$2', [charge, req.session.uid]);
    const o = (await c.query('INSERT INTO orders(user_id,service_id,link,quantity,charge) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.session.uid, sid, link, qty, charge])).rows[0];
    await c.query(`INSERT INTO transactions(user_id,type,amount,status,reference,note) VALUES ($1,'order',$2,'success',$3,$4)`, [req.session.uid, -charge, 'ORD-' + o.id, s.name]);
    await log(req.session.uid, 'order_create', `#${o.id} ${s.name} x${qty}`, req, c);
    await c.query('COMMIT'); res.json({ ok: true, id: o.id, charge });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));
app.get('/api/orders', auth, h(async (req, res) => {
  const r = await pool.query(`SELECT o.*, s.name AS service FROM orders o JOIN services s ON s.id=o.service_id WHERE o.user_id=$1 ORDER BY o.id DESC LIMIT 200`, [req.session.uid]);
  res.json({ orders: r.rows });
}));
app.post('/api/orders/:id/cancel', auth, h(async (req, res) => {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const o = (await c.query('SELECT * FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE', [int(req.params.id), req.session.uid])).rows[0];
    if (!o) { await c.query('ROLLBACK'); return bad(res, 'ไม่พบคำสั่งซื้อ', 404); }
    if (o.status !== 'pending') { await c.query('ROLLBACK'); return bad(res, 'ยกเลิกได้เฉพาะคำสั่งซื้อที่ยังรอดำเนินการ', 409); }
    await c.query(`UPDATE orders SET status='canceled', updated_at=now() WHERE id=$1`, [o.id]);
    await refund(c, o, req, req.session.uid); await c.query('COMMIT'); res.json({ ok: true });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

// ---------- Credits ----------
app.post('/api/topups', auth, h(async (req, res) => {
  if (!PAY) return bad(res, 'ระบบชำระเงินยังไม่พร้อมใช้งาน', 503);
  const amount = Number(req.body.amount); if (!(amount >= 20 && amount <= 50000)) return bad(res, 'ยอดเติมต้องอยู่ระหว่าง 20-50,000');
  const ref = 'TOP-' + crypto.randomBytes(6).toString('hex').toUpperCase(), a = Math.round(amount * 100) / 100;
  await pool.query(`INSERT INTO transactions(user_id,type,amount,status,reference,note) VALUES ($1,'topup',$2,'pending',$3,'รอยืนยันจากผู้ให้บริการชำระเงิน')`, [req.session.uid, a, ref]);
  await log(req.session.uid, 'topup_create', ref, req);
  res.json({ ok: true, reference: ref, checkout: `${process.env.PAYMENT_CHECKOUT_URL}${process.env.PAYMENT_CHECKOUT_URL.includes('?') ? '&' : '?'}ref=${ref}&amount=${a}` });
}));
// Webhook จาก Payment Gateway: เติมเครดิตเมื่อลายเซ็นถูกต้องและยอดตรงเท่านั้น
app.post('/api/webhooks/payment', h(async (req, res) => {
  if (!PAY) return bad(res, 'not configured', 503);
  const sig = Buffer.from(String(req.get('x-signature') || ''), 'hex');
  const exp = crypto.createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET).update(req.raw || '').digest();
  if (sig.length !== exp.length || !crypto.timingSafeEqual(sig, exp)) return bad(res, 'invalid signature', 401);
  const { reference, status, amount } = req.body;
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const t = (await c.query(`SELECT * FROM transactions WHERE reference=$1 AND type='topup' AND status='pending' FOR UPDATE`, [String(reference)])).rows[0];
    if (!t) { await c.query('ROLLBACK'); return res.json({ ok: true, ignored: true }); }
    if (status === 'paid' && Number(amount) === Number(t.amount)) {
      await c.query(`UPDATE transactions SET status='success', note='ชำระเงินสำเร็จ' WHERE id=$1`, [t.id]);
      await c.query('UPDATE users SET balance=balance+$1 WHERE id=$2', [t.amount, t.user_id]);
    } else await c.query(`UPDATE transactions SET status='failed', note='ชำระเงินไม่สำเร็จหรือยอดไม่ตรง' WHERE id=$1`, [t.id]);
    await c.query('COMMIT'); res.json({ ok: true });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));
app.get('/api/transactions', auth, h(async (req, res) => {
  res.json({ transactions: (await pool.query('SELECT * FROM transactions WHERE user_id=$1 ORDER BY id DESC LIMIT 200', [req.session.uid])).rows });
}));

// ---------- Dashboard ----------
app.get('/api/dashboard', auth, h(async (req, res) => {
  const uid = req.session.uid;
  const [u, st, days, logs] = await Promise.all([
    pool.query('SELECT balance FROM users WHERE id=$1', [uid]),
    pool.query('SELECT status, count(*)::int n FROM orders WHERE user_id=$1 GROUP BY status', [uid]),
    pool.query(`SELECT d::date AS day, count(o.id)::int n FROM generate_series(current_date-6,current_date,'1 day') d
      LEFT JOIN orders o ON o.user_id=$1 AND o.created_at::date=d::date GROUP BY d ORDER BY d`, [uid]),
    pool.query('SELECT action,detail,created_at FROM activity_logs WHERE user_id=$1 ORDER BY id DESC LIMIT 10', [uid])]);
  const by = Object.fromEntries(st.rows.map(r => [r.status, r.n]));
  res.json({ balance: u.rows[0].balance, total: Object.values(by).reduce((a, b) => a + b, 0), active: (by.pending || 0) + (by.processing || 0), completed: by.completed || 0, days: days.rows, logs: logs.rows });
}));

// ---------- Admin ----------
app.get('/api/admin/users', auth, admin, h(async (req, res) => res.json({ users: (await pool.query('SELECT id,email,name,role,balance,created_at FROM users ORDER BY id DESC LIMIT 500')).rows })));
app.patch('/api/admin/users/:id', auth, admin, h(async (req, res) => {
  const id = int(req.params.id), role = req.body.role;
  if (!['user', 'admin'].includes(role)) return bad(res, 'สิทธิ์ไม่ถูกต้อง');
  if (id === req.session.uid) return bad(res, 'เปลี่ยนสิทธิ์ตัวเองไม่ได้');
  await pool.query('UPDATE users SET role=$1 WHERE id=$2', [role, id]); await log(req.session.uid, 'admin_role', `#${id} -> ${role}`, req); res.json({ ok: true });
}));
app.post('/api/admin/users/:id/adjust', auth, admin, h(async (req, res) => {
  const id = int(req.params.id), amt = Math.round(Number(req.body.amount) * 100) / 100, note = String(req.body.note || '').slice(0, 200);
  if (!amt || Math.abs(amt) > 100000) return bad(res, 'จำนวนไม่ถูกต้อง');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const u = (await c.query('SELECT balance FROM users WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!u || Number(u.balance) + amt < 0) { await c.query('ROLLBACK'); return bad(res, 'ไม่พบผู้ใช้หรือเครดิตจะติดลบ'); }
    await c.query('UPDATE users SET balance=balance+$1 WHERE id=$2', [amt, id]);
    await c.query(`INSERT INTO transactions(user_id,type,amount,status,reference,note) VALUES ($1,'adjust',$2,'success',$3,$4)`, [id, amt, 'ADJ-' + crypto.randomBytes(5).toString('hex'), note || 'ปรับโดยแอดมิน']);
    await log(req.session.uid, 'admin_adjust', `user#${id} ${amt}`, req, c); await c.query('COMMIT'); res.json({ ok: true });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));
app.get('/api/admin/categories', auth, admin, h(async (req, res) => res.json({ categories: (await pool.query('SELECT * FROM categories ORDER BY id')).rows })));
app.get('/api/admin/services', auth, admin, h(async (req, res) => res.json({ services: (await pool.query('SELECT s.*, c.name AS category FROM services s JOIN categories c ON c.id=s.category_id ORDER BY s.id DESC')).rows })));
app.post('/api/admin/services', auth, admin, h(async (req, res) => {
  const b = req.body, price = Number(b.price_per_1000), mn = int(b.min_qty), mx = int(b.max_qty), cat = int(b.category_id), name = String(b.name || '').trim();
  if (!name || name.length > 120 || !(price >= 0) || !(mn > 0) || !(mx >= mn) || !(cat > 0)) return bad(res, 'ข้อมูลบริการไม่ครบหรือไม่ถูกต้อง');
  try { await pool.query('INSERT INTO services(category_id,name,description,price_per_1000,min_qty,max_qty,eta) VALUES ($1,$2,$3,$4,$5,$6,$7)', [cat, name, String(b.description || '').slice(0, 1000), price, mn, mx, String(b.eta || '').slice(0, 60)]); }
  catch (e) { if (e.code === '23503') return bad(res, 'ไม่พบหมวดหมู่'); throw e; }
  await log(req.session.uid, 'service_create', name, req); res.json({ ok: true });
}));
app.patch('/api/admin/services/:id', auth, admin, h(async (req, res) => {
  const id = int(req.params.id);
  if (typeof req.body.active === 'boolean') await pool.query('UPDATE services SET active=$1 WHERE id=$2', [req.body.active, id]);
  if (req.body.price_per_1000 !== undefined) { const p = Number(req.body.price_per_1000); if (!(p >= 0)) return bad(res, 'ราคาไม่ถูกต้อง'); await pool.query('UPDATE services SET price_per_1000=$1 WHERE id=$2', [p, id]); }
  await log(req.session.uid, 'service_update', '#' + id, req); res.json({ ok: true });
}));
app.get('/api/admin/orders', auth, admin, h(async (req, res) => res.json({ orders: (await pool.query(`SELECT o.*, s.name AS service, u.email FROM orders o JOIN services s ON s.id=o.service_id JOIN users u ON u.id=o.user_id ORDER BY o.id DESC LIMIT 300`)).rows })));
app.patch('/api/admin/orders/:id', auth, admin, h(async (req, res) => {
  const st = req.body.status; if (!['processing', 'completed', 'canceled'].includes(st)) return bad(res, 'สถานะไม่ถูกต้อง');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const o = (await c.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [int(req.params.id)])).rows[0];
    if (!o) { await c.query('ROLLBACK'); return bad(res, 'ไม่พบคำสั่งซื้อ', 404); }
    if (['completed', 'canceled'].includes(o.status)) { await c.query('ROLLBACK'); return bad(res, 'คำสั่งซื้อนี้สิ้นสุดแล้ว', 409); }
    await c.query('UPDATE orders SET status=$1, updated_at=now() WHERE id=$2', [st, o.id]);
    if (st === 'canceled') await refund(c, o, req, req.session.uid);
    await log(req.session.uid, 'admin_order', `#${o.id} -> ${st}`, req, c); await c.query('COMMIT'); res.json({ ok: true });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));
app.get('/api/admin/transactions', auth, admin, h(async (req, res) => res.json({ transactions: (await pool.query('SELECT t.*, u.email FROM transactions t JOIN users u ON u.id=t.user_id ORDER BY t.id DESC LIMIT 300')).rows })));
app.get('/api/admin/report', auth, admin, h(async (req, res) => {
  const r = await pool.query(`SELECT (SELECT count(*)::int FROM users) users, (SELECT count(*)::int FROM orders) orders,
    (SELECT COALESCE(sum(charge),0) FROM orders WHERE status<>'canceled') revenue,
    (SELECT COALESCE(sum(amount),0) FROM transactions WHERE type='topup' AND status='success') topups,
    (SELECT count(*)::int FROM orders WHERE status IN ('pending','processing')) open_orders`);
  res.json(r.rows[0]);
}));
app.get('/api/admin/payment-methods', auth, admin, h(async (req, res) => res.json({ methods: (await pool.query('SELECT * FROM payment_methods ORDER BY id')).rows })));
app.post('/api/admin/payment-methods', auth, admin, h(async (req, res) => {
  const n = String(req.body.name || '').trim(), p = String(req.body.provider || '').trim(); if (!n || !p) return bad(res, 'กรอกชื่อและผู้ให้บริการ');
  await pool.query('INSERT INTO payment_methods(name,provider,enabled) VALUES ($1,$2,$3)', [n.slice(0, 60), p.slice(0, 60), !!req.body.enabled]); res.json({ ok: true });
}));

app.use('/api', (req, res) => bad(res, 'ไม่พบ endpoint', 404));
app.use(express.static(path.join(__dirname, 'public')));
app.listen(process.env.PORT || 3000, () => console.log('FB Boost Panel พร้อมที่พอร์ต', process.env.PORT || 3000));
