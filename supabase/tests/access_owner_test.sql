-- Risk #3: after all migrations, the signed-in owner can still do everything the app's data modules
-- ask of the database (src/lib/store.ts, src/lib/shopping-lists.ts,
-- src/lib/products.ts, src/lib/list-items.ts), and anon gets nothing. Every
-- step runs the SQL behind one app call and asserts the rows it returns: a broken policy returns an
-- empty result with no error, so "no error" alone would pass. A dropped grant fails the same
-- assertions with an error. Expected values are written by hand from the steps.
-- The store and zones get fixed ids so anon can aim at real rows it cannot look up; otherwise the
-- statements match the app's (the database fills user_id, position and the list's store_id).
-- Refusals assert "any error" and are followed by a check that the owner's data is intact.
begin;
select plan(50);

select tests.create_supabase_user('owner');
select tests.authenticate_as('owner');

-- 1. Store and zones (src/lib/store.ts) ------------------------------------------------------------

select results_eq(
  $$insert into public.stores (id, name) values ('5a000000-0000-4000-8000-000000000001', 'Corner shop')
    returning name$$,
  array['Corner shop']::text[],
  'createStore: insert returns the new store name'
);
select is(
  (select user_id from public.stores),
  tests.get_supabase_uid('owner'),
  'createStore: the store belongs to the owner'
);

select results_eq(
  $$insert into public.zones (id, store_id, name)
    values ('5a000000-0000-4000-8000-000000000011', '5a000000-0000-4000-8000-000000000001', 'Dairy')
    returning name$$,
  array['Dairy']::text[],
  'addZone: insert returns Dairy'
);
select results_eq(
  $$insert into public.zones (id, store_id, name)
    values ('5a000000-0000-4000-8000-000000000012', '5a000000-0000-4000-8000-000000000001', 'Bakery')
    returning name$$,
  array['Bakery']::text[],
  'addZone: insert returns Bakery'
);
select results_eq(
  $$insert into public.zones (id, store_id, name)
    values ('5a000000-0000-4000-8000-000000000013', '5a000000-0000-4000-8000-000000000001', 'Produce')
    returning name$$,
  array['Produce']::text[],
  'addZone: insert returns Produce'
);

select results_eq(
  $$select s.name, z.name
      from public.stores s
      join public.zones z on z.store_id = s.id
     order by z.position$$,
  $$values ('Corner shop'::text, 'Dairy'::text), ('Corner shop', 'Bakery'), ('Corner shop', 'Produce')$$,
  'fetchStore: the store reads back with its zones in route order'
);

select results_eq(
  $$select name from public.zones where id = '5a000000-0000-4000-8000-000000000012'$$,
  array['Bakery']::text[],
  'fetchZone: one zone reads back by id'
);

select results_eq(
  $$update public.stores set name = 'Market' where id = '5a000000-0000-4000-8000-000000000001'
    returning name$$,
  array['Market']::text[],
  'renameStore: update returns the new name'
);

select results_eq(
  $$update public.zones set name = 'Bread' where id = '5a000000-0000-4000-8000-000000000012'
    returning name$$,
  array['Bread']::text[],
  'renameZone: update returns the new name'
);

select lives_ok(
  $$select public.move_zone('5a000000-0000-4000-8000-000000000013', 'up')$$,
  'moveZone: the owner can call move_zone'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Dairy', 'Produce', 'Bread']::text[],
  'moveZone: route reads Dairy, Produce, Bread'
);

select results_eq(
  $$delete from public.zones where id = '5a000000-0000-4000-8000-000000000012' returning name$$,
  array['Bread']::text[],
  'deleteZone: delete reports the deleted zone'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Dairy', 'Produce']::text[],
  'deleteZone: route reads Dairy, Produce'
);

-- 2. Shopping lists (src/lib/shopping-lists.ts) ----------------------------------------------------
-- now() is fixed inside the transaction, so both lists share created_at and fetchLists' order
-- falls back to random ids: compare as sets.

select results_eq(
  $$insert into public.shopping_lists (name) values ('Weekly') returning name, store_id$$,
  $$values ('Weekly'::text, '5a000000-0000-4000-8000-000000000001'::uuid)$$,
  'createList: insert returns Weekly, recorded for the owner''s store'
);
select results_eq(
  $$insert into public.shopping_lists (name) values (null) returning name, store_id$$,
  $$values (null::text, '5a000000-0000-4000-8000-000000000001'::uuid)$$,
  'createList: an unnamed list is returned with the owner''s store'
);

select set_eq(
  $$select name from public.shopping_lists$$,
  $$values ('Weekly'::text), (null::text)$$,
  'fetchLists: both lists read back'
);

select results_eq(
  $$select name from public.shopping_lists
     where id = (select id from public.shopping_lists where name = 'Weekly')$$,
  array['Weekly']::text[],
  'fetchList: one list reads back by id'
);

select results_eq(
  $$delete from public.shopping_lists
     where id = (select id from public.shopping_lists where name = 'Weekly')
    returning name$$,
  array['Weekly']::text[],
  'deleteList: delete reports the deleted list'
);
select set_eq(
  $$select name from public.shopping_lists$$,
  $$values (null::text)$$,
  'deleteList: only the unnamed list is left'
);

-- 3. Products and list items (src/lib/products.ts, src/lib/list-items.ts) ---------------------------
-- Only the unnamed list is left, so it is the one the items go on.

