// An exchange changes assortment membership. One order counts only if
// every distinct item in it is stocked. All counts stay within 1e9.
const code=/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,29}$/
const integer=(x,a,b)=>Number.isInteger(x)&&a<=x&&x<=b
const codes=a=>Array.isArray(a)&&Array.from(a).every(x=>typeof x==='string'&&code.test(x))&&new Set(a).size===a.length
const cmp=(a,b)=>a<b?-1:a>b?1:0
export function validate({rack,locked,orders,moves,maxLost}){
  if(!codes(rack)||!integer(rack.length,1,256)) throw Error('Rack / 货架 1–256 unique SKUs')
  if(!codes(locked)||locked.some(x=>!rack.includes(x))) throw Error('Invalid lock / 锁定商品须在架上')
  if(!integer(moves,0,2)||!integer(maxLost,0,1e9)) throw Error('Moves 0–2, loss cap 0–1000000000 / 检查交换次数和损失上限')
  if(!Array.isArray(orders)||!integer(orders.length,1,25000)) throw Error('Orders / 订单 1–25000')
  let total=0,lines=0
  const all=new Set(rack)
  for(const [i,r] of orders.entries()){
    if(!r||!codes(r.items)||!r.items.length||!integer(r.count,1,1e9)) throw Error('Invalid order / 订单错误 #'+(i+1))
    total+=r.count
    lines+=r.items.length
    for(const x of r.items) all.add(x)
  }
  if(total>1e9||lines>250000||all.size>5000) throw Error('Input too large / 超过规模限制')
  return total
}

function listCompare(a,b){
  for(let i=0;i<a.length;i++) if(a[i]!==b[i]) return cmp(a[i],b[i])
  return 0
}
export function compare(a,b){
  return b.after-a.after || a.add.length-b.add.length || a.lost-b.lost ||
    listCompare(a.add,b.add)||listCompare(a.remove,b.remove)
}
const key=(a,b)=>a+' '+b
const increment=(map,k,n)=>map.set(k,(map.get(k)??0)+n)

export function validateScenario(job){
  validate(job)
  if(job.later!==undefined&&!Array.isArray(job.later)) throw Error('Invalid later orders / 留出订单错误')
  if(job.later?.length){
    validate({...job,orders:job.later})
    const all=new Set(job.rack)
    for(const cohort of [job.orders,job.later]) for(const r of cohort) for(const id of r.items) all.add(id)
    if(all.size>5000) throw Error('Combined SKU count / 两期总商品编码数 > 5000')
  }
}

// Burn a deterministic work budget before a difficult instance can
// monopolize the browser. Never return an incumbent as an optimum.
function index(job,forced=null,byLine=false){
  validate(job)
  const {rack,locked,orders,moves,maxLost}=job
  const free=rack.filter(x=>!locked.includes(x)).sort(),active=new Set(rack)
  const complete=[],reachable=new Set()
  const attempts=Math.min(moves,free.length)
  const single=new Map(),pair=new Map(),hit=new Map(),overlap=new Map()
  let before=0,work=0
  function spend(value=1){
    work+=value
    if(work>32000000) throw Error('Search budget exceeded. Reduce the rack or order set. / 搜索量过大，请缩小货架或订单集。')
  }
  for(const {items,count} of orders){
    if(byLine) for(const x of items) if(!active.has(x)) reachable.add(x)
    if(items.length>rack.length) continue
    const missing=items.filter(x=>!active.has(x)).sort()
    if(missing.length>moves) continue
    if(!missing.length){
      before+=count
      complete.push({items,count})
    }else{
      if(byLine) continue
      const index=missing.length===1?single:pair,k=missing.join(' ')
      if(!index.has(k)) index.set(k,{count:0,orders:[]})
      const group=index.get(k)
      group.count+=count
      group.orders.push({items:items.length>16?new Set(items):items,count})
    }
  }
  const needTwo=attempts===2&&(byLine?reachable.size>=2:pair.size||single.size>=2)
  if(!attempts||(!needTwo&&!(byLine?reachable.size:single.size)))
    return {before,one:[],two:[],single,pair,spend,used:()=>work}
  const allowed=new Set(free)
  for(const {items,count} of complete){
    const sorted=items.filter(x=>allowed.has(x)).sort()
    spend(needTwo?sorted.length**2:sorted.length)
    for(let i=0;i<sorted.length;i++){
      const a=sorted[i]
      increment(hit,a,count)
      if(needTwo) for(let j=i+1;j<sorted.length;j++) increment(overlap,key(a,sorted[j]),count)
    }
  }
  const one=[],two=[]
  function option(list,remove,lost){
    if(lost<=maxLost&&(!forced||forced.remove.every(x=>remove.includes(x)))) list.push({remove,lost})
  }
  for(let i=0;i<free.length&&attempts>0;i++){
    const a=free[i],loss=hit.get(a)??0
    option(one,[a],loss)
    if(needTwo) for(let j=i+1;j<free.length;j++){
      const b=free[j]
      option(two,[a,b],loss+(hit.get(b)??0)-(overlap.get(key(a,b))??0))
    }
  }
  for(const list of [one,two]) list.sort((a,b)=>a.lost-b.lost||listCompare(a.remove,b.remove))
  return {before,one,two,single,pair,spend,used:()=>work}
}

