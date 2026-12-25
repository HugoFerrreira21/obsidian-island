// test/simulation/framework/hittest-oracle.js
// Authoritative Win32 WM_NCHITTEST Euclidean Geometry Oracle

export const HTCLIENT = 1;
export const HTTRANSPARENT = -1;

export class HitTestOracle {
  constructor(initialShape = { width: 140, height: 34, border_radius: 17, top_offset: 0 }) {
    this.updateShape(initialShape);
  }

  updateShape(shape) {
    if (!shape) {
      throw new Error("HitTest shape cannot be null or undefined");
    }
    // Clamp dimensions to non-negative values
    this.width = Math.max(0, Number(shape.width) || 0);
    this.height = Math.max(0, Number(shape.height) || 0);
    // Border radius cannot exceed half of the smaller dimension
    const maxRadius = Math.min(this.width, this.height) / 2;
    this.radius = Math.max(0, Math.min(Number(shape.border_radius) || 0, maxRadius));
    this.topOffset = Math.max(0, Number(shape.top_offset) || 0);
  }

  getShape() {
    return {
      width: this.width,
      height: this.height,
      border_radius: this.radius,
      top_offset: this.topOffset,
    };
  }

  // Evaluates client coordinate (cx, cy) against the current capsule / rounded rect shape
  evaluateClientPoint(cx, cy) {
    // 1. Outside the vertical band or top offset
    if (cy < this.topOffset || cy > this.topOffset + this.height) {
      return HTTRANSPARENT;
    }

    // Adjust cy relative to the island body
    const relY = cy - this.topOffset;

    // 2. Outside the horizontal bounding box
    if (cx < 0 || cx > this.width) {
      return HTTRANSPARENT;
    }

    const r = this.radius;
    if (r <= 0) {
      // Standard rectangle without rounded corners
      return HTCLIENT;
    }

    // 3. Corner quadrant distance checks
    // Top-left corner
    if (cx < r && relY < r) {
      const dx = cx - r;
      const dy = relY - r;
      return (dx * dx + dy * dy <= r * r) ? HTCLIENT : HTTRANSPARENT;
    }

    // Top-right corner
    if (cx > this.width - r && relY < r) {
      const dx = cx - (this.width - r);
      const dy = relY - r;
      return (dx * dx + dy * dy <= r * r) ? HTCLIENT : HTTRANSPARENT;
    }

    // Bottom-left corner
    if (cx < r && relY > this.height - r) {
      const dx = cx - r;
      const dy = relY - (this.height - r);
      return (dx * dx + dy * dy <= r * r) ? HTCLIENT : HTTRANSPARENT;
    }

    // Bottom-right corner
    if (cx > this.width - r && relY > this.height - r) {
      const dx = cx - (this.width - r);
      const dy = relY - (this.height - r);
      return (dx * dx + dy * dy <= r * r) ? HTCLIENT : HTTRANSPARENT;
    }

    // Point is inside the central rectangular hull
    return HTCLIENT;
  }

  // Evaluates screen point (sx, sy) relative to window origin (wx, wy)
  evaluateScreenPoint(sx, sy, wx, wy) {
    const cx = sx - wx;
    const cy = sy - wy;
    return this.evaluateClientPoint(cx, cy);
  }
}
