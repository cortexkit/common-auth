import { expect, test } from 'bun:test'

test('shared sidebar distinguishes no reading from exhausted quota', async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      '--preload',
      './test/sidebar-peer-preload.ts',
      'test/quota-sidebar/readings-render.tsx',
    ],
    { stdout: 'pipe', stderr: 'pipe' },
  )
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: '' })
  expect(stdout).toContain('6 reading-state frames and style spans matched')
}, 30_000)

test('collapsed sidebar does not present an exhausted sample as current after its reset', async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      '--preload',
      './test/sidebar-peer-preload.ts',
      'test/quota-sidebar/post-reset-render.tsx',
    ],
    { stdout: 'pipe', stderr: 'pipe' },
  )
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: '' })
  const [before, after] = stdout.trim().split('\n')
  expect(before).toContain('5h 0% left')
  if (after === undefined) throw new Error('Missing post-reset account row')
  expect(after).toContain('reset since last check')
  expect(after).not.toContain('0% left')
}, 30_000)
