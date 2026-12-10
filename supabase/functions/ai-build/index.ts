import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const HALF = 64
const MAX_VOXELS = 600

const SYSTEM = `You are a voxel artist. Design a small 3D voxel sculpture for the user's prompt.
Return JSON: {"name": string, "voxels": [{"x": int, "y": int, "z": int, "c": "#rrggbb"}]}.
Rules: x and z in 0..15, y in 0..23 (y is up, y=0 touches the ground). Use 80-${MAX_VOXELS} voxels.
Make it recognizable, colorful, solid (no floating parts) and symmetric where it makes sense.`

type Raw = { x: number; y: number; z: number; c: string }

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
    const raw: Raw[] = Array.isArray(out.voxels) ? out.voxels.slice(0, MAX_VOXELS) : []

    const ox = Math.max(-HALF, Math.min(HALF - 16, Math.round(Number(ax) || 0) - 8))
    const oz = Math.max(-HALF, Math.min(HALF - 16, Math.round(Number(az) || 0) - 8))
    const seen = new Set<string>()
    const rows = raw
      .map((v) => ({ x: ox + Math.round(v.x), y: Math.round(v.y), z: oz + Math.round(v.z), color: String(v.c ?? '').toLowerCase() }))
      .filter((v) => v.x >= -HALF && v.x < HALF && v.z >= -HALF && v.z < HALF && v.y >= 0 && v.y <= 63)
      .filter((v) => /^#[0-9a-f]{6}$/.test(v.color))
      .filter((v) => !seen.has(`${v.x},${v.y},${v.z}`) && seen.add(`${v.x},${v.y},${v.z}`))
      .sort((a, b) => a.y - b.y)
      .map((v) => ({ ...v, author: `AI·${who}`.slice(0, 24), owner }))

    for (let i = 0; i < rows.length; i += 25) {
      const { error } = await admin.from('voxels').upsert(rows.slice(i, i + 25), { onConflict: 'x,y,z', ignoreDuplicates: true })
      if (error) return json({ error: error.message }, 500)
      await new Promise((r) => setTimeout(r, 120))
    }
    return json({ name: out.name ?? text, count: rows.length, x: ox + 8, z: oz + 8 })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
