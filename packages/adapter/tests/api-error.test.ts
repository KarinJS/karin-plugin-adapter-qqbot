import { describe, expect, it } from 'vitest'
import { getErrorMessage } from '@/core/api/error'

describe('group message recall error codes', () => {
  it.each([
    [40064009, '操作失败，消息已被其他成员撤回'],
    [40064010, '操作失败，消息已被本机器人撤回，无法重复操作'],
  ])('maps %i to the official description', (code, expected) => {
    expect(getErrorMessage(code)).toBe(expected)
  })
})