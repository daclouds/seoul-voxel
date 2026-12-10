-- Signed-in (anonymous) users can only insert as themselves and erase their own blocks.
drop policy if exists "voxels insert" on public.voxels;
drop policy if exists "voxels delete" on public.voxels;
create policy "voxels insert" on public.voxels for insert to authenticated
  with check (owner = auth.uid());
create policy "voxels delete" on public.voxels for delete to authenticated
  using (owner = auth.uid());
