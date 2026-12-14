import { Howl } from 'howler'

// Short PCM cue generated locally, including the WAV header.
export function cue() {
  const bytes = new Uint8Array(44 + 2400),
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
  view.setUint32(40, 2400, true)
  for (let i = 0; i < 2400; i++)
    bytes[i + 44] = 128 + Math.sin(i * 0.175) * Math.exp(-i / 480) * 54
  const tone = new Howl({
    src: ['data:audio/wav;base64,' + btoa(String.fromCharCode(...bytes))],
    volume: 0.4,
  })
  return (rate = 1) => {
    const id = tone.play()
    tone.rate(rate, id)
  }
}
