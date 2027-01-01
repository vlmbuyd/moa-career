'use strict'
// Keep the standalone MCP server outside app.asar without removing the same
// modules from Electron's runtime. electron-builder excludes extraResource inputs.
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const target = path.join(root, '.build', 'mcp')
fs.mkdirSync(target, { recursive: true })
for (const name of ['mcp.cjs', 'decisions.cjs', 'mcp-files.cjs'])
  fs.copyFileSync(path.join(root, 'electron', name), path.join(target, name))
