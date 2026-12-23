import { access, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const generatedClients = [
  "generated/postgres-client",
  "generated/sqlite-client"
];

const runtimeImportPattern = new RegExp(
  '(@prisma/client/runtime/query_compiler_(?:fast|small)_bg\\.(?:cockroachdb|mysql|postgresql|sqlite|sqlserver)(?:\\.wasm-base64)?)\\.mjs',
  "g"
);

let patchedImports = 0;
let inspectedClients = 0;

for (const clientDirectory of generatedClients) {
  const classFile = join(clientDirectory, "internal", "class.ts");
  let source;
  try {
    source = await readFile(classFile, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") continue;
    throw error;
  }

  inspectedClients += 1;
  const patched = source.replace(runtimeImportPattern, (_match, modulePath) => {
    patchedImports += 1;
    return modulePath + ".js";
  });

  // Fail generation if Prisma changes its generated runtime imports unexpectedly.
  const remainingMjsImports = patched.match(
    new RegExp('@prisma/client/runtime/query_compiler_[^"\\']+\\.mjs', "g")
  );
  if (remainingMjsImports?.length) {
    throw new Error(
      "Unsupported Prisma runtime .mjs import(s): " + remainingMjsImports.join(", ")
    );
  }

  if (patched !== source) await writeFile(classFile, patched);
}

if (!inspectedClients) {
  throw new Error("No generated Prisma clients found to patch.");
}

// Ensure every rewritten import resolves to a file shipped by @prisma/client.
if (patchedImports) {
  const runtimeDirectory = join("node_modules", "@prisma", "client", "runtime");
  for (const provider of ["postgresql", "sqlite"]) {
    await access(join(runtimeDirectory, `query_compiler_fast_bg.${provider}.js`));
    await access(join(runtimeDirectory, `query_compiler_fast_bg.${provider}.wasm-base64.js`));
  }
}

console.info(
  `[Avero Prisma] Checked ${inspectedClients} generated client(s); corrected ${patchedImports} runtime import(s).`
);
