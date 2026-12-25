// Offline walkthrough. It has no model, no access to cloud data and no API requests.
import { team as people } from './team.js'
export const kinds = {
  decision: '决策',
  timeline: '进展',
  experience: '经验',
  topic: '主题',
  message: '项目记忆',
  episode: '项目记忆',
}
export function blank() {
  return { threads: { product: [], dev: [], ops: [] }, records: [] }
}
const digits = (s) =>
  s.replace(/[零〇一二两三四五六七八九十百]+/g, (raw) => {
    let out = 0,
      n = 0
    for (const c of raw) {
      if (c === '十' || c === '百') {
        out += (n || 1) * (c === '十' ? 10 : 100)
        n = 0
      } else n = c === '两' ? 2 : c === '〇' ? 0 : '零一二三四五六七八九'.indexOf(c)
    }
    return String(out + n)
  })
function last(text, re) {
  return Array.from(text.matchAll(re)).pop()?.[1]
}
export function facts(text) {
  const input = digits(text)
    .replace(/[\s,，]/g, '')
    .replace(
      /(?:从|由)?\d+(人|个|位|名|支|个账号|个名额)?(?:调整|修改|增加|减少|改|换|降|升|扩容)(?:至|到|为|成)(?=\d)/g,
      '',
    )
  const byTeam = /(?:每(?:支|个)?(?:队伍|团队|队|组)|组队人数|队伍人数)[^。；\d]{0,12}(\d{1,5})/g
  const group = /(\d{1,5})人(?:1|为1|成|组|\/|组1|组成1)?(?:队|组)/g
  const team = last(input, byTeam) || last(input, group)
  const separate = input.replace(byTeam, '').replace(group, '')
  const capacity =
    last(
      separate,
      /(\d{1,7})(?:个|位|名)?(?:内测|测试|可用)?(?:账号|帐号|名额|席位|人次|用户|参与者|人(?![\w队组]))/g,
    ) || last(separate, /(?:上限|总人数|容量|名额|人数限制|规模|限额|限量|总量)[^。；\d]{0,9}(\d{1,7})/g)
  const date = last(
    text,
    /((?:\d{4}年)?\d{1,2}月\d{1,2}[日号]|(?:下|本)?周[一二三四五六日天]|明天|后天|今天)/g,
  )
  const fields = {}
  if (+team > 0) fields.team = +team
  if (+capacity > 0) fields.capacity = +capacity
  if (date) fields.date = date
  return fields
}
function values(records) {
  return Object.fromEntries(records.filter((r) => r.slot).map((r) => [r.slot, r.value]))
}
function entry(slot, value) {
  if (slot === 'team') return '内测采用团队报名，每队固定 ' + value + ' 人。'
  if (slot === 'capacity') return '首轮压测完成，首批可开放 ' + value + ' 个内测账号。'
  if (slot === 'date') return '内测报名时间定为' + value + '。'
  return value
}
function launchCopy(records, short = false) {
  const { team, capacity, date } = values(records)
  if (!team || !capacity)
    return (
      '我还缺少' +
      (!team ? '每队人数' : '内测名额') +
      '。请切换到' +
      (!team ? people.product.name : people.dev.name) +
      '的视角补充信息，再来生成招募公告。'
    )
  const teams = Math.floor(capacity / team)
  if (!teams) return '当前名额不足一支完整队伍。可以调整每队人数或增加首批名额。'
  const summary =
    '本次开放 **' + teams + ' 支团队**，每队 **' + team + ' 人**，共 ' + teams * team + ' 个名额。'
  const captain = records.some(
    (r) =>
      r.slot === 'team' &&
      r.sources?.some((s) => s.quote?.includes('由队长在「团队报名」页提交完整名单')),
  )
  const when = date ? '报名时间为' + date + '。' : ''
  if (short)
    return (
      '**Orbit 内测招募开启**\n\n' + summary + when + '快和队友一起加入我们，抢先体验全新的协作方式！'
    )
  return (
    '**Orbit 团队内测正式开启**\n\n首批招募 **' +
    teams +
    ' 支团队**，邀请你和队友一起抢先体验 Orbit！\n\n- 报名方式：团队报名，每队 **' +
    team +
    ' 人**' +
    (captain ? '，由队长在「团队报名」页提交完整名单' : '') +
    '\n- 内测名额：共 **' +
    teams * team +
    ' 个账号**，每人一个' +
    (date ? '\n- 报名时间：' + date : '')
  )
}
export function sampleTurn(state, member, text, at = Date.now()) {
  const thread = state.threads[member]
  const q = { id: crypto.randomUUID(), role: 'user', text, at }
  const answer = { id: crypto.randomUUID(), role: 'assistant', at: at + 200, refs: [] }
  const hasChange =
    /改为|改成|调整|设为|定为|上调|下调|扩大|确定|更新/.test(text) &&
    !/公告|通知|文案|社媒|[？?]/.test(text)
  const write =
    hasChange ||
    !/[？?]|多少|几[位人支队个]|怎么|帮我写|生成|总结|算一下|请问|列出|查看|公告|文案|社媒/.test(text)
  const fields = write ? facts(text) : {}
  if (
    write &&
    !Object.keys(fields).length &&
    /记住|确定|决定|定了|已完成|规定|改成|调整为|经验|验证了/.test(text)
  )
    fields['note-' + q.id] = text.replace(/^(请)?(帮我)?记住[，,:： ]*/, '')
  const all = state.records,
    { capacity, team } = values(all)
  const use = (rows) => {
    answer.refs = structuredClone(rows)
  }
  if (Object.keys(fields).length) {
    const lines = []
    answer.saved = []
    for (const [slot, value] of Object.entries(fields)) {
      const i = all.findIndex((r) => r.slot === slot)
      const prev = all[i]
      if (prev) all.splice(i, 1)
      const history = prev
        ? [...(prev.value === value ? [] : [{ text: prev.text, at: prev.at }]), ...prev.history]
        : []
      const row = {
        id: q.id + '-' + slot,
        slot,
        value,
        text: entry(slot, value),
        at,
        member,
        history,
        kind: slot === 'capacity' ? 'timeline' : /经验|验证了/.test(text) ? 'experience' : 'decision',
        topic: 'Orbit 团队内测',
        sources: [{ member, quote: text, message: q.id }],
      }
      all.unshift(row)
      answer.saved.push(structuredClone(row))
      lines.push(row.text)
    }
    answer.text = lines.join('\n')
  } else if (
    /怎么算|怎么得|如何计算|多少|几支|几队|名额分配|上限|几人|计算/.test(text) &&
    !/公告|文案|重写/.test(text)
  ) {
    use(all.filter((r) => ['team', 'capacity'].includes(r.slot)))
    const left = capacity % team
    answer.text =
      team && capacity
        ? '根据项目记忆，首批有 **' +
          capacity +
          ' 个账号**，每队固定 **' +
          team +
          ' 人**。\n\n' +
          capacity +
          ' ÷ ' +
          team +
          ' = **' +
          Math.floor(capacity / team) +
          ' 支完整团队**' +
          (left ? '，还剩 ' + left + ' 个名额。' : '。')
        : '请先让林夏确认每队人数、陈屿确认账号总量。'
  } else if (
    /总结|列出|记忆|进展|复盘|项目现状|有哪些|报名规则|最新决定|回顾/.test(text) &&
    !/公告|招募帖|文案/.test(text)
  ) {
    use(all)
    answer.text = all.length
      ? '**Orbit 内测 · 项目现状**\n\n' + all.map((r) => '- ' + r.text).join('\n')
      : '目前还没有项目记忆。先切到林夏的视角，定下报名方式吧。'
  } else if (/招募|公告|推文|宣传|文案|社媒|招人|重写|通知|改写|写一|简短|精简/.test(text)) {
    use(all.filter((r) => ['team', 'capacity', 'date'].includes(r.slot)))
    const short = /简短|社媒|精简|一句|推文/.test(text)
    answer.text = launchCopy(answer.refs, short)
    if (team && capacity >= team && !short) {
      const i = all.findIndex((r) => r.slot === 'announcement')
      if (i >= 0) all.splice(i, 1)
      all.unshift({
        id: answer.id + '-draft',
        slot: 'announcement',
        text: '已起草内测招募公告，面向 ' + Math.floor(capacity / team) + ' 支团队。',
        at,
        member,
        history: [],
        kind: 'timeline',
        topic: 'Orbit 团队内测',
        sources: [{ member, quote: answer.text.replaceAll('**', ''), message: answer.id }],
      })
    }
  } else {
    answer.text =
      '这是本地示例，可以修改每队人数、内测名额或报名时间，再生成公告。配置 MemOS 和大模型 API 后即可自由对话。'
  }
  thread.push(q, answer)
  return answer
}
// Suggestions are editable drafts. Neither selecting a role nor choosing a value
// runs a turn. Keep the two inputs independent of the operator's question.
export const steps = [
  {
    member: 'product',
    label: '定组队规则',
    hint: '选择每队人数，再用林夏的身份发给 WorkBuddy。',
    options: [3, 5, 6],
    text: 'Orbit 极光内测按团队报名，每队固定 5 人，含队长。由队长在「团队报名」页提交完整名单。',
  },
  {
    member: 'dev',
    label: '确认账号容量',
    hint: '确认压测结果，告诉 Claude Code 首批能开放多少个账号。',
    options: [60, 90, 120],
    text: 'Orbit 极光内测压测完成，首批可开放 90 个内测账号，每人一个。',
  },
  {
    member: 'ops',
    label: '写招募公告',
    hint: '不用复述前两位同事的数字，直接请 ChatGPT 写公告。',
    text: '帮我写一份 Orbit 极光内测招募公告，说明能招多少支团队、怎么报名。',
  },
]
export function shortcuts(member, records, connected, prompt = steps[2].text) {
  const { team, capacity } = values(records)
  if (member === 'product')
    return [
      [
        'layers',
        !connected && team ? '修改组队人数' : '设定报名规则',
        !connected && team ? '报名规则改成每队 ' + (team === 4 ? 5 : 4) + ' 人。' : steps[0].text,
      ],
      ['calendar', '设置报名时间', '内测报名时间定为下周五。'],
      ['list', '汇总项目决策', '总结一下项目已有的决策。'],
    ]
  if (member === 'dev')
    return [
      [
        'code',
        !connected && capacity ? '调整名额上限' : '给出压测结果',
        !connected && capacity
          ? '压测完成，内测名额上限改为 ' + (capacity === 120 ? 60 : 120) + ' 个账号。'
          : steps[1].text,
      ],
      ['list', '查看当前进展', '总结一下内测项目的最新进展。'],
    ]
  return [
    ['speaker', '生成招募公告', prompt],
    ['calc', '名额怎么算的？', '这次能招募多少支团队？是怎么算出来的？'],
    ['spark', '改成社媒文案', '请根据最新的内测规则，写一条简短的社媒文案。'],
  ]
}

