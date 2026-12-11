import csv,json,datetime,random,collections,sys
# 2025년 날씨 굽기: NOAA GSOD(일별 실측)와 GHCN-Daily(기온)를 AWS 공개 버킷에서 받아 weather2025.json을 만듭니다.
#   mkdir -p raw/gsod raw/wx
#   curl -o raw/gsod/47137.csv https://noaa-gsod-pds.s3.amazonaws.com/2025/47137099999.csv   (각 관측소)
#   curl -o raw/wx/KSM00047138.csv https://noaa-ghcn-pds.s3.amazonaws.com/csv/by_station/KSM00047138.csv
import pathlib
D=str(pathlib.Path(__file__).parent/'raw')+'/'
R=[ # id, gsod, ghcn fill, normals Sep-Dec (mm, raindays)
 ('pyeongchang','47100','KSM00047105',[(250,11),(90,7),(60,7),(45,8)]),
 ('hongseong','47129','KS000047112',[(140,8),(50,6),(45,8),(30,8)]),
 ('sangju','47137','KSM00047138',[(140,8),(45,5),(35,6),(20,5)]),
 ('gurye','47174','KSM00047168',[(170,9),(55,5),(45,6),(25,5)]),
 ('seogwipo','47189','KSM00047184',[(230,10),(90,6),(70,8),(45,9)]),
]
f2c=lambda f:(f-32)*5/9
days=[datetime.date(2025,1,1)+datetime.timedelta(i) for i in range(365)]
out={}
for rid,gs,gh,norm in R:
    rnd=random.Random(rid)
    G={}
    for r in csv.DictReader(open(D+f'gsod/{gs}.csv')):
        G[r['DATE']]=r
    H=collections.defaultdict(dict)
    for r in csv.reader(open(D+f'wx/{gh}.csv')):
        if r[1].startswith('2025') and r[2] in('TMAX','TMIN') and not r[5].strip():
            H[r[1]][r[2]]=int(r[3])/10
    # monthly offsets station - fill
    off=collections.defaultdict(list)
    for d in days:
        k=d.isoformat();g=G.get(k);h=H.get(d.strftime('%Y%m%d'),{})
        if g and 'TMAX' in h and 'TMIN' in h and float(g['MAX'])<900 and float(g['MIN'])<900:
            off[d.month].append((f2c(float(g['MAX']))-h['TMAX'],f2c(float(g['MIN']))-h['TMIN']))
    mo={m:(sum(a for a,b in v)/len(v),sum(b for a,b in v)/len(v)) for m,v in off.items()}
    mapm={9:6,10:4,11:3,12:1}
    hi=[];lo=[];pr=[];wx=[];est=[]
    for d in days:
        k=d.isoformat();g=G.get(k);h=H.get(d.strftime('%Y%m%d'),{})
        e=0
        if g and float(g['MAX'])<900 and float(g['MIN'])<900:
            tx,tn=f2c(float(g['MAX'])),f2c(float(g['MIN']))
            p=float(g['PRCP']);p=p*25.4 if p<99 else 0
            fr=g['FRSHTT'];rainf=fr[1]=='1';snowf=fr[2]=='1';thf=fr[4]=='1';fog=fr[0]=='1'
            vis=float(g['VISIB']);spread=float(g['TEMP'])-float(g['DEWP'])
            if rid=='hongseong':
                p=0
                if spread<7 and vis<14:
                    mean=[4,5,6,7,8,14,17,16][d.month-1]
                    p=round(max(1,rnd.expovariate(1/mean)),1);e=1
            if p>=0.5 or rainf or snowf:
                c='s' if (snowf or tx<1.5) else ('t' if thf else 'r')
            elif fog or vis<1.2: c='f'
            elif spread<9: c='o'
            else: c='c'
        else:
            e=2
            if 'TMAX' in h and 'TMIN' in h:
                a,b=mo.get(mapm.get(d.month,d.month),(0,0)) if d.month in mapm else mo.get(d.month,(0,0))
                tx,tn=h['TMAX']+a,h['TMIN']+b
            else:
                tx,tn=hi[-1],lo[-1]
            mm,rd=norm[d.month-9] if d.month>=9 else (60,7)
            ndays=30
            if rnd.random()<rd/ndays:
                p=round(rnd.expovariate(rd/mm),1)
                c='s' if tx<1.5 else 'r'
            else:
                p=0;c='o' if rnd.random()<.35 else 'c'
        if tn>tx: tx,tn=tn,tx
        hi.append(round(tx,1));lo.append(round(tn,1));pr.append(round(p,1));wx.append(c);est.append(e)
    # est: 0 actual, 1 actual day w/ amount estimated, 2 estimated
    out[rid]={'hi':hi,'lo':lo,'pr':pr,'wx':''.join(wx),'est':''.join(map(str,est)),'src':f'GSOD {gs} / GHCN {gh}'}
    tot=sum(pr);print(rid,round(tot),est.count(0),est.count(1),est.count(2),max(hi),min(lo),file=sys.stderr)
json.dump(out,open(pathlib.Path(__file__).parent/'weather2025.json','w'),separators=(',',':'))
