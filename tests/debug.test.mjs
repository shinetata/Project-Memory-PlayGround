import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import test from 'node:test'
import { parseEnv } from 'node:util'
import { validateDebugConfig } from '../debug-config.mjs'
import { createApp } from '../server.mjs'
import { connect } from '../cloud.mjs'
import { runMeeting, questions } from '../debug-meeting.mjs'

const config = {
  base: 'https://memory.example.invalid/openmem/v1',
  key: 'memory-fixture-only',
  model: { base: 'https://model.example.invalid/v1', name: 'test-chat', key: 'model-fixture-only' },
}

test('debug configuration validates required fields and separates credentials without printing them', async () => {
  const env = {
    MEMOS_API_BASE: config.base,
    MEMOS_API_KEY: config.key,
    MODEL_NAME: config.model.name,
    MODEL_API_KEY: config.model.key,
    MODEL_BASE_URL: config.model.base,
  }
  assert.deepEqual(
    validateDebugConfig(
      parseEnv(
        Object.entries(env)
          .map(([k, v]) => k + '=' + v)
          .join('\n'),
      ),
    ),
    config,
  )
  for (const invalid of [
    { MEMOS_API_KEY: '' },
    { MODEL_API_KEY: config.key },
    { MODEL_BASE_URL: 'http://localhost:8080' },
    { MEMOS_API_BASE: 'https://user:memory-fixture-only@example.invalid/openmem/v1' },
  ]) {
    assert.throws(
      () => validateDebugConfig({ ...env, ...invalid }),
      (err) => !/fixture-only/.test(err.message),
    )
  }
})

test('debug credentials are opt-in, read by the server and never returned in browser state', async (t) => {
  for (const local of [false, true]) {
    let loads = 0
    const calls = [],
      modelCalls = []
    const app = createApp({
      base: config.base,
      localConfig: local
        ? async () => {
            loads++
            return config
          }
        : undefined,
      remote: async (url, opts) => {
        calls.push({ url, key: opts.headers.Authorization })
        const data = url.endsWith('/create/space')
          ? { space_id: 'fixture' }
          : url.endsWith('/search/memory')
            ? { project_detail_list: {} }
            : { success: true, task_id: 'test' }
        return Response.json({ code: 0, data })
      },
      modelRequest: async (url, opts) => {
        modelCalls.push({ url, key: opts.headers.Authorization })
        return Response.json({ choices: [{ message: { content: 'ok' } }] })
      },
    })
    app.listen(0, '127.0.0.1')
    await once(app, 'listening')
    t.after(() => app.close())
    const origin = 'http://127.0.0.1:' + app.address().port
    let cookie = ''
    const post = (path, body) =>
      fetch(origin + '/api/' + path, {
        method: 'POST',
        headers: { origin, cookie, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    const state = async () => (await fetch(origin + '/api/state', { headers: { cookie } })).json()
    assert.equal((await state()).localConfig, local)
    assert.equal(loads, 0)
    assert.equal((await fetch(origin + '/.env.local')).status, 404)
    assert.equal((await fetch(origin + '/debug-config.mjs')).status, 404)
    const res = await post('connect', {
      useLocal: true,
      model: { base: 'https://something-else.invalid/v1', key: 'dummy-override', name: 'other' },
    })
    if (!local) {
      assert.equal(res.status, 400)
      assert.equal(calls.length, 0)
      continue
    }
    assert.equal(res.status, 200)
    assert.equal(loads, 1)
    cookie = res.headers.get('set-cookie').split(';')[0]
    assert.doesNotMatch(await res.text(), /fixture-only/)
    assert.equal((await post('turn', { space: 'fixture', member: 'dev', text: 'hello' })).status, 200)
    assert.deepEqual(modelCalls, [
      { url: config.model.base + '/chat/completions', key: 'Bearer ' + config.model.key },
    ])
    assert.ok(calls.every((c) => c.url.startsWith(config.base + '/') && c.key === 'Token ' + config.key))
    assert.doesNotMatch(JSON.stringify(await state()), /fixture-only/)
  }
})

test('weekly meeting runs eight existing turns, then two independent questions without feeding the choices to the model', async () => {
  const prompts = [],
    adds = [],
    queries = []
  const session = await connect(
    async (path, body) => {
      if (path === 'create/space') return { space_id: 'new-space' }
      if (path === 'search/memory') {
        queries.push(body)
        return { project_detail_list: { messages: [{ space_id: 'new-space', content: 'old message' }] } }
      }
      if (path === 'add/message') {
        adds.push(body)
        return { success: true, task_id: 'job-' + adds.length }
      }
      if (path === 'get/status') return { task_id: body.task_id, status: 'completed' }
      if (path === 'get/memory')
        return {
          total: 1,
          topic_detail_list: [{ space_id: 'new-space', id: 'topic-weekly', topic_name: 'meeting' }],
        }
      assert.fail(path)
    },
    {
      generate: async (messages) => {
        prompts.push(messages)
        return 'unconfirmed'
      },
    },
  )
  await runMeeting(session, () => {}, { time: '周三下午', place: '竹园', prep: '带一份海报' })
  assert.equal(adds.length, 10)
  assert.equal(queries.length, 10)
  assert.equal(prompts.length, 2)
  assert.match(adds[7].messages[0].content, /周三下午.*竹园.*海报/)
  assert.equal(new Set(adds.slice(0, 8).map((c) => c.conversation_id)).size, 1)
  assert.equal(new Set(adds.map((c) => c.conversation_id)).size, 3)
  assert.equal(new Set(adds.map((c) => c.user_id)).size, 3)
  for (const [i, request] of prompts.entries()) {
    assert.deepEqual(request.slice(1), [{ role: 'user', content: questions[i][1] }])
    assert.doesNotMatch(
      JSON.stringify(request),
      /周三下午|竹园|海报|old message|502|周一|林夏|陈屿|苏晴|Orbit/,
    )
  }
})
