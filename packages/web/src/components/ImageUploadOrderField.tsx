import { GripVertical } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { getReleaseVelocity, pushFlickSample, type FlickSample } from '@/lib/flick'
import { getInsertionIndex, moveItem, sampleReturnSpring } from '@/lib/imageUploadOrderDrag'
import { DEFAULT_IMAGE_UPLOAD_ORDER, type ImageUploadChannel } from '@/lib/types'
import { prefersReducedMotion, UI_MOTION_DURATION } from '@/lib/uiMotion'
import { animateProgress } from '@/lib/waapi'

const labels: Record<ImageUploadChannel, string> = {
  external: '外部图床',
  'qqbot-media': '官方素材管理',
  builtin: '内置图床',
  fallback: 'QQ 富媒体上传',
}

const BADGE_CLASS =
  'flex h-full min-h-11 items-center gap-1.5 rounded-[inherit] border bg-surface px-2 py-1.5 text-left text-[0.8125rem]/[1.25] font-medium text-foreground wrap-anywhere transition-[border-color] duration-150 ease-[ease]'
const DRAG_SURFACE_CLASS = 'touch-none select-none [-webkit-touch-callout:none]'

const DRAG_THRESHOLD = 10
const SHIFT_DURATION = 180
const translate = (x: number, y: number) => `translate3d(${x}px, ${y}px, 0)`
const settleTo = (element: HTMLElement, x: number, y: number, slot: DOMRect) => {
  const target = translate(x - slot.left, y - slot.top)
  if (element.style.transform === target) return
  const from = getComputedStyle(element).transform
  for (const animation of element.getAnimations()) animation.cancel()
  element.style.transform = target
  if (!prefersReducedMotion()) {
    element.animate([{ transform: from }, { transform: target }], {
      duration: SHIFT_DURATION,
      easing: getComputedStyle(element).getPropertyValue('--ease-quart-out').trim(),
    })
  }
}

interface Drag {
  channel: ImageUploadChannel
  pointerId: number
  capture: HTMLElement
  startX: number
  startY: number
  offsetX: number
  offsetY: number
  width: number
  height: number
  active: boolean
  preview: number | null
  samplesX: FlickSample[]
  samplesY: FlickSample[]
}

interface Props {
  value: readonly ImageUploadChannel[]
  onChange: (value: ImageUploadChannel[]) => void
  disabled?: boolean
}

const BadgeContent = ({ channel }: { channel: ImageUploadChannel }) => (
  <>
    <GripVertical size={14} className='shrink-0 text-muted' aria-hidden='true' />
    <span>{labels[channel]}</span>
  </>
)

