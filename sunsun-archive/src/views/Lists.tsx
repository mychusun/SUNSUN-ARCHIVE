import { useState } from 'react'
import { NO_FILTER, useApp } from '../app-context'
import { BOARD_LABEL, type Board, type Entry, type View } from '../types'
import { Cover, EntryIcon, Link, SortableList, Tag } from '../ui'
import { byDay, dateRange, shortDate, sorter } from '../util'
import { Tags } from './Calendar'

type ListView = Exclude<View, 'calendar'>

/**
 * 목록에서 끌어 옮긴 결과를 저장합니다.
 * - 날짜 순서가 그대로면 같은 날짜 안의 순서만 바뀐 것이므로 day_order 로 저장
 * - 날짜 순서를 벗어나면 그 보기를 '직접 정한 순서'로 바꾸고 manual_order 로 저장
 */
function useMove(view: ListView, groups: Entry[][]) {
  const app = useApp()
  return async (gi: number, next: Entry[]) => {
    const mode = app.sortOf(view)
    const before = groups[gi]
    if (mode !== 'manual' && next.every((e, i) => e.date === before[i].date)) {
      const changed = next.find((e, i) => e.id !== before[i].id)
      if (!changed) return
      const board = before[0].board
      const dayAll = app.entries.filter((e) => e.board === board && e.date === changed.date).sort(byDay)
      const moved = next.filter((e) => e.date === changed.date)
      const members = new Set(moved.map((e) => e.id))
      const ids = dayAll.map((e) => (members.has(e.id) ? moved.shift()!.id : e.id))
      await app.reorder(ids, 'day', changed.date ?? undefined)
      return
    }
    const all = groups.flatMap((g, i) => (i === gi ? next : g)).map((e) => e.id)
    if (!(await app.reorder(all, 'manual'))) return
    if (mode !== 'manual') await app.setSort(view, 'manual')
  }
}

const useCanOrder = () => {
  const { ordering, filter } = useApp()
  return ordering && !filter.cats.length && !filter.tags.length
}

export function OrderHint({ view }: { view: ListView }) {
  const app = useApp()
  if (!app.ordering) return null
  const filtered = app.filter.cats.length + app.filter.tags.length > 0
  return (
    <p className="hint" role="status">
      {filtered ? <>필터를 켠 동안에는 순서를 바꿀 수 없습니다. <button className="textbtn" onClick={() => app.setFilter(NO_FILTER)}>필터 지우기</button></>
        : app.sortOf(view) === 'manual' ? '손잡이를 끌어서 원하는 순서로 놓으세요. 놓는 즉시 저장됩니다.'
        : '손잡이를 끌어서 옮기세요. 날짜 순서를 벗어나게 놓으면 이 보기가 ‘직접 정한 순서’로 바뀝니다.'}
    </p>
  )
}

export function Category({ entries }: { entries: Entry[] }) {
  const app = useApp()
  const can = useCanOrder()
  const [closed, setClosed] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('closed') ?? '[]') } catch { return [] }
  })
  const toggle = (id: string) => {
    const n = closed.includes(id) ? closed.filter((x) => x !== id) : [...closed, id]
    setClosed(n)
    try { localStorage.setItem('closed', JSON.stringify(n)) } catch { /* 저장 못 해도 괜찮음 */ }
  }
  const cats = app.options.filter((o) => o.kind === 'category')
  const known = new Set(cats.map((c) => c.id))
  const cmp = sorter(app.sortOf('category'))
  const groups = [
    ...cats.map((c) => ({ id: c.id, o: c, list: entries.filter((e) => e.category_id === c.id).sort(cmp) })),
    // 노션처럼 카테고리가 없는 떡밥은 방문자에게 숨기고 관리자에게만 보여 줍니다.
    ...(app.admin ? [{ id: 'none', o: null, list: entries.filter((e) => !e.category_id || !known.has(e.category_id)).sort(cmp) }] : []),
  ].filter((g) => g.list.length)
  const move = useMove('category', groups.map((g) => g.list))
  if (!groups.length) return <p className="paper empty">조건에 맞는 떡밥이 없습니다.</p>
  return (
    <div className="paper groups">
      {groups.map((g, gi) => (
        <section key={g.id}>
          <h2>
            <button aria-expanded={!closed.includes(g.id)} onClick={() => toggle(g.id)}>
              <span className="tri" aria-hidden="true" />
              {g.o ? <Tag o={g.o} /> : <span className="tag none">카테고리 없음 (방문자에게는 안 보임)</span>}
              <span className="count">{g.list.length}</span>
            </button>
          </h2>
          {!closed.includes(g.id) && (
            <SortableList className="rows" items={g.list} disabled={!can} label={(e) => e.title} onOrder={(l) => void move(gi, l)}
              render={(e, handle) => <Row e={e} handle={handle} />} />
          )}
        </section>
      ))}
    </div>
  )
}

function Row({ e, handle, category }: { e: Entry; handle?: React.ReactNode; category?: boolean }) {
  return (
    <div className="row">
      {handle}
      <Link to={{ name: 'entry', id: e.id }}>
        <span className="row-t"><EntryIcon icon={e.icon} /><span>{e.title || '제목 없음'}</span></span>
        <Tags e={e} category={category} />
        <time>{dateRange(e, shortDate)}</time>
      </Link>
    </div>
  )
}

export function Gallery({ entries, view }: { entries: Entry[]; view: ListView }) {
  const app = useApp()
  const can = useCanOrder()
  const list = [...entries].sort(sorter(app.sortOf(view)))
  const move = useMove(view, [list])
  if (!list.length) return <p className="paper empty">{app.filter.cats.length + app.filter.tags.length ? '조건에 맞는 항목이 없습니다.' : '아직 올린 항목이 없습니다.'}</p>
  return (
    <SortableList className="gallery" grid items={list} disabled={!can} label={(e) => e.title} onOrder={(l) => void move(0, l)}
      render={(e, handle) => (
        <article className="card">
          {handle}
          <Link to={{ name: 'entry', id: e.id }}>
            <Cover e={e} />
            <h2><EntryIcon icon={e.icon} /><span>{e.title || '제목 없음'}</span></h2>
          </Link>
          {app.admin && !handle && <Link to={{ name: 'edit', id: e.id }} className="card-edit" aria-label={`${e.title} 썸네일 바꾸기`}>썸네일 바꾸기</Link>}
        </article>
      )} />
  )
}

export function Results({ entries, q }: { entries: Entry[]; q: string }) {
  const boards = (Object.keys(BOARD_LABEL) as Board[]).map((b) => ({ b, list: entries.filter((e) => e.board === b).sort(sorter('date_desc')) })).filter((g) => g.list.length)
  if (!boards.length) return <p className="paper empty">‘{q}’에 맞는 떡밥이 없습니다.</p>
  return (
    <div className="paper groups">
      {boards.map(({ b, list }) => (
        <section key={b}>
          <h2 className="plain">{BOARD_LABEL[b]} <span className="count">{list.length}</span></h2>
          <ul className="rows">{list.map((e) => <li key={e.id}><Row e={e} category /></li>)}</ul>
        </section>
      ))}
    </div>
  )
}
