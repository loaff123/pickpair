"""Project UCI 352 to monthly SKU-set multiplicities. No customer IDs are used."""
from collections import Counter,defaultdict
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen
import csv,gzip,io,json,re,sys

URL='https://archive.ics.uci.edu/static/public/352/data.csv'
DIGEST='a2f79bbdd4463df6db8a3f5a50b9c980ae8f645a370bf5e2c0d6097f9e817b05'

def prepare(raw):
    if sha256(raw).hexdigest()!=DIGEST:
        raise ValueError('Source changed. Check the schema before conversion.')
    orders=defaultdict(set)
    counts=Counter()
    for row in csv.DictReader(io.StringIO(raw.decode('utf-8'))):
        counts['source']+=1
        invoice,sku=row['InvoiceNo'],row['StockCode']
        m,_,year=row['InvoiceDate'].split()[0].split('/')
        month=f'{year}-{int(m):02}'
        if month=='2011-12':
            counts['partial_month']+=1
        elif not invoice.isdigit() or int(row['Quantity'])<=0 or Decimal(row['UnitPrice'])<=0:
            counts['not_positive_sale']+=1
        elif not re.fullmatch('[0-9]{5}[a-zA-Z]*',sku):
            counts['other_codes']+=1
        else:
            counts['accepted_lines']+=1
            orders[month,invoice].add(sku)
    if counts['source']!=541909:
        raise ValueError('Unexpected row count')
    by_month=defaultdict(Counter)
    for (month,_),items in orders.items():
        by_month[month][' '.join(sorted(items))]+=1
    lines=['month,count,items']
    for month,patterns in sorted(by_month.items()):
        for code,n in sorted(patterns.items()):
            lines.append(f'{month},{n},{code}')
    counts['orders']=len(orders)
    counts['patterns']=len(lines)-1
    counts['distinct_lines']=sum(map(len,orders.values()))
    counts['months']=len(by_month)
    return ('\n'.join(lines)+'\n').encode('ascii'),dict(counts)

if __name__=='__main__':
    with urlopen(URL,timeout=60) as r:
        payload,counts=prepare(r.read())
    with Path(sys.argv[1]).open('xb') as out:
        out.write(gzip.compress(payload,compresslevel=9,mtime=0))
    print(json.dumps(dict(counts=counts,sha256=sha256(payload).hexdigest()),indent=2))
