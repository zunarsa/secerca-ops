/**
 * Secerca Ops — Drive Bridge (versi tanpa Drive REST API)
 *
 * Versi ini HANYA memakai layanan bawaan Apps Script: DriveApp, PropertiesService,
 * CacheService, Utilities. Tidak ada panggilan ke googleapis.com, jadi tidak
 * memerlukan aktivasi "Google Drive API" di Google Cloud Console.
 *
 * Jalankan sekali dari editor:
 *   1) setupDriveFolder  -> membuat folder nota + menyimpan DRIVE_FOLDER_ID
 *   2) diagnoseDrive     -> memastikan konfigurasi sudah lengkap
 * Lalu Deploy > New deployment > Web app (Execute as: Me, Access: Anyone).
 */

const DRIVE_FOLDER_PROPERTY = "DRIVE_FOLDER_ID";
const DRIVE_SECRET_PROPERTY = "DRIVE_HMAC_SECRET";
const UPLOAD_CACHE_PREFIX = "secerca_upload_";
const NONCE_CACHE_PREFIX = "secerca_nonce_";
const UPLOAD_CHUNK_BYTES = 1024 * 1024;
const MAX_RECEIPT_BYTES = 6 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const FOLDER_NAME = "Secerca Ops - Bukti Pengeluaran";
const PARTS_FOLDER_NAME = "Secerca Ops - Temp Uploads";

/* ---------------------------------------------------------------- setup ---- */

/** Buat folder penyimpanan nota di Drive pemilik. Jalankan sekali. */
function setupDriveFolder() {
  const properties = PropertiesService.getScriptProperties();
  const existing = properties.getProperty(DRIVE_FOLDER_PROPERTY);
  if (existing) {
    console.log("Folder nota sudah ada. DRIVE_FOLDER_ID = " + existing);
    return;
  }
  const folder = DriveApp.createFolder(FOLDER_NAME);
  properties.setProperty(DRIVE_FOLDER_PROPERTY, folder.getId());
  console.log("Folder dibuat: " + FOLDER_NAME);
  console.log("SELESAI. DRIVE_FOLDER_ID = " + folder.getId());
}

/** Tampilkan status konfigurasi. Tidak memanggil API apa pun. */
function diagnoseDrive() {
  const properties = PropertiesService.getScriptProperties();
  const folderId = properties.getProperty(DRIVE_FOLDER_PROPERTY);
  const secret = properties.getProperty(DRIVE_SECRET_PROPERTY);
  console.log("Mode: DriveApp bawaan (tanpa Google Drive API).");
  console.log("DRIVE_HMAC_SECRET terisi = " + Boolean(secret) + " (panjang " + (secret ? secret.length : 0) + ")");
  console.log("DRIVE_FOLDER_ID = " + (folderId || "(kosong)"));
  if (!folderId) {
    console.log(">>> Belum ada folder. Jalankan setupDriveFolder dulu.");
    return;
  }
  try {
    const folder = DriveApp.getFolderById(folderId);
    const files = folder.getFiles();
    let count = 0;
    while (files.hasNext() && count < 50) { files.next(); count += 1; }
    console.log(">>> Siap dipakai. Folder '" + folder.getName() + "' dapat diakses, berisi " + count + "+ file.");
  } catch (error) {
    console.log(">>> Folder tidak bisa dibuka: " + error);
  }
}

/* ------------------------------------------------------------- endpoint ---- */

function doGet() {
  const properties = PropertiesService.getScriptProperties();
  return jsonOutput_({
    ok: true,
    service: "Secerca Ops Drive Bridge",
    transport: "driveapp",
    ready: Boolean(properties.getProperty(DRIVE_SECRET_PROPERTY) && properties.getProperty(DRIVE_FOLDER_PROPERTY)),
  });
}

