import { useRef, useState, type ReactNode } from 'react'
import { useApp } from '../app-context'
import { autoColor, spread } from '../color'
import { MAX_VIDEO, MIME, extOf, prepareImage, videoStore } from '../media'
import { folderName, run, scan, type RunResult, type Scan } from '../notionImport'
import { setGuard, useRoute, type Route } from '../router'
import { store } from '../store'
import { BOARD_LABEL, VIEWS, type Board, type Option } from '../types'
import { ColorPick, EntryIcon, Icon, Link, NewOption, SortableList, Tag } from '../ui'
import { errText, mb, norm, uid } from '../util'

export function Login({ onDone }: { onDone(): void }) {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <main className="page narrow">
      <h1 className="pagetitle">관리자 로그인</h1>
      <form className="paper form" onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setErr('')
        try { await store.login(email.trim(), pw); onDone() } catch (x) { setErr(errText(x)) }
        setBusy(false)
      }}>
        <div className="field"><label htmlFor="l-email">이메일</label><input id="l-email" type="email" autoComplete="username" required={!store.demo} value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="field"><label htmlFor="l-pw">비밀번호</label><input id="l-pw" type="password" autoComplete="current-password" required={!store.demo} value={pw} onChange={(e) => setPw(e.target.value)} /></div>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="actions"><button className="btn primary" disabled={busy}>{busy ? '확인하는 중' : '로그인'}</button></div>
      </form>
    </main>
  )
}

const MENU: { title: string; items: [Route, string][] }[] = [
  { title: '떡밥 추가', items: [[{ name: 'import' }, '노션에서 가져오기'], [{ name: 'new', board: 'main' }, '직접 추가']] },
  { title: '떡밥 관리', items: VIEWS.map((v) => [{ name: v.id, zone: 'admin' }, v.label]) },
  { title: '설정', items: [[{ name: 'tags' }, '카테고리와 태그'], [{ name: 'info' }, '사이트 정보']] },
]

/** 관리자 모드의 틀: 왼쪽 메뉴와 오른쪽 작업 화면 */
export function AdminShell({ children }: { children: ReactNode }) {
  const app = useApp()
  const route = useRoute()
  const board = route.name === 'entry' || route.name === 'edit' ? app.entries.find((e) => e.id === route.id)?.board : undefined
  const at = board ? VIEWS.find((v) => v.board === board)?.id : route.name
  return (
    <div className="admin">
      <aside>
        <Link to={{ name: 'home' }} className="admin-brand"><EntryIcon icon={app.settings.icon} /><span>{app.settings.title}<small>관리자 모드</small></span></Link>
        <nav aria-label="관리 메뉴">
          {MENU.map((g) => (
            <div key={g.title}><h2>{g.title}</h2>
              {g.items.map(([to, label]) => <Link key={label} to={to} className={at === to.name ? 'on' : ''} aria-current={at === to.name ? 'page' : undefined}>{label}</Link>)}
            </div>
          ))}
        </nav>
        <div className="admin-out"><Link to={{ name: 'calendar', zone: 'site' }}>방문자 화면 보기</Link><button onClick={() => void app.logout()}>로그아웃</button></div>
      </aside>
      <div className="admin-main">{children}</div>
    </div>
  )
}

export function AdminHome() {
  const app = useApp()
  const noCat = app.entries.filter((e) => e.board === 'main' && !e.category_id).length
  return (
    <main className="page">
      <h1 className="pagetitle">떡밥 추가</h1>
      <div className="ways">
        <Link to={{ name: 'import' }} className="way"><Icon n="import" size={30} /><b>노션에서 가져오기</b><span>노션에서 내보낸 zip 파일을 올리면 사진, 동영상, 태그까지 한꺼번에 들어갑니다.</span></Link>
        <Link to={{ name: 'new', board: 'main' }} className="way"><Icon n="edit" size={30} /><b>직접 추가</b><span>제목, 날짜, 태그를 적고 사진과 동영상을 올려 하나씩 등록합니다.</span></Link>
      </div>
      <h2 className="subtitle">등록한 떡밥</h2>
      <ul className="paper counts">
        {(Object.keys(BOARD_LABEL) as Board[]).map((b) => (
          <li key={b}><Link to={{ name: VIEWS.find((v) => v.board === b)!.id }}><span>{BOARD_LABEL[b]}</span><b>{app.entries.filter((e) => e.board === b).length}개</b></Link></li>
        ))}
        {noCat > 0 && <li><Link to={{ name: 'category' }}><span>카테고리를 아직 정하지 않은 떡밥</span><b>{noCat}개</b></Link></li>}
      </ul>
    </main>
  )
}

