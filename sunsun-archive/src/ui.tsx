import {
  DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useEffect, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from 'react'
import { PRESETS, S_MAX, V_MIN, fromHsv, hexOf, inkOn, toHsv, type HSV } from './color'
import { go, href, type Route } from './router'
import { store } from './store'
import type { Entry, Option } from './types'

// iOS 기본 앱처럼 끝이 둥글고 굵기가 고른 선 아이콘
const PATHS = {
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.4 15.4 20.5 20.5',
  filter: 'M12 2.8a9.2 9.2 0 1 0 0 18.4 9.2 9.2 0 0 0 0-18.4zM7.4 9.2h9.2M9 12.4h6M10.7 15.6h2.6',
  sort: 'M7.5 19.5v-15M3.8 8.2l3.7-3.7 3.7 3.7M16.5 4.5v15M12.8 15.8l3.7 3.7 3.7-3.7',
  left: 'M15 4.5 7.5 12l7.5 7.5', right: 'M9 4.5l7.5 7.5L9 19.5', up: 'M4.5 15.5 12 8l7.5 7.5', down: 'M4.5 8.5 12 16l7.5-7.5',
  close: 'M6 6l12 12M18 6 6 18', plus: 'M12 4.5v15M4.5 12h15',
  edit: 'M12.5 4.5H7a3 3 0 0 0-3 3V17a3 3 0 0 0 3 3h9.5a3 3 0 0 0 3-3v-5.5M10 14l.6-2.8 7.7-7.6a1.55 1.55 0 0 1 2.2 2.2l-7.7 7.6z',
  trash: 'M4 6.5h16M9 6.3V4.8a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 4.8v1.5M5.8 6.5l.8 12a2.2 2.2 0 0 0 2.2 2.1h6.4a2.2 2.2 0 0 0 2.2-2.1l.8-12M10 10.3l.2 6.4M14 10.3l-.2 6.4',
  import: 'M12 3.5v11M7.8 10.5l4.2 4.2 4.2-4.2M4.5 15.5V18a2.5 2.5 0 0 0 2.5 2.5h10a2.5 2.5 0 0 0 2.5-2.5v-2.5',
  rotr: 'M19.5 12a7.5 7.5 0 1 1-2.6-5.7L19.5 8.5M19.5 3.8v4.7h-4.7',
  rotl: 'M4.5 12a7.5 7.5 0 1 0 2.6-5.7L4.5 8.5M4.5 3.8v4.7h4.7',
  fliph: 'M12 3.5v17M8.8 7v10H3.5zM15.2 7v10h5.3z',
  flipv: 'M3.5 12h17M7 8.8h10V3.5zM7 15.2h10v5.3z',
  play: 'M8 5.6v12.8a.8.8 0 0 0 1.2.7l10.4-6.4a.8.8 0 0 0 0-1.4L9.2 4.9A.8.8 0 0 0 8 5.6z',
  order: 'M4 7h9M4 12h9M4 17h9M18 5v14M15.3 7.7 18 5l2.7 2.7M15.3 16.3 18 19l2.7-2.7',
} as const
export const Icon = ({ n, size = 19 }: { n: keyof typeof PATHS; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={n === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[n]} />
  </svg>
)
const Grip = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
    <path d="M4 7.5h16M4 12h16M4 16.5h16" />
  </svg>
)

export function Link({ to, onClick, ...p }: { to: Route } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  return (
    <a
      {...p}
      href={href(to)}
      onClick={(e) => {
        onClick?.(e)
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return
        e.preventDefault()
        void go(to)
      }}
    />
  )
}

/** 이모지 또는 이미지 아이콘 */
export function EntryIcon({ icon, className = 'ico' }: { icon: string; className?: string }) {
  if (!icon) return null
  if (/[/.]/.test(icon) && icon.length > 8) return <img className={className} src={store.fileUrl(icon)} alt="" />
  return <span className={className}>{icon}</span>
}

export const Tag = ({ o }: { o: Pick<Option, 'name' | 'color'> }) => <span className="tag" style={{ background: hexOf(o.color), color: inkOn(o.color) }}>{o.name}</span>

export function Cover({ e }: { e: Entry }) {
  const [bad, setBad] = useState(false)
  const src = e.thumb && store.fileUrl(e.thumb)
  return (
    <div className="cover">
      {src && !bad ? <img src={src} alt="" loading="lazy" onError={() => setBad(true)} /> : <EntryIcon icon={e.icon || '📁'} className="cover-ico" />}
    </div>
  )
}

export function Popover({ label, children, active, icon }: { label: string; children: ReactNode; active?: boolean; icon: keyof typeof PATHS }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('pointerdown', out)
    addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className="pop" ref={ref}>
      <button className={`tool ${active ? 'on' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon n={icon} /><span>{label}</span>
      </button>
      {open && <div className="pop-body">{children}</div>}
    </div>
  )
}

/** 화면 위에 뜨는 창. 휴대폰에서는 아래에서 올라옵니다. */
export function Sheet({ title, onClose, children, side }: { title: ReactNode; onClose(): void; children: ReactNode; side?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={side ? 'sheet side' : 'sheet'}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="sheet-in">
        <header><h2>{title}</h2><button className="iconbtn" onClick={onClose} aria-label="닫기"><Icon n="close" /></button></header>
        {children}
      </div>
    </dialog>
  )
}

export const useDragSensors = () =>
  useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 120, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

function Item({ id, label, children }: { id: string; label: string; children(handle: ReactNode): ReactNode }) {
  const s = useSortable({ id })
  return (
    <li
      ref={s.setNodeRef}
      className={s.isDragging ? 'dragging' : ''}
      style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}
    >
      {children(
        <button type="button" className="grip" {...s.attributes} {...s.listeners} aria-label={`${label} 순서 옮기기`}><Grip /></button>,
      )}
    </li>
  )
}

export function SortableList<T extends { id: string }>({ items, onOrder, render, className, grid, disabled, label }: {
  items: T[]
  onOrder(items: T[]): void
  render(item: T, handle: ReactNode, i: number): ReactNode
  className?: string
  grid?: boolean
  disabled?: boolean
  label(item: T): string
}) {
  const sensors = useDragSensors()
  if (disabled) return <ul className={className}>{items.map((x, i) => <li key={x.id}>{render(x, null, i)}</li>)}</ul>
  const end = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const at = (id: unknown) => items.findIndex((x) => x.id === id)
    onOrder(arrayMove(items, at(active.id), at(over.id)))
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}>
      <SortableContext items={items} strategy={grid ? rectSortingStrategy : verticalListSortingStrategy}>
        <ul className={`${className ?? ''} sorting`}>
          {items.map((x, i) => <Item key={x.id} id={x.id} label={label(x)}>{(h) => render(x, h, i)}</Item>)}
        </ul>
      </SortableContext>
    </DndContext>
  )
}

export function useMedia(q: string) {
  const [v, set] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q)
    const f = () => set(m.matches)
    m.addEventListener('change', f)
    f()
    return () => m.removeEventListener('change', f)
  }, [q])
  return v
}

/** 파스텔 스펙트럼 판: 위 네모는 진하기와 밝기, 아래 띠는 색조 */
export function Spectrum({ name, value, onChange }: { name: string; value: string; onChange(c: string): void }) {
  const [hsv, setHsv] = useState<HSV>(() => toHsv(value))
  const [text, setText] = useState(hexOf(value))
  const now = fromHsv(hsv)
  useEffect(() => {
    if (fromHsv(hsv) !== hexOf(value)) { setHsv(toHsv(value)); setText(hexOf(value)) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  const pick = (n: HSV, typed?: string) => {
    const c = fromHsv(n)
    setHsv(n)
    setText(typed ?? c)
    onChange(c)
  }
  const cut = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
  const area = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    pick({ ...hsv, s: S_MAX * cut((e.clientX - r.left) / r.width), v: 1 - (1 - V_MIN) * cut((e.clientY - r.top) / r.height) })
  }
  return (
    <div className="spectrum">
      <Tag o={{ name, color: now }} />
      <div className="sv" role="slider" tabIndex={0} aria-label="진하기와 밝기" aria-valuenow={Math.round((hsv.s / S_MAX) * 100)} aria-valuetext={`진하기 ${Math.round((hsv.s / S_MAX) * 100)}, 밝기 ${Math.round(hsv.v * 100)}`}
        style={{ backgroundColor: fromHsv({ h: hsv.h, s: S_MAX, v: 1 }) }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); area(e) }}
        onPointerMove={(e) => { if (e.buttons) area(e) }}
        onKeyDown={(e) => {
          const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
          if (!d) return
          e.preventDefault()
          pick({ ...hsv, s: cut(hsv.s + d[0] * 0.01, 0, S_MAX), v: cut(hsv.v + d[1] * 0.01, V_MIN) })
        }}>
        <i style={{ left: `${cut(hsv.s / S_MAX) * 100}%`, top: `${cut((1 - hsv.v) / (1 - V_MIN)) * 100}%`, background: now }} />
      </div>
      <input className="hue" type="range" min={0} max={359} value={Math.round(hsv.h) % 360} aria-label="색조"
        onChange={(e) => pick({ h: +e.target.value, s: hsv.s < 0.05 ? 0.1 : Math.min(S_MAX, hsv.s), v: Math.max(V_MIN, hsv.v) })} />
      <div className="presets">{PRESETS.map((c) => <button type="button" key={c} style={{ background: c }} aria-label={`색 ${c}`} aria-pressed={c === now} onClick={() => pick(toHsv(c))} />)}</div>
      <label className="hexline">색상 코드<input value={text} maxLength={7} spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} onChange={(e) => {
        const v = e.target.value.trim()
        const full = v.startsWith('#') ? v : `#${v}`
        if (/^#[0-9a-f]{6}$/i.test(full)) pick(toHsv(full), v)
        else setText(v)
      }} onBlur={() => setText(now)} /></label>
    </div>
  )
}

