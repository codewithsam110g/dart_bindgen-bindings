import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, test } from "vitest";
import { loadRepository } from "../../src/config.ts";
import { pubspecFor, renderChangelog, renderPubspec, renderReadme } from "../../src/package.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const libraries = loadRepository(root).libraries;
const leaflet = libraries.find((item) => item.name === "bindgen_types_leaflet")!;
const h3 = libraries.find((item) => item.name === "bindgen_h3_js")!;

describe("pubspec.yaml", () => {
  test.each(libraries.map((item) => [item.name, item] as const))("%s: the YAML is the pubspec object, so the archive and the index agree", (_name, library) => {
    expect(parse(renderPubspec(pubspecFor(library)))).toEqual(pubspecFor(library));
  });

  test("version follows D-47: the library's major and minor, our revision as the patch", () => {
    expect(pubspecFor(leaflet).version).toBe("1.9.0");
    expect(pubspecFor({ ...leaflet, packageVersion: "1.9.3" }).version).toBe("1.9.3");
  });

  test("it is never publishable to pub.dev, and it needs only package:web", () => {
    const spec = pubspecFor(h3);
    expect(spec.publish_to).toBe("none");
    expect(spec.dependencies).toEqual({ web: "^1.1.0" });
  });
});

describe("the texts in the archive", () => {
  const context = { dev: false, entryLibraries: ["index.dart"], generatorCommand: "dart_bindgen -d node_modules/@types/leaflet/index.d.ts -o lib --target js_interop" };
  const all = [renderReadme(leaflet, context), renderReadme(h3, { ...context, entryLibraries: ["types.dart"] }), renderChangelog(leaflet), renderPubspec(pubspecFor(h3))];

  test("hold no path of this machine, since an archive is public and built from a clean directory", () => {
    for (const text of all) {
      expect(text).not.toMatch(/\/Users\/|\/home\/|\/private\/|\/tmp\/|\/var\/folders|[A-Z]:\\/);
    }
  });

  test("hold no em dash (the project's documents avoid them)", () => {
    for (const text of all) expect(text).not.toContain("\u2014");
  });

  test("the README names the exact inputs, the generator command and the way to verify", () => {
    const readme = renderReadme(leaflet, context);
    expect(readme).toContain(leaflet.integrity);
    expect(readme).toContain(leaflet.linked[0]!.integrity);
    expect(readme).toContain("@types/geojson");
    expect(readme).toContain(context.generatorCommand);
    expect(readme).toContain("gh attestation verify");
    expect(readme).toContain("pubspec.lock");
    expect(readme).toContain("import 'package:bindgen_types_leaflet/index.dart';");
    expect(readme).toContain('version: ">=1.9.0 <1.10.0"');
  });

  test("a development build says so at the top of its README, and a release does not", () => {
    expect(renderReadme(h3, { ...context, dev: true })).toMatch(/^> This is a development build/);
    expect(renderReadme(h3, context)).not.toContain("development build");
  });

  test("the README names the JavaScript global only when the config has one", () => {
    expect(renderReadme(h3, context)).toContain("through the global `h3`");
    expect(renderReadme(leaflet, context)).not.toContain("through the global");
  });

  test("the changelog lists each version, newest first", () => {
    const text = renderChangelog({ ...h3, changelog: [{ version: "4.5.1", note: "Second." }, { version: "4.5.0", note: "First." }] });
    expect(text.indexOf("## 4.5.1")).toBeLessThan(text.indexOf("## 4.5.0"));
    expect(text).toContain("Second.");
  });
});
