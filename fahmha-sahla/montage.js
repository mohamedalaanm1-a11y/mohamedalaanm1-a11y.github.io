/* فهمها سهلة — محرر مونتاج يدوي + مونتاج بأوامر عربية (مساعد)
   يُحمَّل بعد app.js. يعتمد على globals اختيارية من app.js: esc, toast, go, me, api
   (لا يعيد تعريفها). كل التصدير بيحصل على جهاز المستخدم: Canvas + MediaRecorder + WebAudio.
   parseMontageCommand / applyOpsToState / montageFilterCss / hasAssistantPackage دوال نقية
   قابلة للاختبار في Node (module.exports تحت). */
(function () {
'use strict';

/* ================= أدوات عامة / توافق مع app.js ================= */
function mEsc(s) {
  if (typeof esc === 'function') return esc(s);
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function mToast(msg) { if (typeof toast === 'function') toast(msg); }
function mGo(view) { if (typeof go === 'function') go(view); }
function mUser() {
  try {
    if (typeof me !== 'undefined' && me) return me.user || me;
  } catch (e) { /* me لسه مش جاهز */ }
  return null;
}
function clamp(n, lo, hi) { n = Number(n); if (!isFinite(n)) return lo; return Math.min(hi, Math.max(lo, n)); }
function round2(n) { return Math.round(n * 100) / 100; }
function fmtSec(s) {
  s = Math.max(0, Number(s) || 0);
  if (s >= 60) {
    var m = Math.floor(s / 60), r = Math.round(s % 60);
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  return String(round2(s)).replace(/\.0+$/, '') + ' ثانية';
}

/* ================= حالة المحرر ================= */
var FILTERS = ['none', 'cinematic', 'warm', 'bw', 'vivid', 'cool', 'vintage'];
var FILTER_NAMES = {
  none: 'طبيعي (من غير فلتر)', cinematic: 'سينمائي', warm: 'دافئ',
  bw: 'أبيض وأسود', vivid: 'حيوي', cool: 'بارد', vintage: 'قديم'
};
var RATIOS = ['original', '16:9', '9:16', '1:1', '4:5', '3:4'];

function defaultMontageState() {
  return {
    trimStart: 0, trimEnd: null, speed: 1, filter: 'none',
    brightness: 1, contrast: 1, saturation: 1,
    text: '', textPos: 'bottom', textSize: 48, textColor: '#ffffff',
    ratio: 'original', muted: false, volume: 1
  };
}

function normalizeState(input) {
  var s = defaultMontageState(), src = input || {};
  Object.keys(s).forEach(function (k) { if (src[k] !== undefined) s[k] = src[k]; });
  s.trimStart = Math.max(0, Number(s.trimStart) || 0);
  s.trimEnd = (s.trimEnd === null || s.trimEnd === undefined || s.trimEnd === '')
    ? null : Math.max(0, Number(s.trimEnd) || 0);
  if (s.trimEnd !== null && s.trimEnd <= s.trimStart) {
    if (s.trimEnd > 0 && s.trimEnd < s.trimStart) { var t = s.trimStart; s.trimStart = s.trimEnd; s.trimEnd = t; }
    else s.trimEnd = s.trimStart + 0.5;
  }
  s.speed = clamp(s.speed, 0.25, 4);
  if (FILTERS.indexOf(s.filter) < 0) s.filter = 'none';
  s.brightness = clamp(s.brightness, 0.2, 2);
  s.contrast = clamp(s.contrast, 0.2, 2);
  s.saturation = clamp(s.saturation, 0, 2.5);
  s.text = String(s.text || '');
  if (['top', 'center', 'bottom'].indexOf(s.textPos) < 0) s.textPos = 'bottom';
  s.textSize = clamp(s.textSize, 16, 120);
  if (!/^#[0-9a-fA-F]{3,8}$/.test(String(s.textColor || ''))) s.textColor = '#ffffff';
  if (RATIOS.indexOf(s.ratio) < 0) s.ratio = 'original';
  s.muted = !!s.muted;
  s.volume = clamp(s.volume, 0, 2);
  return s;
}

/* دمج عمليات (من parseMontageCommand أو يدويًا) في حالة جديدة — لا تعدّل المدخلات */
function applyOpsToState(state, ops) {
  var s = normalizeState(state);
  (Array.isArray(ops) ? ops : []).forEach(function (op) {
    if (!op || !op.type) return;
    switch (op.type) {
      case 'trim':
        if (op.start !== null && op.start !== undefined) s.trimStart = Math.max(0, Number(op.start) || 0);
        if (op.end !== null && op.end !== undefined) s.trimEnd = Math.max(0, Number(op.end) || 0);
        break;
      case 'speed': s.speed = clamp(op.value, 0.25, 4); break;
      case 'text': s.text = String(op.value || ''); break;
      case 'filter': if (FILTERS.indexOf(op.value) >= 0) s.filter = op.value; break;
      case 'ratio': if (RATIOS.indexOf(op.value) >= 0) s.ratio = op.value; break;
      case 'mute': s.muted = op.value !== false; break;
      case 'volume':
        s.volume = clamp(op.value, 0, 2);
        if (s.volume > 0) s.muted = false;
        break;
      case 'brightness': case 'contrast': case 'saturation': {
        var lo = op.type === 'saturation' ? 0 : 0.2, hi = op.type === 'saturation' ? 2.5 : 2;
        if (op.value !== null && op.value !== undefined) s[op.type] = clamp(op.value, lo, hi);
        else s[op.type] = clamp(s[op.type] + (Number(op.delta) || 0), lo, hi);
        break;
      }
      case 'textPos': if (['top', 'center', 'bottom'].indexOf(op.value) >= 0) s.textPos = op.value; break;
      case 'textSize':
        s.textSize = (op.value !== null && op.value !== undefined)
          ? clamp(op.value, 16, 120) : clamp(s.textSize + (Number(op.delta) || 0), 16, 120);
        break;
      case 'textColor':
        if (/^#[0-9a-fA-F]{3,8}$/.test(String(op.value || ''))) s.textColor = op.value;
        break;
    }
  });
  return normalizeState(s);
}

/* CSS filter للمعاينة وللرسم على الـ canvas عند التصدير */
function montageFilterCss(state) {
  var s = normalizeState(state), parts = [];
  var preset = {
    none: [],
    cinematic: ['brightness(0.98)', 'contrast(1.15)', 'saturate(0.85)', 'sepia(0.22)'],
    warm: ['brightness(1.03)', 'saturate(1.12)', 'sepia(0.35)', 'hue-rotate(-8deg)'],
    bw: ['grayscale(1)', 'contrast(1.05)'],
    vivid: ['contrast(1.08)', 'saturate(1.45)'],
    cool: ['brightness(1.02)', 'saturate(0.92)', 'sepia(0.08)', 'hue-rotate(12deg)'],
    vintage: ['brightness(1.06)', 'contrast(0.92)', 'saturate(0.8)', 'sepia(0.55)']
  }[s.filter] || [];
  parts = parts.concat(preset);
  if (Math.abs(s.brightness - 1) > 0.001) parts.push('brightness(' + round2(s.brightness) + ')');
  if (Math.abs(s.contrast - 1) > 0.001) parts.push('contrast(' + round2(s.contrast) + ')');
  if (Math.abs(s.saturation - 1) > 0.001) parts.push('saturate(' + round2(s.saturation) + ')');
  return parts.length ? parts.join(' ') : 'none';
}

/* باقة تفعيل المساعد: assistant + تاريخ انتهاء في المستقبل */
function hasAssistantPackage(user, now) {
  var u = user && user.user ? user.user : user;
  if (!u || u.packageCode !== 'assistant' || !u.packageUntil) return false;
  var until = u.packageUntil;
  var t = (typeof until === 'number')
    ? (until < 1e11 ? until * 1000 : until)
    : new Date(until).getTime();
  if (!isFinite(t)) return false;
  var ref = now instanceof Date ? now.getTime() : (typeof now === 'number' ? now : Date.now());
  return t > ref;
}

/* ================= فهم الأوامر العربية ================= */
/* تطبيع للحروف/الأرقام مع خريطة مواقع عشان النص المكتوب يرجع بصيغته الأصلية */
function normalizeArabic(input) {
  var src = String(input == null ? '' : input);
  var out = '', map = [];
  var arDigits = '٠١٢٣٤٥٦٧٨٩', faDigits = '۰۱۲۳۴۵۶۷۸۹';
  var letterMap = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ة': 'ه', 'ى': 'ي', 'ؤ': 'و', 'ئ': 'ي' };
  for (var i = 0; i < src.length; i++) {
    var ch = src[i], code = src.charCodeAt(i);
    if ((code >= 0x064B && code <= 0x065F) || code === 0x0670 || ch === 'ـ' || ch === '٬') continue; // تشكيل/تطويل
    var d = arDigits.indexOf(ch); if (d < 0) d = faDigits.indexOf(ch);
    if (d >= 0) ch = String(d);
    else if (letterMap[ch]) ch = letterMap[ch];
    else if (ch === '×' || ch === '✕') ch = 'x';
    else if (ch === '٫') ch = '.';
    else if (ch === '٪') ch = '%';
    out += ch.toLowerCase(); map.push(i);
  }
  return { text: out, map: map, src: src };
}
function origSlice(norm, start, end) {
  if (start >= end || start >= norm.map.length) return '';
  end = Math.min(end, norm.map.length);
  return norm.src.slice(norm.map[start], norm.map[end - 1] + 1);
}

var WORD_NUM = {
  'صفر': 0, 'واحد': 1, 'واحده': 1, 'اتنين': 2, 'اثنين': 2, 'تنين': 2, 'اتنبن': 2,
  'تلاته': 3, 'ثلاثه': 3, 'تلات': 3, 'ثلاث': 3, 'اربعه': 4, 'اربع': 4,
  'خمسه': 5, 'خمس': 5, 'سته': 6, 'ست': 6, 'سبعه': 7, 'سبع': 7,
  'تمانيه': 8, 'ثمانيه': 8, 'تمان': 8, 'تسعه': 9, 'تسع': 9, 'عشره': 10, 'عشر': 10,
  'حداشر': 11, 'اتناشر': 12, 'عشرين': 20, 'تلاتين': 30, 'ثلاثين': 30,
  'اربعين': 40, 'خمسين': 50, 'ستين': 60
};
var TIME_TOKEN = '(?:\\d+(?::\\d{1,2}(?:\\.\\d+)?){1,2}|\\d+(?:\\.\\d+)?|' +
  Object.keys(WORD_NUM).join('|') + ')';
function parseTimeToken(tok, unit) {
  tok = String(tok || '').trim();
  var sec;
  if (tok.indexOf(':') >= 0) {
    sec = tok.split(':').reduce(function (acc, p) { return acc * 60 + (parseFloat(p) || 0); }, 0);
  } else if (WORD_NUM[tok] !== undefined) sec = WORD_NUM[tok];
  else sec = parseFloat(tok) || 0;
  if (unit && /دقيق/.test(unit)) sec *= 60;
  return round2(sec);
}

function describeOp(op) {
  switch (op.type) {
    case 'trim':
      if (op.start != null && op.end != null) return '✂️ قص من الثانية ' + fmtSec(op.start) + ' إلى الثانية ' + fmtSec(op.end);
      if (op.start != null) return '✂️ القص يبدأ من الثانية ' + fmtSec(op.start);
      return '✂️ القص ينتهي عند الثانية ' + fmtSec(op.end);
    case 'speed': return '⏩ السرعة ×' + op.value;
    case 'text': return '🔤 كتابة نص: «' + op.value + '»';
    case 'filter': return '🎨 فلتر: ' + (FILTER_NAMES[op.value] || op.value);
    case 'ratio': return '📐 الأبعاد: ' + op.value;
    case 'mute': return op.value === false ? '🔊 تشغيل الصوت' : '🔇 كتم الصوت';
    case 'volume': return '🔊 مستوى الصوت ' + Math.round(op.value * 100) + '%';
    case 'brightness': case 'contrast': case 'saturation': {
      var name = { brightness: 'الإضاءة', contrast: 'التباين', saturation: 'تشبع الألوان' }[op.type];
      if (op.value != null) return '🌗 ' + name + ' = ' + Math.round(op.value * 100) + '%';
      return '🌗 ' + (op.delta >= 0 ? 'زيادة ' : 'تقليل ') + name;
    }
    case 'textPos': return '🔤 مكان النص: ' + ({ top: 'فوق', center: 'في الوسط', bottom: 'تحت' }[op.value] || op.value);
    case 'textSize': return '🔤 ' + (op.value != null ? 'حجم النص ' + op.value : (op.delta >= 0 ? 'تكبير النص' : 'تصغير النص'));
    case 'textColor': return '🔤 لون النص: ' + op.value;
    default: return op.type;
  }
}

/* تقسيم الأمر لجمل: ، ثم / و+فعل أمر (مش أي و، عشان «أبيض وأسود» و«أهلًا وسهلًا») */
var CLAUSE_VERBS = 'قص|اقص|سرع|سرعه|بطا|بطي|حط|اكتب|ضيف|اضف|فلتر|حول|خلي|اكتم|كتم|زود|قلل|نقص|ارفع|وطي|شيل|شغل|الاضاءه|التباين|الالوان|التشبع|الصوت|كبر النص|صغر النص|لون النص|علي\\s+الصوت';
function splitClauses(text) {
  var sep = new RegExp('[،,؛;]|\\.(?=\\s|$)|\\s+ثم\\s+|(?:^|\\s)و\\s*(?=(?:' + CLAUSE_VERBS + ')(?:\\s|$|ه|ها))', 'g');
  var clauses = [], last = 0, m;
  while ((m = sep.exec(text)) !== null) {
    clauses.push({ text: text.slice(last, m.index), start: last });
    last = m.index + m[0].length;
    if (m[0].length === 0) sep.lastIndex++;
  }
  clauses.push({ text: text.slice(last), start: last });
  return clauses.map(function (c) {
    var lead = c.text.length - c.text.replace(/^\s+/, '').length;
    return { text: c.text.trim(), start: c.start + lead };
  }).filter(function (c) { return c.text.length > 0; });
}

function parseMontageCommand(input) {
  var norm = normalizeArabic(input);
  var work = norm.text;
  var found = []; // {op, pos}
  var unrecognized = [];
  function add(op, pos) { found.push({ op: op, pos: pos || 0 }); }

  /* ١) نص بين علامات تنصيص — يتشال من النص عشان كلماته ما تتفسرش كأوامر */
  var quoteRe = /["“«]([^"”»]{1,160})["”»]|'([^']{1,160})'/g, qm, hasQuotedText = false;
  var workChars = work.split('');
  while ((qm = quoteRe.exec(work)) !== null) {
    var inner = qm[1] !== undefined ? qm[1] : qm[2];
    var innerStart = qm.index + qm[0].indexOf(inner);
    var value = origSlice(norm, innerStart, innerStart + inner.length).trim();
    if (value) {
      var verbBefore = work.slice(Math.max(0, qm.index - 24), qm.index).search(/(?:حطلي|اكتبلي|حط|اكتب|ضيف|اضف|نص|عنوان)\s*[:：]?\s*$/);
      add({ type: 'text', value: value }, verbBefore >= 0 ? Math.max(0, qm.index - 24) + verbBefore : qm.index);
      hasQuotedText = true;
    }
    for (var i = qm.index; i < qm.index + qm[0].length; i++) workChars[i] = ' ';
  }
  work = workChars.join('');

  var clauses = splitClauses(work);
  var lastAdjustDir = 0; // لوراثة الاتجاه: «زوّد الإضاءة والتباين»

  clauses.forEach(function (clause) {
    var c = clause.text, base = clause.start, before = found.length;
    var isTextClause = false;

    /* ٢) نص من غير تنصيص: حط/اكتب (نص) ... لآخر الجملة */
    var tm = c.match(/(?:^|\s)و?(?:حطلي|اكتبلي|حط|اكتب|ضيف|اضف)(?:\s+(?:نص|عنوان|كلام))?\s*[:：]?\s+(.+)$/) ||
             c.match(/(?:^|\s)(?:خلي\s+النص|النص|نص|العنوان)\s*[:：]\s*(.+)$/);
    if (tm && !hasQuotedText) {
      var restNorm = tm[1].trim();
      var restStart = base + (c.length - tm[1].length) + (tm[1].length - tm[1].replace(/^\s+/, '').length);
      var badStart = /^(فلتر|الصوت|صوت|مقطع|فيديو|اغنيه|موسيقي|سرعه|ابعاد)/.test(restNorm);
      if (restNorm && !badStart) {
        var posOp = null;
        var tail = restNorm.match(/\s+(فوق|اعلي|تحت|اسفل|في الوسط|في النص)\s*$/);
        if (tail) {
          posOp = /فوق|اعلي/.test(tail[1]) ? 'top' : (/تحت|اسفل/.test(tail[1]) ? 'bottom' : 'center');
          restNorm = restNorm.slice(0, tail.index).trim();
        }
        restNorm = restNorm.replace(/\s+(علي الفيديو|في الفيديو|علي الشاشه|في الشاشه)\s*$/, '').trim();
        var textValue = origSlice(norm, restStart, restStart + restNorm.length)
          .replace(/^[\s:：،,]+|[\s،,.]+$/g, '').trim();
        if (textValue) {
          add({ type: 'text', value: textValue }, base);
          if (posOp) add({ type: 'textPos', value: posOp }, base + 1);
          isTextClause = true;
        }
      }
    }
    if (isTextClause) return;
    /* جملة النص المقتبس الباقية: «حط نص» أو «حط نص فوق» — مش جزء غير مفهوم */
    if (hasQuotedText && /^(?:و)?(?:حطلي|اكتبلي|حط|اكتب|ضيف|اضف)?\s*(?:نص|عنوان|كلام)?\s*[:：]?\s*(فوق|اعلي|تحت|اسفل|في الوسط|في النص)?$/.test(c)) {
      var qPos = c.match(/(فوق|اعلي|تحت|اسفل|في الوسط|في النص)\s*$/);
      if (qPos) add({ type: 'textPos', value: /فوق|اعلي/.test(qPos[1]) ? 'top' : (/تحت|اسفل/.test(qPos[1]) ? 'bottom' : 'center') }, base);
      return;
    }

    /* ٣) القص */
    var trimOp = null;
    if (!/صوت/.test(c)) {
      var rangeRe = new RegExp('من\\s+(?:ثانيه\\s+|الدقيقه\\s+|دقيقه\\s+)?(' + TIME_TOKEN + ')\\s*(ثواني|ثانيه|دقائق|دقيقه)?\\s*(?:الي|الى|لحد|لغايه|حتي|ل\\s*ثانيه|ل|-|–|—)\\s*(?:ثانيه\\s+)?(' + TIME_TOKEN + ')\\s*(ثواني|ثانيه|دقائق|دقيقه)?');
      var rm = c.match(rangeRe);
      if (rm) {
        trimOp = { type: 'trim', start: parseTimeToken(rm[1], rm[2]), end: parseTimeToken(rm[3], rm[4]) };
      } else {
        var firstM = c.match(new RegExp('(?:قص|اقص|شيل|احذف)\\s+(?:اول|الاول)\\s+(' + TIME_TOKEN + ')\\s*(ثواني|ثانيه|دقائق|دقيقه)?'));
        var fromM = c.match(new RegExp('(?:قص|اقص|ابدا|ابدأ|يبدا)\\s+من\\s+(?:ثانيه\\s+)?(' + TIME_TOKEN + ')\\s*(ثواني|ثانيه|دقائق|دقيقه)?'));
        var untilM = c.match(new RegExp('(?:قص|اقص)\\s+(?:لحد|لغايه|حتي|الي|ل)\\s*(?:ثانيه\\s+)?(' + TIME_TOKEN + ')\\s*(ثواني|ثانيه|دقائق|دقيقه)?')) ||
                     c.match(new RegExp('(?:اخلص|انتهي|ينتهي|اقف)\\s+(?:عند|في)\\s+(?:ثانيه\\s+)?(' + TIME_TOKEN + ')\\s*(ثواني|ثانيه|دقائق|دقيقه)?'));
        if (firstM) trimOp = { type: 'trim', start: parseTimeToken(firstM[1], firstM[2]), end: null };
        else if (fromM) trimOp = { type: 'trim', start: parseTimeToken(fromM[1], fromM[2]), end: null };
        else if (untilM) trimOp = { type: 'trim', start: null, end: parseTimeToken(untilM[1], untilM[2]) };
      }
      if (trimOp) add(trimOp, base + Math.max(0, c.search(/قص|اقص|من|ابدا|اخلص|انتهي/)));
    }

    /* ٤) السرعة */
    var speedKw = c.search(/سرع|تسريع|اسرع|بطا|بطي|هدي|السرعه|سرعه/);
    var bareX = c.match(/(?:^|\s)x\s*(\d+(?:\.\d+)?)|(?:^|\s)(\d+(?:\.\d+)?)\s*x(?:\s|$)/);
    if (speedKw >= 0 || bareX) {
      var slow = /بطا|بطي|هدي|قلل\s+السرعه|نقص\s+السرعه|اخفض\s+السرعه/.test(c);
      var after = speedKw >= 0 ? c.slice(speedKw) : c;
      var numM = after.match(/x\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:x|مرات|اضعاف|ضعف)?/);
      var wordTimes = after.match(new RegExp('(' + Object.keys(WORD_NUM).join('|') + ')\\s+(?:مرات|اضعاف)'));
      var n = null;
      if (/مرتين|ضعفين/.test(after)) n = 2;
      else if (/(^|\s)ضعف(\s|$)/.test(after)) n = 2;
      else if (wordTimes) n = WORD_NUM[wordTimes[1]];
      else if (numM) n = parseFloat(numM[1] || numM[2]);
      else if (bareX) n = parseFloat(bareX[1] || bareX[2]);
      var value;
      if (slow) {
        if (/للنص|على النص|علي النص|نص السرعه/.test(c)) value = 0.5;
        else if (n === null) value = 0.5;
        else if (n < 1) value = n;
        else if (n > 1) value = 1 / n;
        else value = 0.5;
      } else {
        value = (n === null ? 1.5 : n);
      }
      add({ type: 'speed', value: round2(clamp(value, 0.25, 4)) }, base + Math.max(0, speedKw));
    }

    /* ٥) الفلتر */
    var filterRules = [
      [/ابيض\s*و\s*اسود|اسود\s*و\s*ابيض|مونوكروم|grayscale/, 'bw'],
      [/سينمايي|سينمائي|سينما|cinematic/, 'cinematic'],
      [/دافي|دافئ|warm/, 'warm'],
      [/حيوي|زاهي|vivid/, 'vivid'],
      [/بارد|cool/, 'cool'],
      [/قديم|كلاسيك|vintage/, 'vintage'],
      [/طبيعي|بدون فلتر|شيل الفلتر|الغي الفلتر|فلتر الاصلي/, 'none']
    ];
    for (var fi = 0; fi < filterRules.length; fi++) {
      var fm = c.match(filterRules[fi][0]);
      if (fm) { add({ type: 'filter', value: filterRules[fi][1] }, base + fm.index); break; }
    }

    /* ٦) الأبعاد */
    var ratioOp = null;
    var ratioM = c.match(/(9\s*[:/]\s*16|16\s*[:/]\s*9|1\s*[:/]\s*1|4\s*[:/]\s*5|3\s*[:/]\s*4)/);
    if (ratioM && !(trimOp && !/حول|خلي|ابعاد|مقاس/.test(c))) {
      ratioOp = ratioM[1].replace(/\s+/g, '').replace('/', ':');
    } else if (/طولي|عمودي|ريلز|reels|تيك\s*توك|tiktok|ستوري|شورتس|shorts/.test(c)) ratioOp = '9:16';
    else if (/عرضي|افقي|يوتيوب|youtube/.test(c)) ratioOp = '16:9';
    else if (/مربع/.test(c)) ratioOp = '1:1';
    if (ratioOp) add({ type: 'ratio', value: ratioOp }, base + Math.max(0, c.search(/طولي|عمودي|عرضي|افقي|مربع|ريلز|يوتيوب|9|16|1\s*[:/]/)));

    /* ٧) الصوت */
    if (/اكتم|كتم الصوت|اسكت|شيل الصوت|الغي الصوت|من غير صوت|بدون صوت|صامت|mute/.test(c)) {
      add({ type: 'mute', value: true }, base + Math.max(0, c.search(/اكتم|كتم|اسكت|شيل|الغي|من غير|بدون|صامت/)));
    } else if (/شغل الصوت|رجع الصوت|فك الكتم|الغي الكتم/.test(c)) {
      add({ type: 'mute', value: false }, base);
    } else if (/صوت/.test(c)) {
      var pctM = c.match(/(\d+(?:\.\d+)?)\s*%/);
      var volNumM = c.match(/الصوت\s*(?:ل|الي|علي)?\s*(\d+(?:\.\d+)?)/);
      if (pctM) add({ type: 'volume', value: round2(clamp(parseFloat(pctM[1]) / 100, 0, 2)) }, base);
      else if (/نص الصوت|الصوت\s+(?:لل)?نص|الصوت على النص|الصوت علي النص/.test(c)) add({ type: 'volume', value: 0.5 }, base);
      else if (/عالي|علي الصوت|ارفع الصوت|زود الصوت|كبر الصوت|اعلي صوت/.test(c)) add({ type: 'volume', value: 1.5 }, base);
      else if (/واطي|هادي|قلل الصوت|وطي الصوت|نقص الصوت|اخفض الصوت/.test(c)) add({ type: 'volume', value: 0.5 }, base);
      else if (volNumM) {
        var vn = parseFloat(volNumM[1]);
        add({ type: 'volume', value: round2(clamp(vn > 2 ? vn / 100 : vn, 0, 2)) }, base);
      }
    }

    /* ٨) إضاءة / تباين / ألوان */
    var adjNouns = [
      ['brightness', /الاضاءه|اضاءه|النور/],
      ['contrast', /التباين|تباين|الكونتراست|كونتراست/],
      ['saturation', /الالوان|الوان|التشبع|تشبع/]
    ];
    var upVerb = c.search(/زود|ارفع|كتر|علي|اعلي|شبع/);
    var downVerb = c.search(/قلل|نقص|وطي|اخفض|اقل|هدي/);
    var dir = 0;
    if (upVerb >= 0 && (downVerb < 0 || upVerb < downVerb)) dir = 1;
    else if (downVerb >= 0) dir = -1;
    if (/نور الفيديو|نوره/.test(c)) { add({ type: 'brightness', delta: 0.2 }, base); dir = 1; }
    if (/ضلم|ظلم/.test(c)) { add({ type: 'brightness', delta: -0.2 }, base); dir = -1; }
    adjNouns.forEach(function (pair) {
      var nm = c.match(pair[1]);
      if (!nm) return;
      var d = dir;
      var afterNoun = c.slice(nm.index + nm[0].length);
      if (!d) {
        if (/عاليه|اعلي|اكتر|قويه/.test(afterNoun)) d = 1;
        else if (/واطيه|اقل|اضعف|خفيفه/.test(afterNoun)) d = -1;
        else if (c.replace(pair[1], '').trim().length <= 3 && lastAdjustDir) d = lastAdjustDir;
      }
      var pct = afterNoun.match(/^\s*(\d+(?:\.\d+)?)\s*%/);
      var dec = afterNoun.match(/^\s*(\d+\.\d+)/);
      if (pct && parseFloat(pct[1]) > 60) add({ type: pair[0], value: round2(parseFloat(pct[1]) / 100) }, base + nm.index);
      else if (dec && !d) add({ type: pair[0], value: parseFloat(dec[1]) }, base + nm.index);
      else if (!d) return;
      else if (pct) add({ type: pair[0], delta: round2(d * parseFloat(pct[1]) / 100) }, base + nm.index);
      else if (dec) add({ type: pair[0], value: parseFloat(dec[1]) }, base + nm.index);
      else add({ type: pair[0], delta: 0.2 * d }, base + nm.index);
    });
    if (dir) lastAdjustDir = dir;

    /* ٩) تنسيق النص (مكان/حجم/لون) */
    var posM = c.match(/(?:النص|العنوان|الكلام)\s+(فوق|اعلي|تحت|اسفل|في الوسط|في النص)/);
    if (posM) {
      add({ type: 'textPos', value: /فوق|اعلي/.test(posM[1]) ? 'top' : (/تحت|اسفل/.test(posM[1]) ? 'bottom' : 'center') }, base + posM.index);
    }
    if (/كبر النص|النص اكبر/.test(c)) add({ type: 'textSize', delta: 16 }, base);
    else if (/صغر النص|النص اصغر/.test(c)) add({ type: 'textSize', delta: -16 }, base);
    else {
      var sizeM = c.match(/حجم النص\s*(\d+)/);
      if (sizeM) add({ type: 'textSize', value: clamp(parseInt(sizeM[1], 10), 16, 120) }, base);
    }
    var colorM = c.match(/(?:لون النص|النص)\s*(?:بال|ب|لونه)?\s*(احمر|ابيض|اسود|اصفر|ازرق|اخضر|وردي|برتقالي|بنفسجي)/);
    if (colorM && /لون|بال/.test(c)) {
      var colors = { 'احمر': '#ff3b30', 'ابيض': '#ffffff', 'اسود': '#000000', 'اصفر': '#ffeb3b', 'ازرق': '#2196f3', 'اخضر': '#4caf50', 'وردي': '#ff6fa5', 'برتقالي': '#ff9800', 'بنفسجي': '#9c27b0' };
      add({ type: 'textColor', value: colors[colorM[1]] }, base + colorM.index);
    }

    if (found.length === before) {
      var filler = /^(من فضلك|لو سمحت|ممكن|عاوز|عايز|اعمل|الفيديو|فيديو|تمام|يلا|بسرعه)$/.test(c);
      if (!filler && c.length > 2) unrecognized.push(origSlice(norm, base, base + c.length).trim());
    }
  });

  found.sort(function (a, b) { return a.pos - b.pos; });
  var ops = found.map(function (f) { return f.op; });
  return {
    ops: ops,
    summary: ops.map(describeOp),
    unknown: ops.length === 0,
    unrecognized: unrecognized
  };
}

/* ================= محرك التصدير (Canvas + MediaRecorder + WebAudio) ================= */
function montageExportSupported() {
  return typeof document !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    !!HTMLCanvasElement.prototype.captureStream;
}
function pickMimeType() {
  var candidates = [
    'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus',
    'video/webm', 'video/mp4'
  ];
  for (var i = 0; i < candidates.length; i++) {
    try { if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i]; } catch (e) {}
  }
  return '';
}
function even(n) { n = Math.round(n); return n % 2 ? n + 1 : n; }
function exportDimensions(state, vw, vh) {
  switch (state.ratio) {
    case '16:9': return { w: 1280, h: 720 };
    case '9:16': return { w: 720, h: 1280 };
    case '1:1': return { w: 960, h: 960 };
    case '4:5': return { w: 864, h: 1080 };
    case '3:4': return { w: 810, h: 1080 };
    default: {
      var scale = Math.min(1, 1280 / Math.max(vw || 1280, vh || 720));
      return { w: even((vw || 1280) * scale), h: even((vh || 720) * scale) };
    }
  }
}
function loadVideoMeta(video, timeoutMs) {
  return new Promise(function (resolve, reject) {
    if (video.readyState >= 1 && video.duration) return resolve();
    var timer = setTimeout(function () { cleanup(); reject(new Error('الفيديو أخد وقت طويل في التحميل، جرّب ملف أصغر')); }, timeoutMs || 20000);
    function cleanup() {
      clearTimeout(timer);
      video.removeEventListener('loadedmetadata', ok);
      video.removeEventListener('error', bad);
    }
    function ok() { cleanup(); resolve(); }
    function bad() { cleanup(); reject(new Error('مش قادر أقرأ الفيديو ده — جرّب صيغة MP4 أو WebM')); }
    video.addEventListener('loadedmetadata', ok);
    video.addEventListener('error', bad);
  });
}
function seekVideo(video, time) {
  return new Promise(function (resolve) {
    if (Math.abs(video.currentTime - time) < 0.05 && video.readyState >= 2) return resolve();
    var done = false;
    var timer = setTimeout(finish, 4000);
    function finish() {
      if (done) return; done = true; clearTimeout(timer);
      video.removeEventListener('seeked', finish); resolve();
    }
    video.addEventListener('seeked', finish);
    try { video.currentTime = time; } catch (e) { finish(); }
  });
}
function drawMontageFrame(ctx, video, state, w, h) {
  ctx.filter = 'none';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  var vw = video.videoWidth || w, vh = video.videoHeight || h;
  var scale = Math.max(w / vw, h / vh); // cover: يملأ الإطار ويقص الزيادة
  var dw = vw * scale, dh = vh * scale;
  try { ctx.filter = montageFilterCss(state); } catch (e) { ctx.filter = 'none'; }
  ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
  ctx.filter = 'none';
  if (state.text) {
    var fontPx = Math.max(14, state.textSize * Math.min(w, h) / 720);
    ctx.font = '800 ' + fontPx + 'px system-ui, "Segoe UI", Tahoma, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var maxW = w * 0.88, lines = [], line = '';
    String(state.text).split(/\s+/).forEach(function (word) {
      var test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = word; }
      else line = test;
    });
    if (line) lines.push(line);
    var lh = fontPx * 1.3, pad = fontPx * 0.9;
    var startY = state.textPos === 'top' ? pad + lh / 2
      : state.textPos === 'center' ? h / 2 - (lines.length - 1) * lh / 2
      : h - pad - (lines.length - 1) * lh - lh / 2;
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = fontPx / 6;
    ctx.lineWidth = Math.max(2, fontPx / 9);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.fillStyle = state.textColor;
    lines.forEach(function (ln, i) {
      ctx.strokeText(ln, w / 2, startY + i * lh, maxW);
      ctx.fillText(ln, w / 2, startY + i * lh, maxW);
    });
    ctx.shadowBlur = 0;
  }
}

/* exportMontage(state, files[, onProgress|{onProgress}]) -> Promise<Blob>
   files: [clip1, clip2?] أو {clip1, clip2} — File/Blob أو رابط. القص على المقطع الأول،
   والمقطع التاني بيتلحق كامل بعده. بيشتغل في الزمن الحقيقي (مدة الناتج). */
async function exportMontage(stateInput, filesInput, progressArg) {
  var onProgress = typeof progressArg === 'function' ? progressArg
    : (progressArg && typeof progressArg.onProgress === 'function' ? progressArg.onProgress : null);
  function progress(pct, label) { if (onProgress) { try { onProgress(clamp(pct, 0, 100), label || ''); } catch (e) {} } }
  if (typeof document === 'undefined') throw new Error('التصدير بيشتغل في المتصفح بس');
  if (!montageExportSupported()) {
    throw new Error('المتصفح ده مش بيدعم تصدير الفيديو (MediaRecorder). جرّب Chrome أو Edge على الكمبيوتر أو الموبايل 🙏');
  }
  var state = applyOpsToState(stateInput || {}, []);
  var files = [];
  if (Array.isArray(filesInput)) files = filesInput.filter(Boolean);
  else if (filesInput && typeof filesInput === 'object' && !(filesInput instanceof Blob)) {
    files = [filesInput.clip1 || filesInput.file1 || filesInput.first,
             filesInput.clip2 || filesInput.file2 || filesInput.second].filter(Boolean);
  } else if (filesInput) files = [filesInput];
  if (!files.length) throw new Error('ارفع فيديو الأول قبل التصدير 🎬');

  var videos = [], objectUrls = [], audioCtx = null, rafId = 0;
  try {
    progress(1, 'بنجهّز الفيديو…');
    files.slice(0, 2).forEach(function (file) {
      var v = document.createElement('video');
      v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
      v.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;bottom:0;inset-inline-start:0';
      if (typeof file === 'string') v.src = file;
      else { var url = URL.createObjectURL(file); objectUrls.push(url); v.src = url; }
      document.body.appendChild(v);
      videos.push(v);
    });
    for (var vi = 0; vi < videos.length; vi++) await loadVideoMeta(videos[vi]);

    var segments = videos.map(function (v, idx) {
      var dur = isFinite(v.duration) ? v.duration : 0;
      if (idx === 0) {
        var start = Math.min(state.trimStart, Math.max(0, dur - 0.1));
        var end = state.trimEnd === null ? dur : Math.min(state.trimEnd, dur);
        if (end <= start) throw new Error('نقطة نهاية القص قبل البداية — عدّل القص وجرّب تاني');
        return { video: v, start: start, end: end };
      }
      return { video: v, start: 0, end: dur };
    });
    var totalOut = segments.reduce(function (a, s) { return a + (s.end - s.start); }, 0) / state.speed;
    if (!(totalOut > 0)) throw new Error('مدة الفيديو صفر — جرّب ملف تاني');

    var dims = exportDimensions(state, videos[0].videoWidth, videos[0].videoHeight);
    var canvas = document.createElement('canvas');
    canvas.width = dims.w; canvas.height = dims.h;
    var ctx = canvas.getContext('2d');
    drawMontageFrame(ctx, videos[0], state, dims.w, dims.h);

    var stream = canvas.captureStream(30);
    if (!state.muted && state.volume > 0) {
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          audioCtx = new AC();
          var dest = audioCtx.createMediaStreamDestination();
          var gain = audioCtx.createGain();
          gain.gain.value = state.volume;
          gain.connect(dest);
          videos.forEach(function (v) {
            var src = audioCtx.createMediaElementSource(v);
            src.connect(gain);
          });
          dest.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
          if (audioCtx.state === 'suspended') await audioCtx.resume();
        }
      } catch (e) { audioCtx = null; /* نكمل من غير صوت بدل ما التصدير يقع */ }
    }

    var mime = pickMimeType();
    var recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6000000 } : undefined);
    var chunks = [];
    recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    var stopped = new Promise(function (resolve) { recorder.onstop = resolve; });

    var doneOut = 0;
    recorder.start(250);
    for (var si = 0; si < segments.length; si++) {
      var seg = segments[si], v2 = seg.video;
      v2.playbackRate = state.speed;
      v2.muted = !audioCtx; // الصوت بيروح للملف بس، مش للسماعة
      v2.volume = 1;
      await seekVideo(v2, seg.start);
      drawMontageFrame(ctx, v2, state, dims.w, dims.h);
      try { await v2.play(); }
      catch (e) { throw new Error('المتصفح منع تشغيل الفيديو للتصدير — دوس تصدير تاني'); }
      var deadline = Date.now() + ((seg.end - seg.start) / state.speed) * 1000 + 25000;
      await new Promise(function (resolve) {
        function frame() {
          drawMontageFrame(ctx, v2, state, dims.w, dims.h);
          var played = clamp(v2.currentTime - seg.start, 0, seg.end - seg.start) / state.speed;
          progress(2 + 96 * (doneOut + played) / totalOut,
            segments.length > 1 ? 'بنصدّر المقطع ' + (si + 1) + ' من ' + segments.length + '…' : 'بنصدّر الفيديو…');
          if (v2.ended || v2.currentTime >= seg.end - 0.03 || Date.now() > deadline) return resolve();
          rafId = requestAnimationFrame(frame);
        }
        frame();
      });
      v2.pause();
      doneOut += (seg.end - seg.start) / state.speed;
    }
    progress(99, 'بنقفّل الملف…');
    recorder.stop();
    await stopped;
    var blob = new Blob(chunks, { type: recorder.mimeType || mime || 'video/webm' });
    if (!blob.size) throw new Error('التصدير طلع فاضي — جرّب تاني أو قصّر الفيديو');
    progress(100, 'خلص ✅');
    return blob;
  } finally {
    if (rafId) cancelAnimationFrame(rafId);
    videos.forEach(function (v) { try { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); } catch (e) {} });
    objectUrls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} });
    if (audioCtx) { try { audioCtx.close(); } catch (e) {} }
  }
}
function montageFileExt(blob) {
  return blob && /mp4/.test(blob.type || '') ? 'mp4' : 'webm';
}

