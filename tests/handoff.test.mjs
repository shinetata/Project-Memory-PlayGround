import assert from 'node:assert/strict'
import test from 'node:test'
import { connect, prepareReview, refresh, resetSpace, talk } from '../cloud.mjs'
import { review, handoff } from '../public/review.js'

async function fixture() {
  const calls = [],
    models = [],
    project = { list: [], hits: {}, handler: null }
  const session = await connect(
    async (path, body) => {
      calls.push({ path, body })
      const override = project.handler?.(path, body)
      if (override) return override
      switch (path) {
        case 'create/space':
          return { space_id: 'target' }
        case 'search/memory':
          return { project_detail_list: project.hits }
        case 'add/message':
          return { success: true, task_id: 'job-' + calls.length }
        case 'get/status':
          return {
            task_id: body.task_id,
            status: 'completed',
            memory_views: { project: { memory_ids: [] } },
          }
        case 'get/memory':
          return { total: project.list.length, topic_detail_list: project.list }
        case 'delete/memory':
          project.list = []
          return { success: true }
        default:
          assert.fail(path)
      }
    },
    {
      generate: async (messages) => {
        models.push(messages)
        return 'answer'
      },
    },
  )
  const byPath = (path) => calls.filter((c) => c.path === path).map((c) => c.body)
  return { session, project, calls, models, byPath }
}
const topic = { id: 'topic_1', space_id: 'target', topic_name: '内部验收列表占位' }
test('history preparation replays exactly one search and one write per archived turn and waits for actual topics', async () => {
  const { session, project, models, byPath, calls } = await fixture()
  await prepareReview(session)
  assert.equal(models.length, 0)
  assert.equal(review.length, 8)
  assert.equal(session.preparation.phase, 'waiting')
  assert.deepEqual(session.records, [])
  assert.equal(session.threads.product.length, review.length * 2)
  assert.deepEqual(session.threads.dev, [])
  assert.deepEqual(session.threads.ops, [])
  for (const [i, turn] of review.entries()) {
    const [search, write, receipt] = calls.slice(1 + i * 3, 4 + i * 3)
    assert.deepEqual(
      [search.path, write.path, receipt.path],
      ['search/memory', 'add/message', 'get/status'],
    )
    assert.deepEqual(search.body.space_ids, ['target'])
    assert.deepEqual(write.body.space_ids, ['target'])
    assert.equal(search.body.query, turn.ask)
    assert.equal(write.body.user_id, session.users.product)
    assert.equal(write.body.conversation_id, session.conversations.product)
    assert.deepEqual(
      write.body.messages.map((m) => m.content),
      [turn.ask, turn.reply],
    )
  }
  await assert.rejects(talk(session, 'dev', handoff.dev.prompt), /项目记忆/)
  project.list = [{ ...topic, space_id: 'outsider' }]
  await refresh(session)
  assert.equal(session.preparation.phase, 'waiting')
  project.list = [topic]
  await refresh(session)
  assert.equal(session.preparation.phase, 'ready')
  assert.equal(byPath('search/memory').length, review.length)
  assert.equal(byPath('add/message').length, review.length)
  await resetSpace(session)
  assert.equal(session.preparation, null)
  assert.deepEqual(session.threads.product, [])
})
test('new joiner and assistant get only this turn’s structured hits, with no hidden meeting rules, list or other chat', async () => {
  const { session, project, models, byPath } = await fixture()
  project.list = [topic]
  await prepareReview(session)
  const hit = {
    id: 'test',
    space_id: 'target',
    content: '仅为测试，周四在 907 会议室开会',
    sources: [{ conversation_id: session.conversations.product }],
  }
  const noise = { id: 'noise', space_id: 'target', content: '不能依赖本条内容' }
  project.hits = {
    messages: [noise],
    episodes: [noise],
    decisions: [hit, { ...noise, id: 'other', space_id: 'outside' }],
  }
  await talk(session, 'dev', handoff.dev.prompt)
  await refresh(session)
  project.hits = { messages: [noise], episodes: [noise] }
  await talk(session, 'ops', handoff.ops.prompt)
  assert.equal(models.length, 2)
  for (const [i, role] of ['dev', 'ops'].entries()) {
    const [system, ...rest] = models[i]
    assert.deepEqual(rest, [{ role: 'user', content: handoff[role].prompt }])
    assert.doesNotMatch(
      system.content,
      /周一|上午十点|502|一页周报|半小时|不能依赖|内部验收列表占位|answer/,
    )
    assert.equal(byPath('search/memory')[review.length + i].user_id, session.users[role])
    assert.equal(byPath('add/message')[review.length + i].conversation_id, session.conversations[role])
  }
  assert.match(models[0][0].content, /907 会议室/)
  assert.doesNotMatch(models[1][0].content, /907 会议室|组织者|新同事/)
  assert.deepEqual(session.threads.ops[1].refs, [])
})
test('a transient status failure resumes by receipt, never duplicating the accepted turn', async () => {
  const { session, project, byPath } = await fixture()
  project.handler = (path) => {
    if (path === 'get/status') throw Error('offline')
  }
  await prepareReview(session)
  assert.equal(session.preparation.phase, 'paused')
  assert.ok(session.pending)
  const receipt = session.pending
  project.handler = null
  await refresh(session)
  assert.equal(session.pending, receipt)
  project.list = [topic]
  await prepareReview(session)
  assert.equal(session.preparation.phase, 'ready')
  assert.equal(byPath('get/status')[1].task_id, receipt)
  assert.equal(byPath('add/message').length, review.length)
  assert.equal(byPath('search/memory').length, review.length)
})
test('an uncertain archive write stops preparation without automatically sending it again', async () => {
  const { session, project, byPath } = await fixture()
  project.handler = (path) => {
    if (path === 'add/message') throw Error('lost receipt')
  }
  await prepareReview(session)
  assert.equal(session.preparation.phase, 'failed')
  assert.equal(byPath('add/message').length, 1)
  assert.equal(session.preparation.completed, 0)
  assert.equal(session.records.length, 0)
  assert.match(session.issue, /未确认/)
})
