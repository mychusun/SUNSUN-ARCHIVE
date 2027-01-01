import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../app-context'
import { autoColor } from '../color'
import { cleanLink, parseEmbed } from '../embed'
import { IMAGE_EXT, MAX_FILE, MAX_VIDEO, MIME, VIDEO_EXT, extOf, prepareImage, prepareVideo } from '../media'
import { go, setGuard } from '../router'
import { store } from '../store'
import { BOARD_LABEL, type Block, type Board, type Entry } from '../types'
import { Icon, NewOption, SortableList, Tag } from '../ui'
import { errText, isOwnThumb, mb, norm, safeUrl, thumbOf, today, uid } from '../util'
import { BlockView } from './EntryPage'

type Draft = Block & { file?: File; preview?: string }
type Pick = { t: 'auto' } | { t: 'keep' } | { t: 'block'; id: string } | { t: 'file'; file: File; url: string }
const ICONS = ['📷', '🎥', '🎬', '📹', '🎤', '☀️', '❄️', '🤍', '💬', '👀', '🏆', '📁']

export function Editor({ id, board, date }: { id?: string; board?: Board; date?: string }) {
  const app = useApp()
  const old = id ? app.entries.find((e) => e.id === id) : undefined
  const [e, setE] = useState<Entry>(() => old ?? {
    id: uid(), board: board ?? 'main', title: '', icon: '', date: date ?? (board === 'main' ? today() : null), end_date: null,
    url: '', category_id: null, tag_ids: [], thumb: '', day_order: 0, manual_order: 0,
  })
  const [keywords, setKeywords] = useState('')
  const [blocks, setBlocks] = useState<Draft[]>([])
  const [original, setOriginal] = useState<Block[] | null>(id ? null : [])
  const [shrink, setShrink] = useState(true)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const dirty = useRef(false)
  const pick = useRef<HTMLInputElement>(null)
  const coverInput = useRef<HTMLInputElement>(null)
  const [cover, setCoverState] = useState<Pick>({ t: old?.thumb ? 'keep' : 'auto' })

  useEffect(() => {
    if (!id) return
    Promise.all([store.blocks(id), store.keywords(id)]).then(([b, k]) => { setKeywords(k); setBlocks(b); setOriginal(b) }, (x) => setErr(errText(x)))
  }, [id])
  useEffect(() => {
    setGuard(async () => !dirty.current || app.confirm('저장하지 않고 나갈까요?', '지금까지 바꾼 내용이 사라집니다.', '나가기'))
    const w = (ev: BeforeUnloadEvent) => { if (dirty.current) ev.preventDefault() }
    addEventListener('beforeunload', w)
    return () => { setGuard(null); removeEventListener('beforeunload', w) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const set = (p: Partial<Entry>) => { dirty.current = true; setE((x) => ({ ...x, ...p })) }
  const setB = (f: (b: Draft[]) => Draft[]) => { dirty.current = true; setBlocks(f) }
  const patch = (bid: string, p: Partial<Draft>) => setB((l) => l.map((b) => (b.id === bid ? { ...b, ...p } : b)))

  if (id && !old) return <main className="page"><p className="empty">떡밥을 찾을 수 없습니다.</p></main>

  const addFiles = (files: FileList | File[]) => {
    const bad: string[] = []
    const next: Draft[] = []
    for (const f of files) {
      const ext = extOf(f.name)
      const video = f.type.startsWith('video/') || VIDEO_EXT.includes(ext)
      if (!video && !f.type.startsWith('image/') && !IMAGE_EXT.includes(ext)) { bad.push(`${f.name}: 사진이나 동영상이 아닙니다`); continue }
      if (video && f.size > MAX_VIDEO) { bad.push(`${f.name}: ${mb(f.size)} (동영상은 ${mb(MAX_VIDEO)}까지 올릴 수 있습니다)`); continue }
      next.push({ id: uid(), type: video ? 'video' : 'image', file: f, preview: URL.createObjectURL(f), cols: 1 })
    }
    if (next.length) setB((b) => [...b, ...next])
    setErr(bad.join('\n'))
  }

  const save = async () => {
    if (!e.title.trim()) return setErr('제목을 입력하세요.')
    if (e.url && !safeUrl(e.url)) return setErr('URL을 확인하세요. https:// 로 시작하는 주소여야 합니다.')
    if (blocks.some((b) => b.type === 'link' && !safeUrl(b.url ?? ''))) return setErr('링크 주소가 비어 있거나 잘못된 칸이 있습니다.')
    setErr('')
    const uploaded: string[] = []
    try {
      const out: Block[] = []
      const total = blocks.filter((b) => b.file).length
      let n = 0
      for (const { file, preview: _p, ...b } of blocks) {
        if (!file) { if (b.type !== 'text' || b.text?.trim()) out.push(b); continue }
        setBusy(`올리는 중 ${++n} / ${total}`)
        const ext = extOf(file.name) || (b.type === 'video' ? 'mp4' : 'jpg')
        const p = b.type === 'video' ? await prepareVideo(file, ext) : await prepareImage(file, ext, shrink)
        if (p.file.size > (b.type === 'video' ? MAX_VIDEO : MAX_FILE)) throw new Error(`${file.name}: 파일이 너무 큽니다.`)
        const path = await store.upload(`${e.id}/${b.id}.${p.ext}`, p.file, b.type === 'video' ? MIME[p.ext] ?? 'video/mp4' : p.file.type || MIME[p.ext] || 'application/octet-stream')
        uploaded.push(path)
        let thumb: string | undefined
        if (p.thumb) {
          thumb = `${e.id}/${b.id}_t.webp`
          await store.upload(thumb, p.thumb, 'image/webp')
          uploaded.push(thumb)
        }
        out.push({ ...b, path, thumb, w: p.w, h: p.h })
      }
      setBusy('저장하는 중')
      // 썸네일: 직접 고른 것이 남아 있으면 그대로, 없으면 내용의 첫 그림
      const thumbs = out.map(thumbOf).filter(Boolean)
      let thumb = thumbs[0] ?? ''
      if (cover.t === 'file') {
        const ext = extOf(cover.file.name) || 'jpg'
        const p = await prepareImage(cover.file, ext, true)
        const small = p.thumb ?? p.file
        thumb = `${e.id}/cover-${Date.now()}.${p.thumb ? 'webp' : p.ext}`
        await store.upload(thumb, small, small.type || MIME[p.ext])
        uploaded.push(thumb)
      } else if (cover.t === 'block') {
        const b = out.find((x) => x.id === cover.id)
        thumb = (b && thumbOf(b)) || thumb
      } else if (cover.t === 'keep' && (isOwnThumb(e.thumb) || thumbs.includes(e.thumb))) thumb = e.thumb
      const siblings = app.entries.filter((x) => x.board === e.board && x.id !== e.id)
      const last = (l: number[]) => Math.max(0, ...l) + 1
      const moved = !old || old.board !== e.board
      await app.saveEntry({
        ...e, title: e.title.trim(), url: e.url ? safeUrl(e.url) : '', thumb, blocks: out, keywords: keywords.trim(),
        end_date: null,
        day_order: moved || old.date !== e.date ? last(siblings.filter((x) => x.date === e.date).map((x) => x.day_order)) : e.day_order,
        manual_order: moved ? last(siblings.map((x) => x.manual_order)) : e.manual_order,
      })
      dirty.current = false
      const kept = new Set(out.flatMap((b) => [b.path, b.thumb]))
      const gone = (original ?? []).flatMap((b) => [b.path, b.thumb]).filter((p): p is string => !!p && !kept.has(p))
      if (old && isOwnThumb(old.thumb) && old.thumb !== thumb) gone.push(old.thumb)
      if (gone.length) await store.removeFiles(gone).catch(() => {})
      blocks.forEach((b) => b.preview && URL.revokeObjectURL(b.preview))
      app.toast('저장했습니다.')
      setGuard(null)
      void go({ name: 'entry', id: e.id }, { replace: true })
    } catch (x) {
      setErr(errText(x))
      setBusy('')
      if (uploaded.length) store.removeFiles(uploaded).catch(() => {})
    }
  }

  // 썸네일 후보: 이미 올린 것은 그림이 있는 블록만, 새로 고른 파일은 모두
  const cands = blocks.filter((b) => b.preview || thumbOf(b))
  const kept = cover.t === 'keep' ? cands.find((b) => !b.preview && thumbOf(b) === e.thumb) : undefined
  const own = cover.t === 'file' ? cover.url : cover.t === 'keep' && isOwnThumb(e.thumb) ? store.fileUrl(e.thumb) : ''
  const coverId = cover.t === 'block' && cands.some((b) => b.id === cover.id) ? cover.id : own ? '' : (kept ?? cands[0])?.id ?? ''
  const isCover = (b: Draft) => b.id === coverId
  const setCover = (c: Pick) => { dirty.current = true; setCoverState(c) }
  const ready = original !== null

  return (
    <main className="page">
      <h1 className="pagetitle">{old ? '떡밥 수정' : '새 떡밥'}</h1>
      <form className="paper form" onSubmit={(ev) => { ev.preventDefault(); void save() }}>
        <fieldset disabled={!!busy || !ready}>
          <div className="field">
            <span className="lab">올릴 곳</span>
            <div className="seg">{(Object.keys(BOARD_LABEL) as Board[]).map((b) => (
              <label key={b}><input type="radio" name="board" checked={e.board === b} onChange={() => set({ board: b })} /><span>{BOARD_LABEL[b]}</span></label>
            ))}</div>
          </div>
          <div className="field">
            <label htmlFor="f-title">제목</label>
            <input id="f-title" value={e.title} onChange={(x) => set({ title: x.target.value })} autoFocus={!old} />
          </div>
          {e.board !== 'main' && (
            <div className="field">
              <span className="lab">썸네일</span>
              <div className="thumbs" role="group" aria-label="썸네일 고르기">
                {own && <button type="button" aria-pressed><img src={own} alt="따로 올린 썸네일" /></button>}
                {cands.map((b, i) => (
                  <button type="button" key={b.id} aria-pressed={isCover(b)} aria-label={`내용의 ${i + 1}번째 그림을 썸네일로`} onClick={() => setCover({ t: 'block', id: b.id })}>
                    {b.preview && b.type === 'video' ? <video src={b.preview} muted playsInline preload="metadata" /> : <img src={b.preview ?? store.fileUrl(thumbOf(b))} alt="" loading="lazy" />}
                  </button>
                ))}
                <button type="button" className="thumb-add" onClick={() => coverInput.current?.click()}><Icon n="plus" />다른 사진 올리기</button>
              </div>
              <p className="muted">{cands.length ? '아래 내용에 있는 사진과 동영상 중에서 고르거나, 썸네일로만 쓸 사진을 따로 올리세요.' : '썸네일로 쓸 사진을 올리세요. 아래 내용에 사진이나 동영상을 넣으면 그중에서도 고를 수 있습니다.'}</p>
              <input ref={coverInput} type="file" accept="image/*" hidden onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ''; if (f) setCover({ t: 'file', file: f, url: URL.createObjectURL(f) }) }} />
            </div>
          )}
          <div className="field">
            <label htmlFor="f-icon">아이콘</label>
            <div className="icons">
              <input id="f-icon" className="iconinput" value={e.icon.length > 12 ? '' : e.icon} placeholder={e.icon.length > 12 ? '이미지' : '이모지'} onChange={(x) => set({ icon: x.target.value.trim() })} />
              {ICONS.map((i) => <button type="button" key={i} aria-pressed={e.icon === i} onClick={() => set({ icon: i })}>{i}</button>)}
            </div>
          </div>
          <div className="field"><label htmlFor="f-date">날짜</label><input id="f-date" type="date" value={e.date ?? ''} onChange={(x) => set({ date: x.target.value || null })} /></div>
          <div className="field"><label htmlFor="f-url">{e.board === 'photo' ? '출처' : 'URL'}</label><input id="f-url" inputMode="url" value={e.url} placeholder="https://" onChange={(x) => set({ url: x.target.value.trim() })} /></div>
          <div className="field"><label htmlFor="f-key">서치 키워드</label><input id="f-key" autoComplete="off" value={keywords} placeholder="예: 크리스마스, 눈사람, 커플룩" onChange={(x) => { dirty.current = true; setKeywords(x.target.value) }} /><p className="muted">쉼표로 여러 개를 넣을 수 있습니다. 이 수정 화면에서만 보이고, 방문자에게는 검색 결과로만 나타납니다.</p></div>
          <OptionPick kind="category" label="카테고리" value={e.category_id ? [e.category_id] : []} onChange={(v) => set({ category_id: v.at(-1) ?? null })} />
          <OptionPick kind="tag" label="태그" value={e.tag_ids} onChange={(v) => set({ tag_ids: v })} />

          <div className="field" onDragOver={(x) => { if (x.dataTransfer.types.includes('Files')) x.preventDefault() }} onDrop={(x) => { if (x.dataTransfer.files.length) { x.preventDefault(); addFiles(x.dataTransfer.files) } }}>
            <span className="lab">내용</span>
            {!ready ? <p className="empty">불러오는 중</p> : (
              <SortableList className="edit-blocks" items={blocks} label={(b) => ({ image: '사진', video: '동영상', link: '링크', text: '글' })[b.type]} onOrder={(l) => setB(() => l)}
                render={(b, handle) => (
                  <div className="eb">
                    {handle}
                    <div className="eb-view">
                      {b.type === 'text' ? <textarea aria-label="글" rows={3} value={b.text ?? ''} onChange={(x) => patch(b.id, { text: x.target.value })} />
                        : b.type === 'link' ? <LinkInput value={b.url ?? ''} onChange={(url) => patch(b.id, { url })} />
                        : b.type === 'image' && b.thumb && !b.preview ? <img src={store.fileUrl(b.thumb)} alt="" />
                        : <BlockView b={b.preview ? { ...b, path: b.preview } : b} />}
                    </div>
                    <div className="eb-side">
                      {b.type !== 'text' && <input aria-label="설명" placeholder={b.type === 'link' ? '링크 이름' : '설명 (선택)'} value={b.caption ?? ''} onChange={(x) => patch(b.id, { caption: x.target.value })} />}
                      <div className="seg small" role="group" aria-label="한 줄에 놓을 개수">{([1, 2, 3] as const).map((n) => (
                        <button type="button" key={n} aria-pressed={(b.cols ?? 1) === n} onClick={() => patch(b.id, { cols: n })}>한 줄에 {n}개</button>
                      ))}</div>
                      <div className="eb-act">
                        {e.board === 'main' && (b.type === 'image' || b.type === 'video') && <button type="button" className="textbtn" aria-pressed={isCover(b)} onClick={() => setCover({ t: 'block', id: b.id })}>{isCover(b) ? '대표 사진입니다' : '대표 사진으로'}</button>}
                        <button type="button" className="textbtn danger" onClick={() => setB((l) => l.filter((x) => x.id !== b.id))}>빼기</button>
                      </div>
                    </div>
                  </div>
                )} />
            )}
            <div className="adders">
              <button type="button" className="btn" onClick={() => pick.current?.click()}><Icon n="plus" />사진, 동영상</button>
              <button type="button" className="btn" onClick={() => setB((b) => [...b, { id: uid(), type: 'link', url: '', cols: 1 }])}><Icon n="plus" />링크, 임베드</button>
              <button type="button" className="btn" onClick={() => setB((b) => [...b, { id: uid(), type: 'text', text: '', cols: 1 }])}><Icon n="plus" />글</button>
              <input ref={pick} type="file" accept="image/*,video/*" multiple hidden onChange={(x) => { if (x.target.files) addFiles(x.target.files); x.target.value = '' }} />
            </div>
            <label className="checkline"><input type="checkbox" checked={shrink} onChange={(x) => setShrink(x.target.checked)} />사진 용량 줄이기 (긴 쪽 2560px, 눈으로는 거의 차이 없음)</label>
          </div>
        </fieldset>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="actions">
          <button className="btn primary" disabled={!!busy || !ready}>{busy || '저장'}</button>
          <button type="button" className="btn" disabled={!!busy} onClick={() => void go(old ? { name: 'entry', id: old.id } : { name: 'home' })}>취소</button>
        </div>
      </form>
    </main>
  )
}

function LinkInput({ value, onChange }: { value: string; onChange(v: string): void }) {
  const em = value ? parseEmbed(safeUrl(value)) : null
  return (
    <>
      <input aria-label="링크 주소 또는 퍼가기 코드" placeholder="주소 또는 퍼가기 코드" value={value} onChange={(x) => onChange(cleanLink(x.target.value))} />
      <p className={`embednote ${em ? 'ok' : ''}`}>{em ? `${em.name}: 떡밥 안에서 바로 재생됩니다` : value ? '링크 카드로 보입니다' : 'X, 유튜브, 틱톡 등은 바로 재생됩니다'}</p>
    </>
  )
}

function OptionPick({ kind, label, value, onChange }: { kind: 'category' | 'tag'; label: string; value: string[]; onChange(v: string[]): void }) {
  const app = useApp()
  const list = useMemo(() => app.options.filter((o) => o.kind === kind), [app.options, kind])
  const [making, setMaking] = useState(false)
  const add = async (name: string, color: string) => {
    const same = list.find((o) => norm(o.name) === norm(name))
    const o = same ?? { id: uid(), kind, name, color, position: Math.max(0, ...list.map((x) => x.position)) + 1 }
    try { if (!same) await app.saveOption(o) } catch (x) { app.toast(errText(x), true); return false }
    if (!value.includes(o.id)) onChange([...value, o.id])
    setMaking(false)
    return true
  }
  return (
    <div className="field">
      <span className="lab">{label}</span>
      <div className="optpick">
        {list.map((o) => {
          const on = value.includes(o.id)
          return <button type="button" key={o.id} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}><Tag o={o} /></button>
        })}
        {!making && <button type="button" className="textbtn addopt" onClick={() => setMaking(true)}>새 {label} 만들기</button>}
      </div>
      {making && <NewOption label={label} start={autoColor(app.options.length)} onAdd={add} />}
    </div>
  )
}
