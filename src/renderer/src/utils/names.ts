export const FIRST_NAMES = ['James','John','Robert','Michael','William','David','Joseph','Charles','Thomas','Christopher','Daniel','Matthew','Anthony','Mark','Steven','Paul','Andrew','Kenneth','George','Joshua','Kevin','Brian','Timothy','Edward','Jason','Jeffrey','Ryan','Jacob','Nicholas','Eric','Jonathan','Justin','Scott','Brandon','Frank','Raymond','Samuel','Patrick','Benjamin','Jack','Tyler','Aaron','Albert','Henry','Peter','Keith','Arthur','Sean','Christian','Ethan','Austin','Dylan','Patricia','Linda','Barbara','Susan','Jessica','Sarah','Karen','Lisa','Nancy','Betty','Margaret','Sandra','Ashley','Emily','Donna','Michelle','Carol','Amanda','Melissa','Rebecca','Sharon','Laura','Kathleen','Amy','Angela','Anna','Brenda','Pamela','Emma','Elizabeth','Maria','Janet','Catherine','Christine','Samantha','Rachel','Carolyn','Alice','Julia','Grace','Kelly','Victoria','Lauren','Helen','Diane','Hannah','Amber','Teresa','Katherine','Claire','Natalie','Diana','Julie','Heather','Jacqueline','Morgan','Brittany','Andrea']
export const LAST_NAMES = ['Smith','Johnson','Williams','Brown','Jones','Garcia','Miller','Davis','Rodriguez','Martinez','Hernandez','Lopez','Wilson','Anderson','Thomas','Taylor','Moore','Jackson','Martin','Lee','Perez','Thompson','White','Harris','Sanchez','Clark','Ramirez','Lewis','Robinson','Walker','Young','Allen','King','Wright','Scott','Torres','Nguyen','Hill','Flores','Green','Adams','Nelson','Baker','Hall','Rivera','Campbell','Mitchell','Carter','Roberts','Turner','Phillips','Evans','Collins','Stewart','Morris','Murphy','Reed','Cook','Morgan','Bell','Bailey','Cooper','Richardson','Cox','Howard','Peterson','Watson','Brooks','Kelly','Sanders','Price','Bennett','Wood','Barnes','Ross','Henderson','Coleman','Jenkins','Perry','Powell','Long','Patterson','Hughes','Washington','Butler','Simmons','Bryant','Alexander','Russell','Griffin','Diaz','Hayes','Ford','Hamilton','Graham','Sullivan','Wallace','Cole','West','Jordan','Owens','Reynolds','Fisher','Harrison','Gibson','Cruz','Marshall','Murray','Freeman','Wells','Webb','Simpson','Stevens','Tucker','Hunter','Crawford','Boyd','Mason','Kennedy','Warren','Dixon','Ramos','Burns','Gordon','Holmes','Rice','Robertson','Hunt','Daniels','Palmer','Mills','Nichols','Grant','Knight','Ferguson','Stone','Hawkins','Dunn','Perkins','Hudson','Gardner']

export function seededName(seed: number, arr: string[]): string {
  return arr[Math.abs(seed * 2654435761 | 0) % arr.length]
}

export function hash32(n: number): number {
  let h = Math.imul(n | 0, 2654435761) | 0
  h = Math.imul(h ^ (h >>> 16), 2246822519) | 0
  return Math.abs(h ^ (h >>> 13))
}

function seededInt(seed: number, min: number, max: number): number {
  return min + (hash32(seed) % (max - min + 1))
}

