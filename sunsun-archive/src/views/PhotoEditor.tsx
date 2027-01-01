import { useEffect, useRef, useState } from 'react'
import { Icon, Sheet } from '../ui'

/** 사진 편집 값. 원본은 그대로 두고 이 값만 바꿔서, 저장 전에는 언제든 다시 고칠 수 있습니다. */
export interface Edit {
  rot: 0 | 90 | 180 | 270
  fine: number
  fh: 1 | -1
  fv: 1 | -1
  /** 돌린 뒤의 사진을 1×1로 봤을 때 남길 부분 */
  crop: { x: number; y: number; w: number; h: number }
  ratio: number
  bright: number
  contrast: number
  sat: number
}
const FULL = { x: 0, y: 0, w: 1, h: 1 }
export const NO_EDIT: Edit = { rot: 0, fine: 0, fh: 1, fv: 1, crop: FULL, ratio: 0, bright: 100, contrast: 100, sat: 100 }

const RATIOS: [number, string][] = [[0, '자유'], [-1, '원본'], [1, '1:1'], [4 / 5, '4:5'], [3 / 4, '3:4'], [4 / 3, '4:3'], [16 / 9, '16:9'], [9 / 16, '9:16']]
const size = (b: ImageBitmap, e: Edit) => (e.rot % 180 ? { W: b.height, H: b.width } : { W: b.width, H: b.height })

/** 기울여도 모서리에 빈 곳이 생기지 않도록 살짝 키워서 그립니다. */
function paint(c: CanvasRenderingContext2D, b: ImageBitmap, e: Edit, W: number, H: number, k: number, ox = 0, oy = 0) {
  const t = (Math.abs(e.fine) * Math.PI) / 180
  const zoom = Math.cos(t) + Math.max(W / H, H / W) * Math.sin(t)
  c.save()
  c.translate((W / 2) * k - ox, (H / 2) * k - oy)
  c.scale(e.fh * zoom * k, e.fv * zoom * k)
  c.rotate(((e.rot + e.fine * e.fh * e.fv) * Math.PI) / 180)
  c.drawImage(b, -b.width / 2, -b.height / 2)
  c.restore()
}

/** 사파리는 캔버스 필터를 지원하지 않아서 밝기, 대비, 채도를 직접 계산합니다. */
function tone(c: CanvasRenderingContext2D, w: number, h: number, e: Edit) {
  if (e.bright === 100 && e.contrast === 100 && e.sat === 100) return
  const d = c.getImageData(0, 0, w, h)
  const p = d.data
  const [B, C, S] = [e.bright / 100, e.contrast / 100, e.sat / 100]
  const off = 127.5 * (1 - C)
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i] * B * C + off
    const g = p[i + 1] * B * C + off
    const b = p[i + 2] * B * C + off
    const l = 0.213 * r + 0.715 * g + 0.072 * b
    p[i] = l + (r - l) * S
    p[i + 1] = l + (g - l) * S
    p[i + 2] = l + (b - l) * S
  }
  c.putImageData(d, 0, 0)
}

async function render(b: ImageBitmap, e: Edit, png: boolean): Promise<Blob> {
  const { W, H } = size(b, e)
  let w = e.crop.w * W
  let h = e.crop.h * H
  const k = Math.min(1, Math.sqrt(16e6 / (w * h)))
  w = Math.max(1, Math.round(w * k))
  h = Math.max(1, Math.round(h * k))
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const c = cv.getContext('2d', { willReadFrequently: true })!
  if (!png) { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h) }
  paint(c, b, e, W, H, k, e.crop.x * W * k, e.crop.y * H * k)
  tone(c, w, h, e)
  return new Promise((ok, no) => cv.toBlob((x) => (x ? ok(x) : no(new Error('사진을 저장하지 못했습니다.'))), png ? 'image/png' : 'image/jpeg', 0.95))
}

