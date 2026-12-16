import test from "node:test";
import assert from "node:assert/strict";
import { Color } from "three";
import { createPaint } from "../src/scene/paint.js";
import { crearBrisa, ciclo } from "../src/scene/breeze.js";
import { backdropGeometry } from "../src/scene/garden.js";

test("the garden bends from floor to background with room for camera motion", () => {
  const geometry = backdropGeometry();
  const { position, uv } = geometry.attributes;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  assert.ok(min.y < 0 && max.y > 0 && max.z - min.z > 0.5);
  assert.ok(position.array.every(Number.isFinite));
  assert.ok(uv.getX(0) < 0 && uv.getX(uv.count - 1) > 1);
  assert.ok(uv.getY(0) > 1 && uv.getY(uv.count - 1) < 0);
  geometry.dispose();
});

test("the wind moves every species and loops without a discontinuity", () => {
  const wind = crearBrisa();
  function sample(t) {
    wind.update(t);
    return Object.values(wind.plants).map((p) =>
      p.value.flatMap((v) => v.toArray()),
    );
  }
  const first = sample(0),
    middle = sample(ciclo / 3),
    last = sample(ciclo);
  assert.ok(first.length > 0);
  first.forEach((plant, i) => {
    assert.notDeepEqual(middle[i], plant);
    plant.forEach((v, j) => assert.ok(Math.abs(last[i][j] - v) < 1e-9));
  });
});

test("a new color can interrupt the first sweep without losing both previous pigments", () => {
  const paint = createPaint();
  const material = { color: new Color(1, 0, 0) };
  paint.applyPigment({ id: "azul", hex: "#0000ff" }, material);
  paint.updatePigment(performance.now() + 950);
  paint.applyPigment({ id: "amarillo", hex: "#ffff00" }, material);
  const past = paint.flow.past.value;
  assert.equal(past[2], 1);
  assert.equal(past.at(-3), 1);
  paint.updatePigment(performance.now() + 2000);
  assert.equal(paint.flow.progress.value, 1);
  assert.equal(material.color.getHexString(), "ffff00");
});

test("reduced motion applies the selected color immediately", () => {
  const paint = createPaint();
  const material = { color: new Color() };
  paint.applyPigment({ id: "azul", hex: "#4f93d6" }, material, true);
  assert.equal(paint.flow.progress.value, 1);
  assert.equal(material.color.getHexString(), "4f93d6");
});

test("restoring a page mid-sweep finishes the red paint immediately", () => {
  const paint = createPaint();
  const material = { color: new Color(0x4f93d6) };
  paint.applyPigment({ id: "rojo", hex: "#d2302a" }, material);
  assert.equal(paint.flow.progress.value, 0);
  paint.finishPaint();
  assert.equal(paint.flow.progress.value, 1);
  assert.ok(paint.flow.edge.value > 1);
});
