import {
  DndContext, DragOverlay, closestCenter, pointerWithin, useDroppable, type CollisionDetection, type DragEndEvent, type DragOverEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useMemo, useState, type ReactNode } from 'react'
import { NO_FILTER, useApp } from '../app-context'
import type { Entry } from '../types'
import { Cover, EntryIcon, Icon, Link, Sheet, SortableList, Tag, useDragSensors, useMedia } from '../ui'
import { byDay, longDate, today, ymd } from '../util'

type Cols = Record<string, string[]>

// 포인터가 있는 칸을 먼저 찾고, 그 칸 안에서 가장 가까운 떡밥을 고릅니다.
const collide: CollisionDetection = (a) => {
  const hit = pointerWithin(a)
  if (!hit.length) return closestCenter(a)
  const item = hit.find((h) => !String(h.id).startsWith('day:'))
  if (item) return [item]
  const day = hit[0]
  const inside = (a.droppableContainers.find((c) => c.id === day.id)?.data.current?.ids ?? []) as string[]
  if (!inside.length) return [day]
  return closestCenter({ ...a, droppableContainers: a.droppableContainers.filter((c) => inside.includes(String(c.id))) })
}

function Pill({ e }: { e: Entry }) {
  return (
    <Link to={{ name: 'entry', id: e.id }} className="pill" title={e.title}>
      <EntryIcon icon={e.icon} /><span className="t">{e.title || '제목 없음'}</span>
    </Link>
  )
}

function MovablePill({ e }: { e: Entry }) {
  const s = useSortable({ id: e.id })
  return (
    <div
      ref={s.setNodeRef}
      className={`pill movable ${s.isDragging ? 'ghost' : ''}`}
      style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}
      {...s.attributes}
      {...s.listeners}
      title={e.title}
    >
      <EntryIcon icon={e.icon} /><span className="t">{e.title || '제목 없음'}</span>
    </div>
  )
}

