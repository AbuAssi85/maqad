-- =====================================================================
-- مقعد | Maqad — 003: لوحة المدير العام للمنصة
-- مديرو المنصة، الخطط، اشتراك كل مساحة في المنصة، دفعات الاشتراك،
-- التحكم بالتسجيل، سجل عمليات الإدارة، وفرض الإيقاف والانتهاء على الخادم
-- =====================================================================

create table maqad.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);

create table maqad.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into maqad.platform_settings(key, value) values
  ('registration', '{"mode":"open","code":null}'::jsonb),   -- open | code | approval | closed
  ('trial_days', '90'::jsonb),
  ('grace_days', '3'::jsonb),
  ('contact', '{"name":"إدارة مقعد","phone":""}'::jsonb);

create table maqad.plans (
  id text primary key check (id ~ '^[a-z0-9_-]{2,20}$'),
  name text not null,
  price_month numeric(10,2) not null default 0,
  price_year numeric(10,2),
  per_branch boolean not null default false,
  max_branches int,
  max_staff int,
  sort int not null default 0,
  active boolean not null default true,
  note text
);
-- أسعار مبدئية تُعدّل من اللوحة
insert into maqad.plans(id, name, price_month, price_year, per_branch, max_branches, max_staff, sort, note) values
  ('trial', 'تجربة مجانية', 0, null, false, null, null, 0, 'كل المزايا خلال فترة التجربة'),
  ('plus', 'Plus', 100, 1000, false, 1, 5, 1, 'فرع واحد وحتى 5 حسابات'),
  ('pro', 'Pro', 180, 1800, false, 2, null, 2, 'فرعان وحسابات بلا حد'),
  ('scale', 'Scale', 80, 800, true, null, null, 3, 'السعر لكل فرع، لثلاثة فروع فأكثر');

alter table maqad.spaces
  add column plan_id text not null default 'trial' references maqad.plans(id),
  add column sub_status text not null default 'trial' check (sub_status in ('trial','active','suspended')),
  add column sub_ends_on date not null default (current_date + 90),
  add column approved boolean not null default true,
  add column max_branches int,
  add column max_staff int;
update maqad.spaces set sub_ends_on = (created_at::date + 90);

create table maqad.space_notes (
  space_id uuid primary key references maqad.spaces(id) on delete cascade,
  note text,
  updated_at timestamptz not null default now()
);

create table maqad.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  plan_id text references maqad.plans(id),
  amount numeric(12,2) not null check (amount >= 0),
  months int not null default 1 check (months between 1 and 60),
  method text,
  reference text,
  note text,
  prev_ends_on date,
  new_ends_on date,
  paid_at timestamptz not null default now(),
  created_by uuid
);
create index subscription_payments_space on maqad.subscription_payments(space_id, paid_at desc);

create table maqad.platform_log (
  id bigserial primary key,
  admin_user uuid,
  action text not null,
  space_id uuid,
  data jsonb,
  created_at timestamptz not null default now()
);
create index platform_log_time on maqad.platform_log(created_at desc);

alter table maqad.platform_admins enable row level security;
alter table maqad.platform_settings enable row level security;
alter table maqad.plans enable row level security;
alter table maqad.space_notes enable row level security;
alter table maqad.subscription_payments enable row level security;
alter table maqad.platform_log enable row level security;

