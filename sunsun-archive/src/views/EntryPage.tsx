import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../app-context'
import { loadX, parseEmbed } from '../embed'
import { go } from '../router'
import { store } from '../store'
import { VIEWS, type Block, type Entry } from '../types'
import { EntryIcon, Icon, Link, Tag } from '../ui'
import { ChatView } from './Chat'
import { CollageView } from './Collage'
import { dateRange, errText, hostOf, longDate, safeUrl, sorter } from '../util'

export function EntryPage({ id }: { id: string }) {
  const app = useApp()
  const e = app.entries.find((x) => x.id === id)
  const [blocks, setBlocks] = useState<Block[] | null>(null)
  const [err, setErr] = useState('')
  const [zoom, setZoom] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    setBlocks(null)
    setErr('')
    store.blocks(id).then((b) => live && setBlocks(b), (x) => live && setErr(errText(x)))
    return () => { live = false }
  }, [id])
  useEffect(() => {
    if (e) document.title = `${e.title} | ${app.settings.title}`
    return () => { document.title = app.settings.title }
  }, [e, app.settings.title])

  if (!e) return <main className="page"><p className="empty">떡밥을 찾을 수 없습니다. 삭제되었거나 주소가 바뀌었습니다.</p><Link className="btn" to={{ name: 'calendar' }}>캘린더로 가기</Link></main>
  const view = VIEWS.find((v) => v.board === e.board)!
  const mode = view.id === 'calendar' ? 'date_asc' : app.sortOf(view.id)
  const list = app.entries.filter((x) => x.board === e.board).sort(sorter(mode))
  const at = list.findIndex((x) => x.id === id)
  const cat = app.options.find((o) => o.id === e.category_id)
  const tags = e.tag_ids.flatMap((t) => app.options.find((o) => o.id === t) ?? [])
  const url = e.url && safeUrl(e.url)
  const images: Block[] = (blocks ?? []).flatMap((b) => (b.type === 'image' ? [b] : (b.collage?.photos ?? []).map((x) => ({ ...x, type: 'image' as const }))))

  return (
    <main className="page">
      <nav className="crumbs" aria-label="위치">
        <Link to={{ name: view.id }} onClick={() => { if (view.id === 'calendar' && e.date) app.setMonth({ y: +e.date.slice(0, 4), m: +e.date.slice(5, 7) - 1 }) }}>
          <Icon n="left" size={16} />{view.label}
        </Link>
        {app.admin && (
          <span className="crumb-tools">
            <Link className="tool" to={{ name: 'edit', id }}><Icon n="edit" /><span>수정</span></Link>
            <button className="tool" disabled={!blocks} onClick={async () => {
              if (!(await app.confirm('이 떡밥을 삭제할까요?', `‘${e.title}’과 안에 든 사진, 동영상이 모두 지워지며 되돌릴 수 없습니다.`, '삭제'))) return
              try { await app.deleteEntry(e, blocks!); void go({ name: view.id }) } catch (x) { app.toast(errText(x), true) }
            }}><Icon n="trash" /><span>삭제</span></button>
          </span>
        )}
      </nav>
      <article className="paper entry">
        <header>
          <EntryIcon icon={e.icon} className="big-ico" />
          <h1>{e.title || '제목 없음'}</h1>
          <dl>
            {e.date && <><dt>날짜</dt><dd>{dateRange(e, longDate)}</dd></>}
            {url && <><dt>{e.board === 'photo' ? '출처' : 'URL'}</dt><dd><a href={url} target="_blank" rel="noreferrer">{url.replace(/^https?:\/\/(www\.)?/, '')}</a></dd></>}
            {cat && <><dt>카테고리</dt><dd><Tag o={cat} /></dd></>}
            {tags.length > 0 && <><dt>태그</dt><dd className="tags">{tags.map((t) => <Tag key={t.id} o={t} />)}</dd></>}
          </dl>
        </header>
        {err ? <p className="error">{err}</p> : !blocks ? <p className="empty">불러오는 중</p> : (
          <div className="blocks">
            {blocks.map((b) => (
              <figure key={b.id} className={`b-${b.type} cols-${b.cols ?? 1}`}>
                <BlockView b={b} onZoom={(pid) => setZoom(images.findIndex((x) => x.id === (pid ?? b.id)))} />
                {b.caption && b.type !== 'link' && <figcaption>{b.caption}</figcaption>}
              </figure>
            ))}
          </div>
        )}
      </article>
      <nav className="prevnext" aria-label="이전, 다음 떡밥">
        {([[list[at - 1], '이전', 'left'], [list[at + 1], '다음', 'right']] as [Entry | undefined, string, 'left' | 'right'][]).map(([x, label, n]) =>
          x ? <Link key={n} className={n} to={{ name: 'entry', id: x.id }}><small>{label}</small><span><EntryIcon icon={x.icon} />{x.title}</span></Link> : <span key={n} />)}
      </nav>
      {zoom !== null && images[zoom] && <Lightbox images={images} at={zoom} set={setZoom} />}
    </main>
  )
}

const srcOf = (b: Block) => (b.path ? store.fileUrl(b.path) : b.url ? safeUrl(b.url) : '')

