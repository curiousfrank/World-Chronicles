// A batch of coloured blocks drawn in one go. Everything that moves (huts,
// people, soldiers) is built from these each frame. Drawing only.

import * as THREE from 'three';

const colorCache = new Map<string, [number, number, number]>();
export function rgb(hex: string): [number, number, number] {
  let c = colorCache.get(hex);
  if (!c) {
    const col = new THREE.Color(hex);
    c = [col.r, col.g, col.b];
    colorCache.set(hex, c);
  }
  return c;
}

export class CubeBatch {
  readonly mesh: THREE.InstancedMesh;
  private m: Float32Array;
  private c: Float32Array;
  count = 0;
  /** When set, every block added is blended toward this colour (hit flashes). */
  tint: [number, number, number] | null = null;
  tintAmount = 0;

  constructor(readonly capacity: number, material: THREE.Material) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.mesh = new THREE.InstancedMesh(geo, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.m = this.mesh.instanceMatrix.array as Float32Array;
    this.c = this.mesh.instanceColor.array as Float32Array;
  }

  begin(): void {
    this.count = 0;
  }

  /** A plain box: centre (x, y, z), size (sx, sy, sz), turned by yaw around the up axis. */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: [number, number, number], yaw = 0): void {
    this.part(x, y, z, yaw, 1, 0, 0, 0, 0, 0, 0, 0, sx, sy, sz, color);
  }

  /**
   * One part of a figure. The figure stands at (px, py, pz), faces yaw, and is
   * scaled by s. The part's centre is (cx, cy, cz) in the figure's own space,
   * swung by angle a around a sideways axis through pivot (0, pivY, pivZ).
   */
  part(
    px: number, py: number, pz: number, yaw: number, s: number,
    cx: number, cy: number, cz: number, a: number, pivY: number, pivZ: number, _unused: number,
    sx: number, sy: number, sz: number, color: [number, number, number],
  ): void {
    if (this.count >= this.capacity) return;
    const ca = Math.cos(a), sa = Math.sin(a);
    const ct = Math.cos(yaw), st = Math.sin(yaw);
    // Swing the centre around the pivot (rotation about the local x axis).
    const ry = cy - pivY, rz = cz - pivZ;
    const lcy = pivY + ry * ca - rz * sa;
    const lcz = pivZ + ry * sa + rz * ca;
    const lcx = cx;
    // Combined rotation R = Ry(yaw) * Rx(a), columns scaled by size and s.
    const i = this.count * 16;
    const m = this.m;
    m[i] = ct * sx * s; m[i + 1] = 0; m[i + 2] = -st * sx * s; m[i + 3] = 0;
    m[i + 4] = st * sa * sy * s; m[i + 5] = ca * sy * s; m[i + 6] = ct * sa * sy * s; m[i + 7] = 0;
    m[i + 8] = st * ca * sz * s; m[i + 9] = -sa * sz * s; m[i + 10] = ct * ca * sz * s; m[i + 11] = 0;
    m[i + 12] = px + s * (ct * lcx + st * lcz);
    m[i + 13] = py + s * lcy;
    m[i + 14] = pz + s * (-st * lcx + ct * lcz);
    m[i + 15] = 1;
    const j = this.count * 3;
    const t = this.tint;
    if (t) {
      const a = this.tintAmount;
      this.c[j] = color[0] + (t[0] - color[0]) * a;
      this.c[j + 1] = color[1] + (t[1] - color[1]) * a;
      this.c[j + 2] = color[2] + (t[2] - color[2]) * a;
    } else {
      this.c[j] = color[0];
      this.c[j + 1] = color[1];
      this.c[j + 2] = color[2];
    }
    this.count++;
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.count * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.clearUpdateRanges();
    this.mesh.instanceColor!.addUpdateRange(0, this.count * 3);
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