-- ---------------------------------------------------------------------
-- أدوات داخلية
-- ---------------------------------------------------------------------
create or replace function maqad.setting(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value from maqad.platform_settings where key = p_key;
$$;

create or replace function maqad.is_pa(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (select 1 from maqad.platform_admins where user_id = p_user);
$$;

create or replace function maqad.require_pa() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not maqad.is_pa(auth.uid()) then
    raise exception 'هذه اللوحة لمدير المنصة فقط' using errcode = '42501';
  end if;
end $$;

create or replace function maqad.pa_log(p_action text, p_space uuid, p_data jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into maqad.platform_log(admin_user, action, space_id, data) values (auth.uid(), p_action, p_space, p_data);
$$;

-- الحالة الفعلية لاشتراك مساحة في المنصة
create or replace function maqad.space_status(p_space uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with g as (select coalesce((maqad.setting('grace_days') #>> '{}')::int, 3) as grace)
  select jsonb_build_object(
    'plan_id', sp.plan_id, 'plan_name', p.name,
    'sub_status', sp.sub_status, 'ends_on', sp.sub_ends_on, 'approved', sp.approved,
    'days_left', sp.sub_ends_on - current_date,
    'state', case
      when not sp.approved then 'pending'
      when sp.sub_status = 'suspended' then 'suspended'
      when sp.sub_ends_on < current_date and sp.sub_ends_on + g.grace >= current_date then 'grace'
      when sp.sub_ends_on < current_date then 'expired'
      when sp.sub_status = 'trial' then 'trial'
      else 'active' end,
    'block', case
      when not sp.approved then 'المساحة بانتظار موافقة إدارة المنصة'
      when sp.sub_status = 'suspended' then 'المساحة موقوفة من إدارة المنصة'
      when sp.sub_ends_on + g.grace < current_date then 'انتهى اشتراك المساحة — جدّد الاشتراك لمتابعة الحفظ'
      else null end,
    'max_branches', coalesce(sp.max_branches, p.max_branches),
    'max_staff', coalesce(sp.max_staff, p.max_staff),
    'grace_days', g.grace,
    'contact', maqad.setting('contact'))
  from maqad.spaces sp left join maqad.plans p on p.id = sp.plan_id, g
  where sp.id = p_space;
$$;

create or replace function maqad.check_limit(p_space uuid, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_st jsonb := maqad.space_status(p_space); v_lim int; v_n int;
begin
  if p_what = 'branches' then
    v_lim := (v_st->>'max_branches')::int;
    if v_lim is null then return; end if;
    select count(*) into v_n from maqad.branches where space_id = p_space and not deleted;
    if v_n >= v_lim then
      raise exception 'وصلت للحد الأقصى من الفروع في خطتك (%) — تواصل مع إدارة المنصة للترقية', v_lim;
    end if;
  else
    v_lim := (v_st->>'max_staff')::int;
    if v_lim is null then return; end if;
    select count(*) into v_n from maqad.staff where space_id = p_space and active;
    if v_n >= v_lim then
      raise exception 'وصلت للحد الأقصى من الحسابات في خطتك (%) — تواصل مع إدارة المنصة للترقية', v_lim;
    end if;
  end if;
end $$;

-- تعديل الدوال القائمة (apply_op, mq_sync_push, mq_sync_pull, mq_me) بالاستبدال على تعريفها الحالي
do $patch$
declare d text; n text;
begin
  d := pg_get_functiondef('maqad.apply_op(uuid,maqad.staff,text[],jsonb,text,jsonb)'::regprocedure);
  n := replace(d, $a$and a.attname::text in ('code','created_at'));$a$,
    $a$and a.attname::text in ('code','created_at','plan_id','sub_status','sub_ends_on','approved','max_branches','max_staff'));$a$);
  n := replace(n, $a$  if p_tbl = 'staff' then
    if coalesce((v_ex->>'is_owner')::boolean, false) and v_id <> p_staff.id then$a$, $a$  -- حدود خطة الاشتراك
  if p_tbl = 'branches' and not coalesce((v_row->>'deleted')::boolean, false)
     and (v_ex is null or coalesce((v_ex->>'deleted')::boolean, false)) then
    perform maqad.check_limit(p_space, 'branches');
  end if;
  if p_tbl = 'staff' and coalesce((v_row->>'active')::boolean, true)
     and not coalesce((v_ex->>'active')::boolean, true) then
    perform maqad.check_limit(p_space, 'staff');
  end if;
  if p_tbl = 'staff' then
    if coalesce((v_ex->>'is_owner')::boolean, false) and v_id <> p_staff.id then$a$);
  if n = d or position('check_limit' in n) = 0 or position('max_staff' in n) = 0 then raise exception 'patch apply_op failed'; end if;
  execute n;

  d := pg_get_functiondef('public.mq_sync_push(uuid,text,jsonb)'::regprocedure);
  n := replace(d, $a$v_op jsonb; v_res jsonb := '[]'::jsonb; v_opid uuid;$a$, $a$v_op jsonb; v_res jsonb := '[]'::jsonb; v_opid uuid; v_block text;$a$);
  n := replace(n, $a$  v_perms := maqad.staff_perms(v_staff);$a$, $a$  v_perms := maqad.staff_perms(v_staff);
  v_block := maqad.space_status(p_space)->>'block';
  if v_block is not null and jsonb_array_length(coalesce(p_ops, '[]'::jsonb)) > 0 then
    raise exception '%', v_block using errcode = 'P0402';
  end if;$a$);
  if position('v_block text' in n) = 0 or position('P0402' in n) = 0 then raise exception 'patch push failed'; end if;
  execute n;

  d := pg_get_functiondef('public.mq_sync_pull(uuid,bigint)'::regprocedure);
  n := replace(d, $a$'server_time', now());$a$, $a$'server_time', now(), 'status', maqad.space_status(p_space));$a$);
  if n = d then raise exception 'patch pull failed'; end if;
  execute n;

  d := pg_get_functiondef('public.mq_me()'::regprocedure);
  n := replace(d, $a$      'perms', to_jsonb(maqad.staff_perms(s))$a$, $a$      'perms', to_jsonb(maqad.staff_perms(s)),
      'status', maqad.space_status(sp.id)$a$);
  if n = d then raise exception 'patch me failed'; end if;
  execute n;
end $patch$;

-- ---------------------------------------------------------------------
-- دوال الوظيفة الإدارية (service_role فقط)
-- ---------------------------------------------------------------------
drop function if exists public.mq_admin_register(uuid, text, text, text, text, text, text, boolean);
create or replace function public.mq_admin_register(p_user uuid, p_code text, p_space_name text, p_owner_name text,
  p_username text, p_branch_name text, p_phone text default null, p_seed boolean default true,
  p_approved boolean default true, p_plan text default null, p_months int default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_space uuid; v_branch uuid; v_trial int; v_paid boolean;
begin
  v_trial := coalesce((maqad.setting('trial_days') #>> '{}')::int, 90);
  v_paid := p_plan is not null and p_plan <> 'trial' and coalesce(p_months, 0) > 0;
  insert into maqad.spaces(code, name, plan_id, sub_status, sub_ends_on, approved)
    values (lower(p_code), p_space_name,
      case when v_paid then p_plan else 'trial' end,
      case when v_paid then 'active' else 'trial' end,
      case when v_paid then (current_date + make_interval(months => p_months))::date else current_date + v_trial end,
      coalesce(p_approved, true))
    returning id into v_space;
  insert into maqad.branches(space_id, name, phone)
    values (v_space, coalesce(nullif(p_branch_name, ''), 'الفرع الرئيسي'), p_phone) returning id into v_branch;
  insert into maqad.roles(space_id, name, permissions) values
    (v_space, 'مدير فرع', array['sessions.manage','customers.manage','cafeteria.sell','inventory.manage','rooms.manage',
      'lockers.manage','memberships.sell','payments.collect','payments.refund','discounts.apply','billing.void',
      'expenses.manage','shifts.manage','reports.view']),
    (v_space, 'موظف استقبال', array['sessions.manage','customers.manage','cafeteria.sell','rooms.manage',
      'lockers.manage','memberships.sell','payments.collect','shifts.manage']);
  insert into maqad.staff(space_id, user_id, username, full_name, phone, is_owner)
    values (v_space, p_user, lower(p_username), p_owner_name, p_phone, true);
  if p_seed then perform maqad.seed_space(v_space, v_branch); end if;
  return v_space;
end $$;

create or replace function public.mq_admin_add_staff(p_space uuid, p_user uuid, p_username text, p_full_name text,
  p_role uuid, p_branches uuid[], p_phone text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; v_block text;
begin
  v_block := maqad.space_status(p_space)->>'block';
  if v_block is not null then raise exception '%', v_block; end if;
  perform maqad.check_limit(p_space, 'staff');
  if p_role is not null and not exists (select 1 from maqad.roles where id = p_role and space_id = p_space) then
    raise exception 'دور غير صالح';
  end if;
  insert into maqad.staff(space_id, user_id, username, full_name, phone, role_id, branch_ids)
    values (p_space, p_user, lower(p_username), p_full_name, p_phone, p_role, p_branches) returning id into v;
  return v;
end $$;

create or replace function public.mq_admin_reg_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(maqad.setting('registration'), '{"mode":"open"}'::jsonb);
$$;

create or replace function public.mq_admin_is_pa(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select maqad.is_pa(p_user);
$$;

create or replace function public.mq_admin_pa_staff(p_staff uuid)
returns table(user_id uuid, username text, space_id uuid, space_code text)
language sql stable security definer set search_path = '' as $$
  select s.user_id, s.username, s.space_id, sp.code from maqad.staff s join maqad.spaces sp on sp.id = s.space_id where s.id = p_staff;
$$;

create or replace function public.mq_admin_space_users(p_space uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select user_id from maqad.staff where space_id = p_space and user_id is not null;
$$;

create or replace function public.mq_admin_log(p_by uuid, p_action text, p_space uuid, p_data jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into maqad.platform_log(admin_user, action, space_id, data) values (p_by, p_action, p_space, p_data);
$$;

create or replace function public.mq_admin_delete_space(p_space uuid, p_by uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  select jsonb_build_object('code', code, 'name', name) into v from maqad.spaces where id = p_space;
  if v is null then raise exception 'المساحة غير موجودة'; end if;
  delete from maqad.invoice_lines where space_id = p_space;
  delete from maqad.payments where space_id = p_space;
  delete from maqad.stock_moves where space_id = p_space;
  delete from maqad.stock where space_id = p_space;
  delete from maqad.spaces where id = p_space;
  insert into maqad.platform_log(admin_user, action, space_id, data) values (p_by, 'space.delete', null, v);
end $$;

-- معلومات التسجيل للعامة (نوع التسجيل وجهة التواصل فقط)
create or replace function public.mq_reg_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('mode', coalesce(maqad.setting('registration')->>'mode', 'open'),
    'trial_days', maqad.setting('trial_days'), 'contact', maqad.setting('contact'));
$$;

-- ---------------------------------------------------------------------
-- لوحة مدير المنصة (authenticated + عضو في platform_admins)
-- ---------------------------------------------------------------------
create or replace function public.mq_pa_check() returns boolean
language sql stable security definer set search_path = '' as $$
  select maqad.is_pa(auth.uid());
$$;

create or replace function public.mq_pa_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform maqad.require_pa();
  with s as (
    select sp.id, sp.code, sp.name, sp.created_at, sp.plan_id, maqad.space_status(sp.id) st,
           (select count(*) from maqad.branches b where b.space_id = sp.id and not b.deleted) nb
      from maqad.spaces sp),
  x as (select s.*, s.st->>'state' state, (s.st->>'days_left')::int days_left, p.price_month, p.per_branch
          from s left join maqad.plans p on p.id = s.plan_id)
  select jsonb_build_object(
    'spaces', (select count(*) from x),
    'by_state', coalesce((select jsonb_object_agg(state, n) from (select state, count(*) n from x group by state) q), '{}'::jsonb),
    'by_plan', coalesce((select jsonb_object_agg(plan_id, n) from (select plan_id, count(*) n from x group by plan_id) q), '{}'::jsonb),
    'mrr', coalesce((select sum(price_month * case when per_branch then greatest(nb, 1) else 1 end) from x where state in ('active','grace')), 0),
    'potential_mrr', coalesce((select sum(price_month * case when per_branch then greatest(nb, 1) else 1 end) from x where state = 'trial'), 0),
    'collected_30', coalesce((select sum(amount) from maqad.subscription_payments where paid_at > now() - interval '30 days'), 0),
    'collected_month', coalesce((select sum(amount) from maqad.subscription_payments where paid_at >= date_trunc('month', now())), 0),
    'new_30', (select count(*) from x where created_at > now() - interval '30 days'),
    'active_7', (select count(distinct space_id) from maqad.sync_ops where applied_at > now() - interval '7 days'),
    'staff', (select count(*) from maqad.staff where active),
    'customers', (select count(*) from maqad.customers where not deleted),
    'sessions_today', (select count(*) from maqad.sessions where started_at >= date_trunc('day', now() at time zone 'Asia/Gaza') at time zone 'Asia/Gaza'),
    'attention', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name, 'state', state, 'days_left', days_left)
         order by case state when 'pending' then 0 when 'grace' then 1 else 2 end, days_left)
       from x where state in ('pending','grace') or (state in ('trial','active') and days_left <= 7)), '[]'::jsonb),
    'settings', (select jsonb_object_agg(key, value) from maqad.platform_settings),
    'plans', (select jsonb_agg(to_jsonb(p) order by p.sort) from maqad.plans p)
  ) into v;
  return v;
end $$;

create or replace function public.mq_pa_spaces() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform maqad.require_pa();
  return coalesce((select jsonb_agg(r order by (r->>'created_at') desc) from (
    select jsonb_build_object(
      'id', sp.id, 'code', sp.code, 'name', sp.name, 'created_at', sp.created_at,
      'plan_id', sp.plan_id, 'sub_status', sp.sub_status, 'sub_ends_on', sp.sub_ends_on, 'approved', sp.approved,
      'status', maqad.space_status(sp.id),
      'owner', (select jsonb_build_object('full_name', o.full_name, 'username', o.username, 'phone', o.phone, 'active', o.active)
                  from maqad.staff o where o.space_id = sp.id and o.is_owner order by o.created_at limit 1),
      'staff_n', (select count(*) from maqad.staff t where t.space_id = sp.id and t.active),
      'branches_n', (select count(*) from maqad.branches b where b.space_id = sp.id and not b.deleted),
      'customers_n', (select count(*) from maqad.customers c where c.space_id = sp.id and not c.deleted),
      'last_activity', (select max(o.applied_at) from maqad.sync_ops o where o.space_id = sp.id),
      'ops_7', (select count(*) from maqad.sync_ops o where o.space_id = sp.id and o.applied_at > now() - interval '7 days'),
      'is_mine', exists (select 1 from maqad.staff m where m.space_id = sp.id and m.user_id = auth.uid())
    ) r from maqad.spaces sp) q), '[]'::jsonb);
end $$;

create or replace function public.mq_pa_space(p_space uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform maqad.require_pa();
  select jsonb_build_object(
    'space', to_jsonb(sp) - 'settings' - 'modules' - 'rv',
    'status', maqad.space_status(sp.id),
    'note', (select n.note from maqad.space_notes n where n.space_id = sp.id),
    'staff', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'username', s.username, 'full_name', s.full_name, 'phone', s.phone, 'is_owner', s.is_owner,
        'active', s.active, 'role', r.name, 'created_at', s.created_at, 'last_sign_in_at', u.last_sign_in_at,
        'is_pa', maqad.is_pa(s.user_id), 'is_me', s.user_id = auth.uid())
        order by s.is_owner desc, s.created_at)
      from maqad.staff s left join maqad.roles r on r.id = s.role_id left join auth.users u on u.id = s.user_id
      where s.space_id = sp.id), '[]'::jsonb),
    'branches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'seats', b.seats, 'deleted', b.deleted) order by b.created_at)
      from maqad.branches b where b.space_id = sp.id), '[]'::jsonb),
    'usage', jsonb_build_object(
      'customers', (select count(*) from maqad.customers c where c.space_id = sp.id and not c.deleted),
      'sessions_30', (select count(*) from maqad.sessions x where x.space_id = sp.id and x.started_at > now() - interval '30 days' and x.status <> 'void'),
      'revenue_30', coalesce((select sum(case when p.kind = 'refund' then -p.amount else p.amount end) from maqad.payments p
          where p.space_id = sp.id and not p.voided and p.kind in ('payment','refund') and p.method <> 'wallet'
            and p.created_at > now() - interval '30 days'), 0),
      'ops_7', (select count(*) from maqad.sync_ops o where o.space_id = sp.id and o.applied_at > now() - interval '7 days'),
      'last_activity', (select max(o.applied_at) from maqad.sync_ops o where o.space_id = sp.id),
      'devices', (select count(distinct o.device_id) from maqad.sync_ops o where o.space_id = sp.id and o.applied_at > now() - interval '30 days')),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.paid_at desc) from maqad.subscription_payments p where p.space_id = sp.id), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(jsonb_build_object('at', l.created_at, 'action', l.action, 'data', l.data) order by l.created_at desc)
      from (select * from maqad.platform_log l where l.space_id = sp.id order by l.created_at desc limit 30) l), '[]'::jsonb)
  ) into v from maqad.spaces sp where sp.id = p_space;
  if v is null then raise exception 'المساحة غير موجودة'; end if;
  return v;
