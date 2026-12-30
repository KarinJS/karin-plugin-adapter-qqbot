import { QQAPIBASEURL } from '@/core/constants/api'

export const retiredAnnouncement = (): never => {
  throw new Error('QQ 频道公告接口已下线，无法创建或删除频道公告')
}

export const retiredSchedule = (): never => {
  throw new Error('QQ 频道日程接口已下线，无法查询、创建、修改或删除日程')
}

export const assertAvailableRoute = (method = 'GET', url = ''): void => {
  if (!url.includes('announces') && !url.includes('schedules')) return
  const { origin, pathname } = new URL(url, QQAPIBASEURL)
  if (origin !== QQAPIBASEURL) return
  const route = `${method.toUpperCase()} ${pathname.replace(/\/+$/, '')}`
  if (/^POST \/guilds\/[^/]+\/announces$|^DELETE \/guilds\/[^/]+\/announces\/[^/]+$/.test(route)) {
    retiredAnnouncement()
  }
  if (
    /^(GET|POST) \/channels\/[^/]+\/schedules$|^(GET|PATCH|DELETE) \/channels\/[^/]+\/schedules\/[^/]+$/.test(route)
  ) {
    retiredSchedule()
  }
}

export const retiredGroupEvent = (name: 'GROUP_MSG_RECEIVE' | 'GROUP_MSG_REJECT'): never => {
  throw new Error(`${name} 已下线，请改用 GROUP_BOT_RECV_SCOPE_CHANGE`)
}
