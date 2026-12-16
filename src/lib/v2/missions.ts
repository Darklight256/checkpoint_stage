import {SaleShare,Session,Reservation} from "@prisma/client"
import {DB,Actor,Input,add,check,data,day,get,local,num,period,allocate,revise,role,str,post} from "./core"
import {award} from "./club"
export const templates=[
 ["نخستین بازی","visit",1,"minutes",20],["دومین دیدار در هفته","return",2,"coins",20000],["سه دیدار هفته","week",3,"coins",30000],
 ["ظهر پرامتیاز","noon",1,"xp",2],["گروه چهارنفره","group",4,"coins",25000],["سه بازی متفاوت","games",3,"badge",1],["اولین رزرو آنلاین","online",1,"coins",15000],
 ["دو هفته پیاپی","streak",2,"coins",10000],["چهار هفته پیاپی","streak",4,"coins",25000],["هشت هفته پیاپی","streak",8,"minutes",30],["دوازده هفته پیاپی","streak",12,"minutes",60]
]
const week=(d:Date)=>local(d).startOf("day").minus({days:(local(d).weekday+1)%7})
export function rule(p:Input){
 const event=str(p.event),kind=str(p.kind),amount=num(p.amount,1),start=day(p.start),end=day(p.end)
 const from=num(p.from,0,23),to=num(p.to,1,24)
 check(templates.some(x=>x[1]===event)&&["coins","minutes","badge","xp"].includes(kind)&&from<to&&end>start,"قانون ناسازگار است")
 const days=str(p.days);check(/^[0-6]+$/.test(days))
 const budget=num(p.budget,0)
 check(kind!=="coins"||budget>=amount,"بودجه کمتر از پاداش است")
 return {title:str(p.title),event,kind,amount,from,to,days,start:start.toJSDate(),end:end.toJSDate(),budget,stock:num(p.stock,1),cooldown:num(p.cooldown,0),threshold:num(p.threshold,1),window:num(p.window,1),audience:str(p.audience||"همه"),stack:p.stack===true}
}
export async function missions(db:DB,actor:string,s:SaleShare,size:number,index:number,session:Session&{reservation:Reservation|null}){
 const owner=s.member,now=local(s.at),wk=week(s.at)
 const visits=await db.saleShare.findMany({where:{member:owner,net:{gt:0}},orderBy:{at:"asc"}})
 const weeks=new Set(visits.map(v=>week(v.at).toISODate()))
 let streak=1,freeze=""
 for(let i=1;i<=weeks.size+1;i++){
 const w=wk.minus({weeks:i})
 if(weeks.has(w.toISODate()))streak++
 else if(freeze!==period(w.toJSDate()).key&&weeks.has(w.minus({weeks:1}).toISODate()))freeze=period(w.toJSDate()).key
 else break
 }
 const ref=await get(db,"ref:"+owner)
 if(ref&&[1,3].includes(visits.length)){
 const inviter=data(ref).inviter
 await award(db,actor,inviter,"referral:"+owner+":"+visits.length,30000,"دعوت موفق")
 if(visits.length===1){
 await add(db,"minutes",owner,{amount:20,title:"هدیه دعوت"},"welcome:"+owner)
 const count=await db.document.count({where:{kind:"referral",state:"qualified",data:ref.data}})
 await revise(db,ref,1,"qualified")
 if(count===4||count===9)await add(db,count===4?"minutes":"badge",inviter,{amount:count===4?60:1,title:"دعوت دوستان"})
 }
 }
 const rules=await db.document.findMany({where:{kind:"rule",state:"active",at:{lte:s.at},until:{gt:s.at}},orderBy:{at:"asc"}})
 const profile=data(await get(db,"member:"+owner))
 let awarded=false
 for(const r of rules){
 const d=data(r),n=d.threshold
 if((awarded&&!d.stack)||!d.stock||!d.days.includes((now.weekday+1)%7)||d.audience!=="همه"&&d.audience!==profile.segment)continue
 if(d.event!=="noon"&&(now.hour<d.from||now.hour>=d.to))continue
 const old=await db.document.findMany({where:{owner,state:"active",id:{startsWith:"mission:"},kind:d.kind}})
 if(old.some(x=>data(x).rule===r.id&&(x.at>now.minus({days:d.cooldown}).toJSDate()||(["games","online","streak","visit","return"].includes(d.event))||d.event==="week"&&x.at>=wk.toJSDate())))continue
 let amount=d.amount
 const overlap=Math.max(0,Math.min(+(session.endedAt||s.at),+now.startOf("day").plus({hours:d.to}))-Math.max(+session.startedAt,+now.startOf("day").plus({hours:d.from})))
 const qualifies:Record<string,boolean>={
 visit:visits.length===n,return:visits.length===n&&visits[0].at>=now.minus({days:d.window}).toJSDate(),week:visits.filter(x=>x.at>=wk.toJSDate()).length===n,
 group:size>=n,games:new Set(visits.map(v=>v.game).filter(Boolean)).size>=n,online:session.reservation?.source==="online",streak:streak>=n,noon:overlap>0}
 if(!qualifies[d.event])continue
 if(d.event==="group")amount=allocate(amount,Array(size).fill(1))[index]
 if(d.event==="noon")amount=Math.floor(num(s.net)/10000*Math.min(1,overlap/Math.max(1,session.durationMinutes*60000))*(amount-1))
 if(!amount||d.kind==="coins"&&amount>d.budget)continue
 const id="mission:"+s.id+":"+r.id
 await add(db,d.kind,owner,{rule:r.id,title:d.title,amount,coins:d.kind==="coins"?amount:0},id,s.at,d.kind==="minutes"?now.plus({days:d.window}).toJSDate():undefined)
 if(d.kind==="coins")await award(db,actor,owner,id,amount,d.title)
 await revise(db,r,r.version,"active",{...d,stock:d.stock-1,budget:d.budget-(d.kind==="coins"?amount:0)})
 awarded=true
 }
}
export async function orderDecision(db:DB,a:Actor,p:Input){
 const r=await get(db,str(p.id)),d=data(r)
 check(r?.kind==="order"&&r.state==="active","درخواست بسته شده است",409)
 if(a.role!=="manager"&&a.role!=="worker"){role(a,"customer");check(r.owner===a.id&&p.cancel, "دسترسی ندارید",403)}
 await revise(db,r,p.version,p.cancel?"canceled":"fulfilled")
 if(p.cancel){
 const item=await db.document.findUniqueOrThrow({where:{id:d.item}})
 await revise(db,item,item.version,item.state,{...data(item),stock:data(item).stock+1})
 const uses=await db.document.findMany({where:{kind:"use",owner:r.owner,id:{startsWith:r.id+":"}}})
 for(const u of uses)await db.promoLot.update({where:{id:data(u).lot},data:{balance:{increment:data(u).take}}})
 await post(db,a.id,r.id,"cancel","لغو جایزه",{["promo:"+r.owner]:-d.amount,redemption:-d.amount})
 }
}
