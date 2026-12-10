/**
 * 回滚预览领域不变量的 Node 冒烟测试（不依赖浏览器/Vitest）。
 * 用 esbuild 把 TS 即时转译后运行：node scripts/test-rollback-preview.mjs
 */
import { build, transformSync } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const outDir = join(here, '.tmp-test')
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

function tsToJs(code) {
  return transformSync(code, { loader: 'ts', format: 'esm' }).code
}

// 简易内存 localStorage 与 window 桩，让 preview-store 可在 Node 下运行。
const memory = new Map()
globalThis.window = {
  localStorage: {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  },
}
globalThis.localStorage = globalThis.window.localStorage

let failures = 0
function check(name, cond, extra = '') {
  if (cond) {
    console.log(`  ✓ ${name}`)
  } else {
    failures++
    console.error(`  ✗ ${name} ${extra}`)
  }
}

async function loadTsModule(relativePath) {
  const abs = join(root, relativePath)
  const code = tsToJs(readFileSync(abs, 'utf8'))
  const outName = relativePath.replace(/[\\/]/g, '__').replace(/\.ts$/, '.mjs')
  const outFile = join(outDir, outName)
  const href = (name) => JSON.stringify(pathToFileURL(join(outDir, name)).href)
  // 改写 @/ 与相对导入到可解析路径。
  const rewritten = code
    .replaceAll(/['"]@\/data\/local-store['"]/g, href('data__local-store.mjs'))
    .replaceAll(/['"]@\/data\/types['"]/g, href('src__data__types.mjs'))
    .replaceAll(/['"]\.\/types['"]/g, href('src__rollback-preview__types.mjs'))
    .replaceAll(/['"]\.\/domain['"]/g, href('src__rollback-preview__domain.mjs'))
    .replaceAll(/['"]\.\/preview-store['"]/g, href('src__rollback-preview__preview-store.mjs'))
  writeFileSync(outFile, rewritten)
  return import(pathToFileURL(outFile).href)
}

// 先产出各依赖模块。
await loadTsModule('src/data/types.ts')
await loadTsModule('src/rollback-preview/types.ts')

// local-store 依赖 seed，这里用桩替代，避免拉起整个种子数据。
const storeStub = `
let db = new Map()
export function listRows(key) { return db.get(key) ?? [] }
export function saveRows(key, rows) { db.set(key, rows) }
export function allRows() { return Object.fromEntries(db) }
export function resetRows() { return [] }
`
writeFileSync(join(outDir, 'data__local-store.mjs'), storeStub)
const localStore = await import(pathToFileURL(join(outDir, 'data__local-store.mjs')).href)

const domain = await loadTsModule('src/rollback-preview/domain.ts')
const store = await loadTsModule('src/rollback-preview/preview-store.ts')
const service = await loadTsModule('src/rollback-preview/service.ts')

// ===== 夹具：回滚单 3.2.0 -> 3.1.0；3.1.0 有 1 件产物、两份签名 =====
const rollbackRow = {
  id: 1, status: '已确认', pending: false, abnormal: false,
  回滚版本: '3.1.0', 原版本号: '3.2.0', 回滚原因: '签名验证失败导致生产环境问题，紧急回滚恢复',
  稿件标识: 'ROLB-0001', 经手编辑: '李明', 登记日期: '2025-12-02', 备注: '',
}
const artifacts310 = [
  { id: 4, status: '已撤回', pending: false, abnormal: true,
    产物路径: '/dist/js/legacy-bundle.old.js', 编译版本: '3.1.0',
    签名摘要: 'd4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5',
    稿件标识: 'ARTF-0004', 经手编辑: '李明', 登记日期: '2025-11-15', 备注: '' },
]
const signRows = [
  // 第一份：GPG 未通过
  { id: 4, status: '草稿', pending: true, abnormal: false,
    签名对象: '/dist/js/legacy-bundle.old.js', 签名算法: 'GPG', 验证结果: '未通过',
    稿件标识: 'SIGN-0004', 经手编辑: '李明', 登记日期: '2025-11-15', 备注: '' },
  // 第二份：RSA 通过（撤回中的将是它）
  { id: 6, status: '已确认', pending: false, abnormal: false,
    签名对象: '/dist/js/legacy-bundle.old.js', 签名算法: 'RSA-SHA256', 验证结果: '通过',
    稿件标识: 'SIGN-0006', 经手编辑: '李明', 登记日期: '2025-11-10', 备注: '' },
]
localStore.saveRows('rollback', [rollbackRow])
localStore.saveRows('artifact', artifacts310)
localStore.saveRows('sign', signRows)
localStore.saveRows('deploy', [])

console.log('\n[1] buildPreview 圈定范围并固化快照')
const built = domain.buildPreview(rollbackRow, artifacts310, signRows, 'RBPV-0001', '2026-12-10 10:00:00')
check('目标版本=3.1.0', built.preview.targetVersion === '3.1.0')
check('范围产物 1 件', built.preview.artifacts.length === 1)
check('范围签名 2 条（含未通过/撤回中的都要交代）', built.preview.artifacts[0].signs.length === 2)
const snapStatuses = built.preview.artifacts[0].signs.map((s) => s.status).sort()
check('快照结论含 有效+未通过', snapStatuses.join(',') === '有效,未通过', snapStatuses.join(','))

console.log('\n[2] 打开预览 -> 编号 RBPV-0001 且持久化')
const opened = service.openRollbackPreview(1)
check('打开成功', opened.ok, opened.message)
check('编号 RBPV-0001', opened.preview?.previewId === 'RBPV-0001')
check('已写入预览存储', store.listPreviews().length === 1)

console.log('\n[3] 签名撤回发生在预览打开之后，旧快照不变、实时复核把它排除')
const afterWithdraw = signRows.map((r) =>
  r.id === 6 ? { ...r, status: '已撤回', abnormal: true } : r,
)
localStore.saveRows('sign', afterWithdraw)
const storedPreview = store.getPreview('RBPV-0001')
const stillValidInSnapshot = storedPreview.artifacts[0].signs.find((s) => s.signId === 6)
check('旧快照里 SIGN-0006 仍记录打开时状态（已确认/有效），快照不可变',
  stillValidInSnapshot.recordStatus === '已确认' && stillValidInSnapshot.status === '有效')
const rechecked = domain.recheckSigns(storedPreview, localStore.listRows('sign'))
const live6 = rechecked.find((i) => i.signId === 6)
check('实时复核 SIGN-0006 = 已撤回', live6.status === '已撤回' && live6.currentStatus === '已撤回')
check('撤回签名 counted=false', live6.counted === false)
check('检测到快照->实时的状态变更 stale=1',
  domain.summarizeVerification(storedPreview, rechecked).staleSignCount === 1)
check('有效签名计数 0，失效计数 2',
  domain.summarizeVerification(storedPreview, rechecked).validSignCount === 0 &&
  domain.summarizeVerification(storedPreview, rechecked).invalidSignCount === 2)

console.log('\n[4] 撤回中仍可从已打开预览发起核验，但「通过」被拦截')
const blocked = service.createVerificationFromPreview('RBPV-0001', {
  env: '生产环境', script: 'rollback-verify.sh', passMark: '通过', operator: '值班人甲',
})
check('通过结论被拒绝', !blocked.ok && /不能登记为「通过」/.test(blocked.message), blocked.message)
const warned = service.createVerificationFromPreview('RBPV-0001', {
  env: '生产环境', script: 'rollback-verify.sh', passMark: '警告', operator: '值班人甲',
})
check('警告结论办理成功', warned.ok, warned.message)
check('生成核验编号 RBVR-0001', warned.verification?.verificationId === 'RBVR-0001')
check('部署验证记录已写入', localStore.listRows('deploy').length === 1)
const deployRow = localStore.listRows('deploy')[0]
check('部署记录挂接预览依据 RBPV-0001', deployRow['预览依据编号'] === 'RBPV-0001')
check('部署记录备注交代预览编号', String(deployRow['备注']).includes('RBPV-0001'))
check('部署记录失效签名数=2', Number(deployRow['失效签名数']) === 2)
check('部署记录有效签名数=0', Number(deployRow['有效签名数']) === 0)
check('核验条目里撤回签名未计入', warned.verification.signItems.find((i) => i.signId === 6).counted === false)

console.log('\n[5] 退回回滚页选另一版本 -> 必须得到新预览编号与新范围')
const rollbackRow2 = {
  id: 2, status: '已确认', pending: false, abnormal: false,
  回滚版本: '3.2.0', 原版本号: '3.2.1-beta', 回滚原因: 'Beta版构建产物异常，签名摘要不匹配',
  稿件标识: 'ROLB-0002', 经手编辑: '王芳', 登记日期: '2025-12-05', 备注: '',
}
localStore.saveRows('rollback', [rollbackRow, rollbackRow2])
localStore.saveRows('artifact', [
  ...artifacts310,
  { id: 1, status: '草稿', pending: true, abnormal: false,
    产物路径: '/dist/js/app.abc123.js', 编译版本: '3.2.0', 签名摘要: 'aa'.repeat(32),
    稿件标识: 'ARTF-0001', 经手编辑: '李明', 登记日期: '2025-12-01', 备注: '' },
  { id: 2, status: '已确认', pending: false, abnormal: false,
    产物路径: '/dist/css/theme.def456.css', 编译版本: '3.2.0', 签名摘要: 'bb'.repeat(32),
    稿件标识: 'ARTF-0002', 经手编辑: '王芳', 登记日期: '2025-12-01', 备注: '' },
])
const opened2 = service.openRollbackPreview(2)
check('第二次打开得到新编号 RBPV-0002', opened2.preview?.previewId === 'RBPV-0002')
check('新范围是 3.2.0 的 2 件产物', opened2.preview?.artifacts.length === 2 && opened2.preview.targetVersion === '3.2.0')
check('两份预览并存（旧范围不被覆盖）', store.listPreviews().length === 2)

console.log('\n[6] 第一次办理结果仍可按原决定核对（依据不可变）')
const firstVerification = store.getVerification('RBVR-0001')
check('核验记录仍指向 RBPV-0001', firstVerification.previewId === 'RBPV-0001')
check('核验时的实时复核条目被固化保留', firstVerification.signItems.length === 2)
check('可按 deployId 反查依据', store.verificationsForDeploy(deployRow.id).length === 1)

console.log('\n[7] 输入校验')
check('缺字段被拒', !service.createVerificationFromPreview('RBPV-0002', { env: '', script: '', passMark: '', operator: '' }).ok)
check('非法环境被拒', !service.createVerificationFromPreview('RBPV-0002', { env: '火星环境', script: 'a.sh', passMark: '警告', operator: '' }).ok)
check('脚本后缀被拒', !service.createVerificationFromPreview('RBPV-0002', { env: '测试环境', script: 'a.exe', passMark: '警告', operator: '' }).ok)
check('不存在的预览被拒', !service.createVerificationFromPreview('RBPV-9999', { env: '测试环境', script: 'a.sh', passMark: '警告', operator: '' }).ok)

rmSync(outDir, { recursive: true, force: true })
console.log(failures === 0 ? '\n全部通过 ✅' : `\n${failures} 项失败 ❌`)
process.exit(failures === 0 ? 0 : 1)
