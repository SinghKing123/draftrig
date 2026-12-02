import { isHigh, registerBehaviour, slot, type BehaviourContext } from './index'
import { GATE_FAMILY, REGULATORS } from '@/parts/kernel/deviceData'
import { LCD_WIRING, newLcdDriver, runLcdDriver, type LcdDriverState } from './lcddriver'
import {
  newOledDriver, oledBar, oledClear, oledText, runOledDriver, OLED_CHARS, type OledDriverState,
} from './oleddriver'
import {
  DEFAULT_SKETCH, newSketchState, pushOut, runSketch, type SketchState,
} from './sketch'
import { espRailIds, espSketchPins } from '@/parts/catalog/esp'

/**
 * Built-in behavioural models.
 *
 * Each one is a small state machine evaluated once per timestep. They read the
 * pins they care about and present a Thevenin source on the pins they drive,
 * so they interact with the analogue solver rather than sitting beside it, a
 * 555 driving an LED through a resistor loads down exactly as the real chip
 * does, and a shorted output shows up as a fault, not a magic ideal source.
 */

const num = (p: Record<string, unknown>, k: string, d: number): number =>
  typeof p[k] === 'number' ? (p[k] as number) : d
const str = (p: Record<string, unknown>, k: string, d: string): string =>
  typeof p[k] === 'string' ? (p[k] as string) : d

/* ================================================================== */
/* 555 timer                                                           */
/* ================================================================== */

interface T555 {
  q: boolean
}

registerBehaviour('ne555', (c) => {
  const s = slot<T555>(c.state, 'ne555', () => ({ q: false }))
  const vcc = c.read('vcc')

  // Everything is read-only except OUT and DISCH.
  c.hiZ('vcc')
  c.hiZ('trig')
  c.hiZ('thresh')
  c.hiZ('reset')
  c.hiZ('ctrl')

  if (vcc < 3) {
    // Below the minimum supply the chip does nothing.
    c.hiZ('out')
    c.hiZ('disch')
    s.q = false
    return
  }

  // CTRL is held at 2/3 Vcc by the internal divider, which is a real resistor
  // chain in the part, so tying a capacitor or a pot to pin 5 shifts it.
  const upper = c.read('ctrl')
  const lower = upper / 2

  if (c.read('reset') < 0.7) {
    s.q = false
  } else if (c.read('trig') < lower) {
    s.q = true
  } else if (c.read('thresh') > upper) {
    s.q = false
  }

  // Bipolar 555 output stage: roughly 1.7 V below the rail when sourcing.
  if (s.q) {
    c.drive('out', Math.max(vcc - 1.7, 0), 12)
    c.hiZ('disch') // discharge transistor off
  } else {
    c.drive('out', 0.25, 12)
    c.drive('disch', 0.1, 15)
  }
})

/* ================================================================== */
/* Logic gate                                                          */
/* ================================================================== */

interface GateState {
  out: boolean
  /** Time at which a pending change becomes visible. */
  changeAt: number
  pending: boolean | null
}

const GATE_FN: Record<string, (ins: boolean[]) => boolean> = {
  and: (i) => i.every(Boolean),
  nand: (i) => !i.every(Boolean),
  or: (i) => i.some(Boolean),
  nor: (i) => !i.some(Boolean),
  xor: (i) => i.filter(Boolean).length % 2 === 1,
  xnor: (i) => i.filter(Boolean).length % 2 === 0,
  not: (i) => !i[0],
  buf: (i) => !!i[0],
}