export const TagsPage = () => (
  <main className="page"><h1 className="pagetitle">카테고리와 태그</h1><Options kind="category" title="카테고리" /><Options kind="tag" title="태그" /></main>
)
export const InfoPage = () => <main className="page"><h1 className="pagetitle">사이트 정보</h1><Site /></main>
export const ImportPage = () => <main className="page"><h1 className="pagetitle">노션에서 가져오기</h1><Import /></main>

function Options({ kind, title }: { kind: Option['kind']; title: string }) {
  const app = useApp()
  const list = app.options.filter((o) => o.kind === kind)
  const guard = async (f: () => Promise<unknown>) => { try { await f() } catch (x) { app.toast(errText(x), true) } }
  const used = (id: string) => app.entries.filter((e) => e.category_id === id || e.tag_ids.includes(id)).length
  return (
    <section className="paper form">
      <div className="formhead"><h2>{title}</h2><button className="textbtn" onClick={() => void guard(async () => {
        if (!(await app.confirm(`${title} 색을 무지개색으로 나눌까요?`, '목록 순서대로 색이 고르게 들어갑니다. 지금 색은 바뀝니다.', '나누기'))) return
        for (const [i, o] of list.entries()) await app.saveOption({ ...o, color: spread(i, list.length) })
      })}>무지개색으로 고르게 나누기</button></div>
      <NewOption label={title} start={autoColor(app.options.length)} onAdd={async (name, color) => {
        if (list.some((o) => norm(o.name) === norm(name))) { app.toast(`‘${name}’은 이미 있습니다.`, true); return false }
        try {
          await app.saveOption({ id: uid(), kind, name, color, position: Math.max(0, ...list.map((o) => o.position)) + 1 })
          app.toast(`‘${name}’을 추가했습니다.`)
          return true
        } catch (x) { app.toast(errText(x), true); return false }
      }} />
      <SortableList className="optlist" items={list} label={(o) => o.name}
        onOrder={(l) => void guard(async () => { for (const [i, o] of l.entries()) if (o.position !== i + 1) await app.saveOption({ ...o, position: i + 1 }) })}
        render={(o, handle) => (
          <div className="optrow">
            {handle}
            <Tag o={o} />
            <input aria-label={`${o.name} 이름`} defaultValue={o.name} key={o.name} onBlur={(e) => {
              const n = e.target.value.trim()
              if (!n) e.target.value = o.name
              else if (n !== o.name) void guard(() => app.saveOption({ ...o, name: n }))
            }} />
            <ColorPick name={o.name} value={o.color} onSave={(c) => void guard(() => app.saveOption({ ...o, color: c }))} />
            <button className="iconbtn" aria-label={`${o.name} 삭제`} onClick={() => void guard(async () => {
              if (await app.confirm(`‘${o.name}’을 삭제할까요?`, `떡밥 ${used(o.id)}개에서 이 ${title}가 빠집니다. 떡밥은 지워지지 않습니다.`, '삭제')) await app.deleteOption(o.id)
            })}><Icon n="trash" /></button>
          </div>
        )} />
    </section>
  )
}

