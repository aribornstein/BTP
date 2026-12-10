import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import { InteractableManipulation } from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation";

type WeatherSample = {
  cloud_cover: number;
  wind_speed_10m: number;
  wind_direction_10m: number;
};

@component
export class FalseMirrorBook extends BaseScriptComponent {
  @input camera: SceneObject;
  @input book: SceneObject;
  @input coverHinge: SceneObject;
  @input cloudLayer: RenderMeshVisual;
  @input eyeProjection: SceneObject;
  @input projectionRays: SceneObject;

  private cloudMaterial: Material;
  private coverOpenedAt = 0;
  private coverRotation: quat;
  private coverStart: vec3;
  private cloudRotation: quat;
  private cloudAngle = 0;
  private cloudOpacity = 0.68;
  private cloudSpeed = 0.13;
  private liftStart: vec3;
  private rayScale: vec3;
  private openingFinished = false;

  onAwake(): void {
    const root = this.getSceneObject();
    const grabArea = global.scene.createSceneObject("Antique Book Grab Area");
    grabArea.setParent(root);
    grabArea.getTransform().setLocalPosition(new vec3(-7.5, 0, 0));
    const collider = grabArea.createComponent("Physics.ColliderComponent");
    const shape = Shape.createBoxShape();
    shape.size = new vec3(34, 24, 8);
    collider.shape = shape;
    collider.intangible = true;
    const interactable = root.createComponent(Interactable.getTypeName());
    interactable.allowMultipleInteractors = false;
    const manipulation = root.createComponent(InteractableManipulation.getTypeName());
    this.createEvent("OnStartEvent").bind(() => {
      manipulation.setCanScale(false);
      manipulation.setCanRotate(false);
      this.start();
    });
  }

  private start(): void {
    const camera = this.camera.getTransform();
    const placement = this.getSceneObject().getTransform();
    placement.setWorldRotation(camera.getWorldRotation());
    placement.setWorldPosition(
      camera.getWorldPosition()
        .sub(camera.forward.uniformScale(70))
        .add(camera.right.uniformScale(7.5))
        .sub(camera.up.uniformScale(4))
    );
    this.liftStart = this.eyeProjection.getTransform().getLocalPosition();
    this.rayScale = this.projectionRays.getTransform().getLocalScale();
    const hinge = this.coverHinge.getTransform();
    this.coverRotation = hinge.getLocalRotation();
    this.coverStart = hinge.getLocalPosition();
    this.cloudRotation = this.cloudLayer.getTransform().getLocalRotation();
    this.cloudMaterial = this.cloudLayer.mainMaterial.clone();
    this.cloudLayer.mainMaterial = this.cloudMaterial;

    this.book.enabled = true;
    this.coverOpenedAt = getTime() + 0.35;
    this.createEvent("UpdateEvent").bind(() => this.update());
  }

  private update(): void {
    const now = getTime();
    if (!this.openingFinished) {
      this.animateOpening(now - this.coverOpenedAt);
    }
    this.cloudAngle += this.cloudSpeed * getDeltaTime();
    this.cloudLayer.getTransform().setLocalRotation(
      this.cloudRotation.multiply(quat.angleAxis(this.cloudAngle, vec3.up()))
    );
    this.cloudMaterial.mainPass.baseColorFactor = new vec4(1, 1, 1, this.cloudOpacity);


  }

  private animateOpening(elapsed: number): void {
    const cover = this.ease(elapsed / 1.55);
    const hinge = this.coverHinge.getTransform();
    hinge.setLocalRotation(
      this.coverRotation.multiply(quat.angleAxis(Math.PI * cover, vec3.forward()))
    );
    const settled = this.ease((cover - 0.7) / 0.3);
    hinge.setLocalPosition(this.coverStart.add(new vec3(0, -0.026 * settled, 0)));

    const rise = this.ease((elapsed - 0.52) / 1.65);
    this.eyeProjection.getTransform().setLocalPosition(
      this.liftStart.add(new vec3(0, 0.071 * rise, 0))
    );
    this.projectionRays.getTransform().setLocalScale(
      new vec3(this.rayScale.x, Math.max(0.001, rise), this.rayScale.z)
    );
    this.openingFinished = rise === 1;
  }

  private ease(value: number): number {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
  }

  setWeather(sample: WeatherSample): void {
    const { cloud_cover, wind_speed_10m, wind_direction_10m } = sample;
    if (![cloud_cover, wind_speed_10m, wind_direction_10m].every(Number.isFinite)) {
      return;
    }
    this.cloudOpacity = Math.max(0, Math.min(1, cloud_cover / 100));
    const direction = wind_direction_10m >= 180 ? 1 : -1;
    this.cloudSpeed = direction * Math.min(0.65, Math.max(0, wind_speed_10m) * 0.035);
  }

}
