import type { RigGl } from "../../src/renderer/rig/gl";
import type { StageCanvas, StageEvent } from "../../src/renderer/rig/stage";

const GL = {
  VERTEX_SHADER: 35633,
  FRAGMENT_SHADER: 35632,
  COMPILE_STATUS: 35713,
  LINK_STATUS: 35714,
  TEXTURE_2D: 3553,
  TEXTURE0: 33984,
  UNPACK_PREMULTIPLY_ALPHA_WEBGL: 37441,
  TEXTURE_WRAP_S: 10242,
  TEXTURE_WRAP_T: 10243,
  CLAMP_TO_EDGE: 33071,
  TEXTURE_MIN_FILTER: 10241,
  TEXTURE_MAG_FILTER: 10240,
  LINEAR_MIPMAP_LINEAR: 9987,
  LINEAR: 9729,
  RGBA: 6408,
  UNSIGNED_BYTE: 5121,
  UNSIGNED_SHORT: 5123,
  FLOAT: 5126,
  ARRAY_BUFFER: 34962,
  ELEMENT_ARRAY_BUFFER: 34963,
  DYNAMIC_DRAW: 35048,
  STATIC_DRAW: 35044,
  TRIANGLES: 4,
  COLOR_BUFFER_BIT: 16384,
  STENCIL_BUFFER_BIT: 1024,
  BLEND: 3042,
  STENCIL_TEST: 2960,
  ONE: 1,
  ONE_MINUS_SRC_ALPHA: 771,
  ALWAYS: 519,
  EQUAL: 514,
  KEEP: 7680,
  REPLACE: 7681,
} as const;

const STENCIL_FUNC_NAMES: ReadonlyMap<number, string> = new Map([
  [GL.ALWAYS, "ALWAYS"],
  [GL.EQUAL, "EQUAL"],
]);

const TEXTURE_SOURCE_ARG_INDEX = 5;

export type FakeDraw = {
  readonly texture: TexImageSource | null;
  readonly textureSerial: number | null;
  readonly programSerial: number | null;
  readonly colorWrite: boolean;
  readonly stencilTest: boolean;
  readonly stencilFunc: string | null;
  readonly uniforms: Readonly<Record<string, readonly number[]>>;
};

const SHADER_TYPES = { vertex: GL.VERTEX_SHADER, fragment: GL.FRAGMENT_SHADER } as const;

export type ShaderKind = keyof typeof SHADER_TYPES;

export type LiveResources = {
  readonly textures: number;
  readonly buffers: number;
  readonly vaos: number;
  readonly programs: number;
  readonly shaders: number;
};

export type FakeGl = {
  readonly gl: RigGl;
  readonly draws: readonly FakeDraw[];
  readonly drawCalls: number;
  readonly programsCreated: number;
  readonly texturesCreated: number;
  readonly resourcesCreated: number;
  readonly clears: number;
  live(): LiveResources;
  failTextureAt(n: number): void;
  failBufferAt(n: number): void;
  failShaderCompile(kind: ShaderKind): void;
  failProgramLink(): void;
};

type Handle = { readonly kind: string };

const handle = (kind: string): Handle => ({ kind });

const uniformLocation = (): WebGLUniformLocation => ({});

const programHandle = (): WebGLProgram => ({});

