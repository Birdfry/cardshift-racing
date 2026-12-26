// Car body factories for CardShift Racing.
//
// Free mode has no generated models, so every car is built from Three
// primitives, grouped and reused. Each car returns a THREE.Group whose origin
// sits at road level under the car's centre, facing +Z (forward), with the
// wheels exposed as `group.userData.wheels` so the race can spin them.
//
// A factory caches materials for one scene only: when that scene is disposed
// the manager calls dispose() on every material, so a later scene builds its
// own fresh factory instead of reusing disposed GPU resources.

import * as THREE from 'three';

export function createCarFactory() {
  const materials = new Map();

  function mat(color, { metalness = 0.35, roughness = 0.4, emissive = 0x000000, emissiveIntensity = 0 } = {}) {
    const key = `${color}-${metalness}-${roughness}-${emissive}-${emissiveIntensity}`;
    if (!materials.has(key)) {
      materials.set(key, new THREE.MeshStandardMaterial({
        color, metalness, roughness,
        emissive, emissiveIntensity
      }));
    }
    return materials.get(key);
  }

  function wheel(radius = 0.42, width = 0.3, rimColor = 0xffffff) {
    const group = new THREE.Group();
    // Steer about Y first, then roll about X, so a steered wheel still rolls
    // on the right axis.
    group.rotation.order = 'YXZ';

    const tyre = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, width, 14),
      mat(0x14161c, { metalness: 0.1, roughness: 0.85 })
    );
    // The cylinder's axis starts along Y; turn it to X so the axle points
    // sideways and the car rolls forward over the tread.
    tyre.rotation.z = Math.PI / 2;
    group.add(tyre);

    const rimMat = mat(rimColor, { metalness: 0.72, roughness: 0.24 });
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, width + 0.02, 10),
      rimMat
    );
    rim.rotation.z = Math.PI / 2;
    group.add(rim);

    const outerRingGeo = new THREE.TorusGeometry(radius * 0.41, radius * 0.045, 6, 14);
    const hubGeo = new THREE.CylinderGeometry(radius * 0.15, radius * 0.15, 0.055, 10);
    for (const side of [-1, 1]) {
      const faceX = side * (width * 0.5 + 0.012);
      const ring = new THREE.Mesh(outerRingGeo, rimMat);
      ring.rotation.y = Math.PI / 2;
      ring.position.x = faceX;
      group.add(ring);

      const hub = new THREE.Mesh(hubGeo, rimMat);
      hub.rotation.z = Math.PI / 2;
      hub.position.x = faceX;
      group.add(hub);
    }
    return group;
  }

  function addWheels(group, { x = 0.95, z = 1.35, radius = 0.42, rim = 0xffffff, y } = {}) {
    const wheels = [];
    const wy = y ?? radius;
    for (const [wx, wz] of [[-x, z], [x, z], [-x, -z], [x, -z]]) {
      const w = wheel(radius, 0.32, rim);
      w.position.set(wx, wy, wz);
      group.add(w);
      wheels.push(w);
    }
    group.userData.wheels = wheels;
  }

  // ------------------------------------------------------ Strawberry Cloud

  function buildStrawberryCar() {
    const group = new THREE.Group();
    const pink = mat(0xff4f8b, { metalness: 0.3, roughness: 0.35 });
    const cream = mat(0xfff1f6, { metalness: 0.2, roughness: 0.5 });
    const deep = mat(0xc22a63, { metalness: 0.3, roughness: 0.4 });
    const leaf = mat(0x2fae63, { roughness: 0.6 });

    const body = new THREE.Mesh(new THREE.SphereGeometry(1.05, 20, 14), pink);
    body.scale.set(1.0, 0.72, 1.55);
    body.position.y = 0.72;
    group.add(body);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.78, 16, 12), pink);
    nose.scale.set(0.86, 0.6, 1.15);
    nose.position.set(0, 0.66, 1.35);
    group.add(nose);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 2.6), cream);
    stripe.position.set(0, 1.18, 0.1);
    stripe.rotation.x = -0.06;
    group.add(stripe);

    const cabin = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), cream);
    cabin.scale.set(0.8, 0.66, 1.0);
    cabin.position.set(0, 1.22, -0.18);
    group.add(cabin);

    const seedGeo = new THREE.SphereGeometry(0.06, 8, 6);
    for (const [sx, sy, sz] of [
      [-0.62, 1.02, 0.9], [0.62, 1.02, 0.9], [-0.72, 0.9, 0.2], [0.72, 0.9, 0.2],
      [-0.5, 1.14, -0.7], [0.5, 1.14, -0.7]
    ]) {
      const seed = new THREE.Mesh(seedGeo, mat(0xffe6a8, { roughness: 0.4 }));
      seed.position.set(sx, sy, sz);
      group.add(seed);
    }

    const wingPost = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.12), deep);
    wingPost.position.set(-0.55, 1.32, -1.25);
    group.add(wingPost);
    const wingPost2 = wingPost.clone();
    wingPost2.position.x = 0.55;
    group.add(wingPost2);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.09, 0.55), leaf);
    wing.position.set(0, 1.5, -1.28);
    group.add(wing);
    const wingTipL = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 8), leaf);
    wingTipL.position.set(-1.0, 1.6, -1.28);
    wingTipL.rotation.z = 0.9;
    group.add(wingTipL);
    const wingTipR = wingTipL.clone();
    wingTipR.position.x = 1.0;
    wingTipR.rotation.z = -0.9;
    group.add(wingTipR);

    const lightGeo = new THREE.BoxGeometry(0.3, 0.12, 0.08);
    const lightMat = mat(0xff2222, { emissive: 0xff2222, emissiveIntensity: 2.2 });
    const lightL = new THREE.Mesh(lightGeo, lightMat);
    lightL.position.set(-0.5, 0.85, -1.62);
    group.add(lightL);
    const lightR = lightL.clone();
    lightR.position.x = 0.5;
    group.add(lightR);

    const headGeo = new THREE.SphereGeometry(0.11, 10, 8);
    const headMat = mat(0xfff6d8, { emissive: 0xfff2c8, emissiveIntensity: 2.4 });
    for (const hx of [-0.42, 0.42]) {
      const h = new THREE.Mesh(headGeo, headMat);
      h.position.set(hx, 0.78, 2.02);
      group.add(h);
    }

    addWheels(group, { x: 0.92, z: 1.15, radius: 0.44, rim: 0xfff1f6 });
    return group;
  }

  // ------------------------------------------------------------ Midnight Cat

  function buildMidnightCar() {
    const group = new THREE.Group();
    const body = mat(0x140a2e, { metalness: 0.65, roughness: 0.3 });
    const violet = mat(0x8b5cff, { emissive: 0x8b5cff, emissiveIntensity: 0.9, roughness: 0.4 });
    const magenta = mat(0xff4fd8, { emissive: 0xff4fd8, emissiveIntensity: 1.4 });
    const glass = mat(0x2b1b5e, { metalness: 0.5, roughness: 0.15 });

    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 3.9), body);
    hull.position.y = 0.52;
    group.add(hull);

    const noseTop = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.26, 1.1), body);
    noseTop.position.set(0, 0.82, 1.25);
    noseTop.rotation.x = -0.12;
    group.add(noseTop);

    const noseTip = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.72, 0.9, 4), body);
    noseTip.rotation.x = Math.PI / 2;
    noseTip.rotation.y = Math.PI / 4;
    noseTip.scale.set(1.0, 0.55, 1.0);
    noseTip.position.set(0, 0.66, 1.85);
    group.add(noseTip);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.4, 1.5), glass);
    cabin.position.set(0, 0.92, 0.15);
    group.add(cabin);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.55, 4), body);
      ear.position.set(side * 0.55, 1.32, -0.35);
      ear.rotation.y = Math.PI / 4;
      ear.rotation.z = side * -0.12;
      group.add(ear);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.32, 4), magenta);
      inner.position.set(side * 0.55, 1.28, -0.32);
      inner.rotation.y = Math.PI / 4;
      inner.rotation.z = side * -0.12;
      group.add(inner);
    }

    const trimGeo = new THREE.BoxGeometry(0.05, 0.06, 3.2);
    for (const side of [-1, 1]) {
      const trim = new THREE.Mesh(trimGeo, violet);
      trim.position.set(side * 0.87, 0.5, 0.1);
      group.add(trim);
    }

    const postGeo = new THREE.BoxGeometry(0.1, 0.34, 0.1);
    for (const px of [-0.6, 0.6]) {
      const post = new THREE.Mesh(postGeo, body);
      post.position.set(px, 0.94, -1.7);
      group.add(post);
    }
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.07, 0.45), body);
    spoiler.position.set(0, 1.12, -1.72);
    group.add(spoiler);
    const glowEdge = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.03, 0.06), magenta);
    glowEdge.position.set(0, 1.12, -1.94);
    group.add(glowEdge);

    const eyeGeo = new THREE.SphereGeometry(0.13, 10, 8);
    const eyeMat = mat(0xffc957, { emissive: 0xffb300, emissiveIntensity: 2.6 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.scale.set(1.25, 0.7, 0.6);
      eye.position.set(side * 0.42, 0.72, 1.98);
      eye.rotation.z = side * 0.5;
      group.add(eye);
    }

    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.05), magenta);
    tail.position.set(0, 0.62, -1.96);
    group.add(tail);

    addWheels(group, { x: 0.9, z: 1.25, radius: 0.42, rim: 0x8b5cff });
    return group;
  }

  // ------------------------------------------------------------ Ocean Melody

  function buildOceanCar() {
    const group = new THREE.Group();
    const teal = mat(0x19c8d8, { metalness: 0.45, roughness: 0.3 });
    const white = mat(0xeefcff, { metalness: 0.25, roughness: 0.4 });
    const aqua = mat(0x57e6ff, { emissive: 0x57e6ff, emissiveIntensity: 1.2 });
    const glass = mat(0x9ff0ff, { metalness: 0.4, roughness: 0.1 });

    const hull = new THREE.Mesh(new THREE.SphereGeometry(1.0, 20, 14), teal);
    hull.scale.set(0.92, 0.6, 1.8);
    hull.position.y = 0.62;
    group.add(hull);

    const bow = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.5, 12), teal);
    bow.rotation.x = Math.PI / 2;
    bow.scale.set(1.0, 0.55, 1.0);
    bow.position.set(0, 0.66, 2.15);
    group.add(bow);

    const stripe = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.06, 8, 24, Math.PI), white);
    stripe.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    stripe.scale.set(1.0, 1.0, 0.62);
    stripe.position.set(0, 0.66, -0.1);
    group.add(stripe);

    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), glass);
    canopy.scale.set(0.78, 0.7, 1.05);
    canopy.position.set(0, 1.06, -0.1);
    group.add(canopy);

    const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.4, 8);
    for (const px of [-0.55, 0.55]) {
      const post = new THREE.Mesh(postGeo, white);
      post.position.set(px, 1.0, -1.5);
      group.add(post);
    }
    const tailL = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), teal);
    tailL.scale.set(1.4, 0.16, 0.55);
    tailL.position.set(-0.62, 1.2, -1.62);
    tailL.rotation.z = 0.32;
    group.add(tailL);
    const tailR = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), teal);
    tailR.scale.set(1.4, 0.16, 0.55);
    tailR.position.set(0.62, 1.2, -1.62);
    tailR.rotation.z = -0.32;
    group.add(tailR);

    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.6, 4), white);
    fin.scale.set(0.25, 1, 1);
    fin.position.set(0, 1.32, -0.9);
    group.add(fin);

    const glow = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 2.6), aqua);
    glow.position.set(0, 0.24, 0);
    group.add(glow);

    const headGeo = new THREE.SphereGeometry(0.12, 10, 8);
    const headMat = mat(0xd8fbff, { emissive: 0x9ff0ff, emissiveIntensity: 2.4 });
    for (const hx of [-0.38, 0.38]) {
      const h = new THREE.Mesh(headGeo, headMat);
      h.position.set(hx, 0.76, 2.32);
      group.add(h);
    }

    addWheels(group, { x: 0.92, z: 1.2, radius: 0.44, rim: 0x57e6ff });
    return group;
  }

  // ------------------------------------------------------------ Sakura Dream

  function buildSakuraCar() {
    const group = new THREE.Group();
    const pearl = mat(0xfff3f8, { metalness: 0.35, roughness: 0.3 });
    const blossom = mat(0xff6fa5, { metalness: 0.35, roughness: 0.32 });
    const deep = mat(0xc7326d, { metalness: 0.4, roughness: 0.35 });
    const glass = mat(0x3b1436, { metalness: 0.55, roughness: 0.15 });
    const gold = mat(0xffd27a, { metalness: 0.7, roughness: 0.25, emissive: 0x7a5212, emissiveIntensity: 0.6 });

    // Low, flowing pearl body with a petal-pink shoulder line.
    const hull = new THREE.Mesh(new THREE.SphereGeometry(1.0, 20, 14), pearl);
    hull.scale.set(0.9, 0.5, 1.85);
    hull.position.y = 0.58;
    group.add(hull);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.55, 12), pearl);
    nose.rotation.x = Math.PI / 2;
    nose.scale.set(0.95, 1.0, 0.55);
    nose.position.set(0, 0.62, 2.0);
    group.add(nose);

    const shoulderL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 3.0), blossom);
    shoulderL.position.set(-0.82, 0.62, -0.1);
    shoulderL.rotation.z = -0.16;
    group.add(shoulderL);
    const shoulderR = shoulderL.clone();
    shoulderR.position.x = 0.82;
    shoulderR.rotation.z = 0.16;
    group.add(shoulderR);

    // Petal canopy.
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.58, 16, 12), glass);
    canopy.scale.set(0.78, 0.68, 1.08);
    canopy.position.set(0, 1.02, -0.12);
    group.add(canopy);

    // Kitsune ear fins on the roof.
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.44, 4), blossom);
      ear.position.set(side * 0.42, 1.42, -0.42);
      ear.rotation.z = side * -0.24;
      ear.rotation.y = Math.PI / 4;
      group.add(ear);
      const earTip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 4), gold);
      earTip.position.set(side * 0.5, 1.63, -0.42);
      earTip.rotation.z = side * -0.24;
      earTip.rotation.y = Math.PI / 4;
      group.add(earTip);
    }

    // Three fox-tail streamers sweeping off the rear deck.
    for (const [dx, tilt, len] of [[-0.52, -0.26, 1.05], [0, 0, 1.35], [0.52, 0.26, 1.05]]) {
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.17, len, 6), pearl);
      tail.rotation.x = -Math.PI / 2 - 0.35;
      tail.rotation.z = tilt;
      tail.position.set(dx, 1.08 + (len > 1.2 ? 0.12 : 0), -1.55 - len * 0.36);
      group.add(tail);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 6), blossom);
      tip.rotation.x = -Math.PI / 2 - 0.35;
      tip.rotation.z = tilt;
      tip.position.set(dx * 1.14, 1.44 + (len > 1.2 ? 0.16 : 0), -1.92 - len * 0.42);
      group.add(tip);
    }

    // Petal crest on the hood: five small petals around a gold centre.
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), blossom);
      petal.scale.set(1.0, 0.3, 1.5);
      petal.position.set(Math.cos(a) * 0.17, 0.9, 0.78 + Math.sin(a) * 0.17);
      petal.rotation.y = -a;
      group.add(petal);
    }
    const crest = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), gold);
    crest.position.set(0, 0.93, 0.78);
    group.add(crest);

    // Lights.
    const headMat = mat(0xffd6e6, { emissive: 0xff8fc4, emissiveIntensity: 2.4 });
    for (const hx of [-0.34, 0.34]) {
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), headMat);
      h.position.set(hx, 0.72, 2.28);
      group.add(h);
    }
    const tailLight = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 0.05), mat(0xff3d77, { emissive: 0xff3d77, emissiveIntensity: 1.8 }));
    tailLight.position.set(0, 0.66, -1.86);
    group.add(tailLight);

    addWheels(group, { x: 0.92, z: 1.18, radius: 0.43, rim: 0xffb1cf });
    return group;
  }

  // --------------------------------------------------------------- Clockwork

  function buildClockworkCar() {
    const group = new THREE.Group();
    const brass = mat(0xd59a48, { metalness: 0.82, roughness: 0.28 });
    const copper = mat(0xc9773a, { metalness: 0.8, roughness: 0.32 });
    const bronze = mat(0x4a2a14, { metalness: 0.65, roughness: 0.45 });
    const patina = mat(0x4fb3a6, { metalness: 0.55, roughness: 0.35, emissive: 0x123c38, emissiveIntensity: 0.8 });
    const glass = mat(0x27474a, { metalness: 0.5, roughness: 0.15 });
    const brassDark = mat(0x8a5a2b, { metalness: 0.75, roughness: 0.38 });

    // Riveted chassis plates.
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.42, 3.66), bronze);
    chassis.position.y = 0.5;
    group.add(chassis);

    // Locomotive boiler running the length of the car.
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.62, 2.35, 14), brass);
    boiler.rotation.x = Math.PI / 2;
    boiler.position.set(0, 0.8, 0.72);
    group.add(boiler);

    // Boiler bands.
    for (const bz of [0.0, 0.72, 1.42]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.585, 0.045, 8, 18), copper);
      band.position.set(0, 0.8, bz);
      group.add(band);
    }

    // Front boiler door + warm headlamp.
    const door = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.14, 14), bronze);
    door.rotation.x = Math.PI / 2;
    door.position.set(0, 0.8, 1.94);
    group.add(door);
    const lampRim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.06, 8, 16), copper);
    lampRim.position.set(0, 0.8, 2.02);
    group.add(lampRim);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), mat(0xffe9b0, { emissive: 0xffc35a, emissiveIntensity: 2.8 }));
    lamp.scale.z = 0.55;
    lamp.position.set(0, 0.8, 2.04);
    group.add(lamp);

    // Cab.
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.56, 1.15), bronze);
    cab.position.set(0, 1.0, -0.88);
    group.add(cab);
    const cabWindow = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.3, 0.16), glass);
    cabWindow.position.set(0, 1.08, -0.26);
    group.add(cabWindow);
    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.09, 1.28), brass);
    cabRoof.position.set(0, 1.32, -0.9);
    group.add(cabRoof);

    // Smokestacks with copper collars.
    for (const [sx, sz, h] of [[-0.36, -0.86, 0.78], [0.36, -0.86, 0.78], [0, 0.2, 0.6]]) {
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, h, 10), brassDark);
      stack.position.set(sx, 1.25 + h * 0.4, sz);
      group.add(stack);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.1, 10), copper);
      collar.position.set(sx, 1.25 + h * 0.82, sz);
      group.add(collar);
    }

    // Exposed side gears.
    for (const side of [-1, 1]) {
      const gearA = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.1, 10), brass);
      gearA.rotation.z = Math.PI / 2;
      gearA.position.set(side * 0.9, 0.78, -0.42);
      group.add(gearA);
      const gearB = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 8), patina);
      gearB.rotation.z = Math.PI / 2;
      gearB.position.set(side * 0.92, 0.62, 0.32);
      group.add(gearB);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 8), copper);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(side * 0.94, 0.78, -0.42);
      group.add(hub);
    }

    // Rear coal bunker / spoiler.
    const bunker = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.5, 0.84), bronze);
    bunker.position.set(0, 0.86, -1.68);
    group.add(bunker);
    const bunkerTop = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.08, 0.96), brass);
    bunkerTop.position.set(0, 1.15, -1.68);
    group.add(bunkerTop);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.3, 8), copper);
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(0, 1.25, -1.2);
    group.add(pipe);

    // Cowcatcher.
    const catcher = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.22, 0.36), bronze);
    catcher.position.set(0, 0.3, 1.98);
    catcher.rotation.x = 0.25;
    group.add(catcher);

    // Tail lamps.
    const tailMat = mat(0xffb04a, { emissive: 0xff9a2e, emissiveIntensity: 2.2 });
    for (const tx of [-0.54, 0.54]) {
      const t = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), tailMat);
      t.position.set(tx, 0.86, -2.1);
      group.add(t);
    }

    addWheels(group, { x: 0.98, z: 1.24, radius: 0.45, rim: 0xffd27a });
    return group;
  }

  // -------------------------------------------------------------- Paper Crane

  function buildPaperCraneCar() {
    const group = new THREE.Group();
    const cream = mat(0xfff3e2, { metalness: 0.2, roughness: 0.55 });
    const coral = mat(0xff6b4a, { metalness: 0.25, roughness: 0.48 });
    const indigo = mat(0x2f3a7c, { metalness: 0.35, roughness: 0.42 });
    const paleIndigo = mat(0x6372b8, { metalness: 0.3, roughness: 0.45 });
    const glass = mat(0x1f2550, { metalness: 0.5, roughness: 0.18 });

    // Folded paper hull: a cream wedge with indigo side creases.
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.32, 3.3), cream);
    hull.position.y = 0.52;
    group.add(hull);

    const belly = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.22, 3.0), coral);
    belly.position.y = 0.33;
    group.add(belly);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.72, 1.75, 4), cream);
    nose.rotation.x = Math.PI / 2;
    nose.rotation.y = Math.PI / 4;
    nose.scale.set(0.9, 1.0, 0.48);
    nose.position.set(0, 0.6, 1.95);
    group.add(nose);

    const noseTip = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.7, 4), coral);
    noseTip.rotation.x = Math.PI / 2;
    noseTip.rotation.y = Math.PI / 4;
    noseTip.scale.set(0.9, 1.0, 0.45);
    noseTip.position.set(0, 0.6, 2.86);
    group.add(noseTip);

    // Crease strips along the flanks.
    for (const side of [-1, 1]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 2.9), indigo);
      stripe.position.set(side * 0.76, 0.55, 0.05);
      group.add(stripe);
      const fold = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 2.2), paleIndigo);
      fold.position.set(side * 0.77, 0.7, -0.15);
      fold.rotation.z = side * 0.35;
      group.add(fold);
    }

    // Tiny folded cockpit.
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.8, 4), glass);
    canopy.rotation.y = Math.PI / 4;
    canopy.scale.set(0.8, 0.7, 0.7);
    canopy.position.set(0, 0.88, 0.1);
    group.add(canopy);

    // Raised origami wings sweeping up from the rear haunches.
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.07, 1.0), cream);
      wing.position.set(side * 1.0, 1.0, -1.15);
      wing.rotation.z = side * 0.52;
      wing.rotation.y = side * -0.28;
      group.add(wing);
      const wingTip = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.74, 4), coral);
      wingTip.position.set(side * 1.82, 1.48, -1.34);
      wingTip.rotation.z = side * -0.95;
      wingTip.rotation.y = Math.PI / 4;
      group.add(wingTip);
      const wingFold = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.86), indigo);
      wingFold.position.set(side * 0.96, 1.04, -1.15);
      wingFold.rotation.z = side * 0.52;
      wingFold.rotation.y = side * -0.28;
      group.add(wingFold);
    }

    // Folded tail crane neck.
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.25, 4), cream);
    tail.rotation.x = -Math.PI / 2 - 0.5;
    tail.rotation.y = Math.PI / 4;
    tail.position.set(0, 1.18, -1.95);
    group.add(tail);
    const tailTip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 4), coral);
    tailTip.rotation.x = -Math.PI / 2 - 0.5;
    tailTip.rotation.y = Math.PI / 4;
    tailTip.position.set(0, 1.66, -2.4);
    group.add(tailTip);

    // Rear stabiliser wing.
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.05, 0.42), coral);
      fin.position.set(side * 0.58, 0.96, -1.78);
      fin.rotation.z = side * -0.22;
      group.add(fin);
    }

    // Lights.
    const headMat = mat(0xfff3e2, { emissive: 0xffb38a, emissiveIntensity: 2.2 });
    for (const hx of [-0.32, 0.32]) {
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), headMat);
      h.position.set(hx, 0.62, 2.34);
      group.add(h);
    }
    const tailLight = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.07, 0.05), mat(0xff6b4a, { emissive: 0xff6b4a, emissiveIntensity: 1.8 }));
    tailLight.position.set(0, 0.6, -1.68);
    group.add(tailLight);

    addWheels(group, { x: 0.9, z: 1.22, radius: 0.41, rim: 0xffb38a });
    return group;
  }

  const BUILDERS = {
    'strawberry-cloud': buildStrawberryCar,
    'midnight-cat': buildMidnightCar,
    'ocean-melody': buildOceanCar,
    'sakura-dream': buildSakuraCar,
    clockwork: buildClockworkCar,
    'paper-crane': buildPaperCraneCar
  };

  return {
    build(cardId) {
      const build = BUILDERS[cardId] ?? BUILDERS['strawberry-cloud'];
      return build();
    }
  };
}
