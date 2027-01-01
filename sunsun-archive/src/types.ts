export type Board = 'main' | 'photo' | 'vod' | 'pick'
export type View = 'calendar' | 'category' | 'photo' | 'vod' | 'pick'
export type SortMode = 'date_asc' | 'date_desc' | 'manual'
export interface Option {
  id: string
  kind: 'category' | 'tag'
  name: string
  /** #rrggbb */
  color: string
  position: number
}

export interface Photo { id: string; path?: string; url?: string; thumb?: string; w?: number; h?: number }
export interface Collage { layout: 'grid' | 'fit' | 'left' | 'top' | 'stack'; gap: number; photos: Photo[] }
export interface ChatPerson { id: string; name: string; icon: string; side: 'left' | 'right'; color: string }
export interface ChatMsg { id: string; who: string; text: string; time?: string }

export interface Block {
  id: string
  type: 'image' | 'video' | 'link' | 'text' | 'collage' | 'chat'
  /** 저장소 안의 파일 경로 */
  path?: string
  /** 외부 주소 (링크, 외부 이미지) */
  url?: string
  /** 미리보기 이미지 경로 */
  thumb?: string
  text?: string
  caption?: string
  /** 한 줄에 몇 개를 놓을지: 1 = 전체 너비 */
  cols?: 1 | 2 | 3
  w?: number
  h?: number
  collage?: Collage
  people?: ChatPerson[]
  msgs?: ChatMsg[]
}

export interface Entry {
  id: string
  board: Board
  title: string
  icon: string
  date: string | null
  end_date: string | null
  url: string
  category_id: string | null
  tag_ids: string[]
  thumb: string
  day_order: number
  manual_order: number
  notion_id?: string | null
}

export interface Settings {
  title: string
  description: string
  icon: string
  cover: string
  sort: Record<Exclude<View, 'calendar'>, SortMode>
}

export const DEFAULT_SETTINGS: Settings = {
  title: '훈선 아카이브',
  description: 'Archive for SUNSUN @mychusun',
  icon: '🤍',
  cover: '',
  sort: { category: 'date_asc', photo: 'date_asc', vod: 'manual', pick: 'manual' },
}

export const VIEWS: { id: View; label: string; emoji: string; board: Board }[] = [
  { id: 'calendar', label: '캘린더', emoji: '🗓️', board: 'main' },
  { id: 'category', label: '카테고리', emoji: '📂', board: 'main' },
  { id: 'photo', label: '사진첩', emoji: '🖼️', board: 'photo' },
  { id: 'vod', label: 'VOD', emoji: '🎬', board: 'vod' },
  { id: 'pick', label: '추천 콘텐츠', emoji: '💟', board: 'pick' },
]

export const BOARD_LABEL: Record<Board, string> = {
  main: '캘린더 · 카테고리',
  photo: '사진첩',
  vod: 'VOD',
  pick: '추천 콘텐츠',
}
