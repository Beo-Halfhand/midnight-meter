# exact counts. t names made a change; an answer exists (so >=5 of them >0). Observers know their own amounts. Prior on the rest: uniform 0..M, independent.
import sys
from collections import defaultdict
M=10
def conv(k):  # (sum, nonzero)->ways for k people
    d={(0,0):1}
    for _ in range(k):
        e=defaultdict(int)
        for (s,n),w in d.items():
            for a in range(M+1): e[(s+a,n+(a>0))]+=w
        d=e
    return d
C=[conv(k) for k in range(8)]
def post(t,own,goal,ans):   # distribution of ONE other's amount
    k=t-len(own); S=sum(own); N=sum(x>0 for x in own); r=[0]*(M+1)
    for a in range(M+1):
        for (s,n),w in C[k-1].items():
            if N+n+(a>0)<5: continue
            if ans is None or ((S+a+s>=goal)==ans): r[a]+=w
    return r
def rng(r): v=[i for i,x in enumerate(r) if x]; return (v[0],v[-1]) if v else None
mean=lambda r:sum(i*x for i,x in enumerate(r))/sum(r)
import itertools
print('M=10. For each goal: any case where an answer cuts the range of one other person, against "an answer exists" alone')
for g in range(19,33):
    out=[]
    for who,sets in (('outsider',[()]),('one inside',[(x,) for x in range(M+1)]),('two inside',list(itertools.combinations_with_replacement(range(M+1),2)))):
        worst=None;cnt=0
        for t in range(5,9):
            for own in sets:
                b=rng(post(t,own,g,None))
                if not b: continue
                for ans in (True,False):
                    r=rng(post(t,own,g,ans))
                    if r and r!=b:
                        cnt+=1; w=r[1]-r[0]
                        if worst is None or w<worst[0]: worst=(w,t,own,'met' if ans else 'notMet',b,r)
        out.append(f'{who}: '+('clean' if not worst else f'{cnt} cases, worst t={worst[1]} own={worst[2]} {worst[3]} {worst[4]}->{worst[5]}'))
    print('goal',g,'IN BAND ' if 2*M<g<=3*M else 'outside ',' | '.join(out))
print('how far the likely amount moves (mean, and chance of the top fifth 9..10), outsider / one inside')
for g in (21,25,30):
    for t in (5,8):
        for own in ((),(0,),(10,)):
            if t==5 and own==(0,): continue
            b=post(t,own,g,None); s=f'goal {g} t={t} own={own} before mean {mean(b):.2f} top {sum(b[9:])/sum(b):.2f}'
            for ans in (True,False):
                r=post(t,own,g,ans)
                if sum(r): s+=f" | {'met' if ans else 'notMet'} ({sum(r)/sum(b):.4f} likely) mean {mean(r):.2f} top {sum(r[9:])/sum(r):.2f}"
            print(s)
