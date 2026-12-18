import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '../db.json');
const db = { users: [], orders: [] };
try { Object.assign(db, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch {}
export const save = () => fs.writeFileSync(file, JSON.stringify(db, null, 2));
export default db; // Swap for Postgres/MongoDB in production.