function Cell({ date, ids, className, children }: { date: string; ids: string[]; className: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${date}`, data: { ids } })
  return <div ref={setNodeRef} role="gridcell" className={`${className} ${isOver ? 'over' : ''}`}>{children}</div>
}

export function Calendar({ entries }: { entries: Entry[] }) {
  const app = useApp()
  const { y, m } = app.month
  const small = useMedia('(max-width: 760px)')
  const [day, setDay] = useState<string | null>(null)
  const [draft, setDraft] = useState<Cols | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const sensors = useDragSensors()
  const filtered = app.filter.cats.length + app.filter.tags.length > 0
  const ordering = app.ordering && !small && !filtered
  const now = today()

  const dates = useMemo(() => {
    const first = new Date(y, m, 1).getDay()
    const count = Math.ceil((first + new Date(y, m + 1, 0).getDate()) / 7) * 7
    return Array.from({ length: count }, (_, i) => ymd(y, m, 1 - first + i))
  }, [y, m])
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries])
  const base = useMemo(() => {
    const c: Record<string, Entry[]> = Object.fromEntries(dates.map((d) => [d, []]))
    for (const e of entries) {
      if (!e.date) continue
      if (!e.end_date || e.end_date <= e.date) c[e.date]?.push(e)
      else for (const d of dates) if (d >= e.date && d <= e.end_date) c[d].push(e)
    }
    return Object.fromEntries(Object.entries(c).map(([d, l]) => [d, l.sort(byDay).map((e) => e.id)])) as Cols
  }, [entries, dates])
  // 여러 날에 걸친 떡밥은 시작 날짜 칸에서만 옮길 수 있습니다.
  const cols = draft ?? base
  const own = (d: string, ids: string[]) => ids.filter((id) => draft || byId.get(id)?.date === d)

  const colOf = (c: Cols, id: string) =>
    id.startsWith('day:') ? id.slice(4) : dates.find((d) => c[d].includes(id) && (draft || byId.get(id)?.date === d))
  const over = ({ active, over }: DragOverEvent) => {
    if (!over || !draft) return
    const a = String(active.id)
    const from = colOf(draft, a)
    const to = colOf(draft, String(over.id))
    if (!from || !to || from === to) return
    const i = draft[to].indexOf(String(over.id))
    const next = [...draft[to]]
    next.splice(i < 0 ? next.length : i, 0, a)
    setDraft({ ...draft, [from]: draft[from].filter((x) => x !== a), [to]: next })
  }
  const end = async ({ active, over }: DragEndEvent) => {
    const d = draft
    setActive(null)
    if (!d || !over) return setDraft(null)
    const a = String(active.id)
    const to = colOf(d, a)
    if (!to) return setDraft(null)
    const i = d[to].indexOf(String(over.id))
    const ids = i < 0 ? d[to] : arrayMove(d[to], d[to].indexOf(a), i)
    const before = own(to, base[to])
    if (ids.join() !== before.join()) void app.reorder(ids, 'day', to)
    setDraft(null)
  }

  const years = useMemo(() => {
    const ys = entries.flatMap((e) => (e.date ? [+e.date.slice(0, 4)] : []))
    // 떡밥이 없어도 2020년부터는 언제나 고를 수 있습니다.
    const lo = Math.min(...ys, 2020, y)
    const hi = Math.max(...ys, new Date().getFullYear(), y)
    return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
  }, [entries, y])
  const move = (n: number) => { const t = new Date(y, m + n, 1); app.setMonth({ y: t.getFullYear(), m: t.getMonth() }) }
  const dayEntries = day ? entries.filter((e) => e.date === day || (e.date && e.end_date && e.date <= day && day <= e.end_date)).sort(byDay) : []

  return (
    <>
      <div className="monthbar">
        <div className="monthpick">
          <select aria-label="연도" value={y} onChange={(e) => app.setMonth({ y: +e.target.value, m })}>
            {years.map((v) => <option key={v} value={v}>{v}년</option>)}
          </select>
          <select aria-label="월" value={m} onChange={(e) => app.setMonth({ y, m: +e.target.value })}>
            {Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{i + 1}월</option>)}
          </select>
        </div>
        <div className="monthnav">
          <button className="iconbtn" onClick={() => move(-1)} aria-label="이전 달"><Icon n="left" /></button>
          <button className="textbtn" onClick={() => { const t = new Date(); app.setMonth({ y: t.getFullYear(), m: t.getMonth() }) }}>오늘</button>
          <button className="iconbtn" onClick={() => move(1)} aria-label="다음 달"><Icon n="right" /></button>
        </div>
      </div>
      {app.ordering && (
        <p className="hint" role="status">
          {small ? '날짜를 누르면 그날의 떡밥 순서를 바꿀 수 있습니다.'
            : filtered ? <>필터를 켠 동안에는 순서를 바꿀 수 없습니다. <button className="textbtn" onClick={() => app.setFilter(NO_FILTER)}>필터 지우기</button></>
            : '떡밥을 끌어서 원하는 순서로 놓으세요. 다른 날짜 칸에 놓으면 날짜도 함께 바뀝니다.'}
        </p>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={collide}
        onDragStart={(e) => {
          setActive(String(e.active.id))
          setDraft(Object.fromEntries(dates.map((d) => [d, base[d].filter((id) => byId.get(id)?.date === d)])))
        }}
        onDragOver={over}
        onDragEnd={end}
        onDragCancel={() => { setDraft(null); setActive(null) }}
      >
        <div className="cal" role="grid" aria-label={`${y}년 ${m + 1}월`}>
          <div className="week" role="row">{[...'일월화수목금토'].map((d) => <span key={d} role="columnheader">{d}</span>)}</div>
          <div className="days">
            {dates.map((d) => {
              const ids = cols[d]
              const out = +d.slice(5, 7) !== m + 1
              const wd = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)).getDay()
              const num = +d.slice(8) === 1 ? `${+d.slice(5, 7)}월 1일` : String(+d.slice(8))
              return (
                <Cell key={d} date={d} ids={ids} className={`cell ${out ? 'out' : ''} ${wd % 6 === 0 ? 'wkend' : ''} ${d === now ? 'today' : ''}`}>
                  <button className="num" onClick={() => setDay(d)} aria-label={`${longDate(d)}, 떡밥 ${ids.length}개 보기`}><span>{num}</span></button>
                  {small ? (
                    <div className="dots" aria-hidden="true">{ids.slice(0, 6).map((id) => <EntryIcon key={id} icon={byId.get(id)?.icon || '📁'} />)}{ids.length > 6 && <small>+{ids.length - 6}</small>}</div>
                  ) : (
                    <SortableContext items={own(d, ids)} strategy={verticalListSortingStrategy}>
                      {ids.map((id) => {
                        const e = byId.get(id)
                        return e && (ordering && own(d, ids).includes(id) ? <MovablePill key={id} e={e} /> : <Pill key={id} e={e} />)
                      })}
                    </SortableContext>
                  )}
                </Cell>
              )
            })}
          </div>
        </div>
        <DragOverlay>
          {active && byId.get(active) && <div className="pill lifted"><EntryIcon icon={byId.get(active)!.icon} /><span className="t">{byId.get(active)!.title}</span></div>}
        </DragOverlay>
      </DndContext>
      {day && (
        <Sheet side title={longDate(day)} onClose={() => setDay(null)}>
          {!dayEntries.length && <p className="empty">이 날짜에는 떡밥이 없습니다.</p>}
          <SortableList
            className="daylist"
            items={dayEntries}
            disabled={!app.admin || filtered || dayEntries.some((e) => e.date !== day) || dayEntries.length < 2}
            label={(e) => e.title}
            onOrder={(l) => void app.reorder(l.map((e) => e.id), 'day', day)}
            render={(e, handle, i) => (
              <div className="dayrow">
                {handle}
                <Link to={{ name: 'entry', id: e.id }}>
                  <Cover e={e} />
                  <span className="dayrow-t"><b><EntryIcon icon={e.icon} />{e.title || '제목 없음'}</b><Tags e={e} /></span>
                </Link>
                {handle && (
                  <span className="updown">
                    {([-1, 1] as const).map((n) => (
                      <button key={n} className="iconbtn" disabled={i + n < 0 || i + n >= dayEntries.length} aria-label={`${e.title} ${n < 0 ? '위로' : '아래로'}`}
                        onClick={() => void app.reorder(arrayMove(dayEntries, i, i + n).map((x) => x.id), 'day', day)}><Icon n={n < 0 ? 'up' : 'down'} size={16} /></button>
                    ))}
                  </span>
                )}
              </div>
            )}
          />
          {app.admin && <Link to={{ name: 'new', board: 'main', date: day }} className="btn"><Icon n="plus" />이 날짜에 떡밥 추가</Link>}
        </Sheet>
      )}
    </>
  )
}

export function Tags({ e, category }: { e: Entry; category?: boolean }) {
  const { options } = useApp()
  const list = [...(category && e.category_id ? [e.category_id] : []), ...e.tag_ids].flatMap((id) => options.find((o) => o.id === id) ?? [])
  return list.length ? <span className="tags">{list.map((o) => <Tag key={o.id} o={o} />)}</span> : null
}
