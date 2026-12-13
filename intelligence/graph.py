"""A single bounded supervisor. The host provides a scoped, read-only tool function."""
import json
import os
import re
from time import monotonic
from typing import TypedDict
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler

from langgraph.graph import END, START, StateGraph

METRICS = 'get_campaign_metrics'
COMPARE = 'compare_campaign_periods'
QUALITY = 'get_traffic_quality'
FUNNEL = 'analyze_conversion_funnel'
CHANNEL = 'get_channel_performance'
DEVICE = 'get_device_performance'
CHANGES = 'get_campaign_changes'
ANOMALIES = 'detect_metric_anomalies'

PATTERNS = {
    'roas': r'roas|return on ad|ad return|return on spend',
    'cpa': r'cpa|cost per acquisition|acquisition cost|expensive|costly',
    'conversion': r'conver|funnel|purchase|checkout|sales|orders|leads',
    'quality': r'suspicio|fraud|flagged|bot\b|automated|quality|invalid traffic',
    'channel': r'channel|source|utm|mix|referral',
    'device': r'device|mobile|desktop|tablet',
    'changes': r'configuration|budget|paus|edit|settings|status|what changed|campaign changes',
    'trend': r'why|declin|drop|fell|fall|wors|decreas|increas|ris(e|ing)|spike|unusual|anomal|compar|deteriorat',
    'overview': r'campaign|click|traffic|performance|marketing|overview|summary|metrics',
}

class State(TypedDict, total=False):
    campaign: str
    question: str
    intents: list
    usage: dict
    evidence: dict
    errors: list
    selected: str
    route: str
    result: dict


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


def local_choice(model,prompt,schema,timeout):
    body={'model':model,'stream':False,'format':schema,'options':{'temperature':0},'prompt':prompt}
    request=Request('http://127.0.0.1:11434/api/generate',data=json.dumps(body).encode(),
                    headers={'Content-Type':'application/json'})
    with build_opener(ProxyHandler({}),NoRedirect()).open(request,timeout=timeout) as response:
        usage=json.load(response)
    return json.loads(usage['response']),usage


def interpret(question):
    detected = [key for key, pattern in PATTERNS.items() if re.search(pattern,question,re.I)]
    model = os.getenv('INTELLIGENCE_OLLAMA_MODEL')
    usage = {'planner':'local_policy','model':None,'inputTokens':0,'outputTokens':0,'estimatedCost':0}
    if model:
        try:
            # Intent recognition receives the sanitized question and the allowed intent labels.
            schema = {'type':'object','properties':{'intents':{'type':'array','items':{'type':'string','enum':list(PATTERNS)}}},'required':['intents']}
            answer,output=local_choice(model,'Select applicable marketing intents or an empty array for an unrelated question. Question: '+question,schema,12)
            intents=answer['intents']
            if not isinstance(intents,list) or any(k not in PATTERNS for k in intents):
                raise ValueError('invalid intents')
            detected=list(dict.fromkeys(detected+intents))
            usage.update(planner='ollama',model=model,estimatedCost=None,inputTokens=output.get('prompt_eval_count'),outputTokens=output.get('eval_count'))
        except Exception:
            usage.update(planner='local_policy_fallback',model=model,estimatedCost=None,inputTokens=None,outputTokens=None,error='Local model unavailable or invalid response')
    if detected==['trend']:
        detected=[]
    return detected,usage


