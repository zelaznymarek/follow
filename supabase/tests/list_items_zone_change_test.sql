-- Risk #5: no item may be lost, repeated or changed when a zone is renamed, moved or deleted, wherever the
-- zone is on the route. Items reach their zone through their product, and a foreign key refuses deleting a
-- zone that products use. That says nothing about a zone whose products moved away first, so every kind of
-- change is followed by reading both lists in full.
-- One shopper makes the changes one after another, as the app does. Expected rows are written by hand from
-- the steps, in route order.
begin;
select plan(13);

select tests.create_supabase_user('shopper');
select tests.authenticate_as('shopper');

-- What both lists hold, in the order the app shows it: by the zone's place on the route.
prepare items_shown as
  select l.name, p.name, i.quantity, i.mark, z.name
    from public.list_items i
    join public.shopping_lists l on l.id = i.list_id
    join public.products p on p.id = i.product_id
    join public.zones z on z.id = p.zone_id
   order by l.name, z.position, p.name;

-- 1. Setup: Milk is on both lists, Bakery is unused, Soap is remembered but on no list -----------------

insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Produce');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Household');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Frozen');
insert into public.shopping_lists (name) values ('Weekly');
insert into public.shopping_lists (name) values ('Party');

select public.add_list_item(
  (select id from public.shopping_lists where name = 'Weekly'), 'Milk', '2',
  (select id from public.zones where name = 'Dairy')
);
select public.add_list_item(
  (select id from public.shopping_lists where name = 'Weekly'), 'Butter', null,
  (select id from public.zones where name = 'Dairy')
);
select public.add_list_item(
  (select id from public.shopping_lists where name = 'Weekly'), 'Apples', null,
  (select id from public.zones where name = 'Produce')
);
select public.add_list_item(
  (select id from public.shopping_lists where name = 'Weekly'), 'Peas', null,
  (select id from public.zones where name = 'Frozen')
);
select public.add_list_item((select id from public.shopping_lists where name = 'Party'), 'Milk', '6');
select public.set_item_mark(
  (select id from public.list_items where quantity = '2'), 'bought', now() - interval '1 minute'
);

select public.add_list_item(
  (select id from public.shopping_lists where name = 'Weekly'), 'Soap', null,
  (select id from public.zones where name = 'Household')
);
delete from public.list_items where product_id = (select id from public.products where name = 'Soap');

select results_eq(
  'items_shown',
  $$values ('Party'::text, 'Milk'::text, '6'::text, null::text, 'Dairy'::text),
           ('Weekly', 'Butter', null, null, 'Dairy'),
           ('Weekly', 'Milk', '2', 'bought', 'Dairy'),
           ('Weekly', 'Apples', null, null, 'Produce'),
           ('Weekly', 'Peas', null, null, 'Frozen')$$,
  'setup: both lists read back'
);

-- 2. Renaming a zone in use -----------------------------------------------------------------------------

select results_eq(
  $$update public.zones set name = 'Chilled' where name = 'Dairy' returning name$$,
  array['Chilled']::text[],
  'rename: Dairy is now Chilled'
);
select results_eq(
  'items_shown',
  $$values ('Party'::text, 'Milk'::text, '6'::text, null::text, 'Chilled'::text),
           ('Weekly', 'Butter', null, null, 'Chilled'),
           ('Weekly', 'Milk', '2', 'bought', 'Chilled'),
           ('Weekly', 'Apples', null, null, 'Produce'),
           ('Weekly', 'Peas', null, null, 'Frozen')$$,
  'rename: every item is there once, under the new name'
);

-- 3. Moving zones in use to both ends of the route --------------------------------------------------------

select public.move_zone((select id from public.zones where name = 'Frozen'), 'up');
select public.move_zone((select id from public.zones where name = 'Frozen'), 'up');
select public.move_zone((select id from public.zones where name = 'Frozen'), 'up');
select public.move_zone((select id from public.zones where name = 'Frozen'), 'up');

select results_eq(
  'items_shown',
  $$values ('Party'::text, 'Milk'::text, '6'::text, null::text, 'Chilled'::text),
           ('Weekly', 'Peas', null, null, 'Frozen'),
           ('Weekly', 'Butter', null, null, 'Chilled'),
           ('Weekly', 'Milk', '2', 'bought', 'Chilled'),
           ('Weekly', 'Apples', null, null, 'Produce')$$,
  'last zone to first: every item is there once, Peas come first'
);