export const ImageUploadOrderField = ({ value, onChange, disabled }: Props) => {
  const hintId = useId()
  const field = useRef<HTMLOListElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const release = useRef<Animation | null>(null)
  const [floating, setFloating] = useState<ImageUploadChannel | null>(null)
  const [announcement, setAnnouncement] = useState('')

  useEffect(() => () => release.current?.cancel(), [])

  const readSlots = () =>
    Array.from(field.current?.children ?? [], (item) => ({
      channel: (item as HTMLElement).dataset.channel as ImageUploadChannel,
      rect: item.getBoundingClientRect(),
      card: item.firstElementChild as HTMLElement,
    }))

  const updateOrder = (channel: ImageUploadChannel, from: number, to: number) => {
    if (from === to) return
    onChange(moveItem(value, from, to))
    setAnnouncement(`${labels[channel]}已移到第 ${to + 1} 位`)
  }

  const hideOverlay = () => {
    overlay.current?.hidePopover()
    setFloating(null)
  }

  const startDrag = (event: PointerEvent<HTMLElement>, channel: ImageUploadChannel, catchOverlay = false) => {
    if (disabled || drag.current || !event.isPrimary || event.button !== 0) return

    const capture = event.currentTarget
    const rect = catchOverlay
      ? capture.getBoundingClientRect()
      : readSlots().find((slot) => slot.channel === channel)!.rect
    if (catchOverlay) {
      capture.style.transform = translate(rect.left, rect.top)
      release.current?.cancel()
      release.current = null
      event.preventDefault()
    }
    capture.setPointerCapture(event.pointerId)
    capture.dataset.pressed = 'true'
    drag.current = {
      channel,
      pointerId: event.pointerId,
      capture,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      active: catchOverlay,
      preview: null,
      samplesX: [{ t: event.timeStamp, value: event.clientX }],
      samplesY: [{ t: event.timeStamp, value: event.clientY }],
    }
  }

  const previewDrag = (current: Drag, clientX: number, clientY: number) => {
    const lift = overlay.current!
    const slots = readSlots()
    const from = value.indexOf(current.channel)
    const x = clientX - current.offsetX
    const y = clientY - current.offsetY
    const to = getInsertionIndex(
      field.current!.getBoundingClientRect(),
      slots.map((slot) => slot.rect),
      from,
      {
        x: clientX,
        y: clientY,
      },
      x + current.width / 2
    )
    lift.style.transform = translate(x, y)

    if (to !== current.preview) {
      current.preview = to
      const preview = to === null ? value : moveItem(value, from, to)
      for (const slot of slots) {
        if (slot.channel === current.channel) continue
        const target = slots[preview.indexOf(slot.channel)].rect
        settleTo(slot.card, target.left, target.top, slot.rect)
      }
    }
    return { x, y, to }
  }

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current
    if (!current || event.pointerId !== current.pointerId) return
    pushFlickSample(current.samplesX, event.clientX, event.timeStamp)
    pushFlickSample(current.samplesY, event.clientY, event.timeStamp)

    if (!current.active) {
      if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < DRAG_THRESHOLD) return
      current.active = true
      delete current.capture.dataset.pressed
      const lift = overlay.current!
      lift.style.width = `${current.width}px`
      lift.style.height = `${current.height}px`
      flushSync(() => setFloating(current.channel))
      lift.showPopover()
    }
    overlay.current!.dataset.tracking = 'true'
    previewDrag(current, event.clientX, event.clientY)
  }

  const finishDrag = (event: PointerEvent<HTMLElement> | KeyboardEvent<HTMLElement>, cancelled: boolean) => {
    const current = drag.current
    if (!current || ('pointerId' in event && event.pointerId !== current.pointerId)) return
    drag.current = null
    delete current.capture.dataset.pressed
    if (current.capture.hasPointerCapture(current.pointerId)) current.capture.releasePointerCapture(current.pointerId)
    if (!current.active) return

    const lift = overlay.current!
    delete lift.dataset.tracking
    const from = value.indexOf(current.channel)
    const drop = !cancelled && 'clientX' in event ? previewDrag(current, event.clientX, event.clientY) : null
    const to = cancelled ? from : (drop?.to ?? value.length - 1)
    const origin = drop ?? lift.getBoundingClientRect()
    const reduced = prefersReducedMotion()
    const before = new Map(readSlots().map(({ channel, card }) => [channel, card.getBoundingClientRect()]))

    flushSync(() => updateOrder(current.channel, from, to))

    // 把让位预览交给已提交的 DOM 顺序，动画从徽标实际显示的位置继续。
    const slots = readSlots()
    for (const { channel, card, rect } of slots) {
      const visual = before.get(channel)!
      for (const animation of card.getAnimations()) animation.cancel()
      card.style.transform = ''
      if (!reduced && channel !== current.channel && (visual.left !== rect.left || visual.top !== rect.top)) {
        card.animate(
          [{ transform: translate(visual.left - rect.left, visual.top - rect.top) }, { transform: 'none' }],
          {
            duration: SHIFT_DURATION,
            easing: getComputedStyle(card).getPropertyValue('--ease-quart-out').trim(),
          }
        )
      }
    }
    const target = slots[to].rect
    if (reduced || (origin.x === target.left && origin.y === target.top)) {
      hideOverlay()
      return
    }
    const vx = cancelled ? 0 : getReleaseVelocity(current.samplesX, event.timeStamp) * 1000
    const vy = cancelled ? 0 : getReleaseVelocity(current.samplesY, event.timeStamp) * 1000
    release.current = animateProgress(
      lift,
      (progress) => ({
        transform:
          progress === 1
            ? translate(target.left, target.top)
            : translate(
                sampleReturnSpring(origin.x, target.left, vx, progress * UI_MOTION_DURATION),
                sampleReturnSpring(origin.y, target.top, vy, progress * UI_MOTION_DURATION)
              ),
      }),
      (progress) => progress,
      UI_MOTION_DURATION,
      () => {
        release.current = null
        hideOverlay()
      }
    )
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, channel: ImageUploadChannel) => {
    if (event.key === 'Escape' && drag.current) {
      event.preventDefault()
      event.stopPropagation()
      finishDrag(event, true)
      return
    }
    const offset = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
    if (offset === undefined || drag.current) return
    event.preventDefault()
    release.current?.cancel()
    release.current = null
    if (floating) hideOverlay()
    const index = value.indexOf(channel)
    updateOrder(channel, index, Math.min(value.length - 1, Math.max(0, index + offset)))
  }

  const pointerHandlers = {
    onPointerMove,
    onPointerUp: (event: PointerEvent<HTMLElement>) => finishDrag(event, false),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => finishDrag(event, true),
    onLostPointerCapture: (event: PointerEvent<HTMLElement>) => finishDrag(event, true),
    onContextMenu: (event: MouseEvent<HTMLElement>) => event.preventDefault(),
  }
  const isDefault = DEFAULT_IMAGE_UPLOAD_ORDER.every((channel, index) => value[index] === channel)

  return (
    <div className='flex min-w-0 flex-col gap-2.5'>
      <div className='flex items-center justify-between gap-2'>
        <span className='text-xs font-medium'>渠道顺序</span>
        <button
          type='button'
          className='min-h-8 shrink-0 rounded-md px-2 text-xs text-muted focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45'
          disabled={disabled || isDefault}
          onClick={() => {
            release.current?.cancel()
            release.current = null
            if (floating) hideOverlay()
            onChange([...DEFAULT_IMAGE_UPLOAD_ORDER])
            setAnnouncement('已恢复默认顺序')
          }}
        >
          恢复默认
        </button>
      </div>
      <ol
        ref={field}
        className='grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] items-stretch gap-2 rounded-[0.875rem] border border-border bg-surface-secondary p-2'
        aria-label='图片上传优先级'
        aria-describedby={hintId}
      >
        {value.map((channel, index) => (
          <li key={channel} data-channel={channel} className='min-w-0'>
            <div className={floating === channel ? 'opacity-0' : undefined}>
              <button
                type='button'
                className={`${DRAG_SURFACE_CLASS} group/trigger block size-full cursor-grab rounded-[0.625rem] [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-55 data-[pressed=true]:cursor-grabbing motion-safe:transition-transform motion-safe:duration-140 motion-safe:ease-[var(--ease-out)] motion-safe:data-[pressed=true]:scale-[0.955]`}
                data-drag-badge=''
                disabled={disabled}
                aria-label={`${labels[channel]}，第 ${index + 1} 位`}
                aria-describedby={hintId}
                onPointerDown={(event) => startDrag(event, channel)}
                onKeyDown={(event) => onKeyDown(event, channel)}
                {...pointerHandlers}
              >
                <span
                  className={`${BADGE_CLASS} border-border [@media(hover:hover)_and_(pointer:fine)]:group-hover/trigger:group-enabled/trigger:border-foreground/26 motion-safe:group-data-[pressed=true]/trigger:animate-[channel-chip-jiggle_130ms_var(--ease-quart-out)_infinite_alternate] motion-reduce:group-data-[pressed=true]/trigger:border-accent`}
                >
                  <BadgeContent channel={channel} />
                </span>
              </button>
            </div>
          </li>
        ))}
      </ol>
      <p id={hintId} className='text-xs leading-5 text-muted'>
        拖动徽标或用方向键调整顺序。公网图片优先直用；官方素材管理和内置图床仅用于 Markdown。排在 QQ
        富媒体上传之后的渠道会跳过。
      </p>
      <span role='status' className='sr-only'>
        {announcement}
      </span>
      <div
        ref={overlay}
        popover='manual'
        aria-hidden='true'
        data-drag-badge=''
        className={`${DRAG_SURFACE_CLASS} group/floating fixed m-0 cursor-grab overflow-visible rounded-[0.625rem] border-0 bg-transparent p-0 [inset:0_auto_auto_0] data-[tracking=true]:cursor-grabbing`}
        onPointerDown={(event) => floating && startDrag(event, floating, true)}
        {...pointerHandlers}
      >
        {floating ? (
          <div
            className={`${BADGE_CLASS} border-[color:color-mix(in_oklab,var(--accent)_55%,var(--border))] shadow-[0_8px_24px_rgb(0_0_0/16%)] motion-safe:group-data-[tracking=true]/floating:animate-[channel-chip-jiggle_130ms_var(--ease-quart-out)_infinite_alternate]`}
          >
            <BadgeContent channel={floating} />
          </div>
        ) : null}
      </div>
    </div>
  )
}
