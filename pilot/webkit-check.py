from ctypes import *
from time import sleep,monotonic
import subprocess,json,sys
w=CDLL('libwebkit2gtk-4.1.so.0')
P,S,I=c_void_p,c_char_p,c_int
def fn(name,res,*args):
 f=getattr(w,name);f.restype=res;f.argtypes=args;return f
fn('gtk_init',None,P,P)(None,None)
win=fn('gtk_window_new',P,I)(0)
view=fn('webkit_web_view_new',P)()
fn('gtk_container_add',None,P,P)(win,view)
resize=fn('gtk_window_resize',None,P,I,I)
resize(win,1280,810)
fn('gtk_widget_show_all',None,P)(win)
iterate=fn('g_main_context_iteration',I,P,I)
def wait(t):
 end=monotonic()+t
 while monotonic()<end:
  iterate(None,0);sleep(.001)
result=[]
@CFUNCTYPE(None,P,P,P)
def cb(v,r,d):
 val=fn('webkit_web_view_evaluate_javascript_finish',P,P,P,P)(v,r,None)
 result.append(fn('jsc_value_to_string',S,P)(val).decode() if val else 'ERROR')
def js(s):
 result.clear()
 fn('webkit_web_view_evaluate_javascript',None,P,S,c_long,S,S,P,P,P)(view,s.encode(),-1,None,None,None,cb,None)
 end=monotonic()+5
 while not result and monotonic()<end:wait(.01)
 return result[0]
def load(url):
 fn('webkit_web_view_load_uri',None,P,S)(view,url.encode());wait(.8)
def click(q):
 assert js("document.querySelector("+json.dumps(q)+").click()")=='undefined',q
 wait(.28)
def fill(q,s):
 assert js("(()=>{let el=document.querySelector("+json.dumps(q)+");el.value="+json.dumps(s)+";el.dispatchEvent(new Event('input',{bubbles:true}))})()")=='undefined'
def body():return js('document.body.innerText')
child=subprocess.Popen(['node','pilot/server.mjs','--temporary'],stdout=subprocess.PIPE,text=True)
try:
 child.stdout.readline();url=child.stdout.readline().strip()
 load(url.split('#')[0])
 assert '15 listed' in body()
 assert 'Manage shop' not in body()
 load("about:blank")
 load(url)
 assert '15 listed' in body()
 assert 'Manage shop' in body()
 for width in [1280,375,320]:
  resize(win,width,810);wait(.25)
  print(js('[innerWidth,document.body.scrollWidth]'))
  assert js('document.body.scrollWidth<=innerWidth')=='true'
 fill('input','Cloud Ladder')
 assert '1 listed' in body()
 click('[data-add]');click('[data-add]');click('[data-add]')
 assert 'Basket (2)' in body()
 js('location.reload()');wait(.65)
 assert 'Basket (2)' in body()
 click('[data-transfer]');click('#import button')
 assert 'PENDING' in body().upper()
 js('window.confirm=()=>true')
 click('[data-confirmed]')
 assert 'Mark fulfilled' in body()
 click('[data-cancelled]')
 assert 'CANCELLED' in body().upper()
 fill('#profile input[name=name]','Test shop');click('#profile button');wait(.45)
 assert 'Test shop' in body()
 click('[data-desk]')
 for k,v in [('name','Test exchange'),('price','0'),('stock','5')]:fill('#item input[name='+k+']',v)
 click('#item input[name=published]');click('#item button');wait(.5)
 assert 'Test exchange' in body()
 print('PASS')
except:
 raise
finally:child.terminate()
