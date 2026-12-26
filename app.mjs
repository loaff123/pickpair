const $=id=>document.getElementById(id)
const put=(id,s)=>$(id).textContent=s
const t=(en,cn)=>zh?cn:en
const fmt=n=>n.toLocaleString('en')
const signed=n=>(n>0?'+':'')+fmt(n)
const labels=[...document.querySelectorAll('[data-cn]')].map(e=>[e,e.textContent])
const worker=new Worker('./worker.mjs',{type:'module'})
let zh=false,id=0,report=null,file=null,locked=null,page=0
const methods=['optimal','sequential','frequency','stay']
const date=m=>'2011-'+String(m).padStart(2,'0')
const sample=()=>$('source').value
function monthNames(){
  const current=$('month').value||'10'
  $('month').replaceChildren()
  for(let i=1;i<=10;i++) $('month').add(new Option(t(new Date(2011,i-1,1).toLocaleString('en',{month:'short'}),i+' 月'),i))
  $('month').value=current
}
function status(busy,message=''){
  $('busy').hidden=!busy
  put('busy',t('Checking baskets…','正在核算订单…'))
  $('error').hidden=!message
  put('error',message)
  for(const key of ['results','ledger','downloads']) $(key).hidden=!report
  for(const b of $('locks').children) b.disabled=!report
  $('protect').disabled=$('sku').disabled=!report
}
function update(clear=false){
  id++
  report=null
  page=0
  $('period').value='plan'
  $('retail').hidden=sample()!=='retail'
  if(clear){
    locked=null
    $('locks').replaceChildren()
    $('sku').replaceChildren()
  }
  const maxLost=$('cap').valueAsNumber
  if(!$('cap').validity.valid||!Number.isInteger(maxLost)){
    status(false,t('Max lost must be a whole number from 0 to 1,000,000,000.','损失上限须为 0 至 1,000,000,000 的整数。'))
    return
  }
  status(true)
  worker.postMessage({id,source:sample(),month:+$('month').value,slots:+$('slots').value,
    multi:$('multi').checked,file:sample()==='file'?file:null,locked,moves:+$('moves').value,maxLost})
}
function score(p,name){
  const delta=p.after-p.before
  return '<div class="score"><div class="meta">'+name+' · '+fmt(p.total)+t(' baskets',' 单')+
    '</div><div class="counter"><b>'+fmt(p.before)+'</b><i>→</i><b>'+fmt(p.after)+'</b><span class="'+(delta<0?'negative':'')+'">'+signed(delta)+
    '</span></div><div class="meta">'+fmt(p.gained)+t(' gained',' 单新增')+' · '+fmt(p.lost)+t(' lost',' 单损失')+'</div></div>'
}
function locks(){
  const available=report.rack.filter(x=>!locked.includes(x))
  $('protect').disabled=$('sku').disabled=!available.length
  $('sku').replaceChildren(...available.map(s=>new Option(s,s)))
  $('locks').replaceChildren()
  for(const s of locked){
    const b=document.createElement('button')
    b.textContent=s+' ×'
    b.setAttribute('aria-label',t('Unlock ','解锁 ')+s)
    b.onclick=()=>{locked=locked.filter(x=>x!==s);update()}
    $('locks').append(b)
  }
}
function render(){
  const p=report.policies.optimal,q=p.future,retail=sample()==='retail',m=+$('month').value
  status(false)
  locks()
  const name=retail?t('UCI · 2011','UCI · 2011 年'):sample()==='pair'?t('Simulated','模拟案例'):file.name
  put('identity',name+' · '+report.rack.length+t(' slots',' 个货位'))
  $('scores').innerHTML=score(p,t('Plan','决策期')+(retail?' '+date(m):''))+
    (q?score(q,t('Later replay','后期回放')+(retail?' '+date(m+1):'')):'')
  put('notice',q?t('The second period was held out. The loss limit only applies to the plan.','后期订单不参与选货，损失上限仅适用于决策期。'):
    t('No later orders provided. Results apply to the supplied baskets.','没有后期订单，结果仅针对输入样本。'))
  if(retail) $('notice').textContent+=t(' Across 60 benchmark settings, later coverage beat frequency 17 times, tied 15 and fell behind 28.',' 60 组基准设置中，后期整单数对比频次法为 17 胜、15 平、28 负。')
  $('swaps').innerHTML=p.add.map((x,i)=>'<div class="exchange"><div>'+t('REMOVE','移出')+'<strong>'+p.remove[i]+
    '</strong></div><b>→</b><div>'+t('ADD','换入')+'<strong>'+x+'</strong></div></div>').join('')
  if(!p.add.length) $('swaps').innerHTML='<p>'+t('Keep this rack. No allowed exchange increases complete baskets.','保持不变。当前约束下，没有交换能增加整单数。')+'</p>'
  const joint=p.changes.filter(r=>r.status==='gained'&&p.add.every(x=>r.items.includes(x))).reduce((a,b)=>a+b.count,0)
  put('planNote',(p.add.length===2?fmt(joint)+t(' gained baskets require both additions. ',' 个新增订单同时需要两种换入商品。'):'')+
    t('All changes apply at once. ','所有交换同时生效。')+locked.length+t(' locked.',' 种已锁定。'))
  const titles=['PickPair',t('Sequential','逐次法'),t('Frequency','频次法'),t('Unchanged','不变')]
  $('policies').innerHTML=methods.map((key,i)=>{
    const a=report.policies[key]
    return '<tr><td>'+titles[i]+'</td><td>'+fmt(a.after)+'</td><td>'+fmt(a.nextLines)+'</td><td>'+(a.future?fmt(a.future.after):'—')+'</td></tr>'
  }).join('')
  const gain=p.nextLines-p.lines
  put('evidence',t('Covered lines ','已覆盖商品行 ')+fmt(p.nextLines)+' / '+fmt(p.allLines)+' ('+signed(gain)+')'+
    (q&&q.lost>report.maxLost?t('. Later losses exceed the plan limit.','。后期损失超过决策期上限。'):''))
  $('period').options[1].disabled=!q
  showChanges()
}
function showChanges(){
  if(!report) return
  const p=report.policies.optimal
  const a=$('period').value==='later'?p.future:p
  const pages=Math.max(1,Math.ceil(a.changes.length/6))
  page=Math.max(0,Math.min(pages-1,page))
  $('rows').innerHTML=a.changes.slice(page*6,page*6+6).map(r=>{
    const lost=r.status==='lost',ids=lost?p.remove:p.add
    const items=r.items.map(x=>ids.includes(x)?'<mark>'+x+'</mark>':x).join(' ')
    return '<div class="change '+r.status+'"><b>'+(lost?t('Lost','损失'):t('Gained','新增'))+' ×'+r.count+'</b><code>'+items+'</code><span>#'+r.row+'</span></div>'
  }).join('')||'<p>'+t('No baskets changed coverage.','没有订单的覆盖状态发生变化。')+'</p>'
  $('prev').disabled=page===0
  $('more').disabled=page+1>=pages
  $('page').parentElement.hidden=pages===1
  put('page',(page+1)+' / '+pages)
}
worker.onmessage=({data})=>{
  if(data.id!==id) return
  if(data.error){report=null;status(false,data.error);return}
  if(data.key){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([data.body],{type:data.key.endsWith('json')?'application/json':'text/csv'}))
    a.download=data.key
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    return
  }
  report=data.r
  locked=report.locked
  render()
}
worker.onerror=()=>{report=null;status(false,t('Calculation failed. Reload in a current browser.','计算失败，请使用新版浏览器刷新。'))}
$('protect').onclick=()=>{if(report&&$('sku').value){locked=[...locked,$('sku').value].sort();update()}}
$('lang').onclick=()=>{
  zh=!zh
  document.documentElement.lang=t('en','zh-CN')
  document.title=t('PickPair · Fast-pick planning','PickPair · 快拣区换货规划')
  $('lang').lang=t('zh-CN','en')
  put('lang',t('简体中文','English'))
  for(const [el,en] of labels) el.textContent=t(en,el.dataset.cn)
  monthNames()
  if(report) render()
  else update()
}
$('source').onchange=()=>{file=null;update(true)}
for(const k of ['month','slots','multi']) $(k).onchange=()=>update(true)
$('moves').onchange=()=>update()
$('cap').oninput=()=>update()
$('reset').onclick=()=>preset(10,128,false)
$('together').onclick=()=>preset(5,48,true)
$('reverse').onclick=()=>preset(1,256,false)
function preset(month,slots,multi){
  $('month').value=month
  $('slots').value=slots
  $('multi').checked=multi
  $('moves').value=$('cap').value='2'
  update(true)
}
$('import').onclick=()=>$('file').click()
$('file').onchange=()=>{
  const f=$('file').files[0]
  $('file').value=''
  if(f){
    file=f
    $('source').value='file'
    update(true)
  }
}
$('period').onchange=()=>{page=0;showChanges()}
$('prev').onclick=()=>{page--;showChanges()}
$('more').onclick=()=>{page++;showChanges()}
for(const key of ['input.csv','next.csv','changes.csv','plan.json']){
  $(key.split('.')[0]).onclick=()=>{if(report) worker.postMessage({id,key})}
}
monthNames()
update(true)
