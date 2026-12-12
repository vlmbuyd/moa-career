export default {
  base: './',
  build: {
    sourcemap: false,
    commonjsOptions: { include: [/node_modules/, /electron\/(?:decisions|markdown)\.cjs$/] },
  },
}
