-- Ownership: every block remembers the (anonymous) user who placed it.
alter table public.voxels add column if not exists owner uuid default auth.uid();

-- Leaderboard of top builders.
create or replace view public.leaderboard with (security_invoker = true) as
  select author, count(*)::int as blocks
  from public.voxels
  where author <> 'Seoul Voxel'
  group by author
  order by blocks desc
  limit 5;
grant select on public.leaderboard to anon, authenticated;

-- Rate limit: max 15 blocks per second per user (service-role AI builds are exempt).
create or replace function public.voxels_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (
    select count(*) from public.voxels
    where owner = auth.uid() and created_at > now() - interval '1 second'
  ) >= 15 then
    raise exception 'slow down' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists voxels_rate_limit on public.voxels;
create trigger voxels_rate_limit before insert on public.voxels
  for each row execute function public.voxels_rate_limit();

-- Storage: public bucket of postcard snapshots.
insert into storage.buckets (id, name, public)
values ('postcards', 'postcards', true)
on conflict (id) do update set public = true;
drop policy if exists "postcards read" on storage.objects;
drop policy if exists "postcards upload" on storage.objects;
create policy "postcards read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'postcards');
create policy "postcards upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'postcards' and (storage.foldername(name))[1] = auth.uid()::text);
