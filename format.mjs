import {validateScenario} from './solver.mjs'

// Reserve enough space for two 256-code rows and a header on re-export.
export const csvLimit=4016400
function records(text,header,limit){
  if(typeof text!=='string'||text.length>limit) throw Error('File too large / 文件过大')
  const lines=text.replace(/^\uFEFF/,'').replaceAll('\r\n','\n').split('\n')
  if(lines.at(-1)==='') lines.pop()
  if(lines.shift()!==header) throw Error('Header / 表头 '+header)
  if(lines.length>50002) throw Error('Too many rows / 行数过多')
  return lines.map((line,i)=>{
    const cols=line.split(',')
    if(cols.length!==3||! /^(0|[1-9]\d{0,9})$/.test(cols[1])||!cols[2]) throw Error('CSV row / 数据行 #'+(i+1))
    return [cols[0],{count:Number(cols[1]),items:cols[2].split(' ')}]
  })
}
export function parse(text){
  const rows=records(text,'kind,count,items',csvLimit)
  let payload=0
  const orders=[],later=[]
  let rack,locked
  for(const [kind,r] of rows){
    if(kind==='order'||kind==='later'){
      payload+=kind.length+String(r.count).length+r.items.join(' ').length+3
      if(payload>4000000) throw Error('Orders exceed 4 MB / 订单超过 4 MB')
    }
    if(kind==='rack'&&!rack&&!r.count) rack=r.items
    else if(kind==='lock'&&!locked&&!r.count) locked=r.items
    else if(kind==='order') orders.push(r)
    else if(kind==='later') later.push(r)
    else throw Error('Expected one rack, optional lock, orders and optional later rows / 请检查行类型和数量')
  }
  const data={rack,locked:locked??[],orders,later}
  const job={...data,moves:2,maxLost:2}
  validateScenario(job)
  return data
}
export function history(text){
  const months=new Map()
  for(const [month,row] of records(text,'month,count,items',4000000)){
    if(!/^201[01]-\d\d$/.test(month)) throw Error('Month')
    if(!months.has(month)) months.set(month,[])
    months.get(month).push(row)
  }
  return months
}
export function frequencies(orders){
  const counts=new Map()
  for(const r of orders) for(const code of r.items) counts.set(code,(counts.get(code)??0)+r.count)
  return counts
}
export function rank(counts){
  return [...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a)||(a<b?-1:a>b?1:0))
}
export function windowData(months,i,n,multi=false){
  if(!Number.isInteger(i)||i<1||i>10||!Number.isInteger(n)||n<1||n>256) throw Error('Window')
  const slice=idx=>months.get(idx===0?'2010-12':'2011-'+String(idx).padStart(2,'0')).filter(r=>!multi||r.items.length>1)
  return {rack:rank(frequencies(slice(i-1))).slice(0,n).sort(),locked:[],orders:slice(i),later:slice(i+1)}
}
export function serialize(data){
  const rows=['kind,count,items','rack,0,'+data.rack.join(' ')]
  if(data.locked.length) rows.push('lock,0,'+data.locked.join(' '))
  for(const [kind,orders] of [['order',data.orders],['later',data.later??[]]])
    for(const r of orders) rows.push([kind,r.count,r.items.join(' ')].join(','))
  return rows.join('\n')+'\n'
}
