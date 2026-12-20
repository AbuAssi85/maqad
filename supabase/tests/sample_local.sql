-- اختبار توليد وحذف البيانات التجريبية على Postgres محلي (لا يُشغَّل على قاعدة الإنتاج)
\set ON_ERROR_STOP 1
select id as sp from maqad.spaces where code = 'beta' \gset
-- a real customer + real invoice/payment before sample data
insert into maqad.customers(id, space_id, name) values ('c1111111-0000-0000-0000-000000000001', :'sp', 'عميل حقيقي');
select (select sum(qty) from maqad.stock s where s.space_id = :'sp') as stock_before, (select count(*) from maqad.customers where space_id = :'sp') as cust_before;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
select public.mq_sample_data(:'sp', 'create') as created;
select public.mq_sample_data(:'sp', 'status') as status;
select (select count(*) from maqad.customers where space_id=:'sp') cust, (select count(*) from maqad.invoices where space_id=:'sp') inv,
  (select count(*) from maqad.sessions where space_id=:'sp' and status in ('active','paused')) open_sessions,
  (select count(*) from maqad.memberships where space_id=:'sp') mems, (select count(*) from maqad.locker_rentals where space_id=:'sp') lockers,
  (select count(*) from maqad.room_bookings where space_id=:'sp') books, (select count(*) from maqad.expenses where space_id=:'sp') exp,
  (select sum(total) from maqad.invoices where space_id=:'sp' and status='closed') revenue,
  (select sum(total-paid) from maqad.invoices where space_id=:'sp' and status='closed') debt,
  (select min(qty) from maqad.stock where space_id=:'sp') min_stock;
select settings->'sample' from maqad.spaces where id = :'sp';
-- second create fails
do $$ begin perform public.mq_sample_data((select id from maqad.spaces where code='beta'), 'create'); raise exception 'should fail'; exception when others then if sqlerrm like '%موجودة بالفعل%' then raise notice 'OK second create rejected'; else raise; end if; end $$;
-- pull sees sample rows
select jsonb_array_length(public.mq_sync_pull(:'sp', 0)->'tables'->'sessions') as pulled_sessions;
-- real activity on a sample customer (should be removed with sample) + real data on real customer (must stay)
select public.mq_sync_push(:'sp', 'dev', jsonb_build_array(
  jsonb_build_object('op_id', gen_random_uuid(), 'table', 'invoices', 'row', jsonb_build_object('id','a2222222-0000-0000-0000-000000000001','branch_id',(select id from maqad.branches where space_id=:'sp' limit 1),'customer_id',(select id from maqad.customers where space_id=:'sp' and name='أحمد النجار'),'number','R1','status','open')),
  jsonb_build_object('op_id', gen_random_uuid(), 'table', 'invoices', 'row', jsonb_build_object('id','a2222222-0000-0000-0000-000000000002','branch_id',(select id from maqad.branches where space_id=:'sp' limit 1),'customer_id','c1111111-0000-0000-0000-000000000001','number','R2','status','open'))
)) as push_real;
-- receptionist cannot create/delete
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000b9','rec@beta.maqad.app');
insert into maqad.staff(space_id, user_id, username, full_name, role_id) select :'sp', '00000000-0000-0000-0000-0000000000b9', 'rec', 'موظف', id from maqad.roles where space_id = :'sp' and name = 'موظف استقبال';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b9', false);
do $$ begin perform public.mq_sample_data((select id from maqad.spaces where code='beta'), 'delete'); raise exception 'should fail'; exception when insufficient_privilege then raise notice 'OK receptionist denied'; end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
select public.mq_sample_data(:'sp', 'delete') as deleted;
select (select count(*) from maqad.customers where space_id=:'sp') cust_after, (select count(*) from maqad.invoices where space_id=:'sp') inv_after,
  (select string_agg(number, ',') from maqad.invoices where space_id=:'sp') inv_left, (select count(*) from maqad.sessions where space_id=:'sp') ses_after,
  (select count(*) from maqad.expenses where space_id=:'sp') exp_after, (select count(*) from maqad.stock_moves where space_id=:'sp') moves_after,
  (select coalesce(sum(qty),0) from maqad.stock where space_id=:'sp') stock_after;
select settings->'sample' from maqad.spaces where id = :'sp';
-- generate again after delete works
select public.mq_sample_data(:'sp', 'create')->>'ok' as recreate;