registerBehaviour('logic-gate', (c) => {
  const s = slot<GateState>(c.state, 'gate', () => ({ out: false, changeAt: 0, pending: null }))
  const vcc = c.read('vcc')
  c.hiZ('vcc')

  // The part identifies itself by device type; the truth table lives in the
  // shared device table so the two can never disagree.
  const spec = GATE_FAMILY[str(c.params, 'type', '7400')]
  const n = Math.max(1, Math.round(num(c.params, 'inputs', spec?.inputs ?? 2)))
  const fn = GATE_FN[spec?.fn ?? str(c.params, 'fn', 'and')] ?? GATE_FN.and
  const tpd = num(c.params, 'tpd', spec?.tpd ?? 9e-9)

  const ins: boolean[] = []
  for (let i = 0; i < n; i++) {
    const id = `i${i}`
    c.hiZ(id)
    ins.push(isHigh(c.read(id), vcc || 5))
  }

  if (vcc < 2) {
    c.hiZ('y')
    return
  }

  const want = fn(ins)
  if (want !== s.out && s.pending !== want) {
    s.pending = want
    s.changeAt = c.t + tpd
  }
  if (s.pending !== null && c.t >= s.changeAt) {
    s.out = s.pending
    s.pending = null
  }

  // CMOS push-pull: a few tens of ohms either way.
  c.drive('y', s.out ? vcc : 0, 45)
})

/* ================================================================== */
/* Linear regulator                                                    */
/* ================================================================== */

registerBehaviour('regulator-linear', (c) => {
  c.hiZ('in')
  const vin = c.read('in')

  // A fixed part names its preset; an adjustable one (or a buck module) sets
  // the numbers directly.
  const preset = REGULATORS[str(c.params, 'model', '')]
  const vset = preset?.adjustable
    ? num(c.params, 'vadj', preset.vout)
    : num(c.params, 'vout', preset?.vout ?? 5)
  const dropout = num(c.params, 'dropout', preset?.dropout ?? 2)
  const imax = num(c.params, 'imax', preset?.imax ?? 1)
  const rout = 0.08

  // Below the dropout voltage the output simply follows the input down.
  const target = Math.min(vset, Math.max(vin - dropout, 0))
  const vout = c.read('out')

  // Constant voltage until the current limit, then constant current. Raising
  // the series resistance rather than collapsing the source is what makes this
  // recoverable: as the load voltage rises the limit relaxes on its own.
  const wanted = (target - vout) / rout
  if (wanted > imax) {
    c.drive('out', target, Math.max(rout, (target - vout) / imax))
  } else {
    c.drive('out', target, rout)
  }
})

/* ================================================================== */
/* H-bridge motor driver                                               */
/* ================================================================== */

registerBehaviour('h-bridge', (c) => {
  c.hiZ('vm')
  c.hiZ('gnd')
  c.hiZ('in1')
  c.hiZ('in2')
  c.hiZ('en')

  const vm = c.read('vm')
  const logic = num(c.params, 'vlogic', 5)
  const drop = str(c.params, 'kind', 'mosfet') === 'bipolar' ? 1.4 : 0.25
  const ron = str(c.params, 'kind', 'mosfet') === 'bipolar' ? 2.5 : 0.35

  const enabled = c.read('en') > logic * 0.5 || c.params.alwaysEnabled === true || num(c.params, 'alwaysEnabled', 0) === 1
  if (!enabled || vm < 2) {
    c.hiZ('out1')
    c.hiZ('out2')
    return
  }

  const a = c.read('in1') > logic * 0.5
  const b = c.read('in2') > logic * 0.5

  const side = (pin: string, high: boolean) => {
    if (high) c.drive(pin, Math.max(vm - drop, 0), ron)
    else c.drive(pin, drop * 0.4, ron)
  }
  if (a === b) {
    // Both inputs the same: brake (both low side on) rather than coast.
    side('out1', false)
    side('out2', false)
  } else {
    side('out1', a)
    side('out2', b)
  }
})

/* ================================================================== */
/* 74HC595 shift register                                              */
/* ================================================================== */

interface ShiftState {
  shift: number
  latch: number
  lastClock: boolean
  lastLatch: boolean
}

