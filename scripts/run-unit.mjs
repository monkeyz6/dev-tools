import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import ts from 'typescript'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const files = [
  'src/tools/model-probe/protocol.ts',
  'src/tools/model-probe/oracles.ts',
  'src/tools/model-probe/oracles.test.ts',
  'src/tools/model-probe/origin.ts',
  'src/tools/model-probe/profiles.ts',
  'src/tools/model-probe/batch.ts',
  'src/tools/model-probe/batch.test.ts',
  'src/tools/ModelProbeExport.ts',
  'src/tools/ModelProbeExport.test.ts',
  'src/tools/model-probe/builtin-tools.ts',
  'src/tools/model-probe/builtin-tools.test.ts',
  'src/tools/model-probe/protocol.test.ts',
  'src/tools/model-probe/profiles.test.ts',
  'src/tools/model-probe/request-id.ts',
  'src/tools/model-probe/request-id.test.ts',
  'src/tools/model-probe/negative.ts',
  'src/tools/model-probe/negative.test.ts',
  'src/tools/model-probe/cell.ts',
  'src/tools/model-probe/cell.test.ts',
  'src/tools/model-probe/matrix-present.ts',
  'src/tools/model-probe/matrix-present.test.ts',
  'src/tools/model-probe/muse-media.ts',
  'src/tools/model-probe/fingerprints.ts',
  'src/tools/model-probe/muse-spec.ts',
  'src/tools/model-probe/muse-spec.test.ts',
  'src/tools/model-probe/muse-replay.test.ts',
  'src/tools/model-probe/gemini-spec.ts',
  'src/tools/model-probe/gemini-spec.test.ts',
  'src/tools/cache-hit/matrix.ts',
  'src/tools/cache-hit/matrix.test.ts',
  'src/tools/cache-hit/export.ts',
  'src/tools/cache-hit/export.test.ts',
  'src/tools/video-report/types.ts',
  'src/tools/video-report/errors.ts',
  'src/tools/video-report/errors.test.ts',
  'src/tools/video-report/retry.ts',
  'src/tools/video-report/retry.test.ts',
  'src/tools/video-report/official-url.ts',
  'src/tools/video-report/official-url.test.ts',
  'src/tools/video-report/seedance-url.ts',
  'src/tools/video-report/seedance-url.test.ts',
  'src/tools/video-report/summary.ts',
  'src/tools/video-report/batches.ts',
  'src/tools/video-report/google-omni.ts',
  'src/tools/video-report/google-omni.test.ts',
  'src/tools/video-report/seedance-features.ts',
  'src/tools/video-report/seedance-features.test.ts',
  'src/tools/video-report/asset-empty-name.ts',
  'src/tools/video-report/asset-empty-name.test.ts',
  'src/tools/video-report/asset-query.ts',
  'src/tools/video-report/asset-query.test.ts',
  'src/tools/video-report/minimax.ts',
  'src/tools/video-report/minimax.test.ts',
  'src/tools/video-report/kling.ts',
  'src/tools/video-report/kling.test.ts',
  'src/tools/video-report/kling-assets.ts',
  'src/tools/video-report/kling-assets.test.ts',
  'src/tools/video-report/schedule.ts',
  'src/tools/video-report/schedule.test.ts',
  'src/shared/video-meta.ts',
  'src/shared/video-meta.test.ts',
  'src/shared/run-pool.ts',
  'src/shared/run-pool.test.ts',
  'src/tools/img-report/carrier.ts',
  'src/tools/img-report/carrier.test.ts',
  'src/tools/img-report/types.ts',
  'src/tools/img-report/interactions.ts',
  'src/tools/img-report/interactions.test.ts',
  'src/tools/img-report/generate-content.ts',
  'src/tools/img-report/generate-content.test.ts',
  'src/tools/img-report/gpt-image.ts',
  'src/tools/img-report/gpt-image.test.ts',
  'src/tools/img-report/minimax.ts',
  'src/tools/img-report/minimax.test.ts',
  'src/tools/img-report/seedream-ark.ts',
  'src/tools/img-report/seedream-ark.test.ts',
  'src/tools/img-report/summary.ts',
  'src/tools/img-report/summary.test.ts',
  'src/tools/img-report/c2pa.ts',
  'src/tools/img-report/c2pa.test.ts',
  'src/tools/img-report/c2pa-wasm.test.ts',
]
const outDir = join(root, '.tmp-unit')
rmSync(outDir, { recursive: true, force: true })

