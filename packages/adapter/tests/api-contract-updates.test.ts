import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import axios from 'node-karin/axios'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { EventEnum } from '@/types/event'
import type { SendQQMsg, SendQQStreamMessageRequest } from '@/core/api/types'
import { cleanupTestSandbox, createBot } from './helpers/bot'

let originalCwd: string
let sandbox: string

beforeAll(() => {
  originalCwd = process.cwd()
  sandbox = mkdtempSync(join(tmpdir(), 'qqbot-api-contract-'))
  process.chdir(sandbox)
})

afterAll(() => cleanupTestSandbox(sandbox, originalCwd))

describe('QQ OpenAPI updates', () => {
  it.each([
    [201, 304023, 'audit-push'],
    [202, 304024, 'audit-reply'],
    [201, 40034120, undefined],
  ] as const)('keeps HTTP %i audit-success responses without retrying', async (status, code, auditId) => {
    let attempts = 0
    const transport = axios.create({
      baseURL: 'https://api.bot.qq.com',
      adapter: async (config) => {
        attempts += 1
        return {
          config,
          status,
          statusText: status === 202 ? 'Accepted' : 'Created',
          headers: {},
          data: {
            code,
            message: 'waiting for audit',
            ...(auditId ? { data: { message_audit: { audit_id: auditId } } } : {}),
          },
        }
      },
    })
    const { QQBotApi } = await import('@/core/api')

    const response = await new QQBotApi(transport).messages.sendFriendMsg('user', {
      msg_type: 0,
      content: '待审核消息',
    })

    expect(attempts).toBe(1)
    expect(response).toMatchObject({ code, ...(auditId ? { data: { message_audit: { audit_id: auditId } } } : {}) })
  })

  it('rejects all seven retired channel routes before transport', async () => {
    const { bot, requests } = await createBot(() => ({}))
    const retiredCalls = [
      () => bot.super.guilds.createGuildAnnouncement('guild', {}),
      () => bot.super.guilds.deleteGuildAnnouncement('guild', 'message'),
      () => bot.super.guilds.getScheduleList('channel'),
      () => bot.super.guilds.getSchedule('channel', 'schedule'),
      () => bot.super.guilds.createSchedule('channel', {}),
      () => bot.super.guilds.updateSchedule('channel', 'schedule', {}),
      () => bot.super.guilds.deleteSchedule('channel', 'schedule'),
    ]

    for (const call of retiredCalls) expect(call).toThrow('已下线')
    for (const [method, url] of [
      ['POST', '/guilds/guild/announces'],
      ['DELETE', '/guilds/guild/announces/message'],
      ['GET', '/channels/channel/schedules?since=1642076400000'],
      ['GET', 'https://api.bot.qq.com/channels/channel/schedules/schedule'],
      ['POST', 'channels/channel/schedules/'],
      ['PATCH', '/channels/channel/schedules/schedule'],
      ['DELETE', '/channels/channel/schedules/schedule'],
    ]) {
      await expect(bot.super.request.request({ method, url })).rejects.toThrow('已下线')
      await expect(bot.super.request.requestRaw({ method, url })).rejects.toThrow('已下线')
      await expect(bot.super.axios.request({ method, url })).rejects.toThrow('已下线')
    }
    await expect(
      bot.super.axios.get('schedules', { baseURL: 'https://api.bot.qq.com/channels/channel' })
    ).rejects.toThrow('已下线')
    expect(requests).toHaveLength(0)
  })

  it('keeps group announcements available and updates group event reply support', async () => {
    const { bot, requests } = await createBot(() => ({ announces: [] }))

    await expect(bot.super.groups.getGroupAnnouncementList('group')).resolves.toEqual({ announces: [] })
    await expect(
      bot.super.messages.sendGroupMsg('group', {
        msg_type: 0,
        content: 'reply',
        event_id: 'GROUP_MSG_RECEIVE:old-event',
      })
    ).rejects.toThrow('GROUP_MSG_RECEIVE 已下线')
    await expect(
      bot.super.messages.sendGroupMsg('group', {
        msg_type: 0,
        content: 'reply',
        event_id: 'GROUP_BOT_RECV_SCOPE_CHANGE:event',
      })
    ).resolves.toMatchObject({ announces: [] })
    expect(requests).toHaveLength(2)
    expect(requests[1].body).toMatchObject({ event_id: 'GROUP_BOT_RECV_SCOPE_CHANGE:event' })
  })

  it.each([EventEnum.GROUP_MSG_RECEIVE, EventEnum.GROUP_MSG_REJECT] as const)(
    'tolerates replayed %s events but rejects direct calls to retired handlers',
    async (name) => {
      const { bot, requests } = await createBot(() => ({}))
      const { dispatch } = await import('@/core/event/dispatcher')
      const { onGroupMsgReceive, onGroupMsgReject } = await import('@/core/event/notice')
      const event = {
        op: 0,
        s: 1,
        t: name,
        id: `${name}:legacy`,
        d: { timestamp: 1794902400, group_openid: 'group', op_member_openid: 'member' },
      } as const
      dispatch(bot, event)
      expect(bot.logger).toHaveBeenCalledWith('warn', expect.stringContaining('GROUP_BOT_RECV_SCOPE_CHANGE'))
      const call = () =>
        name === EventEnum.GROUP_MSG_RECEIVE
          ? onGroupMsgReceive(bot, { ...event, t: name })
          : onGroupMsgReject(bot, { ...event, t: name })
      expect(call).toThrow(`${name} 已下线，请改用 GROUP_BOT_RECV_SCOPE_CHANGE`)
      expect(requests).toHaveLength(0)
      await bot.super.messages.sendGroupMsg('group', bot.super.qq.text('正常消息'))
      expect(requests).toHaveLength(1)
    }
  )

  it('uses the scope change event for passive replies and rejects both retired events before uploading', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    const contact = karin.contactGroup('group-openid')
    const prepare = vi.spyOn(await import('@/core/adapter/self-message-cache'), 'prepareSelfMessageCache')
    try {
      for (const name of ['GROUP_MSG_RECEIVE', 'GROUP_MSG_REJECT']) {
        await expect(
          bot.sendMsg(contact, [segment.pasmsg(`${name}:old`, 'event'), segment.video('base64://dmlkZW8=')])
        ).rejects.toThrow(`${name} 已下线`)
      }
      expect(prepare).not.toHaveBeenCalled()
    } finally {
      prepare.mockRestore()
    }
    const eventId = 'GROUP_BOT_RECV_SCOPE_CHANGE:event'
    await bot.sendMsg(contact, [segment.text('已收到'), segment.pasmsg(eventId, 'event')])
    expect(requests).toHaveLength(1)
    expect(requests[0].body).toMatchObject({ event_id: eventId, msg_seq: expect.any(Number) })
    expect(requests[0].body).not.toHaveProperty('msg_id')
  })

  it('preserves opaque IDs and the legacy ordinary-send path for unsupported, non-retired events', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    const send = (id: string) =>
      bot.sendMsg(karin.contactGroup('group'), [segment.text('回复'), segment.pasmsg(id, 'event')])
    await send('opaque-event-id')
    await send('GROUP_MEMBER_ADD:unsupported')
    await expect(
      bot.super.request.post('/v2/groups/group/messages', JSON.stringify({ event_id: 'GROUP_MSG_REJECT:old' }))
    ).rejects.toThrow('GROUP_MSG_REJECT 已下线')
    expect(requests).toHaveLength(2)
    expect(requests[0].body).toMatchObject({ event_id: 'opaque-event-id', msg_seq: expect.any(Number) })
    expect(requests[1].body).not.toHaveProperty('event_id')
    expect(requests[1].body).not.toHaveProperty('msg_seq')
  })

  it('uses the last passive segment for both the reply ID and its type', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    await bot.sendMsg(karin.contactGroup('group'), [
      segment.text('被动回复'),
      segment.pasmsg('INTERACTION_CREATE:prior', 'event'),
      segment.pasmsg('source-message'),
    ])
    expect(requests).toHaveLength(1)
    expect(requests[0].body).toMatchObject({ msg_id: 'source-message', msg_seq: expect.any(Number) })
    expect(requests[0].body).not.toHaveProperty('event_id')
  })

  it('keeps plugin-defined parameters and response envelopes intact on raw requests', async () => {
    const response = { err_code: 40034025, trace_id: 'plugin-trace' }
    const { bot, requests } = await createBot(() => response)
    const body = { input_state: 12, event_id: 'PLUGIN_EVENT:opaque', extension: 'value' }
    const url = '/v2/users/user/stream_messages'
    await expect(bot.super.request.requestRaw({ url, method: 'post', data: body })).resolves.toMatchObject({
      status: 200,
      data: response,
    })
    await bot.super.axios.post(url, body)
    expect(requests.map((item) => item.body)).toEqual([body, body])
  })

  it('keeps the original text callback and SendQQMsg group calling conventions', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent' }))
    const messages: SendQQMsg[] = ['第一条', '第二条'].map(bot.super.qq.text)
    for (const body of messages) await bot.super.messages.sendGroupMsg('group', body)
    expect(requests.map((request) => request.body)).toEqual([
      { msg_type: 0, content: '第一条' },
      { msg_type: 0, content: '第二条' },
    ])
  })

  it('does not reinterpret custom origins or replay plugin writes with message-shaped data', async () => {
    const response = { err_code: 50011001 }
    const { bot, requests } = await createBot(() => response)
    const body = { msg_id: 'source', msg_seq: 1, plugin_field: 'value' }
    await expect(bot.super.request.post('/v2/plugin/action', body)).rejects.toMatchObject({ errCode: 50011001 })
    await expect(bot.super.request.post('https://example.com/v2/users/user/messages', body)).resolves.toEqual(response)
    await expect(bot.super.request.get('https://example.com/channels/channel/schedules')).resolves.toEqual(response)
    expect(requests).toHaveLength(3)
  })

  it('preserves legacy reply parameters and reports QQ validation errors without changing the request', async () => {
    const { bot, requests } = await createBot(() => ({ err_code: 40011021, trace_id: 'invalid-params' }))
    const invalid = { msg_id: 'message', event_id: 'INTERACTION_CREATE:event' }
    const message = { ...bot.super.qq.text('回复'), ...invalid }
    const regular = { ...bot.super.qq.text('召回'), msg_id: 'message', is_wakeup: true }
    const failure = { errCode: 40011021, traceId: 'invalid-params' }
    await expect(bot.super.messages.sendGroupMsg('group', message)).rejects.toMatchObject(failure)
    await expect(bot.super.messages.sendFriendMsg('user', message)).rejects.toMatchObject(failure)
    await expect(bot.super.messages.sendFriendStreamMsg('user', invalid)).rejects.toMatchObject(failure)
    await expect(bot.super.messages.sendFriendMsg('user', regular)).rejects.toMatchObject(failure)
    expect(requests.map((request) => request.body)).toEqual([message, message, invalid, regular])
  })

  it('allows the rest of an existing stream when new proactive sends are disabled', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'stream-id' }))
    const messages = bot.super.messages
    await messages.sendFriendStreamMsg('user', {
      input_state: 1,
      msg_id: 'message',
      is_wakeup: true,
      content_raw: '正文',
    })
    const { onC2CMsgReject } = await import('@/core/event/notice')
    onC2CMsgReject(bot, {
      op: 0,
      s: 1,
      t: EventEnum.C2C_MSG_REJECT,
      id: 'event',
      d: { timestamp: 1794902400, openid: 'user' },
    })
    const last: SendQQStreamMessageRequest = {
      input_state: 20,
      stream_msg_id: 'stream-id',
      index: 1,
      suggest_prompt: [{ text: '继续' }],
    }
    await messages.sendFriendStreamMsg('user', last)
    await expect(messages.sendFriendStreamMsg('user', { input_state: 1, content_raw: '新消息' })).rejects.toThrow(
      '已关闭主动消息'
    )
    expect(requests).toHaveLength(2)
    expect(requests[0].body).toMatchObject({ msg_id: 'message', is_wakeup: true })
    expect(requests[1].body).toEqual(last)
  })

  it('validates and sends automatic suggestions only in supported messages', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'message', timestamp: 1794902400 }))

    await bot.super.messages.sendFriendMsg('user', {
      msg_type: 0,
      content: '正文',
      suggest_prompt: [{ text: '继续了解' }, { text: '谢谢' }],
    })
    expect(requests[0].body).toMatchObject({ suggest_prompt: [{ text: '继续了解' }, { text: '谢谢' }] })
    await bot.super.messages.sendFriendStreamMsg('user', {
      input_state: 20,
      index: 2,
      content_raw: '',
      suggest_prompt: [{ text: '继续了解' }],
    })
    expect(requests[1].body).toMatchObject({ input_state: 20, suggest_prompt: [{ text: '继续了解' }] })
    await expect(
      bot.super.messages.sendFriendMsg('user', {
        msg_type: 0,
        content: '正文',
        suggest_prompt: [{ text: '这个自动建议文案长度已经超过二十个汉字限制请检查并缩短后再发送' }],
      })
    ).rejects.toThrow('最多 20 个字')
    await expect(
      bot.super.messages.sendFriendStreamMsg('user', {
        input_state: 11,
        index: 0,
        content_raw: '生成中',
        suggest_prompt: [{ text: '不支持' }],
      })
    ).rejects.toThrow('仅支持单聊文本、Markdown 或 input_state=20')
    expect(requests).toHaveLength(2)
  })

  it('allows three non-empty suggestions on Markdown and only the final stream frame', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'stream-id', timestamp: 1794902400 }))
    const suggestions = [{ text: '字'.repeat(20) }, { text: '第二个' }, { text: '第三个' }]
    const markdown = bot.super.qq.markdown({ content: '**正文**' }, undefined, suggestions)
    await bot.super.messages.sendFriendMsg('user', markdown)
    await bot.super.messages.sendFriendStreamMsg('user', { input_state: 11, index: 1, stream_msg_id: 'stream-id' })
    expect(requests[0].body).toMatchObject({ msg_type: 2, suggest_prompt: suggestions })
    expect(requests[1].body).toMatchObject({ input_state: 11 })
    await expect(bot.super.messages.sendGroupMsg('group', markdown)).rejects.toThrow('仅支持单聊')
    for (const prompts of [[], [{ text: '  ' }], [...suggestions, { text: '第四个' }]]) {
      await expect(bot.super.messages.sendFriendMsg('user', bot.super.qq.text('正文', prompts))).rejects.toThrow(
        'suggest_prompt'
      )
    }
    await expect(
      bot.super.messages.sendFriendStreamMsg('user', { input_state: 10, suggest_prompt: suggestions })
    ).rejects.toThrow('input_state=20')
    const media = { ...bot.super.qq.media('file-info'), suggest_prompt: suggestions }
    await expect(bot.super.messages.sendFriendMsg('user', media)).rejects.toThrow('suggest_prompt')
    expect(requests).toHaveLength(2)
  })

  it('turns HTTP 200 business failures into structured, non-retried errors', async () => {
    let attempts = 0
    const { bot } = await createBot(() => {
      attempts += 1
      return { err_code: 40011028, message: 'resource missing', trace_id: 'trace-test' }
    })

    await expect(bot.super.meta.getUserInfo('missing')).rejects.toMatchObject({
      errCode: 40011028,
      traceId: 'trace-test',
    })
    expect(attempts).toBe(1)
  })

  it('includes response-header TraceID in business error messages', async () => {
    const transport = axios.create({
      baseURL: 'https://api.bot.qq.com',
      adapter: async (config) => ({
        config,
        status: 200,
        statusText: 'OK',
        headers: { 'x-tps-trace-id': 'header-trace' },
        data: { err_code: 40011028, message: 'resource missing' },
      }),
    })
    const { QQBotApi } = await import('@/core/api')

    await expect(new QQBotApi(transport).meta.getUserInfo('missing')).rejects.toMatchObject({
      traceId: 'header-trace',
      message: expect.stringContaining('TraceID: header-trace'),
    })
  })

  it('prefers err_code over legacy code on non-2xx responses and keeps the trace ID', async () => {
    const { bot } = await createBot(() => ({}))
    const { AxiosError } = await import('node-karin/axios')
    const adapter = vi.fn(async (config) => {
      throw new AxiosError('Bad Request', 'ERR_BAD_REQUEST', config, undefined, {
        config,
        status: 400,
        statusText: 'Bad Request',
        headers: { 'x-tps-trace-id': 'header-trace' },
        data: { err_code: 11253, code: 50011001, trace_id: 'body-trace' },
      })
    })
    bot.super.axios.defaults.adapter = adapter
    await expect(bot.super.groups.getGroupMemberList('group')).rejects.toMatchObject({
      status: 400,
      errCode: 11253,
      traceId: 'body-trace',
      message: expect.stringContaining('应用无接口访问权限'),
    })
    expect(adapter).toHaveBeenCalledTimes(1)
  })

  it('reuses msg_id and msg_seq on all retries and stops after three retries', async () => {
    const { bot, requests } = await createBot(() => ({ err_code: 59999999, message: 'failed' }))
    const body = { ...bot.super.qq.text('回复'), msg_id: 'source', msg_seq: 7 }
    vi.useFakeTimers()
    try {
      await Promise.all([
        expect(bot.super.messages.sendFriendMsg('user', body)).rejects.toMatchObject({ errCode: 59999999 }),
        vi.runAllTimersAsync(),
      ])
      expect(requests.map((request) => request.body)).toEqual([body, body, body, body])
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['friend', 'group'] as const)('uses a single ordinary send for an invalid %s event ID', async (scene) => {
    const { bot, requests } = await createBot(({ body }) =>
      (body as { event_id?: string }).event_id ? { err_code: 40034025 } : { id: 'sent', timestamp: 1794902400 }
    )
    const { karin, segment } = await import('node-karin')
    const target = scene === 'friend' ? karin.contactFriend('user') : karin.contactGroup('group')
    const eventId = 'INTERACTION_CREATE:callback'
    const result = await bot.sendMsg(target, [segment.text('按钮回复'), segment.pasmsg(eventId, 'event')])
    expect(result.messageId).toBe('sent')
    expect(result.rawData).toHaveLength(1)
    expect(requests).toHaveLength(2)
    expect(requests[0].body).toMatchObject({ event_id: eventId, msg_seq: expect.any(Number) })
    expect(requests[1].body).toEqual({ msg_type: 2, markdown: { content: '按钮回复' } })
    await expect(
      bot.super.messages.sendGroupMsg('group', { ...bot.super.qq.text('插件直调'), event_id: eventId })
    ).rejects.toMatchObject({ errCode: 40034025 })
    expect(requests).toHaveLength(3)
  })

  it('does not turn a rejected event reply into an active message if proactive sends are disabled', async () => {
    const { bot, requests } = await createBot(({ url }) =>
      url.endsWith('/bot_state') ? { member_openid: 'bot', allow_proactive_msg: false } : { err_code: 40034025 }
    )
    const { karin, segment } = await import('node-karin')
    await bot.super.groups.getBotState('group')
    const send = (eventId: string) =>
      bot.sendMsg(karin.contactGroup('group'), [segment.text('按钮回复'), segment.pasmsg(eventId, 'event')])
    await expect(send('INTERACTION_CREATE:callback')).rejects.toMatchObject({ errCode: 40034025 })
    await expect(send('GROUP_MEMBER_ADD:unsupported')).rejects.toThrow('已关闭主动消息')
    expect(requests).toHaveLength(2)
    expect(requests[1].body).toHaveProperty('event_id', 'INTERACTION_CREATE:callback')
  })

  it.each([40034026, 40034145, 40034146, 305007, 49999999, 60000000])(
    'does not retry or turn a failed passive reply into an active send for %i',
    async (code) => {
      const { bot, requests } = await createBot(() => ({ err_code: code, message: '50011001 请重试' }))
      const { karin, segment } = await import('node-karin')
      const eventId = 'GROUP_BOT_RECV_SCOPE_CHANGE:event'
      await expect(
        bot.sendMsg(karin.contactGroup('group'), [segment.text('回复'), segment.pasmsg(eventId, 'event')])
      ).rejects.toMatchObject({ errCode: code })
      expect(requests).toHaveLength(1)
      expect(requests[0].body).toMatchObject({ event_id: eventId })
    }
  )

  it('retries server errors with a bounded backoff', async () => {
    vi.useFakeTimers()
    let attempts = 0
    const { bot } = await createBot(() => {
      attempts += 1
      return attempts === 1 ? { err_code: 50000001, message: 'temporary' } : { username: '好友', avatar: '' }
    })

    try {
      const pending = bot.super.meta.getUserInfo('user')
      await vi.runAllTimersAsync()
      await expect(pending).resolves.toMatchObject({ username: '好友' })
      expect(attempts).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not replay active sends or passive sends without an explicit sequence', async () => {
    const { bot, requests } = await createBot(() => ({ err_code: 50011001 }))
    const text = bot.super.qq.text('消息')
    await expect(bot.super.messages.sendFriendMsg('user', text)).rejects.toMatchObject({ errCode: 50011001 })
    await expect(bot.super.messages.sendGroupMsg('group', { ...text, msg_id: 'source' })).rejects.toMatchObject({
      errCode: 50011001,
    })
    expect(requests).toHaveLength(2)
  })

  it('refreshes access tokens on 40011027 and retries once', async () => {
    const post = vi
      .spyOn(axios, 'post')
      .mockResolvedValueOnce({ data: { access_token: 'old-token', expires_in: 3600 } } as never)
      .mockResolvedValueOnce({ data: { access_token: 'new-token', expires_in: 3600 } } as never)
    const { getAccessToken, createAxiosInstance, stopTokenRefresh } = await import('@/core/internal/axios')
    let attempts = 0
    try {
      await getAccessToken('refresh-app', 'secret')
      const instance = createAxiosInstance('refresh-app')
      instance.defaults.adapter = async (config) => ({
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: ++attempts === 1 ? { err_code: 40011027, message: 'expired' } : { username: '好友', avatar: '' },
      })
      const { QQBotApi } = await import('@/core/api')
      await expect(new QQBotApi(instance).meta.getUserInfo('user')).resolves.toMatchObject({ username: '好友' })
      expect(attempts).toBe(2)
      expect(post).toHaveBeenCalledTimes(2)
    } finally {
      stopTokenRefresh('refresh-app')
      post.mockRestore()
    }
  })

  it('invalidates only the affected peer and clears cached details on a missing relationship', async () => {
    const { bot, requests } = await createBot(({ url }) =>
      url.endsWith('/info') ? { err_code: 40011028 } : { id: 'sent', timestamp: 1794902400 }
    )
    const { cacheUserProfile, getUserProfile } = await import('@/core/adapter/profiles')
    cacheUserProfile(bot, 'peer', { nick: '旧昵称' })
    await expect(bot.super.meta.getUserInfo('peer')).rejects.toMatchObject({ errCode: 40011028 })
    expect(getUserProfile(bot, 'peer')).toBeUndefined()
    await expect(bot.super.messages.sendFriendMsg('peer', bot.super.qq.text('主动'))).rejects.toThrow('关系缓存已失效')
    await expect(bot.super.messages.sendGroupMsg('peer', bot.super.qq.text('群聊'))).resolves.toMatchObject({
      id: 'sent',
    })
    expect(requests).toHaveLength(2)
  })

  it('invalidates only the specified user for invalid user_id and never the whole group for member errors', async () => {
    const { bot, requests } = await createBot(({ url }) => {
      if (url.includes('user_id=')) return { err_code: 40011036 }
      if (url.endsWith('/members/member')) return { err_code: 40011028 }
      return { id: 'sent' }
    })
    const members = '/v2/groups/group/members'
    await expect(bot.super.request.get(members, { params: { user_id: 'user' } })).rejects.toMatchObject({
      errCode: 40011036,
    })
    await expect(bot.super.request.get(`${members}/member`)).rejects.toMatchObject({ errCode: 40011028 })
    const text = bot.super.qq.text('消息')
    await expect(bot.super.messages.sendFriendMsg('user', text)).rejects.toThrow('关系缓存已失效')
    await expect(bot.super.messages.sendGroupMsg('group', text)).resolves.toEqual({ id: 'sent' })
    expect(requests).toHaveLength(3)
  })

  it.each([40054013, 40034035, 40034102])(
    'stops proactive sends on %i but preserves passive replies and resumes on re-enable',
    async (code) => {
      let first = true
      const { bot, requests } = await createBot(() => {
        if (!first) return { id: 'sent', timestamp: 1794902400 }
        first = false
        return { err_code: code }
      })
      const { onC2CMsgReceive } = await import('@/core/event/notice')
      const text = bot.super.qq.text('消息')
      await expect(bot.super.messages.sendFriendMsg('user', text)).rejects.toMatchObject({ errCode: code })
      await expect(bot.super.messages.sendFriendMsg('user', text)).rejects.toThrow('已关闭主动消息')
      await bot.super.messages.sendFriendMsg('user', { ...text, msg_id: 'source', msg_seq: 1 })
      onC2CMsgReceive(bot, {
        op: 0,
        s: 1,
        t: EventEnum.C2C_MSG_RECEIVE,
        id: 'event',
        d: { timestamp: 1794902400, openid: 'user' },
      })
      await bot.super.messages.sendFriendMsg('user', text)
      expect(requests).toHaveLength(3)
    }
  )

  it('respects group proactive state for direct media and raw requests, independently of receive scope', async () => {
    let enabled = false
    const { bot, requests } = await createBot(({ url }) =>
      url.endsWith('/bot_state')
        ? { member_openid: 'bot', allow_proactive_msg: enabled, recv_msg_setting: 'all' }
        : { id: 'sent', timestamp: 1794902400 }
    )
    await bot.super.groups.getBotState('group')
    const path = '/v2/groups/group/messages'
    const text = bot.super.qq.text('消息')
    await expect(bot.super.request.post(path, text)).rejects.toThrow('已关闭主动消息')
    await expect(bot.super.axios.post(path, text)).rejects.toThrow('已关闭主动消息')
    await expect(
      bot.super.media.upload('group', 'group', 'image', 'https://example.com/pic.png', true)
    ).rejects.toThrow('已关闭主动消息')
    await bot.super.messages.sendGroupMsg('group', { ...text, event_id: 'GROUP_BOT_RECV_SCOPE_CHANGE:event' })
    enabled = true
    await bot.super.groups.getBotState('group')
    await bot.super.messages.sendGroupMsg('group', text)
    expect(requests).toHaveLength(4)
  })
})
