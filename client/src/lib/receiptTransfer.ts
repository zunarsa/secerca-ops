export const RECEIPT_UPLOAD_CHUNK_BYTES = 1024 * 1024;

export async function readBlobPartAsBase64(blob: Blob, offset: number, maxBytes = RECEIPT_UPLOAD_CHUNK_BYTES): Promise<string> {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= blob.size) {
    throw new Error("Posisi bagian file tidak valid.");
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new Error("Ukuran bagian file tidak valid.");
  }

  const bytes = new Uint8Array(await blob.slice(offset, Math.min(blob.size, offset + maxBytes)).arrayBuffer());
  if (!bytes.length) throw new Error("Bagian file kosong.");

  let binary = "";
  const conversionBlockSize = 0x8000;
  for (let index = 0; index < bytes.length; index += conversionBlockSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + conversionBlockSize));
  }
  return btoa(binary);
}

export function base64ToBytes(encoded: string): Uint8Array {
  if (!encoded || encoded.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw new Error("Data bukti yang diterima tidak valid.");
  }
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
