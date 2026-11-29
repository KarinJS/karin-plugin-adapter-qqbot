import FormData from 'form-data'
import path from 'node:path'
import { karinToQQBot, common } from 'node-karin'
import {
  collectCommandEnterButtons,
  formatCommandEnterButtonNames,
  hasCommandEnterTextChain,
  normalizeQQBotButton,
} from './button-enter'
import { groupElements } from './grouping'
import { canSendGuildMarkdown, disableGuildMarkdown, isGuildMarkdownForbiddenError } from './guild-markdown'
import { resolvePreferredMediaSource } from './media-source'
import { buildMarkdownImageLine, imagesToMarkdown, splitMarkdownImages } from './text-to-md'
import type { FileToUrlExtra } from './media-source'
import { BUTTON_ONLY_MARKDOWN, KEYBOARD_MAX_BUTTONS_PER_ROW, KEYBOARD_MAX_ROWS } from '@/core/constants'
import type { Contact, ElementTypes, SendMsgResults } from 'node-karin'
import type { AdapterQQBot } from './base'
import type { Grouping } from './grouping'
import type { KeyboardRow, SendGuildMsg, SendGuildResponse } from '@/core/api/types'

/**
 * 处理频道场景（子频道 + 私信）的发送
 *
 * 频道的自定义 Markdown 目前仍需向 QQ 申请内邀开通（见
 * `api-docs/server-inter/message/type/markdown.md`），所以这里不靠用户配置开关，
 * 而是先乐观走 Markdown：被平台以权限类错误拒绝后记住这个 bot，本次立刻降级重发，
 * 之后的频道消息直接走普通消息通道。
 */
export const sendGuild = async (
  ctx: AdapterQQBot,
  contact: Contact<'guild' | 'direct'>,
  elements: ElementTypes[]
): Promise<SendMsgResults> => {
  const grouping = groupElements<'guild'>(contact.scene, elements)

  if (!canSendGuildMarkdown(ctx.selfId)) return sendGuildClassic(ctx, contact, grouping)

  try {
    return await sendGuildMarkdown(ctx, contact, grouping)
  } catch (err) {
    if (!isGuildMarkdownForbiddenError(err)) throw err

    /**
     * markdown 主消息一定是 items[0]，被拒时本次还没有任何消息发出去，
     * 因此可以安全地整条重发，不会出现重复消息。
     */
    if (disableGuildMarkdown(ctx.selfId)) {
      ctx.logger(
        'warn',
        '频道 Markdown 未开通（需向 QQ 申请内邀），已降级为普通消息发送；' +
          '本进程后续频道消息不再尝试 Markdown，开通后重启或改一次配置即可恢复'
      )
    }
    return sendGuildClassic(ctx, contact, grouping)
  }
}

/**
 * Markdown 通道
 */
const sendGuildMarkdown = async (
  ctx: AdapterQQBot,
  contact: Contact<'guild' | 'direct'>,
  grouping: Grouping<'guild'>
): Promise<SendMsgResults> => {
  const items: Array<SendGuildMsg | FormData> = []
  const lines: string[] = []

  if (grouping.text.length) lines.push(grouping.text.join(''))

  /**
   * 频道用的是 channel_id，不存在 QQ 上传接口要求的 group_openid / user_openid，
   * 所以只能标明执行发送的 bot，拿不出可用的上传会话。
   */
  const extra: FileToUrlExtra = { selfId: ctx.selfId, purpose: 'markdown' }

  // guild 场景：公网图片直接进 markdown，本地/base64 图片按当前机器人的图片上传渠道顺序解析
  if (grouping.guildImageUrls.length) {
    const mdImages = await imagesToMarkdown(grouping.guildImageUrls, extra)
    lines.push(...mdImages)
  }
  /** 走到 fallback（或无可用 URL 渠道）的本地图片，改走 file_image 单独发送。 */
  const fallbackImages: string[] = []
  for (const file of grouping.guildImageFiles) {
    const resolved = await resolvePreferredMediaSource(ctx, 'image', file, 'image.jpg', undefined, 'markdown')
    if (resolved.via === 'fallback') {
      fallbackImages.push(file)
      continue
    }
    lines.push(await buildMarkdownImageLine(resolved.source, '', resolved.size))
  }
  for (const markdown of grouping.markdowns) {
    for (const part of splitMarkdownImages(markdown.markdown)) {
      if (part.type === 'text') {
        const text = part.value.trim()
        if (text) lines.push(text)
        continue
      }
      const resolved = await resolvePreferredMediaSource(ctx, 'image', part.source, 'image.jpg', undefined, 'markdown')
      if (resolved.via === 'fallback') {
        fallbackImages.push(part.source)
        continue
      }
      /** 保留开发者写下的 alt 与显式尺寸，只替换图片来源 */
      lines.push(await buildMarkdownImageLine(resolved.source, part.alt, resolved.size))
    }
  }

  warnUnsupportedCommandEnterButtons(
    ctx,
    contact.scene,
    collectCommandEnterButtons(grouping.buttons, grouping.keyboards)
  )
  warnUnsupportedCommandEnterMarkdowns(
    ctx,
    contact.scene,
    grouping.markdowns.map((m) => m.markdown)
  )

  if (lines.length || grouping.buttons.length || grouping.keyboards.length) {
    const keyboard = buildKeyboard(grouping)
    const content = lines.length ? lines.join('\n') : BUTTON_ONLY_MARKDOWN
    items.push(ctx.super.guild.markdown({ content }, keyboard))
  }

  for (const file of fallbackImages) {
    items.push(await buildGuildImageItem(file))
  }

  if (!items.length) {
    items.push(ctx.super.guild.text('不支持发送的消息类型'))
  }

  return flushGuild(ctx, contact, grouping, items)
}

