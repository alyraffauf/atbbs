import type { PendingAttachment } from "@atbbs/core/discussion";
import { MAX_IMAGE_PIXELS } from "@atbbs/core/schema";

async function encodeImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) {
      throw new Error("Image exceeds the 40 million-pixel limit");
    }
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare image attachment");
    context.drawImage(bitmap, 0, 0);
    return canvas.convertToBlob({ type: file.type });
  } finally {
    bitmap.close();
  }
}

async function readFile(file: File) {
  const blob = file.type.startsWith("image/") ? await encodeImage(file) : file;
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    mediaType: blob.type,
  };
}

const encodedFiles = new WeakMap<File, ReturnType<typeof readFile>>();

export function pendingAttachmentFromFile(file: File): PendingAttachment {
  function readEncoded() {
    const cached = encodedFiles.get(file);
    if (cached) return cached;
    const encoded = readFile(file).catch((error: unknown) => {
      encodedFiles.delete(file);
      throw error;
    });
    encodedFiles.set(file, encoded);
    return encoded;
  }

  return {
    name: file.name,
    mediaType: file.type,
    originalSize: file.size,
    read: async () => (await readEncoded()).bytes,
    readEncoded,
  };
}

export function pendingAttachmentsFromFiles(
  files: File[],
): PendingAttachment[] {
  return files.map(pendingAttachmentFromFile);
}