registerBehaviour('shift-register-595', (c) => {
  const s = slot<ShiftState>(c.state, '595', () => ({ shift: 0, latch: 0, lastClock: false, lastLatch: false }))
  const vcc = c.read('vcc')
  for (const p of ['vcc', 'gnd', 'ds', 'shcp', 'stcp', 'oe', 'mr']) c.hiZ(p)

  if (vcc < 2) {
    for (let i = 0; i < 8; i++) c.hiZ(`q${i}`)
    return
  }

  if (!isHigh(c.read('mr'), vcc)) s.shift = 0

  const clock = isHigh(c.read('shcp'), vcc)
  if (clock && !s.lastClock) {
    s.shift = ((s.shift << 1) | (isHigh(c.read('ds'), vcc) ? 1 : 0)) & 0xff
  }
  s.lastClock = clock

  const latch = isHigh(c.read('stcp'), vcc)
  if (latch && !s.lastLatch) s.latch = s.shift
  s.lastLatch = latch

  // Output enable is active low.
  const enabled = !isHigh(c.read('oe'), vcc)
  for (let i = 0; i < 8; i++) {
    if (!enabled) c.hiZ(`q${i}`)
    else c.drive(`q${i}`, s.latch & (1 << i) ? vcc : 0, 45)
  }
  c.drive('q7s', s.shift & 0x80 ? vcc : 0, 45)
})

/* ================================================================== */
/* Microcontroller                                                     */
/* ================================================================== */

interface McuState {
  /** Digital output latch, by pin id. */
  out: Record<string, number>
  step: number
  nextStep: number
  toggleAt: number
  on: boolean
  lastButton: boolean
  latched: boolean
  /** Present only while an LCD sketch is selected. */
  lcd?: LcdDriverState
  /** Present only while an OLED sketch is selected. */
  oled?: OledDriverState
  /** What was last drawn on the OLED, so a static screen is not redrawn. */
  oledSent: string
  /** Present only while a sketch of the person's own is selected. */
  sketch?: SketchState
  count: number
  countAt: number
}

const DIGITAL = Array.from({ length: 14 }, (_, i) => `d${i}`)
const ANALOG = Array.from({ length: 6 }, (_, i) => `a${i}`)

/**
 * The PWM carrier an AVR runs on most of its pins.
 *
 * analogWrite does not set a voltage, it sets a duty cycle, and what a circuit
 * makes of that depends on what is on the other end: an LED averages it, a
 * motor averages it more slowly, a logic input does not average it at all and
 * sees a square wave. Driving the real square wave is the only way all three
 * come out right.
 */
const PWM_HZ = 490

/**
 * A small microcontroller running one of a set of stock sketches. This is not
 * an instruction-set emulator, it is the behaviour of the program, which is
 * what matters when you are checking whether a circuit works.
 */
