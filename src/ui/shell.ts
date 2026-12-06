export interface InterfaceView {
  phase: 'intro' | 'investigate' | 'accuse' | 'solved'
  clock: string
  beat: string
  light: string
  playing: boolean
  speed: 1 | 2 | 4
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

export interface InterfaceActions {
  dismissIntro(): void
  togglePlay(): void
  seek(time: number): void
  rewind(): void
  cycleSpeed(): void
  toggleFacade(id: 'records' | 'machinery'): void
  collectVisible(): void
  openAccuse(): void
  closeAccuse(): void
  setDeduction(field: 'culprit' | 'route' | 'evidence', value: string): void
  submitDeduction(): void
  restart(): void
  toggleMotion(): void
  toggleMute(): void
  nudgeYaw(direction: -1 | 1): void
}

export interface InterfaceController {
  update(view: InterfaceView): void
  destroy(): void
}

type DeductionField = 'culprit' | 'route' | 'evidence'
type Choice = { id: string; label: string }

export function mountInterface(root: HTMLElement, actions: InterfaceActions): InterfaceController {
  const abort = new AbortController()
  const { signal } = abort
  let destroyed = false
  let pointerDown = false
  let adjusting = false
  let adjustedAt = 0
  let seenPhase: InterfaceView['phase'] | null = null
  let foundKey = ''
  let culpritKey = ''
  let routeKey = ''
  let evidenceKey = ''

  const docket = element('aside', 'docket')
  docket.setAttribute('aria-label', 'Case docket')

  const mast = element('header', 'mast')
  const grip = element('div', 'grip')
  grip.setAttribute('aria-hidden', 'true')
  const title = element('h1', undefined, 'The Dawn Key')
  title.id = 'ps-title'
  mast.append(
    grip,
    element('p', 'kicker', 'Municipal case 06-042'),
    title,
    element('p', 'place', 'Larkspur Lock'),
  )

  const toast = liveRegion('toast', 'status', 'polite')
  const hint = liveRegion('hint', 'status', 'polite')
  const contradiction = liveRegion('contradiction', 'alert', 'assertive')

  const intro = element('section', 'panel')
  intro.dataset.panel = 'intro'
  const briefing = element(
    'p',
    'briefing',
    'The ceremonial key vanished while the lock was closing. Scrub the 80-second dusk loop, open the paper walls, and collect five clues.',
  )
  briefing.id = 'ps-briefing'
  const watch = button('Watch the loop', actions.dismissIntro, signal, 'primary')
  watch.setAttribute('aria-describedby', briefing.id)
  intro.append(element('h2', undefined, 'Case briefing'), briefing, watch)

  const investigate = element('section', 'panel')
  investigate.dataset.panel = 'investigate'
  investigate.hidden = true
  const investigateTitle = element('h2', 'vh', 'Investigation')
  investigateTitle.id = 'ps-invest-title'
  investigate.setAttribute('aria-labelledby', investigateTitle.id)

  const clock = element('time', 'clock', '6:00:00')
  clock.dataset.testid = 'clock'
  clock.dateTime = '6:00:00'
  const lightValue = element('span', 'light-value')
  const light = element('p', 'light')
  light.append(element('span', 'meta', 'Light'), lightValue)
  const beat = element('p', 'beat')
  beat.dataset.testid = 'beat'
  const status = element('div', 'status')
  status.append(clock, light, beat)

  const play = button('Play', actions.togglePlay, signal)
  const rewind = button('Rewind', actions.rewind, signal)
  const speed = button('Speed', actions.cycleSpeed, signal)
  const speedRate = element('span', 'rate', ' 1×')
  speed.append(speedRate)
  const transport = element('div', 'row transport')
  transport.append(play, rewind, speed)

  const sliderLabel = element('label', undefined, 'Dusk loop time')
  sliderLabel.htmlFor = 'ps-dusk-time'
  const slider = document.createElement('input')
  slider.id = 'ps-dusk-time'
  slider.type = 'range'
  slider.min = '0'
  slider.max = '80'
  slider.step = '0.1'
  slider.value = '0'
  slider.setAttribute('aria-valuetext', '6:00:00')
  const timeline = element('div', 'timeline')
  timeline.append(sliderLabel, slider)

  const records = button('Records wall', () => actions.toggleFacade('records'), signal)
  const machinery = button('Machinery wall', () => actions.toggleFacade('machinery'), signal)
  records.setAttribute('aria-pressed', 'false')
  machinery.setAttribute('aria-pressed', 'false')
  const walls = element('div', 'row halves')
  walls.setAttribute('role', 'group')
  walls.setAttribute('aria-label', 'Paper walls')
  walls.append(records, machinery)

  const turnLeft = button('Turn left', () => actions.nudgeYaw(-1), signal)
  const turnRight = button('Turn right', () => actions.nudgeYaw(1), signal)
  const look = element('div', 'row halves')
  look.setAttribute('role', 'group')
  look.setAttribute('aria-label', 'Look across the lock')
  look.append(turnLeft, turnRight)

  const signals = element('p', 'signals', 'Visible signals: 0')
  signals.dataset.testid = 'signals'
  signals.setAttribute('aria-live', 'polite')
  signals.setAttribute('aria-atomic', 'true')
  const collect = button('Collect visible signal', actions.collectVisible, signal)
  const collectBlock = element('div', 'collect')
  collectBlock.append(signals, collect)

  const slip = element('article', 'slip')
  slip.hidden = true
  const slipTitle = element('h3')
  const slipBody = element('p')
  slip.append(slipTitle, slipBody)

  const foundTitle = element('h2', undefined, 'Found clues')
  foundTitle.id = 'ps-found-title'
  const foundCount = element('p', 'count', '0 filed')
  const foundHead = element('div', 'section-label')
  foundHead.append(foundTitle, foundCount)
  const foundEmpty = element('p', 'empty', 'No clues filed yet.')
  const foundList = element('ol', 'clues')
  foundList.hidden = true
  foundList.setAttribute('aria-live', 'polite')
  foundList.setAttribute('aria-relevant', 'additions')

  const accuse = button('Accuse', actions.openAccuse, signal, 'primary')
  accuse.disabled = true
  const sound = button('Sound', actions.toggleMute, signal)
  const motion = button('Motion', actions.toggleMotion, signal)
  sound.setAttribute('aria-pressed', 'true')
  motion.setAttribute('aria-pressed', 'true')
  const prefs = element('div', 'row halves')
  prefs.setAttribute('role', 'group')
  prefs.setAttribute('aria-label', 'Sound and motion')
  prefs.append(sound, motion)

  investigate.append(
    investigateTitle,
    status,
    transport,
    timeline,
    walls,
    look,
    collectBlock,
    slip,
    foundHead,
    foundEmpty,
    foundList,
    accuse,
    prefs,
  )

  const accusation = element('section', 'panel')
  accusation.dataset.panel = 'accuse'
  accusation.hidden = true
  const accuseHeading = element('h2', undefined, 'Accusation')
  accuseHeading.id = 'ps-accuse-title'
  accuseHeading.tabIndex = -1
  accusation.setAttribute('aria-labelledby', accuseHeading.id)
  const form = element('form')
  form.autocomplete = 'off'
  form.noValidate = true
  const culpritSet = fieldset('Culprit')
  const routeSet = fieldset('Route')
  const evidenceSet = fieldset('Evidence')
  const culpritChoices = element('div', 'choices')
  const routeChoices = element('div', 'choices')
  const evidenceChoices = element('div', 'choices')
  culpritSet.append(culpritChoices)
  routeSet.append(routeChoices)
  evidenceSet.append(evidenceChoices)
  const submit = document.createElement('button')
  submit.type = 'submit'
  submit.className = 'primary'
  submit.textContent = 'File accusation'
  submit.disabled = true
  const keepLooking = button('Keep looking', actions.closeAccuse, signal)
  const accuseActions = element('div', 'row halves')
  accuseActions.append(submit, keepLooking)
  form.append(
    culpritSet,
    routeSet,
    evidenceSet,
    element('p', 'need', 'Choose one culprit, one route, and one piece of evidence.'),
    accuseActions,
  )
  accusation.append(accuseHeading, element('p', 'lead', 'Name who took the key, how they entered, and the proof.'), form)

  const solved = element('section', 'panel')
  solved.dataset.panel = 'solved'
  solved.hidden = true
  const solvedHeading = element('h2', undefined, 'Case closed')
  const verdict = element(
    'p',
    'verdict',
    'Gideon took the key through the upper transom. The cuff scrap names him, the gauge frees Ivy, and the ticket clears Mina.',
  )
  verdict.id = 'ps-verdict'
  verdict.dataset.testid = 'solved'
  const reopen = button('Reopen the case', actions.restart, signal, 'primary')
  reopen.setAttribute('aria-describedby', verdict.id)
  solved.append(solvedHeading, verdict, reopen)

  docket.append(mast, toast, hint, contradiction, intro, investigate, accusation, solved)
  root.replaceChildren(docket)

  const releasePointer = () => {
    pointerDown = false
  }
  slider.addEventListener('pointerdown', (event) => {
    pointerDown = true
    try {
      slider.setPointerCapture(event.pointerId)
    } catch {
      /* The range may already hold the pointer. */
    }
  }, { signal })
  slider.addEventListener('pointerup', releasePointer, { signal })
  slider.addEventListener('pointercancel', releasePointer, { signal })
  slider.addEventListener('lostpointercapture', releasePointer, { signal })
  window.addEventListener('pointerup', releasePointer, { signal })
  window.addEventListener('pointercancel', releasePointer, { signal })
  slider.addEventListener('input', () => {
    const time = Number(slider.value)
    if (!Number.isFinite(time)) return
    adjusting = true
    adjustedAt = performance.now()
    slider.setAttribute('aria-valuetext', formatLoopClock(time))
    paintSlider(slider, time)
    actions.seek(time)
    adjusting = false
  }, { signal })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!deductionReady(form)) return
    actions.submitDeduction()
  }, { signal })
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || docket.dataset.phase !== 'accuse') return
    actions.closeAccuse()
  }, { signal })

  const controller: InterfaceController = {
    update(view) {
      if (destroyed) return
      document.documentElement.dataset.motion = view.reducedMotion ? 'reduce' : 'full'
      document.body.dataset.phase = view.phase
      docket.dataset.phase = view.phase

      setText(beat, view.beat)
      setText(clock, view.clock)
      if (clock.dateTime !== view.clock) clock.dateTime = view.clock
      setText(lightValue, view.light)
      writeSlider(slider, view.clock, { pointerDown, adjusting, adjustedAt })

      setText(play, view.playing ? 'Pause' : 'Play')
      setText(speedRate, ` ${view.speed}×`)
      setPressed(records, view.recordsOpen)
      setPressed(machinery, view.machineryOpen)
      setPressed(sound, !view.muted)
      setPressed(motion, !view.reducedMotion)
      accuse.disabled = !view.canAccuse

      const signalText = `Visible signals: ${view.signals}`
      setText(signals, signalText)
      setText(foundCount, `${view.found.length} filed`)

      const nextFound = view.found
        .map((clue) => [clue.id, clue.name, clue.short, clue.detail].join('\u0000'))
        .join('\u0001')
      if (nextFound !== foundKey) {
        foundKey = nextFound
        renderFound(foundList, foundEmpty, view.found)
      }

      if (view.selected) {
        slip.hidden = false
        setText(slipTitle, view.selected.title)
        setText(slipBody, view.selected.body)
      } else {
        slip.hidden = true
      }

      setLive(hint, view.hint)
      setLive(contradiction, view.contradiction)
      setLive(toast, view.toast)

      const nextCulprits = choiceKey(view.culprits)
      const nextRoutes = choiceKey(view.routes)
      const nextEvidence = choiceKey(view.evidence)
      if (nextCulprits !== culpritKey) {
        culpritKey = nextCulprits
        renderChoices(culpritChoices, 'culprit', view.culprits, actions, signal, 'No names are listed.')
      }
      if (nextRoutes !== routeKey) {
        routeKey = nextRoutes
        renderChoices(routeChoices, 'route', view.routes, actions, signal, 'No routes are listed.')
      }
      if (nextEvidence !== evidenceKey) {
        evidenceKey = nextEvidence
        renderChoices(evidenceChoices, 'evidence', view.evidence, actions, signal, 'Collect a clue to offer it as proof.')
      }
      checkRadios(culpritChoices, view.deduction.culprit)
      checkRadios(routeChoices, view.deduction.route)
      checkRadios(evidenceChoices, view.deduction.evidence)
      submit.disabled = !deductionReady(form)

      intro.hidden = view.phase !== 'intro'
      investigate.hidden = view.phase !== 'investigate'
      accusation.hidden = view.phase !== 'accuse'
      solved.hidden = view.phase !== 'solved'

      if (view.phase !== seenPhase) {
        seenPhase = view.phase
        focusPhase(view.phase, { watch, play, culpritChoices, keepLooking, reopen })
      }
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      abort.abort()
      root.replaceChildren()
    },
  }

  return controller
}

