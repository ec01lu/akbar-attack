import * as THREE from 'three';
import { Surface } from '../core/collision';
import { spriteTexture } from '../core/textures';
import { rand, clamp01 } from '../core/utils';

interface Particle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  drag: number;
  /** Size gained per second of age (smoke billows). */
  grow: number;
}

const PARTICLE_VERT = /* glsl */ `
attribute float aLife;
attribute float aSize;
attribute vec3 aColor;
varying float vLife;
varying vec3 vColor;
void main() {
  vLife = aLife;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * (420.0 / max(0.001, -mv.z));
}
`;

const PARTICLE_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying float vLife;
varying vec3 vColor;
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  float a = t.a * clamp(vLife, 0.0, 1.0);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * t.rgb, a);
}
`;

class ParticleSystem {
  points: THREE.Points;
  private parts: Particle[] = [];
  private geo: THREE.BufferGeometry;
  private posAttr: THREE.BufferAttribute;
  private colAttr: THREE.BufferAttribute;
  private lifeAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private max: number;
  private additive: boolean;

  constructor(scene: THREE.Scene, max = 900, blending: THREE.Blending = THREE.AdditiveBlending) {
    this.max = max;
    this.additive = blending === THREE.AdditiveBlending;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(max * 3);
    const col = new Float32Array(max * 3);
    const life = new Float32Array(max);
    const size = new Float32Array(max);
    for (let i = 0; i < max; i++) pos[i * 3 + 1] = -1000;
    this.posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
    this.lifeAttr = new THREE.BufferAttribute(life, 1).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('aColor', this.colAttr);
    geo.setAttribute('aLife', this.lifeAttr);
    geo.setAttribute('aSize', this.sizeAttr);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: spriteTexture('glow') } },
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending,
    });
    this.geo = geo;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  spawn(pos: THREE.Vector3, vel: THREE.Vector3, color: THREE.Color, size: number, life: number, gravity = 9, drag = 1.5, grow = 0) {
    if (this.parts.length >= this.max) this.parts.shift();
    this.parts.push({
      pos: pos.clone(),
      vel: vel.clone(),
      life,
      maxLife: life,
      size,
      gravity,
      drag,
      grow,
      colorR: color.r,
      colorG: color.g,
      colorB: color.b,
    });
  }

  get active() {
    return this.parts.length;
  }

  update(dt: number) {
    const pos = this.posAttr.array as Float32Array;
    const col = this.colAttr.array as Float32Array;
    const life = this.lifeAttr.array as Float32Array;
    const size = this.sizeAttr.array as Float32Array;
    let i = 0;
    for (let p = this.parts.length - 1; p >= 0; p--) {
      const part = this.parts[p];
      part.life -= dt;
      if (part.life <= 0) {
        this.parts.splice(p, 1);
        continue;
      }
      part.vel.y -= part.gravity * dt;
      part.vel.multiplyScalar(Math.max(0, 1 - part.drag * dt));
      part.pos.addScaledVector(part.vel, dt);
      pos[i * 3] = part.pos.x;
      pos[i * 3 + 1] = part.pos.y;
      pos[i * 3 + 2] = part.pos.z;
      const a = clamp01(part.life / part.maxLife);
      // Additive glows fade by darkening; normal-blended smoke fades by alpha.
      const cm = this.additive ? a : 1;
      col[i * 3] = part.colorR * cm;
      col[i * 3 + 1] = part.colorG * cm;
      col[i * 3 + 2] = part.colorB * cm;
      life[i] = a;
      size[i] = part.size + part.grow * (part.maxLife - part.life);
      i++;
    }
    for (let k = this.parts.length; k < this.max; k++) {
      life[k] = 0;
      pos[k * 3 + 1] = -1000;
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.lifeAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
  }
}

// Extend particle with colour (kept out of the interface above for brevity).
interface Particle {
  colorR: number;
  colorG: number;
  colorB: number;
}

const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const _smokeCol = new THREE.Color();

export interface Tracer {
  mesh: THREE.Mesh;
  active: boolean;
  life: number;
  fade: number;
}

/** Blast pool: at most this many bomb explosions animate at once. */
const MAX_BLASTS = 3;
const MAX_DEBRIS = 36;
const MAX_SCORCH = 6;
const BLAST_TIME = 1.5;

interface Blast {
  active: boolean;
  age: number;
  power: number;
  emit: number;
  origin: THREE.Vector3;
  ground: THREE.Vector3;
  fire: THREE.Mesh;
  core: THREE.Mesh;
  ring: THREE.Mesh;
  flash: THREE.Sprite;
  light: THREE.PointLight;
}

const _fireA = new THREE.Color(1.0, 0.96, 0.75);
const _fireB = new THREE.Color(1.0, 0.45, 0.08);
const _fireC = new THREE.Color(0.28, 0.07, 0.02);

export class Effects {
  private particles: ParticleSystem;
  private smokeSys: ParticleSystem;
  private blasts: Blast[] = [];
  private scorch: { mesh: THREE.Mesh; life: number }[] = [];
  private debrisMesh!: THREE.InstancedMesh;
  private debrisData: { px: number; py: number; pz: number; vx: number; vy: number; vz: number; rx: number; ry: number; sx: number; sy: number; life: number; size: number; bounced: boolean }[] = [];
  private debrisLive = 0;
  private _m = new THREE.Matrix4();
  private _qq = new THREE.Quaternion();
  private _e = new THREE.Euler();
  private _s = new THREE.Vector3();
  private _p = new THREE.Vector3();
  /** Terrain height lookup, supplied by the game so debris can land. */
  groundY: (x: number, z: number) => number = () => -1000;
  private decals: { mesh: THREE.Mesh; life: number }[] = [];
  private decalPool: THREE.Mesh[] = [];
  private tracerPool: Tracer[] = [];
  private lights: { light: THREE.PointLight; life: number; base: number }[] = [];
  private flashSprites: { sprite: THREE.Sprite; life: number; max: number }[] = [];
  private dust: THREE.Points;
  private dustPos: THREE.BufferAttribute;
  private dustData: { x: number; y: number; z: number; spd: number; phase: number }[] = [];
  private time = 0;

  constructor(private scene: THREE.Scene, private getFocus: () => THREE.Vector3) {
    this.particles = new ParticleSystem(scene, 1000);
    this.smokeSys = new ParticleSystem(scene, 320, THREE.NormalBlending);
    this.buildBlastPools(scene);

    const holeTex = spriteTexture('hole');
    const bloodTex = spriteTexture('blood');
    for (let i = 0; i < 70; i++) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: holeTex,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          color: 0xffffff,
          opacity: 0.9,
        })
      );
      m.visible = false;
      m.renderOrder = 3;
      scene.add(m);
      this.decalPool.push(m);
    }
    this.bloodTex = bloodTex;

    for (let i = 0; i < 28; i++) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({
          color: 0xffe2b0,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      );
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.tracerPool.push({ mesh, active: false, life: 0, fade: 1 });
    }

    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffbb77, 0, 22, 2);
      scene.add(light);
      this.lights.push({ light, life: 0, base: 0 });
    }
    const flashTex = spriteTexture('muzzle');
    for (let i = 0; i < 6; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: flashTex,
          color: 0xffd49a,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
          toneMapped: false,
        })
      );
      sprite.visible = false;
      scene.add(sprite);
      this.flashSprites.push({ sprite, life: 0, max: 0.05 });
    }

    // Ambient dust motes around the player.
    const dustCount = 420;
    const positions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 26;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = Math.random() * 8 + 0.2;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      this.dustData.push({ x, y, z, spd: 0.15 + Math.random() * 0.5, phase: Math.random() * 10 });
    }
    const dg = new THREE.BufferGeometry();
    this.dustPos = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
    dg.setAttribute('position', this.dustPos);
    dg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const dustMat = new THREE.PointsMaterial({
      size: 0.035,
      map: spriteTexture('glow'),
      color: 0xffe8c8,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.dust = new THREE.Points(dg, dustMat);
    this.dust.frustumCulled = false;
    scene.add(this.dust);
  }

  private bloodTex: THREE.Texture;

  acquireTracer(): Tracer {
    let t = this.tracerPool.find((t) => !t.active);
    if (!t) {
      t = this.tracerPool[0];
    }
    t.active = true;
    t.mesh.visible = true;
    t.life = 0.9;
    t.fade = 1;
    return t;
  }

  updateTracer(t: Tracer, pos: THREE.Vector3, dir: THREE.Vector3, len = 7, width = 0.02) {
    if (!t.active) return;
    _q.setFromUnitVectors(Z, dir);
    t.mesh.position.copy(pos).addScaledVector(dir, -len * 0.5);
    t.mesh.quaternion.copy(_q);
    t.mesh.scale.set(width, width, len);
    (t.mesh.material as THREE.MeshBasicMaterial).opacity = 0.75;
  }

  releaseTracer(t: Tracer) {
    t.active = false;
    t.mesh.visible = false;
  }

  muzzleFlashWorld(pos: THREE.Vector3, scale = 0.4, enemy = false) {
    const s = this.flashSprites.find((f) => f.life <= 0) ?? this.flashSprites[0];
    s.sprite.visible = true;
    s.sprite.position.copy(pos);
    s.sprite.scale.setScalar(scale);
    s.sprite.material.rotation = Math.random() * Math.PI * 2;
    s.life = 0.055;
    s.max = 0.055;
    const l = this.lights.find((l) => l.life <= 0) ?? this.lights[0];
    l.light.position.copy(pos);
    l.light.color.setHex(enemy ? 0xffaa66 : 0xffcc88);
    l.life = 0.06;
    l.base = enemy ? 9 : 16;
    l.light.intensity = l.base;
  }

  impact(point: THREE.Vector3, normal: THREE.Vector3, mat: Surface) {
    const color = new THREE.Color();
    let n = 7;
    let size = 0.16;
    let speed = 3.2;
    if (mat === 'metal') {
      color.setRGB(1.0, 0.78, 0.42);
      n = 9;
      speed = 4.5;
      size = 0.09;
    } else if (mat === 'concrete' || mat === 'stone') {
      color.setRGB(0.9, 0.85, 0.76);
      n = 8;
      size = 0.12;
    } else if (mat === 'wood') {
      color.setRGB(0.75, 0.55, 0.33);
      n = 6;
      size = 0.1;
    } else {
      color.setRGB(0.82, 0.7, 0.52);
      n = 8;
      size = 0.2;
    }
    for (let i = 0; i < n; i++) {
      _dir.copy(normal).multiplyScalar(0.7).add(_v.randomDirection()).normalize();
      this.particles.spawn(
        point, _dir.clone().multiplyScalar(speed * (0.35 + Math.random())),
        color, size * (0.6 + Math.random() * 0.9),
        0.25 + Math.random() * 0.5,
        mat === 'metal' ? 6 : 7,
        2.2
      );
    }
    // Dust puff.
    for (let i = 0; i < 4; i++) {
      _dir.copy(normal).multiplyScalar(0.3).add(_v.randomDirection().multiplyScalar(0.6));
      this.particles.spawn(point, _dir.clone().multiplyScalar(0.6), new THREE.Color(0.72, 0.64, 0.5), 0.35 + Math.random() * 0.3, 0.7 + Math.random() * 0.6, 0.4, 1.2);
    }
    this.addDecal(point, normal, 'hole', 0.11 + Math.random() * 0.06);
  }

  bloodBurst(point: THREE.Vector3, dir: THREE.Vector3) {
    const c = new THREE.Color(0.55, 0.06, 0.05);
    for (let i = 0; i < 10; i++) {
      _dir.copy(dir).multiplyScalar(0.4).add(_v.randomDirection().multiplyScalar(1.4)).normalize();
      this.particles.spawn(
        point, _dir.clone().multiplyScalar(1 + Math.random() * 2.6), c,
        0.1 + Math.random() * 0.12, 0.3 + Math.random() * 0.4, 8, 1.4
      );
    }
  }

  /** Big, wet headshot burst: spray, dark chunks and a hanging mist. */
  headshot(point: THREE.Vector3, dir: THREE.Vector3) {
    const spray = new THREE.Color(0.62, 0.03, 0.02);
    const dark = new THREE.Color(0.3, 0.01, 0.01);
    for (let i = 0; i < 26; i++) {
      _dir.copy(dir).multiplyScalar(0.7).add(_v.randomDirection().multiplyScalar(2.2)).normalize();
      this.particles.spawn(
        point, _dir.clone().multiplyScalar(2 + Math.random() * 5), spray,
        0.09 + Math.random() * 0.16, 0.35 + Math.random() * 0.6, 8.5, 1.3
      );
    }
    for (let i = 0; i < 10; i++) {
      _dir.copy(dir).multiplyScalar(0.3).add(_v.randomDirection().multiplyScalar(1.6)).normalize();
      this.particles.spawn(
        point, _dir.clone().multiplyScalar(1.2 + Math.random() * 2.4), dark,
        0.18 + Math.random() * 0.22, 0.5 + Math.random() * 0.5, 10, 1.0
      );
    }
    for (let i = 0; i < 7; i++) {
      _dir.copy(dir).multiplyScalar(0.2).add(_v.randomDirection().multiplyScalar(0.8)).normalize();
      this.particles.spawn(
        point, _dir.clone().multiplyScalar(0.4 + Math.random()), spray,
        0.45 + Math.random() * 0.5, 0.7 + Math.random() * 0.7, 0.25, 2.2
      );
    }
  }

  debris(point: THREE.Vector3, dir: THREE.Vector3, count = 4) {
    const c = new THREE.Color(0.6, 0.52, 0.4);
    for (let i = 0; i < count; i++) {
      _dir.copy(dir).add(_v.randomDirection().multiplyScalar(1.2)).normalize();
      this.particles.spawn(point, _dir.clone().multiplyScalar(1.5 + Math.random() * 2), c, 0.12, 0.5, 9, 0.8);
    }
  }

  smoke(point: THREE.Vector3, radius = 0.6) {
    const c = new THREE.Color(0.35, 0.33, 0.3);
    for (let i = 0; i < 5; i++) {
      this.particles.spawn(
        point.clone().add(_v.randomDirection().multiplyScalar(radius)),
        new THREE.Vector3(rand(-0.2, 0.2), rand(0.5, 1.2), rand(-0.2, 0.2)),
        c, 0.8, 1.5, -0.2, 0.4
      );
    }
  }

  addDecal(point: THREE.Vector3, normal: THREE.Vector3, kind: 'hole' | 'blood', size: number) {
    let mesh = this.decalPool.find((m) => !m.visible);
    if (!mesh) mesh = this.decalPool[0];
    mesh.visible = true;
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.map = kind === 'blood' ? this.bloodTex : spriteTexture('hole');
    mat.color.setHex(kind === 'blood' ? 0x8a1410 : 0xffffff);
    mat.opacity = kind === 'blood' ? 0.85 : 0.95;
    mesh.position.copy(point).addScaledVector(normal, 0.012);
    _q.setFromUnitVectors(Z, normal);
    mesh.quaternion.copy(_q);
    mesh.rotateZ(Math.random() * Math.PI * 2);
    mesh.scale.setScalar(size * (0.8 + Math.random() * 0.4));
    // Pull decals out of the list when they are reused.
    this.decals.push({ mesh, life: 30 });
  }

  /** One-time pools for the bomb blast: nothing here is allocated per kill. */
  private buildBlastPools(scene: THREE.Scene) {
    const sphere = new THREE.IcosahedronGeometry(1, 1);
    const ringGeo = new THREE.RingGeometry(0.9, 1, 40);
    const flashTex = spriteTexture('muzzle');
    for (let i = 0; i < MAX_BLASTS; i++) {
      const fire = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      const core = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ color: 0xfff6d8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color: 0xfff0c8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, opacity: 0 }));
      const light = new THREE.PointLight(0xffa24d, 0, 46, 2);
      for (const o of [fire, core, ring, flash]) {
        o.visible = false;
        o.frustumCulled = false;
        scene.add(o);
      }
      fire.renderOrder = 5;
      core.renderOrder = 6;
      ring.renderOrder = 4;
      flash.renderOrder = 7;
      scene.add(light);
      this.blasts.push({ active: false, age: 0, power: 1, emit: 0, origin: new THREE.Vector3(), ground: new THREE.Vector3(), fire, core, ring, flash, light });
    }
    const plane = new THREE.PlaneGeometry(1, 1);
    const glow = spriteTexture('glow');
    for (let i = 0; i < MAX_SCORCH; i++) {
      const mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: glow, color: 0x1c120a, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
      mesh.visible = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.scorch.push({ mesh, life: 0 });
    }
    const chunk = new THREE.BoxGeometry(1, 0.7, 0.9);
    this.debrisMesh = new THREE.InstancedMesh(chunk, new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX_DEBRIS);
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debrisMesh.frustumCulled = false;
    this._m.makeScale(0, 0, 0);
    const tones = [0x6b5a42, 0x4a3f33, 0x2a2420, 0x8a7550];
    const c = new THREE.Color();
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debrisMesh.setMatrixAt(i, this._m);
      this.debrisMesh.setColorAt(i, c.setHex(tones[i % tones.length]));
      this.debrisData.push({ px: 0, py: -1000, pz: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, sx: 0, sy: 0, life: 0, size: 0, bounced: false });
    }
    this.debrisMesh.visible = false;
    scene.add(this.debrisMesh);
  }

  /**
   * Real bomb blast for the secret AK kill: flash, fireball, ground shockwave,
   * smoke column, sparks, flying debris and a fading scorch. At most MAX_BLASTS
   * animate at once and the particle count scales down when they overlap.
   * `ground` is the point on the floor under the blast, `normal` its up vector.
   */
  explosion(point: THREE.Vector3, ground?: THREE.Vector3, normal?: THREE.Vector3, power = 1) {
    const busy = this.blasts.filter((b) => b.active);
    let b = this.blasts.find((x) => !x.active);
    if (!b) b = busy.reduce((a, c) => (c.age > a.age ? c : a));
    const detail = busy.length >= 2 ? 0.5 : busy.length >= 1 ? 0.75 : 1;
    b.active = true;
    b.age = 0;
    b.emit = 0;
    b.power = power;
    b.origin.copy(point);
    b.ground.copy(ground ?? _v.copy(point).setY(point.y - 1.05));
    for (const o of [b.fire, b.core, b.ring, b.flash]) o.visible = true;
    b.ring.position.copy(b.ground).setY(b.ground.y + 0.08);
    b.ring.quaternion.setFromUnitVectors(Z, normal ?? UP);
    b.flash.position.copy(point);
    b.light.position.set(point.x, point.y + 0.6, point.z);
    b.light.intensity = 140 * power;

    // Sparks: fast embers that streak out and fall.
    const spark = new THREE.Color(1.0, 0.78, 0.35);
    const hot = new THREE.Color(1.0, 0.95, 0.7);
    for (let i = 0, n = Math.round(30 * detail); i < n; i++) {
      _dir.copy(_v.randomDirection());
      _dir.y = Math.abs(_dir.y) * 0.8 + 0.2;
      this.particles.spawn(point, _dir.clone().multiplyScalar(7 + Math.random() * 12), i % 4 ? spark : hot, 0.07 + Math.random() * 0.09, 0.5 + Math.random() * 0.7, 10, 0.5);
    }
    // Fire puffs: a boiling ball that outlives the flash.
    const fire = new THREE.Color(1.0, 0.5, 0.12);
    const ember = new THREE.Color(1.0, 0.8, 0.4);
    for (let i = 0, n = Math.round(22 * detail); i < n; i++) {
      _dir.copy(_v.randomDirection());
      _dir.y = Math.abs(_dir.y) * 0.8 + 0.2;
      this.particles.spawn(point, _dir.clone().multiplyScalar(1.5 + Math.random() * 4.5), i % 3 ? fire : ember, 0.9 + Math.random() * 0.9, 0.4 + Math.random() * 0.5, -1.2, 2.2, 1.6);
    }
    // Ground dust ring racing outward with the shockwave.
    const dust = new THREE.Color(0.62, 0.54, 0.42);
    for (let i = 0, n = Math.round(24 * detail); i < n; i++) {
      const a = (i / Math.max(1, n)) * Math.PI * 2 + Math.random() * 0.3;
      this.smokeSys.spawn(
        _p.set(b.ground.x, b.ground.y + 0.25, b.ground.z),
        _v.set(Math.cos(a) * (8 + Math.random() * 4), 0.5 + Math.random() * 0.8, Math.sin(a) * (8 + Math.random() * 4)).clone(),
        dust, 1.1 + Math.random() * 0.7, 0.8 + Math.random() * 0.5, -0.4, 2.6, 2.4
      );
    }
    // Initial smoke head; the rest of the column is emitted over time.
    const dark = new THREE.Color(0.17, 0.15, 0.14);
    for (let i = 0, n = Math.round(12 * detail); i < n; i++) {
      _v.randomDirection().multiplyScalar(0.9);
      this.smokeSys.spawn(_p.copy(point).add(_v), new THREE.Vector3(_v.x * 1.2, 2 + Math.random() * 2.5, _v.z * 1.2), dark, 1.6 + Math.random() * 1.2, 2.4 + Math.random() * 1.2, -0.25, 0.7, 1.5);
    }
    // Debris chunks thrown outward, recycled oldest-first when the pool is full.
    for (let i = 0, n = Math.round(14 * detail); i < n; i++) this.spawnDebris(point);
    this.debrisMesh.visible = true;
    this.addScorch(b.ground, normal ?? UP, 3.4 * power);
  }

  private spawnDebris(at: THREE.Vector3) {
    let idx = this.debrisData.findIndex((d) => d.life <= 0);
    if (idx < 0) {
      idx = 0;
      for (let i = 1; i < this.debrisData.length; i++) if (this.debrisData[i].life < this.debrisData[idx].life) idx = i;
    }
    const d = this.debrisData[idx];
    const a = Math.random() * Math.PI * 2;
    const h = 3 + Math.random() * 7;
    d.px = at.x;
    d.py = at.y;
    d.pz = at.z;
    d.vx = Math.cos(a) * h;
    d.vz = Math.sin(a) * h;
    d.vy = 5 + Math.random() * 9;
    d.rx = Math.random() * 6;
    d.ry = Math.random() * 6;
    d.sx = (Math.random() - 0.5) * 16;
    d.sy = (Math.random() - 0.5) * 16;
    d.life = 2 + Math.random() * 1.6;
    d.size = 0.1 + Math.random() * 0.17;
    d.bounced = false;
    this.debrisLive++;
  }

  private addScorch(ground: THREE.Vector3, normal: THREE.Vector3, size: number) {
    let s = this.scorch.find((x) => x.life <= 0);
    if (!s) s = this.scorch.reduce((a, c) => (c.life < a.life ? c : a));
    s.life = 14;
    s.mesh.visible = true;
    s.mesh.position.copy(ground).addScaledVector(normal, 0.03);
    s.mesh.quaternion.setFromUnitVectors(Z, normal);
    s.mesh.rotateZ(Math.random() * Math.PI * 2);
    s.mesh.scale.setScalar(size);
    (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85;
  }

  private updateBlasts(dt: number) {
    for (const b of this.blasts) {
      if (!b.active) continue;
      b.age += dt;
      const t = b.age;
      const P = b.power;
      // Fireball: expands fast, cools white -> orange -> ember, rises a little.
      const ft = clamp01(t / 0.6);
      const fe = 1 - Math.pow(1 - ft, 3);
      const fm = b.fire.material as THREE.MeshBasicMaterial;
      b.fire.visible = ft < 1;
      b.fire.position.set(b.origin.x, b.origin.y + t * 1.6, b.origin.z);
      b.fire.scale.set(3.6 * P * fe + 0.2, 3.0 * P * fe + 0.2, 3.6 * P * fe + 0.2);
      fm.color.copy(_fireA).lerp(_fireB, clamp01(ft * 2)).lerp(_fireC, clamp01(ft * 2 - 1));
      fm.opacity = 0.95 * (1 - ft * ft);
      // White-hot core: a short, brilliant punch.
      const ct = clamp01(t / 0.22);
      b.core.visible = ct < 1;
      b.core.position.copy(b.origin);
      b.core.scale.setScalar(2.1 * P * (1 - Math.pow(1 - ct, 3)) + 0.1);
      (b.core.material as THREE.MeshBasicMaterial).opacity = 1 - ct;
      // Flash sprite: screen-filling for a moment when close.
      const lt = clamp01(t / 0.18);
      b.flash.visible = lt < 1;
      b.flash.scale.setScalar(11 * P * (0.5 + lt * 0.7));
      (b.flash.material as THREE.SpriteMaterial).opacity = 1 - lt;
      // Shockwave ring on the ground.
      const rt = clamp01(t / 0.75);
      b.ring.visible = rt < 1;
      b.ring.scale.setScalar(0.6 + 11 * P * (1 - Math.pow(1 - rt, 2.4)));
      (b.ring.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - rt);
      // Light: hard pop, then a long orange decay.
      const lv = clamp01(1 - t / 0.55);
      b.light.position.set(b.origin.x, b.origin.y + 0.6, b.origin.z);
      b.light.intensity = 140 * P * lv * lv;
      // Smoke column: a rising, widening stream for the first second.
      if (t < 1.25) {
        b.emit -= dt;
        while (b.emit <= 0) {
          b.emit += 0.055;
          const rise = 0.4 + t * 4.2;
          _p.set(b.origin.x + rand(-0.35, 0.35), b.ground.y + rise, b.origin.z + rand(-0.35, 0.35));
          _v.set(rand(-0.5, 0.5), 3.2 + Math.random() * 2.2, rand(-0.5, 0.5));
          const sh = 0.13 + Math.random() * 0.06;
          this.smokeSys.spawn(_p, _v.clone(), _smokeCol.setRGB(sh, sh * 0.93, sh * 0.86), 1.0 + Math.random() * 0.8, 2.6 + Math.random() * 1.3, -0.3, 0.65, 1.3);
        }
      }
      if (t >= BLAST_TIME) {
        b.active = false;
        b.light.intensity = 0;
        for (const o of [b.fire, b.core, b.ring, b.flash]) o.visible = false;
      }
    }
  }

  private updateDebris(dt: number) {
    if (this.debrisLive <= 0) return;
    let live = 0;
    for (let i = 0; i < this.debrisData.length; i++) {
      const d = this.debrisData[i];
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) {
        this._m.makeScale(0, 0, 0);
        this.debrisMesh.setMatrixAt(i, this._m);
        continue;
      }
      live++;
      d.vy -= 18 * dt;
      d.px += d.vx * dt;
      d.py += d.vy * dt;
      d.pz += d.vz * dt;
      d.rx += d.sx * dt;
      d.ry += d.sy * dt;
      const g = this.groundY(d.px, d.pz) + d.size * 0.4;
      if (d.py < g) {
        d.py = g;
        if (!d.bounced && d.vy < -2) {
          d.vy *= -0.32;
          d.vx *= 0.5;
          d.vz *= 0.5;
          d.bounced = true;
        } else {
          d.vy = 0;
          d.vx *= 0.8;
          d.vz *= 0.8;
          d.sx *= 0.8;
          d.sy *= 0.8;
        }
      }
      const shrink = clamp01(d.life / 0.5);
      this._e.set(d.rx, d.ry, 0);
      this._qq.setFromEuler(this._e);
      this._m.compose(this._p.set(d.px, d.py, d.pz), this._qq, this._s.setScalar(d.size * shrink));
      this.debrisMesh.setMatrixAt(i, this._m);
    }
    this.debrisLive = live;
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (live === 0) this.debrisMesh.visible = false;
  }

  /** Idle pool counts, used by the regression to prove effects are recycled. */
  debugCounts() {
    return {
      particles: this.particles.active + this.smokeSys.active,
      tracers: this.tracerPool.filter((t) => t.active).length,
      lights: this.lights.filter((l) => l.life > 0).length + this.blasts.filter((b) => b.active).length,
      flashes: this.flashSprites.filter((f) => f.life > 0).length + this.blasts.filter((b) => b.active && b.flash.visible).length,
      decals: this.decalPool.filter((d) => d.visible).length,
      blasts: this.blasts.filter((b) => b.active).length,
      blastLayers: {
        fire: this.blasts.some((b) => b.active && b.fire.visible),
        core: this.blasts.some((b) => b.active && b.core.visible),
        ring: this.blasts.some((b) => b.active && b.ring.visible),
        flash: this.blasts.some((b) => b.active && b.flash.visible),
        light: this.blasts.some((b) => b.active && b.light.intensity > 0),
        smoke: this.smokeSys.active,
        debris: this.debrisLive,
        scorch: this.scorch.filter((x) => x.life > 0).length,
      },
      maxBlasts: MAX_BLASTS,
    };
  }

  update(dt: number, focus: THREE.Vector3) {
    this.time += dt;
    this.particles.update(dt);
    this.smokeSys.update(dt);
    this.updateBlasts(dt);
    this.updateDebris(dt);
    for (const sc of this.scorch) {
      if (sc.life <= 0) continue;
      sc.life -= dt;
      if (sc.life <= 0) sc.mesh.visible = false;
      else (sc.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * clamp01(sc.life / 5);
    }

    for (const t of this.tracerPool) {
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.mesh.visible = false;
      }
    }
    for (const d of this.decals) {
      d.life -= dt;
      if (d.life <= 0) d.mesh.visible = false;
    }

    for (const l of this.lights) {
      if (l.life > 0) {
        l.life -= dt;
        l.light.intensity = Math.max(0, l.base * (l.life / 0.06));
        if (l.life <= 0) l.light.intensity = 0;
      }
    }
    for (const s of this.flashSprites) {
      if (s.life > 0) {
        s.life -= dt;
        s.sprite.scale.setScalar(s.sprite.scale.x * (1 + dt * 1.2));
        if (s.life <= 0) s.sprite.visible = false;
      }
    }

    // Dust drift around the camera.
    const arr = this.dustPos.array as Float32Array;
    for (let i = 0; i < this.dustData.length; i++) {
      const d = this.dustData[i];
      d.x += Math.sin(this.time * 0.3 + d.phase) * d.spd * dt;
      d.y += Math.sin(this.time * 0.7 + d.phase * 2) * 0.08 * dt;
      d.z += Math.cos(this.time * 0.24 + d.phase) * d.spd * dt;
      // Wrap into a 56m box around the player.
      let x = d.x - focus.x, y = d.y - focus.y, z = d.z - focus.z;
      const B = 28;
      if (x > B) { d.x -= B * 2; x -= B * 2; }
      if (x < -B) { d.x += B * 2; x += B * 2; }
      if (z > B) { d.z -= B * 2; z -= B * 2; }
      if (z < -B) { d.z += B * 2; z += B * 2; }
      if (y > 9) { d.y -= 9; y -= 9; }
      if (y < 0.2) { d.y += 9; y += 9; }
      arr[i * 3] = focus.x + x;
      arr[i * 3 + 1] = focus.y + y;
      arr[i * 3 + 2] = focus.z + z;
    }
    this.dustPos.needsUpdate = true;
  }
}
