import * as THREE from './vendor/three.module.min.js';

// The plan supplied by the page is the source of position; rendering does not
// reorder it, so filtering and switching the selected profile are stable.
export function createHemicycleScene({ container, onSelect, onHover, onUnavailable }) {
  if (!container) throw new Error('Falta el contenedor del hemiciclo');

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x101f2c, 1);
  renderer.domElement.setAttribute('aria-hidden', 'true');
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.touchAction = 'pan-y';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101f2c);
  const camera = new THREE.OrthographicCamera(-10, 10, 8, -8, 0.1, 100);
  const ambient = new THREE.HemisphereLight(0xb2d9ec, 0x23333d, 2.05);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xffeacc, 2.1);
  sun.position.set(-6, 14, 9);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x71d3db, 0.7);
  fill.position.set(8, 7, -8);
  scene.add(fill);

  const material = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.83, ...extra });
  const slate = material(0x1c3442);
  const floor = material(0x203d4a);
  const edge = material(0x68b7bd, { emissive: 0x102d30, emissiveIntensity: 0.35 });
  const accent = material(0xc4955a);
  const backMaterial = material(0x647680);
  const furnitureMaterial = material(0xa9c0c3);
  const seatMaterial = material(0xffffff);
  const room = new THREE.Group();
  scene.add(room);
  const fixedGeometries = [];
  const fixedMaterials = [slate, floor, edge, accent, backMaterial, furnitureMaterial, seatMaterial];

  function box(width, height, depth, x, y, z, mat, parent = room) {
    const geometry = new THREE.BoxGeometry(width, height, depth);
    fixedGeometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  // Layered stone base, stage and rear wall establish depth without competing
  // with the functional seat map.
  box(15.4, 0.35, 13.9, 0, -0.31, 0, slate);
  box(15.0, 0.08, 13.5, 0, -0.52, 0, edge);
  box(15.25, 0.08, 13.72, 0, -0.43, 0, slate);
  box(15.15, 0.14, 13.65, 0, -0.07, 0, floor);
  box(15.45, 0.045, 0.09, 0, -0.095, 6.91, edge);
  box(0.09, 0.045, 13.8, -7.66, -0.095, 0, edge);
  box(0.09, 0.045, 13.8, 7.66, -0.095, 0, edge);
  box(15.15, 1.35, 0.27, 0, 0.61, -6.7, slate);
  box(15.15, 0.055, 0.31, 0, 1.3, -6.7, edge);
  box(4.5, 0.38, 1.05, 0, 0.19, -5.75, slate);
  box(4.62, 0.055, 1.14, 0, 0.41, -5.75, accent);
  box(1.55, 0.47, 0.58, 0, 0.66, -5.86, slate);
  box(1.63, 0.045, 0.68, 0, 0.91, -5.86, accent);
  for (let n = -3; n <= 3; n += 1) {
    if (n === 0) continue;
    box(0.018, 0.008, 11.7, n * 2.05, 0.008, 0.3, slate);
  }

  const guides = new THREE.Group();
  room.add(guides);
  const guideMaterial = new THREE.LineBasicMaterial({ color: 0x72bcc1, transparent: true, opacity: 0.24 });
  fixedMaterials.push(guideMaterial);
  for (const radius of [2.0, 3.0, 4.0, 5.0, 6.0]) {
    const points = [];
    for (let i = 0; i <= 64; i += 1) {
      const angle = Math.PI * i / 64;
      points.push(new THREE.Vector3(Math.cos(angle) * radius, 0.025, Math.sin(angle) * radius * 0.82 - 4.15));
    }
    const guideGeometry = new THREE.BufferGeometry().setFromPoints(points);
    fixedGeometries.push(guideGeometry);
    guides.add(new THREE.Line(guideGeometry, guideMaterial));
  }
  guides.visible = false;

  const ringGeometry = new THREE.TorusGeometry(0.36, 0.045, 7, 32);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffdf89 });
  const selectionRing = new THREE.Mesh(ringGeometry, ringMaterial);
  selectionRing.rotation.x = Math.PI / 2;
  selectionRing.visible = false;
  scene.add(selectionRing);

  const pulseGeometry = new THREE.RingGeometry(0.28, 0.31, 48);
  const pulseMaterials = [0, 1].map(() => new THREE.MeshBasicMaterial({
    color: 0x73f7ff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
  }));
  const pulses = pulseMaterials.map((pulseMaterial, index) => {
    const pulse = new THREE.Mesh(pulseGeometry, pulseMaterial);
    pulse.rotation.x = -Math.PI / 2;
    pulse.position.y = 0.05 + index * 0.004;
    pulse.visible = false;
    scene.add(pulse);
    return pulse;
  });
  const beaconGeometry = new THREE.CylinderGeometry(0.035, 0.31, 1.9, 16, 1, true);
  const beaconMaterial = new THREE.MeshBasicMaterial({
    color: 0x80f6ff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
  });
  const beacon = new THREE.Mesh(beaconGeometry, beaconMaterial);
  beacon.visible = false;
  scene.add(beacon);
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  let seats = [];
  let selectedId = null;
  let instances = [];
  let hitMesh = null;
  let frame = 0;
  let disposed = false;
  let width = 1;
  let height = 1;
  let azimuth = -0.44;
  let distance = 1;
  const elevation = 0.66;
  const pointer = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let drag = null;
  let lastHovered = null;
  let selectionAnimation = null;

  function render(timestamp) {
    frame = 0;
    if (disposed) return;
    if (selectionAnimation) animateSelection(timestamp);
    renderer.render(scene, camera);
    if (selectionAnimation) invalidate();
  }

  function invalidate() {
    if (!frame && !disposed) frame = requestAnimationFrame(render);
  }

  function cameraPosition() {
    const horizontal = Math.cos(elevation) * 19;
    camera.position.set(Math.sin(azimuth) * horizontal, Math.sin(elevation) * 19, Math.cos(azimuth) * horizontal);
    camera.lookAt(0, 0.15, -0.2);
    const aspect = width / Math.max(height, 1);
    const halfHeight = Math.max(5.6, 12.5 / Math.max(aspect, 0.4)) * distance;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    invalidate();
  }

  function resize() {
    if (disposed) return;
    const bounds = container.getBoundingClientRect();
    width = Math.max(1, Math.round(bounds.width));
    height = Math.max(1, Math.round(bounds.height));
    renderer.setSize(width, height, false);
    cameraPosition();
  }

  function clearInstances() {
    for (const mesh of instances) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    instances = [];
    hitMesh = null;
  }

  function positionFor(seat) {
    const x = THREE.MathUtils.clamp(Number(seat.x), 0, 100);
    const y = THREE.MathUtils.clamp(Number(seat.y), 0, 100);
    return { x: (x / 100 - 0.5) * 13.2, z: (y / 100 - 0.5) * 10.4 + 0.15 };
  }

  function makeInstances(dimensions, meshMaterial, position, isHit = false) {
    const geometry = new THREE.BoxGeometry(...dimensions);
    const mesh = new THREE.InstancedMesh(geometry, meshMaterial, seats.length);
    mesh.userData.position = position;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let index = 0; index < seats.length; index += 1) {
      const seat = seats[index];
      const at = positionFor(seat);
      const active = String(seat.id) === String(selectedId);
      const offset = active && seat.matches !== false ? 0.09 : 0;
      dummy.position.set(at.x + position[0], position[1] + offset, at.z + position[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      if (meshMaterial === seatMaterial) {
        try { color.set(seat.color || '#7aa5a9'); } catch { color.set('#7aa5a9'); }
        if (seat.matches === false) color.multiplyScalar(0.22);
        if (active && seat.matches !== false) color.lerp(new THREE.Color(0xffffff), 0.32);
        mesh.setColorAt(index, color);
      } else {
        color.set(seat.matches === false ? 0x46545a : 0xffffff);
        mesh.setColorAt(index, color);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
    instances.push(mesh);
    if (isHit) hitMesh = mesh;
  }

  function moveChair(index, lift) {
    const seat = seats[index];
    if (!seat) return;
    const at = positionFor(seat);
    for (const mesh of instances) {
      const position = mesh.userData.position;
      dummy.position.set(at.x + position[0], position[1] + lift, at.z + position[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
    }
    selectionRing.position.y = 0.47 + lift;
  }

  function cancelSelectionAnimation() {
    selectionAnimation = null;
    for (const pulse of pulses) pulse.visible = false;
    beacon.visible = false;
  }

  function animateSelection(timestamp) {
    const animation = selectionAnimation;
    if (!animation) return;
    const elapsed = timestamp - animation.started;
    const rise = Math.min(elapsed / 260, 1);
    const fall = THREE.MathUtils.clamp((elapsed - 260) / 700, 0, 1);
    const riseEase = 1 - Math.pow(1 - rise, 3);
    const fallEase = 1 - Math.pow(1 - fall, 3);
    const lift = 0.09 + 0.92 * riseEase * (1 - fallEase);
    moveChair(animation.index, lift);
    pulses.forEach((pulse, index) => {
      const progress = THREE.MathUtils.clamp((elapsed - index * 170) / 850, 0, 1);
      pulse.visible = elapsed >= index * 170 && progress < 1;
      pulse.scale.setScalar(1 + 3.4 * progress);
      pulse.material.opacity = Math.sin(progress * Math.PI) * 0.85;
    });
    beacon.visible = elapsed < 760;
    beaconMaterial.opacity = Math.sin(Math.PI * Math.min(elapsed / 760, 1)) * 0.28;
    if (elapsed >= 1050) {
      moveChair(animation.index, 0.09);
      cancelSelectionAnimation();
    }
  }

  function beginSelectionAnimation(id) {
    cancelSelectionAnimation();
    if (disposed || reducedMotion?.matches) return;
    const index = seats.findIndex(seat => String(seat.id) === String(id) && seat.matches !== false);
    if (index < 0 || String(id) !== String(selectedId)) return;
    const at = positionFor(seats[index]);
    for (const pulse of pulses) pulse.position.set(at.x, pulse.position.y, at.z);
    beacon.position.set(at.x, 1.05, at.z);
    selectionAnimation = { index, started: performance.now() };
    invalidate();
  }

  function drawSeats() {
    clearInstances();
    if (seats.length) {
      // The seat cushion is also the raycast target. Geometry remains separate
      // from the visible profile so a click resolves to the original ID.
      makeInstances([0.42, 0.13, 0.39], seatMaterial, [0, 0.30, 0], true);
      makeInstances([0.42, 0.40, 0.12], seatMaterial, [0, 0.49, 0.19]);
      makeInstances([0.10, 0.28, 0.10], furnitureMaterial, [0, 0.14, 0]);
      makeInstances([0.50, 0.065, 0.24], furnitureMaterial, [0, 0.29, -0.31]);
    }
    const chosen = seats.find(seat => String(seat.id) === String(selectedId) && seat.matches !== false);
    selectionRing.visible = !!chosen;
    if (chosen) {
      const at = positionFor(chosen);
      selectionRing.position.set(at.x, 0.56, at.z);
    }
    invalidate();
  }

  function pick(event) {
    if (!hitMesh) return null;
    const bounds = renderer.domElement.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObject(hitMesh, false)[0];
    const seat = hit?.instanceId == null ? null : seats[hit.instanceId];
    return seat && seat.matches !== false ? seat : null;
  }

  function pointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, lastX: event.clientX, moved: false };
    renderer.domElement.setPointerCapture?.(event.pointerId);
  }

  function pointerMove(event) {
    if (drag && drag.id === event.pointerId) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 5) drag.moved = true;
      if (drag.moved) {
        azimuth += (event.clientX - drag.lastX) * 0.008;
        cameraPosition();
      }
      drag.lastX = event.clientX;
      return;
    }
    const seat = pick(event);
    const id = seat?.id ?? null;
    renderer.domElement.style.cursor = seat ? 'pointer' : 'grab';
    // Emit on position changes as well to let a tooltip follow the pointer.
    if (seat || lastHovered !== id) onHover?.(seat, { x: event.clientX, y: event.clientY });
    lastHovered = id;
  }

  function pointerUp(event) {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moved) {
      const seat = pick(event);
      if (seat) {
        onSelect?.(seat.id);
        beginSelectionAnimation(seat.id);
      }
    }
    drag = null;
  }

  function pointerLeave() {
    lastHovered = null;
    onHover?.(null, { x: 0, y: 0 });
  }

  function pointerCancel() {
    drag = null;
  }

  function contextLost(event) {
    event.preventDefault();
    cancelSelectionAnimation();
    onUnavailable?.();
  }

  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', pointerMove);
  canvas.addEventListener('pointerup', pointerUp);
  canvas.addEventListener('pointercancel', pointerCancel);
  canvas.addEventListener('pointerleave', pointerLeave);
  canvas.addEventListener('webglcontextlost', contextLost);
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  observer?.observe(container);
  window.addEventListener('resize', resize);
  resize();

  return {
    update({ chamber, seats: nextSeats = [], selectedId: nextSelectedId = null } = {}) {
      cancelSelectionAnimation();
      seats = nextSeats.filter(seat => Number.isFinite(Number(seat.x)) && Number.isFinite(Number(seat.y)));
      selectedId = nextSelectedId;
      guides.visible = chamber === 'senado';
      drawSeats();
    },
    reset() {
      azimuth = -0.44;
      distance = 1;
      cameraPosition();
    },
    zoom(delta) {
      distance = THREE.MathUtils.clamp(distance * (Number(delta) > 0 ? 0.82 : 1.22), 0.52, 2);
      cameraPosition();
    },
    rotate(direction) {
      azimuth += (Number(direction) || 1) * Math.PI / 10;
      cameraPosition();
    },
    resize,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      cancelSelectionAnimation();
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointermove', pointerMove);
      canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('pointercancel', pointerCancel);
      canvas.removeEventListener('pointerleave', pointerLeave);
      canvas.removeEventListener('webglcontextlost', contextLost);
      clearInstances();
      for (const geometry of fixedGeometries) geometry.dispose();
      for (const item of fixedMaterials) item.dispose();
      ringGeometry.dispose();
      ringMaterial.dispose();
      pulseGeometry.dispose();
      for (const item of pulseMaterials) item.dispose();
      beaconGeometry.dispose();
      beaconMaterial.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
