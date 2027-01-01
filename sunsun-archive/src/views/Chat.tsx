import { useRef, useState } from 'react'
import { hexOf, inkOn } from '../color'
import type { Block, ChatMsg, ChatPerson } from '../types'
import { ColorPick, EntryIcon, Icon, SortableList } from '../ui'
import { norm, uid } from '../util'

const DEFAULTS = (): ChatPerson[] => [
  { id: uid(), name: '성훈', icon: '❄️', side: 'left', color: '#e3edfb' },
  { id: uid(), name: '선우', icon: '☀️', side: 'right', color: '#fdf0d3' },
]
/** 마지막에 쓴 말하는 사람들을 다음 채팅에서도 이어서 씁니다. */
export function startPeople(): ChatPerson[] {
  try {
    const l = JSON.parse(localStorage.getItem('chat-people') ?? '') as ChatPerson[]
    if (Array.isArray(l) && l.length && l.every((p) => p.name && p.color)) return l.map((p) => ({ ...p, id: uid() }))
  } catch { /* 처음 쓰는 경우 */ }
  return DEFAULTS()
}
const remember = (l: ChatPerson[]) => { try { localStorage.setItem('chat-people', JSON.stringify(l)) } catch { /* 저장 못 해도 괜찮음 */ } }

export function ChatView({ b }: { b: Block }) {
  const msgs = b.msgs ?? []
  const who = new Map((b.people ?? []).map((p) => [p.id, p]))
  return (
    <ol className="chat">
      {msgs.map((m, i) => {
        const p = who.get(m.who)
        const first = msgs[i - 1]?.who !== m.who
        return (
          <li key={m.id} className={`${p?.side ?? 'left'} ${first ? 'first' : ''}`}>
            {first && <b className="chat-name"><EntryIcon icon={p?.icon ?? ''} />{p?.name ?? ''}</b>}
            <Bubble m={m} p={p} />
          </li>
        )
      })}
    </ol>
  )
}
const Bubble = ({ m, p }: { m: ChatMsg; p?: ChatPerson }) => (
  <span className="chat-line">
    <span className="bubble" style={{ background: hexOf(p?.color ?? ''), color: inkOn(p?.color ?? '') }}>{m.text}</span>
    {m.time && <time>{m.time}</time>}
  </span>
)

const LINE = /^\s*([^:：]{1,20}?)\s*[:：]\s*(\S.*)$/

