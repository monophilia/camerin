import type { PartBounds, Result } from "../../contract/types";
import type { RigAssets } from "./assets";
import type { StageTransform } from "./framing";
import { buildGridMesh } from "./mesh";

export type RigGl = Pick<
  WebGL2RenderingContext,
  | "createShader"
  | "shaderSource"
  | "compileShader"
  | "getShaderParameter"
  | "deleteShader"
  | "attachShader"
  | "linkProgram"
  | "getProgramParameter"
  | "deleteProgram"
  | "useProgram"
  | "getAttribLocation"
  | "getUniformLocation"
  | "uniform1f"
  | "uniform2f"
  | "deleteTexture"
  | "activeTexture"
  | "bindTexture"
  | "pixelStorei"
  | "texParameteri"
  | "texImage2D"
  | "generateMipmap"
  | "deleteBuffer"
  | "bindBuffer"
  | "bufferData"
  | "bufferSubData"
  | "deleteVertexArray"
  | "bindVertexArray"
  | "enableVertexAttribArray"
  | "vertexAttribPointer"
  | "drawElements"
  | "viewport"
  | "clearColor"
  | "clearStencil"
  | "clear"
  | "enable"
  | "disable"
  | "blendFunc"
  | "colorMask"
  | "stencilFunc"
  | "stencilOp"
  | "VERTEX_SHADER"
  | "FRAGMENT_SHADER"
  | "COMPILE_STATUS"
  | "LINK_STATUS"
  | "TEXTURE_2D"
  | "TEXTURE0"
  | "UNPACK_PREMULTIPLY_ALPHA_WEBGL"
  | "TEXTURE_WRAP_S"
  | "TEXTURE_WRAP_T"
  | "CLAMP_TO_EDGE"
  | "TEXTURE_MIN_FILTER"
  | "TEXTURE_MAG_FILTER"
  | "LINEAR_MIPMAP_LINEAR"
  | "LINEAR"
  | "RGBA"
  | "UNSIGNED_BYTE"
  | "UNSIGNED_SHORT"
  | "FLOAT"
  | "ARRAY_BUFFER"
  | "ELEMENT_ARRAY_BUFFER"
  | "DYNAMIC_DRAW"
  | "STATIC_DRAW"
  | "TRIANGLES"
  | "COLOR_BUFFER_BIT"
  | "STENCIL_BUFFER_BIT"
  | "BLEND"
  | "STENCIL_TEST"
  | "ONE"
  | "ONE_MINUS_SRC_ALPHA"
  | "ALWAYS"
  | "EQUAL"
  | "KEEP"
  | "REPLACE"
> & {
  createProgram(): WebGLProgram | null;
  createTexture(): WebGLTexture | null;
  createBuffer(): WebGLBuffer | null;
  createVertexArray(): WebGLVertexArrayObject | null;
};

export type DrawItem = {
  readonly partKey: string;
  readonly alpha: number;
  readonly shade: number;
  readonly clipKey: string | null;
  readonly clipMaxY: number | null;
};

export type RigRenderer = {
  draw(list: readonly DrawItem[], transform: StageTransform, viewport: { readonly width: number; readonly height: number }): void;
  positionsOf(partKey: string): Float32Array;
  restOf(partKey: string): Float32Array;
  dispose(): void;
};

export const NO_CLIP_MAX_Y = 99999;

export const frontKey = (id: string): string => `front:${id}`;

export const sideKey = (id: string): string => `side:${id}`;

const VERTEX_SOURCE = `#version 300 es
precision highp float;
in vec2 a_pos;
in vec2 a_uv;
uniform vec2 u_viewportSize;
uniform vec2 u_stagePivot;
uniform vec2 u_screenAnchor;
uniform float u_scale;
uniform float u_stageRotRad;
uniform float u_flipX;
out vec2 v_uv;
out vec2 v_rigPos;
void main() {
  vec2 rel = vec2((a_pos.x - u_stagePivot.x) * u_flipX, a_pos.y - u_stagePivot.y);
  float c = cos(u_stageRotRad);
  float s = sin(u_stageRotRad);
  vec2 rotated = vec2(rel.x * c - rel.y * s, rel.x * s + rel.y * c);
  vec2 screenPx = u_screenAnchor + rotated * u_scale;
  vec2 ndc = vec2(
    (screenPx.x / u_viewportSize.x) * 2.0 - 1.0,
    1.0 - (screenPx.y / u_viewportSize.y) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
  v_uv = a_uv;
  v_rigPos = a_pos;
}`;

