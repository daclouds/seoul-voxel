import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string

export const supabase = createClient(url, key, {
  realtime: { params: { eventsPerSecond: 20 } },
})

export type Voxel = {
  x: number
  y: number
  z: number
  color: string
  author: string
  owner?: string | null
}

export const keyOf = (v: { x: number; y: number; z: number }) => `${v.x},${v.y},${v.z}`
