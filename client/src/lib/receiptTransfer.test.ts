import { describe, expect, it } from "vitest";
import { base64ToBytes, readBlobPartAsBase64 } from "./receiptTransfer";

describe("receipt transfer helpers", () => {
  it("encodes only the requested file part", async () => {
    const file = new Blob([new Uint8Array([0, 1, 2, 255, 4])]);
    const encoded = await readBlobPartAsBase64(file, 1, 3);
    expect([...base64ToBytes(encoded)]).toEqual([1, 2, 255]);
  });

  it("rejects invalid offsets and malformed base64", async () => {
    const file = new Blob([new Uint8Array([1])]);
    await expect(readBlobPartAsBase64(file, 1)).rejects.toThrow("Posisi bagian file tidak valid.");
    expect(() => base64ToBytes("not-base64")).toThrow("Data bukti yang diterima tidak valid.");
  });
});
