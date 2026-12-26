import test from 'node:test'
import assert from 'node:assert/strict'
import {solve,validate} from './solver.mjs'
import {parse,serialize} from './format.mjs'
import {analyze,outputs,frequency,sequential,verify} from './analyze.mjs'

const order=(items,count=1)=>({items:[...items],count})
const job=(rack,orders,maxLost=0,moves=2,locked=[])=>({
  rack:[...rack],orders,maxLost,moves,locked:[...locked]
})
const plan=p=>[p.add,p.remove,p.before,p.after,p.gained,p.lost]
const header='kind,count,items\n'
const example='rack,0,001 X.A\nlock,0,001\norder,3,001 Z\nlater,8,001 X.A\n'

test('plain CSV preserves identifiers, weights, training split and fixed items',()=>{
  const d=parse('\uFEFF'+(header+example).replaceAll('\n','\r\n'))
  assert.deepEqual(d,{rack:['001','X.A'],locked:['001'],
    orders:[order(['001','Z'],3)],later:[order(['001','X.A'],8)]})
  assert.equal(serialize(d),header+example)
  assert.deepEqual(parse(header+example.trimEnd()),d)
})

test('reject ambiguous files, invalid counts, duplicate SKU, absent lock and unknown kind',()=>{
  for(const bad of ['','rack,0,A','order,1,X','rack,0,A A\norder,1,X',
    'rack,0,A\nrack,0,B\norder,1,X','rack,0,A\nlock,0,X\norder,1,B',
    'rack,0,A\nlock,0,A\nlock,0,A\norder,1,B','rack,1,A\norder,1,B',
    ...['order,0,A','order,-1,A','order,1.5,A','order,1e3,A','order,01,A',
      'order,1,A A','order,1,A  B','order,1,A,B','order,1,','order,1,=bad',
      'order,1,"A"','order,1,@A','order,1,'+'X'.repeat(31),'ORDER,1,A',
      'order,1,A\nlater,1,Z Z','order,1,A\nlater,0,Z'].map(x=>'rack,0,A\n'+x)])
    assert.throws(()=>parse(header+bad),bad)
  assert.throws(()=>parse('kind,quantity,items\n'+example))
  assert.throws(()=>parse('x'.repeat(4000001)))
})

test('job limits and non-finite numbers fail before scoring',()=>{
  const d=job('A',[order('X')])
  for(const fields of [{rack:[]},{rack:Array(1)},{rack:['A','A']},{locked:['A','A']},
    {orders:[]},{orders:Array(25001).fill(order('X'))},{orders:[order('X',1e9),order('X')]},
    {orders:[order(Array.from({length:5000},(_,i)=>'X'+i))]},
    {orders:Array(25000).fill(order('ABCDEFGHIJK'))},
    {moves:-1},{moves:0.5},{moves:3},{moves:NaN},{maxLost:Infinity},{maxLost:'1'},
    {maxLost:-1},{maxLost:1e9+1},{orders:[order('A',NaN)]},{orders:[order([],1)]},
    {rack:Array.from({length:257},(_,i)=>String(i))}]) assert.throws(()=>validate({...d,...fields}))
  assert.throws(()=>sequential({...d,moves:3}))
  assert.equal(solve(job('A',[order('B',1e9)])).after,1e9)
})

test('strictly complementary pair beats every improving-single strategy',()=>{
  const d=job('AB',[order('AB',4),order('XY',15),order('Z',3)],4)
  assert.deepEqual(plan(sequential(d)),[[],[],4,4,0,0])
  assert.deepEqual(plan(solve(d)),[['X','Y'],['A','B'],4,15,15,4])
  // The original basket containing both removals counts as one loss.
  assert.deepEqual(plan(solve({...d,maxLost:3})),[[],[],4,4,0,0])
  assert.equal(solve({...d,moves:1}).after,4)
})

test('a first improvement may trap the second exchange',()=>{
  const d=job('AB',[order('X',5),order('YZ',20),order('W',2)])
  assert.deepEqual(plan(sequential(d)),[['W','X'],['A','B'],0,7,7,0])
  assert.deepEqual(plan(solve(d)),[['Y','Z'],['A','B'],0,20,20,0])
})

test('locked shelf, all fixed, no moves and impossible baskets',()=>{
  const d=job('AB',[order('BX',11),order('AY',2),order('XYZ',1e6)],0,2,'A')
  assert.deepEqual(plan(solve(d)),[['Y'],['B'],0,2,2,0])
  for(const v of [{...d,locked:['A','B']},{...d,moves:0},job('AB',[order('ABC',300)])])
    assert.deepEqual(plan(solve(v)),[[],[],0,0,0,0])
})

