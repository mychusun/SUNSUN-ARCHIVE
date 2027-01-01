import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { videoStore } from './media'
import { SUPABASE_KEY, SUPABASE_URL } from './config'
import { DEFAULT_SETTINGS, type Block, type Entry, type Option, type Settings } from './types'
import { norm } from './util'
import { SAMPLE_BLOCKS, SAMPLE_ENTRIES, SAMPLE_OPTIONS } from './sample'

export interface Data { entries: Entry[]; options: Option[]; settings: Settings }
/** keywords(서치 키워드)는 관리자만 읽고 쓰며, 방문자가 받는 목록에는 들어가지 않습니다. */
export type EntryFull = Entry & { blocks: Block[]; keywords: string }

export interface Store {
  demo: boolean
  load(): Promise<Data>
  blocks(id: string): Promise<Block[]>
  keywords(id: string): Promise<string>
  /** 서치 키워드에 걸리는 떡밥 번호만 돌려줍니다. */
  searchKeywords(q: string): Promise<string[]>
  isAdmin(): Promise<boolean>
  login(email: string, password: string): Promise<void>
  logout(): Promise<void>
  saveEntry(e: EntryFull): Promise<void>
  deleteEntry(id: string): Promise<void>
  reorder(ids: string[], field: 'day' | 'manual', date?: string): Promise<void>
  saveOption(o: Option): Promise<void>
  deleteOption(id: string): Promise<void>
  saveSettings(s: Settings): Promise<void>
  /** 저장된 경로를 돌려줍니다. 동영상은 R2로 가면 앞에 r2/ 가 붙습니다. */
  upload(path: string, blob: Blob, type: string): Promise<string>
  removeFiles(paths: string[]): Promise<void>
  fileUrl(path: string): string
}

const COLS = 'id,board,title,icon,date,end_date,url,category_id,tag_ids,thumb,day_order,manual_order,notion_id'
const mergeSettings = (d: Partial<Settings> | null | undefined): Settings => ({
  ...DEFAULT_SETTINGS, ...d, sort: { ...DEFAULT_SETTINGS.sort, ...d?.sort },
})
const check = <T extends { error: unknown }>(r: T) => { if (r.error) throw r.error; return r }

function supabaseStore(db: SupabaseClient): Store {
  const isAdmin = async () => {
    const { data } = await db.auth.getSession()
    if (!data.session) return false
    const r = check(await db.rpc('is_admin'))
    return r.data === true
  }
  const video = async (method: 'PUT' | 'DELETE', path: string, body?: Blob, type?: string) => {
    const { data } = await db.auth.getSession()
    const r = await fetch(`${videoStore}/${encodeURI(path)}`, {
      method, body, headers: { authorization: `Bearer ${data.session?.access_token ?? ''}`, ...(type ? { 'content-type': type } : {}) },
    }).catch(() => { throw new Error('동영상 저장소에 연결하지 못했습니다. 인터넷 연결과 Cloudflare 설정을 확인하세요.') })
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.message ?? `동영상 저장소 오류 (${r.status})`)
  }
  return {
    demo: false,
    isAdmin,
    async load() {
      // 한 번에 최대 1000개까지만 오므로 나눠서 모두 읽습니다.
      const all = async () => {
        const out: Entry[] = []
        for (let from = 0; ; from += 1000) {
          const { data } = check(await db.from('entries').select(COLS).order('id').range(from, from + 999))
          out.push(...((data ?? []) as unknown as Entry[]))
          if (!data || data.length < 1000) return out
        }
      }
      const [entries, o, s] = await Promise.all([
        all(),
        db.from('options').select('id,kind,name,color,position').order('position').order('name').then(check),
        db.from('settings').select('data').eq('id', 1).maybeSingle().then(check),
      ])
      return { entries, options: (o.data ?? []) as Option[], settings: mergeSettings(s.data?.data) }
    },
    async blocks(id) {
      const { data } = check(await db.from('entries').select('blocks').eq('id', id).maybeSingle())
      return (data?.blocks ?? []) as Block[]
    },
    async login(email, password) {
      check(await db.auth.signInWithPassword({ email, password }))
      if (!(await isAdmin())) {
        await db.auth.signOut()
        throw new Error('이 계정은 관리자로 등록되어 있지 않습니다. supabase/2-admin.sql 을 실행했는지 확인하세요.')
      }
    },
    async logout() { await db.auth.signOut({ scope: 'local' }) },
    async keywords(id) {
      const { data } = check(await db.from('entry_keywords').select('keywords').eq('entry_id', id).maybeSingle())
      return data?.keywords ?? ''
    },
    async searchKeywords(q) {
      const { data } = check(await db.rpc('search_keywords', { q: q.slice(0, 100) }))
      return (data ?? []) as string[]
    },
    async saveEntry({ keywords, ...e }) { check(await db.rpc('save_entry', { p_entry: e, p_keywords: keywords })) },
    async deleteEntry(id) { check(await db.from('entries').delete().eq('id', id)) },
    async reorder(ids, field, date) {
      check(await db.rpc('reorder_entries', { p_ids: ids, p_field: field, p_date: date ?? null }))
    },
    async saveOption(o) { check(await db.from('options').upsert(o)) },
    async deleteOption(id) { check(await db.from('options').delete().eq('id', id)) },
    async saveSettings(s) { check(await db.from('settings').upsert({ id: 1, data: s })) },
    async upload(path, blob, type) {
      if (videoStore && type.startsWith('video/')) {
        await video('PUT', path, blob, type)
        return `r2/${path}`
      }
      check(await db.storage.from('media').upload(path, blob, { contentType: type, upsert: true, cacheControl: '31536000' }))
      return path
    },
    async removeFiles(all) {
      for (const p of all) if (p.startsWith('r2/')) await video('DELETE', p.slice(3))
      const paths = all.filter((p) => !p.startsWith('r2/'))
      for (let i = 0; i < paths.length; i += 100) check(await db.storage.from('media').remove(paths.slice(i, i + 100)))
    },
    fileUrl: (p) => (/^(https?|blob|data):/.test(p) ? p : p.startsWith('r2/') ? `${videoStore}/${encodeURI(p.slice(3))}` : db.storage.from('media').getPublicUrl(p).data.publicUrl),
  }
}

