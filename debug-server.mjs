import { createApp } from './server.mjs'
import { readDebugConfig } from './debug-config.mjs'
import { CloudError } from './cloud.mjs'

async function start() {
  const { base } = await readDebugConfig()
  const server = createApp({ base, localConfig: () => readDebugConfig() })
  server.on('error', () => {
    console.error('调试服务启动失败，请检查本机端口。')
    process.exitCode = 1
  })
  server.listen(Number(process.env.PORT || 4180), '127.0.0.1', () => {
    console.log('本机调试  http://127.0.0.1:' + server.address().port)
  })
}
start().catch((e) => {
  console.error(e instanceof CloudError ? e.message : '请检查 .env.local 中的模型配置。')
  process.exitCode = 1
})
