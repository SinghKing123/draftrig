import { registerProducts } from './registry'
import type { Product } from './types'

/**
 * Consoles and kitchen appliances, by make and model.
 *
 * Same rule as the AV list: a figure is here because a page states it, and
 * the page is named. Where the maker publishes a size but not a power rating,
 * the nearest figure that is published is used and the note says which one it
 * is. Products whose dimensions could not be confirmed at a source are left
 * out rather than guessed — a Ninja AF101 and an Instant Vortex Plus are the
 * two that were looked for and not added.
 *
 * `size` is width by height by depth with the thing standing as it normally
 * does. A console is given upright; the part turns it when it is laid flat.
 */
const HOME: Product[] = [
  {
    id: 'microsoft-xbox-series-x',
    part: 'console-game',
    make: 'Microsoft',
    model: 'Xbox Series X',
    size: [151, 301, 151],
    mass: 4.45,
    price: 799.99,
    params: { peak: 315 },
    source: 'https://www.xbox.com/en-US/consoles/xbox-series-x',
    checked: '2026-11-30',
    notes: 'Size and weight from Microsoft. 315 W is the power supply rating from a teardown; Microsoft measures about 154 W in a game.',
  },
  {
    id: 'microsoft-xbox-series-s',
    part: 'console-game',
    make: 'Microsoft',
    model: 'Xbox Series S',
    size: [65, 275, 151],
    mass: 1.93,
    price: 499.99,
    params: { peak: 74 },
    source: 'https://www.xbox.com/en-US/consoles/xbox-series-s',
    checked: '2026-11-30',
    notes: 'Size and weight from Microsoft. 74 W is the draw Microsoft measures in a game; the supply rating was not found.',
  },
  {
    id: 'sony-playstation-5',
    part: 'console-game',
    make: 'Sony',
    model: 'PlayStation 5 (2020, disc)',
    size: [104, 390, 260],
    mass: 4.5,
    price: 499.99,
    params: { peak: 350 },
    source: 'https://mp1st.com/news/ps5-weight-dimensions-and-box-art-revealed',
    checked: '2026-11-30',
    notes: 'Size excludes the base. 350 W is the rating; Sony measures about 197 W in a game. Price is the launch price — the model is discontinued.',
  },
  {
    id: 'sony-playstation-5-slim',
    part: 'console-game',
    make: 'Sony',
    model: 'PlayStation 5 (2023, slim, disc)',
    size: [96, 358, 216],
    mass: 3.2,
    price: 649.99,
    params: { peak: 217 },
    source: 'https://blog.playstation.com/2023/10/10/new-look-for-ps5-console-this-holiday-season/',
    checked: '2026-11-30',
    notes: 'Size and weight from Sony. 217 W is the draw Sony measures in a game; the supply rating was not found.',
  },
  {
    id: 'sony-playstation-5-pro',
    part: 'console-game',
    make: 'Sony',
    model: 'PlayStation 5 Pro',
    size: [89, 388, 216],
    mass: 3.1,
    price: 899.99,
    params: { peak: 390 },
    source: 'https://news.instant-gaming.com/en/articles/9112-here-are-the-official-technical-specs-of-the-ps5-pro',
    checked: '2026-11-30',
    notes: 'Figures from the console manual as quoted by a news site; Sony has no page stating the size. 390 W is the rating, about 215 W in a game.',
  },
  {
    id: 'cosori-pro-le-5qt',
    part: 'appliance-kitchen',
    make: 'Cosori',
    model: 'Pro LE 5-Quart (CAF-L501)',
    size: [272, 303, 275],
    mass: 4.54,
    price: 110,
    params: { kind: 'air-fryer', watts: 1500 },
    source: 'https://cosori.com/cdn/shop/files/Pro_LE_manual.pdf',
    checked: '2026-11-30',
    notes: 'The manual gives 272 × 275 × 303 mm without saying which is which; the tallest is taken as the height. It asks for 130 mm clear behind and above. 120 V.',
  },
  {
    id: 'philips-airfryer-3000-l-hd9252',
    part: 'appliance-kitchen',
    make: 'Philips',
    model: '3000 Series Airfryer L (HD9252)',
    size: [264, 295, 360],
    mass: 4.55,
    params: { kind: 'air-fryer', watts: 1400 },
    source: 'https://www.documents.philips.com/assets/20220103/a13880b384f14143adbbae1200358c06.pdf',
    checked: '2026-11-30',
    notes: 'Depth includes the handle. The cord is 0.8 m, so it needs a socket close by.',
  },
]

registerProducts(HOME)
