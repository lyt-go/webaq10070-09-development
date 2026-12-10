/**
 * 回滚预览相关弹窗的异步包装。
 * 工作台静态只依赖本文件里的 defineAsyncComponent 工厂，
 * RollbackPreviewModal / DeployBasisModal 及其 service/domain/store
 * 会被 Rollup 切到独立 chunk，值班人只浏览回滚/部署列表时浏览器不会下载这些资源，
 * 真正打开预览或核对依据时才按需拉取。
 */
import { defineAsyncComponent } from 'vue'

import ModalLoading from './ModalLoading.vue'

export const AsyncRollbackPreviewModal = defineAsyncComponent({
  loader: () => import('./RollbackPreviewModal.vue'),
  loadingComponent: ModalLoading,
  delay: 120,
})

export const AsyncDeployBasisModal = defineAsyncComponent({
  loader: () => import('./DeployBasisModal.vue'),
  loadingComponent: ModalLoading,
  delay: 120,
})
