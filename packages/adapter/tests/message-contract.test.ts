import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanupTestSandbox, createBot } from './helpers/bot'
import { EventEnum } from '@/types/event'
import type { C2CMsgEvent, GroupMsgEvent } from '@/types/event'

let sandbox: string
let originalCwd: string

beforeAll(() => {
  originalCwd = process.cwd()
  sandbox = mkdtempSync(join(tmpdir(), 'qqbot-message-contract-'))
  process.chdir(sandbox)
})

afterAll(() => cleanupTestSandbox(sandbox, originalCwd))

const card = {
  type: 'tuwen' as const,
  content: {
    title: '活动邀请',
    description: '周末读书会',
    url: 'https://example.com/activity',
    pic_url: 'https://example.com/cover.png',
  },
}

describe('image upload channel selection', () => {
  it.each([
    { first: 'builtin', second: 'fallback', messageType: 2 },
    { first: 'fallback', second: 'builtin', messageType: 7 },
  ] as const)('reports $first for a local image when configured first', async ({ first, second, messageType }) => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-image', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    bot.cfg.imageUploadOrder = [first, second, 'external', 'qqbot-media']
    bot.cfg.messageCache.enable = false
    vi.spyOn(bot.super.media, 'uploadForUrl').mockResolvedValue({
      url: 'https://chunks.example/image.png?signature=private',
      response: { id: 'file-id', file_uuid: 'file-id', file_info: 'file-info', ttl: 60 },
    })
    vi.spyOn(bot.super.media, 'uploadFallback').mockResolvedValue({
      id: 'file-id',
      file_uuid: 'file-id',
      file_info: 'file-info',
      ttl: 60,
    })
    const file = 'base64://iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+WZ8YAAAAASUVORK5CYII='

    await bot.sendMsg(karin.contactGroup('group-openid'), [segment.image(file)])

    expect(requests).toHaveLength(1)
    expect(requests[0].body).toMatchObject({ msg_type: messageType })
    expect(bot.logger).toHaveBeenCalledWith(
      'info',
      expect.stringContaining(`[图片上传] 选择 ${first}（配置顺序 ${first} > ${second} > external > qqbot-media）`)
    )
    expect(vi.mocked(bot.logger).mock.calls.flat().join(' ')).not.toMatch(/base64:\/\/|signature=private/)
  })

  it('reports a direct image address even when fallback is configured first', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-image', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    bot.cfg.imageUploadOrder = ['fallback', 'external', 'qqbot-media', 'builtin']
    const url = 'https://images.example/image.png?signature=private'

    await bot.sendMsg(karin.contactFriend('user-openid'), [segment.markdown(`![图片 #1px #1px](${url})`)])

    expect(requests).toHaveLength(1)
    expect(requests[0].body).toMatchObject({ msg_type: 2, markdown: { content: expect.stringContaining(url) } })
    expect(bot.logger).toHaveBeenCalledWith('info', expect.stringContaining('[图片上传] 选择 public-url'))
    expect(vi.mocked(bot.logger).mock.calls.flat().join(' ')).not.toContain(url)
  })

  it('reports that a classic guild message sends images directly as attachments', async () => {
    const { bot, requests } = await createBot(
      () => ({ id: 'sent-image', timestamp: '2026-11-30T03:00:00Z' }),
      'classic-guild'
    )
    const { disableGuildMarkdown } = await import('@/core/adapter/guild-markdown')
    const { karin, segment } = await import('node-karin')
    disableGuildMarkdown(bot.selfId)
    const url = 'https://images.example/image.png'

    await bot.sendMsg(karin.contactGuild('guild-id', 'channel-id'), [segment.image(url)])

    expect(requests).toHaveLength(1)
    expect(requests[0].body).toEqual({ type: 'image', image: url })
    expect(bot.logger).toHaveBeenCalledWith('info', expect.stringContaining('[图片上传] 频道普通消息'))
  })

  it('reports a direct image address in a guild markdown message', async () => {
    const { bot, requests } = await createBot(
      () => ({ id: 'sent-image', timestamp: '2026-11-30T03:00:00Z' }),
      'guild-markdown'
    )
    const { karin, segment } = await import('node-karin')
    const url = 'https://images.example/image.png?signature=private'
    const size = vi.spyOn(await import('@/utils/common'), 'getImageSize').mockResolvedValue({ width: 1, height: 1 })
    try {
      await bot.sendMsg(karin.contactGuild('guild-id', 'channel-id'), [segment.image(url)])
    } finally {
      size.mockRestore()
    }

    expect(requests).toHaveLength(1)
    expect(requests[0].body).toMatchObject({ type: 'markdown', markdown: { content: expect.stringContaining(url) } })
    expect(bot.logger).toHaveBeenCalledWith('info', expect.stringContaining('[图片上传] 选择 public-url'))
    expect(vi.mocked(bot.logger).mock.calls.flat().join(' ')).not.toContain(url)
  })

  it.each([50056, 304036, 40034012, 40034127])(
    'downgrades the current and later guild messages on %i',
    async (code) => {
      let calls = 0
      const { bot, requests } = await createBot(() => {
        calls += 1
        return calls === 1 ? { err_code: code, message: 'markdown is unavailable' } : { id: 'classic-message' }
      }, `guild-permission-${code}`)
      const { karin, segment } = await import('node-karin')

      const result = await bot.sendMsg(karin.contactGuild('guild-id', 'channel-id'), [
        segment.text('需要 Markdown 权限'),
        segment.pasmsg('source-id'),
      ])

      expect(result.messageId).toBe('classic-message')
      expect(requests).toHaveLength(2)
      expect(requests[0].body).toMatchObject({ type: 'markdown', msg_id: 'source-id' })
      expect(requests[1].body).toEqual({ type: 'text', content: '需要 Markdown 权限', msg_id: 'source-id' })

      await bot.sendMsg(karin.contactGuild('guild-id', 'channel-id'), [segment.text('后续普通文本')])

      expect(requests).toHaveLength(3)
      expect(requests[2].body).toEqual({ type: 'text', content: '后续普通文本' })
    }
  )

  it.each([50041, 22009, 40011028])('does not infer Markdown permission from error %i text', async (code) => {
    const { bot, requests } = await createBot(() => ({ err_code: code, message: '[Code 50056] 不允许发送 markdown' }))
    const { karin, segment } = await import('node-karin')
    for (const text of ['第一条', '第二条']) {
      await expect(bot.sendMsg(karin.contactGuild('guild', 'channel'), [segment.text(text)])).rejects.toMatchObject({
        errCode: code,
      })
    }
    expect(requests).toHaveLength(2)
    expect(requests[1].body).toMatchObject({ type: 'markdown' })
  })
})

