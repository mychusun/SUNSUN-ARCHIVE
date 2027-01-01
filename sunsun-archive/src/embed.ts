/** 다른 서비스에 있는 동영상을 떡밥 안에서 바로 재생하기 위한 주소 해석 */
export type Embed =
  | { kind: 'x'; name: string; id: string; url: string }
  | { kind: 'youtube'; name: string; id: string; url: string; start?: string }
  | { kind: 'frame'; name: string; url: string; src: string; shape: 'wide' | 'tall' | 'post' }
  | { kind: 'file'; name: string; url: string }

/** 퍼가기 코드를 통째로 붙여넣어도 주소만 뽑아냅니다. */
export function cleanLink(input: string) {
  const s = input.trim()
  if (!s.includes('<')) return s
  const doc = new DOMParser().parseFromString(s, 'text/html')
  const found = [
    doc.querySelector('iframe')?.getAttribute('src'),
    doc.querySelector('[data-instgrm-permalink]')?.getAttribute('data-instgrm-permalink'),
    doc.querySelector('blockquote[cite]')?.getAttribute('cite'),
    ...[...doc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => /\/status\/\d+/.test(h ?? '')),
    doc.querySelector('video[src], source[src]')?.getAttribute('src'),
  ].find(Boolean)
  return found ? found.replace(/^\/\//, 'https://') : ''
}

export function parseEmbed(url: string): Embed | null {
  let u: URL
  try { u = new URL(url) } catch { return null }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const host = u.hostname.replace(/^(www|m|mobile)\./, '')
  const p = u.pathname
  const frame = (name: string, src: string, shape: 'wide' | 'tall' | 'post' = 'wide'): Embed => ({ kind: 'frame', name, url, src, shape })
  let m: RegExpMatchArray | null

  if (host === 'x.com' || host === 'twitter.com') return (m = p.match(/\/status(?:es)?\/(\d+)/)) ? { kind: 'x', name: 'X(트위터)', id: m[1], url } : null
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id = host === 'youtu.be' ? p.slice(1, 12) : u.searchParams.get('v') ?? p.match(/^\/(?:shorts|live|embed)\/([\w-]{11})/)?.[1]
    return id && /^[\w-]{11}$/.test(id) ? { kind: 'youtube', name: '유튜브', id, url, start: (u.searchParams.get('t') ?? u.searchParams.get('start'))?.match(/^(\d+)s?$/)?.[1] } : null
  }
  if (host === 'tiktok.com') return (m = p.match(/\/(?:video|v1|v2|v3)\/(\d+)/)) ? frame('틱톡', `https://www.tiktok.com/player/v1/${m[1]}`, 'tall') : null
  if (host === 'instagram.com') return (m = p.match(/\/(?:p|reels?|tv)\/([\w-]+)/)) ? frame('인스타그램', `https://www.instagram.com/p/${m[1]}/embed/`, 'post') : null
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    if (!(m = p.match(/\/(?:video\/)?(\d+)(?:\/(\w+))?/))) return null
    const h = m[2] ?? u.searchParams.get('h')?.match(/^\w+$/)?.[0]
    return frame('비메오', `https://player.vimeo.com/video/${m[1]}${h ? `?h=${h}` : ''}`)
  }
  if (host === 'streamable.com') return (m = p.match(/^\/(?:[eo]\/)?([a-z0-9]+)/i)) ? frame('Streamable', `https://streamable.com/e/${m[1]}`) : null
  if (host === 'tv.naver.com') return (m = p.match(/\/(?:v|embed)\/(\d+)/)) ? frame('네이버TV', `https://tv.naver.com/embed/${m[1]}`) : null
  if (host === 'drive.google.com') return (m = p.match(/\/file\/d\/([\w-]+)/)) ? frame('구글 드라이브', `https://drive.google.com/file/d/${m[1]}/preview`) : null
  if (u.protocol === 'https:' && /\.(mp4|webm|mov|m4v)$/i.test(p)) return { kind: 'file', name: '동영상 파일', url }
  return null
}

interface Twttr { widgets: { createTweet(id: string, el: HTMLElement, o: object): Promise<HTMLElement | undefined> } }
let loading: Promise<Twttr> | null = null
export function loadX(): Promise<Twttr> {
  loading ??= new Promise<Twttr>((ok, no) => {
    const s = document.createElement('script')
    s.src = 'https://platform.x.com/widgets.js'
    s.async = true
    const fail = () => { loading = null; s.remove(); no(new Error('X를 불러오지 못했습니다.')) }
    const t = setTimeout(fail, 15000)
    s.onerror = () => { clearTimeout(t); fail() }
    s.onload = () => {
      const w = (window as unknown as { twttr?: Twttr & { ready(f: (t: Twttr) => void): void } }).twttr
      if (!w) return fail()
      w.ready((x) => { clearTimeout(t); ok(x) })
    }
    document.head.append(s)
  })
  return loading
}
