import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Ctx, NO_FILTER, useApp, type AppCtx, type Filter } from './app-context'
import { go, useRoute } from './router'
import { store, type Data } from './store'
import { VIEWS, type SortMode, type View } from './types'
import { EntryIcon, Icon, Link, Popover, Tag } from './ui'
import { errText, isOwnThumb, norm } from './util'
import { AdminHome, AdminShell, ImportPage, InfoPage, Login, TagsPage } from './views/Admin'
import { Calendar } from './views/Calendar'
import { Editor } from './views/Editor'
import { EntryPage } from './views/EntryPage'
import { Category, Gallery, OrderHint, Results } from './views/Lists'

type Ask = { title: string; body: string; ok: string; done(v: boolean): void }

export function App() {
  const route = useRoute()
  const [data, setData] = useState<Data | null>(null)
  const [err, setErr] = useState('')
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  // 수정 도구는 관리자 모드(/admin) 안에서만 나타납니다.
  const admin = signedIn === true && route.zone === 'admin'
  const [month, setMonth] = useState(() => { const t = new Date(); return { y: t.getFullYear(), m: t.getMonth() } })
  const [ordering, setOrdering] = useState(false)
  const [filter, setFilter] = useState<Filter>(NO_FILTER)
  const [local, setLocal] = useState<Partial<Record<View, SortMode>>>({})
  const [note, setNote] = useState<{ text: string; bad?: boolean; n: number } | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const chain = useRef<Promise<unknown>>(Promise.resolve())

  const reload = useCallback(async () => { setData(await store.load()) }, [])
  const start = useCallback(() => {
    setErr('')
    reload().catch((e) => setErr(errText(e)))
    store.isAdmin().then(setSignedIn, () => setSignedIn(false))
  }, [reload])
  useEffect(start, [start])
  useEffect(() => { if (data) document.title = data.settings.title }, [data])
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(null), note.bad ? 7000 : 2600)
    return () => clearTimeout(t)
  }, [note])
  const toast = useCallback((text: string, bad?: boolean) => setNote({ text, bad, n: Date.now() }), [])

  const ctx = useMemo<AppCtx | null>(() => {
    if (!data) return null
    const patch = (p: (d: Data) => Partial<Data>) => setData((d) => d && { ...d, ...p(d) })
    return {
      ...data, admin, month, setMonth, ordering: ordering && admin, setOrdering, filter, setFilter, reload, toast,
      sortOf: (v) => local[v] ?? data.settings.sort[v],
      async setSort(v, m) {
        if (!admin) return setLocal((l) => ({ ...l, [v]: m }))
        const settings = { ...data.settings, sort: { ...data.settings.sort, [v]: m } }
        try {
          await store.saveSettings(settings)
          patch(() => ({ settings }))
          setLocal((l) => ({ ...l, [v]: undefined }))
        } catch (e) { toast(errText(e), true) }
      },
      async saveEntry(e) {
        await store.saveEntry(e)
        const { blocks: _, keywords: __, ...rest } = e
        patch((d) => ({ entries: [...d.entries.filter((x) => x.id !== e.id), rest] }))
      },
      async deleteEntry(e, blocks) {
        await store.deleteEntry(e.id)
        patch((d) => ({ entries: d.entries.filter((x) => x.id !== e.id) }))
        const files = [e.icon.includes('/icon.') && !/^https?:/.test(e.icon) ? e.icon : '', isOwnThumb(e.thumb) ? e.thumb : '', ...blocks.flatMap((b) => [b.path, b.thumb])].filter((p): p is string => !!p)
        if (files.length) await store.removeFiles(files).catch(() => {})
        toast('삭제했습니다.')
      },
      async reorder(ids, field, date) {
        const at = new Map(ids.map((id, i) => [id, i + 1]))
        patch((d) => ({
          entries: d.entries.map((e) => {
            const n = at.get(e.id)
            return n === undefined ? e : field === 'manual' ? { ...e, manual_order: n } : { ...e, day_order: n, date: date ?? e.date }
          }),
        }))
        // 빠르게 여러 번 옮겨도 옮긴 차례대로 저장합니다.
        const job = chain.current.then(() => store.reorder(ids, field, date))
        chain.current = job.catch(() => {})
        try { await job; toast('순서를 저장했습니다.'); return true } catch (e) {
          toast(`순서를 저장하지 못했습니다. ${errText(e)}`, true)
          await reload().catch(() => {})
          return false
        }
      },
      async saveOption(o) {
        await store.saveOption(o)
        patch((d) => ({ options: [...d.options.filter((x) => x.id !== o.id), o].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)) }))
      },
      async deleteOption(id) {
        await store.deleteOption(id)
        patch((d) => ({ options: d.options.filter((o) => o.id !== id), entries: d.entries.map((e) => (e.category_id === id ? { ...e, category_id: null } : e)) }))
        setFilter(NO_FILTER)
      },
      async saveSettings(s) { await store.saveSettings(s); patch(() => ({ settings: s })) },
      confirm: (title, body, ok) => new Promise((done) => setAsk({ title, body, ok, done })),
      async logout() { await store.logout(); setSignedIn(false); setOrdering(false); void go({ name: 'calendar', zone: 'site' }) },
    }
  }, [data, admin, month, ordering, filter, local, reload, toast])

  if (err) return <div className="boot"><p className="error">{err}</p><button className="btn" onClick={start}>다시 불러오기</button></div>
  if (!ctx) return <div className="boot" role="status">불러오는 중</div>

  const view = VIEWS.find((v) => v.id === route.name)
  const demo = store.demo && <p className="demo">체험 화면입니다. 예시 떡밥만 들어 있고, 바꾼 내용은 새로고침하면 사라집니다.{import.meta.env.MODE !== 'preview' && ' src/config.ts 에 Supabase 주소와 키를 넣으면 실제 사이트로 바뀝니다.'}</p>
  const page = view ? <Board key={route.zone} view={view.id} /> : route.name === 'entry' ? <EntryPage id={route.id} /> : null
  return (
    <Ctx value={ctx}>
      {demo}
      {route.zone === 'admin' ? (
        signedIn === null ? <div className="boot" role="status">확인하는 중</div>
        : !signedIn ? <div className="folder"><Login onDone={() => setSignedIn(true)} /></div>
        : (
          <AdminShell>
            {page
              ?? (route.name === 'edit' ? <Editor key={route.id} id={route.id} />
              : route.name === 'new' ? <Editor key={`${route.board}${route.date}`} board={route.board} date={route.date} />
              : route.name === 'import' ? <ImportPage />
              : route.name === 'tags' ? <TagsPage />
              : route.name === 'info' ? <InfoPage />
              : <AdminHome />)}
          </AdminShell>
        )
      ) : (
        <>
          <Head compact={!view} />
          <div className="folder">{page}</div>
          <footer>
            <p>©mychusun</p>
            <p>오류 제보 X(구 트위터) <a href="https://x.com/mychusun" target="_blank" rel="noreferrer">@mychusun</a> 또는 <a href="https://spin-spin.com/mychusun" target="_blank" rel="noreferrer">https://spin-spin.com/mychusun</a></p>
            <Link to={{ name: 'home' }}>관리자 모드</Link>
          </footer>
        </>
      )}
      <div className="toasts" role="status" aria-live="polite">{note && <p key={note.n} className={note.bad ? 'bad' : ''}>{note.text}</p>}</div>
      {ask && <Confirm ask={ask} close={() => setAsk(null)} />}
    </Ctx>
  )
}

