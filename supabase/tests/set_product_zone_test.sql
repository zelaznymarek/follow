-- S-07: public.set_product_zone owns moving a remembered product to another zone, creating the zone when
-- its name is new. Items reach their zone through the product, so the move must show on every list with
-- that product, and no item may be lost, repeated or changed by it (Risk #5).
-- Each scenario signs in as its own shopper. Expected rows are written by hand from the scenario.
begin;
select plan(20);

select tests.create_supabase_user('mover');
select tests.create_supabase_user('refused');

-- Setup: Milk is on both lists, Bread only on Weekly ------------------------------------------------

select tests.authenticate_as('mover');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');
insert into public.shopping_lists (name) values ('Weekly');
insert into public.shopping_lists (name) values ('Party');
select public.add_list_item(
  (select id from public.shopping_lists where name = 'Weekly'), 'Milk', '2',
  (select id from public.zones where name = 'Dairy')
);
select public.add_list_item(
  (select id from public.shopping_lists where name = 'Weekly'), 'Bread', null,
  (select id from public.zones where name = 'Bakery')
);
select public.add_list_item((select id from public.shopping_lists where name = 'Party'), 'Milk', '6');
select public.set_item_mark(
  (select id from public.list_items where quantity = '2'), 'bought', now() - interval '1 minute'
);

-- 1. An existing zone -------------------------------------------------------------------------------

select results_eq(
  $$select name, position from public.set_product_zone(
      p_product_id => (select id from public.products where name = 'Milk'),
      p_zone_id => (select id from public.zones where name = 'Bakery')
    )$$,
  $$values ('Bakery'::text, 2)$$,
  'existing zone: returns the zone the product is now in'
);
select results_eq(
  $$select l.name, p.name, i.quantity, i.mark, z.name
      from public.list_items i
      join public.shopping_lists l on l.id = i.list_id
      join public.products p on p.id = i.product_id
      join public.zones z on z.id = p.zone_id
     order by l.name, p.name$$,
  $$values ('Party'::text, 'Milk'::text, '6'::text, null::text, 'Bakery'::text),
           ('Weekly', 'Bread', null, null, 'Bakery'),
           ('Weekly', 'Milk', '2', 'bought', 'Bakery')$$,
  'existing zone: both lists keep every item once, with quantity and mark, and Milk is in Bakery'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Dairy', 'Bakery']::text[],
  'existing zone: route is unchanged'
);
select results_eq(
  $$delete from public.zones where name = 'Dairy' returning name$$,
  array['Dairy']::text[],
  'existing zone: the zone nothing uses any more can be deleted'
);

-- 2. The zone it is already in ------------------------------------------------------------------------

select results_eq(
  $$select name from public.set_product_zone(
      (select id from public.products where name = 'Milk'),
      (select id from public.zones where name = 'Bakery')
    )$$,
  array['Bakery']::text[],
  'current zone: accepted, returns the same zone'
);

-- 3. A new zone -----------------------------------------------------------------------------------------

select results_eq(
  $$select name, position from public.set_product_zone(
      p_product_id => (select id from public.products where name = 'Milk'),
      p_new_zone_name => ' Frozen '
    )$$,
  $$values ('Frozen'::text, 3)$$,
  'new zone: created with a trimmed name after the last position'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Bakery', 'Frozen']::text[],
  'new zone: Frozen is last on the route'
);
select results_eq(
  $$select p.name, z.name
      from public.products p join public.zones z on z.id = p.zone_id
     order by p.name$$,
  $$values ('Bread'::text, 'Bakery'::text), ('Milk', 'Frozen')$$,
  'new zone: only Milk moved'
);

-- 4. A typed zone that already exists, ignoring case, is reused ---------------------------------------------

select results_eq(
  $$select name from public.set_product_zone(
      p_product_id => (select id from public.products where name = 'Milk'),
      p_new_zone_name => ' bakery '
    )$$,
  array['Bakery']::text[],
  'typed existing zone: Milk goes to Bakery'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Bakery', 'Frozen']::text[],
  'typed existing zone: route is unchanged'
);

-- 5. The zone id wins over a typed name ----------------------------------------------------------------------

select results_eq(
  $$select name from public.set_product_zone(
      (select id from public.products where name = 'Milk'),
      (select id from public.zones where name = 'Frozen'),
      'Ignored'
    )$$,
  array['Frozen']::text[],
  'both given: the zone id wins'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Bakery', 'Frozen']::text[],
  'both given: no zone is created'
);

-- 6. Refused input -----------------------------------------------------------------------------------------------

select tests.authenticate_as('refused');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.products (name, zone_id) values ('Milk', (select id from public.zones));

select throws_ok(
  $$select public.set_product_zone(gen_random_uuid(), p_new_zone_name => 'Bakery')$$,
  'PT404', null,
  'unknown product: refused as not found'
);
select throws_ok(
  $$select public.set_product_zone(null, p_new_zone_name => 'Bakery')$$,
  'PT404', null,
  'no product: refused as not found'
);
select throws_ok(
  $$select public.set_product_zone((select id from public.products), gen_random_uuid())$$,
  'PT404', null,
  'unknown zone: refused as not found'
);
select throws_ok(
  $$select public.set_product_zone((select id from public.products))$$,
  '22023', null,
  'no zone: refused as invalid input'
);
select throws_ok(
  $$select public.set_product_zone((select id from public.products), p_new_zone_name => '  ')$$,
  '22023', null,
  'blank zone name: refused as invalid input'
);
select throws_ok(
  $$select public.set_product_zone((select id from public.products), p_new_zone_name => repeat('x', 41))$$,
  '23514', null,
  'zone name over 40 characters: refused by the zones check'
);
select results_eq(
  $$select name from public.zones$$,
  array['Dairy']::text[],
  'refused input: no zone is left behind'
);
select results_eq(
  $$select p.name, z.name from public.products p join public.zones z on z.id = p.zone_id$$,
  $$values ('Milk'::text, 'Dairy'::text)$$,
  'refused input: Milk is still in Dairy'
);

select * from finish();
rollback;