registerBehaviour('mcu', (c) => {
  const s = slot<McuState>(c.state, 'mcu', () => ({
    out: {}, step: 0, nextStep: 0, toggleAt: 0, on: false, lastButton: false, latched: false,
    oledSent: '', count: 0, countAt: 0,
  }))

  const usb = str(c.params, 'power', 'usb') === 'usb'
  const vin = c.read('vin')
  const powered = usb || vin > 6.5
  const rail = 5

  c.hiZ('vin')
  c.hiZ('gnd')

  if (!powered) {
    c.hiZ('v5')
    c.hiZ('v33')
    for (const d of DIGITAL) c.hiZ(d)
    for (let i = 0; i < 6; i++) c.hiZ(`a${i}`)
    return
  }

  // On-board regulators.
  c.drive('v5', rail, 0.2)
  c.drive('v33', 3.3, 0.6)

  // Analogue pins are inputs in every stock sketch here.
  for (let i = 0; i < 6; i++) c.hiZ(`a${i}`)

  const program = str(c.params, 'program', 'blink')
  const interval = Math.max(num(c.params, 'interval', 0.5), 1e-3)
  const duty = Math.min(Math.max(num(c.params, 'duty', 50) / 100, 0), 1)

  /** Drive a digital pin as a push-pull output, 25 mA-ish source impedance. */
  const write = (pin: string, high: boolean) => {
    s.out[pin] = high ? 1 : 0
    c.drive(pin, high ? rail : 0, 28)
  }
  const input = (pin: string) => {
    c.hiZ(pin)
    return c.read(pin)
  }

  switch (program) {
    case 'off': {
      for (const d of DIGITAL) c.hiZ(d)
      break
    }

    case 'blink': {
      for (const d of DIGITAL) if (d !== 'd13') c.hiZ(d)
      if (c.t >= s.toggleAt) {
        s.on = !s.on
        s.toggleAt = c.t + interval
      }
      write('d13', s.on)
      break
    }

    case 'fade': {
      // 490 Hz PWM with a triangle envelope, as analogWrite in a loop gives.
      for (const d of DIGITAL) if (d !== 'd9') c.hiZ(d)
      const period = 1 / 490
      const phase = (c.t % period) / period
      const env = Math.abs(((c.t / interval) % 2) - 1)
      write('d9', phase < env)
      break
    }

    case 'pwm': {
      for (const d of DIGITAL) if (d !== 'd5') c.hiZ(d)
      const period = 1 / 490
      write('d5', (c.t % period) / period < duty)
      break
    }

    case 'button': {
      // D2 is the input with a pull-up; D13 follows it, latching on each press.
      for (const d of DIGITAL) if (d !== 'd13' && d !== 'd2') c.hiZ(d)
      const pressed = input('d2') < rail * 0.4
      if (pressed && !s.lastButton) s.latched = !s.latched
      s.lastButton = pressed
      write('d13', s.latched)
      break
    }

    case 'chase': {
      const pins = ['d2', 'd3', 'd4', 'd5', 'd6', 'd7']
      for (const d of DIGITAL) if (!pins.includes(d)) c.hiZ(d)
      if (c.t >= s.nextStep) {
        s.step = (s.step + 1) % pins.length
        s.nextStep = c.t + interval
      }
      pins.forEach((p, i) => write(p, i === s.step))
      break
    }

    case 'lcd-text':
    case 'lcd-count':
    case 'lcd-clock': {
      // Six pins go to the panel, on the wiring the LiquidCrystal example uses.
      const used = new Set(Object.values(LCD_WIRING))
      for (const d of DIGITAL) if (!used.has(d)) c.hiZ(d)

      if (!s.lcd) s.lcd = newLcdDriver()

      let rows: string[]
      if (program === 'lcd-clock') {
        const total = Math.floor(c.t)
        const mm = String(Math.floor(total / 60)).padStart(2, '0')
        const ss = String(total % 60).padStart(2, '0')
        const tenths = Math.floor((c.t % 1) * 10)
        rows = [str(c.params, 'text1', 'Draftrig'), `Up  ${mm}:${ss}.${tenths}`]
      } else if (program === 'lcd-count') {
        if (c.t >= s.countAt) {
          s.count++
          s.countAt = c.t + interval
        }
        rows = [str(c.params, 'text1', 'Draftrig'), `Count ${s.count}`]
      } else {
        rows = [str(c.params, 'text1', 'Draftrig'), str(c.params, 'text2', 'LCD ready')]
      }

      runLcdDriver(s.lcd, c.t, rows, 16, { write })
      break
    }

    case 'oled-text':
    case 'oled-clock': {
      // I2C lives on A4 and A5. Nothing else is driven.
      for (const d of DIGITAL) c.hiZ(d)
      if (!s.oled) s.oled = newOledDriver()

      const title = str(c.params, 'text1', 'Draftrig').slice(0, OLED_CHARS)
      let body: string
      if (program === 'oled-clock') {
        const total = Math.floor(c.t)
        const mm = String(Math.floor(total / 60)).padStart(2, '0')
        const ss = String(total % 60).padStart(2, '0')
        body = `Up  ${mm}:${ss}`
      } else {
        body = str(c.params, 'text2', 'OLED ready').slice(0, OLED_CHARS)
      }

      // Rebuilding the frame costs a kilobyte of work, so only do it when the
      // text has actually changed rather than forty thousand times a second.
      const wanted = `${title}
${body}`
      if (wanted !== s.oledSent) {
        s.oledSent = wanted
        oledClear(s.oled)
        oledText(s.oled, 0, title)
        oledText(s.oled, 2, body)
        if (program === 'oled-clock') oledBar(s.oled, 5, (c.t % 4) / 4)
      }

      runOledDriver(
        s.oled, c.t, 0x3c,
        { pull: (pin) => c.drive(pin, 0, 30), release: (pin) => c.hiZ(pin) },
        { sda: 'a4', scl: 'a5' },
      )
      break
    }

    case 'custom': {
      /*
       * A sketch somebody wrote. See sketch.ts for what it may do, and for why
       * loop() is a generator.
       *
       * Every pin starts the timestep released, and the sketch claims back the
       * ones it has declared as outputs. A pin it has stopped writing to goes
       * high-impedance by itself rather than holding its last value forever,
       * which is what a real port does when its direction bit is cleared, and
       * what makes an unfinished sketch look unfinished rather than look like a
       * short.
       */
      if (!s.sketch) s.sketch = newSketchState()
      const sk = s.sketch
      const pins = { digital: DIGITAL, analog: ANALOG }
      const held = new Set<string>()

      runSketch(sk, str(c.params, 'code', DEFAULT_SKETCH), pins, {
        t: c.t,
        rail,
        write: (pin, high) => { held.add(pin); write(pin, high) },
        read: (pin) => input(pin),
        release: (pin) => c.hiZ(pin),
        print: (line) => pushOut(sk, line),
      })

      for (const pin of [...DIGITAL, ...ANALOG]) {
        if (sk.modes[pin] !== 'output') {
          if (!held.has(pin)) c.hiZ(pin)
          continue
        }
        const duty = sk.duty[pin] ?? 0
        if (duty >= 1) write(pin, true)
        else if (duty <= 0) write(pin, false)
        else write(pin, (c.t % (1 / PWM_HZ)) * PWM_HZ < duty)
      }
      break
    }

    default: {
      for (const d of DIGITAL) c.hiZ(d)
    }
  }
})

