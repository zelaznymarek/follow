-- Risks #3 and #4: the access contract, read from the catalog. Pins exactly what anon and
-- authenticated may do on today's tables, ownership columns and non-ping functions, so a dropped grant
-- (#3) or a leaked grant (#4) fails here and the failure names the object and the role. A schema-wide
-- guard then covers objects nobody listed yet: every table in public has
-- RLS on, no view readable by authenticated bypasses RLS, anon and PUBLIC hold nothing on any
-- relation in public, anon can execute no function in public except ping, and no function in public
-- runs security definer.
-- Runs as postgres throughout and creates no users. Expected sets are written by hand from the
-- migrations, never copied from catalog output.
-- Exemptions: ping (anon execute, used by the keep-alive) and extension-owned functions. The security
-- definer allow-list is empty. Any new exemption is added explicitly, with its reason in a comment,
-- and a definer function also needs its own stranger scenario.
begin;
select plan(46);

-- 1. Table privileges -------------------------------------------------------------------------
-- table_privs_are sees table-level grants only: UPDATE on stores, zones, products and list_items is column-level (section 2).

select table_privs_are(
  'public', 'shopping_lists', 'anon', '{}',
  'anon has no privilege on shopping_lists'
);
select table_privs_are(
  'public', 'stores', 'anon', '{}',
  'anon has no privilege on stores'
);
select table_privs_are(
  'public', 'zones', 'anon', '{}',
  'anon has no privilege on zones'
);
select table_privs_are(
  'public', 'products', 'anon', '{}',
  'anon has no privilege on products'
);
select table_privs_are(
  'public', 'list_items', 'anon', '{}',
  'anon has no privilege on list_items'
);

select table_privs_are(
  'public', 'shopping_lists', 'authenticated', array['SELECT', 'INSERT', 'DELETE'],
  'authenticated has SELECT, INSERT, DELETE on shopping_lists (no UPDATE)'
);
select table_privs_are(
  'public', 'stores', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated has SELECT, INSERT on stores (no table-wide UPDATE, no DELETE)'
);
select table_privs_are(
  'public', 'zones', 'authenticated', array['SELECT', 'INSERT', 'DELETE'],
  'authenticated has SELECT, INSERT, DELETE on zones (no table-wide UPDATE)'
);
select table_privs_are(
  'public', 'products', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated has SELECT, INSERT on products (no table-wide UPDATE, no DELETE)'
);
select table_privs_are(
  'public', 'list_items', 'authenticated', array['SELECT', 'INSERT', 'DELETE'],
  'authenticated has SELECT, INSERT, DELETE on list_items (no table-wide UPDATE)'
);

-- 2. Column privileges ------------------------------------------------------------------------
-- Ownership columns are not updatable; only the named columns are. Table-level SELECT and INSERT
-- count here too.

select column_privs_are(
  'public', 'stores', 'id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update stores.id'
);
select column_privs_are(
  'public', 'stores', 'user_id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update stores.user_id'
);
select column_privs_are(
  'public', 'stores', 'name', 'authenticated', array['SELECT', 'INSERT', 'UPDATE'],
  'authenticated can update stores.name'
);

select column_privs_are(
  'public', 'zones', 'id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update zones.id'
);
select column_privs_are(
  'public', 'zones', 'store_id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update zones.store_id'
);
select column_privs_are(
  'public', 'zones', 'user_id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update zones.user_id'
);
select column_privs_are(
  'public', 'zones', 'name', 'authenticated', array['SELECT', 'INSERT', 'UPDATE'],
  'authenticated can update zones.name'
);
select column_privs_are(
  'public', 'zones', 'position', 'authenticated', array['SELECT', 'INSERT', 'UPDATE'],
  'authenticated can update zones.position'
);

select column_privs_are(
  'public', 'shopping_lists', 'user_id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update shopping_lists.user_id'
);
select column_privs_are(
  'public', 'shopping_lists', 'store_id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update shopping_lists.store_id'
);

select column_privs_are(
  'public', 'products', 'user_id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update products.user_id'
);
select column_privs_are(
  'public', 'products', 'zone_id', 'authenticated', array['SELECT', 'INSERT', 'UPDATE'],
  'authenticated can update products.zone_id'
);
select column_privs_are(
  'public', 'products', 'name', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update products.name'
);

select column_privs_are(
  'public', 'list_items', 'user_id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update list_items.user_id'
);
select column_privs_are(
  'public', 'list_items', 'list_id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update list_items.list_id'
);
select column_privs_are(
  'public', 'list_items', 'product_id', 'authenticated', array['SELECT', 'INSERT'],
  'authenticated cannot update list_items.product_id'
);
select column_privs_are(
  'public', 'list_items', 'quantity', 'authenticated', array['SELECT', 'INSERT', 'UPDATE'],
  'authenticated can update list_items.quantity'
);
select column_privs_are(
  'public', 'list_items', 'mark', 'authenticated', array['SELECT', 'INSERT', 'UPDATE'],
  'authenticated can update list_items.mark'
);
select column_privs_are(
  'public', 'list_items', 'marked_at', 'authenticated', array['SELECT', 'INSERT', 'UPDATE'],
  'authenticated can update list_items.marked_at'
);

-- 3. Function privileges ----------------------------------------------------------------------
-- Trigger functions fire without the caller holding EXECUTE, so nobody is granted it.

select function_privs_are(
  'public', 'move_zone', array['uuid', 'text'], 'anon', '{}',
  'anon cannot execute move_zone(uuid, text)'
);
select function_privs_are(
  'public', 'move_zone', array['uuid', 'text'], 'authenticated', array['EXECUTE'],
  'authenticated can execute move_zone(uuid, text)'
);
select function_privs_are(
  'public', 'add_list_item', array['uuid', 'text', 'text', 'uuid', 'text'], 'anon', '{}',
  'anon cannot execute add_list_item'
);
select function_privs_are(
  'public', 'add_list_item', array['uuid', 'text', 'text', 'uuid', 'text'], 'authenticated', array['EXECUTE'],
  'authenticated can execute add_list_item'
);
select function_privs_are(
  'public', 'set_item_mark', array['uuid', 'text', 'timestamptz'], 'anon', '{}',
  'anon cannot execute set_item_mark'
);
select function_privs_are(
  'public', 'set_item_mark', array['uuid', 'text', 'timestamptz'], 'authenticated', array['EXECUTE'],
  'authenticated can execute set_item_mark'
);
select function_privs_are(
  'public', 'set_product_zone', array['uuid', 'uuid', 'text'], 'anon', '{}',
  'anon cannot execute set_product_zone'
);
select function_privs_are(
  'public', 'set_product_zone', array['uuid', 'uuid', 'text'], 'authenticated', array['EXECUTE'],
  'authenticated can execute set_product_zone'
);
select function_privs_are(
  'public', 'zones_set_position', '{}', 'anon', '{}',
  'anon cannot execute zones_set_position()'
);
select function_privs_are(
  'public', 'zones_set_position', '{}', 'authenticated', '{}',
  'authenticated cannot execute zones_set_position()'
);
select function_privs_are(
  'public', 'shopping_lists_set_store', '{}', 'anon', '{}',
  'anon cannot execute shopping_lists_set_store()'
);
select function_privs_are(
  'public', 'shopping_lists_set_store', '{}', 'authenticated', '{}',
  'authenticated cannot execute shopping_lists_set_store()'
);

-- 4. Schema guard -----------------------------------------------------------------------------
-- Each query lists the offending objects, so a failure prints their names.

select is_empty(
  $$select c.relname::text
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and not c.relrowsecurity$$,
  'schema guard: every table in public has row level security enabled'
);

-- Views run with their owner's rights unless security_invoker is set, and materialized views are filled
-- by their owner, so either one readable by authenticated bypasses RLS on the tables it reads.
select is_empty(
  $$select c.relname::text
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('v', 'm')
       and has_any_column_privilege('authenticated', c.oid, 'SELECT')
       and not (
         c.relkind = 'v'
         and exists (
           select 1
             from unnest(c.reloptions) o
            where o ~* '^security_invoker=(true|on|yes|1)$'
         )
       )$$,
  'schema guard: no view in public readable by authenticated bypasses RLS'
);

-- A null relacl means the default ACL (owner only), so it is expanded with acldefault. Grantee 0 is
-- PUBLIC, which anon inherits. Column-level grants live in pg_attribute.attacl.
select is_empty(
  $$select c.relname::text || ' to ' || case a.grantee when 0 then 'PUBLIC' else 'anon' end
           || ': ' || a.privilege_type
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     cross join lateral aclexplode(
       coalesce(c.relacl, acldefault((case c.relkind when 'S' then 's' else 'r' end)::"char", c.relowner))
     ) a
     where n.nspname = 'public'
       and c.relkind in ('r', 'p', 'v', 'm', 'S')
       and a.grantee in (0::oid, 'anon'::regrole::oid)
    union all
    select c.relname::text || '.' || att.attname::text || ' to '
           || case a.grantee when 0 then 'PUBLIC' else 'anon' end || ': ' || a.privilege_type
      from pg_catalog.pg_attribute att
      join pg_catalog.pg_class c on c.oid = att.attrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     cross join lateral aclexplode(att.attacl) a
     where n.nspname = 'public'
       and c.relkind in ('r', 'p', 'v', 'm')
       and att.attnum > 0
       and not att.attisdropped
       and att.attacl is not null
       and a.grantee in (0::oid, 'anon'::regrole::oid)$$,
  'schema guard: anon and PUBLIC hold no privilege on any relation in public'
);

-- has_function_privilege counts PUBLIC's grant, so a missing `revoke ... from public` shows up here.
-- Exempt: ping() (anon execute is the keep-alive's entry point; this file does not require the grant)
-- and functions owned by an extension (pg_depend deptype 'e'), which no migration of ours writes.
select is_empty(
  $$select p.oid::regprocedure::text
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and not (p.proname = 'ping' and p.pronargs = 0)
       and has_function_privilege('anon', p.oid, 'EXECUTE')
       and not exists (
         select 1
           from pg_catalog.pg_depend d
          where d.classid = 'pg_catalog.pg_proc'::regclass
            and d.objid = p.oid
            and d.deptype = 'e'
       )$$,
  'schema guard: anon can execute no function in public except ping()'
);

-- Allow-list of reviewed security definer functions: empty. Add a name only together with a stranger
-- scenario that proves the function checks ownership itself.
select is_empty(
  $$select p.oid::regprocedure::text
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and p.proname <> all ('{}'::name[])$$,
  'schema guard: no function in public runs security definer'
);

select * from finish();
rollback;
