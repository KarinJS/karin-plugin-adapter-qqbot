import type { AdapterQQBot } from '@/core/adapter/base'
import { cacheJoinRequest } from '@/core/adapter/join-request-cache'
import { cacheUserProfile, clearGroupMemberProfile } from '@/core/adapter/profiles'
import { relationsFor } from '@/core/api/send-policy'
import { retiredGroupEvent } from '@/core/api/retired'
import {
  karin,
  SrcReply,
  segment,
  createGroupMemberAddNotice,
  createGroupMemberDelNotice,
  createGroupAdminChangedNotice,
  createFriendIncreaseNotice,
  createFriendDecreaseNotice,
  createGroupInviteRequest,
  createGroupApplyRequest,
} from 'node-karin'
import type {
  GroupAddRobotEvent,
  GroupDelRobotEvent,
  GroupMemberAddEvent,
  GroupMemberRemoveEvent,
  GroupMemberRoleChangeEvent,
  GroupMsgRejectEvent,
  GroupMsgReceiveEvent,
  GroupBotProactiveMsgChangeEvent,
  GroupBotRecvScopeChangeEvent,
  GroupBotPermissionChangeEvent,
  FriendAddEvent,
  FriendDelEvent,
  C2CMsgRejectEvent,
  C2CMsgReceiveEvent,
  GroupJoinRequestEvent,
} from '@/types/event'

/**
 * 机器人加入群聊事件
 * @param client 机器人实例
 * @param event 事件
 */
export const onGroupAddRobot = (client: AdapterQQBot, event: GroupAddRobotEvent) => {
  relationsFor(client.super.axios).restore('group', event.d.group_openid)
  const selfId = client.selfId
  const userId = event.d.op_member_openid
  const groupId = event.d.group_openid
  const contact = karin.contactGroup(groupId)
  const sender = karin.groupSender(selfId, 'member')
  const eventId = event.id
  const srcReply: SrcReply = (elements) => client.sendMsg(contact, [...elements, segment.pasmsg(eventId, 'event')])

  createGroupMemberAddNotice({
    contact,
    eventId,
    sender,
    srcReply,
    bot: client,
    rawEvent: event,
    time: event.d.timestamp,
    content: { operatorId: userId, targetId: selfId, type: 'invite' },
  })
}

/**
 * 机器人退出群聊事件
 * @param client 机器人实例
 * @param event 事件
 */
export const onGroupDelRobot = (client: AdapterQQBot, event: GroupDelRobotEvent) => {
  relationsFor(client.super.axios).invalidate('group', event.d.group_openid)
  const selfId = client.selfId
  const userId = event.d.op_member_openid
  const groupId = event.d.group_openid
  const contact = karin.contactGroup(groupId)
  const sender = karin.groupSender(selfId, 'unknown')
  const eventId = event.id
  const srcReply: SrcReply = (elements) => client.sendMsg(contact, [...elements, segment.pasmsg(eventId, 'event')])

  createGroupMemberDelNotice({
    contact,
    eventId,
    sender,
    srcReply,
    bot: client,
    rawEvent: event,
    time: event.d.timestamp,
    content: { operatorId: userId, targetId: selfId, type: 'kick' },
  })
}

/**
 * 群成员加入事件。
 *
 * QQ 官方仅下发加入成员，未提供操作人和加入方式；Karin 的通知模型要求
 * `type`，因此以 `approve` 表示已加入，并将 `operatorId` 留空。
 * 该事件不能作为 QQ 被动消息的 `event_id`，回复会按普通消息发送。
 *
 * @param client 机器人实例
 * @param event 官方群成员加入事件
 */
export const onGroupMemberAdd = (client: AdapterQQBot, event: GroupMemberAddEvent) => {
  const memberId = event.d.member_openid
  const contact = karin.contactGroup(event.d.group_openid)
  const sender = karin.groupSender(memberId, 'member')

  createGroupMemberAddNotice({
    contact,
    eventId: event.id,
    sender,
    srcReply: (elements) => client.sendMsg(contact, elements),
    bot: client,
    rawEvent: event,
    time: event.d.timestamp,
    content: { operatorId: '', targetId: memberId, type: 'approve' },
  })
}

