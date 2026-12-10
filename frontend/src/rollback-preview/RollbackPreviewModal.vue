<template>
  <div class="modal-backdrop" data-testid="rollback-preview-modal" @click.self="$emit('close')">
    <div class="modal rollback-preview-modal" role="dialog" aria-modal="true" aria-label="回滚产物预览">
      <header class="rp-head">
        <div>
          <h3>回滚产物预览</h3>
          <p class="rp-sub">
            预览依据 <strong class="mono">{{ preview.previewId }}</strong>
            · 回滚单 <strong class="mono">{{ preview.rollbackDocId }}</strong>
            · 目标版本 <strong class="mono">{{ preview.targetVersion }}</strong>
          </p>
        </div>
        <button class="btn ghost" type="button" data-testid="rp-close" @click="$emit('close')">关闭</button>
      </header>

      <section class="rp-meta">
        <dl class="cross-dl">
          <div><dt>原版本号</dt><dd class="mono">{{ preview.fromVersion }}</dd></div>
          <div><dt>打开时刻</dt><dd class="mono">{{ preview.openedAt }}</dd></div>
          <div><dt>范围产物</dt><dd>{{ preview.artifacts.length }} 件</dd></div>
          <div><dt>失效签名（实时）</dt><dd :class="liveStats.invalid > 0 ? 'health-bad' : 'health-good'">{{ liveStats.invalid }} 条</dd></div>
        </dl>
        <p class="rp-reason">回滚原因：{{ preview.reason }}</p>
        <p class="rp-note">
          范围与签名状态在打开时固化为快照；签名撤回不会改写本预览。办理核验前会按实时状态再复核，已撤回的签名不能计入新确认。
        </p>
      </section>

      <section class="rp-scope">
        <div class="rp-scope-head">
          <h4>目标版本产物与签名范围</h4>
          <button class="btn" type="button" data-testid="rp-refresh-live" @click="refreshLive">
            刷新实时签名状态
          </button>
        </div>
        <p v-if="liveStats.stale > 0" class="rp-stale" data-testid="rp-stale-tip">
          有 {{ liveStats.stale }} 条签名在预览打开后状态发生变化，已按实时状态标注；本次办理以实时复核为准。
        </p>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>产物路径 / 稿件标识</th>
                <th>签名稿件</th>
                <th>算法 / 验证结果</th>
                <th>快照状态</th>
                <th>实时状态</th>
                <th>本次确认</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="artifact in preview.artifacts" :key="artifact.artifactId">
                <tr v-if="!artifact.signs.length" :data-testid="`rp-artifact-${artifact.artifactId}`">
                  <td>
                    <div class="mono">{{ artifact.产物路径 }}</div>
                    <small class="rp-muted">产物记录状态：{{ artifact.recordStatus }}</small>
                  </td>
                  <td colspan="4" class="rp-muted">该产物没有签名验证记录</td>
                  <td><span class="badge badge-gray">无签名</span></td>
                </tr>
                <tr
                  v-for="sign in liveViewOf(artifact)"
                  :key="sign.signId"
                  :data-testid="`rp-sign-${sign.signId}`"
                  :data-live-status="sign.liveStatus"
                >
                  <td>
                    <div class="mono">{{ artifact.产物路径 }}</div>
                    <small class="rp-muted">产物记录状态：{{ artifact.recordStatus }}</small>
                  </td>
                  <td class="mono">{{ sign.稿件标识 }}</td>
                  <td>{{ sign.签名算法 }} / {{ sign.验证结果 }}</td>
                  <td>
                    <span class="badge" :class="badgeClass(sign.snapshotStatus)">{{ sign.snapshotStatus }}</span>
                  </td>
                  <td>
                    <span class="badge" :class="badgeClass(sign.liveStatus)" data-testid="rp-live-badge">
                      {{ sign.liveStatus }}
                    </span>
                    <small v-if="sign.snapshotStatus !== sign.liveStatus" class="rp-changed">已变更</small>
                  </td>
                  <td>
                    <span v-if="sign.liveStatus === '有效'" class="badge badge-green">计入确认</span>
                    <span v-else class="badge badge-red" data-testid="rp-excluded">不计入</span>
                  </td>
                </tr>
              </template>
              <tr v-if="!preview.artifacts.length">
                <td colspan="6" class="empty-state">目标版本 {{ preview.targetVersion }} 下暂无构建产物</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="rp-verify">
        <h4>依据本预览办理部署核验</h4>
        <form class="rp-form" @submit.prevent="submit">
          <label class="create-field">
            <span>部署环境</span>
            <select v-model="form.env" data-testid="rp-env">
              <option value="" disabled>请选择部署环境</option>
              <option v-for="env in ENV_OPTIONS" :key="env" :value="env">{{ env }}</option>
            </select>
          </label>
          <label class="create-field">
            <span>验证脚本</span>
            <input v-model="form.script" data-testid="rp-script" placeholder="如 rollback-verify.sh" />
          </label>
          <label class="create-field">
            <span>通过标记</span>
            <select v-model="form.passMark" data-testid="rp-mark">
              <option value="" disabled>请选择通过标记</option>
              <option v-for="mark in MARK_OPTIONS" :key="mark" :value="mark">{{ mark }}</option>
            </select>
          </label>
          <label class="create-field">
            <span>值班人</span>
            <input v-model="form.operator" data-testid="rp-operator" placeholder="办理人姓名" />
          </label>
          <p v-if="liveStats.invalid > 0" class="rp-warn" data-testid="rp-invalid-warn">
            实时复核发现 {{ liveStats.invalid }} 条失效/未通过签名：选择「通过」将被拦截，请改选「警告」或「未通过」。
          </p>
          <p v-if="errorMessage" class="error-text" data-testid="rp-error">{{ errorMessage }}</p>
          <div class="page-actions">
            <button class="btn primary" type="submit" data-testid="rp-submit" :disabled="submitting">
              {{ submitting ? '办理中…' : `发起核验（依据 ${preview.previewId}）` }}
            </button>
          </div>
        </form>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'