export const createFakeGl = (): FakeGl => {
  const draws: FakeDraw[] = [];
  const programs = { current: 0 };
  const textures = { current: 0 };
  const buffers = { current: 0 };
  const vaos = { current: 0 };
  const textureCalls = { current: 0 };
  const bufferCalls = { current: 0 };
  const failingTextureCall = { current: Number.NaN };
  const failingBufferCall = { current: Number.NaN };
  const liveTextures = new Set<WebGLTexture>();
  const liveBuffers = new Set<WebGLBuffer>();
  const liveVaos = new Set<WebGLVertexArrayObject>();
  const livePrograms = new Set<WebGLProgram>();
  const liveShaders = new Set<WebGLShader>();
  const shaderTypes = new Map<WebGLShader, number>();
  const failingShaderType: { current: number | null } = { current: null };
  const linkFails = { current: false };
  const clears = { current: 0 };
  const programSerials = new Map<WebGLProgram, number>();
  const textureSerials = new Map<WebGLTexture, number>();
  const usedProgram: { current: WebGLProgram | null } = { current: null };
  const sources = new Map<WebGLTexture, TexImageSource>();
  const uniformNames = new Map<WebGLUniformLocation, string>();
  const uniforms = new Map<string, readonly number[]>();
  const boundTexture: { current: WebGLTexture | null } = { current: null };
  const colorWrite = { current: true };
  const stencilTest = { current: false };
  const stencilFunc: { current: string | null } = { current: null };

  const setUniform = (location: WebGLUniformLocation | null, values: readonly number[]): void => {
    const name = location === null ? undefined : uniformNames.get(location);
    if (name !== undefined) uniforms.set(name, values);
  };

  const gl: RigGl = {
    ...GL,
    createShader: (type) => {
      const shader = handle("shader");
      shaderTypes.set(shader, type);
      liveShaders.add(shader);
      return shader;
    },
    shaderSource: () => undefined,
    compileShader: () => undefined,
    getShaderParameter: (shader, parameter) =>
      parameter !== GL.COMPILE_STATUS || shaderTypes.get(shader) !== failingShaderType.current,
    deleteShader: (shader) => {
      if (shader !== null) liveShaders.delete(shader);
    },
    createProgram: () => {
      programs.current += 1;
      const program = programHandle();
      programSerials.set(program, programs.current);
      livePrograms.add(program);
      return program;
    },
    attachShader: () => undefined,
    linkProgram: () => undefined,
    getProgramParameter: (_program, parameter) => parameter !== GL.LINK_STATUS || !linkFails.current,
    deleteProgram: (program) => {
      if (program !== null) livePrograms.delete(program);
    },
    useProgram: (program) => {
      usedProgram.current = program;
    },
    getAttribLocation: (_program, name) => (name === "a_pos" ? 0 : 1),
    getUniformLocation: (_program, name) => {
      const location = uniformLocation();
      uniformNames.set(location, name);
      return location;
    },
    uniform1f: (location, x) => setUniform(location, [x]),
    uniform2f: (location, x, y) => setUniform(location, [x, y]),
    createTexture: () => {
      textureCalls.current += 1;
      if (textureCalls.current === failingTextureCall.current) return null;
      textures.current += 1;
      const texture = handle("texture");
      textureSerials.set(texture, textures.current);
      liveTextures.add(texture);
      return texture;
    },
    deleteTexture: (texture) => {
      if (texture !== null) liveTextures.delete(texture);
    },
    activeTexture: () => undefined,
    bindTexture: (_target, texture) => {
      boundTexture.current = texture;
    },
    pixelStorei: () => undefined,
    texParameteri: () => undefined,
    texImage2D: (...args: readonly (number | TexImageSource | ArrayBufferView | null)[]) => {
      const source = args[TEXTURE_SOURCE_ARG_INDEX];
      const isImage = typeof source === "object" && source !== null && !ArrayBuffer.isView(source);
      if (boundTexture.current !== null && isImage) sources.set(boundTexture.current, source);
    },
    generateMipmap: () => undefined,
    createBuffer: () => {
      bufferCalls.current += 1;
      if (bufferCalls.current === failingBufferCall.current) return null;
      buffers.current += 1;
      const buffer = handle("buffer");
      liveBuffers.add(buffer);
      return buffer;
    },
    deleteBuffer: (buffer) => {
      if (buffer !== null) liveBuffers.delete(buffer);
    },
    bindBuffer: () => undefined,
    bufferData: () => undefined,
    bufferSubData: () => undefined,
    createVertexArray: () => {
      vaos.current += 1;
      const vao = handle("vertexArray");
      liveVaos.add(vao);
      return vao;
    },
    deleteVertexArray: (vao) => {
      if (vao !== null) liveVaos.delete(vao);
    },
    bindVertexArray: () => undefined,
    enableVertexAttribArray: () => undefined,
    vertexAttribPointer: () => undefined,
    drawElements: () => {
      draws.push({
        texture: boundTexture.current === null ? null : (sources.get(boundTexture.current) ?? null),
        textureSerial: boundTexture.current === null ? null : (textureSerials.get(boundTexture.current) ?? null),
        programSerial: usedProgram.current === null ? null : (programSerials.get(usedProgram.current) ?? null),
        colorWrite: colorWrite.current,
        stencilTest: stencilTest.current,
        stencilFunc: stencilFunc.current,
        uniforms: Object.fromEntries(uniforms),
      });
    },
    viewport: () => undefined,
    clearColor: () => undefined,
    clearStencil: () => undefined,
    clear: () => {
      clears.current += 1;
    },
    enable: (capability) => {
      if (capability === GL.STENCIL_TEST) stencilTest.current = true;
    },
    disable: (capability) => {
      if (capability === GL.STENCIL_TEST) stencilTest.current = false;
    },
    blendFunc: () => undefined,
    colorMask: (red, green, blue, alpha) => {
      colorWrite.current = red || green || blue || alpha;
    },
    stencilFunc: (func) => {
      stencilFunc.current = STENCIL_FUNC_NAMES.get(func) ?? String(func);
    },
    stencilOp: () => undefined,
  };

  return {
    gl,
    draws,
    get drawCalls() {
      return draws.length;
    },
    get programsCreated() {
      return programs.current;
    },
    get texturesCreated() {
      return textures.current;
    },
    get resourcesCreated() {
      return programs.current + textures.current + buffers.current + vaos.current;
    },
    get clears() {
      return clears.current;
    },
    live: () => ({
      textures: liveTextures.size,
      buffers: liveBuffers.size,
      vaos: liveVaos.size,
      programs: livePrograms.size,
      shaders: liveShaders.size,
    }),
    failTextureAt: (n) => {
      failingTextureCall.current = textureCalls.current + n;
    },
    failBufferAt: (n) => {
      failingBufferCall.current = bufferCalls.current + n;
    },
    failShaderCompile: (kind) => {
      failingShaderType.current = SHADER_TYPES[kind];
    },
    failProgramLink: () => {
      linkFails.current = true;
    },
  };
};

