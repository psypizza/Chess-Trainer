// Usage: node tools/build-openings.mjs <folder with a.tsv..e.tsv from lichess-org/chess-openings (CC0)>
import {readFileSync,writeFileSync} from 'node:fs';
import {Chess} from '../lib/chess.js';
const dir=process.argv[2],out={};
for(const l of 'abcde')for(const row of readFileSync(`${dir}/${l}.tsv`,'utf8').trim().split('\n').slice(1)){
  const [eco,name,pgn]=row.split('\t'),c=new Chess();c.loadPgn(pgn);
  out[c.fen().split(' ').slice(0,3).join(' ')]=eco+' '+name;
}
writeFileSync(new URL('../data/openings.json',import.meta.url),'{\n'+Object.entries(out).map(([k,v])=>JSON.stringify(k)+':'+JSON.stringify(v)).join(',\n')+'\n}');
console.log(Object.keys(out).length,'openings');