/* ================= واجهات (محرر يدوي + مساعد) ================= */
var MNT_CSS = [
  '.mnt-head{background:linear-gradient(120deg,#039be5,#0277bd 60%,#01579b);color:#fff;border-radius:26px;padding:20px;margin:14px 0;display:flex;gap:14px;align-items:center}',
  '.mnt-head h2{margin:4px 0;font-size:26px}.mnt-head small{opacity:.92}',
  '.mnt-head .mnt-art{font-size:56px;background:rgba(255,255,255,.16);border-radius:20px;width:104px;height:104px;display:grid;place-items:center;flex:none}',
  '.mnt-stage{background:#0b2239;border-radius:22px;padding:14px;margin:14px 0;box-shadow:0 10px 28px rgba(2,60,100,.35)}',
  '.mnt-frame{position:relative;margin:0 auto;background:#000;border-radius:14px;overflow:hidden;max-height:62vh;width:100%}',
  '.mnt-frame video{width:100%;height:100%;object-fit:cover;display:block;background:#000}',
  '.mnt-frame .mnt-ratio-tag{position:absolute;top:10px;inset-inline-start:10px;background:rgba(0,0,0,.55);color:#fff;border-radius:999px;padding:3px 12px;font-size:12.5px;font-weight:800;direction:ltr}',
  '.mnt-overlay{position:absolute;inset-inline:4%;text-align:center;font-weight:800;line-height:1.35;text-shadow:0 2px 10px rgba(0,0,0,.75),0 0 2px rgba(0,0,0,.9);pointer-events:none;word-break:break-word}',
  '.mnt-overlay.top{top:6%}.mnt-overlay.center{top:50%;transform:translateY(-50%)}.mnt-overlay.bottom{bottom:6%}',
  '.mnt-empty{color:#bfe3f7;text-align:center;padding:44px 16px;font-weight:700}',
  '.mnt-transport{display:flex;gap:10px;align-items:center;margin-top:12px;color:#dff2fd;font-weight:800}',
  '.mnt-transport .mnt-time{direction:ltr;font-variant-numeric:tabular-nums}',
  '.mnt-timeline{direction:ltr;position:relative;height:34px;background:rgba(255,255,255,.14);border-radius:10px;margin-top:10px;cursor:pointer;overflow:hidden}',
  '.mnt-timeline .mnt-sel{position:absolute;top:0;bottom:0;background:rgba(41,182,246,.55);border-inline:3px solid #ffca28}',
  '.mnt-timeline .mnt-playhead{position:absolute;top:0;bottom:0;width:3px;background:#ffca28;box-shadow:0 0 8px #ffca28}',
  '.mnt-tools{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px}',
  '.mnt-tools .card{margin:0}.mnt-tools h3{margin:0 0 10px;color:#01579b}',
  '.mnt-chiprow{display:flex;gap:8px;flex-wrap:wrap}',
  '.mnt-chip{border:1.5px solid #b3e0f7;background:#fff;color:#01579b;border-radius:999px;padding:8px 14px;font-weight:800;cursor:pointer}',
  '.mnt-chip.on{background:#0277bd;color:#fff;border-color:#0277bd}',
  '.mnt-slider{display:flex;align-items:center;gap:10px;margin:9px 0;font-weight:700;color:#33617f}',
  '.mnt-slider label{flex:0 0 86px}.mnt-slider output{flex:0 0 52px;text-align:center;direction:ltr;font-variant-numeric:tabular-nums}',
  '.mnt-slider input[type=range]{flex:1;accent-color:#0277bd}',
  '.mnt-num{width:84px;padding:9px;border:1.5px solid #b3e0f7;border-radius:12px;background:#fbfeff;direction:ltr;text-align:center}',
  '.mnt-progress{height:14px;background:#e1f0fb;border-radius:99px;overflow:hidden;margin:10px 0}',
  '.mnt-progress i{display:block;height:100%;width:0;background:linear-gradient(90deg,#29b6f6,#0277bd);border-radius:99px;transition:width .25s}',
  '.mnt-result video{width:100%;max-height:60vh;border-radius:16px;background:#000}',
  '.mnt-chat{display:flex;flex-direction:column;gap:10px;margin:14px 0}',
  '.mnt-bubble{max-width:88%;padding:13px 16px;border-radius:20px;line-height:1.75;background:#fff;box-shadow:0 4px 14px rgba(2,119,189,.12);align-self:flex-start;word-break:break-word}',
  '.mnt-bubble.me{align-self:flex-end;background:linear-gradient(135deg,#29b6f6,#0277bd);color:#fff}',
  '.mnt-bubble ul{margin:6px 0;padding-inline-start:20px}',
  '.mnt-bubble video{width:100%;max-height:55vh;border-radius:14px;background:#000;margin-top:8px}',
  '.mnt-examples{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}',
  '.mnt-lock{font-size:64px;text-align:center}',
  '@media(max-width:560px){.mnt-head .mnt-art{display:none}.mnt-bubble{max-width:96%}}'
].join('\n');
function ensureMontageCss() {
  if (typeof document === 'undefined' || document.getElementById('mnt-css')) return;
  var st = document.createElement('style');
  st.id = 'mnt-css'; st.textContent = MNT_CSS;
  document.head.appendChild(st);
}
function pageEl() { return typeof document !== 'undefined' ? document.getElementById('page') : null; }

