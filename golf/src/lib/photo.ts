/**
 * Shrinks a camera photo before upload: a 12 MP phone shot becomes a ~300 KB JPEG,
 * which is plenty for the scorecard reader and quick to send on 4G at the course.
 * Browsers apply the photo's EXIF rotation when drawing it, so the card stays upright.
 */
export interface ShrunkPhoto { data: string; media_type: "image/jpeg"; url: string }

const MAX_SIDE = 1800;

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, bad) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => bad(new Error("Couldn't open that photo. Try taking it again."));
    img.src = url;
  });
}

export async function shrinkPhoto(file: File): Promise<ShrunkPhoto> {
  if (!file.type.startsWith("image/")) throw new Error("Pick a photo of the scorecard.");
  const url = URL.createObjectURL(file);
  const img = await load(url);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This phone couldn't process the photo.");
  ctx.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { data: dataUrl.slice(dataUrl.indexOf(",") + 1), media_type: "image/jpeg", url };
}
