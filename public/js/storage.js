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

export async function uploadProductImages(uid, productId, file) {
  const img = await loadImage(file);
  const [mainBlob, thumbBlob] = await Promise.all([
    compressToBlob(img, 600, 0.78),
    compressToBlob(img, 140, 0.72)
  ]);

  const mainRef = ref(storage, `products/${uid}/${productId}/main.jpg`);
  const thumbRef = ref(storage, `products/${uid}/${productId}/thumb.jpg`);
  const meta = { contentType: "image/jpeg", cacheControl: "public,max-age=86400" };

  await Promise.all([
    uploadBytes(mainRef, mainBlob, meta),
    uploadBytes(thumbRef, thumbBlob, meta)
  ]);

  const [imageUrl, thumbUrl] = await Promise.all([
    getDownloadURL(mainRef),
    getDownloadURL(thumbRef)
  ]);

  return { imageUrl, thumbUrl };
}

export async function deleteProductImages(uid, productId) {
  const paths = [
    `products/${uid}/${productId}/main.jpg`,
    `products/${uid}/${productId}/thumb.jpg`
  ];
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
