import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import type pino from "pino";
import type { compileDirectoryPlugin } from "../compiler.js";
import { writePrivateFileAtomic } from "../../private-files.js";

export type CompiledBuiltinPlugin = Awaited<ReturnType<typeof compileDirectoryPlugin>>;

interface CacheEntry {
  key: string;
  bundles: CompiledBuiltinPlugin;
}

const CACHE_FORMAT = "builtin-plugin-bundle/v1";
const source = import.meta.url.endsWith(".ts");
// Output depends on these modules and the esbuild release, not only on the plugin's files.
const COMPILER_MODULES = [
  "../compiler-build",
  "../compiler-imports",
  "../compiler-esbuild",
  "../plugin-sdk-specifiers",
];

let compilerFingerprint: Promise<string> | null = null;

function readCompilerFingerprint(): Promise<string> {
  compilerFingerprint ??= (async () => {
    const hash = createHash("sha256");
    for (const module of COMPILER_MODULES) {
      const file = new URL(`${module}${source ? ".ts" : ".js"}`, import.meta.url);
      hash
        .update(module)
        .update("\0")
        .update(await readFile(file))
        .update("\0");
    }
    try {
      const manifest = createRequire(import.meta.url).resolve("esbuild/package.json");
      hash.update(await readFile(manifest));
    } catch {
      hash.update("esbuild:unresolved");
    }
    return hash.digest("hex");
  })();
  return compilerFingerprint;
}

async function listPluginFiles(directory: string, relative = ""): Promise<string[]> {
  const entries = await readdir(path.join(directory, relative), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const child = path.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...(await listPluginFiles(directory, child)));
    else if (entry.isFile()) files.push(child);
  }
  return files;
}

async function computeKey(directory: string, version: string): Promise<string> {
  const hash = createHash("sha256");
  hash.update(`${CACHE_FORMAT}\0${version}\0${await readCompilerFingerprint()}\0`);
  for (const file of await listPluginFiles(directory)) {
    hash.update(file.split(path.sep).join("/")).update("\0");
    hash.update(await readFile(path.join(directory, file))).update("\0");
  }
  return hash.digest("hex");
}

function isCacheEntry(value: unknown, key: string): value is CacheEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Partial<CacheEntry>;
  const bundles = entry.bundles as Partial<CompiledBuiltinPlugin> | undefined;
  return (
    entry.key === key &&
    typeof bundles === "object" &&
    bundles !== null &&
    typeof bundles.serverBundle === "string" &&
    (bundles.clientBundle === null || typeof bundles.clientBundle === "string") &&
    typeof bundles.manifest === "object" &&
    bundles.manifest !== null
  );
}

/**
 * Built-in plugins ship as source and used to be compiled on every daemon start, which forks a
 * compiler process that loads TypeScript and esbuild. Their output only changes with their files,
 * the daemon version, or the compiler, so the daemon keeps the last result per plugin and skips
 * the compiler when nothing changed.
 */
export class BuiltinBundleCache {
  constructor(
    private readonly directory: string,
    private readonly logger: pino.Logger,
  ) {}

  async load(input: {
    id: string;
    pluginDirectory: string;
    version: string;
    compile: () => Promise<CompiledBuiltinPlugin>;
  }): Promise<CompiledBuiltinPlugin> {
    const file = path.join(this.directory, `${input.id}.json`);
    let key: string | null = null;
    try {
      key = await computeKey(input.pluginDirectory, input.version);
      const cached: unknown = JSON.parse(await readFile(file, "utf8"));
      if (isCacheEntry(cached, key)) return cached.bundles;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        this.logger.debug({ err: error, pluginId: input.id }, "Built-in plugin cache miss");
      }
    }
    const bundles = await input.compile();
    if (key) {
      const entry: CacheEntry = { key, bundles };
      await writePrivateFileAtomic(file, JSON.stringify(entry)).catch((error) => {
        this.logger.warn({ err: error, pluginId: input.id }, "Failed to cache built-in plugin");
      });
    }
    return bundles;
  }
}
