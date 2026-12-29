-- offline-marking: public.set_item_mark owns the "latest swipe wins" rule. Marks are made offline and
-- sent later, possibly late, twice or out of order, so an older mark must not overwrite a newer one and
-- a repeated call must be safe. The app drops a waiting mark when the function returns false, so false
-- may mean only "no such item".
-- One item goes through the steps in order. now() is fixed inside the transaction, so times are written
-- relative to it and compared exactly.
begin;
select plan(18);

select tests.create_supabase_user('marker');
select tests.authenticate_as('marker');
insert into public.stores (name) values ('Corner shop');
insert into public.shopping_lists (name) values ('Weekly');

select set_config(
  'test.milk_item',
  public.add_list_item((select id from public.shopping_lists), 'Milk', p_new_zone_name => 'Dairy')::text,
  true
);

-- 1. Mark, then switch ------------------------------------------------------------------------------

select is(
  public.set_item_mark(current_setting('test.milk_item')::uuid, 'bought', now() - interval '10 minutes'),
  true,
  'mark: an unmarked item returns true'
);
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values ('bought'::text, now() - interval '10 minutes')$$,
  'mark: bought is stored with its time'
);

select is(
  public.set_item_mark(current_setting('test.milk_item')::uuid, 'unavailable', now() - interval '8 minutes'),
  true,
  'switch: a later mark returns true'
);
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values ('unavailable'::text, now() - interval '8 minutes')$$,
  'switch: unavailable replaces bought'
);

-- 2. Late and repeated calls -------------------------------------------------------------------------

select is(
  public.set_item_mark(current_setting('test.milk_item')::uuid, 'bought', now() - interval '9 minutes'),
  true,
  'older mark: returns true, the item exists'
);
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values ('unavailable'::text, now() - interval '8 minutes')$$,
  'older mark: ignored, mark and time are unchanged'
);

select is(
  public.set_item_mark(current_setting('test.milk_item')::uuid, 'unavailable', now() - interval '8 minutes'),
  true,
  'same call again: returns true'
);
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values ('unavailable'::text, now() - interval '8 minutes')$$,
  'same call again: mark and time are the same'
);

select public.set_item_mark(current_setting('test.milk_item')::uuid, 'bought', now() - interval '8 minutes');
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values ('bought'::text, now() - interval '8 minutes')$$,
  'same time, other mark: the last call is applied'
);

-- 3. Clear -------------------------------------------------------------------------------------------

select is(
  public.set_item_mark(current_setting('test.milk_item')::uuid, null, now() - interval '6 minutes'),
  true,
  'clear: returns true'
);
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values (null::text, now() - interval '6 minutes')$$,
  'clear: the mark is null and the time of the undo is stored'
);

select public.set_item_mark(current_setting('test.milk_item')::uuid, 'bought', now() - interval '7 minutes');
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values (null::text, now() - interval '6 minutes')$$,
  'clear: a mark older than the undo is ignored'
);

-- 4. A device with a fast clock ------------------------------------------------------------------------

select is(
  public.set_item_mark(current_setting('test.milk_item')::uuid, 'bought', now() + interval '1 day'),
  true,
  'future time: returns true'
);
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values ('bought'::text, now())$$,
  'future time: stored as now()'
);

-- 5. Missing item and refused input ----------------------------------------------------------------------

select is(
  public.set_item_mark(gen_random_uuid(), 'bought', now()),
  false,
  'missing item: returns false'
);
select throws_ok(
  $$select public.set_item_mark(current_setting('test.milk_item')::uuid, 'eaten', now())$$,
  '23514', null,
  'unknown mark: refused as a check violation'
);
select throws_ok(
  $$select public.set_item_mark(current_setting('test.milk_item')::uuid, 'unavailable', null)$$,
  '22023', null,
  'no time: refused as invalid input'
);
select results_eq(
  $$select mark, marked_at from public.list_items$$,
  $$values ('bought'::text, now())$$,
  'refused input: mark and time are unchanged'
);

select * from finish();
rollback;
