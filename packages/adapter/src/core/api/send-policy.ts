import { QQAPIBASEURL } from '@/core/constants/api'
import { retiredGroupEvent } from './retired'
import type { AxiosInstance } from './http'

type Scene = 'friend' | 'group'

export const assertAvailableEvent = (eventId: string): void => {
  const name = eventId.split(':', 1)[0]
  if (name === 'GROUP_MSG_RECEIVE' || name === 'GROUP_MSG_REJECT') retiredGroupEvent(name)
}

export const validateSuggestions = (
  scene: Scene,
  data: { msg_type?: number; input_state?: number; suggest_prompt?: unknown },
  stream = false
): void => {
  const prompts = data.suggest_prompt
  if (prompts === undefined) return
  if (scene !== 'friend' || (stream ? data.input_state !== 20 : data.msg_type !== 0 && data.msg_type !== 2)) {
    throw new TypeError('suggest_prompt 仅支持单聊文本、Markdown 或 input_state=20 的流式消息')
  }
  if (!Array.isArray(prompts) || prompts.length === 0 || prompts.length > 3) {
    throw new RangeError('suggest_prompt 不能为空，最多包含 3 条自动建议')
  }
  for (const prompt of prompts) {
    if (typeof prompt?.text !== 'string' || !prompt.text.trim() || Array.from(prompt.text).length > 20) {
      throw new RangeError('suggest_prompt 的 text 不能为空且最多 20 个字')
    }
  }
}

const requestTarget = ({ origin, pathname }: URL) => {
  if (origin !== QQAPIBASEURL) return
  const match = /^\/v2\/(users|groups)\/([^/]+)\/(.+?)\/*$/.exec(pathname)
  if (!match) return
  const scene: Scene = match[1] === 'users' ? 'friend' : 'group'
  return { scene, peer: match[2], endpoint: match[3] }
}

class Relations {
  private readonly unavailable = new Set<string>()
  private readonly passiveOnly = new Set<string>()
  clearProfile?: (scene: Scene, peer: string) => void

  canSendProactively(scene: Scene, peer: string): boolean {
    const key = `${scene}:${peer}`
    return !this.unavailable.has(key) && !this.passiveOnly.has(key)
  }

  assertCanSend(scene: Scene, peer: string, passive: boolean): void {
    const key = `${scene}:${peer}`
    if (this.unavailable.has(key)) {
      throw new Error(`${scene === 'friend' ? '好友' : '群'} ${peer} 的关系缓存已失效，关系重新建立前停止发送`)
    }
    if (!passive && this.passiveOnly.has(key)) {
      throw new Error(`${scene === 'friend' ? '好友' : '群'} ${peer} 已关闭主动消息，请使用被动回复`)
    }
  }

  assertSendRequest(path: string, body: unknown): void {
    const target = requestTarget(new URL(path, QQAPIBASEURL))
    if (!target) return
    const { scene, peer, endpoint } = target
    if (endpoint !== 'files' && endpoint !== 'messages' && endpoint !== 'stream_messages') return
    let payload = body
    if (typeof body === 'string' && body.trimStart().startsWith('{')) {
      try {
        payload = JSON.parse(body)
      } catch {
        return
      }
    }
    const data = (payload ?? {}) as Record<string, unknown>
    if (endpoint === 'files') {
      if (data.srv_send_msg === true) this.assertCanSend(scene, peer, false)
      return
    }
    if (typeof data.event_id === 'string') assertAvailableEvent(data.event_id)
    const continuingStream = endpoint === 'stream_messages' && !!data.stream_msg_id
    this.assertCanSend(scene, peer, continuingStream || !!(data.msg_id || data.event_id))
  }

  invalidate(scene: Scene, peer: string): void {
    if (!peer) return
    this.unavailable.add(`${scene}:${peer}`)
    this.passiveOnly.delete(`${scene}:${peer}`)
    this.clearProfile?.(scene, peer)
  }

  restore(scene: Scene, peer: string): void {
    this.unavailable.delete(`${scene}:${peer}`)
  }

  setProactive(scene: Scene, peer: string, allowed: boolean): void {
    const key = `${scene}:${peer}`
    if (allowed) this.passiveOnly.delete(key)
    else this.passiveOnly.add(key)
  }

  recordFailure(url: URL, code: number, queryUserId?: unknown): void {
    if (code === 40011036) {
      const userId = url.searchParams.get('user_id') ?? queryUserId
      if (typeof userId === 'string') this.invalidate('friend', userId)
      return
    }
    const target = requestTarget(url)
    if (!target) return
    const { scene, peer, endpoint } = target
    if (
      (code === 40011028 &&
        ['info', 'bot_state', 'announces', 'messages', 'stream_messages', 'files'].includes(endpoint)) ||
      (scene === 'friend' && (code === 40054004 || code === 40184001)) ||
      (scene === 'group' && (code === 40034101 || code === 40054003))
    ) {
      this.invalidate(scene, peer)
    } else if (
      (scene === 'friend' && (code === 40054013 || code === 40034035 || code === 40034102)) ||
      (scene === 'group' && code === 40034105)
    ) {
      this.setProactive(scene, peer, false)
    }
  }
}

const states = new WeakMap<AxiosInstance, Relations>()

export const relationsFor = (instance: AxiosInstance): Relations => {
  let relations = states.get(instance)
  if (!relations) {
    relations = new Relations()
    states.set(instance, relations)
  }
  return relations
}
