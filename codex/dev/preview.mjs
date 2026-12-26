// A disposable browser demo. No provider requests or changes to real skills/settings.
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { join,resolve } from 'node:path'
import { tmpdir } from 'node:os'
const home = mkdtempSync(join(tmpdir(),'ape-preview-'))
const demo = spawn(process.execPath,['dev/host.mjs'],{stdio:'inherit',env:{
  HOME:home, PATH:process.env.PATH, APE_PI_CODEX:resolve('dev/fake-codex.mjs'), FAKE_MS:'650',
  PORT:'0', NODE_OPTIONS:'--import ' + JSON.stringify(resolve('test/net.mjs'))
}})
demo.on('exit',code => {process.exitCode = code ?? 0})
