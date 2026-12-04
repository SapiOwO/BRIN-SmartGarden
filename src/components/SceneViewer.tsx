"use client";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import {
  Center,
  ContactShadows,
  Environment,
  Lightformer,
  OrbitControls,
  useGLTF,
} from "@react-three/drei";
import * as THREE from "three";
import { DRACOLoader } from "three-stdlib";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

export type BackgroundTheme = "dark" | "light";

interface SceneViewerProps {
  modelUrl: string | null;
  theme: BackgroundTheme;
  autoRotate: boolean;
  zoom: number;
  growthStage: number; // 1..4
  healthScore: number; // 0..100
  onZoomSync: (zoom: number) => void;
}

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.7/");

/**
 * Disposes all geometries, materials, and textures in a Three.js object tree.
 */
function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture) {
            value.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

/**
 * Loads and renders a user-provided .glb/.gltf model (Draco + Meshopt enabled)
 * with automatic GPU memory disposal on swap/unmount.
 */
function LoadedGltfModel({ url }: { url: string }) {
  const { scene } = useGLTF(url, true, true, (loader) => {
    loader.setDRACOLoader(dracoLoader);
    loader.setMeshoptDecoder(MeshoptDecoder);
  });

  const clonedScene = useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    return clone;
  }, [scene]);

  useEffect(() => {
    return () => {
      disposeObject3D(clonedScene);
    };
  }, [clonedScene]);

  return (
    <Center>
      <primitive object={clonedScene} />
    </Center>
  );
}

/**
 * Procedural 4-stage hydroponic planter & plant with frame-rate-independent
 * THREE.MathUtils.damp scaling and leaf health coloration.
 */
function DefaultHydroponicModel({
  growthStage,
  healthScore,
}: {
  growthStage: number;
  healthScore: number;
}) {
  const canopyRef = useRef<THREE.Group>(null);
  const leafMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  const targetColor = useMemo(() => {
    const healthy = new THREE.Color("#4ade80");
    const stressed = new THREE.Color("#eab308");
    const severe = new THREE.Color("#a16207");
    if (healthScore >= 80) return healthy;
    if (healthScore >= 50) {
      return stressed.clone().lerp(healthy, (healthScore - 50) / 30);
    }
    return severe.clone().lerp(stressed, healthScore / 50);
  }, [healthScore]);

  const targetScale = 0.45 + (growthStage - 1) * 0.22;
  const leafCount = 2 + growthStage * 2;

  useFrame((_, delta) => {
    if (canopyRef.current) {
      const next = THREE.MathUtils.damp(canopyRef.current.scale.x, targetScale, 5, delta);
      canopyRef.current.scale.setScalar(next);
    }
    for (const mat of leafMatsRef.current) {
      if (mat) {
        mat.color.lerp(targetColor, 1 - Math.exp(-5 * delta));
      }
    }
  });

  return (
    <Center>
      <group>
        {/* Hydroponic reservoir basin */}
        <mesh position={[0, 0.35, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.95, 0.85, 0.7, 48]} />
          <meshStandardMaterial color="#1e293b" roughness={0.35} metalness={0.25} />
        </mesh>

        {/* Top lid / net-pot collar */}
        <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.98, 0.98, 0.06, 48]} />
          <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.3} />
        </mesh>

        {/* Net pot */}
        <mesh position={[0, 0.78, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.28, 0.22, 0.14, 32]} />
          <meshStandardMaterial color="#0f172a" roughness={0.6} />
        </mesh>

        {/* 4-Stage damped botanical canopy */}
        <group ref={canopyRef} position={[0, 0.82, 0]} scale={[targetScale, targetScale, targetScale]}>
          <mesh position={[0, 0.45, 0]} castShadow>
            <cylinderGeometry args={[0.04, 0.06, 0.9, 16]} />
            <meshStandardMaterial color="#15803d" roughness={0.55} />
          </mesh>

          {Array.from({ length: leafCount }).map((_, idx) => {
            const angle = (idx * Math.PI * 2) / leafCount;
            const yOffset = 0.35 + (idx % 3) * 0.22;
            return (
              <group
                key={idx}
                position={[0, yOffset, 0]}
                rotation={[0.35, angle, 0.25]}
              >
                <mesh position={[0.3, 0.08, 0]} castShadow receiveShadow>
                  <sphereGeometry args={[0.24, 24, 16]} />
                  <meshStandardMaterial
                    ref={(el) => {
                      if (el) leafMatsRef.current[idx] = el;
                    }}
                    color="#4ade80"
                    roughness={0.38}
                    metalness={0.05}
                  />
                </mesh>
              </group>
            );
          })}
        </group>
      </group>
    </Center>
  );
}

