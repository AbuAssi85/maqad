-- =====================================================================
-- مقعد | Maqad — 002: الصلاحيات، المزامنة، التقارير، الدوال الإدارية
-- (مستخرج من قاعدة البيانات كما هو مطبّق فعليًا)
-- =====================================================================

CREATE OR REPLACE FUNCTION maqad.all_perms()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select array['sessions.manage','customers.manage','cafeteria.sell','inventory.manage','rooms.manage',
   'lockers.manage','memberships.sell','payments.collect','payments.refund','discounts.apply',
   'billing.void','billing.edit_closed','expenses.manage','shifts.manage','reports.view',
   'settings.manage','staff.manage']::text[]
$function$
;

CREATE OR REPLACE FUNCTION maqad.apply_op(p_space uuid, p_staff maqad.staff, p_perms text[], p_modules jsonb, p_tbl text, p_row jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid; v_row jsonb := p_row; v_ex jsonb; v_need text; v_mod text; v_kind text; v_status text;
  v_inv jsonb; v_cols text[]; v_list text; v_set text;
begin
  v_id := (v_row->>'id')::uuid;
  if v_id is null then raise exception 'معرّف السجل مفقود'; end if;
  if p_tbl is null or p_tbl not in ('spaces','branches','roles','staff','customers','rate_plans','membership_plans',
      'memberships','invoices','invoice_lines','sessions','rooms','room_bookings','lockers','locker_rentals',
      'products','stock_moves','payments','discounts','expenses','shifts') then
    raise exception 'جدول غير مسموح: %', p_tbl;
  end if;

  execute format('select to_jsonb(t) from maqad.%I t where t.id = $1', p_tbl) into v_ex using v_id;

  if p_tbl = 'spaces' then
    if v_id <> p_space or v_ex is null then raise exception 'غير مسموح'; end if;
  else
    if v_ex is not null and (v_ex->>'space_id')::uuid <> p_space then raise exception 'غير مسموح'; end if;
    v_row := v_row || jsonb_build_object('space_id', p_space);
  end if;
  if p_tbl = 'staff' and v_ex is null then
    raise exception 'إضافة الموظفين تتم من شاشة الموظفين';
  end if;

  if v_ex is null then
    v_row := v_row || jsonb_build_object('created_by', p_staff.id);
  else
    v_row := v_row - 'created_by' - 'created_at';
  end if;

  v_kind := coalesce(v_row->>'kind', v_ex->>'kind');
  v_status := coalesce(v_row->>'status', v_ex->>'status');

  v_need := case p_tbl
    when 'customers' then 'customers.manage'
    when 'sessions' then case when v_status = 'void' then 'billing.void' else 'sessions.manage' end
    when 'invoices' then case when v_status = 'void' then 'billing.void' else '*sell' end
    when 'invoice_lines' then case v_kind
        when 'session' then 'sessions.manage'
        when 'product' then 'cafeteria.sell'
        when 'service' then 'cafeteria.sell'
        when 'room' then 'rooms.manage'
        when 'locker' then 'lockers.manage'
        when 'membership' then 'memberships.sell'
        when 'discount' then case when nullif(coalesce(v_row->>'ref_id', v_ex->>'ref_id'), '') is null
                                  then 'discounts.apply' else '*sell' end
        else 'payments.collect' end
    when 'payments' then case when v_kind in ('refund','withdraw') or coalesce((v_row->>'voided')::boolean, false)
                              then 'payments.refund' else 'payments.collect' end
    when 'memberships' then 'memberships.sell'
    when 'room_bookings' then 'rooms.manage'
    when 'locker_rentals' then 'lockers.manage'
    when 'products' then 'inventory.manage'
    when 'stock_moves' then 'inventory.manage'
    when 'expenses' then 'expenses.manage'
    when 'shifts' then 'shifts.manage'
    when 'roles' then 'staff.manage'
    when 'staff' then 'staff.manage'
    else 'settings.manage' end;

  if v_need = '*sell' then
    if not (p_perms && array['sessions.manage','cafeteria.sell','rooms.manage','lockers.manage','memberships.sell','payments.collect']::text[]) then
      raise exception 'ليس لديك صلاحية لهذه العملية' using errcode = '42501';
    end if;
  elsif not (v_need = any(p_perms)) then
    raise exception 'ليس لديك صلاحية: %', v_need using errcode = '42501';
  end if;

  v_mod := case p_tbl
    when 'sessions' then 'sessions' when 'rate_plans' then 'sessions'
    when 'products' then 'cafeteria' when 'stock_moves' then 'cafeteria'
    when 'rooms' then 'rooms' when 'room_bookings' then 'rooms'
    when 'lockers' then 'lockers' when 'locker_rentals' then 'lockers'
    when 'memberships' then 'memberships' when 'membership_plans' then 'memberships'
    when 'expenses' then 'expenses' when 'shifts' then 'shifts'
    when 'invoice_lines' then case v_kind when 'session' then 'sessions' when 'product' then 'cafeteria'
        when 'room' then 'rooms' when 'locker' then 'lockers' when 'membership' then 'memberships' else null end
    else null end;
  if v_mod is not null and v_ex is null and coalesce((p_modules->>v_mod)::boolean, true) = false then
    raise exception 'هذه الوحدة غير مفعّلة في المساحة: %', v_mod;
  end if;

  if p_staff.branch_ids is not null and cardinality(p_staff.branch_ids) > 0
     and nullif(v_row->>'branch_id', '') is not null
     and not ((v_row->>'branch_id')::uuid = any(p_staff.branch_ids)) then
    raise exception 'هذا الفرع غير مسموح لك';
  end if;

  if p_tbl = 'invoice_lines' then
    select to_jsonb(i) into v_inv from maqad.invoices i
     where i.id = coalesce((v_row->>'invoice_id')::uuid, (v_ex->>'invoice_id')::uuid) and i.space_id = p_space;
    if v_inv is null then raise exception 'الفاتورة غير موجودة'; end if;
    if v_inv->>'status' <> 'open' and not ('billing.edit_closed' = any(p_perms)) then
      raise exception 'الفاتورة مغلقة، لا يمكن تعديل بنودها';
    end if;
  end if;
  if p_tbl = 'invoices' and v_ex is not null and v_ex->>'status' <> 'open' and v_status = 'open'
     and not ('billing.edit_closed' = any(p_perms)) then
    raise exception 'لا يمكن إعادة فتح فاتورة مغلقة';
  end if;
  if p_tbl = 'staff' then
    if coalesce((v_ex->>'is_owner')::boolean, false) and v_id <> p_staff.id then
      raise exception 'لا يمكن تعديل حساب المالك';
    end if;
    if v_id = p_staff.id and coalesce((v_row->>'active')::boolean, true) = false then
      raise exception 'لا يمكنك تعطيل حسابك';
    end if;
  end if;

  select array_agg(a.attname::text order by a.attnum) into v_cols
    from pg_catalog.pg_attribute a
   where a.attrelid = format('maqad.%I', p_tbl)::regclass and a.attnum > 0 and not a.attisdropped
     and v_row ? a.attname::text
     and a.attname::text not in ('rv','updated_at')
     and not (p_tbl = 'invoices' and a.attname::text in ('subtotal','discount','total','paid'))
     and not (p_tbl = 'staff' and a.attname::text in ('user_id','is_owner','username','space_id'))
     and not (p_tbl = 'spaces' and a.attname::text in ('code','created_at'));

  if v_ex is null then
    v_list := (select string_agg(format('%I', x), ',') from unnest(v_cols) x);
    execute format('insert into maqad.%1$I (%2$s) select %2$s from jsonb_populate_record(null::maqad.%1$I, $1)', p_tbl, v_list)
      using v_row;
  else
    v_set := (select string_agg(format('%1$I = r.%1$I', x), ', ') from unnest(v_cols) x
               where x not in ('id','space_id','created_by','created_at'));
    if v_set is not null then
      execute format('update maqad.%1$I t set %2$s from jsonb_populate_record(null::maqad.%1$I, $1) r where t.id = $2', p_tbl, v_set)
        using v_row, v_id;
    end if;
  end if;

  insert into maqad.audit_log(space_id, staff_id, action, entity, entity_id, data)
  values (p_space, p_staff.id, case when v_ex is null then 'insert' else 'update' end, p_tbl, v_id, v_row);
end $function$
;

CREATE OR REPLACE FUNCTION maqad.get_staff(p_space uuid)
 RETURNS maqad.staff
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v maqad.staff;
begin
  select s.* into v from maqad.staff s
   where s.space_id = p_space and s.user_id = auth.uid() and s.active;
  if v.id is null then
    raise exception 'غير مصرح لك بالوصول لهذه المساحة' using errcode = '42501';
  end if;
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION maqad.seed_space(p_space uuid, p_branch uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  insert into maqad.rate_plans(space_id, name, hourly_rate, first_hour_rate, rounding_minutes, grace_minutes, min_charge, daily_cap, is_default, sort) values
    (p_space, 'بالساعة', 4, null, 15, 5, 2, 20, true, 1),
    (p_space, 'طلاب (مخفّض)', 3, null, 15, 5, 2, 15, false, 2);
  insert into maqad.membership_plans(space_id, name, kind, price, duration_days, hours_quota, visits_quota, window_start, window_end, sort) values
    (p_space, 'اشتراك شهري مفتوح', 'period', 250, 30, null, null, null, null, 1),
    (p_space, 'باقة 30 ساعة', 'hours', 90, 60, 30, null, null, null, 2),
    (p_space, 'باقة 10 أيام', 'visits', 150, 45, null, 10, null, null, 3),
    (p_space, 'اشتراك مسائي', 'period', 150, 30, null, null, '16:00', '23:00', 4);
  insert into maqad.products(space_id, name, category, price, cost, track_stock, low_stock, sort) values
    (p_space, 'قهوة عربية', 'مشروبات ساخنة', 5, 2, false, 0, 1),
    (p_space, 'نسكافيه', 'مشروبات ساخنة', 5, 2, false, 0, 2),
    (p_space, 'شاي', 'مشروبات ساخنة', 3, 1, false, 0, 3),
    (p_space, 'مياه صغيرة', 'مشروبات باردة', 2, 1, true, 10, 4),
    (p_space, 'عصير', 'مشروبات باردة', 4, 2.5, true, 10, 5),
    (p_space, 'بسكويت', 'سناكس', 3, 2, true, 10, 6),
    (p_space, 'شحن جوال', 'خدمات', 2, 0, false, 0, 7),
    (p_space, 'شحن لابتوب', 'خدمات', 4, 0, false, 0, 8),
    (p_space, 'طباعة صفحة', 'خدمات', 0.5, 0.2, false, 0, 9);
  insert into maqad.rooms(space_id, branch_id, name, capacity, hourly_rate, sort) values
    (p_space, p_branch, 'قاعة الاجتماعات', 8, 20, 1),
    (p_space, p_branch, 'غرفة الدراسة الجماعية', 6, 15, 2);
  insert into maqad.lockers(space_id, branch_id, code, monthly_rate)
    select p_space, p_branch, 'L-' || lpad(g::text, 2, '0'), 30 from generate_series(1, 12) g;
  insert into maqad.discounts(space_id, name, code, type, value, scope, auto, window_start, window_end) values
    (p_space, 'أول زيارة', null, 'percent', 20, 'sessions', 'first_visit', null, null),
    (p_space, 'الصباح الباكر', null, 'percent', 15, 'sessions', 'time_window', '08:00', '11:00'),
    (p_space, 'كود الامتحانات', 'EXAM10', 'percent', 10, 'all', null, null, null);
end $function$
;

CREATE OR REPLACE FUNCTION maqad.staff_perms(p maqad.staff)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when p.is_owner then maqad.all_perms()
    else coalesce((select r.permissions from maqad.roles r where r.id = p.role_id and not r.deleted), '{}'::text[]) end
$function$
;

CREATE OR REPLACE FUNCTION public.mq_admin_add_staff(p_space uuid, p_user uuid, p_username text, p_full_name text, p_role uuid, p_branches uuid[], p_phone text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid;
begin
  if p_role is not null and not exists (select 1 from maqad.roles where id = p_role and space_id = p_space) then
    raise exception 'دور غير صالح';
  end if;
  insert into maqad.staff(space_id, user_id, username, full_name, phone, role_id, branch_ids)
    values (p_space, p_user, lower(p_username), p_full_name, p_phone, p_role, p_branches) returning id into v;
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.mq_admin_can(p_user uuid, p_space uuid, p_perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from maqad.staff s left join maqad.roles r on r.id = s.role_id and not r.deleted
    where s.space_id = p_space and s.user_id = p_user and s.active
      and (s.is_owner or p_perm = any(coalesce(r.permissions, '{}'::text[]))));
$function$
;

CREATE OR REPLACE FUNCTION public.mq_admin_code_taken(p_code text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from maqad.spaces where code = lower(p_code));
$function$
;

CREATE OR REPLACE FUNCTION public.mq_admin_register(p_user uuid, p_code text, p_space_name text, p_owner_name text, p_username text, p_branch_name text, p_phone text DEFAULT NULL::text, p_seed boolean DEFAULT true)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_space uuid; v_branch uuid;
begin
  insert into maqad.spaces(code, name) values (lower(p_code), p_space_name) returning id into v_space;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.mq_admin_space_code(p_space uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select code from maqad.spaces where id = p_space;
$function$
;

CREATE OR REPLACE FUNCTION public.mq_admin_staff_user(p_space uuid, p_staff uuid)
 RETURNS TABLE(user_id uuid, is_owner boolean, username text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.user_id, s.is_owner, s.username from maqad.staff s where s.id = p_staff and s.space_id = p_space;
$function$
;

CREATE OR REPLACE FUNCTION public.mq_audit(p_space uuid, p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_staff maqad.staff;
begin
  v_staff := maqad.get_staff(p_space);
  if not ('reports.view' = any(maqad.staff_perms(v_staff))) then
    raise exception 'ليس لديك صلاحية' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
      select a.created_at, a.action, a.entity, a.entity_id, st.full_name as staff, a.data
        from maqad.audit_log a left join maqad.staff st on st.id = a.staff_id
       where a.space_id = p_space order by a.created_at desc limit least(greatest(p_limit, 1), 1000)) x), '[]'::jsonb);
end $function$
;

CREATE OR REPLACE FUNCTION public.mq_me()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'staff', to_jsonb(s) - 'user_id',
      'space', to_jsonb(sp),
      'perms', to_jsonb(maqad.staff_perms(s))
    )), '[]'::jsonb)
  from maqad.staff s join maqad.spaces sp on sp.id = s.space_id
  where s.user_id = auth.uid() and s.active;
