"""Line-delimited JSON protocol over private pipes. No DB or API credentials."""
import json
import sys
from time import monotonic
from graph import investigate

def emit(message):
    print(json.dumps(message,allow_nan=False),flush=True)

def receive():
    return json.loads(sys.stdin.readline())

def call(name):
    emit({'kind':'tool','name':name})
    return receive()

def trace(node,output,start):
    emit({'kind':'step','node':node,'output':output,'durationMs':round((monotonic()-start)*1000)})

if __name__=='__main__':
    result,errors=investigate(receive(),call,trace)
    emit({'kind':'final','result':result,'errors':errors})
