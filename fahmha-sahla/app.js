'use strict';
/* فهمها سهلة — نسخة GitHub Pages التجريبية
   كل البيانات على جهاز المستخدم فقط (localStorage + IndexedDB للصور).
   لا يوجد سيرفر، ولا تحقق بريد/واتساب حقيقي، وطلب شحن من جهاز
   لن يصل لإدارة على جهاز آخر. النسخة الحقيقية في المستودع الخاص. */
const ADMIN_EMAIL = 'mohamedalaanm1@gmail.com';
const PACKAGES = {
  normal:  { code: 'normal',  name: 'العادية',     price: 30,  stages: 2,    terms: 1 },
  premium: { code: 'premium', name: 'المميزة',    price: 55,  stages: 5,    terms: 1 },
  gamda1:  { code: 'gamda1',  name: 'الجامدة أوي (ترم)',   price: 155, stages: null, terms: 1 },
  gamda2:  { code: 'gamda2',  name: 'الجامدة أوي (ترمين)', price: 300, stages: null, terms: 2 },
};
const TRACKS_BY_GRADE = {
  2: { medicine: 'الطب وعلوم الحياة', engineering: 'الهندسة وعلوم الحاسب', business: 'الأعمال', arts: 'الآداب والفنون' },
  3: { science: 'علمي علوم', math: 'علمي رياضيات', arts: 'أدبي' },
};
const TRACKS = { ...TRACKS_BY_GRADE[2], ...TRACKS_BY_GRADE[3] };
const gradeName = g => ['','أولى بكالوريا','تانية بكالوريا','تالتة ثانوي'][g] || '';
const trackName = (grade, track) => (TRACKS_BY_GRADE[grade] || {})[track] || TRACKS[track] || track || '';
const STAGES_PER_SUBJECT = 8;
function subjectsFor(grade, track) {
  if (grade === 1) return ['اللغة العربية','اللغة الأجنبية الأولى','التاريخ','الرياضيات','العلوم المتكاملة','الفلسفة والمنطق'];
  const common = ['اللغة العربية','التاريخ المصري','اللغة الأجنبية الأولى'];
  if (grade === 2) return [...common, ...({ medicine:['الرياضيات','الفيزياء'], engineering:['الكيمياء','البرمجة'], business:['إدارة الأعمال','المحاسبة'], arts:['علم النفس','اللغة الأجنبية الثانية'] }[track] || [])];
  if (grade === 3) return { science:['اللغة العربية','اللغة الأجنبية الأولى','الأحياء','الكيمياء','الفيزياء'],
    math:['اللغة العربية','اللغة الأجنبية الأولى','الرياضيات','الكيمياء','الفيزياء'],
    arts:['اللغة العربية','اللغة الأجنبية الأولى','التاريخ','الجغرافيا','الإحصاء'] }[track] || [];
  return [];
}
const DB_KEY = 'fahmha_pages_db_v1';
function freshDb() {
  return { seq: 1, sessionUserId: null, users: [], notifications: [], recharge: [], support: [],
    assistant: [], progress: [], magic: [], lessons: [], competitions: [],
    settings: { paymentWalletNumber: '01093428413', competitionPrize: '' } };
}
let DB;
try { DB = JSON.parse(localStorage.getItem(DB_KEY)) || freshDb(); } catch { DB = freshDb(); }
function saveDb() { localStorage.setItem(DB_KEY, JSON.stringify(DB)); }
const nextId = () => DB.seq++;
const nowIso = () => new Date().toISOString();
const userById = id => DB.users.find(u => u.id === id);
function currentUser() { return DB.sessionUserId ? userById(DB.sessionUserId) : null; }
function normalizePhone(raw) {
  let p = String(raw || '').replace(/[\s-]/g, '');
  if (p.startsWith('+20')) p = '0' + p.slice(3);
  else if (p.startsWith('0020')) p = '0' + p.slice(4);
  else if (p.startsWith('20') && p.length === 12) p = '0' + p.slice(2);
  return /^01[0125]\d{8}$/.test(p) ? p : null;
}
const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254;
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function hashPassword(pw) {
  const salt = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 120000, hash: 'SHA-256' }, key, 256);
  const hash = [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
  return `pbkdf2$${salt}$${hash}`;
}
async function verifyPassword(pw, stored) {
  try {
    const [, salt, hash] = String(stored).split('$');
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 120000, hash: 'SHA-256' }, key, 256);
    return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('') === hash;
  } catch { return false; }
}
function notify(userId, type, title, body = '') {
  DB.notifications.push({ id: nextId(), user_id: userId, type, title, body, is_read: 0, created_at: nowIso() });
}
function notifyAdmins(type, title, body = '') {
  for (const a of DB.users.filter(u => u.role === 'admin')) notify(a.id, type, title, body);
}
function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, grade: u.grade, track: u.track,
    role: u.role, banned: !!u.banned, emailVerified: !!u.email_verified, whatsappVerified: !!u.whatsapp_verified,
    packageCode: u.package_code, packageUntil: u.package_until, points: u.points, inviteCode: u.invite_code,
    subjects: subjectsFor(u.grade, u.track) };
}
function unlockedStages(u) {
  if (!u.package_code) return 0;
  if (u.package_until && new Date(u.package_until) < new Date()) return 0;
  const p = PACKAGES[u.package_code];
  return p ? (p.stages ?? STAGES_PER_SUBJECT) : 0;
}
function activatePackage(u, code) {
  const p = PACKAGES[code]; if (!p) return false;
  u.package_code = code;
  u.package_until = new Date(Date.now() + p.terms * 180 * 864e5).toISOString();
  return true;
}
function issueCodes(u) {
  const mk = () => String(Math.floor(100000 + Math.random() * 900000));
  u.codes = { email: mk(), whatsapp: mk(), expires: Date.now() + 10 * 60e3, attempts: 0 };
  return u.codes;
}
function assistantReply(text, user) {
  const t = String(text).toLowerCase();
  if (/(سلام|اهلا|أهلا|هاي|صباح|مساء)/.test(t)) return `أهلًا يا ${user.name.split(' ')[0]} 👋 أنا مساعد فهمها سهلة. اسألني عن الباقات أو الشحن أو موادك، ولو عندك مشكلة في حسابك كلّم خدمة العملاء من نفس التطبيق.`;
  if (/(باق|اشتراك|سعر|كام)/.test(t)) return 'الباقات على كل مواد صفك: العادية 30 جنيه تفتح أول مرحلتين، المميزة 55 جنيه تفتح 5 مراحل، والجامدة أوي 155 جنيه للترم (300 للترمين) وتفتح كل المراحل.';
  if (/(شحن|تحويل|محفظ|ادفع|دفع)/.test(t)) return `للشحن: حوّل من أي محفظة على الرقم ${DB.settings.paymentWalletNumber}، وبعدين من قسم الباقات اختار باقتك واكتب رقم المحفظة اللي حوّلت منه وارفع سكرين شوت التحويل. الإدارة تراجع وتفعّل، وهيوصلك إشعار بالنتيجة. ملحوظة: دي نسخة تجريبية على جهازك، فطلب الشحن هنا للتجربة بس.`;
  if (/(ماد|مواد|منهج|محاضر)/.test(t)) return `موادك في ${gradeName(user.grade)}: ${subjectsFor(user.grade, user.track).join('، ')}. كل مادة فيها ${STAGES_PER_SUBJECT} مراحل، والمنهج بيتبني مرحلة مرحلة.`;
  if (/(صندوق|دعو|صحاب|اصحاب|أصحاب)/.test(t)) return `الصندوق السحري: ادعُ 5 من صحابك بكودك (${user.invite_code})، ولما يسجلوا ويكملوا أول محاضرة افتح الصندوق: 60% باقة عادية و40% مميزة، والتفعيل بعد مراجعة الإدارة.`;
  if (/(امتحان|مسابق)/.test(t)) return 'الامتحانات والمسابقة الأسبوعية بالنقاط موجودة في التطبيق، وكل محاضرة تكملها تزود نقاطك. تابع الإشعارات عشان تعرف المسابقات الجديدة.';
  return 'فهمتك. أنا لسه بتعلم أرد على أسئلة المنهج بالتفصيل، لكن أقدر أساعدك دلوقتي في الباقات والشحن والمواد والصندوق السحري. ولو دي مشكلة في حسابك، ابعت لخدمة العملاء وهترد عليك الإدارة هنا.';
}
// IndexedDB لصور السكرين شوت (أكبر من حد localStorage)
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('fahmha-pages', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('screenshots');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(key, value) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('screenshots', 'readwrite');
    tx.objectStore('screenshots').put(value, key);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  });
}
async function idbGet(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction('screenshots').objectStore('screenshots').get(key);
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
}
async function viewScreenshot(id) {
  const dataUrl = await idbGet('recharge-' + id);
  if (!dataUrl) return toast('السكرين شوت مش موجودة على الجهاز ده');
  const w = window.open('', '_blank');
  if (w) w.document.write(`<title>سكرين شوت التحويل</title><img src="${dataUrl}" style="max-width:100%">`);
}
async function localRecharge(fd) {
  const u = currentUser(); if (!u) throw new Error('سجل دخول الأول');
  const packageCode = fd.get('packageCode'), pkg = PACKAGES[packageCode];
  if (!pkg) throw new Error('اختار باقة صح');
  const senderPhone = normalizePhone(fd.get('senderPhone'));
  if (!senderPhone) throw new Error('اكتب رقم المحفظة اللي حوّلت منه صح (01xxxxxxxxx)');
  const file = fd.get('screenshot');
  if (!file || !file.size) throw new Error('ارفع سكرين شوت التحويل');
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('السكرين شوت لازم تكون صورة PNG أو JPG أو WEBP');
  if (file.size > 5 * 1024 * 1024) throw new Error('الصورة أكبر من 5 ميجا');
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file);
  });
  const hash = await sha256Hex(dataUrl);
  const dup = DB.recharge.find(r => r.screenshot_hash === hash);
  const req = { id: nextId(), user_id: u.id, package_code: packageCode, amount: pkg.price,
    sender_phone: senderPhone, screenshot_hash: hash, duplicate_of: dup ? dup.id : null,
    status: 'pending', admin_note: '', created_at: nowIso() };
  DB.recharge.push(req);
  await idbPut('recharge-' + req.id, dataUrl);
  notifyAdmins('recharge', 'طلب شحن باقة جديد', `${u.name} طلب ${pkg.name} بـ${pkg.price} جنيه`);
  saveDb();
  return { message: 'طلبك وصل للإدارة على الجهاز ده (نسخة تجريبية)، وهيوصلك إشعار بالنتيجة بعد المراجعة' };
}
function requireUser() { const u = currentUser(); if (!u) throw new Error('سجل دخول الأول'); if (u.banned) throw new Error('حسابك محظور، كلّم خدمة العملاء'); return u; }
function requireAdmin() { const u = requireUser(); if (u.role !== 'admin') throw new Error('دي صفحة الإدارة بس'); return u; }
async function localApi(path, opts = {}) {
  const method = opts.method || 'GET';
  const b = opts.body ? JSON.parse(opts.body) : {};
  const p = path;
  if (p === '/api/catalog') return { packages: Object.values(PACKAGES), tracks: TRACKS, tracksByGrade: TRACKS_BY_GRADE,
    stagesPerSubject: STAGES_PER_SUBJECT, paymentWalletNumber: DB.settings.paymentWalletNumber,
    competitionPrize: DB.settings.competitionPrize };
  if (p === '/api/auth/register' && method === 'POST') {
    const name = String(b.name || '').trim(), email = String(b.email || '').trim().toLowerCase();
    const phone = normalizePhone(b.phone), password = String(b.password || '');
    const grade = Number(b.grade), track = grade === 1 ? null : String(b.track || '');
    if (name.length < 2) throw new Error('اكتب اسمك');
    if (!validEmail(email)) throw new Error('اكتب بريد إلكتروني صح');
    if (!phone) throw new Error('اكتب رقم موبايل مصري صح عليه واتساب (01xxxxxxxxx)');
    if (password.length < 8) throw new Error('كلمة السر 8 حروف على الأقل');
    if (![1, 2, 3].includes(grade)) throw new Error('اختار الصف');
    if (grade > 1 && !(TRACKS_BY_GRADE[grade] || {})[track]) throw new Error(grade === 3 ? 'اختار الشعبة' : 'اختار المسار');
    if (DB.users.some(u => u.email === email)) throw new Error('البريد ده متسجل قبل كده على الجهاز ده، سجل دخول');
    if (DB.users.some(u => u.phone === phone)) throw new Error('الرقم ده متسجل قبل كده على الجهاز ده، ومينفعش الرقم في حسابين');
    const inviter = b.inviteCode ? DB.users.find(u => u.invite_code === String(b.inviteCode).trim().toUpperCase()) : null;
    const u = { id: nextId(), name, email, phone, password_hash: await hashPassword(password), grade, track,
      role: email === ADMIN_EMAIL ? 'admin' : 'student', banned: 0, email_verified: 0, whatsapp_verified: 0,
      package_code: null, package_until: null, points: 0,
      invite_code: 'FS' + Math.random().toString(36).slice(2, 8).toUpperCase(),
      referred_by: inviter ? inviter.id : null, created_at: nowIso(), codes: null };
    DB.users.push(u);
    const codes = issueCodes(u);
    saveDb();
    return { message: 'دي نسخة تجريبية: مفيش بريد أو واتساب حقيقي بيتبعت، والرموز ظاهرة قدامك للتجربة بس.',
      devCodes: { email: codes.email, whatsapp: codes.whatsapp } };
  }
  if (p === '/api/auth/resend' && method === 'POST') {
    const u = DB.users.find(x => x.email === String(b.email || '').trim().toLowerCase());
    if (!u) throw new Error('البريد ده مش متسجل على الجهاز ده');
    const codes = issueCodes(u); saveDb();
    return { devCodes: { email: codes.email, whatsapp: codes.whatsapp } };
  }
  if (p === '/api/auth/verify' && method === 'POST') {
    const u = DB.users.find(x => x.email === String(b.email || '').trim().toLowerCase());
    if (!u || !u.codes) throw new Error('سجل حساب الأول أو اطلب رموز جديدة');
    if (Date.now() > u.codes.expires) throw new Error('الرموز انتهت، اطلب رموز جديدة');
    if (u.codes.attempts >= 5) throw new Error('محاولات كتير، اطلب رموز جديدة');
    u.codes.attempts++;
    if (String(b.emailCode).trim() !== u.codes.email || String(b.whatsappCode).trim() !== u.codes.whatsapp) {
      saveDb(); throw new Error('رمز من الرمزين غلط، راجعهم');
    }
    u.email_verified = 1; u.whatsapp_verified = 1; u.codes = null;
    notify(u.id, 'welcome', 'أهلًا بيك في فهمها سهلة 🎉', 'حسابك اتأكد، اختار باقتك وابدأ أول مرحلة');
    saveDb();
    return { message: 'حسابك اتأكد ✅ سجل دخول دلوقتي' };
  }
  if (p === '/api/auth/login' && method === 'POST') {
    const idf = String(b.identifier || '').trim().toLowerCase();
    const phone = normalizePhone(idf);
    const u = DB.users.find(x => x.email === idf || (phone && x.phone === phone));
    if (!u || !(await verifyPassword(String(b.password || ''), u.password_hash)))
      throw new Error('البريد/الرقم أو كلمة السر غلط');
    if (u.banned) throw new Error('حسابك محظور، كلّم خدمة العملاء');
    if (!u.email_verified || !u.whatsapp_verified) throw new Error('أكّد حسابك بالرمزين الأول من تبويب تأكيد الحساب');
    DB.sessionUserId = u.id; saveDb();
    return { ok: true };
  }
  if (p === '/api/auth/logout') { DB.sessionUserId = null; saveDb(); return { ok: true }; }
  if (p === '/api/me') {
    const u = currentUser(); if (!u) throw new Error('مش مسجل دخول');
    const qualified = DB.users.filter(r => r.referred_by === u.id &&
      DB.progress.some(pr => pr.user_id === r.id)).length;
    const claim = DB.magic.find(c => c.user_id === u.id);
    return { user: publicUser(u), unlockedStages: unlockedStages(u),
      progress: DB.progress.filter(pr => pr.user_id === u.id),
      unread: DB.notifications.filter(n => n.user_id === u.id && !n.is_read).length,
      referrals: { qualified, needed: 5, claim: claim ? { prize: PACKAGES[claim.prize_package]?.name, status: claim.status } : null } };
  }
  if (p === '/api/progress/complete' && method === 'POST') {
    const u = requireUser(), subject = String(b.subject || ''), stage = Number(b.stage);
    if (!subjectsFor(u.grade, u.track).includes(subject)) throw new Error('المادة دي مش من موادك');
    if (!Number.isInteger(stage) || stage < 1 || stage > STAGES_PER_SUBJECT) throw new Error('مرحلة غير صحيحة');
    if (stage > Math.max(1, unlockedStages(u))) throw new Error('المرحلة دي مقفولة، فعّل باقة تفتحها');
    const before = DB.progress.filter(pr => pr.user_id === u.id).length;
    if (!DB.progress.some(pr => pr.user_id === u.id && pr.subject === subject && pr.stage === stage)) {
      DB.progress.push({ user_id: u.id, subject, stage }); u.points += 10;
    }
    if (before === 0 && u.referred_by) {
      const qualified = DB.users.filter(r => r.referred_by === u.referred_by &&
        DB.progress.some(pr => pr.user_id === r.id)).length;
      notify(u.referred_by, 'referral', 'صديقك كمل أول محاضرة 🎉', `بقى عندك ${qualified} من 5 للصندوق السحري`);
    }
    saveDb(); return { points: u.points };
  }
  if (p === '/api/magic-box/claim' && method === 'POST') {
    const u = requireUser();
    if (DB.magic.some(c => c.user_id === u.id)) throw new Error('انت فتحت الصندوق قبل كده');
    const qualified = DB.users.filter(r => r.referred_by === u.id &&
      DB.progress.some(pr => pr.user_id === r.id)).length;
    if (qualified < 5) throw new Error(`لسه محتاج ${5 - qualified} دعوات مكتملة`);
    const prize = Math.random() < 0.6 ? 'normal' : 'premium';
    DB.magic.push({ id: nextId(), user_id: u.id, prize_package: prize, status: 'pending', created_at: nowIso() });
    notifyAdmins('magic', 'طلب صندوق سحري', `${u.name} كسب ${PACKAGES[prize].name} ومستني مراجعة`);
    saveDb();
    return { message: `الصندوق فتح 🎁 كسبت الباقة ${PACKAGES[prize].name}، والتفعيل بعد مراجعة الإدارة` };
  }
  if (p === '/api/competitions') {
    requireUser();
    return { competitions: [...DB.competitions].reverse(),
      leaderboard: DB.users.filter(u => u.role === 'student' && !u.banned)
        .sort((a, b2) => b2.points - a.points).slice(0, 20).map(u => ({ name: u.name, points: u.points })) };
  }
  if (p === '/api/recharge' && method === 'GET') {
    const u = requireUser();
    return { paymentWalletNumber: DB.settings.paymentWalletNumber,
      requests: DB.recharge.filter(r => r.user_id === u.id).reverse() };
  }
  if (p === '/api/notifications') {
    const u = requireUser();
    return { notifications: DB.notifications.filter(n => n.user_id === u.id).reverse() };
  }
  if (p === '/api/notifications/read') {
    const u = requireUser();
    DB.notifications.forEach(n => { if (n.user_id === u.id) n.is_read = 1; });
    saveDb(); return { ok: true };
  }
  if (p === '/api/assistant/messages' && method === 'GET') {
    const u = requireUser();
    return { messages: DB.assistant.filter(m => m.user_id === u.id) };
  }
  if (p === '/api/assistant/messages' && method === 'POST') {
    const u = requireUser(), body = String(b.body || '').trim();
    if (!body || body.length > 2000) throw new Error('اكتب رسالة صح');
    DB.assistant.push({ id: nextId(), user_id: u.id, sender: 'student', body, created_at: nowIso() });
    const reply = assistantReply(body, u);
    DB.assistant.push({ id: nextId(), user_id: u.id, sender: 'assistant', body: reply, created_at: nowIso() });
    saveDb(); return { reply };
  }
  if (p === '/api/support/messages' && method === 'GET') {
    const u = requireUser();
    DB.support.forEach(m => { if (m.user_id === u.id && m.sender === 'admin') m.is_read = 1; });
    saveDb();
    return { messages: DB.support.filter(m => m.user_id === u.id) };
  }
  if (p === '/api/support/messages' && method === 'POST') {
    const u = requireUser(), body = String(b.body || '').trim();
    if (!body || body.length > 2000) throw new Error('اكتب رسالة صح');
    DB.support.push({ id: nextId(), user_id: u.id, sender: 'student', body, is_read: 0, created_at: nowIso() });
    notifyAdmins('support', 'رسالة خدمة عملاء جديدة', `${u.name}: ${body.slice(0, 120)}`);
    saveDb(); return { ok: true };
  }
  // ===== الإدارة =====
  if (p === '/api/admin/stats') {
    requireAdmin();
    const approved = DB.recharge.filter(r => r.status === 'approved');
    return { settings: DB.settings, stats: {
      users: DB.users.length,
      verified: DB.users.filter(u => u.email_verified && u.whatsapp_verified).length,
      banned: DB.users.filter(u => u.banned).length,
      withPackage: DB.users.filter(u => u.package_code).length,
      rechargePending: DB.recharge.filter(r => r.status === 'pending').length,
      rechargeApproved: approved.length,
      rechargeApprovedValue: approved.reduce((s, r) => s + r.amount, 0),
      supportOpen: DB.support.filter(m => m.sender === 'student' && !m.is_read).length,
      notifications: DB.notifications.length, lessons: DB.lessons.length,
      competitions: DB.competitions.length,
      magicPending: DB.magic.filter(c => c.status === 'pending').length,
      progressDone: DB.progress.length } };
  }
  if (p === '/api/admin/users') { requireAdmin(); return { users: DB.users }; }
  if (p === '/api/admin/recharge') {
    requireAdmin();
    return { requests: [...DB.recharge].reverse().map(r => ({ ...r,
      name: userById(r.user_id)?.name || '', email: userById(r.user_id)?.email || '' })) };
  }
  if (p === '/api/admin/magic') {
    requireAdmin();
    return { claims: [...DB.magic].reverse().map(c => ({ ...c, name: userById(c.user_id)?.name || '' })) };
  }
  if (p === '/api/admin/support') {
    requireAdmin();
    const threads = DB.users.filter(u => DB.support.some(m => m.user_id === u.id)).map(u => {
      const msgs = DB.support.filter(m => m.user_id === u.id);
      return { user_id: u.id, name: u.name, last_body: msgs[msgs.length - 1]?.body || '',
        unread: msgs.filter(m => m.sender === 'student' && !m.is_read).length };
    });
    return { threads };
  }
  let m;
  if ((m = p.match(/^\/api\/admin\/support\/(\d+)$/))) {
    requireAdmin(); const uid = Number(m[1]);
    if (method === 'GET') {
      DB.support.forEach(x => { if (x.user_id === uid && x.sender === 'student') x.is_read = 1; });
      saveDb();
      return { messages: DB.support.filter(x => x.user_id === uid) };
    }
    const body = String(b.body || '').trim();
    if (!body) throw new Error('اكتب رد');
    DB.support.push({ id: nextId(), user_id: uid, sender: 'admin', body, is_read: 0, created_at: nowIso() });
    notify(uid, 'support', 'رد خدمة العملاء 💬', body.slice(0, 140));
    saveDb(); return { ok: true };
  }
  if ((m = p.match(/^\/api\/admin\/recharge\/(\d+)\/(approve|reject)$/))) {
    requireAdmin();
    const r = DB.recharge.find(x => x.id === Number(m[1]));
    if (!r || r.status !== 'pending') throw new Error('الطلب ده مش مستني مراجعة');
    const student = userById(r.user_id);
    if (m[2] === 'approve') {
      r.status = 'approved'; activatePackage(student, r.package_code);
      notify(student.id, 'package', 'باقتك اتفعّلت ✅', `باقة ${PACKAGES[r.package_code].name} بقت شغالة على كل مواد صفك`);
    } else {
      r.status = 'rejected'; r.admin_note = String(b.note || '');
      notify(student.id, 'package', 'طلب الشحن اترفض', r.admin_note || 'راجع التحويل وكلّم خدمة العملاء');
    }
    saveDb(); return { ok: true };
  }
  if ((m = p.match(/^\/api\/admin\/magic\/(\d+)\/(approve|reject)$/))) {
    requireAdmin();
    const c = DB.magic.find(x => x.id === Number(m[1]));
    if (!c || c.status !== 'pending') throw new Error('الطلب ده مش مستني مراجعة');
    c.status = m[2] === 'approve' ? 'approved' : 'rejected';
    if (c.status === 'approved') {
      activatePackage(userById(c.user_id), c.prize_package);
      notify(c.user_id, 'package', 'جائزة الصندوق السحري اتفعّلت 🎁', `باقة ${PACKAGES[c.prize_package].name} بقت شغالة`);
    } else notify(c.user_id, 'magic', 'طلب الصندوق السحري اترفض', 'كلّم خدمة العملاء لو شايف إن في غلط');
    saveDb(); return { ok: true };
  }
  if ((m = p.match(/^\/api\/admin\/users\/(\d+)\/(ban|unban)$/))) {
    const admin = requireAdmin(), target = userById(Number(m[1]));
    if (!target) throw new Error('المستخدم مش موجود');
    if (target.id === admin.id) throw new Error('مينفعش تحظر نفسك');
    target.banned = m[2] === 'ban' ? 1 : 0;
    if (target.banned && DB.sessionUserId === target.id) DB.sessionUserId = null;
    notify(target.id, 'account', target.banned ? 'حسابك اتحظر' : 'الحظر اتفك عن حسابك ✅', '');
    saveDb(); return { ok: true };
  }
  if ((m = p.match(/^\/api\/admin\/users\/(\d+)\/package$/))) {
    requireAdmin(); const target = userById(Number(m[1]));
    if (!target) throw new Error('المستخدم مش موجود');
    if (b.packageCode) { activatePackage(target, b.packageCode);
      notify(target.id, 'package', 'باقتك اتفعّلت ✅', `باقة ${PACKAGES[b.packageCode].name} بقت شغالة على كل مواد صفك`);
    } else { target.package_code = null; target.package_until = null; }
    saveDb(); return { ok: true };
  }
  if (p === '/api/admin/settings' && method === 'POST') {
    requireAdmin();
    if (b.paymentWalletNumber) {
      const w = normalizePhone(b.paymentWalletNumber);
      if (!w) throw new Error('رقم محفظة الدفع مش صح');
      DB.settings.paymentWalletNumber = w;
    }
    DB.settings.competitionPrize = String(b.competitionPrize || '');
    saveDb(); return { ok: true };
  }
  if (p === '/api/admin/lessons' && method === 'POST') {
    requireAdmin();
    const lesson = { id: nextId(), grade: Number(b.grade), subject: String(b.subject || ''),
      stage: Number(b.stage), title: String(b.title || ''), created_at: nowIso() };
    DB.lessons.push(lesson);
    DB.users.filter(u => u.grade === lesson.grade && !u.banned)
      .forEach(u => notify(u.id, 'lesson', 'محاضرة جديدة 📚', `${lesson.subject} — ${lesson.title}`));
    saveDb(); return { ok: true };
  }
  if (p === '/api/admin/competitions' && method === 'POST') {
    requireAdmin();
    const comp = { id: nextId(), title: String(b.title || ''), prize: DB.settings.competitionPrize, created_at: nowIso() };
    DB.competitions.push(comp);
    DB.users.filter(u => !u.banned).forEach(u => notify(u.id, 'competition', 'مسابقة جديدة 🏆', comp.title));
    saveDb(); return { ok: true };
  }
  if (p === '/api/admin/remind' && method === 'POST') {
    requireAdmin();
    const targets = DB.users.filter(u => !u.banned);
    targets.forEach(u => notify(u.id, 'reminder', String(b.title || 'تذكير من فهمها سهلة'), String(b.body || '')));
    saveDb(); return { sent: targets.length };
  }
  throw new Error('طلب غير معروف في النسخة التجريبية');
}

