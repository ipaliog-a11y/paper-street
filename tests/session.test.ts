import { describe, expect, it } from 'vitest'
import { createSession, step, visibleSignals } from '../src/game/session.ts'

function playingSession() {
  const session = createSession()
  step(session, { type: 'dismiss-intro' })
  return session
}

describe('Dawn Key case', () => {
  it('keeps the gauge hidden until the machinery wall is open', () => {
    const session = playingSession()
    step(session, { type: 'seek', time: 30 })
    expect(step(session, { type: 'inspect', id: 'pressure-gauge' }).collected).toBe(false)
    step(session, { type: 'toggle-facade', id: 'machinery' })
    expect(step(session, { type: 'inspect', id: 'pressure-gauge' }).collected).toBe(true)
  })

  it('collects the bridge ticket only inside its short window', () => {
    const session = playingSession()
    step(session, { type: 'seek', time: 21 })
    expect(visibleSignals(session)).toContain('bridge-ticket')
    expect(step(session, { type: 'collect-visible' }).collected).toBe(true)
    const late = playingSession()
    step(late, { type: 'seek', time: 40 })
    expect(step(late, { type: 'inspect', id: 'bridge-ticket' }).collected).toBe(false)
    expect(late.hint).toMatch(/passed/i)
  })

  it('says the key is still present before 6:00:42', () => {
    const session = playingSession()
    step(session, { type: 'toggle-facade', id: 'records' })
    step(session, { type: 'seek', time: 20 })
    step(session, { type: 'inspect', id: 'empty-cradle' })
    expect(session.hint).toMatch(/still in its cradle/i)
  })

  it('requires three clues before an accusation', () => {
    const session = playingSession()
    step(session, { type: 'open-accuse' })
    expect(session.phase).toBe('investigate')
    session.found = ['bridge-ticket', 'pressure-gauge', 'ladder-marks']
    step(session, { type: 'open-accuse' })
    expect(session.phase).toBe('accuse')
    expect(session.playing).toBe(false)
  })

  it('rejects a contradictory accusation and solves the true one', () => {
    const session = playingSession()
    session.found = ['bridge-ticket', 'pressure-gauge', 'ladder-marks', 'cuff-scrap']
    step(session, { type: 'open-accuse' })
    step(session, { type: 'deduce', field: 'culprit', value: 'ivy' })
    step(session, { type: 'deduce', field: 'route', value: 'door' })
    step(session, { type: 'deduce', field: 'evidence', value: 'pressure-gauge' })
    expect(step(session, { type: 'submit' }).missed).toBe(true)
    expect(session.contradiction).toMatch(/contradiction/i)
    step(session, { type: 'submit' })
    expect(session.contradiction).toMatch(/transom/i)
    step(session, { type: 'deduce', field: 'culprit', value: 'gideon' })
    step(session, { type: 'deduce', field: 'route', value: 'transom' })
    step(session, { type: 'deduce', field: 'evidence', value: 'cuff-scrap' })
    expect(step(session, { type: 'submit' }).solved).toBe(true)
    expect(session.phase).toBe('solved')
  })

  it('rings the bell when playback crosses the alarm and then loops', () => {
    const session = playingSession()
    step(session, { type: 'seek', time: 60 })
    expect(step(session, { type: 'tick', dt: 1.2 }).bell).toBe(true)
    step(session, { type: 'seek', time: 79 })
    step(session, { type: 'tick', dt: 1.5 })
    expect(session.loops).toBe(1)
    expect(session.time).toBeCloseTo(0.5)
  })

  it('cycles speed and preserves mute when the case restarts', () => {
    const session = playingSession()
    step(session, { type: 'cycle-speed' })
    step(session, { type: 'cycle-speed' })
    expect(session.speed).toBe(4)
    step(session, { type: 'toggle-mute' })
    step(session, { type: 'restart' })
    expect(session.phase).toBe('intro')
    expect(session.muted).toBe(true)
    expect(session.found).toEqual([])
  })

  it('offers a lockhouse hint after a quiet half minute', () => {
    const session = playingSession()
    for (let count = 0; count < 26; count += 1) step(session, { type: 'tick', dt: 1 })
    expect(session.hint).toMatch(/lockhouse/i)
  })
})