/* ================================================================== */
/* ESP boards                                                          */
/* ================================================================== */

interface EspState {
  sketch?: SketchState
  on: boolean
  toggleAt: number
}

/**
 * An ESP32 or ESP8266 devkit.
 *
 * The same sketch runtime the Uno uses, on this board's own pins and at its
 * own rail. Three things differ and all three matter:
 *
 * 3.3 volts, not five. None of these boards is 5 V tolerant, and the number
 * here is what decides whether a divider is needed to read a 5 V sensor.
 *
 * Twelve milliamps a pin, not twenty-eight. An ESP32 pad will source about
 * twelve before its output droops, so the source impedance is higher and an
 * LED driven straight off one is dimmer than the same LED on an Uno — which
 * is the thing people are surprised by on real hardware too.
 *
 * And the pins are the board's, by GPIO number. espSketchPins builds a sparse
 * map, so digitalWrite(3) on a board that does not bring out GPIO 3 reaches
 * nothing, rather than reaching whatever happened to be third in a list.
 */
registerBehaviour('esp', (c) => {
  const s = slot<EspState>(c.state, 'esp', () => ({ on: false, toggleAt: 0 }))
  const pins = espSketchPins(c.params)
  const rails = espRailIds(c.params)
  const rail = 3.3

  /* Supply. USB feeds the regulator; so does anything on VIN above about 4.5,
     which is what the 5 V pin on a D1 mini is. Below that the board is dark. */
  const usb = str(c.params, 'power', 'usb') === 'usb'
  const vin = rails.vin.reduce((v, id) => Math.max(v, c.read(id)), 0)
  const powered = usb || vin > 4.3
  for (const id of rails.vin) c.hiZ(id)
  for (const id of rails.reset) c.hiZ(id)

  const everyPin = [...pins.digital, ...pins.analog].filter(Boolean)

  if (!powered) {
    for (const id of rails.v33) c.hiZ(id)
    for (const id of everyPin) c.hiZ(id)
    return
  }

  // The on-board LDO. A real AMS1117 holds 3.3 with a few hundred milliohms.
  // Driving one of them is enough: they all share a net.
  if (rails.v33.length) c.drive(rails.v33[0], rail, 0.3)
  for (const id of rails.v33.slice(1)) c.hiZ(id)

  const program = str(c.params, 'program', 'blink')

  /** Push-pull, at the source impedance an ESP pad actually has. */
  const write = (pin: string, high: boolean): void => c.drive(pin, high ? rail : 0, 55)

  if (program === 'off') {
    for (const id of everyPin) c.hiZ(id)
    return
  }

  if (program === 'blink') {
    /* The on-board LED: GPIO 2 on every board in the table, which is why it
       is the one the stock program uses. */
    const led = pins.digital[2]
    for (const id of everyPin) if (id !== led) c.hiZ(id)
    if (!led) return
    const interval = Math.max(num(c.params, 'interval', 0.5), 0.005)
    if (c.t >= s.toggleAt) {
      s.on = !s.on
      s.toggleAt = c.t + interval
    }
    write(led, s.on)
    return
  }

  // A sketch of their own. Same runtime as the Uno; see sketch.ts.
  if (!s.sketch) s.sketch = newSketchState()
  const sk = s.sketch
  const held = new Set<string>()

  runSketch(sk, str(c.params, 'code', ''), pins, {
    t: c.t,
    rail,
    write: (pin, high) => { held.add(pin); write(pin, high) },
    read: (pin) => { c.hiZ(pin); return c.read(pin) },
    release: (pin) => c.hiZ(pin),
    print: (line) => pushOut(sk, line),
  })

  for (const id of everyPin) {
    if (sk.modes[id] !== 'output') {
      if (!held.has(id)) c.hiZ(id)
      continue
    }
    const duty = sk.duty[id] ?? 0
    if (duty >= 1) write(id, true)
    else if (duty <= 0) write(id, false)
    // The ESP32 LEDC default is 5 kHz, an order up from an AVR's 490 Hz.
    else write(id, (c.t % (1 / 5000)) * 5000 < duty)
  }
})

