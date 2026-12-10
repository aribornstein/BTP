/**
 * BookPagesFireParticles
 *
 * Owns:
 *   - A pool of camera-facing billboard quads (children of this SceneObject) that
 *     animate a small flame: rise, sway/flicker, color over life
 *     (hot yellow -> orange -> ember red) and fade out, respawning continuously.
 *   - One shared unit quad mesh (MeshBuilder) and one cloned material per quad.
 *
 * Placement: lives on FirePageEffect (origin at the flame base on the page surface,
 * local +Y = page normal). Starts disabled until the placer enables it.
 *
 * @inputs
 *   particleMaterial : Material      additive billboard material (required)
 *   cameraObject     : SceneObject   scene camera (optional; auto-found in OnStart)
 *   particleCount    : number        pool size, clamped to <= 40
 *   flameHeightCm    : number        approximate rise height over a particle's life
 *   coreColor        : vec4          color at birth (hot core)
 *   edgeColor        : vec4          color at end of life (ember)
 *
 * Must not:
 *   - create UI, play audio, or use requireAsset
 *   - call into sibling components (no public API, no cross-file imports)
 *   - create materials or meshes per frame
 */

const MAX_PARTICLES = 40;
const MIN_LIFETIME = 0.6;
const MAX_LIFETIME = 1.3;
const SPAWN_RADIUS_CM = 2.5;
const MIN_SIZE_CM = 1.5;
const MAX_SIZE_CM = 3.5;

interface FireParticle {
    obj: SceneObject;
    transform: Transform;
    material: Material;
    age: number;
    lifetime: number;
    startX: number;
    startZ: number;
    riseSpeed: number;
    swayPhase: number;
    swayFreq: number;
    baseSize: number;
}

@component
export class BookPagesFireParticles extends BaseScriptComponent {
    @input
    @hint("Additive billboard material (BookPagesFireAdditive.mat)")
    particleMaterial: Material;

    @input
    @allowUndefined
    @hint("Scene camera; auto-detected if left empty")
    cameraObject: SceneObject;

    @input
    @hint("Number of flame quads (max 40)")
    @widget(new SliderWidget(8, 40, 1))
    particleCount: number = 24;

    @input
    @hint("Approximate flame height in cm")
    @widget(new SliderWidget(4, 25, 0.5))
    flameHeightCm: number = 12;

    @input
    @hint("Hot core color at particle birth")
    @widget(new ColorWidget())
    coreColor: vec4 = new vec4(1.0, 0.85, 0.3, 1.0);

    @input
    @hint("Ember color at particle death")
    @widget(new ColorWidget())
    edgeColor: vec4 = new vec4(0.85, 0.2, 0.05, 1.0);

    private particles: FireParticle[] = [];
    private camTransform: Transform | null = null;
    private colorSupported: boolean = true;
    private ready: boolean = false;
    private time: number = 0;

    private readonly midColor: vec4 = new vec4(1.0, 0.5, 0.1, 1.0);
    private tmpLocalPos: vec3 = new vec3(0, 0, 0);
    private tmpScale: vec3 = new vec3(1, 1, 1);

    onAwake(): void {
        if (!this.particleMaterial) {
            print("[BookPagesFireParticles] ERROR: particleMaterial is not set - fire effect disabled.");
            return;
        }

        const count = Math.max(1, Math.min(MAX_PARTICLES, Math.floor(this.particleCount || 24)));
        const mesh = this.buildQuadMesh();

        for (let i = 0; i < count; i++) {
            const obj = global.scene.createSceneObject("FireQuad_" + i);
            obj.setParent(this.sceneObject);
            const rmv = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
            rmv.mesh = mesh;
            const mat = this.particleMaterial.clone();
            rmv.mainMaterial = mat;

            const p: FireParticle = {
                obj: obj,
                transform: obj.getTransform(),
                material: mat,
                age: 0,
                lifetime: 1,
                startX: 0,
                startZ: 0,
                riseSpeed: 1,
                swayPhase: 0,
                swayFreq: 1,
                baseSize: 2,
            };
            this.respawn(p);
            // Stagger initial ages so the flame is full from the first frame.
            p.age = Math.random() * p.lifetime;
            this.particles.push(p);
        }

        this.ready = true;
        this.createEvent("OnStartEvent").bind(() => this.onStart());
        this.createEvent("UpdateEvent").bind(() => this.onUpdate());
    }

    private onStart(): void {
        let camObj: SceneObject | null = this.cameraObject ? this.cameraObject : null;
        if (!camObj) {
            camObj = this.findCameraObject();
        }
        if (camObj) {
            this.camTransform = camObj.getTransform();
        } else {
            print("[BookPagesFireParticles] No camera found - billboarding disabled.");
        }
    }

    private findCameraObject(): SceneObject | null {
        const rootCount = global.scene.getRootObjectsCount();
        for (let i = 0; i < rootCount; i++) {
            const found = this.findCameraRecursive(global.scene.getRootObject(i));
            if (found) {
                return found;
            }
        }
        return null;
    }

