-- Risk #1: the route order is owned by the database. Appending a zone (zones_set_position trigger),
-- moving it up or down (public.move_zone) and deleting it must keep every zone of a store in one
-- unambiguous route order. Each scenario signs in as its own shopper with its own store and edits
-- zones through the same entry points the app uses: a plain insert, move_zone, and a plain delete.
-- Gaps after a delete are allowed by design, so the suite checks the order of names and that
-- positions are unique, never the position values themselves. Expected orders are written by hand.
begin;
select plan(22);

select tests.create_supabase_user('append_empty');
select tests.create_supabase_user('first_up');
select tests.create_supabase_user('last_down');
select tests.create_supabase_user('middle_moves');
select tests.create_supabase_user('gap_move');
select tests.create_supabase_user('gap_append');
select tests.create_supabase_user('last_append');
select tests.create_supabase_user('only_append');
select tests.create_supabase_user('bad_input');

-- 1. Append to an empty store -----------------------------------------------------------------

select tests.authenticate_as('append_empty');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Produce');

select results_eq(
  $$select name from public.zones where store_id = (select id from public.stores) order by position$$,
  array['Dairy', 'Bakery', 'Produce']::text[],
  'append to empty store: route reads Dairy, Bakery, Produce'
);
select is(
  (select count(distinct position) from public.zones where store_id = (select id from public.stores)),
  (select count(*) from public.zones where store_id = (select id from public.stores)),
  'append to empty store: positions are unique'
);

-- 2. Supplied position ignored (continues scenario 1) -------------------------------------------

insert into public.zones (store_id, name, position) values ((select id from public.stores), 'Frozen', 1);

select results_eq(
  $$select name from public.zones where store_id = (select id from public.stores) order by position$$,
  array['Dairy', 'Bakery', 'Produce', 'Frozen']::text[],
  'supplied position ignored: route reads Dairy, Bakery, Produce, Frozen'
);
select is(
  (select count(distinct position) from public.zones where store_id = (select id from public.stores)),
  (select count(*) from public.zones where store_id = (select id from public.stores)),
  'supplied position ignored: positions are unique'
);

-- 3. First zone up is a no-op ------------------------------------------------------------------

select tests.authenticate_as('first_up');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Produce');

select public.move_zone(
  (select id from public.zones where name = 'Dairy' and store_id = (select id from public.stores)),
  'up'
);

select results_eq(
  $$select name from public.zones where store_id = (select id from public.stores) order by position$$,
  array['Dairy', 'Bakery', 'Produce']::text[],
  'first zone up: route reads Dairy, Bakery, Produce'
);
select is(
  (select count(distinct position) from public.zones where store_id = (select id from public.stores)),
  (select count(*) from public.zones where store_id = (select id from public.stores)),
  'first zone up: positions are unique'
);

-- 4. Last zone down is a no-op -----------------------------------------------------------------

select tests.authenticate_as('last_down');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Produce');

select public.move_zone(
  (select id from public.zones where name = 'Produce' and store_id = (select id from public.stores)),
  'down'
);

select results_eq(
  $$select name from public.zones where store_id = (select id from public.stores) order by position$$,
  array['Dairy', 'Bakery', 'Produce']::text[],
  'last zone down: route reads Dairy, Bakery, Produce'
);
select is(
  (select count(distinct position) from public.zones where store_id = (select id from public.stores)),
  (select count(*) from public.zones where store_id = (select id from public.stores)),
  'last zone down: positions are unique'
);

-- 5. Middle moves ------------------------------------------------------------------------------

select tests.authenticate_as('middle_moves');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Produce');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Frozen');

select public.move_zone(
  (select id from public.zones where name = 'Produce' and store_id = (select id from public.stores)),
  'up'
);
select public.move_zone(
  (select id from public.zones where name = 'Dairy' and store_id = (select id from public.stores)),
  'down'
);

select results_eq(
  $$select name from public.zones where store_id = (select id from public.stores) order by position$$,
  array['Produce', 'Dairy', 'Bakery', 'Frozen']::text[],
  'middle moves: route reads Produce, Dairy, Bakery, Frozen'
);
select is(
  (select count(distinct position) from public.zones where store_id = (select id from public.stores)),
  (select count(*) from public.zones where store_id = (select id from public.stores)),
  'middle moves: positions are unique'
);

