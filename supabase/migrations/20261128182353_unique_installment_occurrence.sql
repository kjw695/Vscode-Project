create unique index if not exists entries_user_group_date_unique_idx
    on public.entries (user_id, group_id, date);
