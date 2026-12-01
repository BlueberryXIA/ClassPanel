const MAX_IMAGE_SIDE = 1600;
const MAX_IMAGE_BYTES = 1_200_000;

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
      reject(new Error("图片读取失败"));
    };
    img.src = url;
  });
}

function drawToDataUrl(img, maxSide, quality) {
  const ratio = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const width = Math.max(1, Math.round((img.naturalWidth || img.width) * ratio));
  const height = Math.max(1, Math.round((img.naturalHeight || img.height) * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  // JPEG 不支持透明，先用暖白底避免黑底。
  ctx.fillStyle = "#fffdf8";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", quality);
}

/**
 * 将本地图片压缩为适合班级状态和局域网 WebSocket 的 JPEG data URL。
 * 默认最长边 1600px，单图 data URL 尽量不超过 1.2MB。
 */
export async function compressHomeworkImage(file) {
  if (!file || !/^image\//i.test(file.type || "")) throw new Error("请选择图片文件");
  const img = await loadImage(file);
  let maxSide = MAX_IMAGE_SIDE;
  let quality = 0.8;
  let dataUrl = drawToDataUrl(img, maxSide, quality);
  while (dataUrl.length > MAX_IMAGE_BYTES && maxSide > 900) {
    maxSide = Math.round(maxSide * 0.82);
    quality = Math.max(0.64, quality - 0.04);
    dataUrl = drawToDataUrl(img, maxSide, quality);
  }
  return dataUrl;
}
