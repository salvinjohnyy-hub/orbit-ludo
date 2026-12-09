// A small QR code generator (byte mode, error correction level L, versions 1-5).
// Enough for room links up to 100 characters. No libraries needed.

const DATA_CODEWORDS = [0, 19, 34, 55, 80, 108]
const ECC_CODEWORDS = [0, 7, 10, 15, 20, 26]
const ALIGNMENT_CENTRE = [0, 0, 18, 22, 26, 30]

// ---- Reed-Solomon over GF(256) ------------------------------------------
const EXP = new Array<number>(512)
const LOG = new Array<number>(256)
;(() => {
  let value = 1
  for (let i = 0; i < 255; i++) {
    EXP[i] = value
    LOG[value] = i
    value <<= 1
    if (value & 0x100) value ^= 0x11d
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]
})()

function multiply(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]
}

function reedSolomon(data: number[], eccLength: number): number[] {
  let generator = [1]
  for (let i = 0; i < eccLength; i++) {
    const next = new Array<number>(generator.length + 1).fill(0)
    generator.forEach((coefficient, j) => {
      next[j] ^= coefficient
      next[j + 1] ^= multiply(coefficient, EXP[i])
    })
    generator = next
  }

  const result = new Array<number>(eccLength).fill(0)
  for (const byte of data) {
    const factor = byte ^ result[0]
    result.shift()
    result.push(0)
    for (let i = 0; i < eccLength; i++) {
      result[i] ^= multiply(generator[i + 1], factor)
    }
  }
  return result
}

// ---- Bits ----------------------------------------------------------------
function encodeBytes(text: string): { version: number; codewords: number[] } {
  const bytes = Array.from(new TextEncoder().encode(text))
  let version = 0
  for (let v = 1; v <= 5; v++) {
    if (bytes.length <= DATA_CODEWORDS[v] - 2) {
      version = v
      break
    }
  }
  if (!version) throw new Error('Text is too long for the QR code.')

  const capacity = DATA_CODEWORDS[version] * 8
  const bits: number[] = []
  const push = (value: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1)
  }
  push(0b0100, 4)
  push(bytes.length, 8)
  bytes.forEach(byte => push(byte, 8))
  push(0, Math.min(4, capacity - bits.length))
  while (bits.length % 8 !== 0) bits.push(0)

  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    data.push(parseInt(bits.slice(i, i + 8).join(''), 2))
  }
  for (let pad = 0xec; data.length < DATA_CODEWORDS[version]; pad ^= 0xec ^ 0x11) {
    data.push(pad)
  }

  return { version, codewords: [...data, ...reedSolomon(data, ECC_CODEWORDS[version])] }
}

// ---- Matrix ----------------------------------------------------------------
const MASKS: Array<(r: number, c: number) => boolean> = [
  (r, c) => (r + c) % 2 === 0,
  r => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
]

function formatBits(mask: number): number {
  const data = (0b01 << 3) | mask // level L = 01
  let remainder = data << 10
  for (let i = 14; i >= 10; i--) {
    if ((remainder >>> i) & 1) remainder ^= 0x537 << (i - 10)
  }
  return ((data << 10) | remainder) ^ 0x5412
}

function penalty(m: boolean[][]): number {
  const n = m.length
  let score = 0

  for (let pass = 0; pass < 2; pass++) {
    for (let a = 0; a < n; a++) {
      let run = 1
      for (let b = 1; b < n; b++) {
        const same = pass === 0 ? m[a][b] === m[a][b - 1] : m[b][a] === m[b - 1][a]
        if (same) {
          run++
          if (run === 5) score += 3
          else if (run > 5) score += 1
        } else run = 1
      }
    }
  }

  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = m[r][c]
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3
    }
  }

  const pattern = [true, false, true, true, true, false, true, false, false, false, false]
  const reverse = [...pattern].reverse()
  for (let a = 0; a < n; a++) {
    for (let b = 0; b <= n - 11; b++) {
      for (const p of [pattern, reverse]) {
        let rowHit = true
        let colHit = true
        for (let k = 0; k < 11; k++) {
          if (m[a][b + k] !== p[k]) rowHit = false
          if (m[b + k][a] !== p[k]) colHit = false
        }
        if (rowHit) score += 40
        if (colHit) score += 40
      }
    }
  }

  const dark = m.reduce((sum, row) => sum + row.filter(Boolean).length, 0)
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10
  return score
}

export function makeQr(text: string): boolean[][] {
  const { version, codewords } = encodeBytes(text)
  const n = 17 + 4 * version
  const base: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false))
  const fixed: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false))

  const setFunction = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= n || y >= n) return
    base[y][x] = dark
    fixed[y][x] = true
  }

  // Finder patterns with their white border
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy))
        setFunction(cx + dx, cy + dy, distance !== 2 && distance !== 4)
      }
    }
  }

  // Timing patterns
  for (let i = 0; i < n; i++) {
    setFunction(6, i, i % 2 === 0)
    setFunction(i, 6, i % 2 === 0)
  }
  // The finders overwrite the timing pattern ends correctly because they were drawn first
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy))
        setFunction(cx + dx, cy + dy, distance !== 2 && distance !== 4)
      }
    }
  }

  // Alignment pattern
  if (version >= 2) {
    const centre = ALIGNMENT_CENTRE[version]
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        setFunction(centre + dx, centre + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
      }
    }
  }

  // Reserve the format areas and the dark module (filled in per mask)
  for (let i = 0; i < 9; i++) {
    fixed[8][i] = true
    fixed[i][8] = true
  }
  for (let i = 0; i < 8; i++) {
    fixed[8][n - 1 - i] = true
    fixed[n - 1 - i][8] = true
  }

  // Place the data bits in the zigzag order
  const bits: number[] = []
  for (const byte of codewords) for (let i = 7; i >= 0; i--) bits.push((byte >>> i) & 1)
  let index = 0
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vertical = 0; vertical < n; vertical++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? n - 1 - vertical : vertical
        if (!fixed[y][x] && index < bits.length) {
          base[y][x] = bits[index] === 1
          index++
        }
      }
    }
  }

  let best: boolean[][] | null = null
  let bestScore = Infinity

  for (let mask = 0; mask < 8; mask++) {
    const m = base.map(row => [...row])
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!fixed[y][x] && MASKS[mask](y, x)) m[y][x] = !m[y][x]
      }
    }

    const bitsOfFormat = formatBits(mask)
    const bit = (i: number) => ((bitsOfFormat >>> i) & 1) === 1
    for (let i = 0; i <= 5; i++) m[i][8] = bit(i)
    m[7][8] = bit(6)
    m[8][8] = bit(7)
    m[8][7] = bit(8)
    for (let i = 9; i < 15; i++) m[8][14 - i] = bit(i)
    for (let i = 0; i < 8; i++) m[8][n - 1 - i] = bit(i)
    for (let i = 8; i < 15; i++) m[n - 15 + i][8] = bit(i)
    m[n - 8][8] = true

    const score = penalty(m)
    if (score < bestScore) {
      bestScore = score
      best = m
    }
  }

  return best!
}
