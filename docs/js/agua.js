// agua.js — a água do lago: reflexo de verdade, ondulação e brilho do sol.
//
// O lago de um jardim japonês é um ESPELHO escuro: a ponte, as árvores e o
// céu aparecem nele, tremendo um pouco com a brisa. Para isso a cena é
// desenhada uma segunda vez, de uma câmera espelhada sob a superfície (o
// "reflexo planar"), numa textura de meia resolução. A água então mistura:
//
//   - o REFLEXO, distorcido pelas ondinhas (normais procedurais animadas);
//   - a cor FUNDA da água (verde-escuro), que aparece quando se olha de cima;
//   - quanto de cada um depende do ângulo (Fresnel): de lado, quase espelho;
//     de cima, dá para ver o fundo;
//   - e o brilho do SOL nas cristas das ondinhas.
//
// Se o aparelho estiver sofrendo (qualidade adaptativa baixa), o reflexo
// planar desliga e a água reflete só o céu — o lago continua bonito.

import * as THREE from 'three';

const VERT = /* glsl */ `
  uniform mat4 matrizTextura;
  varying vec4 vUvReflexo;
  varying vec3 vMundo;
  #include <fog_pars_vertex>
  void main() {
    vec4 mundo = modelMatrix * vec4(position, 1.0);
    vMundo = mundo.xyz;
    vUvReflexo = matrizTextura * vec4(position, 1.0);
    vec4 mvPosition = viewMatrix * mundo;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D tReflexo;
  uniform float usarReflexo;
  uniform float tempo;
  uniform vec3 corFunda;
  uniform vec3 corCeu;
  uniform vec3 solDir;
  uniform vec3 solCor;
  varying vec4 vUvReflexo;
  varying vec3 vMundo;
  #include <fog_pars_fragment>

  // ondinhas: soma de ondas em direções diferentes → inclinação (derivada)
  vec2 onda(vec2 p, vec2 d, float freq, float vel, float amp) {
    float f = dot(p, d) * freq + tempo * vel;
    return d * cos(f) * freq * amp;
  }

  void main() {
    vec2 p = vMundo.xz;
    vec2 g = vec2(0.0);
    g += onda(p, normalize(vec2(1.0, 0.3)), 1.7, 0.9, 0.010);
    g += onda(p, normalize(vec2(-0.4, 1.0)), 2.6, 1.3, 0.007);
    g += onda(p, normalize(vec2(0.7, -0.8)), 5.1, 2.1, 0.0035);
    g += onda(p, normalize(vec2(-1.0, -0.2)), 9.3, 2.9, 0.0018);
    vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

    vec3 v = normalize(cameraPosition - vMundo);
    float cosT = max(dot(n, v), 0.0);
    float fresnel = 0.12 + 0.88 * pow(1.0 - cosT, 4.0);

    // reflexo: a textura da câmera espelhada, deslocada pelas ondinhas
    vec2 uv = vUvReflexo.xy / vUvReflexo.w + n.xz * 0.035;
    vec3 refl = mix(corCeu, texture2D(tReflexo, uv).rgb, usarReflexo);

    // a água do lago é escura: o reflexo vem um pouco apagado
    vec3 c = mix(corFunda, refl * 0.82, clamp(fresnel + 0.22, 0.0, 1.0));
    // o brilho do sol nas cristas
    vec3 r = reflect(-v, n);
    float brilho = pow(max(dot(r, solDir), 0.0), 220.0);
    c += solCor * brilho * 2.2;

    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/**
 * @param {THREE.BufferGeometry} geometria - a forma do lago (no plano XY,
 *   como ShapeGeometry; a malha é girada para o chão)
 * @returns {{ mesh, refletir(renderer, cena, camera), luz({...}), definirQualidade(n), atualizar(t) }}
 */
export function criarAgua(geometria) {
  const alvo = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType });
  const matrizTextura = new THREE.Matrix4();
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        tReflexo: { value: null },
        matrizTextura: { value: matrizTextura },
        usarReflexo: { value: 1 },
        tempo: { value: 0 },
        corFunda: { value: new THREE.Color(0x14251f) },
        corCeu: { value: new THREE.Color(0xb9c2c6) },
        solDir: { value: new THREE.Vector3(-0.5, 0.6, 0.2).normalize() },
        solCor: { value: new THREE.Color(0xffffff) },
      },
    ]),
    vertexShader: VERT,
    fragmentShader: FRAG,
    fog: true,
  });
  mat.uniforms.tReflexo.value = alvo.texture;
  mat.uniforms.matrizTextura.value = matrizTextura;
  const mesh = new THREE.Mesh(geometria, mat);

  // --- o reflexo planar (a técnica do Reflector do Three.js, enxuta) --------
  const camEspelho = new THREE.PerspectiveCamera();
  const plano = new THREE.Plane();
  const normal = new THREE.Vector3();
  const posEspelho = new THREE.Vector3();
  const posCamera = new THREE.Vector3();
  const rot = new THREE.Matrix4();
  const olhar = new THREE.Vector3();
  const alvoV = new THREE.Vector3();
  const vista = new THREE.Vector3();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  let ligado = true;
  let escala = 0.5; // fração da resolução da tela

  function refletir(renderer, cena, camera) {
    if (!ligado || !mesh.parent || !visivel(mesh)) return;
    posEspelho.setFromMatrixPosition(mesh.matrixWorld);
    posCamera.setFromMatrixPosition(camera.matrixWorld);
    rot.extractRotation(mesh.matrixWorld);
    normal.set(0, 0, 1).applyMatrix4(rot); // a forma está no XY: a normal é +Z local
    vista.subVectors(posEspelho, posCamera);
    if (vista.dot(normal) > 0) return; // a câmera está embaixo d'água
    vista.reflect(normal).negate().add(posEspelho);

    rot.extractRotation(camera.matrixWorld);
    olhar.set(0, 0, -1).applyMatrix4(rot).add(posCamera);
    alvoV.subVectors(posEspelho, olhar).reflect(normal).negate().add(posEspelho);

    camEspelho.position.copy(vista);
    camEspelho.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
    camEspelho.lookAt(alvoV);
    camEspelho.far = camera.far;
    camEspelho.updateMatrixWorld();
    camEspelho.projectionMatrix.copy(camera.projectionMatrix);

    matrizTextura.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    matrizTextura.multiply(camEspelho.projectionMatrix);
    matrizTextura.multiply(camEspelho.matrixWorldInverse);
    matrizTextura.multiply(mesh.matrixWorld);

    // plano de corte oblíquo: nada abaixo da água entra no reflexo
    plano.setFromNormalAndCoplanarPoint(normal, posEspelho);
    plano.applyMatrix4(camEspelho.matrixWorldInverse);
    clip.set(plano.normal.x, plano.normal.y, plano.normal.z, plano.constant);
    const pm = camEspelho.projectionMatrix.elements;
    q.x = (Math.sign(clip.x) + pm[8]) / pm[0];
    q.y = (Math.sign(clip.y) + pm[9]) / pm[5];
    q.z = -1.0;
    q.w = (1.0 + pm[10]) / pm[14];
    clip.multiplyScalar(2.0 / clip.dot(q));
    pm[2] = clip.x;
    pm[6] = clip.y;
    pm[10] = clip.z + 1.0 - 0.003;
    pm[14] = clip.w;

    // tamanho do alvo acompanha a tela (meia resolução)
    const tam = renderer.getDrawingBufferSize(_tam);
    const w = Math.max(64, Math.round(tam.x * escala));
    const h = Math.max(64, Math.round(tam.y * escala));
    if (alvo.width !== w || alvo.height !== h) alvo.setSize(w, h);

    mesh.visible = false;
    const antes = renderer.getRenderTarget();
    const sombraAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(alvo);
    renderer.clear();
    renderer.render(cena, camEspelho);
    renderer.setRenderTarget(antes);
    renderer.shadowMap.autoUpdate = sombraAuto;
    mesh.visible = true;
  }
  const _tam = new THREE.Vector2();

  return {
    mesh,
    refletir,
    /** Sincroniza com a luz da hora: céu, sol, e a cor funda. */
    luz({ corCeu, corSol, intSol, dirSol }) {
      mat.uniforms.corCeu.value.copy(corCeu);
      mat.uniforms.solCor.value.copy(corSol).multiplyScalar(Math.min(1.2, intSol * 0.45));
      if (dirSol) mat.uniforms.solDir.value.copy(dirSol).normalize();
    },
    /** Qualidade adaptativa: 0 cheio … 3 mínimo (sem reflexo planar). */
    definirQualidade(nivel) {
      ligado = nivel < 2;
      escala = nivel === 0 ? 0.5 : 0.35;
      mat.uniforms.usarReflexo.value = ligado ? 1 : 0;
    },
    atualizar(t) {
      mat.uniforms.tempo.value = t;
    },
  };
}

function visivel(o) {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}
