#!/usr/bin/env node
// Vertal Chain Studio · embute os arquivos de templates/chain-studio/ em TypeScript para as edge functions
// (Deno não lê arquivos do repositório em produção) e, com --artifacts <pasta out do forge>, grava o ABI +
// bytecode dos contratos padrão (o painel do Vibe Code faz o deploy com a carteira do próprio usuário).
//
//   node scripts/chain-studio-templates.mjs                 → reescreve templates.generated.ts
//   node scripts/chain-studio-templates.mjs --check         → falha se o .generated.ts estiver velho (CI)
//   node scripts/chain-studio-templates.mjs --artifacts templates/chain-studio/contracts/out [--check]
//                                                           → reescreve/compara artifacts.generated.ts (CI roda forge build antes)
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const TPL = join(ROOT, 'templates/chain-studio')
const OUT_DIR = join(ROOT, 'supabase/functions/_shared/chainStudio')
const TEMPLATES_TS = join(OUT_DIR, 'templates.generated.ts')
const ARTIFACTS_TS = join(OUT_DIR, 'artifacts.generated.ts')
const SKIP = new Set(['out', 'cache', 'lib', 'broadcast', 'node_modules'])

const args = process.argv.slice(2)
const check = args.includes('--check')
const artIdx = args.indexOf('--artifacts')

function walk(dir) {
  const files = []
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name)) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files.push(...walk(p))
    else files.push(p)
  }
  return files
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

function writeOrCheck(path, content) {
  if (check) {
    const cur = existsSync(path) ? readFileSync(path, 'utf8') : ''
    if (cur !== content) {
      console.error(`✗ ${relative(ROOT, path)} está desatualizado. Rode: node scripts/chain-studio-templates.mjs${artIdx >= 0 ? ' --artifacts <out>' : ''}`)
      process.exit(1)
    }
    console.log(`✓ ${relative(ROOT, path)} em dia`)
    return
  }
  writeFileSync(path, content)
  console.log(`escrito ${relative(ROOT, path)}`)
}

if (artIdx < 0) {
  const files = {}
  for (const f of walk(TPL)) files[relative(TPL, f)] = readFileSync(f, 'utf8')
  const sources = Object.fromEntries(
    Object.entries(files).filter(([p]) => /^contracts\/src\/.+\.sol$/.test(p)).map(([p, c]) => [p, sha256(c)]),
  )
  const body =
    '// GERADO por scripts/chain-studio-templates.mjs a partir de templates/chain-studio/. NÃO EDITE À MÃO.\n' +
    '// eslint-disable\n' +
    `export const CHAIN_TEMPLATE_FILES: Record<string, string> = ${JSON.stringify(files, null, 2)};\n\n` +
    '/** SHA-256 de cada contrato padrão: o painel compara com o projeto para saber se o bytecode pronto ainda vale. */\n' +
    `export const CHAIN_TEMPLATE_SOURCE_SHA256: Record<string, string> = ${JSON.stringify(sources, null, 2)};\n`
  writeOrCheck(TEMPLATES_TS, body)
} else {
  const outDir = join(ROOT, args[artIdx + 1] ?? '')
  const names = ['ChainToken', 'ChainNFT', 'ChainCollection', 'ChainVault', 'ChainTimelock', 'ChainGovernor']
  const arts = {}
  for (const n of names) {
    const j = JSON.parse(readFileSync(join(outDir, `${n}.sol`, `${n}.json`), 'utf8'))
    const ctor = j.abi.find((x) => x.type === 'constructor') ?? { type: 'constructor', inputs: [] }
    const bytecode = j.bytecode?.object
    if (!/^0x[0-9a-f]+$/i.test(bytecode ?? '')) throw new Error(`bytecode vazio para ${n}`)
    arts[n] = { constructorInputs: ctor.inputs.map((i) => ({ name: i.name, type: i.type })), bytecode }
  }
  const body =
    '// GERADO por scripts/chain-studio-templates.mjs --artifacts (forge build, solc 0.8.30, evm cancun, sem metadata). NÃO EDITE À MÃO.\n' +
    '// O CI recompila templates/chain-studio/contracts e confere byte a byte (bytecode determinístico).\n' +
    '// eslint-disable\n' +
    `export const CHAIN_ARTIFACTS: Record<string, { constructorInputs: Array<{ name: string; type: string }>; bytecode: string }> = ${JSON.stringify(arts, null, 2)};\n`
  writeOrCheck(ARTIFACTS_TS, body)
}