def eligible_tools(s):
    intents=set(s['intents'])
    evidence=s['evidence']
    tried=set(evidence)|set(s['errors'])
    def available(tool,condition):
        return tool if condition and tool not in tried else None
    if not intents:
        return []
    base=evidence.get(METRICS,{})
    metrics=base.get('metrics',{})
    comparison=evidence.get(COMPARE,{}).get('changePercent',{})
    falling=any(comparison.get(k) is not None and comparison[k]<0 for k in ('roas','conversions','conversionRate'))
    flagged=base.get('coverage',{}).get('current',{}).get('flaggedClicks',0)
    no_sales=metrics.get('clicks',0)>0 and metrics.get('attributedConversions')==0
    diagnostic=bool(intents & {'trend','conversion','roas','cpa'})
    candidates=[
        (METRICS,True),(COMPARE,diagnostic),(QUALITY,'quality' in intents or diagnostic and flagged>0),
        (FUNNEL,'conversion' in intents or diagnostic and (falling or no_sales)),
        (CHANNEL,'channel' in intents or diagnostic and falling),
        (DEVICE,'device' in intents or diagnostic and (falling or no_sales)),
        (ANOMALIES,'trend' in intents and COMPARE in evidence),
        (CHANGES,'changes' in intents or diagnostic and falling),
    ]
    return [name for name,condition in candidates if available(name,condition)]


