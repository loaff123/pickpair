import {csvLimit,parse,history,windowData,serialize} from './format.mjs'
import {analyze,outputs} from './analyze.mjs'

const decoder=new TextDecoder('utf-8',{fatal:true})
let months,pair,latest
async function input(req){
  if(req.source==='file'){
    if(!req.file||req.file.size>csvLimit) throw Error('CSV limit / 文件上限 4,016,400 B')
    return parse(decoder.decode(await req.file.arrayBuffer()))
  }
  if(req.source==='pair'){
    if(!pair){
      const r=await fetch('./examples/pair.csv')
      if(!r.ok) throw Error('Demo CSV · '+r.status)
      pair=parse(await r.text())
    }
    return pair
  }
  if(!months){
    const r=await fetch('./examples/months.csv.gz')
    if(!r.ok) throw Error('Retail data · '+r.status)
    const bytes=new Uint8Array(await r.arrayBuffer())
    let raw=bytes
    if(bytes[0]===31&&bytes[1]===139){
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
      raw=await new Response(stream).arrayBuffer()
    }
    months=history(decoder.decode(raw))
  }
  return windowData(months,req.month,req.slots,req.multi)
}

let sequence=0
self.onmessage=async({data:req})=>{
  const {id,key}=req
  try{
    if(key){
      if(latest?.id!==id) return
      const {job,r}=latest
      const body=key==='input.csv'?serialize(job):outputs(job,r)[key]
      if(body) postMessage({id,key,body})
      return
    }
    sequence=id
    latest=null
    const data=await input(req)
    if(sequence!==id) return
    const locked=req.locked??data.locked
    const job={...data,locked,moves:req.moves,maxLost:req.maxLost}
    const r=analyze(job)
    latest={id,job,r}
    postMessage({id,r})
  }catch(e){postMessage({id,error:e.message})}
}
