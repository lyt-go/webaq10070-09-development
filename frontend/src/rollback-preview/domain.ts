/**
 * 回滚预览的纯领域逻辑：按目标版本圈定产物与签名范围、
 * 固化快照条目、办理核验时做实时复核。
 * 不接触 localStorage，便于单元测试与被异步加载的服务层复用。
 */
import type { EntryRow } from '@/data/types'
import type {
  BuildPreviewResult,
  PreviewArtifactEntry,
  PreviewSignEntry,
  PreviewSignStatus,
  RollbackPreview,
  RollbackVerification,
  VerificationInput,
  VerificationSignItem,
} from './types'

export const PREVIEW_ID_PREFIX = 'RBPV'
export const VERIFICATION_ID_PREFIX = 'RBVR'

/** 由一条签名记录推导核对结论。 */
export function signStatusOf(signRow: EntryRow): PreviewSignStatus {
  if (String(signRow.status) === '已撤回') return '已撤回'
  const result = String(signRow['验证结果'] ?? '')
  if (result === '通过') return '有效'
  if (result === '') return '无签名'
  return '未通过'
}

function toSignEntry(signRow: EntryRow): PreviewSignEntry {
  return {
    signId: Number(signRow.id),
    稿件标识: String(signRow['稿件标识'] ?? ''),
    签名对象: String(signRow['签名对象'] ?? ''),
    签名算法: String(signRow['签名算法'] ?? ''),
    验证结果: String(signRow['验证结果'] ?? ''),
    recordStatus: String(signRow.status),
    status: signStatusOf(signRow),
  }
}

/**
 * 圈定一次回滚预览的范围：目标编译版本下的全部构建产物，
 * 以及签名对象与产物路径对应的全部签名验证记录（含已撤回，撤回情况要在预览里交代）。
 */
export function buildPreview(
  rollbackRow: EntryRow,
  artifactRows: EntryRow[],
  signRows: EntryRow[],
  previewId: string,
  openedAt: string,
): BuildPreviewResult {
  const targetVersion = String(rollbackRow['回滚版本'] ?? '')
  const artifacts = artifactRows.filter(
    (row) => String(row['编译版本'] ?? '') === targetVersion,
  )
  // 签名对象与产物路径互相匹配即纳入范围；只保留本版本产物对应的签名。
  const signs = signRows.filter((sign) =>
    artifacts.some(
      (artifact) =>
        String(sign['签名对象'] ?? '') === String(artifact['产物路径'] ?? '') ||
        String(artifact['产物路径'] ?? '').includes(String(sign['签名对象'] ?? '')) ||
        String(sign['签名对象'] ?? '').includes(String(artifact['产物路径'] ?? '')),
    ),
  )
  const artifactEntries: PreviewArtifactEntry[] = artifacts.map((artifact) => {
    const path = String(artifact['产物路径'] ?? '')
    const related = signs.filter(
      (sign) =>
        String(sign['签名对象'] ?? '') === path ||
        path.includes(String(sign['签名对象'] ?? '')) ||
        String(sign['签名对象'] ?? '').includes(path),
    )
    return {
      artifactId: Number(artifact.id),
      产物路径: path,
      编译版本: String(artifact['编译版本'] ?? ''),
      签名摘要: String(artifact['签名摘要'] ?? ''),
      recordStatus: String(artifact.status),
      signs: related.map(toSignEntry),
    }
  })
  const preview: RollbackPreview = {
    previewId,
    rollbackId: Number(rollbackRow.id),
    rollbackDocId: String(rollbackRow['稿件标识'] ?? ''),
    targetVersion,
    fromVersion: String(rollbackRow['原版本号'] ?? ''),
    reason: String(rollbackRow['回滚原因'] ?? ''),
    openedAt,
    artifacts: artifactEntries,
  }
  return { preview, artifacts, signs }
}

