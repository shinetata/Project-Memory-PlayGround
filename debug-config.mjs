// Read this file only in the explicitly selected local debugging commands.
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { parseEnv } from 'node:util'
import { CloudError } from './cloud.mjs'
import { createModel } from './model.mjs'

const localFile = new URL('./.env.local', import.meta.url)

export async function readDebugConfig(file = localFile) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => null)
  if (!handle) throw new CloudError('请先创建项目目录下的 .env.local 文件。')
  let env
  try {
    const stat = await handle.stat()
    if (
      !stat.isFile() ||
      stat.size > 32768 ||
      stat.nlink !== 1 ||
      (process.getuid && stat.uid !== process.getuid())
    )
      throw new CloudError('调试配置必须是自己的普通文件。')
    if (process.getuid && stat.mode & 0o077) throw new CloudError('请把 .env.local 的权限设为 600。')
    env = parseEnv(await handle.readFile('utf8'))
  } catch (error) {
    if (error instanceof CloudError) throw error
    throw new CloudError('读取 .env.local 失败，请检查配置格式。')
  } finally {
    await handle.close()
  }
  return validateDebugConfig(env)
}

export function validateDebugConfig(env) {
  const missing = [
    'MEMOS_API_BASE',
    'MEMOS_API_KEY',
    'MODEL_BASE_URL',
    'MODEL_NAME',
    'MODEL_API_KEY',
  ].filter((k) => !env[k]?.trim())
  if (missing.length) throw new CloudError('请在 .env.local 中填写 ' + missing.join('、'))
  const base = env.MEMOS_API_BASE.trim().replace(/\/+$/, '')
  const key = env.MEMOS_API_KEY.trim().replace(/^(?:Token|Bearer)\s+/i, '')
  const model = {
    base: env.MODEL_BASE_URL.trim(),
    name: env.MODEL_NAME.trim(),
    key: env.MODEL_API_KEY.trim(),
  }
  let url
  try {
    url = new URL(base)
  } catch {
    throw new CloudError('MemOS 服务地址格式有误。')
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.endsWith('/openmem/v1')
  )
    throw new CloudError('请提供完整的 MemOS HTTPS 接口地址。')
  if (!/^[!-~]{8,1024}$/.test(key) || [model.name, model.base, base].some((v) => v.includes(key)))
    throw new CloudError('请检查 MemOS 密钥配置。')
  createModel(model, undefined, (candidate) => candidate === key)
  return { base, key, model }
}
