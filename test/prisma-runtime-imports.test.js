import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";

test("generated Prisma clients reference shipped ESM runtime files", async () => {
  for (const provider of ["postgresql", "sqlite"]) {
    const classFile = join("generated", provider === "postgresql" ? "postgres-client" : "sqlite-client", "internal", "class.ts");
    const source = await readFile(classFile, "utf8");
    assert.doesNotMatch(
      source,
      /@prisma\\/client\\/runtime\\/query_compiler_[^"'\x60]+\\.mjs/,
      `${provider} client must not import absent .mjs compiler files`
    );
    assert.match(source, new RegExp(`query_compiler_fast_bg\\.${provider}\\.js`));
    assert.match(source, new RegExp(`query_compiler_fast_bg\\.${provider}\\.wasm-base64\\.js`));
    await access(join("node_modules", "@prisma", "client", "runtime", `query_compiler_fast_bg.${provider}.js`));
    await access(join("node_modules", "@prisma", "client", "runtime", `query_compiler_fast_bg.${provider}.wasm-base64.js`));
  }
});