// ===== الواجهة (من نسخة المشروع الأصلي) =====
const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let catalog = null, me = null, view = 'home';
function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 3400); }
const api = (path, opts) => SUPABASE_MODE ? supabaseApi(path, opts) : localApi(path, opts);
async function viewScreenshotAny(id, path) {
  if (SUPABASE_MODE) return supabaseViewScreenshot(path);
  return viewScreenshot(id);
}
async function boot() {
  catalog = await api('/api/catalog');
  try { me = await api('/api/me'); } catch { me = null; }
  render();
}
function render() { if (!me) return renderAuth(); renderShell(); }

function renderAuth(mode = 'login', extra = '') {
  const trackOpts = g => Object.entries((catalog.tracksByGrade || {})[g] || {}).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  app.innerHTML = `<div class="auth">
    <div class="hero"><h1>فهمها سهلة</h1><p>شرح بسيط وامتحان يطمنك — أولى وتانية بكالوريا وتالتة ثانوي</p></div>
    <div class="trialbar">${SUPABASE_MODE ? '✅ النسخة دي مربوطة بـ Supabase: حسابك وبياناتك وطلبات الشحن حقيقية وبتوصل للإدارة، وتأكيد البريد بيتبعت فعليًا. تحقق واتساب لسه هيتفعل بمزود رسمي.' : '⚠️ وضع تجربة محلي: البيانات على جهازك بس، ومفيش تحقق بريد أو واتساب حقيقي، وطلب شحن من جهازك مش هيوصل لإدارة على جهاز تاني.'}</div>
    <div class="tabs">
      <button class="${mode === 'login' ? 'on' : ''}" onclick="renderAuth('login')">تسجيل الدخول</button>
      <button class="${mode === 'register' ? 'on' : ''}" onclick="renderAuth('register')">حساب جديد</button>
      <button class="${mode === 'verify' ? 'on' : ''}" onclick="renderAuth('verify')">تأكيد الحساب</button>
    </div>
    <div class="card">${extra}
    ${mode === 'login' ? `<form id="f">
      <div class="field"><label>البريد الإلكتروني أو رقم الموبايل</label><input name="identifier" required autocomplete="username"></div>
      <div class="field"><label>كلمة السر</label><input name="password" type="password" required autocomplete="current-password"></div>
      <button class="btn" style="width:100%">ادخل</button></form>` : ''}
    ${mode === 'register' ? `<form id="f">
      <div class="field"><label>الاسم</label><input name="name" required></div>
      <div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required autocomplete="email"></div>
      <div class="field"><label>رقم الموبايل المصري (عليه واتساب)</label><input name="phone" inputmode="tel" placeholder="01xxxxxxxxx" required autocomplete="tel"></div>
      <div class="field"><label>كلمة السر (8 حروف على الأقل)</label><input name="password" type="password" required autocomplete="new-password"></div>
      <div class="field"><label>الصف</label><select name="grade" id="gradeSel"><option value="1">أولى بكالوريا</option><option value="2">تانية بكالوريا</option><option value="3">تالتة ثانوي</option></select></div>
      <div class="field" id="trackWrap" style="display:none"><label id="trackLabel">المسار</label><select name="track" id="trackSel">${trackOpts(2)}</select></div>
      <div class="field"><label>كود دعوة صاحبك (اختياري)</label><input name="inviteCode"></div>
      <p class="small">${SUPABASE_MODE ? 'هنبعت رسالة تأكيد على بريدك الحقيقي فيها رابط تدوس عليه، والرقم والبريد مينفعش يتسجلوا في حسابين. تحقق واتساب هيتفعل بمزود رسمي.' : 'في وضع التجربة المحلي مفيش بريد أو واتساب حقيقي: هيظهر لك رمزا تأكيد تجريبيان بعد التسجيل. الرقم والبريد مينفعش يتسجلوا في حسابين على نفس الجهاز.'}</p>
      <button class="btn" style="width:100%">اعمل حسابي</button></form>` : ''}
    ${mode === 'verify' ? `<form id="f">
      <div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required></div>
      <div class="field"><label>رمز تأكيد البريد (لو وصلك رمز)</label><input name="emailCode" inputmode="numeric" required></div>
      <div class="field"><label>الرمز التجريبي لواتساب</label><input name="whatsappCode" inputmode="numeric" required></div>
      <button class="btn" style="width:100%">أكّد حسابي</button>
      <button type="button" class="btn alt" style="width:100%;margin-top:8px" onclick="resendCodes()">هات رموز تجريبية جديدة</button></form>` : ''}
    </div></div>`;
  if (SUPABASE_MODE) {
    const wa = document.querySelector('[name=whatsappCode]');
    if (wa) { wa.required = false; wa.closest('.field').style.display = 'none'; }
  }
  const gradeSel = document.getElementById('gradeSel');
  if (gradeSel) gradeSel.onchange = () => { const g = gradeSel.value; document.getElementById('trackWrap').style.display = g === '1' ? 'none' : ''; document.getElementById('trackLabel').textContent = g === '3' ? 'الشعبة' : 'المسار'; document.getElementById('trackSel').innerHTML = trackOpts(g); };
  document.getElementById('f').onsubmit = async e => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    try {
      if (mode === 'login') { await api('/api/auth/login', { method: 'POST', body: JSON.stringify(b) }); me = await api('/api/me'); view = 'home'; render(); }
      else if (mode === 'register') {
        const r = await api('/api/auth/register', { method: 'POST', body: JSON.stringify(b) });
        const dev = r.devCodes ? `<p class="badge warn">رمز تجريبي للبريد ${esc(r.devCodes.email)} — رمز تجريبي لواتساب ${esc(r.devCodes.whatsapp)} (مفيش إرسال حقيقي)</p>` : '';
        renderAuth(SUPABASE_MODE ? 'login' : 'verify', `<p>${esc(r.message || r.warning || '')}</p>${dev}`);
        document.querySelector('[name=email]').value = b.email;
      } else { const r = await api('/api/auth/verify', { method: 'POST', body: JSON.stringify(b) }); toast(r.message); renderAuth('login'); }
    } catch (err) { toast(err.message); }
  };
}
async function resendCodes() {
  const email = document.querySelector('[name=email]').value;
  try { const r = await api('/api/auth/resend', { method: 'POST', body: JSON.stringify({ email }) });
    toast(r.devCodes ? `رموز تجريبية: بريد ${r.devCodes.email} — واتساب ${r.devCodes.whatsapp}` : 'رموز جديدة');
  } catch (e) { toast(e.message); }
}

