-- Risk #4: another account cannot read, change, delete or attach to my lists, store, zones,
-- products or list items, directly or through move_zone, add_list_item, set_item_mark or
-- set_product_zone called with my ids. The stranger knows every id of the shopper's rows (fixed below) and tries each path from research
-- finding 3. Under RLS a refused read, update or delete returns nothing, which looks exactly like a missing row, so every group ends with a check
-- that the shopper's data is intact. Attach attempts are checked through service_role: a row the
-- stranger managed to put in the shopper's store would be invisible to the shopper.
-- Refusals assert "any error", except set_item_mark, which returns false as for a missing item.
-- access_catalog_test.sql pins grants and definer status but not policies,
-- so each attempt targets a row where only the policy under test can refuse it.
begin;
select plan(61);

select tests.create_supabase_user('shopper');
select tests.create_supabase_user('stranger');
-- An account with no store: planting a store for it can only be refused by the stores insert policy
-- (for the shopper, unique (user_id) would refuse it anyway).
select tests.create_supabase_user('storeless');

-- Setup ----------------------------------------------------------------------------------------------

select tests.authenticate_as('shopper');
insert into public.stores (id, name) values ('a0000000-0000-4000-8000-000000000001', 'Corner shop');
insert into public.zones (id, store_id, name) values
  ('a0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000001', 'Dairy');
insert into public.zones (id, store_id, name) values
  ('a0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000001', 'Bakery');
insert into public.zones (id, store_id, name) values
  ('a0000000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000001', 'Produce');
insert into public.shopping_lists (id, name) values ('a0000000-0000-4000-8000-000000000021', 'Weekly');
-- Eggs is on no list, so planting it on Weekly cannot trip unique (list_id, product_id).
insert into public.products (id, name, zone_id) values
  ('a0000000-0000-4000-8000-000000000031', 'Milk', 'a0000000-0000-4000-8000-000000000011'),
  ('a0000000-0000-4000-8000-000000000032', 'Eggs', 'a0000000-0000-4000-8000-000000000011');
-- Marked an hour ago, so a stranger's newer mark would win if ownership did not stop it.
insert into public.list_items (id, list_id, product_id, quantity, mark, marked_at) values
  ('a0000000-0000-4000-8000-000000000041', 'a0000000-0000-4000-8000-000000000021', 'a0000000-0000-4000-8000-000000000031', '2',
   'bought', now() - interval '1 hour');

select tests.authenticate_as('stranger');
-- Created before the stranger's store, so its store_id stays null and the composite foreign key does
-- not apply: handing it to the shopper is refused by the missing update grant on lists.
insert into public.shopping_lists (id, name) values ('b0000000-0000-4000-8000-000000000022', 'Loose');
insert into public.stores (id, name) values ('b0000000-0000-4000-8000-000000000001', 'Other shop');
insert into public.zones (id, store_id, name) values
  ('b0000000-0000-4000-8000-000000000011', 'b0000000-0000-4000-8000-000000000001', 'Frozen');
insert into public.shopping_lists (id, name) values ('b0000000-0000-4000-8000-000000000021', 'Mine');
insert into public.products (id, name, zone_id) values
  ('b0000000-0000-4000-8000-000000000031', 'Ice', 'b0000000-0000-4000-8000-000000000011'),
  ('b0000000-0000-4000-8000-000000000032', 'Peas', 'b0000000-0000-4000-8000-000000000011');
insert into public.list_items (list_id, product_id, quantity) values
  ('b0000000-0000-4000-8000-000000000021', 'b0000000-0000-4000-8000-000000000031', '1');

-- Group 1: reads -------------------------------------------------------------------------------------

select is_empty(
  $$select * from public.shopping_lists where id = 'a0000000-0000-4000-8000-000000000021'$$,
  'stranger group 1: shopper list by id is not visible'
);
select is_empty(
  $$select * from public.stores where id = 'a0000000-0000-4000-8000-000000000001'$$,
  'stranger group 1: shopper store by id is not visible'
);
select is_empty(
  $$select * from public.zones where id = 'a0000000-0000-4000-8000-000000000012'$$,
  'stranger group 1: shopper zone by id is not visible'
);
select results_eq(
  $$select name from public.shopping_lists order by name$$,
  array['Loose', 'Mine']::text[],
  'stranger group 1: all lists read back as only Loose, Mine'
);
select results_eq(
  $$select name from public.stores$$,
  array['Other shop']::text[],
  'stranger group 1: all stores read back as only Other shop'
);
select results_eq(
  $$select name from public.zones$$,
  array['Frozen']::text[],
  'stranger group 1: all zones read back as only Frozen'
);
select results_eq(
  $$select name from public.products order by name$$,
  array['Ice', 'Peas']::text[],
  'stranger group 1: all products read back as only Ice, Peas'
);
select results_eq(
  $$select list_id from public.list_items$$,
  array['b0000000-0000-4000-8000-000000000021']::uuid[],
  'stranger group 1: all items read back as only the one on Mine'
);

