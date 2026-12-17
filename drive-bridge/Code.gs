const DRIVE_FOLDER_PROPERTY = "DRIVE_FOLDER_ID";
const DRIVE_SECRET_PROPERTY = "DRIVE_HMAC_SECRET";
const UPLOAD_CACHE_PREFIX = "secerca_upload_";
const NONCE_CACHE_PREFIX = "secerca_nonce_";
const UPLOAD_CHUNK_BYTES = 1024 * 1024;
const UPLOAD_ALIGNMENT_BYTES = 256 * 1024;
const MAX_RECEIPT_BYTES = 6 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

function doGet() {
  const properties = PropertiesService.getScriptProperties();
  return jsonOutput_({ ok: true, service: "Secerca Ops Drive Bridge", ready: Boolean(properties.getProperty(DRIVE_SECRET_PROPERTY) && properties.getProperty(DRIVE_FOLDER_PROPERTY)) });
}

function doPost(event) {
  try {
    if (!event || !event.postData || !event.postData.contents || event.postData.contents.length > 2200000) {
      throw new Error("Invalid request");
    }
    const request = JSON.parse(event.postData.contents);
    verifyRequest_(request);
    const result = dispatch_(request);
    return jsonOutput_(Object.assign({ ok: true }, result));
  } catch (error) {
    console.error("Drive bridge rejected request: " + String(error && error.message || "unknown"));
    return jsonOutput_({ ok: false, error: "Permintaan Drive tidak valid atau gagal." });
  }
}

/** Run once from the Apps Script editor. It creates a private folder in the Owner's Drive. */
function setupDriveFolder() {
  const properties = PropertiesService.getScriptProperties();
  const existing = properties.getProperty(DRIVE_FOLDER_PROPERTY);
  if (existing) {
    console.log("Folder nota sudah diinisialisasi. DRIVE_FOLDER_ID = " + existing);
    return;
  }
  let folderId = "";
  // DriveApp is a built-in service: it works even when the Drive REST API is not
  // enabled yet, so folder setup never blocks on a Cloud console step.
  try {
    const folder = DriveApp.createFolder("Secerca Ops - Bukti Pengeluaran");
    folderId = folder.getId();
    console.log("Folder dibuat lewat DriveApp.");
  } catch (driveAppError) {
    console.log("DriveApp gagal (" + driveAppError + "), mencoba Drive REST API...");
    const response = driveApi_("post", "https://www.googleapis.com/drive/v3/files?fields=id", {
      name: "Secerca Ops - Bukti Pengeluaran",
      mimeType: "application/vnd.google-apps.folder",
    });
    const folder = parseDriveJson_(response);
    folderId = String(folder.id || "");
    console.log("Folder dibuat lewat Drive REST API.");
  }
  if (!folderId) throw new Error("Folder nota tidak bisa dibuat.");
  properties.setProperty(DRIVE_FOLDER_PROPERTY, folderId);
  console.log("SELESAI. DRIVE_FOLDER_ID = " + folderId);
}

/** Jalankan ini untuk memastikan Drive REST API (dipakai upload nota) sudah aktif. */
function diagnoseDrive() {
  const properties = PropertiesService.getScriptProperties();
  const token = ScriptApp.getOAuthToken();
  const about = UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/about?fields=user", {
    headers: { Authorization: "Bearer " + token },
    muteHttpExceptions: true,
  });
  const status = about.getResponseCode();
  console.log("Drive REST API -> HTTP " + status);
  console.log("Respons: " + String(about.getContentText() || "").replace(/\s+/g, " ").slice(0, 400));
  if (status === 403 && String(about.getContentText()).indexOf("has not been used in project") >= 0) {
    console.log(">>> Drive API BELUM AKTIF. Buka tautan di pesan di atas lalu klik Enable, tunggu 2 menit, ulangi diagnoseDrive.");
  } else if (status === 200) {
    console.log(">>> Drive REST API siap dipakai upload nota.");
  }
  console.log("DRIVE_FOLDER_ID = " + (properties.getProperty(DRIVE_FOLDER_PROPERTY) || "(kosong)"));
  console.log("DRIVE_HMAC_SECRET terisi = " + Boolean(properties.getProperty(DRIVE_SECRET_PROPERTY)));
}

