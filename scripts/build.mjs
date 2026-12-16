import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { buildSync } from "esbuild";
import { loadAssets } from "../src/boot.js";

const asset = (name) => readFileSync("assets/" + name);
const uri = (path, mime = "image/webp") =>
  "data:" + mime + ";base64," + asset(path).toString("base64");
const read = (path) => readFileSync("src/" + path, "utf8");

function bundle(input) {
  return buildSync({
    ...input,
    bundle: true,
    minify: true,
    write: false,
    format: "iife",
    target: "es2021",
    legalComments: "inline",
  }).outputFiles[0].text;
}

// Only ship the files used by the garden. These keys are consumed by the scene loaders.
const binary = {
  model: "models/player.glb",
  mallas: "models/garden.bin",
  amber: "models/glass.bin",
  hdr: "textures/garden.hdr",
  glassLight: "textures/glass.hdr",
};
const data = {};
for (const [key, path] of Object.entries(binary))
  data[key] = gzipSync(asset(path), { level: 9 }).toString("base64");
const textures = {};
for (const key of [
  "vecina",
  "plants",
  "side",
  "stone",
  "lateral",
  "forest",
  "travertine",
  "lowA",
  "highA",
  "middle",
])
  textures[key] = uri("textures/" + key + ".webp");

const fonts = ["inter-400", "inter-500", "inter-600", "caveat-600"]
  .map((file) => {
    const [family, weight] = file.split("-");
    return (
      "@font-face{font-family:" +
      family +
      ";font-style:normal;font-weight:" +
      weight +
      ";font-display:swap;src:url(" +
      uri("fonts/" + file + ".woff2", "font/woff2") +
      ") format('woff2')}"
    );
  })
  .join("\n");

const ambient = bundle({
  stdin: {
    contents:
      'import {jardinSonoro} from "./src/audio/ambience.js"; window.gardenAmbient=jardinSonoro("__AUDIO__");',
    resolveDir: process.cwd(),
  },
}).replace("__AUDIO__", () => uri("audio/garden.mp3", "audio/mpeg"));
const app = bundle({ entryPoints: ["src/app.js"] });
const startup =
  "(" +
  loadAssets +
  ")(" +
  JSON.stringify(data) +
  "," +
  JSON.stringify(textures) +
  ").then(()=>{\n" +
  app +
  `\n}).catch(error=>{
  console.error(error);
  document.getElementById("load").textContent=window.gardenText("No se pudo leer una textura del jardín");
});`;

// Script text must never terminate an inline script in the HTML parser.
const inline = (code) => code.replace(/<\/script/gi, "<\\/script");
let html = read("index.html");
for (const [marker, value] of Object.entries({
  "/*STYLES*/": fonts + "\n" + read("ui/styles.css"),
  __POSTER__: uri("garden.webp"),
  __AZUL__: uri("poster-blue.webp"),
  __AMARILLO__: uri("poster-yellow.webp"),
  "/*AMBIENCE*/": inline(ambient),
  "/*I18N*/": inline(read("ui/i18n.js")),
  "/*APP*/": inline(startup),
})) {
  if (!html.includes(marker))
    throw new Error("Missing template marker " + marker);
  html = html.replace(marker, () => value);
}
// Keep the notices with the self-contained build when copied off disk.
const notices = [
  "LICENSE",
  "docs/THREE-LICENSE",
  "assets/fonts/inter-LICENSE",
  "assets/fonts/caveat-LICENSE",
]
  .map((path) => readFileSync(path, "utf8"))
  .join("\n")
  .replaceAll("--", "–");
html = html.replace("</body>", () => "<!--\n" + notices + "\n-->\n</body>");
mkdirSync("dist", { recursive: true });
writeFileSync("dist/index.html", html);
console.log(
  "Built dist/index.html (" +
    (Buffer.byteLength(html) / 1048576).toFixed(2) +
    " MiB)",
);
