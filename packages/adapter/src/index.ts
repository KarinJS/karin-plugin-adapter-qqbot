import { logger } from 'node-karin'
import { basename, config } from '@/utils'
import { log } from '@/utils/logger'
import { initQQBotAdapter } from '@/core/index'
import { createRouting } from '@/connection/routing'
import { registerWebRoutes } from '@/web'
import type { AdapterQQBot } from '@/core/adapter/base'

logger.info(`${logger.violet(`[插件:${config.pkg().version}]`)} ${logger.green(basename)} 初始化完成~`)

registerWebRoutes()
createRouting()

const bootstrap = async () => {
  try {
    await initQQBotAdapter()
  } catch (err) {
    log('error', '初始化适配器失败:', err)
  }
}

bootstrap()

export type { AdapterQQBot }
export type { SendQQMsg, SendQQGroupMsg, SendQQStreamMessageRequest, SuggestPrompt } from '@/core/api/types'
export { OpenAPIError } from '@/core/api/error'
export { QQBotApi } from '@/core/api'
