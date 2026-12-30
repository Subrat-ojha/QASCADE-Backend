import { readFileSync, writeFileSync } from "node:fs";
import { score, worksheet } from "../lib/qa-benchmark";
import { storefront } from "./qa-benchmark-server";

const [command, ...files] = process.argv.slice(2);
function load(file: string) {
  return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
}

if (command === "serve" && !files.length) {
  storefront().listen(4173, "127.0.0.1", () => console.log("Field Goods v1: http://127.0.0.1:4173/"));
} else if (command === "prepare" && files.length === 2) {
  const review = worksheet(load(files[0]));
  writeFileSync(files[1], JSON.stringify(review, null, 2) + "\n", { flag: "wx", mode: 0o600 });
} else if (command === "score" && files.length) {
  console.log(JSON.stringify(files.map(file => score(load(file))), null, 2));
} else {
  console.error("Usage: tsx scripts/qa-benchmark.ts serve | prepare INPUT.json NEW-REVIEW.json | score REVIEW.json [...]");
  process.exitCode = 1;
}