/* ---------- المحرر اليدوي ---------- */
var editor = {
  state: defaultMontageState(), history: [],
  file1: null, file2: null, url1: '', url2: '', duration: 0, root: null, exporting: false
};
function editorSnapshot() { return JSON.stringify(editor.state); }
function editorPushHistory(prevJson) {
  if (prevJson && prevJson !== editorSnapshot()) {
    editor.history.push(prevJson);
    if (editor.history.length > 60) editor.history.shift();
  }
  syncEditorUndo();
}
function editorCommit(mutator) {
  var prev = editorSnapshot();
  mutator(editor.state);
  editor.state = normalizeState(editor.state);
  editorPushHistory(prev);
  syncEditorUI();
}
function syncEditorUndo() {
  if (!editor.root) return;
  var btn = editor.root.querySelector('#mntUndo');
  if (btn) btn.disabled = !editor.history.length || editor.exporting;
}
function bindContinuous(el, applyFn) {
  if (!el) return;
  var before = null;
  function capture() { if (before === null) before = editorSnapshot(); }
  el.addEventListener('pointerdown', capture);
  el.addEventListener('focus', capture);
  el.addEventListener('input', function () {
    capture();
    applyFn(el);
    editor.state = normalizeState(editor.state);
    syncEditorUI(el);
  });
  el.addEventListener('change', function () {
    editorPushHistory(before); before = null; syncEditorUI();
  });
}
function fmtClock(s) {
  s = Math.max(0, Number(s) || 0);
  var m = Math.floor(s / 60), r = Math.floor(s % 60);
  return m + ':' + (r < 10 ? '0' : '') + r;
}

