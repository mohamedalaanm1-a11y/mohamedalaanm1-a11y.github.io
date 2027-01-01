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
const EXAM_REQUIRED_LECTURES = 8; // محاضرات لازم تخلص قبل الامتحان الشامل
const TREASURE_COST = 100;
// جدول الكنز: [النقاط, الاحتمال %] — المجموع 100% (5=50% و50=3%)
const TREASURE_TABLE = [[5,50],[10,20],[15,12],[20,8],[25,4],[30,2],[40,1],[50,3]];
function rollTreasure(rand = Math.random()) {
  let acc = 0;
  for (const [points, pct] of TREASURE_TABLE) { acc += pct; if (rand * 100 < acc) return points; }
  return TREASURE_TABLE[TREASURE_TABLE.length - 1][0];
}
// جوائز الامتحان الشامل: 111 رابح
function examPrizeForRank(rank) {
  if (rank === 1) return 'gamda1';
  if (rank >= 2 && rank <= 11) return 'premium';
  if (rank >= 12 && rank <= 111) return 'normal';
  return null;
}
const SPECIALIZATIONS = {
  medicine: ['الفيزياء','الرياضيات'],
  engineering: ['الكيمياء','البرمجة والذكاء الاصطناعي'],
  business: ['المحاسبة','إدارة الأعمال'],
  arts: ['علم النفس','اللغة الأجنبية الثانية'],
};
function subjectsFor(grade, track, specialization) {
  if (grade === 1) return ['اللغة العربية','اللغة الأجنبية الأولى','التاريخ','الرياضيات','العلوم المتكاملة','الفلسفة والمنطق'];
  const common = ['اللغة العربية','اللغة الأجنبية الأولى','التاريخ المصري'];
  if (grade === 2) {
    const opts = SPECIALIZATIONS[track] || [];
    return [...common, ...(specialization && opts.includes(specialization) ? [specialization] : opts)];
  }
  if (grade === 3) return { science:['اللغة العربية','اللغة الأجنبية الأولى','الأحياء','الكيمياء','الفيزياء'],
    math:['اللغة العربية','اللغة الأجنبية الأولى','الرياضيات','الكيمياء','الفيزياء'],
    arts:['اللغة العربية','اللغة الأجنبية الأولى','التاريخ','الجغرافيا','الإحصاء'] }[track] || [];
  return [];
}
const DB_KEY = 'fahmha_pages_db_v1';
function freshDb() {
  return { seq: 1, sessionUserId: null, users: [], notifications: [], recharge: [], support: [],
    assistant: [], progress: [], magic: [], lessons: [], competitions: [],
    examAttempts: [], treasureOpens: [], examPrizesDistributed: false,
    settings: { paymentWalletNumber: '01093428413', competitionPrize: '' } };
}
let DB;
try { DB = JSON.parse(localStorage.getItem(DB_KEY)) || freshDb(); } catch { DB = freshDb(); }
DB.examAttempts = DB.examAttempts || []; DB.treasureOpens = DB.treasureOpens || [];
DB.examPrizesDistributed = !!DB.examPrizesDistributed;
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
    specialization: u.specialization || null, subjects: subjectsFor(u.grade, u.track, u.specialization) };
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
  if (/(ماد|مواد|منهج|محاضر)/.test(t)) return `موادك في ${gradeName(user.grade)}: ${subjectsFor(user.grade, user.track, user.specialization).join('، ')}. كل مادة فيها ${STAGES_PER_SUBJECT} مراحل، والمنهج بيتبني مرحلة مرحلة.`;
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
function rankedExamAttempts() {
  return [...DB.examAttempts]
    .filter(a => { const u = userById(a.user_id); return u && !u.banned; })
    .sort((a, b) => b.score - a.score || a.duration - b.duration ||
      String(a.created_at).localeCompare(String(b.created_at)))
    .map((a, i) => ({ ...a, rank: i + 1, name: userById(a.user_id)?.name || '',
      prize: examPrizeForRank(i + 1) }));
}
async function localApi(path, opts = {}) {
  const method = opts.method || 'GET';
  const b = opts.body ? JSON.parse(opts.body) : {};
  const p = path;
  if (p === '/api/catalog') return { packages: Object.values(PACKAGES), tracks: TRACKS, tracksByGrade: TRACKS_BY_GRADE,
    stagesPerSubject: STAGES_PER_SUBJECT, specializations: SPECIALIZATIONS, paymentWalletNumber: DB.settings.paymentWalletNumber,
    competitionPrize: DB.settings.competitionPrize };
  if (p === '/api/auth/register' && method === 'POST') {
    const name = String(b.name || '').trim(), email = String(b.email || '').trim().toLowerCase();
    const phone = normalizePhone(b.phone), password = String(b.password || '');
    const grade = Number(b.grade), track = grade === 1 ? null : String(b.track || '');
    const specialization = grade === 2 ? String(b.specialization || '') : null;
    if (name.length < 2) throw new Error('اكتب اسمك');
    if (!validEmail(email)) throw new Error('اكتب بريد إلكتروني صح');
    if (!phone) throw new Error('اكتب رقم موبايل مصري صح عليه واتساب (01xxxxxxxxx)');
    if (password.length < 8) throw new Error('كلمة السر 8 حروف على الأقل');
    if (![1, 2, 3].includes(grade)) throw new Error('اختار الصف');
    if (grade > 1 && !(TRACKS_BY_GRADE[grade] || {})[track]) throw new Error(grade === 3 ? 'اختار الشعبة' : 'اختار المسار');
    if (grade === 2 && !(SPECIALIZATIONS[track] || []).includes(specialization)) throw new Error('اختار مادة التخصص');
    if (DB.users.some(u => u.email === email)) throw new Error('البريد ده متسجل قبل كده على الجهاز ده، سجل دخول');
    if (DB.users.some(u => u.phone === phone)) throw new Error('الرقم ده متسجل قبل كده على الجهاز ده، ومينفعش الرقم في حسابين');
    const inviter = b.inviteCode ? DB.users.find(u => u.invite_code === String(b.inviteCode).trim().toUpperCase()) : null;
    const u = { id: nextId(), name, email, phone, password_hash: await hashPassword(password), grade, track,
      specialization, role: email === ADMIN_EMAIL ? 'admin' : 'student', banned: 0, email_verified: 0, whatsapp_verified: 0,
      package_code: null, package_until: null, points: 0,
      invite_code: 'FS' + Math.random().toString(36).slice(2, 8).toUpperCase(),
      referred_by: inviter ? inviter.id : null, created_at: nowIso(), codes: null };
    DB.users.push(u);
    const codes = issueCodes(u);
    saveDb();
    return { message: 'بعتنا رمز تأكيد على بريدك (وضع تجريبي: الرمز ظاهر قدامك للتجربة بس).', devCodes: { email: codes.email } };
  }
  if (p === '/api/auth/resend' && method === 'POST') {
    const u = DB.users.find(x => x.email === String(b.email || '').trim().toLowerCase());
    if (!u) throw new Error('البريد ده مش متسجل على الجهاز ده');
    const codes = issueCodes(u); saveDb();
    return { message: 'بعتنا رمز تأكيد جديد على بريدك', devCodes: { email: codes.email } };
  }
  if (p === '/api/auth/verify' && method === 'POST') {
    const u = DB.users.find(x => x.email === String(b.email || '').trim().toLowerCase());
    if (!u || !u.codes) throw new Error('سجل حساب الأول أو اطلب رمز جديد');
    if (Date.now() > u.codes.expires) throw new Error('الرمز انتهى، اطلب رمز جديد');
    if (u.codes.attempts >= 5) throw new Error('محاولات كتير، اطلب رمز جديد');
    u.codes.attempts++;
    if (String(b.emailCode || '').trim() !== u.codes.email) {
      saveDb(); throw new Error('رمز التأكيد غلط، راجعه');
    }
    u.email_verified = 1; u.whatsapp_verified = 1; u.codes = null;
    notify(u.id, 'welcome', 'أهلًا بيك في فهمها سهلة 🎉', 'حسابك اتأكد، اختار باقتك وابدأ أول مرحلة');
    saveDb();
    DB.sessionUserId = u.id; saveDb(); return { message: 'حسابك اتأكد ✅ أهلًا بيك في فهمها سهلة' };
  }
  if (p === '/api/auth/login' && method === 'POST') {
    const idf = String(b.identifier || '').trim().toLowerCase();
    const phone = normalizePhone(idf);
    const u = DB.users.find(x => x.email === idf || (phone && x.phone === phone));
    if (!u || !(await verifyPassword(String(b.password || ''), u.password_hash)))
      throw new Error('البريد/الرقم أو كلمة السر غلط');
    if (u.banned) throw new Error('حسابك محظور، كلّم خدمة العملاء');
    if (!u.email_verified) { const e = new Error('أكّد بريدك بالرمز اللي وصلك على بريدك الأول'); e.code = 'email_not_confirmed'; e.email = u.email; throw e; }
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
    if (!subjectsFor(u.grade, u.track, u.specialization).includes(subject)) throw new Error('المادة دي مش من موادك');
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
  if (p === '/api/exam') {
    const u = requireUser();
    const completed = DB.progress.filter(pr => pr.user_id === u.id).length;
    const ranked = rankedExamAttempts();
    const mine = ranked.find(a => a.user_id === u.id);
    return { completed, required: EXAM_REQUIRED_LECTURES,
      eligible: completed >= EXAM_REQUIRED_LECTURES,
      prizesDistributed: DB.examPrizesDistributed,
      myAttempt: mine ? { score: mine.score, total: mine.total, duration: mine.duration,
        rank: mine.rank, prizePackage: mine.prize_package || null,
        prizeDistributed: !!mine.prize_distributed } : null,
      leaderboard: ranked.slice(0, 111).map(a => ({ rank: a.rank, name: a.name,
        score: a.score, total: a.total, duration: a.duration, prize: a.prize })) };
  }
  if (p === '/api/exam/submit' && method === 'POST') {
    const u = requireUser();
    const score = Number(b.score), total = Number(b.total), duration = Math.max(0, Number(b.duration) || 0);
    if (!Number.isInteger(total) || total <= 0 || !Number.isInteger(score) || score < 0 || score > total)
      throw new Error('نتيجة غير صحيحة');
    const completed = DB.progress.filter(pr => pr.user_id === u.id).length;
    if (completed < EXAM_REQUIRED_LECTURES)
      throw new Error('لازم تخلص 8 محاضرات الأول عشان تخش الامتحان الشامل');
    if (DB.examAttempts.some(a => a.user_id === u.id))
      throw new Error('انت امتحنت الامتحان الشامل قبل كده، المحاولة مرة واحدة بس');
    DB.examAttempts.push({ user_id: u.id, score, total, duration,
      prize_package: null, prize_distributed: false, created_at: nowIso() });
    saveDb();
    const mine = rankedExamAttempts().find(a => a.user_id === u.id);
    return { score, total, rank: mine ? mine.rank : null };
  }
  if (p === '/api/treasure/open' && method === 'POST') {
    const u = requireUser();
    if (u.points < TREASURE_COST)
      throw new Error(`محتاج ${TREASURE_COST} نقطة عشان تفتح الكنز، نقاطك دلوقتي ${u.points}`);
    const reward = rollTreasure();
    u.points = u.points - TREASURE_COST + reward;
    DB.treasureOpens.push({ id: nextId(), user_id: u.id, cost: TREASURE_COST,
      reward, balance_after: u.points, created_at: nowIso() });
    notify(u.id, 'treasure', 'فتحت الكنز 🪙', `كسبت ${reward} نقطة، رصيدك بقى ${u.points} نقطة`);
    saveDb();
    return { reward, balance: u.points, cost: TREASURE_COST };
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
      progressDone: DB.progress.length, examAttempts: DB.examAttempts.length,
      treasureOpens: DB.treasureOpens.length } };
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
  if (p === '/api/admin/exam-prizes' && method === 'POST') {
    requireAdmin();
    if (DB.examPrizesDistributed) return { alreadyDistributed: true, distributed: 0 };
    let distributed = 0;
    for (const a of rankedExamAttempts().slice(0, 111)) {
      const attempt = DB.examAttempts.find(x => x.user_id === a.user_id);
      if (!attempt || attempt.prize_distributed || !a.prize) continue;
      attempt.prize_package = a.prize; attempt.prize_distributed = true;
      activatePackage(userById(a.user_id), a.prize);
      notify(a.user_id, 'exam', 'مبروك! كسبت في الامتحان الشامل 🏆',
        `مركزك ${a.rank} وكسبت الباقة ${PACKAGES[a.prize].name} مجانًا، اتفعّلت على حسابك`);
      distributed++;
    }
    DB.examPrizesDistributed = true;
    saveDb();
    return { alreadyDistributed: false, distributed };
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
  if (p === '/api/admin/send-message' && method === 'POST') {
    requireAdmin();
    const target = userById(Number(b.userId)), body = String(b.body || '').trim();
    if (!target) throw new Error('اختار طالب صح');
    if (!body) throw new Error('اكتب الرسالة');
    DB.support.push({ id: nextId(), user_id: target.id, sender: 'admin', body, is_read: 0, created_at: nowIso() });
    notify(target.id, 'support', 'رسالة من إدارة فهمها سهلة 💬', body.slice(0, 140));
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

// ===== الواجهة — تصميم ٣: الأزرق السماوي المنعش =====
const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const jsq = s => "'" + String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
let catalog = null, me = null, view = 'home', currentSubject = null, currentStage = null, pendingEmail = '';
function friendlyError(msg) {
  const m = String(msg ?? '');
  if (/permission denied|row-level security/i.test(m)) return 'الصلاحية دي لسه بتتظبط من الإدارة، جرّب تاني بعد شوية 🙏';
  if (/failed to fetch|networkerror/i.test(m)) return 'النت ضعيف أو انقطع، شيّك على اتصالك وحاول تاني';
  if (/^[\x00-\x7F]+$/.test(m) && /[a-z]/i.test(m)) return 'حصلت مشكلة صغيرة، حاول تاني 🙏';
  return m;
}
function toast(msg) { const t = document.getElementById('toast'); t.textContent = friendlyError(msg); t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3600); }
const api = (path, opts) => SUPABASE_MODE ? supabaseApi(path, opts) : localApi(path, opts);
async function viewScreenshotAny(id, path) {
  try { if (SUPABASE_MODE) return await supabaseViewScreenshot(path); return await viewScreenshot(id); }
  catch (e) { toast(e.message); }
}
async function boot() {
  try { catalog = await api('/api/catalog'); } catch { catalog = { packages: Object.values(PACKAGES), tracksByGrade: TRACKS_BY_GRADE, specializations: SPECIALIZATIONS, stagesPerSubject: STAGES_PER_SUBJECT, paymentWalletNumber: '01093428413' }; }
  try { me = await api('/api/me'); } catch { me = null; }
  render();
}
function render() { if (!me) return renderAuth(); renderShell(); }
const SUBJECT_META = {
  'الرياضيات': ['🧮', '#e3f0ff'], 'الكيمياء': ['🧪', '#f3e8ff'], 'الفيزياء': ['⚛️', '#e0f7fa'],
  'الأحياء': ['🧬', '#e6f7e9'], 'اللغة العربية': ['📚', '#fff3e0'], 'اللغة الأجنبية الأولى': ['Aa', '#e8eaf6'],
  'اللغة الأجنبية الثانية': ['🌍', '#fce4ec'], 'التاريخ': ['🏛️', '#efebe9'], 'التاريخ المصري': ['🇪🇬', '#fff8e1'],
  'الجغرافيا': ['🗺️', '#e0f2f1'], 'الإحصاء': ['📊', '#ede7f6'], 'العلوم المتكاملة': ['🔬', '#e1f5fe'],
  'الفلسفة والمنطق': ['🤔', '#f1f8e9'], 'البرمجة والذكاء الاصطناعي': ['💻', '#e3f2fd'],
  'إدارة الأعمال': ['💼', '#fff3e0'], 'المحاسبة': ['🧾', '#e8f5e9'], 'علم النفس': ['🧠', '#fce4ec'],
};
const subjectMeta = s => SUBJECT_META[s] || ['📖', '#e3f2fd'];
function logoHtml() {
  return `<div class="logo"><span class="logo-badge">📖💡</span><span><b>فهمها سهلة</b><small>شرح بسيط وامتحان يطمنك</small></span></div>`;
}
function trialBar() {
  return SUPABASE_MODE ? '' : `<div class="trialbar">⚠️ وضع تجربة محلي: البيانات على جهازك بس، ورمز التأكيد هيظهر قدامك للتجربة.</div>`;
}

function renderAuth(mode = 'login', extra = '') {
  if (mode === 'verify') return renderCodePage(pendingEmail, extra);
  const trackOpts = g => Object.entries((catalog.tracksByGrade || {})[g] || {}).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  const specOpts = t => ((catalog.specializations || SPECIALIZATIONS)[t] || []).map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
  app.innerHTML = `<div class="auth">
    <div class="auth-hero">${logoHtml()}
      <h1>أهلًا بيك 👋</h1><p>شرح بسيط وامتحان يطمنك — أولى وتانية بكالوريا وتالتة ثانوي</p>
      <div class="auth-chips"><span>📚 شرح</span><span>📝 امتحانات</span><span>🏆 مسابقات</span><span>🎁 صندوق سحري</span></div>
    </div>
    ${trialBar()}
    <div class="tabs">
      <button class="${mode === 'login' ? 'on' : ''}" onclick="renderAuth('login')">تسجيل الدخول</button>
      <button class="${mode === 'register' ? 'on' : ''}" onclick="renderAuth('register')">حساب جديد</button>
    </div>
    <div class="card">${extra}
    ${mode === 'login' ? `<form id="f">
      <div class="field"><label>البريد الإلكتروني${SUPABASE_MODE ? '' : ' أو رقم الموبايل'}</label><input name="identifier" required autocomplete="username"></div>
      <div class="field"><label>كلمة السر</label><input name="password" type="password" required autocomplete="current-password"></div>
      <button class="btn big" style="width:100%">ادخل ▶</button>
      <p class="small center">لسه مأكدتش بريدك؟ <a href="#" onclick="event.preventDefault();renderCodePage(pendingEmail)">دخّل رمز التأكيد</a></p></form>` : ''}
    ${mode === 'register' ? `<form id="f">
      <div class="field"><label>الاسم</label><input name="name" required autocomplete="name"></div>
      <div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required autocomplete="email"></div>
      <div class="field"><label>رقم الموبايل المصري (عليه واتساب)</label><input name="phone" inputmode="tel" placeholder="01xxxxxxxxx" required autocomplete="tel"></div>
      <div class="field"><label>كلمة السر (8 حروف على الأقل)</label><input name="password" type="password" required autocomplete="new-password"></div>
      <div class="field"><label>الصف</label><select name="grade" id="gradeSel"><option value="1">أولى بكالوريا</option><option value="2">تانية بكالوريا</option><option value="3">تالتة ثانوي</option></select></div>
      <div class="field" id="trackWrap" style="display:none"><label id="trackLabel">المسار</label><select name="track" id="trackSel">${trackOpts(2)}</select></div>
      <div class="field" id="specWrap" style="display:none"><label>مادة التخصص (اختار واحدة)</label><select name="specialization" id="specSel">${specOpts('medicine')}</select></div>
      <div class="field"><label>كود دعوة صاحبك (اختياري)</label><input name="inviteCode"></div>
      <p class="small">هنبعت رمز تأكيد على بريدك، والرقم والبريد مينفعش يتسجلوا في حسابين.</p>
      <button class="btn big" style="width:100%">اعمل حسابي ✨</button></form>` : ''}
    </div></div>`;
  const gradeSel = document.getElementById('gradeSel');
  if (gradeSel) {
    const sync = () => {
      const g = gradeSel.value;
      document.getElementById('trackWrap').style.display = g === '1' ? 'none' : '';
      document.getElementById('trackLabel').textContent = g === '3' ? 'الشعبة' : 'المسار';
      const trackSel = document.getElementById('trackSel');
      trackSel.innerHTML = trackOpts(g);
      document.getElementById('specWrap').style.display = g === '2' ? '' : 'none';
      if (g === '2') document.getElementById('specSel').innerHTML = specOpts(trackSel.value);
    };
    gradeSel.onchange = sync;
    document.getElementById('trackSel').onchange = e => {
      if (gradeSel.value === '2') document.getElementById('specSel').innerHTML = specOpts(e.target.value);
    };
  }
  document.getElementById('f').onsubmit = async e => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    try {
      if (mode === 'login') {
        await api('/api/auth/login', { method: 'POST', body: JSON.stringify(b) });
        me = await api('/api/me'); view = 'home'; render();
      } else {
        const r = await api('/api/auth/register', { method: 'POST', body: JSON.stringify(b) });
        pendingEmail = String(b.email || '').trim().toLowerCase();
        if (r.session) { me = await api('/api/me'); view = 'home'; render(); return; }
        const dev = r.devCodes ? `<p class="badge warn">رمز التجربة: ${esc(r.devCodes.email)}</p>` : '';
        renderCodePage(pendingEmail, `<p>${esc(r.message || '')}</p>${dev}`);
      }
    } catch (err) {
      if (err.code === 'email_not_confirmed') {
        pendingEmail = err.email || String(b.identifier || '').trim().toLowerCase();
        toast(err.message);
        renderCodePage(pendingEmail);
      } else toast(err.message);
    }
  };
}
// صفحة الكود بس: بعد إدخال البيانات، الطالب يكتب الرمز وبس
function renderCodePage(email = '', extra = '') {
  pendingEmail = email || pendingEmail;
  app.innerHTML = `<div class="auth codepage">
    <div class="auth-hero">${logoHtml()}<h1>رمز التأكيد 📩</h1>
    <p>بعتنا رمز من 6 أرقام على بريدك${pendingEmail ? ` <b dir="ltr">${esc(pendingEmail)}</b>` : ''}</p></div>
    <div class="card center">${extra}
      ${pendingEmail ? '' : `<div class="field"><label>البريد الإلكتروني</label><input id="codeEmail" type="email" required></div>`}
      <div class="codeboxes" id="codeBoxes">
        ${Array.from({ length: 6 }, () => `<input inputmode="numeric" maxlength="1" autocomplete="one-time-code">`).join('')}
      </div>
      <button class="btn big" style="width:100%" onclick="submitCode()">أكّد ✅</button>
      <p class="small">موصلكش الرمز؟ <a href="#" onclick="event.preventDefault();resendCodes()">ابعت رمز جديد</a></p>
      <p class="small"><a href="#" onclick="event.preventDefault();renderAuth('login')">رجوع لتسجيل الدخول</a></p>
    </div></div>`;
  const boxes = [...document.querySelectorAll('#codeBoxes input')];
  boxes.forEach((box, i) => {
    box.oninput = () => {
      box.value = box.value.replace(/\D/g, '').slice(-1);
      if (box.value && i < 5) boxes[i + 1].focus();
      if (boxes.every(x => x.value)) submitCode();
    };
    box.onkeydown = e => { if (e.key === 'Backspace' && !box.value && i > 0) boxes[i - 1].focus(); };
    box.onpaste = e => {
      e.preventDefault();
      const digits = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
      digits.split('').forEach((d, k) => boxes[k].value = d);
      if (digits.length === 6) submitCode(); else boxes[Math.min(digits.length, 5)].focus();
    };
  });
  boxes[0].focus();
}
async function submitCode() {
  const code = [...document.querySelectorAll('#codeBoxes input')].map(x => x.value).join('');
  const email = pendingEmail || (document.getElementById('codeEmail')?.value || '').trim().toLowerCase();
  if (!email) return toast('اكتب بريدك الأول');
  if (code.length !== 6) return toast('اكتب الرمز كامل (6 أرقام)');
  pendingEmail = email;
  try {
    const r = await api('/api/auth/verify', { method: 'POST', body: JSON.stringify({ email, emailCode: code }) });
    toast(r.message || 'اتأكد حسابك ✅');
    try { me = await api('/api/me'); view = 'home'; render(); }
    catch { renderAuth('login'); }
  } catch (e) { toast(e.message); }
}
async function resendCodes() {
  const email = pendingEmail || (document.getElementById('codeEmail')?.value || '').trim().toLowerCase();
  if (!email) return toast('اكتب بريدك الأول');
  pendingEmail = email;
  try {
    const r = await api('/api/auth/resend', { method: 'POST', body: JSON.stringify({ email }) });
    toast(r.devCodes ? `رمز التجربة الجديد: ${r.devCodes.email}` : (r.message || 'بعتنا رمز جديد على بريدك'));
  } catch (e) { toast(e.message); }
}

function nav() {
  const item = (v, icon, label) => `<button class="${view === v ? 'on' : ''}" onclick="go('${v}')"><span class="navicon">${icon}</span>${label}${v === 'notifications' && me.unread ? `<span class="dot">${me.unread}</span>` : ''}</button>`;
  return `<nav class="bottomnav">
    ${item('home', '🏠', 'الرئيسية')}
    ${item('assistant', '🤖', 'المساعد')}
    <button class="center-gift ${view === 'packages' ? 'on' : ''}" onclick="go('packages')" aria-label="الباقات"><span>🎁</span><small>الباقات</small></button>
    ${item('notifications', '🔔', 'إشعارات')}
    ${item('support', '💬', 'خدمة العملاء')}
  </nav>`;
}
async function go(v) {
  view = v;
  try { me = await api('/api/me'); } catch {}
  renderShell(); window.scrollTo(0, 0);
}
function topbar() {
  const u = me.user;
  return `<header class="topbar">${logoHtml()}
    <div class="row">
      ${u.role === 'admin' ? `<button class="iconbtn ${view === 'admin' ? 'on' : ''}" onclick="go('admin')" aria-label="الإدارة">🛠️</button>` : ''}
      <button class="iconbtn" onclick="go('notifications')" aria-label="الإشعارات">🔔${me.unread ? `<span class="dot">${me.unread}</span>` : ''}</button>
    </div></header>`;
}
function pageError(e) {
  return `<div class="card center"><h3>حصلت مشكلة 😕</h3><p class="small">${esc(friendlyError(e.message || e))}</p>
    <button class="btn" onclick="go(view)">حاول تاني</button></div>`;
}
function renderShell() {
  if (view === 'assistant') return renderChat('assistant');
  if (view === 'support') return renderChat('support');
  const u = me.user;
  let body = '';
  if (view === 'home') body = homeHtml();
  else if (view === 'subject') body = subjectHtml();
  else if (view === 'stage') body = stageHtml();
  app.innerHTML = `<div class="wrap">${topbar()}${trialBar()}${body}<div id="page"></div></div>${nav()}`;
  const load = async fn => { try { await fn(); } catch (e) { document.getElementById('page').innerHTML = pageError(e); } };
  if (view === 'packages') load(renderPackages);
  if (view === 'notifications') load(renderNotifications);
  if (view === 'competition') load(renderCompetition);
  if (view === 'exam') load(renderExam);
  if (view === 'treasure') load(renderTreasure);
  if (view === 'admin') load(renderAdmin);
}
function homeHtml() {
  const u = me.user;
  const doneSet = new Set(me.progress.map(p => p.subject + ':' + p.stage));
  const totalStages = u.subjects.length * catalog.stagesPerSubject;
  const pct = totalStages ? Math.round(me.progress.length / totalStages * 100) : 0;
  let next = null;
  for (const s of u.subjects) for (let st = 1; st <= catalog.stagesPerSubject; st++)
    if (!doneSet.has(s + ':' + st)) { next = { s, st }; break; }
  if (!next && u.subjects.length) next = { s: u.subjects[0], st: 1 };
  const pkgName = u.packageCode ? (catalog.packages.find(p => p.code === u.packageCode)?.name || u.packageCode) : 'لسه مفيش باقة';
  const sections = [
    ['📖', 'موادي ومحاضراتي', `${u.subjects.length} مواد · شرح وأسئلة وامتحان في كل مرحلة`, "document.getElementById('subjects').scrollIntoView({behavior:'smooth'})"],
    ['📝', 'امتحن — الشامل', `خلصت ${Math.min(me.progress.length, EXAM_REQUIRED_LECTURES)} من ${EXAM_REQUIRED_LECTURES} محاضرات · 111 رابح`, "go('exam')"],
    ['🪙', 'كنز النقاط', `نقاطك ⭐ ${u.points} من ${TREASURE_COST} — افتح الكنز واكسب`, "go('treasure')"],
    ['🎁', 'الصندوق السحري', `دعوات مكتملة ${me.referrals.qualified} من ${me.referrals.needed} · باقة مجانًا`, "document.getElementById('magic').scrollIntoView({behavior:'smooth'})"],
    ['💎', 'الباقات', 'العادية 30 · المميزة 55 · الجامدة أوي 155 جنيه', "go('packages')"],
    ['🏆', 'المسابقة والترتيب', 'نافس صحابك بالنقاط وشوف مركزك', "go('competition')"],
    ['🤖', 'المساعد الذكي', 'اسأله عن أي درس أو عن المنصة', "go('assistant')"],
    ['💬', 'خدمة العملاء', 'كلّمنا لو وقفت معاك أي حاجة', "go('support')"],
    ['🔔', 'الإشعارات', me.unread ? `عندك ${me.unread} إشعار جديد` : 'كل جديد هيوصلك هنا', "go('notifications')"],
  ];
  return `
  <section class="hero-explain anim">
    <div class="hero-badge">💡</div>
    <h1>أهلًا، ${esc(u.name.split(' ')[0])} 👋</h1>
    <p class="hero-slogan">فهمها سهلة — شرح بسيط وامتحان يطمنك</p>
    <p>${gradeName(u.grade)}${u.track ? ' — ' + esc(trackName(u.grade, u.track)) : ''}${u.specialization ? ' · تخصص: ' + esc(u.specialization) : ''} · باقتك: <b>${esc(pkgName)}</b></p>
    <div class="steps">
      <div><span>1️⃣</span><b>اتعلم</b><small>شرح كل درس ببساطة</small></div>
      <div><span>2️⃣</span><b>اتدرب وامتحن</b><small>أسئلة بمستويات وتصحيح فوري</small></div>
      <div><span>3️⃣</span><b>اكسب</b><small>نقاط وكنز وجوائز حقيقية</small></div>
    </div>
  </section>
  <section class="points-treasure anim" style="animation-delay:60ms">
    <div style="flex:1"><h3>⭐ نقاطك: ${u.points} نقطة</h3>
      <p class="small">كل محاضرة تخلصها بـ10 نقاط. اجمع ${TREASURE_COST} وافتح الكنز واكسب من 5 لـ50 نقطة 🪙 · مراحل منجزة: 🔥 ${me.progress.length}</p>
      <div class="progressbar slim gold"><i style="width:${Math.min(100, u.points / TREASURE_COST * 100)}%"></i></div></div>
    <button class="btn gold" onclick="go('treasure')">${u.points >= TREASURE_COST ? 'افتح الكنز 🪙' : 'شوف الكنز'}</button>
  </section>
  ${next ? `<section class="continue-card anim" style="animation-delay:120ms">
    <div class="continue-text"><small>كمّل من حيث وقفت</small>
      <h2>${esc(next.s)} — المرحلة ${next.st}</h2>
      <div class="progressbar"><i style="width:${pct}%"></i></div>
      <small>أنجزت ${me.progress.length} من ${totalStages} مرحلة (${pct}٪) · المفتوح لك ${Math.max(1, me.unlockedStages)} مراحل في كل مادة</small>
      <button class="btn white" onclick="openStage(${jsq(next.s)},${next.st})">أكمل الآن ▶</button></div>
    <div class="continue-art">📚<span class="play">▶</span></div>
  </section>` : ''}
  <div class="section-head"><h2>أقسام المنصة</h2><span class="small">دوس على أي قسم</span></div>
  <section class="section-cards">
    ${sections.map(([icon, title, desc, act], i) => `<button class="sec-card anim" style="animation-delay:${i * 60}ms" onclick="${act}">
      <span class="sec-icon">${icon}</span><b>${title}</b><small>${desc}</small></button>`).join('')}
  </section>
  <div class="section-head" id="subjects"><h2>موادك الدراسية</h2><span class="small">${u.subjects.length} مواد</span></div>
  <section class="subjects-grid">
    ${u.subjects.map((s, i) => {
      const [icon, bg] = subjectMeta(s);
      const done = me.progress.filter(p => p.subject === s).length;
      return `<article class="subject-card anim" style="animation-delay:${i * 70}ms">
        <div class="subject-icon" style="background:${bg}">${icon}</div>
        <h3>${esc(s)}</h3><p class="small">${done} من ${catalog.stagesPerSubject} مراحل منجزة</p>
        <div class="progressbar slim"><i style="width:${done / catalog.stagesPerSubject * 100}%"></i></div>
        <button class="btn" onclick="openSubject(${jsq(s)})">ابدأ الآن ←</button></article>`;
    }).join('')}
  </section>
  <section class="magic-banner anim" id="magic">
    <div class="magic-art">🎁</div>
    <div style="flex:1"><h3>الصندوق السحري</h3>
      <p>ادعُ 5 صحابك بكودك <b dir="ltr">${esc(u.inviteCode)}</b> يكملوا أول محاضرة، واكسب باقة مجانًا (60٪ عادية / 40٪ مميزة).</p>
      <p class="small">دعوات مكتملة: <b>${me.referrals.qualified} من ${me.referrals.needed}</b></p></div>
    ${me.referrals.claim ? `<span class="badge">طلبك: ${esc(me.referrals.claim.prize)} — ${esc(me.referrals.claim.status)}</span>`
      : `<button class="btn white" ${me.referrals.qualified < 5 ? 'disabled' : ''} onclick="claimMagic()">افتح الآن 🎁</button>`}
  </section>
  <div class="card center"><button class="btn ghost" onclick="logout()">تسجيل الخروج</button></div>`;
}
function openSubject(s) { currentSubject = s; view = 'subject'; renderShell(); window.scrollTo(0, 0); }
function subjectHtml() {
  const s = currentSubject || me.user.subjects[0];
  const [icon, bg] = subjectMeta(s);
  const doneSet = new Set(me.progress.map(p => p.subject + ':' + p.stage));
  return `<button class="linkbtn" onclick="go('home')">→ رجوع للرئيسية</button>
  <section class="continue-card anim"><div class="continue-text"><small>مادة</small><h2>${esc(s)}</h2>
    <small>${catalog.stagesPerSubject} مراحل — شرح وأسئلة وامتحان في كل مرحلة</small></div>
    <div class="continue-art" style="background:${bg}">${icon}</div></section>
  <section class="card anim">
    ${Array.from({ length: catalog.stagesPerSubject }, (_, k) => k + 1).map(stage => {
      const open = stage <= Math.max(1, me.unlockedStages), done = doneSet.has(s + ':' + stage);
      return `<div class="stage ${open ? '' : 'lock'}"><span class="stage-num">${done ? '✅' : stage}</span>
        <span style="flex:1"><b>المرحلة ${stage}</b><br><small class="small">${done ? 'منجزة — تقدر تراجعها' : open ? 'شرح + أسئلة بتصحيح فوري' : 'مقفولة — فعّل باقة تفتحها'}</small></span>
        ${open ? `<button class="btn alt" onclick="openStage(${jsq(s)},${stage})">${done ? 'راجع' : 'ابدأ'} ▶</button>`
               : `<button class="btn ghost" onclick="go('packages')">🔒 افتح بباقة</button>`}</div>`;
    }).join('')}
  </section>`;
}
const QUESTION_BANK = {
  'الرياضيات': [['٢ + ٣ × ٤ = ؟', ['١٤', '٢٠', '٩'], 0], ['جذر ٤٩ = ؟', ['٦', '٧', '٨'], 1], ['٥٠٪ من ٢٠٠ = ؟', ['٥٠', '١٠٠', '١٥٠'], 1]],
  'الإحصاء': [['متوسط ٢ و٤ و٦ = ؟', ['٣', '٤', '٥'], 1], ['الوسيط لـ ١،٣،٥ هو؟', ['١', '٣', '٥'], 1], ['المنوال هو القيمة؟', ['الأكبر', 'الأصغر', 'الأكثر تكرارًا'], 2]],
  'الفيزياء': [['وحدة القوة؟', ['نيوتن', 'جول', 'واط'], 0], ['سرعة الضوء تقريبًا؟', ['٣٠٠ ألف كم/ث', '٣٠٠ كم/ث', '٣٠ كم/ث'], 0], ['الطاقة = القدرة × ؟', ['المسافة', 'الزمن', 'الكتلة'], 1]],
  'الكيمياء': [['رمز الماء؟', ['CO2', 'H2O', 'O2'], 1], ['عدد بروتونات الهيدروجين؟', ['١', '٢', '٨'], 0], ['الرقم الهيدروجيني للمحلول المتعادل؟', ['٠', '٧', '١٤'], 1]],
  'الأحياء': [['وحدة بناء الكائن الحي؟', ['الخلية', 'النسيج', 'العضو'], 0], ['مكان البناء الضوئي؟', ['الميتوكوندريا', 'البلاستيدة الخضراء', 'النواة'], 1], ['الحمض النووي يختصر؟', ['RNA', 'DNA', 'ATP'], 1]],
  'اللغة العربية': [['فاعل في «كتب الطالبُ الدرسَ»؟', ['كتب', 'الطالب', 'الدرس'], 1], ['جمع «كتاب»؟', ['كتب', 'كاتبون', 'مكتبات'], 0], ['ضد «سعيد»؟', ['فرحان', 'حزين', 'نشيط'], 1]],
  'اللغة الأجنبية الأولى': [['Past of "go"?', ['goed', 'went', 'gone to'], 1], ['She ___ to school daily.', ['go', 'goes', 'going'], 1], ['Opposite of "big"?', ['small', 'tall', 'wide'], 0]],
  'التاريخ': [['قامت ثورة ١٩١٩ بقيادة؟', ['سعد زغلول', 'أحمد عرابي', 'مصطفى كامل'], 0], ['حفر قناة السويس اكتمل سنة؟', ['١٨٦٩', '١٩٥٦', '١٨٨٢'], 0], ['أول رئيس لمصر بعد ثورة ١٩٥٢؟', ['جمال عبد الناصر', 'محمد نجيب', 'أنور السادات'], 1]],
  'التاريخ المصري': [['قامت ثورة ١٩١٩ بقيادة؟', ['سعد زغلول', 'أحمد عرابي', 'مصطفى كامل'], 0], ['حفر قناة السويس اكتمل سنة؟', ['١٨٦٩', '١٩٥٦', '١٨٨٢'], 0], ['أول رئيس لمصر بعد ثورة ١٩٥٢؟', ['جمال عبد الناصر', 'محمد نجيب', 'أنور السادات'], 1]],
  'الجغرافيا': [['أطول أنهار العالم؟', ['الأمازون', 'النيل', 'المسيسيبي'], 1], ['عاصمة مصر؟', ['الإسكندرية', 'القاهرة', 'الجيزة'], 1], ['أكبر قارات العالم؟', ['أفريقيا', 'آسيا', 'أوروبا'], 1]],
  'البرمجة والذكاء الاصطناعي': [['لغة برمجة مشهورة للذكاء الاصطناعي؟', ['بايثون', 'HTML', 'CSS'], 0], ['المتغير يستخدم في؟', ['تخزين قيمة', 'حذف البرنامج', 'إيقاف الجهاز'], 0], ['الذكاء الاصطناعي يعتمد أساسًا على؟', ['البيانات', 'الصدفة', 'الحظ'], 0]],
  'المحاسبة': [['الأصول = الخصوم + ؟', ['المصروفات', 'حقوق الملكية', 'الإيرادات'], 1], ['قيد الشراء نقدًا يجعل حساب المشتريات؟', ['مدينًا', 'دائنًا', 'صفرًا'], 0], ['الميزانية توضح؟', ['المركز المالي', 'الأرباح فقط', 'المبيعات فقط'], 0]],
  'إدارة الأعمال': [['أول وظائف الإدارة؟', ['التخطيط', 'الرقابة', 'التوجيه'], 0], ['التسويق يهتم بـ؟', ['احتياجات العميل', 'المخزون فقط', 'الضرائب فقط'], 0], ['الهيكل التنظيمي يوضح؟', ['العلاقات والمسؤوليات', 'الأسعار', 'الأرباح'], 0]],
  'علم النفس': [['مؤسس التحليل النفسي؟', ['فرويد', 'بافلوف', 'واطسون'], 0], ['التعلم بالملاحظة عند؟', ['باندورا', 'فرويد', 'يونج'], 0], ['الدافعية تعني؟', ['محرك السلوك', 'النسيان', 'الانتباه فقط'], 0]],
};
const questionsFor = s => QUESTION_BANK[s] || [
  ['أفضل طريقة تبدأ بيها مذاكرة درس جديد؟', ['قراءة العناوين والأهداف أولًا', 'حفظ آخر صفحة', 'تخطي الدرس'], 0],
  ['بعد الشرح، تثبيت المعلومة بيكون بـ؟', ['حل أسئلة', 'النوم فورًا', 'تغيير المادة'], 0],
  ['لو وقفت في سؤال، تعمل إيه؟', ['ترجع للشرح وتجرب تاني', 'تسيبه خالص', 'تخمن وخلاص'], 0],
];
function openStage(s, stage) { currentSubject = s; currentStage = stage; view = 'stage'; renderShell(); window.scrollTo(0, 0); }
function stageHtml() {
  const s = currentSubject, stage = currentStage;
  const qs = questionsFor(s);
  return `<button class="linkbtn" onclick="openSubject(${jsq(s)})">→ رجوع لمراحل ${esc(s)}</button>
  <section class="continue-card anim"><div class="continue-text"><small>${esc(s)}</small>
    <h2>المرحلة ${stage} — شرح وأسئلة</h2>
    <small>اقرأ الشرح، وبعدين جاوب الأسئلة وتصحيحها فوري. جاوب صح على سؤالين على الأقل وكمّل المرحلة وخد ١٠ نقاط.</small></div>
    <div class="continue-art">🎬<span class="play">▶</span></div></section>
  <section class="card anim"><h3 style="margin-top:0">📖 الشرح</h3>
    <p>شرح المرحلة ${stage} من ${esc(s)} بيتبني دلوقتي درس درس، والمذكرة وفيديو الشرح هيظهروا هنا أول ما يجهزوا. لحد ما يجهزوا، جرّب أسئلة التثبيت دي على أساسيات المادة.</p></section>
  <form class="card anim" id="quizForm"><h3 style="margin-top:0">📝 أسئلة بتصحيح فوري</h3>
    ${qs.map(([q, opts], qi) => `<div class="quiz-q"><b>${qi + 1}. ${esc(q)}</b>
      ${opts.map((o, oi) => `<label class="quiz-opt"><input type="radio" name="q${qi}" value="${oi}"> ${esc(o)}</label>`).join('')}
      <p class="small quiz-feedback" id="fb${qi}"></p></div>`).join('')}
    <button class="btn big" style="width:100%">صحّح إجاباتي ✅</button>
    <div id="quizResult"></div></form>`;
}
document.addEventListener('submit', async e => {
  if (e.target.id !== 'quizForm') return;
  e.preventDefault();
  const qs = questionsFor(currentSubject);
  const fd = new FormData(e.target);
  let score = 0;
  qs.forEach(([, opts, correct], qi) => {
    const picked = fd.get('q' + qi);
    const fb = document.getElementById('fb' + qi);
    if (picked !== null && Number(picked) === correct) { score++; fb.textContent = '✅ إجابة صح'; fb.className = 'small quiz-feedback ok'; }
    else { fb.textContent = `❌ الصح: ${opts[correct]}`; fb.className = 'small quiz-feedback bad'; }
  });
  const box = document.getElementById('quizResult');
  if (score >= 2) {
    box.innerHTML = `<p class="badge">جبت ${score} من ${qs.length} 🎉</p>
      <button type="button" class="btn big" style="width:100%;margin-top:10px" onclick="completeStage(${jsq(currentSubject)},${currentStage})">كمّلت المرحلة — خد نقاطك ⭐</button>`;
  } else {
    box.innerHTML = `<p class="badge warn">جبت ${score} من ${qs.length} — راجع الشرح وحاول تاني، انت قدها 💪</p>`;
  }
});
async function completeStage(subject, stage) {
  try {
    const r = await api('/api/progress/complete', { method: 'POST', body: JSON.stringify({ subject, stage }) });
    toast(`أحسنت! نقاطك بقت ${r.points} ⭐`);
    me = await api('/api/me'); openSubject(subject);
  } catch (e) { toast(e.message); }
}
async function claimMagic() {
  try { const r = await api('/api/magic-box/claim', { method: 'POST', body: '{}' }); toast(r.message); me = await api('/api/me'); renderShell(); }
  catch (e) { toast(e.message); }
}
async function renderCompetition() {
  const d = await api('/api/competitions');
  document.getElementById('page').innerHTML = `
  <section class="continue-card anim"><div class="continue-text"><small>امتحانات ومسابقة</small>
    <h2>🏆 المسابقة الأسبوعية</h2><small>كل مرحلة تكملها تزود نقاطك وترتيبك.</small></div>
    <div class="continue-art">🏆</div></section>
  <div class="card anim"><h3 style="margin-top:0">المسابقات الشغالة</h3>
    ${d.competitions.length ? d.competitions.map(c => `<p><b>${esc(c.title)}</b>${c.prize ? ' — الجائزة: ' + esc(c.prize) : ''}</p>`).join('') : '<p class="small">لسه مفيش مسابقة شغالة، تابع الإشعارات.</p>'}
    <h4>الترتيب بالنقاط</h4>
    ${d.leaderboard.length ? d.leaderboard.map((s, i) => `<div class="stage"><span class="stage-num">${i + 1}</span><span style="flex:1">${esc(s.name)}</span><b>⭐ ${s.points}</b></div>`).join('') : '<p class="small">لسه مفيش نقاط — كمّل أول مرحلة وابقى الأول.</p>'}
    <button class="btn" onclick="go('home')">روح كمّل مرحلة ▶</button></div>`;
}

// ===== امتحن: الامتحان الشامل =====
let examState = null;
function examPrizesHtml() {
  return `<div class="prizes">
    <div class="prize gold-prize"><span>🥇</span><b>المركز الأول</b><small>الباقة الجامدة أوي مجانًا</small></div>
    <div class="prize"><span>🥈</span><b>المراكز 2 – 11</b><small>10 رابحين: الباقة المميزة مجانًا</small></div>
    <div class="prize"><span>🥉</span><b>المراكز 12 – 111</b><small>100 رابح: الباقة العادية مجانًا</small></div>
  </div><p class="small center">عدد الرابحين 111 — الجوائز بتتوزع من الإدارة بعد قفل الامتحان.</p>`;
}
async function renderExam() {
  const d = await api('/api/exam');
  const done = Math.min(d.completed, d.required);
  let action = '';
  if (d.myAttempt) {
    action = `<div class="card center"><h3>نتيجتك في الامتحان الشامل 🎉</h3>
      <div class="price">${d.myAttempt.score} / ${d.myAttempt.total}</div>
      <p>مركزك الحالي: <b>${d.myAttempt.rank || '—'}</b>${d.myAttempt.prizePackage ? ` — جائزتك: الباقة ${esc(PACKAGES[d.myAttempt.prizePackage]?.name || d.myAttempt.prizePackage)} ${d.myAttempt.prizeDistributed ? 'اتفعّلت ✅' : '(هتتفعّل مع توزيع الجوائز)'}` : ''}</p>
      <p class="small">المحاولة مرة واحدة بس، والترتيب بيتحرك مع دخول طلاب جداد لحد توزيع الجوائز.</p></div>`;
  } else if (d.eligible) {
    action = `<div class="card center"><h3>انت جاهز للامتحان الشامل ✅</h3>
      <p class="small">أسئلة من كل موادك، بوقت محدد وتصحيح فوري. المحاولة مرة واحدة بس، فخش وانت مركز.</p>
      <button class="btn big" onclick="startExam()">ابدأ الامتحان الشامل 📝</button></div>`;
  } else {
    action = `<div class="card center"><h3>🔒 الامتحان الشامل لسه مقفول</h3>
      <p>الشرط: تخلص <b>${d.required} محاضرات</b> الأول (4 محاضرات كل شهر × شهرين).</p>
      <p class="small">فاضلك ${d.required - d.completed} محاضرة وتفتح الامتحان.</p>
      <button class="btn" onclick="go('home')">روح كمّل محاضراتك ▶</button></div>`;
  }
  document.getElementById('page').innerHTML = `
  <section class="continue-card anim"><div class="continue-text"><small>امتحن</small>
    <h2>📝 الامتحان الشامل</h2>
    <small>خلصت ${done} من ${d.required} محاضرات</small>
    <div class="progressbar"><i style="width:${done / d.required * 100}%"></i></div>
    <small>${d.eligible ? 'الامتحان مفتوح لك ✅' : 'كمّل محاضراتك عشان يفتح لك'}</small></div>
    <div class="continue-art">🏆</div></section>
  <section class="card anim"><h3 style="margin-top:0">🎁 جوائز الامتحان الشامل</h3>${examPrizesHtml()}</section>
  <div id="examArea">${action}</div>
  <section class="card anim"><h3 style="margin-top:0">🏆 ترتيب الامتحان الشامل</h3>
    ${d.leaderboard.length ? d.leaderboard.map(a => `<div class="stage">
      <span class="stage-num">${a.rank}</span>
      <span style="flex:1"><b>${esc(a.name)}</b><br><small class="small">${a.prize ? 'جائزته: الباقة ' + esc(PACKAGES[a.prize]?.name || a.prize) + ' مجانًا' : ''}</small></span>
      <b>${a.score} / ${a.total}</b></div>`).join('')
      : '<p class="small">لسه محدش امتحن — كن أول واحد في الترتيب.</p>'}
  </section>`;
}
function startExam() {
  const qs = [];
  for (const subject of me.user.subjects)
    for (const [q, opts, correct] of questionsFor(subject)) qs.push({ subject, q, opts, correct });
  const limitSec = qs.length * 60;
  examState = { qs, startedAt: Date.now(), limitSec, timer: null, submitted: false };
  document.getElementById('examArea').innerHTML = `
  <form class="card anim" id="examForm">
    <div class="exam-head"><h3 style="margin:0">الامتحان الشامل — ${qs.length} سؤال</h3>
      <span class="badge warn" id="examTimer">⏱ ${Math.floor(limitSec / 60)}:00</span></div>
    <p class="small">جاوب على كل الأسئلة وبعدين دوس سلّم. لو الوقت خلص، الامتحان هيتسلم لوحده.</p>
    ${qs.map((item, qi) => `<div class="quiz-q"><b>${qi + 1}. [${esc(item.subject)}] ${esc(item.q)}</b>
      ${item.opts.map((o, oi) => `<label class="quiz-opt"><input type="radio" name="eq${qi}" value="${oi}"> ${esc(o)}</label>`).join('')}
    </div>`).join('')}
    <button class="btn big" style="width:100%">سلّم الامتحان ✅</button>
  </form>`;
  document.getElementById('examForm').onsubmit = e => { e.preventDefault(); submitExam(); };
  examState.timer = setInterval(() => {
    const left = limitSec - Math.floor((Date.now() - examState.startedAt) / 1000);
    const el = document.getElementById('examTimer');
    if (!el) { clearInterval(examState.timer); return; }
    el.textContent = `⏱ ${Math.max(0, Math.floor(left / 60))}:${String(Math.max(0, left % 60)).padStart(2, '0')}`;
    if (left <= 0) submitExam();
  }, 500);
  document.getElementById('examArea').scrollIntoView({ behavior: 'smooth' });
}
async function submitExam() {
  if (!examState || examState.submitted) return;
  examState.submitted = true;
  clearInterval(examState.timer);
  const form = document.getElementById('examForm');
  const fd = form ? new FormData(form) : new FormData();
  let score = 0;
  examState.qs.forEach((item, qi) => {
    if (fd.get('eq' + qi) !== null && Number(fd.get('eq' + qi)) === item.correct) score++;
  });
  const duration = Math.floor((Date.now() - examState.startedAt) / 1000);
  const total = examState.qs.length;
  try {
    const r = await api('/api/exam/submit', { method: 'POST',
      body: JSON.stringify({ score, total, duration }) });
    toast(`جبت ${r.score} من ${r.total} — مركزك ${r.rank} 🏆`);
    examState = null;
    me = await api('/api/me');
    renderExam();
  } catch (e) { examState.submitted = false; toast(e.message); }
}
// ===== كنز النقاط =====
async function renderTreasure() {
  me = await api('/api/me');
  const pts = me.user.points;
  document.getElementById('page').innerHTML = `
  <section class="continue-card treasure-hero anim"><div class="continue-text"><small>كنز النقاط</small>
    <h2>🪙 افتح الكنز واكسب نقاط</h2>
    <small>رصيدك: ⭐ ${pts} نقطة — فتح الكنز بيكلف ${TREASURE_COST} نقطة ويرجع لك من 5 لـ50 نقطة.</small>
    <div class="progressbar"><i style="width:${Math.min(100, pts / TREASURE_COST * 100)}%"></i></div>
    <small>${pts >= TREASURE_COST ? 'تقدر تفتح الكنز دلوقتي ✅' : `فاضلك ${TREASURE_COST - pts} نقطة — كل محاضرة تخلصها بـ10 نقاط`}</small></div>
    <div class="continue-art" id="treasureArt">🪙</div></section>
  <section class="card center anim">
    <div class="treasure-chest" id="treasureChest">🧰</div>
    <div id="treasureResult">${pts >= TREASURE_COST
      ? '<p>الكنز مستنيك! دوس افتح وجرّب حظك.</p>'
      : `<p class="small">اجمع ${TREASURE_COST} نقطة الأول من إكمال المحاضرات.</p>`}</div>
    <button class="btn big gold" id="treasureBtn" ${pts < TREASURE_COST ? 'disabled' : ''}
      onclick="openTreasure()">افتح الكنز بـ${TREASURE_COST} نقطة 🪙</button>
    <button class="btn ghost" onclick="go('home')">كمّل محاضرات واجمع نقاط ▶</button>
  </section>
  <section class="card anim"><h3 style="margin-top:0">🎲 احتمالات الكنز</h3>
    ${TREASURE_TABLE.map(([points, pct]) => `<div class="stage">
      <span class="stage-num">⭐</span><span style="flex:1"><b>${points} نقطة</b></span>
      <span class="badge">${pct}٪</span></div>`).join('')}
    <p class="small">النتيجة عشوائية وبتتحسب في السيرفر، وكل فتحة بتتسجل في حسابك.</p>
  </section>`;
}
async function openTreasure() {
  const btn = document.getElementById('treasureBtn');
  const chest = document.getElementById('treasureChest');
  const box = document.getElementById('treasureResult');
  if (btn) btn.disabled = true;
  if (chest) chest.classList.add('shaking');
  if (box) box.innerHTML = '<p>الكنز بيفتح… 🪙✨</p>';
  try {
    const r = await api('/api/treasure/open', { method: 'POST', body: '{}' });
    await new Promise(res => setTimeout(res, 1100));
    if (chest) { chest.classList.remove('shaking'); chest.textContent = '🎉'; }
    if (box) box.innerHTML = `<div class="price">+${r.reward} نقطة ⭐</div>
      <p>مبروك! رصيدك بقى <b>${r.balance} نقطة</b>.</p>`;
    toast(`كسبت ${r.reward} نقطة من الكنز 🪙`);
    me = await api('/api/me');
    setTimeout(() => { if (view === 'treasure') renderTreasure(); }, 2600);
  } catch (e) {
    if (chest) chest.classList.remove('shaking');
    if (btn) btn.disabled = false;
    toast(e.message);
  }
}
async function distributeExamPrizes() {
  if (!confirm('توزيع جوائز الامتحان الشامل على أول 111 وتفعيل باقاتهم؟ التوزيع بيحصل مرة واحدة بس ومينفعش يتعاد.')) return;
  try {
    const r = await api('/api/admin/exam-prizes', { method: 'POST', body: '{}' });
    toast(r.alreadyDistributed ? 'جوائز الامتحان اتوزعت قبل كده' : `اتوزعت الجوائز على ${r.distributed} رابح 🏆`);
    renderAdmin();
  } catch (e) { toast(e.message); }
}
async function renderPackages() {
  const mine = await api('/api/recharge');
  document.getElementById('page').innerHTML = `
  <section class="continue-card anim"><div class="continue-text"><small>الباقات والشحن</small>
    <h2>🎁 اختار باقتك</h2><small>حوّل من أي محفظة على الرقم <b dir="ltr">${esc(mine.paymentWalletNumber)}</b> وبعدين ارفع سكرين شوت التحويل هنا.</small></div>
    <div class="continue-art">🎁</div></section>
  <div class="packages-teaser">${catalog.packages.map((p, i) => `<article class="card subject anim" style="animation-delay:${i * 60}ms">
    <h3>${esc(p.name)}</h3><div class="price">${p.price} <small>جنيه</small></div>
    <p class="small">${p.stages ? `تفتح أول ${p.stages} مراحل` : 'تفتح كل المراحل'} في كل مواد صفك</p>
    <button class="btn alt" onclick="pickPackage('${p.code}')">اخترها</button></article>`).join('')}</div>
  <form class="card anim" id="rechargeForm"><h3 style="margin-top:0">طلب شحن باقة</h3>
    <div class="field"><label>الباقة</label><select name="packageCode" id="packageSel">${catalog.packages.map(p => `<option value="${p.code}">${esc(p.name)} — ${p.price} جنيه</option>`).join('')}</select></div>
    <div class="field"><label>رقم المحفظة اللي حوّلت منه</label><input name="senderPhone" inputmode="tel" placeholder="01xxxxxxxxx" required></div>
    <div class="field"><label>سكرين شوت التحويل (صورة لحد 5 ميجا)</label><input name="screenshot" type="file" accept="image/png,image/jpeg,image/webp" required></div>
    <button class="btn big" style="width:100%">ابعت الطلب للإدارة</button></form>
  <div class="card anim"><h3 style="margin-top:0">طلباتي</h3>
    ${mine.requests.length ? mine.requests.map(r => `<div class="stage"><span style="flex:1">${esc(catalog.packages.find(p => p.code === r.package_code)?.name || r.package_code)} — ${r.amount} جنيه</span>
      <span class="badge ${r.status === 'pending' ? 'warn' : r.status === 'rejected' ? 'bad' : ''}">${{pending:'مستني مراجعة',approved:'اتفعّلت ✅',rejected:'اترفض'}[r.status] || esc(r.status)}</span></div>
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
function pickPackage(code) {
  const sel = document.getElementById('packageSel');
  if (sel) { sel.value = code; sel.scrollIntoView({ behavior: 'smooth', block: 'center' }); toast('تمام، كمّل بيانات الشحن تحت 👇'); }
}
async function renderNotifications() {
  const d = await api('/api/notifications');
  document.getElementById('page').innerHTML = `
  <section class="continue-card anim"><div class="continue-text"><small>إشعاراتك</small>
    <h2>🔔 كل جديد عندك</h2><small>محاضرات وباقات ومسابقات وتذكيرات وردود خدمة العملاء</small></div>
    <div class="continue-art">🔔</div></section>
  <div class="card anim"><div class="row"><span class="spacer"></span><button class="btn alt" onclick="readAll()">علّم الكل كمقروء</button></div>
  ${d.notifications.length ? d.notifications.map(n => `<div class="notif ${n.is_read ? '' : 'unread'}"><b>${esc(n.title)}</b>
    <div>${esc(n.body)}</div><div class="small">${esc(String(n.created_at || '').slice(0, 16).replace('T', ' '))}</div></div>`).join('') : '<p class="small">مفيش إشعارات لسه.</p>'}</div>`;
}
async function readAll() {
  try { await api('/api/notifications/read', { method: 'POST', body: JSON.stringify({ all: true }) }); me.unread = 0; renderShell(); }
  catch (e) { toast(e.message); }
}
async function logout() {
  try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch {}
  me = null; view = 'home'; render();
}

// ===== مكوّن شات واتساب (المساعد وخدمة العملاء ورد الإدارة) =====
function chatTime(ts) {
  let d = new Date();
  if (ts) { const iso = String(ts).replace(' ', 'T'); d = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : iso + 'Z'); if (isNaN(d)) d = new Date(); }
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
    ['مسابقات', s.competitions], ['صندوق سحري مستني', s.magicPending], ['مراحل مكتملة', s.progressDone],
    ['محاولات الامتحان الشامل', s.examAttempts ?? 0], ['فتحات الكنز', s.treasureOpens ?? 0]];
  document.getElementById('page').innerHTML = `
  <div class="hero"><h1>لوحة الإدارة 🛠️</h1><p>كل إحصائيات وطلبات فهمها سهلة في مكان واحد</p></div>
  <div class="grid">${statCards.map(([k, v], i) => `<div class="card subject" style="animation-delay:${i * 40}ms"><div class="small">${k}</div><div class="price">${v}</div></div>`).join('')}</div>
  <div class="card"><h3 style="margin-top:0">إعدادات الدفع والجائزة</h3>
    <form id="settingsForm"><div class="field"><label>رقم محفظة الدفع</label><input name="paymentWalletNumber" value="${esc(statsD.settings.paymentWalletNumber)}"></div>
    <div class="field"><label>جائزة المسابقة الأسبوعية</label><input name="competitionPrize" value="${esc(statsD.settings.competitionPrize)}" placeholder="مثال: باقة مميزة مجانًا"></div>
    <button class="btn">احفظ الإعدادات</button></form></div>
  <div class="card"><h3 style="margin-top:0">🏆 جوائز الامتحان الشامل (امتحن)</h3>
    <p class="small">111 رابح: الأول الجامدة أوي، مراكز 2–11 المميزة، مراكز 12–111 العادية — كلها مجانًا وبتتفعّل على حساباتهم مع إشعار. التوزيع مرة واحدة بس.</p>
    <button class="btn" onclick="distributeExamPrizes()">وزّع جوائز الامتحان الشامل</button></div>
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
  <div class="card" id="sendMsgCard"><h3 style="margin-top:0">✉️ ابعت رسالة لطالب معين</h3>
    <div class="field"><label>دوّر بالاسم أو البريد أو الرقم</label>
      <input id="userSearch" placeholder="اكتب جزء من الاسم..." oninput="filterAdminUsers()"></div>
    <form id="sendMsgForm">
      <div class="field"><label>الطالب</label><select name="userId" id="sendMsgUser" required>
        ${usersD.users.map(u => `<option value="${esc(u.id)}" data-search="${esc((u.name + ' ' + u.email + ' ' + u.phone).toLowerCase())}">${esc(u.name)} — ${esc(u.email)}</option>`).join('')}
      </select></div>
      <div class="field"><label>الرسالة</label><textarea name="body" rows="3" required placeholder="اكتب رسالتك للطالب..."></textarea></div>
      <button class="btn">ابعت الرسالة 💬</button>
      <p class="small">الرسالة هتوصله في خدمة العملاء ومعاها إشعار.</p></form></div>
  <div class="card"><h3 style="margin-top:0">خدمة العملاء</h3>
    ${supportD.threads.length ? supportD.threads.map(t => `<div class="stage"><span style="flex:1"><b>${esc(t.name)}</b><br><span class="small">${esc(t.last_body || '')}</span></span>
      ${t.unread ? `<span class="badge warn">${t.unread} جديد</span>` : ''}<button class="btn alt" onclick="renderChat('support',${jsq(t.user_id)})">افتح الشات</button></div>`).join('') : '<p class="small">مفيش رسائل دعم لسه.</p>'}</div>
  <div class="card"><h3 style="margin-top:0">إضافة محاضرة / مسابقة / تذكير</h3>
    <form id="lessonForm"><div class="row">
      <div class="field" style="flex:1"><label>الصف</label><select name="grade"><option value="1">أولى</option><option value="2">تانية</option><option value="3">تالتة</option></select></div>
      <div class="field" style="flex:2"><label>المادة</label><input name="subject" required></div>
      <div class="field" style="flex:1"><label>المرحلة</label><input name="stage" type="number" min="1" max="8" value="1"></div></div>
      <div class="field"><label>عنوان المحاضرة</label><input name="title" required></div>
      <button class="btn">انشر المحاضرة وابعت إشعار</button></form>
    <form id="compForm" style="margin-top:14px"><div class="field"><label>مسابقة جديدة</label><input name="title" placeholder="مسابقة الأسبوع" required></div>
      <button class="btn alt">انشر المسابقة وابعت إشعار</button></form>
    <form id="remindForm" style="margin-top:14px"><div class="field"><label>📣 إشعار لكل الطلاب (برودكاست)</label><input name="body" placeholder="مثال: امتحان شامل بكرة" required></div>
      <button class="btn alt">ابعت التذكير</button></form></div>
  <div class="card" style="overflow-x:auto"><h3 style="margin-top:0">المستخدمون</h3>
    <table><tr><th>الاسم</th><th>البريد / الرقم</th><th>الصف</th><th>الباقة</th><th>نقاط</th><th>الحالة</th><th>إجراءات</th></tr>
    ${usersD.users.map(u => `<tr><td><b>${esc(u.name)}</b>${u.role === 'admin' ? ' 👑' : ''}</td>
      <td>${esc(u.email)}<br><span class="small">${esc(u.phone)}</span></td><td>${gradeName(u.grade)}${u.track ? '<br><span class="small">' + esc(trackName(u.grade, u.track)) + '</span>' : ''}${u.specialization ? '<br><span class="small">تخصص: ' + esc(u.specialization) + '</span>' : ''}</td>
      <td>${u.package_code ? esc(catalog.packages.find(p => p.code === u.package_code)?.name || u.package_code) : '—'}</td><td>${u.points}</td>
      <td>${u.banned ? '<span class="badge bad">محظور</span>' : (u.email_verified || u.whatsapp_verified) ? '<span class="badge">مؤكد</span>' : '<span class="badge warn">غير مؤكد</span>'}</td>
      <td><div class="row">
        ${u.banned ? `<button class="btn alt" onclick="adminUser(${jsq(u.id)},'unban')">فك الحظر</button>` : `<button class="btn danger" onclick="adminUser(${jsq(u.id)},'ban')">حظر</button>`}
        <select id="pkg-${u.id}"><option value="">بدون باقة</option>${catalog.packages.map(p => `<option value="${p.code}" ${u.package_code === p.code ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <button class="btn alt" onclick="grantPackage(${jsq(u.id)})">إعطاء/سحب</button>
        <button class="btn alt" onclick="messageUser(${jsq(u.id)})">✉️ رسالة</button></div></td></tr>`).join('')}
    </table></div>`;
  document.getElementById('sendMsgForm').onsubmit = async e => { e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    try { await api('/api/admin/send-message', { method: 'POST', body: JSON.stringify(b) }); toast('اتبعتت الرسالة ✅'); e.target.reset(); } catch (err) { toast(err.message); } };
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
function filterAdminUsers() {
  const q = document.getElementById('userSearch').value.trim().toLowerCase();
  const sel = document.getElementById('sendMsgUser');
  let first = null;
  for (const o of sel.options) { o.hidden = q && !o.dataset.search.includes(q); if (!o.hidden && !first) first = o; }
  if (first) sel.value = first.value;
}
function messageUser(id) {
  const sel = document.getElementById('sendMsgUser');
  if (sel) sel.value = id;
  document.getElementById('sendMsgCard')?.scrollIntoView({ behavior: 'smooth' });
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
