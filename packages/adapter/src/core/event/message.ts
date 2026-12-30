import { convertReferenceToKarin, convertToKarin, getMessageSceneIndex } from './conver'
import {
  karin,
  segment,
  senderGroup,
  createGroupMessage,
  createFriendMessage,
  createGroupPokeNotice,
  createPrivatePokeNotice,
  createGuildMessage,
  createDirectMessage,
} from 'node-karin'
import { log } from '@/utils/logger'
import {
  cacheGroupMemberProfile,
  cacheUserProfile,
  getGroupMemberProfile,
  getUserProfile,
} from '@/core/adapter/profiles'
import type { AdapterQQBot } from '@/core/adapter/base'
import type { C2CMsgEvent, DirectMsgEvent, GroupMsgEvent, GroupNudgeUser, GuildMsgEvent } from '@/types/event'
import type { Contact, ElementTypes, Sender } from 'node-karin'
import { relationsFor } from '@/core/api/send-policy'

/** 群消息事件转换选项。 */
interface GroupOptions {
  /** AT_MESSAGE 走 true；GROUP_MESSAGE 由 mentions.is_you 自动决定 */
  forceAtSelf: boolean
}

/** 写入 getMsg/getHistoryMsg 缓存所需的最小消息快照。 */
interface CacheMessagePayload {
  /** Karin 侧暴露的消息 ID。 */
  messageId: string
  /** 消息时间戳，单位毫秒。 */
  time: number
  /** 消息所在会话。 */
  contact: Contact
  /** 消息发送者。 */
  sender: Sender
  /** 已转换为 Karin 格式的消息段。 */
  elements: ElementTypes[]
}

/**
 * 把消息投递 SQLite 后台写入队列。
 *
 * 不等待数据库落库，避免缓存特性拖慢 Karin 消息事件下发。
 *
 * 关闭消息缓存时仍按 minimal 级落库最小 ID 映射行（msg_id/ref_idx）——
 * 撤回和引用解析没有任何内存映射，完全依赖数据库。
 *
 * @param client 当前 QQBot 适配器实例。
 * @param message 需要缓存的消息快照。
 * @param refIdx QQ `msg_idx` 引用索引，作为该消息的第二查询索引。
 */
const cacheMessage = (client: AdapterQQBot, message: CacheMessagePayload, refIdx?: string) => {
  const { enable, level } = client.cfg.messageCache
  client.messageStore
    .save(
      String(client.cfg.appId),
      { ...message, messageSeq: 0 },
      {
        refIdx,
        level: enable ? level : 'minimal',
      }
    )
    .catch((err) => log('warn', `[getMsg] 写入消息缓存失败: ${message.messageId}`, err))
}

/**
 * 写入引用消息上下文缓存。
 *
 * 引用上下文没有正式消息 ID 时，以 QQ 的 `ref_msg_idx` 建立只写入一次的缓存。
 *
 * @param client 当前 QQBot 适配器实例。
 * @param message 以 ref_msg_idx 作为 messageId 的引用消息快照。
 */
const cacheReference = (client: AdapterQQBot, message: CacheMessagePayload) => {
  if (!client.cfg.messageCache.enable) return
  client.messageStore
    .saveReferenceIfAbsent(String(client.cfg.appId), { ...message, messageSeq: 0 }, client.cfg.messageCache.level)
    .catch((err) => log('warn', `[getMsg] 写入引用上下文失败: ${message.messageId}`, err))
}

/**
 * 将 Karin 快速回复自动生成的当前消息引用 ID 转成 QQ 客户端可见引用 ID。
 *
 * Karin 核心只能根据 `e.message_id` 生成 `segment.reply(e.message_id)`；而 QQ 群/单聊
 * 的可见引用需要 `message_scene.ext` 里的 `msg_idx=REFIDX_xxx`。这里仅转换
 * `reply.messageId === ev.d.id` 的那一个自动引用段，保留 `ev.d.id` 作为 Karin 标准
 * messageId，避免影响 getMsg / recallMsg / 被动回复 msg_id 等主链路。
 */
const normalizeQuickReplyReference = (
  elements: ElementTypes[],
  sourceMessageId: string,
  referenceMessageId: string
): ElementTypes[] => {
  if (!sourceMessageId || !referenceMessageId) return elements

  let normalized = false
  return elements.map((element) => {
    if (!normalized && element.type === 'reply' && element.messageId === sourceMessageId) {
      normalized = true
      return segment.reply(referenceMessageId)
    }
    return element
  })
}

