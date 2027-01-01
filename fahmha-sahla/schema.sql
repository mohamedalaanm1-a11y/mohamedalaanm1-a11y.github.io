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
      'progressDone',(select count(*) from public.progress)));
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
  public.admin_remind(text,text), public.is_admin()
to authenticated;
