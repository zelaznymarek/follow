-- FR-025 (roadmap S-08): what a user saved in one session is there in a new session of the same account,
-- as on a new phone: the store, its zones in the order the user set, and the remembered products with
-- their zones. It must not depend on lists, which FR-025 does not require to be restored.
-- The route differs from both the order added and the alphabetical order. Expected values are written by
-- hand from the steps.
begin;
select plan(7);

select tests.create_supabase_user('mover');

-- 1. The old phone ---------------------------------------------------------------------------------

select tests.authenticate_as('mover');

insert into public.stores (name) values ('Corner shop');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Dairy');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Bakery');
insert into public.zones (store_id, name) values ((select id from public.stores), 'Produce');

-- Produce goes first: Produce, Dairy, Bakery.
select public.move_zone((select id from public.zones where name = 'Produce'), 'up');
select public.move_zone((select id from public.zones where name = 'Produce'), 'up');

insert into public.shopping_lists (name) values ('Weekly');
select public.add_list_item(
  (select id from public.shopping_lists), 'Milk', null, (select id from public.zones where name = 'Dairy')
);
select public.add_list_item(
  (select id from public.shopping_lists), 'Apples', null, (select id from public.zones where name = 'Produce')
);
-- Bread is remembered in Dairy first and then moved to Bakery.
select public.add_list_item(
  (select id from public.shopping_lists), 'Bread', null, (select id from public.zones where name = 'Dairy')
);
select public.set_product_zone(
  (select id from public.products where name = 'Bread'), (select id from public.zones where name = 'Bakery')
);

-- 2. The new phone, before and after signing in ----------------------------------------------------

select tests.clear_authentication();

select throws_ok(
  $$select name from public.products$$,
  null::char(5), null,
  'before sign-in: the products cannot be read'
);

select tests.authenticate_as('mover');

select results_eq(
  $$select name from public.stores$$,
  array['Corner shop']::text[],
  'after sign-in: the store is there'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Produce', 'Dairy', 'Bakery']::text[],
  'after sign-in: the zones are in the order the user set'
);
select results_eq(
  $$select p.name, z.name
      from public.products p
      join public.zones z on z.id = p.zone_id
     order by p.name$$,
  $$values ('Apples'::text, 'Produce'::text), ('Bread', 'Bakery'), ('Milk', 'Dairy')$$,
  'after sign-in: the products are there with their zones, a moved one with its new zone'
);

-- 3. Without any lists -----------------------------------------------------------------------------

select results_eq(
  $$delete from public.shopping_lists returning name$$,
  array['Weekly']::text[],
  'the only list is deleted'
);
select results_eq(
  $$select name from public.zones order by position$$,
  array['Produce', 'Dairy', 'Bakery']::text[],
  'without lists: the zones are still in order'
);
select results_eq(
  $$select p.name, z.name
      from public.products p
      join public.zones z on z.id = p.zone_id
     order by p.name$$,
  $$values ('Apples'::text, 'Produce'::text), ('Bread', 'Bakery'), ('Milk', 'Dairy')$$,
  'without lists: the products are still remembered with their zones'
);

select * from finish();
rollback;
