#!/usr/bin/env node
// Merge a JSON object read from stdin into one manifest section: node manifest_set.mjs <section>
import fs from 'node:fs';
import { updateManifest } from './manifest.mjs';
const section = process.argv[2];
const obj = JSON.parse(fs.readFileSync(0, 'utf8'));
updateManifest((m) => { m[section] = { ...(m[section] ?? {}), ...obj }; });
