/**
 * BookPagesUI — small head-following control panel for the Book Pages experience.
 *
 * Attach to the scene-authored host "BookPagesUIRoot". The script adds a UIKit Frame
 * to that host (Frame is a runtime-created UIKit surface by design) and builds a
 * Flex column under the Frame's generated content:
 *   - title row: menu_book icon + "Book Pages"
 *   - status line (setStatus)
 *   - action capsule button (scan icon) -> onDetectRequested. Main relabels it "Reset"
 *     via setActionLabel; the event name is kept for compatibility.
 *
 * Public API (contract with Main):
 *   setStatus(text: string): void
 *   setActionLabel(text: string): void
 *   setDetectEnabled(enabled: boolean): void
 *   setBusy(busy: boolean): void
 *   setPanelHidden(hidden: boolean): void   (the whole panel, e.g. while the ending plays)
 *   onDetectRequested: PublicApi<void>
 */
import Event, {PublicApi} from "InteractionKit.lspkg/Utils/Event"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {Frame} from "UIKit.lspkg/Scripts/Components/Frame/Frame"
import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {ElementContent} from "UIKit.lspkg/Scripts/Components/Content/ElementContent"
import {addContentToElement} from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory"
import {FlexLayout} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexLayout"
import {FlexItem} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexItem"
import {FlexAlign, FlexDirection, FlexJustify} from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexTypes"
import {ThemeService} from "UIKit.lspkg/Scripts/Themes/ThemeService"
import {System3} from "UIKit.lspkg/Scripts/Themes/System-3.0/System3"
import {CanvasController} from "UIKit.lspkg/Scripts/Utility/CanvasController"
import {createChildSceneObjectWithParentLayer} from "UIKit.lspkg/Scripts/Utility/SceneUtilities"

const INNER_W = 21
const INNER_H = 14.5
const DEFAULT_STATUS = "Pinch both hands to frame the book"

@component
export class BookPagesUI extends BaseScriptComponent {
  @ui.group_start("Settings")
  @input
  @widget(new SliderWidget(30, 80, 1))
  @hint("Distance in front of the viewer the panel settles at (cm)")
  followDistanceCm: number = 75

  @input
  @widget(new SliderWidget(-25, 0, 1))
  @hint("Vertical offset from eye height (cm, negative = below)")
  verticalOffsetCm: number = 0

  @input
  @widget(new SliderWidget(1, 10, 0.5))
  @hint("How quickly the panel catches up with the viewer (higher = snappier)")
  followSmoothing: number = 3
  @ui.group_end

  @ui.group_start("Content")
  @input
  @allowUndefined
  @hint("Title icon (defaults to Assets/Icons/menu_book.png)")
  titleIcon: Texture

  @input
  @allowUndefined
  @hint("Detect button icon (defaults to Assets/Icons/document_scanner.png)")
  detectIcon: Texture

  @input
  titleText: string = "Book Pages"

  @input
  detectLabel: string = "Detect Book"
  @ui.group_end

  // ---- events ----
  private detectEvent = new Event<void>()
  private hintEvent = new Event<void>()
  private restartSpreadEvent = new Event<void>()
  private reframeEvent = new Event<void>()
  private noBookEvent = new Event<void>()
  public readonly onHint: PublicApi<void> = this.hintEvent.publicApi()
  public readonly onRestartSpread: PublicApi<void> = this.restartSpreadEvent.publicApi()
  public readonly onReframe: PublicApi<void> = this.reframeEvent.publicApi()
  public readonly onToggleNoBook: PublicApi<void> = this.noBookEvent.publicApi()
  public readonly onDetectRequested: PublicApi<void> = this.detectEvent.publicApi()

  // ---- state (cached so setters work before the Frame finishes building) ----
  private statusText: string = DEFAULT_STATUS
  private detectEnabled: boolean = true
  private busy: boolean = false

