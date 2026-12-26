import {readFileSync,statSync,mkdirSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {join} from 'node:path'
import {csvLimit,history,windowData,parse,serialize} from './format.mjs'
import {analyze,outputs} from './analyze.mjs'

function read(file,limit=csvLimit){
  const st=statSync(file)
  if(!st.isFile()||st.size>limit) throw Error('Invalid file or size')
  return readFileSync(file)
}
function main([action,...args]){
  const usage='demo [NEW_DIR] | plan CSV MOVES MAX_LOST [NEW_DIR] | check CSV MOVES MAX_LOST DIR'
  if(!['demo','plan','check'].includes(action)) throw Error(usage)
  const demo=action==='demo',check=action==='check'
  let data,moves=2,maxLost=2
  if(demo){
    const raw=gunzipSync(read(new URL('./examples/months.csv.gz',import.meta.url)),{maxOutputLength:4000000})
    data=windowData(history(raw.toString('utf8')),10,128)
  }else{
    const [file,a,b]=args.splice(0,3)
    if(!file||!/^\d+$/.test(a)||!/^\d+$/.test(b)) throw Error(usage)
    data=parse(new TextDecoder('utf-8',{fatal:true}).decode(read(file)))
    moves=Number(a);maxLost=Number(b)
  }
  const out=args.shift()
  if(args.length||check&&!out) throw Error(usage)
  const job={...data,moves,maxLost},report=analyze(job)
  if(out){
    const files={'input.csv':serialize(job),...outputs(job,report)}
    if(!check) mkdirSync(out)
    for(const [name,body] of Object.entries(files)){
      const path=join(out,name)
      if(check){
        if(!read(path,32000000).equals(Buffer.from(body))) throw Error('Mismatch '+name)
      }else writeFileSync(path,body,{flag:'wx'})
    }
  }
  const summary={}
  for(const [k,p] of Object.entries(report.policies)){
    const {changes,future,...stats}=p
    if(future){
      const {changes,...rest}=future
      stats.later=rest
    }
    summary[k]=stats
  }
  console.log(JSON.stringify({...(check?{verified:true}:{}),slots:job.rack.length,moves,maxLost,...summary},null,2))
}
try{main(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=2}
