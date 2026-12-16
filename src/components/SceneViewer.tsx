"use client";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Center,
  Environment,
  OrbitControls,
  useGLTF,
} from "@react-three/drei";
import * as THREE from "three";
import { DRACOLoader } from "three-stdlib";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

interface SceneViewerProps {
  modelUrl: string | null;
  autoRotate: boolean;
  zoom: number;
  growthStage: number; // 1..4
  healthScore: number; // 0..100
  onZoomSync: (zoom: number) => void;
}

const SUN_ELEVATION_DEG = 45;
const SUN_AZIMUTH_DEG = 60;
const SUN_DISTANCE = 10;
const SUN_POSITION_VEC = new THREE.Vector3().setFromSphericalCoords(
  SUN_DISTANCE,
  THREE.MathUtils.degToRad(90 - SUN_ELEVATION_DEG),
  THREE.MathUtils.degToRad(SUN_AZIMUTH_DEG)
);
const SUN_POSITION: [number, number, number] = [
  SUN_POSITION_VEC.x,
  SUN_POSITION_VEC.y,
  SUN_POSITION_VEC.z,
];
const SUN_DIRECTION = SUN_POSITION_VEC.clone().normalize();

const PERLIN_NOISE_GLSL = `
vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}
vec3 fade(vec3 t) {return t*t*t*(t*(t*6.0-15.0)+10.0);}
float cnoise(vec3 P){
  vec3 Pi0 = floor(P); vec3 Pi1 = Pi0 + vec3(1.0); Pi0 = mod(Pi0, 289.0); Pi1 = mod(Pi1, 289.0);
  vec3 Pf0 = fract(P); vec3 Pf1 = Pf0 - vec3(1.0);
  vec4 ix = vec4(Pi0.x, Pi1.x, Pi0.x, Pi1.x); vec4 iy = vec4(Pi0.yy, Pi1.yy);
  vec4 iz0 = Pi0.zzzz; vec4 iz1 = Pi1.zzzz;
  vec4 ixy = permute(permute(ix) + iy); vec4 ixy0 = permute(ixy + iz0); vec4 ixy1 = permute(ixy + iz1);
  vec4 gx0 = ixy0 / 7.0; vec4 gy0 = fract(floor(gx0) / 7.0) - 0.5; gx0 = fract(gx0);
  vec4 gz0 = vec4(0.5) - abs(gx0) - abs(gy0); vec4 sz0 = step(gz0, vec4(0.0));
  gx0 -= sz0 * (step(0.0, gx0) - 0.5); gy0 -= sz0 * (step(0.0, gy0) - 0.5);
  vec4 gx1 = ixy1 / 7.0; vec4 gy1 = fract(floor(gx1) / 7.0) - 0.5; gx1 = fract(gx1);
  vec4 gz1 = vec4(0.5) - abs(gx1) - abs(gy1); vec4 sz1 = step(gz1, vec4(0.0));
  gx1 -= sz1 * (step(0.0, gx1) - 0.5); gy1 -= sz1 * (step(0.0, gy1) - 0.5);
  vec3 g000 = vec3(gx0.x,gy0.x,gz0.x); vec3 g100 = vec3(gx0.y,gy0.y,gz0.y);
  vec3 g010 = vec3(gx0.z,gy0.z,gz0.z); vec3 g110 = vec3(gx0.w,gy0.w,gz0.w);
  vec3 g001 = vec3(gx1.x,gy1.x,gz1.x); vec3 g101 = vec3(gx1.y,gy1.y,gz1.y);
  vec3 g011 = vec3(gx1.z,gy1.z,gz1.z); vec3 g111 = vec3(gx1.w,gy1.w,gz1.w);
  vec4 norm0 = taylorInvSqrt(vec4(dot(g000, g000), dot(g010, g010), dot(g100, g100), dot(g110, g110)));
  g000 *= norm0.x; g010 *= norm0.y; g100 *= norm0.z; g110 *= norm0.w;
  vec4 norm1 = taylorInvSqrt(vec4(dot(g001, g001), dot(g011, g011), dot(g101, g101), dot(g111, g111)));
  g001 *= norm1.x; g011 *= norm1.y; g101 *= norm1.z; g111 *= norm1.w;
  float n000 = dot(g000, Pf0); float n100 = dot(g100, vec3(Pf1.x, Pf0.yz));
  float n010 = dot(g010, vec3(Pf0.x, Pf1.y, Pf0.z)); float n110 = dot(g110, vec3(Pf1.xy, Pf0.z));
  float n001 = dot(g001, vec3(Pf0.xy, Pf1.z)); float n101 = dot(g101, vec3(Pf1.x, Pf0.y, Pf1.z));
  float n011 = dot(g011, vec3(Pf0.x, Pf1.yz)); float n111 = dot(g111, Pf1);
  vec3 fade_xyz = fade(Pf0); vec4 n_z = mix(vec4(n000, n100, n010, n110), vec4(n001, n101, n011, n111), fade_xyz.z);
  vec2 n_yz = mix(n_z.xy, n_z.zw, fade_xyz.y); float n_xyz = mix(n_yz.x, n_yz.y, fade_xyz.x);
  return 2.2 * n_xyz;
}`;