function renderEditor() {
  var page = pageEl(); if (!page) return;
  ensureMontageCss();
  var s = editor.state;
  var speedBtns = [0.5, 0.75, 1, 1.25, 1.5, 2].map(function (v) {
    return '<button type="button" class="mnt-chip" data-speed="' + v + '">×' + v + '</button>';
  }).join('');
  var filterBtns = FILTERS.map(function (f) {
    return '<button type="button" class="mnt-chip" data-filter="' + f + '">' + FILTER_NAMES[f] + '</button>';
  }).join('');
  var ratioBtns = [['original', 'الأصلي'], ['16:9', '16:9 عرضي'], ['9:16', '9:16 طولي'], ['1:1', '1:1 مربع']].map(function (r) {
    return '<button type="button" class="mnt-chip" data-ratio="' + r[0] + '">' + r[1] + '</button>';
  }).join('');
  var posBtns = [['top', 'فوق'], ['center', 'في الوسط'], ['bottom', 'تحت']].map(function (r) {
    return '<button type="button" class="mnt-chip" data-textpos="' + r[0] + '">' + r[1] + '</button>';
  }).join('');

  page.innerHTML =
  '<div dir="rtl">' +
  '<section class="mnt-head anim"><div style="flex:1;min-width:0"><small>مجانًا · التصدير على جهازك</small>' +
    '<h2>🎬 المحرر الاحترافي</h2><small>قص وسرعة وفلاتر ونصوص وأبعاد ودمج مقطع تاني — وبعدين صدّر وحمّل النتيجة.</small></div>' +
    '<div class="mnt-art">🎞️</div></section>' +
  (montageExportSupported() ? '' :
    '<div class="card center"><h3>⚠️ المتصفح ده مش بيدعم التصدير</h3><p class="small">تقدر تجرّب الأدوات والمعاينة، بس زر التصدير محتاج Chrome أو Edge حديث (MediaRecorder).</p></div>') +

  '<section class="card anim"><h3 style="margin-top:0">١) ارفع الفيديو</h3>' +
    '<div class="field"><label>المقطع الأساسي</label><input id="mntFile1" type="file" accept="video/*"></div>' +
    '<p class="small" id="mntFile1Name">' + (editor.file1 ? 'المقطع الحالي: ' + mEsc(editor.file1.name || 'فيديو') : 'لسه مفيش فيديو — اختار ملف من جهازك.') + '</p>' +
    '<div class="field"><label>دمج مقطع تاني (اختياري — بيتلحق كامل بعد الأول عند التصدير)</label>' +
    '<input id="mntFile2" type="file" accept="video/*"></div>' +
    '<p class="small" id="mntFile2Name">' + (editor.file2 ? 'المقطع التاني: ' + mEsc(editor.file2.name || 'فيديو') : 'من غير مقطع تاني.') + '</p>' +
    '<button type="button" class="btn ghost" id="mntRemove2"' + (editor.file2 ? '' : ' style="display:none"') + '>شيل المقطع التاني</button>' +
  '</section>' +

  '<section class="mnt-stage anim"><div class="mnt-frame" id="mntFrame">' +
    '<video id="mntVideo" playsinline preload="auto"></video>' +
    '<div class="mnt-overlay bottom" id="mntOverlay"></div>' +
    '<span class="mnt-ratio-tag" id="mntRatioTag">original</span>' +
    '<div class="mnt-empty" id="mntEmpty">🎬 ارفع فيديو وهيظهر هنا للمعاينة</div>' +
  '</div>' +
  '<div class="mnt-transport"><button type="button" class="btn" id="mntPlay">▶ شغّل</button>' +
    '<span class="mnt-time" id="mntTime">0:00 / 0:00</span><span class="spacer"></span>' +
    '<span class="small" style="color:#bfe3f7">المعاينة بالقص والفلتر والنص</span></div>' +
  '<div class="mnt-timeline" id="mntTimeline" title="دوس للتنقل في الفيديو">' +
    '<div class="mnt-sel" id="mntSel"></div><div class="mnt-playhead" id="mntPlayhead"></div></div>' +
  '</section>' +

  '<div class="mnt-tools">' +
    '<section class="card"><h3>✂️ القص</h3>' +
      '<div class="mnt-slider"><label>البداية</label><input type="range" id="mntTrimStart" min="0" max="100" step="0.1" value="' + s.trimStart + '">' +
        '<input class="mnt-num" type="number" id="mntTrimStartNum" min="0" step="0.1" value="' + s.trimStart + '"></div>' +
      '<div class="mnt-slider"><label>النهاية</label><input type="range" id="mntTrimEnd" min="0" max="100" step="0.1" value="100">' +
        '<input class="mnt-num" type="number" id="mntTrimEndNum" min="0" step="0.1" value=""></div>' +
      '<p class="small" id="mntTrimInfo">ارفع فيديو عشان تظبط القص بالثانية.</p></section>' +

    '<section class="card"><h3>⏩ السرعة</h3><div class="mnt-chiprow">' + speedBtns + '</div>' +
      '<div class="mnt-slider"><label>سرعة مخصصة</label><input type="range" id="mntSpeed" min="0.25" max="3" step="0.05" value="' + s.speed + '">' +
      '<output id="mntSpeedOut">×' + s.speed + '</output></div></section>' +

    '<section class="card"><h3>🎨 الفلاتر والألوان</h3><div class="mnt-chiprow">' + filterBtns + '</div>' +
      '<div class="mnt-slider"><label>الإضاءة</label><input type="range" id="mntBrightness" min="0.4" max="1.8" step="0.01" value="' + s.brightness + '"><output id="mntBrightnessOut"></output></div>' +
      '<div class="mnt-slider"><label>التباين</label><input type="range" id="mntContrast" min="0.4" max="1.8" step="0.01" value="' + s.contrast + '"><output id="mntContrastOut"></output></div>' +
      '<div class="mnt-slider"><label>الألوان</label><input type="range" id="mntSaturation" min="0" max="2.2" step="0.01" value="' + s.saturation + '"><output id="mntSaturationOut"></output></div></section>' +

    '<section class="card"><h3>🔤 النص على الفيديو</h3>' +
      '<div class="field"><label>النص</label><input id="mntText" type="text" maxlength="160" placeholder="اكتب النص اللي يظهر على الفيديو" value="' + mEsc(s.text) + '"></div>' +
      '<div class="mnt-chiprow">' + posBtns + '</div>' +
      '<div class="mnt-slider"><label>حجم النص</label><input type="range" id="mntTextSize" min="20" max="100" step="1" value="' + s.textSize + '"><output id="mntTextSizeOut"></output></div>' +
      '<div class="mnt-slider"><label>لون النص</label><input type="color" id="mntTextColor" value="' + mEsc(s.textColor) + '"><output>' + mEsc(s.textColor) + '</output></div></section>' +

    '<section class="card"><h3>📐 الأبعاد</h3><div class="mnt-chiprow">' + ratioBtns + '</div>' +
      '<p class="small">9:16 للريلز والتيك توك، 16:9 لليوتيوب، 1:1 مربع. الصورة بتملأ الإطار وتتقص الزيادة من الأطراف.</p></section>' +

    '<section class="card"><h3>🔊 الصوت</h3>' +
      '<label class="mnt-slider" style="cursor:pointer"><input type="checkbox" id="mntMuted"' + (s.muted ? ' checked' : '') + '> كتم الصوت في النتيجة</label>' +
      '<div class="mnt-slider"><label>مستوى الصوت</label><input type="range" id="mntVolume" min="0" max="1.5" step="0.05" value="' + Math.min(1.5, s.volume) + '"><output id="mntVolumeOut"></output></div>' +
      '<p class="small">المعاينة بتسمع لحد 100%، والتصدير يقدر يعلي لحد 150%.</p></section>' +
  '</div>' +

  '<section class="card anim"><div class="row">' +
    '<button type="button" class="btn ghost" id="mntUndo">↩️ تراجع</button>' +
    '<button type="button" class="btn ghost" id="mntReset">🔄 تصفير الأدوات</button>' +
    '<span class="spacer"></span>' +
    '<button type="button" class="btn ghost" id="mntGoAi">🤖 جرّب مساعد المونتاج</button></div>' +
    '<button type="button" class="btn big" id="mntExport" style="width:100%;margin-top:14px">🎬 صدّر الفيديو وحمّله</button>' +
    '<p class="small center">التصدير بيشتغل في الزمن الحقيقي على جهازك — سيب الصفحة مفتوحة لحد ما يخلص، والنتيجة WebM (أو MP4 لو متصفحك بيدعمه).</p>' +
    '<div id="mntExportArea"></div></section>' +
  '</div>';

  editor.root = page;
  wireEditor();
  syncEditorUI();
}

