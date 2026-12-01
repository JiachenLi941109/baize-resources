import { createHash } from 'node:crypto'
import { access, readdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const kinds = ['template', 'kit', 'agent', 'skill']
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const resources = []
const publications = new Map()
const iconColors = new Set(['gray', 'brown', 'orange', 'red', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'])

async function validateIcon(resource, directory) {
  const { icon, iconColor } = resource
  if (iconColor !== undefined && !iconColors.has(iconColor)) throw Error('Unknown icon color: ' + key(resource))
  if (icon === undefined) return
  if (typeof icon !== 'string' || icon.length > 160) throw Error('Invalid icon: ' + key(resource))
  if (/^asset:assets\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.(?:png|jpe?g|webp)$/.test(icon)) {
    await access(path.join(directory, icon.slice('asset:'.length)))
    return
  }
  const emoji = /^(?:[0-9#*]\uFE0F?\u20E3)+$/u.test(icon) || /^(?:\p{Regional_Indicator}){2}$/u.test(icon)
    || (/\p{Extended_Pictographic}/u.test(icon) && !/[a-zA-Z0-9_-]/.test(icon))
  if (!(icon.length <= 64 && emoji) && !/^hugeicons:[a-z0-9][a-z0-9-]*$/.test(icon)) throw Error('Invalid icon: ' + key(resource))
}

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
      await validateIcon(resource, path.join(folder, id, version))
      if (kind === 'skill' && data.references !== undefined) {
        const seen = new Set()
        for (const ref of data.references) {
          if (!/^references\/(?:[\p{L}\p{N}_-]+\/)*[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\.(md|txt)$/u.test(ref.path) || seen.has(ref.path)) {
            throw Error('Invalid skill reference path: ' + ref.path)
          }
          seen.add(ref.path)
          const bytes = await readFile(path.join(folder, id, version, ref.path))
          if (createHash('sha256').update(bytes).digest('hex') !== ref.sha256) throw Error('Reference checksum mismatch: ' + ref.path)
        }
      }
      const entry = {kind, id, version, name, description, purpose, tags, icon: resource.icon, iconColor: resource.iconColor,
        sha256: createHash('sha256').update(bytes).digest('hex')}
      if (kind === 'template') {
        if (!data?.nodes?.length) throw Error('Empty template: ' + id)
        entry.contains = [...new Set(contentTypes(data.nodes))].sort()
      } else if (kind === 'kit') {
        if (version === versions[0] && name.trimEnd().endsWith('套件')) throw Error('Omit the 套件 suffix from the kit name: ' + id)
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
