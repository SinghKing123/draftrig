import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { bake } from './modelCache'

describe('baking a compressed model', () => {
  it('keeps the shape when the real size is past what the stored integers hold', () => {
    const geo = new THREE.BufferGeometry()
    /* Corners of a unit cube, as the files store them: -32767..32767 for -1..1. */
    const q = new Int16Array([-32767, -32767, -32767, 32767, -32767, 0, 0, 32767, 32767])
    geo.setAttribute('position', new THREE.BufferAttribute(q, 3, true))
    const out = bake(geo, new THREE.Matrix4().makeScale(60, 60, 60)).getAttribute('position')
    expect([out.getX(0), out.getX(1), out.getY(2), out.getZ(1)]).toEqual([-60, 60, 60, 0])
  })
})
