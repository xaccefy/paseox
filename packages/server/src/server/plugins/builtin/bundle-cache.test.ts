import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import pino from "pino";
import { afterEach, expect, test } from "vitest";
import { BuiltinBundleCache, type CompiledBuiltinPlugin } from "./bundle-cache.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function setup() {
  const root = await mkdtemp(path.join(os.tmpdir(), "paseo-builtin-cache-"));
  roots.push(root);
  const pluginDirectory = path.join(root, "plugins", "example");
  await mkdir(path.join(pluginDirectory, "server"), { recursive: true });
  await writeFile(path.join(pluginDirectory, "paseo-plugin.json"), '{"id":"example"}');
  await writeFile(path.join(pluginDirectory, "server", "provider.ts"), "export const a = 1;");
  const cache = new BuiltinBundleCache(path.join(root, "cache"), pino({ level: "silent" }));
  let compiles = 0;
  const load = (version = "1.0.0") =>
    cache.load({
      id: "example",
      pluginDirectory,
      version,
      compile: async (): Promise<CompiledBuiltinPlugin> => {
        compiles += 1;
        return {
          clientBundle: null,
          serverBundle: `server-${compiles}`,
          manifest: { id: "example" } as CompiledBuiltinPlugin["manifest"],
        };
      },
    });
  return { pluginDirectory, load, compiles: () => compiles };
}

test("a restart with unchanged plugin files reuses the compiled bundle", async () => {
  const { load, compiles } = await setup();
  const first = await load();
  const second = await load();
  expect(compiles()).toBe(1);
  expect(second).toEqual(first);
});

test("editing any plugin file recompiles", async () => {
  const { pluginDirectory, load, compiles } = await setup();
  await load();
  await writeFile(path.join(pluginDirectory, "server", "provider.ts"), "export const a = 2;");
  expect((await load()).serverBundle).toBe("server-2");
  expect(compiles()).toBe(2);
});

test("a different daemon version recompiles", async () => {
  const { load, compiles } = await setup();
  await load("1.0.0");
  await load("1.0.1");
  expect(compiles()).toBe(2);
});
