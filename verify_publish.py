"""Simulate cutover boundaries with local SQLite files, never touching any Docker host."""
import contextlib
import hashlib
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
from unittest.mock import patch

import publish as p


def check(mode):
    with tempfile.TemporaryDirectory() as t:
        root=Path(t)
        src=root/'original.db'
        shutil.copy(sys.argv[1],src)
        with contextlib.closing(sqlite3.connect(src)) as db:
            assert db.execute('select count(*) from User').fetchone()==(0,)
            db.execute("INSERT INTO User(id,fullName,username,passwordHash,role) VALUES('u','آزمایش','owner','fixture','manager')")
            db.execute("INSERT INTO Customer(id,fullName,walletBalance) VALUES('c','آزمایش',45000)")
            db.execute("INSERT INTO Setting VALUES('testToken','placeholder')")
            db.execute("INSERT INTO MobileToken(token,userId) VALUES('mobile-fixture','u')")
            db.commit()
        old={'HostConfig':{'RestartPolicy':{'Name':'unless-stopped'}},
             'State':{'Running':True},'Name':'/'+p.OLD,'Id':'old','Config':{'Env':['DAYA_PAY_KEY=fixture']}}
        new={'State':{'Running':False},'Name':'/'+p.NEW,'Id':'new',
             'NetworkSettings':{'Ports':{'3000/tcp':[{'HostIp':'127.0.0.1','HostPort':'3034'}]}}}
        lookup={'old':old,'new':new}
        mutated=[]
        def docker(*args,**kw):
            if args[0]=='create':
                assert '127.0.0.1:3034:3000' in args
                assert not any('fixture' in arg for arg in args)
                assert kw['env']['CHECKPOINT_SANDBOX']=='0' and kw['env']['DAYA_PAY_KEY']=='fixture'
                return 'new'
            obj=lookup[args[-1] if args[0]!='rename' else args[1]]
            if args[0]=='stop':
                obj['State']['Running']=False
                if obj is old:
                    with contextlib.closing(sqlite3.connect(src)) as db:
                        db.execute("UPDATE Customer SET walletBalance=50000")
                        db.commit()
                    mutated.append(hashlib.sha256(src.read_bytes()).digest())
            elif args[0]=='start':
                if obj is new and mode=='start-failure':
                    raise ValueError('simulated start failure')
                assert not any(v['State']['Running'] for v in lookup.values())
                obj['State']['Running']=True
            elif args[0]=='rename':
                obj['Name']='/'+args[-1]
            elif args[0]!='update':
                raise AssertionError(args)
        def site(v2):
            assert (new if v2 else old)['State']['Running']
            if v2 and mode=='probe-failure':
                raise ValueError('simulated probe failure')
        with patch.multiple(p,ROOT=root/'release',inspect=lookup.__getitem__,docker=docker,
                            old_config=lambda:(old,src),wait_site=site,handoff=lambda d:None,
                            ensure_single_source=lambda *_:None):
            p.ROOT.mkdir()
            try:
                p.cutover(old,src)
            except ValueError as e:
                assert mode.endswith('failure') and 'simulated' in str(e)
                assert p.load_state()['phase']=='restored' and old['State']['Running']
                return
            assert mode in ('normal','new-writes')
            state=p.load_state()
            assert state['phase']=='live' and new['State']['Running'] and not old['State']['Running']
            assert mutated==[hashlib.sha256(src.read_bytes()).digest()]
            dst=Path(state['dir'])/'data/checkpoint.db'
            with contextlib.closing(sqlite3.connect(dst)) as db:
                assert db.execute("SELECT amount FROM JournalLine WHERE account='paid:c'").fetchone()==(-50000,)
                assert db.execute("SELECT value FROM Setting WHERE key='testToken'").fetchone()==('placeholder',)
                assert db.execute("SELECT token FROM MobileToken").fetchone()==('mobile-fixture',)
                if mode=='new-writes':
                    db.execute("UPDATE Customer SET walletBalance=55555")
                    db.commit()
            if mode=='normal':
                p.restore(state)
                assert old['State']['Running'] and not new['State']['Running']
            else:
                try:
                    p.restore(state)
                except ValueError:
                    assert new['State']['Running'] and not old['State']['Running']
                    assert p.load_state()['phase']=='new-writes'
                    assert list(Path(state['dir']).glob('preserved-*.db'))
                else:
                    raise AssertionError('unsafe rollback')
for scenario in ['normal','start-failure','probe-failure','new-writes']:
    check(scenario)
    print('PASS',scenario)