function doPost(event) {
  try {
    if (!event || !event.postData || !event.postData.contents) throw new Error("Invalid request");
    if (event.postData.contents.length > 2200000) throw new Error("Request too large");
    const request = JSON.parse(event.postData.contents);
    verifyRequest_(request);
    const result = dispatch_(request);
    return jsonOutput_(Object.assign({ ok: true }, result));
  } catch (error) {
    console.error("Drive bridge rejected request: " + String((error && error.message) || error));
    return jsonOutput_({ ok: false, error: String((error && error.message) || error || "Permintaan Drive gagal.") });
  }
}

function dispatch_(request) {
  requireConfig_();
  switch (request.action) {
    case "start": return startUpload_(request);
    case "chunk": return uploadChunk_(request);
    case "status": return uploadStatus_(request);
    case "finish": return finishUpload_(request);
    case "downloadChunk": return downloadChunk_(request);
    case "deleteFile": return deleteReceiptFile_(request);
    case "renameFile": return renameReceiptFile_(request);
    default: throw new Error("Unsupported action");
  }
}

/* -------------------------------------------------------------- security --- */

function verifyRequest_(request) {
  const secret = PropertiesService.getScriptProperties().getProperty(DRIVE_SECRET_PROPERTY);
  if (!secret) throw new Error("Bridge secret is not configured");
  if (!request || typeof request !== "object" || Array.isArray(request)) throw new Error("Invalid body");
  const signature = String(request.signature || "");
  const timestamp = Number(request.timestamp);
  const nonce = String(request.nonce || "");
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > 5 * 60 * 1000) throw new Error("Expired request");
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(nonce) || !/^[A-Za-z0-9+/]{43}=$/.test(signature)) throw new Error("Invalid signature format");
  const unsigned = Object.assign({}, request);
  delete unsigned.signature;
  const expected = Utilities.base64Encode(Utilities.computeHmacSha256Signature(canonicalJson_(unsigned), secret, Utilities.Charset.UTF_8));
  if (!constantTimeEqual_(expected, signature)) throw new Error("Invalid signature");
  const cache = CacheService.getScriptCache();
  const nonceKey = NONCE_CACHE_PREFIX + nonce;
  if (cache.get(nonceKey)) throw new Error("Request already used");
  cache.put(nonceKey, "1", 300);
}

function canonicalJson_(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson_).join(",") + "]";
  return "{" + Object.keys(value).sort().map(function (key) {
    return JSON.stringify(key) + ":" + canonicalJson_(value[key]);
  }).join(",") + "}";
}

function constantTimeEqual_(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

function requireConfig_() {
  const properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty(DRIVE_SECRET_PROPERTY)) throw new Error("Bridge secret is not configured");
  if (!properties.getProperty(DRIVE_FOLDER_PROPERTY)) throw new Error("Folder nota belum dibuat. Jalankan setupDriveFolder.");
}

/* ----------------------------------------------------------- upload flow --- */

function receiptsFolder_() {
  const folderId = PropertiesService.getScriptProperties().getProperty(DRIVE_FOLDER_PROPERTY);
  if (!folderId) throw new Error("Folder nota belum dibuat. Jalankan setupDriveFolder.");
  return DriveApp.getFolderById(folderId);
}

/** Folder sementara untuk potongan berkas; dibuat sekali lalu dipakai ulang. */
function partsFolder_(parent) {
  const existing = parent.getFoldersByName(PARTS_FOLDER_NAME);
  if (existing.hasNext()) return existing.next();
  return parent.createFolder(PARTS_FOLDER_NAME);
}

function partName_(uploadId, index) {
  return "__part__" + uploadId + "__" + index;
}

