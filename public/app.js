import { icon, portrait, toolLogo } from './art.js'
import { startMap } from './memory-map.js'
import { team } from './team.js'
import { choices, fields, meetingHistory, handoff, validMeeting } from './review.js'
import { emptyReceipt, kinds, blank, sampleTurn, startExample } from './sample.js'

const $ = (selector) => document.querySelector(selector)
const html = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const time = (at) =>
  at
    ? new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    : ''
const stamp = (at) =>
  at
    ? new Date(at).toLocaleString('zh-CN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : ''
const inline = (txt) =>
  html(txt)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
const pause = (n) => new Promise((r) => setTimeout(r, n))
const dialog = $('#dialog')
const transcript = $('#transcript')
const draft = $('#draft')
// A standalone example must never change the connected Space or send a turn to it.
const exampleOnly = new URLSearchParams(location.search).get('example') === '1'
const sampleKey = 'weekly-meeting-v1'
let selected = { ...choices }
let compatible = true
let state = blank(),
  current = 'product',
  memberFilter = '',
  typeFilter = '',
  toastTimer,
  pendingTimer,
  attempts = 0
let sending = false,
  refreshing = false,
  waitingForConnection = true,
  cloudOrigin = '',
  localConfig = false,
  pendingText = '',
  failed = ''
let drafts = {},
  anchorMessage = null

const ready = () => state.preparation?.phase === 'ready'
let receiptChecks = 0
function awaitingFinalReceipt() {
  const p = state.preparation
  return (
    p?.phase === 'paused' &&
    state.pending &&
    p.completed === p.total - 1 &&
    state.issue?.startsWith('本轮仍在处理') &&
    receiptChecks < 3
  )
}
function openReview(highlight, indexToShow) {
  const review = meetingHistory(state.meeting || selected)
  const turns = review
    .map(({ title, ask, reply }, index) => {
      const archived = state.threads.product.slice(index * 2, index * 2 + 2)
      const selected =
        String(index) === indexToShow || (highlight && archived.some((m) => m.id === highlight))
      return `<section class="review-turn${selected ? ' highlight' : ''}">
    <h4><span>${String(index + 1).padStart(2, '0')}</span>${html(title)}</h4>
    <div class="review-speaker">${portrait('product')} 组织者</div><p>${html(ask)}</p>
    <div class="review-speaker">${toolLogo('product')} WorkBuddy</div><div>${multiLine(reply)}</div></section>`
    })
    .join('')
  openModal(
    '周会是怎么定的？',
    `<p class="sub">前 7 轮是示例讨论。最后一轮${state.meeting ? '是你确认的安排。' : '是根据你的选择生成的草稿，确认后才会提交。'}</p>${turns}`,
    'review-modal',
  )
  dialog.querySelector('.highlight')?.scrollIntoView({ block: 'start' })
}
function meetingForm() {
  const fixed = !!state.preparation || sending || !compatible
  const value = state.meeting || selected
  const rows = fields
    .map(
      (field) => `<fieldset class="meeting-field" ${fixed ? 'disabled' : ''}>
  <legend>${icon(field.icon, 16)}${field.label}</legend>
  <div class="meeting-options">${field.options.map(([v, label]) => `<label><input type="radio" name="${field.id}" value="${html(v)}" ${v === value[field.id] ? 'checked' : ''}><span>${html(label)}${icon('check', 13)}</span></label>`).join('')}</div>
 </fieldset>`,
    )
    .join('')
  return `<section class="meeting-form">
   <div class="meeting-title"><h3>${fixed ? '部门周会安排' : '下周起，周会怎么开？'}</h3>
   <button data-review class="text-btn">${icon('book', 15)} 查看讨论</button></div>
   <p>${fixed ? '安排已确定。换个身份，问问同事的 AI。' : '每次开半小时，时间、地点和会前准备由你来定。'}</p>
   ${rows}
 </section>`
}
transcript.addEventListener('change', (e) => {
  const option = e.target
  if (!option.matches('.meeting-field input') || sending || state.preparation) return
  const next = { ...selected, [option.name]: option.value }
  if (validMeeting(next)) selected = next
})
function updateHandoff() {
  const panel = $('#handoff')
  const show = !ready() || current === 'product'
  panel.hidden = !show
  $('.compose-area').hidden = show
  if (!show) return
  const p = state.preparation
  let body = ''
  if (!compatible) {
    body =
      '<div class="start-review">当前页面使用的是旧版服务。<a class="text-btn" href="http://127.0.0.1:4180/">打开新版周会体验</a></div>'
  } else if (ready()) {
    body = `<div class="choose-role">
      <button data-take="dev">${portrait('dev')}<span>换成新同事<small>${state.threads.dev.length ? '查看已有会话' : '第一次开会要准备什么？'}</small></span>${icon('arrow', 16)}</button>
      <button data-take="ops">${portrait('ops')}<span>换成部门助理<small>${state.threads.ops.length ? '查看已有会话' : '写一条周会群提醒'}</small></span>${icon('arrow', 16)}</button>
    </div>`
  } else if (p?.phase === 'importing' || p?.phase === 'waiting' || awaitingFinalReceipt()) {
    const waiting = p.phase === 'waiting' || (state.pending && p.completed === p.total - 1)
    const issue = awaitingFinalReceipt() ? '' : state.issue
    const sent = Math.min(p.total, p.completed + Number(!!state.pending))
    body = `<div class="preparing"><b>${issue ? '等待确认' : waiting ? 'MemOS 正在整理项目记忆' : '正在提交周会安排'}</b>
      <span>已提交 ${sent} / ${p.total}</span></div><progress value="${sent}" max="${p.total}"></progress>
      <small>${issue ? html(issue) : '可以先看看之前的讨论。记忆生成后，再换位同事提问。'}</small>
      ${issue || attempts >= 18 ? '<button class="text-btn" data-sync>检查进度</button>' : ''}`
  } else if (p?.phase === 'failed') {
    body = `<div class="error">${html(state.issue || '导入未完成，请检查当前空间。')}</div><button class="secondary" data-restart>重新体验</button>`
  } else {
    const resume = p?.phase === 'paused'
    const label = resume
      ? state.pending
        ? '检查进度'
        : '继续提交'
      : exampleOnly
        ? '确认安排'
        : state.space || localConfig
          ? '确认并生成记忆'
          : '连接 API'
    const tip = resume
      ? html(state.issue)
      : exampleOnly
        ? '本地模拟，不调用 MemOS 和大模型。'
        : !state.space && !localConfig
          ? '连接后再确认安排。也可以先<a href="/?example=1" target="_blank" rel="noopener">试用本地示例</a>。'
          : (state.space ? '' : '将新建一个 Space，') + '把安排和前 7 轮示例讨论一起提交给 MemOS。'
    body =
      current !== 'product' && !resume
        ? '<div class="start-review"><span>请先以组织者的身份确认周会安排。</span><button class="primary" data-take="product">去定周会安排</button></div>'
        : `<div class="start-review"><span>${tip}</span><button class="primary" data-start ${waitingForConnection || sending ? 'disabled' : ''}>${sending ? '正在提交…' : label} ${icon('arrow', 16)}</button></div>`
  }
  panel.innerHTML = body
  for (const btn of panel.querySelectorAll('[data-take]'))
    btn.onclick = () => selectMember(btn.dataset.take)
  const start = panel.querySelector('[data-start]')
  if (start)
    start.onclick = () => {
      if (exampleOnly) return useSession(startExample(selected))
      if (!state.space && !localConfig) return connectModal()
      return beginReview()
    }
  const sync = panel.querySelector('[data-sync]')
  if (sync) sync.onclick = () => refresh(true)
  const restart = panel.querySelector('[data-restart]')
  if (restart) restart.onclick = reset
}
async function beginReview(checkOnly = false) {
  if (locked() || refreshing || !compatible || (!state.space && !localConfig)) return
  sending = true
  updateHandoff()
  renderChat()
  try {
    if (!state.space) state = await api('connect', { useLocal: true })
    state = await api('prepare', {
      meeting: state.meeting || selected,
      space: state.space.id,
      revision: state.revision,
      confirm: true,
      checkOnly,
    })
    attempts = 0
  } catch (error) {
    // An interrupted response does not imply the job failed to start.
    notify(error.message, 5000)
    try {
      const data = await api('state')
      if (data.connection && (!state.space || data.connection.space.id === state.space.id))
        state = data.connection
    } catch {}
  } finally {
    sending = false
    renderAll()
    schedule()
  }
}

function promptFor(member) {
  return handoff[member].prompt
}

function readExample() {
  if (!exampleOnly) {
    state = blank()
    current = 'product'
    return
  }
  try {
    const cached = JSON.parse(sessionStorage.getItem(sampleKey))
    if (
      cached?.state.threads &&
      !cached.state.space &&
      (!cached.state.meeting || validMeeting(cached.state.meeting)) &&
      team[cached.member]
    ) {
      state = cached.state
      if (state.meeting) selected = { ...state.meeting }
      current = cached.member
      return
    }
  } catch {}
  state = blank()
  current = 'product'
}
function saveExample() {
  if (exampleOnly && !state.space)
    try {
      sessionStorage.setItem(sampleKey, JSON.stringify({ state, member: current }))
    } catch {}
}
function notify(text, delay = 2600) {
  $('#toast').textContent = text
  $('#toast').classList.add('pop')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('#toast').classList.remove('pop'), delay)
}
async function api(name, data) {
  let response
  try {
    response = await fetch(
      '/api/' + name,
      data === undefined
        ? { cache: 'no-store' }
        : {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(data),
          },
    )
  } catch {
    throw new Error('连接本地服务失败，请确认服务正在运行。')
  }
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || '请求失败，请稍后重试。')
  return result
}
function locked() {
  return sending || !!state.busy || waitingForConnection
}
function activeTool() {
  return team[current].tool
}
function modelLabel() {
  return state.model?.name || ''
}
function modelNotice() {
  return (
    '三位成员的对话都由 ' +
    html(modelLabel()) +
    ' 生成。当前成员的会话和本轮召回内容会发往 ' +
    html(state.model.origin) +
    '。'
  )
}
function memberName(id) {
  return team[id] ? team[id].name + ' · ' + team[id].role : '项目空间'
}
function contributors(rows) {
  return [
    ...new Set(
      rows
        .flatMap((r) => [r.member, ...(r.sources || []).map((s) => s.member)])
        .filter((id) => Object.hasOwn(team, id)),
    ),
  ]
}
function sourceNames(r) {
  const ids = contributors([r])
  if (!ids.length) return '项目空间'
  if (ids.length > 1) return ids.map((id) => team[id].name).join('、')
  const id = ids[0]
  return team[id].name + '<span class="by-tool">' + toolLogo(id) + team[id].tool + '</span>'
}
function multiLine(text) {
  let code = false,
    items = false,
    parts = ''
  for (const row of text.split('\n')) {
    if (row.trim().startsWith('```')) {
      code = !code
      parts += code ? '<pre>' : '</pre>'
      continue
    }
    if (code) {
      parts += html(row) + '\n'
      continue
    }
    const item = row.match(/^\s*[-*•]\s+(.+)/)
    if (!item && items) {
      parts += '</ul>'
      items = false
    }
    if (!row.trim()) continue
    if (item) {
      if (!items) parts += '<ul>'
      items = true
      parts += '<li>' + inline(item[1]) + '</li>'
    } else if (/^#{1,5}\s+/.test(row) || /^\*\*[^*]+\*\*$/.test(row)) {
      parts += '<h4>' + inline(row.replace(/^#+\s+/, '')) + '</h4>'
    } else parts += '<p>' + inline(row) + '</p>'
  }
  return parts + (code ? '</pre>' : '') + (items ? '</ul>' : '')
}
function buttons() {
  for (const el of document.querySelectorAll('[data-icon]'))
    el.outerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 17)
  const colors = []
  for (const [id, a] of Object.entries(team)) {
    colors.push('.' + id + '{--tone:' + a.color + ';--tint:' + a.tint + '}')
    const button = document.createElement('button')
    button.className = 'member ' + id
    button.dataset.member = id
    button.setAttribute('aria-label', '切换到' + a.name + ' · ' + a.role + ' · ' + a.tool)
    button.title = '切换到' + a.name + '的视角'
    button.innerHTML =
      portrait(id) +
      `<span class="person-text"><span><b>${a.name}</b><span class="job">${a.role}</span></span>
       <small>${toolLogo(id)}${a.tool}</small></span><span class="on-dot"></span>`
    button.onclick = () => selectMember(id)
    $('#members').appendChild(button)
  }
  const css = document.createElement('style')
  css.textContent = colors.join('\n')
  document.head.appendChild(css)
}
buttons()
const map = startMap($('#graph'), (id) => {
  memberFilter = memberFilter === id ? '' : id
  typeFilter = ''
  if (document.body.classList.contains('expanded')) expand(false)
  renderFeed()
})
function renderHead() {
  $('#project-title').textContent = '部门周会'
  const online = !!state.space
  $('#mode-label').textContent = online
    ? '已连接'
    : exampleOnly
      ? '本地模拟'
      : localConfig
        ? '本机配置'
        : '未连接'
  $('#mode').classList.toggle('online', online)
  $('#connection').innerHTML = online
    ? icon('tune', 16) + '连接设置'
    : '配置 API' + icon('arrowUpRight', 16)
  if (localConfig && !online) $('#connection').textContent = '使用本机配置连接'
  if (exampleOnly) $('#connection').textContent = '返回主页面'
  $('#connection').disabled = waitingForConnection || sending || !compatible
  $('#reset').disabled = waitingForConnection || state.busy
  $('#reset').hidden = !compatible || (!exampleOnly && !online)
  $('#space-label').textContent = online ? state.space.name : exampleOnly ? '共享 Space' : '尚未连接'
  $('#refresh').hidden = !online || !compatible
}
function renderMembers() {
  for (const button of document.querySelectorAll('.member')) {
    button.setAttribute('aria-pressed', button.dataset.member === current)
  }
  updateHandoff()
  renderSuggestions()
  draft.placeholder = '以' + team[current].name + '的身份向 ' + activeTool() + ' 提问…'
  if (drafts[current] === undefined && !state.threads[current].length)
    drafts[current] = promptFor(current)
  draft.value = drafts[current] || ''
  updateComposer()
}
function fillPrompt(input) {
  draft.value = input
  updateComposer()
  draft.focus()
  const number = input.match(/\d+/)
  if (number) draft.setSelectionRange(number.index, number.index + number[0].length)
}

function renderSuggestions() {
  const box = $('#suggestions')
  box.hidden = !!pendingText || !ready() || current === 'product'
  if (box.hidden) {
    box.replaceChildren()
    return
  }
  const actions =
    current === 'dev'
      ? [
          ['calendar', '周会安排', handoff.dev.prompt],
          ['list', '会前准备', '第一次参加部门周会，要提前做些什么？'],
        ]
      : [
          ['speaker', '写群提醒', handoff.ops.prompt],
          ['list', '提醒新人', '帮我给刚入职的同事写一条周会提醒。'],
        ]
  const next = current === 'dev' ? 'ops' : 'dev'
  box.hidden = !!pendingText
  box.innerHTML =
    (state.threads[current].length
      ? `<button class="continue" type="button" data-next="${next}">切到${team[next].name} · ${team[next].role}${icon('arrow', 14)}</button>`
      : '') +
    actions
      .map(
        ([ic, title], i) =>
          `<button type="button" data-question="${i}">${icon(ic, 14)}${title}</button>`,
      )
      .join('')
  for (const el of box.children)
    el.onclick = () =>
      el.dataset.next ? selectMember(el.dataset.next) : fillPrompt(actions[el.dataset.question][2])
}
function updateComposer() {
  draft.style.height = 'auto'
  draft.style.height = Math.min(112, draft.scrollHeight) + 'px'
  drafts[current] = draft.value

  $('#counter').textContent = draft.value.length > 3500 ? draft.value.length + ' / 4000' : ''
  $('#send').disabled =
    !draft.value.trim() || locked() || !!state.pending || !ready() || current === 'product'
  $('#send').title = state.pending ? '等待项目记忆整理完成' : '发送 (Enter)'
  $('#composer-state').innerHTML =
    state.issue && state.pending
      ? '<button type="button" id="check-pending">检查写入进度</button>'
      : state.pending || state.busy
        ? '<i class="loading"></i>正在整理项目记忆…'
        : icon('stack', 15) +
          (exampleOnly ? '<span>本地模拟</span>' : '<span>共享项目记忆</span>') +
          (state.space ? '<span class="active-model"> · ' + html(modelLabel()) + '</span>' : '')
  if ($('#check-pending')) $('#check-pending').onclick = () => refresh(true)
}
function userMessage(text, id, at) {
  return `<div class="ask" data-message="${html(id)}">
    <span class="ask-head"><time>${time(at)}</time>${team[current].name} · ${team[current].role}</span>
    <div>${html(text)}</div>${portrait(current)}</div>`
}
function assistantHeader(at) {
  return `<div class="answer-head"><span class="tool-emblem">${toolLogo(current)}</span><b>${activeTool()}</b><span class="sim">模拟</span><time>${time(at)}</time></div>`
}
function recallLabel(refs) {
  const speakers = contributors(refs.filter((r) => r.kind !== 'message' || r.member !== current))
  const ids = Object.keys(team).filter((id) => speakers.includes(id))
  const label = ids.length
    ? '来自' + ids.map((id) => team[id].name).join('、') + '的项目记忆'
    : '查看本轮项目记忆'
  return '<span class="faces">' + ids.map(portrait).join('') + '</span>' + label
}

function renderChat(scroll = true) {
  const messages = state.threads[current]
  if (current === 'product') {
    transcript.className = 'product'
    transcript.innerHTML = meetingForm()
    if (scroll) transcript.scrollTop = 0
    return
  }
  const oldScroll = transcript.scrollTop
  transcript.className = current
  transcript.innerHTML = messages
    .map((msg, i) => {
      if (msg.role === 'user') return userMessage(msg.text, msg.id, msg.at)
      return `<article class="answer" data-message="${html(msg.id)}">
      ${assistantHeader(msg.at)}
      <div class="answer-inner">
        <div class="text">${multiLine(msg.text)}</div>
        <div class="answer-actions">
          ${msg.refs?.length ? `<button class="recall" data-refs="${i}">${recallLabel(msg.refs)}${icon('right', 13)}</button>` : ''}

          <button class="icon-button copy" data-copy="${i}" title="复制回复" aria-label="复制回复">${icon('copy', 16)}</button>
        </div>
        ${!exampleOnly && !msg.refs?.length ? '<small class="no-hit">本轮未检索到相关项目记忆</small>' : ''}
        ${msg.warning ? '<small class="error">' + html(msg.warning) + '</small>' : ''}
      </div></article>`
    })
    .join('')
  if (pendingText)
    transcript.innerHTML +=
      userMessage(pendingText, 'pending', Date.now()) +
      `<article class="answer pending">${assistantHeader(Date.now())}<div class="answer-inner waiting"><i class="loading"></i>${state.space ? '正在检索项目记忆并生成回复…' : '正在处理本地示例…'}</div></article>`
  if (!messages.length && !pendingText) {
    const task = handoff[current]
    const title = current === 'dev' ? '第一次参加周会' : '提醒大家开周会'
    transcript.innerHTML = `<div class="welcome">${portrait(current)}
      <h3>${title}</h3>
      <p>${ready() ? (current === 'dev' ? '直接问自己的 AI，看看它知不知道周会安排。' : '不用重复时间和地点，让 AI 帮你起草一条群提醒。') : '等组织者确认安排后，就可以发出这条提问。'}</p>
      ${ready() ? '<small>点开回复下方的项目记忆，看看信息来自谁。</small>' : '<p class="question-preview">' + html(task.prompt) + '</p>'}
    </div>`
  }
  if (failed) transcript.innerHTML += '<div class="failed" role="alert">' + html(failed) + '</div>'
  if (scroll) scrollConversation()
  else transcript.scrollTop = oldScroll
}
function scrollConversation() {
  if (current === 'product') {
    transcript.scrollTop = 0
    return
  }
  const firstTurn = state.threads[current].length <= 2 && !pendingText && !failed
  transcript.scrollTop = firstTurn ? 0 : transcript.scrollHeight
}
function selectMember(id, focus = false) {
  if (sending || !compatible) {
    notify(compatible ? '请等本轮回复完成再切换。' : '请打开新版周会体验。')
    return
  }
  current = id
  failed = ''
  memberFilter = ''
  typeFilter = ''
  renderMembers()
  renderChat()
  renderFeed()
  saveExample()
  mobileView(false)
  if (focus) draft.focus()
}
function rowIcon(row) {
  return icon(
    {
      timeline: 'activity',
      decision: 'decision',
      experience: 'bulb',
      topic: 'layers',
      message: 'layers',
      episode: 'list',
    }[row.kind],
    17,
  )
}
function memoryTitle(r) {
  return kinds[r.kind]
}
function memoryText(r) {
  if (r.kind === 'topic') return r.text.replace(/\*\*/g, '').replace(/^当前做法\s*\n/, '')
  return r.text.replace(/^\[\d{4}-\d\d-\d\dT[^|\]]+\|\s*[\da-f-]{36}\s*\|\s*active\]\s*/i, '')
}
function rowHTML(r, idx) {
  return `<button data-row="${idx}" class="entry ${r.member || ''}">
    <span class="rail"><span class="entry-icon">${rowIcon(r)}</span></span>
    <span class="entry-info"><span class="entry-top"><span class="by">${sourceNames(r)}</span>
    <span class="kind">${html(memoryTitle(r))}</span>${r.status ? '<span class="submission">' + html(r.status) + '</span>' : ''}${r.history?.length ? '<span class="revised">已更新</span>' : ''}
    <time>${time(r.at)}</time></span>
    <span class="entry-text">${html(memoryText(r))}</span></span>
    ${icon('right', 16)}
    </button>`
}
function renderFlow(flash) {
  const latest = pendingText || current === 'product' ? null : state.threads[current].at(-1)
  const refs = latest?.refs || []
  const origins = contributors(refs).filter((id) => id !== current)
  const labels = {}
  if (ready()) labels.product = '已确认'
  if (latest && refs.length) labels[current] = '参考 ' + refs.length + ' 条'
  map(current, memberFilter, flash, origins, labels, !!state.pending)
  const flow = $('#flow')
  flow.hidden = false

  if (memberFilter) {
    flow.innerHTML = '仅查看' + team[memberFilter].name + '的贡献 ' + icon('close', 14)
    flow.onclick = resetFilters
    return
  }

  if (refs.length) {
    const names = Object.keys(team)
      .filter((id) => origins.includes(id))
      .map((id) => team[id].name)
      .join('、')
    flow.innerHTML =
      (names || '项目记忆') +
      icon('arrow', 16) +
      '<b>' +
      team[current].name +
      '</b><span>查看项目记忆</span>' +
      icon('right', 13)
    flow.onclick = () => openReferences(latest)
    return
  }
  flow.innerHTML =
    icon('book', 15) + (state.meeting ? '查看周会讨论记录' : '查看之前的 7 轮讨论') + icon('right', 14)
  flow.onclick = () => openReview()
}
function renderFeed(flash = false) {
  const rows = state.records
  $('#filter').hidden = !state.records.length
  const show = rows.filter(
    (r) =>
      (!memberFilter ||
        r.member === memberFilter ||
        r.sources?.some((s) => s.member === memberFilter)) &&
      (!typeFilter || r.kind === typeFilter),
  )
  $('#count').textContent = show.length
  $('#mobile-count').textContent = rows.length
  $('#filter').innerHTML =
    icon('filter', 15) +
    (memberFilter ? memberName(memberFilter) : kinds[typeFilter] || '全部类型') +
    icon('down', 13)
  $('#filter').classList.toggle('chosen', !!(typeFilter || memberFilter))
  const notices = []
  if (state.pending && !state.issue && state.preparation?.phase !== 'importing')
    notices.push('正在整理项目记忆…')
  if (state.issue && !emptyReceipt(state) && (!state.preparation || ready())) notices.push(state.issue)
  $('#feed-status').innerHTML = notices.length
    ? html(notices.join(' ')) + (state.space ? ' <button id="sync-now">刷新</button>' : '')
    : ''
  if ($('#sync-now')) $('#sync-now').onclick = () => refresh(true)
  const stream = $('#stream'),
    before = stream.scrollTop
  stream.innerHTML = show.length
    ? show.map((r, i) => rowHTML(r, i)).join('')
    : rows.length
      ? `<div class="no-data"><p>没有符合条件的记录</p><button id="all-rows">显示全部记录</button></div>`
      : ''
  if (!rows.length) {
    const p = state.preparation
    const finalizing =
      awaitingFinalReceipt() ||
      (p?.phase === 'importing' && state.pending && p.completed === p.total - 1)
    const title = !compatible
      ? '当前服务需要更新'
      : finalizing || p?.phase === 'waiting'
        ? '正在生成项目记忆'
        : p?.phase === 'importing'
          ? '正在提交周会安排'
          : p?.phase === 'failed' || p?.phase === 'paused'
            ? '提交还没完成'
            : ready()
              ? '暂无项目记忆'
              : '同事的 AI 会记住吗？'
    const hint = !compatible
      ? '请先打开新版服务。'
      : finalizing
        ? '全部对话已提交，正在等待 MemOS 返回项目记忆。'
        : !p
          ? '换成新同事，问问「周会在哪儿开？要带什么？」'
          : p.phase === 'importing'
            ? '已处理 ' + p.completed + ' / ' + p.total + ' 轮'
            : state.issue || '生成后会显示在这里。'
    stream.innerHTML = `<div class="no-data case-empty">${icon('layers', 24)}<p>${title}</p><span>${html(hint)}</span></div>`
  }
  for (const el of stream.querySelectorAll('.entry'))
    el.onclick = () => openRecord(show[Number(el.dataset.row)])
  if ($('#all-rows')) $('#all-rows').onclick = resetFilters
  stream.scrollTop = flash ? 0 : before
  if (flash) stream.firstElementChild?.classList.add('fresh')
  renderFlow(flash)
}
function resetFilters() {
  memberFilter = ''
  typeFilter = ''
  renderFeed()
}
function renderAll() {
  renderHead()
  renderMembers()
  renderChat()
  renderFeed()
}
function openModal(title, body, cls = '') {
  anchorMessage = document.activeElement
  dialog.className = cls
  dialog.innerHTML = `<div class="modal-top"><h2 id="dialog-title">${title}</h2>
  <button class="icon-button" aria-label="关闭" data-dismiss>${icon('close', 20)}</button></div><div class="modal-body">${body}</div>`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
function closeModal() {
  dialog.close()
}
dialog.addEventListener('close', () => {
  dialog.replaceChildren()
  anchorMessage?.focus?.({ preventScroll: true })
})
dialog.onclick = (e) => {
  if (dialog.dataset.loading) return
  if (e.target.closest('[data-dismiss]')) closeModal()
  if (e.target === dialog && !dialog.dataset.loading) {
    const b = dialog.getBoundingClientRect()
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
      closeModal()
  }
}
async function copyToClipboard(s, btn) {
  try {
    await navigator.clipboard.writeText(s)
    notify('已复制')
    if (btn) {
      const original = btn.innerHTML
      btn.innerHTML = icon('check', 16)
      setTimeout(() => (btn.innerHTML = original), 1100)
    }
  } catch {
    notify('浏览器无法复制，请选中文字后复制。')
  }
}
function openRecord(record, back) {
  const r = record
  const history = (r.history || [])
    .map(
      (h) =>
        `<div class="block"><time>${stamp(h.at)}</time><p>${html(h.text)}</p>${h.reason ? '<small>' + html(h.reason) + '</small>' : ''}</div>`,
    )
    .join('')
  const source = (r.sources || [])
    .map(
      (s, i) => `<div class="block">
    <b class="author">${portrait(s.member)}${html(memberName(s.member))}${s.member ? toolLogo(s.member) + team[s.member].tool : ''}</b>
    ${s.quote ? '<p>' + html(s.quote) + '</p>' : ''}
    ${s.conversation ? '<small>会话 ID　' + html(s.conversation) + '</small>' : ''}
    ${s.member ? `<button class="text-btn" data-source="${i}">切换到${team[s.member].name}的会话 ${icon('arrow', 15)}</button>` : ''}
    </div>`,
    )
    .join('')
  openModal(
    (back
      ? '<button id="back-ref" class="icon-button" aria-label="返回记忆列表">' +
        icon('arrowleft') +
        '</button>'
      : '') + (r.status ? '提交详情' : '记忆详情'),
    `<div class="meta ${r.member || ''}">${rowIcon(r)}${html(memoryTitle(r))} ${html(r.status)} <time>${stamp(r.at)}</time></div>
     ${r.topic ? '<small>' + html(r.topic) + '</small>' : ''}
     ${r.kind === 'topic' ? '<div class="text topic-body">' + multiLine(r.text) + '</div>' : '<p class="lead">' + html(memoryText(r)) + '</p>'}
     ${r.summary ? '<h4>主题摘要</h4><p>' + html(r.summary) + '</p>' : ''}
     ${r.conflicts?.length ? '<h4>待确认的不同结论</h4><p>' + r.conflicts.map(html).join('<br>') + '</p>' : ''}
     ${source ? '<h4>来源会话</h4>' + source : '<small>未返回来源会话。</small>'}
     ${history ? '<h4>历史版本</h4>' + history : ''}`,
  )
  if (back) $('#back-ref').onclick = back
  dialog.querySelectorAll('[data-source]').forEach(
    (btn) =>
      (btn.onclick = () => {
        const src = r.sources[Number(btn.dataset.source)]
        if (src.member === 'product') {
          openReview(src.message)
          return
        }
        closeModal()
        selectMember(src.member)
        const found = [...transcript.querySelectorAll('[data-message]')].find(
          (m) => m.dataset.message === src.message,
        )
        if (found) {
          found.scrollIntoView({ block: 'center' })
          found.classList.add('highlight')
        }
      }),
  )
}

function openReferences(msg) {
  const rows = msg.refs
  const own = [],
    shared = []
  rows.forEach((r, i) => {
    const list = r.kind === 'message' && r.member === current ? own : shared
    list.push(rowHTML(r, i))
  })
  const history = own.length
    ? `<details class="own-history" ${shared.length ? '' : 'open'}><summary>${team[current].name} 自己的会话</summary>${own.join('')}</details>`
    : ''
  openModal(
    '本轮项目记忆',
    `<p class="sub">${team[current].name} 使用 ${activeTool()} 时，从共享空间找到了这些信息。点击查看来源。</p>${shared.join('')}${history}`,
  )
  for (const button of dialog.querySelectorAll('[data-row]')) {
    button.onclick = () => openRecord(rows[button.dataset.row], () => openReferences(msg))
  }
}
transcript.onclick = (e) => {
  const b = e.target.closest('button')
  if (!b) return
  if ('review' in b.dataset) {
    openReview(undefined, b.dataset.review)
    return
  }
  const thread = state.threads[current]
  if ('refs' in b.dataset) openReferences(thread[b.dataset.refs])
  if ('copy' in b.dataset) copyToClipboard(thread[b.dataset.copy].text.replaceAll('**', ''), b)
}

function useSession(next, member = 'product') {
  clearTimeout(pendingTimer)
  attempts = 0
  state = next
  if (state.meeting) selected = { ...state.meeting }
  receiptChecks = 0
  drafts = {}
  memberFilter = ''
  typeFilter = ''
  pendingText = ''
  failed = ''
  current = member
  renderAll()
  saveExample()
  mobileView(false)
  schedule()
}
function openGuide() {
  openModal(
    '一个人，换三个身份',
    `
      <p class="sub">你定下的周会安排，换个同事、换个 AI，还能查到吗？</p>
      ${Object.entries(handoff)
        .map(
          ([id, task]) =>
            `<button class="guide-step" data-id="${id}">${portrait(id)}<span><b>${memberName(id)} · ${team[id].tool}</b><small>${task.label}</small></span>${icon('arrow', 16)}</button>`,
        )
        .join('')}
      <p class="tip">${exampleOnly ? '本地示例使用预设规则，不调用 API。' : '组织者前 7 轮讨论是示例，最后一轮由你的选择生成。确认后逐轮提交给 MemOS。新同事和部门助理各有独立会话，点击发送后才调用配置的模型。工具名称用于模拟工作场景。'}</p>
      ${state.space ? '<div class="actions"><button id="guide-reset" class="secondary">重新体验</button></div>' : ''}`,
  )
  if ($('#guide-reset')) $('#guide-reset').onclick = reset
  for (const b of dialog.querySelectorAll('[data-id]'))
    b.onclick = () => {
      closeModal()
      selectMember(b.dataset.id)
    }
}
function reset() {
  if (sending || waitingForConnection) return
  if (state.busy || state.pending || refreshing) {
    const message = '项目记忆还在整理，请完成后再重新体验。'
    if (dialog.open) closeModal()
    notify(message)
    return
  }
  const space = state.space
  const revision = state.revision
  // An older server can still be serving updated static files to live sessions.
  if (space && !Number.isInteger(revision)) {
    openModal(
      '当前服务需要更新',
      '<p class="sub">当前连接仍在使用旧版服务，无法清空这个 Space。已有记忆和对话都保留在原处。</p><div class="actions"><button class="secondary" data-dismiss>关闭</button></div>',
    )
    return
  }
  openModal(
    '清空并重新体验？',
    `${
      space
        ? '<p class="sub">将清空以下 Space 的全部项目记忆，并清除三位成员在 Demo 中的对话和草稿。此操作无法撤销。</p>' +
          '<div class="block"><b>' +
          html(space.name) +
          '</b><p class="mono">' +
          html(space.id) +
          '</p></div>' +
          '<p class="sub">保留当前 Space 和 API 配置，回到组织者的页面重新选择周会安排。</p>'
        : '<p class="sub">清空本页的示例记忆、对话和草稿，重新选择周会安排。云端数据不受影响。</p>'
    }
    <div id="reset-error" class="error" role="alert"></div>
    <div class="actions"><button class="secondary" data-dismiss>取消</button><button class="primary" id="restart">清空并重新体验</button></div>`,
  )
  const button = $('#restart')
  button.onclick = async () => {
    if (button.disabled || locked() || refreshing || state.pending || dialog.dataset.loading) return
    dialog.dataset.loading = 'true'
    dialog.querySelectorAll('button').forEach((el) => (el.disabled = true))
    button.textContent = '正在清空…'
    try {
      const next = space ? await api('reset', { space: space.id, revision, confirm: true }) : blank()
      if (space && (next.space?.id !== space.id || next.revision !== revision + 1))
        throw new Error('清空结果未确认，请刷新页面核对。')
      closeModal()
      toggleFilters(false)
      selected = { ...choices }
      useSession(next)
      $('#suggestions').scrollLeft = 0
      $('#stream').scrollTop = 0
      notify('已清空，请重新选择周会安排。')
    } catch (error) {
      $('#reset-error').textContent = error.message
    } finally {
      delete dialog.dataset.loading
      dialog.querySelectorAll('button').forEach((el) => (el.disabled = false))
      button.textContent = '清空并重新体验'
    }
  }
}
function connectModal(changeModel = false) {
  if (exampleOnly) {
    location.assign('/')
    return
  }
  if (locked() || refreshing) return
  if (!compatible) return
  if (state.space && !changeModel) return spaceModal()
  const live = !!state.space
  const useLocal = !live && localConfig
  const label = live ? '保存模型配置' : '连接并创建 Space'
  const keyInput = (field, placeholder) =>
    `<input type="password" id="${field}" required placeholder="${placeholder}" maxlength="2048" autocomplete="off" spellcheck="false" autocapitalize="off">`
  openModal(
    live ? '修改大模型' : '配置 API',
    useLocal
      ? `<form id="connect-form">
      <p class="sub">从本机 .env.local 读取 MemOS 和大模型配置，在 ${html(cloudOrigin)} 创建一个新 Space。</p>
      <p class="tip">密钥仅由本机服务读取。断开后，配置文件仍留在本机。</p>
      <div id="connection-error" class="error" role="alert"></div>
      <div class="actions"><button type="button" class="secondary" data-dismiss>取消</button><button type="submit" class="primary">${label}</button></div>
    </form>`
      : `<form id="connect-form" autocomplete="off">
       ${
         live
           ? '<p class="sub">保留当前 Space 和三位成员的会话。下次发送消息时使用新模型。</p>'
           : `<div class="field"><label for="api-key">MemOS API Key</label>${keyInput('api-key', '粘贴 MemOS API Key')}
          <small>在 ${html(cloudOrigin)} 自动创建一个共享 Space。</small></div>`
       }
       <div class="provider-head">大模型服务<span>OpenAI 兼容 · Chat Completions</span></div>
       <div class="field"><label for="model-base">API 地址 <span>Base URL</span></label>
         <input type="url" id="model-base" required maxlength="500" inputmode="url" spellcheck="false" placeholder="https://api.example.com/v1" value="${html(state.model?.base)}">
       </div>
       <div class="field"><label for="model-name">模型名称</label>
         <input id="model-name" required maxlength="180" spellcheck="false" placeholder="服务商提供的模型 ID" value="${html(state.model?.name)}">
       </div>
       <div class="field"><label for="model-key">大模型 API Key</label>${keyInput('model-key', '粘贴大模型服务商的 API Key')}</div>
       <div class="error" role="alert" id="connection-error"></div>
       <p class="privacy">${icon('shield', 16)}<span>两个 Key 仅保存在本机服务内存中，分别用于对应的服务。三位成员共用此模型，当前会话和召回的项目记忆将发送至<span id="recipient">你填写的模型服务</span>。${live ? '' : '连接只创建空间，确认周会安排后才会写入。'}</span></p>
       <div class="actions"><button type="button" class="secondary" data-dismiss>取消</button><button class="primary" type="submit">${label} ${icon('arrow', 16)}</button></div>
    </form>`,
    'settings',
  )
  const form = $('#connect-form'),
    base = $('#model-base'),
    send = form.querySelector('.primary')
  const destination = () => {
    let host = ''
    try {
      const url = new URL(base.value)
      if (url.protocol === 'https:') host = url.host
    } catch {}
    $('#recipient').textContent = host ? ' ' + host : '你填写的模型服务'
  }
  if (!useLocal) {
    base.oninput = destination
    destination()
    if (live) base.focus()
    else $('#api-key').focus()
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (send.disabled || locked() || refreshing) return
    const model = useLocal
      ? undefined
      : {
          base: base.value.trim(),
          name: $('#model-name').value.trim(),
          key: $('#model-key').value.trim(),
        }
    const params = useLocal
      ? { useLocal: true }
      : live
        ? { space: state.space.id, model }
        : { key: $('#api-key').value.trim(), model }
    $('#connection-error').textContent = ''
    send.textContent = live ? '正在保存…' : '正在创建 Space…'
    waitingForConnection = true
    clearTimeout(pendingTimer)
    dialog.querySelectorAll('input,button').forEach((el) => (el.disabled = true))
    dialog.dataset.loading = 'true'
    try {
      const next = await api(live ? 'model' : 'connect', params)
      form.reset()
      closeModal()
      if (live) {
        state = next
        renderHead()
        notify('模型配置已更新，仍在使用同一个 Space。')
      } else {
        useSession(next)
        notify('已连接。确认周会安排后即可生成项目记忆。')
      }
    } catch (err) {
      $('#connection-error').textContent = err.message
      send.textContent = label
    } finally {
      waitingForConnection = false
      delete dialog.dataset.loading
      dialog.querySelectorAll('input,button').forEach((el) => (el.disabled = false))
      renderHead()
      updateHandoff()
      updateComposer()
      schedule()
    }
  }
}
dialog.addEventListener('cancel', (e) => {
  if (dialog.dataset.loading) e.preventDefault()
})
function spaceModal() {
  if (!state.space) return openGuide()
  openModal(
    '连接设置',
    `<div class="block"><b>MemOS · ${html(state.space.name)}</b>
       <p class="mono">${html(state.space.id)}</p><button class="text-btn" id="space-id">${icon('copy', 14)} 复制 Space ID</button></div>
     <div class="block"><b>大模型 · ${html(state.model.name)}</b><p class="mono">${html(state.model.base)}</p>
       <button class="text-btn" id="model-edit">修改大模型 ${icon('arrow', 14)}</button></div>
     <p class="sub">三位成员共用这一份项目记忆。闲置 2 小时后自动断开。断开后会清除服务内存中的密钥和对话视图，保留云端数据。${localConfig ? '本机配置文件会保留。' : ''}重新连接将创建新的 Space。</p>
     <div class="actions"><button class="secondary" id="disconnect">断开连接</button><button class="primary" data-dismiss>完成</button></div>`,
  )
  $('#space-id').onclick = () => copyToClipboard(state.space.id)
  $('#model-edit').onclick = () => connectModal(true)
  $('#disconnect').onclick = async () => {
    if (sending || refreshing) return
    try {
      await api('disconnect', { space: state.space.id })
      closeModal()
      readExample()
      useSession(state, current)
      notify('已断开，云端数据已保留。')
    } catch (e) {
      dialog.querySelector('.sub').textContent = e.message
    }
  }
}
function schedule() {
  clearTimeout(pendingTimer)
  if (!state.space) return
  // Continue only the final in-flight receipt. Never repeat a missing or failed write.
  if (awaitingFinalReceipt()) {
    pendingTimer = setTimeout(() => {
      if (!awaitingFinalReceipt()) return
      receiptChecks++
      beginReview(true)
    }, 900)
    return
  }
  if (state.issue || state.preparation?.phase === 'paused') return
  if (state.busy && state.preparation?.phase === 'importing') {
    pendingTimer = setTimeout(() => refresh(false), 1200)
    return
  }
  if ((!state.pending && !state.busy && state.preparation?.phase !== 'waiting') || attempts >= 18) return
  pendingTimer = setTimeout(() => refresh(false), Math.min(7000, 1600 + attempts * 600))
}
async function refresh(manual = false) {
  if (!state.space || sending || refreshing) return
  if (state.preparation?.phase === 'paused') {
    notify('请在周会安排下方继续检查进度。')
    return
  }
  clearTimeout(pendingTimer)
  if (manual) attempts = 0
  refreshing = true
  $('#refresh').classList.add('spin')
  const prev = state
  try {
    attempts++
    if (state.busy) {
      const result = await api('state')
      if (!result.connection || result.connection.space.id !== state.space.id)
        throw new Error('当前连接已变更，请刷新页面。')
      state = result.connection
      renderChat()
    } else state = await api('refresh', { space: state.space.id })
    if (state.preparation?.phase === 'importing') attempts = 0
    else if ((state.pending || state.preparation?.phase === 'waiting') && attempts >= 18)
      state.issue = '整理需要一些时间，可稍后检查进度。'
    if (manual && !state.issue) notify(state.pending ? '仍在整理中' : '已刷新项目记忆')
  } catch (e) {
    state.issue = e.message
  } finally {
    refreshing = false
    $('#refresh').classList.remove('spin')
    if (!exampleOnly && prev.preparation?.phase !== state.preparation?.phase) {
      renderHead()
      renderMembers()
      renderChat()
      if (ready()) notify('项目记忆已生成。换成新同事或部门助理试一试。')
    } else if (!exampleOnly && !ready()) updateHandoff()
    renderFeed(!!prev.pending && !state.pending && !state.issue)
    updateComposer()
    if (
      state.issue &&
      !awaitingFinalReceipt() &&
      !emptyReceipt(state) &&
      document.querySelector('#to-memory').offsetWidth
    )
      notify(state.issue)
    schedule()
  }
}
async function submit(e) {
  e.preventDefault()
  const text = draft.value.trim()
  if (!text || locked() || state.pending || !ready() || current === 'product') return
  if (refreshing) {
    notify('正在刷新，请稍后发送。')
    return
  }
  sending = true
  failed = ''
  pendingText = text
  $('#suggestions').hidden = true
  draft.value = ''
  updateComposer()
  renderChat()
  renderFeed()
  try {
    if (state.space) {
      state = await api('turn', {
        space: state.space.id,
        revision: state.revision,
        text,
        member: current,
      })
      attempts = 0
      schedule()
    } else if (exampleOnly) {
      await pause(matchMedia('(prefers-reduced-motion: reduce)').matches ? 45 : 540)
      sampleTurn(state, current, text)
      saveExample()
    }
    memberFilter = ''
    typeFilter = ''
  } catch (err) {
    failed = err.message
    if (!draft.value) draft.value = text
  } finally {
    pendingText = ''
    sending = false
    renderSuggestions()
    updateComposer()
    renderChat()
    renderFeed(!failed)
    if (matchMedia('(pointer:fine)').matches) draft.focus()
  }
}
function toggleFilters(open) {
  const options = $('#options')
  $('#filter').setAttribute('aria-expanded', open)
  options.hidden = !open
  if (!open) return
  const available = Object.keys(kinds).filter(
    (k) => ['decision', 'experience', 'timeline'].includes(k) || state.records.some((r) => r.kind === k),
  )
  options.innerHTML = [['', '全部类型'], ...available.map((k) => [k, kinds[k]])]
    .map(
      ([id, title]) =>
        `<button data-type="${id}">${title}${!memberFilter && typeFilter === id ? icon('check', 15) : ''}</button>`,
    )
    .join('')
  options.querySelectorAll('button').forEach(
    (el) =>
      (el.onclick = () => {
        typeFilter = el.dataset.type
        memberFilter = ''
        toggleFilters(false)
        renderFeed()
      }),
  )
}
function expand(full) {
  document.body.classList.toggle('expanded', full)
  $('#expand').innerHTML = icon(full ? 'close' : 'expand')
  $('#expand').title = full ? '关闭大图' : '放大记忆图'
  $('#expand').setAttribute('aria-label', $('#expand').title)
  $('.chat').inert = full
  $('.top').inert = full
  $('.project').inert = full
  $('.switcher').inert = full
  if (full) $('#expand').focus()
}
function mobileView(mem) {
  document.body.classList.toggle('mem-view', mem)
  $('#to-memory').setAttribute('aria-pressed', mem)
  $('#to-chat').setAttribute('aria-pressed', !mem)
  if (!mem) scrollConversation()
}
$('#filter').onclick = () => toggleFilters($('#options').hidden)
document.addEventListener('click', (e) => {
  if (!e.composedPath().includes($('.filters'))) toggleFilters(false)
  if (
    document.body.classList.contains('expanded') &&
    !e.composedPath().includes($('#memory')) &&
    !e.composedPath().includes(dialog) &&
    !dialog.open
  )
    expand(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !dialog.open) {
    toggleFilters(false)
    expand(false)
  }
})
draft.oninput = updateComposer
draft.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    $('#composer').requestSubmit()
  }
}
$('#composer').onsubmit = submit
$('#refresh').onclick = () => refresh(true)
$('#help').onclick = openGuide
$('#space-info').onclick = spaceModal
$('#core').onclick = spaceModal
$('#to-chat').onclick = () => mobileView(false)
$('#to-memory').onclick = () => mobileView(true)
$('#mode').onclick = spaceModal
$('#connection').onclick = () => connectModal()
$('#reset').onclick = reset
$('#expand').onclick = () => expand(!document.body.classList.contains('expanded'))
async function init() {
  readExample()
  if (exampleOnly) {
    waitingForConnection = false
    renderAll()
    return
  }
  renderAll()
  try {
    const data = await api('state')
    cloudOrigin = data.origin
    localConfig = data.localConfig === true
    compatible = data.scenario === 'weekly'
    if (!compatible) {
      renderAll()
      return
    }

    if (data.connection) {
      const member = Object.keys(team).sort(
        (a, b) =>
          (data.connection.threads[b].at(-1)?.at || 0) - (data.connection.threads[a].at(-1)?.at || 0),
      )[0]
      useSession(data.connection, member)
    }
  } catch (e) {
    notify(e.message)
  } finally {
    waitingForConnection = false
    renderHead()
    updateHandoff()
    updateComposer()
  }
}
init()
