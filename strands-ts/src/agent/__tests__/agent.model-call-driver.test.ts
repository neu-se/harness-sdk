// End-to-end wiring test for the pluggable modelCallDriver on the Agent constructor.

import { describe, expect, it } from 'vitest'
import { Agent, RetryRequested, type ModelCallDriver } from '../agent.js'
import { MockMessageModel } from '../../__fixtures__/mock-message-model.js'
import { ModelThrottledError } from '../../errors.js'
import { AfterModelCallEvent } from '../../hooks/events.js'

describe('Agent modelCallDriver wiring', () => {
  it('runs model calls through a custom driver that simply forwards the attempt', async () => {
    const model = new MockMessageModel().addTurn({ type: 'textBlock', text: 'ok' })

    const passthroughDriver: ModelCallDriver = (attempt) => attempt()

    const agent = new Agent({ model, modelCallDriver: passthroughDriver })
    const result = await agent.invoke('hi')

    expect(result.lastMessage.content[0]).toEqual({ type: 'textBlock', text: 'ok' })
  })

  it('lets a custom driver own retry scheduling by catching RetryRequested', async () => {
    const model = new MockMessageModel()
      .addTurn(new ModelThrottledError('throttled'))
      .addTurn({ type: 'textBlock', text: 'ok' })

    let retriesObserved = 0
    const retryOnceDriver: ModelCallDriver = async function* (attempt) {
      while (true) {
        try {
          yield* attempt()
          return
        } catch (err) {
          if (err instanceof RetryRequested) {
            retriesObserved += 1
            continue
          }
          throw err
        }
      }
    }

    const agent = new Agent({ model, modelCallDriver: retryOnceDriver, retryStrategy: null })
    agent.addHook(AfterModelCallEvent, (event) => {
      if (event.error instanceof ModelThrottledError) {
        event.retry = true
      }
    })

    const result = await agent.invoke('hi')

    expect(retriesObserved).toBe(1)
    expect(result.lastMessage.content[0]).toEqual({ type: 'textBlock', text: 'ok' })
  })

  it('throws when a custom driver returns without producing a result', async () => {
    const model = new MockMessageModel().addTurn({ type: 'textBlock', text: 'ok' })

    // Violates the ModelCallDriver contract: never invokes `attempt`, so no
    // attempt ever succeeds and no result is captured.
    const brokenDriver: ModelCallDriver = async function* () {}

    const agent = new Agent({ model, modelCallDriver: brokenDriver })

    await expect(agent.invoke('hi')).rejects.toThrow('model-call driver returned without producing a result')
  })
})