export function seededDob(seed: number, minAge: number, maxAge: number): string {
  const age   = seededInt(seed,           minAge, maxAge)
  const month = seededInt(seed ^ 0xA3B1,  1, 12)
  const day   = seededInt(seed ^ 0x5F3E,  1, 28)
  const year  = new Date().getFullYear() - age
  return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`
}

export function clientNameHash(first: string, last: string): number {
  let h = 5381
  for (const ch of (first + last)) h = Math.imul(h, 33) ^ ch.charCodeAt(0)
  return Math.abs(h)
}

export interface PassengerEntry {
  first: string
  last: string
  dob: string
  relation: 'Lead' | 'Guest'
  companionType: 'spouse' | 'child' | 'colleague' | 'friend'
}

type CompanionSlot = { type: 'spouse'|'child'|'colleague'|'friend'; sameLast: boolean }

const PERSONALITY_ROSTERS: CompanionSlot[][] = [
  [
    { type: 'spouse',    sameLast: true  },
    { type: 'child',     sameLast: true  },
    { type: 'child',     sameLast: true  },
    { type: 'colleague', sameLast: false },
    { type: 'friend',    sameLast: false },
  ],
  [
    { type: 'colleague', sameLast: false },
    { type: 'colleague', sameLast: false },
    { type: 'spouse',    sameLast: true  },
    { type: 'friend',    sameLast: false },
    { type: 'colleague', sameLast: false },
  ],
  [
    { type: 'friend',    sameLast: false },
    { type: 'friend',    sameLast: false },
    { type: 'friend',    sameLast: false },
    { type: 'spouse',    sameLast: true  },
    { type: 'colleague', sameLast: false },
  ],
  [
    { type: 'colleague', sameLast: false },
    { type: 'friend',    sameLast: false },
    { type: 'colleague', sameLast: false },
    { type: 'friend',    sameLast: false },
    { type: 'spouse',    sameLast: true  },
  ],
]

function buildRoster(
  leadLast: string, leadAge: number, nh: number
): PassengerEntry[] {
  const personalityIdx = seededInt(nh * 111111, 0, PERSONALITY_ROSTERS.length - 1)
  const slots = PERSONALITY_ROSTERS[personalityIdx]

  return slots.map((slot, i) => {
    const cs    = hash32(nh ^ (i * 2654435761 | 0))
    const first = FIRST_NAMES[hash32(cs)           % FIRST_NAMES.length]
    const last  = slot.sameLast
      ? leadLast
      : LAST_NAMES[hash32(cs ^ 0xA5A5A5A5) % LAST_NAMES.length]

    let dob: string
    if (slot.type === 'spouse') {
      const age = Math.max(22, leadAge + seededInt(hash32(cs ^ 0x11111111), -8, 8))
      dob = seededDob(hash32(cs ^ 0x22222222), Math.max(22, age - 1), age + 1)
    } else if (slot.type === 'child') {
      dob = seededDob(hash32(cs ^ 0x33333333), 4, 17)
    } else {
      const age = slot.type === 'colleague'
        ? seededInt(hash32(cs ^ 0x44444444), 28, 58)
        : Math.max(20, leadAge + seededInt(hash32(cs ^ 0x55555555), -10, 10))
      dob = seededDob(hash32(cs ^ 0x66666666), Math.max(18, age - 2), age + 2)
    }

    return { first, last, dob, relation: 'Guest' as const, companionType: slot.type }
  })
}

function seededShuffle<T>(arr: T[], seed: number): T[] {
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i--) {
    const j = hash32(seed + i) % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function generateManifest(
  missionId: number,
  paxCount: number,
  clientName: string | null
): PassengerEntry[] {
  if (paxCount === 0) return []

  const nameParts = (clientName ?? '').trim().split(' ')
  const leadFirst = nameParts[0] || 'Passenger'
  const leadLast  = nameParts.slice(1).join(' ') || seededName(missionId * 53, LAST_NAMES)

  const nh      = clientNameHash(leadFirst, leadLast)
  const leadDob = seededDob(nh * 7919, 30, 62)
  const leadAge = new Date().getFullYear() - parseInt(leadDob.slice(0, 4))

  const lead: PassengerEntry = {
    first: leadFirst, last: leadLast, dob: leadDob,
    relation: 'Lead', companionType: 'colleague'
  }
  if (paxCount === 1) return [lead]

  const roster = buildRoster(leadLast, leadAge, nh)

  const shuffled = seededShuffle(roster, nh)

  const companions = shuffled.slice(0, paxCount - 1)

  return [lead, ...companions]
}