function dispatch_(request) {
  requireConfig_();
  if (request.action === "start") return startUpload_(request);
  if (request.action === "chunk") return uploadChunk_(request);
  if (request.action === "status") return uploadStatus_(request);
  if (request.action === "downloadChunk") return downloadChunk_(request);
  if (request.action === "finish") return finishUpload_(request);
  if (request.action === "deleteFile") return deleteReceiptFile_(request);
  throw new Error("Unsupported action");
}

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
  if (!properties.getProperty(DRIVE_SECRET_PROPERTY) || !properties.getProperty(DRIVE_FOLDER_PROPERTY)) throw new Error("Bridge is not initialized");
}

function startUpload_(request) {
  const uploadId = safeUploadId_(request.uploadId);
  const name = safeFileName_(request.name);
  const mimeType = String(request.mimeType || "");
  const size = Number(request.size);
  if (ALLOWED_MIME_TYPES.indexOf(mimeType) < 0 || !Number.isInteger(size) || size < 1 || size > MAX_RECEIPT_BYTES) throw new Error("Unsupported receipt file");
  const cacheKey = UPLOAD_CACHE_PREFIX + uploadId;
  const existing = PropertiesService.getScriptProperties().getProperty(cacheKey);
  if (existing) {
    const state = JSON.parse(existing);
    if (state.name !== name || state.mimeType !== mimeType || state.size !== size) throw new Error("Upload session mismatch");
    return publicUploadState_(state);
  }

  const folderId = PropertiesService.getScriptProperties().getProperty(DRIVE_FOLDER_PROPERTY);
  const metadata = { name: name, mimeType: mimeType, parents: [folderId], description: "Secerca Ops private expense receipt" };
  const referenceTag = request.referenceTag ? String(request.referenceTag) : "";
  if (referenceTag) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(referenceTag)) throw new Error("Invalid receipt reference tag");
    const matches = findReceiptByTag_(referenceTag);
    if (matches.length) {
      const found = matches[0];
      if (Number(found.size) !== size || found.mimeType !== mimeType || String(found.name || "") !== name) throw new Error("Existing receipt reference does not match the source");
      const completed = { uploadId: uploadId, uploadUrl: "", nextOffset: size, size: size, mimeType: mimeType, name: name, fileId: String(found.id), updatedAt: Date.now() };
      saveUploadState_(completed);
      return publicUploadState_(completed);
    }
    metadata.appProperties = { secercaReceiptRef: referenceTag };
  }
  const response = UrlFetchApp.fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,parents", {
    method: "post",
    contentType: "application/json; charset=UTF-8",
    headers: {
      Authorization: "Bearer " + ScriptApp.getOAuthToken(),
      "X-Upload-Content-Type": mimeType,
      "X-Upload-Content-Length": String(size),
    },
    payload: JSON.stringify(metadata),
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) throw new Error("Google Drive did not create an upload session");
  const sessionUrl = headerValue_(response.getHeaders(), "location");
  if (!sessionUrl || sessionUrl.indexOf("https://www.googleapis.com/upload/drive/v3/") !== 0) throw new Error("Google Drive returned an invalid upload session");
  const state = { uploadId: uploadId, uploadUrl: sessionUrl, nextOffset: 0, size: size, mimeType: mimeType, name: name, fileId: null, updatedAt: Date.now() };
  saveUploadState_(state);
  return publicUploadState_(state);
}

function findReceiptByTag_(referenceTag) {
  const folderId = PropertiesService.getScriptProperties().getProperty(DRIVE_FOLDER_PROPERTY);
  const query = "'" + folderId + "' in parents and trashed = false and appProperties has { key='secercaReceiptRef' and value='" + referenceTag + "' }";
  const url = "https://www.googleapis.com/drive/v3/files?spaces=drive&pageSize=10&fields=files(id,name,mimeType,size,parents,trashed)&q=" + encodeURIComponent(query);
  const response = driveApi_("get", url);
  const body = parseDriveJson_(response);
  return Array.isArray(body.files) ? body.files : [];
}