type CssSize = { readonly width: number; readonly height: number };

export type FakeCanvas = StageCanvas & {
  getAttribute(name: string): string | null;
  dispatch(type: string): { readonly defaultPrevented: boolean };
  resizeTo(width: number, height: number): void;
};

export const createFakeCanvas = (initialCssSize: CssSize): FakeCanvas => {
  const attributes = new Map<string, string>();
  const listeners = new Map<string, readonly ((event: StageEvent) => void)[]>();
  const cssSize: { current: CssSize } = { current: initialCssSize };
  const sizeOf = (name: string, fallback: number): number => Number(attributes.get(name) ?? fallback);
  return {
    get clientWidth() {
      return cssSize.current.width;
    },
    get clientHeight() {
      return cssSize.current.height;
    },
    resizeTo: (width, height) => {
      cssSize.current = { width, height };
    },
    get width() {
      return sizeOf("width", 300);
    },
    get height() {
      return sizeOf("height", 150);
    },
    setAttribute: (name, value) => {
      attributes.set(name, value);
    },
    getAttribute: (name) => attributes.get(name) ?? null,
    addEventListener: (type, listener) => {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    dispatch: (type) => {
      const prevented = { current: false };
      const event: StageEvent = {
        preventDefault: () => {
          prevented.current = true;
        },
      };
      for (const listener of listeners.get(type) ?? []) listener(event);
      return { defaultPrevented: prevented.current };
    },
  };
};
