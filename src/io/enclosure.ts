import type { Doc } from '@/state/doc'
import type { Vec3 } from '@/parts/kernel/types'
import { BLACK, Builder, GREEN, ORANGE, RED, YELLOW } from './builds'

/**
 * A room for a 3D printer.
 *
 * An open bed-slinger in a bedroom: the fumes, the noise and the draught that
 * lifts the corners of a print are all the same problem, and a box is the
 * answer to all three. The box is 2020 extrusion with clear panels, sized from
 * the printer outwards: 58 mm either side of the frame, 60 mm in front of and
 * behind the bed at the ends of its travel, 130 mm over the top of the gantry.
 *
 * The printer is plugged in through a smart plug, and an ESP32 on the back
 * panel watches a temperature sensor and a smoke sensor under the roof: a
 * cheap printer's failure is a heated-bed connector cooking itself overnight,
 * and the answer is to cut the power the moment the box runs hot or smoky.
 * On the roof, a fume extractor with a carbon filter, straight off the wall.
 * And a light strip, so the camera can see the print.
 */
export function printerEnclosure(): Doc {
  const b = new Builder('3D printer enclosure')

  /* The printer, an open bed-slinger, centred: its own origin is 37 mm off
     the middle of its frame. */
  const PRINTER = { region: 'uk', style: 'slinger', bed: 220, zHeight: 250, enclosed: false, state: 'print' }
  const IN_W = 520
  const IN_D = 500
  const IN_H = 560
  const X = IN_W / 2 + 10
  const Z = IN_D / 2 + 10
  const T = IN_H + 40
  const FLOOR = 20 + 12

  /* ---- the frame: two rings and four posts ---- */
  for (const y of [0, T - 20]) {
    for (const s of [-1, 1]) {
      b.beamX(0, y, s * Z, IN_W)
      b.beamZ(s * X, y, 0, IN_D)
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.post(sx * X, 0, sz * Z, T)
  /* Brackets under the roof ring. The floor sits on the bottom ring and is
     screwed to it, which is what squares the bottom. */
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.add('bracket-corner-2020', [sx * (X - 10), T - 40, sz * (Z - 18)], { size: '20', finish: 'alu-anod-black' }, [0, sx > 0 ? 180 : 0, 0], 'Corner bracket')
    }
  }

  /* ---- the floor it stands on, and the panels ---- */
  b.add('panel-sheet', [0, 20, 0], { material: 'plywood', width: IN_W, depth: IN_D + 20, thickness: 12 }, [0, 0, 0], 'Floor')
  const clear = { material: 'acrylic-clear', thickness: 5 }
  b.add('panel-sheet', [-(X + 10), T / 2, 0], { ...clear, width: T, depth: IN_D + 40 }, [0, 0, 90], 'Side panel, left')
  b.add('panel-sheet', [X + 10, T / 2, 0], { ...clear, width: T, depth: IN_D + 40 }, [0, 0, -90], 'Side panel, right')
  b.add('panel-sheet', [0, T / 2, -(Z + 10)], { material: 'abs-black', thickness: 5, width: IN_W + 40, depth: T }, [-90, 0, 0], 'Back panel')
  b.add('panel-sheet', [0, T / 2, Z + 10], { ...clear, width: IN_W + 40, depth: T }, [90, 0, 0], 'Door')
  b.add('panel-sheet', [0, T, 0], { ...clear, width: IN_W + 40, depth: IN_D + 40 }, [0, 0, 0], 'Roof')
  b.add('knob', [IN_W / 2 - 20, T / 2, Z + 15], { style: 'knurled', dia: 22 }, [90, 0, 0], 'Door handle')

  /* ---- the printer ---- */
  const printer = b.add('printer-3d', [37, FLOOR, 0], PRINTER, [0, 0, 0], '3D printer')

  /* ---- on the roof: the extractor ---- */
  const fan = b.add('extractor-fume', [0, T + 5, -150], { region: 'uk', kind: 'bench', flow: 100, on: true }, [0, 0, 0], 'Fume extractor, carbon filter')

  /* ---- inside: light and a thermometer ---- */
  const strip = b.add('led-strip-ws2812', [0, T - 20, Z - 4], { pixels: 30, density: '60', pattern: 'white', brightness: 70 }, [180, 0, 0], 'Light strip')
  const dht = b.add('sensor-dht', [X - 14, 420, -Z], { model: 'dht22', tempC: 31, humidity: 40 }, [0, -90, 0], 'Temperature sensor')
  /* Smoke rises: under the back roof beam, hung by its pins. */
  const smoke = b.add('sensor-gas-mq2', [-120, T - 20 - 8.4, -Z + 2], { reading: 8 }, [180, 0, 0], 'Smoke sensor')

  /* ---- the controller inside, on the back wall; the supply and the mains behind it ---- */
  const BACK = -(Z + 15)
  const esp = b.add('esp-board', [150, 360, -Z - 9.8], { board: 'doit-30' }, [90, 0, 0], 'ESP32')
  const psu = b.add('power-adapter', [150, 0, -Z - 90], { volts: '5', amps: 4, plug: 'uk' }, [0, 180, 0], '5 V supply')
  const wall = b.add('outlet-mains', [-170, 200, BACK], { region: 'uk', ways: '2', switched: true }, [0, 180, 0], 'Mains in')
  const plug = b.add('plug-smart', [-206, 198, BACK - 32], { region: 'uk', on: true }, [0, 180, 0], 'Smart plug')

  /* ---- mains ---- */
  const MAINS: [string, string][] = [['l', '#8B5A2B'], ['n', '#3B6FD4'], ['e', '#3DAA5C']]
  const behind = (x: number, y: number): Vec3 => [x, y, -Z - 70]
  for (const [line, color] of MAINS) {
    /* The printer through the smart plug, which the ESP32 can turn off. */
    b.wire([wall, `a${line}`], [plug, line], color, 0.75)
    b.wireVia([plug, `out${line}`], [printer, line], [behind(-120, 120), behind(-40, 60)], color, 0.75)
    b.wireVia([wall, `b${line}`], [fan, line], [behind(-200, T - 40), [-200, T + 30, -Z - 40]], color, 0.75)
  }

  /* ---- low voltage ---- */
  /* Only the 5 V lead comes through the back sheet (one drilled hole);
     everything else starts from the board's own 5 V and ground inside. The
     light's feed crosses under the roof and comes in along the strip, clear
     of the corner bracket beside its end. */
  b.wireVia([psu, 'p'], [esp, 'vin'], [behind(118, 300), [118, 300, -Z + 25]], RED, 0.5)
  b.wireVia([psu, 'n'], [esp, 'gndl13'], [behind(124, 296), [124, 296, -Z + 25]], BLACK, 0.5)
  b.wireVia([esp, 'vin'], [strip, 'v5'], [[214, 540, -Z + 5], [214, T - 30, -Z + 30], [-224, T - 26, Z - 2]], RED, 0.5)
  b.wireVia([esp, 'gndl13'], [strip, 'gnd'], [[220, 536, -Z + 5], [220, T - 34, -Z + 30], [-230, T - 30, Z - 2]], BLACK, 0.5)
  b.wireVia([esp, 'io16'], [strip, 'din'], [[208, 544, -Z + 5], [208, T - 38, -Z + 30], [-218, T - 34, Z - 2]], GREEN, 0.2)
  b.wire([esp, 'v33r14'], [dht, 'vcc'], RED, 0.2)
  b.wire([esp, 'io4'], [dht, 'data'], YELLOW, 0.2)
  b.wire([esp, 'gndl13'], [dht, 'gnd'], BLACK, 0.2)
  /* The smoke sensor's heater wants 5 V and more current than a pin gives:
     it takes the 5 V the board is fed, not a pin's 3.3. */
  b.wireVia([esp, 'vin'], [smoke, 'vcc'], [[-60, 520, -Z + 5]], RED, 0.5)
  b.wireVia([esp, 'gndl13'], [smoke, 'gnd'], [[-54, 516, -Z + 5]], BLACK, 0.5)
  b.wireVia([esp, 'io27'], [smoke, 'do'], [[-48, 512, -Z + 5]], ORANGE, 0.2)

  return b.doc
}
