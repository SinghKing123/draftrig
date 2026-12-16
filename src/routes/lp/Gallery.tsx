import { Link } from 'react-router-dom'
/**
 * Ten builds the editor ships, as the editor renders them.
 *
 * Machines first, biggest first: things with motors, frames and their own
 * power, which is what this is for.
 *
 * Each frame carries its name and nothing else. It used to carry a
 * part and connection count under the name, at a size that was legible
 * on the machine it was designed on and not on anybody else's. A
 * figure too small to read is not a smaller figure, it is a texture,
 * and the name is the only thing a reader wants from a thumbnail.
 */

interface Shot {
  id: string
  name: string
  shot: string
  alt: string
}

const SHOTS: Shot[] = [
  {
    id: 'motion-simulator',
    name: 'Motion simulator',
    shot: '/thumbs/motion-simulator.jpg',
    alt: 'A racing cockpit on six servo legs in Draftrig, with the drives and wiring on a panel behind it',
  },
  {
    id: 'cnc-router',
    name: 'CNC router',
    shot: '/thumbs/cnc-router.jpg',
    alt: 'An extrusion CNC router in Draftrig, with its gantry, lead screws and steppers',
  },
  {
    id: 'quadcopter',
    name: 'Quadcopter',
    shot: '/thumbs/quadcopter.jpg',
    alt: 'A quadcopter in Draftrig with four motors, speed controllers and a flight board',
  },
  {
    id: 'home-theatre',
    name: 'Home theatre',
    shot: '/thumbs/home-theatre.jpg',
    alt: 'A home theatre in Draftrig: a 120 inch screen, a ceiling projector, two rows of seating on a riser and seven speakers',
  },
  {
    id: 'arcade',
    name: 'Arcade cabinet',
    shot: '/thumbs/arcade.jpg',
    alt: 'A bartop arcade cabinet in Draftrig, with a screen, a stick and six buttons',
  },
  {
    id: 'thrust-rig',
    name: 'Thrust rig',
    shot: '/thumbs/thrust-rig.jpg',
    alt: 'A brushless motor on a load cell in Draftrig, driven from a speed controller',
  },
  {
    id: 'control-cabinet',
    name: 'Control cabinet',
    shot: '/thumbs/control-cabinet.jpg',
    alt: 'A DIN-rail control cabinet in Draftrig, with terminals and cable between them',
  },
  {
    id: 'rover',
    name: 'Rover',
    shot: '/thumbs/rover.jpg',
    alt: 'A four-wheel rover in Draftrig, with gearmotors, a driver and a range finder',
  },
  {
    id: 'studio-desk',
    name: 'Studio desk',
    shot: '/thumbs/studio-desk.jpg',
    alt: 'A studio desk in Draftrig: an ultrawide on an arm, monitors at ear height, a microphone and a rack on the wall',
  },
  {
    id: 'eight-bit',
    name: 'Eight-bit machine',
    shot: '/thumbs/eight-bit.jpg',
    alt: 'Four breadboards carrying a clock, six chained shift registers and thirty-two lamps, wired up in Draftrig',
  },
]

/** `ids` picks and orders a few of them; without it, all ten. */
export function Gallery({ ids }: { ids?: string[] } = {}) {
  const shots = ids ? ids.map((id) => SHOTS.find((s) => s.id === id)).filter((s): s is Shot => Boolean(s)) : SHOTS
  return (
    <div className="dr-gal" data-few={ids ? shots.length : undefined}>
      {shots.map((s) => (
        // Each frame opens the build in it: the editor on a computer, the
        // build sheet on a phone.
        <Link className="dr-gal-item" key={s.id} to={`/app?start=${s.id}`}>
          <img src={s.shot} alt={s.alt} width={1280} height={800} loading="lazy" decoding="async" />
          <span className="dr-gal-cap">
            <strong>{s.name}</strong>
          </span>
        </Link>
      ))}
    </div>
  )
}
