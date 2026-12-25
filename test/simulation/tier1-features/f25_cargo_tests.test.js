// test/simulation/tier1-features/f25_cargo_tests.test.js
// Feature 25: real Cargo test infrastructure checks (no copied/mock implementations).
import { describe, it, expect, setTestScope } from "../framework/test-engine.js";
import fs from "node:fs";
import path from "node:path";

setTestScope("tier1", "F25");

const projectRoot = process.cwd();

describe("Feature 25: Cargo Test Infrastructure", () => {
  it("T1-F25-01: src-tauri/Cargo.toml declares the obsidian-island package", () => {
    const cargoPath = path.join(projectRoot, "src-tauri", "Cargo.toml");
    expect(fs.existsSync(cargoPath)).toBe(true);
    const content = fs.readFileSync(cargoPath, "utf-8");
    expect(content.includes("[package]")).toBe(true);
    expect(content.includes('name = "obsidian-island"')).toBe(true);
  });

  it("T1-F25-02: src-tauri/Cargo.lock exists so cargo can run with --locked", () => {
    const lockPath = path.join(projectRoot, "src-tauri", "Cargo.lock");
    expect(fs.existsSync(lockPath)).toBe(true);
  });

  it("T1-F25-03: package.json test:cargo script enforces --locked and --test-threads=1", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf-8"));
    const script = pkg.scripts["test:cargo"] || "";
    expect(script.includes("cargo test")).toBe(true);
    expect(script.includes("--locked")).toBe(true);
    expect(script.includes("--test-threads=1")).toBe(true);
  });

  it("T1-F25-04: Rust sources contain real #[cfg(test)] unit test modules", () => {
    const srcDir = path.join(projectRoot, "src-tauri", "src");
    const rsFiles = fs
      .readdirSync(srcDir, { recursive: true })
      .map(String)
      .filter((name) => name.endsWith(".rs"));
    expect(rsFiles.length > 0).toBe(true);
    const withTests = rsFiles.filter((name) =>
      fs.readFileSync(path.join(srcDir, name), "utf-8").includes("#[cfg(test)]")
    );
    expect(withTests.length > 0).toBe(true);
  });

  it("T1-F25-05: CI workflow runs cargo test with --locked and --test-threads=1", () => {
    const ciPath = path.join(projectRoot, ".github", "workflows", "ci.yml");
    expect(fs.existsSync(ciPath)).toBe(true);
    const ci = fs.readFileSync(ciPath, "utf-8");
    expect(ci.includes("cargo test --locked -- --test-threads=1")).toBe(true);
  });
});