function nav() {
  const items = [['home','🏠 الرئيسية'],['packages','🎁 الباقات'],['notifications','🔔 إشعارات'],['assistant','🤖 المساعد'],['support','💬 خدمة العملاء']];
  if (me.user.role === 'admin') items.push(['admin','🛠️ الإدارة']);
  return `<nav class="bottomnav">${items.map(([v, label]) =>
    `<button class="${view === v ? 'on' : ''}" onclick="go('${v}')">${label}${v === 'notifications' && me.unread ? `<span class="dot">${me.unread}</span>` : ''}</button>`).join('')}</nav>`;
}
async function go(v) { view = v; try { me = await api('/api/me'); } catch {} renderShell(); window.scrollTo(0, 0); }
function renderShell() {
  if (view === 'assistant') return renderChat('assistant');
  if (view === 'support') return renderChat('support');
  const u = me.user;
  let body = '';
  if (view === 'home') {
    const doneSet = new Set(me.progress.map(p => p.subject + ':' + p.stage));
    body = `<div class="trialbar">${SUPABASE_MODE ? '✅ النسخة دي مربوطة بـ Supabase: حسابك وبياناتك وطلبات الشحن حقيقية وبتوصل للإدارة، وتأكيد البريد بيتبعت فعليًا. تحقق واتساب لسه هيتفعل بمزود رسمي.' : '⚠️ وضع تجربة محلي: البيانات على جهازك بس، ومفيش تحقق بريد أو واتساب حقيقي، وطلب شحن من جهازك مش هيوصل لإدارة على جهاز تاني.'}</div><div class="hero"><h1>أهلًا يا ${esc(u.name.split(' ')[0])} 👋</h1>
      <p>${gradeName(u.grade)}${u.track ? ' — ' + esc(trackName(u.grade, u.track)) : ''} · نقاطك: <b>${u.points}</b> · باقتك: <b>${u.packageCode ? esc(catalog.packages.find(p => p.code === u.packageCode)?.name || u.packageCode) : 'لسه مفيش باقة'}</b></p></div>
    <div class="card"><h3 style="margin-top:0">كمّل من حيث وقفت</h3>
      <p class="small">أنجزت ${me.progress.length} مرحلة. المراحل المفتوحة لك دلوقتي: ${Math.max(1, me.unlockedStages)} من ${catalog.stagesPerSubject} في كل مادة.</p>
      <div class="quick">
        <button onclick="document.getElementById('subjects').scrollIntoView({behavior:'smooth'})">📚 محاضراتي</button>
        <button onclick="go('packages')">🎁 الباقات والشحن</button>
        <button onclick="showCompetition()">🏆 المسابقة</button>
        <button onclick="go('assistant')">🤖 اسأل المساعد</button>
      </div></div>
    <div class="card"><h3 style="margin-top:0">🎁 الصندوق السحري</h3>
      <p>كود دعوتك: <b dir="ltr">${esc(u.inviteCode)}</b> — دعوات مكتملة: <b>${me.referrals.qualified} من ${me.referrals.needed}</b></p>
      <p class="small">ادعُ 5 صحابك يسجلوا بكودك ويكملوا أول محاضرة، وافتح الصندوق: 60% عادية و40% مميزة، والتفعيل بعد مراجعة الإدارة.</p>
      ${me.referrals.claim ? `<span class="badge">طلبك: ${esc(me.referrals.claim.prize)} — ${esc(me.referrals.claim.status)}</span>`
        : `<button class="btn" ${me.referrals.qualified < 5 ? 'disabled' : ''} onclick="claimMagic()">افتح الصندوق</button>`}
    </div>
    <h2 id="subjects">موادك</h2><div class="grid">
    ${u.subjects.map((s, i) => `<div class="card subject" style="animation-delay:${i * 70}ms"><h3 style="margin-top:0">${esc(s)}</h3>
      ${Array.from({ length: catalog.stagesPerSubject }, (_, k) => k + 1).map(stage => {
        const open = stage <= Math.max(1, me.unlockedStages), done = doneSet.has(s + ':' + stage);
        return `<div class="stage ${open ? '' : 'lock'}"><span>${done ? '✅' : open ? '▶️' : '🔒'}</span><span style="flex:1">المرحلة ${stage}</span>
        ${open && !done ? `<button class="btn alt" onclick="completeStage('${esc(s)}',${stage})">كمّلتها</button>` : ''}</div>`;
      }).join('')}</div>`).join('')}
    </div>
    <div class="card"><button class="btn ghost" onclick="logout()">تسجيل الخروج</button></div>`;
  }
  app.innerHTML = `<div class="wrap">${body}<div id="page"></div></div>${nav()}`;
  if (view === 'packages') renderPackages();
  if (view === 'notifications') renderNotifications();
  if (view === 'admin') renderAdmin();
}
async function completeStage(subject, stage) {
  try { const r = await api('/api/progress/complete', { method: 'POST', body: JSON.stringify({ subject, stage }) });
    toast(`أحسنت! نقاطك بقت ${r.points}`); me = await api('/api/me'); renderShell();
  } catch (e) { toast(e.message); }
}
async function claimMagic() {
  try { const r = await api('/api/magic-box/claim', { method: 'POST', body: '{}' }); toast(r.message); me = await api('/api/me'); renderShell(); }
  catch (e) { toast(e.message); }
}
async function showCompetition() {
  const d = await api('/api/competitions');
  document.getElementById('page').innerHTML = `<div class="card"><h3 style="margin-top:0">🏆 المسابقة الأسبوعية</h3>
    ${d.competitions.length ? d.competitions.map(c => `<p><b>${esc(c.title)}</b> ${c.prize ? '— الجائزة: ' + esc(c.prize) : ''}</p>`).join('') : '<p class="small">لسه مفيش مسابقة شغالة، تابع الإشعارات.</p>'}
    <h4>الترتيب بالنقاط</h4>${d.leaderboard.map((s, i) => `<div class="stage"><span>${i + 1}</span><span style="flex:1">${esc(s.name)}</span><b>${s.points}</b></div>`).join('') || '<p class="small">لسه مفيش نقاط.</p>'}</div>`;
  document.getElementById('page').scrollIntoView({ behavior: 'smooth' });
}
async function renderPackages() {
  const mine = await api('/api/recharge');
  document.getElementById('page').innerHTML = `
  <div class="hero"><h1>الباقات والشحن</h1><p>حوّل من أي محفظة على الرقم <b dir="ltr">${esc(mine.paymentWalletNumber)}</b> وبعدين ارفع سكرين شوت التحويل هنا.</p></div>
  <div class="grid">${catalog.packages.map((p, i) => `<div class="card subject" style="animation-delay:${i * 70}ms">
    <h3 style="margin-top:0">${esc(p.name)}</h3><div class="price">${p.price} جنيه</div>
    <p class="small">${p.stages ? `تفتح أول ${p.stages} مراحل` : 'تفتح كل المراحل'} في كل مواد صفك</p></div>`).join('')}</div>
  <form class="card" id="rechargeForm"><h3 style="margin-top:0">طلب شحن باقة</h3>
    <div class="field"><label>الباقة</label><select name="packageCode">${catalog.packages.map(p => `<option value="${p.code}">${esc(p.name)} — ${p.price} جنيه</option>`).join('')}</select></div>
    <div class="field"><label>رقم المحفظة اللي حوّلت منه</label><input name="senderPhone" inputmode="tel" placeholder="01xxxxxxxxx" required></div>
    <div class="field"><label>سكرين شوت التحويل (صورة لحد 5 ميجا)</label><input name="screenshot" type="file" accept="image/png,image/jpeg,image/webp" required></div>
    <button class="btn" style="width:100%">ابعت الطلب للإدارة</button></form>
  <div class="card"><h3 style="margin-top:0">طلباتي</h3>
    ${mine.requests.length ? mine.requests.map(r => `<div class="stage"><span style="flex:1">${esc(catalog.packages.find(p => p.code === r.package_code)?.name || r.package_code)} — ${r.amount} جنيه</span>
      <span class="badge ${r.status === 'pending' ? 'warn' : r.status === 'rejected' ? 'bad' : ''}">${{pending:'مستني مراجعة',approved:'اتفعّلت ✅',rejected:'اترفض'}[r.status]}</span></div>
      ${r.admin_note ? `<p class="small">${esc(r.admin_note)}</p>` : ''}`).join('') : '<p class="small">لسه معملتش طلبات شحن.</p>'}</div>`;
  document.getElementById('rechargeForm').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const d = await (SUPABASE_MODE ? supabaseRecharge(fd) : localRecharge(fd));
      toast(d.message); me = await api('/api/me'); renderPackages();
    } catch (err) { toast(err.message); }
  };
}
async function renderNotifications() {
  const d = await api('/api/notifications');
  document.getElementById('page').innerHTML = `<div class="hero"><h1>إشعاراتك 🔔</h1><p>محاضرات وباقات ومسابقات وتذكيرات وردود خدمة العملاء</p></div>
  <div class="card"><div class="row"><span class="spacer"></span><button class="btn alt" onclick="readAll()">علّم الكل كمقروء</button></div>
  ${d.notifications.length ? d.notifications.map(n => `<div class="notif ${n.is_read ? '' : 'unread'}"><b>${esc(n.title)}</b>
    <div>${esc(n.body)}</div><div class="small">${esc(n.created_at)}</div></div>`).join('') : '<p class="small">مفيش إشعارات لسه.</p>'}</div>`;
}
async function readAll() { await api('/api/notifications/read', { method: 'POST', body: JSON.stringify({ all: true }) }); me.unread = 0; renderShell(); }
async function logout() { await api('/api/auth/logout', { method: 'POST', body: '{}' }); me = null; render(); }

