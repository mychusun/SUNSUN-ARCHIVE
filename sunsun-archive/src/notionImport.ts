/** 노션 'HTML' 내보내기 zip 을 읽어 떡밥으로 바꿉니다. */
import { BlobReader, BlobWriter, TextWriter, ZipReader, configure, type FileEntry } from '@zip.js/zip.js'
import { IMAGE_EXT, MAX_FILE, MAX_VIDEO, MIME, VIDEO_EXT, extOf, prepareImage, prepareVideo } from './media'
import type { Store } from './store'
import { autoColor } from './color'
import type { Block, Board, Entry, Option } from './types'
import { errText, isOwnThumb, norm, safeUrl, thumbOf, uid } from './util'

configure({ useWebWorkers: false })

export interface ParsedOption { name: string }
export interface ParsedBlock extends Omit<Block, 'id'> { file?: string }
export interface Parsed {
  notionId: string
  path: string
  folder: string
  title: string
  icon: string
  iconFile?: string
  date: string | null
  url: string
  keywords: string
  category: ParsedOption | null
  tags: ParsedOption[]
  blocks: ParsedBlock[]
  order: number
}
export interface Group { folder: string; board: Board; pages: Parsed[] }
export interface Scan {
  groups: Group[]
  files: Map<string, FileEntry>
  warnings: string[]
  imageBytes: number
  videoBytes: number
  images: number
  videos: number
  tooBig: string[]
  close(): Promise<void>
}

const HEX = /^[0-9a-f]{32}$/i
/** 페이지 고유 번호: 본문에 적힌 번호를 먼저 쓰고, 없으면 파일 이름 끝의 번호를 씁니다. */
const idOf = (articleId: string, path: string) => {
  const a = articleId.replaceAll('-', '')
  if (HEX.test(a)) return a.toLowerCase()
  return path.split('/').pop()!.match(/([0-9a-f]{32})\.html$/i)?.[1].toLowerCase() ?? path
}
const cleanFolder = (s: string) => s.replace(/\s+[0-9a-f]{32}$/i, '').trim()

export function guessBoard(path: string): Board {
  for (const p of path.split('/').reverse()) {
    if (p.includes('사진첩')) return 'photo'
    if (/VOD/i.test(p)) return 'vod'
    if (p.includes('추천')) return 'pick'
    if (p.includes('캘린더')) return 'main'
  }
  return 'main'
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
export function parseDate(s: string): string | null {
  const f = (y: string, m: number, d: string) => `${y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}`
  let m = s.match(/(\d{4})\s*[-/.년]\s*(\d{1,2})\s*[-/.월]\s*(\d{1,2})/)
  if (m) return f(m[1], +m[2], m[3])
  m = s.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/)
  if (m && MONTHS.includes(m[1].toLowerCase())) return f(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2])
  m = s.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/)
  if (m && MONTHS.includes(m[2].toLowerCase())) return f(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1])
  m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (m) return f(m[3], +m[1], m[2])
  return null
}

