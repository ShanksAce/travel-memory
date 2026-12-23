import { appendFileSync, lstatSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import process from 'node:process'

const file = '.dev.vars'
function settings() {
  if (!lstatSync(file).isFile() ||
      spawnSync('git', ['check-ignore', '-q', file]).status !== 0) {
    throw new Error('Expected a Git-ignored local settings file.')
  }
  return readFileSync(file, 'utf8')
}

async function configure() {
  const before = settings()
  if (/^\s*(?:export\s+)?(?:RESEND_API_KEY|RECOVERY_FROM_EMAIL)\s*=/m.test(before)) {
    throw new Error('Existing Resend settings preserved.')
  }
  if (!process.stdin.isTTY) throw new Error('Open Configure-Resend.cmd in a terminal.')
  let hidden = false
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!hidden) process.stdout.write(chunk)
      done()
    },
  })
  const rl = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 })
  rl.on('SIGINT', () => rl.close())
  try {
    const address = (await rl.question('Verified sender or Gmail for Resend testing: ')).trim()
    const test = /@gmail\.com$/i.test(address)
    const sender = test ? 'onboarding@resend.dev' : address
    if (!/^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(address)) {
      throw new Error('Invalid address.')
    }
    hidden = true
    process.stdout.write('Resend API key (hidden): ')
    const key = (await rl.question('')).trim()
    process.stdout.write('\n')
    if (!/^re_[A-Za-z0-9_-]+$/.test(key)) throw new Error('Invalid key format.')
    if (settings() !== before) throw new Error('Settings changed. Try again.')
    const recipient = test ? '\r\nRESEND_TEST_TO=' + address : ''
    appendFileSync(file, recipient + '\r\nRECOVERY_FROM_EMAIL=' + sender + '\r\nRESEND_API_KEY=' + key + '\r\n')
    console.log('Saved locally. No email sent. Restart the local preview.')
  } finally {
    rl.close()
  }
}

configure().catch(error => {
  console.error(error.code ? 'Check the local .dev.vars file and permissions.' : error.message)
  process.exitCode = 1
})