describe('official message request contracts', () => {
  it('keeps the keyboard and event fallbacks for legacy plugin errors', async () => {
    const { bot, requests } = await createBot(({ url }) => {
      if (url.endsWith('/files')) return { file_info: 'file-info' }
      return { id: 'sent', timestamp: 1794902400 }
    })
    const { karin, segment } = await import('node-karin')
    const send = vi.spyOn(bot.super.messages, 'sendGroupMsg')
    const contact = karin.contactGroup('group')
    send.mockRejectedValueOnce(new Error('[旧插件] QQ 发送失败：键盘样式参数错误'))
    await bot.sendMsg(contact, [
      segment.video('https://example.com/video.mp4'),
      segment.button([{ text: '帮助', data: '帮助' }]),
      segment.pasmsg('source-id'),
    ])
    send.mockRejectedValueOnce(new Error('[旧插件] QQ 发送失败：请求参数event_id无效'))
    await bot.sendMsg(contact, [segment.text('回复'), segment.pasmsg('INTERACTION_CREATE:callback', 'event')])
    expect(send).toHaveBeenCalledTimes(4)
    expect(requests[1].body).toMatchObject({ msg_type: 7, msg_id: 'source-id', media: { file_info: 'file-info' } })
    expect(requests[1].body).not.toHaveProperty('keyboard')
    expect(requests[2].body).toEqual({ msg_type: 2, markdown: { content: '回复' } })
  })

  it.each([304037, 305007, 40034029, 40034125])('removes only the rejected media keyboard on %i', async (code) => {
    const { bot, requests } = await createBot(({ url, body }) => {
      if (url.endsWith('/files')) return { file_info: 'file-info' }
      if ((body as { keyboard?: unknown }).keyboard) return { code }
      return { id: 'sent-media', timestamp: 1794902400 }
    })
    const { karin, segment } = await import('node-karin')
    const result = await bot.sendMsg(karin.contactGroup('group'), [
      segment.video('https://example.com/video.mp4'),
      segment.button([{ text: '帮助', data: '帮助' }]),
      segment.pasmsg('source-id'),
    ])
    expect(requests).toHaveLength(3)
    expect(requests[1].body).toMatchObject({ msg_type: 7, keyboard: expect.any(Object), msg_id: 'source-id' })
    const withoutKeyboard = { ...(requests[1].body as Record<string, unknown>) }
    delete withoutKeyboard.keyboard
    expect(requests[2].body).toEqual(withoutKeyboard)
    expect(result.messageId).toBe('sent-media')
    expect(result.rawData).toHaveLength(1)
  })

  it('does not drop a keyboard when a different error merely mentions it', async () => {
    const { bot, requests } = await createBot(({ url }) =>
      url.endsWith('/files') ? { file_info: 'file-info' } : { err_code: 40034146, message: 'keyboard 305007' }
    )
    const { karin, segment } = await import('node-karin')
    await expect(
      bot.sendMsg(karin.contactGroup('group'), [
        segment.video('https://example.com/video.mp4'),
        segment.button([{ text: '帮助', data: '帮助' }]),
      ])
    ).rejects.toMatchObject({ errCode: 40034146 })
    expect(requests).toHaveLength(2)
  })

  it('keeps a group user mention in Markdown when the message also has an explicit reference', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-message', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')

    await bot.sendMsg(karin.contactGroup('group-openid'), [
      segment.reply('REFIDX_source-message'),
      segment.at('member-openid'),
      segment.text('本次选集已超时，请重新发送原链接'),
    ])

    expect(requests[0].body).toEqual({
      msg_type: 2,
      markdown: { content: '<qqbot-at-user id="member-openid" />本次选集已超时，请重新发送原链接' },
      message_reference: { message_id: 'REFIDX_source-message' },
    })
  })

  it('keeps the wakeup flag in C2C messages and strips it from group messages without changing the caller payload', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-message', timestamp: 1794902400 }))
    const body = { ...bot.super.qq.text('召回消息'), is_wakeup: true }

    await bot.super.messages.sendFriendMsg('user-openid', body)
    await bot.super.messages.sendGroupMsg('group-openid', body)
    expect(requests).toEqual([
      {
        method: 'post',
        url: '/v2/users/user-openid/messages',
        body: { msg_type: 0, content: '召回消息', is_wakeup: true },
      },
      { method: 'post', url: '/v2/groups/group-openid/messages', body: { msg_type: 0, content: '召回消息' } },
    ])
    expect(body.is_wakeup).toBe(true)
  })

  it.each([true, false])('preserves the nested Markdown image verification flag: %s', async (verify) => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-message', timestamp: 1794902400 }))
    const body = bot.super.qq.markdown({
      content: '![封面](https://example.com/cover.png)',
      force_verify_image_resource: verify,
    })
    await bot.super.messages.sendGroupMsg('group-openid', body)
    expect(requests[0].body).toEqual({
      msg_type: 2,
      markdown: { content: '![封面](https://example.com/cover.png)', force_verify_image_resource: verify },
    })
  })
})

