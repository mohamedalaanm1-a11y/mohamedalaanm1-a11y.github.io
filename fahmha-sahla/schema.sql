-- ============================================================
-- فهمها سهلة — Supabase schema
-- نفّذ الملف ده كله في SQL Editor داخل مشروع Supabase جديد
-- خاص بفهمها سهلة (مش مشروع كسّيب).
-- بعد التنفيذ: فعّل Email Auth، وخلّي قالب تأكيد البريد يبعت
-- رمز رقمي {{ .Token }}، وبعدين حط Project URL و publishable/
-- anon key في config.js. ممنوع تحط service_role key في الموقع.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- الجداول ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null unique,
  phone text not null unique check (phone ~ '^01[0125][0-9]{8}$'),
  grade int not null check (grade in (1,2,3)),
  -- تانية بكالوريا: medicine/engineering/business/arts — تالتة ثانوي: science/math/arts(أدبي)
  track text check (track in ('medicine','engineering','business','arts','science','math')),
  -- تانية بكالوريا بس: مادة تخصص واحدة حسب المسار
  specialization text check (specialization in
    ('الفيزياء','الرياضيات','الكيمياء','البرمجة والذكاء الاصطناعي',
     'المحاسبة','إدارة الأعمال','علم النفس','اللغة الأجنبية الثانية')),
  role text not null default 'student' check (role in ('student','admin')),
  banned boolean not null default false,
  whatsapp_verified boolean not null default false,
  package_code text check (package_code in ('normal','premium','gamda1','gamda2')),
  package_until timestamptz,
  points int not null default 0,
  invite_code text not null unique,
  referred_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- لو الجدول كان اتعمل قبل تصحيح تالتة ثانوي: وسّع قيد track ليشمل science/math
alter table public.profiles drop constraint if exists profiles_track_check;
alter table public.profiles add constraint profiles_track_check
  check (track in ('medicine','engineering','business','arts','science','math'));

-- ترحيل: عمود مادة التخصص لتانية بكالوريا (لو الجدول موجود من قبل)
alter table public.profiles add column if not exists specialization text;
alter table public.profiles drop constraint if exists profiles_specialization_check;
alter table public.profiles add constraint profiles_specialization_check
  check (specialization is null or specialization in
    ('الفيزياء','الرياضيات','الكيمياء','البرمجة والذكاء الاصطناعي',
     'المحاسبة','إدارة الأعمال','علم النفس','اللغة الأجنبية الثانية'));

create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null, title text not null, body text not null default '',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.recharge_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  package_code text not null check (package_code in ('normal','premium','gamda1','gamda2')),
  amount int not null,
  sender_phone text not null check (sender_phone ~ '^01[0125][0-9]{8}$'),
  screenshot_path text not null,
  screenshot_hash text,
  duplicate_of bigint references public.recharge_requests(id),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create table if not exists public.support_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  sender text not null check (sender in ('student','admin')),
  body text not null check (char_length(body) between 1 and 2000),
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.assistant_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  sender text not null check (sender in ('student','assistant')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create table if not exists public.progress (
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null, stage int not null check (stage between 1 and 8),
  created_at timestamptz not null default now(),
  primary key (user_id, subject, stage)
);

create table if not exists public.magic_claims (
  id bigint generated always as identity primary key,
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  prize_package text not null check (prize_package in ('normal','premium')),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(), decided_at timestamptz
);

create table if not exists public.lessons (
  id bigint generated always as identity primary key,
  grade int not null, subject text not null, stage int not null,
  title text not null, created_at timestamptz not null default now()
);

create table if not exists public.competitions (
  id bigint generated always as identity primary key,
  title text not null, prize text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  key text primary key, value text not null
);
insert into public.settings(key, value) values
  ('payment_wallet_number','01093428413'), ('competition_prize','')
on conflict (key) do nothing;


create table if not exists public.exam_attempts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  score int not null check (score >= 0),
  total int not null check (total > 0 and score <= total),
  duration_sec int not null default 0 check (duration_sec >= 0),
  prize_package text check (prize_package in ('normal','premium','gamda1')),
  prize_distributed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.treasure_opens (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  cost int not null default 100,
  reward int not null,
  balance_after int not null,
  created_at timestamptz not null default now()
);

insert into public.settings(key, value) values ('exam_prizes_distributed','false')
on conflict (key) do nothing;


-- أكواد واتساب: تُصدر لاحقًا من Edge Function بمزود رسمي،
-- وتتحفظ hashed بس. مفيش وصول مباشر للجدول ده من الموقع.
create table if not exists public.whatsapp_codes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code_hash text not null, expires_at timestamptz not null,
  attempts int not null default 0, created_at timestamptz not null default now()
);

-- ---------- دوال مساعدة ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'admin' and not banned);
$$;

create or replace function public.package_price(code text) returns int
language sql immutable as $$
  select case code when 'normal' then 30 when 'premium' then 55
                   when 'gamda1' then 155 when 'gamda2' then 300 end;
$$;

create or replace function public.package_stages(code text) returns int
language sql immutable as $$
  select case code when 'normal' then 2 when 'premium' then 5
                   when 'gamda1' then 8 when 'gamda2' then 8 else 0 end;
$$;

create or replace function public.subjects_for(p_grade int, p_track text, p_specialization text)
returns text[] language sql immutable as $$
  select case
    when p_grade = 1 then array['اللغة العربية','اللغة الأجنبية الأولى','التاريخ','الرياضيات','العلوم المتكاملة','الفلسفة والمنطق']
    when p_grade = 2 then array['اللغة العربية','اللغة الأجنبية الأولى','التاريخ المصري'] ||
      case
        -- مادة تخصص مختارة وصحيحة للمسار: تظهر لوحدها
        when p_track = 'medicine'    and p_specialization in ('الفيزياء','الرياضيات') then array[p_specialization]
        when p_track = 'engineering' and p_specialization in ('الكيمياء','البرمجة والذكاء الاصطناعي') then array[p_specialization]
        when p_track = 'business'    and p_specialization in ('المحاسبة','إدارة الأعمال') then array[p_specialization]
        when p_track = 'arts'        and p_specialization in ('علم النفس','اللغة الأجنبية الثانية') then array[p_specialization]
        -- حسابات قديمة من غير تخصص: الخياران (توافق رجعي)
        when p_track = 'medicine'    then array['الفيزياء','الرياضيات']
        when p_track = 'engineering' then array['الكيمياء','البرمجة والذكاء الاصطناعي']
        when p_track = 'business'    then array['المحاسبة','إدارة الأعمال']
        when p_track = 'arts'        then array['علم النفس','اللغة الأجنبية الثانية']
        else array[]::text[] end
    when p_grade = 3 then case p_track
                      when 'science' then array['اللغة العربية','اللغة الأجنبية الأولى','الأحياء','الكيمياء','الفيزياء']
                      when 'math' then array['اللغة العربية','اللغة الأجنبية الأولى','الرياضيات','الكيمياء','الفيزياء']
                      when 'arts' then array['اللغة العربية','اللغة الأجنبية الأولى','التاريخ','الجغرافيا','الإحصاء']
                      else array[]::text[] end
    else array[]::text[]
  end;
$$;

-- توافق رجعي: النسخة القديمة بمعاملين
create or replace function public.subjects_for(p_grade int, p_track text) returns text[]
language sql immutable as $$
  select public.subjects_for(p_grade, p_track, null);
$$;

create or replace function public.notify(p_user uuid, p_type text, p_title text, p_body text default '')
returns void language sql security definer set search_path = public as $$
  insert into public.notifications(user_id,type,title,body) values (p_user,p_type,p_title,p_body);
$$;

create or replace function public.notify_admins(p_type text, p_title text, p_body text default '')
returns void language sql security definer set search_path = public as $$
  insert into public.notifications(user_id,type,title,body)
  select id,p_type,p_title,p_body from public.profiles where role='admin';
$$;

create or replace function public.activate_package(p_user uuid, p_code text) returns void
language sql security definer set search_path = public as $$
  update public.profiles
     set package_code = p_code,
         package_until = now() + (case when p_code='gamda2' then interval '360 days'
                                       else interval '180 days' end)
   where id = p_user;
$$;

-- إنشاء الملف الشخصي تلقائيًا عند تسجيل Supabase Auth
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_inviter uuid;
  v_grade int := (new.raw_user_meta_data->>'grade')::int;
  v_track text := nullif(new.raw_user_meta_data->>'track','');
  v_spec text := nullif(new.raw_user_meta_data->>'specialization','');
begin
  if v_grade not in (1,2,3)
     or (v_grade = 1 and v_track is not null)
     or (v_grade = 2 and (v_track is null or v_track not in ('medicine','engineering','business','arts')))
     or (v_grade = 3 and (v_track is null or v_track not in ('science','math','arts'))) then
    raise exception 'اختار الصف والمسار/الشعبة صح';
  end if;
  if v_grade = 2 then
    if v_spec is null
       or (v_track = 'medicine'    and v_spec not in ('الفيزياء','الرياضيات'))
       or (v_track = 'engineering' and v_spec not in ('الكيمياء','البرمجة والذكاء الاصطناعي'))
       or (v_track = 'business'    and v_spec not in ('المحاسبة','إدارة الأعمال'))
       or (v_track = 'arts'        and v_spec not in ('علم النفس','اللغة الأجنبية الثانية')) then
      raise exception 'اختار مادة التخصص';
    end if;
  else
    v_spec := null;
  end if;
  select id into v_inviter from public.profiles
   where invite_code = upper(coalesce(new.raw_user_meta_data->>'invite_code',''));
  insert into public.profiles(id,name,email,phone,grade,track,specialization,role,invite_code,referred_by)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name','طالب'),
    lower(new.email),
    new.raw_user_meta_data->>'phone',
    v_grade,
    v_track,
    v_spec,
    case when lower(new.email) = 'mohamedalaanm1@gmail.com' then 'admin' else 'student' end,
    'FS' || upper(substr(md5(random()::text || new.id::text),1,6)),
    v_inviter
  );
  perform public.notify(new.id,'welcome','أهلًا بيك في فهمها سهلة 🎉','حسابك اتعمل، أكّد بريدك وابدأ أول مرحلة');
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.notifications enable row level security;
alter table public.recharge_requests enable row level security;
alter table public.support_messages enable row level security;
alter table public.assistant_messages enable row level security;
alter table public.progress enable row level security;
alter table public.magic_claims enable row level security;
alter table public.lessons enable row level security;
alter table public.competitions enable row level security;
alter table public.settings enable row level security;
alter table public.whatsapp_codes enable row level security;
alter table public.exam_attempts enable row level security;
alter table public.treasure_opens enable row level security;
-- whatsapp_codes: لا سياسات = لا وصول من الموقع، RPC/Edge Function بس

