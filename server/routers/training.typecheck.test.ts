import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/** Parent owns router registration. Verify the intended integration in memory,
 * without casts, source edits, generated declarations or journal changes.
 */
describe("training scoped TypeScript integration", () => {
  it("typechecks the training UI, protected router, schema and dedicated tests with the intended parent mount", () => {
    const root = process.cwd();
    const owned = [
      "client/src/pages/Training.tsx",
      "client/src/pages/Training.test.ts",
      "server/routers/training.ts",
      "server/routers/training.test.ts",
      "drizzle/trainingSchema.ts",
    ].map(file => path.resolve(root, file));
    const configPath = path.join(root, "tsconfig.json");
    const config = ts.readConfigFile(configPath, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
    const options = {
      ...parsed.options,
      incremental: false,
      tsBuildInfoFile: undefined,
      noEmit: true,
    };
    const host = ts.createCompilerHost(options);
    const readFile = host.readFile.bind(host);
    const routerPath = path.join(root, "server/routers.ts");
    const source = fs.readFileSync(routerPath, "utf8");
    const mount = "export const appRouter = router({";
    expect(source).toContain(mount);
    host.readFile = file => {
      const text = readFile(file);
      if (
        path.resolve(file) !== routerPath ||
        !text ||
        /training:\s*trainingRouter/.test(text)
      )
        return text;
      return (
        'import { trainingRouter } from "./routers/training";\n' +
        text.replace(mount, mount + "\n  training: trainingRouter,")
      );
    };
    const program = ts.createProgram(owned, options, host);
    const diagnostics = ts
      .getPreEmitDiagnostics(program)
      .filter(
        item => item.file && owned.includes(path.resolve(item.file.fileName))
      );
    const formatted = ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCanonicalFileName: file => file,
      getCurrentDirectory: () => root,
      getNewLine: () => "\n",
    });
    expect(formatted).toBe("");
  }, 60000);
});
