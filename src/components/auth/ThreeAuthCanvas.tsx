import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { AuthMode } from '../../lib/auth/authClient';

export interface ThreeAuthCanvasProps {
  cursorRef: React.MutableRefObject<{ x: number; y: number }>;
  authMode: AuthMode;
  authPulseKey: number;
  reducedMotion: boolean;
}

const AUTH_BACKDROP = '/src/assets/images/nexus_auth_backdrop_1795953188347.jpg';

function detectWebGLProfile(): { supported: boolean; isSoftwareGl: boolean } {
  if (typeof window === 'undefined') {
    return { supported: false, isSoftwareGl: false };
  }
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') as WebGL2RenderingContext | null;
  if (!gl) {
    return { supported: false, isSoftwareGl: false };
  }
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
  const isSoftwareGl = /swiftshader|llvmpipe|softpipe|software rasterizer|mesa offscreen/i.test(
    rendererName
  );
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return { supported: true, isSoftwareGl };
}

function createParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(224, 231, 255, 1)');
    grad.addColorStop(0.35, 'rgba(129, 140, 248, 0.72)');
    grad.addColorStop(0.7, 'rgba(56, 189, 248, 0.16)');
    grad.addColorStop(1, 'rgba(9, 11, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function StaticArchitecturalFallback({ authMode }: { authMode: AuthMode }) {
  const accentColor =
    authMode === 'signup'
      ? 'rgba(14, 165, 233, 0.22)'
      : authMode === 'forgot'
      ? 'rgba(245, 158, 11, 0.18)'
      : 'rgba(99, 102, 241, 0.24)';

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#090B10] pointer-events-none select-none">
      <img
        src={AUTH_BACKDROP}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover opacity-35"
      />
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{
          background: `radial-gradient(circle at 28% 48%, ${accentColor}, transparent 54%), radial-gradient(circle at 75% 22%, rgba(79, 70, 229, 0.14), transparent 45%), linear-gradient(135deg, rgba(9, 11, 16, 0.72) 0%, rgba(9, 11, 16, 0.92) 70%, #090B10 100%)`,
        }}
      />
      <svg
        viewBox="0 0 800 800"
        className="hidden lg:block absolute left-[6%] top-1/2 -translate-y-1/2 w-[520px] h-[520px] opacity-30"
        aria-hidden="true"
      >
        <circle cx="400" cy="400" r="290" fill="none" stroke="#4F46E5" strokeWidth="1.2" strokeDasharray="8 10" />
        <circle cx="400" cy="400" r="220" fill="none" stroke="#818CF8" strokeWidth="1" opacity="0.65" />
        <polygon points="400,190 582,400 400,610 218,400" fill="none" stroke="#6366F1" strokeWidth="1.2" />
      </svg>
    </div>
  );
}

