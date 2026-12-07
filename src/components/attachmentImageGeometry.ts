export interface ImageBounds { width: number; height: number }
export interface ImageTransform { scale: number; x: number; y: number }
export interface ImagePoint { x: number; y: number }
export const MAX_IMAGE_SCALE = 5;

export function fitImage(image: ImageBounds, box: ImageBounds): ImageBounds {
  if (!(image.width > 0 && image.height > 0)) return box;
  const scale = Math.min(box.width / image.width, box.height / image.height);
  return { width: image.width * scale, height: image.height * scale };
}

export function boundImage(value: ImageTransform, image: ImageBounds, box: ImageBounds): ImageTransform {
  const limited = Math.max(1, Math.min(MAX_IMAGE_SCALE, value.scale));
  const scale = limited < 1.001 ? 1 : limited;
  const limitX = Math.max(0, (image.width * scale - box.width) / 2);
  const limitY = Math.max(0, (image.height * scale - box.height) / 2);
  return { scale, x: limitX === 0 ? 0 : Math.max(-limitX, Math.min(limitX, value.x)), y: limitY === 0 ? 0 : Math.max(-limitY, Math.min(limitY, value.y)) };
}

const center = (points: ImagePoint[]) => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});
const distance = (points: ImagePoint[]) => Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);

/** Pinch around the fingers' midpoint, then constrain panning to the image. */
export function moveImage(base: ImageTransform, start: ImagePoint[], next: ImagePoint[], image: ImageBounds, box: ImageBounds): ImageTransform {
  if (!start.length || start.length !== next.length) return base;
  const from = center(start);
  const to = center(next);
  const scale = next.length > 1 && distance(start) > 0
    ? Math.max(1, Math.min(MAX_IMAGE_SCALE, base.scale * distance(next) / distance(start))) : base.scale;
  const ratio = scale / base.scale;
  return boundImage({ scale,
    x: to.x - box.width / 2 - (from.x - box.width / 2 - base.x) * ratio,
    y: to.y - box.height / 2 - (from.y - box.height / 2 - base.y) * ratio,
  }, image, box);
}

export function zoomImageAt(base: ImageTransform, scale: number, point: ImagePoint, image: ImageBounds, box: ImageBounds): ImageTransform {
  const next = Math.max(1, Math.min(MAX_IMAGE_SCALE, scale));
  const ratio = next / base.scale;
  return boundImage({ scale: next,
    x: (box.width / 2 - point.x) * (ratio - 1) + base.x * ratio,
    y: (box.height / 2 - point.y) * (ratio - 1) + base.y * ratio,
  }, image, box);
}