/** 상대 경로를 zip 안의 실제 경로로 바꿉니다. */
function resolve(dir: string, rel: string) {
  let p = rel.split(/[?#]/)[0]
  try { p = decodeURIComponent(p) } catch { /* 그대로 */ }
  const out: string[] = []
  for (const s of (dir ? `${dir}/${p}` : p).split('/')) {
    if (s === '..') out.pop()
    else if (s && s !== '.') out.push(s)
  }
  return out.join('/').normalize('NFC')
}

const lines = (el: Element) => {
  const c = el.cloneNode(true) as Element
  c.querySelectorAll('br').forEach((b) => b.replaceWith('\n'))
  return (c.textContent ?? '').trim()
}

export function parsePage(html: string, path: string, has: (p: string) => boolean): Parsed | null {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const art = doc.querySelector('article')
  if (!art) return null
  const body = art.querySelector('.page-body')
  // 데이터베이스 목록 페이지는 떡밥이 아닙니다.
  if (body?.querySelector('table.collection-content') || art.querySelector(':scope > table.collection-content')) return null
  const dir = path.split('/').slice(0, -1).join('/')
  const isLocal = (h: string) => !/^[a-z][a-z0-9+.-]*:/i.test(h) && has(resolve(dir, h))

  const out: Parsed = {
    notionId: idOf(art.id, path), path,
    folder: dir, title: (art.querySelector('.page-title')?.textContent ?? '').trim(), icon: '',
    date: null, url: '', keywords: '', category: null, tags: [], blocks: [], order: 0,
  }
  const icon = art.querySelector('.page-header-icon .icon')
  if (icon?.tagName === 'IMG') {
    const src = icon.getAttribute('src') ?? ''
    if (isLocal(src)) out.iconFile = resolve(dir, src)
    else if (/^https?:/.test(src)) out.icon = src
  } else out.icon = (icon?.textContent ?? '').trim()

  for (const tr of art.querySelectorAll('table.properties tr.property-row')) {
    const th = tr.querySelector('th')?.cloneNode(true) as Element | undefined
    th?.querySelectorAll('.icon, svg').forEach((x) => x.remove())
    const name = (th?.textContent ?? '').trim()
    const td = tr.querySelector('td')
    if (!td) continue
    const picks = [...td.querySelectorAll('.selected-value')].map((s) => ({ name: (s.textContent ?? '').trim().normalize('NFC') })).filter((o) => o.name)
    const text = (td.textContent ?? '').trim()
    if (tr.classList.contains('property-row-date') || name === '날짜') {
      // 기간으로 적힌 날짜는 시작 날짜만 씁니다.
      out.date ??= parseDate(text.split('→')[0])
    } else if (tr.classList.contains('property-row-url') || name === 'URL' || name === '출처') {
      out.url ||= safeUrl(td.querySelector('a')?.getAttribute('href') ?? text)
    } else if (name === '서치 키워드') out.keywords = text
    else if (name === '카테고리') out.category = picks[0] ?? null
    else if (name === '태그') out.tags = picks
  }

  const media = (h: string, caption: string | undefined, cols: 1 | 2 | 3, hint?: 'image' | 'video'): ParsedBlock | null => {
    const local = isLocal(h)
    const ext = extOf(local ? resolve(dir, h) : h)
    const type = IMAGE_EXT.includes(ext) ? 'image' : VIDEO_EXT.includes(ext) ? 'video' : local ? null : hint ?? null
    if (type && local) return { type, file: resolve(dir, h), caption, cols }
    if (/^https?:/i.test(h)) return type === 'image' ? { type, url: h, caption, cols } : { type: 'link', url: h, caption, cols }
    return null
  }
  const walk = (el: Element, cols: 1 | 2 | 3): ParsedBlock[] => {
    const list: ParsedBlock[] = []
    const text = (t: string) => {
      const last = list.at(-1)
      if (!t) return
      if (last?.type === 'text' && last.cols === cols) last.text += `\n${t}`
      else list.push({ type: 'text', text: t, cols })
    }
    for (const c of el.children) {
      if (c.matches('.column-list')) {
        const kids = [...c.children].filter((k) => k.matches('.column'))
        const n = Math.min(3, Math.max(1, kids.length)) as 1 | 2 | 3
        const parts = kids.map((k) => walk(k, n))
        // 옆으로 나란히 있던 순서를 지키려고 줄 단위로 번갈아 넣습니다.
        for (let i = 0; i < Math.max(0, ...parts.map((p) => p.length)); i++) for (const p of parts) if (p[i]) list.push(p[i])
      } else if (c.tagName === 'FIGURE' && !c.matches('.callout')) {
        const cap = lines(c.querySelector('figcaption') ?? document.createElement('i')) || undefined
        const img = c.classList.contains('image') ? c.querySelector('img') : null
        const a = c.querySelector('a[href]')
        const h = img?.getAttribute('src') ?? a?.getAttribute('href') ?? ''
        const b = h && media(h, cap ?? (a?.matches('.bookmark') ? c.querySelector('.bookmark-title')?.textContent?.trim() : undefined), cols, img ? 'image' : undefined)
        if (b) list.push(b)
        else if (cap) text(cap)
      } else if (/^(DIV|DETAILS|SECTION|ASIDE)$/.test(c.tagName) && c.children.length) list.push(...walk(c, cols))
      else if (c.tagName === 'SUMMARY' || /^(P|H[1-6]|BLOCKQUOTE|PRE|FIGURE|DIV)$/.test(c.tagName)) {
        const inner = c.querySelector('img:not(.icon), figure, video')
        text(lines(c))
        if (inner) list.push(...walk(c, cols))
      } else if (/^[UO]L$/.test(c.tagName)) {
        for (const li of c.children) {
          const own = li.cloneNode(true) as Element
          own.querySelectorAll('figure, ul, ol').forEach((x) => x.remove())
          if (lines(own)) text(`• ${lines(own)}`)
          list.push(...walk(li, cols).filter((b) => b.type !== 'text'))
        }
      } else if (c.tagName === 'IMG' && !c.matches('.icon')) {
        const b = media(c.getAttribute('src') ?? '', undefined, cols, 'image')
        if (b) list.push(b)
      }
    }
    return list
  }
  if (body) out.blocks = walk(body, 1)
  return out
}

/** 데이터베이스 목록 페이지에서 떡밥이 나열된 순서를 읽습니다. */
function readOrder(html: string, page: string, order: Map<string, number>) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const dir = page.split('/').slice(0, -1).join('/')
  for (const t of doc.querySelectorAll('table.collection-content'))
    t.querySelectorAll('td.cell-title a[href], tbody tr td:first-child a[href]').forEach((a) => {
      const p = resolve(dir, a.getAttribute('href') ?? '')
      if (p && !order.has(p)) order.set(p, order.size + 1)
    })
}

export async function scan(blobs: Blob[], progress: (s: string) => void): Promise<Scan> {
  const files = new Map<string, FileEntry>()
  const readers: ZipReader<Blob>[] = []
  const open = async (b: Blob, depth = 0) => {
    const r = new ZipReader(new BlobReader(b))
    readers.push(r)
    for (const f of await r.getEntries()) {
      if (f.directory || f.filename.startsWith('__MACOSX/')) continue
      // 큰 내보내기는 zip 안에 zip 이 여러 개 들어 있습니다.
      if (/\.zip$/i.test(f.filename) && depth < 2) await open(await f.getData(new BlobWriter('application/zip')), depth + 1)
      else files.set(f.filename.normalize('NFC'), f)
    }
  }
  progress('압축 파일을 여는 중')
  for (const b of blobs) await open(b)
  const close = async () => { for (const r of readers) await r.close().catch(() => {}) }

  const htmls = [...files.keys()].filter((p) => /\.html$/i.test(p))
  if (!htmls.length) {
    await close()
    throw new Error([...files.keys()].some((p) => /\.(md|csv)$/i.test(p))
      ? 'Markdown으로 내보낸 파일입니다. 노션에서 내보내기 형식을 ‘HTML’로 고른 뒤 다시 올려 주세요.'
      : '노션 HTML 내보내기 파일이 아닙니다.')
  }
  const order = new Map<string, number>()
  const pages: Parsed[] = []
  const warnings: string[] = []
  const seen = new Set<string>()
  let i = 0
  for (const p of htmls) {
    if (i++ % 20 === 0) progress(`페이지 읽는 중 ${i} / ${htmls.length}`)
    const html = await files.get(p)!.getData(new TextWriter())
    readOrder(html, p, order)
    const x = parsePage(html, p, (f) => files.has(f))
    if (!x || seen.has(x.notionId)) continue
    // 아카이브 첫 화면처럼 데이터베이스를 품은 페이지, 완전히 빈 페이지는 건너뜁니다.
    if (!x.title && !x.blocks.length) continue
    seen.add(x.notionId)
    pages.push(x)
  }
  pages.forEach((p) => { p.order = order.get(p.path) ?? 1e6 })
  pages.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'ko', { numeric: true }))

  const map = new Map<string, Group>()
  for (const p of pages) {
    const g = map.get(p.folder) ?? { folder: p.folder, board: guessBoard(p.folder), pages: [] }
    g.pages.push(p)
    map.set(p.folder, g)
  }
  const groups = [...map.values()]
  for (const g of groups) {
    const no = g.board === 'main' ? g.pages.filter((p) => !p.date) : []
    if (no.length) warnings.push(`날짜가 없어 캘린더에 보이지 않을 떡밥 ${no.length}개: ${no.slice(0, 5).map((p) => p.title).join(', ')}${no.length > 5 ? ' 등' : ''}`)
  }
  const s: Scan = { groups, files, warnings, imageBytes: 0, videoBytes: 0, images: 0, videos: 0, tooBig: [], close }
  for (const p of pages) for (const b of p.blocks) {
    if (!b.file) continue
    const size = files.get(b.file)!.uncompressedSize
    if (b.type === 'video') { s.videos++; s.videoBytes += size } else { s.images++; s.imageBytes += size }
    if (b.type === 'video' && size > MAX_VIDEO) s.tooBig.push(`${p.title}: ${b.file.split('/').pop()}`)
  }
  return s
}

