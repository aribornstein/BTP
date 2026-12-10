/**
 * BookPagesIceParticles
 *
 * Owns:
 *   - A pool of billboard frost sparkles (shared MeshBuilder unit quad, additive ice
 *     material clones) that drift slowly and twinkle around the IceCrystalCluster.
 *   - Fitting the (non-normalized) IceCrystalCluster GLB into ICE_CRYSTAL_TARGET_CM,
 *     grounding its base at local y=0 / XZ-centred, and a gentle scale pulse.
 *
 * Lives on the IcePageEffect SceneObject (origin at base on page surface, local +Y = page normal).
 * The object starts disabled until Main's placer enables it; onAwake may run late.
 *
 * @inputs
 *   particleMaterial : Material      additive ice material (missing -> sparkles skipped)
 *   crystalCluster   : SceneObject   (optional) IceCrystalCluster child; fallback: child by name
 *   cameraObject     : SceneObject   (optional) scene camera; fallback: first Component.Camera in scene
 *   particleCount    : number        sparkle count (clamped to 40)
 *   driftRadiusCm    : number        orbit radius scale in cm
 *   sparkleColor     : vec4          sparkle tint
 *
 * Must not: build UI, play audio, call requireAsset, or touch sibling components.
 */
import { ICE_CRYSTAL_TARGET_CM } from "./BookPagesSceneContracts";

interface Sparkle {
    obj: SceneObject;
    tr: Transform;
    pass: Pass | null;
    angle: number;
    radius: number;
    height: number;
    speed: number;
    bobPhase: number;
    bobAmp: number;
    twPhase: number;
    twFreq: number;
    size: number;
}

const MAX_PARTICLES = 40;

@component
export class BookPagesIceParticles extends BaseScriptComponent {
    @input
    @hint("Additive ice material for sparkles (BookPagesIceAdditive.mat)")
    particleMaterial: Material;

    @input
    @allowUndefined
    @hint("IceCrystalCluster GLB child; falls back to a child named 'IceCrystalCluster'")
    crystalCluster: SceneObject;

    @input
    @allowUndefined
    @hint("Scene camera; falls back to first Component.Camera in the scene")
    cameraObject: SceneObject;

    @input
    @hint("Number of frost sparkles")
    @widget(new SliderWidget(6, 30, 1))
    particleCount: number = 16;

    @input
    @hint("Sparkle drift radius in cm")
    @widget(new SliderWidget(2, 10, 0.5))
    driftRadiusCm: number = 6;

    @input
    @hint("Sparkle tint color")
    @widget(new ColorWidget())
    sparkleColor: vec4 = new vec4(0.75, 0.95, 1.0, 1.0);

    private sparkles: Sparkle[] = [];
    private quadMesh: RenderMesh | null = null;
    private camTr: Transform | null = null;
    private clusterTr: Transform | null = null;
    private baseScale: vec3 = vec3.one();
    private fitDone = false;
    private fitWarned = false;
    private useScaleFade = false;
    private colorChecked = false;
    private time = 0;
    private tmpColor: vec4 = new vec4(1, 1, 1, 1);
    private upVec: vec3 = vec3.up();

    onAwake(): void {
        if (!this.particleMaterial) {
            print("[BookPagesIceParticles] particleMaterial missing; skipping sparkles (cluster fit/pulse still active).");
        } else {
            this.buildQuadMesh();
            this.buildSparkles();
        }
        this.createEvent("OnStartEvent").bind(() => this.onStart());
        this.createEvent("UpdateEvent").bind(() => this.onUpdate());
    }

    // ---------- setup ----------

    private buildQuadMesh(): void {
        try {
            const mb = new MeshBuilder([
                { name: "position", components: 3 },
                { name: "normal", components: 3, normalized: true },
                { name: "texture0", components: 2 },
            ]);
            mb.topology = MeshTopology.Triangles;
            mb.indexType = MeshIndexType.UInt16;
            // 1x1 cm quad centred at origin, facing +Z (CCW from +Z).
            mb.appendVerticesInterleaved([
                -0.5, -0.5, 0, 0, 0, 1, 0, 0,
                0.5, -0.5, 0, 0, 0, 1, 1, 0,
                0.5, 0.5, 0, 0, 0, 1, 1, 1,
                -0.5, 0.5, 0, 0, 0, 1, 0, 1,
            ]);
            mb.appendIndices([0, 1, 2, 0, 2, 3]);
            if (mb.isValid()) {
                mb.updateMesh();
                this.quadMesh = mb.getMesh();
            } else {
                print("[BookPagesIceParticles] quad MeshBuilder invalid; skipping sparkles.");
            }
        } catch (e) {
            print("[BookPagesIceParticles] quad mesh build failed: " + e);
            this.quadMesh = null;
        }
    }