-- 6. Delete middle, then move across the gap ---------------------------------------------------

select tests.authenticate_as('gap_move');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Produce');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Frozen');

delete from public.zones where name = 'Bakery' and store_id = (select id from public.stores);

select public.move_zone(
  (select id from public.zones where name = 'Produce' and store_id = (select id from public.stores)),
  'up'
);
select public.move_zone(
  (select id from public.zones where name = 'Dairy' and store_id = (select id from public.stores)),
  'down'
);

select results_eq(
  $$select name from public.zones where store_id = (select id from public.stores) order by position$$,
  array['Produce', 'Frozen', 'Dairy']::text[],
  'gap move: route reads Produce, Frozen, Dairy'
);
select is(
  (select count(distinct position) from public.zones where store_id = (select id from public.stores)),
  (select count(*) from public.zones where store_id = (select id from public.stores)),
  'gap move: positions are unique'
);

-- 7. Delete middle, then append ----------------------------------------------------------------

select tests.authenticate_as('gap_append');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Produce');

delete from public.zones where name = 'Bakery' and store_id = (select id from public.stores);

insert into public.zones (store_id, name) values ((select id from public.stores), 'Frozen');

select public.move_zone(
  (select id from public.zones where name = 'Frozen' and store_id = (select id from public.stores)),
  'up'
);

select results_eq(
  $$select name from public.zones where store_id = (select id from public.stores) order by position$$,
  array['Dairy', 'Frozen', 'Produce']::text[],
  'gap append: route reads Dairy, Frozen, Produce'
);
select is(
  (select count(distinct position) from public.zones where store_id = (select id from public.stores)),
  (select count(*) from public.zones where store_id = (select id from public.stores)),
  'gap append: positions are unique'
);

-- 8. Delete last, then append ------------------------------------------------------------------

select tests.authenticate_as('last_append');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Produce');

delete from public.zones where name = 'Produce' and store_id = (select id from public.stores);

insert into public.zones (store_id, name) values ((select id from public.stores), 'Frozen');

select results_eq(
  $$select name from public.zones where store_id = (select id from public.stores) order by position$$,
  array['Dairy', 'Bakery', 'Frozen']::text[],
  'delete last then append: route reads Dairy, Bakery, Frozen'
);
select is(
  (select count(distinct position) from public.zones where store_id = (select id from public.stores)),
  (select count(*) from public.zones where store_id = (select id from public.stores)),
  'delete last then append: positions are unique'
);

-- 9. Delete the only zone, then append ---------------------------------------------------------

select tests.authenticate_as('only_append');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');

delete from public.zones where name = 'Dairy' and store_id = (select id from public.stores);

insert into public.zones (store_id, name) values ((select id from public.stores), 'Frozen');

select results_eq(
  $$select name from public.zones where store_id = (select id from public.stores) order by position$$,
  array['Frozen']::text[],
  'delete only zone then append: route reads Frozen'
);
select is(
  (select count(distinct position) from public.zones where store_id = (select id from public.stores)),
  (select count(*) from public.zones where store_id = (select id from public.stores)),
  'delete only zone then append: positions are unique'
);

-- 10. Invalid direction ------------------------------------------------------------------------

select tests.authenticate_as('bad_input');
insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');

select throws_ok(
  $$select public.move_zone(
    (select id from public.zones where name = 'Bakery' and store_id = (select id from public.stores)),
    'left'
  )$$,
  '22023',
  null,
  'invalid direction: move_zone refuses ''left'' with 22023'
);

select results_eq(
  $$select name from public.zones where store_id = (select id from public.stores) order by position$$,
  array['Dairy', 'Bakery']::text[],
  'invalid direction: route still reads Dairy, Bakery'
);
select is(
  (select count(distinct position) from public.zones where store_id = (select id from public.stores)),
  (select count(*) from public.zones where store_id = (select id from public.stores)),
  'invalid direction: positions are unique'
);

-- 11. Unknown zone (same shopper as scenario 10) -----------------------------------------------

select throws_ok(
  $$select public.move_zone(gen_random_uuid(), 'up')$$,
  'PT404',
  null,
  'unknown zone: move_zone refuses a missing zone with PT404'
);

select * from finish();
rollback;
