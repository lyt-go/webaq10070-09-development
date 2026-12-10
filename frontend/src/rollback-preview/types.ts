/**
 * 回滚预览与「依据预览办理部署核验」的领域类型。
 *
 * 一次预览 = 一份不可变的范围快照：回滚记录打开预览那一刻，
 * 目标版本下有哪些构建产物、各自对应哪些签名验证记录及其状态。
 * 后续签名撤回等变化不会改写旧快照，办理核验时再用实时数据复核，
 * 已失效的签名不能被当作新确认的记录。
 */
import type { EntryRow } from '@/data/types'

/** 预览里单个签名的核对结论。 */
export type PreviewSignStatus =
  | '有效' // 签名记录未撤回且验证结果为「通过」，可作为核验依据
  | '未通过' // 记录未撤回，但验证结果不是「通过」
  | '已撤回' // 签名记录已撤回，依据失效
  | '无签名' // 该产物没有任何签名验证记录

/** 预览快照中签名验证记录的固化条目。 */
export type PreviewSignEntry = {
  signId: number
  稿件标识: string
  签名对象: string
  签名算法: string
  验证结果: string
  /** 打开预览那一刻该签名记录的状态。 */
  recordStatus: string
  /** 按打开时状态给出的核对结论。 */
  status: PreviewSignStatus
}

/** 预览快照中构建产物的固化条目。 */
export type PreviewArtifactEntry = {
  artifactId: number
  产物路径: string
  编译版本: string
  签名摘要: string
  recordStatus: string
  signs: PreviewSignEntry[]
}

/** 回滚预览（一次打开即一份新范围）。 */
export type RollbackPreview = {
  /** 预览依据编号，如 RBPV-0001，部署核验结果引用它交代依据。 */
  previewId: string
  rollbackId: number
  rollbackDocId: string
  targetVersion: string
  fromVersion: string
  reason: string
  openedAt: string
  artifacts: PreviewArtifactEntry[]
}

/** 办理核验时对单条签名的实时复核条目。 */
export type VerificationSignItem = {
  signId: number
  稿件标识: string
  签名对象: string
  签名算法: string
  /** 快照打开时的记录状态。 */
  snapshotStatus: string
  /** 发起核验当下的记录状态。 */
  currentStatus: string
  验证结果: string
  /** 实时复核结论。 */
  status: PreviewSignStatus
  /** 只有「有效」签名才计入本次新确认；失效签名一律 counted=false。 */
  counted: boolean
  detail: string
}

/** 一次「依据预览办理部署核验」的办理记录。 */
export type RollbackVerification = {
  verificationId: string
  /** 本次办理所依据的预览编号。 */
  previewId: string
  rollbackId: number
  rollbackDocId: string
  targetVersion: string
  deployId: number
  env: string
  script: string
  passMark: string
  operator: string
  createdAt: string
  signItems: VerificationSignItem[]
  artifactCount: number
  validSignCount: number
  invalidSignCount: number
  unsignedArtifactCount: number
  /** 打开预览之后、办理之前发生变化的签名数（快照与实时状态不一致）。 */
  staleSignCount: number
  summary: string
}

/** 部署核验表单入参。 */
export type VerificationInput = {
  env: string
  script: string
  passMark: string
  operator: string
}

export type PreviewBundle = {
  previews: RollbackPreview[]
  verifications: RollbackVerification[]
}

export type BuildPreviewResult = {
  preview: RollbackPreview
  artifacts: EntryRow[]
  signs: EntryRow[]
}
