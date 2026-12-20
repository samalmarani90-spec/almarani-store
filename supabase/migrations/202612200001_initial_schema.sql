create extension if not exists moddatetime with schema extensions;

create table if not exists brands (
  id text primary key,
  name_ar text not null,
  name_en text,
  logo_url text
);

create table if not exists branches (
  id text primary key,
  name text not null,
  whatsapp text not null,
  address text,
  is_active boolean default true
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  price integer not null check (price >= 0),
  discount integer default 0 check (discount between 0 and 100),
  stock integer check (stock is null or stock >= 0),
  brand_id text references brands(id) on delete set null,
  branch_id text references branches(id) on delete set null,
  image_public_id text,
  category text,
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text,
  customer_phone text,
  branch_id text references branches(id) on delete set null,
  items jsonb not null,
  total integer not null check (total >= 0),
  status text default 'pending',
  created_at timestamptz default now()
);

create table if not exists settings (
  id int primary key default 1 check (id = 1),
  brand_name text,
  whatsapp text,
  instagram text,
  wallets jsonb
);

alter table products enable row level security;
alter table branches enable row level security;
alter table brands enable row level security;
alter table orders enable row level security;
alter table settings enable row level security;

drop policy if exists "public_read_products" on products;
create policy "public_read_products" on products for select using (is_active = true);
drop policy if exists "public_read_branches" on branches;
create policy "public_read_branches" on branches for select using (is_active = true);
drop policy if exists "public_read_brands" on brands;
create policy "public_read_brands" on brands for select using (true);
drop policy if exists "public_read_settings" on settings;
create policy "public_read_settings" on settings for select using (true);

drop policy if exists "auth_write_products" on products;
create policy "auth_write_products" on products for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
drop policy if exists "auth_write_branches" on branches;
create policy "auth_write_branches" on branches for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
drop policy if exists "auth_write_brands" on brands;
create policy "auth_write_brands" on brands for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
drop policy if exists "auth_write_settings" on settings;
create policy "auth_write_settings" on settings for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

drop policy if exists "public_insert_orders" on orders;
create policy "public_insert_orders" on orders for insert with check (true);
drop policy if exists "auth_read_orders" on orders;
create policy "auth_read_orders" on orders for select using (auth.role() = 'authenticated');

drop trigger if exists products_updated_at on products;
create trigger products_updated_at before update on products
for each row execute function extensions.moddatetime(updated_at);

alter publication supabase_realtime add table products;
alter publication supabase_realtime add table branches;

insert into brands (id, name_ar, name_en)
values ('almarani', 'المراني', 'Almarani')
on conflict (id) do nothing;

insert into branches (id, name, whatsapp, address)
values ('riyadh', 'فرع الرياض', '966500000000', 'الرياض')
on conflict (id) do nothing;

insert into settings (id, brand_name, whatsapp, instagram, wallets)
values (1, 'المراني للعطور', '966500000000', '', '{}'::jsonb)
on conflict (id) do nothing;

insert into products (name, description, price, discount, stock, brand_id, branch_id, image_public_id, category)
select 'نفحات العود', 'مزيج دافئ من العود الفاخر والعنبر، يترك أثرًا أنيقًا يدوم طوال اليوم.',
       285, 0, 12, 'almarani', 'riyadh', 'almarani/sample-oud', 'شرقي'
where not exists (select 1 from products where name = 'نفحات العود' and branch_id = 'riyadh');
