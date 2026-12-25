// test/simulation/tier1-features/f23_vitest_suite.test.js
// Feature 23: real Vitest test infrastructure checks (no copied/mock implementations).
import { describe, it, expect, setTestScope } from "../framework/test-engine.js";
import fs from "node:fs";
import path from "node:path";

setTestScope("tier1", "F23");

const projectRoot = process.cwd();
const readProjectFile = (relPath) => fs.readFileSync(path.join(projectRoot, relPath), "utf-8");

describe("Feature 23: Vitest Test Suite Infrastructure", () => {
  it("T1-F23-01: package.json declares the vitest runner and the simulation script", () => {
    const pkg = JSON.parse(readProjectFile("package.json"));
    expect(pkg.scripts.test).toBe("vitest run");
    expect(pkg.scripts["test:simulation"]).toBe("node test/simulation/runner.js");
    expect(typeof pkg.devDependencies.vitest).toBe("string");
  });

  it("T1-F23-02: vite.config.ts configures jsdom, the setup file and unit include patterns", () => {
    const config = readProjectFile("vite.config.ts");
    expect(config.includes('environment: "jsdom"')).toBe(true);
    expect(config.includes("./test/setup.ts")).toBe(true);
    expect(config.includes("test/unit/")).toBe(true);
  });

  it("T1-F23-03: test/setup.ts exists and registers jest-dom matchers for vitest", () => {
    const setupPath = path.join(projectRoot, "test", "setup.ts");
    expect(fs.existsSync(setupPath)).toBe(true);
    const setup = fs.readFileSync(setupPath, "utf-8");
    expect(setup.includes("@testing-library/jest-dom/vitest")).toBe(true);
  });

  it("T1-F23-04: tsconfig.test.json type-checks src and tests without emitting", () => {
    const tsconfigPath = path.join(projectRoot, "tsconfig.test.json");
    expect(fs.existsSync(tsconfigPath)).toBe(true);
    const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, "utf-8"));
    expect(tsconfig.compilerOptions.noEmit).toBe(true);
    expect(tsconfig.include.includes("src")).toBe(true);
    expect(tsconfig.include.some((entry) => entry.startsWith("test/"))).toBe(true);
  });

  it("T1-F23-05: unit tests import real source instead of evaluating copied code", () => {
    const unitDir = path.join(projectRoot, "test", "unit");
    const files = fs
      .readdirSync(unitDir)
      .filter((name) => name.endsWith(".test.ts") || name.endsWith(".test.tsx"));
    expect(files.length > 0).toBe(true);
    for (const name of files) {
      const content = fs.readFileSync(path.join(unitDir, name), "utf-8");
      expect(content.includes("new Function(")).toBe(false);
    }
  });
});