import { listRows } from '@/data/local-store'
import { signStatusOf } from './domain'
import { createVerificationFromPreview } from './service'
import type { PreviewArtifactEntry, PreviewSignStatus, RollbackPreview } from './types'

const props = defineProps<{ preview: RollbackPreview }>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'verified', payload: { deployId: number; previewId: string }): void
}>()

const ENV_OPTIONS = ['开发环境', '测试环境', '预发环境', '生产环境', '全环境']
const MARK_OPTIONS = ['通过', '未通过', '跳过', '警告']

const form = reactive({ env: '生产环境', script: 'rollback-verify.sh', passMark: '警告', operator: '' })
const submitting = ref(false)
const errorMessage = ref('')
// 实时状态表：signId -> 当前核对结论，默认取快照，点「刷新」后对齐实时数据。
const liveMap = ref<Record<number, PreviewSignStatus>>({})

function liveStatusOf(signId: number, fallback: PreviewSignStatus): PreviewSignStatus {
  return liveMap.value[signId] ?? fallback
}

function refreshLive() {
  const liveRows = listRows('sign')
  const next: Record<number, PreviewSignStatus> = {}
  for (const artifact of props.preview.artifacts) {
    for (const sign of artifact.signs) {
      const live = liveRows.find((row) => Number(row.id) === sign.signId)
      next[sign.signId] = live ? signStatusOf(live) : '已撤回'
    }
  }
  liveMap.value = next
}

// 打开即对齐实时状态：打开前已在撤回中的签名也能立刻被识别为失效。
onMounted(refreshLive)

type LiveRowView = {
  signId: number
  稿件标识: string
  签名算法: string
  验证结果: string
  snapshotStatus: PreviewSignStatus
  liveStatus: PreviewSignStatus
}

function liveViewOf(artifact: PreviewArtifactEntry): LiveRowView[] {
  return artifact.signs.map((sign) => ({
    signId: sign.signId,
    稿件标识: sign.稿件标识,
    签名算法: sign.签名算法,
    验证结果: sign.验证结果,
    snapshotStatus: sign.status,
    liveStatus: liveStatusOf(sign.signId, sign.status),
  }))
}

const liveStats = computed(() => {
  let valid = 0
  let invalid = 0
  let stale = 0
  for (const artifact of props.preview.artifacts) {
    for (const sign of artifact.signs) {
      const live = liveStatusOf(sign.signId, sign.status)
      if (live === '有效') valid++
      else invalid++
      if (live !== sign.status) stale++
    }
  }
  return { valid, invalid, stale }
})

function badgeClass(status: PreviewSignStatus): string {
  if (status === '有效') return 'badge-green'
  if (status === '已撤回') return 'badge-red'
  if (status === '未通过') return 'badge-yellow'
  return 'badge-gray'
}

function submit() {
  submitting.value = true
  errorMessage.value = ''
  try {
    const result = createVerificationFromPreview(props.preview.previewId, { ...form })
    if (!result.ok || !result.verification) {
      errorMessage.value = result.message
      return
    }
    emit('verified', { deployId: result.deployId as number, previewId: props.preview.previewId })
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.rollback-preview-modal { width: min(960px, 100%); }
.rp-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
.rp-head h3 { margin: 0 0 6px; }
.rp-sub { margin: 0; color: var(--muted); font-size: 13px; }
.rp-meta { background: #f6f8fb; border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; margin: 12px 0; }
.rp-reason { margin: 8px 0 4px; font-size: 13px; }
.rp-note { margin: 4px 0 0; font-size: 12px; color: var(--muted); }
.rp-scope-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.rp-scope h4, .rp-verify h4 { margin: 14px 0 8px; }
.rp-muted { color: var(--muted); font-size: 12px; }
.rp-changed { display: block; color: #b42318; font-size: 11px; margin-top: 2px; }
.rp-stale { background: #fef3c7; color: #92400e; border-radius: 6px; padding: 8px 10px; font-size: 12px; }
.rp-warn { background: #fee2e2; color: #991b1b; border-radius: 6px; padding: 8px 10px; font-size: 12px; }
.rp-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
.rp-form .create-field { margin-bottom: 0; }
.rp-form select, .rp-form input { width: 100%; border: 1px solid #9eafa4; border-radius: 6px; padding: 8px; font: inherit; }
.rp-form .rp-warn, .rp-form .error-text, .rp-form .page-actions { grid-column: 1 / -1; }
@media (max-width: 720px) { .rp-form { grid-template-columns: 1fr; } }
</style>
