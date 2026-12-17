"""One-host chkpnt.ir cutover. No credentials in Git, logs or command arguments."""
import argparse
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time
import uuid

from kit.snapshot import locate, require, check_db

KIT = Path(__file__).resolve().parent / "kit"
ROOT = Path("/var/lib/checkpoint-v2-release")
OLD = "gamenet-checkpoint"
NEW = "gamenet-checkpoint-v2"
IMAGE = "sha256:3721275df134e84e3279507aeeddca728195aab0e2a896e05266c4e6fa27dd9e"
PORT = "3034"
HOST = "chkpnt.ir"
URL = "file:/data/checkpoint.db"
schema = json.loads((KIT / 'source-schema.json').read_text())
DB_ENV = {"CHECKPOINT_V2": "1", "NODE_ENV": "production", "DATABASE_URL": URL,
          "CHECKPOINT_SANDBOX": "0", "CHECKPOINT_LIVE_PROVIDERS": "1",
          "ALLOW_MOCK_GATEWAY": "0", "SEED_ON_BOOT": "0", "SEED_DEMO_DATA": "0",
          "TZ": "Asia/Tehran", "PORT": "3000", "HOSTNAME": "0.0.0.0"}


def ro(path):
    db = sqlite3.connect(path.resolve(strict=True).as_uri()+'?mode=ro', uri=True, timeout=8)
    db.execute("PRAGMA trusted_schema=OFF")
    db.execute("PRAGMA query_only=ON")
    return contextlib.closing(db)


