import { lookup } from 'node:dns'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'

// Only user-supplied HTTPS model endpoints. Do not discover models or reuse server credentials.
export class ModelError extends Error {}
export class ModelConfigError extends Error {}

const nonPublic = new BlockList()
for (const [ip, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
])
  nonPublic.addSubnet(ip, bits)
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')
nonPublic.addSubnet('2002::', 16, 'ipv6')
nonPublic.addSubnet('2001::', 32, 'ipv6')
nonPublic.addSubnet('2001:db8::', 32, 'ipv6')

export function publicAddress(ip) {
  if (isIP(ip) === 4) return !nonPublic.check(ip)
  return isIP(ip) === 6 && globalV6.check(ip, 'ipv6') && !nonPublic.check(ip, 'ipv6')
}

// Check the addresses used by the socket itself. Redirects are never followed.
function remoteLookup(host, options, cb) {
  lookup(host, { all: true, family: options.family || 0 }, (err, records) => {
    if (err) return cb(err)
    if (!records.length || records.some((r) => !publicAddress(r.address)))
      return cb(new ModelError('模型地址需要指向公网 HTTPS 服务。'))
    if (options.all) return cb(null, records)
    cb(null, records[0].address, records[0].family)
  })
}
function post(url, init) {
  return new Promise((resolve, reject) => {
    const { body, ...options } = init
    const request = httpsRequest(url, { ...options, lookup: remoteLookup, agent: false }, (res) => {
      const chunks = []
      let bytes = 0
      res.on('data', (chunk) => {
        bytes += chunk.length
        if (bytes > 4 * 1024 * 1024) res.destroy(new Error('Response too large'))
        else chunks.push(chunk)
      })
      res.on('error', reject)
      res.on('end', () => {
        const status = res.statusCode
        resolve({
          ok: status >= 200 && status < 300,
          status,
          json: async () => JSON.parse(Buffer.concat(chunks).toString()),
        })
      })
    })
    request.on('error', reject)
    request.end(body)
  })
}

function parseBase(input) {
  const invalid = () => new ModelConfigError('请填写公网 HTTPS 模型 API 地址，不含密钥、查询参数或片段。')
  let url
  try {
    url = new URL(input)
  } catch {
    throw invalid()
  }
  const host = url.hostname.replace(/\.$/, '')
  if (
    url.protocol !== 'https:' ||
    !host.includes('.') ||
    /(^|\.)(localhost|local|internal|lan)$/i.test(host) ||
    isIP(host) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw invalid()
  const path = url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '')
  return url.origin + path
}
export function createModel(config = {}, request = post, isMemoryKey = () => false) {
  const base = parseBase(config?.base)
  const name = typeof config?.name === 'string' ? config.name.trim() : ''
  const key = typeof config?.key === 'string' ? config.key.trim().replace(/^Bearer\s+/i, '') : ''
  if (!name || name.length > 180 || /\s/.test(name))
    throw new ModelConfigError('请填写服务商提供的模型名称。')
  if (!/^[!-~]{1,2048}$/.test(key)) throw new ModelConfigError('请填写大模型 API Key。')
  if (isMemoryKey(key)) throw new ModelConfigError('请分别填写 MemOS 和大模型服务的 Key。')
  if (base.includes(key) || name.includes(key))
    throw new ModelConfigError('请只在大模型 API Key 一栏填写密钥。')
  return {
    info: { name, base, origin: new URL(base).origin },
    async generate(messages) {
      let response, data
      try {
        response = await request(base + '/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(90000),
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
          body: JSON.stringify({ model: name, messages, stream: false }),
        })
        data = await response.json().catch(() => null)
      } catch (err) {
        if (err instanceof ModelError) throw err
        throw new ModelError('模型服务连接失败，请检查 API 地址或网络。')
      }
      if (!response.ok) {
        const hint = [401, 403].includes(response.status)
          ? '请检查大模型 API Key 和模型权限。'
          : response.status === 429
            ? '请检查模型额度或稍后重试。'
            : '请检查模型地址和模型名称。'
        throw new ModelError('模型请求失败（' + response.status + '）。' + hint)
      }
      const choice = data?.choices?.[0]
      const output = choice?.message?.content
      if (typeof output !== 'string' || !output.trim() || choice.finish_reason === 'length')
        throw new ModelError('模型没有返回完整回复，请确认兼容 Chat Completions 接口。')
      return output.trim()
    },
  }
}