export const folderName = (f: string) => cleanFolder(f.split('/').pop() || '') || '맨 위 폴더'

export interface RunOptions {
  boards: Record<string, Board | 'skip'>
  videos: boolean
  shrink: boolean
  overwrite: boolean
  stopped(): boolean
  progress(done: number, total: number, title: string): void
}
export interface RunResult { added: number; updated: number; skipped: number; failed: string[]; missing: string[]; stopped: boolean }

export async function run(s: Scan, store: Store, opt: RunOptions): Promise<RunResult> {
  const { entries, options } = await store.load()
  const have = new Map(entries.flatMap((e) => (e.notion_id ? [[e.notion_id, e] as const] : [])))
  const res: RunResult = { added: 0, updated: 0, skipped: 0, failed: [], missing: [], stopped: false }
  const jobs = s.groups.flatMap((g) => {
    const board = opt.boards[g.folder]
    return board === 'skip' ? [] : g.pages.map((p) => ({ p, board }))
  })

  // 순서는 노션에 나열된 순서를 이어받아 뒤에 붙입니다.
  const dayMax = new Map<string, number>()
  const manMax = new Map<string, number>()
  const bump = (m: Map<string, number>, k: string, v: number) => m.set(k, Math.max(m.get(k) ?? 0, v))
  for (const e of entries) { bump(dayMax, `${e.board}|${e.date}`, e.day_order); bump(manMax, e.board, e.manual_order) }
  const next = (m: Map<string, number>, k: string) => { const n = (m.get(k) ?? 0) + 1; m.set(k, n); return n }

  const optId = async (kind: Option['kind'], o: ParsedOption) => {
    let x = options.find((v) => v.kind === kind && norm(v.name) === norm(o.name))
    if (!x) {
      x = { id: uid(), kind, name: o.name, color: autoColor(options.length), position: Math.max(0, ...options.filter((v) => v.kind === kind).map((v) => v.position)) + 1 }
      await store.saveOption(x)
      options.push(x)
    }
    return x.id
  }
  const read = (p: string) => s.files.get(p)!.getData(new BlobWriter(MIME[extOf(p)] ?? 'application/octet-stream'))
  const retry = async <T,>(f: () => Promise<T>): Promise<T> => {
    for (let n = 0; ; n++) try { return await f() } catch (e) { if (n >= 2) throw e; await new Promise((r) => setTimeout(r, 800 * (n + 1))) }
  }

  let done = 0
  for (const { p, board } of jobs) {
    if (opt.stopped()) { res.stopped = true; break }
    opt.progress(done++, jobs.length, p.title)
    const old = have.get(p.notionId)
    if (old && !opt.overwrite) { res.skipped++; continue }
    try {
      const blocks: Block[] = []
      // 다시 실행해도 같은 자리에 덮어쓰도록 파일 이름을 고정합니다.
      const base = `notion/${p.notionId.replace(/[^\w-]/g, '_').slice(0, 60)}`
      for (const [i, { file, ...b }] of p.blocks.entries()) {
        if (!file) { blocks.push({ ...b, id: uid() }); continue }
        const name = file.split('/').pop()
        if (b.type === 'video' && !opt.videos) { res.missing.push(`${p.title}: ${name}`); continue }
        if (b.type === 'video' && s.files.get(file)!.uncompressedSize > MAX_VIDEO) { res.missing.push(`${p.title}: ${name} (용량 초과)`); continue }
        const raw = await read(file)
        const m = b.type === 'video' ? await prepareVideo(raw, extOf(file)) : await prepareImage(raw, extOf(file), opt.shrink)
        if (m.file.size > (b.type === 'video' ? MAX_VIDEO : MAX_FILE)) { res.missing.push(`${p.title}: ${name} (용량 초과)`); continue }
        const path = await retry(() => store.upload(`${base}/${i}.${m.ext}`, m.file, b.type === 'video' ? MIME[m.ext] ?? 'video/mp4' : m.file.type || MIME[m.ext]))
        let thumb: string | undefined
        if (m.thumb) { thumb = `${base}/${i}_t.webp`; await retry(() => store.upload(thumb!, m.thumb!, 'image/webp')) }
        blocks.push({ ...b, id: uid(), path, thumb, w: m.w, h: m.h })
      }
      let icon = p.icon
      if (p.iconFile) {
        const m = await prepareImage(await read(p.iconFile), extOf(p.iconFile), false)
        const small = m.thumb ?? m.file
        icon = `${base}/icon.${m.thumb ? 'webp' : m.ext}`
        await retry(() => store.upload(icon, small, small.type || MIME[m.ext]))
      }
      const e: Entry = {
        id: old?.id ?? uid(), board, title: p.title, icon, date: p.date, end_date: null, url: p.url,
        category_id: p.category ? await optId('category', p.category) : null, tag_ids: [], notion_id: p.notionId,
        // 직접 올린 썸네일이 있으면 덮어써도 그대로 둡니다.
        thumb: old && isOwnThumb(old.thumb) ? old.thumb : blocks.map(thumbOf).find(Boolean) ?? '',
        // 이미 있던 떡밥은 사이트에서 정한 순서를 지킵니다.
        day_order: old && old.date === p.date && old.board === board ? old.day_order : next(dayMax, `${board}|${p.date}`),
        manual_order: old && old.board === board ? old.manual_order : next(manMax, board),
      }
      // 노션에 키워드가 비어 있으면 사이트에서 직접 넣은 키워드를 지우지 않습니다.
      const keywords = p.keywords || (old ? await store.keywords(old.id) : '')
      for (const t of p.tags) { const id = await optId('tag', t); if (!e.tag_ids.includes(id)) e.tag_ids.push(id) }
      await retry(() => store.saveEntry({ ...e, blocks, keywords }))
      if (old) res.updated++
      else res.added++
    } catch (x) {
      res.failed.push(`${p.title}: ${errText(x)}`)
      if (/권한이 없습니다|로그인 시간/.test(errText(x))) { res.stopped = true; break }
    }
  }
  return res
}
