import http from 'node:http'
import { meetingHistory, validMeeting } from './public/review.js'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { CloudError, connect, memosClient, prepareReview, refresh, resetSpace, talk } from './cloud.mjs'
import { createModel, ModelError, ModelConfigError } from './model.mjs'

const mime = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  svg: 'image/svg+xml',
  png: 'image/png',
}
const files = new Set([
  'index.html',
  'app.js',
  'style.css',
  'art.js',
  'memory-map.js',
  'sample.js',
  'review.js',
  'memos.svg',
  'team.js',
  'product.svg',
  'dev.svg',
  'ops.svg',
  'workbuddy.png',
  'claude-code.svg',
  'chatgpt.svg',
])
const defaultBase = 'https://memos.memtensor.cn/api/openmem/v1'
const duration = 2 * 60 * 60 * 1000
function publicState(session) {
  if (!session) return null
  const { space, records, threads, pending, issue, busy, revision } = session
  return {
    space,
    records,
    threads,
    pending: !!pending,
    issue,
    busy,
    revision,
    preparation: session.preparation,
    meeting: session.meeting,
    model: session.model.info,
  }
}
async function jsonBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new CloudError('无效的请求类型。')
  const parts = []
  let length = 0
  for await (const part of req) {
    length += part.length
    if (length > 32768) throw new CloudError('输入过长，请缩短内容。')
    parts.push(part)
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString()) || {}
  } catch {
    throw new CloudError('请求格式无效。')
  }
}

