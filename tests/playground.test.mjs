import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import {
  sampleTurn,
  blank,
  facts,
  shortcuts,
  steps,
  operatorPrompt,
  memoryCards,
  orbitEvidence,
  feedContent,
} from '../public/sample.js'
import {
  connect,
  talk,
  refresh,
  retrievedRecords,
  topicRecords,
  memosClient,
  resetSpace,
} from '../cloud.mjs'
import { createApp } from '../server.mjs'
import { team } from '../public/team.js'
import { createModel, ModelError, ModelConfigError, publicAddress } from '../model.mjs'

test('two independent inputs yield a third result, no hard-coded team count', () => {
  const state = blank()
  for (const member of ['product', 'dev', 'ops'])
    sampleTurn(state, member, shortcuts(member, state.records, false)[0][2])
  assert.deepEqual(
    Object.values(state.threads).map((t) => t.length),
    [2, 2, 2],
  )
  const reply = state.threads.ops[1]
  assert.match(reply.text, /18 支团队/)
  assert.deepEqual(
    reply.refs.map((r) => r.member),
    ['dev', 'product'],
  )
  assert.ok(!state.threads.product[0].text.includes('90'))
  assert.ok(!state.threads.ops[0].text.includes('90'))
  sampleTurn(state, 'product', '改成每队四人。')
  const updated = sampleTurn(state, 'ops', '帮我写一份公告')
  assert.match(updated.text, /22 支团队/)
  assert.match(reply.text, /18 支团队/)
  assert.equal(reply.refs[1].value, 5)
  assert.match(updated.refs[0].history[0].text, /5 人/)
  assert.equal(state.records.filter((r) => r.slot === 'team').length, 1)
  assert.equal(state.records.find((r) => r.slot === 'announcement').member, 'ops')
})

test('demo handles customary expressions, leftover seats, missing info and date', () => {
  assert.deepEqual(facts('每队从3人改为5人'), { team: 5 })
  assert.deepEqual(facts('上限为一百二十个名额，每队 4 人'), { team: 4, capacity: 120 })
  assert.deepEqual(facts('三人一队，十八个名额'), { team: 3, capacity: 18 })
  const state = blank()
  assert.match(sampleTurn(state, 'ops', '请写招募公告').text, /缺少/)
  sampleTurn(state, 'product', '三人一队')
  sampleTurn(state, 'dev', '我们有 61 个账号')
  sampleTurn(state, 'product', '报名时间定为下周五。')
  assert.match(sampleTurn(state, 'ops', '请写招募公告').text, /下周五/)
  assert.match(sampleTurn(state, 'ops', '有多少队？').text, /还剩 1 个名额/)
  const example = blank()
  assert.equal(example.records.length, 0)
  assert.deepEqual(
    Object.values(example.threads).map((chat) => chat.length),
    [0, 0, 0],
  )
  sampleTurn(example, 'product', steps[0].text.replace('5 人', '6 人'))
  assert.equal(example.threads.dev.length, 0)
  sampleTurn(example, 'dev', steps[1].text.replace('90 个', '120 个'))
  assert.equal(example.threads.ops.length, 0)
  assert.doesNotMatch(operatorPrompt(example), /\d/)
  const reply = sampleTurn(example, 'ops', operatorPrompt(example))
  assert.match(reply.text, /20 支团队/)
  assert.match(reply.text, /由队长在「团队报名」页提交完整名单/)
  assert.equal(reply.refs.length, 2)
})

test('project retrieval stays within the active Space and projects evidence, conflicts and history', async () => {
  const session = await connect(async () => ({ space_id: 'S' }))
  const item = {
    id: 'id-1',
    content: '每队四人',
    history: [{ content: '每队三人', reason: '场地变更' }],
    conflicts: [{ content: '五人' }],
    sources: [{ conversation_id: session.conversations.product, quote: '改为四人一队' }],
  }
  const rows = topicRecords(
    [
      { id: 't', space_id: 'S', topic_name: '报名', decisions: [item] },
      { space_id: 'OTHER', topic_description: 'other project' },
    ],
    session,
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].member, 'product')
  assert.equal(rows[0].topic, '报名')
  assert.equal(rows[0].history[0].reason, '场地变更')
  assert.deepEqual(rows[0].conflicts, ['五人'])
  assert.equal(rows[0].sources[0].quote, '改为四人一队')
  const refs = retrievedRecords(
    {
      project_detail_list: {
        decisions: [item, item, { space_id: 'OTHER', content: 'other' }],
        topics: [],
      },
    },
    session,
  )
  assert.equal(refs.length, 1)
  assert.throws(() => retrievedRecords({ memory_detail_list: [] }, session), /缺少/)
})

