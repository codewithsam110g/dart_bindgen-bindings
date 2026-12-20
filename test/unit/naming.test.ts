import { describe, expect, test } from "vitest";
import { archiveFileName, bindingsName, bindingsVersion, isNpmName } from "../../src/naming.ts";

describe("D-47's naming rule", () => {
  test.each([
    ["h3-js", "bindgen_h3_js"], // the decision's own examples
    ["@codemirror/view", "bindgen_codemirror_view"],
    ["@types/leaflet", "bindgen_types_leaflet"],
    ["@types/matter-js", "bindgen_types_matter_js"],
    ["highlight.js", "bindgen_highlight_js"],
    ["socket.io-client", "bindgen_socket_io_client"],
    ["@types/google.maps", "bindgen_types_google_maps"],
    ["JSONStream", "bindgen_jsonstream"], // an older name with capitals is lowercased
  ])("%s becomes %s", (npm, name) => {
    expect(bindingsName(npm)).toBe(name);
  });

  test("the names are valid Dart package names", () => {
    for (const npm of ["h3-js", "@types/three", "pixi.js", "@codemirror/view", "tone", "a~b"]) {
      expect(bindingsName(npm)).toMatch(/^[a-z][a-z0-9_]*$/);
    }
  });

  test("different npm names can give one name, which is why the index refuses that", () => {
    expect(new Set(["a-b", "a.b", "a_b"].map(bindingsName)).size).toBe(1);
  });

  test.each(["", "has space", "../etc", "@scope", "UPPER/case", "x".repeat(215)])("a name that npm would not accept is refused: %j", (bad) => {
    expect(isNpmName(bad)).toBe(false);
    expect(() => bindingsName(bad)).toThrow();
  });
});

describe("package versions", () => {
  test("take the library's major and minor and our revision as the patch (D-47)", () => {
    expect(bindingsVersion("4.5.0", 0)).toBe("4.5.0");
    expect(bindingsVersion("4.5.9", 3)).toBe("4.5.3");
    expect(bindingsVersion("1.9.23", 0)).toBe("1.9.0");
  });
  test("a prerelease is an exact version too: its major and minor still give the package version (BND3-2)", () => {
    expect(bindingsVersion("3.1.0-beta.0", 0)).toBe("3.1.0");
    expect(bindingsVersion("3.1.0-beta.0", 2)).toBe("3.1.2");
    expect(bindingsVersion("4.5.0-rc.1", 0)).toBe("4.5.0");
  });
  test("a range or a tag is not an exact version", () => {
    expect(() => bindingsVersion("^4.5.0", 0)).toThrow();
    expect(() => bindingsVersion("4.5.x", 0)).toThrow();
    expect(() => bindingsVersion("latest", 0)).toThrow();
    expect(() => bindingsVersion("4.5", 0)).toThrow();
    expect(() => bindingsVersion("4.5.0+build.1", 0)).toThrow(); // build metadata: npm's tarball URLs do not carry it
    expect(() => bindingsVersion(">=3.1.0-beta.0", 0)).toThrow();
  });
  test("archives are named from the package name and version", () => {
    expect(archiveFileName("bindgen_h3_js", "4.5.0")).toBe("bindgen_h3_js-4.5.0.tar.gz");
  });
});