select public.move_zone((select id from public.zones where name = 'Chilled'), 'down');
select public.move_zone((select id from public.zones where name = 'Chilled'), 'down');
select public.move_zone((select id from public.zones where name = 'Chilled'), 'down');

-- The route is now Frozen, Bakery, Produce, Household, Chilled.
select results_eq(
  'items_shown',
  $$values ('Party'::text, 'Milk'::text, '6'::text, null::text, 'Chilled'::text),
           ('Weekly', 'Peas', null, null, 'Frozen'),
           ('Weekly', 'Apples', null, null, 'Produce'),
           ('Weekly', 'Butter', null, null, 'Chilled'),
           ('Weekly', 'Milk', '2', 'bought', 'Chilled')$$,
  'zone moved to last: every item is there once, Butter and Milk come last'
);

-- 4. Deleting a zone whose products are on lists: refused ---------------------------------------------------

select throws_ok(
  $$delete from public.zones where name = 'Chilled'$$,
  '23503', null,
  'delete a zone in use: refused as a foreign-key violation'
);
select results_eq(
  'items_shown',
  $$values ('Party'::text, 'Milk'::text, '6'::text, null::text, 'Chilled'::text),
           ('Weekly', 'Peas', null, null, 'Frozen'),
           ('Weekly', 'Apples', null, null, 'Produce'),
           ('Weekly', 'Butter', null, null, 'Chilled'),
           ('Weekly', 'Milk', '2', 'bought', 'Chilled')$$,
  'delete a zone in use: every item is still there'
);

-- 5. Deleting a zone used only by a product that is on no list: refused ---------------------------------------

select throws_ok(
  $$delete from public.zones where name = 'Household'$$,
  '23503', null,
  'delete the zone of a remembered product: refused as a foreign-key violation'
);
select results_eq(
  'items_shown',
  $$values ('Party'::text, 'Milk'::text, '6'::text, null::text, 'Chilled'::text),
           ('Weekly', 'Peas', null, null, 'Frozen'),
           ('Weekly', 'Apples', null, null, 'Produce'),
           ('Weekly', 'Butter', null, null, 'Chilled'),
           ('Weekly', 'Milk', '2', 'bought', 'Chilled')$$,
  'delete the zone of a remembered product: every item is still there'
);

-- 6. Deleting an unused zone between used ones ------------------------------------------------------------------

select results_eq(
  $$delete from public.zones where name = 'Bakery' returning name$$,
  array['Bakery']::text[],
  'delete an unused zone: allowed'
);
select results_eq(
  'items_shown',
  $$values ('Party'::text, 'Milk'::text, '6'::text, null::text, 'Chilled'::text),
           ('Weekly', 'Peas', null, null, 'Frozen'),
           ('Weekly', 'Apples', null, null, 'Produce'),
           ('Weekly', 'Butter', null, null, 'Chilled'),
           ('Weekly', 'Milk', '2', 'bought', 'Chilled')$$,
  'delete an unused zone: every item is there once, in the same order across the gap'
);

-- 7. Moving every product out of a zone, then deleting it ----------------------------------------------------------

select public.set_product_zone(
  (select id from public.products where name = 'Milk'), (select id from public.zones where name = 'Produce')
);
select public.set_product_zone(
  (select id from public.products where name = 'Butter'), (select id from public.zones where name = 'Frozen')
);

select results_eq(
  $$delete from public.zones where name = 'Chilled' returning name$$,
  array['Chilled']::text[],
  'delete an emptied zone: allowed'
);
select results_eq(
  'items_shown',
  $$values ('Party'::text, 'Milk'::text, '6'::text, null::text, 'Produce'::text),
           ('Weekly', 'Butter', null, null, 'Frozen'),
           ('Weekly', 'Peas', null, null, 'Frozen'),
           ('Weekly', 'Apples', null, null, 'Produce'),
           ('Weekly', 'Milk', '2', 'bought', 'Produce')$$,
  'delete an emptied zone: every item is there once, in its new zone'
);

select * from finish();
rollback;