/**
 * 群成员退出事件。
 *
 * QQ 官方仅下发退出成员，未提供操作人和退出原因；Karin 的通知模型要求
 * `type`，因此以 `leave` 表示成员已离开，并将 `operatorId` 留空。
 * 该事件不能作为 QQ 被动消息的 `event_id`，回复会按普通消息发送。
 *
 * @param client 机器人实例
 * @param event 官方群成员退出事件
 */
export const onGroupMemberRemove = (client: AdapterQQBot, event: GroupMemberRemoveEvent) => {
  const memberId = event.d.member_openid
  clearGroupMemberProfile(client, event.d.group_openid, memberId)
  const contact = karin.contactGroup(event.d.group_openid)
  const sender = karin.groupSender(memberId, 'unknown')

  createGroupMemberDelNotice({
    contact,
    eventId: event.id,
    sender,
    srcReply: (elements) => client.sendMsg(contact, elements),
    bot: client,
    rawEvent: event,
    time: event.d.timestamp,
    content: { operatorId: '', targetId: memberId, type: 'leave' },
  })
}

/** 机器人在群内升任或卸任管理员。 */
export const onGroupMemberRoleChange = (client: AdapterQQBot, event: GroupMemberRoleChangeEvent) => {
  const groupId = event.d.group_openid
  const memberId = event.d.member_openid
  const contact = karin.contactGroup(groupId)
  clearGroupMemberProfile(client, groupId, memberId)

  createGroupAdminChangedNotice({
    contact,
    eventId: event.id,
    sender: karin.groupSender(event.d.op_member_openid, 'unknown'),
    srcReply: (elements) => client.sendMsg(contact, elements),
    bot: client,
    rawEvent: event,
    time: event.d.timestamp,
    content: { targetId: memberId, isAdmin: event.d.member_role === 'admin' },
  })
}

/** @deprecated 已下线，改用 onGroupBotRecvScopeChange。 */
export const onGroupMsgReceive = (_client: AdapterQQBot, _event: GroupMsgReceiveEvent): never => {
  return retiredGroupEvent('GROUP_MSG_RECEIVE')
}

/** @deprecated 已下线，改用 onGroupBotRecvScopeChange。 */
export const onGroupMsgReject = (_client: AdapterQQBot, _event: GroupMsgRejectEvent): never => {
  return retiredGroupEvent('GROUP_MSG_REJECT')
}

/** 机器人群内主动消息开关变更。 */
export const onGroupBotProactiveMsgChange = (client: AdapterQQBot, event: GroupBotProactiveMsgChangeEvent) => {
  relationsFor(client.super.axios).setProactive('group', event.d.group_openid, event.d.allow_proactive_msg)
  const state = event.d.allow_proactive_msg ? '已开启' : '已关闭'
  client.logger(
    'mark',
    '群聊 ' + event.d.group_openid + ' 机器人主动消息权限' + state + ' 操作人: ' + event.d.op_member_openid
  )
}

/** 机器人群内消息接收范围变更。 */
export const onGroupBotRecvScopeChange = (client: AdapterQQBot, event: GroupBotRecvScopeChangeEvent) => {
  client.logger(
    'mark',
    '群聊 ' +
      event.d.group_openid +
      ' 机器人接收消息范围变更为 ' +
      event.d.recv_msg_setting +
      ' 操作人: ' +
      event.d.op_member_openid
  )
}

/** 机器人群内管理员权限项变更。 */
export const onGroupBotPermissionChange = (client: AdapterQQBot, event: GroupBotPermissionChangeEvent) => {
  const changes = event.d.changes.map(({ permission, enabled }) => permission + '=' + enabled).join(', ')
  client.logger(
    'mark',
    '群聊 ' + event.d.group_openid + ' 机器人管理员权限变更: ' + changes + ' 操作人: ' + event.d.op_member_openid
  )
}

/**
 * 好友添加事件
 * @param client 机器人实例
 * @param event 事件
 */
