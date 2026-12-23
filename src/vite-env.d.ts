/// <reference types="vite/client" />

declare module '*.vert?raw' {
  const src: string;
  export default src;
}

declare module '*.frag?raw' {
  const src: string;
  export default src;
}

declare const __APP_BUILD_VERSION__: string;
