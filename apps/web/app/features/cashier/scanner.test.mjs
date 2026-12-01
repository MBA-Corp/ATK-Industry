import assert from "node:assert/strict";
import test from "node:test";
import { createScanDetector } from "./scanner.ts";

function type(detect, text, start, gap) {
  let t = start;
  for (const key of [...text, "Enter"]) {
    detect(key, t);
    t += gap;
  }
}

test("rentetan cepat + Enter dikenali sebagai scan, nol di depan utuh", () => {
  const codes = [];
  const detect = createScanDetector((c) => codes.push(c));
  type(detect, "0899001", 1000, 10);
  assert.deepEqual(codes, ["0899001"]);
});

test("ketikan manusia dan kode terlalu pendek diabaikan", () => {
  const codes = [];
  const detect = createScanDetector((c) => codes.push(c));
  type(detect, "pulpen", 1000, 150);
  type(detect, "12", 5000, 10);
  assert.deepEqual(codes, []);
});

test("jeda panjang di tengah memulai buffer baru", () => {
  const codes = [];
  const detect = createScanDetector((c) => codes.push(c));
  detect("x", 0);
  type(detect, "ATK-001", 1000, 5);
  assert.deepEqual(codes, ["ATK-001"]);
});
