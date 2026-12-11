import { execFileSync } from 'node:child_process';

const command = process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : 'npm';
const args = process.platform === 'win32' ? ['/d', '/s', '/c', 'npm.cmd pack --dry-run --json --ignore-scripts'] : ['pack', '--dry-run', '--json', '--ignore-scripts'];
const result = JSON.parse(execFileSync(command, args, { encoding: 'utf8' }))[0];
const files = new Set(result.files.map(({ path }) => path.replaceAll('\\', '/')));
for (const required of ['src/digital-twin-module.js', 'assets/models/excavator/manifest.json', 'assets/models/excavator/parts/turret_body.stl']) {
  if (!files.has(required)) throw new Error(`Falta en el paquete: ${required}`);
}
for (const path of files) {
  if (/\.mp3$/i.test(path) || /\.env($|\.)|\.pem$|\.key$/i.test(path)) throw new Error(`Archivo privado incluido: ${path}`);
}
console.log(`OK: ${files.size} archivos del Twin incluidos; MP3 privado excluido.`);