function Site() {
  const app = useApp()
  const [s, setS] = useState(app.settings)
  const [file, setFile] = useState<{ f: File; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const pick = useRef<HTMLInputElement>(null)
  const cover = file?.url ?? (s.cover && store.fileUrl(s.cover))
  return (
    <form className="paper form" onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      try {
        const old = app.settings.cover
        const next = { ...s, sort: app.settings.sort }
        if (file) {
          const m = await prepareImage(file.f, extOf(file.f.name) || 'jpg', true)
          next.cover = `site/cover-${Date.now()}.${m.ext}`
          await store.upload(next.cover, m.file, m.file.type || MIME[m.ext])
        }
        await app.saveSettings(next)
        if (old && old !== next.cover) await store.removeFiles([old]).catch(() => {})
        setS(next)
        setFile(null)
        app.toast('저장했습니다.')
      } catch (x) { app.toast(errText(x), true) }
      setBusy(false)
    }}>
      <div className="field"><label htmlFor="s-t">사이트 이름</label><input id="s-t" required value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} /></div>
      <div className="field"><label htmlFor="s-d">설명</label><input id="s-d" value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} /></div>
      <div className="field"><label htmlFor="s-i">아이콘</label><input id="s-i" className="iconinput" value={s.icon} onChange={(e) => setS({ ...s, icon: e.target.value.trim() })} /></div>
      <div className="field">
        <span className="lab">커버 사진</span>
        {cover && <img className="coverprev" src={cover} alt="" />}
        <div className="adders">
          <button type="button" className="btn" onClick={() => pick.current?.click()}>{cover ? '다른 사진으로 바꾸기' : '사진 고르기'}</button>
          {cover && <button type="button" className="btn" onClick={() => { setFile(null); setS({ ...s, cover: '' }) }}>커버 없애기</button>}
          <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile({ f, url: URL.createObjectURL(f) }); e.target.value = '' }} />
        </div>
      </div>
      <div className="actions"><button className="btn primary" disabled={busy}>{busy ? '저장하는 중' : '저장'}</button></div>
    </form>
  )
}