function editorVideo() { return editor.root ? editor.root.querySelector('#mntVideo') : null; }

function wireEditor() {
  var root = editor.root;
  var video = editorVideo();
  if (editor.url1 && video) video.src = editor.url1;

  root.querySelector('#mntFile1').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    if (editor.url1) URL.revokeObjectURL(editor.url1);
    editor.file1 = f; editor.url1 = URL.createObjectURL(f); editor.duration = 0;
    editor.state.trimStart = 0; editor.state.trimEnd = null;
    video.src = editor.url1;
    root.querySelector('#mntFile1Name').textContent = 'المقطع الحالي: ' + f.name;
    syncEditorUI();
  });
  root.querySelector('#mntFile2').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    if (editor.url2) URL.revokeObjectURL(editor.url2);
    editor.file2 = f; editor.url2 = URL.createObjectURL(f);
    root.querySelector('#mntFile2Name').textContent = 'المقطع التاني: ' + f.name + ' (هيتلحق بعد الأول)';
    root.querySelector('#mntRemove2').style.display = '';
    mToast('اتضاف المقطع التاني ✅ هيتلحق في آخر النتيجة');
  });
  root.querySelector('#mntRemove2').addEventListener('click', function () {
    if (editor.url2) URL.revokeObjectURL(editor.url2);
    editor.file2 = null; editor.url2 = '';
    root.querySelector('#mntFile2').value = '';
    root.querySelector('#mntFile2Name').textContent = 'من غير مقطع تاني.';
    this.style.display = 'none';
  });

  video.addEventListener('loadedmetadata', function () {
    editor.duration = isFinite(video.duration) ? video.duration : 0;
    if (editor.state.trimEnd === null || editor.state.trimEnd > editor.duration) editor.state.trimEnd = null;
    syncEditorUI();
  });
  video.addEventListener('timeupdate', function () {
    var end = editor.state.trimEnd === null ? editor.duration : editor.state.trimEnd;
    if (!video.paused && end && video.currentTime >= end) { video.pause(); }
    syncEditorTransport();
  });
  video.addEventListener('play', syncEditorTransport);
  video.addEventListener('pause', syncEditorTransport);
  video.addEventListener('seeked', syncEditorTransport);

  root.querySelector('#mntPlay').addEventListener('click', function () {
    if (!editor.file1) return mToast('ارفع فيديو الأول 🎬');
    if (video.paused) {
      var end = editor.state.trimEnd === null ? editor.duration : editor.state.trimEnd;
      if (video.currentTime < editor.state.trimStart || (end && video.currentTime >= end - 0.05)) {
        video.currentTime = editor.state.trimStart;
      }
      video.play().catch(function () { mToast('المتصفح منع التشغيل، دوس تاني'); });
    } else video.pause();
  });
  root.querySelector('#mntTimeline').addEventListener('click', function (e) {
    if (!editor.duration) return;
    var rect = this.getBoundingClientRect();
    var ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    video.currentTime = ratio * editor.duration;
    syncEditorTransport();
  });

  bindContinuous(root.querySelector('#mntTrimStart'), function (el) {
    editor.state.trimStart = parseFloat(el.value) || 0;
    if (editor.state.trimEnd !== null && editor.state.trimEnd <= editor.state.trimStart) {
      editor.state.trimEnd = Math.min(editor.duration || editor.state.trimStart + 0.5, editor.state.trimStart + 0.5);
    }
    if (video.readyState >= 1) video.currentTime = editor.state.trimStart;
  });
  bindContinuous(root.querySelector('#mntTrimEnd'), function (el) {
    var v = parseFloat(el.value) || 0;
    editor.state.trimEnd = (editor.duration && v >= editor.duration - 0.05) ? null : v;
    if (editor.state.trimEnd !== null && editor.state.trimEnd <= editor.state.trimStart) {
      editor.state.trimStart = Math.max(0, editor.state.trimEnd - 0.5);
    }
  });
  bindContinuous(root.querySelector('#mntTrimStartNum'), function (el) {
    editor.state.trimStart = clamp(parseFloat(el.value) || 0, 0, editor.duration || 1e9);
  });
  bindContinuous(root.querySelector('#mntTrimEndNum'), function (el) {
    var v = parseFloat(el.value);
    editor.state.trimEnd = isFinite(v) && v > 0 ? v : null;
  });
  bindContinuous(root.querySelector('#mntSpeed'), function (el) { editor.state.speed = parseFloat(el.value) || 1; });
  bindContinuous(root.querySelector('#mntBrightness'), function (el) { editor.state.brightness = parseFloat(el.value) || 1; });
  bindContinuous(root.querySelector('#mntContrast'), function (el) { editor.state.contrast = parseFloat(el.value) || 1; });
  bindContinuous(root.querySelector('#mntSaturation'), function (el) { editor.state.saturation = parseFloat(el.value) || 0; });
  bindContinuous(root.querySelector('#mntText'), function (el) { editor.state.text = el.value; });
  bindContinuous(root.querySelector('#mntTextSize'), function (el) { editor.state.textSize = parseFloat(el.value) || 48; });
  bindContinuous(root.querySelector('#mntTextColor'), function (el) { editor.state.textColor = el.value; });
  bindContinuous(root.querySelector('#mntVolume'), function (el) {
    editor.state.volume = parseFloat(el.value) || 0;
    if (editor.state.volume > 0) editor.state.muted = false;
  });

  root.querySelectorAll('[data-speed]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      editorCommit(function (s) { s.speed = parseFloat(btn.getAttribute('data-speed')); });
    });
  });
  root.querySelectorAll('[data-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      editorCommit(function (s) { s.filter = btn.getAttribute('data-filter'); });
    });
  });
  root.querySelectorAll('[data-ratio]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      editorCommit(function (s) { s.ratio = btn.getAttribute('data-ratio'); });
    });
  });
  root.querySelectorAll('[data-textpos]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      editorCommit(function (s) { s.textPos = btn.getAttribute('data-textpos'); });
    });
  });
  root.querySelector('#mntMuted').addEventListener('change', function () {
    var checked = this.checked;
    editorCommit(function (s) { s.muted = checked; });
  });
  root.querySelector('#mntUndo').addEventListener('click', function () {
    var prev = editor.history.pop();
    if (!prev) return;
    editor.state = normalizeState(JSON.parse(prev));
    syncEditorUI(); syncEditorUndo();
    mToast('رجعنا خطوة ↩️');
  });
  root.querySelector('#mntReset').addEventListener('click', function () {
    editorCommit(function () { editor.state = defaultMontageState(); });
    mToast('اتصفّرت الأدوات 🔄');
  });
  root.querySelector('#mntGoAi').addEventListener('click', function () { mGo('ai'); });
  root.querySelector('#mntExport').addEventListener('click', runEditorExport);
}

