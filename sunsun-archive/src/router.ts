import { useSyncExternalStore } from 'react'
import { VIEWS, type Board, type View } from './types'

/** site = 방문자 화면, admin = 관리자 모드(/admin 아래) */
export type Zone = 'site' | 'admin'
export type AdminPage = 'home' | 'import' | 'tags' | 'info'
export type Route = { zone?: Zone } & (
  | { name: View }
  | { name: 'entry'; id: string }
  | { name: 'edit'; id: string }
  | { name: 'new'; board: Board; date?: string }
  | { name: AdminPage }
)
const PAGES: AdminPage[] = ['home', 'import', 'tags', 'info']
const adminOnly = (n: Route['name']) => n === 'edit' || n === 'new' || (PAGES as string[]).includes(n)

/** 한 파일짜리 미리보기에서는 주소 대신 #이름 을 씁니다. */
const HASH = import.meta.env.MODE === 'preview'
const SEP = HASH ? '-' : '/'
const key = () => (HASH ? location.hash : location.pathname)
const strip = (k: string) => (HASH ? k.replace(/^#/, '') : k.replace(/^\/|\/$/g, ''))
const zoneOf = (s: string): Zone => (s === 'admin' || s.startsWith(`admin${SEP}`) ? 'admin' : 'site')

/** zone 을 적지 않으면 지금 있는 쪽(방문자/관리자)에 머무릅니다. */
export function href(r: Route): string {
  const zone = adminOnly(r.name) ? 'admin' : r.zone ?? zoneOf(strip(key()))
  const parts =
    r.name === 'entry' ? ['e', r.id]
    : r.name === 'edit' ? ['edit', r.id]
    : r.name === 'new' ? ['new', r.board, ...(r.date ? [r.date] : [])]
    : r.name === 'home' || (r.name === 'calendar' && zone === 'site') ? [] : [r.name]
  if (zone === 'admin') parts.unshift('admin')
  return HASH ? `#${parts.join(SEP) || 'calendar'}` : `/${parts.join(SEP)}`
}

function parse(k: string): Route & { zone: Zone } {
  let s = strip(k)
  const zone = zoneOf(s)
  if (zone === 'admin') s = s.slice(6)
  const i = s.indexOf(SEP)
  const head = i < 0 ? s : s.slice(0, i)
  const rest = i < 0 ? '' : s.slice(i + 1)
  if (head === 'e' && rest) return { zone, name: 'entry', id: rest }
  if (zone === 'admin') {
    if (head === 'edit' && rest) return { zone, name: 'edit', id: rest }
    if (head === 'new') {
      const m = rest.match(/^(main|photo|vod|pick)(?:[-/](\d{4}-\d\d-\d\d))?$/)
      return { zone, name: 'new', board: (m?.[1] as Board) ?? 'main', date: m?.[2] }
    }
    const p = PAGES.find((x) => x === head)
    if (p) return { zone, name: p }
  }
  const v = VIEWS.find((x) => x.id === head)?.id
  return v ? { zone, name: v } : zone === 'admin' ? { zone, name: 'home' } : { zone, name: 'calendar' }
}

const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
addEventListener('popstate', () => { if (guard && !leaving) void stay(); else emit() })

/** 저장하지 않은 내용이 있거나 가져오는 중일 때 화면 이동을 막는 장치 */
let guard: (() => Promise<boolean>) | null = null
let guardedUrl = ''
let leaving = false
export function setGuard(g: (() => Promise<boolean>) | null) {
  guard = g
  guardedUrl = g ? location.href : ''
}
async function stay() {
  const target = location.href
  if (target === guardedUrl) return
  history.pushState(null, '', guardedUrl)
  if (await guard!()) { guard = null; history.pushState(null, '', target); emit() }
}

export async function go(r: Route, opt: { replace?: boolean } = {}) {
  const url = href(r)
  if (guard) {
    leaving = true
    const ok = await guard()
    leaving = false
    if (!ok) return
    guard = null
  }
  history[opt.replace ? 'replaceState' : 'pushState'](null, '', url)
  emit()
  scrollTo(0, 0)
}

export function useRoute() {
  const k = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, key)
  return parse(k)
}
