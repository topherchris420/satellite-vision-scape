import { Matrix4, Quaternion, Vector3, type Camera } from "three";

/**
 * Reproject a current clip-space point into the last camera. No previous image
 * is retained, so a cut, a pause or an interrupted frame cannot leave a trail.
 * The shutter is measured in seconds, capped to one interval on fast displays.
 */
export class DriveShutter {
  readonly reproject = new Matrix4();
  readonly clipToWorld = new Matrix4();
  private readonly previous = new Matrix4();
  private readonly eye = new Vector3();
  private readonly orientation = new Quaternion();
  private live = false;
  private lens = 0;

  sample(camera: Camera, speed: number, dt: number) {
    const lens = camera.projectionMatrix.elements[5];
    const moving = Number.isFinite(speed) && speed > 5 && dt > 0 && dt <= 0.1;
    const continuous =
      this.live &&
      moving &&
      this.eye.distanceToSquared(camera.position) < 64 &&
      Math.abs(this.orientation.dot(camera.quaternion)) > 0.98 &&
      Math.abs(lens - this.lens) < 0.08;
    this.live = moving;
    if (!moving) return 0;

    this.clipToWorld.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    this.reproject.multiplyMatrices(this.previous, this.clipToWorld);
    this.previous.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.eye.copy(camera.position);
    this.orientation.copy(camera.quaternion);
    this.lens = lens;
    return continuous ? Math.min(1, (speed - 5) / 12) * Math.min(1, 1 / (95 * dt)) : 0;
  }
}
