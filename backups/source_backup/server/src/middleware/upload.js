import multer from "multer";
import { config } from "../config/env.js";

const storage = multer.memoryStorage();

export function createUploadMiddleware(maxBytes = config.maxUploadBytes) {
  return multer({
    storage,
    limits: {
      fileSize: maxBytes,
      files: 1,
    },
  });
}