    private findCameraRecursive(obj: SceneObject): SceneObject | null {
        if (obj.getComponent("Component.Camera")) {
            return obj;
        }
        const n = obj.getChildrenCount();
        for (let i = 0; i < n; i++) {
            const found = this.findCameraRecursive(obj.getChild(i));
            if (found) {
                return found;
            }
        }
        return null;
    }

    private buildQuadMesh(): RenderMesh {
        const builder = new MeshBuilder([
            { name: "position", components: 3 },
            { name: "normal", components: 3, normalized: true },
            { name: "texture0", components: 2 },
        ]);
        builder.topology = MeshTopology.Triangles;
        builder.indexType = MeshIndexType.UInt16;
        // 1x1 cm quad centered at origin, facing +Z.
        builder.appendVerticesInterleaved([
            -0.5, -0.5, 0, 0, 0, 1, 0, 0,
            0.5, -0.5, 0, 0, 0, 1, 1, 0,
            0.5, 0.5, 0, 0, 0, 1, 1, 1,
            -0.5, 0.5, 0, 0, 0, 1, 0, 1,
        ]);
        // CCW viewed from +Z: (v1-v0) x (v2-v0) = +Z.
        builder.appendIndices([0, 1, 2, 0, 2, 3]);
        builder.updateMesh();
        return builder.getMesh();
    }

    private respawn(p: FireParticle): void {
        p.age = 0;
        p.lifetime = MIN_LIFETIME + Math.random() * (MAX_LIFETIME - MIN_LIFETIME);
        const r = SPAWN_RADIUS_CM * Math.sqrt(Math.random());
        const a = Math.random() * Math.PI * 2;
        p.startX = Math.cos(a) * r;
        p.startZ = Math.sin(a) * r;
        const height = this.flameHeightCm * (0.75 + Math.random() * 0.4);
        p.riseSpeed = height / p.lifetime;
        p.swayPhase = Math.random() * Math.PI * 2;
        p.swayFreq = 4 + Math.random() * 5;
        p.baseSize = MIN_SIZE_CM + Math.random() * (MAX_SIZE_CM - MIN_SIZE_CM);
    }

    private lerpColor(t: number, alpha: number): vec4 {
        let a: vec4;
        let b: vec4;
        let k: number;
        if (t < 0.5) {
            a = this.coreColor;
            b = this.midColor;
            k = t / 0.5;
        } else {
            a = this.midColor;
            b = this.edgeColor;
            k = (t - 0.5) / 0.5;
        }
        return new vec4(
            a.x + (b.x - a.x) * k,
            a.y + (b.y - a.y) * k,
            a.z + (b.z - a.z) * k,
            alpha
        );
    }

    private onUpdate(): void {
        if (!this.ready) {
            return;
        }
        const dt = getDeltaTime();
        this.time += dt;

        let camPos: vec3 | null = null;
        if (this.camTransform) {
            camPos = this.camTransform.getWorldPosition();
        }
        const up = vec3.up();

        for (let i = 0; i < this.particles.length; i++) {
            const p = this.particles[i];
            p.age += dt;
            if (p.age >= p.lifetime) {
                this.respawn(p);
            }
            const t = Math.min(1, p.age / p.lifetime);

            // Position: rise, converge toward center as it climbs, sway.
            const converge = 1 - 0.6 * t;
            const sway = Math.sin(this.time * p.swayFreq + p.swayPhase) * 0.6 * t;
            this.tmpLocalPos.x = p.startX * converge + sway;
            this.tmpLocalPos.y = p.riseSpeed * p.age;
            this.tmpLocalPos.z = p.startZ * converge + Math.cos(this.time * p.swayFreq * 0.8 + p.swayPhase) * 0.4 * t;
            p.transform.setLocalPosition(this.tmpLocalPos);

            // Alpha: fast fade-in, fade-out at end, plus flicker.
            const fadeIn = Math.min(1, t / 0.12);
            const fadeOut = 1 - Math.max(0, (t - 0.55) / 0.45);
            const flicker = 0.8 + 0.2 * Math.sin(this.time * 23 + p.swayPhase * 3);
            const alpha = Math.max(0, Math.min(1, fadeIn * fadeOut * flicker));

            // Size: shrinks toward the top.
            let size = p.baseSize * (1 - 0.65 * t);
            if (this.colorSupported) {
                try {
                    p.material.mainPass.baseColor = this.lerpColor(t, alpha);
                } catch (e) {
                    this.colorSupported = false;
                    print("[BookPagesFireParticles] Material has no baseColor - using scale-only fade.");
                }
            }
            if (!this.colorSupported) {
                size *= alpha;
            }
            const s = Math.max(0.0001, size);
            this.tmpScale.x = s;
            this.tmpScale.y = s;
            this.tmpScale.z = s;
            p.transform.setLocalScale(this.tmpScale);

            // Billboard toward camera.
            if (camPos) {
                const dir = camPos.sub(p.transform.getWorldPosition());
                if (dir.length > 0.001) {
                    p.transform.setWorldRotation(quat.lookAt(dir.normalize(), up));
                }
            }
        }
    }
}