const pokeContent = (operatorId: string, targetId: string, action: string) => ({
  operatorId,
  targetId,
  action: action || '戳一戳',
  actionImage: '',
  suffix: '',
})

const groupPokeId = (client: AdapterQQBot, user: GroupNudgeUser): string => {
  const openid = user.member_openid || user.id
  return user.is_you || openid === client.selfSubId('id') ? client.selfId : openid
}

/**
 * 群消息（@机器人 / 普通消息合并入口）
 */
export const onGroupMsg = (client: AdapterQQBot, ev: GroupMsgEvent, opts: GroupOptions) => {
  const selfId = client.selfId
  const nudge = ev.d.message_type === 104 && ev.d.nudge?.from && ev.d.nudge.to ? ev.d.nudge : undefined
  const userId = nudge ? groupPokeId(client, nudge.from) : ev.d.author.member_openid || ev.d.author.id
  const groupId = ev.d.group_openid || ev.d.group_id || ''
  relationsFor(client.super.axios).restore('group', groupId)
  cacheUserProfile(client, userId, {
    nick: nudge?.from.username || ev.d.author.username || undefined,
    avatar: ev.d.author.avatar || undefined,
  })
  cacheGroupMemberProfile(client, groupId, userId, {
    card: nudge?.from.member_nickname ?? ev.d.author.member_nickname,
  })
  ev.d.mentions?.forEach((m) => {
    if (m.scope === 'all' || m.scope === 'everyone') return
    const memberId = m.member_openid || m.id
    cacheUserProfile(client, memberId, { nick: m.username || undefined })
    cacheGroupMemberProfile(client, groupId, memberId, { card: m.member_nickname })
  })
  const username = getUserProfile(client, userId)?.nick ?? client.nicknameCache.get(userId) ?? ''
  const member = getGroupMemberProfile(client, groupId, userId)
  const contact = karin.contactGroup(groupId)
  const sender = senderGroup({
    userId,
    nick: username,
    name: username,
    role: ev.d.author.member_role ?? 'unknown',
    card: member?.card,
  })
  const elements: ElementTypes[] = nudge
    ? [segment.text(ev.d.content)]
    : convertToKarin(selfId, ev, client.selfSubId('id'), { forceAtSelf: opts.forceAtSelf })
  const messageIndex = getMessageSceneIndex(ev.d.message_scene, 'msg_idx')
  const referenceIndex = getMessageSceneIndex(ev.d.message_scene, 'ref_msg_idx')
  // Karin 侧 messageId 保持 QQ 官方唯一 ID；msg_idx/REFIDX 只作为引用索引和查询 alias。
  const karinMessageId = ev.d.id

  if (referenceIndex) elements.unshift(segment.reply(referenceIndex))

  const time = Number(new Date(ev.d.timestamp).getTime() || ev.d.timestamp)
  cacheMessage(
    client,
    {
      messageId: karinMessageId,
      time,
      contact,
      sender,
      elements,
    },
    messageIndex && messageIndex !== referenceIndex ? messageIndex : undefined
  )

  const reference = ev.d.msg_elements?.find((item) => item.msg_idx === referenceIndex)
  if (reference && referenceIndex) {
    cacheReference(client, {
      messageId: referenceIndex,
      time,
      contact,
      sender: karin.groupSender('', 'member', reference.author?.username || ''),
      elements: convertReferenceToKarin(selfId, ev, client.selfSubId('id'), reference),
    })
  }

  if (nudge) {
    return createGroupPokeNotice({
      bot: client,
      eventId: ev.id,
      rawEvent: ev,
      time,
      contact,
      sender,
      content: pokeContent(userId, groupPokeId(client, nudge.to), nudge.action),
      srcReply: (elements) => client.sendMsg(contact, [...elements, segment.pasmsg(ev.d.id)]),
    })
  }

  const e = createGroupMessage({
    bot: client,
    elements,
    eventId: ev.id,
    messageId: karinMessageId,
    messageSeq: 0,
    rawEvent: ev,
    time,
    contact,
    sender,
    srcReply: (elements) =>
      client.srcReply(e, [
        ...normalizeQuickReplyReference(elements, karinMessageId, messageIndex),
        segment.pasmsg(ev.d.id),
      ]),
  })

  return e
}

/**
 * 单聊消息
 */
