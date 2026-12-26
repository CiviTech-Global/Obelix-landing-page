export const LINKS = {
  reserve: 'https://www.opentable.com/r/obelix-reservations-chicago?restref=1242919&lang=en-US',
  giftCards: 'https://www.toasttab.com/obelix-700-north-sedgwick-street/giftcards',
  pastry: 'https://www.exploretock.com/obelix-chicago',
  instagram: 'https://www.instagram.com/obelixchicago',
  wineList: 'https://www.obelixchicago.com/s/Wine-List-Most-Recent-080726.pdf',
  privateEvents: 'https://www.obelixchicago.com/private-events',
  directions: 'https://www.openstreetmap.org/node/6397203818',
  phone: 'tel:+13128775348',
}

/** Minutes after midnight, Chicago time. Index 0 is Sunday. */
export const HOURS: { day: string; open: [number, number][] }[] = [
  { day: 'Sunday', open: [[630, 840], [1020, 1260]] },
  { day: 'Monday', open: [[690, 870], [1020, 1320]] },
  { day: 'Tuesday', open: [] },
  { day: 'Wednesday', open: [] },
  { day: 'Thursday', open: [[690, 870], [1020, 1320]] },
  { day: 'Friday', open: [[690, 870], [1020, 1320]] },
  { day: 'Saturday', open: [[630, 840], [1020, 1320]] },
]

export const clock = (m: number) => {
  const h = Math.floor(m / 60), mm = m % 60
  return `${((h + 11) % 12) + 1}${mm ? ':' + String(mm).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`
}

export function chicagoNow(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'long', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]))
  return { day: HOURS.findIndex((h) => h.day === p.weekday), minutes: Number(p.hour) * 60 + Number(p.minute) }
}

export function status(now = new Date()) {
  const { day, minutes } = chicagoNow(now)
  for (const [a, b] of HOURS[day].open) {
    if (minutes >= a && minutes < b) return `Open now, until ${clock(b)}`
    if (minutes < a) return `Opens today at ${clock(a)}`
  }
  for (let i = 1; i <= 7; i++) {
    const d = HOURS[(day + i) % 7]
    if (d.open.length) return `Closed now. Opens ${i === 1 ? 'tomorrow' : d.day} at ${clock(d.open[0][0])}`
  }
  return ''
}

export const DISHES = [
  { id: 'soup', name: "Soupe à l’oignon gratinée", note: 'French onion soup, beef broth, Swiss cheese, croutons', price: '16' },
  { id: 'escargots', name: 'Escargots à la bourguignonne', note: 'Snails, garlic, parsley', price: '18' },
  { id: 'duck', name: '10-day dry-aged duck breast', note: 'Rohan duck, crépinette de canard, summer relish, seedling peaches', price: '51' },
  { id: 'wellington', name: 'Beef Wellington', note: 'Filet mignon, mushroom duxelles, prosciutto, puff pastry. For the table', price: '140' },
  { id: 'pithivier', name: 'Ratatouille pithivier', note: 'Eggplant, zucchini, bell peppers, Humboldt Fog, sauce tomate', price: '36' },
  { id: 'pancake', name: 'Foie gras and pancake', note: 'Seared foie gras, blueberry pancake, maple gastrique. At lunch and brunch', price: '33' },
]