/**
 * 办理核验前对快照里的每条签名做实时复核。
 * 关键点：已撤回（含预览打开后才撤回）的签名 status 不会是「有效」，
 * counted 恒为 false —— 失效签名不能被当作新确认的记录。
 */
export function recheckSigns(
  preview: RollbackPreview,
  liveSignRows: EntryRow[],
): VerificationSignItem[] {
  const items: VerificationSignItem[] = []
  for (const artifact of preview.artifacts) {
    for (const snap of artifact.signs) {
      const live = liveSignRows.find((row) => Number(row.id) === snap.signId)
      const currentStatus = live ? String(live.status) : '记录不存在'
      const result = live ? String(live['验证结果'] ?? '') : snap.验证结果
      const status: PreviewSignStatus = live ? signStatusOf(live) : '已撤回'
      const counted = status === '有效'
      let detail: string
      if (!live) detail = '签名记录已被删除，不能作为确认依据'
      else if (status === '有效') detail = '签名实时有效，计入本次确认'
      else if (status === '已撤回')
        detail = snap.recordStatus !== '已撤回'
          ? `签名在预览 ${preview.previewId} 打开后被撤回，依据已失效，不计入确认`
          : '签名在预览打开时已撤回，不计入确认'
      else detail = `签名验证结果为「${result}」，不计入确认`
      items.push({
        signId: snap.signId,
        稿件标识: snap.稿件标识,
        签名对象: snap.签名对象,
        签名算法: snap.签名算法,
        snapshotStatus: snap.recordStatus,
        currentStatus,
        验证结果: result,
        status,
        counted,
        detail,
      })
    }
  }
  return items
}

/** 汇总一次核验的统计口径。 */
export function summarizeVerification(
  preview: RollbackPreview,
  signItems: VerificationSignItem[],
): Pick<
  RollbackVerification,
  'artifactCount' | 'validSignCount' | 'invalidSignCount' | 'unsignedArtifactCount' | 'staleSignCount'
> {
  const artifactCount = preview.artifacts.length
  const validSignCount = signItems.filter((item) => item.counted).length
  const invalidSignCount = signItems.filter((item) => !item.counted).length
  const unsignedArtifactCount = preview.artifacts.filter(
    (artifact) => !artifact.signs.length || artifact.signs.every((s) => s.status === '无签名'),
  ).length
  const staleSignCount = signItems.filter(
    (item) => item.snapshotStatus !== item.currentStatus,
  ).length
  return { artifactCount, validSignCount, invalidSignCount, unsignedArtifactCount, staleSignCount }
}

/** 办理结论的人类可读摘要，写进部署验证记录的备注里交代依据。 */
export function buildVerificationSummary(args: {
  previewId: string
  rollbackDocId: string
  targetVersion: string
  env: string
  passMark: string
  artifactCount: number
  validSignCount: number
  invalidSignCount: number
  unsignedArtifactCount: number
  staleSignCount: number
}): string {
  const parts = [
    `依据回滚预览 ${args.previewId}（回滚单 ${args.rollbackDocId}，目标版本 ${args.targetVersion}）办理部署核验`,
    `环境：${args.env}，结论：${args.passMark}`,
    `范围产物 ${args.artifactCount} 件；有效签名 ${args.validSignCount} 条已计入确认`,
  ]
  if (args.invalidSignCount > 0) parts.push(`失效/未通过签名 ${args.invalidSignCount} 条未计入确认`)
  if (args.unsignedArtifactCount > 0) parts.push(`无签名产物 ${args.unsignedArtifactCount} 件`)
  if (args.staleSignCount > 0) parts.push(`预览后状态变更签名 ${args.staleSignCount} 条，已按实时状态复核`)
  return parts.join('；')
}

export function validateVerificationInput(input: VerificationInput): string[] {
  const errors: string[] = []
  if (!input.env.trim()) errors.push('部署环境')
  if (!input.script.trim()) errors.push('验证脚本')
  if (!input.passMark.trim()) errors.push('通过标记')
  return errors
}
