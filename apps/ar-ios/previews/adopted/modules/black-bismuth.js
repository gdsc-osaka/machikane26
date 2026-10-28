// dist/modules/black-bismuth.js
// Shared Draft07 edge-film material, constants, and mesh utilities
// Standardized for Machikane AR Unknown Substance Phase 1 - Phase 3

export const BLACK_BISMUTH_MODEL_PATH = '/assets/unknown-substance/black-bismuth-v1/mesh.json';
export const BLACK_BISMUTH_TEXTURE_PATH = '/assets/unknown-substance/black-bismuth-v1/base-color.png';


export const COLORS = {
  blackSurface: '#05070D',
  cyan: '#00f0ff',
  magenta: '#ff0099',
  purple: '#8a2be2',
  coldSteelSpec: [0.70, 0.85, 0.95]
};

/**
 * GLSL snippet for WebGL2 Black Bismuth material.
 * Strictly adheres to:
 *  - Dark metal faces (#05070D) with localized thin-film bands
 *  - Thin facet edges restricted to cyan/magenta/purple (NO yellow, green, orange)
 *  - Facing abs(dot(normal, view)) WebGL2 two-sided lighting
 *  - Cold steel specular and facet clearcoat
 *  - Cavity / underground depth darkening
 *  - No periodic blinking; independent from constellation emission
 */
export const BLACK_BISMUTH_GLSL_SNIPPET = `
vec3 evalBlackBismuth(
  vec3 worldPos,
  vec3 normal,
  vec3 eyePos,
  vec3 bary,
  vec3 edgeMask,
  vec3 edgeAltitudes,
  vec3 baseTexColor,
  float emissionMask,
  vec3 emissionColor
) {
  vec3 N = normalize(normal);
  vec3 V = normalize(eyePos - worldPos);
  vec3 L = normalize(vec3(0.35, -0.65, 0.75));

  float NdotL = max(dot(N, L), 0.0);
  float facing = abs(dot(N, V));

  // #05070D: rgb(5, 7, 13) / 255
  vec3 blackBase = vec3(0.0196, 0.0275, 0.0510);

  // Depth / Cavity darkening
  float depthFade = clamp((worldPos.z + 0.45) / 0.40, 0.0, 1.0);
  float cavity = 0.25 + 0.75 * depthFade;

  // Diffuse
  vec3 diffColor = blackBase * (0.50 + 0.65 * NdotL * cavity);

  // Cold steel specular
  vec3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float specSharp = pow(NdotH, 64.0);
  float specBroad = pow(NdotH, 16.0);
  vec3 coldSpec = vec3(0.70, 0.85, 0.95) * (specSharp * 0.75 + specBroad * 0.15) * cavity;

  // Clearcoat
  float fresnel = pow(1.0 - facing, 3.5);
  vec3 clearcoat = vec3(0.12, 0.22, 0.35) * fresnel;

  // Physical-width oxide-film strips on the original crystal ridges.
  // Barycentric altitude gives true metre distance to each non-coplanar edge.
  vec3 worldDistance=mix(vec3(1000.),bary*edgeAltitudes,edgeMask);
  float edgeDistance=min(worldDistance.x,min(worldDistance.y,worldDistance.z));
  float aa=clamp(fwidth(edgeDistance),0.000045,0.0003);
  float film=1.-smoothstep(0.00075-aa,0.00075+aa,edgeDistance);
  float innerBand=exp(-pow((edgeDistance-0.0016)/max(0.00022,aa),2.))*0.22;
  float facingPhase=dot(N,vec3(1.31,2.59,1.43))+dot(V,vec3(2.3,1.4,1.8));
  // Continuous phase: no hard hue wrap as the observer moves.
  float interference=0.5+0.5*sin(facingPhase+edgeDistance*1550.);
  vec3 violet=vec3(.34,.08,.72),magenta=vec3(.84,.12,.52),cyan=vec3(0.,.72,.88);
  vec3 oxide=interference<.5?mix(violet,magenta,interference*2.):mix(magenta,cyan,(interference-.5)*2.);
  float grazing=smoothstep(.08,.88,1.-facing);
  vec3 softReflection=vec3(.012,.020,.035)*(.3+.7*abs(dot(N,normalize(vec3(-.6,-.2,.8)))));
  vec3 surface=diffColor+coldSpec+clearcoat+softReflection;
  surface+=oxide*(film*.56+innerBand)*(.40+.60*grazing);

  // Constellation emission
  if (emissionMask > 0.001) {
    surface += emissionColor * emissionMask;
  }

  return surface;
}
`;

