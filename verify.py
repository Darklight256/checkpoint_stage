"""Run with python3 verify.py /path/to/empty-legacy.db using the baseline schema."""
import hashlib
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
sys.path.insert(0,str(Path(__file__).parent / 'kit'))
import snapshot as stage

with tempfile.TemporaryDirectory() as work:
    folder=Path(work).resolve()
    src=folder/'test.db'
    shutil.copyfile(sys.argv[1],src)
    db=sqlite3.connect(src)
    assert db.execute('SELECT COUNT(*) FROM Customer').fetchone()==(0,)
    db.execute('PRAGMA journal_mode=WAL')
    db.execute("INSERT INTO Customer(id,fullName,walletBalance) VALUES('qa','نمونه',52000)")
    db.commit()
    assert Path(str(src)+'-wal').stat().st_size>0
    before=hashlib.sha256(src.read_bytes()).digest()
    info={'Name':'/gamenet-checkpoint','State':{'Running':True},
          'Config':{'Env':['DATABASE_URL=file:/data/test.db']},
          'Mounts':[{'Type':'volume','Destination':'/data','Source':str(folder)}]}
    assert stage.locate(info)==src
    out=folder/'copy.db'
    stage.snapshot(src,out)
    assert before==hashlib.sha256(src.read_bytes()).digest()
    assert db.execute("SELECT COUNT(*) FROM sqlite_master WHERE name='JournalEntry'").fetchone()==(0,)
    copy=sqlite3.connect(out)
    assert copy.execute('SELECT account,amount FROM JournalLine ORDER BY account').fetchall()==[('opening',52000),('paid:qa',-52000)]
    copy.close()
    for source,dest in [(src,out),(out,folder/'second.db')]:
        try:
            stage.snapshot(source,dest)
        except ValueError:
            pass
        else:
            raise AssertionError('duplicate or invalid schema accepted')
    db.execute("UPDATE Customer SET walletBalance=1.5")
    db.commit()
    try:
        stage.snapshot(src,folder/'fraction.db')
    except ValueError:
        assert not (folder/'fraction.db').exists()
    else:
        raise AssertionError('fractional balance accepted')
    db.close()
    print('PASS WAL, opening balance, schema guard, repeated install and invalid amount')