function focusPhase(
  phase: InterfaceView['phase'],
  controls: {
    watch: HTMLButtonElement
    play: HTMLButtonElement
    culpritChoices: HTMLElement
    keepLooking: HTMLButtonElement
    reopen: HTMLButtonElement
  },
): void {
  if (phase === 'intro') controls.watch.focus()
  else if (phase === 'investigate') controls.play.focus()
  else if (phase === 'accuse') {
    const first = controls.culpritChoices.querySelector<HTMLElement>('input, button')
    ;(first ?? controls.keepLooking).focus()
  } else controls.reopen.focus()
}

function writeSlider(
  slider: HTMLInputElement,
  clock: string,
  gesture: { pointerDown: boolean; adjusting: boolean; adjustedAt: number },
): void {
  const holdingPointer = gesture.pointerDown || slider.matches(':active')
  const holdingKeys = document.activeElement === slider && performance.now() - gesture.adjustedAt < 800
  if (gesture.adjusting || holdingPointer || holdingKeys) return
  const seconds = secondsFromClock(clock)
  if (seconds === null) return
  if (Math.floor(Number(slider.value)) !== Math.floor(seconds)) slider.value = seconds.toFixed(1)
  if (slider.getAttribute('aria-valuetext') !== clock) slider.setAttribute('aria-valuetext', clock)
  paintSlider(slider, Number(slider.value))
}

