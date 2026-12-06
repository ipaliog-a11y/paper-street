import './style.css'
import { PaperAudio } from './game/audio.ts'
import { step, toView, createSession, type Action, type Session } from './game/session.ts'
import { createStreetScene, type ScenePick } from './scene/street.ts'
import { mountInterface, type InterfaceActions } from './ui/shell.ts'

const app = document.querySelector<HTMLDivElement>('#app')
const canvasQuery = document.querySelector<HTMLCanvasElement>('#street')
const interfaceQuery = document.querySelector<HTMLDivElement>('#interface')

if (!app || !canvasQuery || !interfaceQuery) {
  throw new Error('Paper Street is missing its stage.')
}

const canvas: HTMLCanvasElement = canvasQuery
const interfaceRoot: HTMLDivElement = interfaceQuery

const session = createSession()
const audio = new PaperAudio()
let yaw = 0
let frame = 0

try {
  const scene = createStreetScene(canvas)
  const actions: InterfaceActions = {
    dismissIntro: () => dispatch({ type: 'dismiss-intro' }),
    togglePlay: () => dispatch({ type: 'toggle-play' }),
    seek: (time) => dispatch({ type: 'seek', time }),
    rewind: () => dispatch({ type: 'rewind' }),
    cycleSpeed: () => dispatch({ type: 'cycle-speed' }),
    toggleFacade: (id) => dispatch({ type: 'toggle-facade', id }),
    collectVisible: () => dispatch({ type: 'collect-visible' }),
    openAccuse: () => dispatch({ type: 'open-accuse' }),
    closeAccuse: () => dispatch({ type: 'close-accuse' }),
    setDeduction: (field, value) => dispatch({ type: 'deduce', field, value }),
    submitDeduction: () => dispatch({ type: 'submit' }),
    restart: () => dispatch({ type: 'restart' }),
    toggleMotion: () => dispatch({ type: 'toggle-motion' }),
    toggleMute: () => dispatch({ type: 'toggle-mute' }),
    nudgeYaw: (direction) => {
      yaw += direction * 0.18
      scene.setYaw(yaw)
    },
  }
  const ui = mountInterface(interfaceRoot, actions)

  function dispatch(action: Action): void {
    const effect = step(session, action)
    if (effect.folded) audio.paper()
    if (effect.collected) audio.clue()
    if (effect.bell) audio.bell()
    if (effect.solved) {
      audio.clue()
      audio.bell()
    }
    if (effect.missed) audio.tap()
    audio.setEnabled(!session.muted)
    publish()
  }

  function publish(): void {
    const view = toView(session)
    ui.update(view)
    scene.setYaw(yaw)
  }

  function resize(): void {
    scene.resize(canvas.clientWidth, canvas.clientHeight)
  }

  let dragging = false
  let moved = false
  let lastX = 0
  canvas.addEventListener('pointerdown', (event) => {
    void audio.unlock()
    dragging = true
    moved = false
    lastX = event.clientX
    canvas.setPointerCapture(event.pointerId)
  })
  canvas.addEventListener('pointermove', (event) => {
    if (!dragging) return
    const delta = event.clientX - lastX
    if (Math.abs(delta) > 3) moved = true
    lastX = event.clientX
    if (moved) {
      yaw += delta * 0.005
      scene.setYaw(yaw)
    }
  })
  canvas.addEventListener('pointerup', (event) => {
    dragging = false
    if (moved) return
    const picked = scene.pick(event.clientX, event.clientY)
    if (picked) actOnPick(picked)
  })
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault()
    dispatch({ type: 'seek', time: session.time + Math.sign(event.deltaY) * 1.5 })
  }, { passive: false })
  window.addEventListener('keydown', (event) => {
    const target = event.target
    if (target instanceof HTMLElement && target.closest('input, textarea, button, a, label')) return
    const key = event.code
    if (key === 'Space') {
      event.preventDefault()
      actions.togglePlay()
    } else if (key === 'ArrowLeft') actions.seek(Math.max(0, session.time - (event.shiftKey ? 5 : 1)))
    else if (key === 'ArrowRight') actions.seek(Math.min(80, session.time + (event.shiftKey ? 5 : 1)))
    else if (key === 'KeyR') actions.rewind()
    else if (key === 'Digit1') actions.toggleFacade('records')
    else if (key === 'Digit2') actions.toggleFacade('machinery')
    else if (key === 'KeyC') actions.collectVisible()
    else if (key === 'KeyA') actions.openAccuse()
    else if (key === 'Escape') actions.closeAccuse()
    else if (key === 'KeyM') actions.toggleMute()
    else if (key === 'KeyF') actions.cycleSpeed()
    else if (key === 'BracketLeft') actions.nudgeYaw(-1)
    else if (key === 'BracketRight') actions.nudgeYaw(1)
  })
  window.addEventListener('pointerdown', () => void audio.unlock())
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)

  let last = performance.now()
  function loop(now: number): void {
    frame = requestAnimationFrame(loop)
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
    last = now
    const effect = step(session, { type: 'tick', dt })
    if (effect.bell) audio.bell()
    scene.update(
      {
        time: session.time,
        recordsOpen: session.facades.records,
        machineryOpen: session.facades.machinery,
        highlight: session.selectedClue,
        selectedSuspect: session.selectedSuspect,
        reducedMotion: session.reducedMotion,
        presented: session.phase !== 'intro',
      },
      dt,
    )
    scene.render()
    ui.update(toView(session))
  }

  function actOnPick(picked: ScenePick): void {
    if (picked.kind === 'clue') dispatch({ type: 'inspect', id: picked.id as Session['found'][number] })
    else if (picked.kind === 'facade' && (picked.id === 'records' || picked.id === 'machinery')) {
      dispatch({ type: 'toggle-facade', id: picked.id })
    } else if (picked.kind === 'suspect' && (picked.id === 'ivy' || picked.id === 'gideon' || picked.id === 'mina')) {
      dispatch({ type: 'select-suspect', id: picked.id })
    }
  }

  resize()
  publish()
  if (new URLSearchParams(location.search).has('review')) {
    dispatch({ type: 'dismiss-intro' })
    dispatch({ type: 'toggle-facade', id: 'records' })
    dispatch({ type: 'toggle-facade', id: 'machinery' })
    dispatch({ type: 'seek', time: 24 })
  }
  frame = requestAnimationFrame(loop)

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      scene.dispose()
      ui.destroy()
    })
  }
} catch (error) {
  const message = error instanceof Error ? error.message : 'The diorama could not be cut.'
  interfaceRoot.replaceChildren()
  const card = document.createElement('section')
  card.className = 'card fatal'
  const title = document.createElement('h1')
  title.textContent = 'The street could not open'
  const body = document.createElement('p')
  body.textContent = `${message} WebGL is required to fold the paper lock.`
  card.append(title, body)
  interfaceRoot.append(card)
}