export function BlockView({ b, onZoom }: { b: Block; onZoom?(photo?: string): void }) {
  const [play, setPlay] = useState(false)
  if (b.type === 'chat') return <ChatView b={b} />
  if (b.type === 'collage')
    return b.collage ? <CollageView c={b.collage} photo={(p) => {
      const img = <img src={srcOf({ ...p, type: 'image' })} loading="lazy" alt="" />
      return onZoom ? <button className="zoom" onClick={() => onZoom(p.id)} aria-label="사진 크게 보기">{img}</button> : img
    }} /> : null
  if (b.type === 'text') return <p className="text">{b.text}</p>
  if (b.type === 'image') {
    const img = <img src={srcOf(b)} width={b.w} height={b.h} loading="lazy" alt={b.caption ?? ''} />
    return onZoom ? <button className="zoom" onClick={() => onZoom()} aria-label="사진 크게 보기">{img}</button> : img
  }
  if (b.type === 'video')
    return (
      <video controls playsInline preload={b.thumb ? 'none' : 'metadata'} poster={b.thumb ? store.fileUrl(b.thumb) : undefined}
        style={b.w && b.h ? { aspectRatio: `${b.w} / ${b.h}` } : undefined} src={srcOf(b)} />
    )
  const url = safeUrl(b.url ?? '')
  const em = parseEmbed(url)
  if (em?.kind === 'x') return <XPost key={em.id} id={em.id} fallback={<LinkCard b={b} url={url} />} />
  if (em?.kind === 'file') return <video controls playsInline preload="metadata" src={url} />
  if (em?.kind === 'frame') return <iframe className={`frame ${em.shape}`} title={b.caption || `${em.name} 영상`} src={em.src} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
  if (em?.kind === 'youtube' && play)
    return <iframe className="frame wide" title={b.caption || '유튜브 영상'} src={`https://www.youtube-nocookie.com/embed/${em.id}?autoplay=1${em.start ? `&start=${em.start}` : ''}`} referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
  return <LinkCard b={b} url={url} yt={em?.kind === 'youtube' ? em.id : ''} onPlay={onZoom ? () => setPlay(true) : undefined} />
}

/** X 게시물. 화면에 가까워지면 불러오고, 지워졌거나 막혀 있으면 링크 카드로 바꿉니다. */
function XPost({ id, fallback }: { id: string; fallback: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'wait' | 'ok' | 'fail'>('wait')
  useEffect(() => {
    const el = ref.current!
    let live = true
    const io = new IntersectionObserver(([x]) => {
      if (!x.isIntersecting) return
      io.disconnect()
      const slow = setTimeout(() => live && setState((s) => (s === 'wait' ? 'fail' : s)), 20000)
      loadX()
        .then((t) => (live ? t.widgets.createTweet(id, el, { lang: 'ko', dnt: true, align: 'center', conversation: 'none' }) : undefined))
        .then((w) => live && setState(w ? 'ok' : 'fail'), () => live && setState('fail'))
        .finally(() => clearTimeout(slow))
    }, { rootMargin: '600px' })
    io.observe(el)
    return () => { live = false; io.disconnect(); el.replaceChildren() }
  }, [id])
  return <>{state === 'wait' && <p className="empty">X 게시물을 불러오는 중</p>}{state === 'fail' && fallback}<div ref={ref} hidden={state === 'fail'} /></>
}

function LinkCard({ b, url, yt = '', onPlay }: { b: Block; url: string; yt?: string; onPlay?(): void }) {
  const thumb = b.thumb ? store.fileUrl(b.thumb) : yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : ''
  return (
    <a className={`linkcard ${thumb ? 'has-img' : ''}`} href={url || undefined} target="_blank" rel="noreferrer"
      onClick={(e) => { if (yt && onPlay && !e.metaKey && !e.ctrlKey) { e.preventDefault(); onPlay() } }}>
      {thumb && <span className="lc-img"><img src={thumb} alt="" loading="lazy" />{yt && <span className="lc-play"><Icon n="play" size={26} /></span>}</span>}
      <span className="lc-t"><b>{b.caption || hostOf(url)}</b><small>{url.replace(/^https?:\/\/(www\.)?/, '')}</small></span>
    </a>
  )
}

function Lightbox({ images, at, set }: { images: Block[]; at: number; set(n: number | null): void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set(null)
      if (e.key === 'ArrowLeft' && at > 0) set(at - 1)
      if (e.key === 'ArrowRight' && at < images.length - 1) set(at + 1)
    }
    addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => { removeEventListener('keydown', k); document.body.style.overflow = '' }
  }, [at, images.length, set])
  const b = images[at]
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="사진 크게 보기" onClick={() => set(null)}>
      <img src={srcOf(b)} alt={b.caption ?? ''} />
      <div className="lb-bar" onClick={(e) => e.stopPropagation()}>
        <button className="iconbtn" disabled={at === 0} onClick={() => set(at - 1)} aria-label="이전 사진"><Icon n="left" /></button>
        <span>{at + 1} / {images.length}</span>
        <button className="iconbtn" disabled={at === images.length - 1} onClick={() => set(at + 1)} aria-label="다음 사진"><Icon n="right" /></button>
        <button className="iconbtn" autoFocus onClick={() => set(null)} aria-label="닫기"><Icon n="close" /></button>
      </div>
    </div>
  )
}
