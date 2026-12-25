import { icon, portrait, toolLogo } from './art.js'
import { startMap } from './memory-map.js'
import { team } from './team.js'
import {
  steps,
  memoryCards,
  emptyReceipt,
  facts,
  orbitEvidence,
  operatorPrompt,
  feedContent,
  kinds,
  blank,
  sampleTurn,
  shortcuts,
} from './sample.js'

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
const sampleKey = exampleOnly ? 'orbit-sandbox-v1' : 'orbit-team-v1'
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
  pendingText = '',
  failed = ''
let drafts = {},
  anchorMessage = null

function activeStep() {
  return steps.find((step) => step.member === current)
}
function promptFor(member) {
  return member === 'ops' ? operatorPrompt(state) : steps.find((step) => step.member === member).text
}

function readExample() {
  try {
    const cached = JSON.parse(sessionStorage.getItem(sampleKey))
    if (cached?.state.threads && team[cached.member]) {
      state = cached.state
      current = cached.member
      return
    }
  } catch {}
  state = blank()
  current = 'product'
}
function saveExample() {
  if (!state.space)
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
  const online = !!state.space
  $('#project-title').textContent = online ? '我的项目空间' : 'Orbit 团队内测'
  $('#mode').classList.toggle('online', online)
  $('#mode-label').textContent = online ? '已连接' : '示例数据'
  $('#connection').innerHTML = online
    ? icon('tune', 16) + '连接设置'
    : '配置 API' + icon('arrowUpRight', 16)
  if (exampleOnly) $('#connection').textContent = '返回主页面'
  $('#connection').disabled = waitingForConnection
  $('#reset').disabled = waitingForConnection
  $('#space-label').textContent = online ? state.space.name : '共享 Space'
  $('#refresh').hidden = !online
}
function renderMembers() {
  for (const button of document.querySelectorAll('.member')) {
    button.setAttribute('aria-pressed', button.dataset.member === current)
  }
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
function switchForTask(id) {
  if (sending) return
  selectMember(id)
  if (!draft.value) fillPrompt(promptFor(id))
}
function renderSuggestions() {
  const box = $('#suggestions')
  const step = activeStep()
  const fresh = !state.threads[current].length
  box.hidden = !!pendingText
  if (fresh && step.options) {
    box.innerHTML = step.options
      .map(
        (n) =>
          `<button type="button" data-value="${n}" aria-pressed="false">${n}${current === 'product' ? ' 人一队' : ' 个账号'}</button>`,
      )
      .join('')
    for (const button of box.children)
      button.onclick = () => {
        const value = button.dataset.value
        const pattern =
          current === 'product' ? /(每队(?:固定|为)?\s*)\d+(?=\s*人)/ : /(\d+)(?=\s*个内测账号)/
        if (draft.value && !pattern.test(draft.value) && draft.value !== step.text) {
          notify('你已经改过草稿，可以直接在草稿中修改人数或账号数。')
          draft.focus()
          return
        }
        const input = draft.value || step.text
        fillPrompt(input.replace(pattern, current === 'product' ? (_, prefix) => prefix + value : value))
      }
    return
  }
  const items = shortcuts(current, state.records, !!state.space, operatorPrompt(state))
  if (fresh && current === 'ops') items.splice(1)
  const next = nextPerspective()
  if (next) items.splice(1)
  box.innerHTML =
    next +
    items
      .map(
        ([ic, title, input], i) =>
          `<button type="button" data-index="${i}" title="${html(input)}">${icon(ic, 15)}${html(title)}</button>`,
      )
      .join('')
  for (const el of box.children)
    el.onclick = () => {
      if (el.dataset.next) switchForTask(el.dataset.next)
      else fillPrompt(items[el.dataset.index][2])
    }
}
function updateComposer() {
  draft.style.height = 'auto'
  draft.style.height = Math.min(112, draft.scrollHeight) + 'px'
  drafts[current] = draft.value
  for (const option of $('#suggestions').querySelectorAll('[data-value]')) {
    option.setAttribute(
      'aria-pressed',
      String(facts(draft.value)[current === 'product' ? 'team' : 'capacity']) === option.dataset.value,
    )
  }
  $('#counter').textContent = draft.value.length > 3500 ? draft.value.length + ' / 4000' : ''
  $('#send').disabled = !draft.value.trim() || locked() || !!state.pending
  $('#send').title = state.pending ? '等待项目记忆整理完成' : '发送 (Enter)'
  $('#composer-state').innerHTML =
    state.issue && state.pending
      ? '<button type="button" id="check-pending">检查写入进度</button>'
      : state.pending || state.busy
        ? '<i class="loading"></i>正在整理项目记忆…'
        : icon('stack', 15) +
          '<span>共享项目记忆</span>' +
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
function nextPerspective() {
  const thread = state.threads[current]
  if (!thread.length || pendingText || failed || thread.at(-1).warning || current === 'ops') return ''
  const id = current === 'product' ? 'dev' : 'ops'
  const task = id === 'dev' ? '确认账号容量' : '写招募公告'
  return `<button type="button" class="continue" data-next="${id}">切换到${team[id].name} · ${task} ${icon('arrow', 15)}</button>`
}
function renderChat(scroll = true) {
  const messages = state.threads[current]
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
          ${msg.saved?.length ? `<button class="recall" data-saved="${i}">${icon('check', 15)}写入 ${msg.saved.length} 条项目记忆${icon('right', 13)}</button>` : ''}
          <button class="icon-button copy" data-copy="${i}" title="复制回复" aria-label="复制回复">${icon('copy', 16)}</button>
        </div>
        ${msg.warning ? '<small class="error">' + html(msg.warning) + '</small>' : ''}
      </div></article>`
    })
    .join('')
  if (pendingText)
    transcript.innerHTML +=
      userMessage(pendingText, 'pending', Date.now()) +
      `<article class="answer pending">${assistantHeader(Date.now())}<div class="answer-inner waiting"><i class="loading"></i>${state.space ? '正在检索项目记忆并生成回复…' : '正在处理本地示例…'}</div></article>`
  if (!messages.length && !pendingText) {
    const step = activeStep()
    const index = steps.indexOf(step) + 1
    transcript.innerHTML = `<div class="welcome">${portrait(current)}
      <span class="step-index">${index} / ${steps.length} · ${step.label}</span>
      <h3>你是${team[current].role} · ${team[current].name}</h3>
      <p>${step.hint}</p>
      <small>${current === 'ops' ? '发送后，点开回复下方的项目记忆查看来源。' : '修改或直接发送下方的草稿，再切换身份。'}</small>
    </div>`
  }
  if (failed) transcript.innerHTML += '<div class="failed" role="alert">' + html(failed) + '</div>'
  if (scroll) scrollConversation()
  else transcript.scrollTop = oldScroll
}
function scrollConversation() {
  const firstTurn = state.threads[current].length <= 2 && !pendingText && !failed
  transcript.scrollTop = firstTurn ? 0 : transcript.scrollHeight
}
function selectMember(id, focus = false) {
  if (sending) {
    notify('请等本轮回复完成再切换。')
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
  if (r.kind !== 'message') return kinds[r.kind]
  if (r.member === 'product' && /每队/.test(r.text)) return '组队规则'
  if (r.member === 'dev' && /账号/.test(r.text)) return '账号容量'
  return kinds[r.kind]
}
function memoryText(r) {
  if (r.kind !== 'message') return r.text
  return (
    r.text
      .replace(
        /^Orbit 极光内测(?:招募公告的报名规则已定。|招募公告的账号容量已复核。|按团队报名，|压测完成，)/,
        '',
      )
      .replace(/仅适用于极光批次，请简短确认。$|仅确认本批账号数，不计算队数。$/, '')
      .trim() || r.text
  )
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
function renderFlow(flash, rows) {
  const latest = pendingText ? null : state.threads[current].at(-1)
  const refs = latest?.refs || []
  const origins = contributors(refs).filter((id) => id !== current)
  const labels = {}
  let outdated = false
  // A past reply only gets the facts from its own search, even after edits.
  if (!memberFilter && current === 'ops' && latest && state.space) {
    const question = state.threads.ops.at(-2)?.text || ''
    const batches = ['极光', '星桥'].filter(
      (batch) => question.includes(batch) || latest.text.includes(batch),
    )
    if (batches.length === 1) Object.assign(labels, orbitEvidence(latest, batches[0]).labels)
  } else if (!memberFilter) {
    const records = current === 'ops' && latest ? refs : rows
    const slots = Object.fromEntries(records.filter((r) => r.slot).map((r) => [r.slot, r]))
    if (slots.team?.member === 'product') labels.product = '每队 ' + slots.team.value + ' 人'
    if (slots.capacity?.member === 'dev') labels.dev = slots.capacity.value + ' 个账号'
    if (state.space) {
      Object.assign(labels, orbitEvidence({ refs: records }, '极光').labels)
    } else if (current === 'ops' && latest && labels.product && labels.dev) {
      const teams = latest.text.match(/(\d+) 支(?:完整)?团队/)
      if (teams) labels.ops = teams[1] + ' 支团队'
      outdated = refs.some(
        (r) => r.slot && state.records.some((now) => now.slot === r.slot && now.value !== r.value),
      )
    }
  }
  map(current, memberFilter, flash, origins, labels, !!latest?.saved?.length || !!state.pending)
  const flow = $('#flow')
  flow.hidden = false
  flow.classList.toggle('outdated', outdated)
  if (memberFilter) {
    flow.innerHTML = '仅查看' + team[memberFilter].name + '的贡献 ' + icon('close', 14)
    flow.onclick = resetFilters
    return
  }
  if (outdated) {
    flow.innerHTML =
      icon('refresh', 14) + '上次回复引用的记忆已更新<span>重新起草公告</span>' + icon('arrow', 14)
    flow.onclick = () => {
      if (document.body.classList.contains('expanded')) expand(false)
      mobileView(false)
      if (!draft.value) fillPrompt(shortcuts(current, state.records, false)[0][2])
      else draft.focus()
    }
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
  if (latest?.saved?.length) {
    flow.innerHTML =
      team[current].name +
      icon('arrow', 16) +
      '<b>项目记忆</b><span>本轮写入 ' +
      latest.saved.length +
      ' 条</span>' +
      icon('right', 13)
    flow.onclick = () => openSaved(latest)
    return
  }
  flow.innerHTML = icon('network', 15) + ' 三位成员共享此空间'
  flow.onclick = spaceModal
}
function renderFeed(flash = false) {
  const rows = feedContent(state, current)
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
  if (state.pending && !state.issue) notices.push('正在整理项目记忆…')
  if (state.issue && !emptyReceipt(state)) notices.push(state.issue)
  $('#feed-status').innerHTML = notices.length
    ? html(notices.join(' ')) + (state.space ? ' <button id="sync-now">刷新</button>' : '')
    : ''
  if ($('#sync-now')) $('#sync-now').onclick = () => refresh(true)
  const stream = $('#stream'),
    before = stream.scrollTop
  stream.innerHTML = show.length
    ? show.map((r, i) => rowHTML(r, i)).join('')
    : `<div class="no-data">${icon('layers', 24)}<p>${rows.length ? '没有符合条件的记录' : '暂无项目记忆'}</p>${rows.length ? '<button id="all-rows">显示全部记录</button>' : '<span>' + '从林夏的会话开始，发送第一条组队规则。' + '</span>'}</div>`
  for (const el of stream.querySelectorAll('.entry'))
    el.onclick = () => openRecord(show[Number(el.dataset.row)])
  if ($('#all-rows')) $('#all-rows').onclick = resetFilters
  stream.scrollTop = flash ? 0 : before
  if (flash) stream.firstElementChild?.classList.add('fresh')
  renderFlow(flash, rows)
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
     ${r.topic ? '<small>' + html(r.topic) + '</small>' : ''}<p class="lead">${html(memoryText(r))}</p>
     ${r.conflicts?.length ? '<h4>待确认的不同结论</h4><p>' + r.conflicts.map(html).join('<br>') + '</p>' : ''}
     ${source ? '<h4>来源会话</h4>' + source : '<small>未返回来源会话。</small>'}
     ${history ? '<h4>历史版本</h4>' + history : ''}`,
  )
  if (back) $('#back-ref').onclick = back
  dialog.querySelectorAll('[data-source]').forEach(
    (btn) =>
      (btn.onclick = () => {
        const src = r.sources[Number(btn.dataset.source)]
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
function openSaved(msg) {
  openModal('本轮写入的项目记忆', msg.saved.map((r, i) => rowHTML(r, i)).join(''))
  dialog
    .querySelectorAll('[data-row]')
    .forEach(
      (b) => (b.onclick = () => openRecord(msg.saved[Number(b.dataset.row)], () => openSaved(msg))),
    )
}
function openReferences(msg) {
  const rows = memoryCards(msg.refs, state.threads)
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
  const thread = state.threads[current]
  if ('saved' in b.dataset) openSaved(thread[b.dataset.saved])
  if ('refs' in b.dataset) openReferences(thread[b.dataset.refs])
  if ('copy' in b.dataset) copyToClipboard(thread[b.dataset.copy].text.replaceAll('**', ''), b)
}

function useSession(next, member = 'product') {
  clearTimeout(pendingTimer)
  attempts = 0
  state = next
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
  if (locked()) return
  openModal(
    '一个人体验三位同事的协作',
    `
  <p class="sub">一起完成 Orbit 内测招募。每个人都有自己的会话，共用一份项目记忆。</p>
  ${steps
    .map(
      ({ member: id, label }, index) => `<button class="guide-step" data-person="${id}">
    ${portrait(id)}<span><b>${index + 1}. ${memberName(id)} · ${team[id].tool}</b><small>${label}</small></span>
    ${id === current ? '当前身份' : icon('arrow', 16)}</button>`,
    )
    .join('')}
  <p class="tip">点击姓名只会切换身份。每次由你修改或确认草稿，再点击发送。${state.space ? '每次发送都会调用你配置的模型和 MemOS。' : '当前为本地示例，不调用 API。'}</p>
  <div class="actions"><button type="button" class="secondary" id="guide-reset">${icon('reset', 16)}重新体验</button></div>`,
  )
  $('#guide-reset').onclick = reset
  for (const button of dialog.querySelectorAll('[data-person]'))
    button.onclick = () => {
      closeModal()
      const id = button.dataset.person
      switchForTask(id)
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
          '<p class="sub">保留当前 Space 和 API 配置，从产品林夏的第一步开始。</p>'
        : '<p class="sub">清空本页的示例记忆、对话和草稿，从产品林夏的第一步开始。云端数据不受影响。</p>'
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
      useSession(next)
      $('#suggestions').scrollLeft = 0
      $('#stream').scrollTop = 0
      notify('已清空，从林夏开始重新体验。')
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
  if (state.space && !changeModel) return spaceModal()
  const live = !!state.space
  const label = live ? '保存模型配置' : '连接并创建 Space'
  const keyInput = (field, placeholder) =>
    `<input type="password" id="${field}" required placeholder="${placeholder}" maxlength="2048" autocomplete="off" spellcheck="false" autocapitalize="off">`
  openModal(
    live ? '修改大模型' : '配置 API',
    `<form id="connect-form" autocomplete="off">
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
       <p class="privacy">${icon('shield', 16)}<span>两个 Key 仅保存在本机服务内存中，分别用于对应的服务。三位成员共用此模型，当前会话和召回的项目记忆将发送至<span id="recipient">你填写的模型服务</span>。${live ? '' : '示例数据不会上传。'}</span></p>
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
  base.oninput = destination
  destination()
  if (live) base.focus()
  else $('#api-key').focus()
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (send.disabled || locked() || refreshing) return
    const model = {
      base: base.value.trim(),
      name: $('#model-name').value.trim(),
      key: $('#model-key').value.trim(),
    }
    const params = live ? { space: state.space.id, model } : { key: $('#api-key').value.trim(), model }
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
        notify('Space 已创建。先以林夏的身份确定组队规则。')
      }
    } catch (err) {
      $('#connection-error').textContent = err.message
      send.textContent = label
    } finally {
      waitingForConnection = false
      delete dialog.dataset.loading
      dialog.querySelectorAll('input,button').forEach((el) => (el.disabled = false))
      renderHead()
      updateComposer()
      schedule()
    }
  }
}
dialog.addEventListener('cancel', (e) => {
  if (dialog.dataset.loading) e.preventDefault()
})
function spaceModal() {
  if (!state.space) {
    openModal(
      '共享项目记忆',
      `<p class="lead">Orbit 团队内测</p>
       <p class="sub">林夏用 WorkBuddy 定规则，陈屿用 Claude Code 确认容量。切换到苏晴的视角，让 ChatGPT 根据他们的决定写一份公告。</p>
       <p class="tip">当前为模拟协作。示例只使用本页预设的规则，不调用模型。点击记忆图里的头像，可以只看这位成员贡献的记忆。</p>
       <div class="actions"><button id="more-guide" class="secondary">体验指南</button><button id="go-cloud" class="primary">${exampleOnly ? '返回主页面' : icon('key', 16) + '配置 API'}</button></div>`,
    )
    $('#more-guide').onclick = openGuide
    $('#go-cloud').onclick = () => connectModal()
    return
  }
  openModal(
    '连接设置',
    `<div class="block"><b>MemOS · ${html(state.space.name)}</b>
       <p class="mono">${html(state.space.id)}</p><button class="text-btn" id="space-id">${icon('copy', 14)} 复制 Space ID</button></div>
     <div class="block"><b>大模型 · ${html(state.model.name)}</b><p class="mono">${html(state.model.base)}</p>
       <button class="text-btn" id="model-edit">修改大模型 ${icon('arrow', 14)}</button></div>
     <p class="sub">三位成员共用这一份项目记忆。闲置 2 小时后自动断开。断开后会清除两把 Key 和对话视图，保留云端数据。重新连接将创建新的 Space。</p>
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
  if (!state.space || (!state.pending && !state.busy) || attempts >= 18 || state.issue) return
  pendingTimer = setTimeout(() => refresh(false), Math.min(7000, 1600 + attempts * 600))
}
async function refresh(manual = false) {
  if (!state.space || sending || refreshing) return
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
    if (state.pending && attempts >= 18) state.issue = '等待时间较长，请手动刷新。'
    if (manual && !state.issue) notify(state.pending ? '仍在整理中' : '已刷新项目记忆')
  } catch (e) {
    state.issue = e.message
  } finally {
    refreshing = false
    $('#refresh').classList.remove('spin')
    renderFeed(!!prev.pending && !state.pending && !state.issue)
    updateComposer()
    if (state.issue && !emptyReceipt(state) && document.querySelector('#to-memory').offsetWidth)
      notify(state.issue)
    schedule()
  }
}
async function submit(e) {
  e.preventDefault()
  const text = draft.value.trim()
  if (!text || locked() || state.pending) return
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
    } else {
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
    updateComposer()
  }
}
init()
