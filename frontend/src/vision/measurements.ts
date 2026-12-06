export type Point = { x: number; y: number };
export type Measurements = { ear: number | null; mar: number | null; yaw: number | null; pitch: number | null; roll: number | null };
export const emptyMeasurements: Measurements = {ear:null, mar:null, yaw:null, pitch:null, roll:null};

const left = [362, 385, 387, 263, 373, 380];
const right = [33, 160, 158, 133, 153, 144];
const mouth = [61, 291, 13, 14, 81, 178, 311, 402];

export function orientation(data?: number[]): Pick<Measurements, 'yaw' | 'pitch' | 'roll'> {
  if (!data || data.length !== 16 || !data.every(Number.isFinite)) return {yaw:null,pitch:null,roll:null};
  // Tasks exposes the canonical-to-observed transform in row-major order.
  const scale = Math.hypot(data[0],data[4],data[8]);
  if (scale < .001) return {yaw:null,pitch:null,roll:null};
  const degrees = 180 / Math.PI;
  const yaw = Math.asin(Math.max(-1,Math.min(1,-data[8] / scale))) * degrees;
  const pitch = Math.atan2(data[9],data[10]) * degrees;
  const roll = Math.atan2(data[4],data[0]) * degrees;
  return [yaw,pitch,roll].every((angle) => Math.abs(angle) < 70) ? {yaw,pitch,roll} : {yaw:null,pitch:null,roll:null};
}

export function measure(points: Point[], width: number, height: number, matrix?: number[]): Measurements {
  const usable = (group: number[]) => group.every(index => {
    const p = points[index];
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x * width > 2 && p.x * width < width - 2 && p.y * height > 2 && p.y * height < height - 2;
  });
  const d = (a: number,b: number) => Math.hypot((points[a].x-points[b].x)*width,(points[a].y-points[b].y)*height);
  const eye = ([a,b,c,e,f,g]:number[], group: number[]) => usable(group) && d(a,e) > 6 ? (d(b,g)+d(c,f))/(2*d(a,e)) : null;
  const l=eye(left,left), r=eye(right,right);
  return {
    ear: l != null && r != null && Math.abs(l-r) <= .12 ? (l+r)/2 : null,
    mar: usable(mouth) && d(61,291)>8 ? (d(13,14)+d(81,178)+d(311,402))/(3*d(61,291)) : null,
    ...orientation(matrix),
  };
}