select results_eq(
  $$select public.add_list_item((select id from public.shopping_lists), 'Milk', '2', '5a000000-0000-4000-8000-000000000011') is not null$$,
  array[true],
  'addListItem: the owner gets the new item id'
);
select results_eq(
  $$select name, zone_id from public.products$$,
  $$values ('Milk'::text, '5a000000-0000-4000-8000-000000000011'::uuid)$$,
  'fetchProducts: Milk reads back with its zone'
);
select results_eq(
  $$select i.quantity, p.name, z.name
      from public.list_items i
      join public.products p on p.id = i.product_id
      join public.zones z on z.id = p.zone_id
     where i.list_id = (select id from public.shopping_lists)$$,
  $$values ('2'::text, 'Milk'::text, 'Dairy'::text)$$,
  'fetchListItems: the item reads back with its product and zone'
);
select results_eq(
  $$select name from public.set_product_zone(
      (select id from public.products), '5a000000-0000-4000-8000-000000000013'
    )$$,
  array['Produce']::text[],
  'setProductZone: the owner gets the new zone'
);
select results_eq(
  $$select p.name, z.name
      from public.list_items i
      join public.products p on p.id = i.product_id
      join public.zones z on z.id = p.zone_id$$,
  $$values ('Milk'::text, 'Produce'::text)$$,
  'setProductZone: the item reads back in the new zone'
);
select results_eq(
  $$update public.list_items set quantity = '300g' returning quantity$$,
  array['300g']::text[],
  'setItemQuantity: update returns the new quantity'
);
select results_eq(
  $$select public.set_item_mark((select id from public.list_items), 'bought', now() - interval '1 minute')$$,
  array[true],
  'sendItemMark: the owner can mark the item'
);
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values ('bought'::text, now() - interval '1 minute')$$,
  'sendItemMark: the mark reads back with its time'
);
select results_eq(
  $$delete from public.list_items returning quantity$$,
  array['300g']::text[],
  'removeListItem: delete reports the removed item'
);
select results_eq(
  $$select name from public.products$$,
  array['Milk']::text[],
  'removeListItem: the product is still remembered'
);

insert into public.shopping_lists (name) values ('Party');
select public.add_list_item((select id from public.shopping_lists where name = 'Party'), 'Milk');

select results_eq(
  $$delete from public.shopping_lists where name = 'Party' returning name$$,
  array['Party']::text[],
  'deleteList: a list with items can be deleted'
);
select is_empty(
  $$select id from public.list_items$$,
  'deleteList: its items are gone'
);

-- 4. Store deletion is out of scope: no grant, no policy -------------------------------------------

select throws_ok(
  $$delete from public.stores$$,
  null::char(5), null,
  'store delete: refused for the owner'
);
select results_eq(
  $$select name from public.stores$$,
  array['Market']::text[],
  'store delete: the store is still there'
);

-- 5. anon gets nothing -----------------------------------------------------------------------------

select tests.clear_authentication();

select throws_ok(
  $$select * from public.stores$$,
  null::char(5), null,
  'anon: reading stores is refused'
);
select throws_ok(
  $$select * from public.zones$$,
  null::char(5), null,
  'anon: reading zones is refused'
);
select throws_ok(
  $$select * from public.shopping_lists$$,
  null::char(5), null,
  'anon: reading shopping_lists is refused'
);
select throws_ok(
  $$insert into public.stores (name) values ('Anon shop')$$,
  null::char(5), null,
  'anon: creating a store is refused'
);
select throws_ok(
  $$insert into public.zones (store_id, name) values ('5a000000-0000-4000-8000-000000000001', 'Frozen')$$,
  null::char(5), null,
  'anon: adding a zone to the owner''s store is refused'
);
select throws_ok(
  $$insert into public.shopping_lists (name) values ('Anon list')$$,
  null::char(5), null,
  'anon: creating a list is refused'
);
select throws_ok(
  $$select public.move_zone('5a000000-0000-4000-8000-000000000011', 'down')$$,
  null::char(5), null,
  'anon: move_zone on the owner''s zone is refused'
);
select throws_ok(
  $$select * from public.products$$,
  null::char(5), null,
  'anon: reading products is refused'
);
select throws_ok(
  $$select * from public.list_items$$,
  null::char(5), null,
  'anon: reading list_items is refused'
);
select throws_ok(
  $$insert into public.products (name, zone_id) values ('Anon product', '5a000000-0000-4000-8000-000000000011')$$,
  null::char(5), null,
  'anon: creating a product is refused'
);
select throws_ok(
  $$select public.add_list_item(gen_random_uuid(), 'Milk')$$,
  null::char(5), null,
  'anon: add_list_item is refused'
);
select throws_ok(
  $$select public.set_item_mark(gen_random_uuid(), 'bought', now())$$,
  null::char(5), null,
  'anon: set_item_mark is refused'
);
select throws_ok(
  $$select public.set_product_zone(gen_random_uuid(), '5a000000-0000-4000-8000-000000000011')$$,
  null::char(5), null,
  'anon: set_product_zone is refused'
);

select tests.authenticate_as('owner');

select results_eq(
  $$select name from public.zones order by position$$,
  array['Dairy', 'Produce']::text[],
  'anon: owner route still reads Dairy, Produce'
);
select results_eq(
  $$select name from public.stores$$,
  array['Market']::text[],
  'anon: owner store still reads Market'
);
select set_eq(
  $$select name from public.shopping_lists$$,
  $$values (null::text)$$,
  'anon: owner lists unchanged'
);
select results_eq(
  $$select name from public.products$$,
  array['Milk']::text[],
  'anon: owner products still read Milk'
);

select * from finish();
rollback;