def synthesize(s):
    e=s['evidence']
    intents=set(s['intents'])
    facts=[]; hypotheses=[]; recommendations=[]; limits=[]
    def fact(text,*refs):
        facts.append({'text':text,'evidence':list(refs)})
    def hypothesis(text,*refs):
        hypotheses.append({'text':text,'evidence':list(refs)})
    def recommend(title,description,next_steps,related,refs,priority='medium',confidence='moderate'):
        recommendations.append(dict(title=title,description=description,priority=priority,confidence=confidence,
                                    nextSteps=next_steps,related=related,evidence=refs))
    if not intents:
        limits.append('Specify a campaign performance metric, traffic source, device, conversion, or configuration question.')
    base=e.get(METRICS,{})
    m=base.get('metrics',{})
    cmp=e.get(COMPARE,{})
    prev=cmp.get('previous',{})
    scope='Selected campaign' if s.get('campaign') else 'Selected workspace'
    if m:
        fact(f"The period recorded {m['clicks']} clicks and {m['conversions']} conversions ({m['attributedConversions']} attributed).",METRICS)
    keys=[k for k,i in [('roas','roas'),('cpa','cpa'),('conversions','conversion')] if i in intents]
    if not keys and cmp:
        keys=['clicks','conversions','roas']
    for k in keys:
        if m.get(k) is None or prev.get(k) is None:
            limits.append(f'A comparable {k} value is unavailable for one or both periods.')
            continue
        a,b=m[k],prev[k]
        direction='increased' if a>b else 'decreased' if a<b else 'was unchanged'
        fact(f"{k.upper() if k in ('roas','cpa') else k.capitalize()} {direction}: {b:.3g} previously, {a:.3g} currently.",COMPARE)
        if k=='roas' and a<b:
            fact(f"Attributed purchase revenue changed from {prev['attributedRevenue']} to {m['attributedRevenue']} and recorded spend from {prev['spend']} to {m['spend']} {base['currency']}.",COMPARE)
            recommend('Review the decline in return on ad spend','Lower attributed revenue per unit of recorded spend warrants reconciliation.',
                      ['Reconcile spend entries for both periods.','Check purchase attribution completeness before changing budget.'],scope,[COMPARE])
    ranks=base.get('highestCPA',[])
    if 'cpa' in intents and ranks:
        r=ranks[0]
        fact(f"{r['label']} has the highest available purchase CPA in scope: {r['cpa']:.3g} {base['currency']} across {r['attributedPurchases']} attributed purchases.",METRICS)
        recommend('Review purchase acquisition cost','This campaign ranks first by recorded CPA in the selection. A relative rank alone does not establish an excessive cost.',
                  ['Compare against the business acquisition target.','Verify spend and attributed purchase counts.'],r['label'],[METRICS],confidence='low' if r['attributedPurchases']<5 else 'moderate')
    if QUALITY in e:
        q=e[QUALITY]; t=q['totals']
        fact(f"{t['flagged']} clicks fell in flagged windows among {t['assessed']} assessed and {t['clicks']} recorded clicks.",QUALITY)
        for source in q['sources'][:3]:
            if source['flagged']:
                fact(f"{source['source']}: {source['flagged']} flagged clicks among {source['assessed']} assessed.",QUALITY)
        previous_coverage=base.get('coverage',{}).get('previous')
        if previous_coverage:
            fact(f"Previous period: {previous_coverage['flaggedClicks']} flagged clicks among {previous_coverage['assessedClicks']} assessed. Differences in coverage affect comparisons.",METRICS,QUALITY)
        if t['flagged']:
            source=next((v['source'] for v in q['sources'] if v['flagged']),scope)
            hypothesis('Traffic composition merits investigation; window-level flags cannot establish visitor intent or explain lost purchases.',QUALITY)
            recommend('Inspect flagged traffic','The selected source appears in flagged campaign windows.',
                      ['Review the window signals and assessed coverage.','Compare placement targeting with actual referrals.'],source,[QUALITY],
                      priority='high' if t['flagged']>=50 else 'medium',confidence='low' if t['assessed']<t['clicks'] else 'moderate')
        if t['assessed']<t['clicks']:
            limits.append('Some clicks have no assessment. Flagged counts cover assessed traffic only.')
    if FUNNEL in e:
        f=e[FUNNEL]['current']
        fact(f"Recorded {f['purchases']} purchases, including {f['attributedPurchases']} with click attribution.",FUNNEL)
        if f['conversionRate'] is not None:
            fact(f"The attributed conversion activity rate was {f['conversionRate']:.3g}% in the selected period.",FUNNEL)
        limits.append(e[FUNNEL]['coverage'])
        if f['clicks'] and (f['attributedConversions']==0 or f['attributedConversions']<f['conversions']):
            hypothesis('Missing click linkage or checkout instrumentation could affect the observed funnel.',FUNNEL)
            recommend('Verify checkout attribution','Click activity is present and some or all conversions lack a measured click-through outcome.',
                      ['Trace one landing click ID through checkout.','Verify conversion ingestion and consumer lag.'],scope,[FUNNEL])
    for tool,dimensions in [(CHANNEL,['channels','sources']),(DEVICE,['devices'])]:
        if tool not in e: continue
        for dimension in dimensions:
            segments=e[tool][dimension]
            earlier=[r for r in segments if r['previous']]
            later=[r for r in segments if r['current']]
            if earlier and later:
                old=max(earlier,key=lambda r:r['previous']['clicks'])
                new=max(later,key=lambda r:r['current']['clicks'])
                if old['id']!=new['id'] and old['previous']['clicks'] and new['current']['clicks']:
                    fact(f"The leading {dimension} group by clicks changed from {old['label']} ({old['previous']['clicks']}) to {new['label']} ({new['current']['clicks']}).",tool)
                    hypothesis('A shift in the mix of observed traffic could affect aggregate performance; compare segment outcomes before assigning a cause.',tool)
            comparable=[r for r in segments if r['current'] and r['previous'] and r['current']['conversionRate'] is not None and r['previous']['conversionRate'] is not None]
            declining=[r for r in comparable if r['current']['conversionRate']<r['previous']['conversionRate']]
            if declining:
                r=max(declining,key=lambda row:row['current']['clicks'])
                fact(f"{dimension}: {r['label']} conversion rate moved from {r['previous']['conversionRate']:.3g}% to {r['current']['conversionRate']:.3g}%.",tool)
                hypothesis(f"A change in the {r['label']} audience or journey could contribute; the segment comparison alone cannot separate these explanations.",tool)
                recommend('Investigate '+r['label']+' conversion performance','The comparison shows a lower recorded conversion rate in this segment.',
                          ['Check the landing experience for this segment.','Compare attribution coverage and traffic volume.'],r['label'],[tool])
            elif segments:
                r=next((r for r in segments if r['current']),None)
                if r: fact(f"{dimension}: {r['label']} recorded {r['current']['clicks']} clicks and {r['current']['conversions']} conversions.",tool)
    if ANOMALIES in e:
        indicators=e[ANOMALIES]['indicators']
        for item in sorted(indicators,key=lambda x:abs(x['changePercent']),reverse=True)[:2]:
            fact(f"{item['metric']} changed by {item['changePercent']:.1f}% ({item['previous']:.3g} to {item['current']:.3g}); small baselines can amplify percentage changes.",ANOMALIES)
        fact(f"{len(indicators)} comparable metrics crossed the 25% absolute period-change screen.",ANOMALIES)
    if CHANGES in e:
        changes=e[CHANGES]['changes']
        if changes:
            r=changes[0]
            fact(f"Latest returned edit for {r['name']} changed {', '.join(r['changes'])} at {r['changed_at']}.",CHANGES)
            hypothesis('The timing of a configuration edit can be compared with performance; it does not establish the effect of that edit.',CHANGES)
        else: fact('No tracked configuration edits were returned for the selected scope and dates.',CHANGES)
        limits.append(e[CHANGES]['coverage'])
    if s['errors']: limits.append('Unavailable tools: '+', '.join(s['errors']))
    return dict(observations=facts,hypotheses=hypotheses,recommendations=recommendations,limitations=limits,usage=s['usage'])