describe('standard bot card messages', () => {
  it.each(['friend', 'group'] as const)('sends an official card through Karin JSON in %s', async (scene) => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    const contact = scene === 'friend' ? karin.contactFriend('user-openid') : karin.contactGroup('group-openid')
    const result = await bot.sendMsg(contact, [segment.json(JSON.stringify({ msg_type: 8, card }))])

    expect(result.messageId).toBe('sent-card')
    expect(requests).toEqual([
      {
        method: 'post',
        url: scene === 'friend' ? '/v2/users/user-openid/messages' : '/v2/groups/group-openid/messages',
        body: { msg_type: 8, card },
      },
    ])
  })

  it('also accepts the documented MessageCard object as the JSON payload', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    await bot.sendMsg(karin.contactFriend('user-openid'), [segment.json(JSON.stringify(card))])
    expect(requests[0].body).toEqual({ msg_type: 8, card })
  })

  it('sends card buttons separately instead of attaching the rejected keyboard field to msg_type=8', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    await bot.sendMsg(karin.contactGroup('group-openid'), [
      segment.json(JSON.stringify({ msg_type: 8, card })),
      segment.button([{ text: '帮助', data: '帮助' }]),
    ])
    const bodies = requests.map((request) => request.body)
    expect(bodies).toHaveLength(2)
    expect(bodies).toContainEqual({ msg_type: 8, card })
    expect(bodies).toContainEqual(expect.objectContaining({ msg_type: 2, keyboard: expect.any(Object) }))
  })

  it('caches its sent JSON content when full message caching is enabled', async () => {
    const { bot, savedMessages } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    const json = JSON.stringify({ msg_type: 8, card })
    await bot.sendMsg(karin.contactGroup('group-openid'), [segment.json(json)])
    expect(savedMessages).toContainEqual(
      expect.objectContaining({
        messageId: 'sent-card',
        elements: [expect.objectContaining({ type: 'json', data: json })],
      })
    )
  })

  it('rejects a recognizable card with invalid content before making an HTTP request', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    await expect(
      bot.sendMsg(karin.contactGroup('group-openid'), [
        segment.json(JSON.stringify({ msg_type: 8, card: { type: 'tuwen', content: { title: 1 } } })),
      ])
    ).rejects.toThrow('图文卡片')
    expect(requests).toHaveLength(0)
  })

  it.each([
    ['friend', 4],
    ['group', 50],
  ] as const)(
    'limits one batch of %s passive replies to the documented maximum of %i messages',
    async (scene, limit) => {
      const { bot, requests } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
      const { karin, segment } = await import('node-karin')
      const contact = scene === 'friend' ? karin.contactFriend('user-openid') : karin.contactGroup('group-openid')
      vi.mocked(bot.messageStore.get).mockResolvedValue({
        messageId: 'source-message',
        messageSeq: 0,
        time: Date.now(),
        contact,
        sender: karin.groupSender('user-openid', 'member', '用户'),
        elements: [],
      })
      await bot.sendMsg(contact, [
        ...Array.from({ length: limit + 1 }, () => segment.json(JSON.stringify({ msg_type: 8, card }))),
        segment.pasmsg('source-message'),
      ])
      expect(requests).toHaveLength(limit)
      expect(requests.map((request) => request.body)).toEqual(
        Array.from({ length: limit }, () =>
          expect.objectContaining({ msg_type: 8, msg_id: 'source-message', msg_seq: expect.any(Number) })
        )
      )
    }
  )

  it('uses group-message reply limits when privately replying 59 minutes after receiving the group message', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    const groupMessage = {
      messageId: 'group-source-message',
      messageSeq: 0,
      time: Date.now() - 59 * 60 * 1000,
      contact: karin.contactGroup('group-openid'),
      sender: karin.groupSender('member-openid', 'member', '成员'),
      elements: [],
    }
    vi.mocked(bot.messageStore.get).mockResolvedValue(groupMessage)

    await bot.sendMsg(karin.contactFriend('member-openid'), [
      ...Array.from({ length: 51 }, () => segment.json(JSON.stringify({ msg_type: 8, card }))),
      segment.pasmsg(groupMessage.messageId),
    ])

    expect(requests).toHaveLength(50)
    expect(requests.map((request) => request.url)).toEqual(Array(50).fill('/v2/users/member-openid/messages'))
    expect(requests.map((request) => request.body)).toEqual(
      Array.from({ length: 50 }, () =>
        expect.objectContaining({ msg_type: 8, msg_id: 'group-source-message', msg_seq: expect.any(Number) })
      )
    )
  })

  it('rejects private replies to a group message when the target is not its author', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    vi.mocked(bot.messageStore.get).mockResolvedValue({
      messageId: 'group-source-message',
      messageSeq: 0,
      time: Date.now(),
      contact: karin.contactGroup('group-openid'),
      sender: karin.groupSender('member-openid', 'member', '成员'),
      elements: [],
    })

    await expect(
      bot.sendMsg(karin.contactFriend('another-member-openid'), [
        segment.text('私聊回复'),
        segment.pasmsg('group-source-message'),
      ])
    ).rejects.toThrow('user_openid 必须是该群消息的发送者')
    expect(requests).toHaveLength(0)
  })

  it.each(['missing', 'unavailable'] as const)(
    'falls back to the private reply limit when the source cache is %s',
    async (cacheState) => {
      const { bot, requests } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
      const { karin, segment } = await import('node-karin')
      if (cacheState === 'unavailable')
        vi.mocked(bot.messageStore.get).mockRejectedValue(new Error('cache unavailable'))
      await bot.sendMsg(karin.contactFriend('member-openid'), [
        ...Array.from({ length: 6 }, () => segment.json(JSON.stringify({ msg_type: 8, card }))),
        segment.pasmsg('uncached-group-message'),
      ])
      expect(requests).toHaveLength(4)
      expect(bot.messageStore.get).toHaveBeenCalledWith('test-app', 'uncached-group-message')
      expect(
        requests.every((request) => (request.body as { msg_id?: string }).msg_id === 'uncached-group-message')
      ).toBe(true)
    }
  )

  it('shares reply sequence allocation across concurrent group and private sends', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    vi.mocked(bot.messageStore.get).mockResolvedValue({
      messageId: 'shared-source-message',
      messageSeq: 0,
      time: Date.now(),
      contact: karin.contactGroup('group-openid'),
      sender: karin.groupSender('member-openid', 'member', '成员'),
      elements: [],
    })
    const now = vi.spyOn(Date, 'now').mockReturnValue(0)
    const random = vi.spyOn(Math, 'random').mockReturnValue(65535 / 65536)
    try {
      await Promise.all([
        bot.sendMsg(karin.contactGroup('group-openid'), [
          segment.text('群回复'),
          segment.pasmsg('shared-source-message'),
        ]),
        bot.sendMsg(karin.contactFriend('member-openid'), [
          segment.text('私聊回复'),
          segment.pasmsg('shared-source-message'),
        ]),
      ])
      await bot.sendMsg(karin.contactGroup('group-openid'), [
        segment.text('再次回复'),
        segment.pasmsg('shared-source-message'),
      ])
    } finally {
      now.mockRestore()
      random.mockRestore()
    }
    const sequences = requests.map((request) => (request.body as { msg_seq: number }).msg_seq)
    expect(requests).toHaveLength(3)
    expect(new Set(sequences).size).toBe(3)
    expect(sequences.every((seq) => Number.isInteger(seq) && seq >= 0 && seq < 65536)).toBe(true)
  })

  it.each([40034128, 40034005, 40184001])(
    'propagates platform quota, expiry or friendship rejection (%i) without an active retry',
    async (code) => {
      const { bot, requests } = await createBot(() => {
        throw new Error('QQ rejected: ' + code)
      })
      const { karin, segment } = await import('node-karin')
      await expect(
        bot.sendMsg(karin.contactFriend('member-openid'), [
          segment.text('私聊回复'),
          segment.pasmsg('group-source-message'),
        ])
      ).rejects.toThrow(String(code))
      expect(requests).toHaveLength(1)
      expect(requests[0].body).toMatchObject({ msg_id: 'group-source-message' })
    }
  )

  it('allows the same number of active group cards without imposing the passive reply limit', async () => {
    const { bot, requests } = await createBot(() => ({ id: 'sent-card', timestamp: 1794902400 }))
    const { karin, segment } = await import('node-karin')
    await bot.sendMsg(
      karin.contactGroup('group-openid'),
      Array.from({ length: 6 }, () => segment.json(JSON.stringify({ msg_type: 8, card })))
    )
    expect(requests).toHaveLength(6)
  })
})

