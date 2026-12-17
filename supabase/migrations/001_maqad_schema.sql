-- =====================================================================
-- مقعد | Maqad — نظام إدارة مساحات العمل والدراسة (غزة، بالشيكل)
-- 001: المخطط والجداول والمشغّلات
-- كل الجداول في قسم مستقل اسمه maqad ولا تُكشف مباشرة عبر الـ API.
-- الوصول يتم فقط عبر دوال RPC في public تتحقق من الهوية والصلاحيات.
-- =====================================================================

create schema if not exists maqad;
create extension if not exists btree_gist with schema extensions;

revoke all on schema maqad from public;
revoke all on schema maqad from anon, authenticated;

create sequence if not exists maqad.rv_seq;

-- ختم الإصدار (rv) يُستخدم للمزامنة: كل تعديل يأخذ رقمًا أكبر
create or replace function maqad.touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.rv := nextval('maqad.rv_seq');
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- المساحة والفروع والموظفين والأدوار
-- ---------------------------------------------------------------------
create table maqad.spaces (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9][a-z0-9-]{2,29}$'),
  name text not null,
  currency text not null default 'ILS',
  timezone text not null default 'Asia/Gaza',
  modules jsonb not null default '{"sessions":true,"cafeteria":true,"rooms":true,"lockers":true,"memberships":true,"expenses":true,"shifts":true,"reports":true}'::jsonb,
  settings jsonb not null default '{"round_to":1,"receipt_footer":"شكرًا لزيارتكم","bank_providers":["بنك فلسطين","البنك الإسلامي الفلسطيني","بنك القدس"],"wallet_providers":["PalPay","Jawwal Pay"]}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.branches (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  name text not null,
  address text,
  phone text,
  seats int not null default 30,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.roles (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  name text not null,
  permissions text[] not null default '{}',
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.staff (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  user_id uuid unique references auth.users(id) on delete set null,
  username text not null,
  full_name text not null,
  phone text,
  role_id uuid references maqad.roles(id) on delete set null,
  is_owner boolean not null default false,
  branch_ids uuid[],
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq'),
  unique (space_id, username)
);

-- ---------------------------------------------------------------------
-- العملاء والأسعار والاشتراكات
-- ---------------------------------------------------------------------
create table maqad.customers (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  code text,
  name text not null,
  phone text,
  birthday date,
  notes text,
  tags text[] not null default '{}',
  deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.rate_plans (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  name text not null,
  hourly_rate numeric(10,2) not null default 0,
  first_hour_rate numeric(10,2),
  rounding_minutes int not null default 15 check (rounding_minutes between 1 and 60),
  grace_minutes int not null default 5 check (grace_minutes >= 0),
  min_charge numeric(10,2) not null default 0,
  daily_cap numeric(10,2),
  is_default boolean not null default false,
  sort int not null default 0,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.membership_plans (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('period','hours','visits')),
  price numeric(10,2) not null default 0,
  duration_days int not null default 30,
  hours_quota numeric(8,2),
  visits_quota int,
  window_start time,
  window_end time,
  sort int not null default 0,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.memberships (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid references maqad.branches(id),
  customer_id uuid not null references maqad.customers(id),
  plan_id uuid references maqad.membership_plans(id),
  name text not null,
  kind text not null check (kind in ('period','hours','visits')),
  starts_on date not null,
  ends_on date not null,
  hours_quota numeric(8,2),
  visits_quota int,
  window_start time,
  window_end time,
  price numeric(10,2) not null default 0,
  invoice_id uuid,
  status text not null default 'active' check (status in ('active','cancelled')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

-- ---------------------------------------------------------------------
-- الفواتير والجلسات
-- ---------------------------------------------------------------------
create table maqad.invoices (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  customer_id uuid references maqad.customers(id),
  guest_name text,
  number text,
  status text not null default 'open' check (status in ('open','closed','void')),
  subtotal numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  paid numeric(12,2) not null default 0,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  note text,
  created_by uuid,
  closed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  invoice_id uuid not null references maqad.invoices(id) on delete cascade,
  kind text not null check (kind in ('session','product','room','locker','membership','service','discount','other')),
  ref_id uuid,
  product_id uuid,
  description text not null,
  qty numeric(10,2) not null default 1,
  unit_price numeric(10,2) not null default 0,
  amount numeric(12,2) not null,
  deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.sessions (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  customer_id uuid references maqad.customers(id),
  guest_name text,
  seat text,
  rate_plan_id uuid references maqad.rate_plans(id),
  membership_id uuid references maqad.memberships(id),
  invoice_id uuid references maqad.invoices(id),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  pauses jsonb not null default '[]'::jsonb,
  status text not null default 'active' check (status in ('active','paused','closed','void')),
  billed_minutes int,
  amount numeric(10,2),
  note text,
  created_by uuid,
  closed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);
-- عميل واحد لا يملك أكثر من جلسة مفتوحة
create unique index sessions_one_open_per_customer on maqad.sessions(customer_id)
  where status in ('active','paused') and customer_id is not null;

-- ---------------------------------------------------------------------
-- القاعات واللوكرز
-- ---------------------------------------------------------------------
create table maqad.rooms (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  name text not null,
  capacity int,
  hourly_rate numeric(10,2) not null default 0,
  sort int not null default 0,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.room_bookings (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  room_id uuid not null references maqad.rooms(id),
  customer_id uuid references maqad.customers(id),
  title text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'booked' check (status in ('booked','in_use','done','cancelled')),
  amount numeric(10,2) not null default 0,
  invoice_id uuid references maqad.invoices(id),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq'),
  check (ends_at > starts_at),
  -- يمنع الحجز المزدوج لنفس القاعة
  constraint room_no_overlap exclude using gist (
    room_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status in ('booked','in_use'))
);

create table maqad.lockers (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  code text not null,
  monthly_rate numeric(10,2) not null default 0,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.locker_rentals (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  locker_id uuid not null references maqad.lockers(id),
  customer_id uuid not null references maqad.customers(id),
  starts_on date not null,
  ends_on date not null,
  amount numeric(10,2) not null default 0,
  invoice_id uuid references maqad.invoices(id),
  status text not null default 'active' check (status in ('active','ended','cancelled')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);
create unique index locker_one_active on maqad.locker_rentals(locker_id) where status = 'active';

-- ---------------------------------------------------------------------
-- الكافيتريا والمخزون
-- ---------------------------------------------------------------------
create table maqad.products (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  name text not null,
  category text not null default 'مشروبات',
  price numeric(10,2) not null default 0,
  cost numeric(10,2) not null default 0,
  track_stock boolean not null default true,
  low_stock int not null default 5,
  sort int not null default 0,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.stock_moves (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  product_id uuid not null references maqad.products(id),
  qty numeric(10,2) not null,
  reason text not null check (reason in ('purchase','adjust','waste','return','transfer')),
  unit_cost numeric(10,2),
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

-- رصيد المخزون لكل منتج في كل فرع (يحسبه الخادم تلقائيًا)
create table maqad.stock (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  product_id uuid not null references maqad.products(id),
  qty numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq'),
  unique (product_id, branch_id)
);

-- ---------------------------------------------------------------------
-- المدفوعات والخصومات والمصروفات والورديات
-- ---------------------------------------------------------------------
create table maqad.payments (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  invoice_id uuid references maqad.invoices(id),
  customer_id uuid references maqad.customers(id),
  -- payment: دفع فاتورة | refund: مرتجع | topup: شحن محفظة/فكّة | withdraw: سحب من المحفظة
  kind text not null default 'payment' check (kind in ('payment','refund','topup','withdraw')),
  -- cash: كاش | bank: تطبيق بنكي/تحويل | ewallet: محفظة إلكترونية | wallet: رصيد العميل
  method text not null check (method in ('cash','bank','ewallet','wallet')),
  provider text,
  reference text,
  amount numeric(12,2) not null check (amount > 0),
  shift_id uuid,
  note text,
  voided boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.discounts (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  name text not null,
  code text,
  type text not null check (type in ('percent','fixed')),
  value numeric(10,2) not null,
  scope text not null default 'all' check (scope in ('all','sessions','cafeteria')),
  auto text check (auto in ('first_visit','birthday','time_window')),
  window_start time,
  window_end time,
  valid_from date,
  valid_to date,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.expenses (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  category text not null,
  amount numeric(12,2) not null check (amount > 0),
  method text not null default 'cash' check (method in ('cash','bank','ewallet')),
  note text,
  spent_at timestamptz not null default now(),
  shift_id uuid,
  deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

create table maqad.shifts (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  branch_id uuid not null references maqad.branches(id),
  staff_id uuid not null references maqad.staff(id),
  opened_at timestamptz not null default now(),
  opening_cash numeric(12,2) not null default 0,
  closed_at timestamptz,
  counted_cash numeric(12,2),
  expected_cash numeric(12,2),
  note text,
  status text not null default 'open' check (status in ('open','closed')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rv bigint not null default nextval('maqad.rv_seq')
);

-- ---------------------------------------------------------------------
-- سجل التدقيق والمزامنة
-- ---------------------------------------------------------------------
create table maqad.audit_log (
  id bigserial primary key,
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  staff_id uuid,
  action text not null,
  entity text not null,
  entity_id uuid,
  data jsonb,
  created_at timestamptz not null default now()
);

create table maqad.sync_ops (
  op_id uuid primary key,
  space_id uuid not null references maqad.spaces(id) on delete cascade,
  staff_id uuid,
  device_id text,
  tbl text not null,
  row_id uuid,
  applied_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- الفهارس
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['branches','roles','staff','customers','rate_plans','membership_plans','memberships',
    'invoices','invoice_lines','sessions','rooms','room_bookings','lockers','locker_rentals','products',
    'stock_moves','stock','payments','discounts','expenses','shifts'] loop
    execute format('create index %I on maqad.%I (space_id, rv)', t || '_space_rv', t);
    execute format('create trigger touch before insert or update on maqad.%I for each row execute function maqad.touch()', t);
    execute format('alter table maqad.%I enable row level security', t);
  end loop;
end $$;
create trigger touch before insert or update on maqad.spaces for each row execute function maqad.touch();
alter table maqad.spaces enable row level security;
alter table maqad.audit_log enable row level security;
alter table maqad.sync_ops enable row level security;

create index customers_phone on maqad.customers (space_id, phone);
create index invoices_customer on maqad.invoices (customer_id);
create index invoices_open on maqad.invoices (space_id) where status = 'open';
create index lines_invoice on maqad.invoice_lines (invoice_id);
create index lines_product on maqad.invoice_lines (product_id) where product_id is not null;
create index sessions_customer on maqad.sessions (customer_id);
create index sessions_membership on maqad.sessions (membership_id) where membership_id is not null;
create index payments_invoice on maqad.payments (invoice_id);
create index payments_customer on maqad.payments (customer_id);
create index stock_moves_product on maqad.stock_moves (product_id, branch_id);
create index audit_space on maqad.audit_log (space_id, created_at desc);

-- ---------------------------------------------------------------------
-- حسابات تلقائية: إجمالي الفاتورة والمدفوع ورصيد المخزون
-- ---------------------------------------------------------------------
create or replace function maqad.recalc_invoice(p_id uuid) returns void
language sql set search_path = '' as $$
  update maqad.invoices i set
    subtotal = coalesce((select sum(l.amount) from maqad.invoice_lines l
                 where l.invoice_id = i.id and not l.deleted and l.kind <> 'discount'), 0),
    discount = coalesce((select -sum(l.amount) from maqad.invoice_lines l
                 where l.invoice_id = i.id and not l.deleted and l.kind = 'discount'), 0),
    total    = coalesce((select sum(l.amount) from maqad.invoice_lines l
                 where l.invoice_id = i.id and not l.deleted), 0),
    paid     = coalesce((select sum(case when p.kind = 'refund' then -p.amount else p.amount end)
                 from maqad.payments p
                 where p.invoice_id = i.id and not p.voided and p.kind in ('payment','refund')), 0)
  where i.id = p_id;
$$;

create or replace function maqad.recalc_stock(p_product uuid, p_branch uuid) returns void
language plpgsql set search_path = '' as $$
declare v_space uuid; v_track boolean; v_qty numeric;
begin
  if p_product is null or p_branch is null then return; end if;
  select space_id, track_stock into v_space, v_track from maqad.products where id = p_product;
  if v_space is null or not v_track then return; end if;
  select coalesce((select sum(m.qty) from maqad.stock_moves m
                    where m.product_id = p_product and m.branch_id = p_branch), 0)
       - coalesce((select sum(l.qty) from maqad.invoice_lines l join maqad.invoices i on i.id = l.invoice_id
                    where l.product_id = p_product and i.branch_id = p_branch
                      and not l.deleted and i.status <> 'void'), 0)
    into v_qty;
  insert into maqad.stock (space_id, branch_id, product_id, qty)
  values (v_space, p_branch, p_product, v_qty)
  on conflict (product_id, branch_id) do update set qty = excluded.qty
  where maqad.stock.qty is distinct from excluded.qty;
end $$;

create or replace function maqad.trg_lines() returns trigger
language plpgsql set search_path = '' as $$
declare v_b uuid;
begin
  if tg_op in ('INSERT','UPDATE') then
    perform maqad.recalc_invoice(new.invoice_id);
    if new.product_id is not null then
      select branch_id into v_b from maqad.invoices where id = new.invoice_id;
      perform maqad.recalc_stock(new.product_id, v_b);
    end if;
  end if;
  if tg_op in ('UPDATE','DELETE') then
    if tg_op = 'DELETE' then
      perform maqad.recalc_invoice(old.invoice_id);
      if old.product_id is not null then
        select branch_id into v_b from maqad.invoices where id = old.invoice_id;
        perform maqad.recalc_stock(old.product_id, v_b);
      end if;
    else
      if old.invoice_id <> new.invoice_id then perform maqad.recalc_invoice(old.invoice_id); end if;
      if old.product_id is not null and old.product_id is distinct from new.product_id then
        select branch_id into v_b from maqad.invoices where id = old.invoice_id;
        perform maqad.recalc_stock(old.product_id, v_b);
      end if;
    end if;
  end if;
  return null;
end $$;
create trigger lines_after after insert or update or delete on maqad.invoice_lines
  for each row execute function maqad.trg_lines();

create or replace function maqad.trg_payments() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op in ('INSERT','UPDATE') then
    if new.invoice_id is not null then perform maqad.recalc_invoice(new.invoice_id); end if;
  end if;
  if tg_op = 'DELETE' then
    if old.invoice_id is not null then perform maqad.recalc_invoice(old.invoice_id); end if;
  elsif tg_op = 'UPDATE' then
    if old.invoice_id is not null and old.invoice_id is distinct from new.invoice_id then
      perform maqad.recalc_invoice(old.invoice_id);
    end if;
  end if;
  return null;
end $$;
create trigger payments_after after insert or update or delete on maqad.payments
  for each row execute function maqad.trg_payments();

create or replace function maqad.trg_moves() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op in ('INSERT','UPDATE') then perform maqad.recalc_stock(new.product_id, new.branch_id); end if;
  if tg_op = 'DELETE' then
    perform maqad.recalc_stock(old.product_id, old.branch_id);
  elsif tg_op = 'UPDATE' then
    if old.product_id <> new.product_id or old.branch_id <> new.branch_id then
      perform maqad.recalc_stock(old.product_id, old.branch_id);
    end if;
  end if;
  return null;
end $$;
create trigger moves_after after insert or update or delete on maqad.stock_moves
  for each row execute function maqad.trg_moves();

-- عند إلغاء/استرجاع فاتورة يُعاد حساب مخزون منتجاتها
create or replace function maqad.trg_invoice_status() returns trigger
language plpgsql set search_path = '' as $$
declare r record;
begin
  if old.status is distinct from new.status and (old.status = 'void' or new.status = 'void') then
    for r in select distinct product_id from maqad.invoice_lines
             where invoice_id = new.id and product_id is not null loop
      perform maqad.recalc_stock(r.product_id, new.branch_id);
    end loop;
  end if;
  return null;
end $$;
create trigger invoice_status_after after update of status on maqad.invoices
  for each row execute function maqad.trg_invoice_status();

revoke all on all functions in schema maqad from public, anon, authenticated;
revoke all on all tables in schema maqad from public, anon, authenticated;
revoke all on all sequences in schema maqad from public, anon, authenticated;