const MIN_DISTANCE = 1.0;
const MAX_DISTANCE = 14.0;

/**
 * Full-screen 3D Canvas with physically based studio lighting,
 * soft contact shadows, and two-way synced zoom controls.
 */
export default function SceneViewer({
  modelUrl,
  theme,
  autoRotate,
  zoom,
  growthStage,
  healthScore,
  onZoomSync,
}: SceneViewerProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const isSyncingRef = useRef(false);
  const [isUserInteracting, setIsUserInteracting] = useState(false);
  const isLight = theme === "light";

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || isSyncingRef.current) return;
    const targetDist = MIN_DISTANCE + zoom * (MAX_DISTANCE - MIN_DISTANCE);
    const dir = new THREE.Vector3()
      .subVectors(controls.object.position, controls.target)
      .normalize();
    controls.object.position.copy(controls.target).addScaledVector(dir, targetDist);
    controls.update();
  }, [zoom]);

  const handleControlsChange = () => {
    const controls = controlsRef.current;
    if (!controls) return;
    isSyncingRef.current = true;
    const dist = controls.object.position.distanceTo(controls.target);
    const currentZoom = THREE.MathUtils.clamp(
      (dist - MIN_DISTANCE) / (MAX_DISTANCE - MIN_DISTANCE),
      0,
      1
    );
    onZoomSync(currentZoom);
    requestAnimationFrame(() => {
      isSyncingRef.current = false;
    });
  };

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [3.2, 2.0, 3.6], fov: 40, near: 0.05, far: 200 }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: isLight ? 1.15 : 1.05,
      }}
      className="h-full w-full"
    >
      <color attach="background" args={[isLight ? "#f4f4f5" : "#090b0f"]} />

      <Environment resolution={256} environmentIntensity={isLight ? 0.9 : 0.65}>
        <Lightformer form="rect" intensity={2} position={[0, 5, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[10, 10, 1]} />
        <Lightformer form="rect" intensity={1.2} position={[-5, 2, 3]} rotation={[0, Math.PI / 2, 0]} scale={[6, 4, 1]} color="#93c5fd" />
        <Lightformer form="rect" intensity={1.2} position={[5, 2, -3]} rotation={[0, -Math.PI / 2, 0]} scale={[6, 4, 1]} color="#fde68a" />
      </Environment>

      <directionalLight
        position={[5, 8, 5]}
        intensity={isLight ? 1.8 : 1.5}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-bias={-0.0002}
        shadow-camera-near={0.5}
        shadow-camera-far={25}
        shadow-camera-left={-4}
        shadow-camera-right={4}
        shadow-camera-top={4}
        shadow-camera-bottom={-4}
      />

      <directionalLight position={[-4, 3, -3]} intensity={0.45} color="#93c5fd" />
      <directionalLight position={[0, 4, -5]} intensity={0.55} color="#fde68a" />
      <ambientLight intensity={isLight ? 0.45 : 0.25} />

      <Suspense fallback={null}>
        {modelUrl ? (
          <LoadedGltfModel url={modelUrl} />
        ) : (
          <DefaultHydroponicModel
            growthStage={growthStage}
            healthScore={healthScore}
          />
        )}
      </Suspense>

      <ContactShadows
        position={[0, -0.95, 0]}
        opacity={isLight ? 0.35 : 0.55}
        scale={10}
        blur={2.2}
        far={4}
        color="#000000"
      />

      <OrbitControls
        ref={controlsRef}
        makeDefault
        target={[0, 0, 0]}
        onStart={() => setIsUserInteracting(true)}
        onEnd={() => setIsUserInteracting(false)}
        onChange={handleControlsChange}
        enableDamping
        dampingFactor={0.06}
        autoRotate={autoRotate && !isUserInteracting}
        autoRotateSpeed={1.2}
        minDistance={MIN_DISTANCE}
        maxDistance={MAX_DISTANCE}
      />
    </Canvas>
  );
}
