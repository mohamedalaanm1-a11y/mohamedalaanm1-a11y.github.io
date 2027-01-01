'use strict';
/* فهمها سهلة — طبقة Supabase (نفس نظام كسّيب: GitHub Pages + Supabase)
   Auth برمز بريد + جداول وRLS وRPC للإدارة + Storage للسكرين شوت.
   بيشتغل بس لو config.js فيه URL و publishable/anon key؛ غير كده
   الواجهة بتقع على وضع التجربة المحلي في app.js. */
const SB_CFG = (typeof window !== 'undefined' && window.FAHMHA_CONFIG) || {};
const SUPABASE_MODE = !!(SB_CFG.supabaseUrl && SB_CFG.supabaseAnonKey);
const SB_URL = String(SB_CFG.supabaseUrl || '').replace(/\/$/, '');
const SB_KEY = SB_CFG.supabaseAnonKey || '';
const SB_SESSION_KEY = 'fahmha_supabase_session';
function sbSession() {
  try { return JSON.parse(localStorage.getItem(SB_SESSION_KEY)); } catch { return null; }
}
function sbSaveSession(s) {
  if (s && s.access_token) localStorage.setItem(SB_SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SB_SESSION_KEY);
}
async function sbFetch(path, opts = {}, useAuth = true) {
  const session = sbSession();
  const r = await fetch(SB_URL + path, {
    method: opts.method || 'GET',
    headers: {
      apikey: SB_KEY,
      Authorization: 'Bearer ' + (useAuth && session ? session.access_token : SB_KEY),
      ...(opts.raw ? {} : { 'Content-Type': 'application/json' }),
      ...(opts.headers || {}),
    },
    body: opts.raw ? opts.body : (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    const msg = (data && (data.msg || data.message || data.error_description || data.error || data.hint)) ||
      'حصل خطأ في Supabase';
    const err = new Error(translateSbError(String(msg)));
    if (/email not confirmed/i.test(String(msg))) err.code = 'email_not_confirmed';
    throw err;
  }
  return data;
}
function translateSbError(m) {
  if (/already registered|already exists/i.test(m)) return 'البريد ده متسجل قبل كده، سجل دخول';
  if (/duplicate key.*phone|profiles_phone_key/i.test(m)) return 'الرقم ده متسجل قبل كده، ومينفعش الرقم في حسابين';
  if (/invalid login credentials/i.test(m)) return 'البريد أو كلمة السر غلط';
  if (/email not confirmed/i.test(m)) return 'أكّد بريدك بالرمز اللي وصلك على بريدك الأول';
  if (/token.*expired|otp.*expired/i.test(m)) return 'الرمز انتهى، اطلب رمز جديد';
  if (/invalid.*token|otp/i.test(m)) return 'رمز التأكيد غلط، راجعه';
  if (/permission denied|row-level security|rls/i.test(m))
    return 'الصلاحية دي لسه بتتظبط من الإدارة، جرّب تاني بعد شوية 🙏';
  if (/jwt.*expired|invalid jwt|refresh token/i.test(m))
    return 'جلستك انتهت، سجل دخول من جديد';
  if (/failed to fetch|networkerror|load failed/i.test(m))
    return 'النت ضعيف أو انقطع، شيّك على اتصالك وحاول تاني';
  if (/rate limit|too many/i.test(m)) return 'محاولات كتير ورا بعض، استنى دقيقة وحاول تاني';
  if (/^[\x00-\x7F]+$/.test(m)) return 'حصلت مشكلة صغيرة، حاول تاني 🙏';
  return m;
}
const sbRpc = (name, args = {}) => sbFetch('/rest/v1/rpc/' + name, { method: 'POST', body: args });
const sbSelect = (table, query) => sbFetch(`/rest/v1/${table}?${query}`);
async function sbCatalog() {
  let wallet = '01093428413', prize = '';
  try {
    const rows = await sbSelect('settings', 'select=key,value');
    for (const r of rows || []) {
      if (r.key === 'payment_wallet_number') wallet = r.value;
      if (r.key === 'competition_prize') prize = r.value;
    }
  } catch {}
  return { packages: Object.values(PACKAGES), tracks: TRACKS, tracksByGrade: TRACKS_BY_GRADE, specializations: SPECIALIZATIONS, stagesPerSubject: STAGES_PER_SUBJECT,
    paymentWalletNumber: wallet, competitionPrize: prize };
}
async function supabaseRecharge(fd) {
  const meData = await sbRpc('get_me');
  const uid = meData.user.id;
  const packageCode = fd.get('packageCode'), pkg = PACKAGES[packageCode];
  if (!pkg) throw new Error('اختار باقة صح');
  const senderPhone = normalizePhone(fd.get('senderPhone'));
  if (!senderPhone) throw new Error('اكتب رقم المحفظة اللي حوّلت منه صح (01xxxxxxxxx)');
  const file = fd.get('screenshot');
  if (!file || !file.size) throw new Error('ارفع سكرين شوت التحويل');
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw new Error('السكرين شوت لازم تكون صورة PNG أو JPG أو WEBP');
  if (file.size > 5 * 1024 * 1024) throw new Error('الصورة أكبر من 5 ميجا');
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[file.type];
  const path = `${uid}/${Date.now()}.${ext}`;
  await sbFetch('/storage/v1/object/screenshots/' + path,
    { method: 'POST', raw: true, body: file, headers: { 'Content-Type': file.type } });
  const hash = await sha256Hex(await file.text().catch(() => path));
  return sbRpc('create_recharge', { p_package: packageCode, p_sender_phone: senderPhone,
    p_screenshot_path: path, p_screenshot_hash: hash });
}
async function supabaseViewScreenshot(path) {
  const d = await sbFetch('/storage/v1/object/sign/screenshots/' + path,
    { method: 'POST', body: { expiresIn: 600 } });
  window.open(SB_URL + '/storage/v1' + d.signedURL, '_blank');
}
async function supabaseApi(path, opts = {}) {
  const method = opts.method || 'GET';
  const b = opts.body ? JSON.parse(opts.body) : {};
  const p = path;
  if (p === '/api/catalog') return sbCatalog();
  if (p === '/api/auth/register' && method === 'POST') {
    const email = String(b.email || '').trim().toLowerCase();
    const phone = normalizePhone(b.phone);
    if (!validEmail(email)) throw new Error('اكتب بريد إلكتروني صح');
    if (!phone) throw new Error('اكتب رقم موبايل مصري صح عليه واتساب (01xxxxxxxxx)');
    if (String(b.password || '').length < 8) throw new Error('كلمة السر 8 حروف على الأقل');
    if (Number(b.grade) === 2 && !(SPECIALIZATIONS[b.track] || []).includes(b.specialization))
      throw new Error('اختار مادة التخصص');
    const data = await sbFetch('/auth/v1/signup', { method: 'POST', body: {
      email, password: b.password,
      data: { name: String(b.name || '').trim(), phone, grade: Number(b.grade),
              track: Number(b.grade) === 1 ? '' : String(b.track || ''),
              specialization: Number(b.grade) === 2 ? String(b.specialization || '') : '',
              chosen_subjects: JSON.stringify(Array.isArray(b.chosenSubjects) ? b.chosenSubjects : []),
              invite_code: String(b.inviteCode || '') } } }, false);
    if (data && data.access_token) { sbSaveSession(data); return { session: true, message: 'أهلًا بيك في فهمها سهلة 🎉' }; }
    return { message: 'بعتنا رمز تأكيد على بريدك، دخّله هنا وبس. رقمك اتسجل ومينفعش يتكرر في حسابين.' };
  }
  if (p === '/api/auth/resend' && method === 'POST') {
    await sbFetch('/auth/v1/resend', { method: 'POST',
      body: { type: 'signup', email: String(b.email || '').trim().toLowerCase() } }, false);
    return { message: 'بعتنا رمز تأكيد جديد على بريدك' };
  }
  if (p === '/api/auth/verify' && method === 'POST') {
    const session = await sbFetch('/auth/v1/verify', { method: 'POST', body: {
      type: 'signup', email: String(b.email || '').trim().toLowerCase(),
      token: String(b.emailCode || '').trim() } }, false);
    sbSaveSession(session);
    return { message: 'بريدك اتأكد ✅ أهلًا بيك في فهمها سهلة' };
  }
  if (p === '/api/auth/login' && method === 'POST') {
    const idf = String(b.identifier || '').trim().toLowerCase();
    if (!validEmail(idf)) throw new Error('في النسخة دي سجل دخول ببريدك الإلكتروني');
    let session;
    try {
      session = await sbFetch('/auth/v1/token?grant_type=password',
        { method: 'POST', body: { email: idf, password: b.password } }, false);
    } catch (e) { if (e.code === 'email_not_confirmed') e.email = idf; throw e; }
    sbSaveSession(session);
    try { await sbRpc('get_me'); } catch (e) { sbSaveSession(null); throw e; }
    return { ok: true };
  }
  if (p === '/api/auth/logout') {
    try { await sbFetch('/auth/v1/logout', { method: 'POST', body: {} }); } catch {}
    sbSaveSession(null);
    return { ok: true };
  }
  if (p === '/api/me') return sbRpc('get_me');
  if (p === '/api/progress/complete')
    return sbRpc('complete_stage', { p_subject: b.subject, p_stage: Number(b.stage) });
  if (p === '/api/magic-box/claim') return sbRpc('claim_magic');
  if (p === '/api/profile/subjects')
    return sbRpc('set_chosen_subjects', { p_subjects: b.chosenSubjects || [] });
  if (p === '/api/monthly-exam') return sbRpc('monthly_leaderboard', { p_month: null });
  if (p === '/api/monthly-exam/submit')
    return sbRpc('submit_monthly_exam', { p_subject: b.subject, p_model: Number(b.model),
      p_score: Number(b.score), p_total: Number(b.total), p_duration: Number(b.duration) || 0 });
  if (p === '/api/exam') return sbRpc('exam_leaderboard');
  if (p === '/api/exam/submit')
    return sbRpc('submit_exam', { p_score: Number(b.score), p_total: Number(b.total),
      p_duration: Number(b.duration) || 0 });
  if (p === '/api/treasure/open') return sbRpc('open_treasure');
  if (p === '/api/admin/exam-prizes') return sbRpc('admin_distribute_exam_prizes');
  if (p === '/api/admin/monthly-exam-prizes')
    return sbRpc('admin_distribute_monthly_prizes',
      { p_month: (b.monthKey === undefined || b.monthKey === null) ? null : Number(b.monthKey) });
  if (p === '/api/competitions') {
    const [competitions, leaderboard] = await Promise.all([
      sbSelect('competitions', 'select=*&order=id.desc&limit=20'), sbRpc('leaderboard')]);
    return { competitions, leaderboard };
  }
  if (p === '/api/recharge' && method === 'GET') {
    const [catalog, requests] = await Promise.all([sbCatalog(),
      sbSelect('recharge_requests', 'select=*&order=id.desc')]);
    const meData = await sbRpc('get_me');
    return { paymentWalletNumber: catalog.paymentWalletNumber,
      requests: requests.filter(r => r.user_id === meData.user.id) };
  }
  if (p === '/api/notifications')
    return { notifications: await sbSelect('notifications', 'select=*&order=id.desc&limit=100') };
  if (p === '/api/notifications/read') {
    const meData = await sbRpc('get_me');
    await sbFetch(`/rest/v1/notifications?user_id=eq.${meData.user.id}&is_read=eq.false`,
      { method: 'PATCH', body: { is_read: true }, headers: { Prefer: 'return=minimal' } });
    return { ok: true };
  }
  if (p === '/api/assistant/messages' && method === 'GET')
    return { messages: await sbSelect('assistant_messages', 'select=*&order=id.asc') };
  if (p === '/api/assistant/messages' && method === 'POST') {
    const meData = await sbRpc('get_me');
    const body = String(b.body || '').trim();
    if (!body) throw new Error('اكتب رسالة صح');
    const reply = assistantReply(body, { name: meData.user.name, grade: meData.user.grade,
      track: meData.user.track, specialization: meData.user.specialization,
      chosenSubjects: meData.user.chosenSubjects, invite_code: meData.user.inviteCode });
    await sbFetch('/rest/v1/assistant_messages', { method: 'POST', body: [
      { user_id: meData.user.id, sender: 'student', body },
      { user_id: meData.user.id, sender: 'assistant', body: reply }] });
    return { reply };
  }
  if (p === '/api/support/messages' && method === 'GET') {
    const meData = await sbRpc('get_me');
    const messages = await sbSelect('support_messages',
      `select=*&user_id=eq.${meData.user.id}&order=id.asc`);
    await sbFetch(`/rest/v1/support_messages?user_id=eq.${meData.user.id}&sender=eq.admin&is_read=eq.false`,
      { method: 'PATCH', body: { is_read: true }, headers: { Prefer: 'return=minimal' } }).catch(() => {});
    return { messages };
  }
  if (p === '/api/support/messages' && method === 'POST') {
    const meData = await sbRpc('get_me');
    await sbFetch('/rest/v1/support_messages', { method: 'POST',
      body: { user_id: meData.user.id, sender: 'student', body: String(b.body || '').trim() } });
    return { ok: true };
  }
  // الإدارة
  if (p === '/api/admin/stats') return sbRpc('admin_stats');
  if (p === '/api/admin/users') return { users: await sbSelect('profiles', 'select=*&order=created_at.asc') };
  if (p === '/api/admin/recharge') {
    const [requests, users] = await Promise.all([
      sbSelect('recharge_requests', 'select=*&order=id.desc'),
      sbSelect('profiles', 'select=id,name,email')]);
    const byId = Object.fromEntries(users.map(u => [u.id, u]));
    return { requests: requests.map(r => ({ ...r, name: byId[r.user_id]?.name || '',
      email: byId[r.user_id]?.email || '' })) };
  }
  if (p === '/api/admin/magic') {
    const [claims, users] = await Promise.all([
      sbSelect('magic_claims', 'select=*&order=id.desc'),
      sbSelect('profiles', 'select=id,name')]);
    const byId = Object.fromEntries(users.map(u => [u.id, u]));
    return { claims: claims.map(c => ({ ...c, name: byId[c.user_id]?.name || '' })) };
  }
  if (p === '/api/admin/support') {
    const [msgs, users] = await Promise.all([
      sbSelect('support_messages', 'select=*&order=id.asc'),
      sbSelect('profiles', 'select=id,name')]);
    const byId = Object.fromEntries(users.map(u => [u.id, u]));
    const threads = [...new Set(msgs.map(m => m.user_id))].map(uid => {
      const mine = msgs.filter(m => m.user_id === uid);
      return { user_id: uid, name: byId[uid]?.name || '', last_body: mine[mine.length - 1]?.body || '',
        unread: mine.filter(m => m.sender === 'student' && !m.is_read).length };
    });
    return { threads };
  }
  let m;
  if ((m = p.match(/^\/api\/admin\/support\/(.+)$/))) {
    const uid = decodeURIComponent(m[1]);
    if (method === 'GET') {
      const messages = await sbSelect('support_messages',
        `select=*&user_id=eq.${uid}&order=id.asc`);
      await sbFetch(`/rest/v1/support_messages?user_id=eq.${uid}&sender=eq.student&is_read=eq.false`,
        { method: 'PATCH', body: { is_read: true }, headers: { Prefer: 'return=minimal' } }).catch(() => {});
      return { messages };
    }
    return sbRpc('admin_reply_support', { p_user: uid, p_body: String(b.body || '').trim() });
  }
  if ((m = p.match(/^\/api\/admin\/recharge\/(\d+)\/(approve|reject)$/)))
    return sbRpc('admin_decide_recharge',
      { p_id: Number(m[1]), p_approve: m[2] === 'approve', p_note: String(b.note || '') });
  if ((m = p.match(/^\/api\/admin\/magic\/(\d+)\/(approve|reject)$/)))
    return sbRpc('admin_decide_magic', { p_id: Number(m[1]), p_approve: m[2] === 'approve' });
  if ((m = p.match(/^\/api\/admin\/users\/(.+)\/(ban|unban)$/)))
    return sbRpc('admin_set_banned', { p_user: decodeURIComponent(m[1]), p_banned: m[2] === 'ban' });
  if ((m = p.match(/^\/api\/admin\/users\/(.+)\/package$/)))
    return sbRpc('admin_set_package', { p_user: decodeURIComponent(m[1]), p_code: b.packageCode || null });
  if (p === '/api/admin/settings')
    return sbRpc('admin_settings', { p_wallet: b.paymentWalletNumber, p_prize: b.competitionPrize || '' });
  if (p === '/api/admin/lessons')
    return sbRpc('admin_add_lesson', { p_grade: Number(b.grade), p_subject: b.subject,
      p_stage: Number(b.stage), p_title: b.title });
  if (p === '/api/admin/competitions')
    return sbRpc('admin_add_competition', { p_title: b.title });
  if (p === '/api/admin/remind')
    return sbRpc('admin_remind', { p_title: b.title, p_body: b.body });
  if (p === '/api/admin/send-message')
    return sbRpc('admin_send_message', { p_user: b.userId, p_body: String(b.body || '').trim() });
  throw new Error('طلب غير معروف');
}
