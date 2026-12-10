import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber'
import { Grid, Html, OrbitControls, Sparkles, Stars } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { RealtimeChannel } from '@supabase/supabase-js'
import QRCode from 'qrcode'
import { keyOf, supabase, type Voxel } from './lib/supabase'
import { LANGS, STRINGS, loadLang } from './i18n'

const HALF = 64
const MAX_Y = 63
const MAX_INSTANCES = 30000
const PALETTE = ['#ff4d6d', '#ff9f1c', '#ffd60a', '#70e000', '#2ec4b6', '#00b4d8', '#4361ee', '#9d4edd', '#f72585', '#ffffff', '#8d99ae', '#2b2d42']

type Cell = { x: number; y: number; z: number }
type Peer = { id: string; name: string; color: string; cell: Cell | null; at: number }
type FeedItem = { id: number; author: string; color: string; n: number }

const inBounds = (c: Cell) => c.x >= -HALF && c.x < HALF && c.z >= -HALF && c.z < HALF && c.y >= 0 && c.y <= MAX_Y

function loadName() {
  const saved = localStorage.getItem('voxel-name')
  if (saved) return saved
  const nicks = STRINGS[loadLang()].nicks
  const n = `${nicks[Math.floor(Math.random() * nicks.length)]}${Math.floor(Math.random() * 90 + 10)}`
  localStorage.setItem('voxel-name', n)
  return n
}

const myId = crypto.randomUUID()

function randomStart() {
  const angle = Math.random() * Math.PI * 2
  const dist = 30 + Math.random() * 30
  const target: [number, number, number] = [(Math.random() - 0.5) * HALF * 0.6, 6 + Math.random() * 6, (Math.random() - 0.5) * HALF * 0.6]
  const position: [number, number, number] = [target[0] + Math.cos(angle) * dist, 14 + Math.random() * 22, target[2] + Math.sin(angle) * dist]
  return { position, target }
}
const START = randomStart()

function randomSpot(taken: Map<string, Voxel>): Cell {
  for (let i = 0; i < 40; i++) {
    const x = Math.round((Math.random() - 0.5) * (HALF * 2 - 24))
    const z = Math.round((Math.random() - 0.5) * (HALF * 2 - 24))
    if (Math.abs(x) < 16 && Math.abs(z) < 16) continue
    if (!taken.has(`${x},0,${z}`)) return { x, y: 0, z }
  }
  return { x: 30, y: 0, z: 30 }
}

function Voxels({ voxels, onHover, onPick }: {
  voxels: Voxel[]
  onHover: (c: Cell | null, hit?: Cell) => void
  onPick: (e: ThreeEvent<MouseEvent>, cell: Cell, hit: Cell) => void
}) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const colors = useMemo(() => new Float32Array(MAX_INSTANCES * 3), [])

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const m = new THREE.Matrix4()
    const c = new THREE.Color()
    voxels.forEach((v, i) => {
      m.setPosition(v.x + 0.5, v.y + 0.5, v.z + 0.5)
      mesh.setMatrixAt(i, m)
      c.set(v.color)
      mesh.setColorAt(i, c)
    })
    mesh.count = voxels.length
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
    mesh.computeBoundingBox()
  }, [voxels])

  const cellsFrom = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const v = voxels[e.instanceId ?? -1]
    if (!v || !e.face) return null
    const n = e.face.normal
    return { hit: { x: v.x, y: v.y, z: v.z }, next: { x: v.x + Math.round(n.x), y: v.y + Math.round(n.y), z: v.z + Math.round(n.z) } }
  }

  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, MAX_INSTANCES]}
      castShadow
      receiveShadow
      frustumCulled={false}
      onPointerMove={(e) => {
        e.stopPropagation()
        const r = cellsFrom(e)
        if (r) onHover(r.next, r.hit)
      }}
      onPointerOut={() => onHover(null)}
      onClick={(e) => {
        e.stopPropagation()
        const r = cellsFrom(e)
        if (r) onPick(e, r.next, r.hit)
      }}
      onContextMenu={(e) => {
        e.stopPropagation()
        const r = cellsFrom(e)
        if (r) onPick(e, r.next, r.hit)
      }}
    >
      <boxGeometry args={[0.98, 0.98, 0.98]} />
      <meshStandardMaterial roughness={0.45} metalness={0.05} />
      <instancedBufferAttribute attach="instanceColor" args={[colors, 3]} />
    </instancedMesh>
  )
}

