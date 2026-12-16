import { readFileSync } from 'node:fs';
import { compareChoices } from '../src/services/comparison.js';

const scenarios = JSON.parse(readFileSync(process.argv[2], 'utf8'));
console.log(JSON.stringify(compareChoices(scenarios), null, 2));
