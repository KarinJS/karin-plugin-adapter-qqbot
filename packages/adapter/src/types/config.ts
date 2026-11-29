/**
 * 消息缓存存储分级。
 *
 * - minimal: 只存 ID 映射与引用关系（reply 段），撤回 / 引用解析可用，正文不落库；
 * - standard: 额外保存文本、表情与媒体本地路径，markdown 原文不落库；
 * - full: 全部可缓存消息段原样保存。
 */
export type MessageCacheLevel = 'minimal' | 'standard' | 'full'

/**
 * 图片上传获取 URL 的可排序渠道（对应渠道 2 / 3 / 4 / 5，渠道 1 为公网直连原样使用）。
 *
 * - external: 渠道 2，用户自定义的 fileToUrl 图床处理器；
 * - qqbot-media: 渠道 3，QQ 官方素材管理接口（产出 qqbot-media://）；
 * - builtin: 渠道 4，适配器内置的 QQ 分片上传临时图床；
 * - fallback: 渠道 5，QQ 富媒体上传兜底（独立富媒体消息发送）。
 */
export type ImageUploadChannel = 'external' | 'qqbot-media' | 'builtin' | 'fallback'

/** 默认图片上传渠道优先级：2 -> 3 -> 4 -> 5。 */
export const DEFAULT_IMAGE_UPLOAD_ORDER: readonly ImageUploadChannel[] = [
  'external',
  'qqbot-media',
  'builtin',
  'fallback',
]

/**
 * 单个 QQBot 配置
 */
export interface QQBotConfig {
  /** 机器人 ID */
  appId: string
  /** 机器人密钥 */
  secret: string
  /** 开启 QQ 场景能力（单聊 / 群聊） */
  qqEnable: boolean
  /** 开启频道场景能力 */
  guildEnable: boolean
  /** 频道场景模式 0 公域 / 1 私域 */
  guildMode: 0 | 1
  /** 图片上传获取 URL 的渠道优先级顺序（渠道 2 / 3 / 4 / 5） */
  imageUploadOrder: ImageUploadChannel[]
  /** 收到消息后对文本进行表达式处理 */
  regex: { reg: string | RegExp; rep: string }[]
  /** 消息缓存配置 */
  messageCache: {
    /** 是否启用数据库消息缓存，用于 bot.getMsg */
    enable: boolean
    /** 是否缓存机器人自己发送的消息 */
    self: boolean
    /** 存储分级，控制单条消息的落库体积 */
    level: MessageCacheLevel
    /** 缓存保留小时数；多个 bot 同时开启时取最大值 */
    ttlHours: number
    /** 消息缓存最大行数，超出后删除最旧；多个 bot 同时开启时取最大值 */
    maxRows: number
  }
  /** 事件接收配置 */
  event: {
    /** 接收方式 0 关闭 / 1 webhook / 2 ws */
    type: 0 | 1 | 2
  }
}

/** config.json */
export type Config = QQBotConfig[]