type Burst = { id: number; cell: Cell; color: string; born: number }

function BurstFx({ b, onDone }: { b: Burst; onDone: (id: number) => void }) {
  const ring = useRef<THREE.LineSegments>(null)
  const mat = useRef<THREE.LineBasicMaterial>(null)
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), [])
  useFrame(() => {
    const t = (performance.now() - b.born) / 600
    if (t >= 1) return onDone(b.id)
    ring.current?.scale.setScalar(1 + t * 2.5)
    if (mat.current) mat.current.opacity = 0.9 * (1 - t)
  })
  return (
    <lineSegments ref={ring} geometry={geo} raycast={() => null} position={[b.cell.x + 0.5, b.cell.y + 0.5, b.cell.z + 0.5]}>
      <lineBasicMaterial ref={mat} color={b.color} transparent depthWrite={false} />
    </lineSegments>
  )
}

function Ghost({ cell, color, erase, label }: { cell: Cell; color: string; erase?: boolean; label?: string }) {
  return (
    <group position={[cell.x + 0.5, cell.y + 0.5, cell.z + 0.5]}>
      <mesh>
        <boxGeometry args={[1.04, 1.04, 1.04]} />
        <meshBasicMaterial color={erase ? '#ff3355' : color} transparent opacity={erase ? 0.35 : 0.45} depthWrite={false} />
      </mesh>
      <lineSegments>
        <edgesGeometry args={[new THREE.BoxGeometry(1.06, 1.06, 1.06)]} />
        <lineBasicMaterial color={erase ? '#ff3355' : color} />
      </lineSegments>
      {label && (
        <Html position={[0, 1.1, 0]} center distanceFactor={18} zIndexRange={[10, 0]}>
          <div className="peer-label" style={{ background: color }}>{label}</div>
        </Html>
      )}
    </group>
  )
}

