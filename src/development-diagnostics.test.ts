import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { mkdtemp, mkdir, writeFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { developmentHost, closeDevelopmentDiagnostics, developmentTool } from './development-diagnostics'

test('개발용 opt-in과 collector가 없는 공개 실행은 기록·도구 동작을 바꾸지 않는다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pod-no-diagnostics-'))
  try {
    const host = { panels: {} }, url = pathToFileURL(dir + '/')
    assert.equal(await developmentHost(host, url), host)
    assert.deepEqual(await readdir(dir), [])
    await mkdir(join(dir, '.local'))
    await writeFile(join(dir, '.local/enabled.json'), JSON.stringify({ schema: 1, enabled: false }))
    assert.equal(await developmentHost(host, url), host)
    await writeFile(join(dir, '.local/enabled.json'), JSON.stringify({ schema: 1, enabled: true }))
    assert.equal(await developmentHost(host, url), host)
    let calls = 0
    assert.equal(await developmentTool(undefined, 'pod_send_session', async () => { calls++; return 'unchanged' }), 'unchanged')
    assert.equal(calls, 1)
    await closeDevelopmentDiagnostics()
  } finally { await rm(dir, { recursive: true, force: true }) }
})