    private buildSparkles(): void {
        if (!this.quadMesh) {
            return;
        }
        let count = Math.round(this.particleCount);
        count = Math.max(0, Math.min(MAX_PARTICLES, count));
        const r = Math.max(0.5, this.driftRadiusCm);
        for (let i = 0; i < count; i++) {
            const obj = global.scene.createSceneObject("IceSparkle_" + i);
            obj.setParent(this.sceneObject);
            const rmv = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
            rmv.mesh = this.quadMesh;
            const mat = this.particleMaterial.clone();
            rmv.mainMaterial = mat;
            const s: Sparkle = {
                obj: obj,
                tr: obj.getTransform(),
                pass: mat.mainPass,
                angle: Math.random() * Math.PI * 2,
                radius: r * (0.4 + Math.random() * 0.6),
                height: 0.5 + Math.random() * 8.5,
                speed: (0.2 + Math.random() * 0.4) * (Math.random() < 0.5 ? -1 : 1),
                bobPhase: Math.random() * Math.PI * 2,
                bobAmp: 0.2 + Math.random() * 0.5,
                twPhase: Math.random() * Math.PI * 2,
                twFreq: 1.2 + Math.random() * 2.3,
                size: 0.4 + Math.random() * 0.8,
            };
            s.tr.setLocalScale(vec3.one().uniformScale(s.size));
            this.sparkles.push(s);
        }
    }

    private onStart(): void {
        // Camera
        if (this.cameraObject) {
            this.camTr = this.cameraObject.getTransform();
        } else {
            const cam = this.findCameraObject();
            if (cam) {
                this.camTr = cam.getTransform();
            } else {
                print("[BookPagesIceParticles] no camera found; sparkles will not billboard.");
            }
        }
        // Cluster
        let cluster = this.crystalCluster;
        if (!cluster) {
            cluster = this.findChildByName(this.sceneObject, "IceCrystalCluster");
        }
        if (cluster) {
            this.crystalCluster = cluster;
            this.clusterTr = cluster.getTransform();
            this.fitCluster();
        } else {
            print("[BookPagesIceParticles] IceCrystalCluster not found; skipping fit/pulse.");
        }
    }

    private findCameraObject(): SceneObject | null {
        const n = global.scene.getRootObjectsCount();
        for (let i = 0; i < n; i++) {
            const found = this.findCameraRec(global.scene.getRootObject(i));
            if (found) {
                return found;
            }
        }
        return null;
    }

    private findCameraRec(obj: SceneObject): SceneObject | null {
        if (!obj) {
            return null;
        }
        if (obj.getComponent("Component.Camera")) {
            return obj;
        }
        const c = obj.getChildrenCount();
        for (let i = 0; i < c; i++) {
            const r = this.findCameraRec(obj.getChild(i));
            if (r) {
                return r;
            }
        }
        return null;
    }

    private findChildByName(root: SceneObject, name: string): SceneObject | null {
        const c = root.getChildrenCount();
        for (let i = 0; i < c; i++) {
            const ch = root.getChild(i);
            if (ch.name === name) {
                return ch;
            }
            const r = this.findChildByName(ch, name);
            if (r) {
                return r;
            }
        }
        return null;
    }

    // ---------- cluster fit ----------

    private collectVisuals(obj: SceneObject, out: RenderMeshVisual[]): void {
        const comps = obj.getComponents("Component.RenderMeshVisual") as RenderMeshVisual[];
        for (let i = 0; i < comps.length; i++) {
            out.push(comps[i]);
        }
        const c = obj.getChildrenCount();
        for (let i = 0; i < c; i++) {
            this.collectVisuals(obj.getChild(i), out);
        }
    }

    /** AABB of the cluster subtree expressed in this effect's local frame. Returns null if empty. */
    private measureClusterLocal(visuals: RenderMeshVisual[]): { min: vec3; max: vec3 } | null {
        const inv = this.getTransform().getInvertedWorldTransform();
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        let any = false;
        for (let v = 0; v < visuals.length; v++) {
            const vis = visuals[v];
            const mesh = vis.mesh;
            if (!mesh) {
                continue;
            }
            const a = mesh.aabbMin;
            const b = mesh.aabbMax;
            if (!a || !b) {
                continue;
            }
            const wt = vis.getSceneObject().getTransform().getWorldTransform();
            for (let k = 0; k < 8; k++) {
                const corner = new vec3(k & 1 ? b.x : a.x, k & 2 ? b.y : a.y, k & 4 ? b.z : a.z);
                const p = inv.multiplyPoint(wt.multiplyPoint(corner));
                if (p.x < minX) minX = p.x;
                if (p.y < minY) minY = p.y;
                if (p.z < minZ) minZ = p.z;
                if (p.x > maxX) maxX = p.x;
                if (p.y > maxY) maxY = p.y;
                if (p.z > maxZ) maxZ = p.z;
                any = true;
            }
        }
        if (!any) {
            return null;
        }
        return { min: new vec3(minX, minY, minZ), max: new vec3(maxX, maxY, maxZ) };
    }