export default function App() {
  const [voxels, setVoxels] = useState<Voxel[]>([])
  const [color, setColor] = useState(PALETTE[Math.floor(Math.random() * 9)])
  const [name, setName] = useState(loadName)
  const [erase, setErase] = useState(false)
  const [hover, setHover] = useState<{ place: Cell; hit?: Cell } | null>(null)
  const [peers, setPeers] = useState<Record<string, Peer>>({})
  const [online, setOnline] = useState(1)
  const [feed, setFeed] = useState<FeedItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [spin, setSpin] = useState(true)
  const [qr, setQr] = useState<string | null>(null)
  const [lang, setLang] = useState(loadLang)
  const t = STRINGS[lang]
  const [uid, setUid] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [prompt, setPrompt] = useState('')
  const [building, setBuilding] = useState(false)
  const [top, setTop] = useState<{ author: string; blocks: number }[]>([])
  const [gallery, setGallery] = useState<string[] | null>(null)
  const controls = useRef<OrbitControlsImpl | null>(null)
  const noticeTimer = useRef(0)
  const say = useCallback((msg: string) => {
    setNotice(msg)
    clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2600)
  }, [])
  const [replay, setReplay] = useState<Voxel[] | null>(null)
  const [replayN, setReplayN] = useState(0)
  const startReplay = useCallback(async () => {
    const all: Voxel[] = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('voxels').select('x,y,z,color,author').order('created_at').range(from, from + 999)
      if (error || !data) break
      all.push(...(data as Voxel[]))
      if (data.length < 1000) break
    }
    if (!all.length) return
    setReplayN(0)
    setReplay(all)
    setSpin(true)
  }, [])
  useEffect(() => {
    if (!replay) return
    const step = Math.max(1, Math.ceil(replay.length / 240))
    const t = setInterval(() => {
      setReplayN((n) => {
        if (n >= replay.length) {
          clearInterval(t)
          setTimeout(() => setReplay(null), 1200)
          return n
        }
        return Math.min(replay.length, n + step)
      })
    }, 33)
    return () => clearInterval(t)
  }, [replay])
  const shown = useMemo(() => (replay ? replay.slice(0, replayN) : null), [replay, replayN])
  const openQr = useCallback(async () => {
    setQr(await QRCode.toDataURL(window.location.href.split('#')[0], { width: 520, margin: 1, color: { dark: '#0b1020', light: '#ffffff' } }))
  }, [])
  const channelRef = useRef<RealtimeChannel | null>(null)
  const hoverRef = useRef<Cell | null>(null)
  const lastSent = useRef(0)
  const feedId = useRef(0)
  const map = useRef(new Map<string, Voxel>())
  const [bursts, setBursts] = useState<Burst[]>([])
  const addBurst = useCallback((cell: Cell, c: string) => {
    feedId.current += 1
    const b = { id: feedId.current, cell, color: c, born: performance.now() }
    setBursts((bs) => [...bs.slice(-30), b])
  }, [])
  const dropBurst = useCallback((id: number) => setBursts((bs) => bs.filter((b) => b.id !== id)), [])

  const commit = useCallback(() => setVoxels(Array.from(map.current.values())), [])

  const pushFeed = useCallback((author: string, c: string) => {
    feedId.current += 1
    const id = feedId.current
    setFeed((f) => {
      if (f[0]?.author === author) return [{ ...f[0], id, color: c, n: f[0].n + 1 }, ...f.slice(1)]
      return [{ id, author, color: c, n: 1 }, ...f].slice(0, 5)
    })
  }, [])

  useEffect(() => {
    localStorage.setItem('voxel-name', name)
  }, [name])

  useEffect(() => {
    localStorage.setItem('voxel-lang', lang)
    document.documentElement.lang = lang
    document.title = t.title
  }, [lang, t])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const all: Voxel[] = []
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from('voxels').select('x,y,z,color,author,owner').range(from, from + 999)
        if (error || !data) break
        all.push(...(data as Voxel[]))
        if (data.length < 1000) break
      }
      if (cancelled) return
      for (const v of all) map.current.set(keyOf(v), v)
      commit()
      setLoaded(true)
    })()

    supabase.auth.getSession().then(async ({ data }) => {
      const session = data.session ?? (await supabase.auth.signInAnonymously()).data.session
      if (!cancelled) setUid(session?.user.id ?? null)
    })

    const channel = supabase.channel('world', { config: { presence: { key: myId }, broadcast: { self: false } } })
    channel
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'voxels' }, (p) => {
        const v = p.new as Voxel
        const k = keyOf(v)
        const existed = map.current.has(k)
        map.current.set(k, v)
        commit()
        if (!existed) {
          pushFeed(v.author, v.color)
          addBurst(v, v.color)
        }
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'voxels' }, (p) => {
        const v = p.old as Voxel
        if (map.current.delete(keyOf(v))) commit()
      })
      .on('broadcast', { event: 'cursor' }, ({ payload }) => {
        const peer = payload as Peer
        setPeers((ps) => ({ ...ps, [peer.id]: { ...peer, at: Date.now() } }))
      })
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState()
        setOnline(Object.keys(state).length || 1)
        setPeers((ps) => Object.fromEntries(Object.entries(ps).filter(([id]) => id in state)))
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') await channel.track({ joined: Date.now() })
      })
    channelRef.current = channel

    const sweep = setInterval(() => {
      setPeers((ps) => Object.fromEntries(Object.entries(ps).filter(([, p]) => Date.now() - p.at < 8000)))
    }, 2000)

    return () => {
      cancelled = true
      clearInterval(sweep)
      supabase.removeChannel(channel)
    }
  }, [commit, pushFeed, addBurst])

  const sendCursor = useCallback((cell: Cell | null) => {
    const now = Date.now()
    if (now - lastSent.current < 60) return
    lastSent.current = now
    channelRef.current?.send({ type: 'broadcast', event: 'cursor', payload: { id: myId, name, color, cell } })
  }, [name, color])

  const onHover = useCallback((place: Cell | null, hit?: Cell) => {
    if (!place) {
      setHover(null)
      return
    }
    setHover({ place, hit })
    hoverRef.current = place
    sendCursor(erase && hit ? hit : place)
  }, [erase, sendCursor])

  const place = useCallback(async (cell: Cell) => {
    if (!inBounds(cell)) return
    const k = keyOf(cell)
    if (map.current.has(k)) return
    const v: Voxel = { ...cell, color, author: name.slice(0, 24) || t.anon }
    map.current.set(k, v)
    commit()
    addBurst(cell, color)
    v.owner = uid
    const { error } = await supabase.from('voxels').insert(v)
    if (error && error.code !== '23505') {
      map.current.delete(k)
      commit()
      say(error.code === 'P0001' ? t.tooFast : t.aiFail)
    }
  }, [color, name, commit, addBurst, t, uid, say])

  const remove = useCallback(async (cell: Cell) => {
    const k = keyOf(cell)
    const prev = map.current.get(k)
    if (!prev) return
    if (!uid || prev.owner !== uid) return say(t.notYours)
    map.current.delete(k)
    commit()
    const { data, error } = await supabase.from('voxels').delete().match(cell).select('x')
    if (error || !data?.length) {
      map.current.set(k, prev)
      commit()
      say(t.notYours)
    }
  }, [commit, uid, say, t])

  const aiBuild = useCallback(async () => {
    const text = prompt.trim()
    if (!text || building) return
    setBuilding(true)
    const spot = hoverRef.current ?? randomSpot(map.current)
    controls.current?.target.set(spot.x, 6, spot.z)
    const { data, error } = await supabase.functions.invoke('ai-build', { body: { prompt: text, author: name, x: spot.x, z: spot.z } })
    setBuilding(false)
    if (error || !data?.count) return say(t.aiFail)
    setPrompt('')
    say(t.aiDone(data.name, data.count))
  }, [prompt, building, name, say, t])

  const takePostcard = useCallback(async () => {
    const canvas = document.querySelector('canvas')
    if (!canvas || !uid) return
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85))
    if (!blob) return
    const { error } = await supabase.storage.from('postcards').upload(`${uid}-${Date.now()}.jpg`, blob, { contentType: 'image/jpeg' })
    say(error ? t.aiFail : t.saved)
  }, [uid, say, t])

  const openGallery = useCallback(async () => {
    const { data } = await supabase.storage.from('postcards').list('', { limit: 24, sortBy: { column: 'created_at', order: 'desc' } })
    setGallery((data ?? []).filter((f) => /\.(png|jpg)$/.test(f.name)).map((f) => supabase.storage.from('postcards').getPublicUrl(f.name).data.publicUrl))
  }, [])

  useEffect(() => {
    const load = () => supabase.from('leaderboard').select('author,blocks').then(({ data }) => data && setTop(data))
    load()
    const id = setInterval(load, 5000)
    return () => clearInterval(id)
  }, [])

  const onPick = useCallback((e: ThreeEvent<MouseEvent>, next: Cell, hit?: Cell) => {
    if (e.delta > 6) return
    const wantErase = erase || e.nativeEvent.button === 2 || e.nativeEvent.shiftKey
    if (wantErase) {
      if (hit) remove(hit)
    } else {
      place(next)
    }
  }, [erase, place, remove])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return
      if (e.key === 'e' || e.key === 'E') setErase((x) => !x)
      const n = Number(e.key)
      if (n >= 1 && n <= 9) setColor(PALETTE[n - 1])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const builders = useMemo(() => new Set(voxels.map((v) => v.author)).size, [voxels])
  const ghostCell = hover ? (erase ? hover.hit : hover.place) : undefined

  return (
    <div className="app">
      <Canvas shadows gl={{ preserveDrawingBuffer: true }} camera={{ position: START.position, fov: 45 }} onContextMenu={(e) => e.preventDefault()}>
        <color attach="background" args={['#0b1020']} />
        <fog attach="fog" args={['#0b1020', 70, 220]} />
        <Stars radius={220} depth={40} count={3000} factor={4} fade speed={0.6} />
        <Sparkles count={360} scale={[HALF * 2, 30, HALF * 2]} position={[0, 12, 0]} size={3} speed={0.3} color="#9fb0ff" />
        <hemisphereLight args={['#bcd4ff', '#1a1030', 0.7]} />
        <directionalLight
          position={[40, 70, 24]}
          intensity={2.2}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-HALF}
          shadow-camera-right={HALF}
          shadow-camera-top={HALF}
          shadow-camera-bottom={-HALF}
        />
        <mesh
          rotation-x={-Math.PI / 2}
          receiveShadow
          onPointerMove={(e) => {
            e.stopPropagation()
            onHover({ x: Math.floor(e.point.x), y: 0, z: Math.floor(e.point.z) })
          }}
          onPointerOut={() => setHover(null)}
          onClick={(e) => {
            e.stopPropagation()
            if (!erase) onPick(e, { x: Math.floor(e.point.x), y: 0, z: Math.floor(e.point.z) })
          }}
        >
          <planeGeometry args={[HALF * 2, HALF * 2]} />
          <meshStandardMaterial color="#18214a" roughness={1} />
        </mesh>
        <Grid
          position={[0, 0.01, 0]}
          args={[HALF * 2, HALF * 2]}
          cellSize={1}
          cellColor="#26305a"
          sectionSize={8}
          sectionColor="#4b5bd6"
          fadeDistance={200}
          infiniteGrid={false}
        />
        <Voxels voxels={shown ?? voxels} onHover={onHover} onPick={onPick} />
        {bursts.map((b) => <BurstFx key={b.id} b={b} onDone={dropBurst} />)}
        {ghostCell && <Ghost cell={ghostCell} color={color} erase={erase} />}
        {Object.values(peers).map((p) => p.cell && <Ghost key={p.id} cell={p.cell} color={p.color} label={p.name} />)}
        <OrbitControls ref={controls} makeDefault enableDamping maxPolarAngle={Math.PI / 2.1} minDistance={8} maxDistance={170} target={START.target} autoRotate={spin} autoRotateSpeed={0.7} onStart={() => setSpin(false)} />
      </Canvas>

      <header className="hud top">
        <div className="title-row">
          <h1>Seoul Voxel</h1>
          <div className="lang" role="group" aria-label="Language">
            {LANGS.map((l) => (
              <button key={l.id} className={l.id === lang ? 'active' : ''} onClick={() => setLang(l.id)}>{l.label}</button>
            ))}
          </div>
        </div>
        <p>{t.tagline[0]}<b>{t.tagline[1]}</b>{t.tagline[2]}</p>
        <div className="stats">
          <span><i className="dot live" />{t.online(online)}</span>
          <span>{t.blocks(voxels.length.toLocaleString())}</span>
          <span>{t.builders(builders)}</span>
        </div>
        {top.length > 0 && (
          <div className="top-list">
            <b>{t.top}</b>
            {top.map((b, i) => <span key={b.author}>{i + 1}. {b.author} <em>{b.blocks}</em></span>)}
          </div>
        )}
      </header>

      <aside className="hud feed">
        {feed.map((f) => (
          <div key={f.id} className="feed-item"><i className="dot" style={{ background: f.color }} />{t.placed(f.author, f.n)}</div>
        ))}
      </aside>

      <footer className="hud bottom">
        <form className="ai" onSubmit={(e) => { e.preventDefault(); aiBuild() }}>
          <input value={prompt} maxLength={120} onChange={(e) => setPrompt(e.target.value)} placeholder={t.aiPlaceholder} disabled={building} />
          <button className="mode ai-btn" disabled={building || !prompt.trim()}>{building ? t.aiBuilding : `✨ ${t.aiBuild}`}</button>
        </form>
        <input className="name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} aria-label={t.nickname} />
        <div className="palette">
          {PALETTE.map((c) => (
            <button key={c} className={c === color && !erase ? 'swatch active' : 'swatch'} style={{ background: c }} onClick={() => { setColor(c); setErase(false) }} aria-label={c} />
          ))}
        </div>
        <button className={erase ? 'mode erase' : 'mode'} onClick={() => setErase((x) => !x)}>{erase ? t.eraserOn : t.eraser}</button>
        <button className="mode" onClick={startReplay} disabled={!!replay}>{replay ? t.replaying(replayN, replay.length) : t.timelapse}</button>
        <button className="mode" onClick={openQr}>{t.qr}</button>
        <button className="mode" onClick={takePostcard} disabled={!uid}>{t.postcard}</button>
        <button className="mode" onClick={openGallery}>{t.gallery}</button>
      </footer>
      {qr && (
        <div className="modal" onClick={() => setQr(null)}>
          <div className="qr-card">
            <img src={qr} alt="QR code" />
            <h2>{t.qrTitle}</h2>
            <p>{window.location.host + window.location.pathname}</p>
          </div>
        </div>
      )}
      {gallery && (
        <div className="modal" onClick={() => setGallery(null)}>
          <div className="gallery" onClick={(e) => e.stopPropagation()}>
            <h2>{t.galleryTitle}</h2>
            {gallery.length ? (
              <div className="gallery-grid">{gallery.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" loading="lazy" /></a>)}</div>
            ) : <p>{t.galleryEmpty}</p>}
          </div>
        </div>
      )}
      {notice && <div className="notice">{notice}</div>}
      <div className="hint">{t.hint}</div>
      {!loaded && <div className="loading">{t.loading}</div>}
    </div>
  )
}
