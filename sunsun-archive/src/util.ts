import type { Block, Entry, SortMode } from './types'

export const uid = () => crypto.randomUUID()

const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (y: number, m: number, d: number) => {
  const t = new Date(y, m, d)
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`
}
export const today = () => {
  const t = new Date()
  return ymd(t.getFullYear(), t.getMonth(), t.getDate())
}
const WEEK = '일월화수목금토'
export function longDate(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return `${y}년 ${m}월 ${d}일 (${WEEK[new Date(y, m - 1, d).getDay()]})`
}
export const shortDate = (s: string) => s.slice(2).replaceAll('-', '.')
export const dateRange = (e: Pick<Entry, 'date' | 'end_date'>, f: (s: string) => string) =>
  !e.date ? '' : e.end_date && e.end_date !== e.date ? `${f(e.date)} ~ ${f(e.end_date)}` : f(e.date)

/** 같은 날짜 안에서는 언제나 직접 정한 순서(day_order)를 따릅니다. */
export const byDay = (a: Entry, b: Entry) => a.day_order - b.day_order || a.id.localeCompare(b.id)

export function sorter(mode: SortMode) {
  return (a: Entry, b: Entry) => {
    if (mode === 'manual') return a.manual_order - b.manual_order || cmpDate(a, b) || byDay(a, b)
    return (mode === 'date_asc' ? cmpDate(a, b) : cmpDate(b, a)) || byDay(a, b)
  }
}
function cmpDate(a: Entry, b: Entry) {
  if (a.date === b.date) return 0
  if (!a.date) return 1
  if (!b.date) return -1
  return a.date < b.date ? -1 : 1
}

export const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, '')

/** http(s) 주소만 링크로 씁니다. */
export function safeUrl(s: string) {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : ''
  } catch {
    return ''
  }
}
export const hostOf = (s: string) => {
  try { return new URL(s).hostname.replace(/^www\./, '') } catch { return s }
}
export function youtubeId(s: string) {
  const m = s.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})/)
  return m ? m[1] : ''
}
/** 이 블록에서 썸네일로 쓸 수 있는 그림 (사진, 동영상 첫 장면, 유튜브 표지) */
export function thumbOf(b: Block): string {
  if (b.collage) return b.collage.photos.map((p) => p.thumb || p.path || '').find(Boolean) ?? ''
  if (b.thumb) return b.thumb
  if (b.type === 'image') return b.path || b.url || ''
  const yt = b.type === 'link' && youtubeId(b.url ?? '')
  return yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : ''
}
/** 이 블록이 저장소에 가지고 있는 파일 모두 */
export const filesOf = (b: Block) => [b.path, b.thumb, ...(b.collage?.photos ?? []).flatMap((p) => [p.path, p.thumb])].filter((p): p is string => !!p)

/** 내용과 별개로 따로 올린 썸네일 파일인지 */
export const isOwnThumb = (p: string) => p.includes('/cover-') && !/^https?:/.test(p)

export const mb = (n: number) =>
  n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)}GB` : `${(n / 1024 ** 2).toFixed(n < 1024 ** 2 * 10 ? 1 : 0)}MB`

export function errText(e: unknown) {
  const m = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  if (/invalid login credentials/i.test(m)) return '이메일 또는 비밀번호가 맞지 않습니다.'
  if (/failed to fetch|networkerror|load failed/i.test(m)) return '서버에 연결하지 못했습니다. 인터넷 연결과 Supabase 프로젝트가 켜져 있는지 확인하세요.'
  if (/row-level security|not authorized|42501|permission denied/i.test(m)) return '관리자 권한이 없습니다. 다시 로그인하세요.'
  if (/exceeded the maximum allowed size|payload too large/i.test(m)) return '파일이 너무 큽니다. Supabase 무료 플랜은 파일 하나에 50MB까지입니다.'
  if (/jwt expired/i.test(m)) return '로그인 시간이 지났습니다. 다시 로그인하세요.'
  if (/duplicate key/i.test(m)) return '같은 이름이 이미 있습니다.'
  return m
}
