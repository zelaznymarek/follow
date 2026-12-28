-- offline-marking: an item on a list can be marked as bought or unavailable, and set_item_mark, which
-- applies a mark only when it is the latest, so a delayed request cannot overwrite a newer one.
-- Default privileges are tightened (20261120211932), so every grant here is explicit and anon gets none.

-- Null mark means unmarked. marked_at is the time of the last change, also of an undo, which stores a
-- null mark with its time; it is null only on an item that was never marked.
alter table public.list_items
  add column mark text null check (mark in ('bought', 'unavailable')),
  add column marked_at timestamptz null;

-- The existing update policy already limits rows to their owner.
grant update (mark, marked_at) on public.list_items to authenticated;

-- Marking an item -------------------------------------------------------------------------------

-- Sets or clears (null p_mark) the mark of the caller's item, unless a later mark is stored. Returns
-- true when the item exists for the caller, also when an older mark was ignored, and false when it does
-- not, so the app can retry safely and drop marks for removed items. A time in the future is stored as
-- now(), so a device with a fast clock cannot block later marks.
create function public.set_item_mark(
  p_item_id uuid,
  p_mark text,
  p_marked_at timestamptz
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_marked_at timestamptz := least(p_marked_at, now());
begin
  -- Checked on the argument: least() skips nulls, so v_marked_at would be now().
  if p_marked_at is null then
    raise exception 'Mark time required'
      using errcode = 'invalid_parameter_value';
  end if;

  -- The time is compared in the update itself, so of two concurrent calls the later mark wins.
  update public.list_items i
     set mark = p_mark, marked_at = v_marked_at
   where i.id = p_item_id
     and i.user_id = v_user_id
     and (i.marked_at is null or i.marked_at <= v_marked_at);
  if found then
    return true;
  end if;

  perform 1 from public.list_items i where i.id = p_item_id and i.user_id = v_user_id;
  return found;
end;
$$;

revoke execute on function public.set_item_mark(uuid, text, timestamptz) from public;
grant execute on function public.set_item_mark(uuid, text, timestamptz) to authenticated;
