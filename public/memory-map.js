import { team, members } from './team.js'
import { portrait, toolLogo } from './art.js'

// The graph describes the latest turn of the visible conversation. A member
// outside of this turn stays on the map, but sends no animated signal.
const anchors = { product: [0.146, 0.194], dev: [0.146, 0.633], ops: [0.854, 0.414] }
const TWO_PI = Math.PI * 2
function randomGenerator(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

// Translucent isometric layers with separate faces and refracted edges.
function crystal() {
  const plate = 'M-92 -8 Q-103 -2 -92 5 L-12 48 Q0 54 12 48 L92 5 Q103 -2 92 -8 L12 -51 Q0 -57 -12 -51Z'
  const bevel =
    'M-97.5 -1.5 Q-97.5 2 -92 5 L-12 48 Q0 54 12 48 L92 5 Q97.5 2 97.5 -1.5 V11 Q97.5 15 92 18 L12 61 Q0 67 -12 61 L-92 18 Q-97.5 15 -97.5 11Z'
  const lip = 'M-97.5 -1.5 Q-97.5 2 -92 5 L-12 48 Q0 54 12 48 L92 5 Q97.5 2 97.5 -1.5'
  const layer = (level, height) => `
    <g transform="translate(0 ${height})"><g class="slab slab-${level}">
      <path d="${plate}" transform="translate(0 16)" fill="#326eee" opacity=".19" filter="url(#soft)"/>
      <path d="${bevel}" fill="url(#edge)" stroke="#599cf0" stroke-width=".5"/>
      <path d="${lip}" transform="translate(0 10.6)" fill="none" stroke="#f0ffff" stroke-width="1" opacity=".82"/>
      <path d="${lip}" transform="translate(0 6.2)" fill="none" stroke="url(#shine)" stroke-width="2.7"/>
      <path d="${plate}" fill="url(#glass-${level})" stroke="#fff" stroke-width="1.8"/>
      <path d="${plate}" fill="url(#film)" opacity=".8"/>
      <path d="${plate}" transform="scale(.935)" fill="none" stroke="#fff" stroke-width="1.1" opacity=".77"/>
      <path d="${plate}" transform="scale(.84)" fill="url(#etch)" stroke="#75a5f8" stroke-opacity=".27" stroke-width=".75"/>
      <path d="${lip}" stroke="#fff" fill="none" stroke-width="1.7"/>
      <path d="${lip}" stroke="url(#shine)" fill="none" stroke-width="4" filter="url(#blur)"/>
      <path d="M-47 -29 36 15 61 2-22-42Z" fill="white" opacity=".19"/>
      <path d="M-65 -21 20 24 28 20-58-25Z" fill="white" opacity=".14"/>
      ${level === 0 ? `<image href="/memos.svg" x="-52" y="-50" width="104" height="104" transform="translate(0 -3) scale(1 .68)" class="mark"/>` : ''}
    </g></g>`
  return `<svg viewBox="-130 -126 260 252" class="matrix" aria-hidden="true" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="edge" x1="0" y1=".55" x2="1" y2=".55">
        <stop stop-color="#567eee"/><stop offset=".025" stop-color="#e4f9ff"/><stop offset=".044" stop-color="#6d9cfe"/>
        <stop offset=".19" stop-color="#478af6"/><stop offset=".37" stop-color="#7b65ec"/><stop offset=".46" stop-color="#9da7ff"/>
        <stop offset=".48" stop-color="#ecf4ff"/><stop offset=".502" stop-color="#94bcff"/><stop offset=".536" stop-color="#487bf4"/>
        <stop offset=".65" stop-color="#1d65e6"/><stop offset=".91" stop-color="#59c5f9"/><stop offset=".98" stop-color="#a4faff"/><stop offset="1" stop-color="#4696ed"/>
      </linearGradient>
      <linearGradient id="shine"><stop stop-color="white"/><stop offset=".12" stop-color="white" stop-opacity="0"/><stop offset=".32" stop-color="#e0fbff" stop-opacity="0"/><stop offset=".47" stop-color="#fff"/><stop offset=".55" stop-color="white" stop-opacity=".1"/><stop offset=".82" stop-color="#fff" stop-opacity=".8"/><stop offset="1" stop-color="#fff"/></linearGradient>
      <linearGradient id="glass-0" x1=".15" y1=".2" x2=".91" y2=".72">
        <stop stop-color="#c5e6ff"/><stop offset=".38" stop-color="#e8f7ff"/><stop offset=".78" stop-color="#f6ffff"/><stop offset="1" stop-color="#afccff"/>
      </linearGradient>
      <linearGradient id="glass-1" x1=".48" y1="0" x2=".68" y2="1">
        <stop stop-color="#528aff"/><stop offset=".62" stop-color="#6394fc"/><stop offset=".92" stop-color="#c0faff"/>
        <stop offset="1" stop-color="#abd6ff"/>
      </linearGradient>
      <linearGradient id="glass-2" x1="0" y1=".6" x2="1" y2=".62">
        <stop stop-color="#b1ccff"/><stop offset=".47" stop-color="#6568dd"/><stop offset=".88" stop-color="#579fff"/><stop offset="1" stop-color="#89f7f3"/>
      </linearGradient>
      <linearGradient id="film" x1=".25" y1=".8" x2=".74" y2=".19">
        <stop stop-color="#8c9fff" stop-opacity=".75"/><stop offset=".32" stop-color="white" stop-opacity=".15"/><stop offset=".67" stop-color="#caf8ff" stop-opacity=".28"/><stop offset="1" stop-color="#65e1ed" stop-opacity=".63"/>
      </linearGradient>
      <pattern id="etch" width="7" height="7" patternTransform="scale(1 .56) rotate(45)" patternUnits="userSpaceOnUse">
        <circle cx="3" cy="3" r=".95" fill="#fff" opacity=".8"/>
      </pattern>
      <filter id="soft" x="-60%" y="-100%" width="220%" height="300%"><feGaussianBlur stdDeviation="9"/></filter>
      <filter id="blur"><feGaussianBlur stdDeviation="1.6"/></filter>
    </defs>
    <ellipse cy="86" rx="82" ry="20" fill="#457ff5" opacity=".23" filter="url(#soft)"/>
    ${layer(2, 24)}${layer(1, -7)}${layer(0, -38)}
  </svg>`
}

function drawTerrain(c, w, h, t, expanded) {
  const columns = expanded ? 214 : 137,
    rows = 52
  const grad = c.createLinearGradient(0, 0, w, 0)
  grad.addColorStop(0, '#7c8ee5')
  grad.addColorStop(0.34, '#669ef8')
  grad.addColorStop(0.66, '#528dfe')
  grad.addColorStop(1, '#11b4b0')
  c.fillStyle = grad
  const drift = t * 0.22
  for (let j = 0; j < rows; j++) {
    const v = j / (rows - 1)
    const size = 0.75 + v * v * 1.47
    c.globalAlpha = 0.09 + 0.53 * Math.sin(v * Math.PI) ** 2
    for (let i = -6; i <= columns + 6; i++) {
      const u = (i / columns - 0.5) * (0.97 + v * v * 0.24) + 0.5
      const ridge =
        Math.sin(u * 8.5 + v * 2.6 + drift) + 0.56 * Math.sin(u * 15 - v * 1.35 + drift * 0.81)
      const y =
        0.69 + ridge * (0.045 + Math.abs(u - 0.5) * 0.162) + v * v * 0.31 - Math.abs(u - 0.49) * 0.28
      c.fillRect(u * w, y * h, size, size)
    }
  }
  c.globalAlpha = 1
}

function point(x, y, nx, ny, u, bow) {
  return [x + (nx - x) * u, y + (ny - y) * (u * u * (3 - 2 * u)) + Math.sin(u * Math.PI) * bow]
}

export function startMap(root, onNode) {
  const canvas = root.querySelector('canvas'),
    c = canvas.getContext('2d')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const core = root.querySelector('#core')
  core.innerHTML = crystal()
  const rand = randomGenerator(310)
  const dust = Array.from({ length: 195 }, () => [rand(), rand(), rand(), rand() * TWO_PI])
  let w = 0,
    h = 0,
    ratio = 1,
    active = 'ops',
    filter = '',
    sources = [],
    writing = false,
    pulse = -10,
    clock = 0,
    last = 0,
    raf = 0,
    visible = false
  const nodes = {}
  for (const id of members) {
    const m = team[id],
      [x, y] = anchors[id]
    const el = document.createElement('button')
    el.className = 'node ' + id
    el.style.cssText = 'left:' + x * 100 + '%;top:' + y * 100 + '%'
    el.title = '筛选' + m.name + '（' + m.role + ' · ' + m.tool + '）的记忆'
    el.setAttribute('aria-label', m.name + ' · ' + m.role)
    el.innerHTML = `<span class="planet">${portrait(id)}<span class="mini-brand">${toolLogo(id)}</span></span><span class="node-name">${m.name}<span>${m.role}</span><b hidden></b></span>`
    el.onclick = () => onNode(id)
    root.append(el)
    nodes[id] = el
  }
  function resize() {
    w = root.clientWidth
    h = root.clientHeight
    ratio = Math.min(devicePixelRatio || 1, 2)
    canvas.width = w * ratio
    canvas.height = h * ratio
    draw(clock)
  }
  function draw(t) {
    if (!w || !h || !visible || !c) return
    const wide = !!root.closest('.expanded')
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    c.clearRect(0, 0, w, h)
    drawTerrain(c, w, h, t, wide)
    const cx = w * 0.5,
      cy = h * 0.492
    for (const [x, y, size, speed] of dust) {
      c.fillStyle = 'rgba(60,120,251,' + (0.17 + 0.26 * Math.cos(speed + t * 0.37) ** 2) + ')'
      c.fillRect(x * w, y * h + Math.sin(t * 0.26 + speed) * 5, size * 1.7, size * 1.7)
    }
    const radius = Math.min(w * 0.31, h * 0.75)
    for (let i = 0; i < 3; i++) {
      c.beginPath()
      c.setLineDash(i === 1 ? [2, 5] : [])
      c.ellipse(
        cx,
        cy + radius * 0.12,
        radius * (0.69 + 0.14 * i),
        radius * (0.24 + 0.085 * i),
        -0.13,
        0,
        TWO_PI,
      )
      c.lineWidth = 0.85
      c.strokeStyle = i === 1 ? '#689cf168' : '#6696df32'
      c.stroke()
    }
    for (const id of members) {
      const [x, y] = anchors[id],
        dx = x * w,
        dy = y * h
      const isCurrent = id === active,
        lit = filter ? id === filter : sources.includes(id) || (isCurrent && (sources.length || writing))
      const col = lit ? '#346ff1' : '#82a4da'
      const bow = h * (id === 'dev' ? 0.044 : -0.053)
      const at = (u) => point(cx, cy, dx, dy, u, bow)
      c.beginPath()
      for (let i = 0; i <= 64; i++) c.lineTo(...at(i / 64))
      c.strokeStyle = lit ? '#588afaad' : '#7091c58a'
      c.lineWidth = lit ? 1.35 : 1
      c.setLineDash(lit ? [] : [3, 4])
      c.stroke()
      if (lit && !filter) {
        for (let k = 0; k < 2; k++) {
          let s = (t * 0.28 + k * 0.5 + 0.06) % 1
          const [px, py] = at(isCurrent && sources.length ? s : 1 - s)
          c.beginPath()
          c.arc(px, py, k ? 1.9 : 2.8, 0, TWO_PI)
          c.fillStyle = col
          c.fill()
          c.beginPath()
          c.arc(px, py, k ? 3.3 : 5.2, 0, TWO_PI)
          c.fillStyle = '#477bff2a'
          c.fill()
        }
      }
    }
    c.setLineDash([])
    const p = (t - pulse) / 1.14
    if (p > 0 && p < 1) {
      c.beginPath()
      c.ellipse(cx, cy, radius * (0.25 + 0.95 * p), radius * (0.15 + 0.33 * p), 0, 0, TWO_PI)
      c.strokeStyle = 'rgba(56,123,255,' + 0.56 * (1 - p) + ')'
      c.stroke()
    }
  }
  function frame(ms) {
    if (!visible || document.hidden || reduced.matches) {
      raf = 0
      return
    }
    if (ms - last > 41) {
      clock += Math.min(0.09, (ms - last) / 1000)
      last = ms
      draw(clock)
    }
    raf = requestAnimationFrame(frame)
  }
  function run() {
    draw(clock)
    if (!raf && !reduced.matches && visible && !document.hidden) raf = requestAnimationFrame(frame)
  }
  new ResizeObserver(resize).observe(root)
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
    if (visible) {
      resize()
      run()
    }
  }).observe(root)
  document.addEventListener('visibilitychange', run)
  reduced.addEventListener('change', run)
  return (current, selected, flash, from = [], labels = {}, hasWrite = false) => {
    active = current
    filter = selected
    sources = from
    writing = hasWrite
    if (flash) pulse = clock
    for (const id of members) {
      const n = nodes[id]
      n.classList.toggle('dim', !!filter && id !== filter)
      n.classList.toggle('current', id === active)
      const caption = n.querySelector('.node-name b')
      caption.textContent = labels[id] || ''
      caption.hidden = !labels[id]
      n.setAttribute(
        'aria-label',
        team[id].name + ' · ' + team[id].role + (labels[id] ? ' · ' + labels[id] : ''),
      )
      n.setAttribute('aria-pressed', String(id === filter))
    }
    draw(clock)
  }
}