/** Supabase 연결 전에 화면을 체험해 보는 모드. 새로고침하면 처음으로 돌아갑니다. */
function demoStore(): Store {
  let entries: Entry[] = structuredClone(SAMPLE_ENTRIES)
  let options: Option[] = structuredClone(SAMPLE_OPTIONS)
  let settings = mergeSettings(null)
  let admin = true
  const blocks = new Map<string, Block[]>(Object.entries(structuredClone(SAMPLE_BLOCKS)))
  const files = new Map<string, string>()
  const words = new Map<string, string>()
  return {
    demo: true,
    async load() { return structuredClone({ entries, options, settings }) },
    async blocks(id) { return structuredClone(blocks.get(id) ?? []) },
    async keywords(id) { return words.get(id) ?? '' },
    async searchKeywords(q) { const k = norm(q); return k ? [...words].filter(([, w]) => norm(w).includes(k)).map(([id]) => id) : [] },
    async isAdmin() { return admin },
    async login() { admin = true },
    async logout() { admin = false },
    async saveEntry({ blocks: b, keywords, ...e }) {
      words.set(e.id, keywords)
      blocks.set(e.id, structuredClone(b))
      entries = [...entries.filter((x) => x.id !== e.id), structuredClone(e)]
    },
    async deleteEntry(id) { entries = entries.filter((e) => e.id !== id); blocks.delete(id) },
    async reorder(ids, field, date) {
      const at = new Map(ids.map((id, i) => [id, i + 1]))
      entries = entries.map((e) => {
        const n = at.get(e.id)
        if (n === undefined) return e
        return field === 'manual' ? { ...e, manual_order: n } : { ...e, day_order: n, date: date ?? e.date }
      })
    },
    async saveOption(o) { options = [...options.filter((x) => x.id !== o.id), o].sort((a, b) => a.position - b.position) },
    async deleteOption(id) {
      options = options.filter((o) => o.id !== id)
      entries = entries.map((e) => (e.category_id === id ? { ...e, category_id: null } : e))
    },
    async saveSettings(s) { settings = structuredClone(s) },
    async upload(path, blob) { files.set(path, URL.createObjectURL(blob)); return path },
    async removeFiles(paths) { paths.forEach((p) => files.delete(p)) },
    fileUrl: (p) => files.get(p) ?? (/^(https?|blob|data):/.test(p) ? p : ''),
  }
}

// 미리보기(preview)로 만들 때만 연결하지 않고 체험 모드로 엽니다.
const preview = import.meta.env.MODE === 'preview'
const url = preview ? '' : ((import.meta.env.VITE_SUPABASE_URL as string | undefined) || SUPABASE_URL).trim()
const key = preview ? '' : ((import.meta.env.VITE_SUPABASE_KEY as string | undefined) || SUPABASE_KEY).trim()
export const store: Store = url && key ? supabaseStore(createClient(url.replace(/\/(rest\/v1\/?)?$/, ''), key)) : demoStore()