export function operatorPrompt(state) {
  const inputs = ['product', 'dev']
    .map((id) => state.threads[id].find((m) => m.role === 'user')?.text)
    .filter(Boolean)
  if (inputs.length && !inputs.every((t) => t.includes('极光')))
    return '帮我写一份内测招募公告，说明能招多少支团队、怎么报名。'
  return steps[2].text
}

// Group a person's contribution and the assistant's confirmation by the
// actual source turn. Leave unmatched hits independent, even for the same author.
export function memoryCards(refs, threads) {
  const byTurn = new Map()
  const cards = []
  for (const r of refs) {
    if (r.kind !== 'message' || !threads[r.member]) {
      cards.push(r)
      continue
    }
    const chat = threads[r.member]
    const id = r.sources?.find((src) => src.message)?.message || r.id
    let i = id ? chat.findIndex((m) => m.id === id) : -1
    if (i < 0) {
      const same = chat.filter((m) => m.text.trim() === r.text.trim())
      if (same.length === 1) i = chat.indexOf(same[0])
    }
    if (i < 0) {
      cards.push(r)
      continue
    }
    const m = chat[i]
    const ask = m.role === 'user' ? m : chat[i - 1]
    if (ask?.role !== 'user') {
      cards.push(r)
      continue
    }
    // Only display facts the search actually returned. A reply on its own
    // cannot stand in for the corresponding question.
    const source = { ...r.sources?.[0], member: r.member, message: m.id, quote: r.text }
    let card = byTurn.get(ask.id)
    if (!card) {
      card = { ...r, at: r.at || m.at, sources: [] }
      byTurn.set(ask.id, card)
      cards.push(card)
    }
    if (m.role === 'user') {
      card.text = r.text
      card.sources.unshift(source)
    } else card.sources.push(source)
  }
  return cards
}

