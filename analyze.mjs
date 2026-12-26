import {solve,validate,validateScenario,compare,feasibleRemovals,sequential} from './solver.mjs'
import {frequencies,rank,serialize} from './format.mjs'

export function replace(rack,plan){
  return rack.filter(x=>!plan.remove.includes(x)).concat(plan.add).sort()
}

// Recount directly from the two rack sets. No optimization indexes here.
export function replay(rack,orders,plan,detail=false){
  const current=new Set(rack),next=new Set(replace(rack,plan))
  let before=0,after=0,gained=0,lost=0,total=0,lines=0,nextLines=0,allLines=0
  const changes=[]
  for(const [i,r] of orders.entries()){
    let old=0,now=0
    for(const x of r.items){
      old+=Number(current.has(x))
      now+=Number(next.has(x))
    }
    const a=old===r.items.length,b=now===r.items.length
    total+=r.count
    lines+=old*r.count
    nextLines+=now*r.count
    allLines+=r.items.length*r.count
    if(a) before+=r.count
    if(b) after+=r.count
    if(a!==b){
      if(a) lost+=r.count
      else gained+=r.count
      if(detail) changes.push({row:i+1,status:a?'lost':'gained',count:r.count,items:r.items})
    }
  }
  return {total,before,after,gained,lost,lines,nextLines,allLines,...(detail?{changes}:{})}
}

export function verify(job,p){
  validate(job)
  const all=new Set(job.orders.flatMap(r=>r.items))
  if(![p.add,p.remove].every(a=>Array.isArray(a)&&Array.from(a).every(x=>typeof x==="string")&&new Set(a).size===a.length)||
    p.add.length!==p.remove.length||p.add.length>job.moves||
    p.add.some(x=>!all.has(x)||job.rack.includes(x))||
    p.remove.some(x=>!job.rack.includes(x)||job.locked.includes(x))) throw Error('Invalid moves')
  const actual=replay(job.rack,job.orders,p,true)
  if(actual.lost>job.maxLost||['before','after','gained','lost'].some(k=>p[k]!==actual[k])) throw Error('Audit mismatch')
  return actual
}

function stay(job){
  const p={add:[],remove:[]}
  return {...p,...replay(job.rack,job.orders,p)}
}
export function frequency(job){
  const counts=frequencies(job.orders)
  const add=rank(counts).filter(x=>!job.rack.includes(x))
  const [one,two]=feasibleRemovals(job)
  let best=stay(job),increase=0
  for(const [i,list] of [one,two].entries()){
    if(add.length<i+1) continue
    const extras=add.slice(0,i+1).sort()
    const gain=extras.reduce((s,x)=>s+counts.get(x),0)
    for(const {remove} of list){
      const net=gain-remove.reduce((s,x)=>s+(counts.get(x)??0),0)
      if(net>increase){
        increase=net
        best={add:extras,remove}
      }
    }
  }
  return {...best,...replay(job.rack,job.orders,best)}
}
export {sequential}
export function analyze(job){
  const {moves,maxLost,rack,locked,orders,later=[]}=job
  validateScenario(job)
  const optimal=solve(job)
  const policies={optimal,sequential:sequential(job),frequency:frequency(job),stay:stay(job)}
  const report={moves,maxLost,rack,locked,search:optimal.search,policies:{}}
  for(const [name,p] of Object.entries(policies)){
    const {add,remove}=p
    const checked=verify(job,p)
    if(compare(p,optimal)<0) throw Error('Dominated optimum')
    const future=later.length?replay(rack,later,p,name==='optimal'):null
    const {changes,...brief}=checked
    report.policies[name]={add,remove,...brief,...(name==='optimal'?{changes}:{}),future}
  }
  return report
}
export function outputs(job,r){
  const p=r.policies.optimal
  const rows=['period,row,status,count,items']
  for(const [period,changes] of [['order',p.changes],['later',p.future?.changes??[]]])
    for(const c of changes) rows.push([period,c.row,c.status,c.count,c.items.join(' ')].join(','))
  return {'plan.json':JSON.stringify(r,null,2)+'\n','changes.csv':rows.join('\n')+'\n',
    'next.csv':serialize({...job,rack:replace(job.rack,p)})}
}
