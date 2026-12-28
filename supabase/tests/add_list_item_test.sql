-- S-04: public.add_list_item owns the add. It resolves or creates the product and, for a new product,
-- its zone, then puts the item on the list, all in one call. Each scenario signs in as its own shopper
-- and calls it the way the app does. Expected rows are written by hand from the scenario.
-- Error codes matter here: the app shows "already on this list" for 23505 only, so no other failure
-- may surface as 23505.
begin;
select plan(20);

select tests.create_supabase_user('adder');
select tests.create_supabase_user('refused');
select tests.create_supabase_user('storeless');
select tests.create_supabase_user('leaver');

-- 1. New product in an existing zone -------------------------------------------------------------

select tests.authenticate_as('adder');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Produce');
insert into public.shopping_lists (name) values ('Weekly');
insert into public.shopping_lists (name) values ('Party');

select set_config(
  'test.milk_item',
  public.add_list_item(
    p_list_id => (select id from public.shopping_lists where name = 'Weekly'),
    p_name => ' Milk ',
    p_quantity => ' 2 ',
    p_zone_id => (select id from public.zones where name = 'Dairy')
  )::text,
  true
);

select results_eq(
  $$select l.name, p.name, i.quantity, z.name
      from public.list_items i
      join public.shopping_lists l on l.id = i.list_id
      join public.products p on p.id = i.product_id
      join public.zones z on z.id = p.zone_id
     where i.id = current_setting('test.milk_item')::uuid$$,
  $$values ('Weekly'::text, 'Milk'::text, '2'::text, 'Dairy'::text)$$,
  'new product, existing zone: the returned item is trimmed Milk, 2, in Dairy'
);

-- 2. Known product, other case, other list: the remembered zone wins -------------------------------

select public.add_list_item(
  p_list_id => (select id from public.shopping_lists where name = 'Party'),
  p_name => 'MILK',
  p_quantity => '  ',
  p_new_zone_name => 'Ignored'
);

select results_eq(
  $$select p.name, i.quantity, z.name
      from public.list_items i
      join public.products p on p.id = i.product_id
      join public.zones z on z.id = p.zone_id
     where i.list_id = (select id from public.shopping_lists where name = 'Party')$$,
  $$values ('Milk'::text, null::text, 'Dairy'::text)$$,
  'known product: MILK is added as Milk in Dairy, blank quantity stored as null'
);
select results_eq(
  $$select name from public.products$$,
  array['Milk']::text[],
  'known product: Milk is remembered once'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Dairy', 'Produce']::text[],
  'known product: the zone argument is ignored, no zone is created'
);

-- 3. New product in a new zone ---------------------------------------------------------------------

select public.add_list_item(
  p_list_id => (select id from public.shopping_lists where name = 'Weekly'),
  p_name => 'Bread',
  p_new_zone_name => ' Bakery '
);

select results_eq(
  $$select name from public.zones order by position$$,
  array['Dairy', 'Produce', 'Bakery']::text[],
  'new zone: Bakery goes to the end of the route'
);
select results_eq(
  $$select z.name from public.products p join public.zones z on z.id = p.zone_id where p.name = 'Bread'$$,
  array['Bakery']::text[],
  'new zone: Bread is remembered in Bakery'
);

-- 4. A typed zone that already exists, ignoring case, is reused -------------------------------------

select public.add_list_item(
  p_list_id => (select id from public.shopping_lists where name = 'Weekly'),
  p_name => 'Cheese',
  p_new_zone_name => ' dairy '
);

select results_eq(
  $$select z.name from public.products p join public.zones z on z.id = p.zone_id where p.name = 'Cheese'$$,
  array['Dairy']::text[],
  'typed existing zone: Cheese is remembered in Dairy'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Dairy', 'Produce', 'Bakery']::text[],
  'typed existing zone: route is unchanged'
);

-- 5. Already on the list -----------------------------------------------------------------------------

select throws_ok(
  $$select public.add_list_item(
      p_list_id => (select id from public.shopping_lists where name = 'Weekly'),
      p_name => 'milk',
      p_quantity => '5'
    )$$,
  '23505', null,
  'already on the list: refused as a unique violation'
);
select results_eq(
  $$select quantity from public.list_items where id = current_setting('test.milk_item')::uuid$$,
  array['2']::text[],
  'already on the list: the first item keeps its quantity'
);

-- 6. Deleting zones: refused in use, allowed when unused ------------------------------------------------

select throws_ok(
  $$delete from public.zones where name = 'Dairy'$$,
  '23503', null,
  'zone in use: delete is refused as a foreign-key violation'
);
select results_eq(
  $$delete from public.zones where name = 'Produce' returning name$$,
  array['Produce']::text[],
  'unused zone: can still be deleted'
);

-- 7. Refused input ---------------------------------------------------------------------------------------

select tests.authenticate_as('refused');
insert into public.stores (name) values ('Corner shop');
insert into public.shopping_lists (name) values ('Weekly');

select throws_ok(
  $$select public.add_list_item((select id from public.shopping_lists), 'Milk')$$,
  '22023', null,
  'new product without a zone: refused as invalid input'
);
select throws_ok(
  $$select public.add_list_item((select id from public.shopping_lists), 'Milk', p_new_zone_name => '  ')$$,
  '22023', null,
  'new product with a blank zone name: refused as invalid input'
);
select throws_ok(
  $$select public.add_list_item(gen_random_uuid(), 'Milk', p_new_zone_name => 'Dairy')$$,
  'PT404', null,
  'unknown list: refused as not found'
);
select throws_ok(
  $$select public.add_list_item(
      (select id from public.shopping_lists), 'Milk', p_zone_id => gen_random_uuid()
    )$$,
  'PT404', null,
  'unknown zone: refused as not found'
);
select is_empty(
  $$select name from public.products union all select name from public.zones$$,
  'refused input: no product or zone is left behind'
);

select tests.authenticate_as('storeless');
insert into public.shopping_lists (name) values ('Weekly');

select throws_ok(
  $$select public.add_list_item((select id from public.shopping_lists), 'Milk', p_new_zone_name => 'Dairy')$$,
  'PT404', null,
  'new zone without a store: refused as not found'
);

-- 8. Deleting the account ----------------------------------------------------------------------------------
-- One statement cascades to zones, products and items, which also reference each other. NO ACTION is
-- checked after the cascades; RESTRICT would refuse the delete.

select tests.authenticate_as('leaver');
insert into public.stores (name) values ('Corner shop');
insert into public.shopping_lists (name) values ('Weekly');
select public.add_list_item((select id from public.shopping_lists), 'Milk', p_new_zone_name => 'Dairy');
select set_config('test.leaver', tests.get_supabase_uid('leaver')::text, true);

reset role;

select lives_ok(
  $$delete from auth.users where id = current_setting('test.leaver')::uuid$$,
  'account deletion: succeeds with products and items in place'
);
select is_empty(
  $$select id from public.products where user_id = current_setting('test.leaver')::uuid
    union all
    select id from public.list_items where user_id = current_setting('test.leaver')::uuid
    union all
    select id from public.zones where user_id = current_setting('test.leaver')::uuid$$,
  'account deletion: products, items and zones are gone'
);

select * from finish();
rollback;
