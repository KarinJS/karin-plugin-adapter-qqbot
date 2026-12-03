interface Point {
  x: number
  y: number
}

type Slot = Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>
type Bounds = Pick<DOMRectReadOnly, 'left' | 'right' | 'top' | 'bottom' | 'height'>

export const moveItem = <T>(items: readonly T[], from: number, to: number): T[] => {
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

export const getInsertionIndex = (bounds: Bounds, slots: readonly Slot[], from: number, pointer: Point, centerX: number) => {
  const allowance = bounds.height * 0.3
  if (
    pointer.x < bounds.left || pointer.x > bounds.right ||
    pointer.y < bounds.top - allowance || pointer.y > bounds.bottom + allowance
  ) return null

  // 先找鼠标所在行，再比较这一行的徽标中点。只看没位移的槽位，避免让位动画影响命中。
  const rowDistance = (slot: Slot) => Math.abs(pointer.y - (slot.top + slot.height / 2))
  const row = slots.reduce((closest, slot) => rowDistance(slot) < rowDistance(closest) ? slot : closest)
  return slots.filter((slot, index) =>
    index !== from && (slot.top < row.top || (slot.top === row.top && centerX >= slot.left + slot.width / 2))
  ).length
}

/** 固定的终点，按两个轴的离手速度分别采样欠阻尼弹簧。 */
export const sampleReturnSpring = (start: number, end: number, velocity: number, time: number) => {
  const response = 0.3
  const damping = 0.8
  const frequency = 2 * Math.PI / response
  const decay = damping * frequency
  const oscillation = frequency * Math.sqrt(1 - damping * damping)
  const displacement = start - end
  return end + Math.exp(-decay * time) * (
    displacement * Math.cos(oscillation * time) +
    (velocity + decay * displacement) / oscillation * Math.sin(oscillation * time)
  )
}
