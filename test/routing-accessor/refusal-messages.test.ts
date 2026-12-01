import { expect, test } from 'bun:test'
import { hasUnsafeWording } from '../../src/limits/wording.js'
import {
  SELECTION_WAIT_ENDED_MESSAGE,
  SIGN_IN_REQUIRED_MESSAGE,
} from '../../src/routing-accessor/index.js'

// Thalamus's runner matches these whole messages, so a change is a contract
// change: the recogniser must move first.
test('runner-recognised refusal messages keep their exact text', () => {
  expect(SELECTION_WAIT_ENDED_MESSAGE).toBe(
    'No account is available yet. The wait for an account ended; send the message again to keep waiting.',
  )
  expect(SIGN_IN_REQUIRED_MESSAGE).toBe(
    'The account for this agent needs a new sign-in. Sign in again, then send the message again.',
  )
})

test('runner-recognised refusal messages never match a host retry pattern', () => {
  expect(hasUnsafeWording(SELECTION_WAIT_ENDED_MESSAGE)).toBe(false)
  expect(hasUnsafeWording(SIGN_IN_REQUIRED_MESSAGE)).toBe(false)
})