// ===== مكوّن شات واتساب (المساعد وخدمة العملاء ورد الإدارة) =====
function chatTime(ts) {
  const d = ts ? new Date(String(ts).replace(' ', 'T') + (String(ts).includes('Z') ? '' : 'Z')) : new Date();
  return d.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
}
function bubbleHtml(body, mine, ts) {
  return `<div class="bubble ${mine ? 'me' : 'them'}">${esc(body)}<span class="meta">${chatTime(ts)}${mine ? ' <span class="ticks">✓✓</span>' : ''}</span></div>`;
}
async function renderChat(kind, adminUserId = null) {
  const isAssistant = kind === 'assistant';
  const title = isAssistant ? 'مساعد فهمها سهلة' : adminUserId ? 'محادثة طالب' : 'خدمة العملاء';
  app.innerHTML = `<div class="chat-shell">
    <div class="chat-head">
      <button class="back" onclick="go('${adminUserId ? 'admin' : 'home'}')" aria-label="رجوع">›</button>
      <div class="avatar">${isAssistant ? '🤖' : '💬'}</div>
      <div class="who"><div class="name">${title}</div><div class="status" id="chatStatus">متصل دلوقتي</div></div>
    </div>
    <div class="chat-body" id="chatBody"><div class="daychip"><span>اليوم</span></div></div>
    <form class="chat-compose" id="chatForm">
      <textarea id="chatInput" rows="1" placeholder="اكتب رسالة" autocomplete="off"></textarea>
      <button class="sendbtn" aria-label="إرسال">➤</button>
    </form></div>`;
  const bodyEl = document.getElementById('chatBody');
  const scrollDown = () => bodyEl.scrollTop = bodyEl.scrollHeight;
  const endpoint = isAssistant ? '/api/assistant/messages' : adminUserId ? `/api/admin/support/${adminUserId}` : '/api/support/messages';
  try {
    const d = await api(endpoint);
    for (const m of d.messages) {
      const mine = adminUserId ? m.sender === 'admin' : m.sender === 'student';
      bodyEl.insertAdjacentHTML('beforeend', bubbleHtml(m.body, mine, m.created_at));
    }
    if (!d.messages.length) bodyEl.insertAdjacentHTML('beforeend', bubbleHtml(
      isAssistant ? 'أهلًا بيك في فهمها سهلة 👋 اسألني عن الباقات أو الشحن أو موادك.' :
      adminUserId ? 'لسه مفيش رسايل من الطالب ده.' : 'أهلًا بيك في خدمة عملاء فهمها سهلة 💬 اكتب مشكلتك والإدارة هترد عليك هنا.', false));
  } catch (e) { toast(e.message); }
  scrollDown();
  const input = document.getElementById('chatInput');
  input.focus();
  document.getElementById('chatForm').onsubmit = async e => {
    e.preventDefault();
    const text = input.value.trim(); if (!text) return;
    input.value = ''; input.style.height = '';
    bodyEl.insertAdjacentHTML('beforeend', bubbleHtml(text, true));
    const status = document.getElementById('chatStatus');
    let typingEl = null;
    if (isAssistant) {
      status.textContent = 'بيكتب دلوقتي…';
      typingEl = document.createElement('div'); typingEl.className = 'typing'; typingEl.innerHTML = '<i></i><i></i><i></i>';
      bodyEl.appendChild(typingEl);
    }
    scrollDown();
    try {
      const r = await api(endpoint, { method: 'POST', body: JSON.stringify({ body: text }) });
      if (isAssistant) {
        await new Promise(r2 => setTimeout(r2, 650));
        typingEl?.remove(); status.textContent = 'متصل دلوقتي';
        bodyEl.insertAdjacentHTML('beforeend', bubbleHtml(r.reply, false));
      } else if (!adminUserId) toast('رسالتك وصلت للإدارة، الرد هيجيلك هنا وفي الإشعارات');
    } catch (err) { typingEl?.remove(); status.textContent = 'متصل دلوقتي'; toast(err.message); }
    scrollDown();
  };
  input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); document.getElementById('chatForm').requestSubmit(); } };
  input.oninput = () => { input.style.height = ''; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; };
}

