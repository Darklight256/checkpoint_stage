import {Actor,DB,Input,post,add,check,data,day,get,local,num,period,role,str,policy,digest,revise,balance,notify} from "./core"
import {range} from "./finance"
import {Document} from "@prisma/client"
type Interval=[number,number]
export function union(input:Interval[]){
 const result:Interval[]=[]
 for(const [a,b] of [...input].sort((a,b)=>a[0]-b[0])){
 if(a>=b)continue
 const last=result[result.length-1]
 if(last&&a<=last[1])last[1]=Math.max(last[1],b)
 else result.push([a,b])
 }
 return result
}
function exclude(intervals:Interval[],blocks:Interval[]){
 let left=union(intervals)
 for(const [a,b] of union(blocks))left=left.flatMap(([l,r]):Interval[]=>r<=a||b<=l?[[l,r]]:[[l,Math.max(a,l)],[Math.min(b,r),r]]).filter(([l,r])=>r>l)
 return left
}
const hours=(parts:Interval[])=>parts.reduce((s,[x,y])=>s+y-x,0)/3600000
export function capacity(open:Interval[],blocked:Interval[],play:{interval:Interval,pauses:Interval[]}[],revenue:number){
 const avail=exclude(open,blocked),sessions=union(play.flatMap(s=>exclude([s.interval],s.pauses)))
 const used=hours(avail.flatMap(([a,b])=>sessions.map(([l,r]):Interval=>[Math.max(l,a),Math.min(r,b)]).filter(([x,y])=>y>x)))
 const available=hours(avail)
 return {available,used,occupancy:available?used/available:null,perHour:available?revenue/available:null,perUsed:used?revenue/used:null}
}
export async function operations(db:DB,p:Input){
 const {gte,lt}=range(p),end=new Date(Math.min(+lt,Date.now())),at={gte,lt:end}
 const devices=await db.device.findMany({where:{active:true}})
 const sessions=await db.session.findMany({where:{status:{not:"canceled"},startedAt:{lt:end},OR:[{endedAt:null},{endedAt:{gt:gte}}]},include:{pauses:true}})
 const reservations=await db.reservation.findMany({where:{scheduledFor:at}})
 const blocks=await db.document.findMany({where:{kind:{in:["outage","holiday"]},at:{lt:end},until:{gt:gte}}})
 const sales=-await balance(db,"sales:game",at)
 const heat:Record<string,{used:number,available:number,count:number}>={}
 let available=0,used=0,billed=0
 for(const s of sessions)if(s.endedAt&&s.endedAt<=end&&s.endedAt>gte)billed+=s.billedMinutes
 for(let d=local(gte);+d<+end;d=d.plus({days:1})){
 const cfg=await policy(db,d.toJSDate())
 for(const device of devices){
 const blocked=blocks.filter(b=>b.kind==="holiday"||b.owner===device.id).map((b):Interval=>[+b.at,+b.until!])
 const play=sessions.filter(s=>s.deviceId===device.id).map(s=>({interval:[+s.startedAt,+(s.endedAt||end)] as Interval,pauses:s.pauses.map((p):Interval=>[+p.pausedAt,+(p.resumedAt||end)])}))
 for(let h=cfg.open;h<cfg.close;h++){
 const x=+d.plus({hours:h}),y=Math.min(+end,+d.plus({hours:h+1}));if(x>=y)continue
 const point=capacity([[x,y]],blocked,play,0)
 const k=(d.weekday+1)%7+"-"+h
 const band=heat[k]??={used:0,available:0,count:0}
 band.used+=point.used;band.available+=point.available;band.count+=Number(point.available>0)
 used+=point.used;available+=point.available
 }
 }
 }
 const visits=await db.document.findMany({where:{kind:"sale",at,state:"active"}})
 const net=visits.reduce((s,d)=>s+data(d).net-data(d).refunded+data(d).buffet,0)
 return {gte,end,available,used,billed,sales,perHour:available?sales/available:null,perUsed:used?sales/used:null,heat,canceled:reservations.filter(r=>r.status==="canceled").length,noShow:reservations.filter(r=>r.status==="no_show").length,discounts:sessions.filter(s=>s.discountAmount>0).map(s=>({id:s.id,amount:s.discountAmount})),average:visits.length?net/visits.length:null,attachment:visits.length?visits.filter(v=>data(v).buffet>0).length/visits.length:null}
}
export async function crm(db:DB){
 const cfg=await policy(db)
 const members=await db.document.findMany({where:{kind:"member"}})
 const shares=await db.saleShare.findMany({where:{net:{gt:0}},orderBy:{at:"asc"}})
 return members.map(m=>{
 const visits=shares.filter(s=>s.member===m.owner)
 const gaps=visits.slice(1).map((v,i)=>(+v.at-+visits[i].at)/86400000).sort((a,b)=>a-b)
 const median=gaps.length>=2?(gaps[Math.floor(gaps.length/2)]+gaps[Math.floor((gaps.length-1)/2)])/2:null
 const last=visits.at(-1),recency=last?Math.floor((Date.now()-+last.at)/86400000):null
 const spend=visits.reduce((s,v)=>s+num(v.net),0)
 const inactive=recency!=null&&recency>(median?2*median:cfg.inactive)
 const segment=inactive?"غیرفعال":visits.length<2?"تازه":spend>=20000000?"ویژه":"وفادار"
 const history=visits.map(v=>({at:v.at,net:v.net,game:v.game,invoice:v.invoice}))
 return {id:m.owner,alias:data(m).alias,marketing:data(m).marketing,cohort:period(visits[0]?.at||m.at).key,frequency:visits.length,recency,spend,segment,history,games:[...new Set(visits.map(v=>v.game).filter(Boolean))],months:[...new Set(visits.map(v=>period(v.at).key))]}
 })
}
export async function suppress(db:DB,owner:string,c:Document,now:Date,queued?:Date){
 const member=await get(db,"member:"+owner)
 if(!data(member).marketing||c.state!=="active"||c.until&&c.until<=now)return true
 if(queued&&await db.saleShare.count({where:{member:owner,net:{gt:0},at:{gte:queued}}}))return true
 if(await db.sessionPlayer.count({where:{customerId:owner,session:{status:{in:["active","paused"]}}}}))return true
 if(await db.reservation.count({where:{customerId:owner,status:{in:["confirmed","started","pending","pending_payment"]},OR:[{endsAt:{gt:now}},{scheduledFor:{gt:now}}]}}))return true
 return await db.job.count({where:{owner,kind:"marketing",state:"sent",sent:{gt:local(now).minus({days:7}).toJSDate()}}})>=(await policy(db,now)).limit
}
export async function drain(db:DB,now=new Date()){
 const hour=local(now).hour
 if(hour<10||hour>=21)return {sent:0,quiet:true}
 const jobs=await db.job.findMany({where:{kind:"marketing",state:"pending",due:{lte:now}},take:100,orderBy:{due:"asc"}})
 let sent=0
 for(const j of jobs){
 const [id,,time]=j.id.split(":")
 const c=await get(db,id)
 const skip=!c||await suppress(db,j.owner,c,now,new Date(Number(time)))
 const result=await db.job.updateMany({where:{id:j.id,state:"pending"},data:{state:skip?"suppressed":"sent",attempts:{increment:1},sent:skip?null:now}})
 if(!skip)sent+=result.count
 }
 return {sent}
}
export async function growth(db:DB,a:Actor,action:string,p:Input){
 if(action==="waitlist"){
 role(a,"customer")
 const slot=day(p.date).plus({hours:num(p.hour,0,23)})
 const device=await db.device.findFirstOrThrow({where:{id:str(p.device),active:true}})
 check(slot>local(),"زمان گذشته است")
 return add(db,"waitlist",a.id,{device:device.id,title:device.label},"wait:"+device.id+":"+slot.toMillis()+":"+a.id,slot.toJSDate())
 }
 if(action==="shift"){
 role(a,"manager","worker")
 const cash=num(p.cash,0)
 return add(db,"shift",a.id,{cash,kind:str(p.kind),note:str(p.note),checked:p.checked===true,difference:cash-await balance(db,"cash")})
 }
 role(a,"manager")
 if(action==="drain")return drain(db)
 if(action==="campaign"){
 const title=str(p.title),trigger=str(p.trigger),delay=num(p.delay,0,365),limit=num(p.limit,1),cost=num(p.cost,0)
 const people=(await crm(db)).filter(r=>r.marketing&&(
 trigger==="همه"||trigger===r.segment||trigger==="دومین دیدار"&&r.frequency===1||["14","30","60"].includes(trigger)&&(r.recency??0)>=Number(trigger)))
 const audience=[]
 for(const person of people)if(!await suppress(db,person.id,{state:"active",until:null} as Document,new Date()))audience.push(person.id)
 const ids=audience.sort((a,b)=>digest(title+a).localeCompare(digest(title+b))).slice(0,limit)
 const holdout=Math.floor(ids.length/10),price=num((ids.length-holdout)*cost,0)
 const hash=digest(JSON.stringify([ids,title,trigger,delay,cost,price]))
 if(!p.hash)return {hash,price,holdout,count:ids.length}
 check(p.hash===hash,"مخاطبان تغییر کرده‌اند",409)
 const c=await add(db,"campaign",a.id,{title,trigger,delay,cost,limit,holdout,price})
 const due=local(c.at).plus({days:delay}).toJSDate()
 for(const [i,owner] of ids.entries())await db.job.create({data:{id:c.id+":"+owner+":"+Number(c.at),owner,body:title,state:i<holdout?"control":"pending",kind:"marketing",due}})
 return c.id
 }
 if(action==="holiday"||action==="outage"){
 const start=day(p.date).plus({hours:num(p.from,0,23)}),end=day(p.date).plus({hours:num(p.to,1,24)})
 check(end>start)
 return add(db,action,action==="holiday"?a.id:str(p.device),{title:str(p.title)},undefined,start.toJSDate(),end.toJSDate())
 }
 if(action==="stock"){
 const id=str(p.id),qty=num(p.qty,1,1000000),amount=num(p.cost,0)*qty
 const movement=await add(db,"stock",id,{qty,amount,waste:p.waste===true,title:str(p.title)})
 const changed=await db.menuItem.updateMany({where:{id,stock:p.waste?{gte:qty}:{not:null}},data:{stock:{increment:p.waste?-qty:qty}}})
 check(changed.count,"موجودی محدود کافی نیست",409)
 if(amount)await post(db,a.id,movement.id,"stock",str(p.title),p.waste?{"expense:waste":amount,inventory:-amount}:{inventory:amount,bank:-amount})
 return movement
 }
 if(action==="ask"){
 const report=await operations(db,{period:p.period==="week"?"week":"day"})
 const phrases:Record<string,string>={"فروش":"فروش خالص بازی "+report.sales.toLocaleString("fa-IR")+" تومان","ظرفیت":"ساعت قابل استفاده "+report.available.toLocaleString("fa-IR")+" و ساعت فعال "+report.used.toLocaleString("fa-IR"),"رزرو":"لغو "+report.canceled.toLocaleString("fa-IR")+" و عدم حضور "+report.noShow.toLocaleString("fa-IR")}
 check(Object.hasOwn(phrases,str(p.question)),"فقط گزارش مجاز است")
 return {text:phrases[str(p.question)],link:"/admin/center?section=growth"}
 }
 check(false,"عملیات نامعتبر")
}
export async function growthView(db:DB,p:Input){
 const customers=await crm(db)
 const docs=await db.document.findMany({where:{kind:{in:["campaign","shift","stock","outage","holiday","waitlist"]}},orderBy:{at:"desc"},take:200})
 const jobs=await db.job.groupBy({by:["state"],where:{kind:"marketing"},_count:true})
 const menu=await db.menuItem.findMany({select:{id:true,name:true,stock:true}})
 return {customers,docs,jobs,menu,stats:await operations(db,p),repeat:customers.length?customers.filter(c=>c.frequency>=2).length/customers.length:null}
}
