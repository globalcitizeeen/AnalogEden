import * as THREE from "three";

// Base ortonormal del haz en el espacio del jardín. xy son metros en
// la sección del haz, z mide la distancia al punto de llegada.
export function luzFiltrada(atlas, air) {
  const hit = new THREE.Vector3(-0.051, 0.158, 0.032);
  const axis = new THREE.Vector3(-1.42, 1, 0.34).normalize();
  const side = new THREE.Vector3(axis.y, -axis.x, 0).normalize();
  const depth = new THREE.Vector3().crossVectors(side, axis);
  const basis = new THREE.Matrix3().set(
    ...side.toArray(),
    ...depth.toArray(),
    ...axis.toArray(),
  );
  const drift = new THREE.Vector4();
  return {
    hit,
    axis,
    uniforms: {
      sunLeaf: { value: atlas },
      sunFrame: { value: basis },
      sunCenter: { value: hit },
      gust54: { value: drift },
    },
    update() {
      const fern = air.Helecho.value[1],
        blade = air.Filodendro.value[1];
      drift.set(fern.x - 0.23, blade.x - 0.24, fern.w, blade.w);
      return drift;
    },
  };
}

// Proyección de una fronda de la copa a contraluz. Se reutiliza la silueta
// del atlas de Blender. La penumbra crece con la distancia a la copa.
export const filterGLSL = `
 uniform sampler2D sunLeaf;
 uniform vec4 gust54;
 uniform vec3 sunCenter;
 uniform mat3 sunFrame;
 vec2 wind54(){
   return vec2(.021*gust54.x+.005*gust54.z,.017*gust54.y+.004*gust54.w);
 }
 float opening54(vec2 xy,float level){
   vec2 v=xy-wind54();
   vec2 uv=vec2(.494,.696)+mat2(.38,.59,-.30,.95)*v;
   uv.x-=.044*gust54.x*v.y;
   float mask=textureLod(sunLeaf,uv,level).a;
   return 1.-mask*(1.-smoothstep(.059,.083,abs(uv.x-.51)));
 }
 vec3 beam54(vec3 world){
   vec3 v=sunFrame*(world-sunCenter);
   v.xy/=1.-.32*clamp(v.z/1.48,0.,1.);
   return v;
 }
`;
