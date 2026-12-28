-- The vendored test helpers (000-setup-tests-hooks.sql) sign a test in as a user the way a request
-- from the app does: the authenticated role, and auth.uid() answering with that user's id. The route
-- and access suites rely on both.
begin;
select plan(3);

select tests.create_supabase_user('shopper');
select tests.create_supabase_user('stranger');

select tests.authenticate_as('shopper');

select is(current_user::text, 'authenticated', 'authenticate_as switches to the authenticated role');
select is(auth.uid(), tests.get_supabase_uid('shopper'), 'auth.uid() is the signed-in test user');
select isnt(auth.uid(), tests.get_supabase_uid('stranger'), 'auth.uid() is not another test user');

select * from finish();
rollback;
