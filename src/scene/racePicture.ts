import * as THREE from 'three'
import { BENDS, PACE } from '@/sim/lap'

/**
 * The view from the car, for the screens of a driving rig.
 *
 * Drawn by the screen's own material, one ray per pixel against a road made of
 * the same curve the platform follows. Each screen knows how far round it is
 * turned, so three of them make one view with no seam in it.
 */

/** Seconds into the lap. One clock, so every screen and the platform agree. */
export const lapClock = { value: 2.2 }

const f = (n: number): string => n.toFixed(5)
const CENTRE = BENDS.map(([a, l, p]) => `${f(a)}*sin(s/${f(l)}+${f(p)})`).join('+')
const SLOPE = BENDS.map(([a, l, p]) => `${f(a / l)}*cos(s/${f(l)}+${f(p)})`).join('+')

const vertexShader = /* glsl */ `
  varying vec2 vAt;
  void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`

const fragmentShader = /* glsl */ `
  uniform float uTime; uniform float uFold; uniform float uTall;
  varying vec2 vAt;
  float centre(float s) { return ${CENTRE}; }
  float slope(float s) { return ${SLOPE}; }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  /* Height of whatever stands at d metres from the centre line: barrier, then trees. */
  float stands(float d, float s) {
    float a = abs(d);
    if (a < 12.0) return 0.0;
    if (a < 12.5) return 1.15;
    if (a < 27.0) return 0.0;
    return 5.0 + 7.0 * noise(vec2(s * 0.16, sign(d) * 3.0)) + 3.0 * noise(vec2(s * 0.7, d * 0.2));
  }
  vec3 sky(vec3 r) {
    float e = r.y;
    vec3 c = mix(vec3(0.98, 0.83, 0.66), vec3(0.30, 0.52, 0.80), smoothstep(0.0, 0.34, e));
    float az = atan(r.x, r.z);
    float cloud = noise(vec2(az * 4.0, e * 22.0)) * 0.6 + noise(vec2(az * 11.0, e * 50.0)) * 0.4;
    c = mix(c, vec3(1.0, 0.95, 0.9), smoothstep(0.52, 0.85, cloud) * 0.55 * smoothstep(0.02, 0.12, e));
    float hill = 0.05 + 0.045 * noise(vec2(az * 3.0, 1.0)) + 0.012 * noise(vec2(az * 17.0, 4.0));
    return mix(c, vec3(0.42, 0.50, 0.56), step(e, hill) * 0.85);
  }
  void main() {
    /* Where this pixel is in front of the driver, in screen widths. */
    vec2 p = vAt - 0.5;
    vec3 ray = vec3(p.x, p.y * uTall + 0.02, 1.2);
    if (abs(uFold) > 0.01) {
      float side = sign(uFold), in_ = 0.5 + side * p.x, a = abs(uFold);
      ray.x = side * (0.5 + in_ * cos(a)); ray.z = 1.2 - in_ * sin(a);
    }
    ray = normalize(ray);
    float s0 = uTime * ${f(PACE)};
    float h = atan(slope(s0));
    vec3 r = vec3(ray.x * cos(h) + ray.z * sin(h), ray.y, ray.z * cos(h) - ray.x * sin(h));
    vec3 eye = vec3(centre(s0), 1.12, s0);

    vec3 col = sky(r);
    float t = 1.5, far = 420.0; bool hit = false;
    vec3 q = eye;
    for (int i = 0; i < 90; i++) {
      q = eye + r * t;
      float d = (q.x - centre(q.z)) / sqrt(1.0 + slope(q.z) * slope(q.z));
      if (q.y < stands(d, q.z)) { hit = true; break; }
      if (t > far || q.y > 16.0) break;
      t *= 1.0 + 0.022 + 0.00006 * t; t += 0.10;
    }
    if (hit) {
      /* On the flat, take the exact point so the lines stay sharp. */
      float tg = r.y < 0.0 ? -eye.y / r.y : 1e5;
      bool ground = abs(tg - t) < 0.14 * t + 0.3;
      if (ground) q = eye + r * tg;
      float d = (q.x - centre(q.z)) / sqrt(1.0 + slope(q.z) * slope(q.z));
      float a = abs(d), soft = clamp(t * 0.004, 0.01, 0.4);
      float grain = noise(q.xz * 3.0);
      if (ground && a < 12.0) {
        vec3 tar = vec3(0.205, 0.21, 0.225) * (0.86 + 0.2 * noise(q.xz * vec2(2.0, 0.25)));
        tar *= 1.0 - 0.28 * exp(-pow((a - 1.4) * 1.1, 2.0));
        vec3 kerb = mix(vec3(0.82, 0.08, 0.07), vec3(0.93), step(0.5, fract(q.z / 4.0)));
        vec3 grass = mix(vec3(0.20, 0.36, 0.11), vec3(0.28, 0.46, 0.15), step(0.5, fract(q.z / 24.0))) * (0.8 + 0.35 * grain);
        col = mix(tar, vec3(0.93), smoothstep(5.55 - soft, 5.55, a) * (1.0 - smoothstep(5.8, 5.8 + soft, a)));
        col = mix(col, kerb, smoothstep(5.9 - soft, 5.9, a));
        col = mix(col, grass, smoothstep(7.1 - soft, 7.1, a));
      } else if (a < 13.0) {
        float band = step(0.5, fract(q.z / 9.0));
        col = mix(vec3(0.78, 0.80, 0.83), mix(vec3(0.75, 0.10, 0.10), vec3(0.12, 0.22, 0.48), band), step(0.55, q.y));
        col *= 0.75 + 0.25 * smoothstep(0.0, 1.0, q.y);
      } else if (ground && a < 27.0) {
        col = vec3(0.24, 0.39, 0.14) * (0.75 + 0.4 * grain);
      } else {
        col = mix(vec3(0.05, 0.12, 0.06), vec3(0.20, 0.32, 0.12), noise(vec2(q.z * 0.9 + d, q.y * 1.3)) * smoothstep(0.0, 9.0, q.y));
      }
      col = mix(col, vec3(0.86, 0.80, 0.74), 1.0 - exp(-t * 0.0034));
    }
    /* The bonnet, low in the middle. */
    float az = atan(ray.x, ray.z);
    float lip = -0.235 + 0.02 * cos(az * 5.0) - 0.16 * az * az;
    if (ray.y < lip && abs(az) < 0.62) {
      float shine = smoothstep(-0.02, 0.0, ray.y - lip) * 0.6 + 0.25 * smoothstep(0.10, 0.0, abs(abs(az) - 0.2));
      col = mix(vec3(0.50, 0.04, 0.05), vec3(1.0, 0.62, 0.52), shine * 0.7);
    }
    /* Rev lights across the top of the middle screen. */
    if (abs(uFold) < 0.01) {
      vec2 g = vec2((vAt.x - 0.5) * 34.0, (vAt.y - 0.045) * 34.0 * uTall);
      float n = floor(g.x) + 8.0;
      if (n >= 0.0 && n < 16.0 && length(vec2(fract(g.x) - 0.5, g.y)) < 0.3) {
        float rev = fract(uTime * 0.42) * 17.0;
        vec3 lamp = n < 6.0 ? vec3(0.1, 0.95, 0.3) : n < 11.0 ? vec3(1.0, 0.75, 0.1) : vec3(1.0, 0.15, 0.15);
        col = n < rev ? lamp : vec3(0.06);
      }
    }
    gl_FragColor = vec4(pow(col, vec3(2.2)), 1.0);
    #include <colorspace_fragment>
  }
`

/** A screen's picture. `fold` is how far round the screen is turned, degrees, right positive. */
export function raceMaterial(size: [number, number], fold: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { uTime: lapClock, uFold: { value: (fold * Math.PI) / 180 }, uTall: { value: size[1] / size[0] } },
    toneMapped: false,
  })
}
