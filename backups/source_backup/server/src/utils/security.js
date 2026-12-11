import path from "path";
import validator from "validator";

const E164_REGEX = /^\+[1-9]\d{6,14}$/;

export class AppError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function normalizeMobileNumber(rawNumber) {
  if (!rawNumber || typeof rawNumber !== "string") {
    throw new AppError("Mobile number is required.", 400);
  }
  let cleaned = rawNumber.trim().replace(/[\s\-().]/g, "");
  if (cleaned.startsWith("00")) {
    cleaned = `+${cleaned.slice(2)}`;
  }
  if (!E164_REGEX.test(cleaned)) {
    throw new AppError(
      "Mobile number must be in international E.164 format with country code (e.g. +919876543210).",
      400
    );
  }
  return cleaned;
}

export function validateEmailAddress(rawEmail) {
  if (!rawEmail || typeof rawEmail !== "string") {
    throw new AppError("Email address is required.", 400);
  }
  const trimmed = rawEmail.trim();
  if (!validator.isEmail(trimmed)) {
    throw new AppError("Invalid email address.", 400);
  }
  return trimmed.toLowerCase();
}

export const ALLOWED_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "zip",
  "py",
  "java",
  "txt",
  "jpg",
  "jpeg",
  "png",
]);

const DISALLOWED_EXECUTABLE_HEADERS = [
  Buffer.from("MZ"),
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF
  Buffer.from([0xfe, 0xed, 0xfa]),
  Buffer.from([0xcf, 0xfa, 0xed, 0xfe]),
];

export function validateFileBuffer(originalName, buffer, maxBytes) {
  const safeOriginal = path.basename((originalName || "").trim());
  if (!safeOriginal || !safeOriginal.includes(".")) {
    throw new AppError("File must have a valid extension.", 400);
  }

  const ext = safeOriginal.split(".").pop().toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new AppError(
      `Unsupported file type '.${ext}'. Allowed: ${Array.from(ALLOWED_EXTENSIONS).sort().join(", ")}.`,
      400
    );
  }

  if (!buffer || buffer.length <= 0) {
    throw new AppError("Uploaded file is empty.", 400);
  }
  if (buffer.length > maxBytes) {
    throw new AppError(
      `File exceeds maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MB.`,
      413
    );
  }

  const header = buffer.subarray(0, 4096);

  for (const magic of DISALLOWED_EXECUTABLE_HEADERS) {
    if (header.subarray(0, magic.length).equals(magic)) {
      throw new AppError("Executable files are not permitted.", 400);
    }
  }

  if (ext === "pdf" && !header.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    throw new AppError("File content does not match a valid PDF document.", 400);
  }
  if (
    ext === "png" &&
    !header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    throw new AppError("File content does not match a valid PNG image.", 400);
  }
  if (
    (ext === "jpg" || ext === "jpeg") &&
    !header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
  ) {
    throw new AppError("File content does not match a valid JPEG image.", 400);
  }
  if (
    (ext === "zip" || ext === "docx" || ext === "pptx") &&
    !(
      header.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) ||
      header.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
    )
  ) {
    throw new AppError(`File content does not match a valid .${ext} archive/document.`, 400);
  }
  if (
    (ext === "doc" || ext === "ppt") &&
    !(
      header.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) ||
      header.subarray(0, 5).equals(Buffer.from("{\\rtf"))
    )
  ) {
    throw new AppError(`File content does not match a valid .${ext} document.`, 400);
  }
  if (ext === "txt" || ext === "py" || ext === "java") {
    if (header.includes(0x00)) {
      throw new AppError(`Binary content is not allowed in .${ext} files.`, 400);
    }
  }

  return { originalFilename: safeOriginal, ext, fileSize: buffer.length };
}

export function resolveSafeUploadPath(uploadRoot, storedFilename) {
  const root = path.resolve(uploadRoot);
  const safeName = path.basename(storedFilename);
  const candidate = path.resolve(root, safeName);
  if (!candidate.startsWith(root + path.sep) && candidate !== root) {
    throw new AppError("Invalid file storage path.", 400);
  }
  return candidate;
}