$function$
;

CREATE OR REPLACE FUNCTION public.mq_report(p_space uuid, p_branch uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_staff maqad.staff; v_tz text; v_r jsonb;
begin
  v_staff := maqad.get_staff(p_space);
  if not ('reports.view' = any(maqad.staff_perms(v_staff))) then
    raise exception 'ليس لديك صلاحية عرض التقارير' using errcode = '42501';
  end if;
  select timezone into v_tz from maqad.spaces where id = p_space;
  with
  inv as (select i.* from maqad.invoices i where i.space_id = p_space and i.status = 'closed'
          and i.closed_at >= p_from and i.closed_at < p_to and (p_branch is null or i.branch_id = p_branch)),
  lin as (select l.* from maqad.invoice_lines l join inv on inv.id = l.invoice_id where not l.deleted),
  pay as (select p.*, case when p.kind in ('refund','withdraw') then -p.amount else p.amount end as net
          from maqad.payments p where p.space_id = p_space and not p.voided
          and p.created_at >= p_from and p.created_at < p_to and (p_branch is null or p.branch_id = p_branch)),
  ex as (select e.* from maqad.expenses e where e.space_id = p_space and not e.deleted
          and e.spent_at >= p_from and e.spent_at < p_to and (p_branch is null or e.branch_id = p_branch)),
  ses as (select s.* from maqad.sessions s where s.space_id = p_space and s.status = 'closed'
          and s.ended_at >= p_from and s.ended_at < p_to and (p_branch is null or s.branch_id = p_branch))
  select jsonb_build_object(
    'revenue', coalesce((select sum(total) from inv), 0),
    'discounts', coalesce((select sum(discount) from inv), 0),
    'invoices', (select count(*) from inv),
    'unpaid', coalesce((select sum(total - paid) from inv where total > paid), 0),
    'by_kind', coalesce((select jsonb_object_agg(kind, amt) from (select kind, sum(amount) amt from lin group by kind) x), '{}'::jsonb),
    'by_method', coalesce((select jsonb_object_agg(method, amt) from (select method, sum(net) amt from pay where method <> 'wallet' group by method) x), '{}'::jsonb),
    'collected', coalesce((select sum(net) from pay where method <> 'wallet'), 0),
    'wallet_used', coalesce((select sum(amount) from pay where method = 'wallet' and kind = 'payment'), 0),
    'topups', coalesce((select sum(amount) from pay where kind = 'topup'), 0),
    'expenses', coalesce((select sum(amount) from ex), 0),
    'expenses_by_cat', coalesce((select jsonb_object_agg(category, amt) from (select category, sum(amount) amt from ex group by category) x), '{}'::jsonb),
    'cogs', coalesce((select sum(l.qty * p.cost) from lin l join maqad.products p on p.id = l.product_id where l.kind in ('product','service')), 0),
    'sessions', (select count(*) from ses),
    'minutes', coalesce((select sum(billed_minutes) from ses), 0),
    'visitors', (select count(distinct coalesce(customer_id::text, guest_name)) from ses),
    'new_customers', (select count(*) from maqad.customers c where c.space_id = p_space and not c.deleted and c.created_at >= p_from and c.created_at < p_to),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'revenue', s, 'count', n) order by d) from
        (select (closed_at at time zone v_tz)::date d, sum(total) s, count(*) n from inv group by 1) x), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('hour', h, 'count', n) order by h) from
        (select extract(hour from started_at at time zone v_tz)::int h, count(*) n from ses group by 1) x), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(to_jsonb(x) order by x.amount desc) from
        (select description as name, sum(qty) qty, sum(amount) amount from lin where kind in ('product','service')
          group by description order by sum(amount) desc limit 10) x), '[]'::jsonb),
    'branches', coalesce((select jsonb_agg(to_jsonb(x)) from (select b.id, b.name, coalesce(sum(inv.total),0) revenue, count(inv.id) invoices
        from maqad.branches b left join inv on inv.branch_id = b.id where b.space_id = p_space and not b.deleted group by b.id, b.name) x), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(to_jsonb(x)) from (select st.full_name as name, sum(pay.net) collected, count(*) n
        from pay join maqad.staff st on st.id = pay.created_by where pay.method <> 'wallet' group by st.full_name) x), '[]'::jsonb),
    'debt_total', coalesce((select sum(i.total - i.paid) from maqad.invoices i where i.space_id = p_space and i.status = 'closed'
        and i.total > i.paid and (p_branch is null or i.branch_id = p_branch)), 0),
    'debtors', (select count(distinct i.customer_id) from maqad.invoices i where i.space_id = p_space and i.status = 'closed'
        and i.total > i.paid and (p_branch is null or i.branch_id = p_branch))
  ) into v_r;
  return v_r;
