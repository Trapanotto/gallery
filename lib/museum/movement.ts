import * as THREE from 'three';
import { DIMENSIONS } from './architecture-spec.ts';
import { DEPOT } from './depot-spec.ts';
import { CABINET } from './cabinet-spec.ts';
import { getSurfaceType, getTerrainHeight, isSwimming, resolveMovement, settleJumpLanding } from './navigation.ts';
import type { BuiltArchitecture } from './builder.ts';
import type { EnvironmentSystem } from './environment.ts';
import type { Depot } from './depot.ts';
import type { createMuseumAudio } from './audio.ts';
import type { Visitor } from './visitor.ts';

const TOUR_WAYPOINTS: Array<{ pos: [number, number, number]; look: [number, number, number] }> = [
  { pos: [0, 1.74, 22.8], look: [0, 3.2, -12] },
  { pos: [0, 1.9, 10.6], look: [0, 5.2, -8] },
  { pos: [-8.2, 1.9, 6.2], look: [0, 2.2, 0] },
  { pos: [-24.8, 1.74, 1.8], look: [-36, 3.0, -6.2] },
  { pos: [-47.8, 1.74, 6.5], look: [-47.8, 2.2, -16] },
  { pos: [-11.9, 1.74, -10.5], look: [-11.9, 5.0, -24] },
  { pos: [-11.9, 7.34, -22.5], look: [0, 5.2, -62] },
  { pos: [0, 7.34, -24.2], look: [0, 4.4, -75] },
  { pos: [25.0, 7.34, -12.5], look: [36.0, 5.6, -6.0] },
  { pos: [25.0, 1.74, 3.2], look: [36.0, 2.8, -6.0] },
  { pos: [0, 1.74, -24.8], look: [0, 3.0, -75] },
];

const tourPosCurve = new THREE.CatmullRomCurve3(
  TOUR_WAYPOINTS.map((w) => new THREE.Vector3(...w.pos)),
  true,
);
const tourLookCurve = new THREE.CatmullRomCurve3(
  TOUR_WAYPOINTS.map((w) => new THREE.Vector3(...w.look)),
  true,
);

