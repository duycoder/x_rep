export const IMAGE_LIMITS = Object.freeze({ bytes: 8 * 1024 * 1024, edge: 8192, pixels: 16 * 1024 * 1024 });
export const IMAGE_RAW_COMPRESS_LIMIT = 32 * 1024 * 1024;
export const IMAGE_COMPRESS_TARGET_BYTES = Math.floor(4.5 * 1024 * 1024);
export const IMAGE_COMPRESS_MAX_EDGE = 2048;
export const IMAGE_TYPES = Object.freeze({ "image/jpeg": ["jpg", "jpeg"], "image/png": ["png"], "image/webp": ["webp"] });
const validated = new WeakSet();
const jpegFrames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

function badImage() {
  return new Error("Dữ liệu ảnh bị hỏng hoặc không đầy đủ.");
}

function pngSize(bytes, view, tag) {
  if (bytes.length < 33 || tag(12) !== "IHDR" || view.getUint32(8) !== 13) throw badImage();
  const size = [view.getUint32(16), view.getUint32(20)];
  checkDimensions(...size);
  let data = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const type = tag(offset + 4);
    const start = offset + 4;
    offset += length + 12;
    if (offset > bytes.length) throw badImage();
    let crc = 0xffffffff;
    for (let i = start; i < offset - 4; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    if (((crc ^ 0xffffffff) >>> 0) !== view.getUint32(offset - 4)) throw badImage();
    if (type === "acTL") throw new Error("Chỉ hỗ trợ ảnh tĩnh.");
    if (type === "IDAT") data = true;
    if (type === "IEND" && length === 0 && data && offset === bytes.length) {
      return size;
    }
  }
  throw badImage();
}

function jpegSize(bytes, view) {
  if (bytes.length < 12 || view.getUint16(bytes.length - 2) !== 0xffd9) throw badImage();
  let size;
  for (let offset = 2; offset + 4 <= bytes.length;) {
    if (bytes[offset++] !== 0xff) throw badImage();
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length) throw badImage();
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) throw badImage();
    if (jpegFrames.has(marker)) {
      if (length < 8) throw badImage();
      size = [view.getUint16(offset + 5), view.getUint16(offset + 3)];
    }
    if (marker === 0xda && size && offset + length < bytes.length - 2) return size;
    offset += length;
  }
  throw badImage();
}

function webpSize(bytes, view, tag) {
  if (view.getUint32(4, true) + 8 !== bytes.length) throw badImage();
  let canvas;
  let image;
  const uint24 = (offset) => bytes[offset] + bytes[offset + 1] * 256 + bytes[offset + 2] * 65536;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const type = tag(offset);
    const length = view.getUint32(offset + 4, true);
    const start = offset + 8;
    offset = start + length + (length % 2);
    if (offset > bytes.length) throw badImage();
    if (type === "ANIM" || type === "ANMF") throw new Error("Chỉ hỗ trợ ảnh tĩnh.");
    if (type === "VP8X" && length === 10) {
      if (bytes[start] & 2) throw new Error("Chỉ hỗ trợ ảnh tĩnh.");
      canvas = [1 + uint24(start + 4), 1 + uint24(start + 7)];
    }
    if (type === "VP8L" && length > 5 && bytes[start] === 0x2f) {
      const bits = view.getUint32(start + 1, true);
      image = [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
    }
    if (type === "VP8 " && length > 10 && bytes[start + 3] === 0x9d && bytes[start + 4] === 1 && bytes[start + 5] === 0x2a) {
      image = [view.getUint16(start + 6, true) & 0x3fff, view.getUint16(start + 8, true) & 0x3fff];
    }
    if (offset === bytes.length && image && (!canvas || canvas.every((n, i) => n === image[i]))) return image;
  }
  throw badImage();
}