function paintSlider(slider: HTMLInputElement, seconds: number): void {
  if (!Number.isFinite(seconds)) return
  const fill = Math.max(0, Math.min(100, (seconds / 80) * 100))
  slider.style.setProperty('--fill', `${fill.toFixed(2)}%`)
}

function secondsFromClock(clock: string): number | null {
  const match = /(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(clock)
  if (!match) return null
  const seconds = Number(match[2]) * 60 + Number(match[3])
  if (!Number.isFinite(seconds)) return null
  return Math.min(80, Math.max(0, seconds))
}

function formatLoopClock(seconds: number): string {
  const clamped = Math.max(0, Math.min(80, seconds))
  const minute = Math.floor(clamped / 60)
  const second = Math.floor(clamped % 60)
  return `6:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')}`
}

function renderFound(
  list: HTMLOListElement,
  empty: HTMLElement,
  found: InterfaceView['found'],
): void {
  if (found.length === 0) {
    list.replaceChildren()
    list.hidden = true
    empty.hidden = false
    return
  }
  empty.hidden = true
  list.hidden = false
  list.replaceChildren()
  for (const clue of found) {
    const item = element('li', 'clue')
    item.append(
      element('h3', undefined, clue.name),
      element('p', 'short', clue.short),
      element('p', 'clue-detail', clue.detail),
    )
    list.append(item)
  }
}

function renderChoices(
  container: HTMLElement,
  field: DeductionField,
  options: Choice[],
  actions: InterfaceActions,
  signal: AbortSignal,
  emptyCopy: string,
): void {
  const active = document.activeElement
  const activeValue = active instanceof HTMLInputElement && active.name === field ? active.value : null
  container.replaceChildren()
  if (options.length === 0) {
    container.append(element('p', 'empty', emptyCopy))
    return
  }
  for (const option of options) {
    const label = element('label', 'choice')
    const input = document.createElement('input')
    input.type = 'radio'
    input.name = field
    input.value = option.id
    input.addEventListener('change', () => {
      actions.setDeduction(field, option.id)
    }, { signal })
    label.append(input, element('span', 'choice-label', option.label))
    container.append(label)
  }
  if (activeValue) {
    container.querySelector<HTMLInputElement>(`input[value="${CSS.escape(activeValue)}"]`)?.focus()
  }
}

function checkRadios(container: HTMLElement, value: string): void {
  container.querySelectorAll<HTMLInputElement>('input').forEach((input) => {
    input.checked = input.value === value && value !== ''
  })
}

function deductionReady(form: HTMLFormElement): boolean {
  return (['culprit', 'route', 'evidence'] as const).every((field) => {
    const selected = form.querySelector<HTMLInputElement>(`input[name="${field}"]:checked`)
    return Boolean(selected?.value)
  })
}

function choiceKey(options: Choice[]): string {
  return options.map((option) => `${option.id}\u0000${option.label}`).join('\u0001')
}

function setLive(node: HTMLElement, message: string | null): void {
  const next = message ?? ''
  if ((node.dataset.message ?? '') === next) return
  node.dataset.message = next
  node.textContent = next
  node.classList.toggle('is-quiet', next === '')
}

function setPressed(button: HTMLButtonElement, pressed: boolean): void {
  const value = pressed ? 'true' : 'false'
  if (button.getAttribute('aria-pressed') !== value) button.setAttribute('aria-pressed', value)
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text
}

function liveRegion(testId: string, role: 'status' | 'alert', live: 'polite' | 'assertive'): HTMLElement {
  const node = element('p', testId)
  node.dataset.testid = testId
  node.dataset.message = ''
  node.classList.add('is-quiet')
  node.setAttribute('role', role)
  node.setAttribute('aria-live', live)
  node.setAttribute('aria-atomic', 'true')
  return node
}

function fieldset(label: string): HTMLFieldSetElement {
  const node = document.createElement('fieldset')
  const legend = document.createElement('legend')
  legend.textContent = label
  node.append(legend)
  return node
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function button(
  label: string,
  onClick: () => void,
  signal: AbortSignal,
  className?: string,
): HTMLButtonElement {
  const node = document.createElement('button')
  node.type = 'button'
  node.textContent = label
  if (className) node.className = className
  node.addEventListener('click', onClick, { signal })
  return node
}