function uploadChunk_(request) {
  const state = getUploadState_(request.uploadId);
  if (state.fileId) return publicUploadState_(state);
  const offset = Number(request.offset);
  const encoded = String(request.dataBase64 || "");
  const data = Utilities.base64Decode(encoded);
  const expectedLength = Math.min(UPLOAD_CHUNK_BYTES, state.size - state.nextOffset);
  if (!Number.isInteger(offset) || offset !== state.nextOffset || expectedLength <= 0 || data.length !== expectedLength) throw new Error("Invalid upload chunk offset or size");

  const end = offset + data.length - 1;
  const response = UrlFetchApp.fetch(state.uploadUrl, {
    method: "put",
    contentType: state.mimeType,
    headers: { "Content-Range": "bytes " + offset + "-" + end + "/" + state.size },
    payload: data,
    muteHttpExceptions: true,
  });
  const status = response.getResponseCode();
  if (status === 308) {
    const range = headerValue_(response.getHeaders(), "range");
    const match = range && range.match(/bytes=0-(\d+)/i);
    state.nextOffset = match ? Number(match[1]) + 1 : offset;
    if (state.nextOffset < offset || state.nextOffset > end + 1 || (state.nextOffset < state.size && state.nextOffset % UPLOAD_ALIGNMENT_BYTES !== 0)) throw new Error("Google Drive returned an invalid upload offset");
    saveUploadState_(state);
    return publicUploadState_(state);
  }
  if (status === 200 || status === 201) {
    const uploaded = JSON.parse(response.getContentText() || "{}");
    state.fileId = String(uploaded.id || "");
    if (!/^[A-Za-z0-9_-]{10,256}$/.test(state.fileId) || String(uploaded.name || "") !== state.name || String(uploaded.mimeType || "") !== state.mimeType || Number(uploaded.size) !== state.size) throw new Error("Google Drive returned invalid file metadata");
    state.nextOffset = state.size;
    saveUploadState_(state);
    return publicUploadState_(state);
  }
  throw new Error("Google Drive upload chunk failed with status " + status);
}

function uploadStatus_(request) {
  const state = getUploadState_(request.uploadId);
  if (state.fileId) return publicUploadState_(state);
  const response = UrlFetchApp.fetch(state.uploadUrl, {
    method: "put",
    headers: { "Content-Range": "bytes */" + state.size },
    payload: "",
    muteHttpExceptions: true,
  });
  const status = response.getResponseCode();
  if (status === 200 || status === 201) {
    const uploaded = JSON.parse(response.getContentText() || "{}");
    state.fileId = String(uploaded.id || "");
    if (!/^[A-Za-z0-9_-]{10,256}$/.test(state.fileId) || String(uploaded.name || "") !== state.name || String(uploaded.mimeType || "") !== state.mimeType || Number(uploaded.size) !== state.size) throw new Error("Google Drive returned invalid file metadata");
    state.nextOffset = state.size;
    saveUploadState_(state);
  } else if (status === 308) {
    const range = headerValue_(response.getHeaders(), "range");
    const match = range && range.match(/bytes=0-(\d+)/i);
    state.nextOffset = match ? Number(match[1]) + 1 : 0;
    if (state.nextOffset > 0 && state.nextOffset < state.size && state.nextOffset % UPLOAD_ALIGNMENT_BYTES !== 0) throw new Error("Google Drive returned an invalid resume offset");
    saveUploadState_(state);
  } else {
    throw new Error("Google Drive upload session is no longer available");
  }
  return publicUploadState_(state);
}

function downloadChunk_(request) {
  const fileId = String(request.fileId || "");
  const offset = Number(request.offset);
  const totalSize = Number(request.totalSize);
  if (!/^[A-Za-z0-9_-]{10,256}$/.test(fileId) || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(totalSize) || totalSize < 1 || totalSize > MAX_RECEIPT_BYTES) throw new Error("Invalid download request");
  const expectedFolderId = PropertiesService.getScriptProperties().getProperty(DRIVE_FOLDER_PROPERTY);
  const metadataResponse = driveApi_("get", "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,name,mimeType,size,parents,trashed");
  const metadata = parseDriveJson_(metadataResponse);
  if (metadata.trashed || !Array.isArray(metadata.parents) || metadata.parents.indexOf(expectedFolderId) < 0) throw new Error("Receipt not found in the private folder");
  if (Number(metadata.size) !== totalSize || ALLOWED_MIME_TYPES.indexOf(String(metadata.mimeType)) < 0) throw new Error("Receipt metadata mismatch");
  if (offset % UPLOAD_CHUNK_BYTES !== 0 || offset >= totalSize) throw new Error("Invalid download offset");

  const media = UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media", {
    method: "get",
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken(), Range: "bytes=" + offset + "-" + (Math.min(offset + UPLOAD_CHUNK_BYTES, totalSize) - 1) },
    muteHttpExceptions: true,
  });
  const mediaStatus = media.getResponseCode();
  if (mediaStatus !== 200 && mediaStatus !== 206) throw new Error("Google Drive receipt download failed");
  const bytes = media.getContent();
  if (mediaStatus === 206 && bytes.length !== Math.min(UPLOAD_CHUNK_BYTES, totalSize - offset)) throw new Error("Google Drive returned an incomplete receipt range");
  if (mediaStatus === 200 && bytes.length !== totalSize) throw new Error("Receipt size changed");
  const end = Math.min(offset + UPLOAD_CHUNK_BYTES, totalSize);
  const part = mediaStatus === 206 ? bytes : bytes.slice(offset, end);
  return { dataBase64: Utilities.base64Encode(part), offset: offset, totalSize: totalSize, name: metadata.name, mimeType: metadata.mimeType };
}