end $$;

create or replace function public.mq_pa_space_update(p_space uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; p jsonb := coalesce(p_patch, '{}'::jsonb);
begin
  perform maqad.require_pa();
  select to_jsonb(sp) into v_old from maqad.spaces sp where sp.id = p_space;
  if v_old is null then raise exception 'المساحة غير موجودة'; end if;
  if p ? 'plan_id' and not exists (select 1 from maqad.plans where id = p->>'plan_id') then raise exception 'خطة غير معروفة'; end if;
  if p ? 'sub_status' and (p->>'sub_status') not in ('trial','active','suspended') then raise exception 'حالة غير صالحة'; end if;
  if p ? 'name' and coalesce(trim(p->>'name'), '') = '' then raise exception 'اسم المساحة مطلوب'; end if;
  update maqad.spaces set
    name = case when p ? 'name' then trim(p->>'name') else name end,
    plan_id = case when p ? 'plan_id' then p->>'plan_id' else plan_id end,
    sub_status = case when p ? 'sub_status' then p->>'sub_status' else sub_status end,
    sub_ends_on = case when p ? 'sub_ends_on' then (p->>'sub_ends_on')::date else sub_ends_on end,
    approved = case when p ? 'approved' then (p->>'approved')::boolean else approved end,
    max_branches = case when p ? 'max_branches' then nullif(p->>'max_branches', '')::int else max_branches end,
    max_staff = case when p ? 'max_staff' then nullif(p->>'max_staff', '')::int else max_staff end
  where id = p_space;
  if p ? 'note' then
    insert into maqad.space_notes(space_id, note, updated_at) values (p_space, p->>'note', now())
    on conflict (space_id) do update set note = excluded.note, updated_at = now();
  end if;
  perform maqad.pa_log('space.update', p_space, jsonb_build_object('patch', p - 'note',
    'before', (select jsonb_object_agg(k, v_old->k) from jsonb_object_keys(p - 'note') k)));
  return maqad.space_status(p_space);
end $$;

create or replace function public.mq_pa_add_payment(p_space uuid, p_plan text, p_months int, p_amount numeric,
  p_method text default null, p_reference text default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_prev date; v_new date; v_plan text; v_id uuid;
begin
  perform maqad.require_pa();
  select sub_ends_on, plan_id into v_prev, v_plan from maqad.spaces where id = p_space for update;
  if v_prev is null then raise exception 'المساحة غير موجودة'; end if;
  v_plan := coalesce(nullif(p_plan, ''), v_plan);
  if v_plan = 'trial' or not exists (select 1 from maqad.plans where id = v_plan) then raise exception 'اختر خطة مدفوعة'; end if;
  if coalesce(p_months, 0) < 1 or p_months > 60 then raise exception 'عدد الأشهر من 1 إلى 60'; end if;
  if coalesce(p_amount, -1) < 0 then raise exception 'المبلغ غير صالح'; end if;
  v_new := (greatest(v_prev, current_date) + make_interval(months => p_months))::date;
  update maqad.spaces set plan_id = v_plan, sub_status = 'active', approved = true, sub_ends_on = v_new where id = p_space;
  insert into maqad.subscription_payments(space_id, plan_id, amount, months, method, reference, note, prev_ends_on, new_ends_on, created_by)
    values (p_space, v_plan, p_amount, p_months, nullif(p_method, ''), nullif(p_reference, ''), nullif(p_note, ''), v_prev, v_new, auth.uid())
    returning id into v_id;
  perform maqad.pa_log('payment.add', p_space, jsonb_build_object('plan', v_plan, 'months', p_months, 'amount', p_amount, 'method', p_method, 'new_ends_on', v_new));
  return jsonb_build_object('id', v_id, 'new_ends_on', v_new);
end $$;

create or replace function public.mq_pa_delete_payment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v maqad.subscription_payments;
begin
  perform maqad.require_pa();
  delete from maqad.subscription_payments where id = p_id returning * into v;
  if v.id is null then raise exception 'الدفعة غير موجودة'; end if;
  perform maqad.pa_log('payment.delete', v.space_id, to_jsonb(v));
end $$;

create or replace function public.mq_pa_accounts(p_q text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(lower(trim(coalesce(p_q, ''))), '');
begin
  perform maqad.require_pa();
  return coalesce((select jsonb_agg(r) from (
    select jsonb_build_object('id', s.id, 'username', s.username, 'full_name', s.full_name, 'phone', s.phone,
      'is_owner', s.is_owner, 'active', s.active, 'role', r.name, 'created_at', s.created_at,
      'last_sign_in_at', u.last_sign_in_at, 'space_id', sp.id, 'space_code', sp.code, 'space_name', sp.name,
      'is_pa', maqad.is_pa(s.user_id), 'is_me', s.user_id = auth.uid()) r
    from maqad.staff s join maqad.spaces sp on sp.id = s.space_id
      left join maqad.roles r on r.id = s.role_id left join auth.users u on u.id = s.user_id
    where q is null or lower(s.username) like '%' || q || '%' or lower(s.full_name) like '%' || q || '%'
       or lower(sp.code) like '%' || q || '%' or lower(sp.name) like '%' || q || '%' or coalesce(s.phone, '') like '%' || q || '%'
    order by u.last_sign_in_at desc nulls last, s.created_at desc
    limit 500) q), '[]'::jsonb);
end $$;

create or replace function public.mq_pa_staff_active(p_staff uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v maqad.staff;
begin
  perform maqad.require_pa();
  select * into v from maqad.staff where id = p_staff;
  if v.id is null then raise exception 'الحساب غير موجود'; end if;
  if v.user_id = auth.uid() and not p_active then raise exception 'لا يمكنك تعطيل حسابك'; end if;
  update maqad.staff set active = p_active where id = p_staff;
  perform maqad.pa_log(case when p_active then 'staff.enable' else 'staff.disable' end, v.space_id,
    jsonb_build_object('staff', v.username, 'full_name', v.full_name));
end $$;

create or replace function public.mq_pa_settings_save(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform maqad.require_pa();
  if p_key not in ('registration','trial_days','grace_days','contact') then raise exception 'إعداد غير معروف'; end if;
  if p_key = 'registration' then
    if coalesce(p_value->>'mode', '') not in ('open','code','approval','closed') then raise exception 'نوع تسجيل غير صالح'; end if;
    if p_value->>'mode' = 'code' and length(coalesce(trim(p_value->>'code'), '')) < 4 then raise exception 'رمز التسجيل 4 أحرف على الأقل'; end if;
  end if;
  if p_key in ('trial_days','grace_days') and (jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::int not between 0 and 365) then
    raise exception 'رقم أيام غير صالح';
  end if;
  insert into maqad.platform_settings(key, value, updated_at) values (p_key, p_value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  perform maqad.pa_log('settings.' || p_key, null, case when p_key = 'registration' then p_value - 'code' else p_value end);
end $$;

create or replace function public.mq_pa_plan_save(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform maqad.require_pa();
  if coalesce(p->>'id', '') !~ '^[a-z0-9_-]{2,20}$' then raise exception 'معرّف الخطة: أحرف إنجليزية صغيرة وأرقام'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'اسم الخطة مطلوب'; end if;
  insert into maqad.plans(id, name, price_month, price_year, per_branch, max_branches, max_staff, sort, active, note)
  values (p->>'id', trim(p->>'name'), coalesce((p->>'price_month')::numeric, 0), nullif(p->>'price_year', '')::numeric,
    coalesce((p->>'per_branch')::boolean, false), nullif(p->>'max_branches', '')::int, nullif(p->>'max_staff', '')::int,
    coalesce((p->>'sort')::int, 0), coalesce((p->>'active')::boolean, true), nullif(p->>'note', ''))
  on conflict (id) do update set name = excluded.name, price_month = excluded.price_month, price_year = excluded.price_year,
    per_branch = excluded.per_branch, max_branches = excluded.max_branches, max_staff = excluded.max_staff,
    sort = excluded.sort, active = excluded.active, note = excluded.note;
  perform maqad.pa_log('plan.save', null, p);
end $$;

create or replace function public.mq_pa_log(p_limit int default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform maqad.require_pa();
  return coalesce((select jsonb_agg(jsonb_build_object('at', l.created_at, 'action', l.action, 'data', l.data,
      'space_code', sp.code, 'space_name', sp.name,
      'by', (select s.full_name from maqad.staff s where s.user_id = l.admin_user limit 1)) order by l.created_at desc)
    from (select * from maqad.platform_log order by created_at desc limit least(greatest(p_limit, 1), 1000)) l
    left join maqad.spaces sp on sp.id = l.space_id), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- الصلاحيات على الدوال
-- ---------------------------------------------------------------------
revoke all on all functions in schema maqad from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'mq_admin_register(uuid,text,text,text,text,text,text,boolean,boolean,text,integer)',
    'mq_admin_add_staff(uuid,uuid,text,text,uuid,uuid[],text)',
    'mq_admin_reg_settings()', 'mq_admin_is_pa(uuid)', 'mq_admin_pa_staff(uuid)', 'mq_admin_space_users(uuid)',
    'mq_admin_log(uuid,text,uuid,jsonb)', 'mq_admin_delete_space(uuid,uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array[
    'mq_pa_check()', 'mq_pa_overview()', 'mq_pa_spaces()', 'mq_pa_space(uuid)', 'mq_pa_space_update(uuid,jsonb)',
    'mq_pa_add_payment(uuid,text,integer,numeric,text,text,text)', 'mq_pa_delete_payment(uuid)',
    'mq_pa_accounts(text)', 'mq_pa_staff_active(uuid,boolean)', 'mq_pa_settings_save(text,jsonb)',
    'mq_pa_plan_save(jsonb)', 'mq_pa_log(integer)', 'mq_me()', 'mq_sync_push(uuid,text,jsonb)', 'mq_sync_pull(uuid,bigint)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke execute on function public.mq_reg_info() from public;
  grant execute on function public.mq_reg_info() to anon, authenticated;
end $$;
