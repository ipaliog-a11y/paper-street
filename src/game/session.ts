import {
  CLUES,
  LOOP_DURATION,
  ROUTES,
  SUSPECTS,
  getBeatLabel,
  getClockLabel,
  getClue,
  getLightLabel,
  type ClueId,
  type FacadeId,
  type SuspectId,
} from './case.ts'

export type Phase = 'intro' | 'investigate' | 'accuse' | 'solved'
export type Speed = 1 | 2 | 4

export interface Session {
  phase: Phase
  time: number
  playing: boolean
  speed: Speed
  facades: Record<FacadeId, boolean>
  found: ClueId[]
  selectedClue: ClueId | null
  selectedSuspect: SuspectId | null
  deduction: { culprit: string; route: string; evidence: string }
  attempts: number
  hint: string | null
  contradiction: string | null
  toast: string | null
  toastTimer: number
  reducedMotion: boolean
  muted: boolean
  idle: number
  loops: number
}

export interface Effect {
  bell: boolean
  collected: boolean
  folded: boolean
  solved: boolean
  missed: boolean
}

export type Action =
  | { type: 'tick'; dt: number }
  | { type: 'toggle-play' }
  | { type: 'seek'; time: number }
  | { type: 'rewind' }
  | { type: 'cycle-speed' }
  | { type: 'toggle-facade'; id: FacadeId }
  | { type: 'inspect'; id: ClueId }
  | { type: 'collect-visible' }
  | { type: 'select-suspect'; id: SuspectId }
  | { type: 'dismiss-intro' }
  | { type: 'open-accuse' }
  | { type: 'close-accuse' }
  | { type: 'deduce'; field: 'culprit' | 'route' | 'evidence'; value: string }
  | { type: 'submit' }
  | { type: 'restart' }
  | { type: 'toggle-motion' }
  | { type: 'toggle-mute' }

export interface InterfaceView {
  phase: Phase
  clock: string
  beat: string
  light: string
  playing: boolean
  speed: Speed
  recordsOpen: boolean
  machineryOpen: boolean
  found: Array<{ id: string; name: string; short: string; detail: string }>
  signals: number
  selected: { title: string; body: string } | null
  hint: string | null
  contradiction: string | null
  toast: string | null
  canAccuse: boolean
  deduction: { culprit: string; route: string; evidence: string }
  culprits: Array<{ id: string; label: string }>
  routes: Array<{ id: string; label: string }>
  evidence: Array<{ id: string; label: string }>
  reducedMotion: boolean
  muted: boolean
}

const emptyEffect = (): Effect => ({
  bell: false,
  collected: false,
  folded: false,
  solved: false,
  missed: false,
})

function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export function createSession(): Session {
  return {
    phase: 'intro',
    time: 0,
    playing: false,
    speed: 1,
    facades: { records: false, machinery: false },
    found: [],
    selectedClue: null,
    selectedSuspect: null,
    deduction: { culprit: '', route: '', evidence: '' },
    attempts: 0,
    hint: null,
    contradiction: null,
    toast: null,
    toastTimer: 0,
    reducedMotion: prefersReducedMotion(),
    muted: false,
    idle: 0,
    loops: 0,
  }
}

export function clueAvailable(session: Session, id: ClueId): boolean {
  const clue = getClue(id)
  if (session.time < clue.start || session.time > clue.end) return false
  if (clue.requiresFacade && !session.facades[clue.requiresFacade]) return false
  return true
}

export function visibleSignals(session: Session): ClueId[] {
  return CLUES.filter(
    (clue) => clueAvailable(session, clue.id) && !session.found.includes(clue.id),
  ).map((clue) => clue.id)
}

export function toView(session: Session): InterfaceView {
  const selectedClue = session.selectedClue ? getClue(session.selectedClue) : null
  const suspect = SUSPECTS.find((entry) => entry.id === session.selectedSuspect)
  return {
    phase: session.phase,
    clock: getClockLabel(session.time),
    beat: getBeatLabel(session.time),
    light: getLightLabel(session.time),
    playing: session.playing,
    speed: session.speed,
    recordsOpen: session.facades.records,
    machineryOpen: session.facades.machinery,
    found: session.found.map((id) => {
      const clue = getClue(id)
      return { id, name: clue.name, short: clue.short, detail: clue.detail }
    }),
    signals: visibleSignals(session).length,
    selected: selectedClue
      ? { title: selectedClue.name, body: `${selectedClue.short} ${selectedClue.detail}` }
      : suspect
        ? { title: suspect.name, body: `${suspect.role}. ${suspect.description}` }
        : null,
    hint: session.hint,
    contradiction: session.contradiction,
    toast: session.toast,
    canAccuse: session.found.length >= 3 && session.phase !== 'solved' && session.phase !== 'intro',
    deduction: { ...session.deduction },
    culprits: SUSPECTS.map((suspect) => ({
      id: suspect.id,
      label: `${suspect.name}, ${suspect.role}`,
    })),
    routes: ROUTES.map((route) => ({ id: route.id, label: route.label })),
    evidence: session.found.map((id) => ({ id, label: getClue(id).name })),
    reducedMotion: session.reducedMotion,
    muted: session.muted,
  }
}

function clearTransient(session: Session): void {
  session.hint = null
  session.contradiction = null
}

function remember(session: Session, id: ClueId): Effect {
  if (!session.found.includes(id)) session.found.push(id)
  session.selectedClue = id
  session.selectedSuspect = null
  session.toast = 'Clue collected'
  session.toastTimer = 2.2
  session.hint = null
  session.idle = 0
  return { ...emptyEffect(), collected: true }
}