function inspectImage(bytes) {
  const view = new DataView(bytes.buffer);
  const tag = (offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (bytes.length >= 8 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    return ["image/png", ...pngSize(bytes, view, tag)];
  }
  if (bytes.length >= 3 && view.getUint16(0) === 0xffd8 && bytes[2] === 0xff) {
    return ["image/jpeg", ...jpegSize(bytes, view)];
  }
  if (bytes.length >= 12 && tag(0) === "RIFF" && tag(8) === "WEBP") {
    return ["image/webp", ...webpSize(bytes, view, tag)];
  }
  throw new Error("Chỉ hỗ trợ tệp ảnh JPEG, PNG hoặc WebP tĩnh.");
}

function checkDimensions(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      Math.max(width, height) > IMAGE_LIMITS.edge || width * height > IMAGE_LIMITS.pixels) {
    throw new Error("Kích thước ảnh không hợp lệ. Mỗi chiều tối đa 8192 px và tổng tối đa 16.777.216 pixel.");
  }
}

export async function validateImageFile(file) {
  if (!(file instanceof Blob) || !file.size) throw new Error("Tệp ảnh bị trống.");
  if (file.size > IMAGE_LIMITS.bytes) throw new Error("Tệp ảnh vượt giới hạn 8 MiB của tiện ích.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const [mimeType, encodedWidth, encodedHeight] = inspectImage(bytes);
  const fileName = file.name || "";
  const extension = fileName.match(/\.([^.]+)$/)?.[1].toLowerCase();
  if (file.type && file.type !== "application/octet-stream" && file.type.toLowerCase() !== mimeType) {
    throw new Error("MIME khai báo không khớp nội dung ảnh.");
  }
  if (!IMAGE_TYPES[mimeType].includes(extension)) throw new Error("Đuôi tệp không khớp định dạng ảnh.");
  checkDimensions(encodedWidth, encodedHeight);
  const blob = file.slice(0, file.size, mimeType);
  let width, height, image;
  try {
    image = await createImageBitmap(blob);
    ({ width, height } = image);
  } catch {
    throw new Error("Trình duyệt không giải mã được ảnh.");
  } finally {
    image?.close();
  }
  checkDimensions(width, height);
  if (!((width === encodedWidth && height === encodedHeight) || (width === encodedHeight && height === encodedWidth))) throw badImage();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const result = Object.freeze({ blob, fileName, sizeBytes: file.size, mimeType, width, height, hash });
  validated.add(result);
  return result;
}

async function encodeCanvasJpeg(bitmap, width, height, quality) {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    return canvas.convertToBlob({ type: "image/jpeg", quality });
  }
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    return new Promise((resolve, reject) => canvas.toBlob(
      (b) => b ? resolve(b) : reject(new Error("Không nén được ảnh sang JPEG.")), "image/jpeg", quality
    ));
  }
  throw new Error("Trình duyệt không hỗ trợ nén ảnh tự động.");
}

/**
 * Compresses an oversized (or >targetBytes) static JPEG/PNG/WebP image into a high-quality
 * JPEG under IMAGE_COMPRESS_TARGET_BYTES (4.5 MiB — safe for both 8 MiB store limit and X 5 MB upload).
 */
export async function compressImageBlob(blob, {
  targetBytes = IMAGE_COMPRESS_TARGET_BYTES,
  maxEdge = IMAGE_COMPRESS_MAX_EDGE
} = {}) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error("Trình duyệt không giải mã được ảnh để nén.");
  }
  try {
    checkDimensions(bitmap.width, bitmap.height);
    const longest = Math.max(bitmap.width, bitmap.height);
    const baseScale = longest > maxEdge ? maxEdge / longest : 1;
    let bestBlob = null;
    for (const scaleFactor of [1, 0.85, 0.7]) {
      const scale = baseScale * scaleFactor;
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      for (const quality of [0.9, 0.84, 0.76, 0.68, 0.58]) {
        const out = await encodeCanvasJpeg(bitmap, w, h, quality);
        bestBlob = out;
        if (out.size <= targetBytes) return out;
      }
    }
    if (bestBlob && bestBlob.size <= IMAGE_LIMITS.bytes) return bestBlob;
    throw new Error("Ảnh vẫn vượt giới hạn sau khi nén tự động. Hãy giảm kích thước ảnh rồi thử lại.");
  } finally {
    bitmap.close();
  }
}

