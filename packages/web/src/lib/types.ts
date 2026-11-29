export type MessageCacheLevel = 'minimal' | 'standard' | 'full'

export type ImageUploadChannel = 'external' | 'qqbot-media' | 'builtin' | 'fallback'

export const DEFAULT_IMAGE_UPLOAD_ORDER: readonly ImageUploadChannel[] = [
  'external',
  'qqbot-media',
  'builtin',
  'fallback',
]

export const normalizeImageUploadOrder = (input?: readonly ImageUploadChannel[] | null): ImageUploadChannel[] => {
  const valid = new Set<ImageUploadChannel>(DEFAULT_IMAGE_UPLOAD_ORDER)
  const result: ImageUploadChannel[] = []
  if (Array.isArray(input)) {
    for (const item of input) {
      if (valid.has(item) && !result.includes(item)) result.push(item)
    }
  }
  for (const item of DEFAULT_IMAGE_UPLOAD_ORDER) {
    if (!result.includes(item)) result.push(item)
  }
  return result
}

export interface BotConfig {
  appId: string
  secret: string
  qqEnable: boolean
  guildEnable: boolean
  guildMode: 0 | 1
  imageUploadOrder: ImageUploadChannel[]
  regex: { reg: string; rep: string }[]
  messageCache: {
    enable: boolean
    self: boolean
    level: MessageCacheLevel
    ttlHours: number
    maxRows: number
  }
  event: {
    type: 0 | 1 | 2
  }
}

export interface ConfigResponse {
  config: BotConfig[]
  defaults: BotConfig
  version: string
}

export interface BotStatus {
  appId: string
  online: boolean
  name: string
  avatar: string
  eventType: 0 | 1 | 2
}

export interface StatusResponse {
  bots: BotStatus[]
  uptime: number
  version: string
}

export type LoginStatus = 'pending' | 'completed' | 'expired' | 'cancelled' | 'failed'

export interface LoginSnapshot {
  taskId: string
  status: LoginStatus
  createdAt: number
  expiresAt: number
  appId?: string
  name?: string
  avatar?: string
  updated?: boolean
  message?: string
}

export interface LoginStartResponse extends LoginSnapshot {
  connectUrl: string
  qrCode: string
}