describe('received structured cards', () => {
  it.each([EventEnum.C2C_MESSAGE_CREATE, EventEnum.GROUP_MESSAGE_CREATE] as const)(
    'preserves ARK data as a Karin JSON element in %s',
    async (type) => {
      const { bot } = await createBot(() => ({}))
      const { convertToKarin } = await import('@/core/event/conver')
      const ark = {
        ark_type: 'tuwen',
        prompt: '活动邀请',
        fields: {
          title: '活动邀请',
          desc: '周末读书会',
          jump_url: 'https://example.com/activity',
          preview: 'https://example.com/cover.png',
        },
      }
      const event = {
        op: 0,
        s: 1,
        t: type,
        id: 'event',
        d: {
          id: 'message',
          author: { id: 'sender', bot: false },
          timestamp: '2026-11-17T08:00:00Z',
          group_openid: 'group-openid',
          content: '',
          message_type: 3,
          ark_data: ark,
        },
      } as C2CMsgEvent | GroupMsgEvent
      expect(convertToKarin(bot.selfId, event, 'bot-user-id')).toEqual([
        expect.objectContaining({ type: 'json', data: JSON.stringify(ark) }),
      ])
    }
  )

  it('uses the reference card data rather than the current message card', async () => {
    const { convertReferenceToKarin } = await import('@/core/event/conver')
    const quoted = { ark_type: 'feed', fields: { title: '引用的卡片' } }
    const event: C2CMsgEvent = {
      op: 0,
      s: 1,
      t: EventEnum.C2C_MESSAGE_CREATE,
      id: 'event',
      d: {
        id: 'message',
        timestamp: '2026-11-17T08:00:00Z',
        author: { id: 'sender' },
        content: '',
        message_type: 3,
        ark_data: { ark_type: 'feed', fields: { title: '当前卡片' } },
      },
    }
    expect(
      convertReferenceToKarin('app', event, 'bot', {
        msg_idx: 'REFIDX_quoted',
        content: '',
        message_type: 3,
        ark_data: quoted,
      })
    ).toEqual([expect.objectContaining({ type: 'json', data: JSON.stringify(quoted) })])
  })
})
