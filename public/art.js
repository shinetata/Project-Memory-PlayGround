import { team } from './team.js'

// A small inline icon set; all graphics run off-line.
const paths = {
  arrowUpRight: '<path d="M5 19 19 5M6 5h13v13"/>',
  stack: '<path d="m3 7 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5m-18 5 9 5 9-5"/>',
  tune: '<path d="M3 7h5m4 0h9M3 17h9m4 0h5"/><circle cx="10" cy="7" r="2.4"/><circle cx="14" cy="17" r="2.4"/>',

  layers: '<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  code: '<path d="m6 7-5 5 5 5M18 7l5 5-5 5M14 3l-4 18"/>',
  speaker: '<path d="M4 9h5l10-5v16L9 15H4q-2 0-2-3t2-3ZM9 9v6M5 15l1 6h4l-1-6M21 10v4"/>',
  up: '<path d="M12 20V4m-7 7 7-7 7 7"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  key: '<path d="M21 7.5A5.5 5.5 0 0 0 10.2 9L2 17.2V22h5v-3h3v-3l3.1-3.1A5.5 5.5 0 0 0 21 7.5Z"/><circle cx="16.5" cy="6.5" r=".9"/>',
  network:
    '<path d="m11 6-5 9m7-9 5 9M7 17h10"/><circle cx="12" cy="4" r="2.5"/><circle cx="5" cy="17" r="2.5"/><circle cx="19" cy="17" r="2.5"/>',
  brain:
    '<path d="M12 6c0-5-7-5-7 0a4 4 0 0 0-2 6 4 4 0 0 0 2 6c0 5 7 5 7 0Zm0 0c0-5 7-5 7 0a4 4 0 0 1 2 6 4 4 0 0 1-2 6c0 5-7 5-7 0ZM5 6q0 2 2 2m12-2q0 2-2 2M4 13q3 0 3-2m13 2q-3 0-3-2m-5 4q-3 0-3 2m3-2q3 0 3 2"/>',
  filter: '<path d="M3 6h18M6 12h12m-9 6h6"/>',
  activity: '<path d="M2 12h5l3-9 4 18 3-9h5"/>',
  spark: '<path d="m10 4 2.1 6.4L19 13l-6.9 2.3L10 22l-2.3-6.7L1 13l6.7-2.6ZM19 1v6m-3-3h6"/>',
  reset: '<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m5 9 7 7 7-7"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  check: '<path d="m4 13 5 5L20 6"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5V4a2 2 0 0 0-2-2H5a3 3 0 0 0-3 3v8a2 2 0 0 0 2 2h1"/>',
  expand: '<path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>',
  book: '<path d="M12 6Q7 2 2 5v15q5-3 10 0 5-3 10 0V5q-5-3-10 1ZM12 6v14"/>',
  chat: '<path d="M21 13a4 4 0 0 1-4 4H9l-6 4V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z"/><path d="M8 9h8m-8 4h5"/>',
  bulb: '<path d="M9 17v-1a7 7 0 1 1 6 0v1ZM9 21h6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/>',
  decision: '<path d="m12 2 10 10-10 10L2 12Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 2v6m8-6v6"/>',
  calc: '<rect x="4" y="2" width="16" height="20" rx="3"/><path d="M8 7h8M8 12h.1M12 12h.1M16 12h.1M8 16h.1M12 16h.1M16 16h.1"/>',
  database:
    '<ellipse cx="12" cy="5" rx="8" ry="3.5"/><path d="M4 5v14c0 4.5 16 4.5 16 0V5M4 12c0 4.5 16 4.5 16 0"/>',
  shield: '<path d="m12 2 8 3v6c0 6-5 9-8 11-3-2-8-5-8-11V5ZM8 12l3 3 5-6"/>',
  refresh: '<path d="M3 10a9 9 0 0 1 16-4l2 3m0-6v6h-6M21 14a9 9 0 0 1-16 4l-2-3m0 6v-6h6"/>',
  arrowleft: '<path d="M20 12H4m7-7-7 7 7 7"/>',
}
export function icon(name, size = 18) {
  return (
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (paths[name] || paths.layers) +
    '</svg>'
  )
}

export function portrait(id) {
  return Object.hasOwn(team, id) ? '<img class="portrait" src="/' + id + '.svg" alt="">' : ''
}
export function toolLogo(id) {
  if (id === 'dev')
    return (
      '<svg class="tool-logo dev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" stroke="#d46f49" stroke-width="2.3" stroke-linecap="round">' +
      Array.from(
        { length: 6 },
        (_, i) => '<path transform="rotate(' + i * 30 + ' 12 12)" d="M12 2v20"/>',
      ).join('') +
      '</svg>'
    )
  const a = team[id]
  const ext = id === 'product' ? '.png' : '.svg'
  return '<img class="tool-logo ' + id + '" src="/' + a.agentId + ext + '" alt="">'
}
