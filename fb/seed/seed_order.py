# Writes fb/seed/cam56.json into Firestore as factoryOrders/cam56 (run in Cloud Shell; uses your gcloud sign-in).
import json, subprocess, sys, urllib.request
T = subprocess.check_output(['gcloud', 'auth', 'print-access-token']).decode().strip()
def enc(v):
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, float): return {'doubleValue': v}
    if isinstance(v, str): return {'stringValue': v}
    if isinstance(v, list): return {'arrayValue': {'values': [enc(x) for x in v]}}
    if isinstance(v, dict): return {'mapValue': {'fields': {k: enc(x) for k, x in v.items()}}}
    raise TypeError(v)
o = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'cam56.json'))
o['createdBy'] = 'seed'; o['createdTs'] = 1798000000000
url = 'https://firestore.googleapis.com/v1/projects/angkor-formal-pos/databases/(default)/documents/factoryOrders?documentId=cam56'
req = urllib.request.Request(url, data=json.dumps({'fields': {k: enc(v) for k, v in o.items()}}).encode(), headers={'Authorization': 'Bearer ' + T, 'Content-Type': 'application/json'})
print(urllib.request.urlopen(req).status, 'saved factoryOrders/cam56')