function startUpload_(request) {
  const uploadId = safeUploadId_(request.uploadId);
  const name = safeFileName_(request.name);
  const mimeType = String(request.mimeType || "");
  const size = Number(request.size);
  if (ALLOWED_MIME_TYPES.indexOf(mimeType) < 0) throw new Error("Tipe berkas tidak didukung");
  if (!Number.isInteger(size) || size < 1 || size > MAX_RECEIPT_BYTES) throw new Error("Ukuran berkas tidak valid (maks 6 MB)");

  const properties = PropertiesService.getScriptProperties();
  const cacheKey = UPLOAD_CACHE_PREFIX + uploadId;
  const existing = properties.getProperty(cacheKey);
  if (existing) {
    const state = JSON.parse(existing);
    if (state.name !== name || state.mimeType !== mimeType || state.size !== size) throw new Error("Sesi upload tidak cocok");
    return publicUploadState_(state);
  }
  // Pastikan folder tujuan siap sebelum menerima potongan pertama.
  const parent = receiptsFolder_();
  partsFolder_(parent);
  const state = { uploadId: uploadId, nextOffset: 0, size: size, mimeType: mimeType, name: name, fileId: null, parts: 0, updatedAt: Date.now() };
  saveUploadState_(state);
  return publicUploadState_(state);
}

function uploadChunk_(request) {
  const state = getUploadState_(request.uploadId);
  if (state.fileId) return publicUploadState_(state);
  const offset = Number(request.offset);
  const encoded = String(request.dataBase64 || "");
  const data = Utilities.base64Decode(encoded);
  const expectedLength = Math.min(UPLOAD_CHUNK_BYTES, state.size - state.nextOffset);
  if (!Number.isInteger(offset) || offset !== state.nextOffset) throw new Error("Offset potongan tidak sesuai");
  if (expectedLength <= 0 || data.length !== expectedLength) throw new Error("Ukuran potongan tidak sesuai");

  const parent = receiptsFolder_();
  const parts = partsFolder_(parent);
  const blob = Utilities.newBlob(data, "application/octet-stream", partName_(state.uploadId, state.parts));
  parts.createFile(blob);

  state.parts += 1;
  state.nextOffset += data.length;
  if (state.nextOffset >= state.size) finalizeUpload_(state, parts);
  else saveUploadState_(state);
  return publicUploadState_(state);
}

/** Gabungkan potongan menjadi satu berkas di folder nota, lalu hapus potongan. */
function finalizeUpload_(state, parts) {
  const byteArrays = [];
  let total = 0;
  for (let index = 0; index < state.parts; index += 1) {
    const found = parts.getFilesByName(partName_(state.uploadId, index));
    if (!found.hasNext()) throw new Error("Potongan berkas hilang. Ulangi upload dari awal.");
    const bytes = found.next().getBlob().getBytes();
    byteArrays.push(bytes);
    total += bytes.length;
  }
  if (total !== state.size) throw new Error("Ukuran gabungan tidak cocok: " + total + " vs " + state.size);

  const merged = new Array(total);
  let cursor = 0;
  for (let index = 0; index < byteArrays.length; index += 1) {
    const chunk = byteArrays[index];
    for (let position = 0; position < chunk.length; position += 1) merged[cursor + position] = chunk[position];
    cursor += chunk.length;
  }

  const parent = receiptsFolder_();
  const file = parent.createFile(Utilities.newBlob(merged, state.mimeType, state.name));
  state.fileId = file.getId();
  state.nextOffset = state.size;
  saveUploadState_(state);

  for (let index = 0; index < state.parts; index += 1) {
    const found = parts.getFilesByName(partName_(state.uploadId, index));
    while (found.hasNext()) found.next().setTrashed(true);
  }
  parts.setTrashed(true);
}

function uploadStatus_(request) {
  const state = getUploadState_(request.uploadId);
  if (!state.fileId && state.nextOffset >= state.size) finalizeUpload_(state, partsFolder_(receiptsFolder_()));
  return publicUploadState_(state);
}

function finishUpload_(request) {
  const key = UPLOAD_CACHE_PREFIX + safeUploadId_(request.uploadId);
  const properties = PropertiesService.getScriptProperties();
  const value = properties.getProperty(key);
  if (value) {
    const state = JSON.parse(value);
    if (!state.fileId) throw new Error("Upload belum selesai");
    properties.deleteProperty(key);
  }
  return { cleared: true };
}

