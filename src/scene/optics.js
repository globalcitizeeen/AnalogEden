import { view23 } from "./lens.js";
import * as THREE from "three";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
// Conversión del panorama lineal de Cycles. El centro mira al frente del grabador.
export function panorama(asset, renderer) {
  const bytes =
    asset instanceof ArrayBuffer
      ? new Uint8Array(asset)
      : Uint8Array.from(atob(asset.split(",")[1]), (c) => c.charCodeAt(0));
  const d = new RGBELoader().parse(bytes.buffer);
  const tex = new THREE.DataTexture(
    d.data,
    d.width,
    d.height,
    THREE.RGBAFormat,
    d.type,
  );
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.flipY = true;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const g = new THREE.PMREMGenerator(renderer),
    env = g.fromEquirectangular(tex).texture;
  g.dispose();
  tex.mapping = THREE.UVMapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return { env, source: tex };
}

export function projectGarden(mat, assets, geo, vid) {
  const load = (src) => {
    const t = new THREE.TextureLoader().load(src);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  mat.userData.rock = load(assets.middle);
  mat.userData.travertine = load(assets.travertine);
  const cam = new THREE.PerspectiveCamera(11.6, 16 / 9, 0.003, 10);
  cam.position.set(0.286095, 0.588988, 2.330056);
  cam.lookAt(0, 0.1, 0);
  cam.updateMatrixWorld(true);
  const detail = load(assets.detail),
    extension = load(assets.extra);
  const u = {
    closeMatrix: {
      value: cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse),
    },
    detailMap: { value: detail },
    apron: { value: extension },
    sharp: { value: 0 },
    stoneClean: { value: mat.userData.travertine },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader =
      "varying vec4 detailPos;varying vec3 deckPoint; uniform mat4 closeMatrix;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\ndeckPoint=transformed;detailPos=closeMatrix*modelMatrix*vec4(transformed,1.0);",
      );
    shader.fragmentShader =
      `
   varying vec3 deckPoint;varying vec4 detailPos;
   uniform sampler2D detailMap,apron,stoneClean;
   uniform float sharp;
   float gate(vec2 uv,float w){vec2 a=min(uv,1.-uv);return smoothstep(0.,w,min(a.x,a.y));}
   ` +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
   #include <map_fragment>
   vec2 coord=vMapUv;
   vec3 edge=texture2D(apron,(coord-.5)/1.45+.5).rgb;
   diffuseColor.rgb=mix(edge,diffuseColor.rgb,gate(coord,.045));
   vec2 uv=detailPos.xy/detailPos.w*.5+.5;
   vec3 clean=texture2D(detailMap,uv).rgb;
   vec2 deck=deckPoint.xz;
   float mask=(1.-smoothstep(.083,.114,abs(deck.x-.174)))*(1.-smoothstep(.141,.188,abs(deck.y-.029)))*(1.-smoothstep(.266,.298,length(deck)))*(1.-smoothstep(.002,.010,abs(deckPoint.y)));
   vec2 tc=.5+(deck-vec2(.13,.038))*vec2(1.,-1.)/.44;
   vec3 rock=texture2D(stoneClean,tc).rgb;
   float table=1.-smoothstep(.34,.52,uv.y);
   diffuseColor.rgb=mix(diffuseColor.rgb,rock,mask);
   float sharpness=max(mask,mix(.11,1.,table)*sharp);
   diffuseColor.rgb=mix(diffuseColor.rgb,clean,gate(uv,.082)*sharpness*step(.001,sharp));
   `,
      );
  };
  return (camera) => {
    u.sharp.value = detail.image?.complete ? 0.99 : 0;
  };
}

// El relieve del ABS queda anclado a la carcasa. Las luces y el entorno siguen a la escena.
export function prepareShell(material, time, flow) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.air = time;
    shader.uniforms.paintEdge = flow.edge;
    shader.uniforms.past = flow.past;
    shader.uniforms.progress = flow.progress;
    shader.vertexShader =
      "varying vec3 polymerPoint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n polymerPoint=position*.001;",
      );
    shader.fragmentShader =
      `
   varying vec3 polymerPoint;
   uniform float air,progress,paintEdge;uniform vec3 past[64];
   float mote(vec2 v){
      vec3 q=fract(vec3(v.xyx)*vec3(.1031,.1030,.0973));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
   }
   float cloud22(vec2 p){
      vec2 v=fract(p),i=floor(p);v=v*v*(3.-2.*v);
      return mix(mix(mote(i),mote(i+vec2(1,0)),v.x),mix(mote(i+vec2(0,1)),mote(i+vec2(1,1)),v.x),v.y);
   }
   ` +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
    vec3 enamel=polymerPoint;
    float line=.50+enamel.x*3.14+(.10-enamel.y)*1.26+enamel.z*.52+.043*sin(22.*enamel.y+12.*enamel.x);
    float gap=paintEdge-line;
    float blend=progress>=.99999?1.:smoothstep(-.115,.115,gap);
    vec3 coatTint=diffuse;
    if(blend<1.){
      float sampleAt=clamp(line,0.,1.)*63.;
      int k=min(62,int(sampleAt));
      vec3 initial=mix(past[k],past[k+1],sampleAt-float(k));
      coatTint=mix(initial,diffuse,blend);
    }
    float glimmer=exp(-gap*gap*274.)*.078;
    diffuseColor.rgb=coatTint;
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
    #include <roughnessmap_fragment>
    vec3 point=polymerPoint;
    vec2 vinyl=point.xy+point.z*vec2(.38,-.92);
    float grain22=mote(floor(vinyl*3650.))-.5;
    float gloss=cloud22(vinyl*40.)*.62+cloud22(vinyl*210.)*.38;
    roughnessFactor=clamp(roughnessFactor-glimmer+grain22*.037+.09*(gloss-.52),.15,.84);
    diffuseColor.rgb*=1.+grain22*.047+.042*(gloss-.5);
   `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
    vec2 beamUV=vec2(point.x+.72*point.z,point.y-.48*point.x+.24*point.z);
    float pool=cloud22(beamUV*vec2(14.,41.)+vec2(8.09,.52+.045*sin(air)))+.26*cloud22(beamUV*vec2(39.,90.));
    float filtered=.69+.32*smoothstep(.27,.93,pool);
    float cavity=1.-.42*exp(-max(0.,point.y)*120.);
    float upper=smoothstep(.12,.183,point.y);
    float west=1.-smoothstep(-.105,.095,point.x);
    float ledge=exp(-pow(abs((point.y-.168)*90.),2.))*smoothstep(-.012,.001,point.z);
    vec3 bounce=diffuseColor.rgb*vec3(.19,.128,.085)*exp(-abs(point.y-.025)*31.);
    outgoingLight=outgoingLight*filtered*cavity*(.80+.25*west+.16*upper)+bounce;
    outgoingLight+=vec3(1.,.74,.47)*.078*ledge*west;
    #include <opaque_fragment>
   `,
        );
  };
}
export function feet(root) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const touch = (x, z, w, h, a) => {
    ctx.save();
    ctx.translate(256 + x * 1880, 128 + z * 1880);
    ctx.scale(w * 1880, h * 1880);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, "rgba(21,8,2," + a + ")");
    g.addColorStop(1, "rgba(21,8,2,0)");
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  };
  touch(0, 0.003, 0.135, 0.061, 0.76);
  touch(0, 0.023, 0.119, 0.029, 0.41);
  for (const x of [-0.066, 0.066])
    for (const z of [0.02425, -0.02425]) {
      touch(x, z, 0.022, 0.022, 0.44);
      touch(x, z, 0.006, 0.012, 0.84);
    }
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.272, 0.136),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.00042;
  shadow.renderOrder = -2;
  root.add(shadow);
}