export function createApp({ base = defaultBase, remote = fetch, modelRequest, localConfig } = {}) {
  const target = new URL(base)
  if (
    (target.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(target.hostname)) ||
    target.username ||
    target.password ||
    target.search ||
    target.hash
  )
    throw new Error('Invalid MemOS origin')
  const sessions = new Map()
  const timer = setInterval(() => {
    for (const [id, s] of sessions) if (Date.now() - s.last > duration && !s.busy) sessions.delete(id)
  }, 60000)
  timer.unref()
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
    )
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }
    const host = req.headers.host,
      port = server.address()?.port
    const cookie = 'pm_playground_' + port
    if (
      !['localhost:' + port, '127.0.0.1:' + port].includes(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      (req.method === 'POST' && req.headers.origin !== 'http://' + host)
    ) {
      return send(403, { error: '仅允许本机页面访问。' })
    }
    const path = req.url.split('?')[0]
    const file = path === '/' ? 'index.html' : path.slice(1)
    try {
      if (req.method === 'GET' && files.has(file)) {
        const data = await readFile(new URL('./public/' + file, import.meta.url))
        res.writeHead(200, { 'Content-Type': mime[file.split('.').pop()] + '; charset=utf-8' })
        res.end(data)
        return
      }
      const id = req.headers.cookie
        ?.split('; ')
        .find((v) => v.startsWith(cookie + '='))
        ?.split('=')[1]
      let s = sessions.get(id)
      if (s && Date.now() - s.last > duration && !s.busy) {
        sessions.delete(id)
        s = null
      }
      if (s) s.last = Date.now()
      if (path === '/api/state' && req.method === 'GET')
        return send(200, {
          connection: publicState(s),
          origin: target.origin,
          scenario: 'weekly',
          localConfig: !!localConfig,
        })
      if (req.method !== 'POST') return send(404, { error: '未找到该资源。' })
      const body = await jsonBody(req)
      // Another tab may have disconnected while this request was being read.
      if (s && sessions.get(id) !== s) return send(409, { error: '连接已变更，请刷新页面。' })
      const setCookie = (value) =>
        res.setHeader(
          'Set-Cookie',
          cookie + '=' + value + '; HttpOnly; SameSite=Strict; Path=/' + (value ? '' : '; Max-Age=0'),
        )
      if (path === '/api/connect') {
        if (s) return send(409, { error: '本浏览器已连接 Space，请刷新页面。' })
        // Use the complete trusted file configuration or the complete form.
        // A browser cannot override either destination when using a saved key.
        let config = body
        if (body.useLocal === true) {
          if (!localConfig) return send(400, { error: '本机配置仅在调试模式下可用。' })
          config = await localConfig()
          if (config.base !== base) throw new CloudError('MemOS 服务地址已修改，请重启调试服务。')
        }
        const key =
          typeof config.key === 'string' ? config.key.trim().replace(/^(?:Token|Bearer)\s+/i, '') : ''
        if (!/^[!-~]{8,1024}$/.test(key)) throw new CloudError('请检查 MemOS API Key 的格式。')
        // Reject missing/invalid model configuration before creating any cloud resource.
        const isMemoryKey = (candidate) => candidate === key
        const model = createModel(config.model, modelRequest, isMemoryKey)
        const session = await connect(memosClient(base.replace(/\/+$/, ''), key, remote), model)
        const handle = randomUUID()
        sessions.set(handle, { ...session, isMemoryKey, last: Date.now() })
        setCookie(handle)
        return send(200, publicState(session))
      }
      if (!s) return send(401, { error: '连接已失效，云端 Space 仍然保留。请刷新页面。' })
      if (s.busy || body.space !== s.space.id)
        return send(409, { error: '当前连接已变更或正在处理其他请求，请稍后刷新。' })
      if (path === '/api/reset' && (body.confirm !== true || body.revision !== s.revision))
        return send(409, { error: '请刷新页面，确认当前空间的最新内容后再清空。' })
      if (path === '/api/turn' && body.revision !== undefined && body.revision !== s.revision)
        return send(409, { error: '会话已变更，请刷新页面再发送。' })
      if (path === '/api/prepare') {
        const canStart =
          !s.preparation &&
          !s.pending &&
          !s.records.length &&
          Object.values(s.threads).every((chat) => !chat.length)
        if (
          body.confirm !== true ||
          body.revision !== s.revision ||
          (body.checkOnly && (!s.pending || s.preparation?.completed !== s.preparation?.total - 1)) ||
          (!canStart && s.preparation?.phase !== 'paused')
        )
          return send(409, { error: '当前空间状态已变更，请刷新后检查导入进度。' })
        if (canStart) {
          if (!validMeeting(body.meeting))
            return send(400, { error: '请选择周会时间、地点和会前准备。' })
          const { time, place, prep } = body.meeting
          s.meeting = { time, place, prep }
        }
        s.busy = true
        // A page reload can observe the same job through /api/state.
        void prepareReview(s, meetingHistory(s.meeting)).finally(() => {
          s.busy = false
          s.last = Date.now()
        })
        return send(202, publicState(s))
      }
      if (path === '/api/disconnect') {
        sessions.delete(id)
        setCookie('')
        return send(200, { ok: true })
      }
      if (path === '/api/model') {
        s.model = createModel(body.model, modelRequest, s.isMemoryKey)
        return send(200, publicState(s))
      }
      s.busy = true
      try {
        if (path === '/api/reset') await resetSpace(s)
        else if (path === '/api/turn') await talk(s, body.member, body.text)
        else if (path === '/api/refresh') {
          try {
            await refresh(s)
          } catch (err) {
            s.issue = err instanceof CloudError ? err.message : '同步失败，请稍后刷新。'
          }
        } else return send(404, { error: '未找到该资源。' })
      } finally {
        s.busy = false
      }
      send(200, publicState(s))
    } catch (err) {
      if (err instanceof ModelError) return send(502, { error: err.message + '本轮未写入项目记忆。' })
      if (err instanceof CloudError || err instanceof ModelConfigError)
        return send(400, { error: err.message })
      send(500, { error: '本地服务暂不可用。' })
    }
  })
  server.on('close', () => {
    clearInterval(timer)
    sessions.clear()
  })
  return server
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const base = process.env.MEMOS_API_BASE || defaultBase
  const server = createApp({ base })
  server.listen(Number(process.env.PORT || 4177), '127.0.0.1', () => {
    console.log('MemOS Playground  http://127.0.0.1:' + server.address().port)
  })
}