// Loss is independent of the additions, since those SKUs were never in
// a previously covered basket. The frequency baseline uses the same cap.
export function feasibleRemovals(job){
  const {one,two}=index(job,null,true)
  return [one,two]
}

function optimize(job,forced=null){
  const {before,one,two,single,pair,spend,used}=index(job,forced)
  let best={before,after:before,gained:0,lost:0,add:[],remove:[]}
  let scored=0,examined=0
  function consider(add,list,groups){
    if(!list.length||forced&&!forced.add.every(x=>add.includes(x))) return
    const ceiling=groups.reduce((s,g)=>s+g.count,0)
    examined++
    for(const {remove,lost} of list){
      spend()
      // Later removals cost at least as much and break ties in list order.
      const bound={add,remove,lost,after:before+ceiling-lost}
      if(compare(bound,best)>=0) break
      scored++
      let gained=0
      for(const g of groups){
        spend(g.orders.length)
        for(const r of g.orders){
          const codes=r.items
          const blocked=Array.isArray(codes)?
            codes.includes(remove[0])||codes.includes(remove[1]):
            codes.has(remove[0])||codes.has(remove[1])
          if(!blocked) gained+=r.count
        }
      }
      const plan={before,after:before+gained-lost,gained,lost,add,remove}
      if(compare(plan,best)<0) best=plan
    }
  }
  const ids=[...single.keys()].sort((a,b)=>single.get(b).count-single.get(a).count||cmp(a,b))
  for(const a of ids) consider([a],one,[single.get(a)])
  if(two.length){
    for(const [k,bonus] of pair){
      const ab=k.split(' ')
      consider(ab,two,[bonus,...ab.map(id=>single.get(id)).filter(Boolean)])
    }
    // Without a two-code bonus, both additions must independently enable
    // some order. Otherwise dropping the unused exchange weakly dominates.
    for(let i=0;i<ids.length;i++){
      const a=ids[i],left=single.get(a)
      for(let j=i+1;j<ids.length;j++){
        spend()
        const b=ids[j],right=single.get(b)
        const ab=a<b?[a,b]:[b,a]
        // Equal-count partners are in increasing ID order. Sorted pairs
        // for a fixed first code also increase, so this bound is monotone.
        if(compare({...two[0],add:ab,after:before+left.count+right.count-two[0].lost},best)>=0) break
        if(!pair.has(ab.join(' '))) consider(ab,two,[left,right])
      }
    }
  }
  return {...best,search:{additionSets:examined,scored,work:used()}}
}

export function solve(job){
  return optimize(job)
}
export function sequential(job){
  validate(job)
  const first=optimize({...job,moves:Math.min(1,job.moves)})
  if(job.moves!==2||!first.add.length) return first
  // Only fix a strictly improving, feasible first move. Retaining that
  // move by itself is always an option alongside adding a second swap.
  return optimize(job,first)
}
