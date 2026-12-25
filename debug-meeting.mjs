// Past discussions are illustrative input, never the source for a colleague's reply.
import { setTimeout as wait } from 'node:timers/promises'
import { connect, prepareReview, refresh, talk, CloudError, memosClient } from './cloud.mjs'
import { createModel, ModelError, ModelConfigError } from './model.mjs'
import { team } from './public/team.js'
import { readDebugConfig } from './debug-config.mjs'
import { pathToFileURL } from 'node:url'

import { choices, questions, meetingHistory } from './public/review.js'
export { choices, questions, meetingHistory } from './public/review.js'
async function waitForWrite(s) {
  for (let attempt = 0; attempt < 45; attempt++) {
    await refresh(s)
    if (!s.pending) return
    await wait(2000)
  }
  throw new CloudError('仍在处理本轮写入，已停止后续调用。')
}
export async function runMeeting(session, report, selected = choices) {
  const history = meetingHistory(selected)
  report('场景', selected)
  const start = Date.now()
  const elapsed = () => Math.round((Date.now() - start) / 1000) + 's'
  // If the last receipt is slow, resume waiting for that same receipt only.
  for (let i = 0; i < 4; i++) {
    await prepareReview(session, history)
    report('整理进度', { ...session.preparation, elapsed: elapsed(), pending: !!session.pending })
    if (
      !session.pending ||
      session.preparation.phase !== 'paused' ||
      !session.issue.startsWith('本轮仍在处理')
    )
      break
  }
  if (session.preparation.phase === 'failed' || session.preparation.phase === 'paused')
    throw new CloudError(session.issue)
  for (let attempt = 0; session.preparation.phase === 'waiting' && attempt < 25; attempt++) {
    await wait(4000)
    await refresh(session)
  }
  if (session.preparation.phase !== 'ready')
    throw new CloudError('暂未生成项目主题，未向同事会话注入示例。')
  const rows = session.records
  report('实际项目记忆', {
    elapsed: elapsed(),
    count: rows.length,
    topics: [...new Set(rows.map((r) => r.topic).filter(Boolean))],
    records: rows.map((r) => [r.kind, r.text]),
  })
  for (const [member, query] of questions) {
    if (session.threads[member].length) throw new CloudError('接手人的会话已有历史。')
    await talk(session, member, query)
    const answer = session.threads[member].at(-1)
    report(team[member].name, {
      elapsed: elapsed(),
      query,
      refs: answer.refs.map((r) => [r.kind, r.text]),
      answer: answer.text,
    })
    if (answer.warning) throw new CloudError(answer.warning)
    await waitForWrite(session)
  }
}
async function main() {
  const config = await readDebugConfig()
  const model = createModel(config.model, undefined, (k) => k === config.key)
  const session = await connect(memosClient(config.base, config.key), model)
  const redact = (data) =>
    [config.key, config.model.key, config.model.key.replace(/^Bearer\s+/i, '')].reduce(
      (s, key) => s.split(key).join('[redacted]'),
      JSON.stringify(data),
    )
  console.log('新测试 Space', session.space.name)
  await runMeeting(session, (label, data) => console.log(label, redact(data)))
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(
      error instanceof CloudError || error instanceof ModelError || error instanceof ModelConfigError
        ? error.message
        : '调试中断，请检查连接。',
    )
    process.exitCode = 1
  })
}
