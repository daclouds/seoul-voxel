-- N Seoul Tower landmark so the world isn't empty on first load
insert into public.voxels (x, y, z, color, author)
select x, y, z, color, 'Seoul Voxel' from (
  -- hill
  select x, 0 as y, z, '#2d6a4f' as color from generate_series(-6, 5) x, generate_series(-6, 5) z where x*x + z*z <= 36
  union all select x, 1, z, '#40916c' from generate_series(-4, 3) x, generate_series(-4, 3) z where x*x + z*z <= 16
  union all select x, 2, z, '#52b788' from generate_series(-2, 1) x, generate_series(-2, 1) z where x*x + z*z <= 4
  -- tower shaft
  union all select x, y, z, '#e9ecef' from generate_series(3, 14) y, generate_series(-1, 0) x, generate_series(-1, 0) z
  -- observation deck
  union all select x, y, z, '#4361ee' from generate_series(15, 16) y, generate_series(-2, 1) x, generate_series(-2, 1) z
  union all select x, 17, z, '#e9ecef' from generate_series(-1, 0) x, generate_series(-1, 0) z
  -- antenna
  union all select -1, y, -1, case when y % 2 = 0 then '#ff4d6d' else '#ffffff' end from generate_series(18, 23) y
) t
on conflict do nothing;
