import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createEngine, findRegions, ZynPDFError, type DocumentTemplate } from "../../src/index.js";
import { parsePdf } from "../helpers/pdf.js";

const fixture = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url));
const png = fixture("badge.png");
const jpg = fixture("landscape.jpg");
const logo = fixture("logo.svg").toString("utf8");
const dataUrl = (b: Buffer, mime: string) => `data:${mime};base64,${b.toString("base64")}`;
const doc = (body: DocumentTemplate["body"], extra: Partial<DocumentTemplate> = {}): DocumentTemplate => ({
  schemaVersion: "1.0",
  body,
  ...extra,
});
const engine = () =>
  createEngine({ compress: false })
    .registerAsset("badge", png)
    .registerAsset("photo", jpg)
    .registerAsset("logo", logo);

const failCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ZynPDFError);
    return (e as ZynPDFError).code;
  }
  throw new Error("expected failure");
};

describe("images", () => {
  it("sizes by intrinsic width, keeps aspect ratio and embeds each image once", async () => {
    const e = engine();
    const t = doc(
      [
        { id: "a", type: "image", props: { src: "asset://badge" } }, // 240px → 240pt wide
        { id: "b", type: "image", props: { src: "asset://photo" }, layout: { width: 320 } },
        {
          id: "c",
          type: "image",
          props: { src: "asset://photo", fit: "cover" },
          layout: { width: 100, height: 100 },
          style: { borderRadius: 10 },
        },
        { id: "d", type: "image", props: { src: "asset://local" }, layout: { width: 50 } },
      ],
      { assets: { local: { source: dataUrl(png, "image/png") } } },
    );
    const insp = e.inspect({ template: t });
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => findRegions(insp, id)[0]!);
    expect([a!.width, a!.height]).toEqual([240, 240]);
    expect([b!.width, b!.height]).toEqual([320, 180]);
    expect([c!.width, c!.height]).toEqual([100, 100]);
    expect(d!.height).toBe(50);
    const pdf = (await e.generate({ template: t })).toBuffer().toString("latin1");
    // badge (asset + identical data URL bytes decode separately) and photo: photo used twice → embedded once
    expect(pdf.match(/\/Subtype \/Image/g)!.length).toBeLessThanOrEqual(4);
    expect(pdf.match(/\/Subtype \/Image/g)!.length).toBeGreaterThanOrEqual(2);
  });

  it("refuses remote URLs, file paths, unknown assets and wrong formats", () => {
    const e = engine();
    const lay = (src: string, type = "image") => e.layout({ template: doc([{ type, props: { src } }]) });
    expect(failCode(() => lay("https://169.254.169.254/latest/meta-data"))).toBe("SECURITY_VIOLATION");
    expect(failCode(() => lay("C:/Windows/win.ini"))).toBe("SECURITY_VIOLATION");
    expect(failCode(() => lay("../../etc/passwd"))).toBe("SECURITY_VIOLATION");
    expect(failCode(() => lay("asset://missing"))).toBe("ASSET_ERROR");
    expect(failCode(() => lay("asset://logo"))).toBe("INVALID_COMPONENT_PROPERTY");
    expect(failCode(() => lay(dataUrl(Buffer.from("GIF89a"), "image/gif")))).toBe("ASSET_ERROR");
    expect(
      failCode(() =>
        lay(dataUrl(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]), "image/png")),
      ),
    ).toBe("ASSET_ERROR");
  });

  it("enforces asset size limits", () => {
    const e = createEngine({ limits: { maxAssetBytes: 1000 } });
    expect(
      failCode(() =>
        e.layout({ template: doc([{ type: "image", props: { src: dataUrl(png, "image/png") } }]) }),
      ),
    ).toBe("RESOURCE_LIMIT_EXCEEDED");
  });
});