test('only project endpoints are used, model gets its own thread plus verified project records', async () => {
  const calls = [],
    generations = []
  const call = async (path, body) => {
    calls.push({ path, body })
    if (path === 'create/space') return { space_id: 'S' }
    if (path === 'search/memory')
      return {
        project_detail_list: {
          decisions: [
            { id: 'd1', space_id: 'S', content: '记忆 A' },
            { space_id: 'T', content: '其他项目' },
          ],
        },
      }
    if (path === 'add/message') return { success: true, task_id: 'job' }
    if (path === 'get/status')
      return {
        status: calls.filter((x) => x.path === 'get/status').length === 1 ? 'running' : 'completed',
        task_id: 'job',
      }
    if (path === 'get/memory')
      return {
        topic_detail_list: [
          { id: 't1', space_id: 'S', topic_name: '主题', timeline: [{ id: 'l', content: '已完成' }] },
          { id: 't2', space_id: 'OTHER', topic_name: '另一个空间' },
        ],
        total: 1,
      }
    assert.fail(path)
  }
  const s = await connect(call, {
    generate: async (messages) => {
      generations.push(messages)
      return '回复编号' + generations.length
    },
  })
  assert.deepEqual(Object.keys(calls[0].body), ['space_name'])
  await talk(s, 'product', '用户的第一句话')
  assert.equal(s.pending, 'job')
  assert.equal(s.records.length, 0)
  assert.equal(s.threads.product[1].refs.length, 1)
  await refresh(s)
  assert.equal(s.records.length, 0)
  await assert.rejects(talk(s, 'dev', '第二句话'), /还在整理/)
  await refresh(s)
  assert.equal(s.pending, null)
  assert.equal(s.records[0].kind, 'timeline')
  assert.equal(s.records.length, 1)
  await talk(s, 'dev', '第二句话')
  await refresh(s)
  await talk(s, 'product', '继续')
  assert.equal(calls.filter((x) => x.path === 'create/space').length, 1)
  const [product, dev, followUp] = generations
  assert.match(product[0].content, /产品成员林夏.*WorkBuddy/)
  assert.deepEqual(
    dev.map((m) => m.role),
    ['system', 'user'],
  )
  assert.match(dev[0].content, /开发成员陈屿.*Claude Code/)
  assert.doesNotMatch(JSON.stringify(dev), /用户的第一句话|其他项目|回复编号1/)
  assert.match(dev[0].content, /记忆 A/)
  assert.deepEqual(followUp.slice(1), [
    { role: 'user', content: '用户的第一句话' },
    { role: 'assistant', content: '回复编号1' },
    { role: 'user', content: '继续' },
  ])
  assert.equal(new Set(Object.values(s.conversations)).size, 3)
  assert.equal(new Set(Object.values(s.users)).size, 3)
  assert.deepEqual(
    calls.filter((c) => c.path === 'search/memory').map((c) => c.body.user_id),
    [s.users.product, s.users.dev, s.users.product],
  )
  for (const { path, body } of calls) {
    if (path === 'get/memory') assert.deepEqual(body, { space_id: 'S', page: 1, size: 50 })
    if (path === 'search/memory' || path === 'add/message') {
      assert.deepEqual(body.space_ids, ['S'])
      assert.deepEqual(body.include_memory_view || body.allow_memory_view, ['project'])
      assert.ok(Object.values(s.users).includes(body.user_id))
    }
    if (path === 'add/message') {
      const m = Object.keys(team).find((k) => team[k].agentId === body.agent_id)
      assert.ok(m)
      assert.equal(body.user_id, s.users[m])
      assert.equal(body.conversation_id, s.conversations[m])
      assert.deepEqual(
        body.messages.map((m) => m.role),
        ['user', 'assistant'],
      )
      assert.ok(body.async_mode)
    }
  }
})

test('uncertain writes are never retried and replies remain usable', async () => {
  let count = 0
  const s = await connect(
    async (path) => {
      if (path === 'create/space') return { space_id: 'S' }
      if (path === 'search/memory') return { project_detail_list: {} }
      if (path === 'add/message') {
        count++
        return {}
      }
    },
    { generate: async () => '回答' },
  )
  await talk(s, 'ops', 'test')
  assert.equal(count, 1)
  assert.equal(s.pending, null)
  assert.equal(s.threads.ops[1].text, '回答')
  assert.match(s.issue, /未确认写入/)
  assert.equal(s.records.length, 0)
})