create policy "profiles: own or admin read" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "notifications: own or admin read" on public.notifications
  for select using (user_id = auth.uid() or public.is_admin());
create policy "notifications: own mark read" on public.notifications
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "recharge: own or admin read" on public.recharge_requests
  for select using (user_id = auth.uid() or public.is_admin());
create policy "support: own or admin read" on public.support_messages
  for select using (user_id = auth.uid() or public.is_admin());
create policy "support: student sends own" on public.support_messages
  for insert with check (user_id = auth.uid() and sender = 'student');
create policy "support: mark read" on public.support_messages
  for update using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy "assistant: own read" on public.assistant_messages
  for select using (user_id = auth.uid());
create policy "assistant: own insert" on public.assistant_messages
  for insert with check (user_id = auth.uid());
create policy "progress: own or admin read" on public.progress
  for select using (user_id = auth.uid() or public.is_admin());
create policy "magic: own or admin read" on public.magic_claims
  for select using (user_id = auth.uid() or public.is_admin());
create policy "lessons: public read" on public.lessons for select using (true);
create policy "competitions: public read" on public.competitions for select using (true);
create policy "settings: public read" on public.settings for select using (true);
create policy "exam: own or admin read" on public.exam_attempts
  for select using (user_id = auth.uid() or public.is_admin());
create policy "treasure: own or admin read" on public.treasure_opens
  for select using (user_id = auth.uid() or public.is_admin());
-- exam_attempts/treasure_opens: مفيش كتابة مباشرة، RPC بس

-- ---------- Storage: سكرين شوت الشحن (خاص) ----------
insert into storage.buckets(id,name,public) values ('screenshots','screenshots',false)
on conflict (id) do nothing;

create policy "screenshots: owner upload" on storage.objects
  for insert with check (bucket_id = 'screenshots'
    and (storage.foldername(name))[1] = auth.uid()::text);
