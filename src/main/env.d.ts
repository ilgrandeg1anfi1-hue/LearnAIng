/// <reference types="electron-vite/node" />

// Text of a file, bundled into main (Chart.js for the mini-apps).
declare module '*?raw' {
  const text: string
  export default text
}
