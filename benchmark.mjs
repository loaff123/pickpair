import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {history,windowData} from './format.mjs'
import {analyze,frequency,sequential} from './analyze.mjs'
import {solve} from './solver.mjs'

function backtest(upper=false){
  const months=history(gunzipSync(readFileSync('examples/months.csv.gz')).toString('utf8'))
  if(upper) for(const cohort of months.values()) for(const r of cohort)
    r.items=[...new Set(r.items.map(x=>x.toUpperCase()))].sort()
  const rows=[]
  for(const multi of [false,true]) for(const slots of [48,128,256]) for(let i=1;i<=10;i++){
    const job={...windowData(months,i,slots,multi),moves:2,maxLost:2}
    const {policies:p}=analyze(job)
    const result={multi,slots,month:i,total:p.stay.total,laterTotal:p.stay.future.total}
    for(const [key,a] of Object.entries(p)){
      assert.ok(a.after<=p.optimal.after&&a.nextLines<=p.frequency.nextLines)
      result[key]=[a.after,a.future.after,a.lost,a.future.lost,a.add,a.remove]
    }
    rows.push(result)
  }
  const counts={}
  for(const workload of ['all','multi','both']){
    const set=rows.filter(r=>workload==='both'||r.multi===(workload==='multi'))
    const stats=counts[workload]={}
    for(const key of ['stay','frequency','sequential']){
      const deltas=i=>set.map(r=>r.optimal[i]-r[key][i])
      const score=diff=>({win:diff.filter(x=>x>0).length,tie:diff.filter(x=>!x).length,
        loss:diff.filter(x=>x<0).length,min:Math.min(...diff),max:Math.max(...diff)})
      stats[key]={fit:score(deltas(0)),later:score(deltas(1))}
    }
  }
  return {counts,fields:['fit','later','lostFit','lostLater','add','remove'],rows}
}
function stress(){
  const seed=4391781
  let state=seed
  const rand=n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return Math.floor(state*n/4294967296)}
  const rack=Array.from({length:256},(_,i)=>'S'+i)
  const orders=[]
  for(let i=0;i<20000;i++){
    const items=new Set()
    const k=1+rand(6)
    for(let j=0;j<k;j++) items.add(rack[rand(256)])
    if(i>=1000) items.add('X'+(i%1400))
    if(i>=14000) items.add('X'+rand(1400))
    orders.push({items:[...items],count:1})
  }
  const job={rack,locked:[],orders,moves:2,maxLost:30}
  const methods={exact:solve,frequency,sequential},trials={exact:[],frequency:[],sequential:[]}
  const scores={}
  for(let i=0;i<5;i++) for(let j=0;j<3;j++){
    const key=Object.keys(methods)[(i+j)%3]
    const start=performance.now(),p=methods[key](job)
    trials[key].push(+(performance.now()-start).toFixed(3))
    scores[key]=p.after
  }
  const peakKiB=process.resourceUsage().maxRSS
  const medianMs=Object.fromEntries(Object.entries(trials).map(([k,v])=>[k,v.toSorted((a,b)=>a-b)[2]]))
  const report={seed,node:process.version,arch:process.arch,platform:process.platform,
    slots:rack.length,orders:orders.length,extras:1400,scores,trials,medianMs,peakKiB}
  console.log(JSON.stringify(report,null,2))
  assert.ok(medianMs.exact<2000&&peakKiB<262144)
}
if(process.argv[2]==='--stress') stress()
else if(process.argv[2]==='--case'){
  const original=backtest().rows, folded=backtest(true).rows
  const differences=original.flatMap(({multi,slots,month,optimal},i)=>{
    const other=folded[i].optimal
    if(JSON.stringify(optimal)===JSON.stringify(other)) return []
    return [{multi,slots,month,optimal,other}]
  })
  const changed=(a,b)=>JSON.stringify(a)!==JSON.stringify(b)
  console.log(JSON.stringify({
    actions:differences.filter(r=>changed(r.optimal.slice(4),r.other.slice(4))).length,
    plan:differences.filter(r=>r.optimal[0]!==r.other[0]).length,
    later:differences.filter(r=>r.optimal[1]!==r.other[1]).length,differences
  },null,2))
}else console.log(JSON.stringify(backtest(),null,2))
