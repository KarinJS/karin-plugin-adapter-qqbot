import axios, { AxiosError } from 'node-karin/axios'
import { log } from '@/utils/logger'
import { formatOpenAPIError, getOpenAPIErrorCode } from '@/core/api/error'
import { getUserAgent } from '@/utils/user-agent'
import { QQAPIBASEURL } from '@/core/constants'
import type { AxiosInstance } from 'node-karin/axios'

/**
 * 每个 appId 一份 token 状态
 */
interface TokenState {
  accessToken: string
  refresh: () => Promise<unknown>
  pending?: Promise<unknown>
  /** 刷新定时器，销毁 bot 时需要清理 */
  refreshTimer?: NodeJS.Timeout
}

const tokens = new Map<string, TokenState>()
const appIds = new WeakMap<AxiosInstance, string>()

const refreshOnce = (state: TokenState) => {
  state.pending ??= state.refresh().finally(() => {
    state.pending = undefined
  })
  return state.pending
}

export const refreshExpiredToken = async (instance: AxiosInstance, authorization?: unknown): Promise<boolean> => {
  const appId = appIds.get(instance)
  const state = appId && tokens.get(appId)
  if (!state) return false
  if (!authorization || authorization === `QQBot ${state.accessToken}`) await refreshOnce(state)
  return tokens.has(appId)
}

/** access_token 接口返回 */
interface AccessTokenResponse {
  access_token?: string
  expires_in?: number | string
  err_code?: number
  code?: number
  message?: string
}
/**
 * 拉取 access_token 并安排下一次刷新
 * - 提前 50s 刷新，防止边界过期
 * - 同一 appId 旧定时器会被清理，避免并发刷新链
 */
export const getAccessToken = async (
  appId: string,
  secret: string
): Promise<{ accessToken: string; expiresIn: number }> => {
  const prev = tokens.get(appId)
  let res
  try {
    const tokenurl = `${QQAPIBASEURL}/app/getAppAccessToken`
    res = await axios.post<AccessTokenResponse>(
      tokenurl,
      {
        appId: String(appId),
        clientSecret: secret,
      },
      {
        headers: { 'User-Agent': getUserAgent() },
      }
    )
  } catch (err) {
    if (axios.isAxiosError(err)) {
      const response = (err as AxiosError).response
      const status = response?.status ?? 0
      const data = response?.data as Record<string, unknown> | undefined
      const code = getOpenAPIErrorCode(data)
      const msg = typeof data?.message === 'string' ? data.message : undefined
      const detail = formatOpenAPIError(status, code, msg)
      log('error', `[${appId}] 获取 access_token 失败 | ${detail}`)
    } else {
      log('error', `[${appId}] 获取 access_token 失败:`, err)
    }
    throw err
  }

  /**
   * access_token 接口的业务错误即使失败也会返回 HTTP 200，必须优先检查
   * 响应体中的 code，不能只依赖 axios 的 HTTP 状态。
   */
  const code = getOpenAPIErrorCode(res.data)
  if (typeof code === 'number' && code !== 0) {
    const detail = formatOpenAPIError(200, code, res.data?.message)
    log('error', `[${appId}] 获取 access_token 失败 | ${detail}`)
    throw new Error(`获取 access_token 失败 | ${detail}`)
  }

  const accessToken = res.data?.access_token
  const expiresIn = Number(res.data?.expires_in)
  if (!accessToken || !expiresIn || Number.isNaN(expiresIn)) {
    throw new Error(`获取 access_token 失败: ${JSON.stringify(res.data)}`)
  }

  // 取出旧 state 清理定时器
  if (tokens.get(appId) !== prev) return { accessToken, expiresIn }
  if (prev?.refreshTimer) clearTimeout(prev.refreshTimer)

  const state: TokenState = { accessToken, refresh: () => getAccessToken(appId, secret) }
  tokens.set(appId, state)

  // 提前 50s 刷新，避免边界过期
  const delay = Math.max(5_000, expiresIn * 1000 - 50_000)
  state.refreshTimer = setTimeout(() => {
    refreshOnce(state).catch(() => {
      /* 错误已记录 */
    })
  }, delay)

  return { accessToken, expiresIn }
}

/**
 * 读取已缓存的 access_token
 */
export const getBotAccessToken = (appId: string): string | undefined => {
  return tokens.get(appId)?.accessToken
}

/**
 * 停止某个 bot 的 token 刷新（销毁 bot 时调用）
 */
export const stopTokenRefresh = (appId: string): void => {
  const state = tokens.get(appId)
  if (!state) return
  if (state.refreshTimer) clearTimeout(state.refreshTimer)
  tokens.delete(appId)
}

/**
 * 创建 axios 实例，自动从 tokens map 取最新 access_token
 */
export const createAxiosInstance = (appId: string) => {
  const instance = axios.create({
    baseURL: QQAPIBASEURL,
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': getUserAgent(),
    },
    timeout: 5500,
  })
  appIds.set(instance, appId)
  instance.interceptors.request.use((config) => {
    const token = tokens.get(appId)?.accessToken
    if (token) config.headers.Authorization = `QQBot ${token}`
    return config
  })
  return instance
}
