// No imports: the lobby needs the level names without loading the physics engine.
export type Difficulty = 'Easy' | 'Medium' | 'Hard'
export const tuning = {
  Easy: { reaction: 0.45, error: 0.49, aim: 0.69, read: 0.32, judgment: 0.24 },
  Medium: {
    reaction: 0.27,
    error: 0.29,
    aim: 0.45,
    read: 0.65,
    judgment: 0.135,
  },
  Hard: { reaction: 0.16, error: 0.13, aim: 0.3, read: 0.91, judgment: 0.068 },
}
export const difficulties = Object.keys(tuning) as Difficulty[]
export const isDifficulty = (value: unknown): value is Difficulty =>
  typeof value === 'string' && Object.hasOwn(tuning, value)
