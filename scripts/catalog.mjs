import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const kinds = ['template', 'kit', 'agent', 'skill']
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const resources = []
const publications = new Map()

function contentTypes(nodes) {
  return nodes.flatMap(node => {
    if (!node.name) throw Error('Missing template node name')
    if (node.type === 'folder') return contentTypes(node.children ?? [])
    if (!['page', 'database', 'tasklist'].includes(node.type)) throw Error('Invalid node type: ' + node.type)
    return [node.type]
  })
}
function key(ref) { return ref.kind + '/' + ref.id + '@' + ref.version }
for (const kind of kinds) {
  const folder = path.join(root, kind + 's')
  for (const id of (await readdir(folder)).sort()) {
    if (!idPattern.test(id)) throw Error('Invalid resource ID: ' + id)
    const versions = (await readdir(path.join(folder, id))).sort((a,b) => b.localeCompare(a, 'en', { numeric: true }))
    for (const version of versions) {
      if (!versionPattern.test(version)) throw Error('Invalid version: ' + version)
      const bytes = await readFile(path.join(folder, id, version, 'resource.json'))
      const resource = JSON.parse(bytes)
      const { name, description, purpose, tags } = resource
      if (resource.kind !== kind || resource.id !== id || resource.version !== version || !name || !description ||
          !['work','life','study'].includes(purpose) || !Array.isArray(tags) || tags.some(t => typeof t !== 'string')) {
        throw Error('Invalid package: ' + key({kind,id,version}))
      }
      const data = resource[kind]
      const entry = {kind, id, version, name, description, purpose, tags, sha256: createHash('sha256').update(bytes).digest('hex')}
      if (kind === 'template') {
        if (!data?.nodes?.length) throw Error('Empty template: ' + id)
        entry.contains = [...new Set(contentTypes(data.nodes))].sort()
      } else if (kind === 'kit') {
        if (!data?.guide || !data.members?.length || !data.members.some(ref => key(ref) === key(data.entry))) throw Error('Invalid kit: ' + id)
      } else if (!data?.instructions || !data.example?.input || !data.example?.output) throw Error('Incomplete guide: ' + id)
      publications.set(key(resource), resource)
      if (version === versions[0]) resources.push(entry)
    }
  }
}
for (const resource of publications.values()) {
  const refs = resource.kit?.members ?? resource.agent?.skills ?? []
  for (const ref of refs) {
    if (!publications.has(key(ref)) || ref.kind === 'kit' || (resource.agent && ref.kind !== 'skill')) {
      throw Error('Invalid reference in ' + key(resource) + ': ' + key(ref))
    }
  }
}
const catalog = JSON.stringify({ resources }, null, 2) + '\n'
const filename = path.join(root, 'catalog.json')
if (process.argv.includes('--check')) {
  if (catalog !== await readFile(filename, 'utf8')) throw Error('Rebuild catalog.json')
} else await writeFile(filename, catalog)
