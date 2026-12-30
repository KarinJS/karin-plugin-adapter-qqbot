import { Stream } from 'node:stream'
import axios from 'node-karin/axios'
import lodash from 'node-karin/lodash'
import { formatOpenAPIError, getOpenAPIErrorCode, OpenAPIError } from './error'
import { QQAPIBASEURL } from '@/core/constants/api'
import { refreshExpiredToken } from '@/core/internal/axios'
import { assertAvailableRoute } from './retired'
import { relationsFor } from './send-policy'
import type { AxiosError, AxiosRequestConfig, AxiosResponse } from 'node-karin/axios'
import type { createAxiosInstance } from '@/core/internal/axios'

export type AxiosInstance = ReturnType<typeof createAxiosInstance>

const guardedClients = new WeakSet<AxiosInstance>()

const requestUrl = ({ url = '', baseURL, allowAbsoluteUrls }: AxiosRequestConfig): string => {
  if (!baseURL || baseURL === QQAPIBASEURL) return url
  return axios.getUri({ url, baseURL, allowAbsoluteUrls })
}

const checkRequest = (client: AxiosInstance, method = 'GET', path = '', body?: unknown) => {
  assertAvailableRoute(method, path)
  if (method.toUpperCase() === 'POST') relationsFor(client).assertSendRequest(path, body)
}

const successfulBusinessCodes = new Set([304023, 304024, 40034120, 40073003])

const isSuccessfulBusinessResponse = (status: number, code?: number): boolean => {
  return status === 201 || status === 202 || (status === 200 && code !== undefined && successfulBusinessCodes.has(code))
}

/**
 * 单次请求的可选配置。
 *
 * 这是 axios 请求配置的常用子集；需要完整能力时用
 * {@link Http.request} 或直接使用 `axios` 实例。
 */
export interface RequestOptions {
  /** 追加请求头，会与实例默认头合并 */
  headers?: Record<string, string>
  /** 超时毫秒数，默认取实例配置（5500ms） */
  timeout?: number
  /** query 参数，axios 会自动序列化后拼到 URL */
  params?: Record<string, unknown>
  /** 中断信号 */
  signal?: AbortSignal
  /** 响应类型，下载二进制时可传 `arraybuffer` */
  responseType?: AxiosRequestConfig['responseType']
}

/**
 * 把 {@link RequestOptions} 转为 axios 请求配置。
 *
 * @param options 请求可选配置。
 * @returns axios 请求配置。
 */
const toAxiosConfig = (options?: RequestOptions): AxiosRequestConfig => {
  if (!options) return {}
  const { headers, timeout, params, signal, responseType } = options
  return { headers, timeout, params, signal, responseType }
}

/**
 * 包装 axios 错误为可读多行 message
 * 如果响应中包含 QQ 官方错误码(err_code)，会自动映射为中文描述
 */
const formatError = (
  path: string,
  body: unknown,
  response: AxiosResponse | undefined,
  code: number | undefined,
  error?: AxiosError
): OpenAPIError => {
  const status = response?.status ?? 0
  const data = response?.data as Record<string, unknown> | undefined
  const headers = response?.headers
  const traceHeader = typeof headers?.get === 'function' ? headers.get('X-Tps-trace-ID') : headers?.['x-tps-trace-id']
  const traceId =
    typeof data?.trace_id === 'string' ? data.trace_id : typeof traceHeader === 'string' ? traceHeader : undefined
  const lines = ['[axios] 请求失败', `请求路径: ${path}`]
  if (body !== undefined) {
    lines.push(`请求数据: ${lodash.truncate(JSON.stringify(redactRequestData(body)), { length: 500 })}`)
  }
  if (response) {
    const message = typeof data?.message === 'string' ? data.message : undefined
    lines.push(`错误详情: ${formatOpenAPIError(status, code, message)}`)
    if (traceId) lines.push(`TraceID: ${traceId}`)
    lines.push(`响应数据: ${JSON.stringify(data)}`)
  } else if (error) {
    lines.push(`请求错误: ${[error.code, error.message].filter(Boolean).join(' | ')}`)
  }
  return new OpenAPIError(lines.join('\n'), status, code, traceId)
}

const delay = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds))

const canRetryServerError = (method: string, pathname: string, body: unknown): boolean => {
  if (method === 'GET' || method === 'HEAD') return true
  if (
    method !== 'POST' ||
    !/^\/v2\/(?:users\/[^/]+\/(?:stream_)?messages|groups\/[^/]+\/messages)\/?$/.test(pathname)
  ) {
    return false
  }
  if (!body || typeof body !== 'object' || !('msg_id' in body) || !('msg_seq' in body)) return false
  if ('event_id' in body && body.event_id) return false
  return typeof body.msg_id === 'string' && body.msg_id.length > 0 && Number.isInteger(body.msg_seq)
}

/**
 * 请求失败日志脱敏，避免富媒体 file_data/base64 被完整 stringify。
 * @param value 请求数据。
 * @returns 脱敏后的请求数据。
 */
