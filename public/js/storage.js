import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-storage.js";
import { storage } from "./firebase-config.js";

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read image file."));
    };
    img.src = url;
  });
}

async function compressToBlob(img, maxDim, quality) {
  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, width, height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("Image compression failed."));
        else resolve(blob);
      },
      "image/jpeg",
      quality
    );
  });
}

export async function uploadProductImages(productId, file, onProgress = null) {
  if (typeof onProgress === "function") onProgress("Compressing photo…");
  const img = await loadImage(file);
  const [mainBlob, thumbBlob] = await Promise.all([
    compressToBlob(img, 600, 0.78),
    compressToBlob(img, 140, 0.72)
  ]);

  const mainRef = ref(storage, `products/${productId}/main.jpg`);
  const thumbRef = ref(storage, `products/${productId}/thumb.jpg`);
  const meta = { contentType: "image/jpeg", cacheControl: "public,max-age=86400" };

  if (typeof onProgress === "function") onProgress("Uploading photo…");
  await Promise.all([
    uploadBytes(mainRef, mainBlob, meta),
    uploadBytes(thumbRef, thumbBlob, meta)
  ]);

  if (typeof onProgress === "function") onProgress("Saving photo link…");
  const [imageUrl, thumbUrl] = await Promise.all([
    getDownloadURL(mainRef),
    getDownloadURL(thumbRef)
  ]);

  return { imageUrl, thumbUrl };
}

export async function deleteProductImages(productId, legacyOwnerId = null) {
  const paths = [
    `products/${productId}/main.jpg`,
    `products/${productId}/thumb.jpg`
  ];
  if (legacyOwnerId) {
    paths.push(
      `products/${legacyOwnerId}/${productId}/main.jpg`,
      `products/${legacyOwnerId}/${productId}/thumb.jpg`
    );
  }
  await Promise.all(
    paths.map((p) =>
      deleteObject(ref(storage, p)).catch((err) => {
        if (err?.code !== "storage/object-not-found") {
          console.warn("Storage delete warning:", err);
        }
      })
    )
  );
}
