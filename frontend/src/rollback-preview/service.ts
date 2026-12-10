/**
 * 回滚预览服务：仅在值班人真正打开预览/办理核验时才被异步加载。
 *
 * 不变量：
 * 1. 每次「打开预览」都生成新的 previewId 与新的范围快照；重新选版本必须重开，拿到的是新范围。
 * 2. 快照不可变，签名随后撤回不改写旧预览；办理时按实时数据复核。
 * 3. 已撤回/未通过的签名 counted=false，绝不写入为新确认的依据。
 * 4. 办理结果（部署验证记录）始终记录来源 previewId，第一次办理的结果可按原决定长期核对。
 */
import { listRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'
import {
  buildPreview,
  buildVerificationSummary,
  PREVIEW_ID_PREFIX,
  recheckSigns,
  summarizeVerification,
  validateVerificationInput,
  VERIFICATION_ID_PREFIX,
} from './domain'
import {
  appendPreview,
  appendVerification,
  getPreview,
  getVerification,
  listPreviews,
  listVerifications,
  nextDocId,
  verificationsForDeploy,
  verificationsForPreview,
} from './preview-store'
import type {
  RollbackPreview,
  RollbackVerification,
  VerificationInput,
} from './types'

const DEPLOY_MODULE = 'deploy'
const VALID_ENVS = ['开发环境', '测试环境', '预发环境', '生产环境', '全环境']
const VALID_MARKS = ['通过', '未通过', '跳过', '警告']
const SCRIPT_RE = /\.(sh|py|js|ts)$/

function nowText(): string {
  // 本机时刻，格式 YYYY-MM-DD HH:mm:ss，便于和登记日期一起阅读。
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** 打开一次回滚预览：圈定目标版本产物与签名并固化为快照。 */
export function openRollbackPreview(rollbackId: number): ActionResult & { preview?: RollbackPreview } {
  const rollbackRows = listRows('rollback')
  const rollback = rollbackRows.find((row) => Number(row.id) === Number(rollbackId))
  if (!rollback) {
    return { ok: false, message: `没有找到编号为 ${rollbackId} 的回滚记录` }
  }
  const previewId = nextDocId(PREVIEW_ID_PREFIX, listPreviews().map((p) => p.previewId))
  const { preview } = buildPreview(
    rollback,
    listRows('artifact'),
    listRows('sign'),
    previewId,
    nowText(),
  )
  appendPreview(preview)
  return { ok: true, message: `预览 ${previewId} 已生成，范围为目标版本 ${preview.targetVersion} 的 ${preview.artifacts.length} 件产物`, preview }
}

export function fetchPreview(previewId: string): RollbackPreview | undefined {
  return getPreview(previewId)
}

export function fetchAllPreviews(): RollbackPreview[] {
  return listPreviews()
}

export function fetchVerification(verificationId: string): RollbackVerification | undefined {
  return getVerification(verificationId)
}

export function fetchVerificationsForPreview(previewId: string): RollbackVerification[] {
  return verificationsForPreview(previewId)
}

export function fetchVerificationsForDeploy(deployId: number): RollbackVerification[] {
  return verificationsForDeploy(deployId)
}

export type CreateVerificationResult = ActionResult & {
  verification?: RollbackVerification
  deployId?: number
}

/**
 * 依据一次预览办理部署核验。
 * 已打开的预览即使有签名正在撤回也允许办理；撤回中的签名实时复核后不会计入确认。
 */
export function createVerificationFromPreview(
  previewId: string,
  input: VerificationInput,
): CreateVerificationResult {
  const preview = getPreview(previewId)
  if (!preview) {
    return { ok: false, message: `预览依据 ${previewId} 不存在，请重新打开回滚预览` }
  }
  const missing = validateVerificationInput(input)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  if (!VALID_ENVS.includes(input.env.trim())) {
    return { ok: false, message: `部署环境必须为：${VALID_ENVS.join('、')}` }
  }
  if (!VALID_MARKS.includes(input.passMark.trim())) {
    return { ok: false, message: `通过标记必须为：${VALID_MARKS.join('、')}` }
  }
  if (!SCRIPT_RE.test(input.script.trim())) {
    return { ok: false, message: '验证脚本文件格式应为 .sh/.py/.js/.ts' }
  }

  // 实时复核：直接读取当下的签名验证记录，撤回中的签名在此现形。
  const liveSignRows = listRows('sign')
  const signItems = recheckSigns(preview, liveSignRows)
  const stats = summarizeVerification(preview, signItems)

  // 有失效/未通过签名时，禁止给出「通过」结论 —— 失效签名不能被当作新确认。
  if (input.passMark.trim() === '通过' && stats.invalidSignCount > 0) {
    return {
      ok: false,
      message: `范围里有 ${stats.invalidSignCount} 条失效或未通过签名，不能登记为「通过」，请改为警告/未通过或先处理签名`,
    }
  }

  const deployRows = listRows(DEPLOY_MODULE)
  const deployId = Math.max(0, ...deployRows.map((row) => Number(row.id) || 0)) + 1
  const docId = `DEPL-${String(deployId).padStart(4, '0')}`
  const verificationId = nextDocId(
    VERIFICATION_ID_PREFIX,
    listVerifications().map((v) => v.verificationId),
  )

  const summary = buildVerificationSummary({
    previewId,
    rollbackDocId: preview.rollbackDocId,
    targetVersion: preview.targetVersion,
    env: input.env.trim(),
    passMark: input.passMark.trim(),
    ...stats,
  })

  const verification: RollbackVerification = {
    verificationId,
    previewId,
    rollbackId: preview.rollbackId,
    rollbackDocId: preview.rollbackDocId,
    targetVersion: preview.targetVersion,
    deployId,
    env: input.env.trim(),
    script: input.script.trim(),
    passMark: input.passMark.trim(),
    operator: input.operator.trim() || '值班人',
    createdAt: nowText(),
    signItems,
    ...stats,
    summary,
  }

  // 写入部署验证记录：标准字段 + 预览依据扩展字段（不改动 deploy 模块的字段定义）。
  const entry: EntryRow = {
    id: deployId,
    部署环境: input.env.trim(),
    验证脚本: input.script.trim(),
    通过标记: input.passMark.trim(),
    稿件标识: docId,
    经手编辑: verification.operator,
    登记日期: nowText().slice(0, 10),
    备注: summary,
    status: '待确认',
    pending: true,
    abnormal: false,
    // 预览依据：交代「使用的是哪次预览」，并把核验办理记录挂接起来。
    预览依据编号: previewId,
    回滚稿件标识: preview.rollbackDocId,
    目标版本: preview.targetVersion,
    核验办理编号: verificationId,
    失效签名数: stats.invalidSignCount,
    有效签名数: stats.validSignCount,
  }
  saveRows(DEPLOY_MODULE, [...deployRows, entry])
  appendVerification(verification)

  return {
    ok: true,
    message: `已依据预览 ${previewId} 办理核验 ${verificationId}，部署验证记录 ${docId} 已写入`,
    verification,
    deployId,
  }
}

/** 部署验证行上是否挂有预览依据（工作台据此显示「核对预览依据」入口）。 */
export function deployHasBasis(row: EntryRow): boolean {
  return Boolean(row['预览依据编号'])
}