export function ChatEditor({ b, onChange }: { b: Block; onChange(p: Partial<Block>): void }) {
  const people = b.people ?? []
  const msgs = b.msgs ?? []
  const [who, setWho] = useState(people[0]?.id ?? '')
  const [text, setText] = useState('')
  const [time, setTime] = useState('')
  const [setup, setSetup] = useState(false)
  const [editing, setEditing] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const now = people.some((p) => p.id === who) ? who : people[0]?.id ?? ''

  const setPeople = (l: ChatPerson[], more: Partial<Block> = {}) => { remember(l); onChange({ people: l, ...more }) }
  const send = () => {
    if (!text.trim() || !now) return
    onChange({ msgs: [...msgs, { id: uid(), who: now, text: text.trim(), ...(time.trim() ? { time: time.trim() } : {}) }] })
    setText('')
    input.current?.focus()
  }
  /** '이름: 내용' 으로 된 여러 줄을 붙여넣으면 말풍선으로 나눕니다. */
  const paste = (raw: string) => {
    const rows = raw.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.match(LINE))
    if (rows.length < 2 || rows.some((r) => !r)) return false
    const list = [...people]
    const add = rows.map((r) => {
      let p = list.find((x) => norm(x.name) === norm(r![1]))
      if (!p) { p = { id: uid(), name: r![1], icon: '', side: 'left', color: '#ececf0' }; list.push(p) }
      return { id: uid(), who: p.id, text: r![2].trim() }
    })
    setPeople(list, { msgs: [...msgs, ...add] })
    return true
  }

  return (
    <div className="chat-edit">
      {msgs.length === 0 && <p className="muted">말하는 사람을 고르고 아래 칸에 쓴 다음 Enter를 누르면 말풍선이 생깁니다. ‘선우: 안녕’처럼 적은 여러 줄을 붙여넣으면 한꺼번에 들어갑니다.</p>}
      <SortableList className="chat" items={msgs} label={(m) => m.text} onOrder={(l) => onChange({ msgs: l })}
        render={(m, handle) => {
          const p = people.find((x) => x.id === m.who)
          return (
            <div className={`chat-row ${p?.side ?? 'left'}`}>
              {handle}
              {editing === m.id ? (
                <div className="chat-fix">
                  <textarea aria-label="말풍선 내용" autoFocus rows={2} value={m.text} onChange={(x) => onChange({ msgs: msgs.map((y) => (y.id === m.id ? { ...y, text: x.target.value } : y)) })} />
                  <span>
                    <select aria-label="말하는 사람" value={m.who} onChange={(x) => onChange({ msgs: msgs.map((y) => (y.id === m.id ? { ...y, who: x.target.value } : y)) })}>{people.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}</select>
                    <input aria-label="시간" placeholder="시간 (선택)" value={m.time ?? ''} onChange={(x) => onChange({ msgs: msgs.map((y) => (y.id === m.id ? { ...y, time: x.target.value } : y)) })} />
                    <button type="button" className="textbtn" onClick={() => { if (!m.text.trim()) onChange({ msgs: msgs.filter((y) => y.id !== m.id) }); setEditing('') }}>완료</button>
                  </span>
                </div>
              ) : (
                <button type="button" className="chat-tap" onClick={() => setEditing(m.id)} aria-label={`${p?.name ?? ''}: ${m.text}. 눌러서 고치기`}>
                  <b className="chat-name"><EntryIcon icon={p?.icon ?? ''} />{p?.name}</b><Bubble m={m} p={p} />
                </button>
              )}
              <button type="button" className="iconbtn" aria-label="말풍선 지우기" onClick={() => onChange({ msgs: msgs.filter((y) => y.id !== m.id) })}><Icon n="close" size={15} /></button>
            </div>
          )
        }} />
      <div className="chat-bar">
        <div className="chat-who" role="group" aria-label="말하는 사람">
          {people.map((p) => <button type="button" key={p.id} aria-pressed={p.id === now} style={{ background: hexOf(p.color), color: inkOn(p.color) }} onClick={() => { setWho(p.id); input.current?.focus() }}><EntryIcon icon={p.icon} />{p.name}</button>)}
          <button type="button" className="textbtn" aria-expanded={setup} onClick={() => setSetup(!setup)}>{setup ? '닫기' : '사람 바꾸기'}</button>
        </div>
        {setup && (
          <div className="chat-people">
            {people.map((p) => {
              const put = (x: Partial<ChatPerson>) => setPeople(people.map((q) => (q.id === p.id ? { ...q, ...x } : q)))
              return (
                <div key={p.id}>
                  <input aria-label="아이콘" value={p.icon} placeholder="이모지" onChange={(x) => put({ icon: x.target.value.trim() })} />
                  <input aria-label="이름" value={p.name} onChange={(x) => put({ name: x.target.value })} />
                  <select aria-label={`${p.name} 말풍선 위치`} value={p.side} onChange={(x) => put({ side: x.target.value as ChatPerson['side'] })}><option value="left">왼쪽</option><option value="right">오른쪽</option></select>
                  <ColorPick name={p.name || '말풍선'} value={p.color} onSave={(color) => put({ color })} />
                  <button type="button" className="iconbtn" aria-label={`${p.name} 빼기`} disabled={people.length < 2 || msgs.some((m) => m.who === p.id)} title={msgs.some((m) => m.who === p.id) ? '이 사람의 말풍선을 먼저 지우세요' : undefined} onClick={() => setPeople(people.filter((q) => q.id !== p.id))}><Icon n="close" size={15} /></button>
                </div>
              )
            })}
            <button type="button" className="textbtn" onClick={() => { const p: ChatPerson = { id: uid(), name: '새 사람', icon: '', side: 'left', color: '#ececf0' }; setPeople([...people, p]); setWho(p.id) }}>사람 추가</button>
          </div>
        )}
        <div className="chat-send">
          <textarea ref={input} aria-label="채팅 내용" rows={1} placeholder="메시지 입력" value={text}
            onChange={(x) => setText(x.target.value)}
            onPaste={(x) => { if (!text && paste(x.clipboardData.getData('text'))) x.preventDefault() }}
            onKeyDown={(x) => { if (x.key === 'Enter' && !x.shiftKey && !x.nativeEvent.isComposing) { x.preventDefault(); send() } }} />
          <input aria-label="시간" placeholder="시간" value={time} onChange={(x) => setTime(x.target.value)} onKeyDown={(x) => { if (x.key === 'Enter') { x.preventDefault(); if (!x.nativeEvent.isComposing) send() } }} />
          <button type="button" className="btn primary" disabled={!text.trim()} onClick={send}>보내기</button>
        </div>
      </div>
    </div>
  )
}
