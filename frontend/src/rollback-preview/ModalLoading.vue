<template>
  <div class="modal-backdrop">
    <div class="modal rp-loading" role="status">
      <span class="loading-indicator">正在加载预览资源…</span>
    </div>
  </div>
</template>

<style scoped>
.rp-loading { width: min(420px, 100%); display: grid; place-items: center; padding: 40px; color: var(--muted); }
</style>