test('ties prefer no action, then fewer exchanges, fewer losses and ASCII SKU order',()=>{
  assert.deepEqual(solve(job('A',[order('A'),order('Z')],1)).add,[])
  assert.deepEqual(solve(job('AB',[order('CD',5),order('Z',5)])).add,['Z'])
  assert.deepEqual(plan(solve(job('AB',[order('A'),order('BX',3),order('AY',2)],1,1))),
    [['Y'],['B'],1,3,2,0])
  const d=job(['B','A2','A10'],[order(['a']),order(['X2']),order(['X10'])],0,1)
  assert.deepEqual(plan(solve(d)),[['X10'],['A10'],0,1,1,0])
})

test('individual line coverage and complete order coverage can diverge',()=>{
  const d=job('AB',[order('AB',4),order('XYZ',100),order('YZW',100),order('UP',30)],4)
  const {optimal,frequency}=analyze(d).policies
  assert.equal(frequency.nextLines,400)
  assert.equal(frequency.after,0)
  assert.equal(optimal.after,30)
  assert.equal(optimal.nextLines,60)
})

test('future rows change only replay, duplicate baskets keep their original row numbers',()=>{
  const d={...job('AB',[order('X',3),order('A'),order('X',4),order('B',2)],1),later:[order('A',50)]}
  const before=structuredClone(d)
  const r=analyze(d)
  const changed=analyze({...d,later:[order('Z',1e8),order('X',200)]})
  for(const name of Object.keys(r.policies)){
    const {future,...train}=r.policies[name]
    const {future:other,...same}=changed.policies[name]
    assert.deepEqual(train,same)
    assert.notDeepEqual(future,other)
  }
  const p=r.policies.optimal
  assert.deepEqual(plan(p),[['X'],['A'],3,9,7,1])
  assert.equal(p.future.lost,50)
  assert.equal(p.future.after,0)
  const files=outputs(d,r)
  assert.equal(files['changes.csv'],[
    'period,row,status,count,items','order,1,gained,3,X','order,2,lost,1,A',
    'order,3,gained,4,X','later,1,lost,50,A',''].join('\n'))
  assert.deepEqual(parse(files['next.csv']),{rack:['B','X'],orders:d.orders,later:d.later,locked:[]})
  assert.deepEqual(JSON.parse(files['plan.json']),r)
  assert.deepEqual(d,before)
})

test('direct replay rejects invalid and tampered solutions including sparse arrays',()=>{
  const d=job('AB',[order('B',2),order('X',9)],2,2,'A')
  const p=solve(d)
  assert.equal(verify(d,p).after,9)
  for(const fields of [{before:8},{after:99},{gained:999},{lost:0},{add:['Y']},
    {add:[]},{remove:['A']},{remove:['Z']},{remove:['B','B'],add:['X','X']}])
    assert.throws(()=>verify(d,{...p,...fields}))
  assert.throws(()=>verify({...d,maxLost:1},p))
  assert.throws(()=>verify({...d,moves:0},p))
  assert.throws(()=>verify(job('A',[order('X')]),{add:['X'],remove:Array(1),before:0,after:1,lost:0,gained:1}))
})

test('maximum-size SKU universe, all equal singles, deterministic optimum',()=>{
  const rack=Array.from({length:256},(_,i)=>'R'+String(i).padStart(3,'0'))
  const orders=Array.from({length:4744},(_,i)=>order(['O'+String(i).padStart(4,'0')]))
  assert.deepEqual(plan(solve(job(rack,orders))),[['O0000','O0001'],['R000','R001'],0,2,2,0])
})

test('dense overlap budget refuses an unfinished search instead of claiming an optimum',()=>{
  const rack=Array.from({length:256},(_,i)=>'K'+String(i).padStart(3,'0'))
  const basket=order([...rack.slice(0,12),'X','Y'])
  const d=job(rack,Array(12000).fill(basket))
  assert.throws(()=>solve(d),/budget/i)
  assert.equal(solve({...d,moves:0}).after,0)
})

test('combined SKU limit keeps the next rack and both periods reimportable',()=>{
  const d={...job('A',[order('X')]),later:[order(['A',...Array.from({length:4998},(_,i)=>'Q'+i)])]}
  const first=analyze(d)
  assert.deepEqual(parse(outputs(d,first)['next.csv']).rack,['X'])
  d.later[0].items.push('Z')
  assert.throws(()=>parse(serialize(d)))
  assert.throws(()=>analyze(d))
  assert.throws(()=>analyze({...d,later:null}))
})