function syncEditorTransport() {
  if (!editor.root || !document.contains(editor.root)) return;
  var video = editorVideo(); if (!video) return;
  var timeEl = editor.root.querySelector('#mntTime');
  var playBtn = editor.root.querySelector('#mntPlay');
  if (timeEl) timeEl.textContent = fmtClock(video.currentTime) + ' / ' + fmtClock(editor.duration);
  if (playBtn) playBtn.textContent = video.paused ? '▶ شغّل' : '⏸ وقّف';
  var dur = editor.duration || 0;
  var sel = editor.root.querySelector('#mntSel');
  var head = editor.root.querySelector('#mntPlayhead');
  if (dur > 0 && sel && head) {
    var start = editor.state.trimStart / dur * 100;
    var end = (editor.state.trimEnd === null ? dur : editor.state.trimEnd) / dur * 100;
    sel.style.left = start + '%'; sel.style.width = Math.max(0, end - start) + '%';
    head.style.left = clamp(video.currentTime / dur * 100, 0, 100) + '%';
  }
}

function syncEditorUI(exceptEl) {
  if (!editor.root || !document.contains(editor.root)) return;
  var root = editor.root, s = editor.state, video = editorVideo();
  function setVal(sel, val) {
    var el = root.querySelector(sel);
    if (el && el !== exceptEl && String(el.value) !== String(val)) el.value = val;
    return el;
  }
  var dur = editor.duration || 100;
  var endVal = s.trimEnd === null ? dur : s.trimEnd;
  ['#mntTrimStart', '#mntTrimEnd'].forEach(function (sel) {
    var el = root.querySelector(sel); if (el) el.max = dur;
  });
  setVal('#mntTrimStart', s.trimStart);
  setVal('#mntTrimEnd', endVal);
  setVal('#mntTrimStartNum', round2(s.trimStart));
  setVal('#mntTrimEndNum', round2(endVal));
  setVal('#mntSpeed', s.speed);
  setVal('#mntBrightness', s.brightness);
  setVal('#mntContrast', s.contrast);
  setVal('#mntSaturation', s.saturation);
  setVal('#mntText', s.text);
  setVal('#mntTextSize', s.textSize);
  setVal('#mntTextColor', s.textColor);
  setVal('#mntVolume', Math.min(1.5, s.volume));
  var mutedEl = root.querySelector('#mntMuted');
  if (mutedEl && mutedEl !== exceptEl) mutedEl.checked = s.muted;

  function out(sel, txt) { var el = root.querySelector(sel); if (el) el.textContent = txt; }
  out('#mntSpeedOut', '×' + round2(s.speed));
  out('#mntBrightnessOut', Math.round(s.brightness * 100) + '%');
  out('#mntContrastOut', Math.round(s.contrast * 100) + '%');
  out('#mntSaturationOut', Math.round(s.saturation * 100) + '%');
  out('#mntTextSizeOut', Math.round(s.textSize));
  out('#mntVolumeOut', Math.round(s.volume * 100) + '%');
  out('#mntTrimInfo', editor.duration
    ? 'المقطع من ' + fmtSec(s.trimStart) + ' إلى ' + fmtSec(endVal) +
      ' — مدة النتيجة قبل السرعة: ' + fmtSec(Math.max(0, endVal - s.trimStart)) +
      (editor.file2 ? ' + المقطع التاني كامل' : '')
    : 'ارفع فيديو عشان تظبط القص بالثانية.');

  root.querySelectorAll('[data-speed]').forEach(function (b) {
    b.classList.toggle('on', Math.abs(parseFloat(b.getAttribute('data-speed')) - s.speed) < 0.001);
  });
  root.querySelectorAll('[data-filter]').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-filter') === s.filter);
  });
  root.querySelectorAll('[data-ratio]').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-ratio') === s.ratio);
  });
  root.querySelectorAll('[data-textpos]').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-textpos') === s.textPos);
  });

  var frame = root.querySelector('#mntFrame');
  var overlay = root.querySelector('#mntOverlay');
  var empty = root.querySelector('#mntEmpty');
  var tag = root.querySelector('#mntRatioTag');
  if (frame) {
    var aspect = s.ratio === '16:9' ? '16 / 9' : s.ratio === '9:16' ? '9 / 16'
      : s.ratio === '1:1' ? '1 / 1'
      : (video && video.videoWidth ? video.videoWidth + ' / ' + video.videoHeight : '16 / 9');
    frame.style.aspectRatio = aspect;
    frame.style.maxWidth = s.ratio === '9:16' ? '380px' : s.ratio === '1:1' ? '520px' : '100%';
  }
  if (tag) tag.textContent = s.ratio;
  if (empty) empty.style.display = editor.file1 ? 'none' : '';
  if (video) {
    video.style.display = editor.file1 ? '' : 'none';
    video.style.filter = montageFilterCss(s);
    video.playbackRate = s.speed;
    video.muted = s.muted;
    video.volume = clamp(s.volume, 0, 1);
  }
  if (overlay) {
    overlay.textContent = s.text;
    overlay.className = 'mnt-overlay ' + s.textPos;
    overlay.style.color = s.textColor;
    overlay.style.display = s.text ? '' : 'none';
    var frameW = frame ? frame.clientWidth : 640;
    overlay.style.fontSize = Math.max(13, s.textSize * Math.min(frameW, 720) / 720) + 'px';
  }
  syncEditorTransport();
  syncEditorUndo();
}