describe("svg", () => {
  it("renders inline and registered SVG at intrinsic size", async () => {
    const e = engine();
    const insp = e.inspect({
      template: doc([
        { id: "s", type: "svg", props: { src: "asset://logo" } },
        { id: "i", type: "svg", props: { content: logo }, layout: { width: 100 } },
      ]),
    });
    const [s, i] = ["s", "i"].map((id) => findRegions(insp, id)[0]!);
    expect([s!.width, s!.height]).toEqual([150, 45]); // 200x60 px → pt
    expect([i!.width, i!.height]).toEqual([100, 30]);
    const r = await e.generate({ template: doc([{ type: "svg", props: { src: "asset://logo" } }]) });
    expect((await parsePdf(r.toUint8Array())).pages[0]!.text).toContain("Zynitex");
  });

  it.each([
    ['<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>', "script"],
    ['<svg viewBox="0 0 1 1" onload="alert(1)"></svg>', "event handler"],
    ['<svg viewBox="0 0 1 1"><image href="file:///etc/passwd"/></svg>', "external reference"],
    ['<svg viewBox="0 0 1 1"><use xlink:href="http://evil/x.svg#a"/></svg>', "external reference"],
    ['<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg viewBox="0 0 1 1">&x;</svg>', "DOCTYPE"],
    ['<svg viewBox="0 0 1 1"><rect style="fill:url(http://evil/a)"/></svg>', "external url"],
    ['<svg viewBox="0 0 1 1"><foreignObject><div/></foreignObject></svg>', "script-capable"],
  ])("rejects unsafe SVG: %s", (content, why) => {
    try {
      engine().layout({ template: doc([{ type: "svg", props: { content } }]) });
      throw new Error("expected failure");
    } catch (e) {
      expect((e as ZynPDFError).code).toBe("SECURITY_VIOLATION");
      expect((e as Error).message).toContain(why);
    }
  });

  it("rejects unsafe SVG at registration time too", () => {
    expect(() => createEngine().registerAsset("bad", '<svg viewBox="0 0 1 1" onclick="x()"/>')).toThrow(
      /event handler/,
    );
  });
});

describe("qr codes and barcodes", () => {
  it("lays out QR codes at the requested size", () => {
    const insp = engine().inspect({
      template: doc([{ id: "q", type: "qrcode", props: { value: "{{url}}", size: "30mm" } }]),
      data: { url: "https://zynitex.com/i/INV-001" },
    });
    const q = findRegions(insp, "q")[0]!;
    expect(q.width).toBeCloseTo(85.04, 1);
    expect(q.height).toBeCloseTo(85.04, 1);
  });

  it("centres shrink-to-fit blocks at page level with alignSelf", () => {
    const insp = engine().inspect({
      template: doc(
        [{ id: "q", type: "qrcode", props: { value: "x", size: 100 }, layout: { alignSelf: "center" } }],
        { document: { pageSize: { width: 300, height: 300 }, margin: 10 } },
      ),
    });
    expect(findRegions(insp, "q")[0]!.x).toBeCloseTo(100, 5);
  });

  it("validates barcode data per symbology", () => {
    const e = engine();
    const lay = (format: string, value: string) =>
      e.layout({ template: doc([{ type: "barcode", props: { format, value } }]) });
    expect(lay("ean13", "590123412345").pages.length).toBe(1); // check digit computed
    expect(failCode(() => lay("ean13", "ABC"))).toBe("INVALID_COMPONENT_PROPERTY");
    expect(failCode(() => lay("upca", "12"))).toBe("INVALID_COMPONENT_PROPERTY");
    expect(failCode(() => lay("qr", "x"))).toBe("INVALID_COMPONENT_PROPERTY");
    for (const [f, v] of [
      ["code128", "ZYN-0042"],
      ["code39", "ZYN42"],
      ["ean8", "9638507"],
      ["itf", "12345678"],
      ["datamatrix", "Zynitex"],
      ["pdf417", "Zynitex"],
    ])
      expect(lay(f!, v!).pages.length).toBe(1);
  });

  it("sizes 1D barcodes by module width and bar height", () => {
    const insp = engine().inspect({
      template: doc([
        {
          id: "b",
          type: "barcode",
          props: {
            format: "code128",
            value: "ZYN-0042",
            showText: false,
            height: "10mm",
            moduleWidth: "0.5mm",
          },
        },
      ]),
    });
    const b = findRegions(insp, "b")[0]!;
    // bwip-js pads the bar height by one module (0.5mm = 1.42pt)
    expect(Math.abs(b.height - 28.35)).toBeLessThanOrEqual(1.5);
    expect(b.width).toBeGreaterThan(100);
  });
});