/* ------------------------------------------------------------ read/delete -- */

function resolveReceiptFile_(fileId) {
  const id = String(fileId || "");
  if (!/^[A-Za-z0-9_-]{10,256}$/.test(id)) throw new Error("ID berkas tidak valid");
  const folder = receiptsFolder_();
  const file = DriveApp.getFileById(id);
  let inFolder = false;
  const parents = file.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === folder.getId()) { inFolder = true; break; }
  }
  if (!inFolder) throw new Error("Berkas tidak ada di folder nota");
  return file;
}

function downloadChunk_(request) {
  const offset = Number(request.offset);
  const totalSize = Number(request.totalSize);
  if (!Number.isInteger(offset) || offset < 0) throw new Error("Offset unduhan tidak valid");
  if (!Number.isInteger(totalSize) || totalSize < 1 || totalSize > MAX_RECEIPT_BYTES) throw new Error("Ukuran unduhan tidak valid");
  if (offset % UPLOAD_CHUNK_BYTES !== 0 || offset >= totalSize) throw new Error("Offset unduhan tidak valid");

  const file = resolveReceiptFile_(request.fileId);
  const type = String(file.getMimeType() || "");
  if (ALLOWED_MIME_TYPES.indexOf(type) < 0) throw new Error("Tipe berkas nota tidak didukung");
  if (Number(file.getSize()) !== totalSize) throw new Error("Ukuran berkas nota berubah");

  const bytes = file.getBlob().getBytes();
  if (bytes.length !== totalSize) throw new Error("Ukuran berkas nota tidak cocok");
  const end = Math.min(offset + UPLOAD_CHUNK_BYTES, totalSize);
  const part = bytes.slice(offset, end);
  return { dataBase64: Utilities.base64Encode(part), offset: offset, totalSize: totalSize, name: file.getName(), mimeType: type };
}

function deleteReceiptFile_(request) {
  const file = resolveReceiptFile_(request.fileId);
  file.setTrashed(true);
  return { deleted: true };
}

/** Ganti nama berkas nota (mis. setelah penamaan otomatis ditetapkan). */
function renameReceiptFile_(request) {
  const newName = String(request.name || "").replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim();
  if (!newName || newName.length > 255) throw new Error("Nama berkas baru tidak valid");
  const file = resolveReceiptFile_(request.fileId);
  file.setName(newName);
  return { renamed: true, name: file.getName() };
}

/* ---------------------------------------------------------------- helpers -- */

function getUploadState_(uploadId) {
  const key = UPLOAD_CACHE_PREFIX + safeUploadId_(uploadId);
  const properties = PropertiesService.getScriptProperties();
  const value = properties.getProperty(key);
  if (!value) throw new Error("Sesi upload tidak ditemukan atau kedaluwarsa");
  const state = JSON.parse(value);
  if (!state.updatedAt || Date.now() - Number(state.updatedAt) > 24 * 60 * 60 * 1000) {
    properties.deleteProperty(key);
    throw new Error("Sesi upload kedaluwarsa");
  }
  return state;
}

function saveUploadState_(state) {
  state.updatedAt = Date.now();
  PropertiesService.getScriptProperties().setProperty(UPLOAD_CACHE_PREFIX + state.uploadId, JSON.stringify(state));
}

function publicUploadState_(state) {
  return { uploadId: state.uploadId, nextOffset: state.nextOffset, size: state.size, fileId: state.fileId || null, name: state.name, mimeType: state.mimeType, complete: Boolean(state.fileId) };
}

function safeUploadId_(value) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(id)) throw new Error("ID upload tidak valid");
  return id;
}

function safeFileName_(value) {
  const name = String(value || "receipt").replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 255);
  return name || "receipt";
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