/** 이미 있는 태그의 색 바꾸기. 고르는 대로 저장합니다. */
export function ColorPick({ name, value, onSave }: { name: string; value: string; onSave(c: string): void }) {
  const [open, setOpen] = useState(false)
  const [color, setColor] = useState(hexOf(value))
  const ref = useRef<HTMLDivElement>(null)
  const timer = useRef(0)
  const latest = useRef(onSave)
  latest.current = onSave
  const pending = useRef('')
  const flush = () => {
    clearTimeout(timer.current)
    if (pending.current) { latest.current(pending.current); pending.current = '' }
  }
  useEffect(() => { if (!pending.current) setColor(hexOf(value)) }, [value])
  useEffect(() => () => flush(), [])
  useEffect(() => {
    if (!open) return
    const shut = () => { flush(); setOpen(false) }
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) shut() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') shut() }
    addEventListener('pointerdown', out)
    addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className="cpick" ref={ref}>
      <button type="button" className="swatch" style={{ background: color }} aria-label={`${name} 색상 바꾸기, 지금 ${color}`} aria-expanded={open} onClick={() => { if (open) flush(); setOpen(!open) }} />
      {open && <div className="cpick-body"><Spectrum name={name} value={color} onChange={(c) => {
        setColor(c)
        pending.current = c
        clearTimeout(timer.current)
        timer.current = window.setTimeout(flush, 450)
      }} /></div>}
    </div>
  )
}

/** 새 카테고리, 태그 만들기: 글자를 쓰면 바로 아래에 스펙트럼이 열립니다. */
export function NewOption({ label, start, onAdd }: { label: string; start: string; onAdd(name: string, color: string): Promise<boolean> }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState(start)
  const [busy, setBusy] = useState(false)
  const on = name.trim() !== ''
  const add = async () => {
    if (!on || busy) return
    setBusy(true)
    if (await onAdd(name.trim(), color)) setName('')
    setBusy(false)
  }
  return (
    <div className={`newoption ${on ? 'on' : ''}`}>
      <label>새 {label} 이름
        <input value={name} placeholder="이름을 쓰면 색을 고를 수 있습니다" onChange={(e) => { if (!on) setColor(start); setName(e.target.value) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!e.nativeEvent.isComposing) void add() } }} />
      </label>
      {on && (
        <>
          <Spectrum name={name.trim()} value={color} onChange={setColor} />
          <div className="actions">
            <button type="button" className="btn primary" disabled={busy} onClick={() => void add()}>이 색으로 추가</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setName('')}>취소</button>
          </div>
        </>
      )}
    </div>
  )
}
