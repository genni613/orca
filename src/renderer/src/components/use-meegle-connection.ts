import { meegleReads } from './meegle-reads'
import { useEffect } from 'react'
import { create } from 'zustand'
import type { Connection, ConnectionAction } from '../../../shared/meegle'

type State = { info?: Connection; pending?: ConnectionAction }
export const useMeegleState = create<State>(() => ({}))
let epoch = 0
let verifiedAt = 0
if (typeof window !== 'undefined') {
  window.addEventListener('blur', () => {
    verifiedAt = 0
    meegleReads.clear()
  })
}
export async function warmMeegle() {
  const api = window.api?.meegle
  if (!api?.canWarm || !(await api.canWarm().catch(() => false))) {
    return
  }
  const { pending, info } = useMeegleState.getState()
  if (!pending && !info) {
    await runMeegle('restore')
  }
}
export async function runMeegle(action: ConnectionAction = 'check', key?: string) {
  const api = window.api?.meegle
  if (typeof api?.connection !== 'function') {
    useMeegleState.setState({ info: { state: 'unavailable' } })
    return
  }
  if (useMeegleState.getState().pending && action !== 'cancel') {
    return
  }
  const previous = useMeegleState.getState().info
  if (action !== 'check') {
    meegleReads.clear()
  }
  const request = ++epoch
  useMeegleState.setState({ pending: action, ...(action === 'check' ? {} : { info: undefined }) })
  const info = await api.connection(action, key).catch((): Connection => ({ state: 'error' }))
  if (request === epoch) {
    if (
      info.state !== 'connected' ||
      previous?.state !== 'connected' ||
      previous.account !== info.account ||
      previous.current?.key !== info.current?.key
    ) {
      meegleReads.clear()
    }
    verifiedAt = info.state === 'connected' ? Date.now() : 0
    useMeegleState.setState({ info, pending: undefined })
    if (action === 'check' && info.state === 'connected' && info.current) {
      meegleReads.revalidated(info.account, info.current.key)
    }
    if (
      info.state === 'connected' &&
      info.current &&
      (action !== 'check' || previous?.state !== 'connected')
    ) {
      void meegleReads.home(info.account, info.current.key, api).catch(() => undefined)
    }
  }
}
export function useMeegleConnection() {
  const state = useMeegleState()
  useEffect(() => {
    const check = () => void runMeegle()
    if (Date.now() - verifiedAt >= 60000) {
      check()
    }
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [])
  return state
}