const GET_SHADOW_GLSL = `
float shadow = 1.0;
#if ( NUM_DIR_LIGHT_SHADOWS > 0 )
  shadow = getShadow(
    directionalShadowMap[ 0 ],
    directionalLightShadows[ 0 ].shadowMapSize,
    directionalLightShadows[ 0 ].shadowIntensity,
    directionalLightShadows[ 0 ].shadowBias,
    directionalLightShadows[ 0 ].shadowRadius,
    vDirectionalShadowCoord[ 0 ]
  );
#endif`;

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
function rawHexColor(hex: number): THREE.Color {
  const c = new THREE.Color();
  c.r = ((hex >> 16) & 255) / 255;
  c.g = ((hex >> 8) & 255) / 255;
  c.b = (hex & 255) / 255;
  return c;
}

function LoadedGltfModel({
  url,
  healthScore,
  autoRotate,
  isUserInteracting,
}: {
  url: string;
  healthScore: number;
  autoRotate: boolean;
  isUserInteracting: boolean;
}) {
  const { scene } = useGLTF(url, true, true, (loader) => {
    loader.setDRACOLoader(dracoLoader);
    loader.setMeshoptDecoder(MeshoptDecoder);
  });
  const windTimeRef = useRef({ value: 0 });
  const litColorRef = useRef({ value: new THREE.Color(0x21ff08) });

  useEffect(() => {
    const healthy = new THREE.Color(0x21ff08);
    const stressed = new THREE.Color(0xeab308);
    const severe = new THREE.Color(0xa16207);
    if (healthScore >= 80) {
      litColorRef.current.value.copy(healthy);
    } else if (healthScore >= 50) {
      litColorRef.current.value.copy(stressed).lerp(healthy, (healthScore - 50) / 30);
    } else {
      litColorRef.current.value.copy(severe).lerp(stressed, healthScore / 50);
    }
  }, [healthScore]);

  const { clonedScene, canopyCenterTargets } = useMemo(() => {
    const clone = scene.clone(true);
    const treeBox = new THREE.Box3();
    clone.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const lower = mesh.name.toLowerCase();
      if (lower.includes("landscape") || lower.includes("grass")) {
        mesh.visible = false;
      } else {
        treeBox.expandByObject(mesh);
      }
    });
    const box = treeBox.isEmpty() ? new THREE.Box3().setFromObject(clone) : treeBox;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const normScale = 2.5 / maxDim;
    clone.scale.setScalar(normScale);
    clone.position.set(-center.x * normScale, -center.y * normScale, -center.z * normScale);
    clone.updateMatrixWorld(true);

    const centerTargets: Array<{ mesh: THREE.Mesh; uniform: { value: THREE.Vector3 } }> = [];

    const createGrassMaterial = (srcMat: THREE.Material) => {
      const mapTex = "map" in srcMat ? (srcMat as THREE.MeshStandardMaterial).map : null;
      const grassMat = new THREE.MeshLambertMaterial({
        map: mapTex,
        side: THREE.DoubleSide,
        transparent: true,
        alphaTest: 0.5,
        depthWrite: true,
      });
      grassMat.customProgramCacheKey = () => "fluffytree-grass";
      grassMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = windTimeRef.current;
        shader.uniforms.uWindStrength = { value: 0.06 };
        shader.uniforms.uWindSpeed = { value: 1.2 };
        shader.uniforms.uWindDirection = { value: new THREE.Vector2(0.8, 0.6) };
        shader.uniforms.uBaseColor = { value: rawHexColor(0x009b00) };
        shader.uniforms.uTipColor = { value: rawHexColor(0x00ff4a) };
        shader.uniforms.uShadowDarkness = { value: 0.3 };

        shader.vertexShader =
          `uniform float uTime;
          uniform float uWindStrength;
          uniform float uWindSpeed;
          uniform vec2 uWindDirection;
          varying vec2 vGrassUv;\n` +
          shader.vertexShader
            .replace(
              "#include <uv_vertex>",
              `#include <uv_vertex>
              vGrassUv = uv;`
            )
            .replace(
              "#include <begin_vertex>",
              `#include <begin_vertex>
              float swayFactor = 1.0 - uv.y;
              float windStrengthAtPoint = sin(position.x * 0.5 + uTime * uWindSpeed) + sin(position.z * 0.3 + uTime * uWindSpeed * 0.7);
              float displacement = windStrengthAtPoint * uWindStrength * swayFactor;
              transformed.xz += normalize(uWindDirection) * displacement;`
            );

        shader.fragmentShader =
          `uniform vec3 uBaseColor;
          uniform vec3 uTipColor;
          uniform float uShadowDarkness;
          varying vec2 vGrassUv;\n` +
          shader.fragmentShader.replace(
            "#include <dithering_fragment>",
            `#ifdef USE_MAP
              vec4 textureColor = texture2D(map, vGrassUv);
              float finalAlpha = step(alphaTest, textureColor.a);
              if (finalAlpha < 0.5) discard;
              vec3 grassGradientColor = mix(uBaseColor, uTipColor, 1.0 - vGrassUv.y);
              vec3 lighting = gl_FragColor.rgb / max(textureColor.rgb, vec3(0.001));
              vec3 litGrassColor = grassGradientColor * lighting;
              ${GET_SHADOW_GLSL}
              vec3 finalColor = mix(litGrassColor * uShadowDarkness, litGrassColor, shadow);
              gl_FragColor = vec4(finalColor, finalAlpha);
            #endif
            #include <dithering_fragment>`
          );
      };
      return grassMat;
    };

    const createCanopyMaterial = (mesh: THREE.Mesh, srcMat: THREE.Material) => {
      mesh.geometry.computeBoundingBox();
      const treeCenter = new THREE.Vector3();
      mesh.geometry.boundingBox?.getCenter(treeCenter);
      treeCenter.applyMatrix4(mesh.matrixWorld);
      const uTreeCenter = { value: treeCenter };
      centerTargets.push({ mesh, uniform: uTreeCenter });

      const mapTex = "map" in srcMat ? (srcMat as THREE.MeshStandardMaterial).map : null;
      const leafMat = new THREE.MeshLambertMaterial({
        alphaMap: mapTex,
        side: THREE.DoubleSide,
        alphaTest: 0.5,
        depthWrite: true,
      });
      leafMat.customProgramCacheKey = () => "fluffytree-canopy";
      leafMat.onBeforeCompile = (shader) => {
        shader.uniforms.uLightDirection = { value: SUN_DIRECTION.clone() };
        shader.uniforms.uTreeCenter = uTreeCenter;
        shader.uniforms.uGradientStart = { value: -1.0 };
        shader.uniforms.uGradientEnd = { value: 2.7 };
        shader.uniforms.uLitColor = litColorRef.current;
        shader.uniforms.uShadowColor = { value: new THREE.Color(0x001d33) };
        shader.uniforms.uHighlightColor = { value: new THREE.Color(0x8cff00) };
        shader.uniforms.uHighlightStart = { value: 0.5 };
        shader.uniforms.uHighlightEnd = { value: 1.8 };
        shader.uniforms.uLeafShadowDarkness = { value: 0.2 };
        shader.uniforms.uTime = windTimeRef.current;
        shader.uniforms.uWindStrength = { value: 0.05 };
        shader.uniforms.uWindFrequency = { value: 5.0 };
        shader.uniforms.uWindSpeed = { value: 0.4 };

        shader.vertexShader =
          `varying vec3 vCanopyWorldPos;
          uniform float uTime;
          uniform float uWindStrength;
          uniform float uWindFrequency;
          uniform float uWindSpeed;
          ${PERLIN_NOISE_GLSL}\n` +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            float time = uTime * uWindSpeed;
            float noise = cnoise(vec3(position.x * uWindFrequency, position.y * uWindFrequency, time));
            vec3 windDirection = vec3(1.0, 0.0, 1.0);
            float displacement = noise * uWindStrength * (position.y / 8.0);
            transformed.xyz += normalize(windDirection) * displacement;
            vCanopyWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
          );

        shader.fragmentShader =
          `varying vec3 vCanopyWorldPos;
          uniform vec3 uLightDirection;
          uniform vec3 uTreeCenter;
          uniform float uGradientStart;
          uniform float uGradientEnd;
          uniform vec3 uLitColor;
          uniform vec3 uShadowColor;
          uniform vec3 uHighlightColor;
          uniform float uHighlightStart;
          uniform float uHighlightEnd;
          uniform float uLeafShadowDarkness;\n` +
          shader.fragmentShader
            .replace(
              "#include <color_fragment>",
              `#include <color_fragment>
              ${GET_SHADOW_GLSL}
              vec3 fromCenterToSurface = normalize(vCanopyWorldPos - uTreeCenter);
              float lightAlignment = dot(fromCenterToSurface, uLightDirection);
              float baseGradientFactor = smoothstep(uGradientStart, uGradientEnd, lightAlignment);
              vec3 baseColor = mix(uShadowColor, uLitColor, baseGradientFactor);
              float highlightFactor = smoothstep(uHighlightStart, uHighlightEnd, lightAlignment);
              vec3 gradientColor = mix(baseColor, uHighlightColor, highlightFactor);
              vec3 finalShadowedColor = mix(gradientColor * uLeafShadowDarkness, gradientColor, shadow);
              diffuseColor.rgb = finalShadowedColor;`
            )
            .replace(
              "#include <normal_fragment_begin>",
              `#include <normal_fragment_begin>
              vec3 worldUp = vec3(0.0, 1.0, 0.0);
              vec3 viewUp = normalize(mat3(viewMatrix) * worldUp);
              normal = viewUp;`
            );
      };
      return leafMat;
    };

    const createOpaqueShadowMaterial = (srcMat: THREE.Material) => {
      const clonedMat = srcMat.clone();
      clonedMat.side = THREE.FrontSide;
      clonedMat.customProgramCacheKey = () => "fluffytree-opaque-shadow";
      clonedMat.onBeforeCompile = (shader) => {
        shader.uniforms.uShadowDarkness = { value: 0.2 };
        shader.fragmentShader =
          `uniform float uShadowDarkness;\n` +
          shader.fragmentShader.replace(
            "#include <tonemapping_fragment>",
            `${GET_SHADOW_GLSL}
            vec3 colorAfterHDRI = gl_FragColor.rgb;
            gl_FragColor.rgb = mix(colorAfterHDRI * uShadowDarkness, colorAfterHDRI, shadow);
            #include <tonemapping_fragment>`
          );
      };
      return clonedMat;
    };

    clone.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      const srcMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = srcMats.map((mat) => {
        if (!mat) return mat;
        const name = (mesh.name + " " + mat.name).toLowerCase();
        const isGrass = mesh.name === "Landscape005_1" || name.includes("grass");
        const isLeaf =
          !isGrass &&
          (mesh.name.startsWith("NOVA_COPA") ||
            name.includes("copa") ||
            name.includes("leaf") ||
            name.includes("leaves") ||
            name.includes("foliage"));

        if (isGrass) return createGrassMaterial(mat);
        if (isLeaf) return createCanopyMaterial(mesh, mat);
        return createOpaqueShadowMaterial(mat);
      });

      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    });

    return { clonedScene: clone, canopyCenterTargets: centerTargets };
  }, [scene]);

  useEffect(() => {
    clonedScene.updateMatrixWorld(true);
    for (const { mesh, uniform } of canopyCenterTargets) {
      mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        mesh.geometry.boundingBox.getCenter(uniform.value);
        uniform.value.applyMatrix4(mesh.matrixWorld);
      }
    }
  }, [clonedScene, canopyCenterTargets]);

  useFrame((_, delta) => {
    if (autoRotate || isUserInteracting) {
      windTimeRef.current.value += Math.min(delta, 0.1);
    }
  });

  useEffect(() => {
    return () => {
      disposeObject3D(clonedScene);
    };
  }, [clonedScene]);

  return <primitive object={clonedScene} />;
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

  const targetScale = 0.55 + (growthStage - 1) * 0.2;
  const leafCount = 12 + growthStage * 4;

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
            const angle = idx * 2.39996; // golden angle for natural fluffy phyllotaxis
            const layer = idx / leafCount;
            const radius = 0.08 + (1 - layer) * 0.24;
            const yOffset = 0.28 + layer * 0.45;
            return (
              <group
                key={idx}
                position={[0, yOffset, 0]}
                rotation={[0.25 - layer * 0.15, angle, 0.2]}
              >
                <mesh
                  position={[radius, 0.06, 0]}
                  scale={[1.25, 0.55, 0.95]}
                  castShadow
                  receiveShadow
                >
                  <sphereGeometry args={[0.18, 16, 12]} />
                  <meshStandardMaterial
                    ref={(el) => {
                      if (el) leafMatsRef.current[idx] = el;
                    }}
                    color="#4ade80"
                    roughness={0.78}
                    metalness={0.0}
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
function DemandDriver({
  autoRotate,
  zoom,
  growthStage,
  healthScore,
  modelUrl,
}: {
  autoRotate: boolean;
  zoom: number;
  growthStage: number;
  healthScore: number;
  modelUrl: string | null;
}) {
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    invalidate();
    const id = setInterval(invalidate, 33);
    const stop = setTimeout(() => clearInterval(id), 350);
    return () => {
      clearInterval(id);
      clearTimeout(stop);
    };
  }, [zoom, growthStage, healthScore, modelUrl, invalidate]);

  useEffect(() => {
    if (!autoRotate) return;
    const id = setInterval(invalidate, 33); // ~30 FPS cap while auto-rotating
    return () => clearInterval(id);
  }, [autoRotate, invalidate]);

  return null;
}