end $function$
;

CREATE OR REPLACE FUNCTION public.mq_sync_pull(p_space uuid, p_since bigint DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_staff maqad.staff; v_br uuid[];
  v_cut timestamptz := now() - interval '45 days';
  v_out jsonb := '{}'::jsonb;
  v_since bigint := coalesce(p_since, 0);
  v_max bigint := coalesce(p_since, 0);
  v_t text; v_where text; v_rows jsonb; v_m bigint;
begin
  v_staff := maqad.get_staff(p_space);
  if v_staff.branch_ids is not null and cardinality(v_staff.branch_ids) > 0 then v_br := v_staff.branch_ids; end if;

  foreach v_t in array array['spaces','branches','roles','staff','customers','rate_plans','membership_plans',
     'memberships','rooms','lockers','locker_rentals','products','stock','discounts','shifts',
     'invoices','invoice_lines','payments','sessions','room_bookings','expenses','stock_moves'] loop
    v_where := case when v_t = 'spaces' then 't.id = $1' else 't.space_id = $1' end || ' and t.rv > $2';
    if v_t in ('rooms','lockers','locker_rentals','stock','shifts','invoices','payments','sessions','room_bookings','expenses','stock_moves') then
      v_where := v_where || ' and ($3 is null or t.branch_id = any($3))';
    elsif v_t = 'memberships' then
      v_where := v_where || ' and ($3 is null or t.branch_id is null or t.branch_id = any($3))';
    elsif v_t = 'invoice_lines' then
      v_where := v_where || ' and ($3 is null or exists (select 1 from maqad.invoices i where i.id = t.invoice_id and i.branch_id = any($3)))';
    end if;
    if v_since = 0 then
      v_where := v_where || case v_t
        when 'invoices' then ' and (t.created_at > $4 or t.status = ''open'' or t.total > t.paid)'
        when 'invoice_lines' then ' and exists (select 1 from maqad.invoices i where i.id = t.invoice_id and (i.created_at > $4 or i.status = ''open'' or i.total > i.paid))'
        when 'payments' then ' and (t.created_at > $4 or t.kind in (''topup'',''withdraw'') or t.method = ''wallet'' or exists (select 1 from maqad.invoices i where i.id = t.invoice_id and (i.status = ''open'' or i.total > i.paid)))'
        when 'sessions' then ' and (t.created_at > $4 or t.status in (''active'',''paused'') or (t.membership_id is not null and exists (select 1 from maqad.memberships m where m.id = t.membership_id and m.ends_on >= current_date)))'
        when 'room_bookings' then ' and t.ends_at > $4'
        when 'expenses' then ' and t.spent_at > $4'
        when 'shifts' then ' and (t.opened_at > $4 or t.status = ''open'')'
        when 'stock_moves' then ' and t.created_at > $4'
        when 'locker_rentals' then ' and (t.status = ''active'' or t.ends_on > ($4)::date)'
        else '' end;
    end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(t) - ''user_id''), ''[]''::jsonb), coalesce(max(t.rv), 0) from maqad.%I t where %s', v_t, v_where)
      into v_rows, v_m using p_space, v_since, v_br, v_cut;
    v_out := v_out || jsonb_build_object(v_t, v_rows);
    v_max := greatest(v_max, v_m);
  end loop;
  return jsonb_build_object('cursor', v_max, 'tables', v_out, 'server_time', now());
