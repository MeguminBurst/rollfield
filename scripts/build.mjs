import { build } from 'esbuild'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
for (const dir of ['dist', 'docs']) mkdirSync(dir, { recursive: true })
const read = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const js = (
  await build({
    entryPoints: ['src/app.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    minify: true,
    charset: 'utf8',
    target: 'es2022',
    define: {
      A: read('examples/before.json'),
      B: read('examples/after.json'),
      SAMPLE: JSON.stringify(read('examples/users.csv')),
    },
  })
).outputFiles[0].text
const html = read('src/index.html')
  .replace('<!--css-->', () => '<style>' + read('src/styles.css') + '</style>')
  .replace('<!--app-->', () => '<script>' + js.replace(/<\/script/gi, '<\\/script') + '</script>')
writeFileSync('dist/Rollfield.html', html)
await build({
  entryPoints: ['src/cli.ts'],
  outfile: 'dist/rollfield.mjs',
  platform: 'node',
  format: 'esm',
  charset: 'utf8',
  bundle: true,
})
