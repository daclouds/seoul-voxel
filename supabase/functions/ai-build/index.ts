import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const HALF = 64
const MAX_VOXELS = 4000

const SIZE = 24
const SYSTEM = `You are a voxel sculptor. Compose the user's prompt from simple 3D shapes on a ${SIZE}x${SIZE} grid, y is up (0 = ground, max 30).
Return JSON: {"name": string, "parts": [{"shape": "box"|"sphere"|"cylinder"|"cone", "x": num, "y": num, "z": num, "sx": num, "sy": num, "sz": num, "c": "#rrggbb"}]}.
x,y,z is the bottom-center of the shape's bounding box; sx,sy,sz are its full width/height/depth in voxels. x,z within 0..${SIZE}.
Use 6-30 parts: a big body plus details (eyes, limbs, fins, windows, roofs...). Parts may overlap; later parts paint over earlier ones.
Keep it grounded (lowest part touches y=0), recognizable from a distance, colorful and well proportioned.`

type Part = { shape: string; x: number; y: number; z: number; sx: number; sy: number; sz: number; c: string }

function rasterize(parts: Part[]) {
  const cells = new Map<string, { x: number; y: number; z: number; c: string }>()
  for (const p of parts.slice(0, 40)) {
    const sx = Math.max(1, Math.min(SIZE, Number(p.sx) || 1))
    const sy = Math.max(1, Math.min(30, Number(p.sy) || 1))
    const sz = Math.max(1, Math.min(SIZE, Number(p.sz) || 1))
    const cx = Number(p.x) || 0, by = Number(p.y) || 0, cz = Number(p.z) || 0
    for (let x = Math.floor(cx - sx / 2); x < Math.ceil(cx + sx / 2); x++)
      for (let y = Math.floor(by); y < Math.ceil(by + sy); y++)
        for (let z = Math.floor(cz - sz / 2); z < Math.ceil(cz + sz / 2); z++) {
          const nx = (x + 0.5 - cx) / (sx / 2), ny = (y + 0.5 - by) / sy, nz = (z + 0.5 - cz) / (sz / 2)
          const r2 = nx * nx + nz * nz
          const ok = p.shape === 'sphere' ? r2 + (ny * 2 - 1) ** 2 <= 1
            : p.shape === 'cylinder' ? r2 <= 1
            : p.shape === 'cone' ? Math.sqrt(r2) <= 1 - ny
            : true
          if (ok && y >= 0) cells.set(`${x},${y},${z}`, { x, y, z, c: p.c })
        }
  }
  return [...cells.values()]
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const { prompt, author, x: ax, z: az } = await req.json()
    const text = String(prompt ?? '').trim().slice(0, 120)
    if (!text) return json({ error: 'prompt required' }, 400)
    const who = String(author ?? 'AI').slice(0, 20)

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const jwt = req.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
    const { data: userData } = await admin.auth.getUser(jwt)
    const owner = userData.user?.id ?? null

    const ai = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${Deno.env.get('OPENAI_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        temperature: 0.7,
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: text }],
      }),
    })
    if (!ai.ok) return json({ error: `openai ${ai.status}` }, 502)
    const out = JSON.parse((await ai.json()).choices[0].message.content)
    const raw = rasterize(Array.isArray(out.parts) ? out.parts : []).slice(0, MAX_VOXELS)

    const ox = Math.max(-HALF, Math.min(HALF - SIZE, Math.round(Number(ax) || 0) - SIZE / 2))
    const oz = Math.max(-HALF, Math.min(HALF - SIZE, Math.round(Number(az) || 0) - SIZE / 2))
    const seen = new Set<string>()
    const rows = raw
      .map((v) => ({ x: ox + Math.round(v.x), y: Math.round(v.y), z: oz + Math.round(v.z), color: String(v.c ?? '').toLowerCase() }))
      .filter((v) => v.x >= -HALF && v.x < HALF && v.z >= -HALF && v.z < HALF && v.y >= 0 && v.y <= 63)
      .filter((v) => /^#[0-9a-f]{6}$/.test(v.color))
      .filter((v) => !seen.has(`${v.x},${v.y},${v.z}`) && seen.add(`${v.x},${v.y},${v.z}`))
      .sort((a, b) => a.y - b.y)
      .map((v) => ({ ...v, author: `AI·${who}`.slice(0, 24), owner }))

    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await admin.from('voxels').upsert(rows.slice(i, i + 200), { onConflict: 'x,y,z', ignoreDuplicates: true })
      if (error) return json({ error: error.message }, 500)
      await new Promise((r) => setTimeout(r, 150))
    }
    return json({ name: out.name ?? text, count: rows.length, x: ox + SIZE / 2, z: oz + SIZE / 2 })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