end $function$
;

CREATE OR REPLACE FUNCTION public.mq_sync_push(p_space uuid, p_device text, p_ops jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_staff maqad.staff; v_perms text[]; v_modules jsonb;
  v_op jsonb; v_res jsonb := '[]'::jsonb; v_opid uuid;
begin
  v_staff := maqad.get_staff(p_space);
  v_perms := maqad.staff_perms(v_staff);
  select modules into v_modules from maqad.spaces where id = p_space;
  for v_op in select * from jsonb_array_elements(coalesce(p_ops, '[]'::jsonb)) loop
    v_opid := (v_op->>'op_id')::uuid;
    if exists (select 1 from maqad.sync_ops where op_id = v_opid) then
      v_res := v_res || jsonb_build_array(jsonb_build_object('op_id', v_opid, 'ok', true, 'dup', true));
      continue;
    end if;
    begin
      perform maqad.apply_op(p_space, v_staff, v_perms, v_modules, v_op->>'table', v_op->'row');
      insert into maqad.sync_ops(op_id, space_id, staff_id, device_id, tbl, row_id)
      values (v_opid, p_space, v_staff.id, p_device, v_op->>'table', (v_op->'row'->>'id')::uuid);
      v_res := v_res || jsonb_build_array(jsonb_build_object('op_id', v_opid, 'ok', true));
    exception when others then
      v_res := v_res || jsonb_build_array(jsonb_build_object('op_id', v_opid, 'ok', false, 'error', sqlerrm, 'code', sqlstate));
    end;
  end loop;
  return v_res;
end $function$
;

-- ---------- الصلاحيات على الدوال ----------
revoke all on all functions in schema maqad from public, anon, authenticated;
revoke execute on function public.mq_me() from public, anon;
revoke execute on function public.mq_sync_push(uuid, text, jsonb) from public, anon;
revoke execute on function public.mq_sync_pull(uuid, bigint) from public, anon;
revoke execute on function public.mq_report(uuid, uuid, timestamptz, timestamptz) from public, anon;
revoke execute on function public.mq_audit(uuid, int) from public, anon;
grant execute on function public.mq_me() to authenticated;
grant execute on function public.mq_sync_push(uuid, text, jsonb) to authenticated;
grant execute on function public.mq_sync_pull(uuid, bigint) to authenticated;
grant execute on function public.mq_report(uuid, uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.mq_audit(uuid, int) to authenticated;
revoke execute on function public.mq_admin_code_taken(text) from public, anon, authenticated;
revoke execute on function public.mq_admin_register(uuid, text, text, text, text, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.mq_admin_can(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.mq_admin_space_code(uuid) from public, anon, authenticated;
revoke execute on function public.mq_admin_add_staff(uuid, uuid, text, text, uuid, uuid[], text) from public, anon, authenticated;
revoke execute on function public.mq_admin_staff_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mq_admin_code_taken(text) to service_role;
grant execute on function public.mq_admin_register(uuid, text, text, text, text, text, text, boolean) to service_role;
grant execute on function public.mq_admin_can(uuid, uuid, text) to service_role;
grant execute on function public.mq_admin_space_code(uuid) to service_role;
grant execute on function public.mq_admin_add_staff(uuid, uuid, text, text, uuid, uuid[], text) to service_role;
grant execute on function public.mq_admin_staff_user(uuid, uuid) to service_role;