-- Group 2: changes and deletes -------------------------------------------------------------------------

select throws_ok(
  $$update public.shopping_lists set name = 'Taken'
     where id = 'a0000000-0000-4000-8000-000000000021'$$,
  null::char(5), null,
  'stranger group 2: renaming shopper list is refused'
);
select is_empty(
  $$update public.stores set name = 'Taken'
     where id = 'a0000000-0000-4000-8000-000000000001' returning name$$,
  'stranger group 2: renaming shopper store changes nothing'
);
select is_empty(
  $$update public.zones set name = 'Taken'
     where id = 'a0000000-0000-4000-8000-000000000012' returning name$$,
  'stranger group 2: renaming shopper zone changes nothing'
);
select is_empty(
  $$delete from public.shopping_lists where id = 'a0000000-0000-4000-8000-000000000021' returning name$$,
  'stranger group 2: deleting shopper list deletes nothing'
);
select is_empty(
  $$delete from public.zones where id = 'a0000000-0000-4000-8000-000000000012' returning name$$,
  'stranger group 2: deleting shopper zone deletes nothing'
);
select throws_ok(
  $$delete from public.stores where id = 'a0000000-0000-4000-8000-000000000001'$$,
  null::char(5), null,
  'stranger group 2: deleting shopper store is refused'
);
select is_empty(
  $$update public.list_items set quantity = '99'
     where id = 'a0000000-0000-4000-8000-000000000041' returning quantity$$,
  'stranger group 2: changing shopper item quantity changes nothing'
);
select is_empty(
  $$delete from public.list_items where id = 'a0000000-0000-4000-8000-000000000041' returning id$$,
  'stranger group 2: deleting shopper item deletes nothing'
);
select throws_ok(
  $$delete from public.products where id = 'a0000000-0000-4000-8000-000000000032'$$,
  null::char(5), null,
  'stranger group 2: deleting shopper product is refused'
);
-- No where or returning: reading a column would also apply the select policy, which hides the shopper's
-- item. This way only the update policy keeps it out, and the shopper's check below shows it did.
select lives_ok(
  $$update public.list_items set mark = 'unavailable', marked_at = now()$$,
  'stranger group 2: marking every item runs, on own items only'
);
-- The same for products. If the update policy let the shopper's products in, the composite foreign key
-- would refuse the stranger's zone for them and this would fail.
select lives_ok(
  $$update public.products set zone_id = 'b0000000-0000-4000-8000-000000000011'$$,
  'stranger group 2: moving every product runs, on own products only'
);

select tests.authenticate_as('shopper');

select results_eq(
  $$select name from public.shopping_lists$$,
  array['Weekly']::text[],
  'stranger group 2: shopper list still reads Weekly'
);
select results_eq(
  $$select name from public.stores$$,
  array['Corner shop']::text[],
  'stranger group 2: shopper store still reads Corner shop'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Dairy', 'Bakery', 'Produce']::text[],
  'stranger group 2: shopper route still reads Dairy, Bakery, Produce'
);
select results_eq(
  $$select p.name, i.quantity
      from public.list_items i join public.products p on p.id = i.product_id$$,
  $$values ('Milk'::text, '2'::text)$$,
  'stranger group 2: shopper items still read Milk, 2'
);
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values ('bought'::text, now() - interval '1 hour')$$,
  'stranger group 2: shopper item is still bought an hour ago'
);
select results_eq(
  $$select p.name, z.name
      from public.products p join public.zones z on z.id = p.zone_id
     order by p.name$$,
  $$values ('Eggs'::text, 'Dairy'::text), ('Milk', 'Dairy')$$,
  'stranger group 2: shopper products are still in Dairy'
);

-- Group 3: attach and ownership ------------------------------------------------------------------------

select tests.authenticate_as('stranger');

