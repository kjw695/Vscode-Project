alter table public.entries
    add column if not exists group_id text null;

create index if not exists entries_user_group_id_idx
    on public.entries (user_id, group_id)
    where group_id is not null;