def investigate(request,call,trace):
    def classify(s):
        start=monotonic()
        intents,usage=interpret(s['question'])
        trace('interpret',{'intents':intents,'usage':usage},start)
        return {'intents':intents,'usage':usage,'evidence':{},'errors':[]}
    def supervise(s):
        start=monotonic()
        candidates=eligible_tools(s)
        name=candidates[0] if candidates else None
        usage=dict(s['usage'])
        # A model may prioritize eligible reads. It cannot invent a tool or scope.
        if len(candidates)>1 and s['evidence'] and usage['planner']=='ollama':
            e=s['evidence']
            context={'intents':s['intents'],'completed':list(e),'failed':s['errors'],
                     'coverage':e.get(METRICS,{}).get('coverage'),
                     'periodChanges':e.get(COMPARE,{}).get('changePercent'),
                     'eligible':candidates}
            schema={'type':'object','properties':{'next':{'type':'string','enum':candidates}},'required':['next']}
            try:
                answer,counts=local_choice(usage['model'],'Choose the next most informative eligible read for this investigation. '+json.dumps(context),schema,6)
                if answer.get('next') not in candidates:
                    raise ValueError('Invalid next tool')
                name=answer['next']
                for key,source in [('inputTokens','prompt_eval_count'),('outputTokens','eval_count')]:
                    count=counts.get(source)
                    usage[key]=None if usage[key] is None or count is None else usage[key]+count
            except Exception:
                usage.update(planner='local_policy_fallback',inputTokens=None,outputTokens=None,error='Local routing unavailable; continued with evidence policy')
        trace('supervisor',{'next':name or 'synthesize','eligible':candidates,'planner':usage['planner']},start)
        return {'selected':name or '', 'route':'tool' if name else 'synthesize','usage':usage}
    def run_tool(s):
        name=s['selected']
        response=call(name)
        if not response['ok']:
            return {'errors':s['errors']+[name]}
        return {'evidence':{**s['evidence'],name:response['output']}}
    def finish(s):
        start=monotonic()
        result=synthesize(s)
        trace('synthesize',{'observationCount':len(result['observations']),'recommendationCount':len(result['recommendations'])},start)
        return {'result':result}
    graph=StateGraph(State)
    for name,node in [('interpret',classify),('supervisor',supervise),('tool',run_tool),('synthesize',finish)]:
        graph.add_node(name,node)
    graph.add_edge(START,'interpret')
    graph.add_edge('interpret','supervisor')
    graph.add_conditional_edges('supervisor',lambda s:s['route'],{'tool':'tool','synthesize':'synthesize'})
    graph.add_edge('tool','supervisor')
    graph.add_edge('synthesize',END)
    state=graph.compile().invoke(request,{'recursion_limit':24})
    return state['result'],state['errors']