select throws_ok(
  $$insert into public.shopping_lists (name, user_id) values ('Planted', tests.get_supabase_uid('shopper'))$$,
  null::char(5), null,
  'stranger group 3: creating a list owned by shopper is refused'
);
select throws_ok(
  $$insert into public.stores (name, user_id) values ('Planted shop', tests.get_supabase_uid('storeless'))$$,
  null::char(5), null,
  'stranger group 3: creating a store owned by storeless is refused'
);
-- In the stranger's own store, so the zones insert policy refuses first. The composite foreign key
-- (store_id, user_id) backs it: a zone's owner always matches its store's owner.
select throws_ok(
  $$insert into public.zones (store_id, name, user_id)
    values ('b0000000-0000-4000-8000-000000000001', 'Planted', tests.get_supabase_uid('shopper'))$$,
  null::char(5), null,
  'stranger group 3: creating a zone owned by shopper in own store is refused'
);
select throws_ok(
  $$insert into public.zones (store_id, name) values ('a0000000-0000-4000-8000-000000000001', 'Planted')$$,
  null::char(5), null,
  'stranger group 3: adding own zone to shopper store is refused'
);
select throws_ok(
  $$insert into public.shopping_lists (name, store_id)
    values ('Planted', 'a0000000-0000-4000-8000-000000000001')$$,
  null::char(5), null,
  'stranger group 3: creating own list for shopper store is refused'
);
select throws_ok(
  $$update public.shopping_lists set store_id = 'a0000000-0000-4000-8000-000000000001'
     where id = 'b0000000-0000-4000-8000-000000000021'$$,
  null::char(5), null,
  'stranger group 3: moving own list to shopper store is refused'
);
select throws_ok(
  $$update public.shopping_lists set user_id = tests.get_supabase_uid('shopper')
     where id = 'b0000000-0000-4000-8000-000000000022'$$,
  null::char(5), null,
  'stranger group 3: handing own storeless list Loose to shopper is refused'
);
select throws_ok(
  $$update public.zones set store_id = 'a0000000-0000-4000-8000-000000000001'
     where id = 'b0000000-0000-4000-8000-000000000011'$$,
  null::char(5), null,
  'stranger group 3: moving own zone to shopper store is refused'
);
select throws_ok(
  $$update public.stores set user_id = tests.get_supabase_uid('shopper')
     where id = 'b0000000-0000-4000-8000-000000000001'$$,
  null::char(5), null,
  'stranger group 3: handing own store to shopper is refused'
);
-- Every id belongs to the shopper, so the foreign keys hold and only the insert policies can refuse.
select throws_ok(
  $$insert into public.products (name, zone_id, user_id)
    values ('Planted', 'a0000000-0000-4000-8000-000000000011', tests.get_supabase_uid('shopper'))$$,
  null::char(5), null,
  'stranger group 3: creating a product owned by shopper is refused'
);
select throws_ok(
  $$insert into public.list_items (list_id, product_id, user_id)
    values ('a0000000-0000-4000-8000-000000000021',
            'a0000000-0000-4000-8000-000000000032', tests.get_supabase_uid('shopper'))$$,
  null::char(5), null,
  'stranger group 3: creating an item owned by shopper is refused'
);
-- Own rows pointing at the shopper's: only the composite foreign keys can refuse.
select throws_ok(
  $$insert into public.products (name, zone_id) values ('Planted', 'a0000000-0000-4000-8000-000000000011')$$,
  null::char(5), null,
  'stranger group 3: putting own product in shopper zone is refused'
);
select throws_ok(
  $$update public.products set zone_id = 'a0000000-0000-4000-8000-000000000011'
     where id = 'b0000000-0000-4000-8000-000000000032'$$,
  null::char(5), null,
  'stranger group 3: moving own product to shopper zone is refused'
);
select throws_ok(
  $$insert into public.list_items (list_id, product_id)
    values ('a0000000-0000-4000-8000-000000000021', 'b0000000-0000-4000-8000-000000000032')$$,
  null::char(5), null,
  'stranger group 3: putting own product on shopper list is refused'
);
select throws_ok(
  $$insert into public.list_items (list_id, product_id)
    values ('b0000000-0000-4000-8000-000000000021', 'a0000000-0000-4000-8000-000000000032')$$,
  null::char(5), null,
  'stranger group 3: putting shopper product on own list is refused'
);

-- service_role reads past RLS, so a row the stranger attached to the shopper is seen here.
select tests.authenticate_as_service_role();

