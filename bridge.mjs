import {readFileSync} from 'node:fs'
import {solve} from './solver.mjs'
const jobs=JSON.parse(readFileSync(0,'utf8'))
console.log(JSON.stringify(jobs.map(j=>solve(j))))
