create table if not exists public.voxels (
  x int not null check (x between -64 and 63),
  y int not null check (y between 0 and 63),
  z int not null check (z between -64 and 63),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  author text not null default '익명' check (char_length(author) <= 24),
  created_at timestamptz not null default now(),
  primary key (x, y, z)
);

alter table public.voxels enable row level security;

drop policy if exists "voxels read" on public.voxels;
drop policy if exists "voxels insert" on public.voxels;
drop policy if exists "voxels delete" on public.voxels;
create policy "voxels read" on public.voxels for select to anon, authenticated using (true);
create policy "voxels insert" on public.voxels for insert to anon, authenticated with check (true);
create policy "voxels delete" on public.voxels for delete to anon, authenticated using (true);

alter table public.voxels replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.voxels;
exception when duplicate_object then null; end $$;

grant select, insert, delete on public.voxels to anon, authenticated;
grant select, insert, update, delete on public.voxels to service_role;
