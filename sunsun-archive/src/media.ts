import { VIDEO_URL } from './config'

/** 사진 용량 줄이기, 썸네일 만들기, 동영상 첫 장면 뽑기 */
const toBlob = (c: HTMLCanvasElement, q: number) =>
  new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', q))

function draw(src: CanvasImageSource, w: number, h: number, max: number) {
  const k = Math.min(1, max / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k))
  c.height = Math.max(1, Math.round(h * k))
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
  return c
}

export interface Prepared { file: Blob; ext: string; thumb: Blob | null; w?: number; h?: number }

export async function prepareImage(file: Blob, ext: string, shrink: boolean): Promise<Prepared> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    return { file, ext, thumb: null }
  }
  const { width: w, height: h } = bmp
  const thumb = await toBlob(draw(bmp, w, h, 720), 0.8)
  let out = file
  let outExt = ext
  if (shrink && ext !== 'gif' && ext !== 'svg') {
    const small = await toBlob(draw(bmp, w, h, 2560), 0.9)
    if (small && small.type === 'image/webp' && small.size < file.size) { out = small; outExt = 'webp' }
  }
  bmp.close()
  return { file: out, ext: outExt, thumb, w, h }
}

export function prepareVideo(file: Blob, ext: string): Promise<Prepared> {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    const url = URL.createObjectURL(file)
    let done = false
    const end = (p: Partial<Prepared>) => {
      if (done) return
      done = true
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      v.removeAttribute('src')
      resolve({ file, ext, thumb: null, ...p })
    }
    const timer = setTimeout(() => end({}), 10000)
    v.muted = true
    v.playsInline = true
    v.preload = 'auto'
    v.onerror = () => end({})
    v.onloadeddata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2) }
    v.onseeked = async () => {
      if (!v.videoWidth) return end({})
      try {
        end({ thumb: await toBlob(draw(v, v.videoWidth, v.videoHeight, 720), 0.8), w: v.videoWidth, h: v.videoHeight })
      } catch { end({}) }
    }
    v.src = url
  })
}

export const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'heic', 'svg']
export const VIDEO_EXT = ['mp4', 'mov', 'webm', 'm4v', 'mkv', 'avi']
export const extOf = (n: string) => (n.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase()
export const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
  bmp: 'image/bmp', heic: 'image/heic', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
}
/** 사진(Supabase)은 50MB, 동영상은 저장소에 따라 50MB 또는 95MB까지 */
export const MAX_FILE = 50 * 1024 * 1024
export const videoStore = ((import.meta.env.VITE_VIDEO_URL as string | undefined) || VIDEO_URL).trim().replace(/\/$/, '')
export const MAX_VIDEO = videoStore ? 95 * 1024 * 1024 : MAX_FILE