/**
 * Validates an imported image file; if a valid static JPEG/PNG/WebP exceeds 8 MiB
 * (common with Gemini Web PNG downloads), automatically compresses it to JPEG <= 4.5 MiB
 * and re-runs full validateImageFile().
 */
export async function prepareImageFile(file) {
  if (!(file instanceof Blob) || !file.size) throw new Error("Tệp ảnh bị trống.");
  if (file.size <= IMAGE_LIMITS.bytes) {
    return { image: await validateImageFile(file), compressed: false, originalSizeBytes: file.size };
  }
  if (file.size > IMAGE_RAW_COMPRESS_LIMIT) {
    throw new Error("Tệp ảnh vượt 32 MiB. Hãy nén hoặc giảm độ phân giải trước khi nhập.");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const [mimeType, encodedWidth, encodedHeight] = inspectImage(bytes);
  const fileName = file.name || "image.png";
  const extension = fileName.match(/\.([^.]+)$/)?.[1].toLowerCase();
  if (file.type && file.type !== "application/octet-stream" && file.type.toLowerCase() !== mimeType) {
    throw new Error("MIME khai báo không khớp nội dung ảnh.");
  }
  if (!IMAGE_TYPES[mimeType].includes(extension)) throw new Error("Đuôi tệp không khớp định dạng ảnh.");
  checkDimensions(encodedWidth, encodedHeight);
  const compressedBlob = await compressImageBlob(file.slice(0, file.size, mimeType));
  const baseName = fileName.replace(/\.[^.]+$/, "") || "image";
  const compressedFile = new File([compressedBlob], `${baseName}.jpg`, { type: "image/jpeg" });
  const image = await validateImageFile(compressedFile);
  return { image, compressed: true, originalSizeBytes: file.size, originalMimeType: mimeType };
}

export function requireValidatedImage(image) {
  if (!validated.has(image)) throw new Error("Hãy kiểm tra tệp ảnh trước khi nhập.");
}

export function validateImageAssociation(item, jobId, revision, { promptRequired = false } = {}) {
  if (!item || item.weeklyJobId !== jobId) throw new Error("ID bài không thuộc kế hoạch đã chọn.");
  if (!revision || revision.postId !== item.id || revision.weeklyJobId !== jobId || revision.id !== item.currentTextRevisionId) {
    throw new Error("Bài chưa có phiên bản văn bản hợp lệ.");
  }
  if (promptRequired && !revision.imagePrompt?.trim()) throw new Error("Phiên bản hiện tại chưa có prompt ảnh.");
}

export function imageStatus(item, revision, asset) {
  if (item.imageStatus === "no_image_exception") return "no_image_exception";
  if (asset && asset.basedOnTextRevisionId !== revision?.id) return "stale_image";
  if (!revision?.imagePrompt?.trim()) return "missing_prompt";
  return asset ? "image_ready" : "image_needed";
}

export function currentNoImageException(item) {
  return item?.imageStatus === "no_image_exception" && item.imageChangeId
    ? { id: item.imageChangeId, reason: item.imageExceptionReason ?? null }
    : null;
}

export function imageProgress(posts) {
  const totals = { textReady: posts.length, imported: 0, ready: 0, remaining: 0, stale: 0, exceptions: 0, errors: 0, warnings: 0 };
  for (const { item, revision, asset } of posts) {
    const status = imageStatus(item, revision, asset);
    totals.imported += Number(!!asset && status !== "no_image_exception");
    totals.ready += Number(status === "image_ready");
    totals.stale += Number(status === "stale_image");
    totals.exceptions += Number(status === "no_image_exception");
    totals.errors += item.imageImportErrorCount || 0;
    totals.warnings += Number(status === "stale_image") + Number(!revision.imagePrompt?.trim()) + Number(!!asset?.reusedFromAssetId);
  }
  totals.remaining = totals.textReady - totals.ready - totals.exceptions;
  return totals;
}