function Import() {
  const app = useApp()
  const [s, setScan] = useState<Scan | null>(null)
  const [boards, setBoards] = useState<Record<string, Board | 'skip'>>({})
  const [videos, setVideos] = useState(true)
  const [shrink, setShrink] = useState(true)
  const [overwrite, setOverwrite] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [bar, setBar] = useState<[number, number] | null>(null)
  const [res, setRes] = useState<RunResult | null>(null)
  const stop = useRef(false)
  const pick = useRef<HTMLInputElement>(null)

  const read = async (files: File[]) => {
    setErr('')
    setRes(null)
    setScan(null)
    try {
      const r = await scan(files, setMsg)
      setScan(r)
      setBoards(Object.fromEntries(r.groups.map((g) => [g.folder, g.board])))
    } catch (x) { setErr(errText(x)) }
    setMsg('')
  }
  const start = async () => {
    if (!s) return
    stop.current = false
    setErr('')
    setGuard(async () => {
      const ok = await app.confirm('가져오기를 멈추고 나갈까요?', '지금까지 가져온 떡밥은 남아 있고, 나중에 이어서 할 수 있습니다.', '멈추고 나가기')
      if (ok) stop.current = true
      return ok
    })
    const keep = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', keep)
    try {
      setRes(await run(s, store, {
        boards, videos, shrink, overwrite, stopped: () => stop.current,
        progress: (d, t, title) => { setBar([d, t]); setMsg(title) },
      }))
      await app.reload()
    } catch (x) { setErr(errText(x)) }
    removeEventListener('beforeunload', keep)
    setGuard(null)
    setBar(null)
    setMsg('')
  }
  const total = s ? s.imageBytes + (videos && !videoStore ? s.videoBytes : 0) : 0
  return (
    <section className="paper form">
      <ol className="steps">
        <li>노션에서 아카이브 페이지를 열고 오른쪽 위 ⋯ 메뉴에서 ‘내보내기’를 누릅니다.</li>
        <li>형식은 ‘HTML’, 포함할 콘텐츠는 ‘모든 콘텐츠’로 고르고 ‘하위 페이지 포함’을 켭니다.</li>
        <li>받은 zip 파일을 풀지 말고 그대로 아래에 올립니다. 사진첩과 VOD는 원본이 다른 페이지에 있으므로 각각 따로 내보내서 올리세요.</li>
      </ol>
      <div className="adders">
        <button className="btn primary" disabled={!!msg || !!bar} onClick={() => pick.current?.click()}>zip 파일 고르기</button>
        <input ref={pick} type="file" accept=".zip,application/zip" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void read(f) }} />
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {msg && !bar && <p role="status">{msg}</p>}
      {s && !bar && !res && (
        <>
          <h3>찾은 내용</h3>
          <ul className="found">
            {s.groups.map((g) => (
              <li key={g.folder}>
                <span><b>{folderName(g.folder)}</b> {g.pages.length}개</span>
                <select aria-label={`${folderName(g.folder)} 넣을 곳`} value={boards[g.folder]} onChange={(e) => setBoards({ ...boards, [g.folder]: e.target.value as Board | 'skip' })}>
                  {(Object.keys(BOARD_LABEL) as Board[]).map((b) => <option key={b} value={b}>{BOARD_LABEL[b]}에 넣기</option>)}
                  <option value="skip">가져오지 않기</option>
                </select>
              </li>
            ))}
          </ul>
          <p>사진 {s.images}개 ({mb(s.imageBytes)}), 동영상 {s.videos}개 ({mb(s.videoBytes)})</p>
          {total > 1024 ** 3 && <p className="warn">Supabase에 들어갈 용량이 {mb(total)}입니다. Supabase 무료 플랜의 저장 공간은 1GB라서 중간에 멈출 수 있습니다. 동영상을 빼거나 유료 플랜을 쓰세요.</p>}
          {videoStore && videos && s.videoBytes > 10 * 1024 ** 3 && <p className="warn">동영상이 {mb(s.videoBytes)}입니다. Cloudflare R2의 무료 공간 10GB를 넘으면 요금이 나옵니다.</p>}
          {s.tooBig.length > 0 && <details className="warn"><summary>{mb(MAX_VIDEO)}가 넘어 올릴 수 없는 동영상 {s.tooBig.length}개</summary><ul>{s.tooBig.map((x) => <li key={x}>{x}</li>)}</ul></details>}
          {s.warnings.map((w) => <p className="warn" key={w}>{w}</p>)}
          <label className="checkline"><input type="checkbox" checked={videos} onChange={(e) => setVideos(e.target.checked)} />동영상도 가져오기</label>
          <label className="checkline"><input type="checkbox" checked={shrink} onChange={(e) => setShrink(e.target.checked)} />사진 용량 줄이기 (긴 쪽 2560px)</label>
          <label className="checkline"><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />이미 가져온 떡밥도 노션 내용으로 덮어쓰기 (순서는 유지)</label>
          <div className="actions"><button className="btn primary" onClick={() => void start()}>가져오기 시작</button></div>
        </>
      )}
      {bar && (
        <div role="status">
          <progress value={bar[0]} max={bar[1]} />
          <p>{bar[0]} / {bar[1]} {msg}</p>
          <p className="muted">끝날 때까지 이 창을 닫지 마세요. 중간에 멈춰도 다시 시작하면 남은 것부터 이어집니다.</p>
          <button className="btn" onClick={() => { stop.current = true }}>멈추기</button>
        </div>
      )}
      {res && (
        <div role="status">
          <h3>{res.stopped ? '중간에 멈췄습니다' : '가져오기가 끝났습니다'}</h3>
          <p>새로 {res.added}개, 덮어쓴 것 {res.updated}개, 이미 있어서 건너뛴 것 {res.skipped}개</p>
          {res.failed.length > 0 && <details className="warn" open><summary>실패한 떡밥 {res.failed.length}개 (다시 시작하면 이것만 재시도합니다)</summary><ul>{res.failed.map((x) => <li key={x}>{x}</li>)}</ul></details>}
          {res.missing.length > 0 && <details className="warn"><summary>빠진 동영상 {res.missing.length}개</summary><ul>{res.missing.map((x) => <li key={x}>{x}</li>)}</ul></details>}
          <div className="actions"><button className="btn" onClick={() => setRes(null)}>{res.stopped || res.failed.length ? '이어서 가져오기' : '설정 다시 보기'}</button></div>
        </div>
      )}
    </section>
  )
}