/**
 * 降级通道：频道 Markdown 权限不可用时使用。
 *
 * 文本走 content，图片按文档走 image / file_image 单独发送。这条通道不会产出任何
 * markdown 消息体——显式 `segment.markdown` 也一样：内嵌图片被拆出来单独发送，
 * 其余部分按普通文本下发。否则同一条消息只会再被平台以同样的权限错误拒绝一次。
 */
const sendGuildClassic = async (
  ctx: AdapterQQBot,
  contact: Contact<'guild' | 'direct'>,
  grouping: Grouping<'guild'>
): Promise<SendMsgResults> => {
  const items: Array<SendGuildMsg | FormData> = []
  const lines: string[] = []
  const images = [...grouping.guildImageUrls, ...grouping.guildImageFiles]

  if (grouping.text.length) lines.push(grouping.text.join(''))

  /** 频道 keyboard 只能挂在 markdown 消息体上，没有 markdown 就无处附着。 */
  if (grouping.buttons.length || grouping.keyboards.length) {
    ctx.logger('warn', '频道 Markdown 不可用，button / keyboard 无法发送，已跳过')
  }

  if (grouping.markdowns.length) {
    /** 内容没有丢，只是渲染成纯文本，用 debug 避免每条消息都刷一条 warn。 */
    ctx.logger('debug', '[sendGuild] Markdown 不可用，segment.markdown 已按普通文本发送，内嵌图片改为单独发送')
    for (const markdown of grouping.markdowns) {
      for (const part of splitMarkdownImages(markdown.markdown)) {
        if (part.type === 'text') {
          const text = part.value.trim()
          if (text) lines.push(text)
          continue
        }
        images.push(part.source)
      }
    }
  }

  const content = lines.join('\n').trim()
  if (content) items.push(ctx.super.guild.text(content))

  for (const image of images) {
    items.push(await buildGuildImageItem(image))
  }

  if (!items.length) {
    items.push(ctx.super.guild.text('不支持发送的消息类型'))
  }

  return flushGuild(ctx, contact, grouping, items)
}

