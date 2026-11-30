import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolvePreferredMediaSource } from '@/core/adapter/media-source'
import { prepareSelfMessageCache } from '@/core/adapter/self-message-cache'
import type { AdapterQQBot } from '@/core/adapter/base'
import type { ImageUploadChannel } from '@/types/config'

const mocks = vi.hoisted(() => ({
  hasHandler: false,
  fileToUrl: vi.fn(),
}))

vi.mock('node-karin', async () => {
  const actual = await vi.importActual<typeof import('node-karin')>('node-karin')
  return {
    ...actual,
    fileToUrl: mocks.fileToUrl,
    handler: {
      ...actual.handler,
      has: vi.fn(() => mocks.hasHandler),
    },
  }
})

vi.mock('@/utils/common', () => ({
  getImageSize: vi.fn().mockResolvedValue({ width: 1, height: 1 }),
}))

const createContext = (
  upload: ReturnType<typeof vi.fn>,
  logger = vi.fn(),
  options?: {
    imageUploadOrder?: ImageUploadChannel[]
    uploadForUrl?: ReturnType<typeof vi.fn>
  }
): AdapterQQBot =>
  ({
    selfId: 'bot-1',
    logger,
    cfg: options?.imageUploadOrder ? { imageUploadOrder: options.imageUploadOrder } : undefined,
    super: {
      mediaImages: { upload },
      ...(options?.uploadForUrl ? { media: { uploadForUrl: options.uploadForUrl } } : {}),
    },
  }) as unknown as AdapterQQBot

beforeEach(() => {
  mocks.hasHandler = false
  mocks.fileToUrl.mockReset()
})

