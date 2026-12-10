import { del, get, set } from 'idb-keyval'
import type { Session, Settings } from '../types'

const SESSION_KEY = 'sdmi.session.v1'
const SETTINGS_KEY = 'sdmi.settings.v1'

export const DEFAULT_SETTINGS: Settings = {
  provider: 'manual',
  compatBaseUrl: 'http://localhost:4141/v1',
  compatKey: '',
  compatModel: 'gpt-6.1-sol-vision',
  cliModel: 'auto',
  cursorKey: '',
  cursorModel: 'composer-2.5',
  anthropicKey: '',
  openaiKey: '',
  model: 'claude-sonnet-4-6',
  sttEngine: 'webspeech',
  pushToTalk: false,
  activeInterviewer: true,
  lang: 'en-US',
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
}

/** Sessions can contain PNG snapshots (MBs), so they live in IndexedDB rather than localStorage. */
export async function saveSession(s: Session) {
  await set(SESSION_KEY, s)
}

export async function loadSession(): Promise<Session | null> {
  try {
    const s = (await get(SESSION_KEY)) as Session | undefined
    if (!s) return null
    // A reload must never silently run the clock.
    return s.timer.status === 'running' ? { ...s, timer: { ...s.timer, status: 'paused' } } : s
  } catch {
    return null
  }
}

export async function clearSession() {
  await del(SESSION_KEY)
}