/* ================================================================== */
/* Momentary / analogue sensors                                        */
/* ================================================================== */

/** A sensor that presents a resistance to ground, driven by a parameter. */
registerBehaviour('analog-sensor', (c: BehaviourContext) => {
  c.hiZ('vcc')
  c.hiZ('gnd')
  const vcc = c.read('vcc')
  const frac = Math.min(Math.max(num(c.params, 'reading', 50) / 100, 0), 1)
  if (vcc < 1) {
    c.hiZ('out')
    return
  }
  // A ratiometric output, exactly like a real 3-wire analogue sensor.
  c.drive('out', vcc * frac, 900)
})

/**
 * A sensor whose output is a level rather than a reading.
 *
 * PIR modules, hall switches and obstacle detectors all come down to the same
 * thing: a comparator with a pin on the end of it. What differs is which way
 * round the idle state is and whether the output can pull up as well as down.
 * An open-drain part with no pull-up fitted reads as nothing at all, which is
 * the single most common reason one of these appears not to work.
 */
registerBehaviour('digital-sensor', (c: BehaviourContext) => {
  c.hiZ('vcc')
  c.hiZ('gnd')
  const vcc = c.read('vcc')
  if (vcc < 2) {
    c.hiZ('out')
    return
  }

  // Each part names its own trigger, because "motion" and "magnet present"
  // are not the same word even though they end at the same pin.
  const p = c.params
  const active =
    p.motion === true || p.magnet === true || p.detected === true || p.triggered === true

  // A hall switch and an obstacle detector both idle high and pull down; a
  // PIR idles low and drives high.
  const openDrain = p.magnet !== undefined || p.detected !== undefined
  if (openDrain) {
    if (active) c.drive('out', 0, 12)
    else c.hiZ('out')
  } else {
    c.drive('out', active ? Math.min(vcc, 3.3) : 0, 300)
  }
})

/**
 * A hall current sensor.
 *
 * The load passes through a couple of milliohms of copper inside the package,
 * declared as an ordinary resistor by the part. This reads the drop across it
 * and works the current out, so what comes off the output pin is a measurement
 * of the circuit rather than a number handed over from a parameter.
 */