export const onFriendAdd = (client: AdapterQQBot, event: FriendAddEvent) => {
  const selfId = client.selfId
  const userId = event.d.openid
  relationsFor(client.super.axios).restore('friend', userId)
  const contact = karin.contactFriend(userId)
  const sender = karin.friendSender(userId, '')
  const eventId = event.id
  const srcReply: SrcReply = (elements) => client.sendMsg(contact, [...elements, segment.pasmsg(eventId, 'event')])

  createFriendIncreaseNotice({
    contact,
    eventId,
    sender,
    srcReply,
    bot: client,
    rawEvent: event,
    time: event.d.timestamp,
    content: { targetId: selfId },
  })
}

/**
 * 好友删除事件
 * @param client 机器人实例
 * @param event 事件
 */
export const onFriendDel = (client: AdapterQQBot, event: FriendDelEvent) => {
  relationsFor(client.super.axios).invalidate('friend', event.d.openid)
  const selfId = client.selfId
  const userId = event.d.openid
  const contact = karin.contactFriend(userId)
  const sender = karin.friendSender(userId, '')
  const eventId = event.id
  const srcReply: SrcReply = (elements) => client.sendMsg(contact, [...elements, segment.pasmsg(eventId, 'event')])

  createFriendDecreaseNotice({
    contact,
    eventId,
    sender,
    srcReply,
    bot: client,
    rawEvent: event,
    time: event.d.timestamp,
    content: { targetId: selfId },
  })
}

/**
 * 好友接受机器人主动消息
 * @param client 机器人实例
 * @param event 事件
 */
export const onC2CMsgReceive = (client: AdapterQQBot, event: C2CMsgReceiveEvent) => {
  const userId = event.d.openid
  relationsFor(client.super.axios).setProactive('friend', userId, true)
  client.logger('mark', `好友 ${userId} 已允许机器人主动发送消息`)
}

/**
 * 好友拒绝机器人主动消息
 * @param client 机器人实例
 * @param event 事件
 */
export const onC2CMsgReject = (client: AdapterQQBot, event: C2CMsgRejectEvent) => {
  const userId = event.d.openid
  relationsFor(client.super.axios).setProactive('friend', userId, false)
  client.logger('mark', `好友 ${userId} 已拒绝机器人主动发送消息`)
}

/** 用户申请加群事件 */
export const onGroupJoinRequest = (client: AdapterQQBot, event: GroupJoinRequestEvent) => {
  const eventId = event.id
  const contact = karin.contactGroup(event.d.group_openid)
  const srcReply: SrcReply = (elements) => client.sendMsg(contact, [...elements, segment.pasmsg(eventId, 'event')])
  const time = Date.parse(event.d.apply_at)

  /** 审批接口需要群 / 申请人 openid，而 Karin 只透传 join_request_id */
  cacheJoinRequest(client, event.d.join_request_id, {
    groupId: event.d.group_openid,
    memberId: event.d.member_openid,
  })
  if (event.d.username) cacheUserProfile(client, event.d.member_openid, { nick: event.d.username })
  if (event.d.member_openid === client.selfId) {
    createGroupInviteRequest({
      bot: client,
      time,
      eventId,
      contact,
      rawEvent: event,
      subEvent: 'groupInvite',
      sender: karin.groupSender(event.d.invited_by!, 'unknown'),
      srcReply,
      content: {
        inviterId: event.d.invited_by!,
        flag: event.d.join_request_id,
      },
    })
  } else {
    createGroupApplyRequest({
      bot: client,
      time,
      eventId,
      contact,
      rawEvent: event,
      subEvent: 'groupApply',
      sender: karin.groupSender(event.d.member_openid, 'unknown'),
      srcReply,
      content: {
        inviterId: event.d.invited_by ?? '',
        flag: event.d.join_request_id,
        groupId: event.d.group_openid,
        applierId: event.d.member_openid,
        reason: (() => {
          if (event.d.verify_info) {
            if (event.d.verify_info.method === 'admin_review_qa') {
              const reason = event.d.verify_info.review_qa_list[0]
              if (reason) return `问题: ${reason.question}\n答案: ${reason.answer}`
            } else {
              return event.d.verify_info.verify_message
            }
          }
          return ''
        })(),
      },
    })
  }
}
