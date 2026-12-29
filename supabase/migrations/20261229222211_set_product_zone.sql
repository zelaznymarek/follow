-- S-07 product-memory-search: a remembered product can move to another zone. set_product_zone does it in
-- one transaction, also when the zone is new, so a failure never leaves a stray zone behind.
-- Default privileges are tightened (20261120211932), so every grant here is explicit and anon gets none.

create policy "Users can update their own products"
  on public.products for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Only the zone: names and ownership stay fixed. The composite foreign key keeps the zone the owner's.
grant update (zone_id) on public.products to authenticated;

-- Moving a product to another zone --------------------------------------------------------------

-- Moves the caller's product to p_zone_id, or to the zone named p_new_zone_name, and returns that zone.
-- A name that exists (ignoring case) is reused, a new one goes to the end of the route; p_zone_id wins if
-- both are given. Items follow, because they reach their zone through the product.
create function public.set_product_zone(
  p_product_id uuid,
  p_zone_id uuid default null,
  p_new_zone_name text default null
)
returns public.zones
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_new_zone_name text := nullif(btrim(p_new_zone_name), '');
  v_store_id uuid;
  v_zone public.zones;
begin
  -- Checked before a zone is created. The product's current zone tells which store a new one belongs to.
  select z.store_id into v_store_id
    from public.products p
    join public.zones z on z.id = p.zone_id
   where p.id = p_product_id and p.user_id = v_user_id;
  if not found then
    raise exception 'Product not found: %', p_product_id
      using errcode = 'PT404';
  end if;

  if p_zone_id is not null then
    select z.* into v_zone
      from public.zones z
     where z.id = p_zone_id and z.user_id = v_user_id;
    if not found then
      raise exception 'Zone not found: %', p_zone_id
        using errcode = 'PT404';
    end if;
  elsif v_new_zone_name is not null then
    -- As in add_list_item: zones_set_position appends it to the route, and an existing name, also one
    -- added concurrently, is skipped here and picked up by the select.
    insert into public.zones (store_id, name)
    values (v_store_id, v_new_zone_name)
    on conflict (store_id, lower(name)) do nothing;

    select z.* into strict v_zone
      from public.zones z
     where z.store_id = v_store_id and lower(z.name) = lower(v_new_zone_name);
  else
    raise exception 'Zone required'
      using errcode = 'invalid_parameter_value';
  end if;

  update public.products p
     set zone_id = v_zone.id
   where p.id = p_product_id and p.user_id = v_user_id;

  return v_zone;
end;
$$;

revoke execute on function public.set_product_zone(uuid, uuid, text) from public;
grant execute on function public.set_product_zone(uuid, uuid, text) to authenticated;
