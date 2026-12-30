import fs from 'node:fs'
const read = (name: string) => fs.readFileSync(`${process.cwd()}/${name}`, 'utf8')
/** The number and name this source carries. */
export const version = read('../core/tandemd/Cargo.toml').match(/^version *= *"([^"]+)"/m)![1]
const minor = version.split('.').slice(0, 2).join('.')
export const name = read('../docs/VERSIONS.md').match(new RegExp(`^\\| \\**${minor.replace('.', '\\.')}\\** \\| \\**([\\w ]+?)\\** \\|`, 'm'))?.[1] ?? ''
type Release = { tag: string; url: string; files: { name: string; url: string }[] }
/** What can be downloaded, if anything. The Website workflow asks GitHub and leaves the answer in release.json. */
export const release: Release | null = fs.existsSync('release.json') ? JSON.parse(read('release.json')) : null
/** The README's own commands for Ubuntu, up to the phone app. GitHub runs these on a clean machine. */
export const ubuntu = [...read('../README.md').split('## Install')[1].split('## The code')[0].matchAll(/^```sh\n(.*?)^```/gms)]
  .map((m) => m[1].trim())
  .filter((s) => !s.includes('gradlew'))
  .join('\n')
export const file = (ending: string) => release?.files.find((f) => f.name.endsWith(ending))?.url