/**
 * Robust loader for the shared Black Bismuth model.
 * Required versioned assets fail visibly when missing.
 */
export async function loadBlackBismuthModel() {
  const response=await fetch(BLACK_BISMUTH_MODEL_PATH);
  if(!response.ok)throw new Error('Required black bismuth mesh HTTP '+response.status);
  const mesh=await response.json();
  if(mesh.version!=='Draft07-BlackBismuth-v1'||mesh.positions.length%9||mesh.positions.length/9>5000||mesh.normals.length!==mesh.positions.length||mesh.uvs.length!==mesh.positions.length/3*2)throw new Error('Invalid black bismuth mesh');
  return mesh;
}

/**
 * Robust texture loader for base-color.png
 */
export async function loadBlackBismuthTexture() {
  return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('Required black bismuth texture unavailable'));image.src=BLACK_BISMUTH_TEXTURE_PATH;});
}

/**
 * Compute edgeMasks for non-indexed positions if missing
 */
export function ensureEdgeMasks(mesh) {
  if (mesh.edgeMasks && mesh.edgeMasks.length === mesh.positions.length) {
    return mesh.edgeMasks;
  }
  const edgeMasks = new Float32Array(mesh.positions.length).fill(1.0);
  const edgeOwners = new Map();
  for (let offset = 0; offset < mesh.positions.length; offset += 9) {
    const p = [0, 1, 2].map(i => mesh.positions.slice(offset + i * 3, offset + i * 3 + 3));
    const u = p[1].map((v, i) => v - p[0][i]);
    const v = p[2].map((x, i) => x - p[0][i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...n);
    if (length < 1e-10) continue;
    const normal = n.map(x => x / length);
    for (let edge = 0; edge < 3; edge++) {
      const keys = [p[(edge + 1) % 3], p[(edge + 2) % 3]].map(pt => pt.map(x => x.toFixed(6)).join(',')).sort();
      const key = keys.join('|');
      const other = edgeOwners.get(key);
      if (other) {
        const midpoint = p[(edge + 1) % 3].map((x, i) => (x + p[(edge + 2) % 3][i]) / 2);
        const cam = mesh.camera || [0, -0.778, 0.528];
        const view = cam.map((x, i) => x - midpoint[i]);
        const facing = normal.reduce((s, x, i) => s + x * view[i], 0);
        const otherFacing = other.normal.reduce((s, x, i) => s + x * view[i], 0);
        const silhouette = facing * otherFacing <= 0;
        const crease = normal.reduce((s, x, i) => s + x * other.normal[i], 0);
        const weight = silhouette ? 1.0 : crease > 0.96 ? 0.0 : Math.max(0.55, Math.min(1.0, (1.0 - crease) / 0.4));
        for (let vertex = 0; vertex < 3; vertex++) {
          edgeMasks[offset + vertex * 3 + edge] = weight;
          edgeMasks[other.offset + vertex * 3 + other.edge] = weight;
        }
      } else {
        edgeOwners.set(key, { offset, edge, normal });
      }
    }
  }
  mesh.edgeMasks = edgeMasks;
  return edgeMasks;
}

// Metre altitudes, constant over each triangle; does not change source geometry.
export function ensureEdgeAltitudes(mesh){
 if(mesh.edgeAltitudes?.length===mesh.positions.length)return mesh.edgeAltitudes instanceof Float32Array?mesh.edgeAltitudes:new Float32Array(mesh.edgeAltitudes);
 const result=new Float32Array(mesh.positions.length),p=mesh.positions;
 for(let t=0;t<p.length;t+=9){
  const points=[0,1,2].map(i=>p.slice(t+i*3,t+i*3+3));
  const a=points[1].map((x,k)=>x-points[0][k]),b=points[2].map((x,k)=>x-points[0][k]);
  const twiceArea=Math.hypot(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]);
  const alt=[0,1,2].map(k=>twiceArea/Math.max(1e-10,Math.hypot(...points[(k+1)%3].map((x,j)=>x-points[(k+2)%3][j]))));
  for(let v=0;v<3;v++)result.set(alt,t+v*3);
 }
 return result;
}