export function advanceVisitor(
  dt: number, st: Visitor, camera: THREE.PerspectiveCamera,
  env: EnvironmentSystem | null, arch: BuiltArchitecture | null, depot: Depot | null,
  audio: ReturnType<typeof createMuseumAudio>, setTourActive: (on: boolean) => void,
  setSittingActive: (on: boolean) => void,
) {
  if (st.tour && st.entered && !st.inspecting && !st.catalogOpen && !st.minimap && !st.search &&
    (Math.hypot(st.stickMove.x, st.stickMove.y) > 0.25 || Math.hypot(st.stickLook.x, st.stickLook.y) > 0.25)) {
    st.tour = false;
    st.manualCam = false;
    setTourActive(false);
  }
  if (st.tour && st.entered && !st.inspecting) {
    st.tourT = (st.tourT + dt * 0.022) % 1;
    const p = tourPosCurve.getPointAt(st.tourT);
    const l = tourLookCurve.getPointAt(st.tourT);
    camera.position.copy(p);
    camera.lookAt(l);
    st.yaw = camera.rotation.y;
    st.pitch = camera.rotation.x;
    st.playerX = p.x;
    st.playerY = Math.max(0, p.y - DIMENSIONS.PLAYER_EYE_HEIGHT);
    st.playerZ = p.z;
  } else if (!st.manualCam) {
    let strafeDir = 0;
    if (st.entered && !st.inspecting && !st.catalogOpen && !st.minimap && !st.search) {
      if (Math.abs(st.stickLook.x) > 0.05 || Math.abs(st.stickLook.y) > 0.05) {
        st.yaw -= st.stickLook.x * dt * 1.9;
        st.pitch = Math.max(-1.05, Math.min(1.05, st.pitch - st.stickLook.y * dt * 1.5));
      }
      let fwd = 0;
      let strafe = 0;
      if (st.keys.has('w') || st.keys.has('arrowup')) fwd += 1;
      if (st.keys.has('s') || st.keys.has('arrowdown')) fwd -= 1;
      if (st.keys.has('d') || st.keys.has('arrowright')) strafe += 1;
      if (st.keys.has('a') || st.keys.has('arrowleft')) strafe -= 1;
      fwd -= st.stickMove.y; // screen y grows downwards
      strafe += st.stickMove.x;
      strafeDir = strafe;
      if (st.sitting && Math.hypot(st.stickMove.x, st.stickMove.y) > 0.25) {
        st.sitting = null;
        setSittingActive(false);
        st.manualCam = false;
      }

      if (st.inBoat && env) {
        env.updateBoatControl(dt, fwd, strafe, true);
      }

      if (st.flying) {
        const vert = (st.keys.has(' ') ? 1 : 0) - ((st.keys.has('c') || st.keys.has('control')) ? 1 : 0);
        const cosP = Math.cos(st.pitch);
        const sinP = Math.sin(st.pitch);
        const sinY = Math.sin(st.yaw);
        const cosY = Math.cos(st.yaw);
        let wx = -sinY * cosP * fwd + cosY * strafe;
        let wy = sinP * fwd + vert;
        let wz = -cosY * cosP * fwd - sinY * strafe;
        const len = Math.hypot(wx, wy, wz);
        if (len > 1) { wx /= len; wy /= len; wz /= len; }
        const maxSpeed = st.keys.has('shift') ? 26.0 : 11.5;
        const ease = 1 - Math.exp(-dt * 9.5);
        st.flyVelX += (wx * maxSpeed - st.flyVelX) * ease;
        st.flyVelY += (wy * maxSpeed - st.flyVelY) * ease;
        st.flyVelZ += (wz * maxSpeed - st.flyVelZ) * ease;
        st.playerX = Math.max(-380, Math.min(380, st.playerX + st.flyVelX * dt));
        st.playerZ = Math.max(-460, Math.min(260, st.playerZ + st.flyVelZ * dt));
        const inUGBox = st.playerX >= DEPOT.x - 1 && st.playerX <= DEPOT.x + DEPOT.w + 1 && st.playerZ >= CABINET.z - 1 && st.playerZ <= DEPOT.z + DEPOT.d + 1;
        const minY = inUGBox && depot ? -8.95 : Math.max(-2.90, Math.max(-1.75, getTerrainHeight(st.playerX, st.playerZ)) + 0.12);
        st.playerY = Math.max(minY, Math.min(120.0, st.playerY + st.flyVelY * dt));
        st.jumpOffset = 0;
        st.jumpVel = 0;
      } else {
        // Jump physics (Spacebar — vaults cleanly over waist-high pool & balcony railings!)
        const wasAirborne = st.jumpOffset > 0 || st.jumpVel > 0;
        if (wasAirborne) {
          st.jumpVel -= 14.5 * dt;
          st.jumpOffset += st.jumpVel * dt;
          if (st.jumpOffset <= 0) {
            st.jumpOffset = 0;
            st.jumpVel = 0;
            const sancStateL = arch?.sanctuary.getState();
            const dStatesL = arch?.getDoorStates();
            const settled = settleJumpLanding(st.playerX, st.playerY, st.playerZ, DIMENSIONS.PLAYER_RADIUS, {
              wcOpen: sancStateL?.wcOpen ?? true,
              vaultOpen: sancStateL?.vaultOpen ?? false,
              pedestalY: sancStateL?.pedestalY ?? 0,
              courtyardOpen: dStatesL?.courtyardOpen ?? true,
              northOpen: dStatesL?.northOpen ?? true,
              southOpen: dStatesL?.southOpen ?? true,
              rack: depot?.pulled() ?? -1,
            });
            st.playerX = settled.x;
            st.playerY = settled.y;
            st.playerZ = settled.z;
            const landSurf = getSurfaceType(st.playerX, st.playerY, st.playerZ);
            audio.triggerJumpLanding(landSurf);
            if (isSwimming(st.playerY)) env?.lake.addRipple?.(st.playerX, st.playerZ, 1.45);
            else if (landSurf === 'water') arch?.splashPool?.(st.playerX, st.playerZ, 1.0);
          }
        }

        // Smooth eye height interpolation (standing / crouching / sitting; head stays above water when swimming)
        const swimming = isSwimming(st.playerY);
        const targetEye = swimming ? DIMENSIONS.PLAYER_EYE_HEIGHT : st.sitting ? 1.22 : st.crouching ? 1.05 : DIMENSIONS.PLAYER_EYE_HEIGHT;
        st.eyeHeight = THREE.MathUtils.lerp(st.eyeHeight, targetEye, Math.min(1, dt * 10));

        const moving = !st.sitting && !st.inBoat && !st.telescope && Math.hypot(fwd, strafe) > 0.05;
        if (moving) {
          const len = Math.max(1, Math.hypot(fwd, strafe));
          fwd /= len;
          strafe /= len;
          const speed = swimming ? (st.keys.has('shift') ? 4.8 : 3.2) : st.crouching ? 2.6 : st.keys.has('shift') ? 8.2 : 5.1;
          const sinY = Math.sin(st.yaw);
          const cosY = Math.cos(st.yaw);
          const dx = (-sinY * fwd + cosY * strafe) * speed * dt;
          const dz = (-cosY * fwd - sinY * strafe) * speed * dt;
          const sancState = arch?.sanctuary.getState();
          const dStates = arch?.getDoorStates();
          const resolved = resolveMovement(
            st.playerX, st.playerY, st.playerZ, st.playerX + dx, st.playerZ + dz,
            DIMENSIONS.PLAYER_RADIUS,
            {
              wcOpen: sancState?.wcOpen ?? true,
              vaultOpen: sancState?.vaultOpen ?? false,
              pedestalY: sancState?.pedestalY ?? 0,
              courtyardOpen: dStates?.courtyardOpen ?? true,
              northOpen: dStates?.northOpen ?? true,
              southOpen: dStates?.southOpen ?? true,
              rack: depot?.pulled() ?? -1,
              jumpOffset: st.jumpOffset,
            },
          );
          st.playerX = resolved.x;
          if (swimming && resolved.y > st.playerY + 0.8) {
            st.playerY = resolved.y;
            st.jumpOffset = 0.28;
            st.jumpVel = 1.2;
          } else if (resolved.y < st.playerY - 0.15 && (st.jumpOffset > 0.01 || st.jumpVel > 0)) {
            st.jumpOffset += st.playerY - resolved.y;
            st.playerY = resolved.y;
          } else {
            st.playerY = THREE.MathUtils.lerp(st.playerY, resolved.y, Math.min(1, dt * 14));
          }
          st.playerZ = resolved.z;
          if (st.jumpOffset <= 0.02) {
            st.headBobPhase += dt * (swimming ? (st.keys.has('shift') ? 6.2 : 4.2) : st.keys.has('shift') ? 10.5 : st.crouching ? 5.2 : 7.8);
            const halfCycle = Math.floor(st.headBobPhase / Math.PI);
            if (halfCycle !== st.lastStepHalf) {
              st.lastStepHalf = halfCycle;
              const stepSurf = getSurfaceType(st.playerX, st.playerY, st.playerZ);
              audio.triggerFootstep(stepSurf);
              if (swimming) env?.lake.addRipple?.(st.playerX, st.playerZ, 0.55);
              else if (stepSurf === 'water' && st.playerZ < -28) env?.lake.addRipple?.(st.playerX, st.playerZ, 0.42);
              else if (stepSurf === 'water') arch?.splashPool?.(st.playerX, st.playerZ, 0.38);
            }
          }
        }
      }
    } else if (!st.entered) {
      camera.position.set(
        Math.sin(st.simTime * 0.22) * 0.65,
        DIMENSIONS.PLAYER_EYE_HEIGHT + 0.16 + Math.cos(st.simTime * 0.18) * 0.08,
        22.4,
      );
      camera.lookAt(0, 3.3, -12);
    }

    if (st.entered) {
      // Smooth Alpine Panorama Telescope & Rowing Cockpit FOV zoom
      const targetFov = st.telescope ? 20 : st.inBoat ? (camera.aspect < 0.8 ? 80 : 66) : 58;
      if (!st.photoMode && Math.abs(camera.fov - targetFov) > 0.08) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 7.5));
        camera.updateProjectionMatrix();
      }
      if (st.inBoat && env) {
        const bt = env.getBoatTransform();
        st.playerX = bt.x;
        st.playerY = -1.1;
        st.playerZ = bt.z;
        // Seated on aft thwart looking cleanly over varnished curved bow, middle thwart, twin honey-ash oars & reflected Alps!
        const camX = bt.x + Math.sin(bt.yaw) * 0.92;
        const camZ = bt.z + Math.cos(bt.yaw) * 0.92;
        camera.position.set(camX, bt.y + 1.00 + bt.heave, camZ);
        camera.rotation.set(st.pitch + bt.pitch, bt.yaw + st.yaw, bt.roll * 0.55);
      } else if (st.telescope) {
        camera.position.set(1.92, 0.72, -62.2);
        camera.rotation.set(st.pitch, st.yaw, 0);
      } else if (st.flying) {
        st.strafeTilt = THREE.MathUtils.lerp(st.strafeTilt, -strafeDir * 0.024, Math.min(1, dt * 8));
        camera.position.set(st.playerX, st.playerY + DIMENSIONS.PLAYER_EYE_HEIGHT, st.playerZ);
        camera.rotation.set(st.pitch, st.yaw, st.strafeTilt);
      } else {
        const swimmingCam = isSwimming(st.playerY);
        const swimRoll = swimmingCam && st.keys.size > 0 ? Math.sin(st.headBobPhase) * 0.022 : 0;
        st.strafeTilt = THREE.MathUtils.lerp(st.strafeTilt, -strafeDir * 0.014 + swimRoll, Math.min(1, dt * 8));
        const bob = swimmingCam ? Math.sin(st.simTime * 2.2) * 0.055 : st.sitting || st.jumpOffset > 0.02 ? 0 : Math.sin(st.headBobPhase) * 0.022 * (st.keys.size > 0 ? 1 : 0);
        const camX = st.sitting ? THREE.MathUtils.lerp(camera.position.x, st.sitting.x, Math.min(1, dt * 8)) : st.playerX;
        const camZ = st.sitting ? THREE.MathUtils.lerp(camera.position.z, st.sitting.z, Math.min(1, dt * 8)) : st.playerZ;
        const baseY = st.sitting ? st.sitting.y : st.playerY;
        camera.position.set(camX, baseY + st.eyeHeight + st.jumpOffset + bob, camZ);
        camera.rotation.set(st.pitch, st.yaw, st.strafeTilt);
      }
    }
  }
}
