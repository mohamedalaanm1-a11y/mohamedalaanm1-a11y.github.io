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
const EXAM_REQUIRED_LECTURES = 8; // توافق رجعي مع الامتحان الشامل القديم
// ===== الامتحان الشهري: دورة 28 يوم، 4 نماذج × 15 سؤال لكل مادة مختارة =====
const CYCLE_DAYS = 28, MODELS_PER_SUBJECT = 4, QUESTIONS_PER_MODEL = 15;
const MONTH_TASKS_REQUIRED_TOTAL = 4; // مهام الشهر: 4 محاضرات على الأقل + محاضرة في كل مادة مختارة
function cycleInfo(nowMs = Date.now()) {
  const epochDays = Math.floor(nowMs / 864e5);
  const monthKey = Math.floor(epochDays / CYCLE_DAYS);
  const startDay = monthKey * CYCLE_DAYS;
  const dayInCycle = epochDays - startDay;
  return { monthKey, cycleDays: CYCLE_DAYS, dayInCycle: dayInCycle + 1,
    daysLeft: CYCLE_DAYS - dayInCycle,
    startsAt: new Date(startDay * 864e5).toISOString(),
    endsAt: new Date((startDay + CYCLE_DAYS) * 864e5).toISOString() };
}
// الامتحان بيقفل أول يوم في الدورة الجديدة: النماذج متاحة لدورة واحدة بس
function isCycleOpen(monthKey, nowMs = Date.now()) {
  return Number(monthKey) === cycleInfo(nowMs).monthKey;
}
function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
function seededRng(seedStr) {
  let a = hashSeed(seedStr);
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
// نماذج ثابتة لكل الطلاب: نفس البذرة (الدورة+المادة+رقم النموذج) = نفس الأسئلة
function modelQuestions(subject, model, monthKey) {
  const bank = questionsFor(subject);
  const rng = seededRng(monthKey + '|' + subject + '|' + model);
  const idx = bank.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const out = [];
  for (let k = 0; k < QUESTIONS_PER_MODEL; k++) {
    const [q, opts, correct, level] = bank[idx[k % bank.length]];
    out.push({ subject, q: k >= bank.length ? q + ' (تدريب إضافي)' : q,
      opts, correct, level: level || 'متوسط' });
  }
  return out;
}
// مهام الشهر: محاضرة منجزة على الأقل في كل مادة مختارة + 4 محاضرات إجمالًا
function monthTasks(progress, subjects) {
  const perSubject = subjects.map(subject => {
    const completed = new Set(progress.filter(x => x.subject === subject).map(x => x.stage)).size;
    return { subject, completed, met: completed >= 1 };
  });
  const total = perSubject.reduce((sum, x) => sum + x.completed, 0);
  const missing = perSubject.filter(x => !x.met).map(x => x.subject);
  return { perSubject, total, requiredTotal: MONTH_TASKS_REQUIRED_TOTAL, missing,
    eligible: subjects.length > 0 && total >= MONTH_TASKS_REQUIRED_TOTAL && missing.length === 0 };
}
// نقاط المحاضرة: كل محاضرة تخلصها لأول مرة تكسب نقاط عشوائية بالنسب دي
// [النقاط, الاحتمال %] — المجموع 100% (5=50% و50=3%). الصندوق السحري هو اللي بيجيب الباقات.
const LECTURE_POINTS_TABLE = [[5,50],[10,20],[15,12],[20,8],[25,4],[30,2],[40,1],[50,3]];
function rollLecturePoints(rand = Math.random()) {
  let acc = 0;
  for (const [points, pct] of LECTURE_POINTS_TABLE) { acc += pct; if (rand * 100 < acc) return points; }
  return LECTURE_POINTS_TABLE[LECTURE_POINTS_TABLE.length - 1][0];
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
function allSubjectsFor(grade, track, specialization) {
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
// المواد المختارة: الطالب يختار مواده (مثلًا يسيب الرياضيات) ودي بس اللي تظهر له،
// وسعر الباقة ما بيقلش. chosen فاضية/null = كل المواد (حسابات قديمة).
function subjectsFor(grade, track, specialization, chosen) {
  const all = allSubjectsFor(grade, track, specialization);
  if (!Array.isArray(chosen) || !chosen.length) return all;
  const picked = all.filter(s => chosen.includes(s));
  return picked.length ? picked : all;
}
const DB_KEY = 'fahmha_pages_db_v1';
function freshDb() {
  return { seq: 1, sessionUserId: null, users: [], notifications: [], recharge: [], support: [],
    assistant: [], progress: [], magic: [], lessons: [], competitions: [],
    examAttempts: [], treasureOpens: [], examPrizesDistributed: false,
    monthlyAttempts: [], monthlyPrizesDistributed: {},
    settings: { paymentWalletNumber: '01093428413', competitionPrize: '' } };
}
let DB;
try { DB = JSON.parse(localStorage.getItem(DB_KEY)) || freshDb(); } catch { DB = freshDb(); }
DB.examAttempts = DB.examAttempts || []; DB.treasureOpens = DB.treasureOpens || [];
DB.examPrizesDistributed = !!DB.examPrizesDistributed;
DB.monthlyAttempts = DB.monthlyAttempts || [];
DB.monthlyPrizesDistributed = DB.monthlyPrizesDistributed || {};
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
    specialization: u.specialization || null,
    chosenSubjects: u.chosen_subjects || null,
    allSubjects: allSubjectsFor(u.grade, u.track, u.specialization),
    subjects: subjectsFor(u.grade, u.track, u.specialization, u.chosen_subjects) };
}
function unlockedStages(u) {
  if (!u.package_code) return 0;
  if (u.package_until && new Date(u.package_until) < new Date()) return 0;
  const p = PACKAGES[u.package_code];
  return p ? (p.stages ?? 99) : 0;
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
  const first = (user.name || 'بطل').split(' ')[0];
  if (/(سلام|اهلا|أهلا|هاي|صباح|مساء)/.test(t)) return `أهلًا يا ${first} 👋 أنا مساعد فهمها سهلة، وبجاوب من المنهج بس 📚 اسألني عن أي درس في موادك، أو عن الباقات والشحن.`;
  if (/(باق|اشتراك|سعر|كام)/.test(t)) return 'الباقات على كل مواد صفك: العادية 30 جنيه تفتح أول محاضرتين، المميزة 55 جنيه تفتح 5 محاضرات، والجامدة أوي 155 جنيه للترم (300 للترمين) وتفتح الكل. وقصة روائع الأدب والتعبير مجانًا للجميع 🎁';
  if (/(شحن|تحويل|محفظ|ادفع|دفع)/.test(t)) return `للشحن: حوّل من أي محفظة على الرقم ${DB.settings.paymentWalletNumber}، وبعدين من قسم الباقات اختار باقتك واكتب رقم المحفظة اللي حوّلت منه وارفع سكرين شوت التحويل. الإدارة تراجع وتفعّل، وهيوصلك إشعار بالنتيجة.`;
  if (/(صندوق|دعو|صحاب|اصحاب|أصحاب)/.test(t)) return `الصندوق السحري: ادعُ 5 من صحابك بكودك (${user.invite_code || ''})، ولما يسجلوا ويكملوا أول محاضرة افتح الصندوق: 60% باقة عادية و40% مميزة، والتفعيل بعد مراجعة الإدارة.`;
  if (/(نقط|نقاط|كنز)/.test(t)) return 'نقاطك بتجيلك من المحاضرات: كل محاضرة تخلصها لأول مرة تكسب نقاط عشوائية من 5 لـ50 نقطة. والصندوق السحري هو اللي بيجيب الباقات.';
  if (/(ذاكر|مقفول)/.test(t)) return 'قسم «ذاكر 📚» فيه موادك المختارة ومحاضراتها، وبيفتح لما تشترك في باقة. بس قصة روائع الأدب والتعبير مجانًا للجميع من غير باقة 🎁';
  if (/(امتحان شهري|مسابق|نماذج)/.test(t)) return 'الامتحان الشهري في قسم «امتحن»: دورة كل 28 يوم، ولكل مادة مختارة 4 نماذج وكل نموذج 15 سؤال، ومحاولة واحدة بس لكل نموذج، بشرط تخلص مهام الشهر.';
  // ===== بحث في محتوى المنهج المنتج لصف الطالب فقط =====
  const norm = x => String(x||'').toLowerCase().replace(/[ً-ٰٟ]/g,'').replace(/[إأآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[^\u0600-\u06FFa-z0-9 ]/g,' ');
  const stop = new Set('ايه اي ما هو هي في من على عن ان إن أنا عاوز عايز اشرح شرح يعني ليه ازاي كيف متى اين هل الدرس درس سؤال'.split(' '));
  const words = [...new Set(norm(t).split(/\s+/).filter(w => w.length > 2 && !stop.has(w)))];
  const lessons = ((typeof window !== 'undefined' && window.FAHMHA_CONTENT?.lessons) || [])
    .filter(l => l.grade === user.grade);
  let best = null;
  for (const l of lessons) {
    const chunks = [
      ...l.sections.map(sec => ({ head: sec.h, text: sec.body + ' ' + (sec.example||'') })),
      { head: 'أهم الأفكار', text: l.keyIdeas.join(' ') },
      { head: 'المذكرة', text: l.summary },
      ...l.questions.map(q => ({ head: 'سؤال تدريبي', text: q.q + ' ' + q.opts[q.correct] + ' ' + (q.why||'') })),
    ];
    for (const c of chunks) {
      const hay = norm(l.title + ' ' + c.head + ' ' + c.text);
      let score = 0;
      for (const w of words) { if (hay.includes(w)) score += w.length > 4 ? 2 : 1; if (norm(l.title).includes(w)) score += 3; }
      if (!best || score > best.score) best = { score, lesson: l, chunk: c };
    }
  }
  if (best && best.score >= 3) {
    const l = best.lesson;
    const sentences = String(best.chunk.text).split(/(?<=[.!؟])\s+/).filter(Boolean).slice(0, 3).join(' ');
    return `من منهجك 📚 — ${l.subject} · ${l.title}\n\n${sentences}\n\n💡 أهم فكرة: ${l.keyIdeas[0]}\n\nعاوز تتأكد إنك فهمت؟ ادخل المحاضرة من «ذاكر» وحل أسئلتها (${l.questions.length} سؤال بمستويات سهل ومتوسط وصعب) 🎮`;
  }
  const topics = lessons.length ? lessons.map(l => '• ' + l.title).join('\n') : '• المحاضرات بتتبني درس درس وهتظهر هنا';
  return `أنا مساعد فهمها سهلة، وبجاوب من المنهج بس 📚 السؤال ده بره المنهج أو لسه ما اتبنتش محاضرته.\n\nأقدر أساعدك دلوقتي في:\n${topics}\n• الباقات والشحن والصندوق السحري والنقاط\n\nاسألني عن أي درس من دول وأنا أشرحهولك من محاضرته.`;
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
function rankedMonthlyAttempts(monthKey) {
  const byUser = new Map();
  for (const a of DB.monthlyAttempts.filter(x => x.month_key === monthKey)) {
    const u = userById(a.user_id);
    if (!u || u.banned) continue;
    const cur = byUser.get(a.user_id) || { user_id: a.user_id, name: u.name,
      score: 0, total: 0, duration: 0, models: 0, first_at: a.created_at };
    cur.score += a.score; cur.total += a.total; cur.duration += a.duration; cur.models++;
    if (String(a.created_at) < String(cur.first_at)) cur.first_at = a.created_at;
    byUser.set(a.user_id, cur);
  }
  return [...byUser.values()]
    .sort((a, b) => b.score - a.score || a.duration - b.duration ||
      String(a.first_at).localeCompare(String(b.first_at)))
    .map((a, i) => ({ ...a, rank: i + 1, prize: examPrizeForRank(i + 1) }));
}
function monthlyPayload(u) {
  const cycle = cycleInfo();
  const subjects = subjectsFor(u.grade, u.track, u.specialization, u.chosen_subjects);
  const tasks = monthTasks(DB.progress.filter(x => x.user_id === u.id), subjects);
  const ranked = rankedMonthlyAttempts(cycle.monthKey);
  const mine = ranked.find(a => a.user_id === u.id);
  return { cycle, subjects, tasks, eligible: tasks.eligible,
    prizesDistributed: !!DB.monthlyPrizesDistributed[cycle.monthKey],
    myAttempts: DB.monthlyAttempts
      .filter(a => a.user_id === u.id && a.month_key === cycle.monthKey)
      .map(a => ({ subject: a.subject, model: a.model_no, score: a.score,
        total: a.total, duration: a.duration })),
    myRank: mine ? mine.rank : null,
    leaderboard: ranked.slice(0, 111) };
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
    const allSubs = allSubjectsFor(grade, track, specialization);
    let chosen = null;
    if (Array.isArray(b.chosenSubjects)) {
      chosen = [...new Set(b.chosenSubjects.map(String))].filter(x => allSubs.includes(x));
      if (!chosen.length) throw new Error('اختار مادة واحدة على الأقل من موادك');
      if (chosen.length === allSubs.length) chosen = null; // الكل = بدون تقييد
    }
    if (DB.users.some(u => u.email === email)) throw new Error('البريد ده متسجل قبل كده على الجهاز ده، سجل دخول');
    if (DB.users.some(u => u.phone === phone)) throw new Error('الرقم ده متسجل قبل كده على الجهاز ده، ومينفعش الرقم في حسابين');
    const inviter = b.inviteCode ? DB.users.find(u => u.invite_code === String(b.inviteCode).trim().toUpperCase()) : null;
    const u = { id: nextId(), name, email, phone, password_hash: await hashPassword(password), grade, track,
      specialization, chosen_subjects: chosen, role: email === ADMIN_EMAIL ? 'admin' : 'student', banned: 0, email_verified: 0, whatsapp_verified: 0,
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
    if (!subjectsFor(u.grade, u.track, u.specialization, u.chosen_subjects).includes(subject)) throw new Error('المادة دي مش من موادك المختارة');
    if (!Number.isInteger(stage) || stage < 1 || stage > STAGES_PER_SUBJECT) throw new Error('مرحلة غير صحيحة');
    if (stage < 21 && !unlockedStages(u)) throw new Error('قسم ذاكر مقفول — اشترك في باقة عشان تفتح المحاضرات');
    if (stage < 21 && stage > unlockedStages(u)) throw new Error('المرحلة دي مقفولة، باقتك الحالية ما بتفتحهاش — رقّي الباقة');
    const before = DB.progress.filter(pr => pr.user_id === u.id).length;
    let pointsEarned = 0;
    if (!DB.progress.some(pr => pr.user_id === u.id && pr.subject === subject && pr.stage === stage)) {
      DB.progress.push({ user_id: u.id, subject, stage });
      pointsEarned = rollLecturePoints(); u.points += pointsEarned;
      notify(u.id, 'points', `كسبت ${pointsEarned} نقطة ⭐`, `خلصت محاضرة ${stage} من ${subject}، رصيدك بقى ${u.points} نقطة`);
    }
    if (before === 0 && u.referred_by) {
      const qualified = DB.users.filter(r => r.referred_by === u.referred_by &&
        DB.progress.some(pr => pr.user_id === r.id)).length;
      notify(u.referred_by, 'referral', 'صديقك كمل أول محاضرة 🎉', `بقى عندك ${qualified} من 5 للصندوق السحري`);
    }
    saveDb(); return { points: u.points, pointsEarned, balance: u.points };
  }
  if (p === '/api/profile/subjects' && method === 'POST') {
    const u = requireUser();
    const allSubs = allSubjectsFor(u.grade, u.track, u.specialization);
    const picked = [...new Set((Array.isArray(b.chosenSubjects) ? b.chosenSubjects : []).map(String))]
      .filter(x => allSubs.includes(x));
    if (!picked.length) throw new Error('اختار مادة واحدة على الأقل من موادك');
    u.chosen_subjects = picked.length === allSubs.length ? null : picked;
    saveDb();
    return { ok: true, subjects: subjectsFor(u.grade, u.track, u.specialization, u.chosen_subjects),
      message: 'اتحفظت موادك المختارة ✅ سعر الباقة زي ما هو من غير ما يقل' };
  }
  if (p === '/api/monthly-exam') {
    const u = requireUser();
    return monthlyPayload(u);
  }
  if (p === '/api/monthly-exam/submit' && method === 'POST') {
    const u = requireUser();
    const cycle = cycleInfo();
    if (b.monthKey !== undefined && b.monthKey !== null && !isCycleOpen(b.monthKey))
      throw new Error('الدورة دي قفلت، الامتحان بيقفل أول يوم في الدورة الجديدة');
    const subject = String(b.subject || ''), model = Number(b.model);
    const score = Number(b.score), total = Number(b.total);
    const duration = Math.max(0, Number(b.duration) || 0);
    const subjects = subjectsFor(u.grade, u.track, u.specialization, u.chosen_subjects);
    if (!subjects.includes(subject)) throw new Error('المادة دي مش من موادك المختارة');
    if (!Number.isInteger(model) || model < 1 || model > MODELS_PER_SUBJECT)
      throw new Error('رقم النموذج غير صحيح');
    if (total !== QUESTIONS_PER_MODEL || !Number.isInteger(score) || score < 0 || score > total)
      throw new Error('نتيجة غير صحيحة');
    const tasks = monthTasks(DB.progress.filter(x => x.user_id === u.id), subjects);
    if (!tasks.eligible)
      throw new Error('لسه ما خلصتش مهام الشهر: محاضرة على الأقل في كل مادة مختارة و4 محاضرات إجمالًا');
    if (DB.monthlyAttempts.some(a => a.user_id === u.id && a.month_key === cycle.monthKey &&
        a.subject === subject && a.model_no === model))
      throw new Error('انت امتحنت النموذج ده قبل كده، المحاولة مرة واحدة بس لكل نموذج');
    DB.monthlyAttempts.push({ user_id: u.id, month_key: cycle.monthKey, subject,
      model_no: model, score, total, duration, prize_package: null,
      prize_distributed: false, created_at: nowIso() });
    saveDb();
    const mine = rankedMonthlyAttempts(cycle.monthKey).find(a => a.user_id === u.id);
    return { score, total, rank: mine ? mine.rank : null, monthKey: cycle.monthKey };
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
      monthlyAttempts: DB.monthlyAttempts.length,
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
  if (p === '/api/admin/monthly-exam-prizes' && method === 'POST') {
    requireAdmin();
    const monthKey = (b.monthKey === undefined || b.monthKey === null)
      ? cycleInfo().monthKey : Number(b.monthKey);
    if (DB.monthlyPrizesDistributed[monthKey])
      return { alreadyDistributed: true, distributed: 0, monthKey };
    let distributed = 0;
    for (const a of rankedMonthlyAttempts(monthKey).slice(0, 111)) {
      if (!a.prize) continue;
      const attempts = DB.monthlyAttempts.filter(x =>
        x.user_id === a.user_id && x.month_key === monthKey);
      if (!attempts.length || attempts.every(x => x.prize_distributed)) continue;
      attempts.forEach(x => { x.prize_package = a.prize; x.prize_distributed = true; });
      activatePackage(userById(a.user_id), a.prize);
      notify(a.user_id, 'exam', 'مبروك! كسبت في الامتحان الشهري 🏆',
        `مركزك ${a.rank} وكسبت الباقة ${PACKAGES[a.prize].name} مجانًا، اتفعّلت على حسابك`);
      distributed++;
    }
    DB.monthlyPrizesDistributed[monthKey] = true;
    saveDb();
    return { alreadyDistributed: false, distributed, monthKey };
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
// ===== نظام المحتوى الحقيقي (content.js) =====
const contentLessons = () => (window.FAHMHA_CONTENT && window.FAHMHA_CONTENT.lessons) || [];
const lessonFor = (subject, stage) => contentLessons().find(l => l.grade === me.user.grade && l.subject === subject && l.index === stage) || null;
const lessonsForSubject = subject => contentLessons().filter(l => l.grade === me.user.grade && l.subject === subject).sort((a,b)=>a.index-b.index);
const upcomingFor = subject => ((window.FAHMHA_CONTENT && window.FAHMHA_CONTENT.upcoming) || []).filter(u => u.grade === me.user.grade && u.subject === subject);
const paras = t => String(t||'').split(/\n+/).filter(Boolean).map(x=>`<p>${esc(x)}</p>`).join('');
function videoHtml(lesson, subj, stage) {
  const url = (lesson && lesson.video_url) || '';
  const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{6,})/);
  if (yt) return `<section class="video-box anim"><iframe class="lesson-video" src="https://www.youtube.com/embed/${yt[1]}" allowfullscreen loading="lazy" title="فيديو الشرح"></iframe>
    <div class="video-meta"><small>${esc(lesson.unit)} · ${esc(subj)}</small><h2>${esc(lesson.title)}</h2><small>🎬 فيديو الشرح + مذكرة + أسئلة وواجب + امتحان محاضرة</small></div></section>`;
  if (/\.mp4($|\?)/.test(url)) return `<section class="video-box anim"><video class="lesson-video" controls src="${esc(url)}"></video>
    <div class="video-meta"><small>${esc(lesson.unit)} · ${esc(subj)}</small><h2>${esc(lesson.title)}</h2></div></section>`;
  return `<section class="video-box anim">
    <button class="video-play" onclick="toast('فيديو شرح المحاضرة بيترفع دلوقتي 🎬 الشرح المكتوب والمذكرة تحت لحد ما يظهر هنا')" aria-label="تشغيل فيديو الشرح">▶</button>
    <div class="video-meta"><small>${lesson ? esc(lesson.unit) : esc(subj)+' · المرحلة '+stage}</small>
      <h2>${lesson ? esc(lesson.title) : 'محاضرة '+stage+' — '+esc(subj)}</h2>
      <small>🎬 فيديو الشرح + مذكرة + أسئلة وواجب + امتحان محاضرة</small></div></section>`;
}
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
      <div class="field"><label>موادك اللي عاوزها على المنصة</label>
        <div id="chosenWrap" class="chosen-grid"></div>
        <p class="small">شيل علامة أي مادة مش عاوزها (مثلًا الرياضيات) ومش هتظهر لك. سعر الباقة زي ما هو ومش بيقل.</p></div>
      <div class="field"><label>كود دعوة صاحبك (اختياري)</label><input name="inviteCode"></div>
      <p class="small">هنبعت رمز تأكيد على بريدك، والرقم والبريد مينفعش يتسجلوا في حسابين.</p>
      <button class="btn big" style="width:100%">اعمل حسابي ✨</button></form>` : ''}
    </div></div>`;
  const gradeSel = document.getElementById('gradeSel');
  if (gradeSel) {
    const syncChosen = () => {
      const g = Number(gradeSel.value);
      const trackSel = document.getElementById('trackSel');
      const subs = allSubjectsFor(g, g === 1 ? null : trackSel.value,
        g === 2 ? document.getElementById('specSel').value : null);
      document.getElementById('chosenWrap').innerHTML = subs.map(sub =>
        `<label class="chosen-chip"><input type="checkbox" name="chosenSubjects" value="${esc(sub)}" checked> ${esc(sub)}</label>`).join('');
    };
    const sync = () => {
      const g = gradeSel.value;
      document.getElementById('trackWrap').style.display = g === '1' ? 'none' : '';
      document.getElementById('trackLabel').textContent = g === '3' ? 'الشعبة' : 'المسار';
      const trackSel = document.getElementById('trackSel');
      trackSel.innerHTML = trackOpts(g);
      document.getElementById('specWrap').style.display = g === '2' ? '' : 'none';
      if (g === '2') document.getElementById('specSel').innerHTML = specOpts(trackSel.value);
      syncChosen();
    };
    gradeSel.onchange = sync;
    document.getElementById('trackSel').onchange = e => {
      if (gradeSel.value === '2') document.getElementById('specSel').innerHTML = specOpts(e.target.value);
      syncChosen();
    };
    document.getElementById('specSel').onchange = syncChosen;
    syncChosen();
  }
  document.getElementById('f').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const b = Object.fromEntries(fd);
    if (mode === 'register') b.chosenSubjects = fd.getAll('chosenSubjects');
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
    ${item('zaker', '📚', 'ذاكر')}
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
      <button class="iconbtn ${view === 'profile' ? 'on' : ''}" onclick="go('profile')" aria-label="حسابي وموادي">👤</button>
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
  else if (view === 'zaker') body = zakerHtml();
  else if (view === 'subject') body = subjectHtml();
  else if (view === 'stage') body = stageHtml();
  app.innerHTML = `<div class="wrap">${topbar()}${trialBar()}${body}<div id="page"></div></div>${nav()}`;
  const load = async fn => { try { await fn(); } catch (e) { document.getElementById('page').innerHTML = pageError(e); } };
  if (view === 'packages') load(renderPackages);
  if (view === 'notifications') load(renderNotifications);
  if (view === 'competition') load(renderCompetition);
  if (view === 'exam') load(renderExam);
  if (view === 'points') load(renderPoints);
  if (view === 'profile') load(renderProfile);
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
    ['📚', 'ذاكر', me.unlockedStages ? `${u.subjects.length} موادك المختارة · شرح وأسئلة وامتحان في كل محاضرة` : 'موادك المختارة مقفولة — اشترك في باقة عشان تفتحها 🔒', "go('zaker')"],
    ['📝', 'امتحن — الشهري', (() => { const t = monthTasks(me.progress, u.subjects); return t.eligible ? 'مهام الشهر خلصت ✅ خش امتحن نماذجك' : `مهام الشهر: ${t.total} محاضرات · فاضل مواد: ${t.missing.length}`; })(), "go('exam')"],
    ['👤', 'حسابي وموادي المختارة', `${u.subjects.length} مواد ظاهرة لك · عدّل اختيارك`, "go('profile')"],
    ['⭐', 'نقاطي', `رصيدك ${u.points} نقطة · كل محاضرة تكسبك من 5 لـ50 نقطة`, "go('points')"],
    ['🎁', 'الصندوق السحري', `بيجيب باقات · دعوات مكتملة ${me.referrals.qualified} من ${me.referrals.needed}`, "go('points')"],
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
      <div><span>3️⃣</span><b>اكسب</b><small>نقاط من كل محاضرة وباقات من الصندوق</small></div>
    </div>
  </section>
  <section class="points-treasure anim" style="animation-delay:60ms">
    <div style="flex:1"><h3>⭐ نقاطك: ${u.points} نقطة</h3>
      <p class="small">كل محاضرة تخلصها لأول مرة تكسبك نقاط عشوائية من 5 لـ50 نقطة ⭐ · محاضرات منجزة: 🔥 ${me.progress.length}</p></div>
    <button class="btn gold" onclick="go('points')">نقاطي والصندوق 🎁</button>
  </section>
  ${next && me.unlockedStages ? `<section class="continue-card anim" style="animation-delay:120ms">
    <div class="continue-text"><small>كمّل من حيث وقفت</small>
      <h2>${esc(next.s)} — المرحلة ${next.st}</h2>
      <div class="progressbar"><i style="width:${pct}%"></i></div>
      <small>أنجزت ${me.progress.length} من ${totalStages} مرحلة (${pct}٪) · المفتوح لك ${me.unlockedStages} مراحل في كل مادة</small>
      <button class="btn white" onclick="openStage(${jsq(next.s)},${next.st})">أكمل الآن ▶</button></div>
    <div class="continue-art">📚<span class="play">▶</span></div>
  </section>` : `<section class="continue-card anim" style="animation-delay:120ms">
    <div class="continue-text"><small>ذاكر 📚</small>
      <h2>🔒 موادك مقفولة لحد ما تشترك</h2>
      <small>اشترك في باقة عشان تفتح ذاكر ومحاضرات موادك المختارة وتكسب نقاط من كل محاضرة.</small>
      <button class="btn white" onclick="go('packages')">شوف الباقات 🎁</button></div>
    <div class="continue-art">🔒</div>
  </section>`}
  <div class="section-head"><h2>أقسام المنصة</h2><span class="small">دوس على أي قسم</span></div>
  <section class="section-cards">
    ${sections.map(([icon, title, desc, act], i) => `<button class="sec-card anim" style="animation-delay:${i * 60}ms" onclick="${act}">
      <span class="sec-icon">${icon}</span><b>${title}</b><small>${desc}</small></button>`).join('')}
  </section>
  <div class="card center"><button class="btn ghost" onclick="logout()">تسجيل الخروج</button></div>`;
}
function zakerHtml() {
  const u = me.user;
  const hasPackage = me.unlockedStages > 0;
  return `
  <section class="continue-card anim"><div class="continue-text"><small>ذاكر 📚</small>
    <h2>${hasPackage ? 'موادك المختارة جاهزة للمذاكرة' : '🔒 اشترك في باقة عشان تفتح ذاكر'}</h2>
    <small>${hasPackage
      ? `باقتك فاتحة ${me.unlockedStages} مراحل في كل مادة · كل محاضرة تخلصها تكسبك من 5 لـ50 نقطة ⭐`
      : 'موادك المختارة تحت، بس المحاضرات مقفولة لحد ما تشترك في باقة.'}</small>
    ${hasPackage ? '' : '<button class="btn white" onclick="go(\'packages\')">اشترك في باقة 🎁</button>'}</div>
    <div class="continue-art">📚</div></section>
  <div class="section-head"><h2>موادك المختارة</h2><span class="small">${u.subjects.length} مواد</span></div>
  <section class="subjects-grid">
    ${u.subjects.map((s, i) => {
      const [icon, bg] = subjectMeta(s);
      const done = me.progress.filter(p => p.subject === s).length;
      return `<article class="subject-card anim ${hasPackage ? '' : 'locked-card'}" style="animation-delay:${i * 70}ms">
        <div class="subject-icon" style="background:${bg}">${hasPackage ? icon : '🔒'}</div>
        <h3>${esc(s)}</h3><p class="small">${hasPackage ? `${done} من ${catalog.stagesPerSubject} مراحل منجزة` : 'مقفولة — اشترك في باقة عشان تفتحها'}</p>
        <div class="progressbar slim"><i style="width:${done / catalog.stagesPerSubject * 100}%"></i></div>
        ${hasPackage
          ? `<button class="btn" onclick="openSubject(${jsq(s)})">ابدأ الآن ←</button>`
          : s === 'اللغة العربية' && u.grade === 2
            ? `<button class="btn" onclick="openSubject(${jsq(s)})">قصة روائع الأدب والتعبير مجانًا 🎁</button>
               <button class="btn ghost" onclick="go('packages')">🔒 باقي المحاضرات بباقة</button>`
            : `<button class="btn ghost" onclick="go('packages')">🔒 افتح بباقة</button>`}</article>`;
    }).join('')}
  </section>
  <p class="small center">عاوز تغيّر موادك؟ عدّلها من <button class="linkbtn" onclick="go('profile')">حسابي وموادي المختارة</button> — سعر الباقة ثابت ومش بيقل.</p>`;
}
function openSubject(s) { currentSubject = s; view = 'subject'; renderShell(); window.scrollTo(0, 0); }
function subjectHtml() {
  const s = currentSubject || me.user.subjects[0];
  const [icon, bg] = subjectMeta(s);
  const doneSet = new Set(me.progress.map(p => p.subject + ':' + p.stage));
  const lessons = lessonsForSubject(s), upcoming = upcomingFor(s);
  const lockBtn = `<button class="btn ghost" onclick="go('packages')">🔒 افتح بباقة</button>`;
  const row = (stage, title, sub) => { if (stage >= 21) sub = 'مجانًا للجميع 🎁 · ' + sub;
    const open = stage <= me.unlockedStages || stage >= 21, done = doneSet.has(s + ':' + stage);
    return `<div class="stage ${open ? '' : 'lock'}"><span class="stage-num">${done ? '✅' : stage}</span>
      <span style="flex:1"><b>${esc(title)}</b><br><small class="small">${done ? 'منجزة — تقدر تراجعها' : open ? sub : me.unlockedStages ? 'مقفولة — رقّي باقتك تفتحها (العادية أول درسين · المميزة ٥ · الجامدة الكل)' : 'مقفولة — اشترك في باقة عشان تفتح ذاكر'}</small></span>
      ${open || done ? `<button class="btn alt" onclick="openStage(${jsq(s)},${stage})">${done ? 'راجع' : 'ابدأ'} ▶</button>` : lockBtn}</div>`;
  };
  const body = lessons.length ? `
    ${[...new Set(lessons.map(l=>l.unit))].map(unit=>`
    <div class="section-head"><h2>${esc(unit)}</h2><span class="small">${lessons.filter(l=>l.unit===unit).length} محاضرات جاهزة</span></div>
    <section class="card anim">${lessons.filter(l=>l.unit===unit).map(l => row(l.index, l.title, '🎬 شرح + 📄 مذكرة + 🎮 أسئلة وواجب + 📝 امتحان')).join('')}</section>`).join('')}
    ${upcoming.length ? `<div class="section-head"><h2>باقي المنهج</h2><span class="small">بيتبني درس درس</span></div>
    <section class="card anim">${upcoming.map(u => `<div class="stage lock"><span class="stage-num">⏳</span>
      <span style="flex:1"><b>${esc(u.title)}</b><br><small class="small">${esc(u.unit)} · قريبًا</small></span>
      <span class="badge warn">قريبًا</span></div>`).join('')}</section>` : ''}`
  : `<section class="card anim">${Array.from({ length: catalog.stagesPerSubject }, (_, k) => k + 1).map(stage => row(stage, 'المرحلة ' + stage, 'شرح + أسئلة بتصحيح فوري')).join('')}</section>`;
  return `<button class="linkbtn" onclick="go('zaker')">→ رجوع لذاكر 📚</button>
  <section class="continue-card anim"><div class="continue-text"><small>مادة · ${esc(gradeName(me.user.grade))}</small><h2>${esc(s)}</h2>
    <small>${lessons.length ? 'محاضرات حقيقية بشرح ومذكرة وأسئلة بتصحيح فوري' : catalog.stagesPerSubject + ' مراحل — شرح وأسئلة وامتحان في كل مرحلة'}</small></div>
    <div class="continue-art" style="background:${bg}">${icon}</div></section>
  ${body}`;
}
const QUESTION_BANK = {
  "الرياضيات": [
    ["٢ + ٣ × ٤ = ؟", ["١٤", "٢٠", "٩", "٢٤"], 0, "سهل"],
    ["جذر ٤٩ = ؟", ["٦", "٨", "٩", "٧"], 3, "سهل"],
    ["٥٠٪ من ٢٠٠ = ؟", ["١٥٠", "٢٥", "١٠٠", "٥٠"], 2, "سهل"],
    ["إذا كان س + ٥ = ١٢ فإن س = ؟", ["٦", "٧", "٥", "١٧"], 1, "سهل"],
    ["حاصل ضرب ٦ × ٧ = ؟", ["٤٢", "٣٦", "٤٨", "٤٠"], 0, "سهل"],
    ["ميل المستقيم ص = ٣س + ٢ هو؟", ["٢", "٥", "١", "٣"], 3, "متوسط"],
    ["حل المعادلة ٢س = ١٠ هو؟", ["١٠", "٢٠", "٥", "٢"], 2, "متوسط"],
    ["مجموع زوايا المثلث = ؟", ["٢٧٠°", "١٨٠°", "٩٠°", "٣٦٠°"], 1, "متوسط"],
    ["مساحة مربع طول ضلعه ٥ = ؟", ["٢٥", "٢٠", "١٠", "١٥"], 0, "متوسط"],
    ["القيمة المطلقة للعدد −٨ هي؟", ["−٨", "٠", "٤", "٨"], 3, "متوسط"],
    ["٣ أس ٢ = ؟", ["٥", "٨", "٩", "٦"], 2, "صعب"],
    ["إذا كانت د(س) = س² فإن د(٣) = ؟", ["١٢", "٩", "٦", "٣"], 1, "صعب"],
    ["لوغاريتم ١٠٠ للأساس ١٠ = ؟", ["٢", "١٠", "١", "٣"], 0, "صعب"],
    ["مشتقة س³ بالنسبة إلى س هي؟", ["س²", "٣س", "س⁴", "٣س²"], 3, "صعب"],
    ["تكامل ٢س بالنسبة إلى س = ؟", ["س + ث", "٢س² + ث", "س² + ث", "٢ + ث"], 2, "صعب"],
  ],
  "الإحصاء": [
    ["متوسط الأعداد ٢ و٤ و٦ = ؟", ["٤", "٣", "٥", "٦"], 0, "سهل"],
    ["الوسيط للقيم ١،٣،٥ هو؟", ["١", "٥", "٤", "٣"], 3, "سهل"],
    ["المنوال هو القيمة؟", ["الأصغر", "الوسطى دائمًا", "الأكثر تكرارًا", "الأكبر"], 2, "سهل"],
    ["احتمال ظهور صورة عند رمي عملة = ؟", ["٢", "٠٫٥", "١", "٠"], 1, "سهل"],
    ["مدى القيم ٣،٧،١٠ = ؟", ["٧", "١٠", "٣", "١٣"], 0, "سهل"],
    ["مجموع الاحتمالات في فضاء العينة = ؟", ["٠", "١٠٠", "٠٫٥", "١"], 3, "متوسط"],
    ["إذا كان الارتباط موجبًا فزيادة س يصاحبها غالبًا؟", ["ثبات ص", "اختفاء ص", "زيادة ص", "نقص ص"], 2, "متوسط"],
    ["الانحراف المعياري يقيس؟", ["أكبر قيمة", "تشتت البيانات", "متوسط البيانات", "عدد البيانات"], 1, "متوسط"],
    ["معامل الارتباط يقع بين؟", ["−١ و١", "٠ و١٠٠", "١ و١٠", "−١٠ و١٠"], 0, "متوسط"],
    ["الانحدار يستخدم في؟", ["حذف البيانات", "ترتيب القيم", "حساب المنوال", "التنبؤ بقيمة متغير"], 3, "متوسط"],
    ["في التوزيع الطبيعي، المتوسط والوسيط والمنوال؟", ["صفر", "غير موجودين", "متساوون", "مختلفون دائمًا"], 2, "صعب"],
    ["التباين هو؟", ["المدى", "مربع الانحراف المعياري", "جذر المتوسط", "مجموع القيم"], 1, "صعب"],
    ["احتمال حدث مستحيل = ؟", ["٠", "١", "٠٫٥", "−١"], 0, "صعب"],
    ["العينة هي؟", ["المجتمع كله", "قيمة واحدة", "لا شيء", "جزء من المجتمع"], 3, "صعب"],
    ["إذا كان معامل الارتباط = −١ فالارتباط؟", ["منعدم", "ضعيف", "تام سالب", "تام موجب"], 2, "صعب"],
  ],
  "الفيزياء": [
    ["وحدة قياس القوة؟", ["نيوتن", "جول", "واط", "أمبير"], 0, "سهل"],
    ["سرعة الضوء في الفراغ تقريبًا؟", ["٣٠٠ كم/ث", "٣٠ كم/ث", "٣ كم/ث", "٣٠٠ ألف كم/ث"], 3, "سهل"],
    ["الطاقة = القدرة × ؟", ["الكتلة", "السرعة", "الزمن", "المسافة"], 2, "سهل"],
    ["وحدة الشحنة الكهربية؟", ["تسلا", "كولوم", "فولت", "أوم"], 1, "سهل"],
    ["قانون أوم: الجهد = التيار × ؟", ["المقاومة", "القدرة", "الشحنة", "الزمن"], 0, "سهل"],
    ["تسارع الجاذبية الأرضية تقريبًا؟", ["١ م/ث²", "٢٠ م/ث²", "٥ م/ث²", "٩٫٨ م/ث²"], 3, "متوسط"],
    ["القدرة الكهربية = الجهد × ؟", ["الزمن", "الشحنة", "التيار", "المقاومة"], 2, "متوسط"],
    ["وحدة التردد؟", ["نيوتن", "هرتز", "متر", "ثانية"], 1, "متوسط"],
    ["طاقة الحركة = ؟", ["نصف الكتلة × مربع السرعة", "الكتلة × السرعة", "الكتلة × التسارع", "السرعة ÷ الزمن"], 0, "متوسط"],
    ["المجال المغناطيسي يقاس بوحدة؟", ["فولت", "جول", "واط", "تسلا"], 3, "متوسط"],
    ["الطول الموجي × التردد = ؟", ["سعة الموجة", "زمن الموجة", "سرعة الموجة", "طاقة الموجة"], 2, "صعب"],
    ["في التيار المتردد، المكثف؟", ["يلغيه", "يسمح بمرور التيار المتردد", "يمنعه تمامًا", "يحوّله لمستمر"], 1, "صعب"],
    ["ثابت بلانك يربط طاقة الفوتون بـ؟", ["تردده", "كتلته", "سرعته فقط", "حجمه"], 0, "صعب"],
    ["الانبعاث الكهروضوئي يثبت أن الضوء؟", ["موجات فقط", "صوت", "حرارة", "جسيمات (فوتونات)"], 3, "صعب"],
    ["المقاومة المكافئة لمقاومتين على التوالي؟", ["الفرق بينهما", "مقلوبهما", "مجموعهما", "حاصل ضربهما"], 2, "صعب"],
  ],
  "الكيمياء": [
    ["الصيغة الكيميائية للماء؟", ["H2O", "CO2", "O2", "NaCl"], 0, "سهل"],
    ["عدد بروتونات ذرة الهيدروجين؟", ["٢", "٨", "٠", "١"], 3, "سهل"],
    ["الرقم الهيدروجيني للمحلول المتعادل؟", ["١٤", "١", "٧", "٠"], 2, "سهل"],
    ["رمز عنصر الصوديوم؟", ["N", "Na", "S", "So"], 1, "سهل"],
    ["الغاز اللازم للاحتراق؟", ["الأكسجين", "النيتروجين", "الهيدروجين", "ثاني أكسيد الكربون"], 0, "سهل"],
    ["عدد إلكترونات التكافؤ في الكربون؟", ["٢", "٦", "٨", "٤"], 3, "متوسط"],
    ["الحمض يمنح في المحلول أيون؟", ["الصوديوم", "الكلوريد", "الهيدروجين", "الهيدروكسيد"], 2, "متوسط"],
    ["الألكان الأول في السلسلة؟", ["البنتان", "الميثان", "الإيثان", "البروبان"], 1, "متوسط"],
    ["رابطة الكربون في الألكينات؟", ["مزدوجة", "أحادية فقط", "ثلاثية", "أيونية"], 0, "متوسط"],
    ["العناصر الانتقالية تقع في الجدول الدوري؟", ["في أقصى اليسار", "في أقصى اليمين", "خارج الجدول", "في المنتصف"], 3, "متوسط"],
    ["الخلية الجلفانية تحوّل الطاقة؟", ["الحرارية إلى ضوئية", "الضوئية إلى صوتية", "الكيميائية إلى كهربية", "الكهربية إلى كيميائية"], 2, "صعب"],
    ["الاتزان الكيميائي يحدث عندما؟", ["ترتفع الحرارة فقط", "تتساوى سرعتا التفاعلين الأمامي والعكسي", "يتوقف التفاعل", "تختفي المواد"], 1, "صعب"],
    ["الكشف عن أيون الكبريتات يكون بمحلول؟", ["كلوريد الباريوم", "نترات الفضة", "هيدروكسيد الصوديوم", "حمض الكبريتيك"], 0, "صعب"],
    ["المركب العضوي الذي يحتوي مجموعة −OH هو؟", ["الألدهيد", "الحمض الكربوكسيلي", "الإستر", "الكحول"], 3, "صعب"],
    ["عدد تأكسد الأكسجين في معظم مركباته؟", ["−١", "صفر دائمًا", "−٢", "+٢"], 2, "صعب"],
  ],
  "الأحياء": [
    ["وحدة بناء الكائن الحي؟", ["الخلية", "النسيج", "العضو", "الجهاز"], 0, "سهل"],
    ["مكان حدوث البناء الضوئي؟", ["الميتوكوندريا", "النواة", "الريبوسوم", "البلاستيدة الخضراء"], 3, "سهل"],
    ["الحمض النووي الريبوزي منقوص الأكسجين يختصر؟", ["ATP", "ADP", "DNA", "RNA"], 2, "سهل"],
    ["عضية إنتاج الطاقة في الخلية؟", ["الفجوة", "الميتوكوندريا", "الجولجي", "الليسوسوم"], 1, "سهل"],
    ["هرمون الإنسولين يفرز من؟", ["البنكرياس", "الكبد", "الغدة الدرقية", "الكلى"], 0, "سهل"],
    ["عدد الكروموسومات في خلية الإنسان الجسمية؟", ["٢٣", "٤٤", "٤٨", "٤٦"], 3, "متوسط"],
    ["الانقسام الميوزي ينتج خلايا؟", ["بدون نواة", "عضلية", "أحادية المجموعة الكروموسومية", "ثنائية دائمًا"], 2, "متوسط"],
    ["المناعة الخلطية تعتمد على؟", ["الأهداب", "الأجسام المضادة", "الجلد فقط", "العرق"], 1, "متوسط"],
    ["مكان تخليق البروتين في الخلية؟", ["الريبوسوم", "النواة", "الغشاء الخلوي", "الفجوة العصارية"], 0, "متوسط"],
    ["الهرمون المسؤول عن النمو؟", ["الإنسولين", "الأدرينالين", "الثيروكسين فقط", "هرمون النمو من الغدة النخامية"], 3, "متوسط"],
    ["الدعامة في النبات تعتمد جزئيًا على؟", ["العضلات", "الغضاريف", "ضغط الامتلاء", "العظام"], 2, "صعب"],
    ["التلقيح هو انتقال حبوب اللقاح إلى؟", ["الساق", "الميسم", "المبيض مباشرة", "الجذر"], 1, "صعب"],
    ["الشفرة الوراثية تتكون من تتابع؟", ["ثلاث قواعد نيتروجينية", "قاعدة واحدة", "قاعدتين", "عشر قواعد"], 0, "صعب"],
    ["الإنزيمات تعمل على؟", ["إيقافها", "تخزين الطاقة فقط", "نقل الأكسجين", "تسريع التفاعلات الحيوية"], 3, "صعب"],
    ["الخلايا التائية القاتلة تهاجم؟", ["الصفائح", "الخلايا العصبية فقط", "الخلايا المصابة بالفيروس", "كريات الدم الحمراء"], 2, "صعب"],
  ],
  "اللغة العربية": [
    ["الفاعل في «كتب الطالبُ الدرسَ»؟", ["الطالب", "كتب", "الدرس", "لا يوجد"], 0, "سهل"],
    ["جمع كلمة «كتاب»؟", ["كاتبون", "مكتبات", "كتابات", "كُتُب"], 3, "سهل"],
    ["ضد كلمة «سعيد»؟", ["نشيط", "هادئ", "حزين", "فرحان"], 2, "سهل"],
    ["المبتدأ في «العلمُ نافعٌ»؟", ["ضمير مستتر", "العلم", "نافع", "لا يوجد"], 1, "سهل"],
    ["نوع «إنَّ» في الجملة؟", ["حرف ناسخ", "فعل ماضٍ", "اسم موصول", "حرف جر"], 0, "سهل"],
    ["المفعول به في «قرأتُ القصةَ»؟", ["قرأت", "التاء", "لا يوجد", "القصة"], 3, "متوسط"],
    ["اسم الفاعل من «كتب»؟", ["كتابة", "مكتب", "كاتب", "مكتوب"], 2, "متوسط"],
    ["الممنوع من الصرف يُجرّ بـ؟", ["الواو", "الفتحة نيابة عن الكسرة", "الكسرة دائمًا", "الياء"], 1, "متوسط"],
    ["أسلوب «ما أجملَ السماءَ!» هو أسلوب؟", ["تعجب", "نداء", "استفهام", "نهي"], 0, "متوسط"],
    ["جمع «معلم» جمع مذكر سالم؟", ["معلمات", "معالم", "علماء", "معلمون"], 3, "متوسط"],
    ["الخبر في «الجوُّ صافٍ»؟", ["لا يوجد", "ضمير", "صافٍ", "الجو"], 2, "صعب"],
    ["كان وأخواتها ترفع؟", ["لا تعمل", "الاسم وتنصب الخبر", "الخبر وتنصب الاسم", "الاسم والخبر"], 1, "صعب"],
    ["المصدر من الفعل «استخرج»؟", ["استخراج", "مستخرج", "خروج", "خارج"], 0, "صعب"],
    ["البدل في «جاء الأستاذُ محمدٌ»؟", ["الأستاذ", "جاء", "لا يوجد", "محمد"], 3, "صعب"],
    ["علامة رفع جمع المذكر السالم؟", ["الضمة فقط", "الياء", "الواو", "الألف"], 2, "صعب"],
  ],
  "اللغة الأجنبية الأولى": [
    ["Past tense of \"go\"?", ["went", "goed", "gone to", "going"], 0, "سهل"],
    ["She ___ to school every day.", ["go", "going", "gone", "goes"], 3, "سهل"],
    ["Opposite of \"big\"?", ["wide", "long", "small", "tall"], 2, "سهل"],
    ["I have lived here ___ 2020.", ["at", "since", "for", "from"], 1, "سهل"],
    ["The book ___ I bought is new.", ["which", "who", "where", "when"], 0, "سهل"],
    ["He is taller ___ his brother.", ["then", "that", "to", "than"], 3, "متوسط"],
    ["Choose the correct sentence:", ["She not like tea.", "She isn't likes tea.", "She doesn't like tea.", "She don't likes tea."], 2, "متوسط"],
    ["Synonym of \"happy\"?", ["tired", "glad", "sad", "angry"], 1, "متوسط"],
    ["Water ___ at 100°C.", ["boils", "boil", "boiling", "boiled yesterday always"], 0, "متوسط"],
    ["If it rains, we ___ at home.", ["would stayed", "stays yesterday", "stay last week", "will stay"], 3, "متوسط"],
    ["The passive of \"They built the house\" is:", ["The house built them.", "The house was building.", "The house was built.", "The house is build."], 2, "صعب"],
    ["\"Although\" is used to show:", ["time only", "contrast", "result", "purpose"], 1, "صعب"],
    ["He asked me where I ___.", ["lived", "live yesterday", "will lives", "living"], 0, "صعب"],
    ["Plural of \"child\"?", ["childs", "childes", "childrens", "children"], 3, "صعب"],
    ["She is good ___ English.", ["for to", "with of", "at", "in on"], 2, "صعب"],
  ],
  "التاريخ": [
    ["قامت ثورة ١٩١٩ بقيادة؟", ["سعد زغلول", "أحمد عرابي", "مصطفى كامل", "محمد فريد"], 0, "سهل"],
    ["اكتمل حفر قناة السويس وافتتحت سنة؟", ["١٩٥٦", "١٨٨٢", "١٩١٤", "١٨٦٩"], 3, "سهل"],
    ["أول رئيس لجمهورية مصر بعد ثورة ١٩٥٢؟", ["أنور السادات", "حسني مبارك", "محمد نجيب", "جمال عبد الناصر"], 2, "سهل"],
    ["بدأت الحملة الفرنسية على مصر سنة؟", ["١٩١٩", "١٧٩٨", "١٨٠٥", "١٨٨٢"], 1, "سهل"],
    ["تولى محمد علي حكم مصر سنة؟", ["١٨٠٥", "١٧٩٨", "١٨٤٨", "١٨٦٣"], 0, "سهل"],
    ["أُممت قناة السويس سنة؟", ["١٩٥٢", "١٩٦٧", "١٩٧٣", "١٩٥٦"], 3, "متوسط"],
    ["حرب أكتوبر المجيدة كانت سنة؟", ["١٩٥٦", "١٩٤٨", "١٩٧٣", "١٩٦٧"], 2, "متوسط"],
    ["معركة عين جالوت انتصر فيها؟", ["العثمانيون على المماليك", "المماليك على المغول", "الفرنسيون", "الإنجليز"], 1, "متوسط"],
    ["قائد معركة حطين؟", ["صلاح الدين الأيوبي", "قطز", "الظاهر بيبرس", "عمرو بن العاص"], 0, "متوسط"],
    ["دخل عمرو بن العاص مصر سنة؟", ["٦٢٢م", "٧١١م", "٩٦٩م", "٦٤١م"], 3, "متوسط"],
    ["بنى مدينة القاهرة؟", ["صلاح الدين", "محمد علي", "جوهر الصقلي", "عمرو بن العاص"], 2, "صعب"],
    ["ثورة ٢٥ يناير كانت سنة؟", ["٢٠٠٠", "٢٠١١", "٢٠٠٥", "٢٠١٣"], 1, "صعب"],
    ["وقع اتفاق كامب ديفيد في عهد؟", ["أنور السادات", "جمال عبد الناصر", "حسني مبارك", "محمد نجيب"], 0, "صعب"],
    ["الاحتلال البريطاني لمصر بدأ سنة؟", ["١٧٩٨", "١٩١٤", "١٩٥٦", "١٨٨٢"], 3, "صعب"],
    ["معركة القادسية انتصر فيها المسلمون على؟", ["المغول", "الصليبيين", "الفرس", "الروم"], 2, "صعب"],
  ],
  "التاريخ المصري": [
    ["أول من وحّد قطرَي مصر؟", ["الملك مينا", "خوفو", "رمسيس الثاني", "تحتمس الثالث"], 0, "سهل"],
    ["باني الهرم الأكبر بالجيزة؟", ["خفرع", "منقرع", "زوسر", "خوفو"], 3, "سهل"],
    ["الهرم المدرج في سقارة بناه الملك؟", ["أمنحتب", "حتشبسوت", "زوسر", "خوفو"], 2, "سهل"],
    ["الملكة التي أرسلت رحلة إلى بلاد بونت؟", ["تي", "حتشبسوت", "نفرتيتي", "كليوباترا"], 1, "سهل"],
    ["معركة مجدو قادها الملك؟", ["تحتمس الثالث", "رمسيس الثاني", "أحمس", "سنوسرت"], 0, "سهل"],
    ["طرد الهكسوس من مصر الملك؟", ["تحتمس الأول", "منتوحتب", "خوفو", "أحمس الأول"], 3, "متوسط"],
    ["أشهر معاهدة سلام في التاريخ القديم عقدها رمسيس الثاني مع؟", ["الآشوريين", "الرومان", "الحيثيين", "الفرس"], 2, "متوسط"],
    ["عاصمة مصر في الدولة القديمة؟", ["الإسكندرية", "منف", "طيبة", "تل العمارنة"], 1, "متوسط"],
    ["أسس مدينة الإسكندرية؟", ["الإسكندر الأكبر", "بطليموس الأول", "يوليوس قيصر", "قمبيز"], 0, "متوسط"],
    ["آخر ملوك الأسرة البطلمية؟", ["بطليموس الثاني", "نفرتيتي", "حتشبسوت", "كليوباترا السابعة"], 3, "متوسط"],
    ["حجر رشيد ساعد على فك رموز؟", ["الديموطيقية فقط", "القبطية", "الهيروغليفية", "المسمارية"], 2, "صعب"],
    ["فك رموز الهيروغليفية العالم؟", ["مارييت", "شامبليون", "نابليون", "كارتر"], 1, "صعب"],
    ["مقبرة توت عنخ آمون اكتشفها؟", ["هوارد كارتر", "شامبليون", "زاهي حواس", "ماسبيرو"], 0, "صعب"],
    ["نهر النيل يصب في؟", ["البحر الأحمر", "بحيرة ناصر", "الخليج العربي", "البحر المتوسط"], 3, "صعب"],
    ["أطول ملوك مصر حكمًا في الدولة الحديثة؟", ["أمنحتب الثالث", "أخناتون", "رمسيس الثاني", "تحتمس الثالث"], 2, "صعب"],
  ],
  "الجغرافيا": [
    ["أطول أنهار العالم؟", ["النيل", "الأمازون", "المسيسيبي", "اليانجتسي"], 0, "سهل"],
    ["عاصمة مصر؟", ["الإسكندرية", "الجيزة", "الأقصر", "القاهرة"], 3, "سهل"],
    ["أكبر قارات العالم مساحة؟", ["أوروبا", "أمريكا الشمالية", "آسيا", "أفريقيا"], 2, "سهل"],
    ["أكبر محيطات العالم؟", ["المتجمد الشمالي", "الهادئ", "الأطلسي", "الهندي"], 1, "سهل"],
    ["خط الاستواء يقسم الأرض إلى؟", ["نصفين شمالي وجنوبي", "شرقي وغربي", "قارات فقط", "محيطات فقط"], 0, "سهل"],
    ["أعلى قمة جبلية في العالم؟", ["كليمنجارو", "الألب", "أطلس", "إفرست"], 3, "متوسط"],
    ["الصحراء الكبرى تقع في قارة؟", ["أستراليا", "أوروبا", "أفريقيا", "آسيا"], 2, "متوسط"],
    ["الدولة هي وحدة؟", ["سكانية فقط", "سياسية", "طبيعية فقط", "اقتصادية فقط"], 1, "متوسط"],
    ["الحدود السياسية ترسم غالبًا بـ؟", ["الاتفاقيات والمعاهدات", "الأنهار فقط", "الجبال فقط", "الصدفة"], 0, "متوسط"],
    ["من عوامل قيام الدولة؟", ["البحر فقط", "المناخ فقط", "اللغة فقط", "الإقليم والسكان والسيادة"], 3, "متوسط"],
    ["الموارد المتجددة مثالها؟", ["الفحم", "الغاز الطبيعي", "الطاقة الشمسية", "البترول"], 2, "صعب"],
    ["الكثافة السكانية = عدد السكان ÷؟", ["المواليد", "المساحة", "الدخل", "عدد المدن"], 1, "صعب"],
    ["أكبر دول العالم مساحة؟", ["روسيا", "كندا", "الصين", "أمريكا"], 0, "صعب"],
    ["مضيق جبل طارق يصل البحر المتوسط بـ؟", ["البحر الأحمر", "المحيط الهندي", "بحر قزوين", "المحيط الأطلسي"], 3, "صعب"],
    ["قناة السويس تصل البحر المتوسط بـ؟", ["الخليج العربي", "بحر العرب مباشرة", "البحر الأحمر", "المحيط الهادئ"], 2, "صعب"],
  ],
  "البرمجة والذكاء الاصطناعي": [
    ["لغة مشهورة في الذكاء الاصطناعي؟", ["بايثون", "HTML", "CSS", "SQL فقط"], 0, "سهل"],
    ["المتغير في البرمجة يستخدم في؟", ["حذف البرنامج", "إيقاف الجهاز", "تلوين الشاشة", "تخزين قيمة"], 3, "سهل"],
    ["الذكاء الاصطناعي يعتمد أساسًا على؟", ["الحظ", "السرعة فقط", "البيانات", "الصدفة"], 2, "سهل"],
    ["أي مما يلي نوع بيانات؟", ["طابعة", "عدد صحيح", "لوحة مفاتيح", "شاشة"], 1, "سهل"],
    ["الحلقة التكرارية تستخدم لـ؟", ["تكرار تنفيذ أوامر", "حذف المتغيرات", "إغلاق البرنامج", "طباعة صورة"], 0, "سهل"],
    ["الشرط في البرمجة يكتب غالبًا بـ؟", ["print", "input", "import", "if"], 3, "متوسط"],
    ["الدالة في البرمجة هي؟", ["خطأ برمجي", "نوع شاشة", "مجموعة أوامر قابلة لإعادة الاستخدام", "متغير واحد"], 2, "متوسط"],
    ["التعلم الآلي هو فرع من؟", ["المحاسبة", "الذكاء الاصطناعي", "الهندسة المدنية", "الطب فقط"], 1, "متوسط"],
    ["الشبكات العصبية مستوحاة من؟", ["دماغ الإنسان", "شبكات الصيد", "شبكات الكهرباء", "الإنترنت فقط"], 0, "متوسط"],
    ["نموذج اللغة الكبير يتدرب على؟", ["صور فقط", "أصوات فقط", "أرقام فقط", "كميات ضخمة من النصوص"], 3, "متوسط"],
    ["القائمة في بايثون تُعرّف بـ؟", ["علامتي تنصيص", "قوسين عاديين فقط", "أقواس مربعة []", "أقواس معقوفة فقط"], 2, "صعب"],
    ["ناتج ٥ % ٢ في البرمجة (باقي القسمة)؟", ["٢٫٥", "١", "٢", "٠"], 1, "صعب"],
    ["الخوارزمية هي؟", ["خطوات مرتبة لحل مشكلة", "لغة برمجة", "جهاز كمبيوتر", "فيروس"], 0, "صعب"],
    ["تصحيح الأخطاء في الكود يسمى؟", ["Compiling فقط", "Printing", "Saving", "Debugging"], 3, "صعب"],
    ["البيانات المنظمة في جداول تسمى؟", ["ضوضاء", "ملفات صوتية", "بيانات مهيكلة", "بيانات عشوائية"], 2, "صعب"],
  ],
  "المحاسبة": [
    ["المعادلة المحاسبية: الأصول = الخصوم + ؟", ["حقوق الملكية", "المصروفات", "الإيرادات", "المشتريات"], 0, "سهل"],
    ["شراء بضاعة نقدًا يجعل حساب المشتريات؟", ["دائنًا", "صفرًا", "مغلقًا", "مدينًا"], 3, "سهل"],
    ["الميزانية العمومية توضح؟", ["المبيعات فقط", "عدد العمال", "المركز المالي", "الأرباح فقط"], 2, "سهل"],
    ["الإيرادات تزيد؟", ["الأصول الثابتة فقط", "حقوق الملكية", "الخصوم دائمًا", "المصروفات"], 1, "سهل"],
    ["المصروف يقلل؟", ["صافي الربح", "الإيراد", "رأس المال المدفوع مباشرة", "عدد العملاء"], 0, "سهل"],
    ["حساب الصندوق (النقدية) من حسابات؟", ["الخصوم", "حقوق الملكية", "المصروفات", "الأصول"], 3, "متوسط"],
    ["الخصوم المتداولة تستحق خلال؟", ["لا تستحق أبدًا", "خمس سنوات دائمًا", "سنة أو أقل", "عشر سنوات"], 2, "متوسط"],
    ["الإهلاك يوزع تكلفة الأصل على؟", ["عمر الشركة كله دائمًا", "عمره الإنتاجي", "يوم واحد", "سنة الشراء فقط"], 1, "متوسط"],
    ["قيد اليومية يسجل العملية بـ؟", ["طرف مدين وطرف دائن", "طرف واحد", "ثلاثة أطراف دائمًا", "بدون مبالغ"], 0, "متوسط"],
    ["رأس المال الافتتاحي يظهر في؟", ["الخصوم المتداولة", "المصروفات", "الإيرادات", "حقوق الملكية"], 3, "متوسط"],
    ["المخزون آخر المدة يظهر في؟", ["حقوق الملكية", "المصروفات", "الأصول المتداولة", "الخصوم"], 2, "صعب"],
    ["صافي الربح = الإيرادات − ؟", ["رأس المال", "المصروفات", "الأصول", "الخصوم"], 1, "صعب"],
    ["الدائنون هم؟", ["من لهم مستحقات على المنشأة", "عملاء المنشأة", "ملاك المنشأة", "موظفو المنشأة"], 0, "صعب"],
    ["المدينون هم؟", ["موردو المنشأة", "ملاكها", "بنوكها فقط", "من عليهم مستحقات للمنشأة"], 3, "صعب"],
    ["ميزان المراجعة يهدف إلى التأكد من؟", ["عدد الموظفين", "قيمة المخزون فقط", "توازن المدين والدائن", "زيادة الأرباح"], 2, "صعب"],
  ],
  "إدارة الأعمال": [
    ["أول وظائف الإدارة؟", ["التخطيط", "الرقابة", "التوجيه", "التنظيم فقط"], 0, "سهل"],
    ["التسويق يهتم أساسًا بـ؟", ["المخزون فقط", "الضرائب فقط", "الأجور فقط", "احتياجات العميل"], 3, "سهل"],
    ["الهيكل التنظيمي يوضح؟", ["الأرباح", "عدد المنتجات", "العلاقات والمسؤوليات", "الأسعار"], 2, "سهل"],
    ["القيادة تعني؟", ["الرقابة المالية فقط", "التأثير في الآخرين لتحقيق الأهداف", "إصدار الأوامر فقط", "العقاب"], 1, "سهل"],
    ["اتخاذ القرار يبدأ بـ؟", ["تحديد المشكلة", "تنفيذ الحل", "تقييم النتائج", "اختيار البديل"], 0, "سهل"],
    ["الرقابة تهدف إلى؟", ["منع التخطيط", "زيادة المصروفات", "تقليل الإنتاج", "التأكد من تحقيق الأهداف وتصحيح الانحرافات"], 3, "متوسط"],
    ["الموارد البشرية تهتم بـ؟", ["المباني", "المواد الخام فقط", "العاملين وتطويرهم", "الآلات فقط"], 2, "متوسط"],
    ["الجودة الشاملة تركز على؟", ["تقليل العمال", "رضا العميل والتحسين المستمر", "السعر فقط", "السرعة فقط"], 1, "متوسط"],
    ["ريادة الأعمال تعني؟", ["إنشاء مشروع مبتكر وتحمل المخاطرة", "العمل الحكومي فقط", "التجارة التقليدية فقط", "الاستثمار الآمن دائمًا"], 0, "متوسط"],
    ["دراسة الجدوى تبحث؟", ["نتائج المشروع بعد انتهائه", "أسماء المنافسين فقط", "رواتب الموظفين فقط", "إمكانية نجاح المشروع قبل تنفيذه"], 3, "متوسط"],
    ["المزيج التسويقي يشمل؟", ["التمويل فقط", "الموارد البشرية فقط", "المنتج والسعر والترويج والتوزيع", "الإنتاج فقط"], 2, "صعب"],
    ["التنظيم يعني؟", ["تحفيز العاملين فقط", "توزيع المهام والمسؤوليات", "وضع الأهداف فقط", "قياس الأداء"], 1, "صعب"],
    ["التحفيز يهدف إلى؟", ["رفع دافعية العاملين", "تقليل الأجور", "زيادة الرقابة", "منع الإجازات"], 0, "صعب"],
    ["الإدارة الاستراتيجية تنظر إلى؟", ["اليوم الواحد", "الأسبوع فقط", "الماضي فقط", "المدى الطويل"], 3, "صعب"],
    ["نقطة التعادل هي حيث؟", ["تتوقف المبيعات", "تنتهي التكاليف", "تتساوى الإيرادات مع التكاليف", "تزيد الأرباح لأقصى حد"], 2, "صعب"],
  ],
  "علم النفس": [
    ["مؤسس مدرسة التحليل النفسي؟", ["فرويد", "بافلوف", "واطسون", "باندورا"], 0, "سهل"],
    ["التعلم بالملاحظة ارتبط بـ؟", ["فرويد", "يونج", "أدلر", "باندورا"], 3, "سهل"],
    ["الدافعية تعني؟", ["الانتباه فقط", "الذكاء", "محرك السلوك وموجهه", "النسيان"], 2, "سهل"],
    ["الاشتراط الكلاسيكي ارتبط بتجارب؟", ["ماسلو", "بافلوف", "سكنر", "ثورندايك"], 1, "سهل"],
    ["التعزيز الإيجابي يعني؟", ["تقديم مكافأة بعد السلوك", "العقاب", "تجاهل السلوك", "حذف المكافأة"], 0, "سهل"],
    ["هرم الاحتياجات وضعه؟", ["فرويد", "بياجيه", "واطسون", "ماسلو"], 3, "متوسط"],
    ["الذكاء الانفعالي يشمل؟", ["السرعة في الحساب", "قوة الذاكرة فقط", "فهم المشاعر وإدارتها", "الحفظ فقط"], 2, "متوسط"],
    ["الإدراك هو؟", ["التذكر فقط", "تفسير المثيرات الحسية", "استقبال المثير فقط", "النوم"], 1, "متوسط"],
    ["الذاكرة قصيرة المدى تحتفظ بالمعلومات؟", ["لفترة وجيزة", "مدى الحياة", "سنة كاملة دائمًا", "لا تحتفظ بشيء"], 0, "متوسط"],
    ["الشخصية هي؟", ["المظهر الخارجي فقط", "الذكاء فقط", "المزاج المؤقت فقط", "نمط ثابت نسبيًا من السلوك والتفكير"], 3, "متوسط"],
    ["القلق الزائد قد يؤثر سلبًا على؟", ["لون العين", "فصيلة الدم", "التركيز والأداء", "الطول"], 2, "صعب"],
    ["التعلم هو؟", ["التعب", "تغير شبه دائم في السلوك نتيجة الخبرة", "النمو الجسمي", "النضج فقط"], 1, "صعب"],
    ["الاتجاه النفسي يتكون من مكونات؟", ["معرفية ووجدانية وسلوكية", "جسمية فقط", "وراثية فقط", "اجتماعية فقط"], 0, "صعب"],
    ["المراهقة مرحلة تتميز بـ؟", ["الاعتماد الكامل", "الشيخوخة", "الطفولة المبكرة", "البحث عن الهوية"], 3, "صعب"],
    ["الصحة النفسية تعني؟", ["الذكاء المرتفع فقط", "الهدوء الدائم", "التوافق مع النفس والمجتمع", "غياب المرض الجسمي فقط"], 2, "صعب"],
  ],
  "العلوم المتكاملة": [
    ["المنتج الرئيسي في عملية البناء الضوئي؟", ["الجلوكوز والأكسجين", "ثاني أكسيد الكربون", "الماء فقط", "النيتروجين"], 0, "سهل"],
    ["الغاز الأكثر وفرة في الغلاف الجوي؟", ["الأكسجين", "ثاني أكسيد الكربون", "الأرجون", "النيتروجين"], 3, "سهل"],
    ["دورة الماء في الطبيعة تشمل؟", ["التحلل فقط", "الترسيب فقط", "التبخر والتكاثف والهطول", "الاحتراق فقط"], 2, "سهل"],
    ["الكائنات المحللة في النظام البيئي؟", ["الطحالب فقط", "البكتيريا والفطريات", "النباتات الخضراء", "الحيوانات المفترسة"], 1, "سهل"],
    ["طبقة الأوزون تحمي الأرض من؟", ["الأشعة فوق البنفسجية", "المطر", "الرياح", "الزلازل"], 0, "سهل"],
    ["الاحتباس الحراري يزداد بسبب زيادة؟", ["الأكسجين", "النيتروجين", "بخار الماء فقط", "ثاني أكسيد الكربون"], 3, "متوسط"],
    ["الموارد غير المتجددة مثالها؟", ["الرياح", "الماء المتجدد", "البترول", "الشمس"], 2, "متوسط"],
    ["التربة تتكون أساسًا من؟", ["معادن نقية فقط", "فتات الصخور ومواد عضوية", "بلاستيك", "زجاج"], 1, "متوسط"],
    ["الزلازل تحدث غالبًا بسبب؟", ["حركة الصفائح التكتونية", "المطر الغزير", "الرياح", "المد والجزر"], 0, "متوسط"],
    ["السلسلة الغذائية تبدأ عادة بـ؟", ["المستهلكات", "المحللات", "الإنسان", "المنتجات (النباتات)"], 3, "متوسط"],
    ["تلوث الماء قد يسبب؟", ["نقاء الماء", "زيادة الأسماك دائمًا", "انتشار الأمراض", "زيادة الأكسجين"], 2, "صعب"],
    ["الطاقة الشمسية طاقة؟", ["نووية", "متجددة ونظيفة", "غير متجددة", "ملوثة دائمًا"], 1, "صعب"],
    ["الغلاف الصخري يشمل؟", ["القشرة الأرضية والجزء العلوي من الوشاح", "الغلاف الجوي", "المحيطات", "الكائنات الحية"], 0, "صعب"],
    ["إعادة التدوير تهدف إلى؟", ["زيادة التلوث", "استهلاك الطاقة أكثر", "حرق المخلفات", "تقليل النفايات وحفظ الموارد"], 3, "صعب"],
    ["التنوع الحيوي يعني؟", ["تنوع الصخور فقط", "اختلاف المناخ فقط", "تنوع الكائنات الحية في النظام البيئي", "عدد البشر فقط"], 2, "صعب"],
  ],
  "الفلسفة والمنطق": [
    ["الفلسفة تعني لغويًا؟", ["حب الحكمة", "حب المال", "فن الخطابة", "علم الفلك"], 0, "سهل"],
    ["مؤسس المنطق الصوري؟", ["أفلاطون", "سقراط", "ديكارت", "أرسطو"], 3, "سهل"],
    ["القضية الحملية تتكون من؟", ["سؤال وجواب", "مقدمة ونتيجة فقط", "موضوع ومحمول", "فعل وفاعل فقط"], 2, "سهل"],
    ["الاستدلال الاستنباطي ينتقل من؟", ["الحس إلى الخيال", "العام إلى الخاص", "الخاص إلى العام", "الصدفة إلى اليقين"], 1, "سهل"],
    ["الاستقراء يعتمد على؟", ["ملاحظة حالات جزئية للوصول لتعميم", "قاعدة عامة جاهزة", "الوحي", "التخمين"], 0, "سهل"],
    ["سقراط اشتهر بـ؟", ["الكتابة الكثيرة", "الخطابة السياسية", "علم الفلك", "الحوار والتوليد"], 3, "متوسط"],
    ["ديكارت قال: أنا أفكر إذن؟", ["أنا غني", "أنا صامت", "أنا موجود", "أنا نائم"], 2, "متوسط"],
    ["الأخلاق تبحث في؟", ["اللغة فقط", "الخير والشر والسلوك الإنساني", "الطبيعة فقط", "الأعداد"], 1, "متوسط"],
    ["المغالطة المنطقية هي؟", ["خطأ في الاستدلال", "حجة صحيحة", "برهان رياضي", "تعريف دقيق"], 0, "متوسط"],
    ["القياس المنطقي يتكون من؟", ["مقدمة واحدة", "ثلاث نتائج", "سؤالين", "مقدمتين ونتيجة"], 3, "متوسط"],
    ["التفكير الناقد يعني؟", ["تصديق كل شيء", "الجدل فقط", "فحص الأفكار والأدلة قبل قبولها", "رفض كل شيء"], 2, "صعب"],
    ["المنهج العلمي يبدأ بـ؟", ["التعميم المباشر", "الملاحظة وتحديد المشكلة", "النتيجة النهائية", "النشر"], 1, "صعب"],
    ["الفرض العلمي هو؟", ["تفسير مؤقت قابل للاختبار", "حقيقة نهائية", "رأي شخصي", "قانون ثابت"], 0, "صعب"],
    ["الذكاء الاصطناعي يثير قضايا أخلاقية مثل؟", ["لون الأجهزة", "سرعة الإنترنت فقط", "حجم الشاشة", "الخصوصية والمسؤولية"], 3, "صعب"],
    ["الحرية عند الفلاسفة ترتبط بـ؟", ["غياب القانون تمامًا", "الأنانية", "المسؤولية", "الفوضى"], 2, "صعب"],
  ],
  "اللغة الأجنبية الثانية": [
    ["«Bonjour» تعني بالفرنسية؟", ["صباح الخير / مرحبًا", "وداعًا", "شكرًا", "من فضلك"], 0, "سهل"],
    ["«Merci» تعني؟", ["مرحبًا", "نعم", "لا", "شكرًا"], 3, "سهل"],
    ["«Je» ضمير يعني؟", ["هو", "نحن", "أنا", "أنت"], 2, "سهل"],
    ["«Nous» تعني؟", ["هم", "نحن", "أنا", "هي"], 1, "سهل"],
    ["«École» تعني؟", ["مدرسة", "بيت", "كتاب", "قلم"], 0, "سهل"],
    ["«Livre» تعني؟", ["مدرسة", "باب", "نافذة", "كتاب"], 3, "متوسط"],
    ["تصريف «être» مع «je»؟", ["est", "sommes", "suis", "es"], 2, "متوسط"],
    ["تصريف «avoir» مع «tu»؟", ["avons", "as", "ai", "a"], 1, "متوسط"],
    ["«Oui» تعني؟", ["نعم", "لا", "ربما", "أبدًا"], 0, "متوسط"],
    ["«Non» تعني؟", ["نعم", "دائمًا", "أحيانًا", "لا"], 3, "متوسط"],
    ["«Chat» تعني؟", ["طائر", "حصان", "قط", "كلب"], 2, "صعب"],
    ["«Maison» تعني؟", ["حديقة", "بيت", "شارع", "مدينة"], 1, "صعب"],
    ["أداة التعريف للمؤنث المفرد؟", ["la", "le", "les", "un"], 0, "صعب"],
    ["«Aujourd'hui» تعني؟", ["غدًا", "أمس", "الآن فقط", "اليوم"], 3, "صعب"],
    ["«S'il vous plaît» تعني؟", ["عفوًا", "إلى اللقاء", "من فضلك", "شكرًا جزيلًا"], 2, "صعب"],
  ],
};
const FALLBACK_QUESTIONS = [
  ['أفضل طريقة تبدأ بيها مذاكرة درس جديد؟', ['قراءة العناوين والأهداف أولًا', 'حفظ آخر صفحة', 'تخطي الدرس', 'البدء من الامتحان'], 0, 'سهل'],
  ['بعد الشرح، تثبيت المعلومة بيكون بـ؟', ['حل أسئلة', 'النوم فورًا', 'تغيير المادة', 'نسيان الدرس'], 0, 'سهل'],
  ['لو وقفت في سؤال، تعمل إيه؟', ['ترجع للشرح وتجرب تاني', 'تسيبه خالص', 'تخمن وخلاص', 'تقفل التطبيق'], 0, 'سهل'],
  ['المذاكرة الفعالة تعتمد على؟', ['الفهم ثم التدريب', 'الحفظ الأعمى', 'السرعة فقط', 'الكسل'], 0, 'سهل'],
  ['أهم حاجة قبل الامتحان؟', ['مراجعة الأخطاء السابقة', 'مذاكرة مادة جديدة تمامًا', 'السهر طول الليل', 'ترك الأسئلة الصعبة'], 0, 'سهل'],
  ['تلخيص الدرس في نقاط يساعد على؟', ['المراجعة السريعة', 'النسيان', 'إضاعة الوقت', 'التشتت'], 0, 'متوسط'],
  ['حل أسئلة بمستويات متدرجة يفيد في؟', ['بناء المهارة خطوة خطوة', 'التعقيد فقط', 'لا شيء', 'الحفظ'], 0, 'متوسط'],
  ['عند الخطأ في سؤال، الأفضل؟', ['فهم سبب الخطأ', 'تجاهله', 'حذف الدرس', 'لوم الامتحان'], 0, 'متوسط'],
  ['تنظيم وقت المذاكرة يكون بـ؟', ['خطة يومية واقعية', 'مذاكرة عشوائية', 'تأجيل دائم', 'ضغط ليلة الامتحان فقط'], 0, 'متوسط'],
  ['المراجعة المتباعدة تعني؟', ['مراجعة على فترات متزايدة', 'مراجعة مرة واحدة', 'عدم المراجعة', 'مراجعة قبل النوم فقط'], 0, 'متوسط'],
  ['أفضل مؤشر على إتقان درس؟', ['حل أسئلة جديدة بدون مساعدة', 'قراءته مرة', 'حفظ عنوانه', 'مشاهدة الفيديو فقط'], 0, 'صعب'],
  ['ربط المعلومة الجديدة بمعلومة قديمة يساعد على؟', ['التذكر والفهم العميق', 'النسيان', 'التشتت', 'البطء'], 0, 'صعب'],
  ['في الامتحان، ابدأ بـ؟', ['الأسئلة السهلة ثم الصعبة', 'أصعب سؤال', 'آخر سؤال دائمًا', 'التخمين'], 0, 'صعب'],
  ['إدارة وقت الامتحان تعني؟', ['توزيع الوقت على الأسئلة', 'حل سؤال واحد طويلًا', 'ترك نصف الامتحان', 'الانتهاء بسرعة بدون مراجعة'], 0, 'صعب'],
  ['بعد الامتحان، تحليل الأخطاء يفيد في؟', ['عدم تكرارها في الامتحان الجاي', 'الإحباط فقط', 'لا شيء', 'نسيان المادة'], 0, 'صعب'],
];
const questionsFor = subj => QUESTION_BANK[subj] || FALLBACK_QUESTIONS;
function pickQuestions(subject, seedStr, count) {
  const bank = questionsFor(subject);
  const rng = seededRng(seedStr);
  const idx = bank.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, count).map(i => {
    const [q, opts, correct, level] = bank[i];
    return { subject, q, opts, correct, level: level || 'متوسط' };
  });
}
function openStage(s, stage) {
  const done = me.progress.some(x => x.subject === s && x.stage === stage);
  if (!done && stage > me.unlockedStages && stage < 21) {
    toast(me.unlockedStages ? 'المرحلة دي مقفولة على باقتك — رقّي الباقة 🔒' : 'ذاكر مقفول — اشترك في باقة عشان تفتح المحاضرات 🔒');
    return go(me.unlockedStages ? 'zaker' : 'packages');
  }
  currentSubject = s; currentStage = stage; view = 'stage'; renderShell(); window.scrollTo(0, 0);
}
// ===== محرك الأسئلة بأسلوب لعبة (تصميم ٢): قلوب + سلسلة حماس + كروت ملونة =====
let quizState = null;
const stagePracticeDone = new Set();
function heartsHtml(hearts) {
  return [1, 2, 3].map(i => `<span class="heart ${i <= hearts ? '' : 'lost'}">❤️</span>`).join('');
}
function startGamifiedQuiz(args) {
  quizState = { ...args, idx: 0, answers: [], hearts: 3, streak: 0, bestStreak: 0,
    points: 0, startedAt: Date.now(), timer: null, locked: false, finished: false };
  renderQuizQuestion();
  if (args.timeLimitSec) {
    quizState.timer = setInterval(() => {
      const left = args.timeLimitSec - Math.floor((Date.now() - quizState.startedAt) / 1000);
      const el = document.getElementById('quizTimer');
      if (!el || quizState.finished) { clearInterval(quizState.timer); return; }
      el.textContent = `⏱ ${Math.max(0, Math.floor(left / 60))}:${String(Math.max(0, left % 60)).padStart(2, '0')}`;
      if (left <= 0) finishQuiz(true);
    }, 500);
  }
  document.getElementById(args.containerId)?.scrollIntoView({ behavior: 'smooth' });
}
function renderQuizQuestion() {
  const st = quizState, item = st.qs[st.idx];
  const box = document.getElementById(st.containerId);
  if (!box || !item) return;
  const pct = Math.round(st.idx / st.qs.length * 100);
  box.innerHTML = `<section class="card anim quiz-card">
    <div class="quiz-top">
      <span class="hearts" title="قلوبك">${heartsHtml(st.mode === 'exam' ? 3 : st.hearts)}</span>
      <span class="streak">🔥 ${st.mode === 'exam' ? st.idx : st.streak}</span>
      ${st.mode === 'exam' ? '<span class="badge">محاولة واحدة بس</span>' : `<span class="badge">⭐ ${st.points}</span>`}
      ${st.timeLimitSec ? `<span class="badge warn" id="quizTimer">⏱ ${Math.floor(st.timeLimitSec / 60)}:00</span>` : ''}
    </div>
    <div class="progressbar slim"><i style="width:${pct}%"></i></div>
    <p class="small">سؤال ${st.idx + 1} من ${st.qs.length}${item.subject ? ' · ' + esc(item.subject) : ''}
      <span class="badge level-${esc(item.level || 'متوسط')}">${esc(item.level || 'متوسط')}</span></p>
    <h3 class="quiz-question">${esc(item.q)}</h3>
    <div class="quiz-options">
      ${item.opts.map((o, oi) => `<button class="quiz-answer opt-c${oi % 4}" id="qa${oi}" onclick="answerQuiz(${oi})">
        <span class="opt-letter">${'أبجد'[oi] || oi + 1}</span> ${esc(o)}</button>`).join('')}
    </div>
    <div id="quizFeedback"></div>
  </section>`;
}
function answerQuiz(oi) {
  const st = quizState;
  if (!st || st.locked || st.finished) return;
  st.locked = true;
  const item = st.qs[st.idx];
  const correct = oi === item.correct;
  st.answers[st.idx] = oi;
  if (correct) {
    st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak);
    st.points += 10 + Math.min(10, (st.streak - 1) * 2);
  } else {
    st.streak = 0;
    if (st.mode !== 'exam') st.hearts = Math.max(0, st.hearts - 1);
  }
  const fb = document.getElementById('quizFeedback');
  if (st.mode === 'exam') {
    // الامتحان الشهري: من غير كشف الإجابة لحد التسليم (عشان باقي النماذج)
    document.getElementById('qa' + oi)?.classList.add('picked');
    setTimeout(() => nextQuiz(), 380);
    return;
  }
  item.opts.forEach((_, k) => {
    const el = document.getElementById('qa' + k);
    if (!el) return;
    el.disabled = true;
    if (k === item.correct) el.classList.add('right');
    else if (k === oi) el.classList.add('wrong');
  });
  const last = st.idx >= st.qs.length - 1;
  if (fb) fb.innerHTML = `<div class="quiz-feedback ${correct ? 'ok' : 'bad'}">
    ${correct ? `✅ إجابة صح! ${st.streak >= 2 ? '🔥 سلسلة حماس ' + st.streak : ''}` :
      `❌ غلط — الصح: ${esc(item.opts[item.correct])} ${st.hearts > 0 ? '· فاضلك ' + st.hearts + ' ❤️' : ''}`}
    ${item.why ? `<div class="quiz-why">💡 ${esc(item.why)}</div>` : ''}
    </div>
    <button class="btn big" style="width:100%" onclick="nextQuiz()">${st.hearts <= 0 ? 'شوف النتيجة' : last ? 'خلّص وشوف النتيجة 🏁' : 'السؤال اللي بعده ▶'}</button>`;
  const top = document.querySelector('.quiz-top');
  if (top) top.innerHTML = `<span class="hearts">${heartsHtml(st.hearts)}</span>
    <span class="streak">🔥 ${st.streak}</span><span class="badge">⭐ ${st.points}</span>`;
}
function nextQuiz() {
  const st = quizState;
  if (!st || st.finished) return;
  if (st.mode !== 'exam' && st.hearts <= 0) return finishQuiz(false);
  st.idx++; st.locked = false;
  if (st.idx >= st.qs.length) return finishQuiz(false);
  renderQuizQuestion();
}
function finishQuiz(timedOut) {
  const st = quizState;
  if (!st || st.finished) return;
  st.finished = true;
  clearInterval(st.timer);
  let score = 0;
  st.qs.forEach((item, i) => { if (st.answers[i] === item.correct) score++; });
  const total = st.qs.length;
  const duration = Math.floor((Date.now() - st.startedAt) / 1000);
  const failed = st.mode !== 'exam' && st.hearts <= 0 && score < Math.ceil(total * 0.6);
  const stars = score === total ? '⭐⭐⭐' : score >= total * 0.7 ? '⭐⭐' : score >= total * 0.4 ? '⭐' : '💪';
  const box = document.getElementById(st.containerId);
  if (box) box.innerHTML = `<section class="card center anim quiz-card">
    <div class="quiz-result-art">${failed ? '💔' : '🏆'}</div>
    <h3>${esc(st.title)} — ${timedOut ? 'الوقت خلص ⏱' : failed ? 'القلوب خلصت' : 'خلصت!'}</h3>
    <div class="price">${score} / ${total}</div>
    <p>${stars} · نقاط الأسئلة ⭐ ${st.points} · أطول سلسلة حماس 🔥 ${st.bestStreak}</p>
    ${st.mode === 'exam' ? `<div style="text-align:right">${st.qs.map((item, i) =>
      `<p class="small">${st.answers[i] === item.correct ? '✅' : '❌'} ${i + 1}. ${esc(item.q)}<br>
       الصح: <b>${esc(item.opts[item.correct])}</b>${item.why ? '<br>💡 ' + esc(item.why) : ''}</p>`).join('')}</div>` : ''}
    <div id="quizAfter"></div>
    ${failed ? `<button class="btn big" style="width:100%" onclick="retryQuiz()">حاول تاني بقلوب جديدة ❤️</button>` : ''}
  </section>`;
  if (typeof st.onFinish === 'function')
    st.onFinish({ score, total, duration, points: st.points, failed, timedOut });
}
function retryQuiz() {
  const st = quizState;
  if (!st) return;
  const { containerId, title, qs, mode, timeLimitSec, onFinish } = st;
  startGamifiedQuiz({ containerId, title, qs, mode, timeLimitSec, onFinish });
}

// ===== صفحة المحاضرة: تصميم ٢ — خط زمني لأجزاء الدرس =====
function stageHtml() {
  const subj = currentSubject, stage = currentStage;
  const done = me.progress.some(x => x.subject === subj && x.stage === stage);
  const practiced = stagePracticeDone.has(subj + ':' + stage);
  const examUnlocked = done || practiced;
  const pct = done ? 100 : practiced ? 60 : 25;
  const parts = [
    ['🎯', 'المقدمة', 'هنتعلم إيه في المحاضرة دي وليه', done ? 'done' : 'done', "document.getElementById('partIntro').scrollIntoView({behavior:'smooth'})"],
    ['🎬', 'شرح الدرس', 'فيديو الشرح + الشرح المكتوب', done ? 'done' : 'current', "document.getElementById('partExplain').scrollIntoView({behavior:'smooth'})"],
    ['✏️', 'أمثلة محلولة', 'تطبيق خطوة بخطوة', done ? 'done' : 'todo', "document.getElementById('partExamples').scrollIntoView({behavior:'smooth'})"],
    ['📄', 'المذكرة', 'ملخص الدرس للتحميل والمراجعة', done ? 'done' : 'todo', "downloadNotes()"],
    ['🎮', 'أسئلة وواجب', 'تدريب بأسلوب لعبة: قلوب وحماس ونقاط', done || practiced ? 'done' : 'todo', "startStagePractice()"],
    ['📝', 'امتحان المحاضرة', examUnlocked ? 'امتحان ١٠ أسئلة — عدّي ٦٠٪ وكمّل المرحلة' : 'مقفول لحد ما تحل الأسئلة والواجب', done ? 'done' : examUnlocked ? 'current' : 'locked', "startStageExam()"],
  ];
  const stateLabel = { done: '✅ منجز', current: '▶ جارٍ الآن', todo: 'التالي', locked: '🔒 مقفول' };
  const lesson = lessonFor(subj, stage);
  const solved = questionsFor(subj)[stage % questionsFor(subj).length];
  return `<button class="linkbtn" onclick="openSubject(${jsq(subj)})">→ رجوع لمحاضرات ${esc(subj)}</button>
  ${videoHtml(lesson, subj, stage)}
  <section class="points-treasure anim">
    <div style="flex:1"><h3>⭐ نقاطك: ${me.user.points} · تقدمك في المحاضرة ${pct}٪</h3>
      <div class="progressbar slim gold"><i style="width:${pct}%"></i></div>
      <small class="small">${done ? 'المحاضرة منجزة ✅ تقدر تراجعها في أي وقت' : 'كمّل أجزاء الدرس بالترتيب واكسب من ٥ لـ٥٠ نقطة ⭐'}</small></div>
    <span class="badge">${done ? '✅ منجزة' : '🔥 كمّل'}</span>
  </section>
  <section class="card anim"><h3 style="margin-top:0">🗂️ أجزاء الدرس</h3>
    <div class="timeline">
    ${parts.map(([icon, title, desc, state, act], i) => `
      <button class="tl-part ${state}" style="animation-delay:${i * 70}ms" onclick="${act}">
        <span class="tl-dot">${state === 'done' ? '✅' : state === 'locked' ? '🔒' : icon}</span>
        <span class="tl-text"><b>${i + 1}. ${title}</b><small>${desc}</small></span>
        <span class="badge ${state === 'locked' ? 'warn' : ''}">${stateLabel[state]}</span>
      </button>`).join('')}
    </div>
    <div class="row" style="margin-top:12px">
      <button class="btn alt" onclick="downloadNotes()">📄 المذكرة</button>
      <button class="btn alt" onclick="startStagePractice()">🎮 أسئلة وواجب</button>
      <button class="btn" id="stageExamBtn" ${examUnlocked ? '' : 'disabled'} onclick="startStageExam()">📝 امتحان المحاضرة</button>
    </div>
  </section>
  <div id="quizArea"></div>
  <div id="stageComplete"></div>
  ${lesson ? `
  <section class="card anim lesson-body" id="partIntro"><h3 style="margin-top:0">🎯 هنتعلم إيه؟</h3>
    ${paras(lesson.intro)}
    <ul class="lesson-list">${(lesson.goals||[]).map(g=>`<li>✅ ${esc(g)}</li>`).join('')}</ul></section>
  <section class="card anim lesson-body" id="partExplain"><h3 style="margin-top:0">📖 الشرح بالتفصيل</h3>
    ${(lesson.sections||[]).map(sec=>`<h4 class="lesson-h">${esc(sec.h)}</h4>${paras(sec.body)}${sec.example?`<div class="lesson-example">✏️ <b>مثال محلول:</b>${paras(sec.example)}</div>`:''}`).join('')}
    <h4 class="lesson-h">⭐ أهم الأفكار</h4>
    <ul class="lesson-list">${(lesson.keyIdeas||[]).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>
    <h4 class="lesson-h">⚠️ أخطاء شائعة</h4>
    <ul class="lesson-list">${(lesson.commonMistakes||[]).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>
    <div class="row"><button class="btn alt" onclick="downloadNotes()">📄 نزّل المذكرة</button>
    <button class="btn alt" onclick="startStagePractice()">🎮 الأسئلة والواجب (${(lesson.questions||[]).length} سؤال)</button></div>
  </section>
  <section class="card anim lesson-body" id="partExamples"><h3 style="margin-top:0">📄 المذكرة الملخصة</h3>
    <pre class="lesson-summary">${esc(lesson.summary||'')}</pre>
    <button class="btn" onclick="downloadNotes()">📥 تحميل المذكرة</button></section>`
  : `
  <section class="card anim" id="partIntro"><h3 style="margin-top:0">🎯 المقدمة</h3>
    <p>في محاضرة ${stage} من ${esc(subj)} هنبني على اللي فات خطوة خطوة: شرح بسيط، أمثلة محلولة، وبعدين تدريب وامتحان محاضرة يطمنك إنك فهمت.</p></section>
  <section class="card anim" id="partExplain"><h3 style="margin-top:0">📖 الشرح</h3>
    <p>شرح المحاضرة ${stage} من ${esc(subj)} بيتبني دلوقتي درس درس بأسلوبنا، وفيديو الشرح هيظهر فوق أول ما يجهز. لحد ما يجهز، راجع أساسيات المادة من الأمثلة والأسئلة تحت.</p></section>
  <section class="card anim" id="partExamples"><h3 style="margin-top:0">✏️ مثال محلول</h3>
    <p><b>${esc(solved[0])}</b></p>
    <p>الإجابة: <b>${esc(solved[1][solved[2]])}</b> — فكّر في المطلوب الأول، واستبعد الاختيارات البعيدة، وبعدين اختار الأقرب للصواب.</p></section>`}`;
}
function downloadNotes() {
  const subj = currentSubject, stage = currentStage;
  const lesson = lessonFor(subj, stage);
  let text, name;
  if (lesson) {
    text = `فهمها سهلة — مذكرة ${subj} — ${gradeName(me.user.grade)}\n${lesson.unit}\n${lesson.title}\nشرح بسيط وامتحان يطمنك\n\nأهداف الدرس:\n` +
      (lesson.goals||[]).map(g=>'- '+g).join('\n') + `\n\nالملخص:\n${lesson.summary||''}\n\nأهم الأفكار:\n` +
      (lesson.keyIdeas||[]).map(x=>'- '+x).join('\n') + `\n\nأخطاء شائعة:\n` +
      (lesson.commonMistakes||[]).map(x=>'- '+x).join('\n') +
      `\n\nأسئلة تثبيت (بالإجابات والشرح):\n` +
      (lesson.questions||[]).map((q,i)=>`${i+1}. [${q.level}] ${q.q}\n   الإجابة: ${q.opts[q.correct]}\n   ليه؟ ${q.why||''}`).join('\n\n');
    name = `مذكرة-${lesson.title}.txt`;
  } else {
    const qs = questionsFor(subj).slice(0, 5);
    text = `فهمها سهلة — مذكرة ${subj} — المحاضرة ${stage}\nشرح بسيط وامتحان يطمنك\n\nأسئلة تثبيت:\n` +
      qs.map((x, i) => `${i + 1}. ${x[0]}\n   الإجابة: ${x[1][x[2]]}`).join('\n') +
      `\n\nالمذكرة الكاملة بالشرح التفصيلي بتتبني درس درس وهتتحدث هنا.`;
    name = `مذكرة-${subj}-محاضرة-${stage}.txt`;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff'+text], { type: 'text/plain;charset=utf-8' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('نزلت المذكرة 📄');
}
function startStagePractice() {
  const subj = currentSubject, stage = currentStage;
  startGamifiedQuiz({
    containerId: 'quizArea', title: 'أسئلة وواجب المحاضرة', mode: 'practice',
    qs: (lessonFor(subj, stage)?.questions || pickQuestions(subj, subj + '|' + stage + '|practice', 5)).map(q => ({ subject: subj, ...q })),
    onFinish: ({ failed }) => {
      if (failed) return;
      stagePracticeDone.add(subj + ':' + stage);
      const btn = document.getElementById('stageExamBtn');
      if (btn) btn.disabled = false;
      const after = document.getElementById('quizAfter');
      if (after) after.innerHTML = `<button class="btn big" style="width:100%" onclick="startStageExam()">افتح امتحان المحاضرة 📝</button>`;
      toast('أحسنت! امتحان المحاضرة اتفتح لك 📝');
    },
  });
}
function startStageExam() {
  const subj = currentSubject, stage = currentStage;
  const done = me.progress.some(x => x.subject === subj && x.stage === stage);
  if (!done && !stagePracticeDone.has(subj + ':' + stage))
    return toast('حل الأسئلة والواجب الأول عشان يفتح امتحان المحاضرة 🔒');
  startGamifiedQuiz({
    containerId: 'quizArea', title: 'امتحان المحاضرة', mode: 'practice', timeLimitSec: (lessonFor(subj, stage) ? 10 : 5) * 60,
    qs: (lessonFor(subj, stage)?.exam || pickQuestions(subj, subj + '|' + stage + '|exam', 5)).map(q => ({ subject: subj, ...q })),
    onFinish: ({ score, total, failed }) => {
      const pass = !failed && score >= Math.ceil(total * 0.6);
      const after = document.getElementById('quizAfter');
      if (pass && after) after.innerHTML =
        `<button class="btn big" style="width:100%" onclick="completeStage(${jsq(subj)},${stage})">عدّيت الامتحان 🎉 كمّل المرحلة وخد نقاطك ⭐</button>`;
      else if (after) after.innerHTML =
        `<p class="badge warn">محتاج ${Math.ceil(total * 0.6)} إجابات صح على الأقل — راجع الشرح وحاول تاني 💪</p>`;
    },
  });
}
async function completeStage(subject, stage) {
  try {
    const r = await api('/api/progress/complete', { method: 'POST', body: JSON.stringify({ subject, stage }) });
    toast(r.pointsEarned ? `🎉 كسبت ${r.pointsEarned} نقطة! رصيدك بقى ${r.balance ?? r.points} نقطة ⭐` : `المحاضرة دي منجزة قبل كده ✅ نقاطك ${r.points} ⭐`);
    me = await api('/api/me'); openSubject(subject);
  } catch (e) { toast(e.message); }
}
async function claimMagic() {
  try { const r = await api('/api/magic-box/claim', { method: 'POST', body: '{}' }); toast(r.message); me = await api('/api/me'); renderShell(); }
  catch (e) { toast(e.message); }
}
async function renderProfile() {
  me = await api('/api/me');
  const u = me.user;
  const all = u.allSubjects || u.subjects;
  const chosen = u.chosenSubjects && u.chosenSubjects.length ? u.chosenSubjects : all;
  document.getElementById('page').innerHTML = `
  <section class="continue-card anim"><div class="continue-text"><small>حسابي</small>
    <h2>👤 ${esc(u.name)}</h2>
    <small>${gradeName(u.grade)}${u.track ? ' — ' + esc(trackName(u.grade, u.track)) : ''}${u.specialization ? ' · تخصص: ' + esc(u.specialization) : ''} · ⭐ ${u.points} نقطة</small></div>
    <div class="continue-art">👤</div></section>
  <section class="card anim"><h3 style="margin-top:0">📚 موادي المختارة</h3>
    <p class="small">اختار المواد اللي عاوزها تظهر لك على المنصة، وشيل علامة أي مادة مش عاوزها (مثلًا الرياضيات). سعر الباقة زي ما هو ومش بيقل مهما قللت مواد.</p>
    <div class="chosen-grid" id="profileChosen">
      ${all.map(sub => `<label class="chosen-chip"><input type="checkbox" value="${esc(sub)}" ${chosen.includes(sub) ? 'checked' : ''}> ${esc(sub)}</label>`).join('')}
    </div>
    <button class="btn big" style="width:100%;margin-top:12px" onclick="saveChosenSubjects()">احفظ موادي ✅</button>
    <p class="small">مهام الشهر والامتحان الشهري بيتحسبوا على موادك المختارة بس.</p></section>
  <div class="card center"><button class="btn ghost" onclick="logout()">تسجيل الخروج</button></div>`;
}
async function saveChosenSubjects() {
  const picked = [...document.querySelectorAll('#profileChosen input:checked')].map(x => x.value);
  if (!picked.length) return toast('اختار مادة واحدة على الأقل');
  try {
    const r = await api('/api/profile/subjects', { method: 'POST',
      body: JSON.stringify({ chosenSubjects: picked }) });
    toast(r.message || 'اتحفظت موادك ✅');
    me = await api('/api/me');
    go('home');
  } catch (e) { toast(e.message); }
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

// ===== امتحن: الامتحان الشهري (دورة 28 يوم × 4 نماذج × 15 سؤال لكل مادة مختارة) =====
function examPrizesHtml() {
  return `<div class="prizes">
    <div class="prize gold-prize"><span>🥇</span><b>المركز الأول</b><small>الباقة الجامدة أوي مجانًا</small></div>
    <div class="prize"><span>🥈</span><b>المراكز 2 – 11</b><small>10 رابحين: الباقة المميزة مجانًا</small></div>
    <div class="prize"><span>🥉</span><b>المراكز 12 – 111</b><small>100 رابح: الباقة العادية مجانًا</small></div>
  </div><p class="small center">عدد الرابحين 111 في كل دورة — الترتيب بمجموع درجات النماذج، والجوائز بتتوزع من الإدارة بعد قفل الدورة.</p>`;
}
async function renderExam() {
  const d = await api('/api/monthly-exam');
  const cycle = d.cycle, tasks = d.tasks;
  const attemptOf = (subject, model) =>
    d.myAttempts.find(a => a.subject === subject && a.model === model);
  const closeDate = new Date(cycle.endsAt).toLocaleDateString('ar-EG',
    { day: 'numeric', month: 'long' });
  let action = '';
  if (!d.eligible) {
    action = `<section class="card anim"><h3 style="margin-top:0">🔒 الامتحان الشهري لسه مقفول</h3>
      <p>الشرط: تخلص <b>مهام الشهر</b> في كل موادك المختارة الأول.</p>
      <div>${tasks.perSubject.map(x => `<div class="stage">
        <span class="stage-num">${x.met ? '✅' : '⬜'}</span>
        <span style="flex:1"><b>${esc(x.subject)}</b><br>
        <small class="small">${x.met ? `خلصت ${x.completed} محاضرة` : 'لسه ما خلصتش أي محاضرة فيها'}</small></span>
        ${x.met ? '<span class="badge">تمام</span>' : `<button class="btn alt" onclick="openSubject(${jsq(x.subject)})">روح ذاكرها ▶</button>`}
      </div>`).join('')}</div>
      <p class="small">إجمالي محاضراتك المنجزة: <b>${tasks.total} من ${tasks.requiredTotal}</b> على الأقل
      ${tasks.missing.length ? `· فاضل مواد: <b>${tasks.missing.map(esc).join('، ')}</b>` : ''}</p>
      <button class="btn" onclick="go('home')">روح كمّل محاضراتك ▶</button></section>`;
  } else {
    action = `<section class="card anim"><h3 style="margin-top:0">✅ مهام الشهر خلصت — نماذجك جاهزة</h3>
      <p class="small">لكل مادة مختارة 4 نماذج، وكل نموذج 15 سؤال بمستويات سهل ومتوسط وصعب.
      المحاولة <b>مرة واحدة بس</b> لكل نموذج، والامتحان بيقفل أول يوم في الدورة الجديدة.</p>
      ${d.subjects.map(subject => `<div class="model-subject">
        <h4>${subjectMeta(subject)[0]} ${esc(subject)}</h4>
        <div class="models-grid">
        ${[1, 2, 3, 4].map(model => {
          const a = attemptOf(subject, model);
          return `<div class="model-card ${a ? 'done' : ''}">
            <b>نموذج ${model}</b><small>15 سؤال</small>
            ${a ? `<span class="badge">نتيجتك ${a.score} / ${a.total} ✅</span><small>المحاولة خلصت</small>`
                : `<button class="btn" onclick="startMonthlyModel(${jsq(subject)},${model},${cycle.monthKey})">ابدأ 📝</button>`}
          </div>`;
        }).join('')}
        </div></div>`).join('')}
    </section>`;
  }
  document.getElementById('page').innerHTML = `
  <section class="continue-card anim"><div class="continue-text"><small>امتحن — الامتحان الشهري</small>
    <h2>📝 نماذج الدورة الحالية</h2>
    <small>اليوم ${cycle.dayInCycle} من ${cycle.cycleDays} · فاضل ${cycle.daysLeft} يوم ويقفل الامتحان أول يوم في الدورة الجديدة (${closeDate})</small>
    <div class="progressbar"><i style="width:${cycle.dayInCycle / cycle.cycleDays * 100}%"></i></div>
    <small>${d.eligible ? 'الامتحان مفتوح لك ✅' : 'خلّص مهام الشهر عشان يفتح لك'}${d.myRank ? ` · مركزك الحالي ${d.myRank}` : ''}</small></div>
    <div class="continue-art">🏆</div></section>
  <div id="examArea">${action}</div>
  <section class="card anim"><h3 style="margin-top:0">🎁 جوائز الامتحان الشهري</h3>${examPrizesHtml()}</section>
  <section class="card anim"><h3 style="margin-top:0">🏆 ترتيب الدورة الحالية</h3>
    ${d.leaderboard.length ? d.leaderboard.map(a => `<div class="stage">
      <span class="stage-num">${a.rank}</span>
      <span style="flex:1"><b>${esc(a.name)}</b><br>
      <small class="small">امتحن ${a.models} نموذج${a.prize ? ' · جائزته: الباقة ' + esc(PACKAGES[a.prize]?.name || a.prize) + ' مجانًا' : ''}</small></span>
      <b>${a.score} / ${a.total}</b></div>`).join('')
      : '<p class="small">لسه محدش امتحن في الدورة دي — كن أول واحد في الترتيب.</p>'}
  </section>`;
}
function startMonthlyModel(subject, model, monthKey) {
  if (!isCycleOpen(monthKey)) return toast('الدورة دي قفلت، استنى نماذج الدورة الجديدة');
  const qs = modelQuestions(subject, model, monthKey);
  document.getElementById('examArea').innerHTML = '<div id="monthlyQuiz"></div>';
  startGamifiedQuiz({
    containerId: 'monthlyQuiz', mode: 'exam', timeLimitSec: QUESTIONS_PER_MODEL * 60,
    title: `امتحان ${subject} — نموذج ${model}`, qs,
    onFinish: async ({ score, total, duration }) => {
      try {
        const r = await api('/api/monthly-exam/submit', { method: 'POST',
          body: JSON.stringify({ subject, model, score, total, duration, monthKey }) });
        toast(`جبت ${r.score} من ${r.total} — مركزك في الدورة ${r.rank} 🏆`);
        me = await api('/api/me');
        const after = document.getElementById('quizAfter');
        if (after) after.innerHTML =
          `<button class="btn big" style="width:100%" onclick="go('exam')">ارجع للنماذج والترتيب 🏆</button>`;
      } catch (e) { toast(e.message); }
    },
  });
}
// ===== نقاطي + الصندوق السحري (بيجيب باقات) =====
async function renderPoints() {
  me = await api('/api/me');
  const u = me.user, pts = u.points;
  document.getElementById('page').innerHTML = `
  <section class="continue-card treasure-hero anim"><div class="continue-text"><small>نقاطي ⭐</small>
    <h2>رصيدك: ${pts} نقطة</h2>
    <small>نقاطك بتجيلك من المحاضرات: كل محاضرة تخلصها لأول مرة تكسبك نقاط عشوائية من 5 لـ50 نقطة حسب النسب تحت. محاضرات منجزة: 🔥 ${me.progress.length}</small></div>
    <div class="continue-art">⭐</div></section>
  <section class="card anim"><h3 style="margin-top:0">🎲 نقاط المحاضرة — نسب الكسب</h3>
    ${LECTURE_POINTS_TABLE.map(([points, pct]) => `<div class="stage">
      <span class="stage-num">⭐</span><span style="flex:1"><b>${points} نقطة</b></span>
      <span class="badge">${pct}٪</span></div>`).join('')}
    <p class="small">النتيجة عشوائية وبتتحسب في السيرفر أول ما تخلص المحاضرة، وكل محاضرة بتديك نقاط مرة واحدة بس.</p>
    <button class="btn big" style="width:100%" onclick="go('zaker')">روح ذاكر واكسب نقاط 📚</button>
  </section>
  <section class="magic-banner anim" id="magic">
    <div class="magic-art">🎁</div>
    <div style="flex:1"><h3>الصندوق السحري بيجيب باقات 🎁</h3>
      <p>ادعُ 5 صحابك بكودك <b dir="ltr">${esc(u.inviteCode)}</b> يسجلوا ويكملوا أول محاضرة، وافتح الصندوق واكسب باقة مجانًا: <b>60٪ العادية / 40٪ المميزة</b>.</p>
      <p class="small">دعوات مكتملة: <b>${me.referrals.qualified} من ${me.referrals.needed}</b></p></div>
    ${me.referrals.claim ? `<span class="badge">طلبك: ${esc(me.referrals.claim.prize)} — ${esc(me.referrals.claim.status)}</span>`
      : `<button class="btn white" ${me.referrals.qualified < 5 ? 'disabled' : ''} onclick="claimMagic()">افتح الصندوق 🎁</button>`}
  </section>`;
}
async function distributeMonthlyPrizes() {
  if (!confirm('توزيع جوائز الامتحان الشهري للدورة الحالية على أول 111 وتفعيل باقاتهم؟ التوزيع بيحصل مرة واحدة بس لكل دورة ومينفعش يتعاد.')) return;
  try {
    const r = await api('/api/admin/monthly-exam-prizes', { method: 'POST', body: '{}' });
    toast(r.alreadyDistributed ? 'جوائز الدورة دي اتوزعت قبل كده' : `اتوزعت الجوائز على ${r.distributed} رابح 🏆`);
    renderAdmin();
  } catch (e) { toast(e.message); }
}
const distributeExamPrizes = distributeMonthlyPrizes;
async function renderPackages() {
  const mine = await api('/api/recharge');
  document.getElementById('page').innerHTML = `
  <section class="continue-card anim"><div class="continue-text"><small>الباقات والشحن</small>
    <h2>🎁 اختار باقتك</h2><small>حوّل من أي محفظة على الرقم <b dir="ltr">${esc(mine.paymentWalletNumber)}</b> وبعدين ارفع سكرين شوت التحويل هنا. الباقة على موادك المختارة، وسعرها ثابت ومش بيقل لو قللت مواد.</small></div>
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
    ['محاولات الامتحان الشهري', s.monthlyAttempts ?? s.examAttempts ?? 0], ['نقاط موزعة (فتحات قديمة)', s.treasureOpens ?? 0]];
  document.getElementById('page').innerHTML = `
  <div class="hero"><h1>لوحة الإدارة 🛠️</h1><p>كل إحصائيات وطلبات فهمها سهلة في مكان واحد</p></div>
  <div class="grid">${statCards.map(([k, v], i) => `<div class="card subject" style="animation-delay:${i * 40}ms"><div class="small">${k}</div><div class="price">${v}</div></div>`).join('')}</div>
  <div class="card"><h3 style="margin-top:0">إعدادات الدفع والجائزة</h3>
    <form id="settingsForm"><div class="field"><label>رقم محفظة الدفع</label><input name="paymentWalletNumber" value="${esc(statsD.settings.paymentWalletNumber)}"></div>
    <div class="field"><label>جائزة المسابقة الأسبوعية</label><input name="competitionPrize" value="${esc(statsD.settings.competitionPrize)}" placeholder="مثال: باقة مميزة مجانًا"></div>
    <button class="btn">احفظ الإعدادات</button></form></div>
  <div class="card"><h3 style="margin-top:0">🏆 جوائز الامتحان الشهري (امتحن)</h3>
    <p class="small">111 رابح في كل دورة 28 يوم: الأول الجامدة أوي، مراكز 2–11 المميزة، مراكز 12–111 العادية — كلها مجانًا وبتتفعّل على حساباتهم مع إشعار. التوزيع مرة واحدة بس لكل دورة، والأفضل بعد قفل الدورة.</p>
    <button class="btn" onclick="distributeMonthlyPrizes()">وزّع جوائز الامتحان الشهري</button></div>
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
      <td>${esc(u.email)}<br><span class="small">${esc(u.phone)}</span></td><td>${gradeName(u.grade)}${u.track ? '<br><span class="small">' + esc(trackName(u.grade, u.track)) + '</span>' : ''}${u.specialization ? '<br><span class="small">تخصص: ' + esc(u.specialization) + '</span>' : ''}<br><span class="small">مواده: ${u.chosen_subjects && u.chosen_subjects.length ? esc(u.chosen_subjects.join('، ')) : 'كل المواد'}</span></td>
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
