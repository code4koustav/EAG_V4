const { copyFile, mkdir, readdir, writeFile } = require("node:fs/promises");
const path = require("node:path");

async function bundle() {
  const root = path.resolve(__dirname, "..");
  const destination = path.join(root, "vendor", "ocr");
  await mkdir(destination, { recursive: true });
  for (const file of ["tesseract.min.js", "worker.min.js"]) {
    await copyFile(path.join(root, "node_modules/tesseract.js/dist", file), path.join(destination, file));
  }
  const core = path.join(root, "node_modules/tesseract.js-core");
  for (const file of await readdir(core)) {
    if (/^tesseract-core.*\.wasm(?:\.js)?$/.test(file)) {
      await copyFile(path.join(core, file), path.join(destination, file));
    }
  }
  await copyFile(
    path.join(root, "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"),
    path.join(destination, "eng.traineddata.gz")
  );
  for (const [module, source, name] of [
    ["tesseract.js", "LICENSE.md", "LICENSE-tesseract.txt"],
    ["tesseract.js-core", "LICENSE", "LICENSE-core.txt"]
  ]) {
    await copyFile(path.join(root, "node_modules", module, source), path.join(destination, name));
  }
  const license = await fetch(
    "https://raw.githubusercontent.com/naptha/tessdata/gh-pages/LICENSE"
  );
  if (!license.ok) {
    throw new Error(`Could not download the English traineddata license (${license.status}).`);
  }
  await writeFile(path.join(destination, "LICENSE-eng.txt"), await license.text());
  console.log("Offline English OCR assets bundled in vendor/ocr.");
}

bundle().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
