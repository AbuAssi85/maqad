-- =====================================================================
-- مقعد | Maqad — 004: توليد وحذف بيانات تجريبية داخل مساحة حقيقية
-- كل صف تجريبي يبدأ معرّفه بـ 5a3b1e00 ليُحذف بدقة دون لمس البيانات الحقيقية.
-- الحذف يشمل أيضًا أي نشاط سُجّل لاحقًا على العملاء أو الفواتير التجريبية.
-- =====================================================================

create or replace function maqad.sid() returns uuid
language sql volatile set search_path = '' as $$
  select ('5a3b1e00' || substr(gen_random_uuid()::text, 9))::uuid;
$$;

create or replace function maqad.is_sample(p uuid) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and left(p::text, 8) = '5a3b1e00';
$$;

create or replace function public.mq_sample_data(p_space uuid, p_action text, p_branch uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_staff maqad.staff; v_perms text[]; v_block text; v_br uuid; v_rp maqad.rate_plans; v_rate numeric; v_cap numeric;
  v_names text[] := array['أحمد النجار','سارة الحلو','محمد أبو شعبان','دينا الطويل','يوسف عاشور','نور القدوة','لينا الشوا',
                          'خالد حمدان','مريم الغول','عمر السقا','هبة الأغا','إياد الريس','رنا البطش','طارق مهنا'];
  v_cs uuid[] := '{}'; v_c uuid; v_inv uuid; v_ses uuid; v_line_amt numeric; v_total numeric; v_paid numeric;
  v_prods maqad.products[]; v_pr maqad.products; v_mp maqad.membership_plans[]; v_m maqad.membership_plans;
  v_day timestamptz; v_start timestamptz; v_end timestamptz; v_min int; v_billed int; v_amt numeric; v_qty int;
  v_method text; v_n int := 0; v_cnt jsonb; v_del int; v_tot int := 0;
  v_ci uuid[]; v_ii uuid[]; v_now timestamptz := now(); v_today timestamptz;
  r record; i int; d int; k int;
begin
  v_staff := maqad.get_staff(p_space);
  v_perms := maqad.staff_perms(v_staff);
  if not (v_staff.is_owner or 'settings.manage' = any(v_perms)) then
    raise exception 'هذا الإجراء لمالك المساحة أو من يدير الإعدادات' using errcode = '42501';
  end if;

  if p_action = 'status' then
    return jsonb_build_object('active', exists (select 1 from maqad.customers where space_id = p_space and maqad.is_sample(id)),
      'customers', (select count(*) from maqad.customers where space_id = p_space and maqad.is_sample(id)),
      'invoices', (select count(*) from maqad.invoices where space_id = p_space and maqad.is_sample(id)));
  end if;

  -- ------------------------------------------------------------------ حذف
  if p_action = 'delete' then
    select coalesce(array_agg(id), '{}') into v_ci from maqad.customers where space_id = p_space and maqad.is_sample(id);
    select coalesce(array_agg(id), '{}') into v_ii from maqad.invoices
      where space_id = p_space and (maqad.is_sample(id) or customer_id = any(v_ci));
    delete from maqad.invoice_lines where space_id = p_space and (maqad.is_sample(id) or invoice_id = any(v_ii));
    get diagnostics v_del = row_count; v_tot := v_tot + v_del;
    delete from maqad.payments where space_id = p_space and (maqad.is_sample(id) or invoice_id = any(v_ii) or customer_id = any(v_ci));
    get diagnostics v_del = row_count; v_tot := v_tot + v_del;
    delete from maqad.sessions where space_id = p_space and (maqad.is_sample(id) or customer_id = any(v_ci) or invoice_id = any(v_ii));
    get diagnostics v_del = row_count; v_tot := v_tot + v_del;
    delete from maqad.room_bookings where space_id = p_space and (maqad.is_sample(id) or customer_id = any(v_ci) or invoice_id = any(v_ii));
    get diagnostics v_del = row_count; v_tot := v_tot + v_del;
    delete from maqad.locker_rentals where space_id = p_space and (maqad.is_sample(id) or customer_id = any(v_ci) or invoice_id = any(v_ii));
    get diagnostics v_del = row_count; v_tot := v_tot + v_del;
    delete from maqad.memberships where space_id = p_space and (maqad.is_sample(id) or customer_id = any(v_ci));
    get diagnostics v_del = row_count; v_tot := v_tot + v_del;
    delete from maqad.invoices where id = any(v_ii);
    get diagnostics v_del = row_count; v_tot := v_tot + v_del;
    delete from maqad.expenses where space_id = p_space and maqad.is_sample(id);
    get diagnostics v_del = row_count; v_tot := v_tot + v_del;
    -- حركات المخزون التجريبية (يُعاد حساب المخزون تلقائيًا)
    for r in select distinct product_id, branch_id from maqad.stock_moves where space_id = p_space and maqad.is_sample(id) loop
      delete from maqad.stock_moves where space_id = p_space and maqad.is_sample(id) and product_id = r.product_id and branch_id = r.branch_id;
      get diagnostics v_del = row_count; v_tot := v_tot + v_del;
      perform maqad.recalc_stock(r.product_id, r.branch_id);
    end loop;
    delete from maqad.customers where id = any(v_ci);
    get diagnostics v_del = row_count; v_tot := v_tot + v_del;
    update maqad.spaces set settings = coalesce(settings, '{}'::jsonb)
      || jsonb_build_object('sample', jsonb_build_object('active', false, 'purged_at', v_now)) where id = p_space;
    insert into maqad.audit_log(space_id, staff_id, entity, entity_id, action, data)
      values (p_space, v_staff.id, 'spaces', p_space, 'sample.delete', jsonb_build_object('rows', v_tot));
    return jsonb_build_object('ok', true, 'deleted', v_tot, 'purged_at', v_now);
  end if;

  if p_action <> 'create' then raise exception 'إجراء غير معروف'; end if;

  -- ------------------------------------------------------------------ توليد
  v_block := maqad.space_status(p_space)->>'block';
  if v_block is not null then raise exception '%', v_block; end if;
  if exists (select 1 from maqad.customers where space_id = p_space and maqad.is_sample(id)) then
    raise exception 'البيانات التجريبية موجودة بالفعل — احذفها أولًا';
  end if;
  select id into v_br from maqad.branches
    where space_id = p_space and not deleted and (p_branch is null or id = p_branch) order by created_at limit 1;
  if v_br is null then raise exception 'لا يوجد فرع'; end if;
  select * into v_rp from maqad.rate_plans where space_id = p_space and not deleted order by is_default desc, sort, created_at limit 1;
  v_rate := coalesce(nullif(v_rp.hourly_rate, 0), 3);
  v_cap := v_rp.daily_cap;
  select coalesce(array_agg(p order by p.sort, p.created_at), '{}') into v_prods from maqad.products p
    where p.space_id = p_space and not p.deleted and p.price > 0;
  select coalesce(array_agg(m order by m.sort, m.created_at), '{}') into v_mp from maqad.membership_plans m
    where m.space_id = p_space and not m.deleted;
  v_today := date_trunc('day', v_now at time zone 'Asia/Gaza') at time zone 'Asia/Gaza';

  -- مخزون افتتاحي تجريبي للمنتجات المتتبعة حتى لا يصبح المخزون سالبًا
  foreach v_pr in array v_prods loop
    if v_pr.track_stock then
      insert into maqad.stock_moves(id, space_id, branch_id, product_id, qty, reason, note, created_by, created_at)
        values (maqad.sid(), p_space, v_br, v_pr.id, 40, 'purchase', 'مخزون تجريبي', v_staff.id, v_today - interval '8 days');
      v_n := v_n + 1;
    end if;
  end loop;

  -- العملاء
  for i in 1..array_length(v_names, 1) loop
    v_c := maqad.sid();
    insert into maqad.customers(id, space_id, code, name, phone, notes, tags, created_by, created_at)
      values (v_c, p_space, 'T-' || lpad(i::text, 3, '0'), v_names[i], '059' || lpad((1000000 + floor(random() * 8999999))::int::text, 7, '0'),
        case i when 3 then 'طالب جامعي — يفضّل الطاولة قرب النافذة' when 8 then 'مبرمج مستقل، يحتاج مقبس كهرباء' end,
        case when i in (3, 6, 9) then array['طالب'] else '{}' end, v_staff.id, v_today - make_interval(days => 3 + i * 2));
    v_cs := v_cs || v_c;
  end loop;

  -- زيارات آخر 7 أيام (واليوم حتى الآن)
  for d in 0..7 loop
    v_day := v_today - make_interval(days => d);
    for k in 1..(case when d = 0 then 3 else 4 + floor(random() * 5)::int end) loop
      v_c := v_cs[1 + floor(random() * array_length(v_cs, 1))::int];
      v_min := 40 + floor(random() * 260)::int;
      v_start := v_day + make_interval(mins => 480 + floor(random() * 560)::int);
      v_end := v_start + make_interval(mins => v_min);
      if v_end > v_now - interval '20 minutes' then continue; end if;
      v_billed := ceil(greatest(v_min - 5, 15) / 15.0)::int * 15;
      v_amt := greatest(1, round(v_billed / 60.0 * v_rate));
      if v_cap is not null then v_amt := least(v_amt, v_cap); end if;
      v_inv := maqad.sid(); v_ses := maqad.sid();
      insert into maqad.invoices(id, space_id, branch_id, customer_id, number, status, opened_at, created_by, created_at)
        values (v_inv, p_space, v_br, v_c, 'T' || to_char(v_start at time zone 'Asia/Gaza', 'MMDD') || '-' || d || k, 'open', v_start, v_staff.id, v_start);
      insert into maqad.sessions(id, space_id, branch_id, customer_id, seat, rate_plan_id, invoice_id, started_at, ended_at, status,
          billed_minutes, amount, created_by, closed_by, created_at)
        values (v_ses, p_space, v_br, v_c, (1 + floor(random() * 30))::int::text, v_rp.id, v_inv, v_start, v_end, 'closed',
          v_billed, v_amt, v_staff.id, v_staff.id, v_start);
      insert into maqad.invoice_lines(id, space_id, invoice_id, kind, ref_id, description, qty, unit_price, amount, created_by, created_at)
        values (maqad.sid(), p_space, v_inv, 'session', v_ses,
          'جلسة ' || (v_min / 60) || ':' || lpad((v_min % 60)::text, 2, '0') || ' — ' || coalesce(v_rp.name, 'بالساعة'), 1, v_amt, v_amt, v_staff.id, v_end);
      v_total := v_amt;
      if array_length(v_prods, 1) > 0 and random() < 0.55 then
        v_pr := v_prods[1 + floor(random() * array_length(v_prods, 1))::int];
        v_qty := 1 + floor(random() * 2)::int;
        insert into maqad.invoice_lines(id, space_id, invoice_id, kind, product_id, description, qty, unit_price, amount, created_by, created_at)
          values (maqad.sid(), p_space, v_inv, 'product', v_pr.id, v_pr.name, v_qty, v_pr.price, v_pr.price * v_qty, v_staff.id, v_start + interval '30 minutes');
        v_total := v_total + v_pr.price * v_qty;
      end if;
      v_method := case when random() < 0.68 then 'cash' when random() < 0.65 then 'bank' else 'ewallet' end;
      v_paid := case when random() < 0.1 and v_total > 3 then v_total - least(5, floor(v_total / 2)) else v_total end;
      insert into maqad.payments(id, space_id, branch_id, invoice_id, customer_id, kind, method, provider, amount, created_by, created_at)
        values (maqad.sid(), p_space, v_br, v_inv, v_c, 'payment', v_method,
          case v_method when 'bank' then 'بنك فلسطين' when 'ewallet' then 'PalPay' end, v_paid, v_staff.id, v_end);
      update maqad.invoices set status = 'closed', closed_at = v_end, closed_by = v_staff.id where id = v_inv;
      v_n := v_n + 1;
    end loop;
  end loop;

  -- جلسات جارية الآن (إحداها متوقفة)
  for k in 1..3 loop
    v_c := v_cs[10 + k];
    v_start := v_now - make_interval(mins => 35 + k * 50);
    v_inv := maqad.sid(); v_ses := maqad.sid();
    insert into maqad.invoices(id, space_id, branch_id, customer_id, number, status, opened_at, created_by, created_at)
      values (v_inv, p_space, v_br, v_c, 'T-NOW' || k, 'open', v_start, v_staff.id, v_start);
    insert into maqad.sessions(id, space_id, branch_id, customer_id, seat, rate_plan_id, invoice_id, started_at, status, pauses, created_by, created_at)
      values (v_ses, p_space, v_br, v_c, (30 + k)::text, v_rp.id, v_inv, v_start, case when k = 2 then 'paused' else 'active' end,
        case when k = 2 then jsonb_build_array(jsonb_build_object('from', v_now - interval '15 minutes')) else '[]'::jsonb end, v_staff.id, v_start);
    if k = 1 and array_length(v_prods, 1) > 0 then
      v_pr := v_prods[1];
      insert into maqad.invoice_lines(id, space_id, invoice_id, kind, product_id, description, qty, unit_price, amount, created_by, created_at)
        values (maqad.sid(), p_space, v_inv, 'product', v_pr.id, v_pr.name, 1, v_pr.price, v_pr.price, v_staff.id, v_start + interval '20 minutes');
    end if;
  end loop;

  -- اشتراكات: تنتهي بعد يومين، منتهية منذ 3 أيام، فعّالة
  if array_length(v_mp, 1) > 0 then
    for k in 1..4 loop
      v_m := v_mp[1 + ((k - 1) % array_length(v_mp, 1))];
      v_c := v_cs[k];
      v_start := v_today - make_interval(days => case k when 1 then greatest(v_m.duration_days, 1) - 2 when 2 then greatest(v_m.duration_days, 1) + 3 else 5 + k end);
      v_inv := maqad.sid();
      insert into maqad.invoices(id, space_id, branch_id, customer_id, number, status, opened_at, created_by, created_at)
        values (v_inv, p_space, v_br, v_c, 'T-M' || k, 'open', v_start, v_staff.id, v_start);
      insert into maqad.memberships(id, space_id, branch_id, customer_id, plan_id, name, kind, starts_on, ends_on, hours_quota, visits_quota,
          window_start, window_end, price, invoice_id, status, created_by, created_at)
        values (maqad.sid(), p_space, null, v_c, v_m.id, v_m.name, v_m.kind, (v_start at time zone 'Asia/Gaza')::date,
          (v_start at time zone 'Asia/Gaza')::date + greatest(v_m.duration_days, 1), v_m.hours_quota, v_m.visits_quota,
          v_m.window_start, v_m.window_end, v_m.price, v_inv, 'active', v_staff.id, v_start);
      if v_m.price > 0 then
        insert into maqad.invoice_lines(id, space_id, invoice_id, kind, description, qty, unit_price, amount, created_by, created_at)
          values (maqad.sid(), p_space, v_inv, 'membership', 'اشتراك: ' || v_m.name, 1, v_m.price, v_m.price, v_staff.id, v_start);
        insert into maqad.payments(id, space_id, branch_id, invoice_id, customer_id, kind, method, amount, created_by, created_at)
          values (maqad.sid(), p_space, v_br, v_inv, v_c, 'payment', 'cash', v_m.price, v_staff.id, v_start);
      end if;
      update maqad.invoices set status = 'closed', closed_at = v_start, closed_by = v_staff.id where id = v_inv;
    end loop;
  end if;

  -- لوكرز: واحد ينتهي غدًا وآخر فعّال
  k := 0;
  for r in select l.* from maqad.lockers l where l.space_id = p_space and l.branch_id = v_br and not l.deleted
             and not exists (select 1 from maqad.locker_rentals x where x.locker_id = l.id and x.status = 'active')
           order by l.code limit 2 loop
    k := k + 1;
    v_c := v_cs[4 + k];
    v_start := v_today - make_interval(days => case k when 1 then 29 else 10 end);
    v_inv := maqad.sid();
    insert into maqad.invoices(id, space_id, branch_id, customer_id, number, status, opened_at, created_by, created_at)
      values (v_inv, p_space, v_br, v_c, 'T-L' || k, 'open', v_start, v_staff.id, v_start);
    insert into maqad.locker_rentals(id, space_id, branch_id, locker_id, customer_id, starts_on, ends_on, amount, invoice_id, status, created_by, created_at)
      values (maqad.sid(), p_space, v_br, r.id, v_c, (v_start at time zone 'Asia/Gaza')::date, (v_start at time zone 'Asia/Gaza')::date + 30,
        r.monthly_rate, v_inv, 'active', v_staff.id, v_start);
    if r.monthly_rate > 0 then
      insert into maqad.invoice_lines(id, space_id, invoice_id, kind, ref_id, description, qty, unit_price, amount, created_by, created_at)
        values (maqad.sid(), p_space, v_inv, 'locker', r.id, 'لوكر ' || r.code || ' — شهر', 1, r.monthly_rate, r.monthly_rate, v_staff.id, v_start);
      insert into maqad.payments(id, space_id, branch_id, invoice_id, customer_id, kind, method, amount, created_by, created_at)
        values (maqad.sid(), p_space, v_br, v_inv, v_c, 'payment', 'cash', r.monthly_rate, v_staff.id, v_start);
    end if;
    update maqad.invoices set status = 'closed', closed_at = v_start, closed_by = v_staff.id where id = v_inv;
  end loop;

  -- حجز قاعة اليوم وآخر غدًا (يُتخطّى إن تعارض مع حجز حقيقي)
  for r in select * from maqad.rooms where space_id = p_space and branch_id = v_br and not deleted order by sort, created_at limit 1 loop
    for k in 0..1 loop
      begin
        insert into maqad.room_bookings(id, space_id, branch_id, room_id, customer_id, title, starts_at, ends_at, status, amount, created_by)
          values (maqad.sid(), p_space, v_br, r.id, v_cs[7 + k], case k when 0 then 'اجتماع فريق تخرّج' else 'ورشة تصميم' end,
            v_today + make_interval(days => k, hours => 15 + k), v_today + make_interval(days => k, hours => 17 + k), 'booked',
            r.hourly_rate * 2, v_staff.id);
      exception when exclusion_violation then null;
      end;
    end loop;
  end loop;

  -- شحن رصيد لعميل، ومصروفات الأسبوع
  insert into maqad.payments(id, space_id, branch_id, customer_id, kind, method, amount, note, created_by, created_at)
    values (maqad.sid(), p_space, v_br, v_cs[9], 'topup', 'cash', 20, 'شحن رصيد', v_staff.id, v_today - interval '2 days' + interval '11 hours');
  insert into maqad.expenses(id, space_id, branch_id, category, amount, method, note, spent_at, created_by)
  values (maqad.sid(), p_space, v_br, 'سولار / مولد', 120, 'cash', 'تعبئة المولد', v_today - interval '2 days' + interval '9 hours', v_staff.id),
         (maqad.sid(), p_space, v_br, 'إنترنت', 150, 'bank', 'اشتراك الشهر', v_today - interval '5 days' + interval '10 hours', v_staff.id),
         (maqad.sid(), p_space, v_br, 'مواد تنظيف', 35, 'cash', null, v_today - interval '3 days' + interval '12 hours', v_staff.id),
         (maqad.sid(), p_space, v_br, 'طاقة شمسية وبطاريات', 60, 'cash', 'صيانة', v_today - interval '6 days' + interval '13 hours', v_staff.id);

  update maqad.spaces set settings = coalesce(settings, '{}'::jsonb)
    || jsonb_build_object('sample', jsonb_build_object('active', true, 'at', v_now)) where id = p_space;
  insert into maqad.audit_log(space_id, staff_id, entity, entity_id, action, data)
    values (p_space, v_staff.id, 'spaces', p_space, 'sample.create', jsonb_build_object('visits', v_n));
  return jsonb_build_object('ok', true, 'customers', array_length(v_cs, 1), 'visits', v_n);
end $$;

revoke all on function maqad.sid() from public, anon, authenticated;
revoke all on function maqad.is_sample(uuid) from public, anon, authenticated;
revoke execute on function public.mq_sample_data(uuid, text, uuid) from public, anon;
grant execute on function public.mq_sample_data(uuid, text, uuid) to authenticated;
