import type { RenderBackend, Result } from "../../contract/types";

export const resolveBackend = (backend: RenderBackend): Result<"webgl2", "render-backend-unsupported"> =>
  backend === "webgl2" ? { ok: true, value: "webgl2" } : { ok: false, code: "render-backend-unsupported" };