    private fitCluster(): void {
        if (this.fitDone || !this.clusterTr || !this.crystalCluster) {
            return;
        }
        this.fitDone = true;
        try {
            const visuals: RenderMeshVisual[] = [];
            this.collectVisuals(this.crystalCluster, visuals);
            if (visuals.length === 0) {
                this.warnFit("no RenderMeshVisuals under cluster");
                this.baseScale = this.clusterTr.getLocalScale();
                return;
            }
            this.clusterTr.setLocalScale(vec3.one());
            const box = this.measureClusterLocal(visuals);
            if (!box) {
                this.warnFit("cluster meshes have no AABB");
                return;
            }
            const sx = box.max.x - box.min.x;
            const sy = box.max.y - box.min.y;
            const sz = box.max.z - box.min.z;
            if (!(sx > 1e-5) || !(sy > 1e-5) || !(sz > 1e-5)) {
                this.warnFit("cluster size is zero");
                return;
            }
            const fit = Math.min(
                ICE_CRYSTAL_TARGET_CM.x / sx,
                ICE_CRYSTAL_TARGET_CM.y / sy,
                ICE_CRYSTAL_TARGET_CM.z / sz
            );
            if (!isFinite(fit) || fit <= 0) {
                this.warnFit("invalid fit scale");
                return;
            }
            const scaled = vec3.one().uniformScale(fit);
            this.clusterTr.setLocalScale(scaled);
            this.baseScale = scaled;

            // Ground: base at y=0, XZ centred, measured in this effect's local frame.
            const box2 = this.measureClusterLocal(visuals);
            if (box2) {
                const cx = (box2.min.x + box2.max.x) * 0.5;
                const cz = (box2.min.z + box2.max.z) * 0.5;
                const deltaLocal = new vec3(-cx, -box2.min.y, -cz);
                const deltaWorld = this.getTransform().getWorldTransform().multiplyDirection(deltaLocal);
                this.clusterTr.setWorldPosition(this.clusterTr.getWorldPosition().add(deltaWorld));
            }
            print(
                "[BookPagesIceParticles] cluster native size (cm, effect-local) = " +
                    sx.toFixed(3) + " x " + sy.toFixed(3) + " x " + sz.toFixed(3) +
                    "; applied uniform scale = " + fit.toFixed(4)
            );
        } catch (e) {
            this.warnFit("fit failed: " + e);
        }
    }

    private warnFit(msg: string): void {
        if (!this.fitWarned) {
            this.fitWarned = true;
            print("[BookPagesIceParticles] skipping cluster fit: " + msg);
        }
        if (this.clusterTr) {
            this.baseScale = this.clusterTr.getLocalScale();
        }
    }

    // ---------- per frame ----------

    private onUpdate(): void {
        const dt = getDeltaTime();
        this.time += dt;
        const t = this.time;

        if (this.clusterTr && this.fitDone) {
            const k = 1 + 0.04 * Math.sin(t * 2.2);
            this.clusterTr.setLocalScale(this.baseScale.uniformScale(k));
        }

        if (this.sparkles.length === 0) {
            return;
        }
        const camPos = this.camTr ? this.camTr.getWorldPosition() : null;
        const c = this.sparkleColor;

        for (let i = 0; i < this.sparkles.length; i++) {
            const s = this.sparkles[i];
            s.angle += s.speed * dt;
            const y = s.height + s.bobAmp * Math.sin(t * 0.9 + s.bobPhase);
            s.tr.setLocalPosition(new vec3(Math.cos(s.angle) * s.radius, y, Math.sin(s.angle) * s.radius));

            const base = 0.5 + 0.5 * Math.sin(t * s.twFreq + s.twPhase);
            const alpha = base * base * base;

            if (!this.useScaleFade && s.pass) {
                this.tmpColor.x = c.x;
                this.tmpColor.y = c.y;
                this.tmpColor.z = c.z;
                this.tmpColor.w = c.w * alpha;
                if (!this.colorChecked) {
                    try {
                        s.pass.baseColor = this.tmpColor;
                        this.colorChecked = true;
                    } catch (e) {
                        this.useScaleFade = true;
                        print("[BookPagesIceParticles] baseColor unsupported on particle material; using scale fade.");
                    }
                } else {
                    s.pass.baseColor = this.tmpColor;
                }
            }
            if (this.useScaleFade) {
                s.tr.setLocalScale(vec3.one().uniformScale(Math.max(0.001, s.size * alpha)));
            }

            if (camPos) {
                const dir = camPos.sub(s.tr.getWorldPosition());
                if (dir.lengthSquared > 1e-6) {
                    s.tr.setWorldRotation(quat.lookAt(dir, this.upVec));
                }
            }
        }
    }
}
