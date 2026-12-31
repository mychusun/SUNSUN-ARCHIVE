/** 태그 색: 스펙트럼에서 고른 #rrggbb 를 그대로 저장합니다. */
const NAMED: Record<string, string> = {
  default: '#f0f0f4',
  gray: '#e7e8ee',
  brown: '#eee2db',
  orange: '#fbe9dc',
  yellow: '#f2edda',
  green: '#e1f2e4',
  blue: '#def0fd',
  purple: '#efe9fc',
  pink: '#fbe6ef',
  red: '#fee6e6',
}
export const hexOf = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : NAMED[c] ?? NAMED.default)

export interface HSV { h: number; s: number; v: number }
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const hex = (c: number[]) => `#${c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('')}`

export function toHsv(color: string): HSV {
  const [r, g, b] = rgb(hexOf(color))
  const v = Math.max(r, g, b)
  const d = v - Math.min(r, g, b)
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h * 60, s: v ? d / v : 0, v }
}
export function fromHsv({ h, s, v }: HSV) {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) }
  return hex([f(5), f(3), f(1)])
}
const lum = (c: number[]) => {
  const [r, g, b] = c.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** 어떤 색을 골라도 글자가 읽히도록, 같은 색조의 진한 색이나 흰색을 고릅니다. */
export function inkOn(color: string) {
  const bg = lum(rgb(hexOf(color)))
  const { h, s } = toHsv(color)
  for (let v = 0.5; v > 0.05; v -= 0.05) {
    const c = fromHsv({ h, s: Math.min(0.42, s * 4), v })
    if ((bg + 0.05) / (lum(rgb(c)) + 0.05) >= 5) return c
  }
  return bg > 0.18 ? '#000000' : '#ffffff'
}
/** 밝기와 진하기는 같고 색조만 다른 파스텔색 (OKLCH). 노랑, 연두, 하늘도 쨍하지 않습니다. */
const soft = (deg: number) => {
  const h = (deg * Math.PI) / 180
  const [L, a, b] = [0.945, 0.026 * Math.cos(h), 0.026 * Math.sin(h)]
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return hex([
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)))
}
/** 고르는 창의 범위: 파스텔 안에서만 움직입니다. */
export const S_MAX = 0.24
export const V_MIN = 0.86
/** 새로 만든 태그에 서로 겹치지 않는 색을 차례로 줍니다. */
export const autoColor = (n: number) => soft(280 + n * 137.5)
/** 목록 순서대로 무지개색을 고르게 나눕니다. */
export const spread = (i: number, total: number) => soft(15 + (i * 360) / Math.max(1, total))
export const PRESETS = [15, 50, 80, 105, 140, 170, 200, 235, 270, 300, 340].map(soft).concat('#f0f0f4')
