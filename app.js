const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Number(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dt = s => new Date(s).toLocaleString('th-TH');
const ST = { pending: ['รอดำเนินการ', 'bg-amber-500/20 text-amber-300'], processing: ['กำลังดำเนินการ', 'bg-sky-500/20 text-sky-300'], completed: ['สำเร็จ', 'bg-emerald-500/20 text-emerald-300'], canceled: ['ยกเลิก', 'bg-rose-500/20 text-rose-300'], success: ['สำเร็จ', 'bg-emerald-500/20 text-emerald-300'], failed: ['ไม่สำเร็จ', 'bg-rose-500/20 text-rose-300'] };
const badge = s => `<span class="px-2 py-0.5 rounded-full text-xs ${ST[s][1]}">${ST[s][0]}</span>`;
let me = null, sys = {}, timer = null;

async function api(p, m = 'GET', b) {
  const r = await fetch('/api' + p, { method: m, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined, credentials: 'same-origin' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'เกิดข้อผิดพลาด');
  return d;
}
function toast(msg, ok = true) {
  const t = document.createElement('div');
  t.className = `card px-4 py-2 mt-2 ${ok ? 'border-emerald-500' : 'border-rose-500'}`; t.textContent = msg;
  $('#toast').append(t); setTimeout(() => t.remove(), 4000);
}
const table = (heads, rows, empty) => rows.length
  ? `<div class="overflow-x-auto"><table class="w-full text-sm"><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>`
  : `<p class="text-[#8b95d9] p-4">${empty}</p>`;
const field = (label, name, type = 'text', extra = '') => `<label class="block mb-3"><span class="text-sm text-[#aab3e8]">${label}</span><input class="inp mt-1" name="${name}" type="${type}" ${extra}></label>`;

// ---------- Layout ----------
const NAV = [['dashboard', 'Dashboard', 'layout-dashboard'], ['services', 'บริการ', 'list'], ['order', 'สั่งซื้อ', 'shopping-cart'], ['orders', 'ประวัติคำสั่งซื้อ', 'history'], ['topup', 'เติมเครดิต', 'wallet'], ['transactions', 'ธุรกรรม', 'receipt'], ['profile', 'โปรไฟล์', 'user']];
const ANAV = [['a-report', 'รายงาน', 'bar-chart-3'], ['a-users', 'สมาชิก', 'users'], ['a-services', 'จัดการบริการ', 'settings-2'], ['a-orders', 'ตรวจคำสั่งซื้อ', 'clipboard-check'], ['a-tx', 'ตรวจธุรกรรม', 'landmark'], ['a-pay', 'ช่องทางชำระเงิน', 'credit-card']];
function shell(page, body) {
  const link = ([k, l, i]) => `<a href="#/${k}" class="${page === k ? 'on' : ''}"><i data-lucide="${i}" class="w-4 h-4"></i>${l}</a>`;
  $('#app').innerHTML = `
  <div class="md:flex min-h-screen">
    <header class="md:hidden flex items-center justify-between p-3 border-b border-[#2a3170]">
      <b>FB Boost Panel</b><button id="menu" class="btn2" aria-label="เมนู"><i data-lucide="menu" class="w-5 h-5"></i></button></header>
    <aside id="side" class="hidden md:block w-full md:w-64 shrink-0 p-4 md:min-h-screen border-r border-[#2a3170] bg-[#0a0d1fcc]">
      <div class="hidden md:flex items-center gap-2 mb-6 text-lg font-bold"><i data-lucide="zap" class="text-sky-400"></i>FB Boost Panel</div>
      <nav class="nav space-y-1">${NAV.map(link).join('')}${me.role === 'admin' ? `<p class="px-3 pt-4 pb-1 text-xs text-[#6f79c4]">ผู้ดูแลระบบ</p>${ANAV.map(link).join('')}` : ''}
        <a href="#" id="logout"><i data-lucide="log-out" class="w-4 h-4"></i>ออกจากระบบ</a></nav>
      <div class="card p-3 mt-6 text-sm"><div class="text-[#8b95d9]">เครดิตคงเหลือ</div><div class="text-xl font-bold text-sky-300" id="bal">${fmt(me.balance)}</div></div>
    </aside>
    <main class="flex-1 p-4 md:p-8 min-w-0">
      ${!sys.fulfillment || !sys.payment ? `<div class="card border-amber-500/50 p-3 mb-4 text-sm text-amber-200">${!sys.fulfillment ? 'ระบบสั่งซื้อ: ยังไม่พร้อมใช้งาน. ' : ''}${!sys.payment ? 'ระบบเติมเครดิต: ยังไม่เชื่อมต่อ Payment Gateway.' : ''}</div>` : ''}
      ${body}
    </main>
  </div>`;
  $('#menu').onclick = () => $('#side').classList.toggle('hidden');
  $('#logout').onclick = async e => { e.preventDefault(); await api('/auth/logout', 'POST', {}); me = null; route(); };
  lucide.createIcons();
}

// ---------- Auth screens ----------
function authScreen(mode) {
  const reg = mode === 'register';
  $('#app').innerHTML = `<div class="min-h-screen grid place-items-center p-4"><form id="authf" class="card p-6 w-full max-w-sm">
    <h1 class="text-2xl font-bold mb-4">${reg ? 'สมัครสมาชิก' : 'เข้าสู่ระบบ'}</h1>
    ${reg ? field('ชื่อ', 'name', 'text', 'required maxlength=60') : ''}${field('อีเมล', 'email', 'email', 'required')}${field('รหัสผ่าน (อย่างน้อย 8 ตัว)', 'password', 'password', 'required minlength=8')}
    <button class="btn w-full">${reg ? 'สมัครสมาชิก' : 'เข้าสู่ระบบ'}</button>
    <p class="text-sm mt-4 text-[#aab3e8]">${reg ? 'มีบัญชีแล้ว? <a class="underline" href="#/login">เข้าสู่ระบบ</a>' : 'ยังไม่มีบัญชี? <a class="underline" href="#/register">สมัครสมาชิก</a>'}</p></form></div>`;
  $('#authf').onsubmit = async e => {
    e.preventDefault();
    try { await api(reg ? '/auth/register' : '/auth/login', 'POST', Object.fromEntries(new FormData(e.target))); location.hash = '#/dashboard'; await route(); }
    catch (er) { toast(er.message, false); }
  };
}

// ---------- Pages ----------
const pages = {
  async dashboard() {
    const d = await api('/dashboard'), max = Math.max(1, ...d.days.map(x => x.n));
    shell('dashboard', `<h1 class="text-2xl font-bold mb-4">Dashboard</h1>
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
      ${[['เครดิตคงเหลือ', fmt(d.balance)], ['คำสั่งซื้อทั้งหมด', d.total], ['กำลังดำเนินการ', d.active], ['สำเร็จ', d.completed]].map(([l, v]) => `<div class="card p-4"><div class="text-sm text-[#8b95d9]">${l}</div><div class="text-2xl font-bold mt-1">${v}</div></div>`).join('')}</div>
    <div class="grid lg:grid-cols-2 gap-3"><div class="card p-4"><h2 class="font-semibold mb-3">คำสั่งซื้อ 7 วันล่าสุด</h2>
      <div class="flex items-end gap-2 h-40">${d.days.map(x => `<div class="flex-1 flex flex-col items-center justify-end h-full"><span class="text-xs mb-1">${x.n}</span><div class="w-full rounded-t bg-gradient-to-t from-blue-600 to-violet-500" style="height:${x.n / max * 100}%;min-height:2px"></div><span class="text-[10px] mt-1 text-[#8b95d9]">${esc(String(x.day).slice(5, 10))}</span></div>`).join('')}</div></div>
      <div class="card p-4"><h2 class="font-semibold mb-2">ประวัติการใช้งานล่าสุด</h2>${table(['เวลา', 'กิจกรรม'], d.logs.map(l => [dt(l.created_at), esc(l.action + ' ' + l.detail)]), 'ยังไม่มีกิจกรรม')}</div></div>`);
    timer = setInterval(async () => { try { const n = await api('/dashboard'); if (location.hash.startsWith('#/dashboard') || location.hash === '') pages.dashboard(); } catch { } }, 15000);
  },
  async services() {
    const { services } = await api('/services'), g = {};
    services.forEach(s => (g[s.category] ||= []).push(s));
    shell('services', `<h1 class="text-2xl font-bold mb-4">บริการ</h1>${services.length ? Object.entries(g).map(([c, list]) => `<h2 class="font-semibold mt-4 mb-2 text-sky-300">${esc(c)}</h2><div class="grid md:grid-cols-2 xl:grid-cols-3 gap-3">${list.map(s => `<div class="card p-4"><div class="font-semibold">${esc(s.name)}</div><p class="text-sm text-[#aab3e8] my-2">${esc(s.description)}</p>
      <div class="text-sm space-y-1"><div>ราคา: <b>${fmt(s.price_per_1000)}</b> / 1,000</div><div>ขั้นต่ำ-สูงสุด: ${s.min_qty.toLocaleString()} - ${s.max_qty.toLocaleString()}</div><div>ระยะเวลาโดยประมาณ: ${esc(s.eta) || '-'}</div></div>
      ${sys.fulfillment ? `<a class="btn inline-block mt-3 text-sm" href="#/order/${s.id}">สั่งซื้อ</a>` : `<button class="btn mt-3 text-sm" disabled>ยังไม่พร้อมใช้งาน</button>`}</div>`).join('')}</div>`).join('') : '<div class="card p-6">ยังไม่มีบริการ — แอดมินต้องเพิ่มบริการในเมนู "จัดการบริการ"</div>'}`);
  },
  async order(id) {
    const { services } = await api('/services');
    shell('order', `<h1 class="text-2xl font-bold mb-4">สั่งซื้อ</h1><form id="of" class="card p-5 max-w-xl">
      <label class="block mb-3"><span class="text-sm text-[#aab3e8]">บริการ</span><select class="inp mt-1" name="service_id" id="sv" required>${services.map(s => `<option value="${s.id}" ${s.id == id ? 'selected' : ''}>${esc(s.category)} — ${esc(s.name)}</option>`).join('')}</select></label>
      ${field('URL โพสต์หรือเพจ Facebook', 'link', 'url', 'required placeholder="https://www.facebook.com/..."')}${field('จำนวน', 'quantity', 'number', 'required min=1 id=qt')}
      <div class="text-sm mb-3 text-[#aab3e8]" id="calc"></div><button class="btn" ${!sys.fulfillment || !services.length ? 'disabled' : ''}>${sys.fulfillment ? 'ยืนยันคำสั่งซื้อ' : 'ยังไม่พร้อมใช้งาน'}</button></form>`);
    const upd = () => { const s = services.find(x => x.id == $('#sv').value); if (!s) return; const q = Number($('#qt').value || 0); $('#qt').min = s.min_qty; $('#qt').max = s.max_qty;
      $('#calc').textContent = `ราคา ${fmt(s.price_per_1000)}/1,000 • ช่วง ${s.min_qty.toLocaleString()}-${s.max_qty.toLocaleString()} • รวม ${fmt(Math.round(q * s.price_per_1000) / 1000)} เครดิต`; };
    $('#sv').onchange = upd; $('#qt').oninput = upd; upd();
    $('#of').onsubmit = async e => { e.preventDefault(); try { const r = await api('/orders', 'POST', Object.fromEntries(new FormData(e.target))); toast(`สร้างคำสั่งซื้อ #${r.id} แล้ว`); location.hash = '#/orders'; } catch (er) { toast(er.message, false); } };
  },
  async orders() {
    const { orders } = await api('/orders');
    shell('orders', `<h1 class="text-2xl font-bold mb-4">ประวัติคำสั่งซื้อ</h1><div class="card p-2">${table(['#', 'บริการ', 'ลิงก์', 'จำนวน', 'ราคา', 'สถานะ', 'เวลา', ''],
      orders.map(o => [o.id, esc(o.service), `<span class="inline-block max-w-[200px] truncate align-bottom">${esc(o.link)}</span>`, o.quantity.toLocaleString(), fmt(o.charge), badge(o.status), dt(o.created_at), o.status === 'pending' ? `<button class="btn2" data-cancel="${o.id}">ยกเลิก</button>` : '']), 'ยังไม่มีคำสั่งซื้อ')}</div>`);
  },
  async topup() {
    shell('topup', `<h1 class="text-2xl font-bold mb-4">เติมเครดิต</h1><form id="tf" class="card p-5 max-w-md"><div class="mb-3">ยอดคงเหลือ: <b class="text-sky-300">${fmt(me.balance)}</b></div>
      ${field('จำนวนเงิน (20 - 50,000)', 'amount', 'number', 'required min=20 max=50000 step=0.01')}
      <button class="btn" ${sys.payment ? '' : 'disabled'}>${sys.payment ? 'ไปหน้าชำระเงิน' : 'ยังไม่พร้อมใช้งาน'}</button>
      <p class="text-xs text-[#8b95d9] mt-3">เครดิตจะเพิ่มก็ต่อเมื่อผู้ให้บริการชำระเงินยืนยันผ่าน webhook เท่านั้น</p></form>`);
    $('#tf').onsubmit = async e => { e.preventDefault(); try { const r = await api('/topups', 'POST', { amount: e.target.amount.value }); location.href = r.checkout; } catch (er) { toast(er.message, false); } };
  },
  async transactions() {
    const { transactions: t } = await api('/transactions');
    shell('transactions', `<h1 class="text-2xl font-bold mb-4">ประวัติธุรกรรม</h1><div class="card p-2">${table(['อ้างอิง', 'ประเภท', 'จำนวน', 'สถานะ', 'หมายเหตุ', 'เวลา'], t.map(x => [esc(x.reference), x.type, fmt(x.amount), badge(x.status), esc(x.note), dt(x.created_at)]), 'ยังไม่มีธุรกรรม')}</div>`);
  },
  async profile() {
    shell('profile', `<h1 class="text-2xl font-bold mb-4">โปรไฟล์</h1><div class="grid md:grid-cols-2 gap-3 max-w-3xl">
      <form id="pf" class="card p-5"><p class="text-sm text-[#8b95d9] mb-3">${esc(me.email)} • ${me.role === 'admin' ? 'Admin' : 'User'}</p>${field('ชื่อ', 'name', 'text', `required maxlength=60 value="${esc(me.name)}"`)}<button class="btn">บันทึกชื่อ</button></form>
      <form id="pw" class="card p-5">${field('รหัสผ่านปัจจุบัน', 'current', 'password', 'required')}${field('รหัสผ่านใหม่', 'next', 'password', 'required minlength=8')}<button class="btn">เปลี่ยนรหัสผ่าน</button></form></div>`);
    $('#pf').onsubmit = async e => { e.preventDefault(); try { await api('/profile', 'POST', { name: e.target.name.value }); toast('บันทึกแล้ว'); await loadMe(); } catch (er) { toast(er.message, false); } };
    $('#pw').onsubmit = async e => { e.preventDefault(); try { await api('/auth/password', 'POST', Object.fromEntries(new FormData(e.target))); e.target.reset(); toast('เปลี่ยนรหัสผ่านแล้ว'); } catch (er) { toast(er.message, false); } };
  },
  // ----- Admin -----
  async 'a-report'() {
    const r = await api('/admin/report');
    shell('a-report', `<h1 class="text-2xl font-bold mb-4">รายงาน</h1><div class="grid grid-cols-2 lg:grid-cols-5 gap-3">${[['สมาชิก', r.users], ['คำสั่งซื้อ', r.orders], ['ค้างดำเนินการ', r.open_orders], ['รายได้ (ไม่รวมยกเลิก)', fmt(r.revenue)], ['เติมเงินสำเร็จ', fmt(r.topups)]].map(([l, v]) => `<div class="card p-4"><div class="text-sm text-[#8b95d9]">${l}</div><div class="text-2xl font-bold mt-1">${v}</div></div>`).join('')}</div>`);
  },
  async 'a-users'() {
    const { users } = await api('/admin/users');
    shell('a-users', `<h1 class="text-2xl font-bold mb-4">สมาชิก</h1><div class="card p-2">${table(['#', 'อีเมล', 'ชื่อ', 'สิทธิ์', 'เครดิต', 'สมัครเมื่อ', ''], users.map(u => [u.id, esc(u.email), esc(u.name), u.role, fmt(u.balance), dt(u.created_at),
      `<button class="btn2" data-role="${u.id}:${u.role === 'admin' ? 'user' : 'admin'}">${u.role === 'admin' ? 'ลดเป็น User' : 'ตั้งเป็น Admin'}</button> <button class="btn2" data-adj="${u.id}">ปรับเครดิต</button>`]), 'ไม่มีสมาชิก')}</div>`);
  },
  async 'a-services'() {
    const [{ services }, { categories }] = await Promise.all([api('/admin/services'), api('/admin/categories')]);
    shell('a-services', `<h1 class="text-2xl font-bold mb-4">จัดการบริการและราคา</h1>
      <form id="sf" class="card p-5 mb-4 grid md:grid-cols-3 gap-x-3"><label class="block mb-3"><span class="text-sm text-[#aab3e8]">หมวดหมู่</span><select class="inp mt-1" name="category_id">${categories.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
        ${field('ชื่อบริการ', 'name', 'text', 'required maxlength=120')}${field('ราคาต่อ 1,000', 'price_per_1000', 'number', 'required min=0 step=0.01')}${field('จำนวนขั้นต่ำ', 'min_qty', 'number', 'required min=1')}${field('จำนวนสูงสุด', 'max_qty', 'number', 'required min=1')}${field('ระยะเวลาโดยประมาณ', 'eta', 'text', 'maxlength=60')}
        <label class="block mb-3 md:col-span-3"><span class="text-sm text-[#aab3e8]">คำอธิบาย</span><textarea class="inp mt-1" name="description" maxlength=1000></textarea></label><div><button class="btn">เพิ่มบริการ</button></div></form>
      <div class="card p-2">${table(['#', 'หมวด', 'ชื่อ', 'ราคา/1,000', 'ช่วงจำนวน', 'สถานะ', ''], services.map(s => [s.id, esc(s.category), esc(s.name), fmt(s.price_per_1000), `${s.min_qty}-${s.max_qty}`, s.active ? 'เปิด' : 'ปิด',
        `<button class="btn2" data-price="${s.id}">แก้ราคา</button> <button class="btn2" data-active="${s.id}:${!s.active}">${s.active ? 'ปิด' : 'เปิด'}</button>`]), 'ยังไม่มีบริการ')}</div>`);
    $('#sf').onsubmit = async e => { e.preventDefault(); try { await api('/admin/services', 'POST', Object.fromEntries(new FormData(e.target))); toast('เพิ่มบริการแล้ว'); route(); } catch (er) { toast(er.message, false); } };
  },
  async 'a-orders'() {
    const { orders } = await api('/admin/orders');
    shell('a-orders', `<h1 class="text-2xl font-bold mb-4">ตรวจคำสั่งซื้อ</h1><div class="card p-2">${table(['#', 'ผู้ใช้', 'บริการ', 'ลิงก์', 'จำนวน', 'ราคา', 'สถานะ', ''], orders.map(o => [o.id, esc(o.email), esc(o.service), `<a class="underline" target="_blank" rel="noopener noreferrer" href="${esc(o.link)}">เปิดลิงก์</a>`, o.quantity.toLocaleString(), fmt(o.charge), badge(o.status),
      ['pending', 'processing'].includes(o.status) ? `<button class="btn2" data-os="${o.id}:processing">กำลังทำ</button> <button class="btn2" data-os="${o.id}:completed">สำเร็จ</button> <button class="btn2" data-os="${o.id}:canceled">ยกเลิก+คืนเครดิต</button>` : '']), 'ยังไม่มีคำสั่งซื้อ')}</div>`);
  },
  async 'a-tx'() {
    const { transactions: t } = await api('/admin/transactions');
    shell('a-tx', `<h1 class="text-2xl font-bold mb-4">ตรวจธุรกรรม</h1><div class="card p-2">${table(['อ้างอิง', 'ผู้ใช้', 'ประเภท', 'จำนวน', 'สถานะ', 'เวลา'], t.map(x => [esc(x.reference), esc(x.email), x.type, fmt(x.amount), badge(x.status), dt(x.created_at)]), 'ยังไม่มีธุรกรรม')}</div>`);
  },
  async 'a-pay'() {
    const { methods } = await api('/admin/payment-methods');
    shell('a-pay', `<h1 class="text-2xl font-bold mb-4">ช่องทางชำระเงิน</h1><form id="mf" class="card p-5 mb-4 max-w-md">${field('ชื่อที่แสดง', 'name', 'text', 'required')}${field('ผู้ให้บริการ', 'provider', 'text', 'required')}<button class="btn">เพิ่ม</button>
      <p class="text-xs text-[#8b95d9] mt-3">ใช้บันทึกข้อมูลช่องทางเท่านั้น การรับชำระจริงตั้งค่าที่ PAYMENT_CHECKOUT_URL / PAYMENT_WEBHOOK_SECRET ใน .env</p></form>
      <div class="card p-2">${table(['#', 'ชื่อ', 'ผู้ให้บริการ', 'เปิดใช้'], methods.map(m => [m.id, esc(m.name), esc(m.provider), m.enabled ? 'ใช่' : 'ไม่']), 'ยังไม่มีช่องทาง')}</div>`);
    $('#mf').onsubmit = async e => { e.preventDefault(); try { await api('/admin/payment-methods', 'POST', Object.fromEntries(new FormData(e.target))); route(); } catch (er) { toast(er.message, false); } };
  }
};

// ---------- Actions (event delegation) ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  try {
    if (d.cancel) { if (!confirm('ยกเลิกคำสั่งซื้อและคืนเครดิต?')) return; await api(`/orders/${d.cancel}/cancel`, 'POST', {}); await loadMe(); route(); }
    else if (d.role) { const [id, role] = d.role.split(':'); await api(`/admin/users/${id}`, 'PATCH', { role }); route(); }
    else if (d.adj) { const amount = prompt('จำนวนเครดิตที่ปรับ (ลบ = หัก)'); if (!amount) return; const note = prompt('เหตุผล') || ''; await api(`/admin/users/${d.adj}/adjust`, 'POST', { amount, note }); route(); }
    else if (d.price) { const p = prompt('ราคาใหม่ต่อ 1,000'); if (p === null) return; await api(`/admin/services/${d.price}`, 'PATCH', { price_per_1000: p }); route(); }
    else if (d.active) { const [id, v] = d.active.split(':'); await api(`/admin/services/${id}`, 'PATCH', { active: v === 'true' }); route(); }
    else if (d.os) { const [id, status] = d.os.split(':'); if (status === 'canceled' && !confirm('ยกเลิกและคืนเครดิต?')) return; await api(`/admin/orders/${id}`, 'PATCH', { status }); route(); }
  } catch (er) { toast(er.message, false); }
});

// ---------- Router ----------
async function loadMe() { const r = await api('/me'); me = r.user; sys = r.sys; }
async function route() {
  clearInterval(timer);
  await loadMe();
  const [, page = 'dashboard', arg] = location.hash.split('/');
  if (!me) return authScreen(page === 'register' ? 'register' : 'login');
  const fn = pages[page === 'login' || page === 'register' || page === '' ? 'dashboard' : page] || pages.dashboard;
  if (page.startsWith('a-') && me.role !== 'admin') return pages.dashboard();
  try { await fn(arg); } catch (er) { toast(er.message, false); }
}
window.addEventListener('hashchange', route);
route();
