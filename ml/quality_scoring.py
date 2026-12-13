"""Hybrid campaign-window scoring. All scores are review priorities."""
import hashlib
import json
import math
from pathlib import Path
from statistics import median

MODEL_FEATURES = ['clicks_per_min', 'peak_per_min', 'visitor_coverage', 'unique_ratio',
                  'max_repeats', 'median_gap', 'device_share', 'referrer_share',
                  'country_share', 'source_share', 'missing_ua_share', 'bot_ua_share']
DEFAULT_POLICY = Path(__file__).with_name('quality_policy.json')


def load_policy(path=None):
    policy = json.loads(DEFAULT_POLICY.read_text())
    if path:
        overrides = json.loads(Path(path).read_text())
        if overrides.keys() - policy.keys():
            raise ValueError('Unrecognized policy setting')
        policy.update(overrides)
    for key, value in policy.items():
        if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
            raise ValueError(f'{key} must be positive and finite')
    if not 0 < policy['suspicious'] < policy['likely_automated'] <= 100:
        raise ValueError('Classification cutoffs must increase within 1..100')
    if max(policy['concentration'], policy['ua_share']) > 1 or policy['ml_points'] > 100:
        raise ValueError('Invalid share or model weight')
    return policy


def fit(history, policy):
    eligible = [w for w in history if w['clicks'] >= policy['min_clicks']]
    info = {'version': None, 'status': 'insufficient_history', 'training_windows': len(eligible)}
    if len(eligible) < policy['training_windows']:
        return None, info
    try:
        import sklearn
        from sklearn.ensemble import IsolationForest
        features = list(MODEL_FEATURES)
        # Same-window conversion evidence only contributes after multiple positive windows.
        if sum(w['converted_share'] > 0 for w in eligible) >= policy['baseline_windows']:
            features.append('converted_share')
        # Missing dimensions stay distinguishable from measured zero.
        matrix = [[w[k] if w[k] is not None else -1 for k in features] for w in eligible]
        digest = hashlib.sha256(json.dumps([features, matrix]).encode()).hexdigest()[:16]
        forest = IsolationForest(n_estimators=100, contamination='auto', random_state=42).fit(matrix)
        info.update(version=f'iforest-v1/{sklearn.__version__}/{digest}', status='ready', features=features)
        return forest, info
    except Exception as exc:
        info.update(status='model_unavailable', error=type(exc).__name__)
        return None, info


def assess(window, campaign_history, forest, info, p):
    signals = []
    def signal(name, severity, value, threshold, points):
        signals.append(dict(rule=name, severity=severity, observed=value, threshold=threshold, points=points))

    n = window['clicks']
    model = dict(info, decision=None, anomalous=None)
    if n < p['min_clicks']:
        return None, 'unknown', signals, model
    if window['peak_per_min'] >= p['peak_per_min']:
        signal('minute_burst', 'high', window['peak_per_min'], p['peak_per_min'], 30)
    if (window['max_repeats'] or 0) >= p['max_repeats']:
        signal('repeated_visitor', 'high', window['max_repeats'], p['max_repeats'], 25)
    if window['median_gap'] is not None and window['median_gap'] <= p['median_gap'] and (window['max_repeats'] or 0) >= p['min_clicks']:
        signal('rapid_repeat_interval', 'medium', window['median_gap'], p['median_gap'], 20)
    for field, points in [('bot_ua_share',30), ('missing_ua_share',15)]:
        if window[field] >= p['ua_share']:
            signal(field, 'high' if points==30 else 'medium', window[field], p['ua_share'], points)
    shares = ['source_share','device_share','country_share','referrer_share']
    if n >= p['concentration_min']:
        dominant = {k:window[k] for k in shares if (window[k] or 0) >= p['concentration']}
        if dominant:
            signal('concentrated_traffic','low',dominant,p['concentration'],10)
    if len(campaign_history) >= p['baseline_windows']:
        threshold = median(campaign_history)*p['spike_multiple']
        if n >= threshold:
            signal('campaign_spike','medium',n,threshold,20)
    score = sum(s['points'] for s in signals)
    if forest is not None:
        try:
            x = [[window[k] if window[k] is not None else -1 for k in info['features']]]
            decision = float(forest.decision_function(x)[0])
            model.update(decision=decision, anomalous=decision<0)
            if decision < 0:
                score += p['ml_points']
        except Exception as exc:
            model.update(status='inference_unavailable',error=type(exc).__name__)
    score = min(100, round(score))
    classification = ('likely_automated' if score >= p['likely_automated'] else
                      'suspicious' if score >= p['suspicious'] else 'normal')
    return score, classification, signals, model
