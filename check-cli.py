"""Process-level checks including refusals and a boundary round trip."""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
import json

def cli(*args, fail=False):
    r=run(['node','cli.mjs',*args],capture_output=True)
    if fail:
        assert r.returncode==2 and r.stderr and not r.stdout, args
        return r.stderr
    assert r.returncode==0, r.stderr
    return json.loads(r.stdout)

with TemporaryDirectory() as root:
    tmp=Path(root)
    pair='examples/pair.csv'
    out=tmp/'result'
    assert cli('plan',pair,'2','2',out)['optimal']['after']==18
    cli('plan',pair,'2','2',out,fail=True)
    assert cli('check',pair,'2','2',out)['verified']
    for f in sorted(out.iterdir()):
        saved=f.read_bytes()
        f.write_bytes(saved+b'!')
        assert b'Mismatch' in cli('check',pair,'2','2',out,fail=True)
        f.write_bytes(saved)
    cli('check',pair,'1','2',out,fail=True)
    cli('plan','examples/broken.csv','2','2',fail=True)
    f=tmp/'input.csv'
    for bad in (b'\xff',b'kind,count,items\n'+50003*b'order,1,A\n',b'X'*4016401):
        f.write_bytes(bad)
        cli('plan',f,'2','2',fail=True)
    head=b'kind,count,items\nrack,0,A\n'
    win=b'order,1,'+b'X'*30+b'\n'
    row=b'order,1,'+b' '.join(bytes([i])*15 for i in range(65,80))+b'\n'
    payload=win+row*((4000000-len(win))//len(row))
    gap=4000000-len(payload)
    while gap>38:
        payload+=b'order,1,A B\n'
        gap-=12
    payload+=b'order,1,'+b'Y'*(gap-9)+b'\n'
    assert len(payload)==4000000
    f.write_bytes(head+payload)
    cli('plan',f,'1','0',tmp/'large')
    assert cli('plan',tmp/'large/next.csv','1','0')['optimal']['before']==1
    f.write_bytes(head+payload+win)
    cli('plan',f,'1','0',fail=True)
print('CLI replay, tamper checks, refusal paths and 4 MB round trip passed')
