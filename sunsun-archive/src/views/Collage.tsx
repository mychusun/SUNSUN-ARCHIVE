import type { CSSProperties, ReactNode } from 'react'
import type { Collage, Photo } from '../types'

export const LAYOUTS: [Collage['layout'], string][] = [['grid', '격자'], ['fit', '원본 비율'], ['left', '왼쪽 크게'], ['top', '위쪽 크게'], ['stack', '세로로']]
export const GAPS: [number, string][] = [[0, '간격 없음'], [6, '좁게'], [14, '넓게']]
const ar = (p: Photo) => (p.w && p.h ? p.w / p.h : 1)

/** 원본 비율: 줄마다 높이가 비슷해지도록, 순서는 지키면서 가장 고르게 나누는 방법을 찾습니다. */
function rows(list: Photo[]) {
  const goal = list.length > 6 ? 3.2 : 2.3
  const best: { cost: number; from: number }[] = [{ cost: 0, from: 0 }]
  for (let i = 1; i <= list.length; i++) {
    let sum = 0
    best[i] = { cost: Infinity, from: 0 }
    for (let j = i - 1; j >= 0; j--) {
      sum += ar(list[j])
      const cost = best[j].cost + Math.log(sum / goal) ** 2
      if (cost < best[i].cost) best[i] = { cost, from: j }
    }
  }
  const out: Photo[][] = []
  for (let i = list.length; i > 0; i = best[i].from) out.unshift(list.slice(best[i].from, i))
  return out
}

export function CollageView({ c, photo }: { c: Collage; photo(p: Photo): ReactNode }) {
  const l = c.photos
  const cell = (p: Photo, style?: CSSProperties) => <div key={p.id} className="cg-cell" style={style}>{photo(p)}</div>
  const style = { '--gap': `${c.gap}px` } as CSSProperties
  if (!l.length) return null
  if (c.layout === 'fit' || l.length === 1)
    return <div className="cg fit" style={style}>{rows(l).map((r) => <div key={r[0].id} className="cg-row">{r.map((p) => cell(p, { flex: `${ar(p)} 1 0`, aspectRatio: String(ar(p)) }))}</div>)}</div>
  if (c.layout === 'stack') return <div className="cg stack" style={style}>{l.map((p) => cell(p, { aspectRatio: String(ar(p)) }))}</div>
  if (c.layout === 'left' || c.layout === 'top') {
    const [big, ...small] = l
    return <div className={`cg big-${c.layout} ${small.length > 4 ? 'many' : ''}`} style={style}>{cell(big)}<div className="cg-small" style={{ '--n': small.length } as CSSProperties}>{small.map((p) => cell(p))}</div></div>
  }
  const n = l.length
  const cols = n === 2 || n === 4 ? 2 : n <= 9 ? 3 : 4
  const last = n % cols
  // 마지막 줄이 모자라면 남은 사진을 넓혀서 빈칸을 없앱니다.
  return <div className="cg grid" style={{ ...style, gridTemplateColumns: `repeat(${cols * 6}, 1fr)` }}>{l.map((p, i) => {
    const tail = last && i >= n - last
    return cell(p, { gridColumn: `span ${tail ? (cols * 6) / last : 6}`, aspectRatio: tail ? String(cols / last) : '1' })
  })}</div>
}
