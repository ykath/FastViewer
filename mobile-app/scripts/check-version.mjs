import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const packageVersion = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8')).version
const cargo = readFileSync(join(appRoot, 'src-tauri/Cargo.toml'), 'utf8')
const cargoVersion = cargo.match(/\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m)?.[1]

const errors = []
if (!packageVersion) errors.push('package.json 缺少 version')
if (cargoVersion !== packageVersion) errors.push(`Cargo.toml version 是 ${cargoVersion ?? '缺失'}，package.json 是 ${packageVersion}`)

if (errors.length > 0) {
  console.error(errors.join('\n'))
  process.exit(1)
}

console.log('Windows ' + packageVersion)
