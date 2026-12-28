-- S-04 add-product-with-zone: products remembered with their zone, the items on each list, and
-- add_list_item, which adds an item (creating its product and zone when needed) in one transaction.
-- Default privileges are tightened (20261120211932), so every grant here is explicit and anon gets none.

-- Targets for the composite foreign keys below, so a row can only point at its owner's rows.
alter table public.zones add constraint zones_id_user_id_key unique (id, user_id);
alter table public.shopping_lists add constraint shopping_lists_id_user_id_key unique (id, user_id);

-- The app updates no list column; a later migration grants the columns it needs.
revoke update on public.shopping_lists from authenticated;

-- Products -------------------------------------------------------------------------------------

create table public.products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  zone_id uuid not null,
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  constraint products_name_trimmed check (btrim(name) = name),
  -- NO ACTION, not RESTRICT: a zone in use cannot be deleted, but deleting the account, which
  -- cascades to zones and products in one statement, still works.
  foreign key (zone_id, user_id) references public.zones (id, user_id),
  unique (id, user_id)
);

comment on table public.products is 'Products an account has used, each with its zone (roadmap S-04).';

-- Product names are unique per account, ignoring case.
create unique index products_user_id_name_key on public.products (user_id, lower(name));
create index products_zone_id_idx on public.products (zone_id);

alter table public.products enable row level security;

create policy "Users can view their own products"
  on public.products for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own products"
  on public.products for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

-- No update or delete: changing and forgetting products is out of scope for S-04.
grant select, insert on public.products to authenticated;
grant all on public.products to service_role;

-- List items -----------------------------------------------------------------------------------

create table public.list_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  list_id uuid not null,
  product_id uuid not null,
  quantity text null check (char_length(quantity) between 1 and 20),
  created_at timestamptz not null default now(),
  constraint list_items_quantity_trimmed check (btrim(quantity) = quantity),
  foreign key (list_id, user_id) references public.shopping_lists (id, user_id) on delete cascade,
  -- NO ACTION for the same reason as products -> zones.
  foreign key (product_id, user_id) references public.products (id, user_id),
  -- A product is on a list at most once.
  unique (list_id, product_id)
);

comment on table public.list_items is 'Products on a shopping list, with an optional quantity (roadmap S-04).';

create index list_items_product_id_idx on public.list_items (product_id);
create index list_items_user_id_idx on public.list_items (user_id);

alter table public.list_items enable row level security;

create policy "Users can view their own list items"
  on public.list_items for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own list items"
  on public.list_items for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own list items"
  on public.list_items for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own list items"
  on public.list_items for delete
  to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, delete on public.list_items to authenticated;
grant update (quantity) on public.list_items to authenticated;
grant all on public.list_items to service_role;

-- Adding an item --------------------------------------------------------------------------------

-- Adds a product to a list and returns the new item's id. A remembered product (ignoring case) keeps
-- its zone and the zone arguments are ignored; a new one needs p_zone_id or p_new_zone_name.
-- unique_violation means only "already on this list": the product and zone inserts skip conflicts.
create function public.add_list_item(
  p_list_id uuid,
  p_name text,
  p_quantity text default null,
  p_zone_id uuid default null,
  p_new_zone_name text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_name text := btrim(p_name);
  v_new_zone_name text := nullif(btrim(p_new_zone_name), '');
  v_store_id uuid;
  v_zone_id uuid;
  v_product_id uuid;
  v_item_id uuid;
begin
  perform 1 from public.shopping_lists l where l.id = p_list_id and l.user_id = v_user_id;
  if not found then
    raise exception 'List not found: %', p_list_id
      using errcode = 'PT404';
  end if;

  select p.id into v_product_id
    from public.products p
   where p.user_id = v_user_id and lower(p.name) = lower(v_name);

  if v_product_id is null then
    if p_zone_id is not null then
      select z.id into v_zone_id
        from public.zones z
       where z.id = p_zone_id and z.user_id = v_user_id;
      if not found then
        raise exception 'Zone not found: %', p_zone_id
          using errcode = 'PT404';
      end if;
    elsif v_new_zone_name is not null then
      select s.id into v_store_id from public.stores s where s.user_id = v_user_id;
      if not found then
        raise exception 'Store not found'
          using errcode = 'PT404';
      end if;

      -- zones_set_position appends it to the route. An existing name, also one added concurrently,
      -- is skipped here and picked up by the select.
      insert into public.zones (store_id, name)
      values (v_store_id, v_new_zone_name)
      on conflict (store_id, lower(name)) do nothing;

      select z.id into strict v_zone_id
        from public.zones z
       where z.store_id = v_store_id and lower(z.name) = lower(v_new_zone_name);
    else
      raise exception 'Zone required for a new product'
        using errcode = 'invalid_parameter_value';
    end if;

    insert into public.products (name, zone_id)
    values (v_name, v_zone_id)
    on conflict (user_id, lower(name)) do nothing;

    select p.id into strict v_product_id
      from public.products p
     where p.user_id = v_user_id and lower(p.name) = lower(v_name);
  end if;

  insert into public.list_items (list_id, product_id, quantity)
  values (p_list_id, v_product_id, nullif(btrim(p_quantity), ''))
  returning id into v_item_id;

  return v_item_id;
end;
$$;

revoke execute on function public.add_list_item(uuid, text, text, uuid, text) from public;
grant execute on function public.add_list_item(uuid, text, text, uuid, text) to authenticated;