describe('resolvePreferredMediaSource', () => {
  it('explains when a local image already has an external URL by the time it reaches the sender', async () => {
    mocks.fileToUrl.mockResolvedValue({ url: 'https://user.example/image', width: 2, height: 3 })
    const logger = vi.fn()
    const ctx = createContext(vi.fn(), logger)
    const { karin, segment } = await import('node-karin')
    const prepared = await prepareSelfMessageCache(ctx, karin.contactGroup('group-openid'), [
      segment.image('base64://iVBORw0KGgo='),
    ])
    expect(prepared.sendElements[0]).toMatchObject({ file: 'https://user.example/image' })
    expect(logger).toHaveBeenCalledWith('info', expect.stringMatching(/\[图片上传\].*external.*缓存/))
  })

  it('uses qqbot-media for a local markdown image when no fileToUrl handler exists', async () => {
    const upload = vi.fn().mockResolvedValue({
      image_id: 'image-1',
      url: 'qqbot-media://image/v1/token',
      ttl: 7776000,
    })
    const logger = vi.fn()

    await expect(
      resolvePreferredMediaSource(
        createContext(upload, logger),
        'image',
        'base64://iVBORw0KGgo=',
        undefined,
        { scene: 'user', peer: 'peer-1' },
        'markdown'
      )
    ).resolves.toEqual({
      source: 'qqbot-media://image/v1/token',
      via: 'qqbot-media',
      size: { width: 1, height: 1 },
    })

    expect(upload).toHaveBeenCalledWith('base64://iVBORw0KGgo=', undefined)
    expect(logger).toHaveBeenCalledWith('debug', expect.stringContaining('素材管理上传成功'))
    expect(logger).toHaveBeenCalledWith(
      'info',
      expect.stringContaining('[图片上传] 选择 qqbot-media（配置顺序 external > qqbot-media > builtin > fallback）')
    )
  })

  it('reports the user fileToUrl handler selection ahead of material management by default', async () => {
    mocks.hasHandler = true
    mocks.fileToUrl.mockResolvedValue({ url: 'https://user.example/image', width: 2, height: 3 })
    const upload = vi.fn()
    const logger = vi.fn()

    await expect(
      resolvePreferredMediaSource(
        createContext(upload, logger),
        'image',
        'base64://iVBORw0KGgo=',
        undefined,
        { scene: 'group', peer: 'group-1' },
        'markdown'
      )
    ).resolves.toEqual({
      source: 'https://user.example/image',
      via: 'file-to-url',
      size: { width: 2, height: 3 },
    })

    expect(upload).not.toHaveBeenCalled()
    expect(mocks.fileToUrl).toHaveBeenCalledTimes(1)
    expect(mocks.fileToUrl.mock.calls[0][3]).toMatchObject({ allowBuiltinFileToUrl: false })
    expect(logger).toHaveBeenCalledWith('info', expect.stringContaining('[图片上传] 选择 external'))
  })

  it('tries the built-in fileToUrl after material management fails', async () => {
    mocks.hasHandler = true
    mocks.fileToUrl.mockImplementation(
      async (_type: string, _source: string, _filename: string, extra: { allowBuiltinFileToUrl?: boolean }) => {
        if (extra.allowBuiltinFileToUrl) {
          return { url: 'https://builtin.example/image', width: 4, height: 5 }
        }
        return undefined
      }
    )
    const upload = vi.fn().mockRejectedValue(new Error('quota exceeded'))

    await expect(
      resolvePreferredMediaSource(
        createContext(upload),
        'image',
        'base64://iVBORw0KGgo=',
        undefined,
        { scene: 'group', peer: 'group-1' },
        'markdown'
      )
    ).resolves.toEqual({
      source: 'https://builtin.example/image',
      via: 'file-to-url',
      size: { width: 4, height: 5 },
    })

    expect(upload).toHaveBeenCalledTimes(1)
    expect(mocks.fileToUrl).toHaveBeenCalledTimes(2)
    expect(mocks.fileToUrl.mock.calls[0][3]).toMatchObject({ allowBuiltinFileToUrl: false })
    expect(mocks.fileToUrl.mock.calls[1][3]).toMatchObject({ allowBuiltinFileToUrl: true })
  })

  it('keeps the rich-media fallback when every markdown source fails', async () => {
    const upload = vi.fn().mockRejectedValue(new Error('quota exceeded'))

    await expect(
      resolvePreferredMediaSource(
        createContext(upload),
        'image',
        'base64://iVBORw0KGgo=',
        undefined,
        { scene: 'group', peer: 'group-1' },
        'markdown'
      )
    ).resolves.toEqual({
      source: 'base64://iVBORw0KGgo=',
      via: 'fallback',
    })
  })

  it('prioritizes qqbot-media ahead of user fileToUrl when configured first', async () => {
    mocks.hasHandler = true
    mocks.fileToUrl.mockResolvedValue({ url: 'https://user.example/image', width: 2, height: 3 })
    const upload = vi.fn().mockResolvedValue({
      image_id: 'image-1',
      url: 'qqbot-media://image/v1/priority',
      ttl: 7776000,
    })

    await expect(
      resolvePreferredMediaSource(
        createContext(upload, vi.fn(), {
          imageUploadOrder: ['qqbot-media', 'external', 'builtin', 'fallback'],
        }),
        'image',
        'base64://iVBORw0KGgo=',
        undefined,
        { scene: 'group', peer: 'group-1' },
        'markdown'
      )
    ).resolves.toEqual({
      source: 'qqbot-media://image/v1/priority',
      via: 'qqbot-media',
      size: { width: 1, height: 1 },
    })

    expect(upload).toHaveBeenCalledTimes(1)
    expect(mocks.fileToUrl).not.toHaveBeenCalled()
  })

  it('uses built-in chunk upload directly when builtin is ranked before external', async () => {
    mocks.hasHandler = true
    mocks.fileToUrl.mockResolvedValue({ url: 'https://user.example/image', width: 8, height: 9 })
    const upload = vi.fn()
    const uploadForUrl = vi.fn().mockResolvedValue({
      url: 'https://qq-chunk.example/temp.png',
      response: { ttl: 3600 },
    })

    await expect(
      resolvePreferredMediaSource(
        createContext(upload, vi.fn(), {
          imageUploadOrder: ['builtin', 'external', 'qqbot-media', 'fallback'],
          uploadForUrl,
        }),
        'image',
        'base64://iVBORw0KGgo=',
        undefined,
        { scene: 'group', peer: 'group-1' },
        'markdown'
      )
    ).resolves.toEqual({
      source: 'https://qq-chunk.example/temp.png',
      via: 'file-to-url',
      size: { width: 1, height: 1 },
    })

    expect(uploadForUrl).toHaveBeenCalledTimes(1)
    expect(mocks.fileToUrl).not.toHaveBeenCalled()
    expect(upload).not.toHaveBeenCalled()
  })

  it('stops at fallback immediately when fallback is placed before other channels', async () => {
    mocks.hasHandler = true
    mocks.fileToUrl.mockResolvedValue({ url: 'https://user.example/image', width: 2, height: 3 })
    const upload = vi.fn().mockResolvedValue({
      image_id: 'image-1',
      url: 'qqbot-media://image/v1/token',
      ttl: 7776000,
    })

    await expect(
      resolvePreferredMediaSource(
        createContext(upload, vi.fn(), {
          imageUploadOrder: ['fallback', 'external', 'qqbot-media', 'builtin'],
        }),
        'image',
        'base64://iVBORw0KGgo=',
        undefined,
        { scene: 'group', peer: 'group-1' },
        'markdown'
      )
    ).resolves.toEqual({
      source: 'base64://iVBORw0KGgo=',
      via: 'fallback',
    })

    expect(mocks.fileToUrl).not.toHaveBeenCalled()
    expect(upload).not.toHaveBeenCalled()
  })
})
