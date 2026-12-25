// Explicit offline example only. The connected UI never uses this data as memory.
import { meetingHistory, validMeeting } from './review.js'
export const kinds = {
  decision: '决策',
  timeline: '进展',
  experience: '经验',
  topic: '主题',
  message: '项目记忆',
  episode: '项目记忆',
}
export function blank() {
  return { threads: { product: [], dev: [], ops: [] }, records: [], meeting: null, preparation: null }
}
export const emptyReceipt = (state) => state.issue === '本轮整理完成，未返回新的项目记忆 ID。'

export function startExample(meeting) {
  if (!validMeeting(meeting)) throw new Error('周会安排不完整。')
  const state = blank()
  const history = meetingHistory(meeting)
  state.meeting = { ...meeting }
  state.preparation = { phase: 'ready', total: history.length, completed: history.length }
  for (const { ask, reply } of history)
    state.threads.product.push(
      { id: crypto.randomUUID(), role: 'user', text: ask },
      { id: crypto.randomUUID(), role: 'assistant', text: reply, refs: [] },
    )
  state.records = [7, 2, 1, 3, 5].map((i) => {
    const m = state.threads.product[2 * i]
    return {
      id: m.id,
      kind: 'decision',
      text: m.text,
      topic: '部门周会 · 本地示例',
      member: 'product',
      sources: [{ member: 'product', quote: m.text, message: m.id }],
    }
  })
  return state
}

export function sampleTurn(state, member, text) {
  if (state.space || !state.meeting || !['dev', 'ops'].includes(member))
    throw new Error('当前会话无法使用示例回复。')
  const { time, place, prep } = state.meeting
  const where = place === '线上' ? '线上开会' : '在' + place + '开会'
  const at = Date.now()
  const ask = { id: crypto.randomUUID(), role: 'user', text, at }
  const aboutMeeting = /周会|会议|开会|通知|准备|提醒|几点|时间|地点|在哪|新人|纪要/.test(text)
  const remind = member === 'ops' || /提醒|通知/.test(text)
  const answer = {
    id: crypto.randomUUID(),
    role: 'assistant',
    at,
    refs: aboutMeeting ? state.records.slice(0, 3) : [],
    text: !aboutMeeting
      ? '本地示例只演示周会安排。连接 API 后可以自由提问。'
      : remind
        ? '大家好！从下周起，部门周会固定在' +
          time +
          '，' +
          where +
          '。请大家' +
          prep.replace('都要', '') +
          '，会上只讨论卡住的事和需要协助的问题，半小时内结束。'
        : '部门周会从下周起，**' +
          time +
          '**，**' +
          where +
          '**，开半小时。\n\n第一次参会也一样，' +
          prep +
          '。会上主要讨论卡住的事和需要同事帮忙的问题。',
  }
  state.threads[member].push(ask, answer)
  return answer
}