create policy "screenshots: owner or admin read" on storage.objects
  for select using (bucket_id = 'screenshots'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ---------- RPC للطالب ----------
create or replace function public.get_me() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.profiles; v_qualified int; v_claim public.magic_claims;
begin
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'مش مسجل دخول'; end if;
  if p.banned then raise exception 'حسابك محظور، كلّم خدمة العملاء'; end if;
  select count(*) into v_qualified from public.profiles r
   where r.referred_by = p.id
     and exists (select 1 from public.progress pr where pr.user_id = r.id);
  select * into v_claim from public.magic_claims where user_id = p.id;
  return jsonb_build_object(
    'user', jsonb_build_object('id',p.id,'name',p.name,'email',p.email,'phone',p.phone,
      'grade',p.grade,'track',p.track,'specialization',p.specialization,'role',p.role,'banned',p.banned,
      'emailVerified',true,'whatsappVerified',p.whatsapp_verified,
      'packageCode',p.package_code,'packageUntil',p.package_until,'points',p.points,
      'inviteCode',p.invite_code,'subjects',to_jsonb(public.subjects_for(p.grade,p.track,p.specialization))),
    'unlockedStages', case when p.package_code is null or p.package_until < now() then 0
                           else public.package_stages(p.package_code) end,
    'progress', coalesce((select jsonb_agg(jsonb_build_object('subject',subject,'stage',stage))
                            from public.progress where user_id = p.id),'[]'::jsonb),
    'unread', (select count(*) from public.notifications where user_id = p.id and not is_read),
    'referrals', jsonb_build_object('qualified',v_qualified,'needed',5,
      'claim', case when v_claim.id is null then null else jsonb_build_object(
        'prize', case v_claim.prize_package when 'normal' then 'العادية' else 'المميزة' end,
        'status', v_claim.status) end));
end $$;

create or replace function public.complete_stage(p_subject text, p_stage int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; v_before int; v_inserted int;
begin
  select * into p from public.profiles where id = auth.uid() and not banned;
  if not found then raise exception 'سجل دخول الأول'; end if;
  if not (p_subject = any(public.subjects_for(p.grade,p.track,p.specialization))) then
    raise exception 'المادة دي مش من موادك'; end if;
  if p_stage < 1 or p_stage > 8 then raise exception 'مرحلة غير صحيحة'; end if;
  if p_stage > greatest(1, case when p.package_code is null or p.package_until < now()
                                then 0 else public.package_stages(p.package_code) end) then
    raise exception 'المرحلة دي مقفولة، فعّل باقة تفتحها'; end if;
  select count(*) into v_before from public.progress where user_id = p.id;
  insert into public.progress(user_id,subject,stage) values (p.id,p_subject,p_stage)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted > 0 then
    update public.profiles set points = points + 10 where id = p.id returning points into p.points;
  end if;
  if v_before = 0 and p.referred_by is not null then
    perform public.notify(p.referred_by,'referral','صديقك كمل أول محاضرة 🎉','تقدمك في الصندوق السحري زاد');
  end if;
  return jsonb_build_object('points', p.points);
end $$;

create or replace function public.claim_magic() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; v_qualified int; v_prize text;
begin
  select * into p from public.profiles where id = auth.uid() and not banned;
  if not found then raise exception 'سجل دخول الأول'; end if;
  if exists (select 1 from public.magic_claims where user_id = p.id) then
    raise exception 'انت فتحت الصندوق قبل كده'; end if;
  select count(*) into v_qualified from public.profiles r
   where r.referred_by = p.id
     and exists (select 1 from public.progress pr where pr.user_id = r.id);
  if v_qualified < 5 then raise exception 'لسه محتاج % دعوات مكتملة', 5 - v_qualified; end if;
  v_prize := case when random() < 0.6 then 'normal' else 'premium' end;
  insert into public.magic_claims(user_id,prize_package) values (p.id,v_prize);
  perform public.notify_admins('magic','طلب صندوق سحري', p.name || ' كسب ومستني مراجعة');
  return jsonb_build_object('message',
    'الصندوق فتح 🎁 كسبت الباقة ' || case v_prize when 'normal' then 'العادية' else 'المميزة' end ||
    '، والتفعيل بعد مراجعة الإدارة');
end $$;

create or replace function public.create_recharge(
  p_package text, p_sender_phone text, p_screenshot_path text, p_screenshot_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.profiles; v_dup bigint; v_id bigint;
begin
  select * into p from public.profiles where id = auth.uid() and not banned;
  if not found then raise exception 'سجل دخول الأول'; end if;
  if public.package_price(p_package) is null then raise exception 'اختار باقة صح'; end if;
  if p_sender_phone !~ '^01[0125][0-9]{8}$' then
    raise exception 'اكتب رقم المحفظة اللي حوّلت منه صح'; end if;
  if split_part(p_screenshot_path,'/',1) <> p.id::text then
    raise exception 'مسار السكرين شوت مش بتاعك'; end if;
  select id into v_dup from public.recharge_requests
   where screenshot_hash = p_screenshot_hash and p_screenshot_hash is not null limit 1;
  insert into public.recharge_requests(user_id,package_code,amount,sender_phone,
      screenshot_path,screenshot_hash,duplicate_of)
  values (p.id,p_package,public.package_price(p_package),p_sender_phone,
          p_screenshot_path,p_screenshot_hash,v_dup)
  returning id into v_id;
  perform public.notify_admins('recharge','طلب شحن باقة جديد',
    p.name || ' طلب باقة بـ' || public.package_price(p_package) || ' جنيه');
  return jsonb_build_object('id',v_id,'message','طلبك وصل للإدارة، وهيوصلك إشعار بالنتيجة بعد المراجعة');
end $$;

create or replace function public.leaderboard() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name',name,'points',points)
                            order by points desc),'[]'::jsonb)
  from (select name,points from public.profiles
         where role='student' and not banned order by points desc limit 20) s;
$$;

-- تأكيد واتساب: الكود يصدر من Edge Function بمزود رسمي لاحقًا
create or replace function public.verify_whatsapp_code(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.whatsapp_codes;
begin
  select * into c from public.whatsapp_codes where user_id = auth.uid();
  if not found then raise exception 'مفيش كود واتساب صادر لحسابك لسه'; end if;
  if c.expires_at < now() then raise exception 'الكود انتهى'; end if;
  if c.attempts >= 5 then raise exception 'محاولات كتير'; end if;
  update public.whatsapp_codes set attempts = attempts + 1 where user_id = auth.uid();
  if encode(digest(p_code,'sha256'),'hex') <> c.code_hash then
    raise exception 'كود واتساب غلط'; end if;
  update public.profiles set whatsapp_verified = true where id = auth.uid();
  delete from public.whatsapp_codes where user_id = auth.uid();
  return jsonb_build_object('ok',true);
end $$;

-- ---------- RPC للإدارة ----------
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  return jsonb_build_object(
    'settings', jsonb_build_object(
      'paymentWalletNumber',(select value from public.settings where key='payment_wallet_number'),
      'competitionPrize',(select value from public.settings where key='competition_prize')),
    'stats', jsonb_build_object(
      'users',(select count(*) from public.profiles),
      'verified',(select count(*) from public.profiles where whatsapp_verified),
      'banned',(select count(*) from public.profiles where banned),
      'withPackage',(select count(*) from public.profiles where package_code is not null),
      'rechargePending',(select count(*) from public.recharge_requests where status='pending'),
      'rechargeApproved',(select count(*) from public.recharge_requests where status='approved'),
      'rechargeApprovedValue',(select coalesce(sum(amount),0) from public.recharge_requests where status='approved'),
      'supportOpen',(select count(*) from public.support_messages where sender='student' and not is_read),
      'notifications',(select count(*) from public.notifications),
      'lessons',(select count(*) from public.lessons),
      'competitions',(select count(*) from public.competitions),
      'magicPending',(select count(*) from public.magic_claims where status='pending'),
      'progressDone',(select count(*) from public.progress),
      'examAttempts',(select count(*) from public.exam_attempts),
      'treasureOpens',(select count(*) from public.treasure_opens)));
end $$;

create or replace function public.admin_decide_recharge(p_id bigint, p_approve boolean, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.recharge_requests;
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  select * into r from public.recharge_requests where id = p_id and status = 'pending';
  if not found then raise exception 'الطلب ده مش مستني مراجعة'; end if;
  if p_approve then
    update public.recharge_requests set status='approved',decided_at=now() where id=p_id;
    perform public.activate_package(r.user_id, r.package_code);
    perform public.notify(r.user_id,'package','باقتك اتفعّلت ✅','باقتك بقت شغالة على كل مواد صفك');
  else
    update public.recharge_requests set status='rejected',admin_note=p_note,decided_at=now() where id=p_id;
    perform public.notify(r.user_id,'package','طلب الشحن اترفض',
      case when p_note='' then 'راجع التحويل وكلّم خدمة العملاء' else p_note end);
  end if;
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.admin_decide_magic(p_id bigint, p_approve boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.magic_claims;
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  select * into c from public.magic_claims where id = p_id and status = 'pending';
  if not found then raise exception 'الطلب ده مش مستني مراجعة'; end if;
  update public.magic_claims
     set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now()
   where id = p_id;
  if p_approve then
    perform public.activate_package(c.user_id, c.prize_package);
    perform public.notify(c.user_id,'package','جائزة الصندوق السحري اتفعّلت 🎁','باقتك بقت شغالة');
  else
    perform public.notify(c.user_id,'magic','طلب الصندوق السحري اترفض','كلّم خدمة العملاء');
  end if;
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.admin_set_banned(p_user uuid, p_banned boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  if p_user = auth.uid() then raise exception 'مينفعش تحظر نفسك'; end if;
  update public.profiles set banned = p_banned where id = p_user;
  perform public.notify(p_user,'account',
    case when p_banned then 'حسابك اتحظر' else 'الحظر اتفك عن حسابك ✅' end,'');
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.admin_set_package(p_user uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  if p_code is null or p_code = '' then
    update public.profiles set package_code=null,package_until=null where id=p_user;
  else
    if public.package_price(p_code) is null then raise exception 'باقة غير صحيحة'; end if;
    perform public.activate_package(p_user,p_code);
    perform public.notify(p_user,'package','باقتك اتفعّلت ✅','باقتك بقت شغالة على كل مواد صفك');
  end if;
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.admin_set_whatsapp_verified(p_user uuid, p_verified boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  update public.profiles set whatsapp_verified = p_verified where id = p_user;
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.admin_reply_support(p_user uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  insert into public.support_messages(user_id,sender,body) values (p_user,'admin',p_body);
  perform public.notify(p_user,'support','رد خدمة العملاء 💬',left(p_body,140));
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.admin_settings(p_wallet text, p_prize text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  if p_wallet !~ '^01[0125][0-9]{8}$' then raise exception 'رقم محفظة الدفع مش صح'; end if;
  insert into public.settings(key,value) values ('payment_wallet_number',p_wallet)
  on conflict (key) do update set value=excluded.value;
  insert into public.settings(key,value) values ('competition_prize',coalesce(p_prize,''))
  on conflict (key) do update set value=excluded.value;
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.admin_add_lesson(p_grade int, p_subject text, p_stage int, p_title text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  insert into public.lessons(grade,subject,stage,title) values (p_grade,p_subject,p_stage,p_title);
  insert into public.notifications(user_id,type,title,body)
  select id,'lesson','محاضرة جديدة 📚',p_subject || ' — ' || p_title
    from public.profiles where grade=p_grade and not banned;
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.admin_add_competition(p_title text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  insert into public.competitions(title,prize)
  values (p_title,(select value from public.settings where key='competition_prize'));
  insert into public.notifications(user_id,type,title,body)
  select id,'competition','مسابقة جديدة 🏆',p_title from public.profiles where not banned;
  return jsonb_build_object('ok',true);
end $$;

create or replace function public.admin_remind(p_title text, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sent int;
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  insert into public.notifications(user_id,type,title,body)
  select id,'reminder',p_title,p_body from public.profiles where not banned;
  get diagnostics v_sent = row_count;
  return jsonb_build_object('sent',v_sent);
end $$;

-- ترتيب الامتحان الشامل + حالة الطالب
create or replace function public.exam_leaderboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_completed int; v_mine public.exam_attempts; v_rank int;
begin
  if auth.uid() is null then raise exception 'سجل دخول الأول'; end if;
  select count(*) into v_completed from public.progress where user_id = auth.uid();
  select * into v_mine from public.exam_attempts where user_id = auth.uid();
  select r.rank into v_rank from (
    select user_id, row_number() over (order by score desc, duration_sec asc, created_at asc) as rank
    from public.exam_attempts) r where r.user_id = auth.uid();
  return jsonb_build_object(
    'completed', v_completed,
    'required', 8,
    'eligible', v_completed >= 8,
    'prizesDistributed', coalesce((select value = 'true' from public.settings
                                    where key = 'exam_prizes_distributed'), false),
    'myAttempt', case when v_mine.user_id is null then null else jsonb_build_object(
      'score', v_mine.score, 'total', v_mine.total, 'duration', v_mine.duration_sec,
      'rank', v_rank, 'prizePackage', v_mine.prize_package,
      'prizeDistributed', v_mine.prize_distributed) end,
    'leaderboard', coalesce((
      select jsonb_agg(jsonb_build_object(
        'rank', r.rank, 'name', r.name, 'score', r.score, 'total', r.total,
        'duration', r.duration_sec,
        'prize', case when r.rank = 1 then 'gamda1'
                      when r.rank between 2 and 11 then 'premium'
                      when r.rank between 12 and 111 then 'normal' end)
        order by r.rank)
      from (select a.*, p.name,
              row_number() over (order by a.score desc, a.duration_sec asc, a.created_at asc) as rank
            from public.exam_attempts a join public.profiles p on p.id = a.user_id
            where not p.banned) r
      where r.rank <= 111), '[]'::jsonb));
end $$;

-- تسليم الامتحان الشامل: شرط 8 محاضرات + محاولة واحدة
create or replace function public.submit_exam(p_score int, p_total int, p_duration int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_completed int; v_rank int;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and not banned) then
    raise exception 'سجل دخول الأول'; end if;
  if p_total is null or p_total <= 0 or p_score is null or p_score < 0 or p_score > p_total then
    raise exception 'نتيجة غير صحيحة'; end if;
  select count(*) into v_completed from public.progress where user_id = auth.uid();
  if v_completed < 8 then
    raise exception 'لازم تخلص 8 محاضرات الأول عشان تخش الامتحان الشامل'; end if;
  if exists (select 1 from public.exam_attempts where user_id = auth.uid()) then
    raise exception 'انت امتحنت الامتحان الشامل قبل كده، المحاولة مرة واحدة بس'; end if;
  insert into public.exam_attempts(user_id, score, total, duration_sec)
  values (auth.uid(), p_score, p_total, greatest(0, coalesce(p_duration, 0)));
  select r.rank into v_rank from (
    select user_id, row_number() over (order by score desc, duration_sec asc, created_at asc) as rank
    from public.exam_attempts) r where r.user_id = auth.uid();
  return jsonb_build_object('score', p_score, 'total', p_total, 'rank', v_rank);
end $$;

-- توزيع جوائز الامتحان الشامل على أول 111 (مرة واحدة بس)
create or replace function public.admin_distribute_exam_prizes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_count int := 0; v_prize text; v_prize_name text;
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  if coalesce((select value = 'true' from public.settings
               where key = 'exam_prizes_distributed'), false) then
    return jsonb_build_object('alreadyDistributed', true, 'distributed', 0);
  end if;
  for r in
    select a.user_id,
      row_number() over (order by a.score desc, a.duration_sec asc, a.created_at asc) as rank
    from public.exam_attempts a join public.profiles p on p.id = a.user_id
    where not p.banned and not a.prize_distributed
    order by a.score desc, a.duration_sec asc, a.created_at asc
    limit 111
  loop
    v_prize := case when r.rank = 1 then 'gamda1'
                    when r.rank between 2 and 11 then 'premium'
                    else 'normal' end;
    v_prize_name := case v_prize when 'gamda1' then 'الجامدة أوي'
                                 when 'premium' then 'المميزة' else 'العادية' end;
    perform public.activate_package(r.user_id, v_prize);
    update public.exam_attempts
       set prize_package = v_prize, prize_distributed = true
     where user_id = r.user_id;
    perform public.notify(r.user_id, 'exam', 'مبروك! كسبت في الامتحان الشامل 🏆',
      'مركزك ' || r.rank || ' وكسبت الباقة ' || v_prize_name || ' مجانًا، اتفعّلت على حسابك');
    v_count := v_count + 1;
  end loop;
  insert into public.settings(key, value) values ('exam_prizes_distributed','true')
  on conflict (key) do update set value = 'true';
  return jsonb_build_object('alreadyDistributed', false, 'distributed', v_count);
end $$;

-- فتح الكنز: يخصم 100 نقطة ويرجع جائزة عشوائية 5–50
-- الاحتمالات: 5=50%، 10=20%، 15=12%، 20=8%، 25=4%، 30=2%، 40=1%، 50=3%
create or replace function public.open_treasure() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_points int; v_roll numeric; v_reward int; v_balance int;
begin
  select points into v_points from public.profiles
   where id = auth.uid() and not banned for update;
  if not found then raise exception 'سجل دخول الأول'; end if;
  if v_points < 100 then
    raise exception 'محتاج 100 نقطة عشان تفتح الكنز، نقاطك دلوقتي %', v_points; end if;
  v_roll := random() * 100;
  v_reward := case when v_roll < 50 then 5
                   when v_roll < 70 then 10
                   when v_roll < 82 then 15
                   when v_roll < 90 then 20
                   when v_roll < 94 then 25
                   when v_roll < 96 then 30
                   when v_roll < 97 then 40
                   else 50 end;
  v_balance := v_points - 100 + v_reward;
  update public.profiles set points = v_balance where id = auth.uid();
  insert into public.treasure_opens(user_id, cost, reward, balance_after)
  values (auth.uid(), 100, v_reward, v_balance);
  perform public.notify(auth.uid(), 'treasure', 'فتحت الكنز 🪙',
    'كسبت ' || v_reward || ' نقطة، رصيدك بقى ' || v_balance || ' نقطة');
  return jsonb_build_object('reward', v_reward, 'balance', v_balance, 'cost', 100);
end $$;


-- صلاحيات الجداول: RLS بيقيد الصفوف، والـGRANT بيفتح الجدول أصلًا
-- (من غيرها بيطلع permission denied for table ...)
grant select on public.profiles to authenticated;
grant select, update on public.notifications to authenticated;
grant select on public.recharge_requests to authenticated;
grant select, insert, update on public.support_messages to authenticated;
grant select, insert on public.assistant_messages to authenticated;
grant select on public.progress to authenticated;
grant select on public.magic_claims to authenticated;
grant select on public.lessons to anon, authenticated;
grant select on public.competitions to anon, authenticated;
grant select on public.settings to anon, authenticated;
grant select on public.exam_attempts to authenticated;
grant select on public.treasure_opens to authenticated;
-- whatsapp_codes: مفيش وصول مباشر، RPC بس
grant usage, select on all sequences in schema public to authenticated;

-- الإدارة تبعت رسالة لطالب معين (خدمة عملاء + إشعار)
create or replace function public.admin_send_message(p_user uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  if p_body is null or btrim(p_body) = '' then raise exception 'اكتب الرسالة'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'الطالب مش موجود'; end if;
  insert into public.support_messages(user_id, sender, body) values (p_user, 'admin', btrim(p_body));
  perform public.notify(p_user, 'support', 'رسالة من إدارة فهمها سهلة 💬', left(btrim(p_body), 140));
  return jsonb_build_object('ok', true);
end $$;

-- صلاحيات التنفيذ: المسجلين بس (والإدارة بتتفحص جوه الدوال)
revoke all on function public.notify(uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.notify_admins(text,text,text) from public, anon, authenticated;
revoke all on function public.activate_package(uuid,text) from public, anon, authenticated;
grant execute on function public.get_me(), public.complete_stage(text,int),
  public.claim_magic(), public.create_recharge(text,text,text,text),
  public.leaderboard(), public.verify_whatsapp_code(text),
  public.admin_stats(), public.admin_decide_recharge(bigint,boolean,text),
  public.admin_decide_magic(bigint,boolean), public.admin_set_banned(uuid,boolean),
  public.admin_set_package(uuid,text), public.admin_set_whatsapp_verified(uuid,boolean),
  public.admin_reply_support(uuid,text), public.admin_settings(text,text),
  public.admin_add_lesson(int,text,int,text), public.admin_add_competition(text),
  public.admin_remind(text,text), public.is_admin(),
  public.exam_leaderboard(), public.submit_exam(int,int,int),
  public.admin_distribute_exam_prizes(), public.open_treasure(),
  public.admin_send_message(uuid,text)
to authenticated;

-- ============================================================
-- اختيار المواد + الامتحان الشهري (نفس migration-monthly-exam.sql)
-- ============================================================
-- فهمها سهلة — ترحيل: اختيار المواد + الامتحان الشهري (دورة 28 يوم)
-- شغّله مرة واحدة في Supabase SQL Editor. آمن لإعادة التشغيل.
-- الطالب يختار مواده (اللي مش مختارها ما تظهرش له، وسعر الباقة ما بيقلش).
-- الامتحان الشهري: لكل مادة مختارة 4 نماذج × 15 سؤال، محاولة واحدة لكل نموذج،
-- والشرط مهام الشهر: محاضرة منجزة على الأقل في كل مادة مختارة + 4 محاضرات إجمالًا.
-- الامتحان بيقفل أول يوم في الدورة الجديدة (month_key بيتغير كل 28 يوم).

-- ---------- المواد المختارة ----------
alter table public.profiles add column if not exists chosen_subjects jsonb;

-- مواد الطالب بعد فلترة اختياره (فاضية/null = كل المواد، حسابات قديمة)
create or replace function public.subjects_for_chosen(
  p_grade int, p_track text, p_specialization text, p_chosen jsonb)
returns text[] language sql immutable as $$
  select case
    when p_chosen is null or jsonb_typeof(p_chosen) <> 'array'
         or jsonb_array_length(p_chosen) = 0
      then public.subjects_for(p_grade, p_track, p_specialization)
    else coalesce(
      (select array_agg(x order by ord)
         from unnest(public.subjects_for(p_grade, p_track, p_specialization))
              with ordinality as t(x, ord)
        where p_chosen ? x),
      public.subjects_for(p_grade, p_track, p_specialization))
  end;
$$;

-- ---------- جدول محاولات الامتحان الشهري ----------
create table if not exists public.monthly_exam_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  month_key int not null,
  subject text not null,
  model_no int not null check (model_no between 1 and 4),
  score int not null check (score >= 0),
  total int not null check (total = 15 and score <= total),
  duration_sec int not null default 0 check (duration_sec >= 0),
  prize_package text check (prize_package in ('normal','premium','gamda1')),
  prize_distributed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, month_key, subject, model_no)
);
alter table public.monthly_exam_attempts enable row level security;
drop policy if exists "monthly exam: own or admin read" on public.monthly_exam_attempts;
create policy "monthly exam: own or admin read" on public.monthly_exam_attempts
  for select using (user_id = auth.uid() or public.is_admin());
-- الكتابة RPC بس، والقراءة المباشرة محتاجة GRANT (درس permission denied)
grant select on public.monthly_exam_attempts to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- رقم الدورة الحالية: بيتغير كل 28 يوم، فالنماذج القديمة بتقفل لوحدها
create or replace function public.current_month_key() returns int
language sql stable as $$
  select floor(extract(epoch from now()) / 86400 / 28)::int;
$$;

-- ---------- إنشاء الملف الشخصي: حفظ المواد المختارة من بيانات التسجيل ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_inviter uuid;
  v_grade int := (new.raw_user_meta_data->>'grade')::int;
  v_track text := nullif(new.raw_user_meta_data->>'track','');
  v_spec text := nullif(new.raw_user_meta_data->>'specialization','');
  v_chosen jsonb := null;
  v_all text[];
  v_picked text[];
begin
  if v_grade not in (1,2,3)
     or (v_grade = 1 and v_track is not null)
     or (v_grade = 2 and (v_track is null or v_track not in ('medicine','engineering','business','arts')))
     or (v_grade = 3 and (v_track is null or v_track not in ('science','math','arts'))) then
    raise exception 'اختار الصف والمسار/الشعبة صح';
  end if;
  if v_grade = 2 then
    if v_spec is null
       or (v_track = 'medicine'    and v_spec not in ('الفيزياء','الرياضيات'))
       or (v_track = 'engineering' and v_spec not in ('الكيمياء','البرمجة والذكاء الاصطناعي'))
       or (v_track = 'business'    and v_spec not in ('المحاسبة','إدارة الأعمال'))
       or (v_track = 'arts'        and v_spec not in ('علم النفس','اللغة الأجنبية الثانية')) then
      raise exception 'اختار مادة التخصص';
    end if;
  else
    v_spec := null;
  end if;
  -- المواد المختارة: JSON array في بيانات التسجيل، تتفلتر على مواد الصف/المسار
  begin
    v_chosen := nullif(new.raw_user_meta_data->>'chosen_subjects','')::jsonb;
  exception when others then
    v_chosen := null;
  end;
  if v_chosen is not null and jsonb_typeof(v_chosen) = 'array'
     and jsonb_array_length(v_chosen) > 0 then
    v_all := public.subjects_for(v_grade, v_track, v_spec);
    select array_agg(x order by ord) into v_picked
      from unnest(v_all) with ordinality as t(x, ord)
     where v_chosen ? x;
    if v_picked is null or array_length(v_picked, 1) = 0 then
      raise exception 'اختار مادة واحدة على الأقل من موادك';
    end if;
    -- اختار الكل = بدون تقييد
    v_chosen := case when array_length(v_picked, 1) = array_length(v_all, 1)
                     then null else to_jsonb(v_picked) end;
  else
    v_chosen := null;
  end if;
  select id into v_inviter from public.profiles
   where invite_code = upper(coalesce(new.raw_user_meta_data->>'invite_code',''));
  insert into public.profiles(id,name,email,phone,grade,track,specialization,
      chosen_subjects,role,invite_code,referred_by)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name','طالب'),
    lower(new.email),
    new.raw_user_meta_data->>'phone',
    v_grade,
    v_track,
    v_spec,
    v_chosen,
    case when lower(new.email) = 'mohamedalaanm1@gmail.com' then 'admin' else 'student' end,
    'FS' || upper(substr(md5(random()::text || new.id::text),1,6)),
    v_inviter
  );
  perform public.notify(new.id,'welcome','أهلًا بيك في فهمها سهلة 🎉','حسابك اتعمل، أكّد بريدك وابدأ أول مرحلة');
  return new;
end $$;

-- ---------- get_me: المواد المختارة بس هي اللي تظهر ----------
create or replace function public.get_me() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.profiles; v_qualified int; v_claim public.magic_claims;
begin
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'مش مسجل دخول'; end if;
  if p.banned then raise exception 'حسابك محظور، كلّم خدمة العملاء'; end if;
  select count(*) into v_qualified from public.profiles r
   where r.referred_by = p.id
     and exists (select 1 from public.progress pr where pr.user_id = r.id);
  select * into v_claim from public.magic_claims where user_id = p.id;
  return jsonb_build_object(
    'user', jsonb_build_object('id',p.id,'name',p.name,'email',p.email,'phone',p.phone,
      'grade',p.grade,'track',p.track,'specialization',p.specialization,'role',p.role,'banned',p.banned,
      'emailVerified',true,'whatsappVerified',p.whatsapp_verified,
      'packageCode',p.package_code,'packageUntil',p.package_until,'points',p.points,
      'inviteCode',p.invite_code,
      'chosenSubjects',p.chosen_subjects,
      'allSubjects',to_jsonb(public.subjects_for(p.grade,p.track,p.specialization)),
      'subjects',to_jsonb(public.subjects_for_chosen(p.grade,p.track,p.specialization,p.chosen_subjects))),
    'unlockedStages', case when p.package_code is null or p.package_until < now() then 0
                           else public.package_stages(p.package_code) end,
    'progress', coalesce((select jsonb_agg(jsonb_build_object('subject',subject,'stage',stage))
                            from public.progress where user_id = p.id),'[]'::jsonb),
    'unread', (select count(*) from public.notifications where user_id = p.id and not is_read),
    'referrals', jsonb_build_object('qualified',v_qualified,'needed',5,
      'claim', case when v_claim.id is null then null else jsonb_build_object(
        'prize', case v_claim.prize_package when 'normal' then 'العادية' else 'المميزة' end,
        'status', v_claim.status) end));
end $$;

-- ---------- تعديل المواد المختارة من الحساب ----------
create or replace function public.set_chosen_subjects(p_subjects jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; v_all text[]; v_picked text[];
begin
  select * into p from public.profiles where id = auth.uid() and not banned;
  if not found then raise exception 'سجل دخول الأول'; end if;
  if p_subjects is null or jsonb_typeof(p_subjects) <> 'array' then
    raise exception 'اختار موادك';
  end if;
  v_all := public.subjects_for(p.grade, p.track, p.specialization);
  select array_agg(x order by ord) into v_picked
    from unnest(v_all) with ordinality as t(x, ord)
   where p_subjects ? x;
  if v_picked is null or array_length(v_picked, 1) = 0 then
    raise exception 'اختار مادة واحدة على الأقل من موادك';
  end if;
  update public.profiles
     set chosen_subjects = case when array_length(v_picked, 1) = array_length(v_all, 1)
                                then null else to_jsonb(v_picked) end
   where id = p.id;
  return jsonb_build_object('ok', true, 'subjects', to_jsonb(v_picked),
    'message', 'اتحفظت موادك المختارة ✅ سعر الباقة زي ما هو من غير ما يقل');
end $$;

-- ---------- إكمال مرحلة: من المواد المختارة بس ----------
create or replace function public.complete_stage(p_subject text, p_stage int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; v_before int; v_inserted int;
begin
  select * into p from public.profiles where id = auth.uid() and not banned;
  if not found then raise exception 'سجل دخول الأول'; end if;
  if not (p_subject = any(public.subjects_for_chosen(
      p.grade, p.track, p.specialization, p.chosen_subjects))) then
    raise exception 'المادة دي مش من موادك المختارة'; end if;
  if p_stage < 1 or p_stage > 8 then raise exception 'مرحلة غير صحيحة'; end if;
  if p_stage > greatest(1, case when p.package_code is null or p.package_until < now()
                                then 0 else public.package_stages(p.package_code) end) then
    raise exception 'المرحلة دي مقفولة، فعّل باقة تفتحها'; end if;
  select count(*) into v_before from public.progress where user_id = p.id;
  insert into public.progress(user_id,subject,stage) values (p.id,p_subject,p_stage)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted > 0 then
    update public.profiles set points = points + 10 where id = p.id returning points into p.points;
  end if;
  if v_before = 0 and p.referred_by is not null then
    perform public.notify(p.referred_by,'referral','صديقك كمل أول محاضرة 🎉','تقدمك في الصندوق السحري زاد');
  end if;
  return jsonb_build_object('points', p.points);
end $$;

-- ---------- مهام الشهر (داخلية) ----------
create or replace function public.monthly_tasks_json(p_user uuid, p_subjects text[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_per jsonb := '[]'::jsonb;
  v_total int := 0;
  v_missing text[] := array[]::text[];
  v_subject text;
  v_done int;
begin
  foreach v_subject in array coalesce(p_subjects, array[]::text[]) loop
    select count(distinct stage) into v_done
      from public.progress where user_id = p_user and subject = v_subject;
    v_total := v_total + v_done;
    if v_done < 1 then v_missing := v_missing || v_subject; end if;
    v_per := v_per || jsonb_build_object(
      'subject', v_subject, 'completed', v_done, 'met', v_done >= 1);
  end loop;
  return jsonb_build_object(
    'perSubject', v_per,
    'total', v_total,
    'requiredTotal', 4,
    'missing', to_jsonb(v_missing),
    'eligible', coalesce(array_length(p_subjects, 1), 0) > 0
                and v_total >= 4 and array_length(v_missing, 1) is null);
end $$;
revoke all on function public.monthly_tasks_json(uuid, text[])
  from public, anon, authenticated;

-- ---------- حالة الامتحان الشهري + ترتيب الدورة ----------
create or replace function public.monthly_leaderboard(p_month int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  v_month int := coalesce(p_month, public.current_month_key());
  v_subjects text[];
  v_tasks jsonb;
  v_day int;
  v_rank int;
begin
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'سجل دخول الأول'; end if;
  if p.banned then raise exception 'حسابك محظور، كلّم خدمة العملاء'; end if;
  v_subjects := public.subjects_for_chosen(p.grade, p.track, p.specialization, p.chosen_subjects);
  v_tasks := public.monthly_tasks_json(p.id, v_subjects);
  v_day := least(28, greatest(1,
    floor(extract(epoch from now()) / 86400)::int - v_month * 28 + 1));
  select r.rank into v_rank from (
    select user_id, row_number() over (
      order by sum(score) desc, sum(duration_sec) asc, min(created_at) asc) as rank
    from public.monthly_exam_attempts where month_key = v_month
    group by user_id) r where r.user_id = p.id;
  return jsonb_build_object(
    'cycle', jsonb_build_object(
      'monthKey', v_month, 'cycleDays', 28, 'dayInCycle', v_day,
      'daysLeft', 28 - v_day + 1,
      'startsAt', to_timestamp(v_month * 28 * 86400),
      'endsAt', to_timestamp((v_month + 1) * 28 * 86400)),
    'subjects', to_jsonb(v_subjects),
    'tasks', v_tasks,
    'eligible', (v_tasks->>'eligible')::boolean,
    'prizesDistributed', coalesce((select value = 'true' from public.settings
      where key = 'monthly_prizes_' || v_month), false),
    'myAttempts', coalesce((
      select jsonb_agg(jsonb_build_object('subject', subject, 'model', model_no,
        'score', score, 'total', total, 'duration', duration_sec) order by subject, model_no)
      from public.monthly_exam_attempts
      where user_id = p.id and month_key = v_month), '[]'::jsonb),
    'myRank', v_rank,
    'leaderboard', coalesce((
      select jsonb_agg(jsonb_build_object(
        'rank', r.rank, 'name', r.name, 'score', r.score, 'total', r.total,
        'duration', r.duration, 'models', r.models,
        'prize', case when r.rank = 1 then 'gamda1'
                      when r.rank between 2 and 11 then 'premium'
                      when r.rank between 12 and 111 then 'normal' end)
        order by r.rank)
      from (select a.user_id, pr.name, sum(a.score) as score, sum(a.total) as total,
              sum(a.duration_sec) as duration, count(*) as models,
              row_number() over (order by sum(a.score) desc,
                sum(a.duration_sec) asc, min(a.created_at) asc) as rank
            from public.monthly_exam_attempts a
            join public.profiles pr on pr.id = a.user_id
            where a.month_key = v_month and not pr.banned
            group by a.user_id, pr.name) r
      where r.rank <= 111), '[]'::jsonb));
end $$;

-- ---------- تسليم نموذج: مهام الشهر + محاولة واحدة + الدورة الحالية بس ----------
create or replace function public.submit_monthly_exam(
  p_subject text, p_model int, p_score int, p_total int, p_duration int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.profiles;
  v_month int := public.current_month_key();
  v_subjects text[];
  v_tasks jsonb;
  v_rank int;
begin
  select * into p from public.profiles where id = auth.uid() and not banned;
  if not found then raise exception 'سجل دخول الأول'; end if;
  v_subjects := public.subjects_for_chosen(p.grade, p.track, p.specialization, p.chosen_subjects);
  if not (p_subject = any(v_subjects)) then
    raise exception 'المادة دي مش من موادك المختارة'; end if;
  if p_model is null or p_model < 1 or p_model > 4 then
    raise exception 'رقم النموذج غير صحيح'; end if;
  if p_total is null or p_total <> 15 or p_score is null
     or p_score < 0 or p_score > p_total then
    raise exception 'نتيجة غير صحيحة'; end if;
  v_tasks := public.monthly_tasks_json(p.id, v_subjects);
  if not (v_tasks->>'eligible')::boolean then
    raise exception 'لسه ما خلصتش مهام الشهر: محاضرة على الأقل في كل مادة مختارة و4 محاضرات إجمالًا';
  end if;
  begin
    insert into public.monthly_exam_attempts(
      user_id, month_key, subject, model_no, score, total, duration_sec)
    values (p.id, v_month, p_subject, p_model, p_score, p_total,
      greatest(0, coalesce(p_duration, 0)));
  exception when unique_violation then
    raise exception 'انت امتحنت النموذج ده قبل كده، المحاولة مرة واحدة بس لكل نموذج';
  end;
  select r.rank into v_rank from (
    select user_id, row_number() over (
      order by sum(score) desc, sum(duration_sec) asc, min(created_at) asc) as rank
    from public.monthly_exam_attempts where month_key = v_month
    group by user_id) r where r.user_id = p.id;
  return jsonb_build_object('score', p_score, 'total', p_total,
    'rank', v_rank, 'monthKey', v_month);
end $$;

-- ---------- توزيع جوائز الدورة على أول 111 (مرة واحدة لكل دورة) ----------
create or replace function public.admin_distribute_monthly_prizes(p_month int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_month int := coalesce(p_month, public.current_month_key());
  r record;
  v_count int := 0;
  v_prize text;
  v_prize_name text;
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  if coalesce((select value = 'true' from public.settings
               where key = 'monthly_prizes_' || v_month), false) then
    return jsonb_build_object('alreadyDistributed', true, 'distributed', 0, 'monthKey', v_month);
  end if;
  for r in
    select a.user_id,
      row_number() over (order by sum(a.score) desc,
        sum(a.duration_sec) asc, min(a.created_at) asc) as rank
    from public.monthly_exam_attempts a
    join public.profiles pr on pr.id = a.user_id
    where a.month_key = v_month and not pr.banned
      and not exists (select 1 from public.monthly_exam_attempts x
                      where x.user_id = a.user_id and x.month_key = v_month
                        and x.prize_distributed)
    group by a.user_id
    order by sum(a.score) desc, sum(a.duration_sec) asc, min(a.created_at) asc
    limit 111
  loop
    v_prize := case when r.rank = 1 then 'gamda1'
                    when r.rank between 2 and 11 then 'premium'
                    else 'normal' end;
    v_prize_name := case v_prize when 'gamda1' then 'الجامدة أوي'
                                 when 'premium' then 'المميزة' else 'العادية' end;
    perform public.activate_package(r.user_id, v_prize);
    update public.monthly_exam_attempts
       set prize_package = v_prize, prize_distributed = true
     where user_id = r.user_id and month_key = v_month;
    perform public.notify(r.user_id, 'exam', 'مبروك! كسبت في الامتحان الشهري 🏆',
      'مركزك ' || r.rank || ' وكسبت الباقة ' || v_prize_name || ' مجانًا، اتفعّلت على حسابك');
    v_count := v_count + 1;
  end loop;
  insert into public.settings(key, value)
  values ('monthly_prizes_' || v_month, 'true')
  on conflict (key) do update set value = 'true';
  return jsonb_build_object('alreadyDistributed', false,
    'distributed', v_count, 'monthKey', v_month);
end $$;

-- ---------- إحصائيات الإدارة: محاولات الامتحان الشهري ----------
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  return jsonb_build_object(
    'settings', jsonb_build_object(
      'paymentWalletNumber',(select value from public.settings where key='payment_wallet_number'),
      'competitionPrize',(select value from public.settings where key='competition_prize')),
    'stats', jsonb_build_object(
      'users',(select count(*) from public.profiles),
      'verified',(select count(*) from public.profiles where whatsapp_verified),
      'banned',(select count(*) from public.profiles where banned),
      'withPackage',(select count(*) from public.profiles where package_code is not null),
      'rechargePending',(select count(*) from public.recharge_requests where status='pending'),
      'rechargeApproved',(select count(*) from public.recharge_requests where status='approved'),
      'rechargeApprovedValue',(select coalesce(sum(amount),0) from public.recharge_requests where status='approved'),
      'supportOpen',(select count(*) from public.support_messages where sender='student' and not is_read),
      'notifications',(select count(*) from public.notifications),
      'lessons',(select count(*) from public.lessons),
      'competitions',(select count(*) from public.competitions),
      'magicPending',(select count(*) from public.magic_claims where status='pending'),
      'progressDone',(select count(*) from public.progress),
      'examAttempts',(select count(*) from public.exam_attempts),
      'monthlyAttempts',(select count(*) from public.monthly_exam_attempts),
      'treasureOpens',(select count(*) from public.treasure_opens)));
end $$;

grant execute on function
  public.set_chosen_subjects(jsonb),
  public.monthly_leaderboard(int),
  public.submit_monthly_exam(text,int,int,int,int),
  public.admin_distribute_monthly_prizes(int),
  public.current_month_key()
to authenticated;

-- ============================================================
-- نقاط المحاضرة العشوائية + قفل «ذاكر» (نفس migration-zaker-points.sql)
-- ============================================================
-- فهمها سهلة — ترحيل: نقاط المحاضرة العشوائية + قفل «ذاكر» لحد الاشتراك
-- شغّله مرة واحدة في Supabase SQL Editor. آمن لإعادة التشغيل.
-- النسب دي نقاط بتجيلك من إكمال المحاضرة (مش كنز بيتفتح بـ100 نقطة):
-- 5=50%، 10=20%، 15=12%، 20=8%، 25=4%، 30=2%، 40=1%، 50=3%.
-- الصندوق السحري هو اللي بيجيب الباقات (claim_magic زي ما هو: 60% عادية / 40% مميزة).
-- قسم «ذاكر» مقفول لحد ما الطالب يشترك في باقة: مفيش مرحلة مجانية.

create or replace function public.complete_stage(p_subject text, p_stage int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.profiles;
  v_before int;
  v_inserted int;
  v_unlocked int;
  v_roll numeric;
  v_earned int := 0;
begin
  select * into p from public.profiles where id = auth.uid() and not banned;
  if not found then raise exception 'سجل دخول الأول'; end if;
  if not (p_subject = any(public.subjects_for_chosen(
      p.grade, p.track, p.specialization, p.chosen_subjects))) then
    raise exception 'المادة دي مش من موادك المختارة'; end if;
  if p_stage < 1 or p_stage > 8 then raise exception 'مرحلة غير صحيحة'; end if;
  v_unlocked := case when p.package_code is null or p.package_until < now()
                     then 0 else public.package_stages(p.package_code) end;
  if v_unlocked = 0 then
    raise exception 'قسم ذاكر مقفول — اشترك في باقة عشان تفتح المحاضرات'; end if;
  if p_stage > v_unlocked then
    raise exception 'المرحلة دي مقفولة، باقتك الحالية ما بتفتحهاش — رقّي الباقة'; end if;
  select count(*) into v_before from public.progress where user_id = p.id;
  insert into public.progress(user_id,subject,stage) values (p.id,p_subject,p_stage)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted > 0 then
    -- نقاط المحاضرة العشوائية بالنسب المتفق عليها، مرة واحدة لأول إكمال
    v_roll := random() * 100;
    v_earned := case when v_roll < 50 then 5
                     when v_roll < 70 then 10
                     when v_roll < 82 then 15
                     when v_roll < 90 then 20
                     when v_roll < 94 then 25
                     when v_roll < 96 then 30
                     when v_roll < 97 then 40
                     else 50 end;
    update public.profiles set points = points + v_earned
     where id = p.id returning points into p.points;
    perform public.notify(p.id, 'points',
      'كسبت ' || v_earned || ' نقطة ⭐',
      'خلصت محاضرة ' || p_stage || ' من ' || p_subject ||
      '، رصيدك بقى ' || p.points || ' نقطة');
  end if;
  if v_before = 0 and p.referred_by is not null then
    perform public.notify(p.referred_by,'referral','صديقك كمل أول محاضرة 🎉','تقدمك في الصندوق السحري زاد');
  end if;
  return jsonb_build_object('points', p.points, 'pointsEarned', v_earned,
                            'balance', p.points);
end $$;

grant execute on function public.complete_stage(text,int) to authenticated;

-- إلغاء آلية فتح الكنز بـ100 نقطة: الدالة والجدول يفضلوا موجودين بدون ضرر،
-- بس محدش يقدر يناديها من التطبيق بعد كده.
revoke execute on function public.open_treasure() from authenticated;

-- ============================================================
-- ترحيل المونتاج: باقة واحدة شهرية (نفس migration-montage.sql)
-- ============================================================
-- ============================================================
-- فهمها سهلة — ترحيل المونتاج: باقة واحدة شهرية (assistant) بـ25 جنيه
-- شغّله مرة واحدة في Supabase SQL Editor. آمن لإعادة التشغيل (idempotent).
--
-- الباقة الوحيدة الجديدة: code = 'assistant'، السعر 25 جنيه، التفعيل 30 يوم.
-- التفعيل فوق باقة شغالة بيطوّل المدة 30 يوم من تاريخ الانتهاء الحالي
-- (مش من النهاردة)، فالتجديد المبكر ما بيضيّعش أيام، والجوائز بتتكدس شهور.
--
-- ملاحظات مهمة:
-- * حسابات الباقات القديمة (normal/premium/gamda1/gamda2) بتتحول لـ'assistant'
--   مع الحفاظ على package_until زي ما هو، فمحدش بيخسر مدة دفعها.
-- * سجلات الشحن/الصندوق/الامتحانات القديمة بتفضل بأكوادها القديمة في الجداول
--   (تاريخ للمراجعة)، لكن مفيش أي طلب جديد غير بـ'assistant'.
-- * طلب شحن أو صندوق قديم لسه pending واتوفق عليه بعد الترحيل هيتفعّل
--   'assistant' لمدة 30 يوم (activate_package بتحوّل أي كود قديم).
--   لو الطلب القديم كان باقة أغلى/أطول، الإدارة تعوّض الفرق يدويًا.
-- * جوائز الامتحان الشامل والشهري: المركز الأول 3 شهور، 2–11 شهران،
--   12–111 شهر واحد — كلها باقة 'assistant' وبتتكدس فوق أي مدة شغالة.
-- ============================================================

-- ---------- 1) قيود CHECK: السماح بـ'assistant' ----------
-- بنشيل أي قيد CHECK قديم على أعمدة الباقات/الجوائز مهما كان اسمه،
-- وبعدين نضيف القيود الجديدة بأسماء ثابتة. إعادة التشغيل آمنة.
do $$
declare r record;
begin
  for r in
    select conname, conrelid::regclass as tbl
      from pg_constraint
     where contype = 'c'
       and conrelid in (to_regclass('public.profiles'),
                        to_regclass('public.recharge_requests'),
                        to_regclass('public.magic_claims'),
                        to_regclass('public.exam_attempts'),
                        to_regclass('public.monthly_exam_attempts'))
       and pg_get_constraintdef(oid) ~ '(package_code|prize_package)'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
  -- قيد مرحلة التقدم: كان 1–8 في schema.sql، وcomplete_stage الحالية
  -- (migration-content.sql) بتسمح لحد 40، فبنوسّعه عشان الإدخال ما يفشلش.
  for r in
    select conname, conrelid::regclass as tbl
      from pg_constraint
     where contype = 'c'
       and conrelid = to_regclass('public.progress')
       and pg_get_constraintdef(oid) ~ 'stage'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

-- تحويل الحسابات القديمة للباقة الوحيدة مع الحفاظ على تاريخ الانتهاء
update public.profiles
   set package_code = 'assistant'
 where package_code is not null and package_code <> 'assistant';

alter table public.profiles
  add constraint profiles_package_code_check
  check (package_code is null or package_code = 'assistant');
alter table public.recharge_requests
  add constraint recharge_requests_package_code_check
  check (package_code in ('assistant','normal','premium','gamda1','gamda2'));
alter table public.magic_claims
  add constraint magic_claims_prize_package_check
  check (prize_package in ('assistant','normal','premium'));
alter table public.exam_attempts
  add constraint exam_attempts_prize_package_check
  check (prize_package is null
         or prize_package in ('assistant','normal','premium','gamda1'));
alter table public.monthly_exam_attempts
  add constraint monthly_exam_attempts_prize_package_check
  check (prize_package is null
         or prize_package in ('assistant','normal','premium','gamda1'));
alter table public.progress
  add constraint progress_stage_check
  check (stage between 1 and 40);

-- ---------- 2) السعر وعدد المراحل ----------
-- package_price(code text) returns int — التوقيع الأصلي زي ما هو.
-- أي كود غير 'assistant' بيرجع null، فكل الدوال اللي بتتحقق بالسعر
-- (create_recharge/admin_set_package) هترفض الباقات القديمة تلقائيًا.
create or replace function public.package_price(code text) returns int
language sql immutable as $$
  select case code when 'assistant' then 25 end;
$$;

-- package_stages(code text) returns int — التوقيع الأصلي زي ما هو.
-- 99 = كل المحاضرات مفتوحة طول ما الباقة شغالة (قيمة غير ضارة).
create or replace function public.package_stages(code text) returns int
language sql immutable as $$
  select case code when 'assistant' then 99 else 0 end;
$$;

-- ---------- 3) التفعيل: 30 يوم، وبيطوّل لو الباقة شغالة ----------
-- activate_package(p_user uuid, p_code text) returns void — التوقيع الأصلي.
-- أي كود غير فاضي بيتحول لـ'assistant' (طلبات قديمة pending بتتفعّل بالباقة
-- الجديدة). النداء المتكرر بيكدّس شهور، وده اللي جوائز الامتحانات بتستخدمه.
create or replace function public.activate_package(p_user uuid, p_code text) returns void
language sql security definer set search_path = public as $$
  update public.profiles
     set package_code = 'assistant',
         package_until = (case when package_code is not null
                                 and package_until is not null
                                 and package_until > now()
                               then package_until
                               else now() end)
                         + interval '30 days'
   where id = p_user
     and p_code is not null and p_code <> '';
$$;
revoke all on function public.activate_package(uuid,text)
  from public, anon, authenticated;

-- ---------- 4) طلب الشحن: 'assistant' بـ25 جنيه بس ----------
-- create_recharge(p_package text, p_sender_phone text,
--                 p_screenshot_path text, p_screenshot_hash text) returns jsonb
create or replace function public.create_recharge(
  p_package text, p_sender_phone text, p_screenshot_path text, p_screenshot_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.profiles; v_dup bigint; v_id bigint;
begin
  select * into p from public.profiles where id = auth.uid() and not banned;
  if not found then raise exception 'سجل دخول الأول'; end if;
  if p_package is distinct from 'assistant' then
    raise exception 'الباقة المتاحة هي الباقة الشهرية بـ25 جنيه بس'; end if;
  if p_sender_phone !~ '^01[0125][0-9]{8}$' then
    raise exception 'اكتب رقم المحفظة اللي حوّلت منه صح'; end if;
  if split_part(p_screenshot_path,'/',1) <> p.id::text then
    raise exception 'مسار السكرين شوت مش بتاعك'; end if;
  select id into v_dup from public.recharge_requests
   where screenshot_hash = p_screenshot_hash and p_screenshot_hash is not null limit 1;
  insert into public.recharge_requests(user_id,package_code,amount,sender_phone,
      screenshot_path,screenshot_hash,duplicate_of)
  values (p.id,'assistant',25,p_sender_phone,
          p_screenshot_path,p_screenshot_hash,v_dup)
  returning id into v_id;
  perform public.notify_admins('recharge','طلب شحن باقة جديد',
    p.name || ' طلب الباقة الشهرية بـ25 جنيه');
  return jsonb_build_object('id',v_id,'message','طلبك وصل للإدارة، وهيوصلك إشعار بالنتيجة بعد المراجعة');
end $$;

-- ---------- 5) الصندوق السحري: الجائزة شهر 'assistant' ----------
-- claim_magic() returns jsonb — التوقيع الأصلي.
-- شرط الـ5 دعوات المكتملة زي ما هو، والجائزة بقت ثابتة بدل 60/40.
create or replace function public.claim_magic() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; v_qualified int;
begin
  select * into p from public.profiles where id = auth.uid() and not banned;
  if not found then raise exception 'سجل دخول الأول'; end if;
  if exists (select 1 from public.magic_claims where user_id = p.id) then
    raise exception 'انت فتحت الصندوق قبل كده'; end if;
  select count(*) into v_qualified from public.profiles r
   where r.referred_by = p.id
     and exists (select 1 from public.progress pr where pr.user_id = r.id);
  if v_qualified < 5 then raise exception 'لسه محتاج % دعوات مكتملة', 5 - v_qualified; end if;
  insert into public.magic_claims(user_id,prize_package) values (p.id,'assistant');
  perform public.notify_admins('magic','طلب صندوق سحري', p.name || ' كسب ومستني مراجعة');
  return jsonb_build_object('message',
    'الصندوق فتح 🎁 كسبت الباقة الشهرية مجانًا لمدة شهر، والتفعيل بعد مراجعة الإدارة');
end $$;

-- ---------- 6) الإدارة: تعيين الباقة 'assistant' أو إلغاء بس ----------
-- admin_set_package(p_user uuid, p_code text) returns jsonb — التوقيع الأصلي.
create or replace function public.admin_set_package(p_user uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  if p_code is null or p_code = '' then
    update public.profiles set package_code=null,package_until=null where id=p_user;
  elsif p_code = 'assistant' then
    perform public.activate_package(p_user,'assistant');
    perform public.notify(p_user,'package','باقتك اتفعّلت ✅',
      'الباقة الشهرية بقت شغالة لمدة 30 يوم، ولو كانت شغالة أصلًا المدة اتطوّلت شهر');
  else
    raise exception 'الباقة الوحيدة المتاحة هي الشهرية (assistant) أو الإلغاء';
  end if;
  return jsonb_build_object('ok',true);
end $$;

-- قرارات الإدارة على الطلبات: التوقيعات الأصلية، والنصوص اتحدثت للباقة
-- الشهرية. activate_package بتحوّل أي كود قديم في طلب pending لـ'assistant'.
-- admin_decide_recharge(p_id bigint, p_approve boolean, p_note text default '')
create or replace function public.admin_decide_recharge(p_id bigint, p_approve boolean, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.recharge_requests;
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  select * into r from public.recharge_requests where id = p_id and status = 'pending';
  if not found then raise exception 'الطلب ده مش مستني مراجعة'; end if;
  if p_approve then
    update public.recharge_requests set status='approved',decided_at=now() where id=p_id;
    perform public.activate_package(r.user_id, r.package_code);
    perform public.notify(r.user_id,'package','باقتك اتفعّلت ✅',
      'الباقة الشهرية بقت شغالة لمدة 30 يوم، ولو كانت شغالة أصلًا المدة اتطوّلت شهر');
  else
    update public.recharge_requests set status='rejected',admin_note=p_note,decided_at=now() where id=p_id;
    perform public.notify(r.user_id,'package','طلب الشحن اترفض',
      case when p_note='' then 'راجع التحويل وكلّم خدمة العملاء' else p_note end);
  end if;
  return jsonb_build_object('ok',true);
end $$;

-- admin_decide_magic(p_id bigint, p_approve boolean) returns jsonb
create or replace function public.admin_decide_magic(p_id bigint, p_approve boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.magic_claims;
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  select * into c from public.magic_claims where id = p_id and status = 'pending';
  if not found then raise exception 'الطلب ده مش مستني مراجعة'; end if;
  update public.magic_claims
     set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now()
   where id = p_id;
  if p_approve then
    perform public.activate_package(c.user_id, c.prize_package);
    perform public.notify(c.user_id,'package','جائزة الصندوق السحري اتفعّلت 🎁',
      'الباقة الشهرية بقت شغالة لمدة شهر مجانًا');
  else
    perform public.notify(c.user_id,'magic','طلب الصندوق السحري اترفض','كلّم خدمة العملاء');
  end if;
  return jsonb_build_object('ok',true);
end $$;

-- ---------- 7) إكمال محاضرة: نفس منطق migration-content.sql ----------
-- complete_stage(p_subject text, p_stage int) returns jsonb — التوقيع الأصلي.
-- الجديد: مادة المونتاج ('المونتاج'/'اتعلم المونتاج'/'montage') مسموحة
-- من غير ما تكون من مواد الصف المختارة، والباقة الشهرية بتفتح كل المراحل
-- (package_stages = 99). سلوك المراحل 21+ المجانية زي ما هو من غير تغيير.
create or replace function public.complete_stage(p_subject text, p_stage int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.profiles;
  v_before int;
  v_inserted int;
  v_unlocked int;
  v_roll numeric;
  v_earned int := 0;
begin
  select * into p from public.profiles where id = auth.uid() and not banned;
  if not found then raise exception 'سجل دخول الأول'; end if;
  if p_subject not in ('المونتاج','اتعلم المونتاج','montage')
     and not (p_subject = any(public.subjects_for_chosen(
      p.grade, p.track, p.specialization, p.chosen_subjects))) then
    raise exception 'المادة دي مش من موادك المختارة'; end if;
  if p_stage < 1 or p_stage > 40 then raise exception 'مرحلة غير صحيحة'; end if;
  v_unlocked := case when p.package_code is null or p.package_until < now()
                     then 0 else public.package_stages(p.package_code) end;
  if v_unlocked = 0 and p_stage < 21 then
    raise exception 'قسم ذاكر مقفول — اشترك في الباقة الشهرية عشان تفتح المحاضرات'; end if;
  if p_stage > v_unlocked and p_stage < 21 then
    raise exception 'المرحلة دي مقفولة، فعّل الباقة الشهرية عشان تفتحها'; end if;
  select count(*) into v_before from public.progress where user_id = p.id;
  insert into public.progress(user_id,subject,stage) values (p.id,p_subject,p_stage)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted > 0 then
    -- نقاط المحاضرة العشوائية بالنسب المتفق عليها، مرة واحدة لأول إكمال
    v_roll := random() * 100;
    v_earned := case when v_roll < 50 then 5
                     when v_roll < 70 then 10
                     when v_roll < 82 then 15
                     when v_roll < 90 then 20
                     when v_roll < 94 then 25
                     when v_roll < 96 then 30
                     when v_roll < 97 then 40
                     else 50 end;
    update public.profiles set points = points + v_earned
     where id = p.id returning points into p.points;
    perform public.notify(p.id, 'points',
      'كسبت ' || v_earned || ' نقطة ⭐',
      'خلصت محاضرة ' || p_stage || ' من ' || p_subject ||
      '، رصيدك بقى ' || p.points || ' نقطة');
  end if;
  if v_before = 0 and p.referred_by is not null then
    perform public.notify(p.referred_by,'referral','صديقك كمل أول محاضرة 🎉','تقدمك في الصندوق السحري زاد');
  end if;
  return jsonb_build_object('points', p.points, 'pointsEarned', v_earned,
                            'balance', p.points);
end $$;

-- ---------- 8) get_me: اسم جائزة الصندوق الجديد ----------
-- get_me() returns jsonb — التوقيع الأصلي، وباقي الجسم زي أحدث نسخة
-- (migration-monthly-exam.sql) من غير تغيير غير تسمية الجائزة.
create or replace function public.get_me() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.profiles; v_qualified int; v_claim public.magic_claims;
begin
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'مش مسجل دخول'; end if;
  if p.banned then raise exception 'حسابك محظور، كلّم خدمة العملاء'; end if;
  select count(*) into v_qualified from public.profiles r
   where r.referred_by = p.id
     and exists (select 1 from public.progress pr where pr.user_id = r.id);
  select * into v_claim from public.magic_claims where user_id = p.id;
  return jsonb_build_object(
    'user', jsonb_build_object('id',p.id,'name',p.name,'email',p.email,'phone',p.phone,
      'grade',p.grade,'track',p.track,'specialization',p.specialization,'role',p.role,'banned',p.banned,
      'emailVerified',true,'whatsappVerified',p.whatsapp_verified,
      'packageCode',p.package_code,'packageUntil',p.package_until,'points',p.points,
      'inviteCode',p.invite_code,
      'chosenSubjects',p.chosen_subjects,
      'allSubjects',to_jsonb(public.subjects_for(p.grade,p.track,p.specialization)),
      'subjects',to_jsonb(public.subjects_for_chosen(p.grade,p.track,p.specialization,p.chosen_subjects))),
    'unlockedStages', case when p.package_code is null or p.package_until < now() then 0
                           else public.package_stages(p.package_code) end,
    'progress', coalesce((select jsonb_agg(jsonb_build_object('subject',subject,'stage',stage))
                            from public.progress where user_id = p.id),'[]'::jsonb),
    'unread', (select count(*) from public.notifications where user_id = p.id and not is_read),
    'referrals', jsonb_build_object('qualified',v_qualified,'needed',5,
      'claim', case when v_claim.id is null then null else jsonb_build_object(
        'prize', case v_claim.prize_package
                   when 'assistant' then 'الشهرية (شهر مجانًا)'
                   when 'normal' then 'العادية'
                   else 'المميزة' end,
        'status', v_claim.status) end));
end $$;

-- ---------- 9) جوائز الامتحان الشامل: شهور من الباقة الشهرية ----------
-- exam_leaderboard() returns jsonb — التوقيع الأصلي.
-- prize بقى 'assistant' لأول 111، وprizeMonths بيقول عدد الشهور.
create or replace function public.exam_leaderboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_completed int; v_mine public.exam_attempts; v_rank int;
begin
  if auth.uid() is null then raise exception 'سجل دخول الأول'; end if;
  select count(*) into v_completed from public.progress where user_id = auth.uid();
  select * into v_mine from public.exam_attempts where user_id = auth.uid();
  select r.rank into v_rank from (
    select user_id, row_number() over (order by score desc, duration_sec asc, created_at asc) as rank
    from public.exam_attempts) r where r.user_id = auth.uid();
  return jsonb_build_object(
    'completed', v_completed,
    'required', 8,
    'eligible', v_completed >= 8,
    'prizesDistributed', coalesce((select value = 'true' from public.settings
                                    where key = 'exam_prizes_distributed'), false),
    'myAttempt', case when v_mine.user_id is null then null else jsonb_build_object(
      'score', v_mine.score, 'total', v_mine.total, 'duration', v_mine.duration_sec,
      'rank', v_rank, 'prizePackage', v_mine.prize_package,
      'prizeDistributed', v_mine.prize_distributed) end,
    'leaderboard', coalesce((
      select jsonb_agg(jsonb_build_object(
        'rank', r.rank, 'name', r.name, 'score', r.score, 'total', r.total,
        'duration', r.duration_sec,
        'prize', case when r.rank <= 111 then 'assistant' end,
        'prizeMonths', case when r.rank = 1 then 3
                            when r.rank between 2 and 11 then 2
                            when r.rank between 12 and 111 then 1 end)
        order by r.rank)
      from (select a.*, p.name,
              row_number() over (order by a.score desc, a.duration_sec asc, a.created_at asc) as rank
            from public.exam_attempts a join public.profiles p on p.id = a.user_id
            where not p.banned) r
      where r.rank <= 111), '[]'::jsonb));
end $$;

-- admin_distribute_exam_prizes() returns jsonb — التوقيع الأصلي، مرة واحدة.
-- الأول 3 شهور، 2–11 شهران، 12–111 شهر (activate_package بتكدّس الشهور).
create or replace function public.admin_distribute_exam_prizes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_count int := 0; v_months int; i int;
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  if coalesce((select value = 'true' from public.settings
               where key = 'exam_prizes_distributed'), false) then
    return jsonb_build_object('alreadyDistributed', true, 'distributed', 0);
  end if;
  for r in
    select a.user_id,
      row_number() over (order by a.score desc, a.duration_sec asc, a.created_at asc) as rank
    from public.exam_attempts a join public.profiles p on p.id = a.user_id
    where not p.banned and not a.prize_distributed
    order by a.score desc, a.duration_sec asc, a.created_at asc
    limit 111
  loop
    v_months := case when r.rank = 1 then 3
                     when r.rank between 2 and 11 then 2
                     else 1 end;
    for i in 1..v_months loop
      perform public.activate_package(r.user_id, 'assistant');
    end loop;
    update public.exam_attempts
       set prize_package = 'assistant', prize_distributed = true
     where user_id = r.user_id;
    perform public.notify(r.user_id, 'exam', 'مبروك! كسبت في الامتحان الشامل 🏆',
      'مركزك ' || r.rank || ' وكسبت الباقة الشهرية مجانًا لمدة ' ||
      case v_months when 1 then 'شهر' when 2 then 'شهرين' else '3 شهور' end ||
      '، اتفعّلت على حسابك');
    v_count := v_count + 1;
  end loop;
  insert into public.settings(key, value) values ('exam_prizes_distributed','true')
  on conflict (key) do update set value = 'true';
  return jsonb_build_object('alreadyDistributed', false, 'distributed', v_count);
end $$;

-- ---------- 10) جوائز الامتحان الشهري: شهور من الباقة الشهرية ----------
-- monthly_leaderboard(p_month int default null) returns jsonb — التوقيع الأصلي.
create or replace function public.monthly_leaderboard(p_month int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  v_month int := coalesce(p_month, public.current_month_key());
  v_subjects text[];
  v_tasks jsonb;
  v_day int;
  v_rank int;
begin
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'سجل دخول الأول'; end if;
  if p.banned then raise exception 'حسابك محظور، كلّم خدمة العملاء'; end if;
  v_subjects := public.subjects_for_chosen(p.grade, p.track, p.specialization, p.chosen_subjects);
  v_tasks := public.monthly_tasks_json(p.id, v_subjects);
  v_day := least(28, greatest(1,
    floor(extract(epoch from now()) / 86400)::int - v_month * 28 + 1));
  select r.rank into v_rank from (
    select user_id, row_number() over (
      order by sum(score) desc, sum(duration_sec) asc, min(created_at) asc) as rank
    from public.monthly_exam_attempts where month_key = v_month
    group by user_id) r where r.user_id = p.id;
  return jsonb_build_object(
    'cycle', jsonb_build_object(
      'monthKey', v_month, 'cycleDays', 28, 'dayInCycle', v_day,
      'daysLeft', 28 - v_day + 1,
      'startsAt', to_timestamp(v_month * 28 * 86400),
      'endsAt', to_timestamp((v_month + 1) * 28 * 86400)),
    'subjects', to_jsonb(v_subjects),
    'tasks', v_tasks,
    'eligible', (v_tasks->>'eligible')::boolean,
    'prizesDistributed', coalesce((select value = 'true' from public.settings
      where key = 'monthly_prizes_' || v_month), false),
    'myAttempts', coalesce((
      select jsonb_agg(jsonb_build_object('subject', subject, 'model', model_no,
        'score', score, 'total', total, 'duration', duration_sec) order by subject, model_no)
      from public.monthly_exam_attempts
      where user_id = p.id and month_key = v_month), '[]'::jsonb),
    'myRank', v_rank,
    'leaderboard', coalesce((
      select jsonb_agg(jsonb_build_object(
        'rank', r.rank, 'name', r.name, 'score', r.score, 'total', r.total,
        'duration', r.duration, 'models', r.models,
        'prize', case when r.rank <= 111 then 'assistant' end,
        'prizeMonths', case when r.rank = 1 then 3
                            when r.rank between 2 and 11 then 2
                            when r.rank between 12 and 111 then 1 end)
        order by r.rank)
      from (select a.user_id, pr.name, sum(a.score) as score, sum(a.total) as total,
              sum(a.duration_sec) as duration, count(*) as models,
              row_number() over (order by sum(a.score) desc,
                sum(a.duration_sec) asc, min(a.created_at) asc) as rank
            from public.monthly_exam_attempts a
            join public.profiles pr on pr.id = a.user_id
            where a.month_key = v_month and not pr.banned
            group by a.user_id, pr.name) r
      where r.rank <= 111), '[]'::jsonb));
end $$;

-- admin_distribute_monthly_prizes(p_month int default null) returns jsonb
-- التوقيع الأصلي، مرة واحدة لكل دورة. الأول 3 شهور، 2–11 شهران، 12–111 شهر.
create or replace function public.admin_distribute_monthly_prizes(p_month int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_month int := coalesce(p_month, public.current_month_key());
  r record;
  v_count int := 0;
  v_months int;
  i int;
begin
  if not public.is_admin() then raise exception 'دي صفحة الإدارة بس'; end if;
  if coalesce((select value = 'true' from public.settings
               where key = 'monthly_prizes_' || v_month), false) then
    return jsonb_build_object('alreadyDistributed', true, 'distributed', 0, 'monthKey', v_month);
  end if;
  for r in
    select a.user_id,
      row_number() over (order by sum(a.score) desc,
        sum(a.duration_sec) asc, min(a.created_at) asc) as rank
    from public.monthly_exam_attempts a
    join public.profiles pr on pr.id = a.user_id
    where a.month_key = v_month and not pr.banned
      and not exists (select 1 from public.monthly_exam_attempts x
                      where x.user_id = a.user_id and x.month_key = v_month
                        and x.prize_distributed)
    group by a.user_id
    order by sum(a.score) desc, sum(a.duration_sec) asc, min(a.created_at) asc
    limit 111
  loop
    v_months := case when r.rank = 1 then 3
                     when r.rank between 2 and 11 then 2
                     else 1 end;
    for i in 1..v_months loop
      perform public.activate_package(r.user_id, 'assistant');
    end loop;
    update public.monthly_exam_attempts
       set prize_package = 'assistant', prize_distributed = true
     where user_id = r.user_id and month_key = v_month;
    perform public.notify(r.user_id, 'exam', 'مبروك! كسبت في الامتحان الشهري 🏆',
      'مركزك ' || r.rank || ' وكسبت الباقة الشهرية مجانًا لمدة ' ||
      case v_months when 1 then 'شهر' when 2 then 'شهرين' else '3 شهور' end ||
      '، اتفعّلت على حسابك');
    v_count := v_count + 1;
  end loop;
  insert into public.settings(key, value)
  values ('monthly_prizes_' || v_month, 'true')
  on conflict (key) do update set value = 'true';
  return jsonb_build_object('alreadyDistributed', false,
    'distributed', v_count, 'monthKey', v_month);
end $$;

-- ---------- 11) صلاحيات التنفيذ (نفس الأصلية، تأكيدًا) ----------
grant execute on function
  public.get_me(),
  public.complete_stage(text,int),
  public.claim_magic(),
  public.create_recharge(text,text,text,text),
  public.admin_set_package(uuid,text),
  public.admin_decide_recharge(bigint,boolean,text),
  public.admin_decide_magic(bigint,boolean),
  public.exam_leaderboard(),
  public.admin_distribute_exam_prizes(),
  public.monthly_leaderboard(int),
  public.admin_distribute_monthly_prizes(int)
to authenticated;
