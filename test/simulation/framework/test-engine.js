// test/simulation/framework/test-engine.js
// Lightweight, zero-dependency BDD test engine with full assertion library

class AssertionError extends Error {
  constructor(message) {
    super(message);
    this.name = "AssertionError";
  }
}

class TestContext {
  constructor() {
    this.suites = [];
    this.currentSuite = null;
    this.currentTier = null;
    this.currentFeature = null;
    this.results = {
      passed: 0,
      failed: 0,
      total: 0,
      durationMs: 0,
      failures: [],
    };
  }

  setContext(tier, feature) {
    this.currentTier = tier;
    this.currentFeature = feature;
  }

  describe(name, fn) {
    const suite = {
      name,
      tier: this.currentTier,
      feature: this.currentFeature,
      tests: [],
      beforeEach: [],
      afterEach: [],
      beforeAll: [],
      afterAll: [],
    };
    const parentSuite = this.currentSuite;
    this.currentSuite = suite;
    this.suites.push(suite);

    try {
      fn();
    } finally {
      this.currentSuite = parentSuite;
    }
  }

  it(name, fn) {
    if (!this.currentSuite) {
      throw new Error(`Test '${name}' must be inside a describe block`);
    }
    this.currentSuite.tests.push({
      name,
      fn,
      tier: this.currentTier,
      feature: this.currentFeature,
    });
  }

  beforeEach(fn) {
    if (this.currentSuite) this.currentSuite.beforeEach.push(fn);
  }

  afterEach(fn) {
    if (this.currentSuite) this.currentSuite.afterEach.push(fn);
  }

  beforeAll(fn) {
    if (this.currentSuite) this.currentSuite.beforeAll.push(fn);
  }

  afterAll(fn) {
    if (this.currentSuite) this.currentSuite.afterAll.push(fn);
  }

  async run(filterOptions = {}) {
    const startTime = Date.now();
    this.results = {
      passed: 0,
      failed: 0,
      total: 0,
      durationMs: 0,
      failures: [],
    };

    for (const suite of this.suites) {
      if (filterOptions.tier && suite.tier !== filterOptions.tier) continue;
      if (filterOptions.feature && suite.feature !== filterOptions.feature) continue;

      for (const hook of suite.beforeAll) {
        await hook();
      }

      for (const test of suite.tests) {
        if (filterOptions.tier && test.tier !== filterOptions.tier) continue;
        if (filterOptions.feature && test.feature !== filterOptions.feature) continue;

        this.results.total++;
        const testStart = Date.now();

        try {
          for (const hook of suite.beforeEach) {
            await hook();
          }

          await test.fn();

          for (const hook of suite.afterEach) {
            await hook();
          }

          this.results.passed++;
          if (filterOptions.verbose) {
            console.log(`  ✓ ${test.name} (${Date.now() - testStart}ms)`);
          }
        } catch (err) {
          this.results.failed++;
          const failure = {
            suite: suite.name,
            test: test.name,
            tier: test.tier,
            feature: test.feature,
            error: err.message || String(err),
            stack: err.stack,
          };
          this.results.failures.push(failure);
          console.error(`  ✗ [FAIL] ${suite.name} > ${test.name}`);
          console.error(`    Error: ${err.message}`);

          if (filterOptions.bail) {
            console.error(`Bailing out on first failure.`);
            break;
          }
        }
      }

      for (const hook of suite.afterAll) {
        await hook();
      }

      if (filterOptions.bail && this.results.failed > 0) {
        break;
      }
    }

    this.results.durationMs = Date.now() - startTime;
    return this.results;
  }
}

export const globalTestContext = new TestContext();

export function describe(name, fn) {
  globalTestContext.describe(name, fn);
}

export function it(name, fn) {
  globalTestContext.it(name, fn);
}

export function beforeEach(fn) {
  globalTestContext.beforeEach(fn);
}

export function afterEach(fn) {
  globalTestContext.afterEach(fn);
}

export function beforeAll(fn) {
  globalTestContext.beforeAll(fn);
}

export function afterAll(fn) {
  globalTestContext.afterAll(fn);
}

export function setTestScope(tier, feature) {
  globalTestContext.setContext(tier, feature);
}