// A submitted turn remains visibly distinct from a retrieved memory. It is
// never added to the Space's record list or passed to another member's model.
export const emptyReceipt = (state) => state.issue === '本轮整理完成，未返回新的项目记忆 ID。'
export function feedContent(state, member) {
  if (state.records.length || !state.space) return state.records
  const latest = state.threads[member].at(-1)
  const rows = memoryCards(latest?.refs || [], state.threads).filter(
    (r) => r.kind !== 'message' || r.member !== member,
  )
  const submitted = []
  for (const id of ['product', 'dev']) {
    const thread = state.threads[id]
    const answer = thread.at(-1),
      ask = thread.at(-2)
    if (!ask || answer?.role !== 'assistant' || answer.warning || ask.role !== 'user') continue
    if (!facts(ask.text)[id === 'product' ? 'team' : 'capacity'] || /[?？]|多少|怎么算/.test(ask.text))
      continue
    if (rows.some((r) => r.sources?.some((s) => s.message === ask.id || s.message === answer.id)))
      continue
    const last = !Object.values(state.threads).some((chat) => chat.at(-1)?.at > answer.at)
    if (last && state.issue && !emptyReceipt(state)) continue
    submitted.push({
      id: ask.id,
      member: id,
      at: ask.at,
      kind: 'message',
      text: ask.text,
      status: last && state.pending ? '整理中' : '已提交',
      sources: [{ member: id, quote: ask.text, message: ask.id }],
    })
  }
  return [...submitted.reverse(), ...rows]
}
// Only show an inferred result if the recall contains both inputs for this batch.
export function orbitEvidence(answer, batch = '星桥') {
  const ownText = (member) =>
    (answer?.refs || [])
      .filter(
        (r) =>
          r.member === member &&
          !r.conflicts?.length &&
          !/^\[[^\]]*\|\s*(conflict|inactive|superseded)\s*\]/i.test(r.text),
      )
      .map((r) => r.text.replace(/^\[[^\]]+\]\s*/, ''))
      .filter((t) => t.includes(batch))
  const onlyNumber = (texts, pattern) => {
    const numbers = new Set(texts.flatMap((s) => Array.from(s.matchAll(pattern), (m) => Number(m[1]))))
    if (numbers.size === 1) return [...numbers][0]
  }
  const size = onlyNumber(
    ownText('product'),
    /每(?:支团队|队|组)(?:固定|为|按|人数为|包含)?\s*(\d+)\s*个?人/g,
  )
  const capacity = onlyNumber(ownText('dev'), /(\d+)\s*个?\s*(?:内测|测试)?账号/g)
  const teams = onlyNumber([answer?.text || ''], /(\d+)\s*支(?:完整)?团队/g)
  const labels = {}
  if (size) labels.product = '每队 ' + size + ' 人'
  if (capacity) labels.dev = capacity + ' 个账号'
  const verified = !!(size && capacity && teams && Math.floor(capacity / size) === teams)
  if (verified) labels.ops = teams + ' 支团队'
  return { labels, verified }
}