async function runEditorExport() {
  if (editor.exporting) return;
  if (!editor.file1) return mToast('ارفع فيديو الأول 🎬');
  if (!montageExportSupported()) {
    return mToast('المتصفح ده مش بيدعم التصدير — جرّب Chrome أو Edge حديث 🙏');
  }
  var area = editor.root.querySelector('#mntExportArea');
  var btn = editor.root.querySelector('#mntExport');
  editor.exporting = true; btn.disabled = true; syncEditorUndo();
  area.innerHTML = '<div class="mnt-progress"><i id="mntExportBar"></i></div>' +
    '<p class="small center" id="mntExportLabel">بنجهّز… سيب الصفحة مفتوحة</p>';
  try {
    var blob = await exportMontage(editor.state, [editor.file1, editor.file2].filter(Boolean), function (pct, label) {
      var bar = area.querySelector('#mntExportBar');
      var lab = area.querySelector('#mntExportLabel');
      if (bar) bar.style.width = pct + '%';
      if (lab) lab.textContent = (label || 'بنصدّر…') + ' ' + Math.round(pct) + '% — سيب الصفحة مفتوحة';
    });
    var url = URL.createObjectURL(blob);
    var name = 'fahmha-montage.' + montageFileExt(blob);
    area.innerHTML = '<div class="mnt-result"><h3>✅ النتيجة جاهزة</h3>' +
      '<video controls playsinline src="' + url + '"></video>' +
      '<a class="btn big" style="display:block;text-align:center;margin-top:12px;text-decoration:none" download="' + name + '" href="' + url + '">⬇️ حمّل الفيديو (' + (blob.size / 1048576).toFixed(1) + ' ميجا)</a></div>';
    mToast('خلص التصدير ✅ حمّل النتيجة');
  } catch (err) {
    area.innerHTML = '<p class="small center">⚠️ ' + mEsc(err && err.message ? err.message : err) + '</p>';
    mToast(err && err.message ? err.message : 'حصلت مشكلة في التصدير');
  } finally {
    editor.exporting = false; btn.disabled = false; syncEditorUndo();
  }
}

/* ---------- مساعد المونتاج (أوامر عربية) ---------- */
var aiMontage = { file: null, url: '', busy: false, lastResultUrl: '', lastResultSize: 0, lastExt: 'webm' };
var AI_EXAMPLES = [
  'قص من ثانية ٥ لثانية ٢٠ وسرّع x2 واكتم الصوت',
  'فلتر سينمائي وحوله طولي وحط نص "أهلًا بيكم"',
  'من 0:10 إلى 0:25، زوّد الإضاءة والتباين، الصوت نص',
  'بطّأ الفيديو وفلتر أبيض وأسود وخليه مربع'
];

