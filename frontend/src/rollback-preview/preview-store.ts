/**
 * 回滚预览与核验办理记录的本地持久化。
 * 与业务条目分开存放（build-trace-desk:rollback-previews），
 * 预览快照一经写入不可变，只追加新预览/新核验。
 */
import type { PreviewBundle, RollbackPreview, RollbackVerification } from './types'

const STORAGE_KEY = 'build-trace-desk:rollback-previews'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function emptyBundle(): PreviewBundle {
  return { previews: [], verifications: [] }
}

function readStorage(): PreviewBundle {
  if (typeof window === 'undefined' || !window.localStorage) {
    return emptyBundle()
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return emptyBundle()
  try {
    const parsed = JSON.parse(raw) as Partial<PreviewBundle>
    return {
      previews: Array.isArray(parsed.previews) ? (parsed.previews as RollbackPreview[]) : [],
      verifications: Array.isArray(parsed.verifications)
        ? (parsed.verifications as RollbackVerification[])
        : [],
    }
  } catch {
    return emptyBundle()
  }
}

let cache: PreviewBundle | null = null

export function previewBundle(): PreviewBundle {
  if (cache === null) cache = readStorage()
  return cache
}

export function listPreviews(): RollbackPreview[] {
  return previewBundle().previews
}

export function listVerifications(): RollbackVerification[] {
  return previewBundle().verifications
}

export function getPreview(previewId: string): RollbackPreview | undefined {
  return previewBundle().previews.find((item) => item.previewId === previewId)
}

export function getVerification(verificationId: string): RollbackVerification | undefined {
  return previewBundle().verifications.find((item) => item.verificationId === verificationId)
}

export function verificationsForPreview(previewId: string): RollbackVerification[] {
  return previewBundle().verifications.filter((item) => item.previewId === previewId)
}

export function verificationsForDeploy(deployId: number): RollbackVerification[] {
  return previewBundle().verifications.filter((item) => Number(item.deployId) === Number(deployId))
}

function persist(bundle: PreviewBundle): void {
  cache = bundle
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(bundle))
  }
}

export function appendPreview(preview: RollbackPreview): RollbackPreview {
  const bundle = previewBundle()
  persist({ ...bundle, previews: [...bundle.previews, clone(preview)] })
  return clone(preview)
}

export function appendVerification(verification: RollbackVerification): RollbackVerification {
  const bundle = previewBundle()
  persist({ ...bundle, verifications: [...bundle.verifications, clone(verification)] })
  return clone(verification)
}

/** 连续编号：RBPV-0001 / RBVR-0001，跨刷新延续。 */
export function nextDocId(prefix: string, ids: string[]): string {
  const max = ids.reduce((acc, value) => {
    const match = String(value).match(/(\d+)$/)
    return match ? Math.max(acc, Number(match[1])) : acc
  }, 0)
  return `${prefix}-${String(max + 1).padStart(4, '0')}`
}

export function resetPreviews(): void {
  persist(emptyBundle())
}

export function previewStorageKey(): string {
  return STORAGE_KEY
}
