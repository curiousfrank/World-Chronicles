// Little figurines for people, one look per role. Drawing only.
// Placeholder art made from simple shapes; each pose is painted once into a
// small picture by the renderer and then stamped, so thousands stay fast.

export type Role = 'farmer' | 'gatherer' | 'builder' | 'idle' | 'child' | 'chief' | 'soldier' | 'wanderer';

export interface FigureOpts {
  role: Role;
  moving: boolean;
  phase: number;
  face: number;
  /** Doing their job right now (hoeing, chopping, hammering, striking). */
  working?: boolean;
  carrying?: 'food' | 'wood' | null;
}

const SKIN = '#e9c39b';
const OUTLINE = 'rgba(0,0,0,0.6)';

/** Figure height as a share of a tile, by role. */
export function roleScale(role: Role): number {
  switch (role) {
    case 'child':
      return 0.4;
    case 'chief':
      return 0.7;
    case 'soldier':
      return 0.6;
    default:
      return 0.55;
  }
}

function darker(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

/** Paint one figure with its feet at (x, y) and height h pixels. */
export function paintFigure(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, color: string, o: FigureOpts): void {
  const lw = Math.max(1, h * 0.09);
  const swing = o.moving ? Math.sin(o.phase) * h * 0.16 : 0;
  const hipY = y - h * 0.38;
  const neckY = y - h * 0.74;
  const headR = h * 0.13;
  const headY = neckY - headR * 0.9;
  const shoulderY = neckY + h * 0.05;
  const f = o.face;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(x, y, h * 0.2, h * 0.06, 0, 0, Math.PI * 2);
  ctx.fill();

  // Chief's cape, behind the body.
  if (o.role === 'chief') {
    ctx.fillStyle = '#8e1b2b';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = Math.max(0.75, lw * 0.5);
    ctx.beginPath();
    ctx.moveTo(x - h * 0.13, neckY);
    ctx.lineTo(x + h * 0.13, neckY);
    ctx.lineTo(x + h * 0.22 - swing * 0.3, y - h * 0.06);
    ctx.lineTo(x - h * 0.22 - swing * 0.3, y - h * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Legs.
  ctx.strokeStyle = o.role === 'soldier' ? '#2b2b2b' : '#3a2a1c';
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(x, hipY);
  ctx.lineTo(x - h * 0.08 + swing, y);
  ctx.moveTo(x, hipY);
  ctx.lineTo(x + h * 0.08 - swing, y);
  ctx.stroke();

  // Tunic in their people's colour (soldiers: a darker war-coat with a belt).
  ctx.fillStyle = o.role === 'soldier' ? darker(color, -55) : color;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = Math.max(0.75, lw * 0.5);
  ctx.beginPath();
  ctx.moveTo(x - h * 0.11, neckY);
  ctx.lineTo(x + h * 0.11, neckY);
  ctx.lineTo(x + h * 0.15, hipY + h * 0.06);
  ctx.lineTo(x - h * 0.15, hipY + h * 0.06);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (o.role === 'soldier' || o.role === 'chief') {
    ctx.fillStyle = o.role === 'chief' ? '#ffd34d' : '#5a3d22';
    ctx.fillRect(x - h * 0.14, hipY - h * 0.02, h * 0.28, Math.max(1, h * 0.05));
  }

  // Arms and tools.
  ctx.strokeStyle = SKIN;
  ctx.lineWidth = lw * 0.9;
  if (o.role === 'soldier') {
    paintSoldierArms(ctx, x, y, h, color, o, shoulderY, hipY, lw);
  } else if (o.carrying) {
    ctx.beginPath();
    ctx.moveTo(x - h * 0.1, shoulderY);
    ctx.lineTo(x - h * 0.08, neckY - h * 0.2);
    ctx.moveTo(x + h * 0.1, shoulderY);
    ctx.lineTo(x + h * 0.08, neckY - h * 0.2);
    ctx.stroke();
  } else if (o.working) {
    const chop = Math.sin(o.phase) * h * 0.18;
    const hx = x + f * h * 0.22;
    const hy = shoulderY + chop;
    ctx.beginPath();
    ctx.moveTo(x, shoulderY);
    ctx.lineTo(hx, hy);
    ctx.moveTo(x, shoulderY);
    ctx.lineTo(x - f * h * 0.12, hipY);
    ctx.stroke();
    paintTool(ctx, o.role, hx, hy, h, f, lw);
  } else {
    ctx.beginPath();
    ctx.moveTo(x - h * 0.1, shoulderY);
    ctx.lineTo(x - h * 0.13 - swing * 0.7, hipY);
    ctx.moveTo(x + h * 0.1, shoulderY);
    ctx.lineTo(x + h * 0.13 + swing * 0.7, hipY);
    ctx.stroke();
    // Workers keep their tool in hand on the way to work.
    if (o.role === 'farmer' || o.role === 'builder' || o.role === 'gatherer') {
      paintTool(ctx, o.role, x + h * 0.13 + swing * 0.7, hipY, h, 1, lw);
    }
    if (o.role === 'wanderer') {
      // A walking staff.
      ctx.strokeStyle = '#7a5530';
      ctx.lineWidth = Math.max(1, lw * 0.7);
      ctx.beginPath();
      ctx.moveTo(x + h * 0.18, neckY - h * 0.05);
      ctx.lineTo(x + h * 0.22, y);
      ctx.stroke();
    }
  }

  // What they carry home on their head.
  if (o.carrying) {
    ctx.fillStyle = o.carrying === 'food' ? '#f2c94c' : '#8b5a2b';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1;
    const s = h * 0.22;
    ctx.beginPath();
    if (o.carrying === 'food') ctx.ellipse(x, neckY - h * 0.3, s * 0.75, s * 0.5, 0, 0, Math.PI * 2);
    else ctx.rect(x - s * 0.9, neckY - h * 0.33, s * 1.8, s * 0.45);
    ctx.fill();
    ctx.stroke();
  }

  // Head.
  ctx.fillStyle = SKIN;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = Math.max(0.75, lw * 0.5);
  ctx.beginPath();
  ctx.arc(x, headY, headR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Headgear tells you who they are at a glance.
  paintHeadgear(ctx, o.role, x, headY, headR, h, color, !!o.carrying);
}

function paintHeadgear(ctx: CanvasRenderingContext2D, role: Role, x: number, headY: number, r: number, h: number, color: string, carrying: boolean): void {
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = Math.max(0.75, h * 0.04);
  switch (role) {
    case 'farmer': {
      if (carrying) return;
      // Wide straw hat.
      ctx.fillStyle = '#e8c766';
      ctx.beginPath();
      ctx.ellipse(x, headY - r * 0.55, r * 1.9, r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(x, headY - r * 0.85, r * 0.85, r * 0.6, 0, Math.PI, 0);
      ctx.fill();
      ctx.stroke();
      return;
    }
    case 'gatherer': {
      if (carrying) return;
      // Green hood.
      ctx.fillStyle = '#3f7a3a';
      ctx.beginPath();
      ctx.arc(x, headY - r * 0.1, r * 1.15, Math.PI * 1.05, Math.PI * 1.95);
      ctx.lineTo(x + r * 1.1, headY + r * 0.5);
      ctx.lineTo(x - r * 1.1, headY + r * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    }
    case 'builder': {
      if (carrying) return;
      // Leather cap.
      ctx.fillStyle = '#6b4a2b';
      ctx.beginPath();
      ctx.arc(x, headY - r * 0.2, r * 1.05, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    }
    case 'soldier': {
      // Bronze helmet with a crest in their people's colour.
      ctx.fillStyle = '#a7a9ac';
      ctx.beginPath();
      ctx.arc(x, headY - r * 0.1, r * 1.12, Math.PI, 0);
      ctx.lineTo(x + r * 1.12, headY + r * 0.25);
      ctx.lineTo(x - r * 1.12, headY + r * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, headY - r * 1.25, r * 0.35, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      return;
    }
    case 'chief': {
      // Gold crown.
      const cy = headY - r * 0.8;
      ctx.fillStyle = '#ffd34d';
      ctx.beginPath();
      ctx.moveTo(x - r, cy + r * 0.3);
      ctx.lineTo(x - r, cy - r * 0.7);
      ctx.lineTo(x - r * 0.45, cy - r * 0.15);
      ctx.lineTo(x, cy - r * 0.95);
      ctx.lineTo(x + r * 0.45, cy - r * 0.15);
      ctx.lineTo(x + r, cy - r * 0.7);
      ctx.lineTo(x + r, cy + r * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    }
    case 'child': {
      // A little tuft of hair.
      ctx.fillStyle = '#5a3d22';
      ctx.beginPath();
      ctx.arc(x, headY - r * 0.35, r * 0.75, Math.PI, 0);
      ctx.fill();
      return;
    }
    case 'idle':
    case 'wanderer': {
      // Plain hair.
      ctx.fillStyle = role === 'wanderer' ? '#d8d2c4' : '#4a3320';
      ctx.beginPath();
      ctx.arc(x, headY - r * 0.25, r * 1.02, Math.PI * 1.05, Math.PI * 1.95);
      ctx.fill();
      return;
    }
  }
}

function paintTool(ctx: CanvasRenderingContext2D, role: Role, hx: number, hy: number, h: number, f: number, lw: number): void {
  ctx.strokeStyle = '#7a5530';
  ctx.lineWidth = Math.max(1, lw * 0.7);
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(hx + f * h * 0.12, hy + h * 0.24);
  ctx.stroke();
  const tx = hx + f * h * 0.12;
  const ty = hy + h * 0.22;
  ctx.fillStyle = role === 'farmer' ? '#9aa0a6' : role === 'builder' ? '#5a3d22' : '#c0c6cc';
  if (role === 'farmer') {
    // Hoe blade.
    ctx.fillRect(tx - h * 0.02, ty, f * h * 0.12, h * 0.05);
  } else if (role === 'builder') {
    // Mallet head.
    ctx.fillRect(tx - h * 0.06, ty - h * 0.03, h * 0.12, h * 0.08);
  } else {
    // Axe head.
    ctx.beginPath();
    ctx.moveTo(tx, ty - h * 0.04);
    ctx.lineTo(tx + f * h * 0.09, ty - h * 0.06);
    ctx.lineTo(tx + f * h * 0.09, ty + h * 0.05);
    ctx.closePath();
    ctx.fill();
  }
}

function paintSoldierArms(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  color: string,
  o: FigureOpts,
  shoulderY: number,
  hipY: number,
  lw: number,
): void {
  const f = o.face;
  // Spear: held upright when marching, thrust forward when striking.
  const thrust = o.working ? (Math.sin(o.phase) > 0 ? h * 0.22 : 0) : 0;
  const handX = x + f * (h * 0.14 + thrust * 0.6);
  const handY = shoulderY + h * 0.1;
  ctx.strokeStyle = SKIN;
  ctx.lineWidth = lw * 0.9;
  ctx.beginPath();
  ctx.moveTo(x, shoulderY);
  ctx.lineTo(handX, handY);
  ctx.stroke();
  ctx.strokeStyle = '#7a5530';
  ctx.lineWidth = Math.max(1, lw * 0.6);
  ctx.beginPath();
  if (o.working) {
    ctx.moveTo(handX - f * h * 0.25, handY + h * 0.02);
    ctx.lineTo(handX + f * h * 0.38, handY - h * 0.04);
  } else {
    ctx.moveTo(handX, y - h * 0.02);
    ctx.lineTo(handX, y - h * 1.05);
  }
  ctx.stroke();
  // Spear tip.
  ctx.fillStyle = '#d7dadd';
  ctx.beginPath();
  if (o.working) {
    const tx = handX + f * h * 0.38;
    const ty = handY - h * 0.04;
    ctx.moveTo(tx + f * h * 0.1, ty);
    ctx.lineTo(tx, ty - h * 0.04);
    ctx.lineTo(tx, ty + h * 0.04);
  } else {
    ctx.moveTo(handX, y - h * 1.17);
    ctx.lineTo(handX - h * 0.04, y - h * 1.03);
    ctx.lineTo(handX + h * 0.04, y - h * 1.03);
  }
  ctx.closePath();
  ctx.fill();
  // Round shield in their people's colour, on the other arm.
  const sx = x - f * h * 0.14;
  const sy = (shoulderY + hipY) / 2;
  ctx.fillStyle = color;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = Math.max(0.75, lw * 0.5);
  ctx.beginPath();
  ctx.arc(sx, sy, h * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#d9b44a';
  ctx.beginPath();
  ctx.arc(sx, sy, h * 0.04, 0, Math.PI * 2);
  ctx.fill();
}