// Independently enumerate all final racks of the original size. Each
// reference policy re-counts complete baskets and stocked lines directly.
function alternatives(d){
  const codes=[...new Set([...d.rack,...d.orders.flatMap(r=>r.items)])].sort()
  const choices=[]
  for(let mask=0;mask<2**codes.length;mask++){
    const end=codes.filter((_,i)=>mask&(1<<i))
    if(end.length!==d.rack.length||d.locked.some(x=>!end.includes(x))) continue
    const add=end.filter(x=>!d.rack.includes(x))
    if(add.length>d.moves) continue
    const remove=d.rack.filter(x=>!end.includes(x)).sort()
    let before=0,after=0,lost=0,gained=0,nextLines=0
    for(const {items,count} of d.orders){
      const was=items.every(x=>d.rack.includes(x))
      const now=items.every(x=>end.includes(x))
      if(was) before+=count
      if(now) after+=count
      if(was&&!now) lost+=count
      if(!was&&now) gained+=count
      nextLines+=count*items.filter(x=>end.includes(x)).length
    }
    if(lost<=d.maxLost) choices.push({add,remove,before,after,lost,gained,nextLines})
  }
  return choices
}
const ascii=(a,b)=>a<b?-1:a>b?1:0
const best=(choices,metric)=>choices.toSorted((a,b)=>
  b[metric]-a[metric]||a.add.length-b.add.length||a.lost-b.lost||
  ascii(a.add.join(' '),b.add.join(' '))||ascii(a.remove.join(' '),b.remove.join(' ')))[0]

function checkPolicies(d){
  const choices=alternatives(d)
  const topLines=best(choices,'nextLines')
  const first=best(choices.filter(c=>c.add.length<2),'after')
  const serial=first.add.length===0?first:best(choices.filter(c=>
    c.add.includes(first.add[0])&&c.remove.includes(first.remove[0])),'after')
  const actual=frequency(d)
  assert.equal(actual.nextLines,topLines.nextLines)
  assert.deepEqual(plan(actual),plan(topLines))
  assert.deepEqual(plan(sequential(d)),plan(serial))
  assert.deepEqual(plan(solve(d)),plan(best(choices,'after')))
  return choices.length
}

test('complete, frequency and sequential policies match explicit final-rack enumeration',()=>{
  const codes=['A2','Y','A10','9']
  const baskets=codes.map(x=>[x])
  for(let i=0;i<4;i++) for(let j=0;j<i;j++) baskets.push([codes[i],codes[j]])
  let count=0
  for(let mask=1;mask<1024;mask++){
    const orders=baskets.flatMap((b,i)=>mask&(1<<i)?[order(b,1+(mask+i)%4)]:[])
    count+=checkPolicies(job(codes.slice(0,2),orders,mask%9))
  }
  let seed=609221
  const draw=n=>Math.floor((seed=(Math.imul(1664525,seed)+1013904223)>>>0)*n/2**32)
  const pool=[...codes,'D','5','B','Z']
  for(let i=0;i<512;i++){
    const rack=pool.slice(0,1+draw(5))
    const locked=rack.filter(()=>draw(6)===0)
    const orders=Array.from({length:1+draw(15)},()=>{
      const items=pool.filter(()=>draw(4)===0)
      return order(items.length?items:[pool[draw(8)]],1+draw(9))
    })
    count+=checkPolicies(job(rack,orders,draw(15),i%5<3?2:i%2,locked))
  }
  assert.ok(count>5000)
})

test('a long almost-complete basket blocks every ejection it depends on',()=>{
  const core=Array.from({length:17},(_,i)=>'K'+i)
  const d=job([...core,'Z'],[order([...core,'X'],13),order(['Z'],3)],3)
  assert.deepEqual(plan(solve(d)),[['X'],['Z'],3,13,13,3])
  assert.equal(solve({...d,maxLost:2}).after,3)
  assert.equal(solve({...d,locked:['Z']}).after,3)
})

test('disjoint single deficits can combine without a two-SKU bonus',()=>{
  const d=job('ABCD',[order('CZ',7),order('DA',4),order('CW',7),order('AB',1)],5)
  const joint=solve(d)
  assert.deepEqual(plan(joint),[['W','Z'],['A','B'],5,14,14,5])
  checkPolicies(d)
  checkPolicies({...d,orders:d.orders.toReversed(),rack:d.rack.toReversed()})
})
