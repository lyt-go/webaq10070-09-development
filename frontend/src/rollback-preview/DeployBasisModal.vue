<template>
  <div class="modal-backdrop" data-testid="deploy-basis-modal" @click.self="$emit('close')">
    <div class="modal rollback-preview-modal" role="dialog" aria-modal="true" aria-label="部署核验预览依据">
      <header class="rp-head">
        <div>
          <h3>部署核验的预览依据</h3>
          <p class="rp-sub">
            核验办理 <strong class="mono">{{ verification.verificationId }}</strong>
            · 依据预览 <strong class="mono">{{ verification.previewId }}</strong>
            · 回滚单 <strong class="mono">{{ verification.rollbackDocId }}</strong>
          </p>
        </div>
        <button class="btn ghost" type="button" data-testid="db-close" @click="$emit('close')">关闭</button>
      </header>

      <section class="rp-meta">
        <dl class="cross-dl">
          <div><dt>目标版本</dt><dd class="mono">{{ verification.targetVersion }}</dd></div>
          <div><dt>部署环境 / 脚本</dt><dd>{{ verification.env }} / <span class="mono">{{ verification.script }}</span></dd></div>
          <div><dt>办理结论</dt><dd>{{ verification.passMark }}</dd></div>
          <div><dt>值班人 / 时刻</dt><dd>{{ verification.operator }} · <span class="mono">{{ verification.createdAt }}</span></dd></div>
          <div><dt>范围产物</dt><dd>{{ verification.artifactCount }} 件</dd></div>
          <div><dt>有效签名计入</dt><dd class="health-good">{{ verification.validSignCount }} 条</dd></div>
          <div><dt>失效签名（未计入）</dt><dd :class="verification.invalidSignCount > 0 ? 'health-bad' : 'health-good'">{{ verification.invalidSignCount }} 条</dd></div>
          <div><dt>无签名产物</dt><dd>{{ verification.unsignedArtifactCount }} 件</dd></div>
        </dl>
        <p class="rp-reason">{{ verification.summary }}</p>
        <p v-if="verification.staleSignCount > 0" class="rp-stale">
          预览打开后有 {{ verification.staleSignCount }} 条签名状态变更，办理时已按实时状态复核；本记录保留办理当时的决定。
        </p>
      </section>

      <section class="rp-scope">
        <h4>逐条签名核对（按办理当时实时复核固化）</h4>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>签名稿件 / 对象</th>
                <th>算法 / 结果</th>
                <th>预览打开时</th>
                <th>办理时实时</th>
                <th>是否计入新确认</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in verification.signItems"
                :key="item.signId"
                :data-testid="`db-sign-${item.signId}`"
                :data-counted="String(item.counted)"
              >
                <td>
                  <div class="mono">{{ item.稿件标识 }}</div>
                  <small class="rp-muted">{{ item.签名对象 }}</small>
                </td>
                <td>{{ item.签名算法 }} / {{ item.验证结果 }}</td>
                <td><span class="badge" :class="badgeClass(item.status, item.snapshotStatus)">{{ item.snapshotStatus }}</span></td>
                <td><span class="badge" :class="badgeClass(item.status)">{{ item.currentStatus }}</span></td>
                <td>
                  <span v-if="item.counted" class="badge badge-green">已计入</span>
                  <span v-else class="badge badge-red" data-testid="db-excluded">未计入</span>
                </td>
                <td class="rp-detail">{{ item.detail }}</td>
              </tr>
              <tr v-if="!verification.signItems.length">
                <td colspan="6" class="empty-state">该预览范围内没有签名验证记录</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { PreviewSignStatus, RollbackVerification } from './types'

defineProps<{ verification: RollbackVerification }>()
defineEmits<{ (e: 'close'): void }>()

function badgeClass(status: PreviewSignStatus, snapshotStatus?: string): string {
  // 快照列按记录状态（草稿/待确认/已确认/已撤回）上色，实时列按核对结论上色。
  if (snapshotStatus !== undefined) {
    if (snapshotStatus === '已撤回') return 'badge-red'
    if (snapshotStatus === '已确认') return 'badge-green'
    if (snapshotStatus === '待确认') return 'badge-yellow'
    return 'badge-gray'
  }
  if (status === '有效') return 'badge-green'
  if (status === '已撤回') return 'badge-red'
  if (status === '未通过') return 'badge-yellow'
  return 'badge-gray'
}
</script>

<style scoped>
.rollback-preview-modal { width: min(980px, 100%); }
.rp-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
.rp-head h3 { margin: 0 0 6px; }
.rp-sub { margin: 0; color: var(--muted); font-size: 13px; }
.rp-meta { background: #f6f8fb; border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; margin: 12px 0; }
.rp-reason { margin: 8px 0 4px; font-size: 13px; }
.rp-stale { background: #fef3c7; color: #92400e; border-radius: 6px; padding: 8px 10px; font-size: 12px; }
.rp-muted { color: var(--muted); font-size: 12px; }
.rp-detail { font-size: 12px; white-space: normal; min-width: 220px; }
.rp-scope h4 { margin: 14px 0 8px; }
</style>