  // ---- generated UI refs ----
  private frame: Frame | null = null
  private canvas: CanvasController | null = null
  private statusContent: ElementContent | null = null
  private detectButton: Button | null = null
  private detectObj: SceneObject | null = null
  private actionHidden: boolean = false
  private detectContent: ElementContent | null = null
  private actionLabel: string | null = null
  private noBookActive: boolean = false
  private noBookContent: ElementContent | null = null
  private built: boolean = false
  private panelHidden: boolean = false
  /** What setPanelHidden(true) switched off, so showing again restores exactly that. */
  private hiddenObjs: SceneObject[] = []
  private hiddenComps: Component[] = []

  // ---- follow ----
  private camTransform: Transform | null = null
  private snapped: boolean = false
  /** Set while the book is placed: the panel stands still behind it (see setAnchor). */
  private anchor: vec3 | null = null
  /** The panel's height while anchored, taken from the eyes when the anchor was first set. */
  private anchorY: number | null = null

  onAwake(): void {
    ThemeService.getInstance().setTheme(System3)
    this.resolveIcons()

    const root = this.getSceneObject()
    this.canvas = new CanvasController(root)
    this.canvas.ensure(new vec2(INNER_W + 5, INNER_H + 5))

    const frame = root.createComponent(Frame.getTypeName()) as Frame
    frame.autoScaleContent = false
    frame.allowTranslation = false
    frame.innerSize = new vec2(INNER_W, INNER_H)
    this.frame = frame
    frame.onInitialized.add(() => this.buildContent())

    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  // ================= public API =================

  public setStatus(text: string): void {
    this.statusText = text ?? ""
    if (this.statusContent) {
      this.statusContent.text = this.statusText
    }
  }

  /** Replace the action button's text (cached until the button exists). */
  public setActionLabel(text: string): void {
    this.actionLabel = text ?? ""
    if (this.detectContent) {
      this.detectContent.text = this.actionLabel
    }
  }

  public setDetectEnabled(enabled: boolean): void {
    this.detectEnabled = enabled
    this.applyButtonState()
  }

  /** Hide the action (Restart) button entirely, e.g. while the won book's ending covers it. */
  public setActionHidden(hidden: boolean): void {
    this.actionHidden = hidden
    if (this.detectObj) {
      this.detectObj.enabled = !hidden
    }
  }

  /**
   * Hide or show the whole panel (frame, title, status and button). The host object stays
   * enabled so this script keeps following the head and can show the panel again: only what
   * hangs under the host (and the host's own visuals / collider) is switched off, and exactly
   * those are switched back on.
   */
  public setPanelHidden(hidden: boolean): void {
    if (hidden === this.panelHidden) {
      return
    }
    this.panelHidden = hidden
    this.applyPanelHidden()
  }

  public isPanelHidden(): boolean {
    return this.panelHidden
  }

  private applyPanelHidden(): void {
    const root = this.getSceneObject()
    if (this.panelHidden) {
      for (let i = 0; i < root.getChildrenCount(); i++) {
        const c = root.getChild(i)
        if (c.enabled && this.hiddenObjs.indexOf(c) < 0) {
          c.enabled = false
          this.hiddenObjs.push(c)
        }
      }
      const types = ["Component.RenderMeshVisual", "Component.Image", "Physics.ColliderComponent"]
      for (const ty of types) {
        for (const comp of root.getComponents(ty as any) as any[]) {
          if (comp.enabled && this.hiddenComps.indexOf(comp) < 0) {
            comp.enabled = false
            this.hiddenComps.push(comp)
          }
        }
      }
    } else {
      for (const o of this.hiddenObjs) {
        if (!isNull(o)) o.enabled = true
      }
      for (const comp of this.hiddenComps) {
        if (!isNull(comp)) comp.enabled = true
      }
      this.hiddenObjs = []
      this.hiddenComps = []
    }
  }

  public setBusy(busy: boolean): void {
    this.busy = busy
    this.applyButtonState()
  }

  /** Recovery strip: shows whether Play Without Book is on (label flips to "Track Physical Book"). */
  public setNoBookActive(active: boolean): void {
    this.noBookActive = active
    if (this.noBookContent) {
      this.noBookContent.text = active ? "Track Book" : "No Book"
    }
  }

  /** Extension: whether the Detect button currently accepts input. */
  public isDetectAvailable(): boolean {
    return this.detectEnabled && !this.busy
  }

  // ================= build =================

  private resolveIcons(): void {
    if (!this.titleIcon) {
      try {
        this.titleIcon = requireAsset("../../Icons/menu_book.png") as Texture
      } catch (e) {
        print("[BookPagesUI] menu_book icon not found; title is text-only")
      }
    }
    if (!this.detectIcon) {
      try {
        this.detectIcon = requireAsset("../../Icons/document_scanner.png") as Texture
      } catch (e) {
        print("[BookPagesUI] document_scanner icon not found; button is text-only")
      }
    }
  }

  private buildContent(): void {
    if (this.built || !this.frame) {
      return
    }
    this.built = true
    const frame = this.frame
    frame.showFollowButton = false
    frame.showCloseButton = false

    // Single content root lifted off the Frame body (one +Z for the stacked layer).
    const contentRoot = createChildSceneObjectWithParentLayer("BookPagesContent", frame.content)
    contentRoot.getTransform().setLocalPosition(new vec3(0, 0, 0.3))

    const col = contentRoot.createComponent(FlexLayout.getTypeName()) as FlexLayout
    col.direction = FlexDirection.Column
    col.width = INNER_W
    col.height = INNER_H
    col.justifyContent = FlexJustify.Center
    col.alignItems = FlexAlign.Center
    col.rowGap = 0.8

    // Title row: icon + "Book Pages"
    const titleObj = createChildSceneObjectWithParentLayer("Title", contentRoot)
    const titleItem = titleObj.createComponent(FlexItem.getTypeName()) as FlexItem
    titleItem.flexShrink = 0
    const titleContent = addContentToElement(titleObj, {
      text: this.titleText,
      leadingIcon: this.titleIcon ?? undefined,
      textSize: 40,
      sizeOverride: new vec2(INNER_W, 3.2)
    })
    if (this.titleIcon) {
      titleContent.leadingIconSize = 2.4
    }

    // Status line
    const statusObj = createChildSceneObjectWithParentLayer("StatusText", contentRoot)
    const statusItem = statusObj.createComponent(FlexItem.getTypeName()) as FlexItem
    statusItem.flexShrink = 0
    this.statusContent = addContentToElement(statusObj, {
      text: this.statusText,
      textSize: 30,
      sizeOverride: new vec2(INNER_W, 3)
    })

    // Detect button
    const buttonObj = createChildSceneObjectWithParentLayer("DetectButton", contentRoot)
    const buttonItem = buttonObj.createComponent(FlexItem.getTypeName()) as FlexItem
    buttonItem.flexShrink = 0
    const button = buttonObj.createComponent(Button.getTypeName()) as Button
    button.setVariant({theme: "System3", shape: "Capsule", style: "Primary"})
    button.size = new vec3(14, 3.6, 1)
    button.initialize()
    const buttonContent = addContentToElement(buttonObj, {
      text: this.actionLabel ?? this.detectLabel,
      leadingIcon: this.detectIcon ?? undefined,
      textSize: 36
    })
    if (this.detectIcon) {
      buttonContent.leadingIconSize = 2.0
    }
    button.onTriggerUp.add(() => {
      if (!this.isDetectAvailable()) {
        return
      }
      this.detectEvent.invoke()
    })
    this.detectButton = button
    this.detectContent = buttonContent
    this.detectObj = buttonObj

    // One button only (Reset). The Hint / Restart / Reframe / No Book strip is not built: it sat
    // behind the book and a release over it restarted the spread.

    col.refreshChildren()

    // Apply cached state last, after every widget exists.
    this.setStatus(this.statusText)
    this.applyButtonState()
    this.setActionHidden(this.actionHidden)
    if (this.panelHidden) {
      this.applyPanelHidden()
    }
    print("[BookPagesUI] panel built")
  }

  /** Compact diegetic recovery row: Hint / Restart Spread / Reframe / Play Without Book. */
  private buildRecoveryStrip(parent: SceneObject): void {
    try {
      const rowObj = createChildSceneObjectWithParentLayer("RecoveryStrip", parent)
      const rowItem = rowObj.createComponent(FlexItem.getTypeName()) as FlexItem
      rowItem.flexShrink = 0
      const row = rowObj.createComponent(FlexLayout.getTypeName()) as FlexLayout
      row.direction = FlexDirection.Row
      row.width = INNER_W
      row.height = 3
      row.justifyContent = FlexJustify.Center
      row.alignItems = FlexAlign.Center
      row.columnGap = 0.5

      const mk = (name: string, label: string, ev: Event<void>): ElementContent | null => {
        const obj = createChildSceneObjectWithParentLayer(name, rowObj)
        const item = obj.createComponent(FlexItem.getTypeName()) as FlexItem
        item.flexShrink = 0
        const b = obj.createComponent(Button.getTypeName()) as Button
        b.setVariant({theme: "System3", shape: "Capsule", style: "Secondary"})
        b.size = new vec3(4.9, 2.8, 1)
        b.initialize()
        const c = addContentToElement(obj, {text: label, textSize: 22})
        b.onTriggerUp.add(() => ev.invoke())
        return c
      }
      mk("HintButton", "Hint", this.hintEvent)
      mk("RestartSpreadButton", "Restart", this.restartSpreadEvent)
      mk("ReframeButton", "Reframe", this.reframeEvent)
      this.noBookContent = mk("NoBookButton", this.noBookActive ? "Track Book" : "No Book", this.noBookEvent)
      row.refreshChildren()
    } catch (e) {
      print("[BookPagesUI] recovery strip unavailable: " + e)
    }
  }

  private applyButtonState(): void {
    if (!this.detectButton) {
      return
    }
    this.detectButton.inactive = !this.isDetectAvailable()
  }

  // ================= follow =================

  private onStart(): void {
    try {
      const cam = WorldCameraFinderProvider.getInstance()
      this.camTransform = cam ? cam.getTransform() : null
    } catch (e) {
      this.camTransform = null
    }
    if (!this.camTransform) {
      print("[BookPagesUI] no world camera found; panel stays at its authored pose")
    }
  }

  /**
   * Stand the panel still at this world point (x/z; height stays at eye level + verticalOffsetCm,
   * fixed when the anchor is first set), facing the viewer. Null: follow the head again.
   */
  public setAnchor(point: vec3 | null): void {
    this.anchor = point
    if (!point) this.anchorY = null
  }

  private onUpdate(): void {
    if (!this.camTransform) {
      return
    }
    const camPos = this.camTransform.getWorldPosition()
    if (this.anchor) {
      if (this.anchorY === null) this.anchorY = camPos.y + this.verticalOffsetCm
      this.moveTo(new vec3(this.anchor.x, this.anchorY, this.anchor.z), camPos)
      return
    }
    // Camera looks down its local -Z; flatten onto the horizontal plane.
    const back = this.camTransform.forward
    let ahead = new vec3(-back.x, 0, -back.z)
    if (ahead.length < 1e-4) {
      ahead = new vec3(0, 0, -1)
    }
    ahead = ahead.normalize()

    const target = camPos
      .add(ahead.uniformScale(this.followDistanceCm))
      .add(new vec3(0, this.verticalOffsetCm, 0))
    this.moveTo(target, camPos)
  }

  /** Glide to `target` (snap on the first frame) and turn to face the viewer, upright. */
  private moveTo(target: vec3, camPos: vec3): void {
    const t = this.getTransform()
    let pos = target
    if (this.snapped) {
      const k = 1 - Math.exp(-Math.max(0.1, this.followSmoothing) * getDeltaTime())
      pos = vec3.lerp(t.getWorldPosition(), target, k)
    }
    this.snapped = true
    t.setWorldPosition(pos)

    const toCam = camPos.sub(pos)
    const flat = new vec3(toCam.x, 0, toCam.z)
    if (flat.length > 1e-4) {
      t.setWorldRotation(quat.lookAt(flat.normalize(), vec3.up()))
    }
  }
}