def backup(src, dst):
    require(not dst.exists() and not dst.is_symlink(), "مسیر پشتیبان باید تازه باشد.")
    deadline = time.monotonic()+120
    def progress(*_):
        require(time.monotonic()<deadline, "مهلت تهیه پشتیبان گذشت.")
    with ro(src) as live, contextlib.closing(sqlite3.connect(dst)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        live.backup(db, pages=256, progress=progress)
        require(db.execute("PRAGMA journal_mode=DELETE").fetchone()[0]=="delete", "خطای تجمیع پایگاه")
        check_db(db)
    os.chmod(dst, 0o600)


def fingerprint(db, tables):
    digest = hashlib.sha256()
    for table in sorted(tables):
        require(re.fullmatch(r"[a-zA-Z0-9_]+",table), "نام جدول پشتیبانی نمی‌شود.")
        digest.update(table.encode())
        for row in db.execute(f'SELECT * FROM "{table}" ORDER BY rowid'):
            digest.update(repr(row).encode()+b'\n')
    return digest.hexdigest()


def tables(db):
    return {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}


def migrate(src, dst):
    # This path must never call the rehearsal upgrader, which disables credentials.
    backup(src, dst)
    with contextlib.closing(sqlite3.connect(dst)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA foreign_keys=ON")
        require(tables(db)==set(schema), "ساختار نسخه اصلی سازگار نیست یا قبلاً ارتقا یافته است.")
        require(not db.execute("SELECT 1 FROM sqlite_master WHERE type IN ('trigger','view')").fetchone(),
                "محرک یا نمای ناشناخته در پایگاه اصلی")
        for table, fields in schema.items():
            require({r[1] for r in db.execute(f'PRAGMA table_info("{table}")')}==set(fields),
                    "ستون‌های ناسازگار در "+table)
        # The production login route rejects the legacy seed password.
        disabled=hashlib.sha256(b'1234::gamenet-salt').hexdigest()
        require(db.execute("SELECT 1 FROM User WHERE active AND role='manager' AND passwordHash<>?",(disabled,)).fetchone(),
                "مدیر فعال با رمز غیراولیه لازم است. پیش از انتشار رمز مدیر را در سامانه فعلی تغییر دهید.")
        require(not db.execute("SELECT 1 FROM User WHERE lower(username) IN ('local-review','local-worker')").fetchone(),
                "تشخیص کاربر آزمایشی در مبدأ. انتقال متوقف شد.")
        for table,col in [('Customer','walletBalance'),('Payment','amount'),('Expense','amount'),
                          ('Invoice','totalAmount'),('Invoice','paidAmount'),('Invoice','depositApplied'),
                          ('Reservation','depositAmount')]:
            require(not db.execute(f'SELECT 1 FROM "{table}" WHERE "{col}"<>CAST("{col}" AS INTEGER) '
                                   f'OR "{col}" NOT BETWEEN 0 AND 900000000000000 LIMIT 1').fetchone(),
                    "مبلغ ناسازگار در "+table)
        require(not db.execute("""SELECT 1 FROM Payment WHERE status='pending'
            AND (paidAt>=? OR typeof(paidAt)!='integer') LIMIT 1""",(int(time.time()*1000)-3600000,)).fetchone(),
            "پرداخت در انتظار در یک ساعت اخیر دارید. پس از تعیین تکلیف دوباره اجرا کنید.")
        before=fingerprint(db,schema)
        db.executescript((KIT/'200.sql').read_text())
        now=int(time.time()*1000)
        with db:
            for uid,amount in db.execute('SELECT id,walletBalance FROM Customer WHERE walletBalance>0').fetchall():
                eid=uuid.uuid4().hex
                db.execute('INSERT INTO JournalEntry(id,actor,source,action,reason,policy,at,recorded) VALUES(?,?,?,?,?,?,?,?)',
                           (eid,'migration',uid,'opening','مانده آغاز دوره','200',now,now))
                db.executemany('INSERT INTO JournalLine(id,entryId,account,amount) VALUES(?,?,?,?)',
                               [(uuid.uuid4().hex,eid,'paid:'+uid,-int(amount)),
                                (uuid.uuid4().hex,eid,'opening',int(amount))])
        require(before==fingerprint(db,schema), "محتوای جدول‌های اولیه تغییر کرده است.")
        require(not db.execute("SELECT 1 FROM JournalLine GROUP BY entryId HAVING SUM(amount)<>0").fetchone()
                and not db.execute("""SELECT 1 FROM Customer c LEFT JOIN JournalLine l ON l.account='paid:'||c.id
                     GROUP BY c.id HAVING c.walletBalance+coalesce(sum(l.amount),0)<>0""").fetchone(),
                "مغایرت دفتر و کیف پول")
        check_db(db)
        print("تطبیق ۲۵ جدول و دفتر موفق بود.",flush=True)
        return before, fingerprint(db,tables(db))


def run(*args, timeout=60, env=None):
    return subprocess.run(args,capture_output=True,check=True,timeout=timeout,env=env,text=True).stdout.strip()


def docker(*args, **kw):
    return run("docker", *args, **kw)


def inspect(name):
    return json.loads(docker("container","inspect",name))[0]


def names():
    return set(docker("ps","-a","--format","{{.Names}}").splitlines())


def bindings(info):
    return info["NetworkSettings"]["Ports"].get("3000/tcp")


def ensure_single_source(source, old):
    for cid in docker("ps","-q","--no-trunc").splitlines():
        if cid==old['Id']:
            continue
        other=inspect(cid)
        for m in other['Mounts']:
            if not m.get('RW') or m['Type'] not in ('bind','volume'):
                continue
            root=Path(m["Source"]).resolve()
            if source.is_relative_to(root):
                # If an independent app mounts a parent and uses a different DB, still
                # stop here. Copying while another writer is active risks divergent data.
                raise ValueError("فضای دادهٔ اصلی با کانتینر دیگری مشترک است. بررسی لازم است — "+other['Name'])


def old_config():
    old=inspect(OLD)
    require(old["State"]["Running"] and bindings(old)==[{"HostIp":"127.0.0.1","HostPort":PORT}],
            "اتصال محلی کانتینر اصلی روی ۳۰۳۴ تأیید نشد.")
    src=locate(old)
    require(src.is_file() and not src.is_relative_to(ROOT),"مبدأ داده امن نیست.")
    ensure_single_source(src,old)
    require(shutil.disk_usage(ROOT).free > 7*src.stat().st_size+300_000_000,"فضای دیسک کافی نیست.")
    return old,src


def options(old):
    existing = dict(s.split('=',1) for s in old['Config']['Env'] if '=' in s)
    env = {k:existing[k] for k in ('DAYA_PAY_KEY','SESSION_SECRET','SHOP_NAME') if existing.get(k)}
    env.setdefault("SESSION_SECRET",secrets.token_hex(32))
    return dict(env,**DB_ENV)


def start_args(data,env):
    # Environment values are read by Docker from the child process, never CLI arguments.
    return ['--init','--read-only','--user','1000:1000','--cap-drop','ALL',
            '--security-opt','no-new-privileges','--tmpfs','/tmp:rw,noexec,nosuid,size=64m',
            '--tmpfs','/app/.next/cache:rw,nosuid,size=64m,uid=1000,gid=1000',
            '--mount',f'type=bind,source={data},target=/data',
            *[s for k in sorted(env) for s in ('--env',k)]]


def probe(path, secure=True):
    base=f'https://{HOST}' if secure else 'http://127.0.0.1:'+PORT
    out=run('curl','-sS','--noproxy','*','--max-time','7','--resolve',HOST+':443:127.0.0.1',
            '-H','Host: '+HOST,'-H','Cache-Control: no-cache','-w','\n%{http_code}',base+path,timeout=10)
    return out.rsplit('\n',1)


def check_site(v2):
    html,status=probe('/login')
    local,local_status=probe('/login',False)
    assets=lambda x:set(re.findall(r'/_next/static/[^" ]+?/login/page-[a-zA-Z0-9]+\.js',x))
    require(status==local_status=='200' and 'name="username"' in html
            and assets(local) and assets(local)==assets(html),"صفحهٔ ورود دامنه با سرویس ۳۰۳۴ مطابقت ندارد.")
    if v2:
        for path in ['/api/v2','/api/mobile/bootstrap']:
            body,code=probe(path)
            require(code=='401' and json.loads(body).get("ok") is False,"پاسخ غیرمنتظره در "+path)


def wait_site(v2):
    limit=time.monotonic()+25
    for _ in range(12):
        try:
            check_site(v2)
            return
        except (ValueError,subprocess.SubprocessError):
            if time.monotonic() >= limit:
                break
            time.sleep(1)
    check_site(v2)


def data_dir(parent):
    d=parent/'data'
    d.mkdir(mode=0o700)
    return d


def handoff(data):
    os.chown(data/'checkpoint.db',1000,1000)
    os.chown(data,1000,1000)


def rehearsal(old,src):
    with tempfile.TemporaryDirectory(dir=ROOT) as td:
        d=data_dir(Path(td))
        migrate(src,d/'checkpoint.db')
        handoff(d)
        env=options(old)
        env.update(CHECKPOINT_SANDBOX='1',CHECKPOINT_LIVE_PROVIDERS='0')
        check="""const {spawn}=require('node:child_process')
const app=spawn(process.execPath,['server.js'],{stdio:'ignore'})
;(async()=>{
 try {
   for(let i=0;i<30;i++){
    try { if((await fetch('http://127.0.0.1:3000/login')).ok)break }catch{}
    await new Promise(r=>setTimeout(r,400))
   }
   for (const [path,code] of [['/login',200],['/api/v2',401],['/api/mobile/bootstrap',401]]) {
     const res=await fetch('http://127.0.0.1:3000'+path)
     if(res.status!==code) throw Error(path)
   }
   const db=new (require('@prisma/client').PrismaClient)()
   try {
     await Promise.all([db.invoice.count(),db.setting.count(),db.journalEntry.count()])
   }finally{await db.$disconnect()}
 }finally {app.kill()}
})().catch(()=>process.exitCode=1)
"""
        docker("run","--rm","--network","none",*start_args(d,env),"--entrypoint","node",IMAGE,
               "-e",check,env=dict(os.environ,**env),timeout=100)
        print("آزمون بدون شبکهٔ برنامه روی کپی موفق بود.",flush=True)


def save(state,phase):
    state['phase']=phase
    path=ROOT/'status.tmp'
    with path.open('w') as f:
        json.dump(state,f)
        f.flush()
        os.fsync(f.fileno())
    path.replace(ROOT/'status.json')


def unchanged(path, signature):
    with ro(path) as db:
        return fingerprint(db,tables(db))==signature


def restore(state):
    """Stop only a verified candidate. Never switch back over newly written records."""
    oldid=state['old']
    new=state['new']
    require(inspect(oldid)['Name']=='/'+OLD,"نام سرویس قبلی تغییر کرده است.")
    require(inspect(new)['Name']=='/'+NEW,"نام سرویس جدید تغییر کرده است.")
    if state.get('after') and not unchanged(Path(state['source']),state['before']):
        raise ValueError("پایگاه قبلی تغییر کرده است. بازگشت خودکار مجاز نیست.")
    running=inspect(new)['State']['Running']
    require(not (running and inspect(oldid)['State']['Running']),"دو سرویس همزمان فعال‌اند. بررسی دستی لازم است.")
    try:
        if running:
            docker('stop','-t','40',new,timeout=65)
        if state.get('after'):
            target=Path(state['dir'])/'data/checkpoint.db'
            if not unchanged(target,state['after']):
                backup(target,Path(state['dir'])/('preserved-'+uuid.uuid4().hex+'.db'))
                save(state,'new-writes')
                raise ValueError("پس از انتشار داده تغییر کرده است. نسخهٔ جدید حفظ شد. بازگشت نیاز به تطبیق دارد.")
    except BaseException:
        if running and not inspect(new)['State']['Running']:
            docker('start',new)
            docker('update','--restart=unless-stopped',new)
        raise
    docker('update','--restart=no',new)
    docker('rename',new,NEW+'-held-'+state['id'])
    docker('update','--restart='+state['restart'],oldid)
    if not inspect(oldid)['State']['Running']:
        docker('start',oldid)
    save(state,'restored')
    wait_site(False)
    print("نسخه قبلی دوباره پاسخ می‌دهد. نسخه جدید و پشتیبان محفوظ هستند.",flush=True)


def cutover(old,source):
    rid=time.strftime('%Y%m%d-%H%M%S')+'-'+secrets.token_hex(4)
    home=ROOT/rid
    home.mkdir(mode=0o700)
    data=data_dir(home)
    restart=old['HostConfig']['RestartPolicy']
    rp=restart['Name'] or 'no'
    if rp=='on-failure' and restart.get('MaximumRetryCount',0):
        rp+=':'+str(restart['MaximumRetryCount'])
    env=options(old)
    new=docker('create','--name',NEW,'--label','ir.chkpnt.release='+rid,
               '--restart=no','-p','127.0.0.1:'+PORT+':3000','--log-opt','max-size=10m',
               '--log-opt','max-file=3',*start_args(data,env),IMAGE,env=dict(os.environ,**env),timeout=120)
    state={'old':old['Id'],'new':new,'restart':rp,'dir':str(home),'source':str(source),'id':rid}
    save(state,'prepared')
    try:
        current,src=old_config()
        require(current['Id']==old['Id'] and src==source,'مبدأ در حین آماده‌سازی تغییر کرد.')
        print("شروع وقفه کوتاه و تهیه پشتیبان نهایی",flush=True)
        docker('update','--restart=no',old['Id'])
        docker('stop','-t','50',old['Id'],timeout=80)
        require(not inspect(old['Id'])['State']['Running'],'سرویس اولیه متوقف نشد.')
        save(state,'frozen')
        ensure_single_source(source,old)
        frozen=home/'before.db'
        backup(source,frozen)
        pre,post=migrate(frozen,data/'checkpoint.db')
        require(unchanged(source,pre),"پایگاه اصلی هنگام انتقال تغییر کرد.")
        handoff(data)
        state.update(before=pre,after=post)
        save(state,'migrated')
        docker('start',new,timeout=90)
        require(bindings(inspect(new))==[{'HostIp':'127.0.0.1','HostPort':PORT}],"اتصال پورت جدید تأیید نشد.")
        wait_site(True)
        docker('update','--restart=unless-stopped',new)
        save(state,'live')
    except BaseException:
        print("خطا در انتقال. بررسی امکان بازگشت بدون از دست دادن داده…",flush=True)
        restore(state)
        raise
    print("انتشار تأیید شد — https://chkpnt.ir/admin/center",flush=True)
    print("پشتیبان پیش از انتقال",home/'before.db')
    print("پوشهٔ دادهٔ فعال",data)


def load_state():
    path=ROOT/'status.json'
    return json.loads(path.read_text()) if path.is_file() else None


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('action',choices=['check','apply','rollback','status','backup'])
    args=parser.parse_args()
    require(os.geteuid()==0,'اجرای این ابزار تنها روی سرور و با حساب ریشه مجاز است.')
    require(os.uname().machine=='x86_64','معماری پشتیبانی نمی‌شود.')
    os.umask(0o077)
    ROOT.mkdir(mode=0o700,exist_ok=True)
    require(not ROOT.is_symlink() and ROOT.stat().st_uid==0 and ROOT.stat().st_mode & 0o077==0,
            'پوشه پشتیبان باید خصوصی و متعلق به ریشه باشد.')
    lock=(ROOT/'release.lock').open('a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    require(run('docker','context','inspect','--format','{{.Endpoints.docker.Host}}')=='unix:///var/run/docker.sock'
            and not os.getenv('DOCKER_HOST'),"اتصال محلی Docker تأیید نشد.")
    state=load_state()
    if args.action=='status':
        print('وضعیت ثبت‌شده',state['phase'] if state else 'هنوز منتشر نشده')
        if state:
            print('نسخه اصلی قبلی',inspect(state['old'])['State']['Status'])
            print('نسخه دوم',inspect(state['new'])['State']['Status'])
        return
    if args.action=='backup':
        require(state and state['phase'] in ('live','new-writes'),'پایگاه اصلی جدید فعال نیست.')
        source=Path(state['dir'])/'data/checkpoint.db'
        dest=Path(state['dir'])/('backup-'+time.strftime('%Y%m%d-%H%M%S')+'.db')
        backup(source,dest)
        print('پشتیبان سالم آماده شد',dest)
        return
    if args.action=='rollback':
        require(state and state['phase']!='restored',"انتشار قابل بازگشت پیدا نشد.")
        restore(state)
        return
    if state and state['phase']=='live':
        require(inspect(state['new'])['State']['Running'],"نسخه نصب‌شده در حال اجرا نیست.")
        check_site(True)
        print("نسخهٔ دوم قبلاً فعال شده است.")
        return
    require(not state or state['phase']=='restored',"انتقال قبلی نیاز به بررسی دارد. ابتدا status را اجرا کنید.")
    require(NEW not in names(),"کانتینر دیگری با نام نسخهٔ دوم وجود دارد.")
    for row in (KIT/'SHA256SUMS').read_text().splitlines():
        h,name=row.split()
        require(hashlib.sha256((KIT/name).read_bytes()).hexdigest()==h,'فایل نصب تغییر کرده است — '+name)
    require(docker('image','inspect','-f','{{.Id}}','checkpoint-review:29316f5')==IMAGE,
            'تصویر اجرا شده در محیط آزمایش مطابق انتظار نیست.')
    print('بررسی سرویس اصلی، پورت و پایگاه داده…',flush=True)
    run("nginx","-t",timeout=10)
    old,source=old_config()
    check_site(False)
    rehearsal(old,source)
    if args.action=='apply':
        cutover(old,source)
    else:
        print("بررسی موفق بود. نسخه اصلی تغییری نکرده است.")


if __name__=='__main__':
    signal.signal(signal.SIGHUP,signal.SIG_IGN)
    try:
        main()
    except subprocess.TimeoutExpired:
        sys.exit('توقف — مهلت اجرای فرمان گذشت. وضعیت انتشار را بررسی کنید.')
    except subprocess.CalledProcessError as e:
        print('اجرای فرمان ناموفق بود —', e.cmd[0], e.cmd[1] if e.cmd[0]=='docker' else '',e.returncode, file=sys.stderr)
        sys.exit(1)
    except (ValueError, KeyError, OSError, subprocess.TimeoutExpired, sqlite3.Error) as e:
        sys.exit('توقف — '+str(e))
