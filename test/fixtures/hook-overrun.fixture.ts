import { afterAll, test as bunTest } from 'bun:test'
import { lifetimeHooks } from './lifetime-hooks.js'

const { promise: afterTests, resolve: releaseAfterTests } =
  Promise.withResolvers<void>()
// Release deliberately blocked bodies after the successor has attempted setup,
// but before the lifetime's final drain.
afterAll(() => releaseAfterTests())
const hooks = lifetimeHooks(200)
hooks.afterEach(() => {}, 200)
if (process.env.HOOK_OVERRUN_PREABORT === '1') {
  const name = 'intentional body resumes after cancellation'
  hooks.test(
    name,
    async () => {
      const signal = hooks.lifetime.signal
      // Wait independently of untilCancelled so it is first called with an
      // already-aborted signal.
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true }),
      )
      if (process.env.HOOK_OVERRUN_PREABORT_LISTENER === '1') {
        await new Promise<void>((resolve) =>
          signal.addEventListener('abort', () => resolve(), { once: true }),
        )
      } else await hooks.lifetime.untilCancelled()
    },
    20,
  )
  hooks.test('successor remains observable', () => {
    console.log('successor setup was allowed')
  })
} else if (process.env.HOOK_OVERRUN_NORMAL === '1') {
  hooks.test('normal body has no late outcome', () => {
    if (process.env.HOOK_OVERRUN_UNRELATED === '1') {
      void afterTests.then(() => {
        throw new Error('unrelated late rejection')
      })
    }
    if (process.env.HOOK_OVERRUN_NORMAL_REJECT === '1')
      throw new Error('ordinary body assertion')
  })
} else {
  const name = 'intentional body outlives its hook'
  const control = process.env.HOOK_OVERRUN_CONTROL === '1'
  const blockSuccessor = process.env.HOOK_OVERRUN_BLOCK_SUCCESSOR === '1'
  const body = async () => {
    // Bun's real deadline abandons the body. Teardown cancellation releases it
    // as soon as the drain starts, unless the case needs the drain to time out.
    if (control || blockSuccessor) await afterTests
    else await hooks.lifetime.untilCancelled()
    if (process.env.HOOK_OVERRUN_FULFILL !== '1')
      throw new Error('owned late assertion')
  }
  if (control) {
    bunTest(name, () => hooks.lifetime.tracked(body), 20)
  } else {
    hooks.test(name, body, 20)
  }
  hooks.test('successor remains observable', () => {
    console.log('successor setup was allowed')
  })
}