test('cloud errors omit response bodies and API keys', async () => {
  const request = memosClient('https://example.invalid', 'test-dummy-local', async (url, req) => {
    assert.equal(req.headers.Authorization, 'Token test-dummy-local')
    assert.equal(req.redirect, 'error')
    return Response.json({ code: 40101, message: 'test-dummy-local' })
  })
  await assert.rejects(
    connect(request),
    (err) => !err.message.includes('test-dummy-local') && /40101/.test(err.message),
  )
})

test('loopback app serves all assets and isolates connections, using an in-process stub only', async (t) => {
  const endpoint = 'https://example.invalid/api/openmem/v1',
    requests = []
  const models = []
  const server = createApp({
    base: endpoint,
    modelRequest: async (url, init) => {
      models.push({ url, headers: init.headers, body: JSON.parse(init.body) })
      return Response.json({ choices: [{ message: { content: 'hello' } }] })
    },
    remote: async (url, options) => {
      const path = url.slice(endpoint.length + 1)
      requests.push(path)
      const payload = JSON.parse(options.body)
      if (path === 'create/space') return Response.json({ code: 0, data: { space_id: 'loopback-test' } })
      if (path === 'search/memory')
        return Response.json({ code: 0, data: { project_detail_list: { topics: [] } } })
      if (path === 'add/message')
        return Response.json({ code: 0, data: { success: true, task_id: 'task' } })
      if (path === 'get/status')
        return Response.json({ code: 0, data: { task_id: payload.task_id, status: 'completed' } })
      if (path === 'get/memory')
        return Response.json({
          code: 0,
          data: {
            total: 1,
            topic_detail_list: [
              { space_id: 'loopback-test', topic_name: '主题', topic_description: '摘要' },
            ],
          },
        })
      assert.fail('unexpected endpoint ' + path)
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  for (const file of [
    '',
    'style.css',
    'app.js',
    'art.js',
    'memory-map.js',
    'sample.js',
    'memos.svg',
    'team.js',
    'workbuddy.png',
    'claude-code.svg',
    'chatgpt.svg',
    'product.svg',
    'dev.svg',
    'ops.svg',
  ]) {
    const res = await fetch(origin + '/' + file)
    assert.equal(res.status, 200)
    assert.ok((await res.text()).length > 50)
  }
  const post = (path, body, cookie = '', from = origin) =>
    fetch(origin + '/api/' + path, {
      method: 'POST',
      headers: { origin: from, 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    })
  assert.equal((await fetch(origin + '/server.mjs')).status, 404)
  const secret = 'test-only-fake-key'
  assert.equal((await post('connect', { key: secret }, '', 'https://other.invalid')).status, 403)
  assert.equal(requests.length, 0)
  const model = { base: 'https://model.invalid/v1', name: 'test-only', key: 'fake-model-key' }
  const state = async (cookie) =>
    (await (await fetch(origin + '/api/state', { headers: { cookie } })).json()).connection
  assert.equal(await state(''), null)
  for (const config of [
    undefined,
    {},
    { ...model, base: 'http://localhost:9000' },
    { ...model, key: secret },
    { ...model, name: ' ' },
    { ...model, key: '' },
  ]) {
    assert.equal((await post('connect', { key: secret, model: config })).status, 400)
  }
  assert.deepEqual(requests, [])
  assert.deepEqual(models, [])
  const result = await post('connect', { key: secret, model })
  const cookie = result.headers.get('set-cookie').split(';')[0]
  assert.doesNotMatch(await result.text(), /fake-model-key|test-only-fake-key/)
  assert.equal((await post('connect', { key: secret, model }, cookie)).status, 409)
  assert.equal((await state(cookie)).model.name, model.name)
  assert.equal(await state(''), null)
  assert.deepEqual(models, [])
  const body = { member: 'dev', space: 'loopback-test', text: '首轮内测 60 人' }
  assert.equal((await post('turn', body)).status, 401)
  assert.equal((await post('turn', { ...body, space: 'outside' }, cookie)).status, 409)
  assert.equal((await (await post('turn', body, cookie)).json()).pending, true)
  assert.equal((await (await post('refresh', body, cookie)).json()).records[0].text, '摘要')
  assert.equal(models.length, 1)
  assert.equal(models[0].headers.Authorization, 'Bearer ' + model.key)
  assert.equal(models[0].url, model.base + '/chat/completions')
  assert.ok(!JSON.stringify(models).includes(secret))
  assert.equal(
    (await post('model', { space: body.space, model: { ...model, key: secret } }, cookie)).status,
    400,
  )
  const update = {
    ...model,
    base: 'https://new.invalid/v1/chat/completions',
    key: 'changed-fake-key',
    name: 'next-model',
  }
  assert.equal((await post('model', { space: body.space, model: update }, cookie)).status, 200)
  const current = await state(cookie)
  assert.equal(current.model.name, update.name)
  assert.equal(current.space.id, body.space)
  assert.equal(current.threads.dev.length, 2)
  assert.doesNotMatch(JSON.stringify(current), /fake-model-key|changed-fake-key|test-only-fake-key/)
  assert.equal((await post('turn', { ...body, member: 'ops' }, cookie)).status, 200)
  assert.equal(models[1].headers.Authorization, 'Bearer ' + update.key)
  assert.equal(models[1].url, update.base)
  assert.equal((await post('disconnect', body, cookie)).status, 200)
  assert.equal((await post('turn', body, cookie)).status, 401)
  assert.deepEqual(requests, [
    'create/space',
    'search/memory',
    'add/message',
    'get/status',
    'get/memory',
    'search/memory',
    'add/message',
  ])
})

test('search rejects foreign or ambiguous space provenance and ignores personal memories', async () => {
  const s = await connect(async () => ({ space_id: 'mine' }))
  const hits = retrievedRecords(
    {
      memory_detail_list: [{ content: '个人记忆' }],
      project_detail_list: {
        topics: [
          { id: 'no-scope', content: 'missing' },
          { space_id: 'other', content: 'foreign' },
        ],
        messages: [
          { conversation_id: 'untrusted', content: 'unknown' },
          { space_id: 'other', conversation_id: s.conversations.dev, content: 'wrong' },
          { conversation_id: s.conversations.dev, content: 'local source' },
        ],
        decisions: [
          { space_id: 'mine', topics: [{ space_id: 'other' }], content: 'mixed' },
          {
            space_id: 'mine',
            content: 'local decision',
            history: [{ space_id: 'other', content: 'wrong' }],
            sources: [{ space_id: 'other', quote: 'wrong' }],
            conflicts: [{ space_id: 'other', content: 'wrong' }],
          },
        ],
      },
    },
    s,
  )
  assert.deepEqual(
    hits.map((r) => r.text),
    ['local decision', 'local source'],
  )
  assert.doesNotMatch(JSON.stringify(hits), /wrong|foreign|个人记忆/)
  assert.equal(hits[1].member, 'dev')
  const list = topicRecords(
    [{ space_id: 'mine', topic_name: 'current', decisions: [{ space_id: 'other', content: 'wrong' }] }],
    s,
  )
  assert.deepEqual(
    list.map((r) => r.text),
    ['current'],
  )
})

test('the LLM has separate authorization, and only user and assistant turns are written back', async () => {
  const modelCalls = [],
    memoryCalls = []
  const model = createModel(
    {
      base: 'https://model.invalid/v1/',
      name: 'fixture',
      key: 'fixture-model-only',
    },
    async (url, init) => {
      modelCalls.push({ url, headers: init.headers, body: JSON.parse(init.body) })
      return Response.json({ choices: [{ message: { role: 'assistant', content: '输出结果' } }] })
    },
  )
  const call = memosClient('https://memory.invalid/v1', 'fixture-memory-only', async (url, init) => {
    memoryCalls.push({ url, headers: init.headers, body: JSON.parse(init.body) })
    if (url.endsWith('/create/space'))
      return Response.json({ code: 0, data: { space_id: 'secret-space-id' } })
    if (url.endsWith('/search/memory'))
      return Response.json({
        code: 0,
        data: {
          project_detail_list: { topics: [{ space_id: 'secret-space-id', content: '项目事实' }] },
        },
      })
    if (url.endsWith('/add/message'))
      return Response.json({ code: 0, data: { success: true, task_id: 'job1' } })
    assert.fail(url)
  })
  const s = await connect(call, model)
  await talk(s, 'ops', '测试问题')
  assert.equal(modelCalls.length, 1)
  assert.equal(modelCalls[0].url, 'https://model.invalid/v1/chat/completions')
  assert.equal(modelCalls[0].headers.Authorization, 'Bearer fixture-model-only')
  assert.match(modelCalls[0].body.messages[0].content, /项目事实/)
  assert.doesNotMatch(JSON.stringify(modelCalls), /fixture-memory-only|secret-space-id/)
  assert.doesNotMatch(JSON.stringify(model.info), /fixture-model-only/)
  assert.doesNotMatch(JSON.stringify(memoryCalls), /fixture-model-only/)
  for (const c of memoryCalls) assert.equal(c.headers.Authorization, 'Token fixture-memory-only')
  assert.deepEqual(
    memoryCalls.at(-1).body.messages.map((m) => m.content),
    ['测试问题', '输出结果'],
  )
  await assert.rejects(call('chat', {}), /不支持/)
})

test('model failures never write empty replies or use MemOS chat as a fallback', async () => {
  const calls = []
  const model = createModel(
    { base: 'https://model.invalid/v1', key: 'fake-key', name: 'test' },
    async () => Response.json({ error: 'redacted-body' }, { status: 503 }),
  )
  const s = await connect(async (path) => {
    calls.push(path)
    if (path === 'create/space') return { space_id: 's' }
    if (path === 'search/memory') return { project_detail_list: {} }
    assert.fail(path)
  }, model)
  await assert.rejects(
    talk(s, 'ops', '问题'),
    (e) => e instanceof ModelError && !e.message.includes('redacted-body'),
  )
  assert.deepEqual(calls, ['create/space', 'search/memory'])
  assert.deepEqual(s.threads.ops, [])
  assert.equal(s.pending, null)
})

test('invalid space creation cannot start an unscoped chat', async () => {
  await assert.rejects(
    connect(async () => ({ space_id: ' ' })),
    /Space ID/,
  )
  assert.throws(() => createModel({ base: 'http://third-party.invalid/v1' }), ModelConfigError)
})

test('no model defaults; invalid settings never initiate requests to local services', () => {
  const valid = { base: 'https://provider.invalid/v1', name: 'chat-model', key: 'sample-test-key' }
  assert.throws(() => createModel(), ModelConfigError)
  for (const base of [
    'http://provider.invalid',
    'http://localhost:8000/v1',
    'https://localhost:9876/v1',
    'https://demo.local',
    'https://127.0.0.1',
    'https://[::1]/v1',
    'https://192.168.1.3',
    'https://x:y@example.invalid/v1',
    'https://a.invalid/v1?key=abc',
    '/v1',
    '',
  ])
    assert.throws(() => createModel({ ...valid, base }), ModelConfigError)
  for (const ip of [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '100.96.0.2',
    '172.23.7.4',
    '192.168.1.6',
    '::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:10.9.8.7',
    'fd00::1',
  ])
    assert.equal(publicAddress(ip), false)
  assert.equal(publicAddress('8.8.8.8'), true)
  assert.equal(publicAddress('2606:4700:4700::1111'), true)
})

test('people retain distinct MemOS identities, histories and provenance in one shared Space', async () => {
  const writes = [],
    queries = [],
    generations = []
  const s = await connect(
    async (path, body) => {
      if (path === 'create/space') return { space_id: 'room' }
      if (path === 'search/memory') {
        queries.push(body)
        return {
          project_detail_list: {
            decisions: writes.map((turn, i) => ({
              id: 'd' + i,
              content: turn.messages[0].content,
              space_id: 'room',
              sources: [{ conversation_id: turn.conversation_id }],
            })),
          },
        }
      }
      if (path === 'add/message') {
        writes.push(body)
        return { success: true, task_id: 'task' }
      }
      if (path === 'get/status') return { status: 'completed', task_id: 'task' }
      if (path === 'get/memory') return { total: 0, topic_detail_list: [] }
      assert.fail(path)
    },
    {
      generate: async (messages) => {
        generations.push(messages)
        return 'ok'
      },
    },
  )
  const sequence = ['product', 'dev', 'ops']
  for (const who of sequence) {
    await talk(s, who, shortcuts(who, [], true)[0][2])
    await refresh(s)
  }
  assert.equal(new Set(writes.map((w) => w.user_id)).size, 3)
  assert.deepEqual(
    writes.map((w) => w.agent_id),
    ['workbuddy', 'claude-code', 'chatgpt'],
  )
  assert.deepEqual(
    queries.map((q) => q.user_id),
    writes.map((w) => w.user_id),
  )
  assert.ok([...writes, ...queries].every((b) => b.space_ids.length === 1 && b.space_ids[0] === 'room'))
  assert.ok(generations.every((m) => m.length === 2))
  assert.match(generations[2][0].content, /苏晴.*ChatGPT/)
  assert.match(generations[2][0].content, /林夏.*WorkBuddy/)
  assert.match(generations[2][0].content, /陈屿.*Claude Code/)
  assert.deepEqual(
    s.threads.ops[1].refs.map((r) => r.member),
    ['product', 'dev'],
  )
})

test('connected walkthrough: each message uses one real turn path, then status/list reads only', async () => {
  const calls = [],
    generations = []
  const s = await connect(
    async (path, body) => {
      calls.push({ path, body })
      switch (path) {
        case 'create/space':
          return { space_id: 'target' }
        case 'search/memory':
          return { project_detail_list: { decisions: [], messages: [] } }
        case 'add/message':
          return { success: true, task_id: 'id-' + calls.length }
        case 'get/status':
          return {
            task_id: body.task_id,
            status: 'completed',
            memory_views: { project: { memory_ids: [] } },
          }
        case 'get/memory':
          return { total: 0, topic_detail_list: [] }
        default:
          assert.fail(path)
      }
    },
    {
      generate: async (inputs) => {
        generations.push(inputs)
        return '智能体回复 ' + generations.length
      },
    },
  )
  assert.equal(steps.length, 3)
  assert.deepEqual(
    ['product', 'dev', 'ops'].map((k) => steps.filter((step) => step.member === k).length),
    [1, 1, 1],
  )
  const pairs = new Set()
  for (const [i, step] of steps.entries()) {
    assert.equal(s.threads[step.member].length, 0)
    const n = calls.length
    await talk(s, step.member, step.text)
    await refresh(s)
    const batch = calls.slice(n)
    assert.deepEqual(
      batch.map((c) => c.path),
      ['search/memory', 'add/message', 'get/status', 'get/memory'],
    )
    assert.equal(batch[0].body.query, step.text)
    assert.equal(batch[0].body.user_id, s.users[step.member])
    assert.deepEqual(batch[0].body.space_ids, ['target'])
    const add = batch[1].body
    assert.equal(add.conversation_id, s.conversations[step.member])
    assert.equal(add.messages.length, 2)
    assert.equal(add.messages[0].content, step.text)
    assert.equal(add.messages[1].content, '智能体回复 ' + (i + 1))
    assert.deepEqual(add.space_ids, ['target'])
    pairs.add(add.messages[0].id)
    assert.equal(s.threads[step.member].length, 2)
    assert.equal(s.records.length, 0)
  }
  assert.equal(pairs.size, 3)
  assert.equal(generations.length, 3)
  // With no recall, only the identity and the user's own draft may differ.
  const prompts = generations.map((messages, i) => {
    const { member, text } = steps[i]
    const { role, name, tool } = team[member]
    assert.equal(messages[0].role, 'system')
    assert.deepEqual(messages.slice(1), [{ role: 'user', content: text }])
    const system = messages[0].content
    assert.doesNotMatch(
      system,
      /Orbit|极光|招募|报名|公告|组队|每队|账号|容量|名额|除以|取整|数字|单位|\d/,
    )
    assert.match(system, /\n\[\]$/)
    return system.replace(`${role}成员${name}，正在使用 ${tool}`, '<identity>')
  })
  assert.equal(new Set(prompts).size, 1)
  assert.doesNotMatch(JSON.stringify(generations.at(-1)), /\d/)
  assert.deepEqual(
    feedContent(s, 'ops').map((r) => r.status),
    ['已提交', '已提交'],
  )
})
test('only retrieved turns are credited to the current answer, never prepared drafts or pending writes', () => {
  const state = { ...blank(), space: { id: 'test' } }
  const { threads } = state
  for (const step of steps.slice(0, 2)) {
    const n = step.member === 'product' ? 1 : 3
    threads[step.member].push(
      { id: 'q' + n, role: 'user', text: step.text, at: n },
      { id: 'a' + n, role: 'assistant', text: '已确认', at: n + 1 },
    )
  }
  assert.equal(operatorPrompt(state), steps[2].text)
  assert.doesNotMatch(operatorPrompt(state), /\d/)
  assert.equal(threads.ops.length, 0)
  state.pending = true
  assert.deepEqual(
    feedContent(state, 'ops').map((r) => r.status),
    ['整理中', '已提交'],
  )
  threads.dev[1].warning = 'unconfirmed'
  assert.deepEqual(
    feedContent(state, 'ops').map((r) => r.member),
    ['product'],
  )
  delete threads.dev[1].warning
  state.pending = false
  const refs = ['product', 'dev']
    .flatMap((member) =>
      threads[member].map((m) => ({
        kind: 'message',
        member,
        id: m.id,
        text: m.text,
        sources: [{ message: m.id, member, quote: m.text }],
      })),
    )
    .reverse()
  const original = structuredClone(refs)
  const cards = memoryCards(refs, threads)
  assert.equal(cards.length, 2)
  assert.deepEqual(
    cards.map((c) => c.text),
    [steps[1].text, steps[0].text],
  )
  assert.deepEqual(
    cards.map((c) => c.sources.length),
    [2, 2],
  )
  assert.deepEqual(refs, original)
  assert.equal(memoryCards([refs[0]], threads)[0].text, '已确认')
  const answer = { role: 'assistant', refs, text: '可招募 18 支团队', at: 6 }
  threads.ops.push({ role: 'user', text: steps[2].text, at: 5 }, answer)
  assert.deepEqual(feedContent(state, 'ops'), cards)
  const own = { id: 'q5', kind: 'message', member: 'ops', text: steps[2].text }
  const followUp = { ...answer, at: 8, refs: [own, ...refs] }
  threads.ops.push({ role: 'user', text: '重新写一份招募公告吧', at: 7 }, followUp)
  assert.deepEqual(feedContent(state, 'ops'), cards)
  assert.equal(memoryCards(followUp.refs, threads).length, 3)
  threads.ops.splice(-2)
  assert.equal(state.records.length, 0)
  assert.deepEqual(orbitEvidence(answer, '极光').labels, {
    product: '每队 5 人',
    dev: '90 个账号',
    ops: '18 支团队',
  })
  assert.equal(orbitEvidence({ ...answer, refs: refs.slice(0, 2) }, '极光').verified, false)
  const second = { id: 'q7', role: 'user', text: steps[0].text.replace('5 人', '6 人'), at: 7 }
  threads.product.push(second, { role: 'assistant', id: 'a7', at: 8, text: '已修改' })
  assert.equal(
    memoryCards(
      [...refs, { member: 'product', kind: 'message', text: second.text, id: second.id }],
      threads,
    ).length,
    3,
  )
  state.records = [{ kind: 'decision', member: 'product', text: '每队 6 人' }]
  assert.deepEqual(feedContent(state, 'ops'), state.records)
})
test('conflicting inputs and unrelated batches cannot verify a result', () => {
  const product = {
    member: 'product',
    kind: 'decision',
    text: '星桥内测仅接受完整团队报名，每队固定 3 人。',
  }
  const dev = { member: 'dev', kind: 'timeline', text: 'Orbit 星桥内测首批对外开放 72 个内测账号。' }
  const msg = { ...dev, kind: 'message' }
  const text = '星桥内测可招募 24 支完整团队'
  assert.equal(orbitEvidence({ text, refs: [product, msg] }, '极光').verified, false)
  assert.equal(orbitEvidence({ text, refs: [{ ...product, conflicts: ['无效'] }, dev] }).verified, false)
  assert.equal(orbitEvidence({ text: '共 18 支团队', refs: [product, dev] }).verified, false)
  assert.equal(
    orbitEvidence({ text, refs: [product, dev, { ...dev, text: '星桥开放 60 个账号' }] }).verified,
    false,
  )
  assert.equal(orbitEvidence({ text, refs: [product, dev, msg] }).verified, true)
  assert.equal(
    orbitEvidence({ text: '至多 14 支团队', refs: [{ ...product, text: '星桥每队 5 人' }, dev] })
      .verified,
    true,
  )
  assert.deepEqual(orbitEvidence({ text, refs: [msg] }).labels, { dev: '72 个账号' })
  assert.deepEqual(orbitEvidence({ text, refs: [] }).labels, {})
})

test('reset clears only the connected Space, verifies it and restarts all three conversations', async (t) => {
  const requests = [],
    prompts = []
  const space = 'demo-room'
  let oldConversation,
    cleared = false,
    result = 'error'
  const server = createApp({
    base: 'https://memory.invalid/v1',
    modelRequest: async (_, opts) => {
      prompts.push(JSON.parse(opts.body).messages)
      return Response.json({ choices: [{ message: { content: 'ok' } }] })
    },
    remote: async (url, opts) => {
      const path = url.split('/v1/')[1]
      const body = JSON.parse(opts.body)
      requests.push({ path, body })
      const ok = (data) => Response.json({ code: 0, data })
      switch (path) {
        case 'create/space':
          return ok({ space_id: space, space_name: 'Demo space' })
        case 'search/memory':
          return ok({
            project_detail_list: {
              messages: cleared
                ? [{ space_id: space, conversation_id: oldConversation, content: 'old input' }]
                : [],
            },
          })
        case 'add/message':
          oldConversation ??= body.conversation_id
          return ok({ success: true, task_id: 'job' })
        case 'get/status':
          return ok({
            status: 'completed',
            task_id: 'job',
            memory_views: { project: { memory_ids: ['topic_before'] } },
          })
        case 'delete/memory':
          if (result === 'error') return ok({ success: false })
          if (result === 'timeout') throw new Error('private data')
          cleared = result === 'ok'
          return ok({ success: true })
        case 'get/memory':
          if (result === 'no-confirm') return ok({ topic_detail_list: [] })
          return ok(
            cleared
              ? { total: 0, topic_detail_list: [] }
              : {
                  total: 1,
                  topic_detail_list: [
                    { id: 'topic_before', space_id: space, topic_name: 'prior topic' },
                  ],
                },
          )
        default:
          assert.fail(path)
      }
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  let cookie = ''
  const post = (path, body) =>
    fetch(origin + '/api/' + path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const state = async () =>
    (await (await fetch(origin + '/api/state', { headers: { cookie } })).json()).connection
  const model = { key: 'model-dummy', name: 'fixture', base: 'https://model.invalid/v1' }
  assert.equal((await post('reset', { space, confirm: true, revision: 0 })).status, 401)
  const connected = await post('connect', { key: 'memory-dummy', model })
  cookie = connected.headers.get('set-cookie').split(';')[0]
  const turn = { member: 'product', space, text: 'old input' }
  const first = await (await post('turn', turn)).json()
  const reset = { space, confirm: true, revision: first.revision }
  assert.equal((await post('reset', reset)).status, 400)
  const before = await (await post('refresh', { space })).json()
  assert.equal(before.records.length, 1)
  for (const bad of [{ space: 'other' }, { confirm: false }, { revision: 0 }]) {
    assert.equal((await post('reset', { ...reset, ...bad })).status, 409)
  }
  const deletes = () => requests.filter((r) => r.path === 'delete/memory')
  assert.equal(deletes().length, 0)
  for (const mode of ['error', 'timeout', 'nonempty', 'no-confirm']) {
    result = mode
    const count = deletes().length
    const failure = await post('reset', reset)
    assert.equal(failure.status, 400)
    assert.doesNotMatch(await failure.text(), /private data|memory-dummy/)
    assert.equal(deletes().length, count + 1)
    assert.deepEqual(await state(), before)
  }
  result = 'ok'
  const response = await post('reset', { ...reset, space_id: 'other', user_id: 'not-used', filter: {} })
  assert.equal(response.status, 200)
  const after = await response.json()
  assert.deepEqual(requests.slice(-2), [
    { path: 'delete/memory', body: { space_id: space } },
    { path: 'get/memory', body: { space_id: space, page: 1, size: 1 } },
  ])
  assert.deepEqual(after.space, before.space)
  assert.deepEqual(after.model, before.model)
  assert.equal(after.revision, first.revision + 1)
  assert.equal(after.issue, '')
  assert.equal(after.pending, false)
  assert.deepEqual(after.threads, blank().threads)
  assert.deepEqual(after.records, [])
  assert.deepEqual(after, await state())
  assert.equal((await post('reset', reset)).status, 409)
  assert.equal((await post('turn', { ...turn, revision: first.revision })).status, 409)
  assert.equal(
    (await post('turn', { ...turn, text: 'new input', revision: after.revision })).status,
    200,
  )
  assert.equal(prompts.length, 2)
  assert.doesNotMatch(JSON.stringify(prompts[1]), /old input/)
  assert.notEqual(requests.at(-1).body.conversation_id, oldConversation)
  assert.equal(requests.filter((r) => r.path === 'create/space').length, 1)
  assert.equal(requests.filter((r) => r.path === 'search/memory').length, 2)
  assert.equal(requests.filter((r) => r.path === 'add/message').length, 2)
})

test('an empty topic feed still clears the Space and renews every conversation', async () => {
  const calls = []
  const s = await connect(async (path, body) => {
    calls.push({ path, body })
    if (path === 'create/space') return { space_id: 'short-conversation' }
    if (path === 'delete/memory') return { success: true }
    if (path === 'get/memory') return { total: 0, topic_detail_list: [] }
    assert.fail(path)
  })
  const prior = s.conversations
  const people = s.users
  await resetSpace(s)
  assert.deepEqual(
    calls.slice(1).map((c) => c.path),
    ['delete/memory', 'get/memory'],
  )
  assert.deepEqual(people, s.users)
  for (const id of Object.keys(team)) assert.notEqual(s.conversations[id], prior[id])
})
