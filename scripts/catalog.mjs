import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
function contentTypes(nodes) {
  return nodes.flatMap(node => {
    if (node.type === 'folder') return contentTypes(node.children ?? [])
    if (!['page', 'database', 'tasklist'].includes(node.type)) throw Error('Invalid node type: ' + node.type)
    return [node.type]
  })
}
const resources = []
for (const id of (await readdir(path.join(root, 'templates'))).sort()) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw Error('Invalid template id: ' + id)
  const versions = await readdir(path.join(root, 'templates', id))
  for (const version of versions) {
    if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw Error('Invalid version: ' + version)
  }
  versions.sort((a,b) => b.localeCompare(a, 'en', { numeric: true }))
  const version = versions[0]
  const bytes = await readFile(path.join(root, 'templates', id, version, 'resource.json'))
  const { kind, name, description, purpose, tags, template, ...identity } = JSON.parse(bytes)
  if (kind !== 'template' || identity.id !== id || identity.version !== version ||
      !name || !description || !['work','life','study'].includes(purpose) ||
      !Array.isArray(tags) || !template?.nodes?.length) throw Error('Invalid package: ' + id)
  const contains = [...new Set(contentTypes(template.nodes))].sort()
  resources.push({ kind, id, version, name, description, purpose, tags, contains, sha256: createHash('sha256').update(bytes).digest('hex') })
}
const catalog = JSON.stringify({ resources }, null, 2) + '\n'
const filename = path.join(root, 'catalog.json')
if (process.argv.includes('--check')) {
  if (catalog !== await readFile(filename, 'utf8')) throw Error('Rebuild catalog.json')
} else await writeFile(filename, catalog)