function rejectClue(session: Session, id: ClueId): Effect {
  const clue = getClue(id)
  session.selectedClue = session.found.includes(id) ? id : session.selectedClue
  if (session.found.includes(id)) return emptyEffect()
  if (id === 'empty-cradle' && session.time < clue.start) {
    session.hint = 'The Dawn Key is still in its cradle.'
  } else if (session.time < clue.start) {
    session.hint = 'Nothing has disturbed this yet. Move the dusk loop forward.'
  } else if (session.time > clue.end) {
    session.hint = 'That moment has passed. Rewind the loop.'
  } else if (clue.requiresFacade && !session.facades[clue.requiresFacade]) {
    session.hint =
      clue.requiresFacade === 'records'
        ? 'Open the records wall first.'
        : 'Open the machinery wall first.'
  }
  return emptyEffect()
}

function updateHints(session: Session): void {
  if (session.hint || session.contradiction || session.phase === 'intro' || session.phase === 'solved') {
    return
  }
  if (session.loops >= 2 && !session.found.includes('ladder-marks')) {
    session.hint = 'Watch the lamplighter after the west lamp flares.'
  } else if (session.loops >= 1 && session.found.length < 3) {
    session.hint = 'Open both paper walls and watch the shorter moments.'
  } else if (session.found.length === 0 && session.idle > 25) {
    session.hint = 'Rewind and inspect the lockhouse.'
  }
}

function beginCase(session: Session): void {
  session.phase = 'investigate'
  session.playing = true
}

export function step(session: Session, action: Action): Effect {
  switch (action.type) {
    case 'tick': {
      if (session.toastTimer > 0) {
        session.toastTimer -= action.dt
        if (session.toastTimer <= 0) session.toast = null
      }
      if (!session.playing || session.phase === 'intro') return emptyEffect()
      const previous = session.time
      session.time += action.dt * session.speed
      session.idle += action.dt
      let bell = false
      if (previous < 61 && session.time >= 61) bell = true
      if (session.time >= LOOP_DURATION) {
        session.time %= LOOP_DURATION
        session.loops += 1
      }
      updateHints(session)
      return { ...emptyEffect(), bell }
    }
    case 'toggle-play':
      if (session.phase === 'intro') beginCase(session)
      else if (session.phase !== 'solved') session.playing = !session.playing
      return emptyEffect()
    case 'dismiss-intro':
      beginCase(session)
      return emptyEffect()
    case 'seek':
      session.time = Math.max(0, Math.min(LOOP_DURATION, action.time))
      session.idle = 0
      clearTransient(session)
      return emptyEffect()
    case 'rewind':
      session.time = 0
      session.idle = 0
      clearTransient(session)
      return emptyEffect()
    case 'cycle-speed':
      session.speed = session.speed === 1 ? 2 : session.speed === 2 ? 4 : 1
      return emptyEffect()
    case 'toggle-facade':
      session.facades[action.id] = !session.facades[action.id]
      session.hint = null
      return { ...emptyEffect(), folded: true }
    case 'inspect':
      if (session.phase === 'intro') beginCase(session)
      if (session.found.includes(action.id)) {
        session.selectedClue = action.id
        session.selectedSuspect = null
        return emptyEffect()
      }
      return clueAvailable(session, action.id) ? remember(session, action.id) : rejectClue(session, action.id)
    case 'collect-visible': {
      if (session.phase === 'intro') beginCase(session)
      const next = visibleSignals(session)[0]
      if (!next) {
        session.hint = 'Nothing new is visible at this moment.'
        return emptyEffect()
      }
      return remember(session, next)
    }
    case 'select-suspect':
      session.selectedSuspect = action.id
      session.selectedClue = null
      return emptyEffect()
    case 'open-accuse':
      if (session.found.length < 3) {
        session.hint = 'Collect at least three clues before accusing.'
        return emptyEffect()
      }
      if (session.phase === 'solved') return emptyEffect()
      session.phase = 'accuse'
      session.playing = false
      return emptyEffect()
    case 'close-accuse':
      if (session.phase === 'accuse') session.phase = 'investigate'
      return emptyEffect()
    case 'deduce':
      if (session.phase === 'solved') return emptyEffect()
      session.deduction[action.field] = action.value
      session.contradiction = null
      return emptyEffect()
    case 'submit': {
      if (session.phase !== 'accuse') return emptyEffect()
      const { culprit, route, evidence } = session.deduction
      if (!culprit || !route || !evidence) {
        session.hint = 'Choose a person, a route, and a collected clue.'
        return emptyEffect()
      }
      const solved = culprit === 'gideon' && route === 'transom' && evidence === 'cuff-scrap'
      if (solved) {
        session.phase = 'solved'
        session.playing = false
        session.contradiction = null
        session.hint = null
        return { ...emptyEffect(), solved: true }
      }
      session.attempts += 1
      session.contradiction =
        session.attempts >= 2
          ? 'Still contradictory. Inspect the transom after 6:00:45.'
          : 'That account leaves a contradiction. Recheck the timeline.'
      return { ...emptyEffect(), missed: true }
    }
    case 'restart': {
      const motion = session.reducedMotion
      const muted = session.muted
      Object.assign(session, createSession())
      session.reducedMotion = motion
      session.muted = muted
      return emptyEffect()
    }
    case 'toggle-motion':
      session.reducedMotion = !session.reducedMotion
      return emptyEffect()
    case 'toggle-mute':
      session.muted = !session.muted
      return emptyEffect()
  }
}