registerBehaviour('current-sensor', (c: BehaviourContext) => {
  c.hiZ('vcc')
  c.hiZ('gnd')
  c.hiZ('ip1')
  c.hiZ('ip2')
  const vcc = c.read('vcc')
  if (vcc < 3) {
    c.hiZ('out')
    return
  }
  const sens = { '5': 0.185, '20': 0.1, '30': 0.066 }[str(c.params, 'range', '5')] ?? 0.185
  const amps = (c.read('ip1') - c.read('ip2')) / 1.2e-3
  // Rails at both ends, as the real amplifier does.
  const v = Math.min(Math.max(vcc / 2 + sens * amps, 0.05), vcc - 0.05)
  c.drive('out', v, 1000)
})

/* ================================================================== */
/* Ultrasonic range finder                                             */
/* ================================================================== */

interface Sonar {
  /** Trigger level last timestep, for edge detection. */
  lastTrig: boolean
  /** Simulated time the echo pulse ends, or -1 when idle. */
  echoUntil: number
  /** When the trigger went high, so a runt pulse is ignored. */
  trigSince: number
}

/**
 * HC-SR04 timing.
 *
 * A trigger pulse of at least ten microseconds starts a ping, and the echo pin
 * then goes high for the round trip: about 58 microseconds per centimetre at
 * room temperature. Reproducing the timing rather than the number is what lets
 * a sketch that measures the pulse work here at all.
 */
registerBehaviour('ultrasonic', (c: BehaviourContext) => {
  const s = slot<Sonar>(c.state, 'sonar', () => ({ lastTrig: false, echoUntil: -1, trigSince: -1 }))
  c.hiZ('vcc')
  c.hiZ('trig')

  const vcc = c.read('vcc')
  if (vcc < 3) {
    c.hiZ('echo')
    s.echoUntil = -1
    return
  }

  const trig = c.read('trig') > vcc * 0.5
  if (trig && !s.lastTrig) s.trigSince = c.t
  if (!trig && s.lastTrig && s.trigSince >= 0 && c.t - s.trigSince >= 9e-6 && s.echoUntil < 0) {
    const cm = Math.min(Math.max(num(c.params, 'distance', 30), 2), 400)
    s.echoUntil = c.t + cm * 58e-6
  }
  s.lastTrig = trig

  if (s.echoUntil > 0 && c.t < s.echoUntil) {
    c.drive('echo', vcc, 40)
  } else {
    if (s.echoUntil > 0 && c.t >= s.echoUntil) s.echoUntil = -1
    c.drive('echo', 0, 40)
  }
})

/* ================================================================== */
/* Hobby servo                                                         */
/* ================================================================== */

interface ServoState {
  lastHigh: boolean
  roseAt: number
  /** Most recent pulse width, seconds. */
  width: number
}

/**
 * Reads the signal line the way a servo does: it measures how long the pulse
 * stays high and holds the angle that width asks for, between one and two
 * milliseconds for nought to a hundred and eighty degrees.
 *
 * The horn in the viewport is posed by its parameter rather than by this,
 * because geometry is a pure function of parameters and the simulation is not
 * allowed to write into the document. What this does model is the electrical
 * side, which is the part that matters to the rest of the circuit: a servo
 * pulls real current from the rail, and a small board trying to feed one from
 * its 5 V pin browns out here the same way it does on a bench.
 */
registerBehaviour('servo', (c: BehaviourContext) => {
  const s = slot<ServoState>(c.state, 'servo', () => ({ lastHigh: false, roseAt: -1, width: 0 }))
  c.hiZ('sig')

  const vcc = c.read('vcc')
  if (vcc < 3.5) {
    c.hiZ('vcc')
    return
  }

  const high = c.read('sig') > vcc * 0.5
  if (high && !s.lastHigh) s.roseAt = c.t
  if (!high && s.lastHigh && s.roseAt >= 0) s.width = c.t - s.roseAt
  s.lastHigh = high

  // Idle holding current, or stall current when the user says it is loaded.
  const stall = c.params.stall === true
  const amps = stall ? (str(c.params, 'size', 'sg90') === 'mg996' ? 2.5 : 0.65) : 0.02
  c.drive('vcc', 0, Math.max(vcc / amps, 0.5))
})
