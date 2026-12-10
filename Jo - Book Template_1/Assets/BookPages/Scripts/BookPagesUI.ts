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
const INNER_H = 13
const DEFAULT_STATUS = "Point at an open book, then tap Detect"

@component
export class BookPagesUI extends BaseScriptComponent {
  @ui.group_start("Settings")
  @input
  @widget(new SliderWidget(30, 80, 1))
  @hint("Distance in front of the viewer the panel settles at (cm)")
  followDistanceCm: number = 50

  @input
  @widget(new SliderWidget(-25, 0, 1))
  @hint("Vertical offset from eye height (cm, negative = below)")
  verticalOffsetCm: number = -10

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
  public readonly onDetectRequested: PublicApi<void> = this.detectEvent.publicApi()
  private declineEvent = new Event<void>()
  public readonly onDeclined: PublicApi<void> = this.declineEvent.publicApi()
  private actionLabel = ""
  private showDecline = false
  private showAccept = true

  // ---- state (cached so setters work before the Frame finishes building) ----
  private statusText: string = DEFAULT_STATUS
  private detectEnabled: boolean = true
  private busy: boolean = false

  // ---- generated UI refs ----
  private frame: Frame | null = null
  private canvas: CanvasController | null = null
  private statusContent: ElementContent | null = null
  private detectButton: Button | null = null
  private actionContent: ElementContent | null = null
  private declineContent: ElementContent | null = null
  private declineLabel = "No"
  private declineHost: SceneObject | null = null
  private acceptHost: SceneObject | null = null
  private built: boolean = false

  private titleHost: SceneObject | null = null
  private column: FlexLayout | null = null
  private compact = false
  public followGaze = false

  public setCompact(compact: boolean): void {
    this.compact = compact
    if (this.titleHost) this.titleHost.enabled = !compact
    const height = compact ? 8.2 : INNER_H
    if (this.frame) this.frame.innerSize = new vec2(INNER_W, height)
    if (this.column) {
      this.column.height = height
      this.column.rowGap = compact ? 0.35 : 0.8
      this.column.refreshChildren()
    }
  }

  // ---- follow ----
  private camTransform: Transform | null = null
  private snapped: boolean = false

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
      this.applyBookFont(this.statusContent)
    }
  }

  public setDetectEnabled(enabled: boolean): void {
    this.detectEnabled = enabled
    this.applyButtonState()
  }

  public setBusy(busy: boolean): void {
    this.busy = busy
    this.applyButtonState()
  }

  public setActions(acceptLabel: string, showDecline: boolean, declineLabel = "No"): void {
    this.actionLabel = acceptLabel
    this.showAccept = acceptLabel.length > 0
    this.showDecline = showDecline
    this.declineLabel = declineLabel
    if (this.declineContent) {
      this.declineContent.text = declineLabel
      this.applyBookFont(this.declineContent)
    }
    if (this.actionContent) {
      this.actionContent.text = acceptLabel
      this.applyBookFont(this.actionContent)
    }
    if (this.acceptHost) this.acceptHost.enabled = this.showAccept
    if (this.declineHost) this.declineHost.enabled = showDecline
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
    this.column = col
    col.direction = FlexDirection.Column
    col.width = INNER_W
    col.height = INNER_H
    col.justifyContent = FlexJustify.Center
    col.alignItems = FlexAlign.Center
    col.rowGap = 0.8

    // Title row: icon + "Book Pages"
    const titleObj = createChildSceneObjectWithParentLayer("Title", contentRoot)
    this.titleHost = titleObj
    const titleItem = titleObj.createComponent(FlexItem.getTypeName()) as FlexItem
    titleItem.flexShrink = 0
    const titleContent = addContentToElement(titleObj, {
      text: this.titleText,
      leadingIcon: this.titleIcon ?? undefined,
      textSize: 40,
      sizeOverride: new vec2(INNER_W, 3.2)
    })
    titleContent.onInitialized.add(() => this.applyBookFont(titleContent))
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

    const statusContent = this.statusContent
    statusContent.onInitialized.add(() => this.applyBookFont(statusContent))

    const actions = createChildSceneObjectWithParentLayer("BookActions", contentRoot)
    const actionsItem = actions.createComponent(FlexItem.getTypeName()) as FlexItem
    actionsItem.flexShrink = 0
    const row = actions.createComponent(FlexLayout.getTypeName()) as FlexLayout
    row.direction = FlexDirection.Row
    row.width = INNER_W
    row.height = 3.8
    row.justifyContent = FlexJustify.Center
    row.alignItems = FlexAlign.Center
    row.columnGap = 2

    this.acceptHost = createChildSceneObjectWithParentLayer("Yes Button", actions)
    this.detectButton = this.makeAction(this.acceptHost, this.actionLabel || this.detectLabel, true)
    this.acceptHost.enabled = this.showAccept
    this.declineHost = createChildSceneObjectWithParentLayer("No Button", actions)
    this.makeAction(this.declineHost, this.declineLabel, false)
    this.declineHost.enabled = this.showDecline
    row.refreshChildren()

    this.setCompact(this.compact)

    // Apply cached state last, after every widget exists.
    this.setStatus(this.statusText)
    this.applyButtonState()
    print("[BookPagesUI] panel built")
  }

  private makeAction(host: SceneObject, label: string, primary: boolean): Button {
    const item = host.createComponent(FlexItem.getTypeName()) as FlexItem
    item.flexShrink = 0
    const button = host.createComponent(Button.getTypeName()) as Button
    button.setVariant({theme: "System3", shape: "Capsule", style: "Primary"})
    button.size = new vec3(8.5, 3.5, 1)
    button.initialize()
    const content = addContentToElement(host, {text: label, textSize: 36})
    content.onInitialized.add(() => this.applyBookFont(content))
    if (primary) this.actionContent = content
    else this.declineContent = content
    button.onTriggerUp.add(() => {
      if (primary) {
        if (this.isDetectAvailable()) this.detectEvent.invoke()
      } else {
        this.declineEvent.invoke()
      }
    })
    return button
  }

  private applyBookFont(content: ElementContent): void {
    if (content.textComponent) {
      content.textComponent.font = requireAsset("../../BetweenTwoPages/HandelsonThree.otf") as Font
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

  private onUpdate(): void {
    if (!this.camTransform) {
      return
    }
    const camPos = this.camTransform.getWorldPosition()
    // Camera looks down its local -Z; flatten onto the horizontal plane.
    const back = this.camTransform.forward
    let ahead = this.followGaze ? back.uniformScale(-1) : new vec3(-back.x, 0, -back.z)
    if (ahead.length < 1e-4) {
      ahead = new vec3(0, 0, -1)
    }
    ahead = ahead.normalize()

    const target = camPos
      .add(ahead.uniformScale(this.followDistanceCm))
      .add((this.followGaze ? this.camTransform.up : vec3.up()).uniformScale(this.verticalOffsetCm))

    const t = this.getTransform()
    let pos = target
    if (this.snapped) {
      const k = 1 - Math.exp(-Math.max(0.1, this.followSmoothing) * getDeltaTime())
      pos = vec3.lerp(t.getWorldPosition(), target, k)
    }
    this.snapped = true
    t.setWorldPosition(pos)

    const toCam = camPos.sub(pos)
    const flat = this.followGaze ? toCam : new vec3(toCam.x, 0, toCam.z)
    if (flat.length > 1e-4) {
      t.setWorldRotation(quat.lookAt(flat.normalize(), this.followGaze ? this.camTransform.up : vec3.up()))
    }
  }
}
