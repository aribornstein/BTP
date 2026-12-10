/**
 * BookPagesDetector — plain TS helper (not a @component).
 *
 * Owns: the single Gemini call through RemoteServiceGateway 4.0.0 — JPEG-encoding a camera
 * snapshot, sending it with the page-detection prompt, and parsing the JSON reply into a
 * BookPagesDetection (normalized 0..1 UVs, origin top-left of the snapshot).
 * Expects: a Google token configured on RemoteServiceGatewayCredentials; a still Texture to detect on.
 * Must not: touch UI or the scene, throw, or reject. Never prints the token.
 */

import { Gemini } from "RemoteServiceGateway.lspkg/HostedExternal/Gemini";
import { GoogleGenAITypes } from "RemoteServiceGateway.lspkg/HostedExternal/GoogleGenAITypes";
import {
  RemoteServiceGatewayCredentials,
  AvaliableApiTypes,
} from "RemoteServiceGateway.lspkg/RemoteServiceGatewayCredentials";
import {
  BookPagesDetection,
  BOOK_PAGES_DEFAULT_MODEL,
  BOOK_PAGES_DEFAULT_PROMPT,
} from "./BookPagesSceneContracts";

const LOG_PREFIX = "[BookPagesDetector] ";
const MAX_MSG = 200;
const MIN_UV_SEPARATION = 0.03;

function truncate(s: string, n: number = MAX_MSG): string {
  if (s === null || s === undefined) {
    return "";
  }
  const str = String(s);
  return str.length > n ? str.substring(0, n) : str;
}

function errorToString(e: any): string {
  try {
    if (e === null || e === undefined) {
      return "unknown error";
    }
    if (typeof e === "string") {
      return truncate(e);
    }
    if (e.message) {
      return truncate(String(e.message));
    }
    return truncate(String(e));
  } catch (_) {
    return "unknown error";
  }
}

function result(
  outcome: "found" | "notFound" | "error",
  message: string,
  leftUv: vec2 | null = null,
  rightUv: vec2 | null = null
): BookPagesDetection {
  return { outcome: outcome, leftUv: leftUv, rightUv: rightUv, message: message };
}

export class BookPagesDetector {
  private model: string;
  private prompt: string;
  private busy: boolean = false;

  constructor(model: string, prompt: string) {
    this.model = BOOK_PAGES_DEFAULT_MODEL;
    this.prompt = BOOK_PAGES_DEFAULT_PROMPT;
    this.setModel(model);
    this.setPrompt(prompt);
  }

  setModel(model: string): void {
    const m = model ? String(model).trim() : "";
    this.model = m.length > 0 ? m : BOOK_PAGES_DEFAULT_MODEL;
  }

  setPrompt(prompt: string): void {
    const p = prompt ? String(prompt).trim() : "";
    this.prompt = p.length > 0 ? p : BOOK_PAGES_DEFAULT_PROMPT;
  }

  static hasGoogleToken(): boolean {
    try {
      const token = RemoteServiceGatewayCredentials.getApiToken(AvaliableApiTypes.Google);
      if (!token) {
        return false;
      }
      const t = String(token).trim();
      return t.length > 0 && t.indexOf("[INSERT") !== 0;
    } catch (_) {
      return false;
    }
  }

  isBusy(): boolean {
    return this.busy;
  }

  /** Never rejects. */
  detect(texture: Texture): Promise<BookPagesDetection> {
    if (this.busy) {
      return Promise.resolve(this.fail("busy"));
    }
    if (!BookPagesDetector.hasGoogleToken()) {
      return Promise.resolve(this.fail("token missing"));
    }
    if (!texture) {
      return Promise.resolve(this.fail("no texture"));
    }

    this.busy = true;
    return this.runDetect(texture)
      .catch((e: any) => this.fail(errorToString(e)))
      .then((r: BookPagesDetection) => {
        this.busy = false;
        return r;
      });
  }

  private async runDetect(texture: Texture): Promise<BookPagesDetection> {
    const b64 = await this.encode(texture);
    if (!b64) {
      return this.fail("encode produced no data");
    }

    const request: GoogleGenAITypes.Gemini.Models.GenerateContentRequest = {
      model: this.model,
      type: "generateContent",
      body: {
        contents: [
          {
            role: "user",
            parts: [{ inlineData: { mimeType: "image/jpeg", data: b64 } }, { text: this.prompt }],
          },
        ],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
      },
    };

    const response: any = await Gemini.models(request);
    const text: string | undefined = response?.candidates?.[0]?.content?.parts?.[0]?.text;
    print(LOG_PREFIX + "raw reply: " + truncate(text === undefined || text === null ? "<none>" : String(text)));
    if (text === undefined || text === null || String(text).trim().length === 0) {
      return this.fail("empty reply");
    }
    return this.parse(String(text));
  }

  private encode(texture: Texture): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      try {
        Base64.encodeTextureAsync(
          texture,
          (encoded: string) => resolve(encoded),
          () => reject(new Error("texture encode failed")),
          CompressionQuality.IntermediateQuality,
          EncodingType.Jpg
        );
      } catch (e) {
        reject(e);
      }
    });
  }

  private parse(raw: string): BookPagesDetection {
    let s = raw.trim();
    s = s.replace(/```json/gi, "").replace(/```/g, "").trim();
    const first = s.indexOf("{");
    const last = s.lastIndexOf("}");
    if (first < 0 || last <= first) {
      return this.fail("unparseable reply");
    }

    let obj: any = null;
    try {
      obj = JSON.parse(s.substring(first, last + 1));
    } catch (_) {
      return this.fail("unparseable reply");
    }
    if (obj === null || typeof obj !== "object") {
      return this.fail("unparseable reply");
    }
    if (obj.found !== true) {
      return result("notFound", "no book");
    }

    let leftUv = this.toUv(obj.left);
    let rightUv = this.toUv(obj.right);
    if (!leftUv || !rightUv) {
      return this.fail("unparseable reply");
    }

    if (leftUv.x > rightUv.x) {
      const tmp = leftUv;
      leftUv = rightUv;
      rightUv = tmp;
    }

    if (leftUv.distance(rightUv) < MIN_UV_SEPARATION) {
      return result("notFound", "page points too close");
    }

    return result("found", "ok", leftUv, rightUv);
  }

  /** Input is [y, x] in 0..1000; output uv (x, y) in 0..1. */
  private toUv(v: any): vec2 | null {
    if (!Array.isArray(v) || v.length !== 2) {
      return null;
    }
    if (typeof v[0] !== "number" || typeof v[1] !== "number") {
      return null;
    }
    const y: number = v[0];
    const x: number = v[1];
    if (!isFinite(x) || !isFinite(y)) {
      return null;
    }
    const cx = Math.min(1000, Math.max(0, x));
    const cy = Math.min(1000, Math.max(0, y));
    return new vec2(cx / 1000, cy / 1000);
  }

  private fail(message: string): BookPagesDetection {
    const msg = truncate(message);
    print(LOG_PREFIX + "error: " + msg);
    return result("error", msg);
  }
}
