import type {
  AssistantPhase,
  AssistantState,
  ProjectActivity,
  AssistantAction
} from '../../shared/feishu-assistant'
import {
  loadConfig,
  saveConfig,
  seal,
  unseal,
  chatId,
  applicationId,
  type Target,
  type AssistantConfig
} from './assistant-config'
import { socket } from './assistant-socket'
import { GroupActivity, identityDigest } from './group-activity'

export class FeishuAssistant {
  private config: AssistantConfig
  private generation = 0
  private client?: Awaited<ReturnType<typeof socket>>
  private phase: AssistantPhase = 'off'
  private target?: Target
  private events = new GroupActivity()
  private activity: ProjectActivity[] = []
  private timer?: ReturnType<typeof setTimeout>
  constructor(private publish: (state: AssistantState, alert?: ProjectActivity) => void) {
    this.config = loadConfig()
    if (this.config.enabled) {
      this.connect()
    }
  }
  select(target?: Target) {
    if (this.target?.account === target?.account && this.target?.space === target?.space) {
      return
    }
    this.target = target
    this.activity = []
    this.events = new GroupActivity()
    this.publish(this.state())
  }
  private links() {
    return this.config.links.filter(
      (l) => l.account === this.target?.account && l.space === this.target?.space
    )
  }
  private identity() {
    return this.target ? this.config.identities?.[this.target.account] : undefined
  }
  state(error?: string): AssistantState {
    return {
      ...this.target,
      appId: this.config.appId,
      identified: !!this.identity(),
      configured: !!this.config.sealed,
      enabled: this.config.enabled,
      phase: this.phase,
      hasBindings: this.config.links.length > 0,
      links: this.links().map(({ id, chat }) => ({ id, chat })),
      activity: [...this.activity],
      error
    }
  }
  close() {
    this.generation++
    clearTimeout(this.timer)
    this.client?.close()
    this.client = undefined
    this.phase = 'off'
  }
  private connect() {
    this.close()
    const version = this.generation
    const { appId, sealed } = this.config
    this.phase = 'connecting'
    this.events = new GroupActivity()
    const change = (next: AssistantPhase) => {
      if (version !== this.generation) {
        return
      }
      clearTimeout(this.timer)
      if (next === 'failed') {
        this.close()
      }
      this.phase = next
      this.publish(this.state())
    }
    this.timer = setTimeout(() => change('failed'), 30000)
    try {
      const secret = unseal(appId, sealed ?? '')
      void socket(appId, secret, change, (event) => {
        if (version !== this.generation || this.phase !== 'online') {
          return
        }
        for (const alert of this.events.receive(event, appId, this.links(), this.identity())) {
          this.activity = [alert, ...this.activity].slice(0, 60)
          this.publish(this.state(), alert)
        }
      })
        .then(async (client) => {
          if (version !== this.generation) {
            client.close()
            return
          }
          this.client = client
          await client.start()
        })
        .catch(() => change('failed'))
    } catch {
      change('failed')
    }
  }
  private persist(value: AssistantConfig) {
    saveConfig(value)
    this.config = value
  }
  apply(action: AssistantAction, target?: Target): AssistantState {
    const c = this.config
    try {
      if (action.type === 'start') {
        if (!applicationId.test(action.appId) || typeof action.appId !== 'string') {
          return this.state('请填写正确的 App ID。')
        }
        const same = action.appId === c.appId
        if (!same && c.links.length) {
          return this.state('更换应用前请先解除所有群绑定。')
        }
        const secret = action.secret?.trim()
        if ((!secret && (!same || !c.sealed)) || (secret && secret.length > 512)) {
          return this.state('请填写 App Secret。')
        }
        this.persist({
          ...c,
          appId: action.appId,
          enabled: true,
          identities: same ? c.identities : undefined,
          sealed: secret ? seal(action.appId, secret) : c.sealed
        })
        this.connect()
      } else if (action.type === 'stop' || action.type === 'forget') {
        this.close()
        this.persist({
          ...c,
          enabled: false,
          identities: action.type === 'forget' ? undefined : c.identities,
          sealed: action.type === 'forget' ? undefined : c.sealed
        })
      } else if (action.type === 'identify') {
        if (
          !this.target ||
          action.account !== this.target.account ||
          action.appId !== c.appId ||
          !c.sealed
        ) {
          return this.state('请检查当前飞书项目账号和智能体应用。')
        }
        const identities = { ...c.identities }
        if (action.openId === '') {
          delete identities[action.account]
        } else if (
          typeof action.openId === 'string' &&
          /^ou_[a-zA-Z0-9]{32}$/.test(action.openId)
        ) {
          identities[action.account] = identityDigest(c.appId, action.openId)
        } else {
          return this.state('请填写当前应用下本人的 Open ID（ou_ 开头）。')
        }
        this.persist({ ...c, identities })
      } else if (action.type === 'bind' || action.type === 'unbind') {
        if (
          !target ||
          target.account !== this.target?.account ||
          target.space !== this.target?.space ||
          !chatId.test(action.chat) ||
          typeof action.chat !== 'string'
        ) {
          return this.state('请检查当前账号、空间与群 ID。')
        }
        const links = this.links()
        if (action.type === 'bind') {
          if (!c.sealed) {
            return this.state('请先在设置中连接需求群智能体。')
          }
          if (links.some((l) => l.chat === action.chat && l.id === action.id)) {
            return this.state()
          }
          this.persist({
            ...c,
            links: [...c.links, { ...target, id: action.id, chat: action.chat, since: Date.now() }]
          })
        } else {
          this.persist({
            ...c,
            links: c.links.filter(
              (l) => !(links.includes(l) && l.id === action.id && l.chat === action.chat)
            )
          })
          this.activity = this.activity.filter((a) => a.id !== action.id)
        }
      }
      this.publish(this.state())
      return this.state()
    } catch {
      return this.state('无法安全保存，请检查系统钥匙串和配置目录。')
    }
  }
}