// ===== لوحة الإدارة =====
async function renderAdmin() {
  const [statsD, usersD, rechargeD, supportD, magicD] = await Promise.all([
    api('/api/admin/stats'), api('/api/admin/users'), api('/api/admin/recharge'), api('/api/admin/support'), api('/api/admin/magic')]);
  const s = statsD.stats;
  const statCards = [['الطلاب', s.users], ['مؤكدين', s.verified], ['محظورين', s.banned], ['معاهم باقة', s.withPackage],
    ['طلبات شحن مستنية', s.rechargePending], ['شحن مقبول', s.rechargeApproved], ['قيمة المقبول (جنيه)', s.rechargeApprovedValue],
    ['رسائل دعم غير مقروءة', s.supportOpen], ['إشعارات', s.notifications], ['محاضرات مضافة', s.lessons],
    ['مسابقات', s.competitions], ['صندوق سحري مستني', s.magicPending], ['مراحل مكتملة', s.progressDone]];
  document.getElementById('page').innerHTML = `
  <div class="hero"><h1>لوحة الإدارة 🛠️</h1><p>كل إحصائيات وطلبات فهمها سهلة في مكان واحد</p></div>
  <div class="grid">${statCards.map(([k, v], i) => `<div class="card subject" style="animation-delay:${i * 40}ms"><div class="small">${k}</div><div class="price">${v}</div></div>`).join('')}</div>
  <div class="card"><h3 style="margin-top:0">إعدادات الدفع والجائزة</h3>
    <form id="settingsForm"><div class="field"><label>رقم محفظة الدفع</label><input name="paymentWalletNumber" value="${esc(statsD.settings.paymentWalletNumber)}"></div>
    <div class="field"><label>جائزة المسابقة الأسبوعية</label><input name="competitionPrize" value="${esc(statsD.settings.competitionPrize)}" placeholder="مثال: باقة مميزة مجانًا"></div>
    <button class="btn">احفظ الإعدادات</button></form></div>
  <div class="card"><h3 style="margin-top:0">طلبات شحن الباقات</h3>
    ${rechargeD.requests.length ? rechargeD.requests.map(r => `<div class="stage" style="flex-wrap:wrap">
      <span style="flex:1"><b>${esc(r.name)}</b> (${esc(r.email)})<br><span class="small">${esc(catalog.packages.find(p => p.code === r.package_code)?.name || r.package_code)} — ${r.amount} جنيه — حوّل من ${esc(r.sender_phone)}${r.duplicate_of ? ' — ⚠️ نفس السكرين شوت اتبعت قبل كده (طلب #' + r.duplicate_of + ')' : ''}</span></span>
      <button class="btn alt" onclick="viewScreenshotAny(${r.id},'${esc(r.screenshot_path || '')}')">السكرين شوت</button>
      ${r.status === 'pending' ? `<button class="btn" onclick="decideRecharge(${r.id},'approve')">وافق وفعّل</button>
      <button class="btn danger" onclick="decideRecharge(${r.id},'reject')">ارفض</button>` : `<span class="badge">${r.status}</span>`}
    </div>`).join('') : '<p class="small">مفيش طلبات شحن لسه.</p>'}</div>
  <div class="card"><h3 style="margin-top:0">الصندوق السحري</h3>
    ${magicD.claims.length ? magicD.claims.map(c => `<div class="stage"><span style="flex:1"><b>${esc(c.name)}</b> كسب ${esc(catalog.packages.find(p => p.code === c.prize_package)?.name || c.prize_package)}</span>
      ${c.status === 'pending' ? `<button class="btn" onclick="decideMagic(${c.id},'approve')">فعّل</button><button class="btn danger" onclick="decideMagic(${c.id},'reject')">ارفض</button>` : `<span class="badge">${c.status}</span>`}</div>`).join('') : '<p class="small">مفيش طلبات صندوق لسه.</p>'}</div>
  <div class="card"><h3 style="margin-top:0">خدمة العملاء</h3>
    ${supportD.threads.length ? supportD.threads.map(t => `<div class="stage"><span style="flex:1"><b>${esc(t.name)}</b><br><span class="small">${esc(t.last_body || '')}</span></span>
      ${t.unread ? `<span class="badge warn">${t.unread} جديد</span>` : ''}<button class="btn alt" onclick="renderChat('support',${t.user_id})">افتح الشات</button></div>`).join('') : '<p class="small">مفيش رسائل دعم لسه.</p>'}</div>
  <div class="card"><h3 style="margin-top:0">إضافة محاضرة / مسابقة / تذكير</h3>
    <form id="lessonForm"><div class="row">
      <div class="field" style="flex:1"><label>الصف</label><select name="grade"><option value="1">أولى</option><option value="2">تانية</option><option value="3">تالتة</option></select></div>
      <div class="field" style="flex:2"><label>المادة</label><input name="subject" required></div>
      <div class="field" style="flex:1"><label>المرحلة</label><input name="stage" type="number" min="1" max="8" value="1"></div></div>
      <div class="field"><label>عنوان المحاضرة</label><input name="title" required></div>
      <button class="btn">انشر المحاضرة وابعت إشعار</button></form>
    <form id="compForm" style="margin-top:14px"><div class="field"><label>مسابقة جديدة</label><input name="title" placeholder="مسابقة الأسبوع" required></div>
      <button class="btn alt">انشر المسابقة وابعت إشعار</button></form>
    <form id="remindForm" style="margin-top:14px"><div class="field"><label>تذكير لكل الطلاب</label><input name="body" placeholder="مثال: امتحان شامل بكرة" required></div>
      <button class="btn alt">ابعت التذكير</button></form></div>
  <div class="card" style="overflow-x:auto"><h3 style="margin-top:0">المستخدمون</h3>
    <table><tr><th>الاسم</th><th>البريد / الرقم</th><th>الصف</th><th>الباقة</th><th>نقاط</th><th>الحالة</th><th>إجراءات</th></tr>
    ${usersD.users.map(u => `<tr><td><b>${esc(u.name)}</b>${u.role === 'admin' ? ' 👑' : ''}</td>
      <td>${esc(u.email)}<br><span class="small">${esc(u.phone)}</span></td><td>${gradeName(u.grade)}</td>
      <td>${u.package_code ? esc(catalog.packages.find(p => p.code === u.package_code)?.name || u.package_code) : '—'}</td><td>${u.points}</td>
      <td>${u.banned ? '<span class="badge bad">محظور</span>' : u.email_verified && u.whatsapp_verified ? '<span class="badge">مؤكد</span>' : '<span class="badge warn">غير مؤكد</span>'}</td>
      <td><div class="row">
        ${u.banned ? `<button class="btn alt" onclick="adminUser(${u.id},'unban')">فك الحظر</button>` : `<button class="btn danger" onclick="adminUser(${u.id},'ban')">حظر</button>`}
        <select id="pkg-${u.id}"><option value="">بدون باقة</option>${catalog.packages.map(p => `<option value="${p.code}" ${u.package_code === p.code ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <button class="btn alt" onclick="grantPackage(${u.id})">إعطاء/سحب</button></div></td></tr>`).join('')}
    </table></div>`;
  document.getElementById('settingsForm').onsubmit = async e => { e.preventDefault();
    try { await api('/api/admin/settings', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) }); toast('اتحفظت الإعدادات'); catalog = await api('/api/catalog'); } catch (err) { toast(err.message); } };
  document.getElementById('lessonForm').onsubmit = async e => { e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target)); b.grade = Number(b.grade); b.stage = Number(b.stage);
    try { await api('/api/admin/lessons', { method: 'POST', body: JSON.stringify(b) }); toast('اتنشرت المحاضرة واتبعت إشعار'); renderAdmin(); } catch (err) { toast(err.message); } };
  document.getElementById('compForm').onsubmit = async e => { e.preventDefault();
    try { await api('/api/admin/competitions', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) }); toast('اتنشرت المسابقة'); renderAdmin(); } catch (err) { toast(err.message); } };
  document.getElementById('remindForm').onsubmit = async e => { e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    try { const r = await api('/api/admin/remind', { method: 'POST', body: JSON.stringify({ title: 'تذكير من فهمها سهلة', body: b.body }) }); toast(`اتبعت التذكير لـ${r.sent} طالب`); } catch (err) { toast(err.message); } };
}
async function decideRecharge(id, action) {
  const note = action === 'reject' ? prompt('سبب الرفض (هيوصل للطالب):') || '' : '';
  try { await api(`/api/admin/recharge/${id}/${action}`, { method: 'POST', body: JSON.stringify({ note }) }); toast('تم'); renderAdmin(); } catch (e) { toast(e.message); }
}
async function decideMagic(id, action) {
  try { await api(`/api/admin/magic/${id}/${action}`, { method: 'POST', body: '{}' }); toast('تم'); renderAdmin(); } catch (e) { toast(e.message); }
}
async function adminUser(id, action) {
  try { await api(`/api/admin/users/${id}/${action}`, { method: 'POST', body: '{}' }); toast('تم'); renderAdmin(); } catch (e) { toast(e.message); }
}
async function grantPackage(id) {
  const packageCode = document.getElementById('pkg-' + id).value || null;
  try { await api(`/api/admin/users/${id}/package`, { method: 'POST', body: JSON.stringify({ packageCode }) }); toast('تم تحديث الباقة'); renderAdmin(); } catch (e) { toast(e.message); }
}
boot();
