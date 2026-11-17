// Copies the static web build (this folder) into ./www for Capacitor, excluding server-only files.
import { cpSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
const skip = new Set(['node_modules', 'www', 'android', 'api', 'scripts', 'package.json', 'capacitor.config.json', 'eas.json', 'app.json', 'vercel.json', 'schema.sql', 'README.md', '.env', '.env.example', '.env.template']);
rmSync('www', { recursive: true, force: true }); mkdirSync('www');
for (const f of readdirSync('.')) if (!skip.has(f) && !f.startsWith('.')) cpSync(f, 'www/' + f, { recursive: true });
console.log('www ready');