function renderAiMontage() {
  var page = pageEl(); if (!page) return;
  ensureMontageCss();
  var user = mUser();
  var active = hasAssistantPackage(user);

  if (!active) {
    page.innerHTML =
    '<div dir="rtl">' +
    '<section class="mnt-head anim"><div style="flex:1;min-width:0"><small>قولّه يعمل إيه وهو ينفذ</small>' +
      '<h2>🤖 مساعد المونتاج الذكي</h2><small>ارفع فيديو واكتب أمرك بالعربي: «قص من ثانية ٥ ل٢٠ وسرّع x2 وحط نص…» وهو يمنتج ويطلع لك النتيجة.</small></div>' +
      '<div class="mnt-art">🤖</div></section>' +
    '<section class="card anim center"><div class="mnt-lock">🔒</div>' +
      '<h3>مساعد المونتاج مقفول</h3>' +
      '<p>فعّل <b>باقة تفعيل المساعد — 25 جنيه/شهر</b> ومساعد المونتاج يشتغل معاك على طول.</p>' +
      '<button type="button" class="btn big" id="mntAiPackages" style="width:100%">💎 فعّل باقة المساعد — 25 جنيه/شهر</button>' +
      '<p class="small" style="margin-top:14px">المحرر اليدوي مجاني ومتاح دلوقتي من غير باقة — قص وفلاتر ونصوص وتصدير بنفسك.</p>' +
      '<button type="button" class="btn ghost" id="mntAiEditor" style="width:100%">🎬 افتح المحرر اليدوي المجاني</button>' +
    '</section></div>';
    page.querySelector('#mntAiPackages').addEventListener('click', function () { mGo('packages'); });
    page.querySelector('#mntAiEditor').addEventListener('click', function () { mGo('editor'); });
    return;
  }

  var until = user && user.packageUntil ? String(user.packageUntil).slice(0, 10) : '';
  page.innerHTML =
  '<div dir="rtl">' +
  '<section class="mnt-head anim"><div style="flex:1;min-width:0"><small>مفعّل ✅' + (until ? ' لحد ' + mEsc(until) : '') + '</small>' +
    '<h2>🤖 مساعد المونتاج الذكي</h2><small>ارفع فيديو وقولّي أعمل إيه بالعربي، وأنا أنفذ وأبعت لك النتيجة هنا.</small></div>' +
    '<div class="mnt-art">🤖</div></section>' +

  '<div class="mnt-chat" id="mntAiChat">' +
    '<div class="mnt-bubble">أهلًا بيك 👋 ارفع فيديو تحت واكتب أمرك، زي: «قص من ثانية ٥ ل٢٠، سرّع x2، فلتر سينمائي، حوّله طولي، وحط نص أهلًا بيكم». أقدر أقص وأسرّع وأبطّأ وأحط فلاتر ونص وأغيّر الأبعاد والصوت والإضاءة — وكل ده بيتنفذ على جهازك.</div>' +
    (aiMontage.lastResultUrl
      ? '<div class="mnt-bubble">آخر نتيجة عملناها ✅<video controls playsinline src="' + aiMontage.lastResultUrl + '"></video>' +
        '<a class="btn" style="display:block;text-align:center;margin-top:10px;text-decoration:none" download="fahmha-ai-montage.' + aiMontage.lastExt + '" href="' + aiMontage.lastResultUrl + '">⬇️ حمّلها تاني</a></div>'
      : '') +
  '</div>' +

  '<section class="card anim"><h3 style="margin-top:0">🎬 الفيديو والأمر</h3>' +
    '<div class="field"><label>ارفع الفيديو</label><input id="mntAiFile" type="file" accept="video/*"></div>' +
    '<p class="small" id="mntAiFileName">' + (aiMontage.file ? 'الفيديو الحالي: ' + mEsc(aiMontage.file.name || 'فيديو') : 'لسه مفيش فيديو.') + '</p>' +
    '<video id="mntAiPreview" controls playsinline preload="metadata" style="width:100%;max-height:42vh;border-radius:16px;background:#000;' + (aiMontage.url ? '' : 'display:none') + '"' + (aiMontage.url ? ' src="' + aiMontage.url + '"' : '') + '></video>' +
    '<div class="field"><label>قولّي أعمل إيه؟</label>' +
    '<textarea id="mntAiCommand" rows="3" placeholder="مثال: قص من ثانية ٥ لثانية ٢٠ وسرّع x2 وفلتر دافئ وحط نص &quot;أهلًا بيكم&quot; تحت"></textarea></div>' +
    '<div class="mnt-examples" id="mntAiExamples">' +
      AI_EXAMPLES.map(function (ex, i) { return '<button type="button" class="mnt-chip" data-example="' + i + '">' + mEsc(ex) + '</button>'; }).join('') +
    '</div>' +
    '<button type="button" class="btn big" id="mntAiRun" style="width:100%">🤖 نفّذ المونتاج</button>' +
    '<p class="small center">التنفيذ بيشتغل في الزمن الحقيقي على جهازك — سيب الصفحة مفتوحة لحد ما النتيجة تظهر. المحرر اليدوي المجاني موجود لو عاوز تظبط بنفسك: ' +
    '<button type="button" class="linkbtn" id="mntAiEditor2" style="margin:0;padding:0">افتح المحرر 🎬</button></p>' +
  '</section></div>';

  page.querySelector('#mntAiFile').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    if (aiMontage.url) URL.revokeObjectURL(aiMontage.url);
    aiMontage.file = f; aiMontage.url = URL.createObjectURL(f);
    page.querySelector('#mntAiFileName').textContent = 'الفيديو الحالي: ' + f.name;
    var prev = page.querySelector('#mntAiPreview');
    prev.src = aiMontage.url; prev.style.display = '';
  });
  page.querySelectorAll('[data-example]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var ta = page.querySelector('#mntAiCommand');
      var ex = AI_EXAMPLES[parseInt(btn.getAttribute('data-example'), 10)];
      ta.value = ta.value.trim() ? ta.value.trim() + ' و' + ex : ex;
      ta.focus();
    });
  });
  page.querySelector('#mntAiEditor2').addEventListener('click', function () { mGo('editor'); });
  page.querySelector('#mntAiRun').addEventListener('click', function () { runAiMontage(page); });
}

function aiBubble(page, html, mine) {
  var chat = page.querySelector('#mntAiChat');
  if (!chat) return null;
  var div = document.createElement('div');
  div.className = 'mnt-bubble' + (mine ? ' me' : '');
  div.innerHTML = html;
  chat.appendChild(div);
  div.scrollIntoView({ behavior: 'smooth', block: 'end' });
  return div;
}

async function runAiMontage(page) {
  if (aiMontage.busy) return;
  var ta = page.querySelector('#mntAiCommand');
  var command = (ta.value || '').trim();
  if (!aiMontage.file) return mToast('ارفع فيديو الأول 🎬');
  if (!command) return mToast('اكتب أمرك الأول — مثال: سرّع x2 واكتم الصوت');
  if (!montageExportSupported()) {
    aiBubble(page, '⚠️ المتصفح ده مش بيدعم تصدير الفيديو (MediaRecorder). جرّب Chrome أو Edge حديث، أو استخدم المحرر اليدوي للمعاينة.', false);
    return;
  }
  var parsed = parseMontageCommand(command);
  aiBubble(page, mEsc(command), true);
  if (parsed.unknown) {
    aiBubble(page, 'مش فاهم الأمر ده 🤔 جرّب صيغة زي:<ul>' +
      AI_EXAMPLES.map(function (ex) { return '<li>' + mEsc(ex) + '</li>'; }).join('') + '</ul>', false);
    return;
  }
  var planHtml = 'تمام، هنفذ كده ✅<ul>' +
    parsed.summary.map(function (line) { return '<li>' + mEsc(line) + '</li>'; }).join('') + '</ul>' +
    (parsed.unrecognized.length
      ? '<small>ملحوظة: الجزء ده ما فهمتوش وعدّيته: «' + mEsc(parsed.unrecognized.join('، ')) + '»</small>'
      : '');
  aiBubble(page, planHtml, false);
  var progressBubble = aiBubble(page,
    'بنمنتج دلوقتي 🎬 سيب الصفحة مفتوحة…' +
    '<div class="mnt-progress"><i id="mntAiBar"></i></div><small id="mntAiLabel">بنجهّز…</small>', false);

  var btn = page.querySelector('#mntAiRun');
  aiMontage.busy = true; if (btn) btn.disabled = true;
  try {
    var state = applyOpsToState(defaultMontageState(), parsed.ops);
    var blob = await exportMontage(state, [aiMontage.file], function (pct, label) {
      var bar = progressBubble && progressBubble.querySelector('#mntAiBar');
      var lab = progressBubble && progressBubble.querySelector('#mntAiLabel');
      if (bar) bar.style.width = pct + '%';
      if (lab) lab.textContent = (label || 'بنمنتج…') + ' ' + Math.round(pct) + '%';
    });
    if (aiMontage.lastResultUrl) URL.revokeObjectURL(aiMontage.lastResultUrl);
    aiMontage.lastResultUrl = URL.createObjectURL(blob);
    aiMontage.lastResultSize = blob.size;
    aiMontage.lastExt = montageFileExt(blob);
    if (progressBubble) progressBubble.remove();
    aiBubble(page, 'خلص ✅ دي نتيجتك:' +
      '<video controls playsinline src="' + aiMontage.lastResultUrl + '"></video>' +
      '<a class="btn big" style="display:block;text-align:center;margin-top:10px;text-decoration:none" download="fahmha-ai-montage.' + aiMontage.lastExt + '" href="' + aiMontage.lastResultUrl + '">⬇️ حمّل الفيديو (' + (blob.size / 1048576).toFixed(1) + ' ميجا)</a>' +
      '<small>عاوز تعديل؟ اكتب أمر جديد وهنفذه على الفيديو الأصلي.</small>', false);
    mToast('خلص المونتاج ✅');
  } catch (err) {
    if (progressBubble) progressBubble.remove();
    aiBubble(page, '⚠️ ' + mEsc(err && err.message ? err.message : 'حصلت مشكلة أثناء المونتاج، جرّب تاني'), false);
  } finally {
    aiMontage.busy = false; if (btn) btn.disabled = false;
  }
}

/* ================= التصدير للـ globals و Node ================= */
var montageApi = {
  parseMontageCommand: parseMontageCommand,
  applyOpsToState: applyOpsToState,
  defaultMontageState: defaultMontageState,
  montageFilterCss: montageFilterCss,
  hasAssistantPackage: hasAssistantPackage,
  describeMontageOp: describeOp,
  exportMontage: exportMontage,
  montageExportSupported: montageExportSupported,
  renderEditor: renderEditor,
  renderAiMontage: renderAiMontage
};
Object.keys(montageApi).forEach(function (k) { globalThis[k] = montageApi[k]; });
if (typeof module !== 'undefined' && module.exports) module.exports = montageApi;
})();