export function expect(actual) {
  return {
    toBe(expected) {
      if (actual !== expected) {
        throw new AssertionError(`Expected ${JSON.stringify(actual)} to be ${JSON.stringify(expected)}`);
      }
    },
    not: {
      toBe(expected) {
        if (actual === expected) {
          throw new AssertionError(`Expected ${JSON.stringify(actual)} not to be ${JSON.stringify(expected)}`);
        }
      },
      toEqual(expected) {
        const aStr = JSON.stringify(actual);
        const eStr = JSON.stringify(expected);
        if (aStr === eStr) {
          throw new AssertionError(`Expected objects not to deeply equal:\n${aStr}`);
        }
      },
      toContain(expected) {
        if (Array.isArray(actual) && actual.includes(expected)) {
          throw new AssertionError(`Expected array not to contain ${JSON.stringify(expected)}`);
        }
        if (typeof actual === "string" && actual.includes(expected)) {
          throw new AssertionError(`Expected string not to contain "${expected}"`);
        }
      },
      toThrow() {
        if (typeof actual !== "function") {
          throw new AssertionError("expect(target).not.toThrow() requires target to be a function");
        }
        try {
          const res = actual();
          if (res && typeof res.then === "function") {
            return res.then(
              () => {},
              (err) => {
                throw new AssertionError(`Expected async function not to throw, but it threw: ${err.message}`);
              }
            );
          }
        } catch (err) {
          throw new AssertionError(`Expected function not to throw, but it threw: ${err.message}`);
        }
      },
    },
    toEqual(expected) {
      const aStr = JSON.stringify(actual);
      const eStr = JSON.stringify(expected);
      if (aStr !== eStr) {
        throw new AssertionError(`Expected deep equality:\nActual:   ${aStr}\nExpected: ${eStr}`);
      }
    },
    toBeGreaterThan(expected) {
      if (!(actual > expected)) {
        throw new AssertionError(`Expected ${actual} to be > ${expected}`);
      }
    },
    toBeGreaterThanOrEqual(expected) {
      if (!(actual >= expected)) {
        throw new AssertionError(`Expected ${actual} to be >= ${expected}`);
      }
    },
    toBeLessThan(expected) {
      if (!(actual < expected)) {
        throw new AssertionError(`Expected ${actual} to be < ${expected}`);
      }
    },
    toBeLessThanOrEqual(expected) {
      if (!(actual <= expected)) {
        throw new AssertionError(`Expected ${actual} to be <= ${expected}`);
      }
    },
    toBeCloseTo(expected, delta = 0.001) {
      if (Math.abs(actual - expected) > delta) {
        throw new AssertionError(`Expected ${actual} to be close to ${expected} (delta: ${delta})`);
      }
    },
    toBeTruthy() {
      if (!actual) {
        throw new AssertionError(`Expected ${actual} to be truthy`);
      }
    },
    toBeFalsy() {
      if (actual) {
        throw new AssertionError(`Expected ${actual} to be falsy`);
      }
    },
    toBeNull() {
      if (actual !== null) {
        throw new AssertionError(`Expected ${actual} to be null`);
      }
    },
    toBeUndefined() {
      if (actual !== undefined) {
        throw new AssertionError(`Expected ${actual} to be undefined`);
      }
    },
    toBeDefined() {
      if (actual === undefined) {
        throw new AssertionError(`Expected value to be defined`);
      }
    },
    toContain(item) {
      if (Array.isArray(actual) && !actual.includes(item)) {
        throw new AssertionError(`Expected array to contain ${JSON.stringify(item)}`);
      }
      if (typeof actual === "string" && !actual.includes(item)) {
        throw new AssertionError(`Expected string to contain "${item}"`);
      }
    },
    toMatch(regex) {
      if (!regex.test(String(actual))) {
        throw new AssertionError(`Expected "${actual}" to match regex ${regex}`);
      }
    },
    toThrow(expectedSubstring) {
      let threw = false;
      let thrownError = null;
      try {
        if (typeof actual !== "function") {
          throw new AssertionError("expect(target).toThrow() requires target to be a function");
        }
        actual();
      } catch (err) {
        threw = true;
        thrownError = err;
      }
      if (!threw) {
        throw new AssertionError("Expected function to throw an error, but it did not");
      }
      if (expectedSubstring && !thrownError.message.includes(expectedSubstring)) {
        throw new AssertionError(`Expected error message to include "${expectedSubstring}", got "${thrownError.message}"`);
      }
    },
  };
}