export function ThreeAuthCanvas({
  cursorRef,
  authMode,
  authPulseKey,
  reducedMotion,
}: ThreeAuthCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<AuthMode>(authMode);
  const pulseImpulseRef = useRef(0);
  const [fallbackActive, setFallbackActive] = useState(false);

  useEffect(() => {
    modeRef.current = authMode;
    pulseImpulseRef.current = Math.min(1.4, pulseImpulseRef.current + 0.55);
  }, [authMode]);

  useEffect(() => {
    if (authPulseKey > 0) {
      pulseImpulseRef.current = Math.min(2.2, pulseImpulseRef.current + 1.15);
    }
  }, [authPulseKey]);

  useEffect(() => {
    if (reducedMotion) {
      setFallbackActive(true);
      return;
    }

    const container = mountRef.current;
    if (!container) return;

    const { supported, isSoftwareGl } = detectWebGLProfile();
    if (!supported) {
      setFallbackActive(true);
      return;
    }
    setFallbackActive(false);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      textures.push(t);
      return t;
    };

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const isCompactViewport = width < 1024;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090b10);
    scene.fog = new THREE.FogExp2(0x090b10, 0.036);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.15, 9.6);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setFallbackActive(true);
      return;
    }

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    // Studio reflection environment for brushed titanium & glass materials
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();

    // Lighting rig: hemisphere + warm key + cursor indigo rim + sky fill
    const hemiLight = new THREE.HemisphereLight(0xa5b4fc, 0x090b10, 0.68);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfef3c7, 1.9);
    keyLight.position.set(5, 6.5, 6);
    scene.add(keyLight);

    const cursorRimLight = new THREE.PointLight(0x6366f1, 16, 22, 1.8);
    cursorRimLight.position.set(-2.5, 1.8, 4.2);
    scene.add(cursorRimLight);

    const fillLight = new THREE.PointLight(0x0ea5e9, 8.5, 20, 1.8);
    fillLight.position.set(-5.2, -3.0, 2.5);
    scene.add(fillLight);

    // Layer 1: Custom GLSL atmospheric wave backdrop
    const backdropUniforms = {
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uAccent: { value: new THREE.Color(0x4f46e5) },
    };
    const backdropMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: backdropUniforms,
        depthWrite: false,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying float vElevation;
          uniform float uTime;
          uniform vec2 uPointer;

          void main() {
            vUv = uv;
            vec3 pos = position;
            float waveA = sin(pos.x * 0.28 + uTime * 0.35 + uPointer.x * 0.8) * 0.42;
            float waveB = cos(pos.y * 0.34 - uTime * 0.25 + uPointer.y * 0.6) * 0.32;
            pos.z += waveA + waveB;
            vElevation = waveA + waveB;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          varying float vElevation;
          uniform float uTime;
          uniform vec2 uPointer;
          uniform vec3 uAccent;

          void main() {
            vec3 obsidian = vec3(0.035, 0.043, 0.063);
            vec3 deepSlate = vec3(0.068, 0.082, 0.129);
            float ridge = smoothstep(-0.35, 0.65, vElevation);
            float ribbon = smoothstep(0.45, 0.96, sin(vUv.x * 8.0 - uTime * 0.22 + vUv.y * 4.5) * 0.5 + 0.5);
            vec2 center = vec2(0.32 + uPointer.x * 0.06, 0.52 + uPointer.y * 0.06);
            float halo = exp(-distance(vUv, center) * 2.55);

            vec3 col = mix(obsidian, deepSlate, ridge * 0.85);
            col += uAccent * halo * 0.34;
            col += uAccent * ribbon * ridge * 0.09;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    const backdropMesh = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(40, 26, isSoftwareGl ? 24 : 52, isSoftwareGl ? 18 : 36)),
      backdropMat
    );
    backdropMesh.position.set(0, 0, -11.5);
    scene.add(backdropMesh);

    // Layer 2: Composite 9-part Nexus architectural monument
    const monument = new THREE.Group();
    const layoutTargetX = isCompactViewport ? 0 : -2.35;
    const layoutTargetY = isCompactViewport ? 1.15 : 0.05;
    const layoutTargetScale = isCompactViewport ? 0.72 : 1.0;
    monument.position.set(layoutTargetX, layoutTargetY, 0);
    monument.scale.setScalar(layoutTargetScale);
    scene.add(monument);

    // 1. Outer brushed titanium gyroscope ring
    const titaniumMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e2433,
        metalness: 0.92,
        roughness: 0.24,
      })
    );
    const outerRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.55, 0.044, 24, 128)), titaniumMat);
    outerRing.rotation.x = Math.PI * 0.36;
    outerRing.rotation.y = Math.PI * 0.14;
    monument.add(outerRing);

    // 2. Machined bracket nodes mounted onto the outer ring
    const bracketMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        metalness: 0.88,
        roughness: 0.28,
      })
    );
    const bracketGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.075, 0.12));
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2;
      const bracket = new THREE.Mesh(bracketGeo, bracketMat);
      bracket.position.set(Math.cos(angle) * 2.55, Math.sin(angle) * 2.55, 0);
      bracket.rotation.z = angle;
      outerRing.add(bracket);
    }

    // 3. Middle anodized indigo gimbal ring
    const gimbalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3730a3,
        metalness: 0.86,
        roughness: 0.2,
        emissive: 0x1e1b4b,
        emissiveIntensity: 0.45,
      })
    );
    const innerRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.98, 0.03, 20, 108)), gimbalMat);
    innerRing.rotation.x = -Math.PI * 0.28;
    innerRing.rotation.z = Math.PI * 0.18;
    monument.add(innerRing);

    // 4. Faceted wireframe architectural cage
    const cageMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x818cf8,
        wireframe: true,
        transparent: true,
        opacity: 0.34,
      })
    );
    const cageMesh = new THREE.Mesh(trackGeo(new THREE.IcosahedronGeometry(1.36, 1)), cageMat);
    monument.add(cageMesh);

    // 5. Central crystalline Nexus prism core
    const coreMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x4f46e5,
        metalness: 0.18,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        reflectivity: 0.95,
        emissive: 0x312e81,
        emissiveIntensity: 0.65,
      })
    );
    const corePrism = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.88, 0)), coreMat);
    monument.add(corePrism);

    // 6. Custom Fresnel energy shell surrounding the prism core
    const fresnelUniforms = {
      uColor: { value: new THREE.Color(0x818cf8) },
      uTime: { value: 0 },
    };
    const fresnelMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: fresnelUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPosition.xyz);
            gl_Position = projectionMatrix * mvPosition;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vNormal;
          varying vec3 vViewDir;
          uniform vec3 uColor;
          uniform float uTime;
          void main() {
            float fresnel = pow(1.0 - max(dot(vNormal, vViewDir), 0.0), 2.8);
            float breath = 0.85 + 0.15 * sin(uTime * 1.4);
            gl_FragColor = vec4(uColor, fresnel * 0.52 * breath);
          }
        `,
      })
    );
    const fresnelShell = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1.06, 32, 32)), fresnelMat);
    monument.add(fresnelShell);

    // 7. Volumetric crossed atmospheric light shafts (pure shader alpha falloff)
    const rayMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uRayColor: { value: new THREE.Color(0x6366f1) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPosition.xyz);
            gl_Position = projectionMatrix * mvPosition;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          uniform vec3 uRayColor;
          void main() {
            float verticalFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
            float edgeSoft = pow(abs(dot(vNormal, vViewDir)), 1.6);
            float alpha = verticalFade * edgeSoft * 0.11;
            gl_FragColor = vec4(uRayColor, alpha);
          }
        `,
      })
    );
    const rayGeo = trackGeo(new THREE.CylinderGeometry(0.18, 2.4, 9.5, 24, 1, true));
    const rayBeamA = new THREE.Mesh(rayGeo, rayMat);
    rayBeamA.position.set(0.1, 0.5, -1.1);
    rayBeamA.rotation.z = -0.34;
    monument.add(rayBeamA);

    const rayBeamB = new THREE.Mesh(rayGeo, rayMat);
    rayBeamB.position.set(-0.2, -0.35, -1.4);
    rayBeamB.rotation.z = 0.42;
    monument.add(rayBeamB);

    // 8. Orbital precision satellites attached cleanly to the gimbal ring
    const satMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe0e7ff,
        emissive: 0x6366f1,
        emissiveIntensity: 1.1,
        metalness: 0.4,
        roughness: 0.2,
      })
    );
    const satGeo = trackGeo(new THREE.SphereGeometry(0.068, 16, 16));
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const sat = new THREE.Mesh(satGeo, satMat);
      sat.position.set(Math.cos(a) * 1.98, Math.sin(a) * 1.98, 0);
      innerRing.add(sat);
    }

    // 9. Floating atmospheric particle field
    const particleCount = isSoftwareGl || isCompactViewport ? 140 : 280;
    const pPositions = new Float32Array(particleCount * 3);
    const pSpeeds = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      pPositions[i * 3] = (Math.random() - 0.5) * 18;
      pPositions[i * 3 + 1] = (Math.random() - 0.5) * 11;
      pPositions[i * 3 + 2] = (Math.random() - 0.5) * 9 - 1.5;
      pSpeeds[i] = 0.2 + Math.random() * 0.5;
    }
    const particleGeo = trackGeo(new THREE.BufferGeometry());
    particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const particleTex = trackTex(createParticleTexture());
    const particleMat = trackMat(
      new THREE.PointsMaterial({
        size: 0.14,
        map: particleTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const _targetColor = new THREE.Color();
    const _pointerSmoothed = new THREE.Vector2(0, 0);
    let lastTs = performance.now();
    let elapsed = 0;
    let disposed = false;
    let rafId = 0;
    let timerId = 0;

    let currentLayoutX = layoutTargetX;
    let currentLayoutY = layoutTargetY;
    let currentLayoutScale = layoutTargetScale;

    let resizeRafId = 0;
    const applyResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    const handleResize = () => {
      if (disposed) return;
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        applyResize();
      });
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);
    window.addEventListener('resize', handleResize);

    const scheduleAfterDraw = (fn: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          const poll = () => {
            if (disposed) {
              gl.deleteSync(sync);
              return;
            }
            const status = gl.clientWaitSync(sync, 0, 0);
            if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
              gl.deleteSync(sync);
              fn();
            } else {
              timerId = window.setTimeout(poll, 16);
            }
          };
          timerId = window.setTimeout(poll, 0);
          return;
        }
      }
      timerId = window.setTimeout(fn, 33);
    };

    const tick = () => {
      if (disposed) return;
      if (document.hidden) {
        lastTs = performance.now();
        if (isSoftwareGl) {
          timerId = window.setTimeout(tick, 180);
        } else {
          rafId = requestAnimationFrame(tick);
        }
        return;
      }

      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      elapsed += dt;

      const w = container.clientWidth || window.innerWidth;
      const compactNow = w < 1024;
      const targetX = compactNow ? 0 : -2.35;
      const targetY = compactNow ? 1.15 : 0.05;
      const targetScale = compactNow ? 0.72 : 1.0;

      currentLayoutX = THREE.MathUtils.damp(currentLayoutX, targetX, 5, dt);
      currentLayoutY = THREE.MathUtils.damp(currentLayoutY, targetY, 5, dt);
      currentLayoutScale = THREE.MathUtils.damp(currentLayoutScale, targetScale, 5, dt);

      const pointer = cursorRef.current;
      _pointerSmoothed.x = THREE.MathUtils.damp(_pointerSmoothed.x, pointer.x, 4.2, dt);
      _pointerSmoothed.y = THREE.MathUtils.damp(_pointerSmoothed.y, pointer.y, 4.2, dt);

      pulseImpulseRef.current = THREE.MathUtils.damp(pulseImpulseRef.current, 0, 2.8, dt);
      const speedBoost = 1 + pulseImpulseRef.current * 1.4;

      const mode = modeRef.current;
      if (mode === 'signup') {
        _targetColor.setHex(0x0ea5e9);
      } else if (mode === 'forgot') {
        _targetColor.setHex(0xf59e0b);
      } else {
        _targetColor.setHex(0x6366f1);
      }
      backdropUniforms.uAccent.value.lerp(_targetColor, Math.min(1, dt * 3.2));
      fresnelUniforms.uColor.value.lerp(_targetColor, Math.min(1, dt * 3.5));
      cursorRimLight.color.lerp(_targetColor, Math.min(1, dt * 3.5));
      rayMat.uniforms.uRayColor.value.lerp(_targetColor, Math.min(1, dt * 3.2));

      backdropUniforms.uTime.value = elapsed;
      backdropUniforms.uPointer.value.copy(_pointerSmoothed);
      fresnelUniforms.uTime.value = elapsed;

      // Smoothly rotate composite rings & prism
      outerRing.rotation.z += dt * 0.14 * speedBoost;
      innerRing.rotation.y -= dt * 0.24 * speedBoost;
      innerRing.rotation.x += dt * 0.06 * speedBoost;
      cageMesh.rotation.y += dt * 0.16 * speedBoost;
      cageMesh.rotation.x = Math.sin(elapsed * 0.25) * 0.18;
      corePrism.rotation.y -= dt * 0.38 * speedBoost;
      corePrism.rotation.x += dt * 0.19 * speedBoost;

      // Subtle breathing + cursor parallax on the monument
      monument.position.x = currentLayoutX + _pointerSmoothed.x * 0.24;
      monument.position.y = currentLayoutY + Math.sin(elapsed * 0.85) * 0.11 + _pointerSmoothed.y * 0.18;
      monument.scale.setScalar(currentLayoutScale);
      monument.rotation.y = THREE.MathUtils.damp(monument.rotation.y, _pointerSmoothed.x * 0.28, 4, dt);
      monument.rotation.x = THREE.MathUtils.damp(monument.rotation.x, -_pointerSmoothed.y * 0.2, 4, dt);

      // Camera subtle parallax + mode depth shift
      const targetCamZ = mode === 'signup' ? 9.2 : mode === 'forgot' ? 9.95 : 9.6;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _pointerSmoothed.x * 0.35, 3.5, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, 0.15 + _pointerSmoothed.y * 0.22, 3.5, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamZ, 3.5, dt);
      camera.lookAt(compactNow ? 0 : -0.65, 0, 0);

      // Move rim light interactively with pointer
      cursorRimLight.position.x = THREE.MathUtils.damp(
        cursorRimLight.position.x,
        -2.2 + _pointerSmoothed.x * 3.4,
        5,
        dt
      );
      cursorRimLight.position.y = THREE.MathUtils.damp(
        cursorRimLight.position.y,
        1.2 + _pointerSmoothed.y * 2.6,
        5,
        dt
      );

      // Gentle upward drift on ambient particles
      const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < particleCount; i++) {
        const yIdx = i * 3 + 1;
        arr[yIdx] += dt * pSpeeds[i] * 0.22;
        if (arr[yIdx] > 5.8) {
          arr[yIdx] = -5.8;
        }
      }
      posAttr.needsUpdate = true;
      particles.rotation.y = elapsed * 0.015 + _pointerSmoothed.x * 0.04;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        scheduleAfterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      tick();
    } else {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      window.clearTimeout(timerId);
      resizeObs.disconnect();
      window.removeEventListener('resize', handleResize);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [cursorRef, reducedMotion]);

  if (fallbackActive) {
    return <StaticArchitecturalFallback authMode={authMode} />;
  }

  return <div ref={mountRef} className="absolute inset-0 pointer-events-none" aria-hidden="true" />;
}
