-- اختبار دوال لوحة المنصة على Postgres محلي (لا يُشغَّل على قاعدة الإنتاج): يحتاج مخطط auth وهمي فيه auth.users و auth.uid()
\set ON_ERROR_STOP 1
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-0000000000a1','pa@alpha.maqad.app'),
 ('00000000-0000-0000-0000-0000000000b1','own@beta.maqad.app'),
 ('00000000-0000-0000-0000-0000000000b2','st@beta.maqad.app');
select public.mq_admin_register('00000000-0000-0000-0000-0000000000a1','alpha','ألفا','مدير','boss','',null,true) as alpha \gset
select public.mq_admin_register('00000000-0000-0000-0000-0000000000b1','beta','بيتا','صاحب','own','',null,true,false) as beta \gset
insert into maqad.platform_admins(user_id) values ('00000000-0000-0000-0000-0000000000a1');
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
create or replace function pg_temp.expect_err(q text, pat text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm !~ pat then raise exception 'unexpected error for [%]: %', q, sqlerrm; end if;
    raise notice 'OK (rejected): %', sqlerrm; return;
  end;
  raise exception 'expected error for: %', q;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.mq_pa_check() as owner_is_pa;
select pg_temp.expect_err('select public.mq_pa_overview()', 'مدير المنصة');
select (public.mq_me()->0->'status'->>'state') as beta_state_me;
select pg_temp.expect_err($q$select public.mq_sync_push('$q$ || :'beta' || $q$', 'd1', '[{"op_id":"10000000-0000-0000-0000-000000000001","table":"customers","row":{"id":"20000000-0000-0000-0000-000000000001","name":"سعيد"}}]')$q$, 'بانتظار موافقة');
select (public.mq_sync_pull(:'beta', 0)->'status'->>'state') as pull_state;
-- platform admin
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.mq_pa_check() as pa_is_pa;
select jsonb_pretty(public.mq_pa_overview() - 'plans' - 'settings') as overview;
select jsonb_array_length(public.mq_pa_spaces()) as n_spaces;
select public.mq_pa_space_update(:'beta', '{"approved":true}')->>'state' as after_approve;
-- owner pushes now ok; tries to extend own subscription via spaces op
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.mq_sync_push(:'beta', 'd1', '[{"op_id":"10000000-0000-0000-0000-000000000001","table":"customers","row":{"id":"20000000-0000-0000-0000-000000000001","name":"سعيد"}}]') as push_ok;
select public.mq_sync_push(:'beta', 'd1', jsonb_build_array(jsonb_build_object('op_id','10000000-0000-0000-0000-000000000002','table','spaces','row',jsonb_build_object('id', :'beta','name','بيتا 2','sub_ends_on','2099-01-01','plan_id','scale','sub_status','active','max_branches',99)))) as push_space;
select name, sub_ends_on = current_date + 90 as ends_unchanged, plan_id, max_branches from maqad.spaces where id = :'beta';
-- plan limits
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.mq_pa_space_update(:'beta', '{"plan_id":"plus","sub_status":"active"}')->>'max_branches' as plus_max_branches;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.mq_sync_push(:'beta', 'd1', '[{"op_id":"10000000-0000-0000-0000-000000000003","table":"branches","row":{"id":"30000000-0000-0000-0000-000000000003","name":"فرع 2"}}]')->0->>'error' as branch_limit_err;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.mq_pa_space_update(:'beta', '{"max_staff":1}') is not null;
select pg_temp.expect_err($q$select public.mq_admin_add_staff('$q$ || :'beta' || $q$', '00000000-0000-0000-0000-0000000000b2', 'st', 'موظف', null, null)$q$, 'الأقصى');
select public.mq_pa_space_update(:'beta', '{"max_staff":null}')->>'max_staff' as staff_back_to_plan;
select public.mq_admin_add_staff(:'beta', '00000000-0000-0000-0000-0000000000b2', 'st', 'موظف', null, null) is not null as staff_added;
-- expiry and grace
select public.mq_pa_space_update(:'beta', jsonb_build_object('sub_ends_on', current_date - 2))->>'state' as state_grace;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select public.mq_sync_push(:'beta', 'd1', '[{"op_id":"10000000-0000-0000-0000-000000000004","table":"customers","row":{"id":"20000000-0000-0000-0000-000000000004","name":"منى"}}]')->0->>'ok' as grace_push_ok;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.mq_pa_space_update(:'beta', jsonb_build_object('sub_ends_on', current_date - 5))->>'state' as state_expired;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_err($q$select public.mq_sync_push('$q$ || :'beta' || $q$', 'd1', '[{"op_id":"10000000-0000-0000-0000-000000000005","table":"customers","row":{"id":"20000000-0000-0000-0000-000000000005","name":"x"}}]')$q$, 'انتهى');
select jsonb_array_length(public.mq_sync_pull(:'beta', 0)->'tables'->'customers') > 0 as pull_still_works;
-- payment renews
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.mq_pa_add_payment(:'beta', 'pro', 3, 540, 'bank', 'TX1', 'دفعة') ->> 'new_ends_on' as new_ends, (current_date + interval '3 months')::date as expected;
select (maqad.space_status(:'beta'))->>'state' as state_after_pay;
select pg_temp.expect_err($q$select public.mq_pa_add_payment('$q$ || :'beta' || $q$', 'trial', 1, 0)$q$, 'مدفوعة');
-- suspend
select public.mq_pa_space_update(:'beta', '{"sub_status":"suspended","note":"تأخر بالدفع"}')->>'state' as suspended;
select (public.mq_pa_space(:'beta')->>'note') as note, jsonb_array_length(public.mq_pa_space(:'beta')->'staff') as staff_n, jsonb_array_length(public.mq_pa_space(:'beta')->'payments') as pays;
select public.mq_pa_space_update(:'beta', '{"sub_status":"active"}')->>'state' as reactivated;
-- disable account
select (select id from maqad.staff where username='own' and space_id = :'beta') as own_staff \gset
select pg_temp.expect_err($q$select public.mq_pa_staff_active((select id from maqad.staff where username='boss'), false)$q$, 'تعطيل حسابك');
select public.mq_pa_staff_active(:'own_staff', false);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_err($q$select public.mq_sync_pull('$q$ || :'beta' || $q$', 0)$q$, 'غير مصرح');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select public.mq_pa_staff_active(:'own_staff', true);
-- settings & plans
select pg_temp.expect_err($q$select public.mq_pa_settings_save('registration', '{"mode":"code","code":"ab"}')$q$, '4 أحرف');
select public.mq_pa_settings_save('registration', '{"mode":"code","code":"GAZA2026"}');
select public.mq_pa_settings_save('trial_days', '30');
select pg_temp.expect_err($q$select public.mq_pa_settings_save('trial_days', '"x"')$q$, 'غير صالح');
select public.mq_pa_plan_save('{"id":"plus","name":"Plus","price_month":99,"price_year":990,"max_branches":1,"max_staff":5,"sort":1}');
select price_month from maqad.plans where id='plus';
select public.mq_reg_info();
select public.mq_admin_reg_settings();
select jsonb_array_length(public.mq_pa_accounts(null)) as accounts, jsonb_array_length(public.mq_pa_accounts('beta')) as beta_accounts;
select jsonb_array_length(public.mq_pa_log(50)) as log_n;
select (public.mq_pa_log(1)->0->>'action') as last_action;
