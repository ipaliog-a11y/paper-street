export const LOOP_DURATION = 80

export type ClueId =
  | 'empty-cradle'
  | 'pressure-gauge'
  | 'bridge-ticket'
  | 'ladder-marks'
  | 'cuff-scrap'

export type SuspectId = 'ivy' | 'gideon' | 'mina'

export type FacadeId = 'records' | 'machinery'

export interface Clue {
  id: ClueId
  name: string
  short: string
  detail: string
  start: number
  end: number
  requiresFacade?: FacadeId
}

export interface Suspect {
  id: SuspectId
  name: string
  role: string
  description: string
  color: string
}

export const CLUES: Clue[] = [
  {
    id: 'empty-cradle',
    name: 'Empty key cradle',
    short: 'The key vanished at 6:00:42.',
    detail:
      'The upper-room cradle is full before the west lamp flares—and empty immediately after.',
    start: 42,
    end: 80,
    requiresFacade: 'records',
  },
  {
    id: 'pressure-gauge',
    name: 'Live pressure gauge',
    short: 'Ivy held the gate lever throughout the theft.',
    detail:
      'The lower gauge stays under pressure from 6:00:18 to 6:00:52. The lock keeper could not leave the lever.',
    start: 18,
    end: 52,
    requiresFacade: 'machinery',
  },
  {
    id: 'bridge-ticket',
    name: 'Punched bridge ticket',
    short: 'Mina cleared the bridge before the key vanished.',
    detail:
      'The toll punch reads 6:00:20. The parcel rider is already across the bridge when the key disappears.',
    start: 18,
    end: 27,
  },
  {
    id: 'ladder-marks',
    name: 'Fresh ladder marks',
    short: 'The ladder reaches the upper transom exactly.',
    detail:
      'Two saffron scuffs line up between the lamp rail and the records-room awning.',
    start: 34,
    end: 49,
  },
  {
    id: 'cuff-scrap',
    name: 'Blue cuff scrap',
    short: 'The scrap matches Gideon’s torn cuff.',
    detail:
      'A copy-blue triangle is caught on the inward-facing transom latch. Gideon leaves with one cuff torn.',
    start: 45,
    end: 80,
    requiresFacade: 'records',
  },
]

export const SUSPECTS: Suspect[] = [
  {
    id: 'ivy',
    name: 'Ivy Rill',
    role: 'Lock keeper',
    description: 'Sturdy teal apron, brass keys, ink-black bun.',
    color: '#2c6870',
  },
  {
    id: 'gideon',
    name: 'Gideon Wick',
    role: 'Lamplighter',
    description: 'Tall plum coat, copy-blue cuffs, folding ladder.',
    color: '#62435f',
  },
  {
    id: 'mina',
    name: 'Mina Dash',
    role: 'Parcel rider',
    description: 'Vermilion cape, square satchel, punched ticket.',
    color: '#c6543f',
  },
]

export const CASE_BEATS = [
  { at: 0, label: 'The Dawn Key rests in its cradle.' },
  { at: 8, label: 'Mina delivers a parcel to Ivy.' },
  { at: 18, label: 'Ivy descends to operate the lock.' },
  { at: 20, label: 'Mina’s bridge ticket is punched.' },
  { at: 24, label: 'Gideon arrives with his ladder.' },
  { at: 30, label: 'The west lamp flares.' },
  { at: 34, label: 'The ladder bridges the lamp rail.' },
  { at: 42, label: 'The Dawn Key vanishes.' },
  { at: 45, label: 'Something catches on the transom.' },
  { at: 54, label: 'Ivy returns to the records room.' },
  { at: 61, label: 'The alarm bell rings.' },
] as const

export const ROUTES = [
  { id: 'door', label: 'Through the ground-floor door' },
  { id: 'transom', label: 'Up the ladder and through the transom' },
  { id: 'hatch', label: 'Through the canal machinery hatch' },
] as const

export const DEDUCTION = {
  culprit: 'gideon',
  route: 'transom',
  evidence: 'cuff-scrap',
} as const

export function getClockLabel(seconds: number): string {
  const clamped = Math.max(0, Math.min(LOOP_DURATION, seconds))
  const minute = Math.floor(clamped / 60)
  const second = Math.floor(clamped % 60)
  return `6:${minute.toString().padStart(2, '0')}:${second
    .toString()
    .padStart(2, '0')}`
}

export function getBeatLabel(seconds: number): string {
  let current: string = CASE_BEATS[0].label
  for (const beat of CASE_BEATS) {
    if (seconds >= beat.at) current = beat.label
  }
  return current
}

export function getClue(id: ClueId): Clue {
  const clue = CLUES.find((entry) => entry.id === id)
  if (!clue) throw new Error(`Unknown clue: ${id}`)
  return clue
}

export function getLightLabel(seconds: number): string {
  if (seconds < 30) return 'Afternoon'
  if (seconds < 55) return 'Dusk'
  return 'Night'
}