for (const rel of files) {
  const src = readFileSync(join(root, rel), 'utf8')
  let { outputText } = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: rel,
  })
  // 同目录与上级相对路径的 .ts 都改成 .js。只改 ./ 时，../../shared/video-meta.ts 在 Node 里找不到。
  outputText = outputText.replace(/from (['"])((?:\.\.?\/)+[^'"]+?)(?:\.ts)?\1/g, (_m, q, spec) => {
    const base = String(spec).replace(/\.js$/, '')
    return `from ${q}${base}.js${q}`
  })
  const dest = join(outDir, rel.replace(/\.ts$/, '.js'))
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, outputText)
}

const r = spawnSync(
  process.execPath,
  [
    '--test',
    join(outDir, 'src/tools/model-probe/batch.test.js'),
    join(outDir, 'src/tools/ModelProbeExport.test.js'),
    join(outDir, 'src/tools/model-probe/builtin-tools.test.js'),
    join(outDir, 'src/tools/model-probe/protocol.test.js'),
    join(outDir, 'src/tools/model-probe/oracles.test.js'),
    join(outDir, 'src/tools/model-probe/profiles.test.js'),
    join(outDir, 'src/tools/model-probe/request-id.test.js'),
    join(outDir, 'src/tools/model-probe/negative.test.js'),
    join(outDir, 'src/tools/model-probe/cell.test.js'),
    join(outDir, 'src/tools/model-probe/matrix-present.test.js'),
    join(outDir, 'src/tools/model-probe/muse-spec.test.js'),
    join(outDir, 'src/tools/model-probe/muse-replay.test.js'),
    join(outDir, 'src/tools/model-probe/gemini-spec.test.js'),
    join(outDir, 'src/tools/cache-hit/matrix.test.js'),
    join(outDir, 'src/tools/cache-hit/export.test.js'),
    join(outDir, 'src/tools/video-report/errors.test.js'),
    join(outDir, 'src/tools/video-report/retry.test.js'),
    join(outDir, 'src/tools/video-report/official-url.test.js'),
    join(outDir, 'src/tools/video-report/seedance-url.test.js'),
    join(outDir, 'src/tools/video-report/google-omni.test.js'),
    join(outDir, 'src/tools/video-report/seedance-features.test.js'),
    join(outDir, 'src/tools/video-report/asset-empty-name.test.js'),
    join(outDir, 'src/tools/video-report/asset-query.test.js'),
    join(outDir, 'src/tools/video-report/minimax.test.js'),
    join(outDir, 'src/tools/video-report/kling.test.js'),
    join(outDir, 'src/tools/video-report/kling-assets.test.js'),
    join(outDir, 'src/shared/video-meta.test.js'),
    join(outDir, 'src/shared/run-pool.test.js'),
    join(outDir, 'src/tools/video-report/schedule.test.js'),
    join(outDir, 'src/tools/img-report/carrier.test.js'),
    join(outDir, 'src/tools/img-report/summary.test.js'),
    join(outDir, 'src/tools/img-report/gpt-image.test.js'),
    join(outDir, 'src/tools/img-report/minimax.test.js'),
    join(outDir, 'src/tools/img-report/seedream-ark.test.js'),
    join(outDir, 'src/tools/img-report/interactions.test.js'),
    join(outDir, 'src/tools/img-report/generate-content.test.js'),
    join(outDir, 'src/tools/img-report/c2pa.test.js'),
    join(outDir, 'src/tools/img-report/c2pa-wasm.test.js'),
  ],
  { stdio: 'inherit' },
)
process.exit(r.status ?? 1)
