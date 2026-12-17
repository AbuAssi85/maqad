-- اختبار شامل داخل معاملة تُلغى بالكامل في النهاية (لا يبقى أي أثر)
do $$
declare
  uid uuid := gen_random_uuid();
  sp uuid; br uuid; me jsonb; pull jsonb; res jsonb := '{}'::jsonb; r jsonb;
  cust uuid := gen_random_uuid(); inv uuid := gen_random_uuid(); ses uuid := gen_random_uuid();
  prod uuid; room uuid; plan uuid; mv uuid := gen_random_uuid();
  l1 uuid := gen_random_uuid(); l2 uuid := gen_random_uuid(); l3 uuid := gen_random_uuid();
  p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid(); p3 uuid := gen_random_uuid();
  bk1 uuid := gen_random_uuid(); bk2 uuid := gen_random_uuid();
begin
  insert into auth.users(id, aud, role, email) values (uid, 'authenticated', 'authenticated', 'owner@test-gaza.maqad.app');
  sp := public.mq_admin_register(uid, 'test-gaza', 'مساحة تجريبية', 'مالك', 'owner', 'فرع الرمال', null, true);
  select id into br from maqad.branches where space_id = sp;
  select id into prod from maqad.products where space_id = sp and name = 'مياه صغيرة';
  select id into room from maqad.rooms where space_id = sp order by sort limit 1;
  select id into plan from maqad.rate_plans where space_id = sp and is_default;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);

  me := public.mq_me();
  res := res || jsonb_build_object('me_perms', jsonb_array_length(me->0->'perms'), 'me_space', me->0->'space'->>'code');
  pull := public.mq_sync_pull(sp, 0);
  res := res || jsonb_build_object('pull_counts', (select jsonb_object_agg(k, jsonb_array_length(v)) from jsonb_each(pull->'tables') t(k,v)));

  r := public.mq_sync_push(sp, 'dev1', jsonb_build_array(
    jsonb_build_object('op_id', gen_random_uuid(), 'table','stock_moves','row', jsonb_build_object('id',mv,'branch_id',br,'product_id',prod,'qty',24,'reason','purchase')),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','customers','row', jsonb_build_object('id',cust,'name','أحمد','phone','0599000000','code','C-10001')),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','invoices','row', jsonb_build_object('id',inv,'branch_id',br,'customer_id',cust,'number','T-1','status','open','total',999)),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','sessions','row', jsonb_build_object('id',ses,'branch_id',br,'customer_id',cust,'rate_plan_id',plan,'invoice_id',inv,'started_at', now() - interval '2 hours','status','active')),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','invoice_lines','row', jsonb_build_object('id',l1,'invoice_id',inv,'kind','product','product_id',prod,'description','مياه صغيرة','qty',3,'unit_price',2,'amount',6)),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','sessions','row', jsonb_build_object('id',ses,'branch_id',br,'customer_id',cust,'rate_plan_id',plan,'invoice_id',inv,'started_at', now() - interval '2 hours','ended_at',now(),'status','closed','billed_minutes',120,'amount',8)),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','invoice_lines','row', jsonb_build_object('id',l2,'invoice_id',inv,'kind','session','ref_id',ses,'description','جلسة ساعتين','qty',1,'unit_price',8,'amount',8)),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','invoice_lines','row', jsonb_build_object('id',l3,'invoice_id',inv,'kind','discount','description','خصم يدوي','qty',1,'unit_price',-2,'amount',-2)),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','payments','row', jsonb_build_object('id',p1,'branch_id',br,'invoice_id',inv,'customer_id',cust,'kind','payment','method','cash','amount',5)),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','payments','row', jsonb_build_object('id',p2,'branch_id',br,'invoice_id',inv,'customer_id',cust,'kind','payment','method','bank','provider','بنك فلسطين','reference','TX123','amount',4)),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','payments','row', jsonb_build_object('id',p3,'branch_id',br,'customer_id',cust,'kind','topup','method','cash','amount',1,'note','فكّة')),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','invoices','row', jsonb_build_object('id',inv,'branch_id',br,'customer_id',cust,'number','T-1','status','closed','closed_at',now())),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','room_bookings','row', jsonb_build_object('id',bk1,'branch_id',br,'room_id',room,'starts_at',now()+interval '1 hour','ends_at',now()+interval '3 hours','amount',40)),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','room_bookings','row', jsonb_build_object('id',bk2,'branch_id',br,'room_id',room,'starts_at',now()+interval '2 hours','ends_at',now()+interval '4 hours','amount',40)),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','invoice_lines','row', jsonb_build_object('id',gen_random_uuid(),'invoice_id',inv,'kind','product','product_id',prod,'description','بعد الإغلاق','qty',1,'unit_price',2,'amount',2)),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','staff','row', jsonb_build_object('id',gen_random_uuid(),'full_name','x'))
  ));
  res := res || jsonb_build_object('push', (select jsonb_agg(case when (x->>'ok')::boolean then 'ok' else x->>'error' end) from jsonb_array_elements(r) x));
  res := res || jsonb_build_object('invoice', (select jsonb_build_object('subtotal',subtotal,'discount',discount,'total',total,'paid',paid,'status',status) from maqad.invoices where id = inv));
  res := res || jsonb_build_object('stock', (select qty from maqad.stock where product_id = prod and branch_id = br));
  pull := public.mq_sync_pull(sp, (pull->>'cursor')::bigint);
  res := res || jsonb_build_object('incr_counts', (select jsonb_object_agg(k, jsonb_array_length(v)) from jsonb_each(pull->'tables') t(k,v) where jsonb_array_length(v) > 0));
  res := res || jsonb_build_object('report', public.mq_report(sp, null, now() - interval '1 day', now() + interval '1 day') - 'daily' - 'hours' - 'branches');
  -- موظف استقبال: لا يملك صلاحية الخصم اليدوي ولا التقارير
  update maqad.staff set is_owner = false, role_id = (select id from maqad.roles where space_id = sp and name = 'موظف استقبال') where user_id = uid;
  r := public.mq_sync_push(sp, 'dev1', jsonb_build_array(
    jsonb_build_object('op_id', gen_random_uuid(), 'table','invoices','row', jsonb_build_object('id',gen_random_uuid(),'branch_id',br,'status','open')),
    jsonb_build_object('op_id', gen_random_uuid(), 'table','rate_plans','row', jsonb_build_object('id',plan,'hourly_rate',1))
  ));
  res := res || jsonb_build_object('reception_push', (select jsonb_agg(case when (x->>'ok')::boolean then 'ok' else x->>'error' end) from jsonb_array_elements(r) x));
  begin
    perform public.mq_report(sp, null, now() - interval '1 day', now());
    res := res || jsonb_build_object('reception_report', 'allowed!');
  exception when others then res := res || jsonb_build_object('reception_report', sqlerrm); end;
  raise exception 'TEST_RESULT %', res;
end $$;
