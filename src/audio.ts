import { Howl } from 'howler'
import { strokes } from './flight'
import type { Effect } from './match'

function synth(seconds: number, fn: (time: number) => number, loop = false) {
  const length = Math.round(seconds * 24000),
    bytes = new Uint8Array(44 + length),
    view = new DataView(bytes.buffer)
  function label(at: number, text: string) {
    bytes.set(new TextEncoder().encode(text), at)
  }
  label(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  label(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 24000, true)
  view.setUint32(28, 24000, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  label(36, 'data')
  view.setUint32(40, length, true)
  for (let i = 0; i < length; i++)
    bytes[i + 44] = 128 + Math.max(-125, Math.min(125, fn(i / 24000) * 104))
  let data = ''
  for (let i = 0; i < bytes.length; i += 8192)
    data += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return new Howl({
    src: ['data:audio/wav;base64,' + btoa(data)],
    volume: 0.32,
    loop,
  })
}
export function soundDesk() {
  const wave = (t: number, hz: number) => Math.sin(t * hz * Math.PI * 2)
  const notes = (hz: number[], beat: number, loop = false) =>
    synth(
      hz.length * beat,
      (t) => {
        const part = t % beat
        return (
          wave(part, hz[Math.floor(t / beat)]) * Math.exp((-5 * part) / beat)
        )
      },
      loop,
    )
  const noise = () => Math.random() * 2 - 1
  const fx = {
    ground: synth(
      0.1,
      (t) => Math.exp(-66 * t) * (noise() * 0.4 + wave(t, 265)),
    ),
    net: synth(0.15, (t) => Math.exp(-35 * t) * noise()),
    whistle: synth(
      0.26,
      (t) =>
        wave(t, 1500 + 7 * wave(t, 22)) * 0.42 * Math.sin((Math.PI * t) / 0.26),
    ),
    point: notes([520, 780], 0.13),
    victory: notes([392, 523, 659, 784, 1047], 0.22),
    incoming: notes([850, 1130], 0.09),
    miss: notes([263, 196], 0.085),
    click: notes([650], 0.1),
    impact: synth(
      0.22,
      (t) =>
        noise() * Math.exp(-49 * t) +
        wave(t, 360 - 650 * t) * Math.exp(-28 * t),
    ),
    wheel: synth(
      0.65,
      (t) => (noise() * 0.3 + wave(t, 70) * 0.25) * (0.6 + 0.4 * wave(t, 6)),
      true,
    ),
    music: notes(
      [
        196, 294, 392, 493, 220, 330, 440, 523, 174, 261, 349, 440, 196, 294,
        392, 587,
      ],
      0.35,
      true,
    ),
  }
  fx.music.volume(0.075)
  fx.wheel.volume(0.12)
  function play(name: Effect | 'click') {
    if (name in strokes) {
      const effect = fx.impact
      effect.rate(strokes[name as keyof typeof strokes].pitch, effect.play())
    } else fx[name as keyof typeof fx].play()
  }
  function loops(music: boolean, moving: boolean) {
    if (music !== fx.music.playing()) music ? fx.music.play() : fx.music.pause()
    if (moving !== fx.wheel.playing())
      moving ? fx.wheel.play() : fx.wheel.stop()
  }
  return {
    play,
    loops,
    dispose: () => Object.values(fx).forEach((f) => f.unload()),
  }
}
