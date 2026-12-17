"""Create one isolated rehearsal database from an existing Checkpoint Docker mount."""
from contextlib import closing
import json
import os
from pathlib import Path, PurePosixPath
import sqlite3
import subprocess
import sys
import tempfile
import time
import uuid

HERE = Path(__file__).resolve().parent
PRODUCTION = 'gamenet-checkpoint'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def locate(info):
    require(info['Name'] == '/' + PRODUCTION and info['State']['Running'],
            'کانتینر اصلی مورد انتظار در حال اجرا نیست.')
    cfg = info['Config']
    values = [s.partition('=')[2] for s in cfg['Env'] if s.startswith('DATABASE_URL=')]
    require(len(values) == 1 and values[0].startswith('file:') and '?' not in values[0],
            'نشانی پایگاه محلی شناخته نشد.')
    path = PurePosixPath(values[0][5:])
    if not path.is_absolute():
        path = PurePosixPath(cfg['WorkingDir']) / 'prisma' / path
    require(path.is_absolute() and '..' not in path.parts, 'مسیر داده قابل تشخیص نیست.')
    mounts = sorted(info['Mounts'],
                    key=lambda m: len(m['Destination']), reverse=True)
    for m in mounts:
        target = PurePosixPath(m['Destination'])
        if not path.is_relative_to(target):
            continue
        require(m['Type'] in ('bind', 'volume') and path != target,
                'پوشهٔ اصلی پایگاه روی فضای ماندگار مشخص نیست.')
        base = Path(m['Source']).resolve(strict=True)
        candidate = (base / path.relative_to(target)).resolve(strict=True)
        require(base.is_dir() and candidate.is_relative_to(base) and candidate.is_file(),
                'فایل پایگاه در پوشهٔ داده پیدا نشد.')
        return candidate
    raise ValueError('مسیر پایگاه با فضای ذخیره‌سازی کانتینر مطابقت ندارد.')


def check_db(db):
    require(db.execute('PRAGMA integrity_check').fetchall() == [('ok',)] and
            not db.execute('PRAGMA foreign_key_check').fetchone(), 'سلامت پایگاه تایید نشد.')


def upgrade(db):
    db.execute('PRAGMA trusted_schema=OFF')
    db.execute('PRAGMA foreign_keys=ON')
    check_db(db)
    schema = json.loads((HERE / 'source-schema.json').read_text())
    actual = db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    require(set(schema) == {r[0] for r in actual} and
            not db.execute("SELECT 1 FROM sqlite_master WHERE type IN ('trigger','view')").fetchone(),
            'ساختار نسخه فعلی با تبدیل ۲۰۰ سازگار نیست یا قبلاً ارتقا یافته است.')
    for table, columns in schema.items():
        fields = {r[1] for r in db.execute(f'PRAGMA table_info("{table}")')}
        require(fields == set(columns), 'ستون‌های جدول سازگار نیست — ' + table)
    for table, col in [('Customer','walletBalance'),('Payment','amount'),('Expense','amount'),
                       ('Invoice','totalAmount'),('Invoice','paidAmount'),('Invoice','depositApplied'),
                       ('Reservation','depositAmount')]:
        invalid = db.execute(f'SELECT 1 FROM "{table}" WHERE "{col}"<>CAST("{col}" AS INTEGER) '
                             f'OR "{col}" NOT BETWEEN 0 AND 900000000000000 LIMIT 1').fetchone()
        require(not invalid, 'مبلغ نامعتبر در جدول ' + table)
    with db:
        for table in ('MobileToken', 'CustomerSession', 'OtpCode'):
            db.execute(f'DELETE FROM "{table}"')
        db.execute("""DELETE FROM Setting WHERE lower(key) LIKE '%key%' OR lower(key) LIKE '%password%'
                   OR lower(key) LIKE '%merchant%' OR lower(key) LIKE '%secret%' OR lower(key) LIKE '%token%'
                   OR lower(key) LIKE 'pcpos%' OR lower(key) LIKE 'kavenegar%'
                   OR lower(key) IN ('enamadcode','siteurl')""")
        db.executemany('INSERT OR REPLACE INTO Setting(key,value) VALUES(?,?)',
                       [('paymentProvider','"none"'), ('reservationPaymentProvider','"none"'),
                        ('pcposEnabled','false'), ('zibalEnabled','false')])
        db.execute("UPDATE BankCard SET active=0,cardNumber='************'||substr(cardNumber,-4),holderName='غیرفعال'")
        db.execute('UPDATE ReservationPayment SET token=lower(hex(randomblob(32)))')
        db.execute('UPDATE User SET passwordHash=lower(hex(randomblob(32)))')
    db.execute('VACUUM')
    db.executescript((HERE / '200.sql').read_text())
    now = int(time.time()*1000)
    with db:
        for customer, amount in db.execute('SELECT id,walletBalance FROM Customer WHERE walletBalance>0').fetchall():
            eid = uuid.uuid4().hex
            db.execute('INSERT INTO JournalEntry(id,actor,source,action,reason,policy,at,recorded) VALUES(?,?,?,?,?,?,?,?)',
                       (eid,'migration',customer,'opening','مانده آغاز دوره آزمایشی','200',now,now))
            db.executemany('INSERT INTO JournalLine(id,entryId,account,amount) VALUES(?,?,?,?)',
                           [(uuid.uuid4().hex,eid,'paid:'+customer,-int(amount)),
                            (uuid.uuid4().hex,eid,'opening',int(amount))])
    require(not db.execute('SELECT 1 FROM JournalLine GROUP BY entryId HAVING SUM(amount)<>0').fetchone()
            and not db.execute("""SELECT 1 FROM Customer c LEFT JOIN JournalLine l ON l.account='paid:'||c.id
                            GROUP BY c.id HAVING c.walletBalance+coalesce(sum(l.amount),0)<>0""").fetchone(),
            'تراز دفتر یا مانده کیف پول نامعتبر است.')
    check_db(db)
    for table in ('Customer','Session','Invoice','Payment'):
        print(table,db.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0])


def snapshot(source, dest):
    require(not dest.exists() and not dest.is_symlink() and source.resolve() != dest.resolve(),
            'مقصد باید فایل تازه باشد.')
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        temp = Path(tmp) / 'review.db'
        with closing(sqlite3.connect(temp)) as db:
            with closing(sqlite3.connect(source.as_uri()+'?mode=ro', uri=True, timeout=5)) as live:
                live.execute('PRAGMA trusted_schema=OFF')
                live.execute('PRAGMA query_only=ON')
                deadline = time.monotonic() + 90
                def progress(*args):
                    require(time.monotonic()<deadline, 'زمان تهیه نسخه به پایان رسید. دوباره تلاش کنید.')
                live.backup(db, pages=128, progress=progress)
            require(db.execute('PRAGMA journal_mode=DELETE').fetchone()[0]=='delete', 'خروج از حالت WAL ناموفق بود.')
            upgrade(db)
        os.link(temp,dest)


if __name__ == '__main__':
    os.umask(0o077)
    try:
        info = json.loads(subprocess.check_output(['docker','container','inspect',PRODUCTION]))[0]
        snapshot(locate(info), Path(sys.argv[1]).absolute())
    except (ValueError, sqlite3.Error, OSError, subprocess.SubprocessError) as err:
        sys.exit('تهیه کپی آزمایشی متوقف شد — ' + str(err))