select is(
  (select count(*) from public.stores where user_id = tests.get_supabase_uid('shopper')),
  1::bigint,
  'stranger group 3: shopper still owns exactly one store'
);
select is(
  (select count(*) from public.stores where user_id = tests.get_supabase_uid('storeless')),
  0::bigint,
  'stranger group 3: storeless still owns no store'
);
select results_eq(
  $$select name from public.zones
     where store_id = 'a0000000-0000-4000-8000-000000000001'
        or user_id = tests.get_supabase_uid('shopper')
     order by position$$,
  array['Dairy', 'Bakery', 'Produce']::text[],
  'stranger group 3: shopper store and account hold only Dairy, Bakery, Produce'
);
select results_eq(
  $$select name from public.shopping_lists
     where store_id = 'a0000000-0000-4000-8000-000000000001'
        or user_id = tests.get_supabase_uid('shopper')$$,
  array['Weekly']::text[],
  'stranger group 3: shopper store and account hold only the Weekly list'
);
select results_eq(
  $$select name from public.products
     where zone_id = 'a0000000-0000-4000-8000-000000000011'
        or user_id = tests.get_supabase_uid('shopper')
     order by name$$,
  array['Eggs', 'Milk']::text[],
  'stranger group 3: shopper zone and account hold only Eggs, Milk'
);
select results_eq(
  $$select id from public.list_items
     where list_id = 'a0000000-0000-4000-8000-000000000021'
        or product_id in ('a0000000-0000-4000-8000-000000000031', 'a0000000-0000-4000-8000-000000000032')
        or user_id = tests.get_supabase_uid('shopper')$$,
  array['a0000000-0000-4000-8000-000000000041']::uuid[],
  'stranger group 3: shopper list, products and account hold only the Milk item'
);
select results_eq(
  $$select user_id, store_id from public.shopping_lists where id = 'b0000000-0000-4000-8000-000000000021'$$,
  $$select tests.get_supabase_uid('stranger'), 'b0000000-0000-4000-8000-000000000001'::uuid$$,
  'stranger group 3: stranger list Mine still belongs to stranger and stranger store'
);

-- Group 4: functions -----------------------------------------------------------------------------------
-- The route is checked after each move: an up followed by a down would cancel out.

select tests.authenticate_as('stranger');
select throws_ok(
  $$select public.move_zone('a0000000-0000-4000-8000-000000000012', 'up')$$,
  null::char(5), null,
  'stranger group 4: move_zone on shopper zone (up) is refused'
);

select tests.authenticate_as('shopper');
select results_eq(
  $$select name from public.zones order by position$$,
  array['Dairy', 'Bakery', 'Produce']::text[],
  'stranger group 4: shopper route still reads Dairy, Bakery, Produce after up'
);

select tests.authenticate_as('stranger');
select throws_ok(
  $$select public.move_zone('a0000000-0000-4000-8000-000000000012', 'down')$$,
  null::char(5), null,
  'stranger group 4: move_zone on shopper zone (down) is refused'
);

select tests.authenticate_as('shopper');
select results_eq(
  $$select name from public.zones order by position$$,
  array['Dairy', 'Bakery', 'Produce']::text[],
  'stranger group 4: shopper route still reads Dairy, Bakery, Produce after down'
);

select tests.authenticate_as('stranger');
select throws_ok(
  $$select public.add_list_item('a0000000-0000-4000-8000-000000000021', 'Peas')$$,
  null::char(5), null,
  'stranger group 4: add_list_item on shopper list is refused'
);
select throws_ok(
  $$select public.add_list_item(
      'b0000000-0000-4000-8000-000000000021', 'Planted',
      p_zone_id => 'a0000000-0000-4000-8000-000000000011'
    )$$,
  null::char(5), null,
  'stranger group 4: add_list_item with shopper zone is refused'
);
select is(
  public.set_item_mark('a0000000-0000-4000-8000-000000000041', 'unavailable', now()),
  false,
  'stranger group 4: set_item_mark on shopper item returns false'
);
select throws_ok(
  $$select public.set_product_zone(
      'a0000000-0000-4000-8000-000000000031', 'b0000000-0000-4000-8000-000000000011'
    )$$,
  null::char(5), null,
  'stranger group 4: set_product_zone on shopper product is refused'
);
select throws_ok(
  $$select public.set_product_zone('a0000000-0000-4000-8000-000000000031', p_new_zone_name => 'Planted')$$,
  null::char(5), null,
  'stranger group 4: set_product_zone on shopper product with a new zone is refused'
);
select throws_ok(
  $$select public.set_product_zone(
      'b0000000-0000-4000-8000-000000000032', 'a0000000-0000-4000-8000-000000000011'
    )$$,
  null::char(5), null,
  'stranger group 4: set_product_zone with shopper zone is refused'
);
select results_eq(
  $$select name from public.zones$$,
  array['Frozen']::text[],
  'stranger group 4: the refused calls created no zone'
);

select tests.authenticate_as('shopper');
select results_eq(
  $$select p.name, i.quantity
      from public.list_items i join public.products p on p.id = i.product_id$$,
  $$values ('Milk'::text, '2'::text)$$,
  'stranger group 4: shopper items still read Milk, 2'
);
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values ('bought'::text, now() - interval '1 hour')$$,
  'stranger group 4: shopper item is still bought an hour ago'
);
select results_eq(
  $$select p.name, z.name
      from public.products p join public.zones z on z.id = p.zone_id
     order by p.name$$,
  $$values ('Eggs'::text, 'Dairy'::text), ('Milk', 'Dairy')$$,
  'stranger group 4: shopper products are still in Dairy'
);

select * from finish();
rollback;
