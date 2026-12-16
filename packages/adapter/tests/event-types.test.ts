import { describe, expect, it } from 'vitest'
import { EventEnum } from '@/types/event'
import type {
  GroupBotPermissionChangeEvent,
  GroupBotProactiveMsgChangeEvent,
  GroupBotRecvScopeChangeEvent,
  GroupMemberAddEvent,
  GroupMemberRoleChangeEvent,
} from '@/types/event'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Expect<T extends true> = T

type GroupMemberAddHasUserOpenid = 'user_openid' extends keyof GroupMemberAddEvent['d'] ? true : false
type GroupMemberAddMatchesDocs = Expect<Equal<GroupMemberAddHasUserOpenid, false>>

describe('event types', () => {
  it('matches the documented GROUP_MEMBER_ADD payload', () => {
    const matchesDocs: GroupMemberAddMatchesDocs = true
    expect(matchesDocs).toBe(true)
  })

  it('includes the group state and role events from API docs v1.55.0', () => {
    const roleChange: GroupMemberRoleChangeEvent = {
      op: 0,
      s: 1,
      t: EventEnum.GROUP_MEMBER_ROLE_CHANGE,
      id: 'role-event',
      d: {
        timestamp: 1796119332,
        group_openid: 'group-openid',
        member_openid: 'bot-openid',
        op_member_openid: 'operator-openid',
        member_role: 'admin',
        previous_member_role: 'member',
        admin_permissions: [{ permission: 'remove_member', group_authorized: true }],
      },
    }
    const proactiveChange: GroupBotProactiveMsgChangeEvent = {
      op: 0,
      s: 2,
      t: EventEnum.GROUP_BOT_PROACTIVE_MSG_CHANGE,
      id: 'proactive-event',
      d: {
        timestamp: 1796119332,
        group_openid: 'group-openid',
        bot_openid: 'bot-openid',
        op_member_openid: 'operator-openid',
        allow_proactive_msg: false,
        previous_allow_proactive_msg: true,
      },
    }
    const recvScopeChange: GroupBotRecvScopeChangeEvent = {
      op: 0,
      s: 3,
      t: EventEnum.GROUP_BOT_RECV_SCOPE_CHANGE,
      id: 'recv-scope-event',
      d: {
        timestamp: 1796119332,
        group_openid: 'group-openid',
        bot_openid: 'bot-openid',
        op_member_openid: 'operator-openid',
        recv_msg_setting: 'all',
        previous_recv_msg_setting: 'only_mention',
      },
    }
    const permissionChange: GroupBotPermissionChangeEvent = {
      op: 0,
      s: 4,
      t: EventEnum.GROUP_BOT_PERMISSION_CHANGE,
      id: 'permission-event',
      d: {
        timestamp: 1796119332,
        group_openid: 'group-openid',
        bot_openid: 'bot-openid',
        op_member_openid: 'operator-openid',
        changes: [{ permission: 'recall_others_message', enabled: true }],
      },
    }

    expect([roleChange, proactiveChange, recvScopeChange, permissionChange].map(({ t }) => t)).toEqual([
      EventEnum.GROUP_MEMBER_ROLE_CHANGE,
      EventEnum.GROUP_BOT_PROACTIVE_MSG_CHANGE,
      EventEnum.GROUP_BOT_RECV_SCOPE_CHANGE,
      EventEnum.GROUP_BOT_PERMISSION_CHANGE,
    ])
  })
})