/** 비율에 맞는 가장 큰 칸을 지금 칸의 가운데를 기준으로 잡습니다. */
function fit(c: Edit['crop'], a: number): Edit['crop'] {
  const w = Math.min(1, a)
  const h = w / a
  const s = Math.min(1, Math.max(c.w / w, c.h / h, 0.2))
  const nw = w * s
  const nh = h * s
  return { w: nw, h: nh, x: Math.min(1 - nw, Math.max(0, c.x + c.w / 2 - nw / 2)), y: Math.min(1 - nh, Math.max(0, c.y + c.h / 2 - nh / 2)) }
}

export function PhotoEditor({ source, start, onDone, onClose }: {
  source: Blob
  start: Edit
  onDone(file: File, edit: Edit): void
  onClose(): void
}) {
  const [bmp, setBmp] = useState<ImageBitmap | null>(null)
  const [e, setE] = useState(start)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const cv = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ how: string; px: number; py: number; c: Edit['crop'] } | null>(null)

  useEffect(() => {
    let live = true
    let made: ImageBitmap | null = null
    createImageBitmap(source).then((b) => { made = b; if (live) setBmp(b); else b.close() }, () => setErr('이 브라우저에서 열 수 없는 사진입니다. JPG나 PNG로 바꿔서 올려 주세요.'))
    return () => { live = false; made?.close() }
  }, [source])

  const dim = bmp && size(bmp, e)
  useEffect(() => {
    if (!bmp || !cv.current) return
    const { W, H } = size(bmp, e)
    const k = Math.min(1, 1100 / Math.max(W, H))
    cv.current.width = Math.round(W * k)
    cv.current.height = Math.round(H * k)
    paint(cv.current.getContext('2d')!, bmp, e, W, H, k)
  }, [bmp, e.rot, e.fine, e.fh, e.fv]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (p: Partial<Edit>) => setE((x) => ({ ...x, ...p }))
  /** 화면 비율 → 1×1 칸에서의 비율 */
  const lock = (x: Edit) => {
    if (!bmp || !x.ratio) return 0
    const { W, H } = size(bmp, x)
    return x.ratio < 0 ? 1 : (x.ratio * H) / W
  }
  const turn = (dir: 1 | -1) => setE((x) => {
    const c = x.crop
    const n: Edit = { ...x, rot: ((x.rot + dir * 90 + 360) % 360) as Edit['rot'], fh: x.fv, fv: x.fh, crop: dir > 0 ? { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w } : { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w } }
    const a = lock(n)
    return a ? { ...n, crop: fit(n.crop, a) } : n
  })
  const flip = (k: 'fh' | 'fv') => setE((x) => ({ ...x, [k]: -x[k], fine: -x.fine, crop: k === 'fh' ? { ...x.crop, x: 1 - x.crop.x - x.crop.w } : { ...x.crop, y: 1 - x.crop.y - x.crop.h } }))

  const move = (ev: React.PointerEvent) => {
    const d = drag.current
    if (!d || !box.current) return
    const r = box.current.getBoundingClientRect()
    const dx = (ev.clientX - d.px) / r.width
    const dy = (ev.clientY - d.py) / r.height
    const c = d.c
    const cl = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
    if (d.how === 'move') return set({ crop: { ...c, x: cl(c.x + dx, 0, 1 - c.w), y: cl(c.y + dy, 0, 1 - c.h) } })
    const MIN = 0.06
    let [l, t, rr, b] = [c.x, c.y, c.x + c.w, c.y + c.h]
    if (d.how.includes('w')) l = cl(l + dx, 0, rr - MIN)
    if (d.how.includes('e')) rr = cl(rr + dx, l + MIN, 1)
    if (d.how.includes('n')) t = cl(t + dy, 0, b - MIN)
    if (d.how.includes('s')) b = cl(b + dy, t + MIN, 1)
    const a = lock(e)
    if (a) {
      const west = d.how.includes('w')
      const north = d.how.includes('n')
      const w = Math.min(Math.max(rr - l, (b - t) * a), west ? rr : 1 - l, (north ? b : 1 - t) * a)
      const h = w / a
      if (west) l = rr - w; else rr = l + w
      if (north) t = b - h; else b = t + h
    }
    set({ crop: { x: l, y: t, w: rr - l, h: b - t } })
  }
  const grab = (how: string) => (ev: React.PointerEvent) => {
    ev.preventDefault()
    ev.stopPropagation()
    ;(ev.currentTarget as Element).setPointerCapture(ev.pointerId)
    drag.current = { how, px: ev.clientX, py: ev.clientY, c: e.crop }
  }
  const nudge = (ev: React.KeyboardEvent) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key]
    if (!d) return
    ev.preventDefault()
    const c = e.crop
    set({ crop: { ...c, x: Math.min(1 - c.w, Math.max(0, c.x + d[0] * 0.01)), y: Math.min(1 - c.h, Math.max(0, c.y + d[1] * 0.01)) } })
  }
  const pct = (n: number) => `${n * 100}%`
  const done = async () => {
    if (!bmp) return
    setBusy(true)
    try {
      const png = source.type === 'image/png'
      const out = await render(bmp, e, png)
      onDone(new File([out], png ? 'edited.png' : 'edited.jpg', { type: out.type }), e)
    } catch (x) { setErr(x instanceof Error ? x.message : String(x)); setBusy(false) }
  }

  return (
    <Sheet title="사진 편집" onClose={onClose}>
      {err ? <p className="error" role="alert">{err}</p> : !bmp || !dim ? <p className="empty">사진을 여는 중</p> : (
        <div className="pe">
          <div className="pe-stage">
            <div className="pe-pic" ref={box} style={{ aspectRatio: `${dim.W} / ${dim.H}`, ['--ar' as string]: dim.W / dim.H }}>
              <canvas ref={cv} style={{ filter: `brightness(${e.bright}%) contrast(${e.contrast}%) saturate(${e.sat}%)` }} />
              <div className="pe-crop" tabIndex={0} role="group" aria-label="남길 부분. 화살표 키로 옮길 수 있습니다"
                style={{ left: pct(e.crop.x), top: pct(e.crop.y), width: pct(e.crop.w), height: pct(e.crop.h) }}
                onPointerDown={grab('move')} onPointerMove={move} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }} onKeyDown={nudge}>
                {(e.ratio ? ['nw', 'ne', 'sw', 'se'] : ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e']).map((h) => <i key={h} className={`h-${h}`} onPointerDown={grab(h)} />)}
              </div>
            </div>
          </div>
          <div className="pe-tools">
            <div className="pe-row">
              <button type="button" className="btn" onClick={() => turn(-1)}><Icon n="rotl" />왼쪽으로 회전</button>
              <button type="button" className="btn" onClick={() => turn(1)}><Icon n="rotr" />오른쪽으로 회전</button>
              <button type="button" className="btn" onClick={() => flip('fh')}><Icon n="fliph" />좌우 반전</button>
              <button type="button" className="btn" onClick={() => flip('fv')}><Icon n="flipv" />상하 반전</button>
            </div>
            <div className="seg small" role="group" aria-label="자르기 비율">
              {RATIOS.map(([r, label]) => (
                <button type="button" key={label} aria-pressed={e.ratio === r} onClick={() => setE((x) => {
                  const n = { ...x, ratio: r }
                  const a = lock(n)
                  return a ? { ...n, crop: fit(x.crop, a) } : n
                })}>{label}</button>
              ))}
            </div>
            {([['fine', '기울기', -45, 45, '°'], ['bright', '밝기', 50, 150, ''], ['contrast', '대비', 50, 150, ''], ['sat', '채도', 0, 200, '']] as const).map(([k, label, lo, hi, unit]) => (
              <label key={k} className="pe-slide"><span>{label}</span>
                <input type="range" min={lo} max={hi} value={e[k]} onChange={(x) => set({ [k]: +x.target.value })} />
                <output>{k === 'fine' ? e.fine : e[k] - 100}{unit}</output>
              </label>
            ))}
          </div>
          <div className="actions">
            <button type="button" className="btn primary" disabled={busy} onClick={() => void done()}>{busy ? '적용하는 중' : '적용'}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setE(NO_EDIT)}>처음으로</button>
            <button type="button" className="btn" disabled={busy} onClick={onClose}>취소</button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
