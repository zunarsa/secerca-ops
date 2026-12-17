import { describe, expect, it } from "vitest";
import {
  DEFAULT_RECEIPT_NAME_TEMPLATE,
  MAX_RECEIPT_NAME_LENGTH,
  buildTokens,
  describeOriginalName,
  extensionFor,
  renderReceiptName,
  slugify,
  stripExtension,
} from "./receiptNaming";

const base = {
  date: "2026-12-17",
  branchName: "Secerca Pusat",
  category: "Bahan baku",
  description: "Susu segar 10 liter",
  amount: 125000,
  userEmail: "zunarsahafizh@gmail.com",
  sequence: 2,
  mimeType: "image/jpeg",
};

describe("receipt naming tokens", () => {
  it("normalizes text into a safe slug", () => {
    expect(slugify("Secerca Pusat")).toBe("secerca-pusat");
    expect(slugify("Café  Ångström!!")).toBe("cafe-angstrom");
    expect(slugify("   ")).toBe("-");
    expect(slugify("a".repeat(100), 10)).toBe("a".repeat(10));
  });

  it("derives extensions from mime type with a filename fallback", () => {
    expect(extensionFor("image/jpeg")).toBe("jpg");
    expect(extensionFor("application/pdf")).toBe("pdf");
    expect(extensionFor("", "nota.SCAN.PNG")).toBe("png");
    expect(extensionFor("application/octet-stream")).toBe("bin");
  });

  it("splits a filename without destroying dotfiles or names without extension", () => {
    expect(stripExtension("nota.scan.jpg")).toBe("nota.scan");
    expect(stripExtension("nota")).toBe("nota");
    expect(stripExtension(".env")).toBe(".env");
  });

  it("exposes formatted date and zero-padded sequence tokens", () => {
    const tokens = buildTokens(base);
    expect(tokens.date).toBe("2026-12-17");
    expect(tokens.date8).toBe("20261217");
    expect(tokens.tahun).toBe("2026");
    expect(tokens.bulan).toBe("12");
    expect(tokens.hari).toBe("17");
    expect(tokens.seq).toBe("002");
    expect(tokens.branch).toBe("secerca-pusat");
    expect(tokens.ext).toBe("jpg");
  });
});

describe("receipt name rendering", () => {
  it("renders the default template end to end", () => {
    expect(DEFAULT_RECEIPT_NAME_TEMPLATE).toBe("{date}_{branch}_{category}_{amount}_{seq}");
    expect(renderReceiptName(undefined, base)).toBe("2026-12-17_secerca-pusat_bahan-baku_125000_002.jpg");
  });

  it("always appends an extension exactly once", () => {
    expect(renderReceiptName("{date}-{seq}.{ext}", base)).toBe("2026-12-17-002.jpg");
    expect(renderReceiptName("{date}-{seq}", base)).toBe("2026-12-17-002.jpg");
    expect(renderReceiptName("{date}-{seq}.jpg", base)).toBe("2026-12-17-002.jpg");
  });

  it("drops unknown tokens instead of leaving braces behind", () => {
    expect(renderReceiptName("{date}-{tidakada}-{seq}", base)).toBe("2026-12-17-002.jpg");
    expect(renderReceiptName("{date}-{tidakada}-{seq}", base)).not.toMatch(/[{}]/);
  });

  it("supports custom ordering and Indonesian aliases", () => {
    expect(renderReceiptName("{tanggal8}_{cabang}_{kategori}_{nominal}_{urut}", base)).toBe("20261217_secerca-pusat_bahan-baku_125000_002.jpg");
    expect(renderReceiptName("{tahun}.{bulan}.{keterangan}", base)).toBe("2026.12.susu-segar-10-liter.jpg");
  });

  it("falls back to a deterministic name when the template yields nothing", () => {
    expect(renderReceiptName("{}", base)).toBe("nota-20261217-002.jpg");
    expect(renderReceiptName("///", base)).toBe("nota-20261217-002.jpg");
  });

  it("strips path and control characters from the final name", () => {
    const name = renderReceiptName("{description}", { ...base, description: "a/b\\c:d*e?f\"g<h>i|j" });
    expect(name).not.toMatch(/[\\/:*?"<>|]/);
    expect(name.endsWith(".jpg")).toBe(true);
  });

  it("respects the maximum name length", () => {
    const name = renderReceiptName("{description}", { ...base, description: "x".repeat(400) });
    expect(name.length).toBeLessThanOrEqual(MAX_RECEIPT_NAME_LENGTH + 5);
  });

  it("is stable for the same input", () => {
    expect(renderReceiptName(undefined, base)).toBe(renderReceiptName(undefined, base));
  });
});

describe("original name helper", () => {
  it("keeps a readable label without path characters", () => {
    expect(describeOriginalName("nota/../kafe.jpg")).toBe("nota_.._kafe");
    expect(describeOriginalName("IMG_20261217.jpg")).toBe("IMG_20261217");
  });
});