const buildGuildImageItem = async (source: string): Promise<SendGuildMsg | FormData> => {
  if (/^https?:\/\//i.test(source)) return { type: 'image', image: source }

  const form = new FormData()
  form.append('file_image', await common.buffer(source, { http: false }), {
    filename: resolveImageFilename(source),
  })
  return form
}

const resolveImageFilename = (source: string): string => {
  const file = source.split(/[?#]/)[0] || ''
  const name = path.basename(file)
  return name.includes('.') ? name : 'image.jpg'
}

const buildKeyboard = (grouping: Grouping<'guild'>) => {
  const rows: KeyboardRow[] = []
  grouping.buttons.forEach((b) => rows.push(...karinToQQBot(b)))
  grouping.keyboards.forEach((k) => rows.push(...karinToQQBot(k)))
  const normalizedRows: KeyboardRow[] = []
  let id = 0

  for (const row of rows.slice(0, KEYBOARD_MAX_ROWS)) {
    const buttons = row.buttons
      .slice(0, KEYBOARD_MAX_BUTTONS_PER_ROW)
      .map((button) => normalizeQQBotButton(button, id++))
    if (buttons.length) normalizedRows.push({ buttons })
  }

  if (!normalizedRows.length) return undefined
  return { content: { rows: normalizedRows } }
}

/**
 * 频道消息不支持 `enter: true` 直发按钮，只输出提示，不拦截 keyboard 发送。
 *
 * @param ctx 适配器实例，用于输出日志。
 * @param scene 频道消息场景。
 * @param buttons 本次消息中的直发指令按钮。
 */
const warnUnsupportedCommandEnterButtons = (
  ctx: AdapterQQBot,
  scene: Contact<'guild' | 'direct'>['scene'],
  buttons: ReturnType<typeof collectCommandEnterButtons>
): void => {
  if (!buttons.length) return
  const names = formatCommandEnterButtonNames(buttons)
  const name = scene === 'guild' ? '频道' : '频道私信'
  ctx.logger('debug', `${name}不支持 enter: true 直接发送，按钮仍会按原样发送: ${names}`)
}

/**
 * 频道消息不支持 `<qqbot-cmd-enter>` 文本链，只输出提示，不拦截 markdown 发送。
 *
 * @param ctx 适配器实例，用于输出日志。
 * @param scene 频道消息场景。
 * @param markdowns 本次消息中的 markdown 内容。
 */
const warnUnsupportedCommandEnterMarkdowns = (
  ctx: AdapterQQBot,
  scene: Contact<'guild' | 'direct'>['scene'],
  markdowns: string[]
): void => {
  if (!markdowns.some(hasCommandEnterTextChain)) return
  const name = scene === 'guild' ? '频道' : '频道私信'
  ctx.logger('debug', `${name}不支持 <qqbot-cmd-enter> 直接发送，markdown 仍会按原样发送`)
}

const flushGuild = async (
  ctx: AdapterQQBot,
  contact: Contact<'guild' | 'direct'>,
  grouping: Grouping<'guild'>,
  items: Array<SendGuildMsg | FormData>
): Promise<SendMsgResults> => {
  const result = ctx.initSendMsgResults()
  const passive = buildPassiveGuild(grouping)
  const send =
    contact.scene === 'guild'
      ? (_peer: string, subPeer: string, item: SendGuildMsg | FormData) =>
          ctx.super.messages.sendChannelMsg(subPeer, item)
      : (peer: string, _subPeer: string, item: SendGuildMsg | FormData) => ctx.super.messages.sendDmsMsg(peer, item)

  for (const item of items) {
    passive(item)
    const res: SendGuildResponse = await send(contact.peer, contact.subPeer!, item)
    result.rawData.push(res)
  }
  return ctx.handleResponse(result)
}

/**
 * 解析频道/私信场景的被动回复来源。
 *
 * openclaw 的 qqbot 适配器对 channel/dm 也只传 `msg_id`。这里让显式
 * `segment.reply` 优先，其次使用事件入口追加的 pasmsg。
 *
 * @param grouping 已归类的消息段。
 * @returns 被动回复来源；没有可用来源时返回 undefined。
 */
const resolvePassiveGuild = (grouping: Grouping<'guild'>) => {
  if (grouping.reply.messageId) return { type: 'msg' as const, id: grouping.reply.messageId }
  if (grouping.pasmsg.id) return grouping.pasmsg
  return undefined
}

/**
 * 构造频道/私信被动消息附加器。
 *
 * @param grouping 已归类的消息段。
 * @returns 可直接修改发送体或 FormData 的附加函数。
 */
const buildPassiveGuild = (grouping: Grouping<'guild'>) => {
  const source = resolvePassiveGuild(grouping)
  if (!source?.id) return (_item: SendGuildMsg | FormData) => undefined

  if (source.type === 'event') {
    return (item: SendGuildMsg | FormData) => {
      if (item instanceof FormData) item.append('event_id', source.id)
      else item.event_id = source.id
    }
  }

  return (item: SendGuildMsg | FormData) => {
    if (item instanceof FormData) item.append('msg_id', source.id)
    else item.msg_id = source.id
  }
}
