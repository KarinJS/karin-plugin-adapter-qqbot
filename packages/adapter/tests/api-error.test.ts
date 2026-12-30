import { describe, expect, it } from 'vitest'
import { getErrorMessage } from '@/core/api/error'

describe('OpenAPI error codes', () => {
  it.each([
    [40011039, '无权限执行该操作，需要平台超管权限'],
    [40064009, '操作失败，消息已被其他成员撤回'],
    [40064010, '操作失败，消息已被本机器人撤回'],
    [40134004, '管理员身份组成员数已达上限'],
    [40134005, '子频道管理员人数已达上限'],
  ])('maps %i to the official description', (code, expected) => {
    expect(getErrorMessage(code)).toBe(expected)
  })
})