const FRAGMENT_SOURCE = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec2 v_rigPos;
uniform sampler2D u_tex;
uniform float u_alpha;
uniform float u_shade;
uniform float u_stencilMaskOnly;
uniform float u_rigClipMaxY;
out vec4 outColor;
void main() {
  if (v_rigPos.y > u_rigClipMaxY) discard;
  vec4 c = texture(u_tex, v_uv);
  if (u_stencilMaskOnly > 0.5) {
    if (c.a < 0.08) discard;
    outColor = vec4(0.0);
    return;
  }
  outColor = vec4(c.rgb * u_shade, c.a) * u_alpha;
}`;

const FAILED = { ok: false, code: "render-backend-unsupported" } as const;

const STENCIL_REF = 1;
const STENCIL_MASK = 0xff;

type Uniforms = {
  readonly viewportSize: WebGLUniformLocation | null;
  readonly stagePivot: WebGLUniformLocation | null;
  readonly screenAnchor: WebGLUniformLocation | null;
  readonly scale: WebGLUniformLocation | null;
  readonly stageRotRad: WebGLUniformLocation | null;
  readonly flipX: WebGLUniformLocation | null;
  readonly alpha: WebGLUniformLocation | null;
  readonly shade: WebGLUniformLocation | null;
  readonly maskOnly: WebGLUniformLocation | null;
  readonly clipMaxY: WebGLUniformLocation | null;
};

type Attributes = { readonly position: number; readonly uv: number };

type PartSource = {
  readonly key: string;
  readonly bounds: PartBounds;
  readonly cols: number;
  readonly rows: number;
  readonly image: TexImageSource | undefined;
};

type PartGpu = {
  readonly vao: WebGLVertexArrayObject;
  readonly positionBuffer: WebGLBuffer;
  readonly uvBuffer: WebGLBuffer;
  readonly indexBuffer: WebGLBuffer;
  readonly texture: WebGLTexture;
  readonly rest: Float32Array;
  readonly positions: Float32Array;
  readonly indexCount: number;
};

type Built = {
  readonly parts: ReadonlyMap<string, PartGpu>;
  readonly textures: ReadonlyMap<TexImageSource, WebGLTexture>;
};

const compileShader = (gl: RigGl, type: number, source: string): WebGLShader | null => {
  const shader = gl.createShader(type);
  if (shader === null) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
};

const linkProgram = (gl: RigGl): WebGLProgram | null => {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SOURCE);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
  const program = gl.createProgram();
  if (vertex === null || fragment === null || program === null) {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    gl.deleteProgram(program);
    return null;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
};

const uniformsOf = (gl: RigGl, program: WebGLProgram): Uniforms => ({
  viewportSize: gl.getUniformLocation(program, "u_viewportSize"),
  stagePivot: gl.getUniformLocation(program, "u_stagePivot"),
  screenAnchor: gl.getUniformLocation(program, "u_screenAnchor"),
  scale: gl.getUniformLocation(program, "u_scale"),
  stageRotRad: gl.getUniformLocation(program, "u_stageRotRad"),
  flipX: gl.getUniformLocation(program, "u_flipX"),
  alpha: gl.getUniformLocation(program, "u_alpha"),
  shade: gl.getUniformLocation(program, "u_shade"),
  maskOnly: gl.getUniformLocation(program, "u_stencilMaskOnly"),
  clipMaxY: gl.getUniformLocation(program, "u_rigClipMaxY"),
});

const uploadTexture = (gl: RigGl, image: TexImageSource): WebGLTexture | null => {
  const texture = gl.createTexture();
  if (texture === null) return null;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  return texture;
};

const createPart = (gl: RigGl, attributes: Attributes, source: PartSource, texture: WebGLTexture): PartGpu | null => {
  const mesh = buildGridMesh(source.bounds, source.cols, source.rows);
  const vao = gl.createVertexArray();
  const positionBuffer = gl.createBuffer();
  const uvBuffer = gl.createBuffer();
  const indexBuffer = gl.createBuffer();
  if (vao === null || positionBuffer === null || uvBuffer === null || indexBuffer === null) {
    gl.deleteVertexArray(vao);
    for (const buffer of [positionBuffer, uvBuffer, indexBuffer]) gl.deleteBuffer(buffer);
    return null;
  }
  const positions = Float32Array.from(mesh.rest);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(attributes.position);
  gl.vertexAttribPointer(attributes.position, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.uvs, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(attributes.uv);
  gl.vertexAttribPointer(attributes.uv, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, positionBuffer, uvBuffer, indexBuffer, texture, rest: mesh.rest, positions, indexCount: mesh.indices.length };
};

const sourcesOf = ({ model, frontImages, sideImages }: RigAssets): readonly PartSource[] => [
  ...model.front.parts.map((part) => ({
    key: frontKey(part.id),
    bounds: part.bounds,
    cols: part.meshCols,
    rows: part.meshRows,
    image: frontImages.get(part.image),
  })),
  ...model.side.parts.map((part) => ({
    key: sideKey(part.id),
    bounds: part.bounds,
    cols: part.meshCols,
    rows: part.meshRows,
    image: sideImages.get(part.image),
  })),
];

const releaseBuilt = (gl: RigGl, { parts, textures }: Built): void => {
  for (const part of parts.values()) {
    gl.deleteVertexArray(part.vao);
    gl.deleteBuffer(part.positionBuffer);
    gl.deleteBuffer(part.uvBuffer);
    gl.deleteBuffer(part.indexBuffer);
  }
  for (const texture of textures.values()) gl.deleteTexture(texture);
};

const buildPart = (
  gl: RigGl,
  attributes: Attributes,
  source: PartSource,
  textures: Map<TexImageSource, WebGLTexture>,
): PartGpu | null => {
  if (source.image === undefined) return null;
  const texture = textures.get(source.image) ?? uploadTexture(gl, source.image);
  if (texture === null) return null;
  textures.set(source.image, texture);
  return createPart(gl, attributes, source, texture);
};

const buildParts = (gl: RigGl, attributes: Attributes, sources: readonly PartSource[]): Built | null => {
  const textures = new Map<TexImageSource, WebGLTexture>();
  const parts = new Map<string, PartGpu>();
  for (const source of sources) {
    const part = buildPart(gl, attributes, source, textures);
    if (part === null) {
      releaseBuilt(gl, { parts, textures });
      return null;
    }
    parts.set(source.key, part);
  }
  return { parts, textures };
};

const rendererOf = (gl: RigGl, program: WebGLProgram, uniforms: Uniforms, built: Built): RigRenderer => {
  const partOf = (key: string): PartGpu => {
    const part = built.parts.get(key);
    if (part === undefined) throw new Error(`リグに無いパーツ: ${key}`);
    return part;
  };

  const drawMesh = (part: PartGpu, alpha: number, shade: number, maskOnly: boolean, clipMaxY: number): void => {
    gl.bindVertexArray(part.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, part.positionBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, part.positions);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, part.texture);
    gl.uniform1f(uniforms.alpha, alpha);
    gl.uniform1f(uniforms.shade, shade);
    gl.uniform1f(uniforms.maskOnly, maskOnly ? 1 : 0);
    gl.uniform1f(uniforms.clipMaxY, clipMaxY);
    gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_SHORT, 0);
  };

  const drawItem = (item: DrawItem): void => {
    const part = partOf(item.partKey);
    const clipMaxY = item.clipMaxY ?? NO_CLIP_MAX_Y;
    if (item.clipKey === null) {
      gl.disable(gl.STENCIL_TEST);
      drawMesh(part, item.alpha, item.shade, false, clipMaxY);
      return;
    }
    gl.enable(gl.STENCIL_TEST);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.colorMask(false, false, false, false);
    gl.stencilFunc(gl.ALWAYS, STENCIL_REF, STENCIL_MASK);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    drawMesh(partOf(item.clipKey), 1, 1, true, clipMaxY);
    gl.colorMask(true, true, true, true);
    gl.stencilFunc(gl.EQUAL, STENCIL_REF, STENCIL_MASK);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    drawMesh(part, item.alpha, item.shade, false, clipMaxY);
    gl.disable(gl.STENCIL_TEST);
  };

  return {
    draw: (list, transform, viewport) => {
      gl.clearColor(0, 0, 0, 0);
      gl.clearStencil(0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(program);
      gl.uniform2f(uniforms.viewportSize, viewport.width, viewport.height);
      gl.uniform2f(uniforms.stagePivot, transform.pivot[0], transform.pivot[1]);
      gl.uniform2f(uniforms.screenAnchor, transform.anchor[0], transform.anchor[1]);
      gl.uniform1f(uniforms.scale, transform.scale);
      gl.uniform1f(uniforms.stageRotRad, transform.rotationRad);
      gl.uniform1f(uniforms.flipX, transform.flipX);
      for (const item of list.filter(({ alpha }) => alpha > 0)) drawItem(item);
    },
    positionsOf: (partKey) => partOf(partKey).positions,
    restOf: (partKey) => partOf(partKey).rest,
    dispose: () => {
      releaseBuilt(gl, built);
      gl.deleteProgram(program);
    },
  };
};

export const createRigRenderer = (gl: RigGl, assets: RigAssets): Result<RigRenderer, "render-backend-unsupported"> => {
  const program = linkProgram(gl);
  if (program === null) return FAILED;
  const attributes = { position: gl.getAttribLocation(program, "a_pos"), uv: gl.getAttribLocation(program, "a_uv") };
  const built = buildParts(gl, attributes, sourcesOf(assets));
  if (built === null) {
    gl.deleteProgram(program);
    return FAILED;
  }
  return { ok: true, value: rendererOf(gl, program, uniformsOf(gl, program), built) };
};