function Confirm({ ask, close }: { ask: Ask; close(): void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  const end = (v: boolean) => { ask.done(v); close() }
  return (
    <dialog ref={ref} className="confirm" onCancel={(e) => { e.preventDefault(); end(false) }}>
      <h2>{ask.title}</h2><p>{ask.body}</p>
      <div className="actions"><button className="btn primary" onClick={() => end(true)}>{ask.ok}</button><button className="btn" autoFocus onClick={() => end(false)}>취소</button></div>
    </dialog>
  )
}

function Head({ compact }: { compact: boolean }) {
  const app = useApp()
  const route = useRoute()
  const s = app.settings
  const board = route.name === 'entry' ? app.entries.find((e) => e.id === route.id)?.board : null
  const active = compact ? VIEWS.find((v) => v.board === board)?.id : route.name
  return (
    <header className={`head ${compact ? 'compact' : ''}`}>
      {s.cover && !compact && <img className="sitecover" src={store.fileUrl(s.cover)} alt="" />}
      <div className="wrap title">
        <Link to={{ name: 'calendar' }} className="brand"><EntryIcon icon={s.icon} /><span>{s.title}</span></Link>
        {!compact && s.description && <p>{s.description}</p>}
      </div>
      <nav className="wrap tabs" aria-label="보기">
        {VIEWS.map((v) => (
          <Link key={v.id} to={{ name: v.id }} className={active === v.id ? 'on' : ''} aria-current={route.name === v.id ? 'page' : undefined}>
            {v.label}<span className="em" aria-hidden="true">{v.emoji}</span>
          </Link>
        ))}
      </nav>
    </header>
  )
}

const SORTS: [SortMode, string][] = [['date_asc', '날짜 오래된 순'], ['date_desc', '날짜 최신순'], ['manual', '직접 정한 순서']]

function Board({ view }: { view: View }) {
  const app = useApp()
  const { filter, setFilter, options } = app
  const board = VIEWS.find((v) => v.id === view)!.board
  const [q, setQ] = useState(filter.q)
  useEffect(() => { const t = setTimeout(() => { if (q !== filter.q) setFilter({ ...filter, q }) }, 120); return () => clearTimeout(t) }, [q, filter, setFilter])
  // 서치 키워드는 서버에서만 비교하고, 걸린 떡밥 번호만 받아 옵니다.
  const [hits, setHits] = useState<{ q: string; ids: Set<string> } | null>(null)
  const { toast } = app
  useEffect(() => {
    const k = filter.q.trim()
    if (!k) return setHits(null)
    let live = true
    const t = setTimeout(() => {
      store.searchKeywords(k).then((ids) => live && setHits({ q: k, ids: new Set(ids) }), (e) => { if (live) { setHits({ q: k, ids: new Set() }); toast(errText(e), true) } })
    }, 150)
    return () => { live = false; clearTimeout(t) }
  }, [filter.q, toast])
  const searching = !!filter.q.trim() && hits?.q !== filter.q.trim()
  const found = useMemo(() => {
    const k = norm(filter.q)
    if (!k) return null
    const names = new Map(options.map((o) => [o.id, o.name]))
    return app.entries.filter((e) => (hits?.q === filter.q.trim() && hits.ids.has(e.id)) || norm([e.title, e.date ?? '', names.get(e.category_id ?? '') ?? '', ...e.tag_ids.map((t) => names.get(t) ?? '')].join('|')).includes(k))
  }, [filter.q, app.entries, options, hits])
  const list = useMemo(() => app.entries.filter((e) =>
    e.board === board
    && (!filter.cats.length || filter.cats.includes(e.category_id ?? ''))
    && (!filter.tags.length || filter.tags.some((t) => e.tag_ids.includes(t)))), [app.entries, board, filter])
  const canFilter = board === 'main' || board === 'photo'
  const nf = filter.cats.length + filter.tags.length
  useEffect(() => { if (!canFilter && nf) setFilter({ ...filter, cats: [], tags: [] }) }, [canFilter, nf, filter, setFilter])
  const tog = (k: 'cats' | 'tags', id: string) => setFilter({ ...filter, [k]: filter[k].includes(id) ? filter[k].filter((x) => x !== id) : [...filter[k], id] })

  return (
    <main className="wrap board">
      <h1 className={app.admin ? 'pagetitle' : 'sr'}>{VIEWS.find((v) => v.id === view)!.label}</h1>
      <div className="toolbar">
        <label className="search"><Icon n="search" /><input type="search" aria-label="전체 떡밥 검색" placeholder="떡밥 검색" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {!found && (
          <>
            {canFilter && (
              <Popover icon="filter" label={nf ? `필터 ${nf}` : '필터'} active={nf > 0}>
                {(['category', 'tag'] as const).map((kind) => (
                  <fieldset key={kind}><legend>{kind === 'category' ? '카테고리' : '태그'}</legend>
                    <div className="optpick">{options.filter((o) => o.kind === kind).map((o) => {
                      const k = kind === 'category' ? 'cats' : 'tags'
                      return <button key={o.id} aria-pressed={filter[k].includes(o.id)} onClick={() => tog(k, o.id)}><Tag o={o} /></button>
                    })}</div>
                  </fieldset>
                ))}
                {nf > 0 && <button className="textbtn" onClick={() => setFilter({ ...filter, cats: [], tags: [] })}>필터 지우기</button>}
              </Popover>
            )}
            {view !== 'calendar' && (
              <Popover icon="sort" label={SORTS.find(([m]) => m === app.sortOf(view))![1]}>
                <div className="menu">{SORTS.map(([m, label]) => <button key={m} aria-pressed={app.sortOf(view) === m} onClick={() => void app.setSort(view, m)}>{label}</button>)}</div>
                {app.admin && <p className="muted">고른 정렬이 모든 방문자에게 기본으로 보입니다.</p>}
              </Popover>
            )}
            {app.admin && (
              <>
                <button className={`tool ${app.ordering ? 'on' : ''}`} aria-pressed={app.ordering} onClick={() => app.setOrdering(!app.ordering)}><Icon n="order" /><span>{app.ordering ? '순서 편집 끝내기' : '순서 편집'}</span></button>
                <Link className="tool strong" to={{ name: 'new', board }}><Icon n="plus" /><span>새 떡밥</span></Link>
              </>
            )}
          </>
        )}
      </div>
      {found && !found.length && searching ? <p className="paper empty" role="status">찾는 중</p>
        : found ? <Results entries={found} q={filter.q} />
        : view === 'calendar' ? <Calendar entries={list} />
        : <><OrderHint view={view} />{view === 'category' ? <Category entries={list} /> : <Gallery entries={list} view={view} />}</>}
    </main>
  )
}