export default function SceneViewer({
  modelUrl,
  autoRotate,
  zoom,
  growthStage,
  healthScore,
  onZoomSync,
}: SceneViewerProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const isSyncingRef = useRef(false);
  const [isUserInteracting, setIsUserInteracting] = useState(false);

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
      frameloop="demand"
      shadows
      dpr={[1, 2]}
      camera={{ position: [2.2, 1.35, -0.5], fov: 55, near: 0.05, far: 200 }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.0,
      }}
      className="h-full w-full"
    >
      <color attach="background" args={["#87CEEB"]} />
      <fogExp2 attach="fog" args={["#87CEEB", 0.045]} />
      <DemandDriver
        autoRotate={autoRotate}
        zoom={zoom}
        growthStage={growthStage}
        healthScore={healthScore}
        modelUrl={modelUrl}
      />

      <Environment files="/assets/golden_gate_hills_1k.hdr" environmentIntensity={0.5} />

      <directionalLight
        position={SUN_POSITION}
        intensity={1.45}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-bias={-0.0002}
        shadow-camera-near={0.5}
        shadow-camera-far={30}
        shadow-camera-left={-4}
        shadow-camera-right={4}
        shadow-camera-top={4}
        shadow-camera-bottom={-4}
      />

      <hemisphereLight args={["#bae6fd", "#365314", 0.55]} />
      <directionalLight position={[-4.5, 4.0, -5.0]} intensity={0.75} color="#fef08a" />
      <ambientLight intensity={0.95} />

      <Suspense fallback={<DefaultHydroponicModel growthStage={growthStage} healthScore={healthScore} />}>
        <LoadedGltfModel
          url={modelUrl ?? "/assets/landscape-glb.glb"}
          healthScore={healthScore}
          autoRotate={autoRotate}
          isUserInteracting={isUserInteracting}
        />
      </Suspense>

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