export const onFriendMsg = (client: AdapterQQBot, ev: C2CMsgEvent) => {
  const selfId = client.selfId
  const nudge = ev.d.message_type === 104 && ev.d.nudge?.from && ev.d.nudge.to ? ev.d.nudge : undefined
  const userId = nudge?.from.user_openid || nudge?.from.id || ev.d.author.user_openid || ev.d.author.id
  relationsFor(client.super.axios).restore('friend', userId)
  cacheUserProfile(client, userId, {
    nick: nudge?.from.username || ev.d.author.username || undefined,
    avatar: ev.d.author.avatar || undefined,
  })
  const username = getUserProfile(client, userId)?.nick ?? client.nicknameCache.get(userId) ?? ''
  const contact = karin.contactFriend(userId)
  const sender = karin.friendSender(userId, username)
  const elements: ElementTypes[] = nudge
    ? [segment.text(ev.d.content)]
    : convertToKarin(selfId, ev, client.selfSubId('id'))
  const messageIndex = getMessageSceneIndex(ev.d.message_scene, 'msg_idx')
  const referenceIndex = getMessageSceneIndex(ev.d.message_scene, 'ref_msg_idx')
  // Karin 侧 messageId 保持 QQ 官方唯一 ID；msg_idx/REFIDX 只作为引用索引和查询 alias。
  const karinMessageId = ev.d.id

  if (referenceIndex) elements.unshift(segment.reply(referenceIndex))

  const time = Number(new Date(ev.d.timestamp).getTime() || ev.d.timestamp)
  cacheMessage(
    client,
    {
      messageId: karinMessageId,
      time,
      contact,
      sender,
      elements,
    },
    messageIndex && messageIndex !== referenceIndex ? messageIndex : undefined
  )

  const reference = ev.d.msg_elements?.find((item) => item.msg_idx === referenceIndex)
  if (reference && referenceIndex) {
    cacheReference(client, {
      messageId: referenceIndex,
      time,
      contact,
      sender: karin.friendSender('', reference.author?.username || ''),
      elements: convertReferenceToKarin(selfId, ev, client.selfSubId('id'), reference),
    })
  }

  if (nudge) {
    return createPrivatePokeNotice({
      bot: client,
      eventId: ev.id,
      rawEvent: ev,
      time,
      contact,
      sender,
      content: pokeContent(userId, selfId, nudge.action),
      srcReply: (elements) => client.sendMsg(contact, [...elements, segment.pasmsg(ev.d.id)]),
    })
  }

  const e = createFriendMessage({
    bot: client,
    elements,
    eventId: ev.id,
    messageId: karinMessageId,
    messageSeq: 0,
    rawEvent: ev,
    time,
    contact,
    sender,
    srcReply: (elements) =>
      client.srcReply(e, [
        ...normalizeQuickReplyReference(elements, karinMessageId, messageIndex),
        segment.pasmsg(ev.d.id),
      ]),
  })

  return e
}

/**
 * 频道消息
 */
export const onChannelMsg = (client: AdapterQQBot, ev: GuildMsgEvent) => {
  const selfId = client.selfId
  const userId = ev.d.author.id
  const contact = karin.contact('guild', ev.d.guild_id, ev.d.channel_id)
  const sender = karin.groupSender(userId, 'unknown', ev.d.author.username || '')
  const elements = convertToKarin(selfId, ev, client.selfSubId('id'))
  const time = Number(new Date(ev.d.timestamp).getTime() || ev.d.timestamp)
  cacheMessage(client, {
    messageId: ev.d.id,
    time,
    contact,
    sender,
    elements,
  })

  const e = createGuildMessage({
    bot: client,
    elements,
    eventId: ev.id,
    messageId: ev.d.id,
    messageSeq: 0,
    rawEvent: ev,
    time,
    contact,
    sender,
    srcReply: (elements) => client.srcReply(e, [...elements, segment.pasmsg(ev.d.id)]),
  })

  return e
}

/**
 * 频道私信
 */
export const onDirectMsg = (client: AdapterQQBot, ev: DirectMsgEvent) => {
  const selfId = client.selfId
  const userId = ev.d.author.id
  const contact = karin.contact('direct', ev.d.guild_id, ev.d.channel_id)
  const sender = karin.friendSender(userId, ev.d.author.username || '')
  const elements = convertToKarin(selfId, ev, client.selfSubId('id'))
  const time = Number(new Date(ev.d.timestamp).getTime() || ev.d.timestamp)
  cacheMessage(client, {
    messageId: ev.d.id,
    time,
    contact,
    sender,
    elements,
  })

  const e = createDirectMessage({
    bot: client,
    elements,
    eventId: ev.id,
    messageId: ev.d.id,
    messageSeq: 0,
    rawEvent: ev,
    time,
    contact,
    sender,
    srcGuildId: ev.d.src_guild_id,
    srcReply: (elements) => client.srcReply(e, [...elements, segment.pasmsg(ev.d.id)]),
  })

  return e
}
