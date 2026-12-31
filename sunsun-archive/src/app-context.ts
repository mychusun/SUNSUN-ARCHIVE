import { createContext, useContext } from 'react'
import type { Data, EntryFull } from './store'
import type { Block, Entry, Option, Settings, SortMode, View } from './types'

export interface AppCtx extends Data {
  admin: boolean
  month: { y: number; m: number }
  setMonth(m: { y: number; m: number }): void
  ordering: boolean
  setOrdering(v: boolean): void
  sortOf(v: Exclude<View, 'calendar'>): SortMode
  setSort(v: Exclude<View, 'calendar'>, m: SortMode): Promise<void>
  filter: Filter
  setFilter(f: Filter): void
  reload(): Promise<void>
  saveEntry(e: EntryFull): Promise<void>
  deleteEntry(e: Entry, blocks: Block[]): Promise<void>
  reorder(ids: string[], field: 'day' | 'manual', date?: string): Promise<boolean>
  saveOption(o: Option): Promise<void>
  deleteOption(id: string): Promise<void>
  saveSettings(s: Settings): Promise<void>
  toast(text: string, bad?: boolean): void
  confirm(title: string, body: string, ok: string): Promise<boolean>
  logout(): Promise<void>
}
export interface Filter { cats: string[]; tags: string[]; q: string }
export const NO_FILTER: Filter = { cats: [], tags: [], q: '' }

export const Ctx = createContext<AppCtx>(null!)
export const useApp = () => useContext(Ctx)