const redactRequestData = (value: unknown): unknown => {
  if (!value || typeof value !== 'object') return value
  if (value instanceof Stream || Buffer.isBuffer(value)) return '<binary>'
  if (Array.isArray(value)) return value.map((item) => redactRequestData(item))

  const source = value as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(source)) {
    if (key === 'file_data' && typeof item === 'string') {
      result[key] = `<redacted ${item.length} chars>`
    } else {
      result[key] = redactRequestData(item)
    }
  }
  return result
}

/**
 * Http 基础类，子模块继承此类共享 axios 实例与错误格式化
 *
 * 各请求方法均为 `protected`，只供各领域 API 子类内部使用；
 * 需要给下游插件开放的裸请求入口见 {@link RequestApi}。
 */
export class Http {
  constructor(public readonly axios: AxiosInstance) {
    if (!axios.interceptors || guardedClients.has(axios)) return
    axios.interceptors.request.use((config) => {
      checkRequest(axios, config.method, requestUrl(config), config.data)
      return config
    })
    guardedClients.add(axios)
  }

  private async execute<T>(
    method: string,
    path: string,
    body: unknown,
    run: () => Promise<AxiosResponse<T>>,
    raw = false
  ): Promise<AxiosResponse<T>> {
    let serverRetries = 0
    let tokenRetried = false

    while (true) {
      if (!guardedClients.has(this.axios)) checkRequest(this.axios, method, path, body)
      let response: AxiosResponse<T> | undefined
      let requestError: AxiosError | undefined
      try {
        response = await run()
      } catch (err) {
        if (!axios.isAxiosError<T>(err) || axios.isCancel(err)) throw err
        requestError = err
        response = err.response
      }

      const errCode = getOpenAPIErrorCode(response?.data)
      if (
        response &&
        ((!requestError && (raw || !errCode)) || isSuccessfulBusinessResponse(response.status, errCode))
      ) {
        return response
      }

      const config = response?.config ?? requestError?.config
      const url = new URL(config?.url ? requestUrl(config) : path, QQAPIBASEURL)
      if (url.origin !== QQAPIBASEURL) {
        if (response && !requestError) return response
        throw formatError(path, body, response, errCode, requestError)
      }
      const replayable = !config?.signal?.aborted && !(body instanceof Stream)
      if (errCode === 40011027 && !tokenRetried && replayable) {
        tokenRetried = await refreshExpiredToken(this.axios, config?.headers?.Authorization)
        if (tokenRetried) continue
      }

      if (
        errCode !== undefined &&
        errCode >= 50000000 &&
        errCode <= 59999999 &&
        serverRetries < 3 &&
        replayable &&
        canRetryServerError(method, url.pathname, body)
      ) {
        await delay(1000 * 2 ** serverRetries + Math.floor(Math.random() * 1000))
        serverRetries += 1
        continue
      }
      if (errCode) relationsFor(this.axios).recordFailure(url, errCode, config?.params?.user_id)
      throw formatError(path, body, response, errCode, requestError)
    }
  }

  protected async get<T>(path: string, options?: RequestOptions): Promise<T> {
    const { data } = await this.execute('GET', path, undefined, () => this.axios.get(path, toAxiosConfig(options)))
    return data
  }

  protected async post<T>(path: string, body: unknown = {}, options?: RequestOptions): Promise<T> {
    const { data } = await this.execute('POST', path, body, () => this.axios.post(path, body, toAxiosConfig(options)))
    return data
  }

  protected async put<T>(path: string, body: unknown = {}, options?: RequestOptions): Promise<T> {
    const { data } = await this.execute('PUT', path, body, () => this.axios.put(path, body, toAxiosConfig(options)))
    return data
  }

  protected async patch<T>(path: string, body: unknown = {}, options?: RequestOptions): Promise<T> {
    const { data } = await this.execute('PATCH', path, body, () => this.axios.patch(path, body, toAxiosConfig(options)))
    return data
  }

  protected async delete<T>(path: string, options?: RequestOptions): Promise<T> {
    const { data } = await this.execute('DELETE', path, undefined, () =>
      this.axios.delete(path, toAxiosConfig(options))
    )
    return data
  }

  /**
   * 任意 method 的裸请求，返回响应体。
   *
   * @param config axios 请求配置，`url` 相对 `baseURL`。
   * @returns 响应体 `data`。
   */
  protected async request<T>(config: AxiosRequestConfig): Promise<T> {
    const method = String(config.method ?? 'GET').toUpperCase()
    const { data } = await this.execute(method, config.url ?? '', config.data, () => this.axios.request<T>(config))
    return data
  }

  /**
   * 任意 method 的裸请求，返回完整 axios 响应。
   *
   * 需要读取响应头或状态码时使用。
   *
   * @param config axios 请求配置，`url` 相对 `baseURL`。
   * @returns 完整 axios 响应。
   */
  protected async requestRaw<T>(config: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    const method = String(config.method ?? 'GET').toUpperCase()
    return this.execute(method, config.url ?? '', config.data, () => this.axios.request<T>(config), true)
  }
}