function getUploadState_(uploadId) {
  const key = UPLOAD_CACHE_PREFIX + safeUploadId_(uploadId);
  const properties = PropertiesService.getScriptProperties();
  const value = properties.getProperty(key);
  if (!value) throw new Error("Upload session not found or expired");
  const state = JSON.parse(value);
  if (!state.updatedAt || Date.now() - Number(state.updatedAt) > 24 * 60 * 60 * 1000) {
    properties.deleteProperty(key);
    throw new Error("Upload session expired");
  }
  return state;
}

function saveUploadState_(state) {
  state.updatedAt = Date.now();
  PropertiesService.getScriptProperties().setProperty(UPLOAD_CACHE_PREFIX + state.uploadId, JSON.stringify(state));
}

function finishUpload_(request) {
  const key = UPLOAD_CACHE_PREFIX + safeUploadId_(request.uploadId);
  const properties = PropertiesService.getScriptProperties();
  const value = properties.getProperty(key);
  if (value) {
    const state = JSON.parse(value);
    if (!state.fileId) throw new Error("Upload has not completed");
    properties.deleteProperty(key);
  }
  return { cleared: true };
}

function deleteReceiptFile_(request) {
  const fileId = String(request.fileId || "");
  if (!/^[A-Za-z0-9_-]{10,256}$/.test(fileId)) throw new Error("Invalid file id");
  const folderId = PropertiesService.getScriptProperties().getProperty(DRIVE_FOLDER_PROPERTY);
  const metadata = parseDriveJson_(driveApi_("get", "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,parents,trashed"));
  if (metadata.trashed || !Array.isArray(metadata.parents) || metadata.parents.indexOf(folderId) < 0) throw new Error("File is not in the private receipt folder");
  const response = UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId), {
    method: "delete",
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 204 && response.getResponseCode() !== 200) throw new Error("Google Drive could not remove the orphan receipt");
  return { deleted: true };
}

function publicUploadState_(state) {
  return { uploadId: state.uploadId, nextOffset: state.nextOffset, size: state.size, fileId: state.fileId || null, name: state.name, mimeType: state.mimeType, complete: Boolean(state.fileId) };
}

function safeUploadId_(value) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(id)) throw new Error("Invalid upload id");
  return id;
}

function safeFileName_(value) {
  const name = String(value || "receipt").replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 255);
  return name || "receipt";
}

function driveApi_(method, url, payload) {
  const options = {
    method: method,
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  };
  if (payload !== undefined) {
    options.contentType = "application/json; charset=UTF-8";
    options.payload = JSON.stringify(payload);
  }
  const response = UrlFetchApp.fetch(url, options);
  const status = response.getResponseCode();
  if (status < 200 || status >= 300) {
    // Surface the real Drive API error so the operator can fix permissions.
    const body = String(response.getContentText() || "").replace(/\s+/g, " ").slice(0, 400);
    console.error("Drive API " + method.toUpperCase() + " " + url + " -> " + status + " " + body);
    throw new Error("Google Drive API request failed (" + status + "): " + body);
  }
  return response;
}

function parseDriveJson_(response) {
  return JSON.parse(response.getContentText() || "{}");
}

function headerValue_(headers, targetName) {
  const name = Object.keys(headers).find(function (key) { return key.toLowerCase() === targetName.toLowerCase(); });
  return name ? String(headers[name]) : "";
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
